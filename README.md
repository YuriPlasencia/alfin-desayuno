# Juntay

**Juntay** ([juntay.pe](https://juntay.pe)) es una pizarra 2D y 3D para dar clase, tomar apuntes y compartirlos. Una sola base de código que funciona
como web instalable (PWA) y como app de Android.

## Qué resuelve

| Problema | Cómo lo resuelve Juntay |
|---|---|
| Cada oficio usa una app distinta | Cuatro modos sobre el mismo archivo: **Clase**, **Matemáticas**, **Arte** y **Diseño**. Cambian herramientas y hoja, nunca el documento. |
| La escritura se tuerce y pierde la separación | **Renglón magnético**: al terminar una línea, la pizarra endereza la escritura y la asienta sobre la raya. Las reglas del margen marcan el renglón activo. |
| Dibujar figuras limpias a pulso | **Figuras al sostener**: dibuja un círculo, rectángulo, triángulo o recta, deja el lápiz quieto medio segundo y se convierte en la figura exacta. |
| Pasar la clase a LaTeX | **Exportar a LaTeX** lee tu letra a mano bloque por bloque (IA) y la escribe en un `.tex` junto con las ecuaciones y el texto, en orden de lectura. También hay ecuaciones LaTeX tecleadas con vista previa y **«Pasar a LaTeX»** para convertir una selección dentro de la pizarra. |
| No perderse en un apunte largo | La hoja tiene un inicio fijo y las páginas van hacia abajo. El botón **Página** abre un panel con todas en miniatura, marca en cuál estás y salta directo a la que escribas. |
| Guardar el apunte original | Exporta a **PDF** por páginas, a **PNG** o a un archivo **`.pizarra`** que se abre en cualquier dispositivo. |
| Mover una ecuación mientras explicas | **Renglón entero de un toque**: con la flecha, tocar lo escrito a mano toma toda la ecuación y se arrastra; con renglón magnético se corre sin torcerse. Doble toque (o Alt) deja un solo trazo. |
| No saber dónde quedó una pizarra | **Carpeta siempre a la vista**: junto al título aparece la carpeta de la pizarra. Si creas una sin elegir carpeta, va a «General», que se crea sola; ninguna pizarra queda suelta. |
| Compartir apuntes es incómodo | **Cuenta + carpetas**: das acceso a una pizarra o a una carpeta entera con el correo de la persona, como lector o editor, o con un enlace de solo lectura. |
| Dibujar un esquema o un plano | En modo **Diseño**: rombo, hexágono, estrella, rectángulo redondeado, flecha doble y **cota** que escribe su medida real; trazo discontinuo, relleno y **ajuste a la guía** de 5 mm. Al trazar o seleccionar una figura ves su tamaño en centímetros. |
| Armar un diagrama o un mapa conceptual | **Conectores** que se pegan a las figuras y las siguen al moverlas (rectos o en codo, con una punta, dos o ninguna), **notas adhesivas** de colores cuyo texto se ajusta al papel, y **Alinear**: ordena varios elementos entre sí, reparte el espacio entre ellos o coloca uno solo contra los márgenes de la hoja. |
| Ordenar una pizarra con muchas piezas | **Capas** con nombre que se ocultan, se bloquean y se reordenan; lo nuevo cae en la capa activa y las ocultas no salen al exportar. **Agrupar** junta varios elementos para seleccionarlos, moverlos, duplicarlos y alinearlos como uno solo. |
| Mostrar un diseño en 3D | Sólidos, superficies `z = f(x, y)` y modelos **GLB, glTF, OBJ y STL** colocados sobre la misma hoja; doble clic para girarlos. |

Funciona sin cuenta y sin conexión: las pizarras se guardan en el dispositivo. La cuenta añade
sincronización y compartir.

## Empezar

Necesitas [Node.js](https://nodejs.org) 22.5 o superior.

```powershell
npm install
```

```powershell
npm run dev
```

Abre <http://localhost:5173>. Ese comando arranca la web (puerto 5173) y el servidor (puerto 8787).

Sin `.env`, en local se entra con nombre y correo. Para probar el ingreso real, pon `MAIL_DEV_LOG=1`
(el código del correo sale en la consola) o las claves de Google y Resend (ver `.env.example`).

### Activar la lectura de la letra a mano

Leer la letra (al exportar a LaTeX o con «Pasar a LaTeX») usa la API de Claude desde el servidor:

1. **Credenciales en el servidor.** En local basta `ant auth login`; o pon tu clave en `ANTHROPIC_API_KEY` dentro de `.env`.
2. **Una cuenta de Juntay.** El servidor solo lee la letra de quien ha entrado, y cada cuenta tiene un tope
   mensual de páginas según su plan: Gratis 10, 3 USD 100, 7 USD 300 y 20 USD 1.000 (`PLANS` en
   `server/usage.js`; cada página de una pizarra cuenta una vez al mes; los planes se pagan con Culqi —tarjeta o Yape, por un mes o un año, sin cobros automáticos— si están
   `CULQI_PUBLIC_KEY` y `CULQI_SECRET_KEY`; sin ellas, se asignan a mano en `/admin`).

Cada persona puede conectar su propia IA en «Mi IA» (Gemini, OpenRouter o Claude; los modelos de OpenAI, por OpenRouter): la clave no se guarda (vive solo en la pestaña abierta), la pizarra llama directo al proveedor y Juntay no paga esa lectura. Sin IA propia se usa la de Juntay, con `claude-haiku-5-5` por defecto; `LATEX_MODEL` lo cambia. Sin credenciales, todo lo demás
funciona igual y la pizarra te dice qué falta cuando lo intentas.

## Publicar

Render despliega con `render.yaml` (disco persistente en `/data`, dominio juntay.pe):

```powershell
npm run build
```

```powershell
npm start
```

`npm start` sirve la app compilada y la API en un solo puerto (`PORT`, 8787 por defecto). Las cuentas,
carpetas y pizarras viven en `DATA_DIR/juntay.db` (SQLite). El panel `/admin` (con `ADMIN_KEY`) muestra
visitas, cuentas, pizarras y el gasto en Claude.

## Android

El proyecto nativo está en `android/` (Capacitor, `pe.juntay.app`). Para generar el APK necesitas
[Android Studio](https://developer.android.com/studio) con su SDK. La app habla con https://juntay.pe
(o con `VITE_API_URL` al compilar) y se entra con el código por correo: Google no permite su botón dentro
de una app.

```powershell
npm run android:sync
```

```powershell
npm run android:open
```

Para probar contra un servidor `http://` de tu red local, sincroniza con `JUNTAY_ANDROID_HTTP=1` y cambia
el servidor en *Entrar > Servidor* (solo para desarrollo). `npm run icons` regenera los iconos de Android
a partir de `logo/juntay-bloques-icono.svg`.

## Atajos de teclado

| Tecla | Acción |
|---|---|
| `V` `P` `H` `E` `S` `T` | Seleccionar, lápiz, resaltador, borrador, formas, texto |
| `L` · `M` o barra espaciadora | Puntero láser · mover la hoja |
| `N` | Nota adhesiva nueva |
| `Ctrl+Z` · `Ctrl+Y` | Deshacer · rehacer |
| `Ctrl+D` · `Supr` | Duplicar · eliminar la selección |
| `Ctrl+G` · `Ctrl+Mayús+G` | Agrupar · desagrupar |
| `Ctrl` + rueda · `Ctrl+0` | Acercar o alejar · ajustar al ancho |

Con un lápiz digital, la pizarra pasa sola a «solo lápiz»: la mano apoyada no dibuja y dos dedos mueven la hoja.

## Cómo está hecho

```
web/src/
  model/    Documento de la pizarra, historial de deshacer y estado de las herramientas
  engine/   Lienzo: trazos, renglón magnético, reconocimiento de figuras, LaTeX (MathJax), 3D (Three.js)
  data/     Guardado local (IndexedDB) y cliente del servidor
  export/   PDF, PNG, LaTeX y archivo .pizarra
  ui/       Editor, biblioteca, paneles y diálogos
server/     Express + node:sqlite: cuentas (Google / código por correo), carpetas, permisos, letra -> LaTeX, /admin
android/    Proyecto de Capacitor
```

- **Unidades reales**: la hoja mide en milímetros (4 unidades = 1 mm; página A4 apaisada). Las reglas y la barra de escala son exactas.
- **Sin contraseñas**: Google o código de 6 dígitos por correo. Sesión en cookie HttpOnly (web) o token (Android), 120 días.
- **Diseño**: dirección «Papel milimetrado», descrita en `DESIGN.md`.

## Lo que todavía no hace

- **Edición simultánea en tiempo real.** Quien solo ve una pizarra recibe los cambios cada pocos segundos, pero dos personas editando a la vez se pisan (gana el último guardado).
- **Publicación en Google Play.** El proyecto Android está listo para compilar, pero no firmado ni publicado.

## La app anterior

Hasta el 11-dic-2026 Juntay fue una app de eventos en equipo y finanzas personales. Su código está en la
rama `juntay-eventos-finanzas` (etiqueta `archivo-eventos-finanzas`). Sus cuentas siguen sirviendo para
entrar; las tablas de eventos y finanzas quedan en la base sin usarse.
