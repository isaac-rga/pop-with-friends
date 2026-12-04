# Preparar Carrera para ChatGPT Sites

Esta rama entrega el Worker de la Sala y una migración D1. El ticket 06 se resuelve cuando dos usuarios autorizados completan la prueba del Site privado existente. El [guion de aceptación](carrera-private-acceptance.md) indica qué medir en la ruta real.

## Formato y build

El starter oficial **Sites Worker ESM** define el artefacto servidor como un único módulo con `default.fetch` en `dist/server/index.js`, acompañado de `dist/.openai/hosting.json`. Su guía pide embeber los recursos en el Worker en lugar de añadir archivos sueltos. El build utiliza ese formato y entrega HTML, Phaser, mapas, audio y CSS desde el mismo origen que la API. Los GIF de demostración del README y la versión sin minificar de Phaser quedan en el repositorio. Los recursos del juego se recuperan byte por byte desde el módulo, descomprimiéndolos cuando el build los comprimió.

```sh
npm run build:sites
```

Este comando genera el artefacto de pruebas sin `project_id`. Puede verificarse en una máquina con Node 24, Chromium y acceso al registro npm. Las siguientes dependencias de ensayo se instalan fuera del checkout y no forman parte de la versión publicada.

```sh
tooling_dir="$(mktemp -d)"
npm install --prefix "$tooling_dir" --ignore-scripts --no-audit --no-fund --save-exact \
  miniflare@4.20260730.0 playwright@1.62.1
export NODE_PATH="$tooling_dir/node_modules${NODE_PATH:+:$NODE_PATH}"
npm run test:sites:worker
CHROMIUM_PATH=/usr/bin/chromium npm run test:sites:browser
```

La prueba Worker lanza dos servicios workerd que usan la misma D1 de Miniflare. Aplica el SQL de [la migración](../../drizzle/0000_carrera_rooms.sql) y verifica competencia por el asiento, pulsaciones simultáneas, recuperación, arranque único y caducidad. La suite Chromium abre dos contextos con identidades sintéticas suministradas por el test. Prueba el artefacto con D1 local y mide el primer paso jugable, según la [metodología](carrera-prototype.md#medición-local-del-arranque). También ejecuta la regresión del tercer participante y de Jugar individual. `npm test` y `npm run prototype` siguen usando el adaptador Node en memoria.

## Controles y caducidad

- Sites controla el acceso privado e inyecta la identidad del visitante. El Worker requiere esa identidad para la API y las peticiones del navegador conservan las credenciales de mismo origen. Los asientos se autorizan con sus credenciales independientes. La aplicación no guarda ID de visitante, correo ni credenciales del Site.
- D1 guarda el estado de las Salas y hashes SHA-256 de las invitaciones y credenciales de asiento. La invitación se comparte en el fragmento del enlace. La API recibe los tokens por cuerpo o cabecera, fuera de las rutas. El Worker no registra nombres, tokens, cuerpos ni errores de consultas.
- Cada petición lee la versión de la Sala y el reloj de D1. El cambio se confirma con una escritura condicional de esa misma versión. Una colisión recalcula desde el estado persistido. Esto preserva la capacidad y el arranque único aunque cada petición ejecute en otro isolate.
- El límite de vida de la Sala es de **2 horas desde la creación**, sin prórroga, con un máximo de 128 filas. Las consultas rechazan una Sala vencida. La creación de una Sala purga filas vencidas y el Worker expone un handler programado para purgarlas cuando no hay tráfico. **Confirmar la programación admitida por el hosting antes de usar datos reales** si se requiere borrado físico en ausencia de tráfico. El export del handler por sí solo no programa la limpieza. Las copias del proveedor siguen su propia política.

## Empaquetar y publicar la versión privada

Realizar esta parte en el checkout de fuente **privado** del Site con el dueño de su configuración. El skill oficial de Sites indica abrirlo con `get_site`, la credencial de escritura de ese mismo Site y `site-workflow.mjs`. Usar sus argumentos documentados y pasar la credencial solo por stdin o por el proxy que devuelva el conector. Conservar el mismo `project_id` y la audiencia privada.

1. Integrar en ese checkout el SHA de la rama de integración y conservar la configuración existente del Site. Guardar la identidad solo en su manifiesto privado `.openai/hosting.json`. El archivo está ignorado en el checkout público. Incorporar la migración SQL en `drizzle/` a las migraciones del Site. Si ya hay migraciones en el Site, conservarlas y resolver cualquier conflicto de numeración antes de empaquetar.
2. Generar el manifiesto servidor y el Worker con `npm run build:sites -- --manifest .openai/hosting.json`. El comando conserva la identidad y los campos existentes, elimina la declaración estática y declara D1 si aún no existe. El nombre del binding se toma de ese manifiesto. Llevar el manifiesto resultante a `.openai/hosting.json` **solo en la fuente privada**, para que el origen y el artefacto declaren el mismo hosting.
3. Empaquetar con el helper oficial de Sites en la fuente privada. Usar una ruta absoluta de archivo de salida y los argumentos `commands: [["npm","run","build:sites","--","--manifest",".openai/hosting.json"]]`. Revisar que el paquete use el Worker y manifiesto recién generados y que el flujo de Sites reconozca la migración D1 pendiente. Registrar el SHA público de integración y el SHA de fuente privada que devuelva el helper.
4. Cuando se autorice publicar, usar el flujo de Sites para el Site existente con su audiencia confirmada. Para un Site de propietario privado, el flujo documenta `save_version_and_deploy_private` o guardar y desplegar mediante las llamadas privadas equivalentes. La aplicación requiere la ejecución de la migración antes de atender la API. Verificar la versión que devuelva Sites.
5. Ejecutar el [guion privado](carrera-private-acceptance.md) con dos usuarios autorizados y registrar el arranque jugable y el caso de reconexión. Confirmar también que el navegador permite el iframe del mismo origen y que la API recibe la identidad desde el Site.

La comprobación en workerd y D1 local valida el build y su comportamiento. Las herramientas de empaquetado de fuente privada, la aplicación de la migración alojada, la programación de borrado y el login del Site requieren verificación en el flujo oficial.
