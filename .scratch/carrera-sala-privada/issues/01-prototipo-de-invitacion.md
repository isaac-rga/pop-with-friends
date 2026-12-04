# 01: Crear e invitar a una Sala compartida

**What to build:** desde la portada entrar a Carrera, crear una Sala como anfitrión y compartir una invitación opaca con un segundo contexto de navegador. Ambos ven los nombres y roles compartidos. El juego individual conserva su entrada y funciona como antes.

**Blocked by:** None (can start immediately).

**Status:** in-progress

- [ ] Anfitrión e invitado entran desde contextos independientes y observan el mismo estado compartido, sin depender del almacenamiento de un único navegador.
- [ ] Invitación inválida y tercer jugador reciben un rechazo claro; nunca se asigna una tercera plaza o un rol suministrado por el cliente.
- [ ] Invitaciones y credenciales de asiento usan aleatoriedad criptográfica. Los nombres se muestran como texto, no HTML.
- [ ] El prototipo local no usa dependencias externas, secretos, cuentas o persistencia de datos personales fuera del proceso. El estado de Sala queda separado de la interfaz y del motor.
- [ ] El contrato tiene pruebas TDD y la interfaz se prueba en dos contextos independientes con un tercero rechazado.
- [ ] Jugar individual y sus recursos siguen funcionando; no se añade Listo ni se modifica el motor para este corte.
- [ ] Se documentan los límites del prototipo reversible. No se despliega ni se declara completa la feature.

## Comments

Isaac autorizó dividir la especificación e implementar únicamente este primer corte. La superficie de TDD acordada es el contrato compartido del prototipo, observado por HTTP real; la aceptación añade la interfaz en contextos independientes y el juego individual. Los tickets siguientes no quedan autorizados para implementación en esta sesión.
