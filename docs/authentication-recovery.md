# Authentication and session recovery

> Current implementation baseline. See the [accepted architecture](architecture.md) and [migration plan](authify-devsync-implementation.md) for the target design. The migration has not shipped.

## Runtime design

DevSync calls Authify with HttpOnly access (`JWT_TOKEN`) and refresh (`RETRY_TOKEN`)
cookies. It never reads or stores JWT values in browser storage. Authify's API
security context is request-scoped through `NullSecurityContextRepository`.
Sessions remain available to Spring's OAuth authorization-request repository for
state validation, but a saved session security context cannot authenticate API calls.

The JWT filter precedes CSRF validation and controllers for `/api/**`. It returns
401 JSON with one of `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`,
`ACCESS_TOKEN_INVALID`, `SESSION_REVOKED` or `ACCOUNT_UNAVAILABLE`. Only this filter emits
`rejectedBeforeExecution: true`; that flag establishes that a write did not execute.
Authorization failures use 403 `ACCESS_DENIED`; CSRF failures use 403 `CSRF_INVALID`.
The exposed `X-Auth-Error` header carries the same code for bodyless HEAD responses.
Responses do not use `sendError`, avoiding container error dispatch changing these codes.

DevSync silently recovers missing/expired access credentials. Its Authify client
shares one in-flight refresh and tracks credential generations so late 401 responses
do not cause redundant refresh. Each original request is replayed at most once,
retaining its request ID. GET/HEAD/OPTIONS can replay; writes require the explicit
pre-execution rejection flag. Other write failures are left to an explicit user retry.
Network errors, unknown 401 codes, authorization failures and CSRF failures do not
cause automatic refresh or login redirects. Cancelled requests are not replayed.

CSRF, refresh and current-session logout calls use a separate Axios instance with no recovery interceptor.
Each control call has a 15-second timeout so a stalled recovery cannot hold the
shared promise indefinitely.

1. `GET /auth/v1/csrf` obtains a fresh CSRF token in the response body and cookie.
2. `POST /auth/v1/refreshToken` sends that token in `X-XSRF-TOKEN`, with cookies.
3. Valid refresh credentials for an active user issue both cookies and return 204.
4. Invalid/expired/missing refresh credentials clear both authentication cookies and
   return a specific 401. GET refresh returns 405 and never issues credentials.

## PostgreSQL session lifecycle

Each OAuth sign-in creates one auth_session row. It contains a random session ID,
the account ID, a refresh generation, the last rotation time and a fixed expiry.
Neither JWT is stored. Authify checks the signed session ID and subject against
the database before accepting an API request. Access lasts at most 15 minutes.
Both credentials stop working at the original one-hour session deadline.
A new login prunes expired rows. Database connectivity is required for protected calls.

Refresh locks the session row and advances the generation. During the next
10 seconds, concurrent requests using the previous or current generation
receive the current generation. This overlap allows delayed browser tabs to
finish, and also accepts reuse of the previous credential during that interval.
The overlap never slides. Older generations or late reuse revoke that session.
The client still coalesces refresh requests within each tab.

The DevSync account menu offers two CSRF-protected POST actions.

- **Sign out** calls `/auth/v1/logout`. A signed access or refresh cookie identifies
  the session. Repeating the call with no cookies and a valid CSRF token returns 204.
- **Sign out of all devices** calls `/api/v1/user/logout-all` through the protected
  client, including normal access recovery. The authenticated principal determines
  the account. The server removes every session for that account.

Successful logout clears both HttpOnly cookies and invalidates the local OAuth
servlet session. Requests already authorized may finish. Other devices lose
access on the next protected request. A revoked session returns
`SESSION_REVOKED` and DevSync returns to the public page without starting OAuth.
A nonsecret logout timestamp notifies other same-origin tabs and suppresses
automatic sign-in until explicit login succeeds. With browser storage disabled,
cross-tab notification and persistent redirect suppression are unavailable.
GitHub's own session and the stored provider grant are separate from DevSync logout.
The explicit [Disconnect GitHub](github-token-protection.md) action revokes
the app grant, removes the stored credential and signs out all devices.

### Rollout

