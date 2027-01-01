# Personalized catch-up · Phase 1

**Updated 31 December 2026.** Authify OIDC, the DevSync BFF, separate JDBC sessions and the read-only GitHub App are accepted. See the [integration plan](authify-devsync-implementation.md). Ranking, retention and route details are proposed.

## Outcome and scope

A signed-in developer can review the changes that reached one GitHub repository's default branch since their last explicit review, understand which changes overlap their work and resume across devices. The unit of review is a commit SHA. The unit of progress is the entire displayed range for one account, repository and branch.

Include paginated repository discovery, history and changed paths, contribution-based familiarity, manual follows, reversible feedback and an unfiltered view. Keep existing commit browsing and on-demand summaries separate. Exclude arbitrary branch selection, live PR analysis, dependency inference, cross-repository scoring, team dashboards, notifications, background polling and AI generation or embeddings. Never use the feed to evaluate developer performance.

## Starting point in the code

| Evidence | Consequence for implementation |
| --- | --- |
| [Dashboard](../web/src/features/dashboard/Dashboard.jsx) fetches `/api/v1/github/repos`, filters locally and links by name. [App](../web/src/app/App.jsx) and [Workspace](../web/src/common/Workspace.jsx) match name-based commit routes. | Add a separate protected `/repositories/:repoId/catch-up` route, owner/name labels and matching breadcrumbs. Keep old links working. Make search coverage clear while repository pages load. |
| [CommitPage](../web/src/features/commits/CommitPage.jsx) gets a list and posts selected SHAs. [CommitDetails](../web/src/features/commits/CommitDetails.jsx) posts a SHA and can display patches. | Reuse presentation where useful. Load catch-up details by repository ID and full SHA. Avoid sending the entire window to the existing summary flow. |
| [ApiClient](../web/src/app/ApiClient.js) targets Authify with credentials, CSRF handling, recovery and a 30-second timeout. | Use bounded requests and resumable work. Replace [browser refresh](authentication-recovery.md) with same-origin session handling. Preserve CSRF, safe return paths and request cancellation. |
| Authify, under `userloginservice/src/main/java/learning/project/userloginservice/` in the sibling checkout, injects the principal in `controller/GithubController.java`. `service/GithubService.java` uses the account's GitHub username as owner, requests ten commits and does not page the repository list. | Resolve the actual owner and default branch, including organizations. Adapt the existing client inside DevSync through typed operations for pages, status and rate limits. Keep permission checks server-side. |
| Authify's `dto/GithubRepoDto.java` has id, name and description. `dto/CommitDto.java` has SHA, commit and files. `model/OAuthProvider.java` holds the provider identity and encrypted credential. | Add separate versioned projections for repository metadata, parent SHAs, linked numeric GitHub author ID and file coverage. Verify provider ID mapping against the connected GitHub account. Adapt the [existing credential protections](github-token-protection.md) with DevSync-owned keys. |

## What the developer experiences

1. **Choose a repository.** Sign in through the existing flow. On the dashboard distinguish `team/api` from `me/api`. Open Catch up. Show the resolved default branch. An empty repository has no head and no review action.
2. **Start deliberately.** With no checkpoint, show up to 30 recent reachable commits, clearly labeled as a preview with its actual count and head. Offer file and directory follows. A new contributor with no matches sees newest first. Offer **Start here** with a confirmation that earlier history, including anything outside the preview, will be excluded going forward. Leaving preserves the uninitialized state.
3. **Return.** Show the reviewed SHA, captured head, branch, sync status and count when known. Opening, refreshing, switching tabs or viewing a detail never changes progress. A verified equal head shows “You're caught up” with the checked time.
4. **Triage.** The ranked view leads with matches and explains each using a path and evidence. All changes shows the same commits newest first, including the developer's own commits, merges and zero scores. Show partial results with coverage and a retry action. Never present an unknown count as zero.
5. **Inspect and correct.** Expand a commit to inspect changed paths, status and source link. Follow or unfollow an exact file or directory. Mark a suggestion useful or less relevant, or undo. Explain how the order changes. Preserve the reader's place by SHA when refreshing the order.
6. **Finish.** **Mark reviewed through <short SHA>** confirms the entire range, including unopened items and other pages. Show the count. Persist the full captured SHA only after confirmation. If newer commits arrive, leave them for the next review. If another tab advanced progress, reload without overwriting it.
7. **Recover.** For changed default branches or confirmed divergent history, explain why the old baseline cannot be reused. Show old and proposed new references and require a separate, explicit restart. For expired sessions, reconnect or sign in, then revalidate access before resuming. Never interpret a transient error as a rewrite.

