# 01: Ghost por WebSocket en una Sala de prueba

**Status:** in-progress
**Blocked by:** None.

**What to build:** Una Sala de prueba de dos invitados conecta automáticamente por WSS y dibuja el movimiento del rival con interpolación. Si el relé no conecta o deja de entregar poses frescas, el Ghost vuelve a HTTPS; tras reconectar, solo vuelve a WSS cuando ya puede dibujar una pose fresca. Las Salas ordinarias, el Cronómetro, la Meta, las Marcas y el Resultado mantienen la autoridad y el flujo HTTPS.

- [ ] Dos asientos admitidos intercambian solo poses visuales y contexto mínimo, sin guardar poses en Cloudflare.
- [ ] La animación remota prioriza muestras recientes, sin reproducir el atraso ni interpolar cruzando Habitación, muerte, reaparición o Meta.
- [ ] Distinguir transporte efectivo del estado de conexión; ofrecer HTTPS forzado para comparar la misma versión.
- [ ] Que un fallo del relé no interrumpa una Carrera ni afecte una Sala ordinaria.
- [ ] Validar en entorno de desarrollo con checks existentes y dejar evidencia; la prueba conjunta de aceptación y su automatización son del 03.

## Comments

Implementación autorizada en esta sesión; base GitHub `origin/master` = `dfaf6eb205a1fa080e9e350a89a8b5de35204436`, rama `task/ghost-wss`. Superficies autorizadas: checks existentes y verificación de desarrollo desde la entrada real con Worker/D1 local. No se añade la suite de aceptación conjunta del 03.
