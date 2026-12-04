# Aceptación de Carrera en el Site público

El [ticket 06](../../.scratch/carrera-sala-privada/issues/06-aceptacion-privada.md) sigue pendiente de una ruta funcional en ChatGPT Sites y de la prueba coordinada con dos visitantes sin sesión de ChatGPT. Las pruebas de Chromium en loopback cubren el flujo local en contextos separados. La audiencia pública ya configurada se conserva.

## Requisitos del entorno compartido

- La ruta pública debe servir la portada, Carrera y los recursos relativos de PrinceJS desde la versión del sitio asociada al SHA que se pruebe. El frontend también necesita acceso al mismo contrato de Sala desde ambos navegadores. Carrera carga el juego en un iframe del mismo origen. Verificar que la política de contenido permita ese iframe y los módulos de la app. Una copia estática y un proceso en loopback de un solo equipo no comparten ese estado con otro usuario.
- El backend compartido debe responder por HTTPS en el origen de la app o mediante un proxy del sitio que se haya aprobado expresamente. Si el alojamiento ofrece solo archivos estáticos, la capacidad de enrutar la API sigue por resolver. Conserva la audiencia pública del sitio al verificar las rutas.
- El estado de cada Sala debe tener una autoridad común para los dos asientos, la cuenta, la caducidad y el registro de que ya arrancó. Dos instancias que lean memorias independientes no pueden decidir sobre la misma Sala. Si hay más de una instancia, verificar transiciones atómicas y expiración coherente. Definir qué ocurre si el backend se reinicia.
- El acceso al sitio y la pertenencia a la Sala se verifican por separado. La invitación identifica una Sala. La credencial de recuperación y la conexión activa autorizan un asiento concreto. Conservar ese aislamiento, mantener las credenciales fuera de enlaces y registros, y comprobar las reglas de origen y almacenamiento del navegador bajo la ruta real.
- Medir cuánto tardan red, peticiones y pestañas en reflejar el estado. Verificar que la política de detección de ausencia elegida para el backend preserve la reserva de 60 segundos desde la detección y permita cumplir el umbral de arranque.

La [integración Worker y D1](carrera-sites-runbook.md) prepara el backend compartido para el Site. La prueba alojada comienza con el paquete que conserva su identidad y audiencia.

## Guion para los dos participantes

1. Registrar el SHA de GitHub, la versión alojada asociada, la ruta real y los navegadores. Dos visitantes sin login, en perfiles independientes, abren la misma versión. Revisar las entradas y los recursos por la ruta real y comprobar el nivel 1 en Jugar individual.
2. Crear la Sala desde Carrera y compartir el enlace privadamente. Verificar nombres, ambos roles y rechazo de invitación inválida y tercer asiento. El tercero puede usar un perfil nuevo sin login. Comprueba también que una solicitud sin credencial, o con solo el enlace, no pueda leer los nombres ni listar Salas.
3. Verificar que retrasar o fallar la carga del nivel 1 impide marcar Listo en ese cliente. Un solo Listo deja la Sala en espera. Dos activan la cuenta automática de tres segundos y ambos empiezan el nivel 1 con las mismas condiciones, sin otra pulsación. Mover a uno no mueve al otro.
4. Medir el primer paso jugable en ambos clientes. Usar una referencia temporal común con incertidumbre acotada: por ejemplo, un registro simultáneo de ambos eventos con calibración de reloj antes y después contra el mismo servidor, o una captura sincronizada que identifique ambos primeros pasos. Registrar el método, las muestras, el desfase y la incertidumbre y aceptar solo si el desfase más la incertidumbre es ≤500 ms. No usar el momento de envío de la orden como inicio jugable.
5. En una Sala nueva por escenario, recargar y cortar la conexión de cada rol durante la cuenta. Verificar cancelación, ambos estados Listo limpios y que la cuenta anterior no arranque. Regresar en el mismo navegador antes de 60 segundos y volver a marcar Listo después de cargar. Superar el plazo y comprobar que se libera el invitado o se cierra la Sala si faltó el anfitrión. Comparar el plazo con el instante de detección registrado.
6. Tras arrancar, recargar o desconectar a un participante. Confirmar el aviso Rival desconectado y que el otro permanece en una partida jugable. Verificar que no se recupera la partida y que el enlace anterior no vuelve a arrancar. Una Sala nueva permite la siguiente prueba.

7. Confirmar que el Worker recibe el origen público esperado y que el navegador puede crear y recuperar la Sala sin sesión. Comprobar que el hosting preserva la cuota y que devuelve el motivo del rechazo, sin introducir un reto de login. Verificar las migraciones D1 y el disparador de limpieza fuera de las peticiones de creación.

Guardar los resultados y limitaciones junto con el SHA y la versión alojada. El entorno público y la ejecución con dos visitantes sin login deben quedar verificados para resolver el ticket 06.
