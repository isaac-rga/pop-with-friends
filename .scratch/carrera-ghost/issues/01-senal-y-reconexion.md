# 01: Señal y reconexión

**What to build:** Durante Carrera en nivel 1, si un participante pierde contacto, el rival ve «Señal intermitente» mientras el intento sigue pendiente. Si vuelve a tiempo, los dos continúan con el mismo juego y Cronómetro. Si la Sala recibe una salida o vence el plazo, el intento se cierra y conserva cualquier Marca confirmada.

**Blocked by:** None

**Status:** resolved

## Criterios de aceptación

- [x] Dos participantes entran por enlace privado sin login y pulsan Listo. Una interrupción durante la Carrera cambia el aviso al estado provisional, incluso si el observador deja de recibir respuestas. Al volver la señal válida, el aviso se retira y la pestaña que seguía abierta continúa sin repetir la salida, pausar el juego ni reiniciar o rebobinar el Cronómetro. Se conserva la disponibilidad y la recuperación previas a Listo y durante la cuenta de salida.
- [x] La autoridad de Sala mide 15.000 ms desde el último contacto válido de la conexión activa. A los 14.999 ms todavía se puede renovar el contacto. En el corte o después el asiento sin Marca queda «No terminó» y una petición tardía no lo reactiva. Se prueban uno y varios fallos de petición y la pérdida de una respuesta después de que la Sala aceptó el contacto. La consulta de solo lectura del Resultado no renueva el plazo.
- [x] Si la Sala recibe la salida explícita, cierra el intento en ese momento. Una recarga, cierre o navegación tras arrancar pierde la conexión activa y no permite recuperar la Carrera desde un enlace, nueva pestaña o restauración de página. Si el aviso de salida se pierde, el rival puede ver «Señal intermitente» hasta el vencimiento. «Rival desconectado» se reserva para un desenlace definitivo de conexión, separado del límite general de Carrera.
- [x] Una Meta real durante el silencio permite reenviar la misma Marca mientras sea admisible. El rival nunca ve una Marca pendiente como confirmada. Duplicados, salidas y operaciones concurrentes conservan la primera Marca válida por asiento. Una pestaña que sigue abierta puede consultar el Resultado tras un desenlace definitivo sin reactivar su intento.
- [x] Los dos participantes obtienen el mismo Resultado. Se conservan el empate y la comparación a la décima mostrada, el resultado con un único finalista y «Sin ganador» si nadie llega. Una Meta aceptada a los 599.999 ms puede contar. A los 600.000 ms ya no se acepta y la recuperación no amplía el límite.
- [x] Verificar el flujo visible con dos contextos independientes y el corte exacto en el contrato HTTP con reloj de Sala controlado. Comprobar el estado compartido y los reportes concurrentes con Worker y D1 local. Registrar la disponibilidad de Miniflare y cualquier comprobación pendiente.

[Especificación de Ghost](../spec.md).

## Comments

Implementar en una sesión propia de Codex Cloud. Registrar el SHA, la evidencia y las limitaciones de la sesión.

### Verificación en Codex Cloud

- Base y rama verificadas en GitHub antes de trabajar: `e176951dee56a62d7ece70208db8d398f775c0b4`, `feature/carrera-ghost`. Implementación: `e5670b5a248b0995b9db66de944dc36a96b3228b`.
- `npm test`: 21 pruebas con HTTP real. El reloj controlado de Sala cubrió 1.500 ms antes de la salida, 14.999 y 15.000 ms durante la Carrera, una respuesta perdida después de aceptar el contacto, la lectura sin renovación y las Marcas a 599.999 y 600.000 ms. El Resultado conservó la primera Marca, el empate, el único finalista y «Sin ganador».
- Playwright 1.62.1 y Chromium 156.0.8078.79, con dos contextos independientes para Carrera, verificaron recuperación sin repetir la salida ni parar el Nivel o el Cronómetro. Hubo navegación con el aviso de salida perdido en la raíz y cierre de pestaña con el aviso perdido bajo `/pop-with-friends/`. Recargar, volver con el historial y volver a abrir la invitación no recuperaron el intento. También se verificaron la preparación, la Meta y reintento de envío de la misma Marca, y la muerte, reinicio y avance al nivel 2 de Jugar individual.
- `npm run test:rooms:browser` cubrió raíz y prefijo. `npm run test:race:browser` midió tres arranques en cada ruta y `npm run test:sites:browser` otros tres contra el Worker local en la raíz.
- `npm run build:sites` y `npm run test:sites:worker`: el artefacto local arrancó y pasaron 2 pruebas, con dos Workers workerd y la misma D1. Miniflare 4.20260730.0 se instaló fuera del checkout según el runbook. Los Workers compartieron la señal, el arranque, las Marcas concurrentes y el Resultado. `npm run test:sites:browser` también pasó, incluido el límite de 10 minutos durante el silencio y un `410` entregado después del límite local que permitió consultar el Resultado.
- Se completaron las revisiones de estándares y de especificación. Las regresiones cubren la causa de resultados cerrados antes del límite, el silencio al agotar los diez minutos y la consulta del Resultado tras una respuesta terminal tardía.
- La vuelta por historial se verificó en Chromium headless. En la comprobación adicional Chromium no restauró el documento mediante BFCache nativa. La aceptación del Site alojado sigue pendiente.
- Para el ticket 02: `members[].intermittent` indica silencio provisional de Sala a los 2 s, con consultas cada 250 ms después de cada respuesta o fallo durante la Carrera. El cliente también detecta 2 s sin respuesta. La posición y la pose necesitarán su propia cadencia y ventana de frescura. Una respuesta repetida no puede refrescar una muestra anterior.
