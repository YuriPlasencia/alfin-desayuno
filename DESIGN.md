---
name: Juntay
description: Juntay, pizarra 2D/3D para profesores de ciencias, sobre una hoja milimetrada cuyo rayado guía la mano.
colors:
  paper: "#FBFCFE"
  n1: "#F3F5F9"
  n2: "#E6EAF1"
  seam: "#D9DEE8"
  n4: "#A9B1C2"
  mute: "#5B6478"
  n6: "#2A3040"
  ink: "#10131A"
  blue: "#18327E"
  blue-hi: "#223F96"
  blue-lo: "#122764"
  on-blue: "#C9D3F2"
  on-blue-dim: "#A9B8E8"
  grid: "#F0642A"
  grid-text: "#C2470E"
  grid-deep: "#8F3208"
  tint: "#FDEEE6"
  tint-seam: "#F6B899"
  hoja-negra: "#16181D"
  hoja-verde: "#1E4636"
  laser: "#F03030"
  tinta-negro: "#10131A"
  tinta-azul: "#1F3FBF"
  tinta-rojo: "#D7263D"
  tinta-verde: "#1B8A5A"
  tinta-naranja: "#E8590C"
  tinta-violeta: "#7B2CBF"
  tinta-tiza: "#F4F5F7"
typography:
  headline:
    fontFamily: "'Atkinson Hyperlegible Next Variable', 'Atkinson Hyperlegible Next', system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 680
    lineHeight: 1.4
    letterSpacing: "-0.01em"
  title:
    fontFamily: "'Atkinson Hyperlegible Next Variable', 'Atkinson Hyperlegible Next', system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 650
    lineHeight: 1.4
  body:
    fontFamily: "'Atkinson Hyperlegible Next Variable', 'Atkinson Hyperlegible Next', system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.4
  label:
    fontFamily: "'Atkinson Hyperlegible Next Variable', 'Atkinson Hyperlegible Next', system-ui, sans-serif"
    fontSize: "13.5px"
    fontWeight: 560
    lineHeight: 1.4
  caption:
    fontFamily: "'Atkinson Hyperlegible Next Variable', 'Atkinson Hyperlegible Next', system-ui, sans-serif"
    fontSize: "12.5px"
    fontWeight: 600
    lineHeight: 1.4
  measure:
    fontFamily: "'Atkinson Hyperlegible Mono', ui-monospace, 'Cascadia Mono', Consolas, monospace"
    fontSize: "12.5px"
    fontWeight: 400
    lineHeight: 1.4
    fontFeature: "tnum"
  ruler:
    fontFamily: "'Atkinson Hyperlegible Mono', ui-monospace, monospace"
    fontSize: "10px"
    fontWeight: 500
rounded:
  r: "4px"
  inner: "3px"
  mark: "2px"
spacing:
  "2": "2px"
  "4": "4px"
  "8": "8px"
  "12": "12px"
  "16": "16px"
  "20": "20px"
  "28": "28px"
  mm: "4px"
  hit: "32px"
  hit-coarse: "44px"
  ruler: "24px"
  topbar: "48px"
  rail: "56px"
