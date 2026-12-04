# Carrera: Sala privada y arranque del nivel 1

**Status: draft**

Borrador para revisión en el chat principal. Sintetiza las decisiones de producto que Isaac aprobó en tres rondas; no autoriza implementar, instalar herramientas, crear tickets, publicar ramas, abrir PR ni desplegar. Las superficies de prueba que se proponen aquí también quedan visibles para esa revisión. El estado de borrador prevalece sobre el estado de preparación que sugiere la plantilla general de `to-spec`.

Base examinada: `chore/matt-pocock-skills`, commit `597e2a95aded8f184ad17e23709585eb9dbf8534`. Se usa el vocabulario del [glosario](../../GLOSSARY.md) y las convenciones del [tracker local](../../docs/agents/issue-tracker.md).

## Problem Statement

Dos personas ya autorizadas para acceder al sitio privado quieren encontrarse por invitación y empezar juntas el nivel 1 de PrinceJS. Actualmente cada una abre y arranca el juego individual de forma independiente: no hay Sala, presencia compartida, estado Listo ni un arranque común.

El primer corte debe comprobar ese encuentro y ese arranque antes de añadir el Ghost o las reglas de una carrera completa. El acceso al juego individual debe conservarse.

## Solution

Desde la portada se podrá entrar al flujo Carrera y crear una Sala privada para exactamente dos participantes: anfitrión e invitado. Se compartirá un enlace de invitación de forma privada; cada participante tendrá un nombre visible. El juego no añadirá otra cuenta o registro, y la Sala no admitirá un tercer jugador.

Cada participante cargará el nivel 1 y podrá pulsar **Listo** solo cuando su carga haya terminado. Al estar los dos listos, comenzará automáticamente una cuenta regresiva común de **3 segundos**, sin otra acción del anfitrión. Al terminar, ambos empezarán el nivel 1 con las mismas condiciones, en mundos independientes. Carrera omitirá **Press to Start** y no exigirá una pulsación intermedia para llegar al arranque acordado. El flujo individual conservará su comportamiento.

Antes del arranque, una recarga o desconexión cancelará la cuenta regresiva, si la había, y quitará Listo a ambos. El asiento de quien salió se conservará durante **60 segundos**, recuperable en ese navegador. Si el invitado no regresa dentro de la ventana, se liberará su asiento; si quien no regresa es el anfitrión, se cerrará la Sala. Volver a estar conectado no vuelve a marcar Listo automáticamente.

Después del arranque, el participante que siga conectado podrá continuar y verá **«Rival desconectado»** si pierde a su rival. No habrá recuperación de una partida en marcha. Cada Sala permitirá un solo arranque: ese enlace no servirá para correr otra vez y una nueva carrera requerirá una Sala nueva.

La prueba futura se hará con dos usuarios ya autorizados en ChatGPT Sites privado, conservando la audiencia. La diferencia observable entre sus arranques deberá ser **≤500 ms**. Este borrador no afirma que esa prueba ya se haya ejecutado.

## User Stories

