# 03: Registrar la Meta y la Marca

**What to build:** cruzar la salida normal del nivel 1 registra una sola Marca para el participante, detiene su Carrera en el resultado del nivel y le permite esperar al rival.

**Blocked by:** 02: Reintentar localmente tras una muerte.

**Status:** ready-for-agent

- [ ] La Meta proviene de la transición normal de salida del nivel 1, después de que PrinceJS complete su animación de escalera.
- [ ] Carrera conserva el nivel 1 y muestra inmediatamente la Marca propia y «Esperando al rival» en vez de avanzar al nivel 2.
- [ ] La autoridad de Sala conserva la primera Marca por asiento, rechaza o ignora reportes posteriores y la expone únicamente a los participantes.
- [ ] La Marca se basa en el cronómetro mostrado por ese participante. Pausa, muerte, reinicio, desconexión y transiciones distintas de Meta no registran una Marca.
- [ ] Los contratos HTTP y D1/Worker cubren la primera Marca y reportes duplicados. Chromium demuestra la Meta mediante la animación y el comando reales de PrinceJS, sin inyectar un evento de finalización.

## Comments

Implementar este ticket en una sesión propia usando implement, TDD y code-review. El resultado comparativo y los desenlaces de quien no termina corresponden al siguiente ticket.