components:
  button:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.r}"
    padding: "0 12px"
    height: "{spacing.hit}"
  button-hover:
    backgroundColor: "{colors.n1}"
  button-active:
    backgroundColor: "{colors.n2}"
  button-primary:
    backgroundColor: "{colors.blue}"
    textColor: "#fff"
    typography: "{typography.label}"
    rounded: "{rounded.r}"
    padding: "0 12px"
    height: "{spacing.hit}"
  button-primary-hover:
    backgroundColor: "{colors.blue-hi}"
  button-primary-active:
    backgroundColor: "{colors.blue-lo}"
  button-quiet:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.r}"
    padding: "0 12px"
    height: "{spacing.hit}"
  button-quiet-hover:
    backgroundColor: "{colors.n2}"
  button-accent:
    backgroundColor: "{colors.tint}"
    textColor: "{colors.grid-deep}"
    rounded: "{rounded.r}"
    padding: "0 12px"
    height: "{spacing.hit}"
  button-danger:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.r}"
    padding: "0 12px"
    height: "{spacing.hit}"
  button-danger-hover:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
  icon-button:
    textColor: "{colors.n6}"
    rounded: "{rounded.r}"
    size: "{spacing.hit}"
  icon-button-hover:
    backgroundColor: "{colors.n2}"
  input:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.r}"
    padding: "0 8px"
    height: "{spacing.hit}"
  segmented:
    backgroundColor: "{colors.n1}"
    textColor: "{colors.n6}"
    rounded: "{rounded.r}"
    padding: "2px"
  segmented-on:
    backgroundColor: "{colors.blue}"
    textColor: "#fff"
    rounded: "{rounded.inner}"
    padding: "0 12px"
  rail:
    backgroundColor: "{colors.blue}"
    textColor: "{colors.on-blue}"
    width: "{spacing.rail}"
  rail-button:
    textColor: "{colors.on-blue}"
    rounded: "{rounded.r}"
    size: "44px"
  rail-button-on:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.blue}"
  menu:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.r}"
    padding: "4px"
  menu-item-hover:
    backgroundColor: "{colors.n2}"
    rounded: "{rounded.inner}"
  menu-item-danger-hover:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
  hud:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.r}"
    padding: "3px"
    height: "40px"
  tile:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.r}"
  tag:
    backgroundColor: "{colors.n1}"
    textColor: "{colors.n6}"
    rounded: "{rounded.inner}"
    padding: "1px 6px"
  tag-warn:
    backgroundColor: "{colors.tint}"
    textColor: "{colors.grid-deep}"
    padding: "3px 8px"
  toast:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    typography: "{typography.label}"
    rounded: "{rounded.r}"
    padding: "10px 14px"
  toast-error:
    backgroundColor: "{colors.tint}"
    textColor: "{colors.grid-deep}"
---

# Design System: Pizarra

## Overview

**Creative North Star: "Papel milimetrado"**

Pizarra es una hoja milimetrada viva: el rayado no decora, guía la mano. Todo el sistema sale de tres materiales de escritorio de ciencias: el papel casi blanco, la tinta azul del riel de herramientas y el naranja del rayado. La interfaz se comporta como el margen de un cuaderno técnico: reglas graduadas, costuras finas, cifras tabulares. El contenido del profesor (su tinta, sus objetos 3D, la hoja que eligió) es lo único que trae otros colores.

La densidad es de herramienta, no de escaparate: un riel de 56 px, una barra de 48 px, una tira de opciones y el resto es lienzo. Los controles miden 32 px con ratón y 44 px con dedo o stylus. No hay sombras ni elevación: las superficies se separan con costuras de 1 px y con pasos de la rampa de papel a tinta.

El movimiento es casi nulo. Hay un único gesto con autoría: al enderezar un renglón, los trazos se asientan sobre la raya en 180 ms y la raya se marca gruesa durante 700 ms. Lo demás son respuestas de estado de 120 a 180 ms (color al pasar el cursor, entrada de menús, paneles y avisos), y todo se anula con `prefers-reduced-motion`.

**Key Characteristics:**
- Una sola rampa neutra de ocho pasos, de papel a tinta, con un matiz frío.
- Dos colores de interfaz y solo dos: azul tinta y naranja del rayado.
- Costuras de 1 px en lugar de sombras; radio de 4 px.
- Atkinson Hyperlegible Next para la interfaz; Atkinson Hyperlegible Mono para reglas y medidas.
- Reglas de 24 px que llevan el puntero, las páginas (P1, P2…) y el renglón magnético (R‹n›).
- 1 mm = 4 px a zoom 100 %: la unidad del rayado es también la unidad del papel estático de la interfaz.
- Objetivos táctiles de 44 px en punteros gruesos; a 720 px o menos el riel baja a barra inferior y los menús son hojas inferiores.

## Colors

Papel frío, tinta casi negra, un azul profundo para lo que es herramienta y un naranja para lo que es rayado o pide atención.

### Primary
- **Azul tinta** (`blue`): el riel del editor y la barra lateral de la biblioteca, el botón primario, el segmento activo, el interruptor encendido, el foco (contorno de 2 px), los bordes de selección, el avatar, las pestañas de página en la regla y la marca del puntero. `blue-hi` y `blue-lo` son solo sus estados hover y active.
- **Sobre azul** (`on-blue`, `on-blue-dim`): iconos y texto secundario encima del azul. El texto principal sobre azul es blanco.

