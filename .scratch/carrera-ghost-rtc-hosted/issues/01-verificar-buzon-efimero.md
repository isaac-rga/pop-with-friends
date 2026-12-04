# 01. Verificar un buzón efímero en Sites

**Status:** blocked. Investigación y prueba sintética completadas. Falta una capacidad conforme de Sites o una decisión de producto que cambie el diseño.

**Blocked by:** capacidad de coordinación y eliminación verificable de Sites. Las pruebas alojadas requieren también autorización para usarla.

**What to build** — Demostrar que dos instancias del Worker pueden entregar un sobre sintético de un asiento autorizado al otro y que el buzón lo borra sin depender de otro visitante. El recorrido incluye HTTPS, autenticación, entrega, confirmación y limpieza en el entorno aplicable. [Especificación del buzón](../spec.md#buzón-de-señalización).

- [x] Identificar evidencia primaria del soporte de Sites y de los límites y la retención del almacenamiento, sus copias, los logs y la purga sin tráfico. Documentar la diferencia entre caducidad de acceso y borrado efectivo.
- [ ] Demostrar entrega entre instancias, un máximo de un sobre pendiente, límites por tamaño, frecuencia e intento, rechazo de un tercero y entrega exclusiva al destinatario autenticado.
- [ ] Comprobar consumo al confirmar, borrado por expiración sin tráfico y cierre concurrente con retiro de consentimiento o rotación de conexión. La recuperación de una instancia o una repetición posterior no entrega el sobre.
- [ ] Usar sobres sintéticos y confirmar que sus cuerpos no aparecen en cachés, errores ni registro de aplicación o plataforma. Excluir SDP, candidatos, IP de señalización, credenciales y llaves de la evidencia.
- [x] Registrar la vía local como alternativa mientras falte evidencia de Sites. Anotar el requisito que falte y mantener bloqueado el ticket 03.


## Comments

- **4 de diciembre de 2026.** El contrato de Sites documenta HTTP(S) y WebSockets, pero carece de una capacidad acreditada de coordinación efímera entre dos conexiones. Se conserva el criterio de borrado incluso sin tráfico y el bloqueo del ticket 03. Las tres casillas abiertas se refieren a la prueba del buzón alojado.
- El [informe de selección y validación](../senalizacion.md) incluye fuentes primarias, pruebas de la alternativa manual sin buzón, límites de la evidencia y decisiones para Isaac. La prueba permanece fuera del build y usa exclusivamente datos sintéticos.
