# 01: Mostrar el cronómetro común de Carrera

**What to build:** desde el final de la salida común, cada participante de una Sala ve el mismo punto de inicio de Carrera y un cronómetro que sigue contando durante su intento de nivel 1.

**Blocked by:** None (can start immediately).

**Status:** resolved

- [x] La Sala comparte un instante de inicio persistido al concluir su cuenta de salida y lo expone solo a sus dos participantes.
- [x] Ambos navegadores muestran el cronómetro desde ese instante. Su tiempo sigue avanzando al pausar, reiniciar el nivel o cambiar de pestaña.
- [x] Las pruebas HTTP y D1/Worker cubren la referencia común y lecturas concurrentes. Chromium cubre los dos contextos y la presentación del cronómetro.
- [x] Invitación, Listo, cuenta de salida, recuperación previa al arranque, rival desconectado y Jugar individual conservan sus regresiones locales.

## Comments

Implementación en `92f656a` y `07a6ad2`. La Sala reutiliza el plazo persistido de salida. El navegador estima la referencia con la muestra de menor latencia de la cuenta vigente. El cronómetro usa tiempo monotónico y el primer repintado al volver a la pestaña incluye el tiempo transcurrido.

- `npm test` pasó 15 pruebas HTTP y `npm run test:sites:worker` pasó dos pruebas en workerd con D1 compartido. `npm run build:sites` generó el artefacto local.
- Chromium 156 comprobó dos contextos de Carrera tanto en workerd como en el prototipo en raíz y bajo `/pop-with-friends`. Ambos relojes mostraron la misma décima con una demora inyectada de 600 ms en la primera respuesta de arranque del invitado. La prueba verificó pausa de PrinceJS, reinicio manual y retorno a una pestaña cuyo ciclo de vida se suspendió.
- Las pruebas de Sala y Jugar individual comprobaron invitación, tercer participante rechazado, recursos de juego y la redirección del plan con fragmento y seguimiento local. Las pruebas de arranque verificaron Listo, cancelación de la cuenta, recuperación para ambos roles y el aviso de rival desconectado.

La aceptación alojada de arranque de 500 ms sigue en el [ticket 06 de Sala](../../carrera-sala-privada/issues/06-aceptacion-privada.md). La estimación del reloj puede variar con latencia asimétrica sostenida.
