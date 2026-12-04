# Carrera en el servidor local

El [tracker](../../.scratch/carrera-sala-privada/README.md) reúne la invitación, el arranque y la desconexión local verificados. La [aceptación en Sites](carrera-sites-acceptance.md) queda pendiente del entorno compartido y de dos visitantes sin sesión.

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

- [rooms.mjs](../../shared/rooms.mjs) contiene el estado y las reglas de asignación de los dos roles, sin dependencias del navegador, HTTP o PrinceJS.
- [server.cjs](../../prototype/server.cjs) adapta ese módulo a HTTP y sirve únicamente las entradas del sitio y recursos de juego/interfaz permitidos. No expone el repositorio, documentos locales, configuración ni listado de Salas.
- [transport.js](../../assets/carrera/transport.js) es el adaptador del navegador; [lobby.js](../../assets/carrera/lobby.js) presenta el estado mediante texto y controles accesibles. Carrera reutiliza el motor mediante una entrada de precarga separada del inicio individual.
- Se usa memoria del proceso y consulta cada 100 ms para demostrar que dos contextos distintos ven el mismo encuentro. El navegador guarda solo la credencial de recuperación por invitación en localStorage. Los nombres y el estado compartido viven en la memoria del servidor.
- La invitación usa 24 bytes aleatorios. La credencial de recuperación y la de conexión usan 32 bytes independientes generados con `node:crypto`. Solo la invitación aparece en el enlace. La credencial activa permanece en la página y rota al recuperar el asiento.
- El cliente envía solo su nombre: el servidor asigna `host` o `guest` y rechaza un tercer asiento incluso ante peticiones simultáneas. El contrato no devuelve credenciales del rival. Los nombres son texto de 1 a 40 caracteres sin controles y nunca se insertan como HTML.
- El servidor no registra peticiones, invitaciones ni nombres. Las pruebas usan apodos ficticios. No hay cuentas, secretos, paquetes nuevos ni servicios contratados.

Estas decisiones sirven para una prueba local reversible, no fijan proveedor ni protocolo de producción. No son una decisión de infraestructura de Sites. La privacidad del hosting no sustituye el control de pertenencia de los asientos.

## Probar el Ghost directo en la misma máquina

```sh
CARRERA_GHOST_TEST_ROOM=1 npm run prototype
```

Abre `http://127.0.0.1:3000/` y pulsa **Entrar a Carrera**. Crea la primera Sala del proceso y abre su invitación en otro navegador o contexto aislado de la misma máquina. Cada asiento inicia con **HTTPS**. Para la comparación, corre primero con la casilla sin marcar. Reinicia el proceso, crea otra primera Sala y repite con **Acepto WebRTC directo para las poses del Ghost** marcado en ambos asientos. Espera a ver **WebRTC directo** en ambos para confirmar que cada Ghost dibujó una pose de ese canal. Si se corta el canal, los dos asientos deben recuperar las poses con **HTTPS de respaldo** y conservar su Cronómetro. Desmarcar la casilla permite comprobar la retirada del consentimiento.

El buzón local en memoria acepta una oferta del anfitrión y una respuesta del invitado con candidatos incluidos. El JSON de cada descripción admite hasta 8 KiB y el SDP hasta 6 KiB. La negociación vence a los 8 s y cada descripción pendiente a los 4 s. El buzón borra la descripción al confirmarla y descarta mensajes pendientes al cerrar, retirar consentimiento o vencer. El canal solo usa candidatos anfitrión y los eventos de confirmación y expiración no renuevan el latido de Sala.

