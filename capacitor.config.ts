import type { CapacitorConfig } from '@capacitor/cli'

// JUNTAY_ANDROID_HTTP=1 permite que la app de Android hable con un servidor http:// de tu red local
// mientras desarrollas. No lo actives para publicar: en producción el servidor va por https (juntay.pe).
const lanHttp = process.env.JUNTAY_ANDROID_HTTP === '1'

const config: CapacitorConfig = {
  appId: 'pe.juntay.app',
  appName: 'Juntay',
  webDir: 'dist',
  backgroundColor: '#FBFCFE',
  server: { androidScheme: 'https', cleartext: lanHttp },
  android: { allowMixedContent: lanHttp },
}

export default config
