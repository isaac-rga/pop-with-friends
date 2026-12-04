# 03: Reintento, meta y prueba completa

**What to build:** El rival ve «[Nombre] reintentando» cuando muere el otro Príncipe, vuelve a verlo al comenzar la nueva vida y ve su Marca cuando termina. Dos participantes pueden comprobar de principio a fin que movimiento, señal y Resultado se mantienen coherentes en Carrera.

**Blocked by:** [02: Ver correr al rival](02-ver-correr-al-rival.md)

**Status:** ready-for-agent

## Criterios de aceptación

- [ ] Una muerte real en el nivel 1 oculta el Ghost y muestra «[Nombre] reintentando» mientras sea el último estado fiable. Durante la espera local de tres segundos ambos Cronómetros siguen y el observador conserva su control. Al terminar la cuenta, el Ghost solo reaparece con una observación válida de la nueva vida y en la Habitación que corresponda. Una muestra tardía de la vida anterior no lo revive ni produce una transición dibujada desde la muerte al punto de aparición.
- [ ] Si el rival cruza la Meta real, el observador sigue corriendo. Cuando la Sala confirma la primera Marca válida, esta sustituye al Ghost y conserva exactamente la décima del Resultado compartido. Probar Meta y salida o pérdida de señal cercanas y comprobar que una muestra atrasada no borra la Marca ni hace reaparecer el Ghost.
- [ ] Obtener evidencia automatizada local con dos contextos independientes. Empezar con A quieto y B en movimiento, comprobar giros, animaciones, entrada y salida de Habitaciones y muerte de B y después invertir los papeles. Probar pérdida breve con recuperación del estado vigente sin pausa y, en otra Carrera, vencimiento o salida definitiva. Verificar que se ve el mismo Resultado desde las dos sesiones que siguen abiertas, y que Jugar individual conserva controles, reinicio y avance al nivel 2.
- [ ] Dejar un guion reproducible para repetir el recorrido en dos navegadores independientes contra la misma versión alojada con visitantes sin login. El guion cubre la invitación privada, ambos papeles, las transiciones, muerte, recuperación en la misma pestaña, vencimiento, rechazo de reingreso, coincidencia de Marcas y la regresión individual. La pérdida deliberada del aviso de salida se reproduce en local. Registrar la evidencia alojada por separado cuando la sesión principal autorice y sirva una versión para aceptación.

[Especificación de Ghost](../spec.md). [Guía de aceptación alojada](../../../docs/agents/carrera-sites-acceptance.md).

## Comments

Implementar en una sesión propia de Codex Cloud. Registrar el SHA, la evidencia y las limitaciones de la sesión. Entregar a la sesión principal el SHA verificable, la ruta probada, los navegadores y cualquier requisito de backend, dependencia de prueba o migración que surja. En la prueba alojada registrar además la versión servida y las condiciones de red. La sesión principal coordina la publicación y la aceptación alojada.
