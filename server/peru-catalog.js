/*
 * Catálogo de comercios, apps, bancos, billeteras, pasarelas y servicios en el Perú.
 * Sirve para tres cosas a la vez:
 * 1) Buscar sus recibos y constancias directamente en Gmail por dominio/remitente (sin depender solo de palabras sueltas).
 * 2) Reconocer el nombre comercial limpio a partir de razones sociales («SUPERMERCADOS PERUANOS», «DELOSI», «TIENDAS TAMBO»),
 *    glosas de tarjeta/pasarela («DLO*UBER», «IZIPAY*...», «NIUBIZ*...», «MERPAGO*...») o RUC en boletas SUNAT.
 * 3) Asignar de inmediato la categoría correcta de gasto en Juntay.
 */

export const PERU_MERCHANTS = [
  // --- Movilidad, taxis, peajes y viajes ---
  {
    brand: 'Uber Eats',
    category: 'Restaurantes y delivery',
    words: ['uber eats', 'ubereats', 'dlo*ubereats', 'payu*ubereats'],
    domains: [],
  },
  {
    brand: 'Uber',
    category: 'Transporte',
    words: ['uber', 'uberbv', 'ubertrip', 'uber *trip', 'uberperu', 'dlo*uber', 'payu*uber', 'dlc*uber'],
    domains: ['uber.com'],
  },
  {
    brand: 'Cabify',
    category: 'Transporte',
    words: ['cabify', 'maxi mobility'],
    domains: ['cabify.com'],
    ruc: ['20600860095'],
  },
  {
    brand: 'DiDi',
    category: 'Transporte',
    words: [' didi ', 'didiglobal', 'didi mobility', 'didi peru', 'dlo*didi'],
    domains: ['didiglobal.com', 'didi-rider.com'],
  },
  {
    brand: 'inDrive',
    category: 'Transporte',
    words: ['indrive', 'indriver'],
    domains: ['indrive.com'],
  },
  {
    brand: 'Yango',
    category: 'Transporte',
    words: ['yango'],
    domains: ['yango.com'],
  },
  {
    brand: 'Satelital',
    category: 'Transporte',
    words: ['taxi satelital', '3555555'],
    domains: ['3555555satelital.com'],
  },
  {
    brand: 'TuRuta',
    category: 'Transporte',
    words: ['turuta'],
    domains: ['turuta.pe'],
  },
  {
    brand: 'Lima Expresa',
    category: 'Transporte',
    words: ['lima expresa', 'pex peru', 'recarga pex'],
    domains: ['limaexpresa.pe', 'pex.com.pe'],
    ruc: ['20523699636'],
  },
  {
    brand: 'Rutas de Lima',
    category: 'Transporte',
    words: ['rutas de lima', 'e-pass', 'epass'],
    domains: ['rutasdelima.pe', 'epass.pe'],
    ruc: ['20550372640'],
  },
  {
    brand: 'Primax',
    category: 'Transporte',
    words: ['primax', 'coesti'],
    domains: ['primax.com.pe', 'listo.com.pe'],
    ruc: ['20512065190', '20100003431'],
  },
  {
    brand: 'Repsol',
    category: 'Transporte',
    words: ['repsol', 'recosac'],
    domains: ['repsol.com'],
    ruc: ['20503840121'],
  },
  {
    brand: 'Petroperú',
    category: 'Transporte',
    words: ['petroperu'],
    domains: [],
  },
  {
    brand: 'Pecsa',
    category: 'Transporte',
    words: ['pecsa'],
    domains: [],
  },
  {
    brand: 'LATAM Airlines',
    category: 'Transporte',
    words: ['latam airlines', 'latam.com', 'lan peru'],
    domains: ['latam.com', 'latamairlines.com'],
    ruc: ['20341841357'],
  },
  {
    brand: 'Sky Airline',
    category: 'Transporte',
    words: ['sky airline', 'skyairline'],
    domains: ['skyairline.com'],
    ruc: ['20603446543'],
  },
  {
    brand: 'JetSMART',
    category: 'Transporte',
    words: ['jetsmart'],
    domains: ['jetsmart.com'],
  },
  {
    brand: 'Cruz del Sur',
    category: 'Transporte',
    words: ['cruz del sur'],
    domains: ['cruzdelsur.com.pe'],
    ruc: ['20100227461'],
  },
  {
    brand: 'Oltursa',
    category: 'Transporte',
    words: ['oltursa'],
    domains: ['oltursa.pe'],
  },
  {
    brand: 'Movil Bus',
    category: 'Transporte',
    words: ['movil bus', 'movilbus'],
    domains: ['movilbus.pe'],
  },
  {
    brand: 'redBus',
    category: 'Transporte',
    words: ['redbus'],
    domains: ['redbus.pe', 'redbus.com'],
  },

  // --- Delivery, restaurantes, cafeterías y fast food ---
  {
    brand: 'Rappi',
    category: 'Restaurantes y delivery',
    words: ['rappi', 'dlo*rappi', 'payu*rappi'],
    domains: ['rappi.com', 'rappiglobal.com'],
    ruc: ['20602985971'],
  },
  {
    brand: 'PedidosYa',
    category: 'Restaurantes y delivery',
    words: ['pedidosya', 'pedidos ya', 'glovo'],
    domains: ['pedidosya.com'],
    ruc: ['20600819931'],
  },
  {
    brand: 'Starbucks',
    category: 'Restaurantes y delivery',
    words: ['starbucks', 'lasino'],
    domains: ['starbucks.pe', 'starbucks.com'],
    ruc: ['20505292082'],
  },
  {
    brand: 'Juan Valdez',
    category: 'Restaurantes y delivery',
    words: ['juan valdez'],
    domains: ['juanvaldezcafe.com'],
  },
  {
    brand: 'San Antonio',
    category: 'Restaurantes y delivery',
    words: ['pasteleria san antonio', 'panaderia san antonio', 'san antonio'],
    domains: ['sanantonio.com.pe'],
    ruc: ['20100125030'],
  },
  {
    brand: 'KFC',
    category: 'Restaurantes y delivery',
    words: ['kfc', 'kentucky fried', 'delosi'],
    domains: ['kfc.com.pe'],
    ruc: ['20100123339'],
  },
  {
    brand: 'Bembos',
    category: 'Restaurantes y delivery',
    words: ['bembos'],
    domains: ['bembos.com.pe'],
    ruc: ['20545696295'],
  },
  {
    brand: "McDonald's",
    category: 'Restaurantes y delivery',
    words: ['mcdonald', 'arcos dorados'],
    domains: ['mcdonalds.com.pe'],
    ruc: ['20298674611'],
  },
  {
    brand: 'Burger King',
    category: 'Restaurantes y delivery',
    words: ['burger king', 'sigdelo'],
    domains: ['burgerking.pe'],
  },
  {
    brand: 'Popeyes',
    category: 'Restaurantes y delivery',
    words: ['popeyes', 'ng restaurants'],
    domains: ['popeyes.com.pe'],
    ruc: ['20536557858'],
  },
  {
    brand: 'Papa Johns',
    category: 'Restaurantes y delivery',
    words: ['papa john'],
    domains: ['papajohns.com.pe'],
  },
  {
    brand: 'Pizza Hut',
    category: 'Restaurantes y delivery',
    words: ['pizza hut'],
    domains: ['pizzahut.com.pe'],
  },
  {
    brand: "Domino's Pizza",
    category: 'Restaurantes y delivery',
    words: ['dominos', 'domino s'],
    domains: ['dominos.com.pe'],
  },
  {
    brand: 'Little Caesars',
    category: 'Restaurantes y delivery',
    words: ['little caesars'],
    domains: [],
  },
  {
    brand: 'Chinawok',
    category: 'Restaurantes y delivery',
    words: ['chinawok', 'china wok'],
    domains: ['chinawok.com.pe'],
  },
  {
    brand: 'Don Belisario',
    category: 'Restaurantes y delivery',
    words: ['don belisario'],
    domains: ['donbelisario.com.pe'],
  },
  {
    brand: 'Pardos Chicken',
    category: 'Restaurantes y delivery',
    words: ['pardos chicken', 'pardos'],
    domains: ['pardoschicken.pe'],
  },
  {
    brand: "Norky's",
    category: 'Restaurantes y delivery',
    words: ['norkys', 'norky s'],
    domains: ['norkys.pe'],
  },
  {
    brand: "Roky's",
    category: 'Restaurantes y delivery',
    words: ['rokys', 'roky s'],
    domains: ['rokys.com'],
  },
  {
    brand: 'Mediterráneo',
    category: 'Restaurantes y delivery',
    words: ['polleria mediterraneo', 'mediterraneo chicken'],
    domains: ['mediterraneo.com'],
  },
  {
    brand: "Chili's",
    category: 'Restaurantes y delivery',
    words: ['chilis', 'chili s'],
    domains: ['chilis.pe'],
  },
  {
    brand: 'Madam Tusan',
    category: 'Restaurantes y delivery',
    words: ['madam tusan'],
    domains: ['madamtusan.pe'],
  },
  {
    brand: 'Fridays',
    category: 'Restaurantes y delivery',
    words: ['tgi fridays', 'fridays'],
    domains: ['fridaysperu.com'],
  },

  // --- Supermercados, conveniencia y mayoristas ---
  {
    brand: 'Plaza Vea',
    category: 'Supermercado',
    words: ['plaza vea', 'plazavea', 'supermercados peruanos'],
    domains: ['plazavea.com.pe', 'spsa.pe'],
    ruc: ['20100070970'],
  },
  {
    brand: 'Vivanda',
    category: 'Supermercado',
    words: ['vivanda'],
    domains: ['vivanda.com.pe'],
  },
  {
    brand: 'Mass',
    category: 'Supermercado',
    words: ['tiendas mass', ' mass '],
    domains: ['tiendasmass.com.pe'],
  },
  {
    brand: 'Makro',
    category: 'Supermercado',
    words: ['makro'],
    domains: ['makro.plazavea.com.pe'],
    ruc: ['20492092313'],
  },
  {
    brand: 'Tottus',
    category: 'Supermercado',
    words: ['tottus', 'hipermercados tottus'],
    domains: ['tottus.com.pe', 'tottus.falabella.com.pe'],
    ruc: ['20508565934'],
  },
  {
    brand: 'Wong',
    category: 'Supermercado',
    words: ['wong', 'cencosud retail'],
    domains: ['wong.pe'],
    ruc: ['20109072177'],
  },
  {
    brand: 'Metro',
    category: 'Supermercado',
    words: ['metro', 'cencosud'],
    domains: ['metro.pe'],
  },
  {
    brand: 'Tambo',
    category: 'Supermercado',
    words: ['tambo', 'tiendas tambo', 'lindcorp'],
    domains: ['tambo.pe'],
    ruc: ['20600046240'],
  },
  {
    brand: 'Oxxo',
    category: 'Supermercado',
    words: ['oxxo', 'cadena comercio peru'],
    domains: ['oxxo.pe'],
    ruc: ['20602775569'],
  },
  {
    brand: 'Listo!',
    category: 'Supermercado',
    words: ['tiendas listo', 'listo!'],
    domains: [],
  },
  {
    brand: 'Spid',
    category: 'Supermercado',
    words: ['spid '],
    domains: ['spid.pe'],
  },
  {
    brand: 'Franco',
    category: 'Supermercado',
    words: ['supermercados franco', 'franco'],
    domains: [],
  },
  {
    brand: 'Vega',
    category: 'Supermercado',
    words: ['corporacion vega', 'supermayorista vega'],
    domains: ['vega.pe'],
  },
  {
    brand: 'Precio Uno',
    category: 'Supermercado',
    words: ['precio uno', 'preciouno'],
    domains: [],
  },

  // --- Salud, farmacias, clínicas y seguros ---
  {
    brand: 'Inkafarma',
    category: 'Salud',
    words: ['inkafarma', 'inretail pharma', 'boticas ip'],
    domains: ['inkafarma.pe'],
    ruc: ['20331066703', '20608430301'],
  },
  {
    brand: 'Mifarma',
    category: 'Salud',
    words: ['mifarma', 'quimica suiza'],
    domains: ['mifarma.com.pe'],
    ruc: ['20512002090'],
  },
  {
    brand: 'Boticas Perú',
    category: 'Salud',
    words: ['boticas peru'],
    domains: ['boticasperu.pe'],
  },
  {
    brand: 'Boticas y Salud',
    category: 'Salud',
    words: ['boticas y salud'],
    domains: ['boticasysalud.com'],
  },
  {
    brand: 'Farmacia Universal',
    category: 'Salud',
    words: ['farmacia universal'],
    domains: ['farmaciauniversal.com'],
  },
  {
    brand: 'Aruma',
    category: 'Salud',
    words: ['aruma'],
    domains: ['aruma.pe'],
  },
  {
    brand: 'Clínica Internacional',
    category: 'Salud',
    words: ['clinica internacional'],
    domains: ['clinicainternacional.com.pe'],
  },
  {
    brand: 'SANNA',
    category: 'Salud',
    words: ['sanna', 'clinica san borja', 'clinica el golf'],
    domains: ['sanna.pe'],
  },
  {
    brand: 'Auna',
    category: 'Salud',
    words: ['auna', 'clinica delgado', 'oncosalud'],
    domains: ['auna.org', 'oncosalud.pe'],
  },
  {
    brand: 'Clínica Ricardo Palma',
    category: 'Salud',
    words: ['clinica ricardo palma'],
    domains: ['crp.com.pe'],
  },
  {
    brand: 'Rimac Seguros',
    category: 'Salud',
    words: ['rimac seguros', 'rimac eps'],
    domains: ['rimac.com'],
  },
  {
    brand: 'Pacífico Seguros',
    category: 'Salud',
    words: ['pacifico seguros', 'pacifico salud'],
    domains: ['pacifico.com.pe'],
  },
  {
    brand: 'Mapfre',
    category: 'Salud',
    words: ['mapfre'],
    domains: ['mapfre.com.pe'],
  },
  {
    brand: 'La Positiva',
    category: 'Salud',
    words: ['la positiva'],
    domains: ['lapositiva.com.pe'],
  },

  // --- Ropa, calzado y tiendas por departamento ---
  {
    brand: 'Saga Falabella',
    category: 'Ropa y calzado',
    words: ['falabella', 'saga falabella'],
    domains: ['falabella.com.pe', 'falabella.com'],
    ruc: ['20100128056'],
  },
  {
    brand: 'Ripley',
    category: 'Ropa y calzado',
    words: ['ripley', 'tiendas ripley'],
    domains: ['ripley.com.pe'],
    ruc: ['20337564373'],
  },
  {
    brand: 'Oechsle',
    category: 'Ropa y calzado',
    words: ['oechsle', 'tiendas peruanas'],
    domains: ['oechsle.pe'],
    ruc: ['20493020618'],
  },
  {
    brand: 'Estilos',
    category: 'Ropa y calzado',
    words: ['tiendas estilos'],
    domains: ['estilos.com.pe'],
  },
  {
    brand: 'Zara',
    category: 'Ropa y calzado',
    words: ['zara '],
    domains: ['zara.com'],
  },
  {
    brand: 'H&M',
    category: 'Ropa y calzado',
    words: ['h&m', 'hennes'],
    domains: ['hm.com'],
  },
  {
    brand: 'Adidas',
    category: 'Ropa y calzado',
    words: ['adidas'],
    domains: ['adidas.pe'],
  },
  {
    brand: 'Nike',
    category: 'Ropa y calzado',
    words: ['nike '],
    domains: ['nike.com.pe'],
  },
  {
    brand: 'Marathon',
    category: 'Ropa y calzado',
    words: ['marathon sports', 'marathon'],
    domains: ['marathon.store'],
  },
  {
    brand: 'Platanitos',
    category: 'Ropa y calzado',
    words: ['platanitos'],
    domains: ['platanitos.com'],
  },
  {
    brand: 'Bata',
    category: 'Ropa y calzado',
    words: ['bata '],
    domains: ['bata.pe'],
  },

  // --- Hogar, servicios básicos, telecomunicaciones y ferreterías ---
  {
    brand: 'Sodimac',
    category: 'Vivienda y servicios',
    words: ['sodimac', 'maestro peru'],
    domains: ['sodimac.com.pe'],
    ruc: ['20389230724'],
  },
  {
    brand: 'Promart',
    category: 'Vivienda y servicios',
    words: ['promart', 'homecenters peruanos'],
    domains: ['promart.pe'],
    ruc: ['20536557858'],
  },
  {
    brand: 'Movistar',
    category: 'Vivienda y servicios',
    words: ['movistar', 'telefonica del peru'],
    domains: ['movistar.com.pe', 'telefonica.com'],
    ruc: ['20100017491'],
  },
  {
    brand: 'Claro',
    category: 'Vivienda y servicios',
    words: ['claro peru', 'america movil', 'mi claro'],
    domains: ['claro.com.pe'],
    ruc: ['20467534026'],
  },
  {
    brand: 'Entel',
    category: 'Vivienda y servicios',
    words: ['entel peru', 'entel'],
    domains: ['entel.pe'],
    ruc: ['20106897914'],
  },
  {
    brand: 'Bitel',
    category: 'Vivienda y servicios',
    words: ['bitel', 'viettel'],
    domains: ['bitel.com.pe'],
  },
  {
    brand: 'Win',
    category: 'Vivienda y servicios',
    words: ['win internet', 'wi-net'],
    domains: ['win.pe'],
  },
  {
    brand: 'Luz del Sur',
    category: 'Vivienda y servicios',
    words: ['luz del sur'],
    domains: ['luzdelsur.com.pe', 'luzdelsur.pe'],
    ruc: ['20331898008'],
  },
  {
    brand: 'Pluz Energía',
    category: 'Vivienda y servicios',
    words: ['pluz energia', 'enel distribucion', 'edelnotes', 'edelnor'],
    domains: ['pluz.pe', 'enel.pe'],
    ruc: ['20269985900'],
  },
  {
    brand: 'Sedapal',
    category: 'Vivienda y servicios',
    words: ['sedapal'],
    domains: ['sedapal.com.pe'],
    ruc: ['20100152356'],
  },
  {
    brand: 'Cálidda',
    category: 'Vivienda y servicios',
    words: ['calidda', 'gas natural de lima'],
    domains: ['calidda.com.pe'],
    ruc: ['20503758114'],
  },

  // --- Tecnología y comercios varios ---
  {
    brand: 'Mercado Libre',
    category: 'Otros',
    words: ['mercado libre', 'mercadolibre'],
    domains: ['mercadolibre.com.pe', 'mercadolibre.com'],
  },
  {
    brand: 'Amazon Web Services',
    category: 'Otros',
    words: ['amazon web services', 'aws.amazon.com', 'aws EMEA', 'aws service'],
    domains: ['email.amazon.com'],
  },
  {
    brand: 'Amazon',
    category: 'Otros',
    words: ['amazon.com', 'amazon.es', 'amzn mktp', 'amzn digital', 'audible'],
    domains: ['amazon.com', 'amazon.es', 'amazon.com.mx'],
  },
  {
    brand: 'AliExpress',
    category: 'Otros',
    words: ['aliexpress', 'alibaba'],
    domains: ['aliexpress.com'],
  },
  {
    brand: 'Temu',
    category: 'Otros',
    words: ['temu.com', 'temu '],
    domains: ['temu.com'],
  },
  {
    brand: 'Hiraoka',
    category: 'Otros',
    words: ['hiraoka'],
    domains: ['hiraoka.com.pe'],
  },
  {
    brand: 'Coolbox',
    category: 'Otros',
    words: ['coolbox', 'rash peru'],
    domains: ['coolbox.pe'],
  },
  {
    brand: 'iShop',
    category: 'Otros',
    words: ['ishop'],
    domains: ['tiendasishop.com'],
  },
  {
    brand: 'Tai Loy',
    category: 'Educación',
    words: ['tai loy', 'tailoy'],
    domains: ['tailoy.com.pe'],
  },

  // --- Educación ---
  {
    brand: 'ICPNA',
    category: 'Educación',
    words: ['icpna'],
    domains: ['icpna.edu.pe'],
  },
  {
    brand: 'Británico',
    category: 'Educación',
    words: ['britanico'],
    domains: ['britanico.edu.pe'],
  },
  {
    brand: 'UPC',
    category: 'Educación',
    words: ['universidad peruana de ciencias'],
    domains: ['upc.edu.pe'],
  },
  {
    brand: 'PUCP',
    category: 'Educación',
    words: ['pontificia universidad catolica'],
    domains: ['pucp.edu.pe'],
  },
  {
    brand: 'Platzi',
    category: 'Educación',
    words: ['platzi'],
    domains: ['platzi.com'],
  },
  {
    brand: 'Udemy',
    category: 'Educación',
    words: ['udemy'],
    domains: ['udemy.com'],
  },

  // --- Entretenimiento, cine, eventos y suscripciones digitales ---
  {
    brand: 'Cineplanet',
    category: 'Entretenimiento',
    words: ['cineplanet', 'cineplex'],
    domains: ['cineplanet.com.pe'],
    ruc: ['20429683581'],
  },
  {
    brand: 'Cinemark',
    category: 'Entretenimiento',
    words: ['cinemark'],
    domains: ['cinemark-peru.com'],
  },
  {
    brand: 'Cinépolis',
    category: 'Entretenimiento',
    words: ['cinepolis'],
    domains: ['cinepolis.com.pe'],
  },
  {
    brand: 'Joinnus',
    category: 'Entretenimiento',
    words: ['joinnus'],
    domains: ['joinnus.com'],
  },
  {
    brand: 'Teleticket',
    category: 'Entretenimiento',
    words: ['teleticket'],
    domains: ['teleticket.com.pe'],
  },
  {
    brand: 'Ticketmaster',
    category: 'Entretenimiento',
    words: ['ticketmaster'],
    domains: ['ticketmaster.pe'],
  },
  {
    brand: 'Netflix',
    category: 'Entretenimiento',
    words: ['netflix'],
    domains: ['netflix.com'],
  },
  {
    brand: 'Spotify',
    category: 'Entretenimiento',
    words: ['spotify'],
    domains: ['spotify.com'],
  },
  {
    brand: 'YouTube',
    category: 'Entretenimiento',
    words: ['youtube premium', 'youtube music', 'google*youtube'],
    domains: ['youtube.com'],
  },
  {
    brand: 'Google',
    category: 'Otros',
    words: [
      'google ai ultra',
      'google ai pro',
      'google one',
      'google workspace',
      'google cloud',
      'google play',
      'google llc',
      'google *',
      'gsuite',
    ],
    domains: [],
    senders: [
      'googleplay-noreply@google.com',
      'payments-noreply@google.com',
      'cloudplatform-noreply@google.com',
      'workspace-noreply@google.com',
    ],
  },
  {
    brand: 'Apple',
    category: 'Entretenimiento',
    words: ['apple.com/bill', 'itunes.com'],
    domains: ['email.apple.com', 'insideapple.apple.com'],
  },
  {
    brand: 'Disney+',
    category: 'Entretenimiento',
    words: ['disney plus', 'disney+'],
    domains: ['disneyplus.com'],
  },
  {
    brand: 'Max',
    category: 'Entretenimiento',
    words: ['hbomax', 'max.com'],
    domains: ['max.com'],
  },
  {
    brand: 'Prime Video',
    category: 'Entretenimiento',
    words: ['prime video', 'amazon prime video'],
    domains: ['primevideo.com'],
  },
  {
    brand: 'Anthropic',
    category: 'Otros',
    words: ['anthropic', 'claude pro', 'claude max', 'claude team', 'claude.ai'],
    domains: ['anthropic.com', 'mail.anthropic.com'],
  },
  {
    brand: 'OpenAI',
    category: 'Otros',
    words: ['openai', 'chatgpt'],
    domains: ['openai.com', 'tm.openai.com'],
  },
  {
    brand: 'GitHub',
    category: 'Otros',
    words: ['github'],
    domains: ['github.com'],
  },
  {
    brand: 'Cursor',
    category: 'Otros',
    words: ['cursor, inc', 'anysphere', 'cursor pro'],
    domains: ['cursor.com', 'anysphere.inc'],
  },
  {
    brand: 'Microsoft',
    category: 'Otros',
    words: ['microsoft 365', 'microsoft*office', 'microsoft store', 'azure'],
    domains: ['microsoft.com', 'accountprotection.microsoft.com'],
  },
  {
    brand: 'Vultr',
    category: 'Otros',
    words: ['vultr', 'vultr.com', 'constant company'],
    domains: ['vultr.com'],
  },
  {
    brand: 'Render',
    category: 'Otros',
    words: ['render.com', 'render services', 'from render'],
    domains: ['render.com'],
  },
  {
    brand: 'Vercel',
    category: 'Otros',
    words: ['vercel', 'vercel inc'],
    domains: ['vercel.com'],
  },
  {
    brand: 'Cloudflare',
    category: 'Otros',
    words: ['cloudflare'],
    domains: ['cloudflare.com'],
  },
  {
    brand: 'DigitalOcean',
    category: 'Otros',
    words: ['digitalocean'],
    domains: ['digitalocean.com'],
  },
  {
    brand: 'Supabase',
    category: 'Otros',
    words: ['supabase'],
    domains: ['supabase.io', 'supabase.com'],
  },
  {
    brand: 'Railway',
    category: 'Otros',
    words: ['railway corp', 'railway.app'],
    domains: ['railway.app'],
  },
  {
    brand: 'Canva',
    category: 'Otros',
    words: ['canva'],
    domains: ['canva.com'],
  },
]

