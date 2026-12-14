# Development environment

## Release policy

- Publish a HACS-installable developer prerelease from the working branch before
  any stable release or merge to main. Use a version such as `0.5.1-dev.1`, set
  GitHub `prerelease: true` and `make_latest: false`, and verify the tagged bundle.
  Before publication, check that the proposed tag equals `v` plus the candidate
  commit's package version and that its bundled editor build matches that version.
- Wait for the user's explicit approval after testing that developer version
  before merging to main. Earlier general merge/deployment authorization does
  not override this requirement. Do not modify existing stable tags/releases.
- Apply this sequence to paired sensor-integration changes as well.

Use the existing checkout; cloud tasks are isolated already. Do not create a Git
worktree unless the user explicitly requests one. See `dev/README.md` for the
local Home Assistant environment, requirements, overrides and test scope.

- Install/refresh: `bash dev/setup.sh`.
- Start and check authenticated API/sensor readiness: `bash dev/start.sh`.
- Test real Home Assistant rendering and state transitions: `bash dev/test.sh`.
- On cloud machines with Chromium installed, set `CHROMIUM_PATH=/usr/bin/chromium`
  for setup and tests. Otherwise setup installs Playwright's pinned Chromium.
- Use synthetic data only; never require production credentials for these tests.
- Runtime state, local test credentials, screenshots and dependencies are ignored.
  Never print or commit `dev/.runtime/local-auth.json` or HA storage files.
- Build script `scripts/build-single-file.sh` writes the tracked release bundle;
  `dev/setup.sh` instead builds in a temporary directory for safe development.
- Restart services after restoring a cloud snapshot and require actual test PASS;
  container health alone does not validate the card.
- Tests cover original Plex rendering, fullscreen overlay lifecycle, responsive
  library layout and source merging/classification. Request tests mock Mediarr
  service calls; they do not validate a real Radarr/Sonarr connection.
- Unified overlay data/rendering lives in media-library.js. Update the module
  list in scripts/build-single-file.sh when adding bundle modules.

## Project workflow

Follow the active task's issue, acceptance criteria, and linked specifications
alongside this file and [`.github/copilot-instructions.md`](.github/copilot-instructions.md).
The former SDD-Light process in [`.github/SDD-LIGHT.md`](.github/SDD-LIGHT.md)
is retained for historical specifications, not as the active workflow. Keep
using project-owned specification artifacts where they are applicable. Preserve
the development, testing, and safety requirements above. Do not edit CI or
release workflows unless the issue explicitly requires it.

## Token-efficient development

Use scoped context and compact handoffs. Locate relevant files before reading
large content, and never trade test coverage or security for fewer tokens.
Record token savings only when comparable measurements are actually available;
otherwise report them as unmeasured. No external memory service is required.

## Reflexion Engine (pilot)

The repository-local helper at [`.github/reflexion/`](.github/reflexion/README.md)
is retained as separate adapter evidence for the existing pilot. It is not part
of the active development workflow; do not retrieve or promote lessons unless a
task explicitly requires that helper. Its tests and evidence remain distinct
from product security checks and do not authorize CI, release, deployment, or
merge changes.

## Process-only change exception (owner-approved, 2026-11-18)

Changes exclusively to development methodology, agent instructions, internal documentation, or development-only tooling may merge **without a developer prerelease** if they do not modify runtime or shipped artifacts, dependencies, configuration, CI/release workflows, or deployment behavior. Classify based on the complete diff, not the PR label. Applicable repository instructions, independent AI review, passing relevant CI and explicit owner merge approval remain mandatory. Functional or release-affecting changes retain the prerelease-first policy. This exception never authorizes an automatic release, bypass of branch protection, or deployment. If a push-to-default-branch workflow could publish a release, verify and prevent that side effect before merging; otherwise keep the PR open.
