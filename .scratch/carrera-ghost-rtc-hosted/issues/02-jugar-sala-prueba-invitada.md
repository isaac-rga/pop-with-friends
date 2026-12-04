# 02. Jugar por HTTPS en una Sala de prueba invitada

**Estado.** Implementación para revisión en `feature/carrera-rtc-admision-hosted`, con comprobación técnica en Workerd, D1 local y Chromium.

El buzón pendiente en el [ticket 01](../spec.md#buzón-de-señalización) bloquea el modo directo alojado. La admisión HTTPS es independiente.

Isaac y Coco pueden entrar a sus respectivos asientos con invitaciones dedicadas, temporales y de un uso, y completar una Carrera HTTPS en esa Sala. Los jugadores ordinarios conservan su flujo. [Admisión y consentimiento](../spec.md#admisión-y-consentimiento).

- [x] Solo una invitación de anfitrión preautorizada puede crear la Sala de prueba. Solo la invitación preasignada a Coco puede reclamar el asiento restante. La Sala registra su modo en el servidor al crearse.
- [x] El Worker rechaza invitaciones caducadas, reutilizadas, falsas, para el otro rol o para otra Sala. Las peticiones concurrentes por una invitación conceden un solo asiento y los reintentos dejan la asignación intacta. La recuperación previa a la salida rota la conexión según el contrato de Sala.
- [x] El flujo ordinario crea y abre Salas HTTPS con el contrato existente. El modo depende del estado del servidor. Las Salas ya creadas conservan su configuración. Las rutas de señalización devuelven `404`.
- [x] Ambos asientos cargan, marcan Listo y salen juntos en Chromium. El Worker confirma el Resultado compartido tras expirar la ventana de admisión. La interfaz muestra «HTTPS».
- [x] Verificar expiración, origen, acceso, regresiones de Sala y arranque de ambos asientos en el artefacto local. Las pruebas provisionan únicamente huellas de capacidades sintéticas y su plazo.
- [ ] Con autorización de la versión y del entorno, preparar y entregar las dos invitaciones reales por un canal privado. Isaac y Coco completan una Carrera HTTPS en el candidato alojado.

## Configuración y recuperación

La [migración 0002](../../../drizzle/0002_carrera_trial_admission.sql) añade una tabla vacía para un ensayo. El Worker queda cerrado a la admisión de prueba hasta que un operador autorizado prepare en D1 una fila `slot = 1` con `host_invitation` y `guest_invitation` como huellas SHA-256 hexadecimales de dos capacidades distintas y `expires_at` en milisegundos Unix. El Worker rellena `room_id` al admitir al anfitrión. El mismo estado de Sala que asigna el asiento de invitada registra el uso de su invitación. El ensayo utiliza el binding D1 existente.

El formato del fragmento de `carrera.html` es `#trial=<rol>.<capacidad>`, donde el rol es `host` o `guest`. El navegador retira el fragmento del historial antes del envío por POST de mismo origen y por HTTPS. Tras una admisión exitosa guarda solo la credencial de recuperación de la Sala en el almacenamiento de la pestaña. Se puede recargar en esa pestaña y recuperar el asiento dentro de la reserva habitual de 60 segundos antes de la salida. Un código de admisión gastado sigue cerrado aunque expire esa reserva.

## Verificación local

- `npm run build:sites` genera el Worker sin identidad de despliegue.
- `npm run test:sites:worker` verifica la migración sobre una Sala existente, la doble instancia D1, los reintentos y los rechazos, las credenciales de ambos roles y el Resultado HTTPS después de expirar la admisión.
- `node test/carrera-start-browser.cjs --sites-worker --trial-admission` usa dos contextos sobre HTTPS local. Fuerza un fallo de carga en cada rol, verifica «Reintentar carga», recarga ambos asientos y comprueba el primer paso jugable de ambos. Comprueba que las invitaciones queden fuera de las URL de las solicitudes y que el navegador no pida señalización.

El éxito «WebRTC directo» registrado en la [especificación](../spec.md) corresponde a Chrome y Safari en una misma Mac. La prueba técnica del ticket 02 se ejecuta en Chromium con HTTPS local. Quedan pendientes la Carrera manual en Sites y la comprobación directa entre redes. La versión pública de referencia es v6.