/**
 * Dominios de bancos, billeteras y pasarelas de pago en el Perú cuyos correos son avisos de pago.
 * Se suman a los dominios de comercios para que Gmail los encuentre todos sin perder ninguno.
 */
export const PERU_FINANCIAL_DOMAINS = [
  // Bancos y cajas
  'bcp.com.pe',
  'notificacionesbcp.com.pe',
  'viabcp.com',
  'viabcp.com.pe',
  'yape.com.pe',
  'interbank.pe',
  'interbank.com.pe',
  'netinterbank.com.pe',
  'bbva.com',
  'bbva.pe',
  'scotiabank.com.pe',
  'banbif.com.pe',
  'pichincha.pe',
  'bancofalabella.pe',
  'bancoripley.com.pe',
  'alfinbanco.pe',
  'mibanco.com.pe',
  'crediscotia.com.pe',
  'tarjetaoh.pe',
  'agora.pe',
  'ligo.pe',
  'prexpe.com.pe',
  'global66.com',
  'cajaarequipa.pe',
  'cajahuancayo.com.pe',
  'cajapiura.pe',
  'cajacusco.com.pe',
  // Pasarelas y facturación electrónica
  'izipay.pe',
  'niubiz.com.pe',
  'culqi.com',
  'mercadopago.com',
  'mercadopago.com.pe',
  'pagoefectivo.pe',
  'kashio.net',
  'kushkipagos.com',
  'dlocal.com',
  'payulatam.com',
  'paypal.com',
  'stripe.com',
  'sunat.gob.pe',
  'nubefact.com',
  'efact.pe',
  'bizlinks.com.pe',
  'paperless.com.pe',
  'acepta.pe',
]

/**
 * Grupos de remitentes/dominios para consultar la API de Gmail sin superar el límite de longitud de `q`
 * (~1800 caracteres seguros por consulta).
 */
export function buildDomainQueryChunks(maxChars = 1400) {
  const allSenders = [
    ...new Set([
      ...PERU_FINANCIAL_DOMAINS,
      ...PERU_MERCHANTS.flatMap((m) => m.domains || []).filter((d) => d && d !== 'google.com' && d !== 'accountprotection.microsoft.com'),
      ...PERU_MERCHANTS.flatMap((m) => m.senders || []).filter(Boolean),
    ]),
  ]
  const chunks = []
  let current = []
  let len = 0
  for (const sender of allSenders) {
    const piece = `from:${sender}`
    if (current.length && len + piece.length + 4 > maxChars) {
      chunks.push(`(${current.join(' OR ')})`)
      current = [piece]
      len = piece.length
    } else {
      current.push(piece)
      len += piece.length + 4
    }
  }
  if (current.length) chunks.push(`(${current.join(' OR ')})`)
  return chunks
}
