# Authify and DevSync implementation plan

**Target:** [Option C and Architecture 2](architecture.md), accepted 31 December 2026. This is a coordinated migration across two repositories. Paths below are relative to DevSync at c9bc163 or Authify at dfceb33. Authify Java paths start under userloginservice/src/main/java/learning/project/userloginservice. DevSync has a React client and no backend module yet.

## Delivery order

| Step | Primary checkout | Depends on | Evidence required to proceed |
| --- | --- | --- | --- |
| 0. Contracts and fixtures | Both | None | Agreed identifiers, failure codes, callbacks and test identities |
| 1. Identity provider | Authify | 0 | A test client completes login twice with one upstream authentication |
| 2. DevSync BFF | DevSync | 0 with mock issuer, then 1 | Browser gets a local session across two replicas |
| 3. Revocation | Both | 1 and 2 | Targeted and global logout survive a client outage |
| 4. GitHub App | DevSync | 2, can overlap 3 | Two accounts see only permitted repositories |
| 5. Browser cutover | DevSync | 2 and 4 | Legacy and new flows pass separate browser suites |
| 6. Staging and retirement | Both | 3 through 5 | Rollback rehearsal, no legacy callers and approved operational limits |

Start with one complete journey through steps 0–2. Use a mock GitHub identity, authorize DevSync, establish a local session, call /api/v1/user/me, then sign out locally and sign in again through the existing SSO session. No repository grant or AI dependency is needed for this proof.

## 0. Freeze the integration contract

Proposed paths below become contract tests before implementation. Use separate HTTPS origins for Authify and DevSync. Serve React and its BFF on the same origin. Route callbacks and API paths before the SPA fallback.

| Request | Owner and behavior |
| --- | --- |
| GET /oauth2/authorization/authify | DevSync starts login. Save a validated relative return path in the login transaction. Capture hash fragments in React before navigation. |
| GET /.well-known/openid-configuration | Authify publishes the stable issuer, signing keys and protocol endpoint locations. Use discovery rather than guessing protocol paths. |
| GET /login/oauth2/code/github | Authify completes upstream GitHub sign-in and resumes the pending authorization request. |
| GET /login/oauth2/code/authify | DevSync completes OIDC login with a single-use code, state, nonce and PKCE S256. |
| GET /api/v1/user/me and POST /api/v1/user | DevSync returns the verified profile and saves product onboarding. Return the persisted representation. |
| GET /api/v1/csrf and POST /api/v1/logout | DevSync issues CSRF material and ends the local session. Return 204 only after local invalidation. |
| POST /logout/connect/back-channel/authify | Proposed DevSync receiver for Authify-signed logout tokens. Confirm path against the selected Spring release and register it per client. |
| POST /internal/v1/session-status | Proposed Authify operation for authenticated clients. Bind client, subject and sid. Return active or inactive and a verification deadline. This is a custom contract, distinct from OAuth access-token introspection. |
| GET /api/v1/github/connection and POST /api/v1/github/disconnect | DevSync reports repository connection state and disables the integration independently of sign-out. |

Use a stable error code and correlation ID. Protected API calls return JSON. Only explicit browser navigation starts login. Distinguish 401 SESSION_EXPIRED or SESSION_REVOKED, 403 CSRF_INVALID, 404 for inaccessible repositories, 429 with retry guidance and 503 IDENTITY_UNAVAILABLE. Repository authorization failures must not trigger an Authify refresh loop.

## 1. Authify becomes the OpenID Provider

### A1. Split identity from repository credentials

- Review model/OAuthUser, model/OAuthProvider and service/OauthUserService. Existing provider lookup includes token status. Resolve a unique upstream identity by provider and immutable provider ID independently of repository token status. Enforce account status separately. Audit duplicates before adding uniqueness. Preserve existing user IDs.
- Keep the external subject stable across sign-ins and key rotations. Add a scoped, verified GitHub numeric ID claim for DevSync only if needed to enforce account matching. Never merge by email or display name.
- Separate identity provisioning from saveOauthUser's encrypted credential write and issueSession call. Use a dedicated minimal identity registration for new login if the legacy grant still serves repository reads. Discard transient upstream credentials after identity resolution. Keep legacy data readable during rollback.
- Move devSyncUserOnboarded and product settings out of Authify's target contract. Prepare an audited, one-time export of verified identity mappings and allowed profile fields. Test missing usernames because UserOperation currently saves email and onboarding status without persisting the submitted username.

