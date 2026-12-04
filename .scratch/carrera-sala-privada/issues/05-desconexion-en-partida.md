# 05: Continuar si el rival se desconecta tras arrancar

**What to build:** después del arranque, el otro jugador puede continuar viendo Rival desconectado. La partida en marcha no se recupera y el enlace no permite correr otra vez; una nueva carrera requiere una Sala nueva.

**Blocked by:** 03: Arrancar juntos tras una cuenta común.

**Status:** resolved

- [x] La pérdida del rival muestra Rival desconectado sin detener el mundo del jugador que sigue conectado.
- [x] La recarga o reconexión posterior no recupera esa partida ni activa la reserva previa de 60 segundos.
- [x] Reabrir la invitación o repetir acciones no permite otro arranque o sustituir a un participante en esa partida.
- [x] El flujo permite crear otra Sala para una carrera nueva sin reutilizar la anterior.

## Comments

Verificado en local. El backend conserva la decisión única de arranque, avisa al rival cuando la otra conexión sale y rechaza recuperación, reingreso y nuevos arranques. Chromium verifica que el jugador que sigue conectado puede mover a su personaje después del aviso y que el otro recibe el rechazo al recargar.
