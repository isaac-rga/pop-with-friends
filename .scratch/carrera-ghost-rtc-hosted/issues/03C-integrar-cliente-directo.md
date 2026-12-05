# 03C. Integrar el Ghost directo con respaldo HTTPS

**What to build:** cada asiento entra por su enlace de Sala de prueba y, tras la salida compartida, puede ver el Ghost recibido por WebRTC automáticamente con respaldo HTTPS.

**Blocked by:** [03A](03A-probar-rele-cloudflare.md) y [03B](03B-integrar-autoridad-sala-prueba.md), disponibles en la base.

**Status:** resolved

- [x] Aviso de IP en la entrada de prueba, autenticación de claves por HTTPS y negociación automática entre ambos asientos vigentes.
- [x] Dibujo de poses directas, respaldo al fallar o revocar y continuidad de Cronómetro, Marca y Resultado.
- [x] Evidencia por Worker y Chromium con dos asientos aislados, más regresiones de Salas ordinarias y Carrera.

## Comments

- La primera verificación completa se ejecutó sobre `39b3a4ae8599ede3446f83bd47904103f0731325`. Pasaron `npm test` (32), `npm run test:sites:worker` (16), pruebas locales del relé (13), `npm run test:rooms:browser` (raíz y prefijo) y `npm run test:sites:browser` (regresiones completas y siete casos de 03C). `npm run build:sites` empaquetó 398 recursos con el manifiesto local.
- La repetición completa con `CARRERA_CANVAS=1 npm run test:sites:browser` pasó sobre `1a770b6268f7f2d77478509a5d1fab65a16b7812`, incluidos los siete casos del piloto. El código del producto coincide con el de la primera verificación.
- El candidato parte de `fd7b7b981660547e4646ed78c53d8c378627e23c` e incluye `0ed4e43d427e8010c1ad4295184cf57edd5dbb93` como ancestro. Se conserva la corrección de repeticiones de 03B y sus umbrales. Los ensayos repetidos detectaron que la cadencia HTTPS podía omitir fotogramas breves de giro, aterrizaje y salto. El fixture mantiene cada fotograma real hasta que el rival lo dibuja. La prueba de cancelación observa el primer segundo de la cuenta atrás desde antes de pulsar Listo.
- Node 24.22.3 y Chromium 156.0.8078.79. Las pruebas del Worker y del relé usan Workerd, D1, Durable Objects y WSS locales. Dos contextos Chromium recorren los enlaces, el aviso, Listo, el dibujo dentro de cámara, la retirada y la Meta real. El recorrido confirma el Cronómetro y las dos Marcas por HTTPS, el Resultado compartido y la ausencia de SDP persistido en la aplicación. El navegador también cubre la clave sustituida por el relé, Sala e intento ajenos, Habitación inválida, retirada perdida y recuperación, visibilidad y timeout de frescura.
- El recorrido positivo simula ICE y DataChannel. Web Crypto, las solicitudes HTTPS, el relé WSS y el renderizado de Phaser se ejecutan en los componentes reales. El Chromium administrado de Cloud no produjo candidatos en el ensayo inicial. El caso de ICE vacío verifica el respaldo con RTCPeerConnection nativo. Safari, dos redes, STUN real y el Site alojado quedan para la aceptación autorizada.
