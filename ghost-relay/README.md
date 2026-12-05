# Relé visual del Ghost (fuente local)

Este código prepara el ticket 01 de [Ghost por WebSocket](../.scratch/carrera-ghost-websocket/spec.md). No está publicado. El release requiere completar el ticket 02 y retirar WebRTC antes de activarlo. No se ha modificado el relé de señalización anterior ni su configuración.

`worker.mjs` y `GhostRelay` se ejecutan como un Worker y Durable Object separados del Worker de Sala. `wrangler.json` describe el módulo para ensayos y revisión; no contiene un origen, cuenta, ruta ni credencial real. No ejecutar comandos de publicación en este trabajo.

## Contrato

La Sala emite `POST api/carrera/room/wss/permission` por HTTPS, con la credencial de asiento actual y `{ raceId }`. Solo admite una Sala de prueba iniciada con dos asientos conectados y sin Marca; devuelve un permiso Ed25519 de hasta cuatro segundos, acotado a origen, Sala, Carrera, Nivel 1, rol, asiento y revisión. Solicitar el permiso no renueva el heartbeat de Carrera. HTTPS sigue siendo la autoridad y no realiza llamadas al relé para dar salida o registrar resultados.

El navegador abre `/ghost` con los subprotocolos `carrera-ghost-v1` y `cap.<permiso>`; el servidor negocia solo el primero. No hay credenciales en URLs. Renueva el permiso por HTTPS aproximadamente cada segundo y lo entrega mediante `{ type: "authorize", capability }`. Un permiso vencido cierra el socket; después de dejar la Sala o cruzar Meta no puede renovarse. El límite de revocación es el vencimiento del permiso ya emitido (máximo cuatro segundos), sin dependencia de una notificación externa.

Los cuadros de movimiento son `{ type: "pose", raceId, level: 1, sample }`, con el esquema visual existente (secuencia, vida, instante desde la salida y pose/Habitación). El receptor devuelve `{ type: "received", sequence }`. El relé valida contexto, orden, vida y frescura según la salida HTTPS firmada. Solo mantiene contadores y metadatos de autorización en memoria; cada receptor tiene como máximo una pose enviada sin acuse. Las siguientes se descartan hasta el acuse. No hay reproducción de historial, almacenamiento de poses, logging de cuadros, señalización de pares, STUN, TURN ni cifrado por encima de WSS. Cloudflare puede leer los cuadros.

## Bindings para un entorno local

- Worker de Sala: `CARRERA_WSS_RELAY_ORIGIN` (origen HTTPS exacto del doble local) y `CARRERA_WSS_SIGNING_KEY` (PKCS8 Ed25519 base64url generado para el ensayo).
- Relé: `ALLOWED_ORIGIN` (origen HTTPS exacto del Worker local), `AUTHORITY_PUBLIC_KEY` (SPKI correspondiente base64url), `GHOSTS` (binding privado de `GhostRelay`).
- Sin esos bindings, la Carrera y el Ghost siguen por HTTPS. Las Salas ordinarias no crean sockets ni solicitan permisos WSS.

Usar `test/support/sites-runtime.cjs` y las migraciones ya existentes en Miniflare, añadir este módulo como un segundo Worker y resolver su origen de ensayo a loopback. Emplear claves e invitaciones sintéticas. No se requieren migraciones D1 nuevas ni recursos Cloudflare reales para revisar el código. Evidencia y límites en [verification.md](../.scratch/carrera-ghost-websocket/verification.md).
