# Ghost del rival en Carrera · nivel 1

**Status:** ready-for-agent

**Aprobación:** Isaac aprobó las nueve decisiones de producto recogidas aquí.

**Base:** `f8bd035cc4e40bd48b45218c304c3c137e3a610b` de `feature/carrera-cronometro-resultados`.

## Problema

Dos personas pueden correr el mismo nivel y comparar sus Marcas, pero durante la partida cada una ve solo a su propio Príncipe. Un silencio breve también puede hacer que la Sala dé por terminado el intento del rival. Eso dificulta distinguir entre correr en otra Habitación, perder señal y abandonar la Carrera.

En una prueba en producción, ambos pulsaron Listo y corrieron. El anfitrión vio un reintento real tras tres segundos con el Cronómetro en marcha y también vio «Rival desconectado». La base aplica 1.500 ms de disponibilidad antes y después de la salida. Ese corte ayuda a investigar el aviso. La prueba no confirmó la causa ni que alguien hubiese salido de la página.

## Solución

Mostrar en el nivel 1 a un Ghost semitransparente y distinguible que reproduzca fielmente al rival cuando coincidan en la misma Habitación. Mantener independientes ambos mundos. Mostrar el nombre y la Habitación del rival cuando esté en otra y su ubicación sea fiable. Comunicar el reintento, la señal intermitente y los desenlaces sin detener el juego ni el Cronómetro de quien sigue corriendo.

