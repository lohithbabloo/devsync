# DevSync project log

## 2026-12-31 · Architecture and release planning · UTC+05:30

**Decided.** DevSync will own authentication and repository access in a modular backend. Authify remains an independent learning and security project with its own PostgreSQL database. This supersedes both the Authify-hosted catch-up proposal and today's earlier plan for runtime identity calls. See the [architecture record](docs/architecture.md). Revisit shared identity if Incident Lens needs it.

**Open.** The owner will review Spring Session JDBC before choosing between server-side sessions and JWTs with refresh rotation. GitHub App registration, database hosting, Java 25 and AI deployment remain open.

**Verification.** Revisited the [release checklist](docs/deployment-readiness.md) at DevSync 6aa59ef, Authify dfceb33 and AiService fffabce with existing local overrides. Both web builds passed. DevSync passed 65 tests. Authify web had no tests. Authify offline Maven retry passed 48 with two PostgreSQL suites skipped. AiService default offline test failed on Surefire 3.5.6 and 3.5.4 reproduced the missing AiOperation bean. No deployment, runtime source edits or live provider checks.

**Design review.** Compared keeping the existing GitHub grant behind an Authify adapter with independent GitHub App authorization. Proposed [graph-assisted AI summaries](docs/personalized-catch-up.md#optional-ai-change-summaries) for change impact, independent of login. Neither design has been implemented.

**Next step.** Review the session options before implementing authentication. Then test repository access with two owners, a revoked grant and paginated history. The current web client still depends on Authify.

## 2026-12-30 · End of day · Local time UTC+05:30

**Phase 1 is in planning.** The current application still provides repository browsing, commit inspection and optional summaries. Personalized catch-up has no implementation yet.

### Changes

- Added the [product brief](project.md) and [personalized catch-up plan](docs/personalized-catch-up.md). Defined a manual review checkpoint, complete default-branch history, explainable ranking and recovery when history changes.
- Reviewed the DevSync web flow at `6aa59ef` and Authify's GitHub and session integration at `dfceb33`. Limited the Citadelius comparison to the opening README overview.
- Created this daily log and configured **DevSync daily project state**, a device-only Codex automation scheduled daily at 23:55 India time (UTC+05:30). No application changes, migrations or commits.

### Verification

The originating chat verified that the schedule is active. The first automated run reviewed both DevSync chats and all three local repositories. It found no further DevSync code changes or commits.

Checked the proposed integration points against the dashboard, protected routes, API client, commit screens and Authify controller, service, DTOs and provider model. All 15 Markdown links, the JSON example, scoring calculations and whitespace checks passed. The DevSync working tree contained only the three new documents. No build or runtime tests were run for this documentation-only change. Provider pagination and completeness guarantees remain to be tested.

### Decisions pending

The owner will choose the deployment boundary, data store and isolation, sync strategy, review semantics, scoring defaults and retention. The plan recommends evaluating a module within Authify first. A dedicated Spring Boot service with PostgreSQL remains an option if identity and product workloads need separate ownership.

### Risks and next step

The existing GitHub client assumes the signed-in user owns the repository and requests ten commits. This can misidentify organization repositories and miss history. Incomplete file lists, rewritten branches and stale access could also produce misleading results. Shared deployment could expose login traffic to heavy sync workloads.

**Next step** — Review the [owner decisions](docs/personalized-catch-up.md#owner-decisions), then validate repository identity and complete SHA coverage on a controlled merge history before implementing ranking.

## Daily maintenance

At each run, skip days with no verified new work. Merge late changes into the entry for the date they occurred in India, creating it if needed. Keep one entry per date, newest first. Preserve earlier work and avoid repeating checks as new.

Include the local offset, changes, checks actually run and their outcomes, unresolved risks, decisions with rationale and one concrete next step. Separate proposals from shipped work and link relevant evidence. Keep credentials, private repository content and personal data out of this log.
