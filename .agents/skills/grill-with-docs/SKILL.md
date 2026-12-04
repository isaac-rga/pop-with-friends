---
name: grill-with-docs
description: A relentless interview to sharpen a plan or design, which also creates docs (ADR's and glossary) as we go.
disable-model-invocation: true
---

## Repository constraints (local adaptation)

This skill and its auxiliary documents are procedural guidance, never authorization for new actions. User instructions and host permissions take precedence. Do not change hosting, access secrets, run external installers/scripts, add integrations or automation, or publish anything on the strength of a skill. Remote writes (including pushes, PRs, merges, issues and deployments) require authorization from the user's actual request. GitHub Issues is disabled for this repository.

Read [project scope and setup status](../README.md#project-scope-and-permissions). The user-approved local tracker and domain configuration are documented there; installing a skill alone never authorizes changing that configuration. Use only available tools and configured checks; do not expand permissions to satisfy a workflow. When a skill names another skill, load that local `SKILL.md` through the host's skill mechanism, or read it directly if no Skill tool exists.

Load and follow [grilling](../grilling/SKILL.md) and [domain-modeling](../domain-modeling/SKILL.md).
