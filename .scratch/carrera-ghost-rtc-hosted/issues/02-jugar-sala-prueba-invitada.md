# 02. Jugar por HTTPS en una Sala de prueba invitada

**Status:** in-progress

**Blocked by:** None

El candidato `feature/carrera-rtc-admision-v9` trasplanta la admisión HTTPS de `ee68c2ee833b9e3985428e9debb99ead53f51473` sobre `master` en `53b01937273697c80ca5eef4a527451710f8a8c7`. La base aporta la carga del Nivel 1, el Ghost interpolado, la corrección del muro y el viewport estable. [Criterios y evidencia A/B del ticket 02](https://github.com/isaac-rga/pop-with-friends/blob/ee68c2ee833b9e3985428e9debb99ead53f51473/.scratch/carrera-ghost-rtc-hosted/issues/02-jugar-sala-prueba-invitada.md)

La [migración 0002](../../../drizzle/0002_carrera_trial_admission.sql) añade la preautorización vacía por defecto al binding D1 existente. La Sala de prueba se asigna en el servidor y tiene cupo propio. Cada invitación vence, se usa una sola vez y corresponde a un asiento. El cliente retira el fragmento antes de enviar la invitación por HTTPS de mismo origen. Conserva en la pestaña la prueba de recuperación, cuya huella queda vinculada al asiento en D1 al consumir la invitación. Ambos participantes pueden recuperar su asiento si se pierde la respuesta de admisión.

- [x] Trasplantar la admisión y la prueba de interpolación del ticket 02 al release estable.
- [ ] Aprovisionar el piloto alojado y completar la partida manual con Isaac y Coco.

## Verificación local

En Chromium, ambos asientos recuperaron la admisión tras perder la respuesta, reintentaron la carga y arrancaron juntos. La comprobación del viewport del release se ejecutó contra el Worker HTTPS en una Sala ordinaria y en una Sala de prueba. Pasó en escritorio, móvil, contenedor fraccional y rotación, con teclado y toque activos tras el cambio de tamaño. Safari y WebKit no estaban disponibles en el entorno.

## Comments

El piloto aprobado se limita a invitaciones y juego por HTTPS. Este candidato usa Workerd y D1 locales con capacidades sintéticas. El éxito previo de WebRTC corresponde a Chrome y Safari en la misma Mac. La señalización alojada sigue en el [ticket 01](https://github.com/isaac-rga/pop-with-friends/blob/7d6ccfab45df0d3e6caa2aed7813f967f5eeaa5d/.scratch/carrera-ghost-rtc-hosted/issues/01-verificar-buzon-efimero.md).
