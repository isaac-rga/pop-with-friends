# 01. Integración para publicar el Ghost de Carrera

**Status:** in-progress

**Blocked by:** None

Integrar `056719e69e8c1ded899944cd826af10b76ab69a7` (captura, interpolación y prototipo RTC) y `a5e56afb0deadb3286a5ff3d48379c3fd93cb3e0` (apariencia Shadow Man publicada en v6 sobre `239ca98613971e37973db3ef7f9bcd8f5c710774`). Entregar un candidato en `release/carrera-ghost-unificado` para que la sesión principal empaquete ese SHA en el Site existente.

- [ ] El artefacto Sites interpola el Ghost por HTTPS en salas nuevas y conserva el comportamiento de salas D1 ya creadas, sin migraciones.
- [ ] El Ghost conserva la apariencia de Shadow Man, la silueta alternativa, los recortes y la orientación observada.
- [ ] En el Site se muestra HTTPS. La señalización, el consentimiento y los controles del experimento WebRTC quedan limitados al prototipo local. La partida directa con Isaac sigue pendiente.
- [ ] Las regresiones del Worker con D1 local y Chromium con dos sesiones anónimas verifican movimiento, caducidad y recuperación del Ghost, Cronómetro, Marcas, Resultado, acceso por invitación y campaña individual.
- [ ] La revisión de estándares y alcance confirma el candidato frente a la versión visual publicada.

## Comments

Superficies aprobadas para verificar la integración: API de Carrera del Worker generado (pertenencia, antigüedad y progresión de poses, reloj y resultado) y renderizado de dos contextos Chromium en una Sala invitada (movimiento, apariencia y recuperación). La partida directa queda fuera de las pruebas de esta integración.
