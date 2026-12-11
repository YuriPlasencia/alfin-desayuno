import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))

/** Carpeta de la base (en Render, el disco montado en /data). */
export const DATA_DIR = process.env.DATA_DIR || path.join(here, '..', 'data')
fs.mkdirSync(DATA_DIR, { recursive: true })

export const nowIso = () => new Date().toISOString()

export function plain(row) {
  return row ? { ...row } : row
}