### Secondary
- **Naranja del rayado** (`grid`): las líneas de la hoja milimetrada, el renglón activo y su pestaña en la regla, el borde del botón de acento y del aviso de error, la raya base del logotipo. No se usa como color de texto sobre papel.
- **Naranja de texto** (`grid-text`): mensajes de error, borde de campo inválido, estado «sin conexión», la barra de escala del HUD.
- **Naranja profundo** (`grid-deep`): texto sobre el tinte (botón de acento, etiqueta de aviso, aviso de error).
- **Tinte** (`tint`, `tint-seam`): fondo y costura de avisos, de la etiqueta de advertencia y del botón de acento.

### Neutral
- **Papel** (`paper`): fondo de todo: lienzo por defecto, barras, menús, diálogos, botones.
- **`n1`**: la tira de opciones, el fondo del control segmentado, chips y etiquetas, hover de botón.
- **`n2`**: hover de botones de icono, de filas de menú y de botón silencioso; fondo detrás del lienzo.
- **Costura** (`seam`): toda división de 1 px entre zonas, bordes de tarjetas y de vistas previas.
- **`n4`**: borde de controles interactivos (botones, campos, HUD), pista del interruptor apagado.
- **Mudo** (`mute`): texto secundario, sugerencias, cifras de la regla, iconos de menú.
- **`n6`**: iconos de botones, etiquetas de campo, borde de menús y diálogos.
- **Tinta** (`ink`): texto, y el fondo de los avisos y del estado hover destructivo.

### Tertiary
No hay tercer color de interfaz. Lo que sigue es contenido, no cromo:
- **Tintas del usuario** (`tinta-*`): negro, azul, rojo y verde siempre; naranja y violeta en Clase y Matemáticas; en Arte y Diseño la paleta se amplía y existe un selector libre. La tinta negra se dibuja como tiza sobre hojas oscuras y la tiza como negro sobre la blanca.
- **La hoja elegida** (`paper`, `hoja-negra`, `hoja-verde`): tres fondos, cada uno con un tablero un paso más oscuro alrededor de la página. El rayado puede ir en naranja, azul, verde o gris, con una variante clara para hojas oscuras.
- **Láser** (`laser`): el punto y la estela del puntero láser, que se apaga en 1,6 s.

### Named Rules
**La Regla de la Cuarentena del Color.** El cromo de la interfaz usa solo el azul tinta y el naranja del rayado sobre la rampa de papel a tinta. Cualquier otro color en pantalla es tinta del usuario, un objeto 3D o una de dos excepciones con nombre: la hoja que elige el usuario y el rojo del láser. Las miniaturas (tarjetas de la biblioteca, arte de las plantillas) reproducen la pizarra y por eso pueden mostrar esos colores; nada más puede.

**La Regla del Rayado Prestado.** Las reglas del margen son siempre de papel claro, pero sus marcas, el renglón activo y la pestaña R‹n› toman la tinta de rayado que eligió el usuario. El texto de la pestaña se elige por luminancia: tinta si el relleno es claro (luminancia relativa mayor que 0,18), blanco si es oscuro.

**La Regla del Nunca Rojo.** Ningún estado de la interfaz es rojo. Los errores y avisos van en naranja de texto sobre papel o naranja profundo sobre tinte; lo destructivo va en tinta sobre papel. El rojo que se ve es tinta del usuario o el láser.

## Typography

**Display Font:** no hay tipografía de exhibición; los títulos usan la misma familia de la interfaz.
**Body Font:** Atkinson Hyperlegible Next Variable (con Atkinson Hyperlegible Next, system-ui, sans-serif)
**Label/Mono Font:** Atkinson Hyperlegible Mono (con ui-monospace, Cascadia Mono, Consolas, monospace)

**Character:** una sola voz sans muy legible, pensada para leerse proyectada, que sube de peso antes que de tamaño; la mono aparece únicamente donde hay una medida, un recuento o código.

Ambas familias se sirven desde el propio paquete (fontsource), sin red. El eje de peso variable se usa en valores intermedios (560, 650, 680). El texto que el usuario escribe en el lienzo usa la misma familia de interfaz a peso 500.