1. Como visitante autorizado, quiero entrar al flujo Carrera desde la portada para encontrar el modo sin perder el acceso al juego individual.
2. Como jugador individual, quiero conservar la entrada y el arranque actuales para seguir jugando por mi cuenta.
3. Como anfitrión, quiero crear una Sala privada para invitar a una persona concreta.
4. Como anfitrión, quiero obtener un enlace que pueda compartir en privado para que mi invitado llegue a mi Sala.
5. Como invitado autorizado en el sitio, quiero entrar por ese enlace para encontrarme con el anfitrión.
6. Como participante, quiero tener un nombre visible para distinguir a las dos personas de la Sala.
7. Como participante, quiero usar el flujo sin registrar otra cuenta dentro del juego para no añadir un alta al encuentro.
8. Como participante, quiero que la Sala mantenga un máximo de dos jugadores para que un tercero no ocupe una plaza adicional.
9. Como usuario del sitio privado, quiero que la prueba conserve su audiencia para que crear una Sala no cambie quién puede acceder al sitio.
10. Como participante, quiero que Listo esté deshabilitado mientras carga el nivel 1 para no anunciar preparación antes de poder jugar.
11. Como participante, quiero pulsar Listo después de cargar para expresar que estoy preparado para el arranque.
12. Como participante, quiero que la cuenta común espere a los dos listos para no empezar solo.
13. Como anfitrión, quiero que los dos listos activen automáticamente la cuenta de 3 segundos para no tener que pulsar otro botón de inicio.
14. Como participante, quiero que Carrera llegue al juego sin otro Press to Start para que la cuenta común determine el arranque.
15. Como participante, quiero empezar el nivel 1 en las mismas condiciones que mi rival para compartir un punto de partida equivalente.
16. Como participante, quiero controlar mi propio mundo para que las acciones del rival no activen mis puertas, trampas o enemigos.
17. Como participante, quiero que la prueba confirme una diferencia de arranque de como máximo 500 ms para comprobar que empezamos juntos.
18. Como participante que recarga antes del arranque, quiero conservar mi asiento durante 60 segundos en ese navegador para poder volver a la Sala.
19. Como participante que pierde conexión antes del arranque, quiero disponer de la misma ventana de recuperación para no perder inmediatamente mi plaza.
20. Como participante que sigue en la Sala, quiero que una pérdida previa al arranque cancele la cuenta y quite Listo a ambos para no iniciar con un rival ausente.
21. Como participante que vuelve dentro de la ventana, quiero volver a cargar y confirmar Listo para que una preparación anterior no provoque un arranque inesperado.
22. Como anfitrión, quiero que el asiento del invitado se libere tras 60 segundos sin regreso para que la Sala no conserve indefinidamente esa reserva.
23. Como invitado, quiero que la Sala se cierre si el anfitrión no vuelve en 60 segundos para no esperar en una Sala sin anfitrión.
24. Como participante ya jugando, quiero poder continuar si el rival se desconecta para que su desconexión no termine mi sesión local.
25. Como participante ya jugando, quiero ver Rival desconectado para conocer la ausencia del otro sin un resultado competitivo inventado.
26. Como participante que recarga o se desconecta después del arranque, quiero que el flujo deje claro que no recupera esa partida en marcha para no confundir un regreso con una reanudación.
27. Como participante, quiero que la Sala permita un único arranque para que volver a abrir su enlace no inicie otra carrera.
28. Como participante que quiere correr de nuevo, quiero crear una Sala nueva para comenzar un encuentro nuevo.

## Implementation Decisions

Estas son decisiones funcionales acordadas y restricciones de integración, no una selección de infraestructura o protocolo.

### Acceso y pertenencia

- Una Sala es el encuentro privado de anfitrión e invitado; no es una habitación del palacio.
- Hay dos plazas como máximo y un nombre visible por participante. No se incorpora un tercer jugador ni una cuenta adicional dentro del juego.
- La entrada a Carrera parte de la portada y mantiene disponible el juego individual. La ruta concreta y el diseño de controles quedan por determinar.
- La invitación se comparte de forma privada. No se crea un directorio público de Salas.
- ChatGPT Sites sigue privado y conserva su audiencia. La prueba usa dos usuarios que ya estén autorizados; este trabajo no concede accesos.
- La privacidad del hosting y la pertenencia a una Sala son controles distintos. Poder abrir el sitio o escribir un nombre no demuestra por sí solo la titularidad de un asiento. El mecanismo de invitación y recuperación debe resolver esa pertenencia sin añadir registro; su diseño técnico sigue abierto.

### Preparación y arranque

