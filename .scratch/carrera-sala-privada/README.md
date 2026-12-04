# Progreso de Sala privada

La [especificación](spec.md) conserva el diseño completo del corte de Sala y arranque. Isaac autorizó dividirlo, implementar la invitación y completar el flujo local de arranque y desconexiones. El ticket 06 lleva la verificación del entorno privado. El milestone del roadmap conserva su alcance original.

| Ticket | Entrega vertical | Bloqueado por | Estado |
| --- | --- | --- | --- |
| [01](issues/01-prototipo-de-invitacion.md) | Crear Sala, invitar al segundo, nombres y capacidad, preservando Jugar | Ninguno | Resuelto como prototipo local |
| [02](issues/02-carga-y-listo.md) | Nivel 1 preparado y Listo compartido | 01 | Resuelto en local |
| [03](issues/03-arranque-comun.md) | Cuenta común de 3 segundos, un arranque y medición ≤500 ms | 02 | Resuelto en local |
| [04](issues/04-recuperacion-previa.md) | Reserva previa de 60 segundos y cancelación de la cuenta | 03 | Resuelto en local |
| [05](issues/05-desconexion-en-partida.md) | Continuar tras desconexión, sin recuperar ni repetir la partida | 03 | Resuelto en local |
| [06](issues/06-aceptacion-privada.md) | Aceptación del corte completo con dos usuarios autorizados en el sitio privado | 04, 05 | Integración D1 preparada, aceptación privada pendiente |

El [guion de aceptación privada](../../docs/agents/carrera-private-acceptance.md) define las pruebas que quedan por ejecutar fuera de loopback.

Ejecución, contrato y límites: [guía del prototipo](../../docs/agents/carrera-prototype.md). Revisión: [Standards y Spec](review.md). Las pruebas locales de contextos independientes no equivalen a la prueba privada de dos usuarios.
