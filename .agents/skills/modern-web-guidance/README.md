# Modern Web Guidance

Codex descubre el [skill oficial](SKILL.md) en `.agents/skills/modern-web-guidance/` al abrir el repositorio. Usa `$modern-web-guidance` o lee el `SKILL.md` directamente si el cliente no expone un selector de skills. Aplica el procedimiento de consulta de esta página a los ejemplos del skill y de las guías que especifican `@latest`.

## Consulta sin red

Las guías locales conservan el texto oficial. Elige las relevantes para el cambio y revisa las recomendaciones de compatibilidad. La configuración del proyecto está en [`.mwgrc`](../../../.mwgrc).

| Tema | Guía oficial local |
| --- | --- |
| Viewport móvil, relación de aspecto y tamaños fluidos | [responsive-design](guides/css/responsive-design.md) |
| Flexbox, grid, tamaños intrínsecos y `display` de iframes | [css-layout](guides/css/css-layout.md) |
| HTML semántico, controles y contenido embebido | [html](guides/html/html.md) |
| Teclado, foco, ARIA y pruebas de accesibilidad | [accessibility](guides/accessibility/accessibility.md) |
| JavaScript del navegador y Web APIs | [js](guides/js/js.md) |

## Catálogo completo

Para temas que requieran otras guías, usa la CLI oficial `1.0.3`. Requiere Node.js 22 o posterior y una descarga inicial del paquete npm, que ya incluye el catálogo y el índice. Desde la raíz del repositorio, descarga en un directorio temporal y comprueba el SHA-256 antes de extraer. Reutiliza el directorio temporal para consultas posteriores de la sesión.

```sh
mwg_dir=$(mktemp -d) &&
  curl -fsS https://registry.npmjs.org/modern-web-guidance/-/modern-web-guidance-1.0.3.tgz -o "$mwg_dir/mwg.tgz" &&
  (cd "$mwg_dir" &&
    printf '%s\n' 'edd02ee46dbbcc4e357c5af5a56226f4093a170dd9b74ff5bc25226024a9b9b5  mwg.tgz' | shasum -a 256 -c -) &&
  tar -xzf "$mwg_dir/mwg.tgz" -C "$mwg_dir"
```

Tras comprobar el paquete, ejecuta `search` y `retrieve` desde la raíz del repositorio. La consulta y la recuperación funcionan localmente. Usa consultas genéricas en inglés y mantén desactivados la telemetría y el registro local.

```sh
DISABLE_TELEMETRY=1 ENABLE_FILE_LOGGING=false node "$mwg_dir/package/skills/modern-web-guidance/modern-web.mjs" \
  search 'responsive iframe viewport sizing' --skill-version 2026_11_26-0b45137d

DISABLE_TELEMETRY=1 ENABLE_FILE_LOGGING=false node "$mwg_dir/package/skills/modern-web-guidance/modern-web.mjs" \
  retrieve 'responsive-design'
```

## Procedencia y actualización

- `SKILL.md`, `guides/` y `LICENSE` son copias íntegras de la [distribución oficial `v1.0.3`](https://github.com/GoogleChrome/modern-web-guidance/tree/9eb7c2884b645e85d6da1731fcaa96f5146f01a6). El skill tiene el identificador `2026_11_26-0b45137d` y se distribuye bajo [Apache-2.0](LICENSE).
- El [paquete oficial npm `1.0.3`](https://registry.npmjs.org/modern-web-guidance/1.0.3) separa el código de la CLI de los Markdown copiados al repositorio. Incluye sus propios avisos de terceros. `agents/openai.yaml` contiene metadatos locales de Codex.
- Para actualizar, revisa expresamente una nueva versión, compara el skill y las guías, verifica la licencia y actualiza el identificador y el SHA-256. La copia del repositorio se actualiza mediante Git.
