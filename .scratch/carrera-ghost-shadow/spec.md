# El Ghost con la apariencia de Shadow Man

Status: ready-for-agent

## Problema

El Ghost de Carrera se dibuja como un Príncipe con tinte celeste. Isaac quiere que el rival se vea como Shadow Man, con los sprites que ya usa la campaña y con los movimientos y animaciones del rival.

## Solución

Cuando ambos jugadores coincidan en la misma Habitación, el Ghost usará el fotograma correspondiente de Shadow Man. Si ese fotograma falta, se dibujará una silueta del fotograma actual del rival. El jugador local conservará su aspecto y ambos se podrán distinguir incluso en una Habitación oscura.

## Historias de usuario

1. Como participante de Carrera, quiero reconocer a Shadow Man al ver al rival, para distinguirlo de mi Príncipe.
2. Como participante de Carrera, quiero ver al Ghost caminar, correr, girar, saltar, caer y aterrizar según lo que hace mi rival, para leer sus movimientos desde mi Habitación.
3. Como participante de Carrera, quiero seguir viendo la pose del rival al colgarse o trepar aunque Shadow Man carezca de ese fotograma, para seguir su movimiento sin interrupciones.
4. Como participante de Carrera, quiero que el Ghost quede alineado con la acción y se oculte detrás de los elementos del primer plano, para entender dónde está en la Habitación.
5. Como participante de Carrera, quiero distinguir ambos personajes sobre fondos oscuros y al cruzarse, para identificar al personaje que controlo.
6. Como participante de Carrera, quiero seguir viendo la ubicación del rival en otra Habitación y el aviso que corresponda si su señal vence o reintenta, para interpretar su ausencia.
7. Como participante de Carrera, quiero que el Ghost pueda cruzarse conmigo sin interferir con mi personaje ni con los objetos, para correr en mi propio mundo.
8. Como jugador de campaña, quiero que el Príncipe y Shadow Man conserven su apariencia y comportamiento actuales, para jugar la campaña habitual.

## Decisiones de implementación

- Cambiar la selección visual en el adaptador del juego de Carrera. Reutilizar el atlas `shadow`, que ya carga el precargador compartido. El cambio de prefijo para consultar el atlas es local al dibujo. La pose observada conserva su identificador `kid-*`, posición, orientación y recorte originales.
- Resolver cada pose por sufijo completo. Si existe `shadow-<sufijo>`, usar ese sprite con su paleta original. Para un `kid-*` válido sin equivalente, dibujar su propia máscara alfa como silueta monocroma gris azulada oscura, con contraste suficiente sobre el fondo. Conservar el fotograma recién observado durante ambas transiciones y recuperar el sprite correcto en cuanto vuelva a existir su equivalente. Una pose con fotograma desconocido continúa oculta.
- Conservar el anclaje inferior `(0, 1)`, las coordenadas de Habitación, el espejo horizontal según la orientación del rival, la escala del mundo y la profundidad existente por encima del Príncipe y por debajo de los elementos de primer plano. Usar las dimensiones nativas del fotograma seleccionado. Aplicar cada recorte en sus coordenadas locales, dentro de los límites del fotograma, y retirar cualquier recorte anterior cuando la pose venga sin él. Revalidar el recorte al cambiar de atlas para evitar restos, saltos de anclaje o píxeles de otro fotograma.
- Usar la paleta original de Shadow Man como punto de partida y ajustar la opacidad del Ghost si la comprobación visual lo requiere. La intensidad exacta se puede calibrar con las capturas. La definición del Ghost depende de su papel y de cómo refleja al rival.
- Conservar la visibilidad de Carrera. La pose debe ser vigente y estar en la Habitación del observador. Mantener los estados de otra Habitación, señal intermitente, reintento y fin de Carrera. El Ghost sigue siendo un sprite sin cuerpo físico ni interacción.

## Decisiones de pruebas

- Ampliar la regresión de Ghost de `npm run test:race:browser -- --ghost`, con dos contextos independientes. Comparar la pose de origen con la apariencia dibujada y verificar por separado atlas, fotograma, orientación, posición, recorte y profundidad. La comprobación actual de que ambos sprites tienen el mismo nombre y la del tinte celeste deben reflejar la nueva apariencia. Conservar la cobertura de cambio de Habitación, caducidad, recuperación, reintento e interacción con el mundo local. Ejecutar también la regresión de fin de Carrera con `npm run test:race:browser`, que incluye los casos de Meta omitidos por el filtro `--ghost`.
- Usar pasos, carrera, giros a ambos lados y salto normal para los equivalentes. Usar un salto vertical para probar el paso de Shadow Man a la silueta recortada y el regreso a Shadow Man sin recorte residual. Cubrir un sufijo `r`, un equivalente de dimensiones distintas y el rechazo de un fotograma desconocido en la superficie de dibujo existente si la secuencia real no los reproduce de forma fiable.
- Capturar antes y después en la misma Habitación, con cámara y condiciones comparables. Mostrar al Príncipe local junto al Ghost y comprobar que ambos se distinguen sobre fondo oscuro y al cruzarse. Registrar el SHA y la evidencia de la partida, incluidos los giros y el salto. Comprobar también la entrada de campaña para el Príncipe y la escena existente de Shadow Man.

## Fuera de alcance

Arte nuevo o descargado, cambios al Príncipe local, cambios a Shadow Man de campaña, IA, pelea, fusión, destellos, red, telemetría, Cronómetro, reglas de Carrera y el trabajo paralelo de WebRTC.

## Notas

- Base de producción `239ca98613971e37973db3ef7f9bcd8f5c710774`. El contrato acepta los 228 fotogramas de `kid`. De los 154 fotogramas de `shadow`, 151 comparten sufijo con `kid` y tres son exclusivos de Shadow Man (`170`, `171`, `175`). Los 77 sin equivalente son `0`, `67–99`, `135–149` (incluidas las variantes `135r–144r`), `177–178` y `217–232`.
- En 17 pares coincidentes difieren las dimensiones: `150–153`, `155–160`, `162–165`, `167–168` y `172`. El recorte del salto vertical ya existe en los fotogramas `78`, `79` y `81`, todos sin equivalente en `shadow`. El fallback forma parte del recorrido normal.
- La [especificación original del Ghost](../carrera-ghost/spec.md) y su [ticket de movimiento](../carrera-ghost/issues/02-ver-correr-al-rival.md) documentan la apariencia anterior y las reglas que aplica Carrera.
- El [ticket 01](issues/01-apariencia-shadow-man.md) reúne el cambio y su verificación en una sesión propia de Codex Cloud.
