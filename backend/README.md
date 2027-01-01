# DevSync backend · Authentication and session operations

This Spring Boot 4 / Java 17 service is a confidential OpenID Connect client. It owns its own PostgreSQL database. The [architecture](../docs/architecture.md) separates application sessions from Authify SSO and GitHub repository permissions.

## Running

Use a dedicated empty PostgreSQL database with a schema the application can migrate. Flyway creates Spring Session tables, the developer mapping, the session lookup and the onboarding quarantine. Never point this service at Authify's database.

Provide these deployment settings, then run `mvn spring-boot:run` from this directory.

| Setting | Value |
| --- | --- |
| DEVSYNC_JDBC_URL, DEVSYNC_DB_USER, DEVSYNC_DB_PASSWORD | JDBC URL and credentials for the product database |
| AUTHIFY_ISSUER | Public HTTPS origin of the Authify provider with discovery enabled |
| DEVSYNC_ORIGIN | Public HTTPS origin of React and this service, without a trailing slash |
| DEVSYNC_CLIENT_SECRET | Confidential client secret matching Authify's registered hash, from a secret store |

Route /oauth2/authorization/authify, /login/oauth2/code/authify and /api/v1 to this service before the SPA fallback. Use a trusted TLS ingress, preserve the public origin and redact callback queries, cookies and authorization headers in logs. Keep Authify on a separate host.

## Browser pilot

Build the frontend with `REACT_APP_AUTH_MODE=bff` and `REACT_APP_AUTHIFY_URL` set to the Authify HTTPS origin. Both settings are public build arguments. Never pass the client secret to React. The default is `legacy` to preserve existing repository functionality until GitHub App authorization is ready. Rebuild to change modes. A failed BFF request never switches mode. The BFF pilot supports sign-in, profile setup and logout. It explicitly shows repository access as unavailable and does not issue repository or summary requests.

The web image assumes Docker DNS and a service named `backend` listening on 8080. Put the two containers on the same private network. Terminate public HTTPS at the trusted edge. Adapt the resolver and upstream when using another platform. The original frontend-only compose file does not provision the pilot. The backend Dockerfile packages only application sources. Provision both databases and apply the provider migrations before starting the pilot.

## Browser contract

1. Navigate explicitly to GET /oauth2/authorization/authify. Encode the current local route, including any fragment, in returnTo. The server keeps the validated path with the authorization request. Only the root and existing commit routes are accepted.
2. After callback, GET /api/v1/user/me returns id, displayName and onboardingComplete. Use GET /api/v1/csrf for the token and headerName. Fetch fresh material after each login.
3. POST /api/v1/user with JSON `{"displayName":"Mira"}` and the CSRF header. The response comes from the updated row. No client-provided identity fields are needed.
4. POST /api/v1/logout with the CSRF header. A 204 ends only the DevSync session. A new explicit sign-in may reuse Authify SSO. Protected reads return JSON 401 on expiry. Never replay an ambiguous write.

The browser receives a secure, HttpOnly, host-only __Host-DEVSYNC cookie. Defaults are a 30-minute idle timeout and an eight-hour absolute limit. The product principal is the local UUID. Authify's ID and access tokens are discarded. The shared binding lookup uses issuer, client, sid and subject. Expired Spring Session rows are removed by JDBC cleanup with cascading binding deletion. Absolute expiry is enforced on access.

## Stage 3 sign-out and outages

Deploy Authify V004 and DevSync V3 before enabling coordinated logout. Route POST /logout/connect/back-channel/authify to the BFF before the SPA. Forward form bodies intact over HTTPS. Keep credentials, session IDs and logout tokens out of access logs. Synchronize all hosts and databases.

- POST /api/v1/logout is local and remains available during an Authify outage. The browser should broadcast confirmed local sign-out to other tabs.
- POST /api/v1/logout/sso requires CSRF and fresh status. It ends the local session and returns confirmationUrl. Navigate there to choose this device or all devices on Authify. Cancelling leaves the local session closed and SSO active. In BFF mode the React account menu uses web/src/app/bffLogout.js for both actions.
- Authify sends signed logout+jwt events. The receiving transaction deduplicates by issuer, client and event ID and deletes matching sessions on all replicas. Retain the deduplication history through the full retry period. Configure retention with the provider before production.
- DevSync verifies central status at login, before product writes and when cached status expires. A five-minute cap or earlier provider expiry limits the age of ordinary reads. A database lock coalesces overdue reads. A confirmed inactive session returns 401. An overdue check that cannot complete returns 503 with Retry-After and keeps the session available for retry. The CSRF bootstrap and local logout are exempt so local sign-out remains possible. A request already in progress can finish.

The status operation uses DevSync's confidential credentials against the configured issuer. Restrict /internal/v1/session-status to backend traffic. Monitor endpoint latency, JDBC pool utilization and 503 rates. An overdue check holds one connection during a bounded provider request.

## Import and verification

Use the audited Authify CSV in a restricted directory as verified_mapping.csv. After migrations, run psql against the product database from that directory with `-X -v issuer=https://your-issuer -v batch=reviewed-batch -f /path/to/import-onboarding.sql`. Review onboarding_quarantine after import. A missing name requires onboarding. An existing conflicting profile is preserved.

Run `mvn test` with DEVSYNC_TEST_URL, DEVSYNC_TEST_USER and DEVSYNC_TEST_PASSWORD for a disposable PostgreSQL database with schema creation rights. The integration suite creates and removes a unique schema, starts two embedded servers and uses a loopback signing issuer. Without the test URL, the database suite is skipped. The test client handles cookies explicitly, so test real browser and ingress behavior separately before cutover.
