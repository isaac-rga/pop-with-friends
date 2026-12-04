# 02: Cargar el nivel y marcar Listo

**What to build:** los dos participantes cargan el nivel 1 sin jugar anticipadamente, ven sus estados de preparación y solo pueden marcar Listo cuando su nivel está cargado. El juego individual mantiene su arranque.

**Blocked by:** 01: Crear e invitar a una Sala compartida.

**Status:** resolved

- [x] La Sala muestra la preparación de ambos y permite marcar Listo solo tras cargar el nivel 1, incluido su mapa.
- [x] Una carga fallida no permite marcar Listo ni comenzar a jugar; el estado es visible.
- [x] Ambos tienen condiciones iniciales equivalentes y mundos independientes; los parámetros de URL no introducen una ventaja unilateral.
- [x] Un solo Listo mantiene la espera. El modo individual conserva sus pantallas de inicio.

## Comments

Corte local implementado. La prueba demora el mapa, comprueba Listo deshabilitado, bloquea una carga fallida y compara las condiciones de ambos al primer paso del nivel. El arranque se verifica en 03.
