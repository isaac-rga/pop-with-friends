# 01: Mostrar el Ghost como Shadow Man

**What to build:** En Carrera, el rival visible toma la apariencia de Shadow Man con los sprites existentes. Cada pose sin equivalente conserva su silueta, movimiento y recorte. El Príncipe local sigue siendo distinguible y el Ghost sigue siendo una presencia visual sin interacción.

**Blocked by:** None

**Status:** resolved

## Criterios de aceptación

- [x] En una Sala de dos participantes, el Ghost muestra el sprite exacto de Shadow Man cuando existe el sufijo correspondiente. Reproduce la posición y la pose observada durante reposo, marcha, carrera, giro a ambos lados, salto, caída y aterrizaje.
- [x] Un fotograma válido sin equivalente muestra una silueta azul grisácea oscura de ese mismo fotograma, incluida la variante recortada con sufijo `r` cuando corresponda. La transición desde y hacia el atlas de Shadow Man es inmediata para cada pose dibujada y conserva la animación. Un fotograma inválido no aparece.
- [x] El salto vertical demuestra el fallback con recortes de los fotogramas `78`, `79` y `81` y la vuelta a un fotograma completo. Verificar además un par de dimensiones distintas, como `150`, en su escala nativa, con los límites del recorte en el fotograma seleccionado. Conservar anclaje, orientación y profundidad. Los recortes se limpian al dejar de aplicar.
- [x] Guardar una captura de antes y otra de después en la misma Habitación y con condiciones comparables. Comprobar que el Príncipe local y el Ghost son distinguibles con fondo oscuro y al cruzarse, que el Ghost queda detrás del primer plano y que se mueve sin colisiones ni efectos sobre el mundo local.
- [x] Adaptar y ejecutar la regresión existente de Ghost en dos contextos de navegador. Comprobar visibilidad en la misma Habitación, indicador en otra, ocultación por señal vencida, recuperación en la pose vigente, reintento y desaparición al finalizar. Verificar el Príncipe local y una escena existente de Shadow Man en campaña.
- [x] El diff se limita a la presentación local del Ghost y su verificación. Reutilizar el arte del repositorio. Conservar red, telemetría, Cronómetro, reglas de Carrera y el trabajo de WebRTC.

[Especificación](../spec.md).

## Comments

Implementar en una sesión propia de Codex Cloud desde `feature/carrera-ghost-shadow`. Registrar SHA, comandos, capturas y limitaciones en este ticket. La sesión de planificación termina con el ticket listo para esa ejecución.

### Evidencia de implementación y revisión

- Rama `feature/carrera-ghost-shadow`, base `2de69147ee2cead6a47bef89736ab7abaa149da1`. Cambio gráfico en `10adc5bd2d26b0dc3bf28b38d58f8e0a8f105302`. Ajuste de prueba durante la revisión en `cd9648cb9659482a452d6f874233639fa05421a3` y comprobación del salto frontal en `891bcdc387768220fc143063ccbe46f6a36dcef8`.
- Carrera consulta el sufijo completo en `shadow`. Para cada `kid-*` válido sin pareja, genera una silueta con la máscara alfa original y el mismo fotograma en un atlas local a Carrera. Se usó `#5a6d84` y opacidad `0.86` tras comparar el fondo oscuro y el solapamiento. La muestra de silueta sobre negro dio RGB `77,94,113` y contraste de luminancia de `3.16:1`.
- La comparación parte de **Entrar a Carrera** en la portada local y llega a `/pop-with-friends/carrera.html` y a su iframe `/pop-with-friends/jugar.html`. Habitación 20, cámara `[20,1280,378]`, poses y posiciones comparables. El cruce real dejó iguales posición, cámara, salud y estado de puerta del observador. El sprite quedó por encima del Príncipe y por debajo del grupo de primer plano, sin cuerpo físico. Se verificaron ambos sentidos en Chromium WebGL y Canvas.
- Las capturas privadas están en `/workspace/scratch/carrera-shadow-evidence/`. Los PNG `before-dark-room-right.png` y `after-dark-room-right.png` muestran a ambos personajes sobre fondo negro. `Carrera Ghost - comparación visual.png` añade el solapamiento, la pose `kid-81` recortada en ambas orientaciones y Shadow Man original en campaña. La comprobación de campaña entró por **Jugar**, verificó al Príncipe del nivel 1 y usó una posición inicial de prueba en la Habitación 1 del nivel 6 para observar al Shadow Man y su detección originales. Library no confirmó la carga y la búsqueda por título no devolvió las capturas.
- TDD. La primera prueba falló con `kid-15` donde esperaba `shadow-15`. El segundo ciclo detectó que una pose sin correspondencia seguía usando el atlas del Príncipe. Las pruebas de revisión verifican la máscara alfa y su color uniforme sin fijar el RGB exacto.
- Revisión. Estándares detectó el acoplamiento de la prueba al RGB y se corrigió. Los límites del recorte se contrastan también con valores literales independientes. Especificación no encontró defectos de código ni cambios de alcance.
- La ejecución fue local en dos contextos Chromium 156.0.8078.79 separados, con Node v24.22.3. El sitio alojado y el primer ensayo de producto de WebRTC siguen fuera de esta verificación.

#### Comandos

```sh
npm test
export NODE_PATH=/opt/codex/cua_node/lib/node_modules
CHROMIUM_PATH=/usr/bin/chromium npm run test:rooms:browser
CHROMIUM_PATH=/usr/bin/chromium npm run test:race:browser
CHROMIUM_PATH=/workspace/scratch/carrera-shadow-evidence/chromium-canvas npm run test:race:browser -- --ghost
node /workspace/scratch/carrera-shadow-evidence/verify-captures.cjs /tmp/pop-shadow-baseline before
node /workspace/scratch/carrera-shadow-evidence/verify-captures.cjs /workspace/pop-with-friends after
node /workspace/scratch/carrera-shadow-evidence/verify-captures.cjs /workspace/pop-with-friends after --canvas
git diff --check 2de69147ee2cead6a47bef89736ab7abaa149da1
```

El lanzador local `chromium-canvas` usa el mismo Chromium con `--disable-webgl`. Los comandos de capturas usan un checkout separado de la base en `/tmp/pop-shadow-baseline`.

#### Resultados

- `npm test` pasó 24 de 24. `npm run test:rooms:browser` pasó en raíz y con prefijo, con 134 recursos del juego comprobados por ruta y cero errores de página.
- La suite completa pasó con Chromium WebGL en `/carrera.html` y `/pop-with-friends/carrera.html`. Verificó animación, caducidad y recuperación de señal, aislamiento de cámara y puertas, ambos reintentos, Meta, resultado compartido y rechazo de una pose entregada después de terminar. Los seis ensayos de arranque quedaron por debajo de 77 ms de desfase más incertidumbre. La suite completa usó el commit de implementación y la versión original de las aserciones de color y salto.
- La regresión enfocada pasó en ambas rutas con Chromium Canvas y la versión final de las pruebas. Observó `kid-78`, `kid-79` y `kid-81` durante el salto vertical y el regreso a Shadow Man sin recorte. Observó `shadow-16` durante el salto frontal y comprobó `shadow-150` a 34 × 35, el recorte de origen limitado al fotograma, la máscara exacta de `kid-135r` y el rechazo de `kid-170`. Una ejecución enfocada previa, concurrente en WebGL, no registró una muestra de caída. La suite completa WebGL y la enfocada Canvas sí la observaron en ambos roles.
- Las regiones de ambos personajes en las capturas de campaña antes y después coincidieron píxel por píxel. Los registros de ejecución quedaron junto a las capturas privadas del entorno.