- Listo solo se habilita cuando el nivel 1 esté cargado para ese participante. Una descarga incompleta o fallida no puede considerarse preparación terminada.
- Solo los dos participantes conectados y listos activan la cuenta regresiva común de 3 segundos. No hay una confirmación posterior del anfitrión.
- Durante la carga y la cuenta no debe empezar anticipadamente el nivel jugable de un participante.
- La llegada a Carrera no depende de pasar manualmente por Press to Start ni por otra pantalla que exija una nueva pulsación tras Listo. Este comportamiento no altera el flujo individual.
- Ambos arrancan el nivel 1 con condiciones de juego equivalentes y mundos independientes. No se implementa sincronización de puertas, trampas, enemigos ni acciones.
- La prueba de aceptación deberá observar una diferencia de arranque ≤500 ms entre los dos navegadores. Se debe definir una medición reproducible antes de declarar cumplido el umbral; no basta con enviar dos órdenes de inicio.
- Una Sala admite como máximo un arranque efectivo. Reconexiones, mensajes repetidos o volver a abrir la invitación no pueden generar otro.

### Interrupciones y ciclo de vida

| Situación | Comportamiento acordado |
| --- | --- |
| Recarga o desconexión de cualquiera antes del arranque | Cancelar cualquier cuenta en curso y quitar Listo a ambos; reservar el asiento de quien salió durante 60 segundos para ese navegador. |
| Regreso dentro de esos 60 segundos, antes del arranque | Recuperar el asiento en ese navegador; completar la carga y volver a marcar Listo. El otro participante también debe volver a marcarlo. |
| El invitado no regresa dentro de 60 segundos, antes del arranque | Liberar su asiento. La reserva anterior ya no garantiza recuperarlo. |
| El anfitrión no regresa dentro de 60 segundos, antes del arranque | Cerrar la Sala; no transferir automáticamente la condición de anfitrión. |
| Desconexión o recarga después del arranque | No recuperar la partida en marcha. El otro puede continuar y ve Rival desconectado. La reserva de 60 segundos es solo previa al arranque. |
| Intento de correr otra vez con la Sala ya arrancada | No generar otro arranque; para otra carrera se crea una Sala nueva. |

La coordinación deberá distinguir una cuenta cancelada de una vigente y una Sala que ya arrancó de una que todavía espera. Quedan abiertos el mecanismo de estado compartido, la detección de desconexión y la forma de resolver eventos simultáneos; las decisiones técnicas deberán respetar los comportamientos anteriores.

## Testing Decisions

**Estado: plan de verificación propuesto para revisión; ninguna prueba de esta funcionalidad se ha ejecutado ni se informa como aprobada.**

### Superficies propuestas

Se propone observar el flujo completo por la interfaz pública del sitio: portada, Sala, estados de carga/Listo/cuenta y arranque del juego en dos navegadores. Es la superficie principal de aceptación; evita hacer depender los criterios de objetos privados del motor o de un proveedor concreto.

Para el límite de 500 ms se necesitará evidencia adicional de los dos arranques observables. Debe fijarse qué evento significa «el nivel ya empezó y admite jugar», cómo se comparan los instantes y con qué incertidumbre, distinguiéndolos de la carga de recursos, del final visual de la cuenta o de la emisión de un mensaje de inicio. La instrumentación es evidencia de la prueba, no un cronómetro competitivo para el jugador.

El paso de 60 segundos y las interrupciones se verificarán a través de sus efectos en la Sala. La estrategia de pruebas podrá necesitar control del tiempo o de la conexión, pero no se selecciona todavía runner, transporte ni implementación de esa capacidad. Si una prueba no puede reproducirse con las herramientas disponibles, se registrará esa limitación sin sustituirla por un resultado supuesto.

### Criterios de aceptación