Esta ejecución usa HTTP de mismo origen en loopback. Para ensayar entre dos redes hacen falta un origen HTTPS compartido autorizado y un mecanismo de señalización efímero con retención verificada. D1 conserva copias y la memoria del Worker no comparte el buzón entre instancias. El [guion de aceptación](../../.scratch/carrera-ghost-rtc/spec.md#entorno-y-aceptación) describe qué registrar en la partida de Isaac y Coco.

## Contrato del corte

Rutas relativas al prefijo configurado, sin CORS:

| Operación | Entrada | Resultado |
| --- | --- | --- |
| `POST api/carrera/rooms` | JSON con `name` | Crea anfitrión; devuelve invitación, credenciales de conexión y recuperación, y Sala. |
| `POST api/carrera/invitations/<invitación>/join` | JSON con `name` | Asigna el único asiento de invitado y devuelve las credenciales del invitado y la Sala. |
| `GET api/carrera/room` | Credencial de conexión | Devuelve nombres, roles, preparación y conexión. Renueva la disponibilidad mientras el asiento pueda contactar. |
| `POST api/carrera/room/loaded`, `ready?revision=N`, `unavailable` | Credencial de conexión | Acredita carga, registra Listo para la revisión vigente o notifica la salida. |
| `POST api/carrera/room/finish` | Credencial de conexión y JSON con `markMs` | Registra la primera Marca admisible del asiento. |
| `GET api/carrera/room/result` | Credencial de conexión | Consulta el Resultado en curso o definitivo sin renovar la disponibilidad. |
| `POST api/carrera/invitations/<invitación>/resume` | Credencial de recuperación | Reclama el asiento previo al arranque y reemplaza la conexión anterior. |

Una invitación desconocida da `404`, la Sala llena `409`, un no miembro `401` y un nombre o rol enviado por el cliente no válido `400`. Las rutas de esta tabla admiten hasta 2048 bytes de JSON. El servidor rechaza formatos distintos y orígenes ajenos, y no cachea las respuestas. Los asientos pueden acreditar carga, marcar Listo y retirar disponibilidad. Una Sala ya iniciada o cerrada responde con `410` al intentar entrar o recuperar. La Sala toma una sola decisión de arranque.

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

## Desconexión y límites locales

- Antes de salir a jugar, una salida explícita (`unavailable`) o 1,5 s sin contacto inicia la reserva de 60 segundos. La salida o recuperación invalida la cuenta en curso y ambos deben marcar Listo de nuevo. Si expira la reserva del invitado se libera su asiento. Si expira la del anfitrión se cierra la Sala.
- Durante la Carrera, el navegador vuelve a consultar 250 ms después de cada respuesta o fallo. Muestra «Señal intermitente» a partir de 2 s sin una respuesta válida o cuando la Sala indica 2 s sin contacto del rival que sigue corriendo. Ese aviso no depende de recibir una nueva respuesta ni detiene el Nivel o el Cronómetro.
- La Sala cierra un intento al recibir `unavailable` o al cumplirse 15 s desde el último contacto aceptado. Aplica los vencimientos antes de tramitar la petición. Solo la misma página conserva su conexión activa y puede renovarla antes de ese corte. Si la pestaña aún está abierta, puede consultar el Resultado por separado después del vencimiento.
- La Sala confirma la primera Marca que recibe antes de ambos límites. Las Marcas guardadas sobreviven a las salidas y a los duplicados. El intento sin Marca queda «No terminó». Si las respuestas siguen sin llegar al cumplirse los 10 minutos desde la salida, el navegador detiene el intento y consulta el Resultado hasta recibir la confirmación de Sala.
- Recuperar un asiento antes de arrancar exige conservar el almacenamiento del mismo perfil y origen. Bloquear o borrar localStorage elimina esa capacidad. Un segundo tab del mismo perfil que reclame la misma invitación antes de la salida toma el asiento y reemplaza la conexión anterior.
- El proceso conserva las salas en memoria y pierde el estado al reiniciar. No se comprobó el escenario alojado con dos visitantes sin sesión. Consulta los [requisitos de backend y guion de aceptación](carrera-sites-acceptance.md).

## Medición local del arranque

`npm run test:race:browser` ejecuta tres intentos por ruta por defecto. `CARRERA_TRIALS` permite cambiar esa cantidad. La prueba usa dos contextos Chromium independientes, detiene la carga del mapa para comprobar el botón Listo y registra el primer paso de simulación real de PrinceJS tras arrancar. Comprueba que mover al anfitrión no mueve al invitado.

El test alinea el reloj monotónico de cada página con el de Node acotando la lectura de `performance.now()` del navegador entre dos lecturas del proceso. Usa el menor intervalo de ocho muestras por página. Informa el desfase observado y la suma de semianchos como incertidumbre de calibración. Exige que el desfase más esa incertidumbre sea como máximo 500 ms. La medición no usa la llegada de la respuesta HTTP como sustituto del arranque ni mide pantallas o redes remotas.

Antes de arrancar, cada cliente consulta al servidor cada 100 ms. El servidor usa su reloj monotónico para fijar la fecha límite tres segundos después del segundo Listo. Un cliente solo arranca al recibir el estado `started`. Un retiro explícito o una expiración de disponibilidad anterior a esa fecha reinicia ambos Listo. El prototipo detecta silencio previo al arranque tras 1,5 s, por lo que una pérdida de red inmediatamente antes de la fecha puede no ser detectable a tiempo.