### Hierarchy
- **Headline** (680, 22 px, -0.01em): título de la biblioteca y de las pantallas de aviso centrado. Las cabeceras de estado vacío bajan a 20 px.
- **Title** (650, 15 px; 16 px en diálogos, 14.5 px en tarjetas): título de la pizarra, de paneles y diálogos, nombre de tarjeta y de plantilla.
- **Body** (400, 14 px, 1.4): texto corrido y campos. Los párrafos de ayuda se limitan a 46–62 caracteres por línea.
- **Label** (560, 13.5 px): botones. Las filas de menú usan el mismo tamaño a 400; el texto secundario (sugerencias, segmentos, chips, interruptores) baja a 13 px.
- **Caption** (600, 12.5 px): etiquetas de campo, leyendas y cabecera «Carpetas». Sin mayúsculas forzadas ni espaciado extra. Los metadatos usan 12–12.5 px a 400 y las etiquetas 11.5 px.
- **Measure** (Mono 400, 12.5 px, cifras tabulares): zoom, recuento de selección, ocupación de página, LaTeX y expresiones, enlaces. Los contadores de la barra lateral van a 12 px y peso 500; la barra de escala a 11 px.
- **Ruler** (Mono 500, 10 px; 9 px para «cm» y las pestañas de página): cifras dibujadas en las reglas del lienzo.

### Named Rules
**La Regla de la Cifra que Mide.** La mono se reserva para lo que se mide, se cuenta o se teclea como código, y solo en pesos 400 y 500, que son los únicos que se cargan. Nunca para títulos, botones ni prosa.

**La Regla del Peso antes que el Tamaño.** La jerarquía se marca con el peso (400, 560, 600, 650, 680) dentro de un rango corto de 12 a 22 px. No hay titulares grandes: el lienzo es lo grande.

## Layout

**Editor.** Rejilla fija a pantalla completa: riel de herramientas de 56 px a la izquierda a toda altura; a su derecha, barra superior de 48 px (volver, título, modos al centro, estado de guardado, Exportar y Compartir), tira de opciones de la herramienta activa (mínimo 44 px, fondo `n1`) y el lienzo. El lienzo lleva reglas de 24 px arriba y a la izquierda. Sobre él flotan solo dos grupos de HUD de 40 px de alto, a 12 px del borde: páginas y deshacer abajo a la izquierda; escala, zoom y ajuste abajo a la derecha. Los paneles (ecuación, objeto 3D) entran por la derecha a 340 px sin tapar el HUD, que se desplaza.

**Biblioteca.** Barra lateral azul de 264 px, fija, y un área principal con cabecera pegajosa (16 px / 28 px de relleno) y una rejilla de tarjetas `auto-fill` con mínimo de 232 px y separación de 28 px / 20 px. Las miniaturas guardan la proporción 297:190 de la hoja apaisada.

**Ritmo.** Separaciones cortas y pares: 2 y 4 px dentro de los controles, 8 px entre controles, 12–16 px dentro de paneles, 20 px en diálogos, 28 px en los márgenes de página. La unidad del papel es 4 px por milímetro: el papel estático de la interfaz (pantallas de aviso, miniatura vacía, plantilla de matemáticas) repite el rayado a 4, 20 y 40 px.

**Adaptación.**
- A 1080 px o menos, las pestañas de modo pasan a un selector y el texto del estado de guardado queda solo para lectores de pantalla.
- A 720 px o menos, el riel pasa a ser una barra inferior con desplazamiento horizontal y margen de zona segura; la tira de opciones deja de envolver y se desplaza, con el interruptor del renglón magnético primero; los botones de la barra superior quedan en icono; los menús se abren como hojas inferiores fijas a 8 px de los bordes; los paneles suben desde abajo hasta el 62 % del alto; la biblioteca apila su barra lateral como cabecera con navegación horizontal y la rejilla baja a un mínimo de 150 px.
- Sin hover (`hover: none`), el detalle de la tarjeta se muestra siempre en lugar de aparecer al pasar el cursor.

