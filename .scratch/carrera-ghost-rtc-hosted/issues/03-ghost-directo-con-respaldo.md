# 03. Dibujar el Ghost por WebRTC con respaldo HTTPS

**Status:** borrador bloqueado por la capacidad de señalización alojada.

**Blocked by:** [01. Buzón](01-verificar-buzon-efimero.md) y [02. Sala invitada](02-jugar-sala-prueba-invitada.md). La integración del candidato depende de que el fix separado del arranque del anfitrión esté verificado.

**What to build** — Ambos participantes pueden consentir, negociar y dibujar el Ghost por WebRTC en la Sala de prueba. La Carrera continúa por HTTPS si no hay conexión directa, dejan de llegar poses vigentes o retiran el consentimiento. [Contrato y guion](../spec.md#transporte-y-comportamiento-del-ghost).

- [ ] Los dos asientos aceptan explícitamente la visibilidad de IP para la revisión vigente. Las claves son nuevas por intento, se asocian a los asientos y se verifican entre navegadores antes del primer SDP. Sustituir una clave, repetir un sobre o alterar metadatos autenticados no aplica la señal. La privada y el SDP descifrado quedan en memoria del navegador durante el intento.
- [ ] Los navegadores negocian un único DataChannel de poses sin medios y sin servidores ICE externos. Los sobres pasan por el buzón aprobado, cifrados antes de salir del navegador. El límite de autenticación del ensayo y el de negociación cierran intentos abandonados y preservan los límites del buzón.
- [ ] En ambos clientes, se distinguen señalización entregada, canal abierto y una pose dibujada. La interfaz solo indica «WebRTC directo» mientras dibuja poses vigentes de ese canal. Contrastar el mismo muestreo, validación, interpolación y apariencia por HTTPS y por WebRTC.
- [ ] Rechazar, vencer, cerrar, retirar consentimiento o perder poses válidas vuelve a HTTPS durante el resto de la Carrera y descarta la trayectoria del transporte anterior. El latido, la salida, el Cronómetro, la caducidad, las Marcas y el Resultado siguen su curso por HTTPS. Ni poses ni señalización renuevan el latido.
- [ ] Completar verificaciones técnicas sobre el candidato que contiene el fix de arranque verificado. Registrar, cuando se autorice un ensayo alojado, el SHA del candidato y el SHA de la fuente privada de Sites, versión y entorno. Proteger la versión pública jugable durante esta etapa.
- [ ] Tras las verificaciones, Isaac y Coco completan manualmente la primera prueba de producto. Registrar la ruta que realmente funcionó y distinguir máquina compartida, LAN y dos redes. Si solo quedó HTTPS, registrar respaldo y conservar pendiente la aceptación del directo.