- [ ] La portada permite entrar a Carrera y el juego individual conserva su entrada y comportamiento de inicio.
- [ ] Dos usuarios ya autorizados en el sitio privado pueden compartir una Sala por invitación, con nombres visibles y sin otra cuenta dentro del juego; la audiencia del sitio no cambia.
- [ ] Un tercer participante no consigue otra plaza en una Sala con sus dos asientos ocupados o reservados.
- [ ] Mientras el nivel 1 no esté cargado para un participante, su Listo no está habilitado. Una carga fallida no inicia la cuenta.
- [ ] Un solo Listo no inicia la cuenta. Con ambos listos comienza automáticamente una cuenta común de 3 segundos sin nueva acción del anfitrión.
- [ ] Carrera no exige otro Press to Start o pulsación intermedia y no deja jugar antes del arranque común.
- [ ] Ambos empiezan el nivel 1 con condiciones equivalentes y mundos independientes; el informe de la prueba registra una diferencia observable ≤500 ms con el método y su incertidumbre documentados.
- [ ] La prueba anterior se realiza en dos navegadores con dos usuarios autorizados, sobre el mismo SHA y la ruta real; registra navegador, versión y entorno, sin suponer que dos pestañas con una sola identidad equivalen a dos usuarios.
- [ ] Una recarga y una desconexión antes del arranque, probadas para anfitrión e invitado, quitan Listo a ambos y cancelan la cuenta si estaba en curso. Una cuenta cancelada no termina arrancando después.
- [ ] Un regreso dentro de 60 segundos en ese navegador conserva el asiento y obliga a volver a cargar si corresponde y a marcar Listo a ambos.
- [ ] La ausencia del invitado durante toda la ventana libera su plaza; la ausencia del anfitrión durante toda la ventana cierra la Sala. Se documenta el evento de referencia para medir la ventana y se prueban sus límites.
- [ ] Una desconexión después del arranque deja continuar al otro participante y muestra Rival desconectado; ni la recarga ni la reconexión recuperan la partida en marcha.
- [ ] Ninguna secuencia de regreso, repetición de Listo o reapertura de la invitación causa un segundo arranque en la misma Sala.
- [ ] Las rutas, recursos e identidad de Sala sobreviven a la transición al juego sin depender de parámetros que el motor descarte.

### Evidencia y límites

El repositorio no tiene un comando de tests ni typecheck configurado. El antecedente disponible es la revisión del arranque individual y el plan de aceptación manual del sitio, no pruebas automatizadas de Salas. Añadir herramientas o infraestructura no forma parte de redactar esta especificación.

La prueba futura deberá registrar el SHA de código, la versión del sitio privado y sus comprobaciones según la guía de integración. Este borrador no despliega ni prueba esa versión y no promete sincronización ≤500 ms bajo cualquier red o equipo: ese es el umbral que deberá demostrarse en la prueba acordada de dos navegadores.

## Out of Scope

- Ghost y representación de la posición o animación del rival.
- Resultados, ganador, empates, marcador y cronómetro competitivo por nivel.
- Videollamada, cámara, micrófono y permisos de esos dispositivos.
- Cooperativo y estado compartido del mundo jugable.
- Coordinación de campaña, avance conjunto o reglas competitivas para muerte, reinicio y final del nivel.
- Recuperación de una partida después de arrancar, revancha en la misma Sala o recuperación de asiento en otro navegador/dispositivo.
- Tercer jugador, cuentas adicionales dentro del juego, matchmaking y listado público de Salas.
- Cambios del gameplay individual, del roadmap, de audiencia o permisos de ChatGPT Sites, o del hosting existente.
- Elección o contratación de servicios, implementación de red, instalación de herramientas, tickets de implementación, PR, push y despliegue dentro de este trabajo de especificación.

El motor tiene un reloj de campaña existente. Este corte no lo convierte en un cronómetro competitivo ni introduce reglas nuevas de tiempo, muerte o victoria.

## Further Notes

### Implicaciones comprobadas en el repositorio

Estas referencias describen la base examinada y explican los riesgos de integración; no fijan la ubicación futura del código.