For the current code, also follow the [AUTH-02 provisioning steps](github-token-protection.md#rollout-and-key-rotation)
for the dedicated GitHub encryption key and V002 migration.

Before starting the new Authify version, apply
`userloginservice/src/main/resources/db/migration/V001__auth_sessions.sql`
from the Authify repository to the application's PostgreSQL database and schema.
For example, with the intended database and role already selected via libpq settings, run

```sh
psql -v ON_ERROR_STOP=1 -1 -f userloginservice/src/main/resources/db/migration/V001__auth_sessions.sql
```

There is no automatic migration runner. The runtime role needs SELECT, INSERT,
UPDATE and DELETE on auth_session. Point all replicas at the same primary.
Drain old Authify instances before cutover. They do not enforce revocation.
Previously issued tokens have no session ID, so users must sign in once again.
Avoid rolling back to a stateless verifier with the same signing key because
it could accept previously revoked credentials.

## Login returns and routing

Except for explicit sign-out and revocation, terminal credential failure starts Authify's existing
`/oauth2/authorization/github?returnTo=...` flow. Authify validates the target,
stores it as an attribute of Spring's OAuth authorization request, and retrieves
it only after the normal state-matching repository removal. The callback's own
`returnTo` parameter is ignored. The success handler validates the stored target
again before redirecting and clears any obsolete saved session security context.

Allowed targets are the configured DevSync origin with `/`, `/{repo}/commits`, or
`/{repo}/commits/{sha}` (7–64 hexadecimal SHA characters). Queries and fragments
are preserved. Credentials in URLs, foreign origins/ports, unsupported paths,
encoded path separators and control characters fall back to the configured root.

Direct protected links bootstrap authentication on that route. Silent recovery
does not navigate. An authentication-service outage displays a retry action
without losing the route. The landing page remains public; its sign-in button
starts OAuth explicitly. DevSync's Nginx configuration provides SPA fallback for
direct links and reloads.

A page-local flag and a sessionStorage timestamp prevent duplicate redirects.
OAuth return URLs also carry a reserved `__devsync_login_return=1` marker. Before
BrowserRouter mounts, DevSync consumes and removes only that marker, preserving
the original query encoding and fragment. An unsuccessful authentication bootstrap
after that return cannot automatically launch another OAuth flow, even if storage
is disabled. The marker/timestamp are not credentials or substitutes for OAuth
state. Successful profile bootstrap clears the guard; explicit sign-in can retry
immediately. The marker name is reserved for this flow.

## Deployment configuration

| Setting | Development default | Requirement |
| --- | --- | --- |
| DevSync `REACT_APP_AUTHIFY_URL` | `http://localhost:8080` | Authify's public HTTP(S) origin; set at frontend build time |
| Authify `APP_DEVSYNC_ORIGIN` (`app.devsync.origin`) | `http://localhost:3001` | Exact trusted DevSync origin; also allowed by CORS |
| Authify `APP_COOKIES_SECURE` (`app.cookies.secure`) | `false` | Set `true` for HTTPS production |

Use a same-site HTTPS deployment (or a same-origin reverse proxy). The existing
`SameSite=Lax` cookie policy does not support unrelated cross-site frontend/API
domains. If TLS terminates at a proxy, configure forwarded-header processing only
behind a trusted proxy, and register the correct public GitHub OAuth callback URL.
Authify's Nginx now forwards `/auth/` along with `/api/`, `/oauth2/`, and `/login/`.
The existing Authify failure handler still uses the local Authify login UI's
`/forbidden` URL; configure that separately before deploying that UI elsewhere.

Existing database, JWT signing and GitHub OAuth configuration must still be
provided by the deployment. This change does not supply credentials or repair the
repository's previously ignored local application YAML. No dependencies were added.

## Changed files

Paths below are relative to their named repository.

**DevSync**

- `web/src/app/ApiClient.js`: CSRF control client and recovery wiring.
- `web/src/app/authRecovery.js`: single-flight refresh and bounded replay.
- `web/src/app/authNavigation.js`: redirect validation and loop guard.
- `web/src/contextApi/UserContextProvider.jsx`: bootstrap and explicit auth states.
- `web/src/common/ProtectedRoute.jsx`: deep-link login and outage handling.
- `web/src/features/auth/AuthCallback.jsx`: distinguish service outages.
- `web/src/features/auth/LandingPage.jsx`: start validated Authify login.
- `web/nginx.conf`: SPA fallback.
- `web/package.json`: Jest mappings for the installed React Router 7 exports.
- `web/src/app/authRecovery.test.js`, `authNavigation.test.js`,
  `requestLogging.test.js`, and `web/src/common/ProtectedRoute.test.jsx`: tests.
- `docs/authentication-recovery.md`: this guide.

**Authify** (`userloginservice` repository)

- `userloginservice/src/main/java/learning/project/userloginservice/config/SecurityConfig.java`
- `userloginservice/src/main/java/learning/project/userloginservice/config/SecurityResponses.java`
- `userloginservice/src/main/java/learning/project/userloginservice/config/TrustedRedirects.java`
- `userloginservice/src/main/java/learning/project/userloginservice/config/ReturnToAuthorizationRequestRepository.java`
- `userloginservice/src/main/java/learning/project/userloginservice/controller/AuthenticationController.java`
- `userloginservice/src/main/java/learning/project/userloginservice/service/JwtAuthCustomFilter.java`
- `userloginservice/src/main/java/learning/project/userloginservice/service/JwtService.java`
- `userloginservice/src/main/java/learning/project/userloginservice/service/OauthUserService.java`
- `userloginservice/src/main/java/learning/project/userloginservice/service/OauthSuccessHandler.java`
- `userloginservice/src/main/java/learning/project/userloginservice/util/CookieUtil.java`
- `userloginservice/src/test/java/learning/project/userloginservice/config/RequestCorrelationIntegrationTest.java`
- `userloginservice/src/test/java/learning/project/userloginservice/config/OAuthReturnFlowTest.java`
- `userloginservice/src/test/java/learning/project/userloginservice/service/RefreshTokenTest.java`
- `userloginservice/src/test/java/learning/project/userloginservice/service/JwtAuthCustomFilterTest.java`
- `web/src/commonComponents/apiClient.jsx`: remove the obsolete indiscriminate GET-refresh interceptor from the login UI.
- `web/nginx.conf`: proxy the session control endpoints.

## Automated verification

Run Authify tests from `userloginservice/userloginservice` with `mvn -o test`
(omit offline mode if dependencies have not already been cached).

From DevSync `web`, run:

```text
node node_modules/react-scripts/scripts/test.js --watchAll=false --runInBand --watchman=false
node node_modules/react-scripts/scripts/build.js
```

The servlet tests mock account and provider dependencies. To include
`SessionStorePostgresTest`, set `AUTH_TEST_JDBC_URL`, `AUTH_TEST_USER` and
`AUTH_TEST_PASSWORD` for a disposable PostgreSQL instance. The test creates
and removes a unique schema, exercises real signed tokens, competing refreshes,
reuse, expiry and revocation, and skips when the test URL is absent.
The same environment enables GithubProviderPostgresTest for OAuth, GitHub API calls, token migration and disconnect. No live GitHub token exchange is required. Frontend tests use Axios adapters and
React Router's MemoryRouter; they do not emulate browser cookie enforcement.

## Manual browser verification

1. With normal local configuration, open a real repository commit deep link such
   as `/your-repo/commits?branch=main#files` while signed out. Complete GitHub login
   and verify the exact path, query and fragment are restored.
2. While signed in, remove only the access cookie using browser cookie controls,
   retaining the refresh cookie. Trigger several API reads. Confirm one refresh
   POST, successful replays with unchanged original request IDs, and no navigation.
3. Remove the refresh cookie too. Trigger a protected read and verify one OAuth
   login flow returns to the same deep link. Repeated failures must stop at the
   explicit sign-in action rather than continuously redirecting.
4. With valid access credentials, send a local test write without its CSRF header.
   Expect 403 `CSRF_INVALID`, no refresh and no operation execution. Authorization
   denial is covered by the test-only method-secured probe.
5. Stop Authify temporarily. Reload a protected route and verify an outage/retry
   screen retains the URL, rather than launching OAuth repeatedly.
6. Try a foreign-origin `returnTo` on OAuth initiation. After login, verify the
   configured DevSync root is used. An incorrect OAuth state must never succeed.
7. Verify public HTTPS callback URLs, secure cookie flags and deep-link reloads
   through the actual production proxy before deployment.

8. Sign into two browser profiles and open two tabs in one. Sign out in one tab.
   Verify both tabs return to the landing page and the other profile stays signed in.
   Sign back in, sign out of all devices, then verify the other profile loses access
   on its next request. Repeat across Authify replicas and verify no automatic login loop.

Live OAuth/GitHub calls and production browser/proxy checks remain manual.
AiService authentication and onboarding persistence are separate work items.
