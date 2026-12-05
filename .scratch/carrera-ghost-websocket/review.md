# Revisión local del ticket 01

Base fija: `origin/master` = `dfaf6eb205a1fa080e9e350a89a8b5de35204436`. Implementación revisada: `3c19883`, seguida de correcciones locales. Según el skill `code-review`, dos agentes con contextos separados revisaron Standards y Spec en paralelo y después confirmaron por lectura focalizada las correcciones. No realizaron escrituras externas ni pruebas de aceptación.

## Standards

- Infracción documental: se había añadido la definición aprobada de «Sala de prueba» dejando la anterior con exposición de IP. Se sustituyó la anterior y quedó una sola definición, conforme a `docs/agents/domain.md` y `GLOSSARY-FORMAT.md`.
- Juicio de nombre poco claro: `isOpen()` del nuevo adaptador también exigía una muestra fresca. Se renombró a `hasFreshSample()` y se actualizaron sus llamadas. El `direct.isOpen()` restante pertenece al cliente anterior, cuya retirada corresponde al 02.

Confirmación posterior del revisor: ambos hallazgos resueltos, sin nuevos hallazgos Standards. La aserción de admisión existente solo cambia el rótulo esperado; no añade una suite del 03.

## Spec

- P1: un error transitorio de `refresh()` HTTPS llamaba al cierre terminal de WSS e impedía recuperarlo durante esa Carrera. Se reservó `stop()` para los errores definitivos de Sala, salida y desenlaces. La desconexión temporal se recupera por el mecanismo escalonado del adaptador.
- P2: una muestra WSS anterior a una discontinuidad conocida por HTTPS podía ocultar una pose HTTPS válida. La barrera de continuidad se evalúa ahora antes de seleccionar WSS y permite elegir HTTPS inmediatamente.

Confirmación posterior del revisor: ambos hallazgos resueltos por lectura focalizada. No identificó implementación de repetición de Salas, suite nueva de aceptación ni otras ampliaciones de 02/03.

Standards: 2 hallazgos corregidos (1 documental, 1 juicio de nombre), 0 pendientes. Spec: 2 hallazgos corregidos (P1 y P2), 0 pendientes. Los límites de comprobación permanecen en [verification.md](verification.md), separados de estos hallazgos de código.
