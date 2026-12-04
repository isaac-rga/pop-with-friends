# 06: Verificar el corte completo con dos visitantes del Site público

**What to build:** comprobar el flujo completo de Sala y arranque en la ruta real del Site público con dos visitantes sin login, manteniendo la audiencia y dejando evidencia trazable del mismo SHA.

**Blocked by:** 04: Recuperar el asiento antes del arranque; 05: Continuar si el rival se desconecta tras arrancar.

**Status:** blocked

- [ ] Se revisa primero cómo llevar el estado compartido al Site público existente; el prototipo local no fija un proveedor ni acredita compatibilidad con Sites.
- [ ] Solo con autorización de despliegue se prueba el mismo SHA en la ruta real con dos perfiles separados y sin sesión de ChatGPT, conservando la audiencia pública.
- [ ] Se verifica invitación, capacidad, preparación, arranque ≤500 ms, reserva previa de 60 segundos y comportamiento posterior a la desconexión.
- [ ] Se registra método de medición, incertidumbre, navegadores, versiones, SHA de GitHub y versión del sitio; se verifica que los nombres y el estado de la Sala sean exclusivos de sus participantes.
- [ ] Jugar individual y el plan siguen funcionando. Las limitaciones no verificadas se informan explícitamente antes de cerrar la feature completa.

- [ ] Se comprueba la cuota de creación, la caducidad y el disparador de limpieza en el alojamiento.

## Comments

El Worker con D1 local admite visitantes anónimos y mantiene las Salas por invitación. El [procedimiento de empaquetado](../../../docs/agents/carrera-sites-runbook.md) conserva la configuración pública del Site y usa su fuente privada. Queda por verificar el paquete y las migraciones en Sites y repetir el [guion en la URL alojada](../../../docs/agents/carrera-sites-acceptance.md) con dos visitantes sin sesión.
