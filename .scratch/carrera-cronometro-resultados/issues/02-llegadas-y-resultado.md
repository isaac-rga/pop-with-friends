# 02: Reintentar localmente tras una muerte

**What to build:** un participante que muere en Carrera vuelve a intentar el nivel 1 después de una cuenta local de tres segundos, sin afectar el mundo ni el cronómetro del rival.

**Blocked by:** 01: Mostrar el cronómetro común de Carrera.

**Status:** ready-for-agent

- [ ] La muerte en Carrera muestra una cuenta local de tres segundos y reinicia solo el nivel local.
- [ ] El cronómetro común incluye esa espera. El rival continúa jugando y su mundo no recibe reinicio, cuenta ni nuevo arranque de Sala.
- [ ] Muerte, pausa y reinicio no generan Marca ni transición al nivel 2.
- [ ] Chromium verifica la muerte real de PrinceJS, el reinicio local y la independencia del rival. Jugar individual conserva su muerte y reinicio existentes.

## Comments

Implementar este ticket en una sesión propia usando implement, TDD y code-review. La aceptación se realiza localmente. Una prueba alojada se programa aparte después de integrar una versión autorizada.
