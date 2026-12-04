# Prototipo local: crear e invitar a una Sala

Entrega del [ticket 01](../../.scratch/carrera-sala-privada/issues/01-prototipo-de-invitacion.md). La [especificación completa](../../.scratch/carrera-sala-privada/spec.md) conserva tickets pendientes: este prototipo no completa la feature.

## Ejecutar sin instalar dependencias

Desde la raíz del repositorio:

```sh
npm run prototype
```

Abre `http://127.0.0.1:3000/` y **Entrar a Carrera**. El anfitrión crea una Sala con un apodo y comparte el enlace con otro contexto del navegador, o con otro navegador en la misma máquina. Para otra ruta o puerto local:

```sh
PORT=3001 BASE_PATH=/pop-with-friends npm run prototype
```

El servidor solo escucha en `127.0.0.1` y acepta el mismo origen local (`127.0.0.1` o `localhost`, con su puerto real). Una invitación local no permite probar dos usuarios remotos en Sites. Este corte no amplía puertos de Cloud, audiencia ni permisos y no se despliega.

Detener el proceso borra todas las Salas y sus credenciales. `npm start` conserva el servidor estático original y no inicia el contrato de Sala; en un entorno sin ese contrato la interfaz informa que la Sala no está disponible.

## Separación y decisiones reversibles

- [rooms.cjs](../../prototype/rooms.cjs) contiene el estado y las reglas de asignación de los dos roles, sin dependencias del navegador, HTTP o PrinceJS.
- [server.cjs](../../prototype/server.cjs) adapta ese módulo a HTTP y sirve únicamente las entradas del sitio y recursos de juego/interfaz permitidos. No expone el repositorio, documentos locales, configuración ni listado de Salas.
- [transport.js](../../assets/carrera/transport.js) es el adaptador del navegador; [lobby.js](../../assets/carrera/lobby.js) presenta el estado mediante texto y controles accesibles. El motor permanece intacto.
- Se usa memoria del proceso y consulta cada segundo para demostrar que dos contextos distintos ven el mismo encuentro. No se usa localStorage, sessionStorage, cookies, ficheros o una base de datos para guardar nombres o credenciales.
- La invitación usa 24 bytes aleatorios criptográficos; cada asiento usa una credencial distinta de 32 bytes, generadas con `node:crypto`. La invitación viaja en el fragmento del enlace; el asiento solo se conserva en memoria de esa página y se presenta al consultar la Sala. Ninguno es un identificador elegido por el usuario.
- El cliente envía solo su nombre: el servidor asigna `host` o `guest` y rechaza un tercer asiento incluso ante peticiones simultáneas. El contrato no devuelve credenciales del rival. Los nombres son texto de 1 a 40 caracteres sin controles y nunca se insertan como HTML.
- El servidor no registra peticiones, invitaciones ni nombres. Las pruebas usan apodos ficticios. No hay cuentas, secretos, paquetes nuevos ni servicios contratados.

Estas decisiones sirven para una prueba local reversible, no fijan proveedor ni protocolo de producción. No son una decisión de infraestructura de Sites. La privacidad del hosting no sustituye el control de pertenencia de los asientos.

## Contrato del corte

Rutas relativas al prefijo configurado, sin CORS:

| Operación | Entrada | Resultado |
| --- | --- | --- |
| `POST api/carrera/rooms` | JSON con `name` | Crea anfitrión; devuelve invitación, credencial del asiento y Sala. |
| `POST api/carrera/invitations/<invitación>/join` | JSON con `name` | Asigna el único asiento de invitado y devuelve su credencial y Sala. |
| `GET api/carrera/room` | `Authorization: Bearer <credencial>` | Devuelve los nombres y roles de la Sala de ese asiento. |

Una invitación desconocida da `404`, la Sala llena `409`, un no miembro `401` y un nombre o rol enviado por el cliente no válido `400`. El servidor limita el cuerpo JSON a 2048 bytes, rechaza formatos distintos y orígenes ajenos, y no cachea las respuestas. No hay operación de Listo, arranque, recuperación o cierre competitivo.

## Verificar

Verificado en este entorno con Node `24.22.3`. El contrato usa el runner nativo, HTTP real y el módulo de memoria real, sin mocks de colaboradores:

```sh
npm test
```

La prueba de navegador requiere Playwright y Chromium ya disponibles; no están añadidos a las dependencias ni se descargan al ejecutar el comando:

```sh
npm run test:rooms:browser
```

Se puede indicar el ejecutable mediante `CHROMIUM_PATH`. `EVIDENCE_DIR` permite guardar capturas de prueba con nombres ficticios y la invitación ocultada. El script inicia su propio servidor en un puerto efímero, usa tres contextos de almacenamiento independientes y lo cierra al terminar. Comprueba raíz y prefijo, entrada desde portada, encuentro compartido, tercer participante, invitaciones inválidas, nombres como texto, tamaños móviles, redirección del plan, persistencia del checklist y entrada real al nivel 1 individual con sus recursos.

Los ciclos TDD partieron de fallos observados: crear Sala (`404` antes de `201`), entrar el invitado (`404` antes de `201`), capacidad (seis entradas aceptadas antes del límite), validación (entrada inválida aceptada), protección HTTP y sitio bajo prefijo. La interfaz falló al no existir Entrar a Carrera antes de añadirla. Los resultados de ejecución se registran en el ticket, sin extrapolarlos al resto del proyecto.

## Límites pendientes

- Los asientos no expiran ni se liberan automáticamente; las Salas permanecen en memoria hasta detener el servidor. No detecta que una persona cerró la pestaña. Es una prueba local, no un servidor para exposición pública o carga sostenida.
- Al recargar se pierde la credencial en memoria y no se recupera el asiento. La reserva de 60 segundos y sus reglas siguen en el ticket 04.
- No hay Listo, precarga de nivel, cuenta, comienzo común, medición de 500 ms, detección de desconexión ni recuperación de partida.
- No hay Ghost, resultados, cronómetro competitivo, videollamada o Cooperativo.
- No se ha verificado el flujo con dos usuarios autorizados en el sitio privado ni una versión desplegada. La adaptación al entorno privado y el método reproducible de medición siguen pendientes.
