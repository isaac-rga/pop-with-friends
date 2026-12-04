# 02. Jugar por HTTPS en una Sala de prueba invitada

**Status:** borrador pendiente de aprobación del diseño de invitación y de las superficies de prueba.

**Blocked by:** None entre tickets. El orden recomendado empieza por el [01](01-verificar-buzon-efimero.md) para confirmar que el ensayo alojado tiene salida.

**What to build** — Isaac y Coco pueden entrar a sus respectivos asientos con invitaciones dedicadas, temporales y de un uso, y completar una Carrera HTTPS en esa Sala. Los jugadores ordinarios conservan su flujo. [Admisión y consentimiento](../spec.md#admisión-y-consentimiento).

- [ ] Solo una invitación de anfitrión preautorizada puede crear la Sala de prueba. Solo la invitación preasignada a Coco puede reclamar el asiento restante. La Sala registra su modo en el servidor al crearse.
- [ ] El Worker rechaza invitaciones caducadas, reutilizadas, falsas, para la otra función o para otra Sala. En una carrera concurrente por la misma invitación se concede únicamente un asiento. La recuperación previa a la salida rota la conexión según el contrato de Sala.
- [ ] El flujo ordinario crea y abre Salas HTTPS con el contrato existente. Una URL o dato de cliente no puede activar el modo experimental. Las Salas ya creadas conservan su configuración. Una solicitud ordinaria no habilita ni descubre señalización.
- [ ] Ambos asientos invitados pueden cargar, marcar Listo, salir juntos y llegar al Resultado compartido por HTTPS. La interfaz de la Sala de prueba identifica el transporte efectivo. Caducar el acceso experimental no interrumpe una Carrera que continúa por HTTPS dentro de los límites normales de Sala.
- [ ] Verificar expiración, origen, acceso, regresiones de Sala y el arranque de ambos asientos en el artefacto candidato. Revisar que solo se provisionen huellas y plazos; las capacidades en claro se entregan por un canal privado autorizado y quedan fuera de la evidencia.
