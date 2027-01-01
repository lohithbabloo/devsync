# DevSync architecture decisions

**Accepted 31 December 2026 · Option C with Architecture 2 · Authentication pilot implemented**

The [backend guide](../backend/README.md) describes the opt-in browser build, local sessions and coordinated logout. Repository permission and production migration are separate release gates. Legacy mode remains the default.

Authify is DevSync's OpenID Connect (OIDC) identity provider. DevSync is a confidential OIDC client with a backend for frontend (BFF). A separate read-only GitHub App gives DevSync repository access. This replaces the earlier proposal to implement sign-in inside DevSync.

## Why this boundary

Authify owns identity verification, single sign-on (SSO) and central revocation. Adding a future client such as Incident Lens requires registering a client and integrating its sessions. Each client keeps its own product permissions. DevSync can review many commits without routing GitHub traffic through Authify or receiving Authify's GitHub credential.

The cost is two session lifecycles, coordinated logout and a separate repository permission step. A GitHub sign-in can succeed while repository installation is pending or an organization requires approval. Keep these states distinct in the UI.

## Ownership

| Component | Owns | Persists |
| --- | --- | --- |
| Authify | GitHub OAuth login, stable subject, account status, SSO, registered clients, token issuance and revocation | Spring Session JDBC, identities, authorizations, signing key references and pending logout deliveries in authify_db |
| DevSync backend | OIDC client, application sessions, onboarding, GitHub App integration, repository authorization, ranking and review | Spring Session JDBC, identity mappings, encrypted integration credentials and product data in devsync_db |
| React | Sign-in action, connection status, review and logout controls | No application bearer or refresh tokens in JavaScript storage |
| AiService | Optional summaries of authorized evidence | No identity sessions or GitHub credentials |

Separate PostgreSQL databases, roles, migrations and connection pools. No cross-database reads. DevSync remains a modular application. Its domain code receives a stable local developer ID. Map external identities by issuer and subject, never by matching email.

## Login and normal requests

1. React starts login through the same-origin BFF. DevSync redirects to Authify using authorization code flow with PKCE. Authify uses an existing SSO session or starts GitHub OAuth.
2. Authify returns a one-time code. The BFF exchanges it privately, validates the ID token, links the developer and creates a local session. Each service issues its own host-only secure HttpOnly session cookie.
3. A developer without a GitHub App connection chooses repositories and authorizes access. Check current user permissions as well as installation access before returning private results.
4. Ordinary application requests use the DevSync session. An expired Authify API access token alone does not terminate it. Refresh on demand only for protected provider APIs that need it. React never calls the legacy refresh endpoint after cutover.
5. Local logout invalidates DevSync alone. Provider logout ends the matching SSO session. Global revocation ends all targeted sessions and associated grants. Repository disconnect is a separate operation.

## Revocation guarantee

Use signed OIDC back-channel logout, durable retries and periodic authoritative checks. The BFF blocks matching sessions on confirmed revocation regardless of token expiry. Delivery may be delayed. Once verification is overdue, deny protected access until verification succeeds. Return a retryable outage response if Authify is unreachable. Do not silently create another session after explicit revocation.

This is bounded staleness. An operation requiring immediate central authorization must use a fresh online check. Natural session timeout and deliberate revocation have distinct semantics. The [implementation plan](authify-devsync-implementation.md) proposes testable defaults for both.

## Still to validate

Session durations, verification interval, provider API scopes, GitHub organization approval, hosting, Java runtime and AI deployment remain open. Validate Spring's provider-side logout capabilities and clustered session correlation before committing to a specific implementation.

The [session guide](authentication-recovery.md), [credential guide](github-token-protection.md) and [release checklist](deployment-readiness.md) describe the existing system. The [catch-up plan](personalized-catch-up.md) consumes the new identity and repository contracts.
