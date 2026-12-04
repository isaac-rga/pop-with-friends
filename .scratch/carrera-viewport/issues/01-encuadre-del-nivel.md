# 01. Encuadrar el Nivel de Carrera sin barras internas

**Status:** resolved
**Blocked by:** None

## Qué se entrega

Al entrar al Nivel 1 de Carrera, se ve todo el lienzo y su HUD dentro del iframe. La presentación conserva las proporciones, los píxeles sin suavizar y la resolución nativa de 640 × 400. El encuadre se adapta al mostrar el iframe precargado y al cambiar el tamaño durante el Nivel.

## Criterios de aceptación

- [x] Sala y Nivel reales con dos contextos. Medir el iframe, el lienzo y el tamaño visible y desplazable del documento en ambos ejes.
- [x] Escritorio, ventana angosta, medidas fraccionarias, teléfono vertical y horizontal. Comprobar resize en el mismo iframe y funcionamiento del teclado.
- [x] Conservar el Cronómetro y el desplazamiento exterior. Comprobar la entrada al Nivel 1 individual desde Jugar y ejecutar las pruebas conjuntas existentes.
- [x] Registrar el resultado en Chromium y en WebKit si ya está disponible, y comprobar si el parche visual se aplica a v6.

## Comments

El commit visual es `33433b747073c9777d1d125465a05bf6ae86a800` en `fix/carrera-viewport`. Se comprobó el desborde antes del cambio y se verificó la corrección en Chromium, también al aplicar únicamente ese commit sobre v6. WebKit y Safari quedan pendientes por falta de ejecutable en Cloud. [Mediciones, capturas y regresiones](../evidencia.md)
