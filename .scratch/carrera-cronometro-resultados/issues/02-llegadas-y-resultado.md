# 02: Reintentar localmente tras una muerte

**What to build:** un participante que muere en Carrera vuelve a intentar el nivel 1 después de una cuenta local de tres segundos, sin afectar el mundo ni el cronómetro del rival.

**Blocked by:** 01: Mostrar el cronómetro común de Carrera.

**Status:** resolved

- [x] La muerte en Carrera muestra una cuenta local de tres segundos y reinicia solo el nivel local.
- [x] El cronómetro común incluye esa espera. El rival continúa jugando y su mundo no recibe reinicio, cuenta ni nuevo arranque de Sala.
- [x] Muerte, pausa y reinicio no generan Marca ni transición al nivel 2.
- [x] Chromium verifica la muerte real de PrinceJS, el reinicio local y la independencia del rival. Jugar individual conserva su muerte y reinicio existentes.

## Comments

Implementar este ticket en una sesión propia usando implement, TDD y code-review. La aceptación se realiza localmente. Una prueba alojada se programa aparte después de integrar una versión autorizada.

Implementación en `26d4cac` y `789b5ec`, desde la base `69dd1a0`. La cuenta empieza en el primer paso de simulación que detecta la muerte. Al vencer, el adaptador reinicia el nivel local y confirma la vuelta al juego con el primer paso del príncipe nuevo.

- El ciclo TDD reprodujo el fallo con `CARRERA_TRIALS=1 npm run test:race:browser` antes de cambiar el adaptador. El guardia mató al príncipe y Chromium agotó la espera de «Reintento en 3…».
- `npm run test:race:browser` pasó con Chromium 156.0.8078.79 y Node 24.22.3. Dos contextos jugaron el mapa original. El teclado atravesó el suelo que cae y llegó sin espada al guardia de la habitación 3. La cuenta duró 3.046,5 ms en raíz y 3.043,5 ms en `/pop-with-friends`. El rival se movió durante la espera y conservó su mundo. Cada contexto recibió un solo arranque de Sala y ambos cronómetros siguieron contando.
- La repetición con `CARRERA_TRIALS=1 npm run test:race:browser` volvió a comprobar la muerte y el reintento con 3.042,2 ms en raíz y 3.025,0 ms bajo el prefijo.
- Durante la muerte, la pausa y el reinicio, las pruebas observaron cero señales de final, escrituras a la Sala y solicitudes del mapa 2. También pasaron las regresiones de salida común, cancelación de cuenta, recuperación de ambos asientos y rival desconectado.
- `npm test` pasó 15 pruebas HTTP. `npm run build:sites` generó el artefacto local y `npm run test:sites:worker` pasó dos pruebas con workerd y D1 compartido.
- `npm run test:rooms:browser` pasó en raíz y bajo el prefijo. Jugar individual conservó la muerte, el aviso «Press Button to Continue» y el reinicio con Enter. Tras una espera intermitente en el guion de teclado, `f320615` cerró los otros contextos del guion antes de conducir al príncipe individual.
- `npm run test:sites:browser` pasó sobre el artefacto de workerd con D1 local. La cuenta de Carrera duró 3.294,9 ms y el reintento mantuvo ambos cronómetros, el mundo del rival y un solo arranque por contexto. También pasó el guion individual. Las dependencias del entorno de pruebas están en el [runbook local](../../../docs/agents/carrera-sites-runbook.md).

Standards motivó compartir la lectura del cronómetro en las pruebas y verificar el estado del príncipe recreado. La prueba individual lee el aviso del canvas a través del texto que renderiza Phaser. Spec motivó medir desde el daño letal, confirmar el reinicio cuando el mundo vuelve a simular y ampliar los controles de pausa y reinicio manual. La evidencia cubre Chromium sin interfaz y servidores locales. La aceptación alojada sigue pendiente.
