# 01: Señal y reconexión

**What to build:** Durante Carrera en nivel 1, si un participante pierde contacto, el rival ve «Señal intermitente» mientras el intento sigue pendiente. Si vuelve a tiempo, los dos continúan con el mismo juego y Cronómetro. Si la Sala recibe una salida o vence el plazo, el intento se cierra y conserva cualquier Marca confirmada.

**Blocked by:** None

**Status:** ready-for-agent

## Criterios de aceptación

- [ ] Dos participantes entran por enlace privado sin login y pulsan Listo. Una interrupción durante la Carrera cambia el aviso al estado provisional, incluso si el observador deja de recibir respuestas. Al volver la señal válida, el aviso se retira y la pestaña que seguía abierta continúa sin repetir la salida, pausar el juego ni reiniciar o rebobinar el Cronómetro. Se conserva la disponibilidad y la recuperación previas a Listo y durante la cuenta de salida.
- [ ] La autoridad de Sala mide 15.000 ms desde el último contacto válido de la conexión activa. A los 14.999 ms todavía se puede renovar el contacto. En el corte o después el asiento sin Marca queda «No terminó» y una petición tardía no lo reactiva. Se prueban uno y varios fallos de petición y la pérdida de una respuesta después de que la Sala aceptó el contacto. La consulta de solo lectura del Resultado no renueva el plazo.
- [ ] Si la Sala recibe la salida explícita, cierra el intento en ese momento. Una recarga, cierre o navegación tras arrancar pierde la conexión activa y no permite recuperar la Carrera desde un enlace, nueva pestaña o restauración de página. Si el aviso de salida se pierde, el rival puede ver «Señal intermitente» hasta el vencimiento. «Rival desconectado» se reserva para un desenlace definitivo de conexión, separado del límite general de Carrera.
- [ ] Una Meta real durante el silencio permite reenviar la misma Marca mientras sea admisible. El rival nunca ve una Marca pendiente como confirmada. Duplicados, salidas y operaciones concurrentes conservan la primera Marca válida por asiento. Una pestaña que sigue abierta puede consultar el Resultado tras un desenlace definitivo sin reactivar su intento.
- [ ] Los dos participantes obtienen el mismo Resultado. Se conservan el empate y la comparación a la décima mostrada, el resultado con un único finalista y «Sin ganador» si nadie llega. Una Meta aceptada a los 599.999 ms puede contar. A los 600.000 ms ya no se acepta y la recuperación no amplía el límite.
- [ ] Verificar el flujo visible con dos contextos independientes y el corte exacto en el contrato HTTP con reloj de Sala controlado. Comprobar el estado compartido y los reportes concurrentes con Worker y D1 local. Registrar la disponibilidad de Miniflare y cualquier comprobación pendiente.

[Especificación de Ghost](../spec.md).

## Comments

Implementar en una sesión propia de Codex Cloud. Registrar el SHA, la evidencia y las limitaciones de la sesión.
