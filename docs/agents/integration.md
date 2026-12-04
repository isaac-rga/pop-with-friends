# Integración de cambios

`master` es la base estable. Usa una rama corta por cambio y un PR pequeño hacia `master`. Integra con squash merge después de las pruebas y la revisión, cuando la petición del usuario autorice esa integración. El procedimiento descrito aquí no es autorización para abrir PR, fusionar, publicar ni desplegar por iniciativa propia.

## Cambios visibles

1. Identifica el SHA concreto de GitHub que se va a revisar y desplegar.
2. Verifica una vista previa de ese mismo SHA antes del despliegue. Prueba la ruta real, navegación y recursos; usa dos navegadores cuando el comportamiento o el alcance del cambio lo requieran. Registra qué navegadores se comprobaron y cualquier limitación.
3. Con autorización de despliegue, despliega ese SHA al sitio privado de pruebas. Conserva su audiencia; esta convención no autoriza hacer público el sitio ni cambiar hosting o permisos.
4. Antes de integrar, confirma que las pruebas y la revisión corresponden al SHA que se aprobará. Un squash produce un nuevo SHA: regístralo y no lo confundas con el SHA de la rama que se probó.
5. Al integrar, registra el SHA resultante de GitHub y la versión del sitio de pruebas, indicando a qué SHA corresponde esa versión. Si se requiere un despliegue posterior del SHA integrado, verifícalo y hazlo únicamente con la autorización correspondiente.

Un registro de integración debe indicar rama/PR, SHA verificado, comprobaciones, SHA integrado de GitHub y versión del sitio junto con su SHA de origen. Si todavía no hay despliegue, anota que no lo hay; no inventes una versión.

## Cambios solo de documentación

Comprueba referencias, coherencia y alcance del diff. No redespliegues el sitio por un cambio exclusivo de documentación. Al integrar, registra el SHA de GitHub e indica que la versión del sitio no se ha cambiado por ese trabajo, conservando la referencia a su SHA desplegado si está disponible.

## Apilado actual de portada y skills

La portada desplegada está en `feature/plan-homepage`, commit `2451fde920286c9ca03d75f47663980a90d29f0c`, todavía sin fusionar. `chore/matt-pocock-skills` parte deliberadamente de ese commit para conservarla.

Cuando se autorice abrir e integrar los PR:

1. Revisa primero la portada mediante un PR de `feature/plan-homepage` a `master`.
2. Revisa el setup mediante un PR de `chore/matt-pocock-skills` contra `feature/plan-homepage`; el diff debe contener únicamente skills y documentación de configuración.
3. Tras integrar la portada, actualiza la base del segundo PR a `master` y revisa el diff completo. Deben quedar solo los cambios del setup.
4. Si el squash de la portada deja sus commits o cambios en el diff del setup, crea una rama nueva desde la base estable actualizada y aplica mediante cherry-pick únicamente los commits del setup. Vuelve a validar referencias y el diff antes de pedir revisión e integrar.

Esta decisión solo documenta el flujo. La instalación actual de skills no abre PR, no toca `master`, no fusiona y no despliega.
