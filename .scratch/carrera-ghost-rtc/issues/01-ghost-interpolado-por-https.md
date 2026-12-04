# 01. Ghost interpolado por HTTPS

**What to build** — En una Sala de prueba designada, ambos participantes juegan el nivel 1 con el Ghost interpolado por HTTPS. El renderizado queda listo para comparar ambos transportes en el siguiente corte.

**Blocked by:** None

**Status:** resolved

- [x] El suavizado se activa solo en la Sala de prueba. Las Salas ordinarias conservan su comportamiento. La versión de prueba usa el intercambio de poses HTTPS de Carrera y deja disponibles el mismo muestreador, formato, búfer y renderizado para la comparación posterior.
- [x] Un búfer breve y acotado ordena las poses válidas por su tiempo real de captura relativo a la salida. En cada render, el Ghost interpola `x/y` solo entre dos muestras que encierran el instante dibujado y pertenecen a la misma Carrera, Habitación y vida. La orientación, el fotograma y el recorte proceden de poses observadas. Las muestras duplicadas, atrasadas o inválidas se descartan sin renovar la frescura. Sin extrapolación.
- [x] Los cambios de Habitación de cualquiera de los jugadores, la muerte, el cambio de vida y los huecos visuales descartan la trayectoria acumulada. Cuando no se puede interpolar, se usa la pose vigente si corresponde. Se conservan los avisos de otra Habitación y reintento, la ocultación del Ghost y la ubicación con «Señal intermitente» al vencer la frescura, y la prioridad del desenlace confirmado por la Sala. El Ghost sigue siendo visual, sin colisiones ni control de cámara.
- [x] El recorrido HTTPS queda jugable de extremo a extremo. En esta sesión caben comprobaciones técnicas y regresiones existentes. La primera aceptación de producto se hará con Isaac y Coco tras el corte 02, sin exigir otra línea base antes.

[Especificación del prototipo](../spec.md) · [Comportamiento de Ghost](../../carrera-ghost/spec.md).

## Comments

### Configuración local

Con `CARRERA_GHOST_TEST_ROOM=1 npm run prototype`, la primera Sala creada correctamente en ese proceso se designa para la prueba y ambos asientos reciben la misma configuración. Reiniciar el proceso permite designar otra. Abrir Carrera desde la portada en dos contextos independientes y usar el enlace de invitación normal. La opción está desactivada por defecto. El alcance de la prueba es el prototipo en loopback por HTTP con el mismo intercambio de poses que usa HTTPS en el sitio.

La captura de PrinceJS y el objetivo del intercambio son de 80 ms. Una pose repetida se puede reenviar a partir de 320 ms y la frescura visual vence a los 2.000 ms. El render usa hasta cuatro muestras con 160 ms de retraso de reproducción. Interpola entre observaciones consecutivas de hasta 120 ms de separación, con desplazamientos máximos de 40 px en horizontal y 48 px en vertical. Un cambio de orientación, un hueco o un barrido que toca una barrera hacen que muestre una pose observada. Al regresar el observador, solo las capturas posteriores al cambio pueden iniciar un tramo interpolado. Los valores se podrán reevaluar en la prueba con Isaac y Coco.

### Continuidad para RTC 02

[La captura](../../../assets/carrera/ghost-capture.mjs) produce la observación con la secuencia, vida y tiempo relativo a la salida. [La validación](../../../assets/carrera/ghost-sample.mjs), [el búfer](../../../assets/carrera/ghost-timeline.mjs) y [el dibujo](../../../assets/carrera/game.js) se pueden reutilizar con el canal directo. El adaptador de RTC 02 debe validar Carrera, frescura, Habitación y fotograma contra el nivel, y cortar la trayectoria al cambiar de transporte. Un ensayo entre dispositivos o redes sigue requiriendo un origen HTTPS compartido y autorizado.

### Evidencia técnica

- Base verificada `aa53aa06203e35dc29c5ec913cc0c909673fd312`. Node 24.22.3, Playwright 1.62.1 y Chromium 156.0.8078.79. Las pruebas de navegador usaron loopback y contextos independientes en la misma máquina.
- `npm test` pasó 32 pruebas. Incluye el contrato de Sala, la conservación del tiempo de captura, el descarte de muestras inválidas o repetidas, el reingreso a una Habitación y la caducidad de la señal. Pasaron también `npm run build:sites`, las dos pruebas del Worker con D1 local, `npm run test:rooms:browser` y `npm run test:sites:browser` con `CARRERA_TRIALS=1`.
- `npm run test:race:browser` pasó en raíz y bajo `/pop-with-friends/` con `CARRERA_TRIALS=1` y Chromium en Canvas (`--disable-webgl`). La primera pasada con WebGL y pruebas concurrentes perdió un fotograma de aterrizaje en el prefijo. La repetición completa en Canvas observó ese movimiento.
- La comparación técnica por Canvas registró 0 cambios de pose con coordenadas fraccionarias con la opción apagada en raíz, 5 en la Sala designada bajo `/pop-with-friends/` y 0 en una Sala ordinaria del mismo proceso y prefijo. Las cinco posiciones correspondían a tramos entre poses entregadas por la API y mantuvieron la apariencia observada. Un corte del intercambio visual ocultó el Ghost y su recuperación volvió a mostrar la pose vigente mientras el Cronómetro siguió. En una pasada con WebGL y pruebas concurrentes no se registraron coordenadas fraccionarias. Los recuentos describen el render local.
- En otra Sala designada, el preparativo existente situó a ambos Príncipes en la salida real del nivel 1. Al cruzar la Meta el invitado, su Marca confirmada ocultó el Ghost y el Cronómetro del anfitrión siguió. Tras cruzar el anfitrión, ambos vieron el mismo Resultado.
- La revisión de estándares corrigió el nombre de Habitación y unificó la validación de progresión. La revisión de especificación corrigió el descarte de capturas previas al reingreso, el barrido con límites de portón cerrado y la separación entre capturar una pose y publicarla. La primera aceptación de producto y la medición de demora extremo a extremo quedan para Isaac y Coco después del corte 02.
