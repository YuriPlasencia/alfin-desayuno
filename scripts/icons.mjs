// Genera los iconos del lanzador de Android a partir del logo de bloques de Juntay
// (logo/juntay-bloques-icono.svg). Los de la web los genera scripts/make-icons.py. Uso: npm run icons
import sharp from 'sharp'
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const svg = await readFile(path.join(root, 'logo/juntay-bloques-icono.svg'))
const BG = '#12205a' // el azul oscuro del logo
const png = (size, file) => sharp(svg, { density: 384 }).resize(size, size).png().toFile(file)

const res = path.join(root, 'android/app/src/main/res')
if (!existsSync(res)) {
  console.log('No hay proyecto android/: nada que generar.')
  process.exit(0)
}
// El primer plano adaptable deja margen: Android recorta el icono con la forma del lanzador.
const foreground = (size, file) => {
  const inner = Math.round(size * 0.72)
  const pad = Math.round(size * 0.14)
  return sharp(svg, { density: 384 })
    .resize(inner, inner)
    .extend({ top: pad, bottom: size - inner - pad, left: pad, right: size - inner - pad, background: BG })
    .png()
    .toFile(file)
}
for (const [dpi, s] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]]) {
  const dir = path.join(res, 'mipmap-' + dpi)
  await png(s, path.join(dir, 'ic_launcher.png'))
  await png(s, path.join(dir, 'ic_launcher_round.png'))
  await foreground(Math.round(s * 2.25), path.join(dir, 'ic_launcher_foreground.png'))
}
await writeFile(
  path.join(res, 'values/ic_launcher_background.xml'),
  `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${BG}</color>\n</resources>\n`,
)
console.log('Iconos de Android en android/app/src/main/res/')
