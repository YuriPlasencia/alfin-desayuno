# Pizarras de notas: qué hacen las mejores y qué agregó Juntay

Fecha: 19-dic-2026. Base para el modo **Notas** y sus cinco plantillas.

## Lo que se revisó

| Uso | Referentes | Lo que funciona |
| --- | --- | --- |
| Lluvia de ideas | Miro, FigJam, Mural | Una idea por nota, colores para separar temas, votos con puntos, y agrupar notas por tema (en ellos lo hace una IA de pago). |
| Mercado y casa | Pizarras de cocina («centro de mando familiar»), Google Keep | **Una sola lista compartida** para no perder cosas en chats; la lista de tareas separada del calendario para que no se tapen. |
| Hospital | Goyal et al. (Univ. de Michigan, 438 pacientes); Sehgal et al. 2010; protocolo de Gold Coast (Australia) | Más del 95 % de los pacientes encuentra útil la pizarra de su cama. Lo que más valoran: **los nombres de su equipo (95 %), la fecha (87 %), las pruebas del día (80 %) y la meta de cuidado (63 %)**. Solo el 60 % sabía que podía escribir preguntas. Por privacidad se usa el número de cama, no el nombre. |
| Tareas | Kanban (Por hacer / Haciendo / Hecho) | Mover la nota de columna muestra el avance de un vistazo. |

## Lo que se agregó

1. **Modo Notas**: empieza con la herramienta de seleccionar y la paleta completa de papeles.
2. **Casillas que se marcan con un toque.** En una nota, `[ ] ` hace una casilla y `# ` un título. Lo marcado se tacha. El botón **Lista** convierte los renglones. La barra muestra «Lista · 2 de 8».
3. **Votos (+1)** sobre una o varias notas, con una ficha en la esquina.
4. **Ordenar**: pone las notas seleccionadas en columnas, una por color, con las más votadas arriba, y busca un sitio libre para no tapar nada. Hace lo que Miro y FigJam hacen con IA, pero sin gastar IA y sin conexión.
5. **Por pasillo** (lo nuevo): ordena una lista de compras como se recorre un mercado peruano (frutas y verduras, carnes, lácteos, panadería, abarrotes, bebidas, congelados, limpieza, aseo, farmacia, mascotas) con un título por pasillo. Lo ya comprado baja a «Ya en la canasta». Funciona con un diccionario local de unas 300 palabras, sin IA.
6. **Plantillas**: Lluvia de ideas, Lista del mercado, Tablero de la casa, Tablero de tareas y Pizarra de hospital. En las que tienen columnas, las columnas van en una capa «Fondo» bloqueada: tocar entre notas no agarra la columna, y lo nuevo cae en la capa «Notas».

Código: `web/src/engine/notes.ts` (casillas, votos, orden, pasillos), `web/src/model/plantillas.ts`, el dibujo de la nota en `web/src/engine/render.ts` y su diseño en `web/src/engine/geom.ts`.

## Ideas para después

- Agrupar notas por **tema** (no solo por color) con la IA de Juntay, contándolo como páginas del plan.
- Lista del mercado compartida en vivo: hoy quien solo lee ve los cambios cada 4 s, pero dos personas que editan a la vez no se sincronizan.
- Pasar una foto de notas de papel a notas de la pizarra.

## Fuentes

- Patient whiteboards as a communication tool (Sehgal et al.): https://pubmed.ncbi.nlm.nih.gov/20394030/
- Patient whiteboards, perspectiva del paciente (BMJ Quality & Safety): https://qualitysafety.bmj.com/content/early/2020/03/05/bmjqs-2019-010590.abstract
- Protocolo de pizarras (Australian Commission on Safety and Quality in Health Care): https://www.safetyandquality.gov.au/sites/default/files/migrated/SOP-Whiteboard-Comms.pdf
- Whiteboards: one tool to improve patient flow (MJA): https://www.mja.com.au/journal/2009/190/11/whiteboards-one-tool-improve-patient-flow
- Herramientas de IA para pizarras: https://dupple.com/learn/best-ai-whiteboard-tools
- Centro de mando familiar: https://www.homesandgardens.com/solved/how-to-create-a-family-command-center
