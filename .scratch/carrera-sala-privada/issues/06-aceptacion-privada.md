# 06: Verificar el corte completo con dos usuarios del sitio privado

**What to build:** comprobar el flujo completo de Sala y arranque en la ruta real del sitio privado con dos usuarios ya autorizados, manteniendo la audiencia y dejando evidencia trazable del mismo SHA.

**Blocked by:** 04: Recuperar el asiento antes del arranque; 05: Continuar si el rival se desconecta tras arrancar.

**Status:** blocked

- [ ] Se revisa primero cómo llevar el estado compartido al entorno privado existente; el prototipo local no fija un proveedor ni acredita compatibilidad con Sites.
- [ ] Solo con autorización de despliegue se prueba el mismo SHA en la ruta real con dos usuarios ya autorizados, sin conceder accesos ni cambiar audiencia.
- [ ] Se verifica invitación, capacidad, preparación, arranque ≤500 ms, reserva previa de 60 segundos y comportamiento posterior a la desconexión.
- [ ] Se registra método de medición, incertidumbre, navegadores, versiones, SHA de GitHub y versión del sitio; la privacidad del hosting se distingue de la pertenencia a la Sala.
- [ ] Jugar individual y el plan siguen funcionando. Las limitaciones no verificadas se informan explícitamente antes de cerrar la feature completa.

## Comments

Pendiente de una ruta privada que pueda alcanzar el backend compartido y de la prueba con dos usuarios ya autorizados. El [guion de aceptación y requisitos de backend](../../../docs/agents/carrera-private-acceptance.md) describe la coordinación, medición y trazabilidad requeridas.
