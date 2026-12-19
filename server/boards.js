import crypto from 'node:crypto'
import { pdb, recordHistory } from './platform.js'
import { AiError, toLatex } from './latex.js'
import { budgetOf, nextMonthLabel, recordRead, releasePage, takePage } from './usage.js'

/*
 * Las pizarras de Juntay: carpetas, pizarras (el documento completo en JSON), permisos para
 * compartir por correo (lector o editor) o con un enlace de solo lectura, y letra a mano → LaTeX.
 *
 * Compartir va por correo: solo cuenta para una cuenta con el correo comprobado (Google o código),
 * así nadie entra a una pizarra ajena escribiendo el correo de otra persona.
 */

pdb.exec(`
  CREATE TABLE IF NOT EXISTS folders (
    id TEXT PRIMARY KEY,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    general INTEGER NOT NULL DEFAULT 0,
    created INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS boards (
    id TEXT PRIMARY KEY,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    folder_id TEXT,
    title TEXT NOT NULL,
    doc TEXT NOT NULL,
    thumb TEXT,
    rev INTEGER NOT NULL DEFAULT 1,
    created INTEGER NOT NULL,
    updated INTEGER NOT NULL,
    link_role TEXT
  );
  CREATE TABLE IF NOT EXISTS shares (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    target_id TEXT NOT NULL,
    email TEXT NOT NULL,
    role TEXT NOT NULL,
    created INTEGER NOT NULL,
    UNIQUE (kind, target_id, email)
  );
  CREATE INDEX IF NOT EXISTS shares_email ON shares (email);
  CREATE INDEX IF NOT EXISTS boards_owner ON boards (owner_id);
  CREATE INDEX IF NOT EXISTS folders_owner ON folders (owner_id);
`)

try { pdb.exec('ALTER TABLE boards ADD COLUMN preview TEXT') } catch { /* ya existe */ }

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const newId = () => crypto.randomBytes(9).toString('base64url')
const now = () => Date.now()
const normEmail = (e) => String(e || '').trim().toLowerCase()
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const MAX_BOARDS = 2000 // por cuenta: cada pizarra guarda su documento completo
const MAX_FOLDERS = 300

/** Correo con el que cuentan los permisos: solo si está comprobado. */
const shareEmail = (user) => (user?.verified && user.email ? normEmail(user.email) : '')

/**
 * Quien tiene el enlace de una pizarra puede verla (no modificarla) aunque no tenga cuenta: el enlace
 * lleva un identificador al azar que no se puede adivinar. Solo se cierra si su dueño lo apaga ('off').
 */
const linkOpen = (board) => !!board && board.link_role !== 'off'

const RANK = { viewer: 1, editor: 2, owner: 3 }

function boardRole(user, board) {
  if (!board) return null
  if (user && board.owner_id === user.id) return 'owner'
  let best = null
  const email = shareEmail(user)
  if (email) {
    const rows = pdb
      .prepare("SELECT role FROM shares WHERE email = ? AND ((kind = 'board' AND target_id = ?) OR (kind = 'folder' AND target_id = ?))")
      .all(email, board.id, board.folder_id ?? '')
    for (const r of rows) if (!best || RANK[r.role] > RANK[best]) best = r.role
  }
  // el enlace da permiso de ver; de editar solo si el dueño lo eligió al compartir
  if (linkOpen(board)) { const byLink = board.link_role === 'editor' ? 'editor' : 'viewer'; if (!best || RANK[byLink] > RANK[best]) best = byLink }
  return best
}

function needBoard(user, boardId, min) {
  const board = pdb.prepare('SELECT * FROM boards WHERE id = ?').get(boardId)
  const role = boardRole(user, board)
  if (!board || !role) throw new HttpError(404, 'No encontramos esa pizarra o no tienes acceso.')
  if (RANK[role] < RANK[min]) {
    throw new HttpError(403, min === 'owner' ? 'Solo quien creó la pizarra puede hacer eso.' : 'Tienes permiso de lectura: no puedes modificar esta pizarra.')
  }
  return { board, role }
}

