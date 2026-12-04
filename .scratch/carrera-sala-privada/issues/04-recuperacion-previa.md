# 04: Recuperar el asiento antes del arranque

**What to build:** una recarga o desconexión previa al arranque cancela la cuenta y quita Listo a ambos. Quien regresa en ese navegador dentro de 60 segundos recupera su plaza y ambos deben prepararse otra vez.

**Blocked by:** 03: Arrancar juntos tras una cuenta común.

**Status:** resolved

- [x] Recarga y desconexión de cada rol cancelan la cuenta vigente y quitan Listo a ambos; una cuenta cancelada nunca acaba arrancando.
- [x] El asiento se reserva 60 segundos y se recupera dentro de esa ventana en el mismo navegador; ambos deben marcar Listo nuevamente tras la carga necesaria.
- [x] Si vence la ausencia del invitado se libera su plaza; si vence la del anfitrión se cierra la Sala.
- [x] Se definen y prueban el evento de referencia, los límites de la ventana y la carrera entre reconexión y arranque.

## Comments

Verificado en local para recarga de ambos roles y corte de polling. Dos contextos Chromium comprueban la cancelación, recuperación, preparación renovada y una nueva cuenta. El contrato HTTP verifica el límite de 60 segundos con reloj controlado, la plaza reservada, la liberación del invitado y el cierre por ausencia del anfitrión. El plazo comienza al detectarse la pérdida. El nuevo canal invalida la conexión anterior.
