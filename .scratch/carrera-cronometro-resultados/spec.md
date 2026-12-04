# Cronómetro y resultado de Carrera en nivel 1

**Status:** ready-for-agent

**Approval:** Isaac aprobó este diseño y la regla de redondeo el 2026-12-04.

## Problem Statement

La Sala ya inicia el nivel 1 de Carrera en dos mundos independientes. Falta que sus participantes puedan correr con un cronómetro común, registrar la Meta real del nivel y conocer un resultado compartido sin convertir una desconexión, una muerte o un reinicio en una victoria inventada.

## Solution

Carrera mostrará un cronómetro desde el final de la cuenta común de salida. El nivel 1 termina para cada participante cuando cruza su salida normal. Esa Meta registra una sola Marca, conserva el mundo en nivel 1 y presenta un resultado al cerrar los desenlaces de ambos participantes.

Morir reinicia automáticamente el nivel tras tres segundos para ese participante. El mundo del rival sigue su curso y el cronómetro incluye la espera. Una muerte, pausa, reinicio, desconexión o transición que no sea la Meta no registra una Marca.

## User Stories

1. Como participante de Carrera, quiero ver un cronómetro desde la salida común para conocer mi tiempo durante el nivel 1.
2. Como participante, quiero que el cronómetro continúe al cambiar de pestaña, pausar, morir o reiniciar, para que mi Marca represente todo mi intento.
3. Como participante que muere, quiero volver a intentar el nivel tras una cuenta de tres segundos solo para mí, para continuar mi Carrera sin reiniciar al rival ni la Sala.
4. Como participante, quiero que cruzar la Meta normal del nivel 1 conserve mi Marca y muestre mi resultado de inmediato, para saber que mi llegada se registró.
5. Como participante que ya terminó, quiero permanecer en el resultado del nivel 1 mientras espero al rival, para que no se avance automáticamente al nivel 2.
6. Como participante, quiero ver «Esperando al rival» después de mi Meta hasta que el estado del rival sea definitivo.
7. Como participante, quiero ver las dos Marcas con décimas y saber quién ganó o si hubo empate, para comparar el resultado de la Sala.
8. Como participante, quiero que mi Marca no cambie si se repite el aviso de Meta o me desconecto después de terminar.
9. Como participante cuyo rival se desconecta antes de la Meta, quiero ver que no terminó y que no se anuncie una victoria solo por esa desconexión.
10. Como participante que no llega a la Meta en diez minutos, quiero figurar como «No terminó», para que la Sala cierre el resultado sin esperar indefinidamente.
11. Como participante, quiero que si nadie llega a la Meta no se anuncie ganador.
12. Como jugador individual, quiero conservar el comportamiento de PrinceJS fuera de Carrera, incluido su avance de niveles y sus reinicios.

## Implementation Decisions

- El corte abarca únicamente el nivel 1. La Meta es cruzar su salida normal. Carrera presenta resultado en lugar de avanzar al nivel 2.
- El cronómetro visible empieza al finalizar la cuenta común de salida y no se detiene por pausa, muerte, reinicio ni cambio de pestaña.
- Una muerte en Carrera inicia una cuenta local de tres segundos y reinicia el nivel solo para esa persona. No constituye un nuevo arranque de Sala ni habilita recuperación tras una desconexión.
- La Marca es el tiempo que muestra el juego de esa persona al cruzar la Meta. La Sala conserva solo la primera Marca de cada asiento y comparte el resultado persistido con los dos participantes.
- Tras registrar una Marca, el participante ve su tiempo y espera al rival. El resultado se cierra cuando ambos asientos tienen un estado definitivo.
- Las Marcas se redondean a la décima más cercana. Una mitad exacta se redondea hacia arriba, por ejemplo 42,350 s se muestra como 42,4 s. Si las dos Marcas ya redondeadas son iguales, el resultado es empate.
- A los diez minutos desde la salida, quien carezca de Marca queda «No terminó». Si ninguno tiene Marca, la Sala no declara ganador.
- Una desconexión posterior a la Marca conserva esa Marca. Una desconexión anterior a la Meta deja al participante como «No terminó» y conserva la regla existente de que una Carrera iniciada no se recupera. Esa desconexión no convierte al rival en ganador por sí sola.
- La autoridad de Sala conserva las Marcas y desenlaces. El cliente comunica una Meta que el motor de juego observó. El resultado es casual, pues un cliente modificado puede falsear la comunicación y la red no acredita por sí misma el instante físico de cruce.

## Testing Decisions

- La superficie principal es el flujo público de Carrera, desde la salida común hasta la Meta normal del nivel 1 y la presentación compartida del resultado.
- El contrato HTTP, con reloj controlado, comprobará la primera Marca, los reportes duplicados, el límite de diez minutos, las desconexiones y los resultados sin ganador.
- D1 y el Worker comprobarán que dos instancias conservan las mismas Marcas y desenlaces bajo reportes concurrentes.
- Chromium verificará el cronómetro, la cuenta local tras muerte, la pausa y cambio de pestaña, el reinicio, la Meta real y que Carrera no avance al nivel 2. Esa evidencia usará la animación y transición originales de PrinceJS, sin inyectar un evento de Meta.
- Las regresiones cubren invitación, dos asientos, Listo, recuperación previa al arranque, rival desconectado y Jugar individual.

## Out of Scope

Ghost, rankings, stickers, niveles adicionales, avance de campaña, recuperación de una Carrera iniciada, antitrampas, despliegue y cambios de audiencia. La [aceptación alojada del arranque](../carrera-sala-privada/issues/06-aceptacion-privada.md) permanece pendiente y no bloquea este desarrollo local.

## Further Notes

Los tickets definitivos descomponen este spec en cortes verticales para una sesión de implementación cada uno. Las comprobaciones alojadas pertenecen al ticket 06 de la Sala y a una futura aceptación de esta feature, así que no sustituyen las pruebas locales de los tickets.
