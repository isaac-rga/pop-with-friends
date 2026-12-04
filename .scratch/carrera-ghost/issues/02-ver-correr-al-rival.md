# 02: Ver correr al rival

**What to build:** En el nivel 1 de Carrera, cada participante ve una réplica semitransparente del Príncipe rival mientras coinciden en la misma Habitación. El Ghost reproduce el movimiento observado. Cuando están en Habitaciones distintas, el indicador ubica al rival si su señal visual es fiable.

**Blocked by:** [01: Señal y reconexión](01-senal-y-reconexion.md)

**Status:** ready-for-agent

## Criterios de aceptación

- [ ] En una Sala de dos participantes, A permanece quieto y B camina, corre, gira a ambos lados, salta, cae y aterriza. El Ghost reproduce la posición, orientación y poses o fases de las animaciones observadas, incluido el reposo. La prueba compara lo que se dibuja con las acciones reales del Príncipe rival. Una trayectoria con una animación genérica no cumple.
- [ ] El Ghost es distinguible y semitransparente. Los dos Príncipes se controlan por separado. El Ghost puede cruzar la posición del Príncipe local sin colisionar, mover la cámara ni alterar combate, puertas, interruptores, trampas, objetos o Meta en el otro mundo.
- [ ] Cuando cambia de Habitación cualquiera de los dos, se actualiza la vista con la última observación válida y fresca. En otra Habitación se muestra «[Nombre] · Habitación X», sin orden ni avance inferido. Al coincidir de nuevo, el Ghost aparece en su estado vigente sin reproducir el recorrido fuera de vista. La prueba cubre cambios del corredor y del observador.
- [ ] Solo se suaviza movimiento continuo observado dentro de la misma Habitación y vida. Las discontinuidades de Habitación, reinicio o vuelta tras un hueco descartan la trayectoria anterior. Las muestras repetidas, fuera de orden, de otra Carrera o de una vida anterior no desplazan al Ghost ni fabrican saltos o cruces de pared.
- [ ] Un estado visual vencido oculta el Ghost y el indicador anterior y muestra «Señal intermitente», aunque la sesión aún tenga contacto. Repetir una muestra vieja no extiende su frescura. Una muestra válida y nueva vuelve a habilitar la presencia. Medir la cadencia y la ventana visual, inferior a 15 s, y registrar cómo afectan a giros y saltos.
- [ ] Verificar el recorrido completo desde el intercambio de muestras hasta lo dibujado en dos contextos de navegador con almacenamiento independiente. Cubrir pérdida de actualización visual sin pérdida de contacto de sesión. Las muestras solo están disponibles para los dos asientos autorizados de la Sala.

[Especificación de Ghost](../spec.md).

## Comments

Implementar en una sesión propia de Codex Cloud. Registrar el SHA, la evidencia y las limitaciones de la sesión.
