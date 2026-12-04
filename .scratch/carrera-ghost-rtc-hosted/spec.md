# Ghost directo en la Sala de prueba invitada

**Status:** ready-for-agent. Isaac aprobó la entrada informada y el inicio automático. Este corte porta el cliente experimental a la autoridad de 03B y al protocolo del relé 03A.

## Problema y solución

Isaac y Coco quieren correr desde sus enlaces de la Sala de prueba y comparar el Ghost directo con el respaldo HTTPS. La entrada existente informa que la IP puede ser visible al rival. Los asientos admitidos comienzan la negociación automáticamente cuando ambos corren. Cada participante puede elegir HTTPS y terminar la misma Carrera.

## Criterios de diseño

- La admisión informada pertenece al asiento invitado. La recuperación conserva el asiento y su opción de transporte. Una Sala anterior o ordinaria conserva HTTPS. Sin configuración válida la vía directa queda cerrada.
- La entrada existente registra la versión del aviso para el asiento admitido. «Usar solo HTTPS» cierra la vía directa en la Sala, incluso antes de Listo. La pestaña conserva esa elección como un indicador booleano mientras recupera el asiento y reenvía la retirada si se perdió la primera solicitud. Un fallo de conexión durante la Carrera también consume el intento.
- La autoridad del mismo origen vincula las claves públicas efímeras a los dos asientos, el sitio, la revisión, la Sala, la Carrera, el intento y su vencimiento. Solo la autoridad puede asociar una clave a un asiento. Solo la Sala recibe las claves públicas durante el armado. Las elimina del estado actual al emitir ambos permisos o cerrar el intento. Las claves privadas se generan como no exportables. ECDH P-256, HKDF-SHA-256 y AES-GCM autentican la transcripción y la dirección de cada sobre. El relé recibe únicamente las capacidades de alcance, los sobres opacos y sus acuses. El Worker de Sala carece de campos para SDP, candidatos y sobres.
- El intento es terminal al fallar, caducar, perder frescura, dejar de ser visible o revocarse. Se conserva el latido HTTPS y la verificación directa se hace aproximadamente una vez por segundo con una sola petición en vuelo y un máximo de cuatro segundos de frescura, medido desde cada solicitud. Un canal abierto sin muestras válidas regresa a HTTPS tras dos segundos de silencio visual. Una Marca también cierra el intento.
- WebRTC lleva muestras visuales. El Cronómetro, la Meta, las Marcas y el Resultado dependen de HTTPS. La interfaz muestra «WebRTC directo» cuando dibuja una pose válida recibida por el canal. La negociación, el canal sin dibujo y el respaldo se distinguen.
- El candidato de producción configura STUN `stun.cloudflare.com:3478` y la configuración de Workers Free adoptada en 03A. El ticket se verifica con fixtures locales y no activa infraestructura ni invitaciones reales.

## Superficies de verificación

El Worker empaquetado con D1 y Chromium con dos perfiles recorren las invitaciones, carga, Listo, salida, dibujo y respaldo. Se comprueban permisos de asientos, rechazo de claves o intentos ajenos, ausencia de SDP persistido, revocación, caída y continuidad de la Carrera. La campaña individual, salas ordinarias, carga, reintento, Meta y Resultado conservan sus suites.

[Ticket 03C](issues/03C-integrar-cliente-directo.md) · [Relé 03A](issues/03A-probar-rele-cloudflare.md) · [Autoridad 03B](issues/03B-integrar-autoridad-sala-prueba.md)
