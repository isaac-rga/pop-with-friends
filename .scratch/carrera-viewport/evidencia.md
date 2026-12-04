# Evidencia del encuadre de Carrera

Rama `fix/carrera-viewport`, base `81190e8b9d2dfa9e49dac77eb88982bde5a01103`, cambio de producto `33433b747073c9777d1d125465a05bf6ae86a800`. Verificación local en Cloud con Chromium 156.0.8078.79 y una Sala de prueba con dos contextos aislados.

## Antes y después

[Escritorio antes](capturas/antes-escritorio.png) · [Escritorio después](capturas/despues-escritorio.png)

La captura inicial muestra las barras del iframe a la derecha y abajo y el HUD cortado. La segunda muestra la escena completa, con las vidas y el texto inferior visibles. La precarga pasó de un iframe exterior de 2 × 2 px con 0 × 0 px de contenido a 1 × 1 px de contenido. Al revelarlo y redimensionarlo se conservó el mismo iframe.

| Caso | Viewport exterior (CSS px) | Documento interno visible / desplazable antes | Documento interno visible / desplazable después |
| --- | --- | --- | --- |
| Escritorio con barras clásicas | 1440 × 900 | 695 × 428 / 710 × 444 | 712 × 445 / 712 × 445 |
| Ventana angosta | 420 × 700 | 348 × 211 / 363 × 227 | 365 × 228 / 365 × 228 |
| Contenedor fraccionario de 333.375 px | 420 × 700 | 316 × 191 / 331 × 207 | 333 × 208 / 333 × 208 |
| Teléfono vertical emulado | 390 × 844 | 348 × 217 / 348 × 218 | 350 × 219 / 350 × 219 |
| Teléfono horizontal emulado, altura reducida | 844 × 290 | 710 × 443 / 710 × 444 | 464 × 290 / 464 × 290 |
| Teléfono horizontal emulado | 844 × 390 | 710 × 443 / 710 × 444 | 624 × 390 / 624 × 390 |
| Retorno a vertical durante el Nivel | 390 × 844 | 348 × 217 / 348 × 218 | 350 × 219 / 350 × 219 |

En todos los casos corregidos, `html` y `body` tienen el mismo tamaño visible y desplazable en ambos ejes. El rectángulo del lienzo ocupa el viewport del iframe y el navegador conserva el contenido con `object-fit: contain` y `image-rendering: pixelated`. El lienzo de Phaser sigue midiendo 640 × 400. El Cronómetro se renderiza en la página exterior, que conserva su desplazamiento. El iframe recibe el teclado después del resize y el lienzo recibe el toque después de rotar.

Se aplicó la guía oficial de Chrome para usar el ancho disponible del contenedor, conservar la relación natural de un medio y eliminar el espacio de línea de un lienzo poniéndolo en bloque. El límite de ancho 160dvh equivale a una altura máxima de 100dvh a la proporción 8:5. Por dentro, los porcentajes se resuelven respecto al iframe. [Modern Web Guidance para layout CSS](https://developer.chrome.com/docs/modern-web-guidance/guides/css/css-layout) · [Unidades dinámicas del viewport](https://web.dev/blog/viewport-units)

## Repetición y v6

`node .scratch/carrera-viewport/check.cjs` inicia el servidor local y reproduce el flujo de la Sala. Falló en la base por el desborde interno y pasó con el ajuste. Acepta `CHROMIUM_PATH` y un directorio existente en `SCREENSHOTS`. `REPO_DIR` selecciona otra revisión local. `BROWSER=webkit` permite repetirlo cuando el ejecutable de Playwright está disponible.

Se aplicó únicamente `33433b747073c9777d1d125465a05bf6ae86a800` sobre `a5e56afb0deadb3286a5ff3d48379c3fd93cb3e0` en un worktree temporal con `git cherry-pick --no-commit`. El diff resultante pasó `git diff --cached --check` y contiene los mismos tres archivos de producto. Ambos diffs sin contexto tienen el mismo `patch-id`, `ad1f87514134d8fff012f96b02ce1a94ba9c0771`. La prueba visual en Chromium pasó también en ese worktree.

## Comprobaciones conjuntas

- `npm test` pasó las 41 pruebas.
- `npm run test:rooms:browser` pasó en `/` y `/pop-with-friends/`. Abrió Jugar desde la portada, entró al Nivel 1 individual, verificó la muerte y el reinicio, y comprobó la redirección del plan y la carga de 134 recursos por ruta.
- `CARRERA_CANVAS=1 npm run test:race:browser` pasó en las dos rutas, incluidos tres arranques medidos en cada una, la Meta y el Resultado compartido, los Ghosts, la desconexión y el paso del Nivel 1 al 2 en individual. La primera ejecución con el renderizador predeterminado omitió una transición `land` del Ghost.
- `npm run build:sites` empaquetó 397 recursos con el manifiesto local de ejemplo. `npm run test:sites:worker` pasó las dos pruebas con Miniflare y D1 locales. Se usó la versión de Miniflare fijada en el runbook, instalada en una carpeta temporal con `--ignore-scripts`. [Runbook de Sites](../../docs/agents/carrera-sites-runbook.md)
- `CARRERA_CANVAS=1 npm run test:sites:browser` pasó al repetirla en aislamiento con el Worker local. La primera ejecución con Miniflare pasó Sala e individual pero omitió el fotograma `kid-78` del Ghost en el salto vertical. La repetición observó el fotograma y completó toda la suite.

## Revisión de estándares

La revisión no encontró infracciones en los archivos de producto. Señaló la relación entre 160dvh y 8:5, documentada arriba. La prueba usa geometría y eventos observables del navegador y dejó de consultar el estado interno de Phaser.

## Revisión de especificación

La revisión confirmó el alcance de los tres archivos, el HUD entero y la eliminación de ambas barras. Las comprobaciones y límites quedan registrados en este documento.

## Límites

Safari y WebKit no estaban disponibles en Cloud. La emulación en Chromium reproduce tamaños, densidad y entrada táctil habilitada, con cambios de orientación por tamaño de viewport. El registro de compatibilidad CSS de Baseline cubre los navegadores principales, incluido Safari. [CSS Baseline](https://web.dev/baseline)

La validación corresponde a Cloud y a Salas de prueba locales. El rollout y la aceptación WebRTC en Sites se coordinan aparte.