function ownFolder(user, folderId) {
  const f = pdb.prepare('SELECT * FROM folders WHERE id = ?').get(folderId)
  if (!f || f.owner_id !== user.id) throw new HttpError(404, 'No encontramos esa carpeta entre las tuyas.')
  return f
}

/** Carpeta por defecto de la persona; se crea la primera vez que hace falta. */
function generalFolder(user) {
  let f = pdb.prepare('SELECT id, name FROM folders WHERE owner_id = ? AND general = 1').get(user.id)
  if (f) return f
  f = { id: newId(), name: 'General' }
  pdb.prepare('INSERT INTO folders (id, owner_id, name, created, general) VALUES (?, ?, ?, ?, 1)').run(f.id, user.id, f.name, now())
  return f
}

/** Ninguna pizarra propia queda suelta: las que no tienen carpeta pasan a «General». */
function homeBoards(user) {
  if (pdb.prepare('SELECT 1 FROM boards WHERE owner_id = ? AND folder_id IS NULL LIMIT 1').get(user.id)) {
    pdb.prepare('UPDATE boards SET folder_id = ? WHERE owner_id = ? AND folder_id IS NULL').run(generalFolder(user).id, user.id)
  }
}

function needTarget(user, kind, targetId) {
  if (kind === 'board') needBoard(user, targetId, 'owner')
  else if (kind === 'folder') ownFolder(user, targetId)
  else throw new HttpError(400, 'Solo se pueden compartir pizarras o carpetas.')
}

const ownerNameSql = "COALESCE(NULLIF(u.name, ''), u.email)"

/**
 * Título, resumen e imagen de una pizarra para la vista previa de su enlace (WhatsApp, Facebook…).
 * Solo si su dueño activó el enlace público; si no, null y se muestra la tarjeta general de Juntay.
 */