### A2. Add the authorization server and persistent SSO

- Confirm compatibility with the checked-in Boot 4.0.0 and Java 17 build before changing either runtime. Add the Spring authorization server starter and Spring Session JDBC. Keep the upstream OAuth client. Enable OIDC explicitly. Use PostgreSQL migrations after existing V001 and V002, with separate tables for registered clients, authorizations, consent and Spring sessions. Retain auth_session as a legacy table until retirement.
- Replace the broad rules in config/SecurityConfig with ordered chains for protocol endpoints, interactive login and legacy APIs. The current NullSecurityContextRepository and JwtAuthCustomFilter must stay confined to legacy requests. Persist the interactive security context through Spring Session. Restrict actuator exposure and keep CSRF protection on browser mutations.
- In service/OauthSuccessHandler the existing path removes SPRING_SECURITY_CONTEXT_KEY and redirects to React. For OIDC, resume the server-saved authorization request instead. Preserve validated state and denial handling from ReturnToAuthorizationRequestRepository and TrustedRedirects. Replace OauthFailureHandler's localhost redirect. Never accept arbitrary return URLs.
- Persist a stable issuer and managed signing keys across restarts. Publish public keys only. Rehearse overlapping signing key rotation. Register DevSync as a confidential code-flow client with exact login and post-logout URIs, PKCE and minimal scopes. Keep secrets outside Git and browser bundles. Start without a refresh grant unless a specific protected API needs continued delegated access.
- Include a correlatable OIDC sid and store its association with client, subject, provider session and authorization. Never reuse a raw browser session cookie as the public sid. Verify support and session registry behavior across replicas rather than assuming defaults provide it.

**Pass:** Extend OAuthReturnFlowTest and RequestCorrelationIntegrationTest. With a disposable PostgreSQL database and mock GitHub, test denial, wrong callback, reused code, mismatched state and PKCE, existing user after credential removal, disabled account, restart, SSO on a second replica and legacy API isolation. A valid SSO cookie alone cannot authenticate a legacy JWT-only endpoint.

## 2. Build the DevSync BFF

- Create backend/ with Spring Boot Web, Security, OAuth2 Client, Spring Session JDBC, PostgreSQL and migrations. Keep modules for identity, GitHub, repositories, onboarding and catch-up. Configure the issuer through deployment settings. Do not copy Authify's JWT signing key or implement token issuance here.
- Configure Spring Security oauth2Login for the authify registration. Use a confidential client, verify PKCE is present, validate issuer, signature, audience, nonce, expiry and state. Require the agreed sid for sessions subject to central logout. Rotate session IDs at login. Define distinct host-only Secure, HttpOnly cookies with a SameSite policy tested through both OAuth redirects.
- Create developer(id, issuer, subject, display_name, onboarding_complete) with a unique issuer/subject pair. Upsert transactionally. Keep developer.id stable across reconnects. Import existing onboarding data via the reviewed mapping. Quarantine conflicts instead of linking on an unverified attribute.
- Create Spring Session tables and an indexed session binding for issuer, client, sid, subject, local session reference, verified_at and absolute deadline. Persist bindings after session ID rotation. Delete on logout or expiry. Verify the OIDC logout registry can find sessions on any replica with the actual cookie name. Avoid a node-local mapping.
- Use a minimal application principal. Review serialized session and authorized-client storage for token material. Protect retained ID tokens used for provider logout. Discard unnecessary access credentials. If protected provider calls are introduced, use OAuth2AuthorizedClientManager with protected persistence and serialized refresh per grant. Refresh only on demand. A failed grant renewal requires evaluating central status, never automatic replay of product writes.
- Implement profile reads, validated onboarding saves and local logout. Preserve correlation IDs through the BFF. Require CSRF on state changes and rotate CSRF material after login and logout.

**Pass:** Verify new and returning identities, concurrent first login, a saved profile after reload, missing CSRF, expired ID or API token after login, local session expiration, cross-replica reads and logout. Ordinary repository operations produce no per-commit identity requests.

## 3. Coordinate revocation and expiry

Spring client logout support covers only part of this work. Prove provider-side delivery before promising coordinated logout. Use a standards-compliant provider extension where necessary.

