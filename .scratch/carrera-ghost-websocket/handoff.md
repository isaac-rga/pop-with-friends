# Traspaso del ticket 01

Implementación local en `task/ghost-wss`, desde GitHub `master` `dfaf6eb205a1fa080e9e350a89a8b5de35204436`. Commits de código: `3c19883` y `d994875`; el HEAD posterior conserva evidencia y el cierre del ticket. El informe de la sesión y el bundle señalan el HEAD completo. No hubo push, PR, merge, despliegue, Issue externo ni modificación de Cloudflare real, DNS, billing o credenciales reales.

## Alcance del diff

- Adaptador WSS automático del piloto y selección de timeline visual, respaldo HTTPS activo, continuidad entre fuentes, indicador de dibujo separado del socket, cadencia/cortes locales y HTTPS forzado.
- Permisos HTTPS de corta duración desde la autoridad de Sala/D1 y un Worker/DO independiente para enrutar poses, sin persistencia ni logs de cuadros.
- Empaquetado de Sites, una aserción de rótulo en la regresión de admisión existente, glosario, ADR de diseño, plan aprobado íntegro y evidencia local.
- Sin cambios a reglas de `shared/rooms.mjs`, migraciones D1, dependencias/lockfile ni configuración del relé RTC existente. Su cliente y rutas permanecen como trabajo de retirada del 02. No es un candidato para publicar antes del 02.

## Continuar en el mismo checkout

Conservar esta rama y su historial. Leer `AGENTS.md`, [spec.md](spec.md), los tres tickets, [verification.md](verification.md), [review.md](review.md) y [la fuente del relé](../../ghost-relay/README.md). El ticket 01 está `resolved`; 02 y 03 mantienen `ready-for-agent` y sus bloqueadores originales. No se empezaron.

Cuando se autorice trabajar en el 02, crear su rama desde el HEAD de `task/ghost-wss` y completar únicamente repetición de Salas y retirada WebRTC. Reutilizar el nuevo WSS y los límites locales de ensayo; retirar también las expectativas de navegador específicas de RTC que deja obsoletas la sustitución. Mantener la comprobación conjunta y su nueva suite para el 03 después de jugar Isaac y Coco. La frecuencia de envío y la mejora perceptual no se dan por validadas por este ticket.

## Otro checkout o sesión Cloud

Se entrega un bundle incremental local `/workspace/ghost-wss-ticket01.bundle`, sin publicación. En un clon que contenga la base indicada:

```sh
git bundle verify /ruta/ghost-wss-ticket01.bundle
git fetch /ruta/ghost-wss-ticket01.bundle task/ghost-wss:task/ghost-wss
git switch task/ghost-wss
git status --short
```

El bundle requiere el commit base de GitHub indicado arriba; si no existe en el clon, recuperar primero ese historial de `master` mediante lectura. No reemplazar una rama local que contenga cambios ajenos. Los artefactos `dist/`, dependencias de ensayo de `/tmp` y claves efímeras no forman parte del bundle. Reconstruir con `npm run build:sites` y usar el procedimiento Miniflare ya documentado en el repositorio. No se transfieren credenciales reales.

## Límites pendientes

La batería Sites de navegador no está completamente verde: el timeout de interpolación HTTPS se reprodujo en el `master` intacto y está documentado con ambas trazas. Las comprobaciones específicas del antiguo cliente WebRTC quedan para adaptar o retirar en 02. No se verificaron Safari/WebKit (ausente), relé alojado, TLS/DNS reales, dos redes, fluidez perceptual ni la próxima Sala sin espera. No hubo cambios para intentar resolver esos límites mediante infraestructura externa.
