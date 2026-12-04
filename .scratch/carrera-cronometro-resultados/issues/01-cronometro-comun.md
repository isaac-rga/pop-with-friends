# 01: Mostrar el cronómetro común de Carrera

**What to build:** desde el final de la salida común, cada participante de una Sala ve el mismo punto de inicio de Carrera y un cronómetro que sigue contando durante su intento de nivel 1.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] La Sala comparte un instante de inicio persistido al concluir su cuenta de salida y lo expone solo a sus dos participantes.
- [ ] Ambos navegadores muestran el cronómetro desde ese instante. Su tiempo sigue avanzando al pausar, reiniciar el nivel o cambiar de pestaña.
- [ ] Las pruebas HTTP y D1/Worker cubren la referencia común y lecturas concurrentes. Chromium cubre los dos contextos y la presentación del cronómetro.
- [ ] Invitación, Listo, cuenta de salida, recuperación previa al arranque, rival desconectado y Jugar individual conservan sus regresiones locales.

## Comments

Implementar este ticket en una sesión propia usando implement, TDD y code-review. La aceptación alojada de arranque de 500 ms sigue en el ticket 06 de Sala y no forma parte de este corte.
