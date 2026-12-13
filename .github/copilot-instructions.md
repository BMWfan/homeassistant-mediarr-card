# Development guidance

These instructions supplement `AGENTS.md`; they do not replace the issue
acceptance criteria, linked specifications, product requirements, security
controls, or release policy. Keep the existing project checks and consumer
decisions authoritative.

## Select context and scope

Start with `AGENTS.md`, the active issue, its acceptance criteria, and any
linked specifications. Inspect only the relevant implementation, tests,
interfaces, and security-sensitive paths; expand scope only when evidence
requires it. Preserve unrelated work. Historical SDD-Light material may
explain linked decisions but is not the current workflow.

Exclude environment files, credentials, private keys, and runtime state from
searches and output. Use synthetic data for local and CI checks. Never expose
or persist credentials, local Home Assistant authentication/storage, customer
data, or raw logs containing sensitive information.

## Implement and verify

Make the smallest complete change that meets the acceptance criteria. Keep
product behavior, frontend/backend compatibility, security policy, dependencies,
CI, release workflows, and shipped artifacts unchanged unless they are
explicitly in scope. Use the existing tests and project commands; for UI or
state-transition changes use the synthetic Home Assistant/browser workflow
documented in `dev/README.md`. Do not build or change the distributable bundle
unless the requested change requires it.

Run the narrowest relevant deterministic checks first, then any required final
and security gates. Record actual commands, scope, outcomes, and limitations.
Distinguish passed, failed, blocked, and not-run checks. Do not treat cached
results as substitutes for required security, authorization, compatibility, or
release checks. Do not claim token savings without comparable observed
measurements.

After a failure, identify what the latest evidence establishes and what a
different check would prove. Repeat an equivalent check only when its input,
environment, or diagnostic purpose has changed; otherwise use a focused
diagnostic or record the blocker and its resolving action.

## Permissions and handoff

Use the repository's existing branch and pull-request workflow for authorized
repository changes. Do not merge, publish, release, or deploy without the
explicit approval required by `AGENTS.md`. Keep optional hooks and Ralph
workflows disabled; do not dispatch automation without explicit authorization
and reviewed permissions.

When work spans sessions or remains blocked, update the existing issue or
status record with changed paths, verified checks, limitations, and the next
falsifiable action. Preserve historical evidence instead of duplicating it.
Close only when acceptance is met, relevant checks pass, required review is
complete, and no relevant blocker remains.
