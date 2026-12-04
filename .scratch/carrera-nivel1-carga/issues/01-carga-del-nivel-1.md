# 01. Investigar el fallo de carga del Nivel 1 de Carrera

**Status:** in-progress

**Blocked by:** None

[Criterios y reporte del anfitrión](../spec.md).

- [x] Comparar las revisiones efectivas, los recursos y los Worker generados.
- [x] Verificar Crear sala con caché de actualización, carga lenta y fallos de recursos. Comparar el camino del invitado.
- [x] Proteger la Sala ante cargas lentas y reintentos de precarga. Verificar en navegador la preparación y un solo arranque con ambos asientos.
- [ ] Confirmar el candidato en el hosting antes de cambiar la versión pública.

## Comments

### Revisiones y resultados

- v6 `a5e56afb0deadb3286a5ff3d48379c3fd93cb3e0`, 393 recursos, Worker local SHA-256 `eeb25615b13507ca1abf2a8b0e792b4eda0e43258efc7c1ff7ec128bb5b15ffd`. v7 `251b0ff1e47c3d7c91c3dff12df7b312e1a4b536`, 397 recursos, SHA-256 `903c709c6dbbbe29faa408b410282705aeca81605830e2efe0e26002bf2d2b1e`. Ambos builds usaron el manifiesto de ejemplo sin identidad de Site. La suma de v7 coincide con el [registro de integración](../../carrera-ghost-unificado/issues/01-integracion-publicacion.md).
- Entre v6 y v7 cambian la página de Carrera, los módulos de lobby y Ghost y el adaptador JavaScript del iframe. v7 añade cuatro módulos al artefacto. El Worker activa el suavizado para Salas nuevas en D1. Los binarios de Phaser y Shadow Man, los mapas, `jugar.html`, `src/` y las cabeceras de servicio de recursos son idénticos entre los dos SHA. En v7 el Preloader usa el mapa para preparar el validador de poses. Ese validador se invoca en el experimento directo durante la Carrera.
- Chromium 156 con dos Worker/D1 locales detrás de una misma URL. Una sesión abrió v6, creó Sala y cargó el Nivel. En el mismo perfil y con el mismo origen se abrió otra vez `/carrera.html` tras conmutar a v7. El anfitrión cargó antes de invitar a otro perfil, que también cargó. Con las respuestas originales `Cache-Control: private, no-store`, Chrome volvió a solicitar los módulos al Worker v7.
- Para probar mezclas deliberadas, el proxy declaró cacheables solo `lobby.js` y `game.js` de v6. El anfitrión llegó a **Listo** tras conmutar a v7. En la dirección inversa, el HTML v6 con `lobby.js` retenido de v7 quedó sin precargar la Sala, porque faltaba el control de consentimiento en el HTML v6. Al servir solo `ghost-timeline.mjs` desde v6 mientras el resto venía de v7, el módulo respondió 404 y la página quedó antes de Crear sala. Estas mezclas tienen señales distintas del mensaje reportado. Los headers normales y la prueba de actualización no justifican un cambio de caché para este caso.
- Como anfitrión, con un asiento y sin pulsar **Listo**, retener la respuesta de `/assets/maps/level1.json` unos 21 segundos produjo el texto exacto aproximadamente al segundo 21 en v6 y v7. Cada Worker recibió un `POST /api/carrera/room/unavailable` y cero `POST /api/carrera/room/loaded`, incluso después de entregar el mapa. v7 también mostró el texto exacto con el perfil de Chromium de 100 kB/s de subida y bajada y 175 ms de latencia, aplicado después de abrir la página y antes de crear la Sala.
- Inyectar por separado HTTP 503 en `/assets/carrera/game.js`, `/assets/gfx/shadow.png` y `/assets/maps/level1.json` produjo el mismo texto en el anfitrión v7 en cerca de uno a dos segundos. Esos fallos son deliberados. El mensaje público y los logs disponibles no permiten identificar cuál de estos caminos tomó el navegador de Isaac. El 404 de `/lib/phaser.map` es una solicitud de depuración y no aporta evidencia de que Phaser o sus recursos de juego fallaran.

### Candidato

La carga lenta muestra un aviso y puede completar el Nivel automáticamente. **Reintentar carga** vuelve a crear el iframe si la espera continúa o el navegador detecta un fallo de arranque o de recursos. La Sala sigue recibiendo sus comprobaciones de conexión, conserva la invitación y recibe la preparación solo después de que el iframe confirme la carga. Los mensajes de diagnóstico se eligen entre textos fijos, sin URL, nombres, tokens ni errores del proveedor.

Las pruebas usan las superficies pedidas en el ticket, la interfaz de Carrera en Chromium y el Worker empaquetado con D1. El caso de anfitrión falló en v7, donde el aviso nunca aparecía. El caso de invitado falló con el cambio de aviso solo, donde el mapa seguía sin diagnóstico ni recuperación. La regresión del invitado exige recuperar el asiento mientras el anfitrión ya está Listo y verificar un único arranque en los dos navegadores.

En el Worker candidato, el perfil de 100 kB/s y 175 ms mostró el aviso al segundo 21. Luego se habilitó **Listo** y D1 recibió una preparación y cero abandonos. En cada uno de los tres fallos 503, el candidato mostró el diagnóstico correspondiente e hizo **Listo** disponible tras retirar el fallo y reintentar. Los tres conservaron la invitación y causaron cero abandonos.

### Comprobación pendiente en hosting

1. Empaquetar el SHA de la rama de corrección para una vista previa de Sites con la API y D1. Registrar el SHA de origen y la versión de la vista previa. Mantener el despliegue público v6 durante las pruebas. Seguir el [runbook de Sites](../../../docs/agents/carrera-sites-runbook.md).
2. Abrir `/carrera.html` desde Chromium con un perfil limpio. Crear Sala y confirmar «Nivel 1 cargado», **Listo** habilitado y un único asiento. Repetir con el mismo perfil después de haber abierto la revisión anterior en el mismo origen de vista previa, conservando la caché del navegador. Comprobar el estado y tipo de contenido de HTML, Phaser, `lobby.js`, `game.js`, los cuatro módulos nuevos y el mapa. Registrar hora UTC, duración, código HTTP, cabeceras de caché y nombres de recursos de esta lista.
3. Repetir como anfitrión con el mapa retenido por más de 20 segundos en el navegador. Confirmar el aviso, soltar la respuesta y comprobar que **Listo** se habilita con la misma invitación. Bloquear el mapa una vez, restaurar la conexión y comprobar **Reintentar carga** en esa Sala. Registrar el resultado en un segundo perfil como invitado.
4. Con dos perfiles, pulsar **Listo**, observar un único arranque y comprobar movimiento, ocultación y regreso de Shadow Man por HTTPS. Confirmar que los controles WebRTC quedan ocultos y que la campaña de `/jugar.html` abre el Nivel 1. El [guion alojado](../../../docs/agents/carrera-sites-acceptance.md) cubre también la reserva y recuperación de asientos.
5. Guardar, si falla, el aviso visible y el recurso o etapa de la lista anterior, con hora UTC, perfil y versión. Registrar solo la ruta fija del recurso, nunca enlaces de invitación, fragmentos, cuerpos ni cabeceras de autorización. La prueba local usa Miniflare con D1 y un proxy HTTP para la conmutación y la red lenta. Las cabeceras del borde, sus despliegues intermedios y la red del incidente se comprueban en el hosting.
