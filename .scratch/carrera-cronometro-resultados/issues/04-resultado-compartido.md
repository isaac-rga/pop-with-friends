# 04: Cerrar el resultado compartido

**What to build:** cuando los dos asientos tienen una Marca o un desenlace definitivo, ambos participantes ven el mismo Resultado de Carrera.

**Blocked by:** 03: Registrar la Meta y la Marca.

**Status:** ready-for-agent

- [ ] Las Marcas se muestran con una décima mediante redondeo a la décima más cercana. Una mitad exacta se redondea hacia arriba.
- [ ] Dos Marcas iguales después de redondear producen empate. Una Marca menor gana solo cuando ambos participantes terminaron.
- [ ] A los diez minutos desde la salida, un asiento sin Marca queda «No terminó». Si nadie tiene Marca, el Resultado no declara ganador.
- [ ] Una desconexión posterior a una Marca la conserva. Una desconexión antes de Meta queda «No terminó» y no concede una victoria por desconexión.
- [ ] Los contratos HTTP y D1/Worker verifican desenlaces concurrentes, empate, límite, desconexión y que ambos asientos reciben el mismo Resultado. Chromium comprueba la presentación compartida y las regresiones de Sala e individual.

## Comments

Implementar este ticket en una sesión propia usando implement, TDD y code-review. La aceptación alojada de esta feature requiere una versión publicada autorizada y se registra separadamente del ticket 06.