1. **Local logout.** Invalidate DevSync session, binding, local authorized-client state and cookie. Broadcast to other tabs. Authify SSO may still sign the user back in after an explicit click.
2. **Sign out of SSO.** Capture required logout context before destroying the BFF session. Initiate RP logout via Authify's registered end-session flow with an allowlisted return address. End the targeted provider session. Global sign-out requires a separate authenticated, CSRF-protected Authify action for every session of that subject.
3. **Central event.** Make the authoritative revocation marker and per-client outbox rows durable in one transaction. Both login continuation and token renewal must consult revocation state. Disable matching grants, clean up sessions and retry failed cleanup. Never report global completion based solely on clearing one cookie.
4. **Delivery.** Send signed OIDC logout tokens to registered destinations only. Validate signature, issuer, audience, time, logout event, jti, sid or subject and absence of nonce. Scope by issuer and client. Deduplicate, acknowledge repeat delivery safely and invalidate all targeted local sessions. Use bounded retries, durable pending state and alerts. Recheck status on session creation to close a delayed callback race.
5. **Fallback.** Coalesce concurrent status checks per binding. Start with a proposed five-minute maximum verification age, capped by central expiry. After the deadline require successful revalidation before serving protected data. Use fresh online checks for sensitive actions. If inactive, invalidate and return 401. If unavailable, return 503 without deleting an otherwise valid session. Use independent service authentication for status checks. Do not depend on the user's expired access token.

| Scenario | Expected behavior |
| --- | --- |
| API JWT expires, both sessions active | Local work continues. Only an authorized provider API request can require refresh. |
| Central revocation with valid or expired JWT | Invalidate on delivery or failed status check. Reject grant renewal. No silent recovery. |
| Natural SSO timeout | Proposed policy requires a new authorization at the next central deadline. Local idle expiry can occur sooner. |
| Local session expires, SSO active | Show Continue with GitHub. Explicit sign-in may finish without another GitHub prompt. |
| DevSync offline during logout | Replay the outbox after restart. Expired verification windows block protected access even if delivery is pending. |
| GitHub grant revoked | Block affected repository data and sync. Keep the app session unless identity policy separately revokes it. |

**Pass:** Run two replicas per service, two devices and a second test client. Revoke one sid, then all sessions. Simulate duplicates, lost callbacks, stale signed events, restart and provider outage. Measure maximum stale access under the selected policy. Never claim instantaneous revocation during a partition.

## 4. Move repository access to a dedicated GitHub App

