# Verificación local del ticket 01

Base: GitHub `master` `dfaf6eb205a1fa080e9e350a89a8b5de35204436`. Rama: `task/ghost-wss`. Sin publicación ni modificación de infraestructura real.

## Superficies y método

Se respetó el límite aprobado: checks existentes y una comprobación de desarrollo desde `/carrera.html#trial=host.…` y `#trial=guest.…`, dos perfiles Chromium nuevos, los formularios de admisión y el botón Listo reales. No se añadió una suite ni se convirtió el recorrido de aceptación de Isaac y Coco en pruebas automatizadas. La comprobación desechable se ejecutó desde `/tmp/carrera-development.cjs`, fuera del repositorio.

El build de Sites usó el manifiesto de ejemplo sin identidad de despliegue. Miniflare `4.20260730.0` ejecutó ese Worker y D1 local con las migraciones existentes. Un segundo Worker local ejecutó `ghost-relay/worker.mjs` y el Durable Object real mediante WSS en loopback; se generaron claves Ed25519 e invitaciones sintéticas solo en memoria. `relay.test` se resolvió exclusivamente a loopback en ese navegador. La excepción de certificado se limitó al Chromium de ensayo con el certificado local de Miniflare. No se consultaron secretos reales.

Miniflare se preparó con el procedimiento existente de `docs/agents/carrera-sites-runbook.md`, en `/tmp/carrera-tools`, con `--ignore-scripts`; se conservó el Playwright ya instalado mediante `NODE_PATH`. No se modificaron dependencias, lockfile ni tooling del proyecto.

## Observado en desarrollo

- Permisos de ambos asientos por HTTPS: `200`. Los sockets WSS transportaron muestras visuales y los dos indicadores llegaron a `WSS · pose visible` a través del reporte real de dibujo de Phaser.
- Corte de socket del anfitrión: su dibujo pasó a `HTTPS · pose visible`; Cronómetro `00:06,0` antes, `00:06,6` durante y `00:09,3` tras recuperar. El otro perfil continuó. Tras reconectar, ambos indicadores volvieron a WSS con una muestra válida, no por el solo evento `open`.
- Control «Usar solo HTTPS»: anfitrión en `HTTPS · pose visible`, rival todavía en WSS, Cronómetros `00:12,7` y `00:12,8`. La selección se conserva en el historial de esa pestaña.
- Se corrigió un fallo observado: la renovación coincidía con un envío en cola y cerraba innecesariamente el socket. Las poses ahora se omiten si hay datos pendientes; los pequeños cuadros de autorización/acuse tienen un límite separado. El relé solo permite una pose pendiente de acuse por receptor y descarta muestras intermedias, sin cola de poses.
- La revisión de continuidad añadió una barrera compartida de vida/Habitación entre HTTPS y WSS; una muerte o transición conocida por un transporte impide que el otro vuelva a dibujar una observación anterior. No se interpolan los cambios de fuente ni los cortes.

Capturas locales, con apodos sintéticos y sin invitaciones: [anfitrión HTTPS forzado](evidence/development-0.png), [invitado WSS](evidence/development-1.png). Son evidencia de desarrollo, no aceptación de fluidez.

## Checks existentes

- `npm test`: 32/32 antes del cambio y 32/32 tras implementarlo.
- `npm run build:sites`: correcto; sin `project_id` de despliegue.
- `NODE_PATH=/tmp/carrera-tools/node_modules:$NODE_PATH npm run test:sites:worker`: 25/25, sin modificar pruebas.
- `npm run test:rooms:browser`: raíz y `/pop-with-friends`; tres contextos, asiento tercero rechazado, entrada individual, recursos, redirección y seguimiento local correctos.
- Las regresiones largas de Carrera se registran al terminar en el ticket y el informe final.
- `node --check` en los módulos nuevos y `git diff --check`: correctos.

## Compatibilidad y límites

Se consultó la guía local JavaScript de Modern Web Guidance. El cliente usa `URL`/`URLSearchParams`, eventos estándar y WebSocket con fallback HTTPS. `WebSocket.bufferedAmount` es Baseline Widely available y está soportado en Chromium y Safari según [MDN](https://developer.mozilla.org/en-US/docs/Web/API/WebSocket/bufferedAmount). Se usa la API estándar de sockets de Cloudflare y estado efímero del Durable Object, sin `storage` ni hibernación de poses; véase [Cloudflare Durable Object State](https://developers.cloudflare.com/durable-objects/api/state/).

Chromium `156.0.8078.79`, Node `24.22.3`. Safari/WebKit no está instalado; no se verificó su ejecución. No se probó Cloudflare alojado, TLS/DNS reales, permisos de publicación, conectividad entre redes distintas, latencia de ida ni mejora perceptual. No se cambió la frecuencia de simulación ni se presenta la cadencia observada localmente como una frecuencia definitiva. La retirada de WebRTC y la repetición de Salas pertenecen al 02; la aceptación conjunta y las nuevas regresiones, al 03.
