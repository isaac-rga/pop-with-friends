# 01. Ghost interpolado por HTTPS

**What to build** — En una Sala de prueba designada, ambos participantes juegan el nivel 1 con el Ghost interpolado por HTTPS. El renderizado queda listo para comparar ambos transportes en el siguiente corte.

**Blocked by:** None

**Status:** ready-for-agent

- [ ] El suavizado se activa solo en la Sala de prueba. Las Salas ordinarias conservan su comportamiento. La versión de prueba usa el intercambio de poses HTTPS de Carrera y deja disponibles el mismo muestreador, formato, búfer y renderizado para la comparación posterior.
- [ ] Un búfer breve y acotado ordena las poses válidas por su tiempo real de captura relativo a la salida. En cada render, el Ghost interpola `x/y` solo entre dos muestras que encierran el instante dibujado y pertenecen a la misma Carrera, Habitación y vida. La orientación, el fotograma y el recorte proceden de poses observadas. Las muestras duplicadas, atrasadas o inválidas se descartan sin renovar la frescura. Sin extrapolación.
- [ ] Los cambios de Habitación de cualquiera de los jugadores, la muerte, el cambio de vida y los huecos visuales descartan la trayectoria acumulada. Cuando no se puede interpolar, se usa la pose vigente si corresponde. Se conservan los avisos de otra Habitación y reintento, la ocultación del Ghost y la ubicación con «Señal intermitente» al vencer la frescura, y la prioridad del desenlace confirmado por la Sala. El Ghost sigue siendo visual, sin colisiones ni control de cámara.
- [ ] El recorrido HTTPS queda jugable de extremo a extremo. En esta sesión caben comprobaciones técnicas y regresiones existentes. La primera aceptación de producto se hará con Isaac y Coco tras el corte 02, sin exigir otra línea base antes.

[Especificación del prototipo](../spec.md) · [Comportamiento de Ghost](../../carrera-ghost/spec.md).