La [hoja de ruta](../../index.html#race) describe el modo completo. Este corte conserva el alcance y las reglas de [Cronómetro y Resultado](../carrera-cronometro-resultados/spec.md), con la tolerancia al silencio durante la Carrera descrita aquí.

## Historias de usuario

1. Como visitante, quiero abrir el sitio sin iniciar sesión y jugar con otra persona mediante un enlace privado de Sala, para entrar con mi apodo.
2. Como participante, quiero distinguir al Ghost de mi Príncipe y reconocer los pasos, carreras, giros, saltos, caídas y demás movimientos habituales del rival, para sentir que corro con esa persona.
3. Como participante, quiero que mi Príncipe, mi cámara y los elementos de mi mundo respondan a mi propia partida, para que el Ghost sea solo una presencia visual.
4. Como participante cuyo rival está en otra Habitación, quiero saber su nombre y dónde está cuando haya señal fiable, para ubicarlo sin inferir posiciones en la carrera.
5. Como participante que cambia de Habitación o vuelve a coincidir con el rival, quiero verlo en su posición vigente, para evitar que recorra ante mí un trayecto que ocurrió fuera de mi vista.
6. Como participante cuyo rival muere, quiero ver «[Nombre] reintentando» y volver a verlo desde su aparición real, para entender la ausencia durante los tres segundos de espera.
7. Como participante que deja de recibir información fiable, quiero ver «Señal intermitente» y seguir jugando, para que un problema breve de red no termine el intento.
8. Como participante que recupera señal a tiempo, quiero seguir automáticamente en la misma pestaña y con mi estado actual, para continuar sin repetir la salida ni retroceder en el juego.
9. Como participante cuyo rival abandona o agota el plazo, quiero saber si quedó «No terminó» o tenía una Marca, para entender el desenlace.
10. Como participante cuyo rival ya llegó, quiero ver su Marca mientras corro, para poder llegar a mi propia Meta.
11. Como participante, quiero que ambos veamos las mismas Marcas y el mismo Resultado, para poder comparar una vez cerrados los dos intentos.
12. Como jugador individual, quiero conservar mi entrada, controles, reinicios y avance habitual, para seguir jugando PrinceJS fuera de Carrera.

## Decisiones de funcionamiento

### Presencia y movimiento

- Cada navegador ejecuta su propio Príncipe. La réplica del rival es de solo presentación. No recibe controles ni participa en colisiones, combate, enemigos, puertas, interruptores, trampas, objetos, eventos, Meta o cámara.
- En la misma **Habitación** lógica de los dos Príncipes, mostrar al Ghost en la posición correspondiente al mundo que observa el jugador. La cámara sigue al Príncipe local. Con ubicación fiable en otra Habitación, ocultar el Ghost y mostrar «[Nombre] · Habitación X», sin clasificar jugadores ni convertir X en distancia, porcentaje o ventaja.
- La referencia es lo que realmente hizo el Príncipe del rival. Representar posición, orientación y pose o fase de animación suficiente para reproducir el movimiento visible, incluidos reposo, pasos, carrera, giros, saltos, caídas y aterrizajes. Una sucesión de posiciones con una animación genérica no cumple el criterio. PrinceJS ya distingue la Habitación lógica de la cámara y calcula posición dibujada y fotograma tras actualizar al Príncipe. Esa observación puede alimentar la réplica sin ejecutar la lógica de otro personaje.
- Suavizar únicamente entre muestras válidas que describan movimiento continuo en la misma Habitación y vida. Un cambio de Habitación, muerte, reinicio o recuperación tras un hueco corta la continuidad. No extrapolar un salto ni dibujar un deslizamiento por paredes o entre extremos de una transición. En caso de duda sobre la continuidad, mostrar la pose válida más reciente cuando corresponda.
- Al cambiar de Habitación cualquiera de los dos, reevaluar de inmediato contra la última muestra válida aún fresca. Si el rival vuelve a quedar visible, usar su estado vigente sin reproducir su ruta fuera de vista. Descartar muestras repetidas, atrasadas, de una vida anterior o de otra Carrera. Una respuesta recién recibida puede contener una muestra vieja y no rejuvenece su antigüedad.
- La muerte observada inicia el reintento local ya existente de tres segundos. Ocultar al Ghost y mostrar «[Nombre] reintentando» mientras sea el último estado fiable de ese rival. El cero de la cuenta no basta para volver a dibujarlo. La réplica reaparece, si corresponde, con el primer estado fiable del Príncipe vivo tras el reinicio. Una muestra de la vida anterior no puede revivirlo.

### Señal, sesión y desenlace

| Estado conocido del rival | Qué ve quien sigue corriendo |
| --- | --- |
| Marca confirmada por la Sala | La Marca del rival con una décima y el Ghost oculto. |
| Salida confirmada o plazo agotado sin Marca | «No terminó» y el Ghost oculto. Reservar «Rival desconectado» para una desconexión definitiva conocida, no para silencio provisional ni para el límite general de Carrera. |
| Estado visual sin frescura suficiente | «Señal intermitente», sin Ghost ni Habitación anterior. El desenlace sigue pendiente. |
| Reintento con señal fiable | «[Nombre] reintentando», sin Ghost. |
| Rival activo con señal fiable | Ghost en la misma Habitación, o nombre y Habitación si corre en otra. |

- La frescura visual se evalúa aunque no llegue una respuesta nueva y se mide por la edad de la última observación válida del rival. Antes de la primera observación válida se desconoce su ubicación. Una respuesta que repite el mismo estado no restablece la frescura. Separar esta ventana visual del contacto de la sesión. Una sesión puede seguir activa aunque falten muestras para dibujar al Ghost. Como criterio de diseño, documentar y medir una ventana visual menor de 15 s junto con la cadencia elegida. El aviso debe responder a un hueco real y un fallo aislado de petición nunca convierte el intento en «No terminó».
- Durante la Carrera, contar los **15 segundos desde el último contacto válido de esa conexión activa aceptado por la autoridad de Sala**, con el reloj de la Sala. La consulta de solo lectura del Resultado no renueva ese contacto. La misma página puede volver a contactar antes del vencimiento y seguir automáticamente, sin pausa, reanudación manual, repetición ni rebobinado. Recuperar la representación exige además una muestra nueva y válida. La carrera local y el Cronómetro siguen durante la interrupción.
- El plazo vence al cumplirse 15.000 ms desde ese contacto. Una petición aceptada antes del corte puede renovar disponibilidad. En el corte o después se aplica primero el vencimiento y el asiento sin Marca queda «No terminó». Varias peticiones perdidas, abortadas o con respuesta extraviada no equivalen a una salida. Si la autoridad ya aceptó la petición de contacto, cuenta su aceptación aunque la respuesta nunca llegue. No usar el reloj ni la hora declarada por un navegador para decidir la expiración. Conservar la regla de disponibilidad previa a la salida y resolver la cuenta de Listo con la política existente.
- Una salida explícita recibida por la Sala cierra el intento inmediatamente si no tiene Marca. Cerrar, recargar o salir de la página después del arranque pierde la sesión de juego: mantener su credencial activa ligada a esa página y no reclamar la Carrera desde un enlace, almacenamiento de recuperación, nueva pestaña ni página restaurada. El aviso enviado al salir de la página puede perderse. En ese caso el rival puede ver «Señal intermitente» hasta que venza el plazo. La Sala conoce el silencio, pero no puede determinar si fue un cierre o una caída de red.
- Una Meta local real detiene el Cronómetro de ese participante y permite reintentar el envío de la misma Marca durante una interrupción, siempre que la Sala todavía pueda aceptarla. Solo se muestra al rival la Marca ya confirmada. Conservar la primera Marca válida por asiento frente a duplicados, peticiones en carrera, salida y pérdida de señal. Enviar una Marca local no garantiza que haya sido registrada si nunca llega a tiempo. Mantener la consulta del Resultado para una página aún abierta cuyo intento ya terminó sin reactivar ese asiento.
- Los diez minutos se cuentan desde la salida común. La recuperación de señal nunca los prorroga. Una Meta debe ser aceptada antes de ese corte, aunque el Cronómetro local marque menos de diez minutos. La Sala conserva el Resultado compartido. A la décima más cercana, una mitad exacta redondea hacia arriba (42,350 s → 42,4 s). Con dos Marcas iguales a la décima hay empate y con dos distintas gana la menor. Con una sola Marca gana quien llegó a Meta, una vez cerrado el otro intento. Sin Marcas queda «Sin ganador». No conceder victoria por el mero abandono o silencio del rival.

## Pruebas y aceptación

- Usar el flujo público de Carrera como superficie principal de pruebas de navegador (`npm run test:race:browser` y `npm run test:rooms:browser`). Usar el motor de nivel 1 y dos contextos Chromium con almacenamiento independiente. Los preparativos existentes para muerte y salida real pueden acortar el recorrido sin sustituir las acciones y animaciones que se comprueban. Verificar lo que se dibuja y comunica, además del estado enviado. Cubrir la navegación bajo raíz y prefijo, la carga y Listo, el aislamiento de Sala y Jugar individual, incluyendo su reinicio y avance al nivel 2.
- Usar el contrato HTTP real del prototipo con reloj controlado (`npm test`) para probar ambos lados del límite: 14.999 ms, 15.000 ms y después. Incluir uno y varios contactos perdidos, una respuesta perdida tras aceptar el contacto, muestras viejas o fuera de orden, y la consulta sin renovación. Probar aviso explícito recibido, recarga/cierre con y sin aviso y rechazo de recuperación de una Carrera iniciada. Una respuesta tardía no puede reabrir un desenlace. Cubrir Meta pendiente durante el silencio, duplicados y cruce con los límites de sesión y de la Carrera (599.999 ms frente a 600.000 ms). Verificar Marca conservada tras salir, empate, diferencia a la décima, único finalista y ausencia de ganador.
- Reutilizar las comprobaciones existentes de Worker con D1 local (`npm run test:sites:worker`) y navegador contra ese backend (`npm run test:sites:browser`). Comprobar que dos instancias ven el mismo estado vigente y el mismo Resultado con operaciones concurrentes, sin revivir estados terminales o sustituir Marcas. Los contextos automatizados aportan evidencia local. La aceptación en la versión alojada requiere dos navegadores independientes.
- Para la aceptación en vivo, anotar SHA, versión servida, ruta, navegadores y condiciones de red. Dos visitantes sin login abren el sitio en navegadores independientes, se invitan por enlace privado, ambos pulsan Listo y empiezan. A se queda quieto mientras B camina, corre, gira a ambos lados, salta, cae y aterriza en la misma Habitación. Comparar la orientación, altura, poses y transiciones de B con lo que ve A. Comprobar que B puede cruzar la posición de A y activar elementos en su mundo sin mover a A ni alterar su cámara, sus puertas o trampas.
- B sale de la Habitación y vuelve. A comprueba el indicador «Habitación X», la desaparición inmediata cuando se conoce el cambio y la reaparición en el estado vigente, sin atravesar paredes ni ver un trayecto atrasado. B muere: el Ghost da paso a «[Nombre] reintentando», el Cronómetro no se detiene y se observa la aparición real tres segundos después de la muerte, sin arrastrar el estado de la vida anterior. Invertir los papeles, incluido un cambio de Habitación del observador, para verificar ambos asientos.
- Interrumpir el contacto de B sin cerrar la pestaña, por encima de los 1.500 ms de la base y de la ventana visual, y por debajo de 15 s desde su último contacto aceptado. A comprueba «Señal intermitente» sin Ghost ni Habitación vieja. Ambos comprueban que el juego y el Cronómetro avanzan y que el Ghost recuperado refleja el estado actual. En ensayos separados, agotar el plazo y salir, recargar o cerrar una pestaña. Comprobar los desenlaces y que la misma Carrera no vuelve a ser jugable desde la página que se abrió de nuevo. La variante con aviso perdido se comprueba de forma controlada en local.
- Hacer que una persona termine mientras la otra sigue corriendo. Comprobar que el Ghost se oculta al confirmarse la Marca, que la Marca queda visible y que, al cerrar ambos intentos, ambos ven el mismo Resultado con las mismas décimas. Registrar lo observado y cualquier limitación con la versión comprobada. La prueba de producción descrita arriba no valida el Ghost. La aceptación alojada de este corte está pendiente. [Guía de aceptación alojada de Sala](../../docs/agents/carrera-sites-acceptance.md).

## Fuera de alcance

Ghost en Jugar individual, campaña u otros niveles, Cooperativo, vídeo, voz, stickers, rankings, cambios de puntuación ajenos a los desenlaces descritos, cambios de audiencia, cuentas y despliegue. El enlace de Sala sigue dando acceso al encuentro privado por invitación y el sitio sigue siendo público sin login.

## Notas para la implementación

- La cadencia, la ventana concreta de frescura visual, la codificación de la pose, el transporte y la técnica de suavizado se validarán con PrinceJS y los dos navegadores. Registrar la demora y sus efectos visibles en saltos y giros. La decisión aprobada exige fidelidad al movimiento observado, sin prometer latencia cero ni fijar un objetivo numérico de latencia para el Ghost.
- Mantener las muestras dentro del contrato privado de los dos asientos. La caducidad actual de la Sala alojada, dos horas desde su creación, es un límite previo e independiente de los 15 segundos y de los diez minutos. [Operación del Worker y D1](../../docs/agents/carrera-sites-runbook.md).
- Las comprobaciones locales de este diseño reutilizan los puntos de prueba de la [entrega de Resultado compartido](../carrera-cronometro-resultados/issues/04-resultado-compartido.md). Las reglas de recuperación de la [Sala previa al arranque](../carrera-sala-privada/spec.md) siguen aplicando en esa etapa. El alcance de Ghost no convierte los ejemplos de servidor o transporte del prototipo en decisiones de arquitectura.
- Cuando se autorice el desglose, registrar cada ticket en el [tracker Markdown](../../docs/agents/issue-tracker.md) y usar una sesión de implementación propia por ticket. Anotar SHA, evidencia y limitaciones de cada sesión.
