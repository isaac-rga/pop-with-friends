# 02: Ver correr al rival

**What to build:** En el nivel 1 de Carrera, cada participante ve una réplica semitransparente del Príncipe rival mientras coinciden en la misma Habitación. El Ghost reproduce el movimiento observado. Cuando están en Habitaciones distintas, el indicador ubica al rival si su señal visual es fiable.

**Blocked by:** [01: Señal y reconexión](01-senal-y-reconexion.md)

**Status:** resolved

## Criterios de aceptación

- [x] En una Sala de dos participantes, A permanece quieto y B camina, corre, gira a ambos lados, salta, cae y aterriza. El Ghost reproduce la posición, orientación y poses o fases de las animaciones observadas, incluido el reposo. La prueba compara lo que se dibuja con las acciones reales del Príncipe rival. Una trayectoria con una animación genérica no cumple.
- [x] El Ghost es distinguible y semitransparente. Los dos Príncipes se controlan por separado. El Ghost puede cruzar la posición del Príncipe local sin colisionar, mover la cámara ni alterar combate, puertas, interruptores, trampas, objetos o Meta en el otro mundo.
- [x] Cuando cambia de Habitación cualquiera de los dos, se actualiza la vista con la última observación válida y fresca. En otra Habitación se muestra «[Nombre] · Habitación X», sin orden ni avance inferido. Al coincidir de nuevo, el Ghost aparece en su estado vigente sin reproducir el recorrido fuera de vista. La prueba cubre cambios del corredor y del observador.
- [x] Solo se suaviza movimiento continuo observado dentro de la misma Habitación y vida. Las discontinuidades de Habitación, reinicio o vuelta tras un hueco descartan la trayectoria anterior. Las muestras repetidas, fuera de orden, de otra Carrera o de una vida anterior no desplazan al Ghost ni fabrican saltos o cruces de pared.
- [x] Un estado visual vencido oculta el Ghost y el indicador anterior y muestra «Señal intermitente», aunque la sesión aún tenga contacto. Repetir una muestra vieja no extiende su frescura. Una muestra válida y nueva vuelve a habilitar la presencia. Medir la cadencia y la ventana visual, inferior a 15 s, y registrar cómo afectan a giros y saltos.
- [x] Verificar el recorrido completo desde el intercambio de muestras hasta lo dibujado en dos contextos de navegador con almacenamiento independiente. Cubrir pérdida de actualización visual sin pérdida de contacto de sesión. Las muestras solo están disponibles para los dos asientos autorizados de la Sala.

[Especificación de Ghost](../spec.md).

## Comments

Implementar en una sesión propia de Codex Cloud. Registrar el SHA, la evidencia y las limitaciones de la sesión.

### Verificación en Codex Cloud

- Base local y remota `e37d3e60687c63a6ef1ee64c2cdfdc0b8952d5b1` en `feature/carrera-ghost`. Código verificado en `6b24807fcc8b48ecbfed5ad51a9c5ba698dfde0f`.
- `npm test` pasó las 24 pruebas HTTP. `npm run build:sites` y `npm run test:sites:worker` pasaron con Miniflare 4.20260730.0 y dos instancias de Worker sobre la misma D1. Se comprobó el acceso por asiento, la caducidad visual a 2.000 ms, el rechazo de muestras atrasadas o de otra vida y la expiración de sesión sin renovación por tráfico visual. La revisión también comprobó que una edad negativa de Sala descarta la muestra.
- `npm run test:rooms:browser`, `npm run test:race:browser` y `npm run test:sites:browser` pasaron con Playwright 1.62.1 y Chromium 156.0.8078.79. Dos contextos independientes probaron `/carrera.html` y `/pop-with-friends/carrera.html` en el prototipo, y `/carrera.html` en el Worker con D1 local. Con A quieto y B usando el teclado se compararon posiciones, giros a ambos lados, pasos, carrera, saltos, caídas, aterrizajes y recortes reales de salto. Para cruzar las Habitaciones 20 y 7 se ajustó solo la aparición inicial. El evento original de una puerta se disparó en B para verificar su aislamiento. La pérdida visual ocultó el sprite o la ubicación anterior con el contacto y el Cronómetro activos. Jugar individual conservó el reinicio y el avance al nivel 2.
- El intercambio apunta a 80 ms. Si la apariencia sigue igual, vuelve a publicar una observación real a partir de 320 ms. Cada respuesta aporta la última pose válida y se carga el viaje completo al estimar su edad. Se dibujan fotogramas discretos y la espera o la carga pueden omitir poses intermedias. En la corrida completa del prototipo la mediana entre intercambios fue de 107–109 ms y el p95 de la demora de poses en movimiento fue de 213–250 ms. Al ejecutar otra prueba en paralelo, el p95 llegó a 363 ms en el prototipo y 504 ms en el Worker. La repetición quedó sin presencia visual entre 1,82 y 2,18 s desde que la prueba comenzó a retener poses nuevas. Estas cifras describen la ejecución local.
- El diseño permite hasta 25 intercambios visuales por segundo por Sala, unas 15.000 peticiones en diez minutos con ambos asientos activos. Cada intercambio lee la fila D1 y, si hay una observación aceptada, la actualiza con el control de versión existente. Dos Príncipes quietos publican hasta unas 6,25 observaciones por segundo en total. El esquema y las dependencias de ejecución se conservan. Queda por medir el comportamiento de la versión alojada en red real.
- El 03 conserva la presentación del reintento, la prueba completa de Meta y Resultado y la aceptación alojada. La muestra con `pose: null` suprime la presencia de esa vida hasta recibir una pose de la siguiente. La regresión navegó, cerró y rechazó reingresos. La restauración nativa por BFCache sigue sin evidencia.
