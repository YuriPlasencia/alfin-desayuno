/**
 * Comprime y redimensiona una imagen en el navegador del cliente antes de subirla.
 * Esto garantiza subidas instantáneas, mínimo consumo de datos móviles y persistencia
 * limpia y ligera dentro de SQLite / copias de seguridad JSON.
 */
/** Foto de perfil: recorte cuadrado centrado, pequeño para que viaje en cada refresco. */
export function squarePhoto(file: File, size = 192, quality = 0.78): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('El archivo seleccionado no es una imagen.'))
      return
    }
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('El formato de la foto no es compatible.'))
    }
    img.onload = () => {
      const side = Math.min(img.width, img.height)
      const canvas = document.createElement('canvas')
      canvas.width = size
      canvas.height = size
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        URL.revokeObjectURL(url)
        reject(new Error('No se pudo preparar la foto.'))
        return
      }
      ctx.fillStyle = '#FFFFFF'
      ctx.fillRect(0, 0, size, size)
      ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size)
      URL.revokeObjectURL(url)
      resolve(canvas.toDataURL('image/jpeg', quality))
    }
    img.src = url
  })
}

export function compressImageFile(file: File, maxDimension = 900, quality = 0.75): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('El archivo seleccionado no es una imagen.'))
      return
    }

    const reader = new FileReader()
    reader.onerror = () => reject(new Error('No se pudo leer la foto seleccionada.'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('El formato de la foto no es compatible.'))
      img.onload = () => {
        let width = img.width
        let height = img.height

        if (width > maxDimension || height > maxDimension) {
          const ratio = Math.min(maxDimension / width, maxDimension / height)
          width = Math.round(width * ratio)
          height = Math.round(height * ratio)
        }

        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height

        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve(String(reader.result))
          return
        }

        // Fondo blanco para evitar fondos negros en PNG transparentes al exportar a JPEG
        ctx.fillStyle = '#FFFFFF'
        ctx.fillRect(0, 0, width, height)
        ctx.drawImage(img, 0, 0, width, height)

        const compressed = canvas.toDataURL('image/jpeg', quality)
        resolve(compressed)
      }
      img.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  })
}

/**
 * Instante real en que se tomó la foto (ISO UTC): primero busca la fecha EXIF original en la cabecera
 * del JPEG antes de comprimirlo en canvas; si no la trae, usa `file.lastModified`.
 */
export async function fileTakenAt(file: File): Promise<string> {
  const minMs = Date.UTC(2020, 0, 1)
  const maxMs = Date.now() + 48 * 3_600_000
  if (file.type === 'image/jpeg' || /\.jpe?g$/i.test(file.name)) {
    try {
      const buf = await file.slice(0, 65536).arrayBuffer()
      const ascii = new TextDecoder('latin1').decode(buf)
      const m = /\b(20\d{2}):(0[1-9]|1[0-2]):([0-3]\d) ([01]\d|2[0-3]):([0-5]\d):([0-5]\d)\b/.exec(ascii)
      if (m) {
        const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]))
        const ms = dt.getTime()
        if (Number.isFinite(ms) && ms >= minMs && ms <= maxMs) return dt.toISOString()
      }
    } catch {
      /* seguimos con lastModified */
    }
  }
  const mod = Number(file.lastModified)
  return Number.isFinite(mod) && mod >= minMs && mod <= maxMs ? new Date(mod).toISOString() : ''
}
