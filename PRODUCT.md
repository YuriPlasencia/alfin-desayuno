# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Equipos de trabajo de una empresa que organizan eventos internos (desayunos, aniversarios, paseos). El primero fue Al Fin Desayuno: ~16 personas para 80 invitados. Lo usan sobre todo desde el celular, en ratos cortos entre otras tareas: entrar, ver qué les toca, marcar un paso, ver cómo va el equipo y salir. Una o dos personas coordinan y miran el panorama completo desde la computadora.

## Product Purpose
Juntay (antes Juntada y "Al Fin Desayuno"): que cada equipo llegue al día de su evento con todo resuelto: acuerdos tomados, actividades repartidas con checklist, responsables claros y la caja cuadrada. El éxito es que nadie tenga que preguntar "¿qué falta?" por chat: la app lo responde, y que la gente vuelva a abrirla por gusto porque ver el avance del equipo motiva.

## Giro: finanzas primero (3-dic-2026)
Las finanzas personales pasan a ser el producto principal; los eventos del grupo y la calculadora son un botón más. Decidido con el dueño:
- La portada de quien entró es **Mis finanzas** (`/`): pestañas Inicio, Gastos, Ingresos, Panel e Inversiones. Inicio muestra el mes de un vistazo, lo que falta revisar, cómo anotar (foto, PDF, a mano, correos) y los últimos movimientos; abajo, «También en Juntay» lleva a Eventos (`#/eventos`) y Calculadora (`#/calculadora`). La dirección de antes, `/finanzas#/…`, redirige a `/#/…`.
- Se mantiene el servidor en Node (Express + SQLite) con sus conexiones: Google, Resend (envío y recepción), Claude y Render. No se reescribe en Python.
- Los correos de pagos llegan por reenvío (regla + importación de los últimos 2 meses). Leer el buzón por OAuth queda para después: Gmail exige verificar el permiso restringido y una evaluación de seguridad anual; Outlook es más simple y puede ir antes.
- Android: envolver la misma web (TWA) para Play Store, sin React Native.
- Sigue: ordenar el servidor en módulos, cuentas y tarjetas como sección propia, lectores por banco (BCP, Interbank, BBVA, Yape, Plin) antes de usar Claude, y exportar o borrar todos los datos.

## Positioning
No es un gestor de proyectos genérico: cada evento es su propio tablero, con cuenta regresiva, hecho para un equipo pequeño que se conoce. Cada cambio queda firmado con el nombre de quien lo hizo y se ve en vivo en los celulares de todos.

## Operating Context
- Varios eventos (confirmado 27-oct-2026): cada uno con su base, su código y su equipo; la persona ve "Tus eventos" y entra a cada pizarra.
- Ingreso con Google + código del evento (confirmado); sin Google configurado, con el nombre.
- Celular primero (confirmado); PWA instalable en Android, funciona con mala señal mostrando lo último guardado.
- La cuenta se liga a un imán del evento la primera vez ("¿Quién eres?"); ese nombre firma sus cambios.
- Reuniones del equipo por videollamada; coordinación diaria por chat.

## Capabilities and Constraints
- Módulos: Inicio, Actividades (por área, prioridad, fecha, responsables, checklist), Acuerdos (propuesto → acordado → cumplido), Equipo, Presupuesto (ingresos/gastos, cobrado/pagado, en soles PEN), Ajustes (datos del evento, respaldo JSON, reinicio demo).
- Amigo secreto (22-nov-2026): una actividad más de cada evento. Reglas (monto, fecha y lugar de entrega, endulzadas), cada quien se apunta y deja su lista de deseos, sorteo en una sola ronda con excepciones, papelito privado, mensajes anónimos en ambos sentidos, apuesta de quién te regala y revelación el día de la entrega. Las parejas no viajan en /bootstrap ni en el respaldo, y ni quien organiza las ve antes de revelar.
- Sincronización en vivo por SSE; registro de actividad con autor.
- Stack existente: React 19 + Vite + vite-plugin-pwa; API Express + SQLite (node:sqlite).
- Idioma: español (Perú).
- Pendiente (no decidido): cuentas/PIN, notificaciones push, comentarios y adjuntos, plan de mesas, despliegue en la nube.

## Brand Commitments
- Nombre: "Juntay" (decidido 22-nov-2026; antes "Juntada", que se pensó para Argentina y Uruguay y cuyo dominio .app es de otra app). Se pronuncia jun-TAY: «juntar» con el sufijo quechua -y de invitación; en quechua *hunt'ay* es completar, cumplir. Mercado: Perú, Colombia, Ecuador, Bolivia, Chile y Venezuela. "Al Fin Desayuno" es un evento dentro de la app. Tono profesional pero cálido, de equipo de empresa.
- Dominio: juntay.pe (desde 24-nov-2026). La dirección vieja de Render (alfin-desayuno.onrender.com) redirige ahí.
- No usar la identidad de ninguna marca corporativa externa.

## Evidence on Hand
- Datos de ejemplo en `server/seed.js` (nombres, montos y fechas ficticios).
- Capturas de la versión anterior en `docs/screenshots/`.
- No hay testimonios, métricas reales ni logos de cliente; no inventarlos.

## Product Principles
1. Lo mío primero: al abrir, cada persona ve en segundos qué le toca hoy.
2. El avance se siente: cada paso marcado tiene respuesta visible y suma al equipo.
3. Confianza por transparencia: cifras claras, quién hizo qué y cuándo.
4. Un pulgar basta: las acciones frecuentes se hacen en un toque desde el celular.
5. Calma en los números, calidez en los detalles.
