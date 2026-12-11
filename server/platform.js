import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DATA_DIR, nowIso, plain } from './util.js'

/*
 * Juntay: las cuentas (Google o correo con código), su historial y los permisos de uso de datos.
 * Las carpetas y pizarras viven en esta misma base (ver boards.js).
 * Las tablas de la app anterior (eventos y finanzas) quedan en el disco sin tocarse.
 */
const PLATFORM_DB = path.join(DATA_DIR, 'juntay.db')
migratePlatformFile(path.join(DATA_DIR, 'juntada.db'), PLATFORM_DB)
export const pdb = new DatabaseSync(PLATFORM_DB)

/**
 * Antes la base se llamaba juntada.db (nombre anterior, Juntada). La primera vez que arranca
 * con el nombre nuevo, vuelca el WAL al archivo principal y lo renombra a juntay.db, con todo
 * lo que tenía (también en el disco de Render).
 */
function migratePlatformFile(oldPath, newPath) {
  if (fs.existsSync(newPath) || !fs.existsSync(oldPath)) return
  const old = new DatabaseSync(oldPath)
  old.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  old.close()
  fs.renameSync(oldPath, newPath)
  // El WAL ya quedó vacío; se borran los restos del nombre viejo.
  for (const suffix of ['-wal', '-shm']) fs.rmSync(oldPath + suffix, { force: true })
  console.log('[juntay] La base juntada.db pasó a llamarse juntay.db.')
}

pdb.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA busy_timeout = 5000;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    google_sub TEXT UNIQUE,
    email TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL DEFAULT '',
    picture TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    last_login_at TEXT NOT NULL
  );
`)

// Permiso para recibir novedades (desmarcado por defecto) y correo comprobado con un código.
for (const [column, definition] of [
  ['news_opt_in', 'INTEGER NOT NULL DEFAULT 0'],
  ['consent_at', 'TEXT'],
  ['email_verified', 'INTEGER NOT NULL DEFAULT 0'],
  // Permiso de uso comercial de los datos: cuándo se dio (vacío: no se dio o se retiró).
  ['commercial_at', 'TEXT'],
  // Plan de lectura con IA (ver PLANS en usage.js): fija el tope de consumo del mes.
  ['plan', "TEXT NOT NULL DEFAULT 'gratis'"],
  // Hasta cuándo vale el plan pagado ('' = sin vencimiento: lo asignó el admin).
  ['plan_until', "TEXT NOT NULL DEFAULT ''"],
]) {
  if (!pdb.prepare('PRAGMA table_info(users)').all().some((col) => col.name === column)) {
    pdb.exec(`ALTER TABLE users ADD COLUMN ${column} ${definition};`)
  }
}

// Historial de cada persona en Juntay: ingresos, pizarras creadas y lo que comparte.
pdb.exec(`
  CREATE TABLE IF NOT EXISTS history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    kind TEXT NOT NULL,
    slug TEXT NOT NULL DEFAULT '',
    detail TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS history_user ON history (user_id, at);
