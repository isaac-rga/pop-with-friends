# 04. Aprovisionar la admisión del piloto alojado

**Status:** in-progress

**Blocked by:** [02](02-jugar-sala-prueba-invitada.md) y [03C](03C-integrar-cliente-directo.md), resueltos en la base para la verificación local.

- [ ] Con D1 sin seed, materializar una sola pareja de invitaciones desde bindings privados y un vencimiento absoluto corto. Solo una solicitud válida del anfitrión puede hacerlo, por la ruta HTTPS existente.
- [ ] Verificar con dos clientes y el reloj de D1 las carreras de creación, las credenciales inválidas o caducadas, el uso único, la conservación de una ventana activa y la rotación con dos credenciales nuevas.
- [ ] Documentar la operación sin secretos ni backfill. Verificar las salas ordinarias, el arranque automático del piloto, la retirada y el respaldo HTTPS con los fixtures locales.
