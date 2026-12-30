# DevSync architecture decisions

31 December 2026 · Design approved in part · Implementation pending

## Authentication belongs in DevSync

**Accepted.** Build DevSync as a modular monolith. Its authentication module handles GitHub sign-in, application sessions, logout and revocation. Its GitHub integration module owns repository authorization and provider credentials. The catch-up module receives a verified developer ID and authorized repository data. Core review remains available when AiService is offline.

Today the web client calls Authify. The [session guide](authentication-recovery.md), [credential guide](github-token-protection.md) and [release checklist](deployment-readiness.md) describe that baseline. They do not establish that DevSync already implements those controls.

With one product consuming identity, a separate service would require coordinating logout, availability and provider credentials across deployments. Keeping identity local avoids that work. The cost is maintaining security fixes across two implementations. Record the origin of reused components and run equivalent regression tests when either project fixes a shared defect.

## Ownership and future federation

| Owner | Responsibilities |
| --- | --- |
| DevSync authentication | Validate sign-in, link external identities to an immutable DevSync developer ID, enforce account status and expose a current-user interface. |
| DevSync GitHub integration | Keep repository permissions read-only, protect credentials, check access, manage connection renewal and handle revocation. |
| DevSync product modules | Own onboarding, repository discovery, history, ranking, checkpoints, preferences and summary orchestration. |
| Authify | Independently develop and test identity, microservice integration and defensive security controls. It has no runtime role in the target DevSync deployment. |

**Accepted.** DevSync owns `devsync_db` and Authify owns `authify_db`. Use separate PostgreSQL databases with independent credentials, migrations and pools. No cross-database queries. Physical hosting remains open.

If Incident Lens and DevSync need shared identity, evaluate Authify as an OpenID Connect provider. Map a verified issuer and subject to the existing developer ID through explicit account linking. Preserve GitHub authorization and review history in DevSync. Avoid automatic account merges by email or username.

## Decisions still open

| Question | What to evaluate |
| --- | --- |
| JWT plus rotating refresh cookie or Spring Session JDBC? | Compare equivalent expiry, logout, revocation, concurrent tabs, recovery, database load and migration effort. Owner review is pending. |
| One GitHub App for sign-in and repository access? | Verify first login, existing installation, organization approval, account matching and the effect of revoking the grant. Request only permissions needed for implemented reads. |
| Runtime and AI deployment | Evaluate Java 25 LTS for the backend and whether AI generation warrants independent deployment. |

With **Spring Session JDBC**, a browser normally carries an opaque session ID in a cookie. Spring resolves it to server-side session state in PostgreSQL. This option could replace the application JWT and refresh pair. GitHub credentials have their own lifecycle in either design. See the [Spring Session JDBC guide](https://docs.spring.io/spring-session/reference/guides/boot-jdbc.html).

## Migration checks

1. Review Authify components before reuse. Cover callback state, trusted return destinations, CSRF, secure cookies, inactive users and session invalidation.
2. Map returning users to stable developer IDs. Verify reconnect cannot link a different GitHub account silently. Plan reauthorization and key management without sharing Authify database credentials.
3. Test current-device and all-device logout across replicas. When a session cannot recover, show the DevSync sign-in button and restore a validated destination after sign-in. Distinguish provider outages from expiry.
4. Check repository access before serving private data. Verify that revocation during sync cancels pending work. Keep a missing repository grant distinct from an expired application session.
5. Test the [catch-up journey](personalized-catch-up.md) with Authify and AiService offline. Rehearse rollback before switching the web client. Update the operational guides when implementation changes.
