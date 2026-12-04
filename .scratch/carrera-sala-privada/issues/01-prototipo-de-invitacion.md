# 01: Crear e invitar a una Sala compartida

**What to build:** desde la portada entrar a Carrera, crear una Sala como anfitrión y compartir una invitación opaca con un segundo contexto de navegador. Ambos ven los nombres y roles compartidos. El juego individual conserva su entrada y funciona como antes.

**Blocked by:** None (can start immediately).

**Status:** resolved

- [x] Anfitrión e invitado entran desde contextos independientes y observan el mismo estado compartido, sin depender del almacenamiento de un único navegador.
- [x] Invitación inválida y tercer jugador reciben un rechazo claro; nunca se asigna una tercera plaza o un rol suministrado por el cliente.
- [x] Invitaciones y credenciales de asiento usan aleatoriedad criptográfica. Los nombres se muestran como texto, no HTML.
- [x] El prototipo local no usa dependencias externas, secretos, cuentas o persistencia de datos personales fuera del proceso. El estado de Sala queda separado de la interfaz y del motor.
- [x] El contrato tiene pruebas TDD y la interfaz se prueba en dos contextos independientes con un tercero rechazado.
- [x] Jugar individual y sus recursos siguen funcionando; no se añade Listo ni se modifica el motor para este corte.
- [x] Se documentan los límites del prototipo reversible. No se despliega ni se declara completa la feature.

## Comments

Isaac autorizó dividir la especificación e implementar únicamente este primer corte. La superficie de TDD acordada es el contrato compartido del prototipo, observado por HTTP real; la aceptación añade la interfaz en contextos independientes y el juego individual. Los tickets siguientes no quedan autorizados para implementación en esta sesión.

Verificación del corte: `npm test` pasó 7 pruebas HTTP reales. `npm run test:rooms:browser` pasó en raíz y bajo prefijo, con tres contextos independientes de Chromium: encuentro compartido, rechazo del tercero y de invitaciones inválidas, nombres tratados como texto, navegación accesible sin perder la invitación/asiento, anchos 390/320, redirección del plan y guardado del checklist. Jugar individual llegó al nivel 1 y se observaron 134 recursos del juego por recorrido sin errores HTTP ni errores de página.

TDD registró fallos antes de implementar creación, invitación, capacidad, validación, protección HTTP y rutas bajo prefijo. La revisión separada de Standards y Spec quedó sin hallazgos pendientes tras corregir la navegación por fragmentos. Las comprobaciones de sintaxis y referencias también pasaron; no se ejecutó ESLint/Prettier porque no están instalados, ni se instalaron dependencias.

Esto cierra únicamente el prototipo local del ticket 01. No acredita Listo, reserva de 60 segundos, sincronización ≤500 ms, desconexiones ni prueba privada con dos usuarios; los tickets 02–06 siguen pendientes.
