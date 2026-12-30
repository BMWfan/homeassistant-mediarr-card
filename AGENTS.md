# Development environment

For implementation tasks use the [shared ADF skill](.agents/skills/adf/SKILL.md)
and the pinned native session launcher. Apply the same checks to every coding
agent. Record any unavailable native steps and retain all project gates.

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

## Agentic development

Follow the [framework instructions](.github/copilot-instructions.md) and
[project guide](docs/AGENTIC-DEVELOPMENT.md). Work on an isolated branch,
open a draft PR and record acceptance criteria, verification and independent
review there. Merge, publication and deployment each require explicit owner
approval. Keep CI and release workflows unchanged unless explicitly in scope.

## Mediarr Card requirements

Use the synthetic Home Assistant/browser workflow documented in `dev/README.md`
for UI and state-transition changes. Do not build or change the distributable
bundle unless the requested change requires it. Preserve frontend/backend
compatibility, product behavior, security policy, dependencies, CI, release
workflows, and shipped artifacts unless explicitly in scope. Never expose or
persist credentials, local Home Assistant authentication or storage, customer
data, or raw logs containing sensitive information.
State the required frontend and backend versions and services.

### Iterating on a UI design

When the owner is still deciding how a UI should look or feel, keep the design
round in one isolated draft PR. Use a short running note in the issue or PR:
what are we trying, and what should the owner see or be able to do? Revise
that note as the design changes.

Check each experiment according to its effect. For a change to banner fade
duration, inspect the transition in the UI. For a change to hover, focus, or
tap behavior, test the affected input methods. If an experiment changes cache
retention, resource use, or an action such as submitting a media request,
check that behavior and its risks during the experiment.

When the owner confirms the design, record the accepted behavior and criteria
in the issue or PR. Complete one final review of the whole change: regression and
accessibility checks, HACS build verification, and independent AI review.
Design acceptance settles what to ship. Publishing a prerelease, deploying,
and merging still require their respective explicit owner approvals.

## Process-only change exception (owner-approved, 2026-11-18)

Changes exclusively to development methodology, agent instructions, internal documentation, or development-only tooling may merge **without a developer prerelease** if they do not modify runtime or shipped artifacts, dependencies, configuration, CI/release workflows, or deployment behavior. Classify based on the complete diff, not the PR label. Applicable repository instructions, independent AI review, passing relevant CI and explicit owner merge approval remain mandatory. Functional or release-affecting changes retain the prerelease-first policy. This exception never authorizes an automatic release, bypass of branch protection, or deployment. If a push-to-default-branch workflow could publish a release, verify and prevent that side effect before merging; otherwise keep the PR open.

## Ralph missions

For an explicit issue implementation request, the top-level coordinator
must launch the [verified runner](docs/ralph/README.md#assigned-issues)
when the ADF procedure selects Ralph and all checks permit it. Other missions
require a separately authorized operator launch outside the coding session.
Codex is the default. Workers never launch agents. Preserve all project
review, publication and release boundaries.

## Explicit issue assignments

For “Bearbeite Issue #42” or equivalent implementation requests, select the
route using [the shared ADF skill](.agents/skills/adf/SKILL.md#assigned-github-issues).
Issue creation alone is passive. See [the issue procedure](docs/ralph/README.md#assigned-issues).

## Dependabot updates (owner-approved, 2026-12-30)

The owner authorized unattended merges of Dependabot pull requests. This is the
only exception to the merge approval rules in this file, and such a merge needs
no developer prerelease. All of these conditions must hold:

- `dependabot[bot]` opened the pull request, and its branch holds only
  Dependabot's commits and merges of the default branch.
- It is a patch or minor update. Judge an image digest by the version behind it.
- Every check on the current head finished without a failure, and at least one
  successful check exercises the changed files. A skipped check proves nothing.
- The old version is not pinned on purpose, for example by a recorded
  measurement, a test or a documented runtime version.
- The merge cannot publish a release or start a deployment.

Merge exactly the checked head commit. Anything else, and every major update,
goes to the owner with a recommendation. Releases and deployments always keep
their separate approval.
