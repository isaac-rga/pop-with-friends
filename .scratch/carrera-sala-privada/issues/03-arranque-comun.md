# 03: Arrancar juntos tras una cuenta común

**What to build:** ambos listos activan automáticamente una cuenta común de 3 segundos y entran al nivel 1 sin otro Press to Start o acción extra del anfitrión. La Sala no puede producir más de un arranque.

**Blocked by:** 02: Cargar el nivel y marcar Listo.

**Status:** ready-for-agent

- [ ] Un solo Listo no inicia la cuenta; con ambos empieza automáticamente la cuenta común de 3 segundos.
- [ ] Nadie juega antes de la cuenta y Carrera no exige otra pulsación para llegar al nivel. El modo individual conserva sus pantallas.
- [ ] Dos navegadores arrancan con diferencia observable ≤500 ms mediante una medición reproducible cuyo evento, referencia temporal e incertidumbre quedan documentados.
- [ ] Se comprueba el arranque observable, no solo el envío de mensajes; una orden repetida no produce otro arranque.
- [ ] El informe distingue esta prueba local de la aceptación posterior con dos usuarios autorizados en el sitio privado.

## Comments

Pendiente. Infraestructura, protocolo y método reproducible se revisarán antes de implementarlos; no se seleccionan por este ticket. El umbral de 500 ms no ha sido probado.
