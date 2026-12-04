# 03: Registrar la Meta y la Marca

**What to build:** cruzar la salida normal del nivel 1 registra una sola Marca para el participante, detiene su Carrera en el resultado del nivel y le permite esperar al rival.

**Blocked by:** 02: Reintentar localmente tras una muerte.

**Status:** resolved

- [x] La Meta proviene de la transición normal de salida del nivel 1, después de que PrinceJS complete su animación de escalera.
- [x] Carrera conserva el nivel 1 y muestra inmediatamente la Marca propia y «Esperando al rival» en vez de avanzar al nivel 2.
- [x] La autoridad de Sala conserva la primera Marca por asiento, rechaza o ignora reportes posteriores y la expone únicamente a los participantes.
- [x] La Marca se basa en el cronómetro mostrado por ese participante. Pausa, muerte, reinicio, desconexión y transiciones distintas de Meta no registran una Marca.
- [x] Los contratos HTTP y D1/Worker cubren la primera Marca y reportes duplicados. Chromium demuestra la Meta mediante la animación y el comando reales de PrinceJS, sin inyectar un evento de finalización.

## Comments

Implementar este ticket en una sesión propia usando implement, TDD y code-review. El resultado comparativo y los desenlaces de quien no termina corresponden al siguiente ticket.

Implementación en `b77b3ec`, `e4d5de9` y `0de223d`, desde `0ee1d28`. PrinceJS emite `onLevelFinished` con el comando 241 al final de `climbstairs`. Carrera captura entonces su tiempo local, redondea a la décima más cercana con mitades hacia arriba y muestra la Marca y «Esperando al rival». La Sala guarda `markMs` sin redondear en el asiento autenticado. Si el jugador sale antes de que llegue la confirmación, `pagehide` envía la Marca pendiente junto con el aviso de salida y la Sala aplica ambos cambios en la misma operación.

- TDD reprodujo el `404` del reporte en HTTP y workerd, y la ausencia de «Esperando al rival» después de la animación en Chromium. La prueba HTTP de salida con una Marca pendiente también falló antes de agrupar ambas acciones.
- `npm test` pasó 16 pruebas HTTP. Una Marca de 350 ms se conserva aunque el reporte llega cuando la Sala va por 1.200 ms. El contrato comprueba duplicados, autenticación, reportes antes del arranque y una desconexión sin Marca.
- `npm run build:sites` generó el artefacto local. `npm run test:sites:worker` pasó dos pruebas con dos Workers y D1 local compartido. Los reportes concurrentes conservaron la primera Marca de cada asiento, y las credenciales ajenas o sustituidas no permitieron leerlas.
- La [prueba Chromium](../../../test/carrera-start-browser.cjs) conserva el mapa, la puerta y las animaciones originales. La [preparación](../../../test/support/prince-level-one.cjs) cambia la posición inicial del príncipe a la casilla derecha de la salida en la habitación 9. Cuando la puerta se cierra, activa el evento 3 del mapa mediante `Level.fireEvent`, como lo haría la placa. La tecla ↑ inicia la subida real y el guion observa `onLevelFinished` en el último tramo de la animación. La evidencia cubre el tramo de la salida del nivel 1.
- En el prototipo, Chromium 156.0.8078.79 y Node 24.22.3 mostraron `00:08,0` en `/carrera.html` y `00:08,8` en `/pop-with-friends/carrera.html`. La Marca apareció antes de la respuesta del servidor. Tras simular un `503`, el reintento envió el mismo tiempo local. El guion esperó también el `onNextLevel` diferido de PrinceJS y confirmó que Carrera siguió en nivel 1 sin pedir el mapa 2. El rival conservó su cronómetro y su mundo. Al salir después de su propia Meta con su reporte retenido, el rival conservó su Marca en la Sala. Jugar individual avanzó al nivel 2 por la misma salida.
- `CARRERA_TRIALS=1 npm run test:race:browser` y `npm run test:rooms:browser` pasaron en raíz y bajo `/pop-with-friends`. Pasaron las regresiones de cronómetro, pausa, cambio de pestaña, muerte, reintento, reinicio, invitación, dos asientos, Listo, recuperación previa al arranque, rival desconectado, portada, redirección del plan, seguimiento local y recursos de Jugar individual.
- `CARRERA_TRIALS=1 npm run test:sites:browser` pasó contra el artefacto de workerd con D1 local. La Meta mostró `00:08,2` antes de la confirmación, conservó la Marca pendiente del rival al salir y mantuvo Carrera en el nivel 1. También pasaron la transición de Jugar individual y las regresiones de Sala y del cronómetro.
- Standards no encontró incumplimientos. Se precisó el nombre del muestreo del cronómetro y se reutilizó la solicitud de salida. La repetición del despacho de las acciones HTTP entre los dos adaptadores queda como observación menor. Spec detectó que `pagehide` podía adelantar a un reporte en vuelo. El guardado atómico de Marca y salida cerró el hallazgo, con cobertura HTTP y Chromium.

La verificación local completa la dependencia del ticket 04. La aceptación alojada sigue pendiente.
