# 01. Verificar un buzón efímero en Sites

**Status:** borrador. El último chequeo documental deja bloqueado el buzón alojado.

**Blocked by:** None para la comprobación documental. Cualquier prueba alojada posterior requiere una capacidad de Sites acreditada y autorización para usarla.

**What to build** — Demostrar que dos instancias del Worker pueden entregar un sobre sintético de un asiento autorizado al otro y que el buzón lo borra sin depender de otro visitante. El recorrido incluye HTTPS, autenticación, entrega, confirmación y limpieza en el entorno aplicable. [Especificación del buzón](../spec.md#buzón-de-señalización).

- [ ] Identificar evidencia primaria del soporte de Sites y de los límites y la retención del almacenamiento, sus copias, los logs y la purga sin tráfico. Documentar la diferencia entre caducidad de acceso y borrado efectivo.
- [ ] Demostrar entrega entre instancias, un máximo de un sobre pendiente, límites por tamaño, frecuencia e intento, rechazo de un tercero y entrega exclusiva al destinatario autenticado.
- [ ] Comprobar consumo al confirmar, borrado por expiración sin tráfico y cierre concurrente con retiro de consentimiento o rotación de conexión. La recuperación de una instancia o una repetición posterior no entrega el sobre.
- [ ] Usar sobres sintéticos y confirmar que sus cuerpos no aparecen en cachés, errores ni registro de aplicación o plataforma. Excluir SDP, candidatos, IP de señalización, credenciales y llaves de la evidencia.
- [ ] Registrar la vía local como alternativa mientras falte evidencia de Sites. Anotar el requisito que falte y mantener bloqueado el ticket 03.