- **Sitio estático y ausencia de estado de Sala:** el [manifiesto del proyecto](../../package.json) sirve el sitio mediante `http-server`; no existe implementación propia de Sala, presencia o red entre jugadores. La persistencia del [plan](../../index.html#validation) solo guarda marcas manuales locales. Se necesitará coordinar estado entre dos clientes, pero no se ha elegido cómo.
- **Arranque local del motor:** la [entrada del juego](../../jugar.html) registra Boot, Preloader, Title y Game. El [preloader](../../src/Preloader.js) muestra Press to Start y espera una entrada local; [Title](../../src/Title.js) también puede intervenir antes de Game. La adaptación para Carrera deberá alcanzar el arranque automático manteniendo el juego individual.
- **Mapa cargado más tarde:** [Game](../../src/Game.js) carga el mapa del nivel en su propia fase de carga y después construye el mundo. Por tanto, completar solamente la carga general del preloader no demuestra que el nivel 1 esté preparado. Habrá que separar estar preparado de empezar a simular y aceptar controles.
- **Condiciones y reloj locales:** [Boot](../../src/Boot.js) inicia nivel 1, salud máxima 3, 60 minutos y fuerza 100; la URL puede modificar condiciones y cada instancia de Game inicia su reloj con una fecha local. Esos son valores actuales del motor, no nuevas reglas competitivas acordadas. El flujo Carrera deberá garantizar la equivalencia acordada sin confundir el reloj local con coordinación de arranque.
- **Reescritura de query:** [Utils](../../src/Utils.js) lee parámetros de juego y reescribe la query con ese conjunto de claves. No conserva automáticamente futuros parámetros de Sala o invitación. La transición no puede perder su identidad por esa reescritura; todavía no se ha decidido dónde ni cómo representarla.
- **Sala y habitación:** el [glosario](../../GLOSSARY.md) distingue la Sala privada de la habitación del palacio. Los identificadores `room` del [constructor de nivel](../../src/LevelBuilder.js) corresponden al mapa; no son pertenencia multijugador. El shadow existente en Game es un personaje del nivel, no un Ghost de red.
- **Roadmap conservado:** el [milestone 01](../../index.html#roadmap) sigue incluyendo el Ghost y una carrera de prueba completa como trabajo por construir. Este documento delimita un primer corte de Sala y arranque; no da por terminado ese milestone ni cambia el orden Carrera antes de Cooperativo.

### Implementación todavía abierta

- Infraestructura y protocolo para el estado compartido de Sala, presencia, reservas y arranque único; compatibilidad con el sitio privado actual. No hay proveedor elegido ni autorización para provisionar o publicar servicios.
- Mecanismo de invitación, pertenencia de los dos asientos y recuperación en el mismo navegador. La privacidad del hosting no sustituye la validación de pertenencia a la Sala, y un nombre visible no es autenticación.
- Detección de pérdida de conexión, evento y reloj que delimitan los 60 segundos, y tratamiento de eventos que coinciden con el instante de arranque. La definición deberá preservar las reglas prearranque y posarranque acordadas.
- Forma de precargar el nivel y mantenerlo sin jugar, integración de Listo/cuenta con el motor y conservación de la identidad de Sala a través de la navegación.
- Valores concretos y control de condiciones equivalentes para los dos clientes, sin permitir que ajustes independientes de URL rompan esa equivalencia.
- Definición reproducible del arranque observable y del método de comparación ≤500 ms, incluida su incertidumbre, además de la combinación de navegadores que se usará en la prueba.
- Mensajes y presentación para cargas fallidas, Sala llena/cerrada o enlace ya usado, sin ampliar los estados funcionales acordados ni permitir otro arranque.

### Pendientes para la revisión con Isaac

No se detecta una pregunta de producto que impida redactar este borrador con las decisiones recibidas. Quedan por revisar la fidelidad del texto y las superficies de prueba propuestas. Las cuestiones técnicas anteriores deberán resolverse y documentarse antes de implementar o declarar aceptación; no se han rellenado con decisiones supuestas.

No se crearon tickets de implementación ni ADR de infraestructura. La condición actual del archivo es borrador local para revisión, sin resultados de pruebas de la funcionalidad.
