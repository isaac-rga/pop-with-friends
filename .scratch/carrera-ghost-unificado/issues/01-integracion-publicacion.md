# 01. Integración para publicar el Ghost de Carrera

**Status:** resolved

**Blocked by:** None

Integrar `056719e69e8c1ded899944cd826af10b76ab69a7` (captura, interpolación y prototipo RTC) y `a5e56afb0deadb3286a5ff3d48379c3fd93cb3e0` (apariencia Shadow Man publicada en v6 sobre `239ca98613971e37973db3ef7f9bcd8f5c710774`). Entregar un candidato en `release/carrera-ghost-unificado` para que la sesión principal empaquete ese SHA en el Site existente.

- [x] El artefacto Sites interpola el Ghost por HTTPS en salas nuevas y conserva el comportamiento de salas D1 ya creadas, sin migraciones.
- [x] El Ghost conserva la apariencia de Shadow Man, la silueta alternativa, los recortes y la orientación observada.
- [x] En el Site se muestra HTTPS. La señalización, el consentimiento y los controles del experimento WebRTC quedan limitados al prototipo local. La partida directa con Isaac sigue pendiente.
- [x] Las regresiones del Worker con D1 local y Chromium con dos sesiones anónimas verifican movimiento, caducidad y recuperación del Ghost, Cronómetro, Marcas, Resultado, acceso por invitación y campaña individual.
- [x] La revisión de estándares y alcance confirma el candidato frente a la versión visual publicada.

## Comments

Superficies aprobadas para verificar la integración: API de Carrera del Worker generado (pertenencia, antigüedad y progresión de poses, reloj y resultado) y renderizado de dos contextos Chromium en una Sala invitada (movimiento, apariencia y recuperación). La partida directa queda fuera de las pruebas de esta integración.

### Candidato y comprobaciones

- `git merge-base` confirmó `239ca98613971e37973db3ef7f9bcd8f5c710774` como aplicación común de los dos historiales. La rama conserva ambos commits de origen y aplica la activación al crear una Sala en D1. El código del candidato está en `f88b8b9d93d3e3ef3578403d0bc0ecfa821884ba`.
- `npm run build:sites` generó `dist/server/index.js` con 397 recursos y SHA-256 `903c709c6dbbbe29faa408b410282705aeca81605830e2efe0e26002bf2d2b1e` usando el manifiesto local de ejemplo con binding `DB`. La sesión principal conserva la identidad y el manifiesto del Site existente durante el empaquetado.
- `npm test` pasó las 41 pruebas. `npm run test:sites:worker` pasó las 2 pruebas de workerd con D1 local, incluida la activación en el origen HTTPS simulado, el comportamiento previo al restaurar una Sala sin el marcador, las poses repetidas o vencidas y las seis rutas directas con respuesta 404.
- Node 24.22.3, Playwright 1.62.1, Miniflare 4.20260730.0 y Chromium 156.0.8078.79. El Worker generado se sirvió por HTTPS local en Chromium con `CHROMIUM_PATH=/usr/bin/chromium CARRERA_TRIALS=1 CARRERA_CANVAS=1 npm run test:sites:browser`. La prueba de movimiento observó 8 posiciones interpoladas en un sentido y 9 en el otro, con ambos perfiles anónimos, y el Ghost se ocultó y recuperó durante un corte visual sin detener el Cronómetro. `npm run test:rooms:browser` pasó en raíz y bajo `/pop-with-friends/`.
- La suite de Sites terminó con código 0. Confirmó los giros, el salto frontal `shadow-16`, el recorte de la silueta y el regreso al sprite entero. También confirmó la Meta con dos Marcas y un Resultado compartido, el Cronómetro común ante una respuesta retrasada 600 ms y el paso del Nivel 1 al 2 en la campaña individual.
- La revisión de especificación identificó que algunos fotogramas de Shadow Man son más anchos que los correspondientes del Príncipe. La regresión de `shadow-151` reprodujo el fallo y confirmó que el barrido corregido bloquea el cruce del borde de Habitación. La revisión de estándares comprobó enlaces y el diff.

Comparar con la revisión visual mediante `git diff a5e56afb0deadb3286a5ff3d48379c3fd93cb3e0 HEAD`. La referencia de la versión publicada es v6 con esa revisión visual. La validación del origen público de la siguiente versión queda con la publicación de la sesión principal.
