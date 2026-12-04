# Evitar los tirones del Ghost al correr sobre el muro inferior

Status: resolved
Blocked by: None

Base `fix/carrera-nivel1-carga` en `81190e8b9d2dfa9e49dac77eb88982bde5a01103`. Rama `fix/carrera-ghost-barrido-muro`.

## Criterios

- Interpolar las poses consecutivas del tramo libre sobre el muro inferior de la Habitación 20.
- Mantener el bloqueo al entrar en el muro sólido, al cruzar el límite de la Habitación con el tamaño real de Shadow Man y al barrer una reja cerrada en el mundo del observador. Si la reja bloquea la interpolación, usar la última pose observada.
- Acotar el cambio al barrido contra el arte del muro que sobresale por encima del límite de colisión. La reproducción usa la misma secuencia y cadencia antes y después.

## Reproducción y resultado

En la Habitación 20 del mapa real del Nivel 1, el Príncipe corre a y=119. Los límites absolutos del arte de la fila inferior empiezan en y=113. El límite de colisión de esa fila empieza en y=126. El barrido anterior chocaba con esos 13 px de arte incluso durante la carrera por la fila superior.

Dos contextos Chromium corren contra el Worker local por HTTPS. El fixture solo cambia el punto de aparición, coloca al corredor en la casilla 11 y al observador en la 18 de la Habitación 20. El corredor mantiene `ArrowRight`. Se capturan doce poses consecutivas del motor que empiezan en la primera pose de `running`. La reproducción usa la línea de tiempo de producción en modalidad directa emulada, con observaciones cada 80 ms, entrega a intervalos de 67–87 ms y lectura de la posición del sprite cada 16 ms simulados.

| Habitación 20, y=119 | Intervalos sin avance | Salto máximo |
| --- | ---: | ---: |
| `81190e8` con la prueba de regresión | 47 de 55 | 15 px |
| Con el barrido corregido | 0 de 55 | 2,4 px |

Las posiciones x fueron las mismas en ambos ensayos `[81, 91, 94, 99, 108, 120, 123, 131, 140, 150, 154, 158]`, con los mismos fotogramas. La prueba cubre dos trayectos a través del muro sólido, el tamaño de `shadow-151` en el borde de la Habitación 20 y el fallback a la última pose al barrer la reja cerrada de la Habitación 5 en el mundo del observador.

La comparación se ejecutó en Chromium 156.0.8078.79 en Cloud. El informe de Isaac sobre WebRTC directo en ambos navegadores de la Mac es el antecedente del ticket. Quedan sin medir en la Mac la fluidez con este SHA, la desaparición en el borde y el comportamiento del transporte con pérdidas. WebRTC alojado y admisión siguen en sus tickets. El Worker se generó para el ensayo local, sin desplegar.

## Comandos

Node 24.22.3, Playwright 1.62.1 disponible en Cloud y Miniflare 4.20260730.0 instalado fuera del checkout con `--ignore-scripts`.

```sh
npm install --prefix /tmp/carrera-ghost-verification-tools --ignore-scripts --no-audit --no-fund \
  --save-exact miniflare@4.20260730.0
export NODE_PATH=/tmp/carrera-ghost-verification-tools/node_modules:/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules
export CHROMIUM_PATH=/usr/bin/chromium
npm test
npm run build:sites
CARRERA_CANVAS=1 node test/carrera-start-browser.cjs --sites-worker --ghost-sweep
npm run test:sites:worker
CARRERA_CANVAS=1 CARRERA_TRIALS=1 npm run test:sites:browser
git diff --check
```

Para repetir la fase roja en un worktree separado, copiar únicamente los dos archivos de prueba desde la rama del ticket, generar el Worker y ejecutar el comando con `--ghost-sweep`.

```sh
base_dir="$(mktemp -d)"
git worktree add --detach "$base_dir" 81190e8b9d2dfa9e49dac77eb88982bde5a01103
git -C "$base_dir" restore --source=fix/carrera-ghost-barrido-muro -- \
  test/carrera-start-browser.cjs test/support/carrera-ghost.cjs
cd "$base_dir"
npm run build:sites
CARRERA_CANVAS=1 node test/carrera-start-browser.cjs --sites-worker --ghost-sweep
```

## Comments

- `f998245e43e12142ef5538a985a12977d618a964` contiene la corrección. La revisión de alcance confirmó que el cambio solo afecta al barrido cuando el Ghost queda enteramente por encima de la fila sólida. A partir de la revisión de estándares, la prueba comprueba la pose de salida de la línea de tiempo para el muro, la reja y el borde.
- Pasaron `npm test` (41/41), `npm run build:sites`, `npm run test:sites:worker` (2/2) y la regresión enfocada en Chromium. La misma regresión en la base falló con los 47 intervalos sin avance esperados.
- Pasó `npm run test:sites:browser` con `CARRERA_CANVAS=1` y `CARRERA_TRIALS=1` sobre el mismo Worker corregido. Cubrió interpolación, cambios de Habitación, saltos, reintentos, carga y desconexión. La regresión enfocada se repitió tras el ajuste de las aserciones de revisión.
