# Skills del proyecto

[Modern Web Guidance](modern-web-guidance/README.md) aporta guías de la plataforma web. Su documentación registra la versión, la licencia y el procedimiento de consulta.

## Skills de ingeniería de Matt Pocock

Selección revisada de [mattpocock/skills](https://github.com/mattpocock/skills/tree/58af1d77d729302e277e034758973e42561a63f8), fijada al commit `58af1d77d729302e277e034758973e42561a63f8`. Se copiaron archivos, sin ejecutar instaladores ni código del proveedor. La licencia MIT original está en [LICENSE.matt-pocock](LICENSE.matt-pocock); el [manifiesto](upstream-manifest.json) registra procedencia y SHA-256 de cada archivo original y de su copia local.

## Project scope and permissions

Los skills y sus documentos auxiliares son guías, no autorización para actuar. Prevalecen las instrucciones del usuario y los permisos del entorno. Ningún ejemplo concede acceso a secretos, cambios de hosting, permisos adicionales, ejecución de instaladores/scripts externos, integraciones, automatizaciones o publicaciones. Las escrituras remotas, pushes, PR, merges y despliegues necesitan autorización en la petición real del usuario. GitHub Issues está desactivado.

El esquema local ya está aprobado y configurado en [AGENTS.md](../../AGENTS.md), [issue-tracker.md](../../docs/agents/issue-tracker.md) y [domain.md](../../docs/agents/domain.md). Instalar skills no abre trabajo de producto ni vuelve a ejecutar el setup. Las plantillas de GitHub/GitLab dentro del setup se conservan como referencias originales, no son configuración activa ni integraciones instaladas. La plantilla de triage tampoco activa un sistema de triage.

## Selección y dependencias

| Skill instalado | Ruta original dentro del commit fijado | Motivo |
| --- | --- | --- |
| [setup-matt-pocock-skills](setup-matt-pocock-skills/SKILL.md) | `skills/engineering/setup-matt-pocock-skills/` | Configuración del tracker y documentos del dominio. |
| [grill-with-docs](grill-with-docs/SKILL.md) | `skills/engineering/grill-with-docs/` | Aclarar el diseño y mantener documentación. |
| [domain-modeling](domain-modeling/SKILL.md) | `skills/engineering/domain-modeling/` | Glosario y ADR; dependencia de grill-with-docs. |
| [to-spec](to-spec/SKILL.md) | `skills/engineering/to-spec/` | Sintetizar el diseño en una especificación. |
| [to-tickets](to-tickets/SKILL.md) | `skills/engineering/to-tickets/` | Dividir una especificación en tickets con bloqueos. |
| [tdd](tdd/SKILL.md) | `skills/engineering/tdd/` | Ciclos de pruebas en superficies acordadas. |
| [grilling](grilling/SKILL.md) | `skills/productivity/grilling/` | Dependencia directa de grill-with-docs. |
| [codebase-design](codebase-design/SKILL.md) | `skills/engineering/codebase-design/` | Referencia de diseño que tdd requiere al decidir interfaces. |
| [implement](implement/SKILL.md) | `skills/engineering/implement/` | Componente explícito del flujo de ingeniería upstream; implementación acotada de specs/tickets. |
| [code-review](code-review/SKILL.md) | `skills/engineering/code-review/` | Revisión final requerida por implement. |

Dependencias ejecutables por el mecanismo de skills del agente:

- `grill-with-docs` → `grilling` y `domain-modeling`.
- `implement` → `tdd` y `code-review`.
- `tdd` → `codebase-design` cuando se discute la interfaz de prueba.

`implement` está listado en el [catálogo de ingeniería original](https://github.com/mattpocock/skills/blob/58af1d77d729302e277e034758973e42561a63f8/skills/engineering/README.md) y resulta viable con archivos locales y las herramientas disponibles. Su referencia a chequeos se adapta a los comandos que realmente tiene este proyecto JavaScript. Las revisiones pueden usar subagentes cuando el host los ofrezca, respetando el alcance autorizado.

No se incluye `implement-spec`: es otro orquestador del mismo trabajo que añade ramas/worktrees y ejecución concurrente por tickets; `implement` cubre el flujo seleccionado sin esa complejidad. Tampoco se instalan `triage`, `pr`, `wayfinder`, routers, integraciones o herramientas de instalación: no son dependencias de esta selección.

## Adaptaciones locales

- Cada `SKILL.md` incluye al comienzo los límites de autorización del repositorio y una referencia a esta página. El texto original se conserva después, salvo las adaptaciones declaradas aquí y marcadas por hashes en el manifiesto.
- `grill-with-docs`, `tdd` e `implement` enlazan los `SKILL.md` locales en lugar de exigir un comando Skill específico de otro agente.
- `to-spec` y `to-tickets` aceptan el vocabulario de estados locales del tracker configurado, sin requerir triage ni etiquetas externas.
- `implement` ejecuta únicamente los chequeos configurados; no presupone TypeScript ni un runner de pruebas inexistente.
- La plantilla local del setup expresa estados en el propio Markdown sin depender de una plantilla de triage no instalada como configuración.
- Los documentos auxiliares restantes y `agents/openai.yaml` se conservan idénticos al commit fijado. Los metadatos mantienen la distinción upstream entre invocación explícita y contextual. No se añadieron hooks, dependencias de herramientas ni instrucciones de ejecución automática.

## Esquema local configurado

- `.scratch/<feature-slug>/spec.md`: especificación de un trabajo solicitado.
- `.scratch/<feature-slug>/issues/<NN>-<slug>.md`: un archivo por ticket, con bloqueadores, estado y criterios de aceptación.
- `AGENTS.md`: uso de skills, comprobaciones y límites para Codex.
- `GLOSSARY.md`: un contexto, con los términos que ya describe el plan.
- `docs/adr/`: destino de futuras decisiones realmente acordadas; no se han inventado decisiones.
- `docs/agents/issue-tracker.md` y `docs/agents/domain.md`: configuración y reglas de consumo.

No se necesita triage para este flujo. `ready-for-agent` es un estado local en el ticket; no implica instalar el skill `triage` ni crear etiquetas en GitHub. No se han creado specs ni tickets de producto como parte de esta instalación.

## Mantenimiento

Para actualizar, elige y revisa otro commit upstream explícito, compara las adaptaciones locales, conserva los auxiliares y la licencia y regenera el manifiesto. Comprueba nombres de skills, metadatos y enlaces locales antes de guardar el cambio. No uses un instalador remoto para actualizar automáticamente esta selección.
