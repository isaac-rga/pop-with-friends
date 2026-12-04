# Carga del Nivel 1 de Carrera

Tras publicar v7, el anfitrión informó que **Crear sala** terminaba con «No se pudo cargar el nivel 1. Crea una sala nueva para volver a intentarlo». El reporte llegó entre las 18:43 y las 18:44 UTC del 4 de diciembre de 2026. El equipo restauró v6 a las 18:44:45 UTC y comprobó «Nivel 1 cargado» y **Listo** habilitado como anfitrión.

La investigación compara v6 y v7 con el Worker de Sites y D1. La comprobación primaria empieza en **Crear sala**, con un solo asiento y sin pulsar **Listo**. Una segunda comprobación cubre al invitado. Los resultados de cargas sintéticas se registran junto con sus condiciones para distinguirlos del incidente público.

Una carga que supera 20 segundos debe poder terminar en esa misma Sala. Si falla el arranque, el mapa u otro recurso, la interfaz debe distinguir esas situaciones y permitir reintentar el Nivel en la Sala existente. **Listo** requiere que el Nivel haya cargado y que la Sala haya confirmado la preparación. La caducidad de la Sala y el arranque compartido siguen gobernados por la API.

El candidato conserva Shadow Man, el suavizado HTTPS y WebRTC desactivado en Sites. La validación en hosting usa un candidato separado de la versión pública v6.
