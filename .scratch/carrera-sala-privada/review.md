# Revisión del primer prototipo

Punto fijo: `597e2a95aded8f184ad17e23709585eb9dbf8534`. La revisión considera el diff y los archivos nuevos del prototipo, la petición de implementar solo el primer corte y los criterios del [ticket 01](issues/01-prototipo-de-invitacion.md). Los tickets posteriores quedan fuera de implementación.

## Standards

La revisión independiente no encontró incumplimientos obligatorios de la guía del repositorio. Las pruebas usan HTTP real y el estado real de memoria, sin mocks de colaboradores internos.

Se señaló como mejora opcional la duplicación de cabeceras de respuesta. Se extrajeron a un objeto común. La revisión posterior confirmó 0 incumplimientos y 0 observaciones pendientes.

## Spec

La revisión independiente reprodujo un defecto de navegación: el enlace Saltar al contenido cambiaba el fragmento y provocaba una recarga que eliminaba la invitación o credencial en memoria. Se añadió una regresión de navegador que falló antes de la corrección.

La corrección conserva la URL al enfocar el contenido y solo reinicia la página cuando cambia realmente la invitación. La revisión posterior confirmó el cierre del hallazgo y no encontró otros requisitos autorizados ausentes ni ampliaciones de alcance. La suite completa volvió a pasar en raíz y prefijo, incluyendo el salto antes de entrar y después de ocupar la Sala.

Standards: 0 hallazgos pendientes. Spec: 0 hallazgos pendientes. No se ha revisado ni declarado implementado el resto de la feature.