- Register separate DevSync installation and user authorization callbacks from Authify login. Request read-only metadata and contents. Add other permissions only when a feature needs them. Handle installation pending, administrator approval, denial, partial selection and reconnection. Bind callback state to the initiating developer. Verify the installation with GitHub and confirm the authorized GitHub user ID matches the trusted linked identity.
- Store connections, installation IDs, repository IDs and permission state in devsync_db. Encrypt user grant material with independently managed versioned keys. Reuse the design from Authify's GithubTokenCipher, never its key or existing token rows. Serialize refresh, keep installation credentials short-lived and clear them on revocation. Keep credentials out of session claims, logs, React and AI prompts.
- Adapt GithubController, GithubOperation, GithubService and GithubClientApi behavior in DevSync. Replace the GitHub-username owner assumption and ten-commit page with stable repository IDs, verified owner/name, default branch, pagination, full parent SHAs, numeric author IDs and explicit file coverage. Include collaborator and organization fixtures. Bound batch size, bytes, concurrency and total elapsed time. Resume with opaque cursors.
- Enforce the intersection of user and installation access for personal results. Verify webhook signatures, deduplicate deliveries and reconcile missed changes. On installation removal, user grant revocation or loss of access, block private reads, stop workers and invalidate cached evidence. Disconnect only the DevSync integration. Never revoke Authify's login grant.
- Expose owner-aware routes such as GET /api/v1/repositories/{repoId}/commits and GET /api/v1/repositories/{repoId}/commits/{sha}. Then implement [review snapshots and ranking](personalized-catch-up.md#data-flow-and-correctness). Keep personal history scoped to developer, connection and repository.

**Pass:** Test two owners with identical names, a second page, a transfer, partial patches, throttling, expiry during refresh and permission loss during a running job. No other user can read a previously cached result. No Authify calls are introduced per GitHub page.

## 5. Switch the browser without breaking existing users

All paths below start at web/src. Use one deployment-level flag for the complete legacy or BFF flow. Never fall back to legacy authentication after a BFF authorization failure.

| Existing code | Change and verification |
| --- | --- |
| app/authNavigation.js, common/LoginButton.jsx, common/ProtectedRoute.jsx | Replace direct Authify GitHub redirect with the BFF login route. Stop automatic redirects after terminal expiry. Validate local return paths. Test query strings, hash fragments, denied consent and no redirect loops. |
| app/ApiClient.js, app/authRecovery.js | Remove the Authify origin, direct refresh POST, JWT generation tracking and replay from the BFF path. Keep same-origin checks, CSRF, timeout, correlation, logout broadcasts and cancellation. Never retry an ambiguous write automatically. |
| contextApi/UserContextProvider.jsx, features/auth/AuthCallback.jsx, features/auth/Onboarding.jsx | Load the BFF profile. Distinguish signed out, service unavailable, onboarding, pending GitHub installation and ready. Let Spring handle OAuth callbacks. Confirm persistence before showing success. |
| app/App.jsx, app/Endpoints.js, common/Workspace.jsx, features/dashboard and features/commits | Use repository IDs in routes and owner/name labels. Preserve unambiguous old links. Ask users to select the repository for ambiguous links. Test navigation between repositories during loading. |
| features/commits/useSummary.js, app/AiClientBaseUrl.js | Disable direct browser summary calls in the new flow. Restore only through an authorized DevSync endpoint after the separate AI release checks. |

Extend authNavigation, authRecovery, logout, ProtectedRoute, AuthCallback and frontendState tests. Add browser journeys covering first login, existing SSO, no installation, expired session, disabled account, local versus global logout, revoked repository grant and failed profile save.

## 6. Cutover, rollback and retirement

1. **Prepare.** Make production settings reproducible without local overrides. Check both databases, backups, restore procedures, HTTPS proxy headers, GitHub callback registrations, issuer discovery, key rotation and cookie isolation. Use different callback routes and cookie names from legacy. Route the BFF before the React fallback in web/nginx.conf. Never expose secrets through React build variables.
2. **Rehearse.** Run Authify Maven tests including GithubProviderPostgresTest and SessionStorePostgresTest with disposable PostgreSQL. Run the new backend's migration, identity and GitHub suites, React tests and build. Use mock providers first, then approved test accounts on staging. Capture trace IDs, protocol failures, logout lag, oldest outbox age, verification latency, provider throttling and database pool saturation. Exclude credentials and private content.
3. **Pilot.** Enable the BFF for a controlled group. Expect fresh sign-in and repository authorization. Do not translate legacy cookies into OIDC sessions. Verify stable developer mappings, saved preferences and old links. Reconcile onboarding changes before rollout. Keep one authoritative writer per account during transition.
4. **Rollback.** On identity mismatch, missed revocation beyond policy, missing repositories or repeated redirect failures, stop exposure. Disable affected operations, invalidate affected sessions and restore the previous tested flow only if safe. Preserve new records, reconcile writes and require fresh login. Never restore superseded grants or remove tables as an emergency rollback.
5. **Retire.** After the rollback window, confirm zero legacy clients. Drain old sessions, retire custom JWT_TOKEN and RETRY_TOKEN issuance, /auth/v1/refreshToken, JwtAuthCustomFilter, CookieUtil token handling and obsolete SessionStore paths. Remove Authify repository endpoints, DevSync onboarding fields and broad provider scopes only after migration verification. Review credential retention, purge obsolete data and update operational guides.

**Release evidence:** document actual session thresholds, observed maximum revocation delay, successful restore and rollback, cross-account isolation and release owner sign-off. No migration, provider registration or deployment has been performed by this plan.

## Reference contracts

- [Spring authorization server setup](https://docs.spring.io/spring-security/reference/servlet/oauth2/authorization-server/getting-started.html) and [Spring Session JDBC](https://docs.spring.io/spring-session/reference/guides/boot-jdbc.html)
- [Spring OIDC client logout](https://docs.spring.io/spring-security/reference/servlet/oauth2/login/logout.html) and [OIDC back-channel logout](https://openid.net/specs/openid-connect-backchannel-1_0.html)
- [GitHub App user authorization](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app)