### Named Rules
**La Regla del Objetivo que Crece.** En punteros gruesos la altura mínima de los controles pasa de 32 a 44 px (botones, campos, botones de icono, segmentos, chips, filas de menú). Las marcas dibujadas no crecen: la muestra de tinta sigue siendo un disco de 20 px, los puntos de grosor y las fichas de página conservan su tamaño, y lo que crece es el área que responde al toque.

**La Regla del Lienzo Manda.** Las herramientas viven ancladas a los bordes (riel, barra, tira). Sobre el lienzo solo flotan los dos grupos del HUD y, cuando se piden, un panel o un aviso.

## Elevation & Depth

El sistema es plano. No hay sombras de elevación en ninguna superficie: menús, diálogos, paneles, HUD y avisos se separan del fondo con un borde de 1 px (`n6` para lo que se superpone, `n4` para controles, `seam` para divisiones) y con el paso de rampa del fondo. Los diálogos añaden un velo de tinta al 50 %. `box-shadow` solo aparece como anillo interior de selección: 2 px de azul en la tinta elegida, 1,5 px en el grosor elegido y en el botón del riel cuyo panel está abierto, y un filo de 1 px de tinta al 22 % para que las muestras claras no se pierdan sobre el papel.

En el lienzo la profundidad es la del papel: la página sobre un tablero un paso más oscuro, límites laterales de 1 px en azul translúcido y saltos de página como costura discontinua (5 px de trazo cada 10 px).

### Named Rules
**La Regla de la Costura.** Lo que se superpone se separa con una costura de 1 px, nunca con una sombra. Si una superficie necesita destacar más, sube el contraste del borde (de `seam` a `n4` a `n6`), no su elevación.

## Shapes

Esquinas apenas suavizadas (4 px) en todo contenedor y control: botones, campos, menús, diálogos, tarjetas, HUD, avisos, avatar. Los elementos anidados bajan a 3 px (segmento activo, fila de menú, etiqueta) y las fichas de página a 2 px. El círculo se reserva para lo que representa una punta o un mando físico: muestras de tinta, puntos de grosor, el pulgar del interruptor (con su pista en cápsula de 18 px de alto) y el indicador de carga. El cuadro de texto sobre el lienzo no tiene radio: es un recuadro discontinuo azul.

Los bordes son de 1 px; el estado activo de una marca pequeña sube a 1,5 px (ficha de página actual, anillo de grosor, barra de escala). Los iconos de interfaz son de trazo (Lucide), a 22 px y trazo 1,75 en el riel y a 16–18 px en el resto; los sólidos 3D del panel usan dibujos de línea propios a trazo 1,5.

**Logotipo e icono.** Una «P» azul sobre un cuadrado de papel con rayado naranja y una raya base gruesa, sobre fondo azul. La fuente es `public/icon.svg`, un SVG escrito a mano. Todos los PNG (`public/icon-192.png`, `icon-512.png`, `icon-maskable-512.png` y los `ic_launcher*` de `android/app/src/main/res/mipmap-*`) se generan desde ese SVG con `scripts/icons.mjs` (`npm run icons`, vía sharp); nunca se editan a mano. Dentro de la app la marca es la misma «P» a peso 800 en un cuadrado de 30 px con rayado de 10 px.

## Components

Controles de instrumento: planos, de borde fino, con el estado dicho por el relleno y no por el relieve.

### Buttons
- **Shape:** esquinas de 4 px, altura mínima igual al objetivo táctil (32 px; 44 px en punteros gruesos), relleno horizontal de 12 px, icono de 16 px a 6 px del texto.
- **Por defecto:** papel con borde `n4`. Hover: fondo `n1` y borde `mute`. Active: `n2`. Deshabilitado: opacidad 45 %.
- **Primary:** azul con texto blanco; hover `blue-hi`, active `blue-lo`. Uno por vista (Compartir, Nueva pizarra, la acción del panel).
- **Quiet:** sin borde ni fondo; hover `n2`. Para Cancelar, Copiar y el menú Hoja.
- **Accent:** tinte con borde naranja y texto naranja profundo. Marca la acción que toca el rayado o la letra («Pasar a LaTeX») y el modo de giro 3D activo.
- **Destructive:** en reposo es un botón por defecto; al pasar el cursor se invierte a tinta con texto papel. Se aísla por posición: al final de la tira de opciones tras un margen automático, o tras un separador como última fila de un menú. Borrar una pizarra o carpeta pide confirmación en un diálogo que enfoca Cancelar.
- **Icon button:** cuadrado del tamaño del objetivo, icono en `n6`, hover `n2`, active `seam`.
- **Focus:** contorno azul de 2 px separado 2 px; blanco sobre superficies azules.
- **Transición:** 120 ms en fondo, borde y color.