export function boardCard(id) {
  if (!/^[\w-]{6,40}$/.test(String(id))) return null
  const b = pdb.prepare('SELECT title, doc, preview, thumb, link_role, updated FROM boards WHERE id = ?').get(id)
  if (!linkOpen(b)) return null
  let description = ''
  try {
    const els = JSON.parse(b.doc).els || []
    const lines = []
    // Lo escrito en las notas; los rótulos y textos de ayuda de la hoja solo cuentan si no hay notas.
    const notes = els.filter((e) => e.type === 'note' && String(e.text || '').trim())
    for (const e of notes.length ? notes : els.filter((x) => x.type === 'text')) {
      for (const raw of String(e.text || '').split('\n')) {
        const t = raw.replace(/^(\[[ xX]\]|#)\s*/, '').trim()
        if (t && t !== b.title) lines.push(t)
      }
    }
    description = lines.slice(0, 12).join(' · ').slice(0, 180)
  } catch { /* sin resumen */ }
  return { title: b.title, description: description || 'Ábrela para verla completa en Juntay.', image: !!(b.preview || b.thumb), version: b.updated }
}

/** Resumen para el panel /admin. */
export function boardsSummary(days) {
  const since = now() - days * 86400000
  const one = (sql, ...args) => pdb.prepare(sql).get(...args)
  return {
    totals: {
      boards: one('SELECT COUNT(*) n FROM boards').n,
      created: one('SELECT COUNT(*) n FROM boards WHERE created >= ?', since).n,
      edited: one('SELECT COUNT(*) n FROM boards WHERE updated >= ?', since).n,
      owners: one('SELECT COUNT(DISTINCT owner_id) n FROM boards').n,
      editorsPeriod: one('SELECT COUNT(DISTINCT owner_id) n FROM boards WHERE updated >= ?', since).n,
      shares: one('SELECT COUNT(*) n FROM shares').n,
      links: one("SELECT COUNT(*) n FROM boards WHERE link_role IN ('viewer', 'editor')").n,
      folders: one('SELECT COUNT(*) n FROM folders WHERE general = 0').n,
    },
    rows: pdb
      .prepare(
        `SELECT b.title, ${ownerNameSql} owner, b.rev, b.created, b.updated, length(b.doc) size,
                (SELECT COUNT(*) FROM shares s WHERE s.kind = 'board' AND s.target_id = b.id) shares,
                b.link_role IN ('viewer', 'editor') link
           FROM boards b LEFT JOIN users u ON u.id = b.owner_id
          ORDER BY b.updated DESC LIMIT 60`,
      )
      .all(),
  }
}

/** Pizarras creadas por cada cuenta (para la tabla de personas del panel). */
export function boardsByUser() {
  return new Map(pdb.prepare('SELECT owner_id, COUNT(*) n FROM boards GROUP BY owner_id').all().map((r) => [r.owner_id, r.n]))
}

/**
 * Monta /api/library, /api/folders, /api/boards, /api/shares y /api/latex.
 * - optionalUser: middleware que deja req.user (o null) sin exigir sesión.
 * - requireUser: middleware que responde 401 sin sesión.
 */
export function mountBoards(app, { optionalUser, requireUser, tooManyAttempts, failAttempt }) {
  // Cada ruta responde JSON; los HttpError llevan su código y su mensaje.
  const handle = (fn) => async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    try {
      res.json(await fn(req, req.params))
    } catch (e) {
      if (e instanceof HttpError || e instanceof AiError) return res.status(e.status).json({ error: e.message })
      console.error('[pizarras]', e)
      res.status(500).json({ error: 'Algo falló en el servidor. Vuelve a intentarlo.' })
    }
  }

  app.get('/api/library', requireUser, handle((req) => {
    const user = req.user
    const email = shareEmail(user)
    homeBoards(user)
    const folders = pdb
      .prepare('SELECT id, name, general FROM folders WHERE owner_id = ? ORDER BY general DESC, name COLLATE NOCASE')
      .all(user.id)
      .map((f) => ({ id: f.id, name: f.name, general: !!f.general, role: 'owner' }))
    const sharedFolders = email
      ? pdb
          .prepare(
            `SELECT f.id, f.name, s.role, ${ownerNameSql} AS ownerName FROM shares s JOIN folders f ON f.id = s.target_id
             JOIN users u ON u.id = f.owner_id WHERE s.kind = 'folder' AND s.email = ? AND f.owner_id != ?`,
          )
          .all(email, user.id)
      : []
    const cols = 'b.id, b.title, b.folder_id AS folderId, b.updated AS updatedAt, b.thumb'
    const own = pdb
      .prepare(
        `SELECT ${cols}, (SELECT COUNT(*) FROM shares s WHERE s.kind = 'board' AND s.target_id = b.id) + (b.link_role IN ('viewer', 'editor')) AS sharedCount
           FROM boards b WHERE b.owner_id = ?`,
      )
      .all(user.id)
      .map((b) => ({ ...b, role: 'owner' }))
    const direct = email
      ? pdb
          .prepare(
            `SELECT ${cols}, s.role, ${ownerNameSql} AS ownerName FROM shares s JOIN boards b ON b.id = s.target_id
             JOIN users u ON u.id = b.owner_id WHERE s.kind = 'board' AND s.email = ? AND b.owner_id != ?`,
          )
          .all(email, user.id)
      : []
    const viaFolder = email
      ? pdb
          .prepare(
            `SELECT ${cols}, s.role, ${ownerNameSql} AS ownerName FROM shares s JOIN boards b ON b.folder_id = s.target_id
             JOIN users u ON u.id = b.owner_id WHERE s.kind = 'folder' AND s.email = ? AND b.owner_id != ?`,
          )
          .all(email, user.id)
      : []
    const sharedFolderIds = new Set(sharedFolders.map((f) => f.id))
    const seen = new Map()
    for (const b of [...viaFolder, ...direct]) {
      const prev = seen.get(b.id)
      const item = { ...b, folderId: sharedFolderIds.has(b.folderId) ? b.folderId : null }
      if (!prev || RANK[b.role] > RANK[prev.role]) seen.set(b.id, { ...item, folderId: prev?.folderId ?? item.folderId })
    }
    return {
      folders: [...folders, ...sharedFolders],
      boards: [...own, ...seen.values()].sort((a, b) => b.updatedAt - a.updatedAt),
    }
  }))

  // Sello de la biblioteca: cambia cuando se crea, edita o borra una pizarra propia o compartida.
  // La lista de pizarras lo consulta cada pocos segundos (es pequeño) y solo se vuelve a pedir entera si cambió.
  app.get('/api/library/rev', requireUser, handle((req) => {
    const email = shareEmail(req.user)
    const own = pdb.prepare('SELECT COUNT(*) n, COALESCE(MAX(updated), 0) m FROM boards WHERE owner_id = ?').get(req.user.id)
    const folders = pdb.prepare('SELECT COUNT(*) n FROM folders WHERE owner_id = ?').get(req.user.id)
    const shared = email
      ? pdb
          .prepare(
            `SELECT COUNT(*) n, COALESCE(MAX(b.updated), 0) m FROM shares s
               JOIN boards b ON (s.kind = 'board' AND b.id = s.target_id) OR (s.kind = 'folder' AND b.folder_id = s.target_id)
              WHERE s.email = ?`,
          )
          .get(email)
      : { n: 0, m: 0 }
    return { rev: [own.n, own.m, folders.n, shared.n, shared.m].join('.') }
  }))

  app.post('/api/folders', requireUser, handle((req) => {
    const name = String(req.body?.name || '').trim().slice(0, 80)
    if (!name) throw new HttpError(400, 'Ponle un nombre a la carpeta.')
    if (pdb.prepare('SELECT COUNT(*) n FROM folders WHERE owner_id = ?').get(req.user.id).n >= MAX_FOLDERS) {
      throw new HttpError(429, `Ya tienes ${MAX_FOLDERS} carpetas, el máximo por cuenta.`)
    }
    const f = { id: newId(), name }
    pdb.prepare('INSERT INTO folders (id, owner_id, name, created) VALUES (?, ?, ?, ?)').run(f.id, req.user.id, name, now())
    return { ...f, role: 'owner' }
  }))

  app.patch('/api/folders/:id', requireUser, handle((req, p) => {
    ownFolder(req.user, p.id)
    const name = String(req.body?.name || '').trim().slice(0, 80)
    if (!name) throw new HttpError(400, 'Ponle un nombre a la carpeta.')
    pdb.prepare('UPDATE folders SET name = ? WHERE id = ?').run(name, p.id)
    return { ok: true }
  }))

  app.delete('/api/folders/:id', requireUser, handle((req, p) => {
    const f = ownFolder(req.user, p.id)
    if (f.general) throw new HttpError(400, 'En «General» se guardan las pizarras sin carpeta, por eso no se puede eliminar. Sí puedes cambiarle el nombre.')
    pdb.prepare('UPDATE boards SET folder_id = NULL WHERE folder_id = ?').run(p.id)
    homeBoards(req.user)
    pdb.prepare("DELETE FROM shares WHERE kind = 'folder' AND target_id = ?").run(p.id)
    pdb.prepare('DELETE FROM folders WHERE id = ?').run(p.id)
    return { ok: true }
  }))

  app.get('/api/boards/:id', optionalUser, handle((req, p) => {
    const user = req.user
    const { board, role } = needBoard(user, p.id, 'viewer')
    const owner = pdb.prepare('SELECT name, email FROM users WHERE id = ?').get(board.owner_id)
    if (role === 'owner' && !board.folder_id) {
      homeBoards(user)
      board.folder_id = generalFolder(user).id
    }
    // La carpeta solo se le dice a quien puede verla: a su dueño o a quien se la compartieron entera.
    const email = shareEmail(user)
    const sees =
      board.folder_id &&
      (role === 'owner' || (email && pdb.prepare("SELECT 1 FROM shares WHERE kind = 'folder' AND target_id = ? AND email = ?").get(board.folder_id, email)))
    const folder = sees ? pdb.prepare('SELECT id, name FROM folders WHERE id = ?').get(board.folder_id) ?? null : null
    return {
      doc: JSON.parse(board.doc),
      role,
      rev: board.rev,
      updatedAt: board.updated,
      folderId: board.folder_id,
      link: linkOpen(board),
      folder: folder ? { ...folder } : null,
      ownerName: owner?.name || owner?.email || '',
    }
  }))

  // Imagen que acompaña al enlace cuando se manda por WhatsApp: lo que hay en la pizarra, no el logo.
  app.put('/api/boards/:id/preview', optionalUser, handle((req, p) => {
    needBoard(req.user, p.id, 'editor')
    const img = req.body?.image
    if (typeof img !== 'string' || !img.startsWith('data:image/jpeg;base64,') || img.length > 700_000) throw new HttpError(400, 'Imagen no válida.')
    pdb.prepare('UPDATE boards SET preview = ? WHERE id = ?').run(img, p.id)
    return { ok: true }
  }))
  // Pública solo si la pizarra tiene activado «cualquiera con el enlace puede ver».
  app.get('/api/boards/:id/preview.jpg', (req, res) => {
    const b = pdb.prepare('SELECT preview, thumb, link_role FROM boards WHERE id = ?').get(req.params.id)
    const m = linkOpen(b) ? /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(b.preview || b.thumb || '') : null
    if (!m) return res.status(404).end()
    res.setHeader('Content-Type', m[1])
    res.setHeader('Cache-Control', 'public, max-age=300')
    res.end(Buffer.from(m[2], 'base64'))
  })

  app.get('/api/boards/:id/rev', optionalUser, handle((req, p) => ({ rev: needBoard(req.user, p.id, 'viewer').board.rev })))

  // Guardar: con cuenta, o sin ella si el dueño compartió el enlace con permiso de edición.
  app.put('/api/boards/:id', optionalUser, handle((req, p) => {
    const b = req.body || {}
    if (!/^[\w-]{6,40}$/.test(p.id)) throw new HttpError(400, 'Identificador de pizarra no válido.')
    if (!b.doc || typeof b.doc !== 'object' || b.doc.v !== 1 || !Array.isArray(b.doc.els)) {
      throw new HttpError(400, 'El documento de la pizarra no tiene el formato esperado.')
    }
    const title = String(b.doc.title || 'Pizarra sin título').slice(0, 200)
    const thumb = typeof b.thumb === 'string' && b.thumb.startsWith('data:image/') && b.thumb.length < 400_000 ? b.thumb : null
    const doc = JSON.stringify({ ...b.doc, id: p.id, title })
    const existing = pdb.prepare('SELECT * FROM boards WHERE id = ?').get(p.id)
    const t = now()
    if (!req.user) {
      if (!existing || boardRole(null, existing) !== 'editor') throw new HttpError(401, 'Inicia sesión para guardar en tu cuenta.')
      // sin cuenta no se admiten pizarras enormes: limita el abuso de un enlace que circula
      if (doc.length > 6_000_000) throw new HttpError(413, 'La pizarra es muy grande para guardarla sin cuenta. Inicia sesión.')
    }
    if (!existing) {
      if (pdb.prepare('SELECT COUNT(*) n FROM boards WHERE owner_id = ?').get(req.user.id).n >= MAX_BOARDS) {
        throw new HttpError(429, `Ya tienes ${MAX_BOARDS} pizarras, el máximo por cuenta.`)
      }
      const folderId = b.folderId ? ownFolder(req.user, b.folderId).id : generalFolder(req.user).id
      pdb
        .prepare('INSERT INTO boards (id, owner_id, folder_id, title, doc, thumb, rev, created, updated) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)')
        .run(p.id, req.user.id, folderId, title, doc, thumb, t, t)
      recordHistory(req.user.id, 'creó pizarra', p.id, title)
      return { rev: 1, updatedAt: t, role: 'owner' }
    }
    const { role } = needBoard(req.user, p.id, 'editor')
    // Quien guarda dice sobre qué versión editó: si otro dispositivo guardó en medio, no se pisa; el cliente une y reintenta.
    if (Number.isInteger(b.baseRev) && b.baseRev !== existing.rev) throw new HttpError(409, 'La pizarra cambió en otro dispositivo.')
    pdb.prepare('UPDATE boards SET title = ?, doc = ?, thumb = COALESCE(?, thumb), rev = rev + 1, updated = ? WHERE id = ?').run(title, doc, thumb, t, p.id)
    return { rev: existing.rev + 1, updatedAt: t, role }
  }))

  app.patch('/api/boards/:id', requireUser, handle((req, p) => {
    needBoard(req.user, p.id, 'owner')
    const b = req.body || {}
    if ('folderId' in b) {
      const folderId = b.folderId ? ownFolder(req.user, b.folderId).id : generalFolder(req.user).id
      pdb.prepare('UPDATE boards SET folder_id = ? WHERE id = ?').run(folderId, p.id)
    }
    if (typeof b.title === 'string' && b.title.trim()) {
      const row = pdb.prepare('SELECT doc FROM boards WHERE id = ?').get(p.id)
      const title = b.title.trim().slice(0, 200)
      pdb.prepare('UPDATE boards SET title = ?, doc = ?, rev = rev + 1, updated = ? WHERE id = ?').run(title, JSON.stringify({ ...JSON.parse(row.doc), title }), now(), p.id)
    }
    return { ok: true }
  }))

  app.delete('/api/boards/:id', requireUser, handle((req, p) => {
    needBoard(req.user, p.id, 'owner')
    pdb.prepare("DELETE FROM shares WHERE kind = 'board' AND target_id = ?").run(p.id)
    pdb.prepare('DELETE FROM boards WHERE id = ?').run(p.id)
    return { ok: true }
  }))

  app.put('/api/boards/:id/link', requireUser, handle((req, p) => {
    needBoard(req.user, p.id, 'owner')
    const role = req.body?.role === 'editor' ? 'editor' : req.body?.role === 'viewer' ? 'viewer' : 'off'
    const on = role !== 'off'
    pdb.prepare('UPDATE boards SET link_role = ? WHERE id = ?').run(role, p.id)
    if (on) recordHistory(req.user.id, 'compartió', p.id, role === 'editor' ? 'Activó el enlace para ver y editar' : 'Activó el enlace de solo lectura')
    return { ok: true }
  }))

  app.get('/api/shares/:kind/:id', requireUser, handle((req, p) => {
    needTarget(req.user, p.kind, p.id)
    const list = pdb
      .prepare(
        `SELECT s.id, s.email, s.role,
                (SELECT NULLIF(u.name, '') FROM users u WHERE lower(u.email) = s.email AND u.email_verified = 1 ORDER BY u.last_login_at DESC LIMIT 1) name
           FROM shares s WHERE s.kind = ? AND s.target_id = ? ORDER BY s.created`,
      )
      .all(p.kind, p.id)
    const link = p.kind === 'board' ? pdb.prepare('SELECT link_role FROM boards WHERE id = ?').get(p.id)?.link_role ?? null : 'off'
    return { shares: list.map((s) => ({ ...s, pending: !s.name })), linkRole: link === 'off' ? null : link === 'editor' ? 'editor' : 'viewer' }
  }))

  app.post('/api/shares/:kind/:id', requireUser, handle((req, p) => {
    needTarget(req.user, p.kind, p.id)
    if (p.kind === 'folder' && ownFolder(req.user, p.id).general) {
      throw new HttpError(400, 'A «General» van todas las pizarras sin carpeta, así que no se comparte entera. Comparte la pizarra, o muévela a otra carpeta y comparte esa.')
    }
    const key = `share:${req.user.id}`
    if (tooManyAttempts(key, 120)) throw new HttpError(429, 'Compartiste muchas veces seguidas. Espera unos minutos.')
    failAttempt(key)
    const email = normEmail(req.body?.email)
    const role = req.body?.role === 'editor' ? 'editor' : 'viewer'
    if (email.length > 254 || !EMAIL_RE.test(email)) throw new HttpError(400, 'Ese correo no parece válido.')
    if (email === normEmail(req.user.email)) throw new HttpError(400, 'Ya es tuya: no hace falta compartirla contigo.')
    pdb
      .prepare(
        'INSERT INTO shares (id, kind, target_id, email, role, created) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(kind, target_id, email) DO UPDATE SET role = excluded.role',
      )
      .run(newId(), p.kind, p.id, email, role, now())
    recordHistory(req.user.id, 'compartió', p.id, `${p.kind === 'folder' ? 'Carpeta' : 'Pizarra'} con ${email} (${role === 'editor' ? 'editor' : 'lector'})`)
    return { ok: true }
  }))

  app.delete('/api/shares/:kind/:id/:shareId', requireUser, handle((req, p) => {
    needTarget(req.user, p.kind, p.id)
    pdb.prepare('DELETE FROM shares WHERE id = ? AND kind = ? AND target_id = ?').run(p.shareId, p.kind, p.id)
    return { ok: true }
  }))

  app.post('/api/latex', requireUser, handle(async (req) => {
    const user = req.user
    // Exportar una pizarra lee un bloque por petición: el tope por hora es amplio; el de gasto lo pone el plan.
    const key = `latex:${user.id}`
    if (tooManyAttempts(key, 240)) throw new HttpError(429, 'Leíste mucha letra seguida. Espera unos minutos y vuelve a intentarlo.')
    const budget = budgetOf(user.id)
    if (budget.left <= 0) {
      throw new HttpError(402, `Llegaste al tope de lectura de letra de tu plan ${budget.label} este mes. Lo demás de la pizarra sigue igual.`)
    }
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body?.image || ''))
    if (!m) throw new HttpError(400, 'Falta la imagen del trazo (PNG).')
    if (m[1].length > 7_000_000) throw new HttpError(413, 'La selección es demasiado grande. Selecciona menos renglones.')
    failAttempt(key)
    const slug = /^[\w-]{6,40}$/.test(String(req.body?.board || '')) ? req.body.board : ''
    // La página de la pizarra donde está la letra: cuenta una vez al mes contra el tope de páginas del plan.
    const pageNo = Number.isInteger(req.body?.page) && req.body.page >= 0 && req.body.page < 10000 ? req.body.page : 0
    const taken = takePage(user.id, slug || 'sin-pizarra', pageNo, budget.pages.cap)
    if (!taken.ok) {
      throw new HttpError(402, `Usaste tus ${budget.pages.cap} páginas del plan ${budget.label} de este mes. Vuelven el ${nextMonthLabel()}; mientras tanto puedes leer con tu propia IA en «Mi IA».`)
    }
    try {
      const { latex, usage } = await toLatex(m[1])
      recordRead({ user, kind: 'latex', slug, source: 'ia', usage })
      return { latex, pages: budgetOf(user.id).pages }
    } catch (e) {
      if (taken.fresh) releasePage(user.id, slug || 'sin-pizarra', pageNo)
      if (e instanceof AiError && e.usage) recordRead({ user, kind: 'latex', slug, source: 'sin lectura', usage: e.usage })
      throw e
    }
  }))
}