## Owner decisions

The first two rows record accepted decisions. See the [architecture record](architecture.md) for rationale, open questions and migration checks.

| Choice | Recommendation and benefit | Alternative and cost |
| --- | --- | --- |
| Runtime and ownership | **Decided.** Authify verifies identity and owns SSO. DevSync owns its local session, GitHub App, onboarding, review state, ranking and feedback. | Coordinate central logout across independent sessions. Keep identity checks outside per-commit loops. |
| Persistence | **Decided.** Authify owns authify_db and DevSync owns devsync_db with independent credentials, migrations, grants and pools. Reference accounts by opaque ID. | No shared database or cross-service table access. Hosting on separate instances versus one cluster remains open. |
| Fetch strategy | User-triggered, bounded batches with durable continuation and short-lived per-user staging. Limits idle calls and avoids a queue. Large ranges take several requests. | A worker or webhooks can improve freshness at the cost of delivery, reconciliation and credential lifecycle work. Shared repository caches reduce calls but complicate isolation. |
| Review semantics | Include every newly reachable commit and use one manual head checkpoint. This preserves merged side histories but may show a merge alongside its children. | First-parent history is quieter but hides individual merged commits. Per-item read state adds flexibility and makes gaps harder to reason about. |
| Personalization | Start with transparent fixed weights and item-level feedback. Easy to reproduce, with limited generalization. | Learning preferences across paths may reduce repeated corrections but needs decay rules and evaluation. Keep explicit follows authoritative. |
| Initial history and retention | A 30-commit preview, 90-day familiarity horizon and 24-hour staging lifetime bound initial work and storage. Validate these defaults with pilot users. | A selected historical baseline supports longer absences on first use but adds paging and confirmation complexity. Shorter retention reduces exposure and increases refetches. |

### Integration contract

- **Identity.** Resolve the local developer through the verified Authify issuer and subject. Enforce revocation and verification deadlines before serving protected results. Never share session tables.
- **Expired session.** When recovery is unavailable, preserve the validated destination, show the DevSync sign-in button and resume only after explicit sign-in and an access check. A temporary outage should offer retry.
- **Repository access.** Use the connected GitHub account and current repository permissions for each operation. Do not infer access from a username or installation alone. Keep credentials out of browser responses, session claims, logs, queues and AI inputs.
- **Lifecycle.** Test session logout separately from provider disconnection. Stop sync and purge inaccessible data on confirmed access loss. Ignore late results from invalidated connections.
- **Work limits.** Bound page size, provider calls, time and concurrency. Fetch patches on demand. Measure database contention and login latency during sync. Core catch-up makes zero AI calls.

### Optional AI change summaries

Keep summarization independent of authentication and core review. DevSync determines the authorized range and computes the net diff between pinned revisions. Capture intermediate commits separately, including reversions. Start with subjects, changed symbols, selected hunks and linked tests. Label missing patches and incomplete coverage.

For impact explanations, compare a diff-only baseline with one-hop reverse references. Parse changed definitions at both revisions to handle removed exports. Index typed edges by repository ID, revision, source symbol, relation, target and file location in DevSync PostgreSQL. Traverse callers and importers with a visited set, depth and evidence budget. A reference indicates possible impact. Require stronger evidence before claiming a failure.