### Segmented control / Switch
- **Segmentado:** pista `n1` con costura, 2 px de relleno; el segmento activo es azul con texto blanco a peso 600 y radio de 3 px. Sirve para modos, figuras, fondo, rayado y tipo de acceso. Dentro de la tira de opciones la pista es papel.
- **Interruptor:** pista de 32 × 18 px, `n4` apagado y azul encendido, pulgar de papel de 14 px que se desliza en 150 ms. Siempre con su etiqueta a la derecha.

### Chips / Tags
- **Chip:** botón pequeño (30 px de alto, 44 px en táctil) en `n1` con costura; inserta una estructura LaTeX o una superficie de ejemplo. Su rótulo es la propia notación matemática.
- **Tag:** etiqueta no interactiva de 11.5 px en `n1` con costura («Solo lectura», «Compartida»). La variante de aviso usa tinte, costura de tinte y texto naranja profundo.

### Cards / Containers
- **Tarjeta de pizarra:** papel con costura y radio de 4 px; miniatura 297:190 sobre el título (14.5 px, 650) y una línea de metadatos. Al pasar el cursor el borde pasa a azul, se despliega debajo una línea de detalle dentro del mismo borde y las demás miniaturas bajan al 60 % de opacidad. Sin sombra.
- **Tarjeta de plantilla:** borde `n4`, arte de 124 px que reproduce la hoja de cada modo; hover con borde azul y un desplazamiento de 2 px hacia arriba.
- **HUD:** grupos de 40 px de alto en papel con borde `n4`, 3 px de relleno, separadores verticales de 20 px.
- **Panel:** 340 px a la derecha del lienzo, borde izquierdo `n4`, cabecera con costura, cuerpo con 16 px de relleno y 14 px entre bloques. No modal; se cierra con Esc.
- **Diálogo:** 420 px (560 px el ancho), borde `n6`, cabecera con costura y cuerpo con 20 px de relleno.
- **Menú:** papel con borde `n6`, 4 px de relleno, filas de 36 px (44 px en táctil y en pantallas estrechas) con icono en `mute`; las filas con descripción llevan título a 600 y una línea de 12 px.

### Inputs / Fields
- **Style:** papel con borde `n4`, radio de 4 px, altura igual al objetivo táctil, 14 px. Etiqueta encima a 12.5 px y peso 600.
- **Hover / Focus:** borde `mute` al pasar el cursor; con foco, borde azul más contorno azul de 2 px sin separación.
- **Error:** borde naranja de texto y mensaje a 13 px, peso 560, en el mismo naranja. El aviso informativo usa tinte con costura de tinte.
- **Título de la pizarra:** campo sin borde ni fondo a 15 px y 650 que solo se revela como campo al pasar el cursor o al enfocarlo.
- **Búsqueda:** campo con lupa en `mute`; el contorno de foco lo lleva el contenedor.

### Navigation
- **Riel del editor:** columna azul de 56 px; botones de 44 px con icono en `on-blue`. Hover: velo blanco al 12 %. Herramienta activa: botón de papel con icono azul. Panel abierto: anillo interior de 1,5 px. Separadores finos entre grupos (dibujar, insertar, presentar). En 720 px o menos, barra inferior horizontal.
- **Barra lateral de la biblioteca:** azul, filas de 40 px; la activa es de papel con texto azul a 650 y el recuento en mono a la derecha. Pie con la cuenta o la invitación a iniciar sesión.
- **Volver:** enlace discreto «Mis pizarras» con chevrón, en `mute`.

### Toasts
Banda de tinta con texto papel, centrada abajo, hasta tres a la vez; la acción («Deshacer») va en un naranja claro a 650. La variante de error es tinte con borde naranja y texto naranja profundo. Entra subiendo 6 px en 180 ms.

