# Issue tracker: Markdown local

Las especificaciones y los tickets de este repositorio viven en `.scratch/`. Esta elección fue aprobada por Isaac. GitHub Issues está desactivado: no usar `gh issue`, crear etiquetas externas ni habilitar un tracker remoto.

## Convenciones

- Una carpeta por trabajo solicitado: `.scratch/<feature-slug>/`.
- Una especificación en `.scratch/<feature-slug>/spec.md`.
- Un archivo por ticket en `.scratch/<feature-slug>/issues/<NN>-<slug>.md`, numerado desde `01` con los bloqueadores primero. No juntar todos los tickets en un solo archivo.
- Una línea `Status:` cerca del principio expresa el estado local. `ready-for-agent` significa especificado y listo para trabajar; no es una etiqueta remota ni autoriza empezar sin una petición de implementación.
- Usa `Status: in-progress` al tomar un ticket y `Status: resolved` al completarlo y verificar sus criterios. Si está bloqueado, anota el motivo y conserva sus dependencias.
- `Blocked by:` enumera números/títulos o rutas de tickets que deben estar resueltos primero; usa `None` cuando no hay bloqueos. No empezar un ticket si algún bloqueador sigue abierto.
- Comentarios e historial se añaden al final bajo `## Comments`. Al resolver, registra qué se verificó y una referencia al commit si existe.

## Interpretación de los skills

Cuando un skill diga **publicar en el tracker**, significa escribir los archivos locales correspondientes dentro del trabajo autorizado. No significa publicar a GitHub, hacer push, abrir un PR ni desplegar.

Cuando diga **consultar un ticket**, lee el archivo indicado y su sección de comentarios. Si la referencia es ambigua, aclara cuál es antes de modificarlo.

`to-spec` y `to-tickets` usan `ready-for-agent` como estado local. No hay skill `triage` instalado, ni mapa de etiquetas, ni archivo `triage-labels.md` requerido. No añadas un proceso de triage para poder usar estos flujos.

Conserva las aprobaciones de puntos de prueba y desglose que pide cada skill. No abras tickets de producto como efecto de instalar o configurar los skills.