After permission checks and consent DevSync supplies AiService with a small evidence set and stable citation IDs. AiService returns what changed, possible impact, evidence IDs and unknowns. Validate citations against the supplied evidence and recheck access before displaying cached results. Never send tokens or let the model issue unrestricted repository queries. Measure grounded claims, missed consumers, false alerts, latency and cost before adding deeper traversal or a separate graph store.

## Data flow and correctness

1. Resolve the authenticated account and current GitHub connection. Page accessible repositories and map immutable repository ID to current owner, name and default branch. Recheck the ID after a rename or transfer. Capture head **H** once and read checkpoint **B** plus its version. Use full SHAs for all comparisons.
2. Create or resume a snapshot scoped to account, connection, repository, branch, B and H. Capture a server timestamp and ranking version. For initialization page recent history pinned to H. For a return, compute **ancestors(H) minus ancestors(B)**, including each tip in its own set. Never stop simply because B appeared on one page. A merged commit authored before B may still be new.
3. Prototype paginated base-to-head comparison with immutable SHAs. Require proof that B is an ancestor, a consistent expected commit count and exhaustive pagination. Validate these properties against fixtures before relying on the adapter. Deduplicate by SHA. If comparison cannot prove completeness, use a bounded, resumable parent walk of both graphs with visited sets or leave the range incomplete. Do not use timestamps as ancestry. A missing object alone is ambiguous. Recheck access and distinguish confirmed divergence from unavailable history.
4. For each unique candidate fetch changed-file pages separately, including previous paths for renames. A range-wide file list cannot attribute paths to commits. Store metadata only. Track missing pages and provider truncation explicitly. If completeness cannot be established, offer source inspection and keep review disabled. Never silently discard a large commit.
5. Build familiarity separately from recent default-branch contributions pinned to H. Page linked-author history and verify numeric author identity. For each path retain the latest qualifying touch and its SHA, excluding the candidate itself when scoring. Keep the two most recent distinct touches per path to support that exclusion. Use the same rule for directory evidence. If this optional history is incomplete, label ranking provisional and offer retry. Range coverage is independent of familiarity.
6. Stage each batch and its continuation atomically. Start with at most four concurrent provider reads per account and a ten-second request budget. Persist pending work before yielding. Honor rate-limit reset or retry hints, back off on transient errors and cap retries. Resume the same pinned snapshot, ignoring duplicate pages. Expired snapshots rebuild from B. Never advance B on sync.
7. Publish a complete range only when membership and all required file pages are verified. Recheck branch and reachability of H from the live tip before review. A fast-forward is safe. Block on uncertainty or divergence. Atomically compare the expected checkpoint version and B, then write H and increment the version. A repeated identical request returns its prior result. No operation may move another user's checkpoint.

## Proposed storage contract

Let **S** mean the composite key (DevSync developer ID, linked GitHub account ID, GitHub repository ID). Derive the first two from the verified session and connection. Use provider IDs as decimal strings on the wire, full opaque SHA strings, UTC timestamps and case-sensitive repository-relative paths. Every child lookup must enforce its parent scope.

| Relation | Key and important fields |
| --- | --- |
| repository_access | S primary key, owner, name, default_branch, last_verified_at. Metadata alone never grants access. |
| review_checkpoint | S + branch primary key, reviewed_sha, reviewed_at, version. Missing row means first use. Use a unique insert for initialization. |
| snapshot | S + snapshot_id, branch, base_sha nullable, head_sha, checkpoint_version, mode, captured_at, status, expected_count, range_complete, familiarity_complete, ranking_version, preference_version, expires_at. |
| sync_work | Snapshot key + operation + object + page, state, opaque continuation, attempt_count, retry_at. Enforce uniqueness and lease active work. |
| snapshot_commit | Snapshot key + SHA, parent SHAs, linked author ID nullable, committed_at, subject, files_complete, score, reason codes and evidence paths. Index by snapshot, score, time and SHA. |
| changed_path | Snapshot commit key + path, previous_path nullable, status. Index both path columns for rename matching. |
| familiarity | Snapshot key + kind + path + source SHA, touched_at. Keep at most two distinct sources per path. |
| follow | S + kind + path, created_at. Kinds are file and directory. |
| feedback | S + SHA, vote, updated_at. One replaceable vote per commit. |
| preference_state / review_request | S maps to a preference version. S + idempotency key maps to request fingerprint, result and expiry for review retries. |

