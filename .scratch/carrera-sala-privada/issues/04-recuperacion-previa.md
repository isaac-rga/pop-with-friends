# 04: Recuperar el asiento antes del arranque

**What to build:** una recarga o desconexión previa al arranque cancela la cuenta y quita Listo a ambos. Quien regresa en ese navegador dentro de 60 segundos recupera su plaza y ambos deben prepararse otra vez.

**Blocked by:** 03: Arrancar juntos tras una cuenta común.

**Status:** ready-for-agent

- [ ] Recarga y desconexión de cada rol cancelan la cuenta vigente y quitan Listo a ambos; una cuenta cancelada nunca acaba arrancando.
- [ ] El asiento se reserva 60 segundos y se recupera dentro de esa ventana en el mismo navegador; ambos deben marcar Listo nuevamente tras la carga necesaria.
- [ ] Si vence la ausencia del invitado se libera su plaza; si vence la del anfitrión se cierra la Sala.
- [ ] Se definen y prueban el evento de referencia, los límites de la ventana y la carrera entre reconexión y arranque.

## Comments

Pendiente. La reserva de 60 segundos no se simula ni se da por resuelta en el primer prototipo.
