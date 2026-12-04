# Preparar Carrera para ChatGPT Sites

Esta rama entrega el Worker de la Sala y las migraciones D1. El ticket 06 se resuelve cuando dos visitantes sin login completan la prueba del Site público existente. El [guion de aceptación](carrera-sites-acceptance.md) indica qué medir en la ruta real.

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

La prueba Worker lanza dos servicios workerd que usan la misma D1 de Miniflare. Aplica las [migraciones D1](../../drizzle) y verifica competencia por el asiento, cuota de creación, pulsaciones simultáneas, recuperación, arranque único, caducidad y purga. La suite Chromium abre dos contextos nuevos sin sesión, cabeceras de identidad ni cookies del Site. Prueba el artefacto con D1 local y mide el primer paso jugable, según la [metodología](carrera-prototype.md#medición-local-del-arranque). También ejecuta la regresión del tercer participante y de Jugar individual. `npm test` y `npm run prototype` siguen usando el adaptador Node en memoria.

## Controles y caducidad

- La portada y Carrera son públicas. Los POST exigen el origen exacto del Site y las peticiones de la API omiten cookies. Cada asiento se autoriza con su propia credencial. Los nombres de pantalla se devuelven solo al crear o reclamar un asiento o al presentar la credencial del participante. La API no ofrece un directorio.
- D1 guarda estado, tiempos de la Sala y hashes SHA-256 de la invitación y las credenciales. El enlace lleva una invitación aleatoria de 192 bits en el fragmento. Los tokens se envían en el cuerpo o la cabecera, fuera de las rutas. No se almacenan IP, correo ni identidad del visitante y no se escriben cuerpos, nombres ni tokens en logs.
- Cada petición lee la versión de la Sala y el reloj de D1. La escritura condicional confirma la transición o recalcula desde el estado persistido. Incluso con dos Workers, solo un visitante puede adquirir el asiento libre y la Sala confirma un único arranque.
- La admisión permite **12 Salas nuevas por cada ventana móvil de 60 segundos**, con un máximo de **128 Salas retenidas**. Se aplican ambos límites en la operación de creación de D1. La cuota temporal devuelve `429` con `Retry-After: 60`. La capacidad llena devuelve `503`. Entrar a una Sala existente no consume la cuota. La cuota global limita el consumo de almacenamiento y puede agotarse bajo abuso deliberado. El origen protege contra solicitudes desde otras páginas del navegador.
- Cada Sala caduca a las **2 horas desde su creación**, sin prórroga. Las credenciales quedan inutilizables al vencer. La creación elimina las filas caducadas. El handler `scheduled` admite la purga sin tráfico y se comprueba en workerd. Su programación en Sites se verifica aparte. Sin un disparador activo, el borrado físico depende de la próxima creación. Las copias del proveedor siguen su política de retención.

## Aprovisionar una Sala de prueba invitada

Sites provisiona D1 y expone herramientas nativas de inspección de solo lectura. Su contrato reserva las migraciones para el esquema. Las migraciones `0002` y `0003` dejan vacías las tablas nuevas y conservan las filas existentes. La primera solicitud válida a `POST /api/carrera/trial/host` materializa la admisión y crea la Sala en el mismo lote transaccional D1.

1. Para un ensayo autorizado, generar en privado dos tokens aleatorios independientes de 24 bytes, codificados en base64url sin relleno. Calcular el SHA-256 de cada cadena de 32 caracteres tal como aparece en el enlace. Mantener los tokens fuera del repositorio, del manifiesto, de las migraciones y de los logs.
2. Configurar los tres valores juntos como secretos de ejecución del Site (`is_secret: true`). Sites los activa en el siguiente despliegue autorizado. Elegir el vencimiento teniendo en cuenta el tiempo de despliegue y entrada de los dos asientos.

| Binding privado | Valor |
| --- | --- |
| `CARRERA_TRIAL_HOST_INVITATION_SHA256` | SHA-256 hexadecimal en minúsculas del token del anfitrión, 64 caracteres. |
| `CARRERA_TRIAL_GUEST_INVITATION_SHA256` | SHA-256 hexadecimal en minúsculas del token del invitado, 64 caracteres y distinto del anterior. |
| `CARRERA_TRIAL_EXPIRES_AT_MS` | Cadena decimal de milisegundos desde Unix epoch en UTC. En el momento de escribir, el reloj de D1 debe situarla en el futuro y a un máximo de 15 minutos. |

3. Entregar a cada participante por canal privado su propio enlace HTTPS con el fragmento `carrera.html#trial=host.<token>` o `carrera.html#trial=guest.<token>`. Entra primero el anfitrión y después el invitado, antes del mismo vencimiento. Cada enlace se usa una vez. Una vez admitidos, ambos asientos pueden seguir jugando y recuperarse según la vigencia de la Sala.
4. Para rotar, esperar a que caduquen la ventana de admisión y la Sala de prueba anterior, que conserva su vigencia de 2 horas desde que se creó. Generar ambos tokens nuevos, configurar los tres valores juntos y repetir la entrada del anfitrión. D1 conserva dos hashes por pareja retirada para rechazar su reutilización incluso en otra función o tras varias rotaciones. Una configuración ausente, inválida o caducada impide aprovisionar una pareja. Las invitaciones previamente admitidas siguen sujetas a su propio vencimiento.

El arranque automático, la retirada y el respaldo HTTPS dependen de la configuración de transporte existente. Los bindings de admisión pueden usarse para el ensayo HTTPS por sí solo.

## Empaquetar para el Site público

Realizar esta parte en el checkout de fuente **privado** del Site con el dueño de su configuración. El skill oficial de Sites indica abrirlo con `get_site`, la credencial de escritura de ese mismo Site y `site-workflow.mjs`. Usar sus argumentos documentados y pasar la credencial solo por stdin o por el proxy que devuelva el conector. Conservar el mismo `project_id` y la audiencia pública sin login.

1. Integrar en ese checkout el SHA de la rama de integración y conservar la configuración existente del Site. Guardar la identidad solo en su manifiesto privado `.openai/hosting.json`. El archivo está ignorado en el checkout público. Incorporar las migraciones SQL en `drizzle/` a las migraciones del Site. Si ya hay migraciones en el Site, conservarlas y resolver cualquier conflicto de numeración antes de empaquetar.
2. Generar el manifiesto servidor y el Worker con `npm run build:sites -- --manifest .openai/hosting.json`. El comando conserva la identidad, elimina la declaración estática y emite `"d1": "DB"` por defecto. Acepta el nombre del binding como string o en un objeto `{ "binding": "DB" }` y lo emite como string en ambos casos. Omite `r2` si carece de binding. Llevar el manifiesto resultante a `.openai/hosting.json` **solo en la fuente privada**, para que el origen y el artefacto declaren el mismo hosting.
3. Empaquetar con el helper oficial de Sites en la fuente privada. Usar una ruta absoluta de archivo de salida y los argumentos `commands: [["npm","run","build:sites","--","--manifest",".openai/hosting.json"]]`. Revisar que el paquete use el Worker y manifiesto recién generados y que el flujo de Sites reconozca las migraciones D1 pendientes. Registrar el SHA público de integración y el SHA de fuente privada que devuelva el helper.
4. En el flujo de publicación del Site público existente, guardar con `save_site_version` y desplegar la versión guardada mediante `deploy_site_version` cuando se autorice. Confirmar que las migraciones se aplican y conservar la audiencia. Registrar la versión que devuelva Sites.
5. Ejecutar el [guion público](carrera-sites-acceptance.md) con dos perfiles sin sesión. Confirmar que el Worker recibe el origen público y permite el iframe del mismo origen. Registrar el arranque jugable y la reconexión. Comprobar qué mecanismo del hosting puede ejecutar la purga periódica y verificar que dispara el handler.

Workerd y D1 local verifican el artefacto y sus controles. El registro de la [prueba alojada](carrera-sites-acceptance.md) distingue lo observado en cada versión del Site y las comprobaciones que quedan pendientes.
