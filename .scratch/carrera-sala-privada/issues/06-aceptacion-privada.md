# 06: Verificar el corte completo con dos visitantes del Site público

**What to build:** comprobar el flujo completo de Sala y arranque en la ruta real del Site público con dos visitantes sin login, manteniendo la audiencia y dejando evidencia trazable del mismo SHA.

**Blocked by:** 04: Recuperar el asiento antes del arranque; 05: Continuar si el rival se desconecta tras arrancar.

**Status:** blocked

- [x] Se prepara el Worker con D1 para compartir el estado en el Site público existente.
- [ ] Solo con autorización de despliegue se prueba el mismo SHA en la ruta real con dos perfiles separados y sin sesión de ChatGPT, conservando la audiencia pública.
- [ ] Se verifica invitación, capacidad, preparación, arranque ≤500 ms, reserva previa de 60 segundos y comportamiento posterior a la desconexión.
- [ ] Se registra método de medición, incertidumbre, navegadores, versiones, SHA de GitHub y versión del sitio; se verifica que los nombres y el estado de la Sala sean exclusivos de sus participantes.
- [ ] Jugar individual y el plan siguen funcionando. Las limitaciones no verificadas se informan explícitamente antes de cerrar la feature completa.

- [ ] Se comprueba la cuota de creación, la caducidad y el disparador de limpieza en el alojamiento.

## Comments

Se informó que el despliegue de la versión 3 terminó con éxito. El SHA de aplicación es `35861f62bf0ff369bcb97d7a2be124e2527df2e3` y el SHA del Site es `46b6ca697c190bb79207e35ba760b6ce76c95472`. El [procedimiento de empaquetado](../../../docs/agents/carrera-sites-runbook.md) incorpora el formato de manifiesto que aceptó Sites.

El primer intento del [guion alojado](../../../docs/agents/carrera-sites-acceptance.md) con Chromium 156 en devtest falló al abrir la portada con `net::ERR_TUNNEL_CONNECTION_FAILED`. El proxy devolvió 403 al comando CONNECT. El intento no creó Salas. Los escenarios funcionales, las mediciones y la limpieza en el Site quedan pendientes de verificación.