### Reglas del lienzo (firma)
Franjas de 24 px de papel con costura, arriba y a la izquierda, dibujadas en el lienzo. Graduación en la tinta del rayado: marcas de 3, 6 y 9 px para 1, 5 y 10 mm con opacidad 50 %, 75 % y 100 %; cifras en centímetros en `mute`, con paso de 1, 2, 5, 10… cm según el zoom; «cm» en la esquina. Sobre la regla izquierda:
- **Pestaña de página** `P‹n›` de 13 px de alto: rellena de azul con texto blanco si la página ya tiene contenido; solo contorno azul sobre papel si está en blanco.
- **Pestaña de renglón** `R‹n›` de 14 px: rellena con la tinta del rayado a la altura del renglón magnético activo, con el texto elegido por luminancia.
- **Puntero:** una línea azul de 1 px en cada regla sigue la posición del cursor.

### Hoja y renglón magnético (firma)
La hoja milimetrada se dibuja en tres pesos con la tinta de rayado elegida: 1 mm al 13 %, 5 mm al 26 % y 10 mm al 50 % (un 20 % menos sobre hojas oscuras); los pesos finos desaparecen al alejar el zoom. El papel estático de la interfaz usa la misma retícula con pesos algo más ligeros. El renglón activo es una raya de 2 px al 85 %. Al enderezar, los trazos se interpolan hasta la raya en 180 ms con salida cuártica y la raya pasa a 3 px al 100 % durante 700 ms. Con movimiento reducido el asiento es instantáneo.

### Fichas de página y escala
En el HUD, cada página es una ficha vertical de 14 × 26 px que se llena desde abajo según su ocupación; la actual sube a 32 px con borde azul de 1,5 px. La barra de escala es un corchete naranja de 1,5 px cuya anchura equivale a la medida rotulada en mono.

## Do's and Don'ts

### Do:
- **Do** construir cada superficie nueva con los pasos de la rampa (`paper`, `n1`, `n2`, `seam`, `n4`, `mute`, `n6`, `ink`) antes de pensar en color.
- **Do** separar con costuras de 1 px y subir el contraste del borde (`seam`, `n4`, `n6`) cuando algo se superpone.
- **Do** usar el azul tinta para lo que es herramienta, selección y foco, y el naranja para el rayado, el renglón activo, los errores y los avisos.
- **Do** escribir medidas, recuentos, zoom y código en Atkinson Hyperlegible Mono a 400 o 500 con cifras tabulares.
- **Do** dimensionar todo control con el objetivo táctil (32 px, 44 px en punteros gruesos) y dejar que crezca el área de toque, no la marca dibujada.
- **Do** poner la acción destructiva al final, separada por espacio o por un separador, en tinta sobre papel que se invierte al pasar el cursor.
- **Do** convertir menús y paneles en hojas inferiores y el riel en barra inferior a 720 px o menos.
- **Do** respetar `prefers-reduced-motion` también en lo que se anima desde el lienzo.
- **Do** regenerar los PNG del icono con `npm run icons` cada vez que cambie `public/icon.svg`.

### Don't:
- **Don't** introducir un tercer color de interfaz. Fuera del azul y el naranja, el color pertenece a la tinta del usuario, a los objetos 3D, a la hoja elegida o al láser.
- **Don't** usar rojo para errores ni para acciones destructivas; el rojo es tinta del usuario o el puntero láser.
- **Don't** usar sombras para elevar menús, diálogos, tarjetas o HUD; `box-shadow` solo dibuja anillos interiores de selección.
- **Don't** redondear contenedores o controles más allá de 4 px; el círculo es para muestras de tinta, puntos de grosor y el interruptor.
- **Don't** usar el naranja `grid` como color de texto sobre papel; para texto existen `grid-text` y `grid-deep`.
- **Don't** usar la mono para títulos, botones o prosa, ni en pesos distintos de 400 y 500.
- **Don't** añadir animaciones decorativas: el único gesto con autoría es el asiento de 180 ms de la escritura sobre la raya; lo demás son respuestas de estado de 180 ms o menos.
- **Don't** editar a mano los PNG de `public/` o de `android/`: se derivan del SVG.
