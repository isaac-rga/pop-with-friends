# 03: Arrancar juntos tras una cuenta común

**What to build:** ambos listos activan automáticamente una cuenta común de 3 segundos y entran al nivel 1 sin otro Press to Start o acción extra del anfitrión. La Sala no puede producir más de un arranque.

**Blocked by:** 02: Cargar el nivel y marcar Listo.

**Status:** resolved

- [x] Un solo Listo no inicia la cuenta; con ambos empieza automáticamente la cuenta común de 3 segundos.
- [x] Nadie juega antes de la cuenta y Carrera no exige otra pulsación para llegar al nivel. El modo individual conserva sus pantallas.
- [x] Dos navegadores arrancan con diferencia observable ≤500 ms mediante una medición reproducible cuyo evento, referencia temporal e incertidumbre quedan documentados.
- [x] Se comprueba el arranque observable, no solo el envío de mensajes; una orden repetida no produce otro arranque.
- [x] El informe distingue esta prueba local de la aceptación posterior con dos visitantes sin login en el Site público.

## Comments

Corte local implementado. El servidor autoriza un solo arranque tras 3 segundos. La suite de Chromium mide el primer paso del mundo en ambos contextos y aplica el umbral incluyendo incertidumbre. La prueba con dos visitantes sin login en el Site público corresponde a 06.
