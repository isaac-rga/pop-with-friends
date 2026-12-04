# 01: Mostrar el Ghost como Shadow Man

**What to build:** En Carrera, el rival visible toma la apariencia de Shadow Man con los sprites existentes. Cada pose sin equivalente conserva su silueta, movimiento y recorte. El Príncipe local sigue siendo distinguible y el Ghost sigue siendo una presencia visual sin interacción.

**Blocked by:** None

**Status:** ready-for-agent

## Criterios de aceptación

- [ ] En una Sala de dos participantes, el Ghost muestra el sprite exacto de Shadow Man cuando existe el sufijo correspondiente. Reproduce la posición y la pose observada durante reposo, marcha, carrera, giro a ambos lados, salto, caída y aterrizaje.
- [ ] Un fotograma válido sin equivalente muestra una silueta azul grisácea oscura de ese mismo fotograma, incluida la variante recortada con sufijo `r` cuando corresponda. La transición desde y hacia el atlas de Shadow Man es inmediata para cada pose dibujada y conserva la animación. Un fotograma inválido no aparece.
- [ ] El salto vertical demuestra el fallback con recortes de los fotogramas `78`, `79` y `81` y la vuelta a un fotograma completo. Verificar además un par de dimensiones distintas, como `150`, en su escala nativa, con los límites del recorte en el fotograma seleccionado. Conservar anclaje, orientación y profundidad. Los recortes se limpian al dejar de aplicar.
- [ ] Guardar una captura de antes y otra de después en la misma Habitación y con condiciones comparables. Comprobar que el Príncipe local y el Ghost son distinguibles con fondo oscuro y al cruzarse, que el Ghost queda detrás del primer plano y que se mueve sin colisiones ni efectos sobre el mundo local.
- [ ] Adaptar y ejecutar la regresión existente de Ghost en dos contextos de navegador. Comprobar visibilidad en la misma Habitación, indicador en otra, ocultación por señal vencida, recuperación en la pose vigente, reintento y desaparición al finalizar. Verificar el Príncipe local y una escena existente de Shadow Man en campaña.
- [ ] El diff se limita a la presentación local del Ghost y su verificación. Reutilizar el arte del repositorio. Conservar red, telemetría, Cronómetro, reglas de Carrera y el trabajo de WebRTC.

[Especificación](../spec.md).

## Comments

Implementar en una sesión propia de Codex Cloud desde `feature/carrera-ghost-shadow`. Registrar SHA, comandos, capturas y limitaciones en este ticket. La sesión de planificación termina con el ticket listo para esa ejecución.
