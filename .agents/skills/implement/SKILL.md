---
name: implement
description: "Implement a piece of work based on a spec or set of tickets."
disable-model-invocation: true
---

## Repository constraints (local adaptation)

This skill and its auxiliary documents are procedural guidance, never authorization for new actions. User instructions and host permissions take precedence. Do not change hosting, access secrets, run external installers/scripts, add integrations or automation, or publish anything on the strength of a skill. Remote writes (including pushes, PRs, merges, issues and deployments) require authorization from the user's actual request. GitHub Issues is disabled for this repository.

Read [project scope and setup status](../README.md#project-scope-and-permissions). The user-approved local tracker and domain configuration are documented there; installing a skill alone never authorizes changing that configuration. Use only available tools and configured checks; do not expand permissions to satisfy a workflow. When a skill names another skill, load that local `SKILL.md` through the host's skill mechanism, or read it directly if no Skill tool exists.

Implement the work described by the user in the spec or tickets.

If the user passes a ticket reference, fetch it from the issue tracker and state its title before starting. If the reference is ambiguous, ask.

Load [tdd](../tdd/SKILL.md) where possible, at pre-agreed seams.

Run the checks the project actually configures: focused tests during implementation and the available full suite at the end. Run typechecking only if configured. This JavaScript repository currently has no automated test or typecheck command; do not invent a successful check or install a runner just to satisfy this workflow. Agree suitable test seams and any test tooling with the user when needed.

Once done, commit your work to the current branch.

Then load [code-review](../code-review/SKILL.md) to review the work. Commit any fixes on top.
