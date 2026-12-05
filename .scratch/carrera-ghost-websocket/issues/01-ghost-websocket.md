# 01: Ghost por WebSocket en una Sala de prueba

**Status:** resolved
**Blocked by:** None.

**What to build:** Una Sala de prueba de dos invitados conecta automáticamente por WSS y dibuja el movimiento del rival con interpolación. Si el relé no conecta o deja de entregar poses frescas, el Ghost vuelve a HTTPS; tras reconectar, solo vuelve a WSS cuando ya puede dibujar una pose fresca. Las Salas ordinarias, el Cronómetro, la Meta, las Marcas y el Resultado mantienen la autoridad y el flujo HTTPS.

- [x] Dos asientos admitidos intercambian solo poses visuales y contexto mínimo, sin guardar poses en Cloudflare.
- [x] La animación remota prioriza muestras recientes, sin reproducir el atraso ni interpolar cruzando Habitación, muerte, reaparición o Meta.
- [x] Distinguir transporte efectivo del estado de conexión; ofrecer HTTPS forzado para comparar la misma versión.
- [x] Que un fallo del relé no interrumpa una Carrera ni afecte una Sala ordinaria.
- [x] Validar en entorno de desarrollo con checks existentes y dejar evidencia; la prueba conjunta de aceptación y su automatización son del 03.

## Comments

Implementación autorizada en esta sesión; base GitHub `origin/master` = `dfaf6eb205a1fa080e9e350a89a8b5de35204436`, rama `task/ghost-wss`. Superficies autorizadas: checks existentes y verificación de desarrollo desde la entrada real con Worker/D1 local. No se añade la suite de aceptación conjunta del 03.


Resuelto localmente: implementación `3c19883`, correcciones de revisión `d994875` y evidencia posterior en esta rama. [Verificación](../verification.md) y [revisión](../review.md). Los checks Node (32), Worker/D1 (25), navegación y Carrera del prototipo pasaron; el smoke real de admisión/WSS/HTTPS/Meta usó dos perfiles Chromium y el relé local real. El timeout de interpolación HTTPS Sites se reproduce también en el master intacto y queda documentado; Safari, Cloudflare alojado y aceptación perceptual en dos redes no fueron verificados. No se afirma aceptación del piloto ni autorización para publicar. 02/03 permanecen `ready-for-agent` sin trabajo iniciado.
