# Ghost por WebSocket en Salas de prueba

Status: ready-for-agent (diseño cerrado; no autoriza implementación ni despliegue).

## Problema

Durante la última prueba el Ghost se veía entrecortado al correr y la partida terminó usando el respaldo HTTPS. El objetivo es sentir que corres junto al rival sin añadir retraso perceptible, sin afectar el cronómetro y sin mantener WebRTC como un tercer transporte.

## Solución

WebSocket seguro (WSS) por un relé de Cloudflare para el movimiento visual, con interpolación en el cliente y respaldo HTTPS automático. Solo se activa automáticamente en Salas de prueba por invitación. Las Salas ordinarias siguen como están. El mismo release que introduce este piloto retira WebRTC del juego.

## Historias de usuario

1. Como anfitrión, quiero invitar a una persona específica a probar el Ghost sin habilitar el experimento a las Salas ordinarias.
2. Como invitado, quiero jugar sin configurar el transporte manualmente.
3. Como jugador, quiero ver el movimiento del rival al correr, saltar y cambiar de Habitación sin que interfiera con mi personaje.
4. Como jugador, quiero que la Carrera y su Cronómetro continúen si cae el WebSocket.
5. Como jugador, quiero recuperar el WebSocket automáticamente, sin que el Ghost reproduzca movimientos viejos.
6. Como jugador, quiero que la Meta, la Marca y el Resultado se registren de la misma forma con o sin WebSocket.
7. Como jugador, quiero distinguir el transporte que realmente está dibujando el Ghost del estado de mera conexión.
8. Como anfitrión, quiero crear otra Sala de prueba inmediatamente al terminar, con enlace nuevo y sin una espera de dos horas.
9. Como operador, quiero que por ahora haya una sola Sala de prueba activa, de dos asientos, y que un enlace anterior no sirva para entrar a la siguiente.
10. Como jugador de una Sala ordinaria, quiero seguir jugando por HTTPS sin depender de Cloudflare para las poses.
11. Como evaluador, quiero repetir el mismo recorrido por ambos transportes y decidir si el cambio vale la pena antes de ampliar el piloto.

## Decisiones de implementación

- HTTPS conserva la autoridad de la Sala, sus asientos, Listo, la salida, el Cronómetro, los desenlaces, la Meta, las Marcas y el Resultado. La partida y su respaldo no dependen de que el relé acepte una conexión.
- WSS transporta solo las muestras visuales del Ghost y su contexto mínimo para ordenarlas y descartar las de otro intento, Nivel o Habitación. El cliente interpola entre muestras recientes sin cambiar la simulación local. Priorizar frescura antes que cantidad; si hay congestión, saltar muestras viejas en vez de formar una cola de movimiento. No fijar una frecuencia definitiva antes de medir.
- El relé enruta únicamente entre los dos asientos admitidos de la Carrera mediante autorización de alcance acotado y corta duración. TLS termina en Cloudflare, que puede leer los cuadros y los reenvía sin persistir las poses. Sin cifrado adicional sobre WSS, intercambio directo de IP entre jugadores ni servicios TURN. No mezclar diagnósticos con almacenamiento de poses.
- Si no conecta o deja de entregar poses válidas y frescas, usar HTTPS y reintentar WSS con espera escalonada. Al recuperar, no cambiar el origen del dibujo hasta tener una muestra fresca y válida. No mezclar muestras de intentos ni interpolar a través de una muerte, reaparición, cambio de Habitación o Meta. Conservar el comportamiento existente del Ghost en esos eventos y el ciclo actual de desconexión de Carrera.
- La comparación debe poder forzar HTTPS dentro del piloto para medir la base con el mismo build; en operación normal del piloto WSS se intenta automáticamente. Una conexión abierta no equivale a Ghost dibujado por WSS.
- Permitir otra Sala piloto tras cerrar la actual, sin enfriamiento ni reutilización del enlace. El servidor, no la interfaz, aplica por ahora el límite de una sola Sala piloto activa. Las invitaciones anteriores no autorizan una Carrera nueva. Preservar la recuperación de asiento dentro de la misma Carrera según las reglas vigentes.
- Retirar del release activo el cliente WebRTC, la negociación y señalización, configuración STUN, rutas y credenciales específicas de WebRTC en uso por el juego, avisos de IP de par y estados WebRTC. No mantenerlo como fallback. No borrar historial ni destruir infraestructura de rollback como parte del cambio de código; desactivar rutas obsoletas tras validar la sustitución, sin roturas para Salas ordinarias.

## Pruebas y criterio de aceptación

- Prueba manual primero: Isaac y Coco, dos navegadores con redes distintas, misma ruta en nivel 1 en HTTPS y WSS. Alternar quién se mueve y quién observa. Correr en horizontal, saltar, subir o bajar, cruzar de Habitación; provocar una caída breve de la conexión WSS y observar el regreso. Confirmar desde ambos lados que WSS realmente entregó las poses dibujadas.
- Aceptar si ambos ven menos tirones al correr, sin retraso perceptible añadido ni saltos extraños al reconectar. Durante el corte, el Cronómetro sigue y ambas Marcas producen el mismo Resultado. Probar también crear la siguiente Sala sin espera con un enlace nuevo. Si no hay mejora, no ampliar el piloto.
- Después de esa partida conjunta, convertir el recorrido y fallos observados en regresiones automatizadas. Usar como punto principal dos perfiles de navegador completos y la integración existente Worker/D1, no estados internos de render. Antes de la prueba conjunta usar los checks y regresiones ya disponibles para proteger el flujo actual, sin presentar eso como aceptación del piloto.
- Separar en diagnóstico local el transporte que dibuja, la cadencia entre muestras y las caídas. No deducir latencia de ida sin relojes comparables.

## Fuera de alcance

Activarlo para todas las Salas; modificar reglas de Carrera; arreglar la desaparición del Ghost en el borde como parte de este spec; servicios de pago, DNS, cifrado punto a punto o reactivar WebRTC.

## Nota de dominio y decisión

En el glosario, «Sala de prueba» es una Sala de Carrera para dos asientos previamente invitados a probar un comportamiento, no una descripción de WebRTC. Registrar la sustitución en un ADR: WSS para reducir la complejidad de negociar conexiones entre pares y probar una entrega más regular; a cambio, el relé puede leer las poses y su disponibilidad importa para ese transporte, con HTTPS como respaldo.