`)
// Desde cuándo se guarda el historial: lo anterior se reconstruye de los datos que ya había.
if (!pdb.prepare("SELECT 1 FROM meta WHERE key = 'history_since'").get()) {
  pdb.prepare("INSERT INTO meta (key, value) VALUES ('history_since', ?)").run(nowIso())
}
export const historySince = () => pdb.prepare("SELECT value FROM meta WHERE key = 'history_since'").get().value

/** Anota un hecho en el historial de la persona (nunca rompe la acción que lo origina). */
export function recordHistory(userId, kind, slug = '', detail = '') {
  try {
    pdb.prepare('INSERT INTO history (at, user_id, kind, slug, detail) VALUES (?, ?, ?, ?, ?)').run(nowIso(), userId || null, kind, slug, String(detail).slice(0, 500))
  } catch (err) {
    console.error('[historial]', err)
  }
}

// Códigos de acceso enviados por correo (se guardan solo sus huellas, nunca el código).
pdb.exec(`
  CREATE TABLE IF NOT EXISTS login_codes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL,
    name TEXT NOT NULL,
    news INTEGER NOT NULL DEFAULT 0,
    code_hash TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    next TEXT NOT NULL DEFAULT '',
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS login_codes_email ON login_codes (email, created_at);
`)
// Para el panel: cuándo un código sirvió para entrar y si el correo no se pudo enviar.
for (const [column, definition] of [
  ['ok_at', 'TEXT'],
  ['send_error', "TEXT NOT NULL DEFAULT ''"],
  // La casilla de uso comercial marcada al pedir el código (vale cuando el código sirve para entrar).
  ['commercial', 'INTEGER NOT NULL DEFAULT 0'],
]) {
  if (!pdb.prepare('PRAGMA table_info(login_codes)').all().some((col) => col.name === column)) {
    pdb.exec(`ALTER TABLE login_codes ADD COLUMN ${column} ${definition};`)
  }
}
if (!pdb.prepare("SELECT 1 FROM meta WHERE key = 'login_stats_since'").get()) {
  pdb.prepare("INSERT INTO meta (key, value) VALUES ('login_stats_since', ?)").run(nowIso())
}

/*
 * Permiso de uso comercial de los datos (opcional y aparte de lo necesario para usar la app; ver
 * /privacidad#uso-comercial). Al darlo se anota cuándo; al retirarlo se borra la fecha y también
 * se apagan las novedades por correo. Cada cambio queda en el historial de la persona.
 * news_opt_in sin commercial_at es el permiso anterior: solo novedades por correo.
 */
export function setCommercial(userId, on) {
  const row = pdb.prepare('SELECT commercial_at, news_opt_in FROM users WHERE id = ?').get(userId)
  if (!row) return
  const now = nowIso()
  if (on) {
    if (row.commercial_at) return
    pdb.prepare('UPDATE users SET commercial_at = ?, news_opt_in = 1, consent_at = COALESCE(consent_at, ?) WHERE id = ?').run(now, now, userId)
    recordHistory(userId, 'permiso', '', 'Autorizó el uso comercial de sus datos')
  } else {
    if (!row.commercial_at && !row.news_opt_in) return
    pdb.prepare('UPDATE users SET commercial_at = NULL, news_opt_in = 0 WHERE id = ?').run(userId)
    recordHistory(userId, 'permiso', '', row.commercial_at ? 'Retiró el permiso de uso comercial de sus datos' : 'Dejó de recibir novedades por correo')
  }
}

/** Qué autorizó la persona: uso comercial de sus datos (y desde cuándo) o solo novedades por correo. */
export function permissionsOf(userId) {
  const row = pdb.prepare('SELECT commercial_at, news_opt_in FROM users WHERE id = ?').get(userId)
  return { commercial: Boolean(row?.commercial_at), commercial_at: row?.commercial_at || '', news: Boolean(row?.news_opt_in) }
}

export const isVerified = (userId) => Boolean(pdb.prepare('SELECT email_verified FROM users WHERE id = ?').get(userId)?.email_verified)

/**
 * Entrada con el correo ya comprobado: recupera la cuenta de ese correo o crea una.
 * Si había cuentas antiguas (sin comprobar) con ese correo, se queda con la usada más recientemente.
 */
export function signInVerified({ name, email, newsOptIn, commercial = false }) {
  const now = nowIso()
  const verified = pdb.prepare('SELECT id FROM users WHERE email = ? AND email_verified = 1 ORDER BY last_login_at DESC LIMIT 1').get(email)
  const legacy = verified
    ? null
    : pdb
        .prepare('SELECT id FROM users WHERE email = ? ORDER BY last_login_at DESC LIMIT 1')
        .get(email)
  const existing = verified || legacy
  if (existing) {
    pdb
      .prepare(
        `UPDATE users SET email_verified = 1, last_login_at = ?,
           news_opt_in = CASE WHEN ? THEN 1 ELSE news_opt_in END,
           consent_at = CASE WHEN ? AND news_opt_in = 0 THEN ? ELSE consent_at END
         WHERE id = ?`,
      )
      .run(now, newsOptIn ? 1 : 0, newsOptIn ? 1 : 0, now, existing.id)
    if (legacy) recordHistory(existing.id, 'correo verificado', '', 'Comprobó su correo con el código')
    if (commercial) setCommercial(existing.id, true)
    return existing.id
  }
  const result = pdb
    .prepare(
      'INSERT INTO users (google_sub, email, name, picture, created_at, last_login_at, news_opt_in, consent_at, email_verified) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)',
    )
    .run(`correo:${crypto.randomUUID()}`, email, name, '', now, now, newsOptIn ? 1 : 0, newsOptIn ? now : null)
  const id = Number(result.lastInsertRowid)
  recordHistory(id, 'registro', '', 'Se registró con su correo comprobado')
  if (commercial) setCommercial(id, true)
  return id
}

/**
 * Entrada con nombre y correo (sin Google). El correo no se verifica, así que no sirve para
 * recuperar una cuenta: cada entrada crea una cuenta nueva y nadie toma la de otro escribiendo su correo.
 */
export function createNameUser({ name, email, newsOptIn, commercial = false }) {
  const now = nowIso()
  const result = pdb
    .prepare(
      'INSERT INTO users (google_sub, email, name, picture, created_at, last_login_at, news_opt_in, consent_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(`nombre:${crypto.randomUUID()}`, email, name, '', now, now, newsOptIn ? 1 : 0, newsOptIn ? now : null)
  const id = Number(result.lastInsertRowid)
  recordHistory(id, 'registro', '', 'Se registró con nombre y correo')
  if (commercial) setCommercial(id, true)
  return id
}

// ---------- secreto de sesión (se genera una vez y queda en la base) ----------

export function sessionSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET
  const row = pdb.prepare("SELECT value FROM meta WHERE key = 'session_secret'").get()
  if (row) return row.value
  const secret = crypto.randomBytes(32).toString('hex')
  pdb.prepare("INSERT INTO meta (key, value) VALUES ('session_secret', ?)").run(secret)
  return secret
}

// ---------- usuarios ----------

export function upsertGoogleUser({ sub, email, name, picture, emailVerified = false }) {
  const now = nowIso()
  const verified = emailVerified ? 1 : 0
  const existing = pdb.prepare('SELECT id FROM users WHERE google_sub = ?').get(sub)
  if (existing) {
    pdb
      .prepare('UPDATE users SET email = ?, name = ?, picture = ?, last_login_at = ?, email_verified = MAX(email_verified, ?) WHERE id = ?')
      .run(email, name, picture, now, verified, existing.id)
    return existing.id
  }
  // Primera vez con Google: si ya tenía una cuenta de nombre o de correo con ese mismo correo
  // (y Google lo da por comprobado), esa cuenta pasa a ser la de Google y conserva sus pizarras.
  const legacy =
    emailVerified && email
      ? pdb
          .prepare(
            `SELECT id FROM users WHERE lower(email) = lower(?) AND (google_sub LIKE 'nombre:%' OR google_sub LIKE 'correo:%')
             ORDER BY email_verified DESC, last_login_at DESC LIMIT 1`,
          )
          .get(email)
      : null
  if (legacy) {
    pdb
      .prepare('UPDATE users SET google_sub = ?, email = ?, name = ?, picture = ?, last_login_at = ?, email_verified = 1 WHERE id = ?')
      .run(sub, email, name, picture, now, legacy.id)
    recordHistory(legacy.id, 'cuenta unida', '', 'Su cuenta pasó a entrar con Google')
    return legacy.id
  }
  const result = pdb
    .prepare('INSERT INTO users (google_sub, email, name, picture, created_at, last_login_at, email_verified) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(sub, email, name, picture, now, now, verified)
  const id = Number(result.lastInsertRowid)
  recordHistory(id, 'registro', '', 'Se registró con Google')
  return id
}

export function getUser(id) {
  const row = pdb.prepare('SELECT id, email, name, picture, email_verified FROM users WHERE id = ?').get(id)
  if (!row) return null
  const { email_verified, ...user } = row
  return { ...plain(user), verified: Boolean(email_verified) }
}

export function closePlatformDb() {
  try {
    pdb.exec('PRAGMA wal_checkpoint(PASSIVE)')
    pdb.close()
  } catch {
    /* ignorar al apagar */
  }
}
