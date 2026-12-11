---
version: 1
slug: "src-ui-editor-tsx"
primary_target: "src/ui/Editor.tsx"
related_targets: ["src/ui/Library.tsx"]
---

# Surface brief: editor de pizarra

Scope: la pantalla del editor (lienzo + herramientas) y, heredando el mismo mundo, la biblioteca y los diálogos de compartir, exportar y cuenta. Visitor mode: Operate.

Audience and job: profesor de ciencias que dicta clase escribiendo; necesita escribir recto, colocar un objeto 3D, y al final compartir y exportar. Constraints: stylus, dedo o ratón; legible proyectado; objetivos táctiles de 44 px; funciona sin cuenta.

Chosen direction: Papel milimetrado. Memorable moment: el renglón se endereza solo y el rayado lo confirma.

Unresolved: colaboración simultánea en tiempo real; nombre comercial.

## Direction contract

THESIS: La pizarra es una hoja milimetrada viva cuyo rayado guía la mano. Rechaza el arreglo por defecto de la categoría: barras flotantes redondeadas sobre un lienzo de puntos gris.

OWN-WORLD: Papel #FBFCFE; rayado naranja #F0642A en tres pesos (1, 5 y 10 mm); riel azul tinta #18327E; tinta #10131A; tinte #FDEEE6. Atkinson Hyperlegible Next para la interfaz y su Mono con cifras tabulares para reglas y medidas. Costuras de 1 px en vez de sombras, radio de 4 px. Una sola rampa tonal de papel a tinta. Todo otro color en pantalla es tinta del usuario o un objeto 3D. Excepciones nombradas, ambas pedidas en PRODUCT.md («fondo de renglones o cuadrícula», «puntero láser»): la hoja que elige el usuario (tres fondos: blanco, pizarra negra y pizarra verde; cuatro tintas de rayado: naranja, azul, verde y gris) y el rojo del puntero láser, que solo existe sobre el lienzo y en su miniatura de plantilla.

STORY: El profesor reconoce su hoja, toma el lápiz y escribe; el renglón se endereza; entiende que la pizarra corrige la mano; comparte la clase.

FIRST VIEWPORT: Riel azul de 56 px a la izquierda con las herramientas; barra superior de 48 px con volver, título, pestañas de modo al centro y Exportar/Compartir a la derecha; tira de opciones de 40 px; lienzo con reglas graduadas de 24 px arriba y a la izquierda; abajo a la izquierda la píldora de páginas con su ocupación; abajo a la derecha la barra de escala «1 cm» y el zoom; aviso centrado.

FORM: Papel milimetrado, posición 3 de la lista ordenada; seed:09a36f3f84a1711b. Interacción firma: las reglas del margen llevan la posición del puntero, los límites de página y el renglón magnético activo; al enderezar, los trazos se asientan sobre la raya en 180 ms y la raya se marca gruesa.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
