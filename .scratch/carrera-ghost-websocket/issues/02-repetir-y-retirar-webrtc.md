# 02: Repetir el piloto y retirar WebRTC

**Status:** ready-for-agent
**Blocked by:** 01.

**What to build:** Al cerrar una Sala de prueba el anfitrión puede abrir una nueva enseguida, con enlace nuevo y un máximo temporal de una sola Sala de prueba activa. Eliminar WebRTC del candidato de release y conservar WSS y HTTPS como únicas opciones.

- [ ] La segunda Sala no reutiliza enlaces ni permisos y sigue admitiendo solo dos asientos por invitación.
- [ ] Los asientos pueden recuperarse en la misma Carrera según las reglas vigentes; no reutilizarlos en otra.
- [ ] Retirar cliente, señalización, avisos, estados y configuración específicos de WebRTC del juego sin afectar Salas ordinarias.
- [ ] El candidato no requiere borrar historial, recursos de rollback, DNS ni servicios de pago.
