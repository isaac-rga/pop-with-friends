# 02. Jugar por HTTPS en una Sala de prueba invitada

**Status:** in-progress

**Blocked by:** None

El buzón pendiente en el [ticket 01](https://github.com/isaac-rga/pop-with-friends/blob/7d6ccfab45df0d3e6caa2aed7813f967f5eeaa5d/.scratch/carrera-ghost-rtc-hosted/issues/01-verificar-buzon-efimero.md) bloquea el modo directo alojado. La admisión HTTPS es independiente.

Isaac y Coco pueden entrar a sus respectivos asientos con invitaciones dedicadas, temporales y de un uso, y completar una Carrera HTTPS en esa Sala. Los jugadores ordinarios conservan su flujo. [Admisión y consentimiento](../spec.md#admisión-y-consentimiento).

- [x] Solo una invitación de anfitrión preautorizada puede crear la Sala de prueba. Solo la invitación preasignada a Coco puede reclamar el asiento restante. La Sala registra su modo en el servidor al crearse.
- [x] El Worker rechaza invitaciones caducadas, reutilizadas, falsas, para el otro rol o para otra Sala. Las peticiones concurrentes por una invitación conceden un solo asiento y los reintentos dejan la asignación intacta. La recuperación previa a la salida rota la conexión según el contrato de Sala.
- [x] El flujo ordinario crea y abre Salas HTTPS con el contrato existente. El modo depende del estado del servidor. Las Salas ya creadas conservan su configuración. Las rutas de señalización devuelven `404`.
- [x] Ambos asientos cargan, marcan Listo y salen juntos en Chromium. El Worker confirma el Resultado compartido tras expirar la ventana de admisión. La interfaz muestra «HTTPS».
- [x] Verificar expiración, origen, acceso, regresiones de Sala y arranque de ambos asientos en el artefacto local. Las pruebas provisionan únicamente huellas de capacidades sintéticas y su plazo.
- [ ] Con autorización de la versión y del entorno, preparar y entregar las dos invitaciones reales por un canal privado. Isaac y Coco completan una Carrera HTTPS en el candidato alojado.

## Configuración y recuperación

La [migración 0002](../../../drizzle/0002_carrera_trial_admission.sql) añade una tabla vacía para un ensayo. El Worker queda cerrado a la admisión de prueba hasta que un operador autorizado prepare en D1 una fila `slot = 1` con `host_invitation` y `guest_invitation` como huellas SHA-256 hexadecimales de dos capacidades distintas y `expires_at` en milisegundos Unix. El Worker rellena `room_id` al admitir al anfitrión. El mismo estado de Sala que asigna el asiento de invitada registra el uso de su invitación. El ensayo utiliza el binding D1 existente.

El formato del fragmento de `carrera.html` es `#trial=<rol>.<capacidad>`, donde el rol es `host` o `guest`. El anfitrión crea la Sala primero. El navegador retira el fragmento del historial antes del POST de mismo origen y por HTTPS. Antes del envío genera una credencial de recuperación aleatoria y la guarda en el almacenamiento de la pestaña. El POST lleva solo su huella. El Worker vincula esa huella al asiento junto con el consumo de la invitación. Así, si se pierde la respuesta, el navegador puede recuperar el asiento con la credencial conservada. Se puede recargar en esa pestaña y recuperar el asiento dentro de la reserva habitual de 60 segundos antes de la salida. Un código de admisión gastado sigue cerrado aunque expire esa reserva. La Sala de prueba tiene un cupo separado.

## Verificación local

- `npm run build:sites` genera el Worker sin identidad de despliegue.
- `npm run test:sites:worker` verifica la migración sobre una Sala existente, la doble instancia D1, el consumo único, la separación de cupos y credenciales, y el Resultado HTTPS después de expirar la admisión.
- `node test/carrera-start-browser.cjs --sites-worker --trial-admission` usa dos contextos sobre HTTPS local. Pierde la respuesta de admisión y fuerza un fallo de carga en cada rol. Verifica la recuperación de ambos asientos, «Reintentar carga», la recarga de página y el primer paso jugable. Comprueba el bloqueo de envíos por HTTP, la ausencia de invitaciones en las URL de las solicitudes y la ausencia de solicitudes de señalización.

## Comparación A/B de la interpolación HTTPS

A corresponde a `81190e8b9d2dfa9e49dac77eb88982bde5a01103` y B a `8fac3fcad12d036fd86cf1c8f326aaf933ae8e34`. Se compilaron por separado y se ejecutaron en orden A, B, B, A, A, B con Chromium 156.0.8078.79, Node 24.22.3 y Miniflare 4.20260730.0. Ambos usaron `/carrera.html`, Workerd, D1 local con las mismas migraciones y dos asientos ordinarios. Se repitieron la aparición y los controles del caso original en Habitación 1 (paso, giro, salto y carrera con caída) en ambos sentidos. La instrumentación temporal leyó las respuestas de la API y el resultado del barrido, sin alterar las poses ni el reloj.

| Revisión | Intermedias que contó la prueba anterior, por repetición | Intermedias que devolvió el sampler | Rechazos del barrido | Medianas de edad por sentido |
| --- | --- | --- | --- | --- |
| A | 1, 0, 0 | 1, 0, 0 | 8, 9, 10 | 145–168 ms |
| B | 0, 0, 1 | 2, 0, 1 | 18, 8, 11 | 115–170 ms |

El criterio anterior habría fallado en dos de tres repeticiones de cada revisión. El barrido descartó pares en Habitación 1 en ambas. En B también se observaron dos devoluciones intermedias que el contador clasificó como poses observadas. Con una secuencia fija en la fila libre de Habitación 20, el barrido no rechazó pares. La entrega a cadencia natural produjo 0, 30 y 7 intermedias en A y 2, 9 y 2 en B. Las respuestas de Ghost recibidas fueron HTTP 200 y los snapshots conservaron las fases de espera, cuenta atrás e inicio con `interpolateGhost: true`. La comparación no mostró una diferencia de contrato ni un fallo específico de admisión. El [caso del muro inferior](https://github.com/isaac-rga/pop-with-friends/blob/17acee50b2216ca63a3bb5e1398a85b32d29c19b/.scratch/carrera-ghost-barrido/issues/01-barrido-sobre-muro-inferior.md) sirvió de referencia para comprobar la geometría.

La prueba del recorrido original conserva la validación de poses y animaciones, aislamiento de mundos, latido y recuperación visual. La aserción de interpolación usa dos extremos fijos en una trayectoria comprobada como libre de Habitación 20. Publica cada extremo con el asiento sintético del corredor antes del poll del observador, fechándolo a partir del reloj del Worker. El navegador recibe la respuesta real por HTTPS del Worker respaldado por D1. La aserción exige que Phaser tenga en cámara un Shadow Man renderizable con una coordenada estrictamente entre ambos extremos. El barrido real sigue rechazando el borde y el trayecto que se superpone con el muro. No se modificaron el renderizado, el suavizado ni la admisión.

Para reproducir la comparación enfocada, compilar cada SHA en su propio checkout, usar las mismas migraciones locales y ejecutar `node test/carrera-start-browser.cjs --sites-worker --ghost-interpolation` con los mismos archivos de prueba y soporte de esta revisión.

Los extremos publicados fueron x=253 y x=274, con y=55 y fotograma `kid-151`. La prueba enfocada pasó 3/3 en A (x=269,67, 254,19 y 255,74) y 3/3 en B (x=253,51, 258,84 y 255,64). Las seis repeticiones conservaron el bloqueo de borde y muro.

Los extremos publicados fueron x=253 y x=274. El sprite dibujó x=269,67, 254,19 y 255,74 en A, y x=253,51, 258,84 y 255,64 en B. Las seis repeticiones verificaron también ambos bloqueos. En un build local desechable, forzar al sampler a devolver únicamente el extremo más reciente hizo fallar la aserción de posición intermedia.

## Comments

La implementación del ticket 02 queda para revisión en `feature/carrera-rtc-admision-hosted`. Las comprobaciones se ejecutaron sobre Workerd con D1 local y Chromium.

El éxito «WebRTC directo» registrado en la [especificación](../spec.md) corresponde a Chrome y Safari en una misma Mac. La prueba técnica del ticket 02 se ejecuta en Chromium con HTTPS local. Quedan pendientes la Carrera manual en Sites y la comprobación directa entre redes. La versión pública de referencia es v6.