Delete snapshot children on expiry. Keep checkpoints and follows until reset, removal or disconnect. Propose expiring feedback after 90 days and review receipts after 24 hours. Test migrations, unique constraints and cleanup on the selected database.

## Proposed HTTP contract

Use a new prefix `/api/v1/catch-up`. Below, `R` expands to `/repositories/{repoId}`. All requests require a session. Mutations also require CSRF protection. No request accepts an account ID, arbitrary upstream URL or token. Use opaque cursors bound to scope, view, snapshot and preference version. Default to 25 results, maximum 100.

| Method and suffix | Behavior |
| --- | --- |
| GET /repositories?cursor=… | Return items with id, owner, name, defaultBranch and nextCursor. |
| POST R/snapshots | Resolve the live default branch and create or reuse a snapshot. Return 202 while working, 200 when ready. |
| POST R/snapshots/{id}/continue | Process another bounded batch, respecting retryAt. The server owns continuation state. |
| GET R/snapshots/{id}?view=ranked&cursor=… | Return the envelope below. Accept view=all for chronological order. |
| GET R/snapshots/{id}/commits/{sha}?cursor=… | Require snapshot membership. Return paged paths, previous paths, status and validated source link. |
| GET R/follows | List current follows with pagination. |
| POST R/follows and DELETE R/follows/{followId} | Upsert {kind,path} under the unique scope constraint and return a server-assigned followId. DELETE removes that follow within the same scope. |
| PUT or DELETE R/feedback/{sha} | PUT accepts {snapshotId,vote} with useful or less_relevant for a member SHA. DELETE clears the user's vote. Recompute ordering and invalidate stale cursors on preference changes. |
| POST R/reviews | Require an Idempotency-Key and {snapshotId,expectedVersion,expectedBase,headSha,action}. Actions are initialize, review and restart. Restart also requires priorBranch, priorVersion and explicit confirmation. Validate both prior and target state, then update the active review branch transactionally. Return reviewedSha, branch, version and reviewedAt. |
| DELETE R/data | Confirm removal of the caller's repository preferences, progress, staged work and receipts. Invalidate outstanding snapshots. |

Illustrative response with abbreviated SHAs for readability. The single result has an exact follow and a recent file touch.

```json
{
  "snapshotId": "s42", "branch": "main", "baseSha": "a12", "headSha": "b34",
  "checkpointVersion": 3, "status": "ready", "rangeComplete": true,
  "familiarityComplete": true, "total": 1, "canReview": true,
  "items": [{"sha": "b34", "subject": "Adjust session expiry", "score": 95,
    "reasons": [{"code": "FOLLOW_FILE", "path": "src/auth/session.ts", "points": 60},
                {"code": "RECENT_FILE", "path": "src/auth/session.ts", "points": 35}]}],
  "nextCursor": null
}
```

For partial responses include known counts, missing coverage, retryAt where available and canReview=false. Use 401 for expired sessions, 403 for CSRF rejection, a uniform 404 for inaccessible resources, 409 for stale versions, incompatible cursors or history conflicts, 410 for expired snapshots, 422 for invalid input, 429 for throttling and 503 for temporary upstream failure. Return stable error codes and safe messages. Distinguish reset-required from retryable failures.

## Ranking v1

Use the snapshot timestamp for age. Count only linked authored non-merge contributions within the previous 90 days. Ignore unknown identities and future timestamps. Never infer identity from email or display name. Match both sides of renames once. Paths are case-sensitive. Reject absolute paths and traversal segments. Directory follows include descendants at segment boundaries, so `src/auth` cannot match `src/author`. Familiarity uses the immediate non-root parent only.

