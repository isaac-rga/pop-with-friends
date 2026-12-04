# Progreso de Sala privada

La [especificación](spec.md) conserva el diseño completo del corte de Sala y arranque. Isaac autorizó dividirlo e implementar primero la invitación compartida. El texto de la spec se conserva como antecedente; esta entrega no cierra la feature completa ni el milestone del roadmap.

| Ticket | Entrega vertical | Bloqueado por | Estado |
| --- | --- | --- | --- |
| [01](issues/01-prototipo-de-invitacion.md) | Crear Sala, invitar al segundo, nombres y capacidad, preservando Jugar | Ninguno | Resuelto como prototipo local |
| [02](issues/02-carga-y-listo.md) | Nivel 1 preparado y Listo compartido | 01 | Resuelto en local |
| [03](issues/03-arranque-comun.md) | Cuenta común de 3 segundos, un arranque y medición ≤500 ms | 02 | Resuelto en local |
| [04](issues/04-recuperacion-previa.md) | Reserva previa de 60 segundos y cancelación de la cuenta | 03 | Pendiente |
| [05](issues/05-desconexion-en-partida.md) | Continuar tras desconexión, sin recuperar ni repetir la partida | 03 | Pendiente |
| [06](issues/06-aceptacion-privada.md) | Aceptación del corte completo con dos usuarios autorizados en el sitio privado | 04, 05 | Pendiente |

El estado `ready-for-agent` de un ticket pendiente expresa que su alcance está descrito, no autorización para empezarlo ni que sus bloqueadores estén resueltos. El arranque local de 02 y 03 ya se verifica de forma separada de la aceptación privada.

Ejecución, contrato y límites: [guía del prototipo](../../docs/agents/carrera-prototype.md). Revisión: [Standards y Spec](review.md). Las pruebas locales de contextos independientes no equivalen a la prueba privada de dos usuarios.
