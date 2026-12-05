# 04. Aprovisionar la admisión del piloto alojado

**Status:** resolved

**Blocked by:** None

El SHA de partida incluye la admisión local del [02](02-jugar-sala-prueba-invitada.md) y el cliente verificado en [03C](03C-integrar-cliente-directo.md). La aceptación alojada del 02 queda pendiente.

- [x] Con D1 sin seed, materializar una sola pareja de invitaciones desde bindings privados y un vencimiento absoluto corto. Solo una solicitud válida del anfitrión puede hacerlo, por la ruta HTTPS existente.
- [x] Verificar con dos clientes y el reloj de D1 las carreras de creación, las credenciales inválidas o caducadas, el uso único, la conservación de una ventana activa y la rotación con dos credenciales nuevas.
- [x] Documentar la operación sin secretos ni backfill. Verificar las salas ordinarias, el arranque automático del piloto, la retirada y el respaldo HTTPS con los fixtures locales.

## Comments

- La prueba D1 sin seed falló antes de incorporar la provisión. La prueba de rotación también falló antes de habilitar el reemplazo de una pareja caducada. La revisión de especificación y calidad añadió comprobaciones del slot vacío tras un rechazo y de un hash retirado al cambiarlo de asiento.
- Con Node 24.22.3, sobre `a642da287ffcf657dd309718928df28db16e4192`, pasaron `npm test` (32), `npm run test:sites:worker` (25) y el build de Sites (398 recursos). Chromium 156.0.8078.79 completó `npm run test:rooms:browser` en raíz y prefijo, más la comprobación de Salas ordinarias sobre el Worker empaquetado.
- `CARRERA_CANVAS=1 npm run test:sites:browser` pasó. La prueba extendida de Carrera ordinaria arrancó con `8bc76ba342a9e6c9d917fe068a90c31d0deb99ff`. Los siete casos del piloto usaron el Worker revisado `a642da287ffcf657dd309718928df28db16e4192` con D1 sin seed, dos perfiles y bindings de prueba. Workerd y el relé fueron locales, con ICE y DataChannel simulados para la vía directa y un caso de ICE nativo vacío para el respaldo.
- El [runbook](../../../docs/agents/carrera-sites-runbook.md#aprovisionar-una-sala-de-prueba-invitada) documenta los bindings, el vencimiento y la rotación. La aceptación alojada sigue pendiente.