For each commit take the strongest match in each row, then sum and clamp to 0–100. Break evidence ties by lexical path. Return the evidence and individual contributions, including negative votes, even when capped. Order by score descending, committed time descending, then full SHA ascending. All changes omits the score sort.

| Signal | Points |
| --- | --- |
| Explicit interest | Exact file +60 or followed directory +40, otherwise 0 |
| Familiarity | Same file +35 within 30 days or +20 over 30 through 90 days. Same directory +15 or +8 for those windows. Choose one maximum. |
| Current vote | Useful +10, less relevant −25, unset 0 |

For example, Maya follows `src/auth/session.ts` and edited it 12 days ago. A session change scores 95 and displays both reasons. A sibling file under a followed `src/auth` scores 40 + 15 = 55, or 30 after “less relevant”. A teammate following only `docs` with no recent touches scores those two changes 0 and a documentation change 40. With no signals, both views sort identically. A 500-file commit gets no volume bonus. Scores express ordering, never a probability of breakage.

## Privacy and failure boundaries

- Authorize every read, continuation and write against current repository access, including cached data. Fail closed when authorization is uncertain. On confirmed loss, block immediately and purge affected data. On disconnect or account deletion cancel work, invalidate snapshots and purge associated rows. Prevent late responses from restoring deleted data by checking connection and snapshot existence at write time.
- Keep private paths, subjects and preferences out of logs, analytics, browser persistence and AI requests. Store no patches, file contents, raw provider responses or author emails. Render subjects as text. Use private, no-store responses. Clear in-memory results on logout, repository switch or access loss.
- Log only operational counts, durations, retry classes and anonymous correlation IDs. Bound page sizes, path lengths and work per request. Restrict provider requests to approved GitHub destinations and reconstruct page requests from validated parameters.
- Document deletion timing, backups and restore handling before pilot. A restart changes review progress only. Removing repository data also removes follows and feedback.

## Delivery and verification

| Milestone | Work and exit test |
| --- | --- |
| 0 · Decision and feasibility | Verify session revocation and GitHub authorization. Owner selects review semantics and retention. Exercise the adapter against controlled histories with a merge, pagination and truncated files. Demonstrate how completeness is proven or blocked before building ranking. |
| 1 · Repository identity | Add owner-aware discovery, typed projections and protected navigation. Test two owners with the same repository name, an organization, a rename, a second page, an empty repository and revoked access. Existing browsing still works with summaries disabled. |
| 2 · Review integrity | Add migrations, pinned snapshots, continuation, All changes and manual checkpoints. Compare exact SHA sets against a known Git graph. Interrupt page two, duplicate a page, throttle file reads and restart the server. Verify no skipped or duplicate commits and no premature writes. |
| 3 · Personalization | Add follows, familiarity, explanations, votes and ranked view. Unit-test the examples, 30/90-day boundaries, null authors, self-exclusion, merge handling, directory collisions, renames, score caps and tie ordering. Verify undo and cursor invalidation. |
| 4 · Pilot readiness | Run browser journeys with keyboard navigation, loading/error announcements and retry. Test session expiry, missing CSRF, cross-account snapshot reuse, disconnect during sync, deletion and cleanup. Disable AI and confirm zero AI requests. Measure provider calls and time to first usable page on small and large fixtures. |

### Release acceptance

- Two developers see the identical complete SHA set for the same range and different, reproducible reasons and ordering. Every item is reachable across pages in both views.
- A new user can decline initialization. A returning user can close and reopen without moving progress. After explicit review, a second device resumes at the confirmed SHA.
- For a fixture with more than ten commits and an older merged side branch, the feed exactly matches the reachable set difference. A newer push during review appears on the next visit.
- Partial required data, ambiguous ancestry, expired snapshots and stale tab writes cannot advance progress. A retry is idempotent. A force-push or branch switch requires explicit recovery.
- No unauthorized account can read data or change progress. Disconnect and deletion tests verify cleanup. Existing repository browsing, session recovery and optional summary tests remain green.
- The owner can inspect a pilot report comparing first relevant change time and overlooked changes against chronological browsing before expanding scope.
