# 04: Cerrar el resultado compartido

**What to build:** cuando los dos asientos tienen una Marca o un desenlace definitivo, ambos participantes ven el mismo Resultado de Carrera.

**Blocked by:** 03: Registrar la Meta y la Marca.

**Status:** resolved

- [x] Las Marcas se muestran con una décima mediante redondeo a la décima más cercana. Una mitad exacta se redondea hacia arriba.
- [x] Dos Marcas iguales después de redondear producen empate. Una Marca menor gana solo cuando ambos participantes terminaron.
- [x] A los diez minutos desde la salida, un asiento sin Marca queda «No terminó». Si nadie tiene Marca, el Resultado no declara ganador.
- [x] Una desconexión posterior a una Marca la conserva. Una desconexión antes de Meta queda «No terminó» y no concede una victoria por desconexión.
- [x] Los contratos HTTP y D1/Worker verifican desenlaces concurrentes, empate, límite, desconexión y que ambos asientos reciben el mismo Resultado. Chromium comprueba la presentación compartida y las regresiones de Sala e individual.

## Comments

Implementar este ticket en una sesión propia usando implement, TDD y code-review. La aceptación alojada de esta feature requiere una versión publicada autorizada y se registra separadamente del ticket 06.

Implementación en `961aadd` y `3056b35`, desde `62be781`. La Sala calcula el Resultado de los dos asientos con el mismo redondeo que usa el cronómetro. Conserva la primera Marca de cada asiento y espera a que los dos desenlaces sean definitivos. Un único finalista gana al registrar su Meta. Con dos finalistas gana la Marca menor tras redondear, y dos décimas iguales producen empate. Sin Marcas, el Resultado queda sin ganador.

El reloj de la Sala fija el corte en 600.000 ms desde la salida común. Una Meta recibida en el corte o después ya no registra Marca, incluso si el tiempo local enviado es menor. El aviso de salida conserva la Marca registrada y puede acompañar una Marca pendiente si llega a tiempo. Después de perder disponibilidad, la página que sigue abierta puede consultar el mismo Resultado mediante `GET api/carrera/room/result` con su credencial activa. La consulta no renueva la disponibilidad. La Carrera y su recuperación siguen cerradas para ese asiento.

- TDD reprodujo la ausencia del Resultado, el desenlace pendiente de un asiento ausente, la aceptación incorrecta de una Marca en el límite y el `404` de la consulta de solo lectura. Chromium reprodujo la ausencia del panel tras la Meta real.
- `npm test` pasó 20 pruebas HTTP. El reloj controlado conservó la Marca recibida en 599.999 ms e ignoró otra recibida en 600.000 ms. Las pruebas compararon las vistas, aislaron las credenciales y cubrieron el empate, los duplicados, la desconexión y la consulta sin reactivar un asiento.
- `npm run build:sites` generó el Worker local. `npm run test:sites:worker` pasó dos pruebas con dos Workers y D1 compartida. Dos reportes concurrentes por asiento conservaron una Marca por asiento y el mismo empate. La prueba adelantó el tiempo de Carrera en D1 para verificar el cierre y conservó la comprobación de caducidad y purga de Sala.
- Chromium 156.0.8078.79 usó contextos independientes y la salida de nivel 1 de PrinceJS. Los dos participantes vieron las mismas filas y el mismo ganador. Con workerd y D1 local, la pestaña de un asiento que perdió el contacto volvió a consultar sin reanudar la partida. Los dos contextos vieron «No terminó» y «Sin ganador» al vencer el plazo.
- `npm run test:race:browser` y `npm run test:rooms:browser` pasaron en raíz y bajo `/pop-with-friends/`. `npm run test:sites:browser` pasó en workerd con D1 local. Las pruebas conservaron los regresos previos a la salida, la continuación del rival, el reintento local y el avance de Jugar individual al nivel 2. Los tres intentos locales de arranque por ruta pertenecen a las regresiones, con la aceptación alojada aún pendiente.
- Standards detectó dos problemas en la prueba Chromium. Se comparó el texto visible con las décimas del Resultado HTTP y se reemplazaron los selectores de presentación. El lint focalizado de los módulos de navegador modificados pasó. Spec detectó la pérdida del Resultado tras una interrupción de red. La consulta de solo lectura cerró ese hallazgo. Ambas revisiones de seguimiento quedaron sin bloqueantes.

### D1 y publicación pendiente

Este ticket no añade migraciones ni modifica las existentes. El corte se guarda en el JSON `carrera_rooms.state`. Una D1 nueva necesita [0000_carrera_rooms.sql](../../../drizzle/0000_carrera_rooms.sql) para la tabla y los índices de asiento y caducidad, y después [0001_carrera_creation_limit.sql](../../../drizzle/0001_carrera_creation_limit.sql) para la columna `created_at` y su índice. Si el historial de la D1 de destino ya contiene ambas, este ticket no deja SQL pendiente.

Para la publicación, verificar que el Worker y los recursos del navegador corresponden al mismo SHA. Un Worker anterior que comparta D1 durante una transición puede admitir una Marca tardía. La Sala conserva su caducidad de dos horas desde la creación, lo que puede acortar una Carrera iniciada cerca de ese límite. La latencia y la suspensión de pestañas pueden agotar los 1,5 s de disponibilidad. La prueba alojada con dos participantes, la validación de la purga en el hosting y la aceptación previa de 500 ms quedan pendientes.
