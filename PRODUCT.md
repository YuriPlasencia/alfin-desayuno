# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

delegated: React + TypeScript + Vite como app web instalable (PWA), empaquetada para Android con Capacitor (una sola base de código). Three.js para 3D, MathJax (salida SVG, para que las ecuaciones se dibujen en el lienzo y salgan en el PDF) para LaTeX, jsPDF para PDF. Servidor propio: Node (Express) + SQLite (`node:sqlite`): cuentas con Google o código por correo (Resend), carpetas, pizarras, compartir y panel /admin. Escritura a mano → LaTeX con la API de Claude desde el servidor, con tope mensual de gasto por cuenta (sin clave, el resto funciona). Desplegado en Render con el dominio juntay.pe.

## Users

Primero: el profesor de ciencias (matemáticas, física, química) que explica escribiendo, en clase presencial con proyector o tableta, o en clase en línea. Escribe con stylus, dedo o ratón, y hoy su escritura se tuerce, pierde el renglón y la separación.

También, como modos de la misma pizarra: estudiantes que toman apuntes y los comparten, conferencistas que presentan, artistas que enseñan a dibujar y diseñadores que muestran un diseño 2D o 3D.

## Product Purpose

Una sola pizarra que sustituya la mezcla actual de apps, iPad y Paint. Éxito: un profesor dicta una clase entera de matemáticas con ecuaciones rectas y legibles, coloca un sólido o una superficie 3D en la misma pizarra, y al terminar comparte el archivo o la carpeta con su grupo y lo exporta a PDF o LaTeX.

## Positioning

La pizarra corrige la mano en vez de exigir buena mano: endereza el renglón y mantiene la separación mientras se escribe, y convierte lo escrito en LaTeX. Los objetos 3D viven dentro de la misma superficie 2D, no en otra app.

## Operating Context

- Clase en vivo: la pizarra se proyecta o se comparte por pantalla; el profesor necesita puntero láser, páginas y fondo de renglones o cuadrícula.
- Tableta Android con stylus, portátil con ratón, o teléfono con dedo.
- Después de clase: los apuntes se organizan en carpetas por materia y se comparten por cuenta (correo) con permiso de ver o editar.
- Salidas: PDF del apunte original, documento LaTeX, imagen PNG y archivo `.pizarra`.

## Capabilities and Constraints

- Lienzo infinito 2D con lápiz sensible a presión, resaltador, borrador, formas, texto, selección, deshacer/rehacer.
- Modos: Clase, Matemáticas, Arte, Diseño y Notas. Cambian herramientas y fondo, no el archivo.
- Notas: notas adhesivas con casillas que se marcan con un toque, votos, «Ordenar» por color y lista del mercado «Por pasillo». Plantillas: lluvia de ideas, mercado, casa, tareas y hospital (`docs/investigacion-pizarras-de-notas.md`).
- Matemáticas: renglón magnético (endereza y alinea la escritura), ecuaciones LaTeX tecleadas, escritura a mano → LaTeX con IA.
- 3D: sólidos básicos, superficies z = f(x, y) y modelos importados (GLB, OBJ, STL) colocados sobre la pizarra y orbitables.
- Cuentas (Google en la web; código por correo en la web y en Android, sin contraseñas), carpetas y compartir por correo con rol de lector o editor. Compartir solo cuenta para correos comprobados.
- Funciona sin conexión y sin cuenta; la cuenta añade sincronización y compartir.
- Lectura de letra con la IA de Juntay (Haiku 5.5): páginas por mes según el plan: Gratis 10, 3 USD 100, 7 USD 300, 20 USD 1.000 (`PLANS` en `server/usage.js`). Con «Mi IA» (la IA propia del usuario) no hay tope. Se pagan con Culqi (tarjeta o Yape, un mes o un año por adelantado, sin cobros automáticos; `server/pagos.js`); sin llaves de Culqi se asignan desde /admin.
- No decidido: colaboración simultánea en tiempo real, precios y cobro, publicación en Google Play.

## Brand Commitments

- Nombre: **Juntay** (desde el 11-dic-2026; la pizarra se desarrolló como «Pizarra»). Dominio juntay.pe. Se pronuncia jun-TAY: «juntar» con el sufijo quechua -y de invitación; en quechua *hunt'ay* es completar, cumplir. Logo de bloques (`logo/`).
- Interfaz en español (Perú).

## Historia

Hasta el 11-dic-2026 Juntay era una app de eventos en equipo y finanzas personales. Se apagó por costos (lectura de correos con IA, verificación de Gmail, pasarela de pago) y quedó archivada en la rama `juntay-eventos-finanzas` (etiqueta `archivo-eventos-finanzas`). Las cuentas de esa app siguen sirviendo para entrar; sus datos de eventos y finanzas quedan en el disco sin usarse.

## Evidence on Hand

Ninguna todavía: no hay usuarios, testimonios, métricas ni logotipo. No inventar ninguno.

## Product Principles

1. La pizarra corrige la mano; el usuario no debería pelear con el lápiz.
2. Una superficie, varios oficios: los modos cambian las herramientas, nunca el documento.
3. El apunte es del usuario: sale completo a PDF, LaTeX o archivo, y funciona sin cuenta.
4. Compartir es dar acceso a un archivo o carpeta, no enviar copias.
5. El lienzo manda: la interfaz ocupa lo mínimo durante la clase.

## Accessibility & Inclusion

Uso con stylus, dedo, ratón y teclado. Legible proyectado en un aula (contraste alto, trazos gruesos disponibles). Objetivos táctiles de al menos 44 px.
