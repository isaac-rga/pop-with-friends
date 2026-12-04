# 03B. Integrar la autoridad HTTPS de la Sala de prueba

Corte local encima de `9c06a56400fdab458d308ee2ac41fcfd82198f0c`, con la [admisión v9](02-jugar-sala-prueba-invitada.md) y el [relé 03A](03A-probar-rele-cloudflare.md). La autoridad pertenece al Worker de Sites. El navegador de Carrera conserva su funcionamiento HTTPS y este corte prueba la autoridad con los dos asientos del fixture.

## Alcance de la autoridad

- El Worker acepta las operaciones desde el mismo origen por HTTPS y autentica cada operación con el bearer de la conexión vigente. La Sala debe haberse creado por admisión de prueba, con la invitación del segundo asiento consumida. Ambos asientos deben seguir conectados y corriendo en la Carrera indicada. La ventana de invitación sigue gobernando la admisión. Después de redimir ambas invitaciones, gobiernan la vigencia de la Sala, el reloj de Carrera, la conexión actual y el consentimiento.
- D1 serializa las decisiones con las transiciones ya existentes de Sala y comprueba el plazo anterior al guardar cada renovación. Reserva un único intento antes de llamar a `/arm`, comprueba la respuesta y vuelve a verificar la autoridad antes de responder con el permiso del asiento solicitante. Una respuesta tardía o perdida, un rechazo, un fallo de control o un intento cerrado consumen el intento. Cada asiento recibe a lo sumo un permiso `join` por Carrera. El permiso caduca como máximo 15 s después de la reserva, acotado también por el vencimiento de la Sala, la Carrera y las conexiones HTTPS. Los dos permisos usan identificadores opacos distintos para ambos asientos, vinculados a las conexiones actuales y a la revisión de Sala.
- La retirada de cualquiera de los asientos, la pérdida de frescura, la salida o rotación, la primera Marca y el fin de la Carrera cierran el intento. El cierre en D1 va primero. El aviso firmado a `/revoke` es asíncrono y tiene un límite de un segundo. Un fallo en ese aviso deja vigente el cierre HTTPS y el relé conserva su propio vencimiento. Una Sala inactiva se reconcilia en la siguiente operación y los plazos siguen corriendo mientras tanto.
- La autoridad recibe consentimiento, estado y avisos mínimos de los asientos. D1 conserva los identificadores opacos, plazos y estado necesarios para tramitar el intento. Al cerrarlo queda una marca terminal hasta la limpieza de la Sala. La admisión v9 conserva sus propios datos. El navegador envía los sobres cifrados directamente al relé 03A y las respuestas de la autoridad llevan `private, no-store`. Solo el permiso del asiento se devuelve a ese navegador. Los secretos y permisos viajan en bindings, cabeceras o cuerpo HTTPS según su función. Las rutas de control y señalización son fijas. La autoridad prescinde de logging de solicitudes, y la configuración de observabilidad del relé sigue la del 03A.

## Interfaz histórica de 03B

El [corte 03C](03C-integrar-cliente-directo.md) cambia la confirmación manual por la entrada informada al piloto. Registra claves efímeras por el HTTPS de la Sala y conserva la retirada, los plazos y la autoridad de esta base.

Las peticiones son `POST /api/carrera/room/direct/<operación>` con `Authorization: Bearer …`, JSON y mismo origen. El cuerpo siempre incluye el `raceId` vigente que comparte la Sala HTTPS. Las rutas de este contrato carecen de parámetros de consulta.

| Operación | Campo adicional | Resultado |
| --- | --- | --- |
| `consent` | `enabled`, booleano | `true` registra el consentimiento del asiento. `false` lo retira y cierra la fase directa para la Carrera. El futuro cliente usa `false` también para informar de un fallo definitivo, como un handshake rechazado o la pérdida del DataChannel. |
| `status` | | Renueva la frescura de un consentimiento existente. Devuelve `waiting`, `arming`, `signaling`, `connected` o `closed`. Solo un asiento con permiso ya emitido obtiene `validForMs` en `signaling` o `connected`. |
| `permission` | | Reserva el intento si ambos consentimientos están vigentes. Devuelve `endpoint`, `capability` y `validForMs` para ese asiento. Mientras se arma, el otro asiento puede consultar `status`. Un permiso consumido, una Carrera distinta o una fase cerrada producen `409`. |
| `connected` | | Cada asiento lo envía tras completar la señalización y comprobar su DataChannel. Cuando los dos lo declaran con permisos vigentes, la autoridad puede renovar frescura tras el vencimiento de la fase de señalización. El estado se basa en la declaración autenticada de cada navegador. |

El cierre continúa por HTTPS durante el resto de la Carrera. El cliente que revoca o detecta el fallo cierra localmente de inmediato y avisa cuando tiene HTTPS. El otro cliente debe consultar `status` aproximadamente cada segundo, con una sola consulta en vuelo y un plazo local de **hasta 4 s**. Debe medir desde que empieza la petición y aplicar el menor plazo entre 4 s y `validForMs`, que ya está limitado por el consentimiento más próximo a caducar. Las respuestas tardías, fuera de orden o sin vigencia positiva no habilitan la vía directa. Una petición fallida o un estado terminal cierran señalización y DataChannel, incluso si el socket de señalización ya terminó. Antes de aplicar una señal o pose, tras descifrar y al reanudar una página suspendida, el cliente debe verificar el plazo y cerrar si no puede demostrar que sigue vigente. El cliente debe mantener el pulso HTTPS de Sala y el respaldo de Cronómetro, poses, Marcas y Resultado.

La cota reduce la ventana restante cuando falla el aviso al relé y evita confiar en un socket que ya terminó. Añade aproximadamente dos consultas HTTPS por segundo entre ambos asientos, con escrituras de frescura en D1. Las redes lentas, el ahorro de energía y la suspensión de pestañas pueden provocar más regresos a HTTPS. El cliente aún debe implementar y validar este contrato.

## Configuración del servidor

- Sites Native admite secrets. El Worker de Sites consume `CARRERA_RTC_SIGNING_KEY` (Ed25519 privado, PKCS#8 en base64url sin relleno) y `CARRERA_RTC_RELAY_ORIGIN` (un único origen HTTPS canónico aprobado). El binding del origen es la lista de destinos del servidor. Las solicitudes salientes usan ese origen para `/arm` y `/revoke`, con redirecciones desactivadas.
- El relé 03A consume `AUTHORITY_PUBLIC_KEY` y `ALLOWED_ORIGIN`. En el estado por defecto faltan las credenciales del piloto y las operaciones directas quedan cerradas. Las pruebas generan sus claves y credenciales y encaminan el relé a Workerd local. La autoridad reutiliza el esquema de Sala existente, con datos opcionales dentro del estado D1.

## Verificación local y siguiente corte

`npm run build:sites` seguido de `npm run test:sites:worker` ejecuta el Worker empaquetado con D1 y, para 03B, el relé 03A sin cambios. La suite prueba ambos asientos, la decisión de D1 con dos Workers, revocación y caducidad reales, carreras entre revocación y armado, pérdida de frescura, marcas, control de origen y degradación a HTTPS. El ensayo del relé y la suite Chromium de Sites se ejecutan como en [03A](03A-probar-rele-cloudflare.md) y en el [runbook de Carrera](../../../docs/agents/carrera-sites-runbook.md).

La [especificación 03C](../spec-03C.md) registra la decisión de Isaac sobre la entrada informada y el cliente criptográfico. La prueba con Safari y redes distintas, la comprobación operativa de Workers Free y la habilitación del piloto siguen sujetas al corte alojado.
