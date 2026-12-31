# DevSync backend · Stage 2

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

Route /oauth2/authorization/authify, /login/oauth2/code/authify and /api/v1 to this service before the SPA fallback. Use a trusted TLS ingress, preserve the public origin and redact callback queries, cookies and authorization headers in logs. Keep Authify on a separate host. The React cutover and GitHub App are later stages.

## Browser contract

1. Navigate explicitly to GET /oauth2/authorization/authify. Encode the current local route, including any fragment, in returnTo. The server keeps the validated path with the authorization request. Only the root and existing commit routes are accepted.
2. After callback, GET /api/v1/user/me returns id, displayName and onboardingComplete. Use GET /api/v1/csrf for the token and headerName. Fetch fresh material after each login.
3. POST /api/v1/user with JSON `{"displayName":"Mira"}` and the CSRF header. The response comes from the updated row. No client-provided identity fields are needed.
4. POST /api/v1/logout with the CSRF header. A 204 ends only the DevSync session. A new explicit sign-in may reuse Authify SSO. Protected reads return JSON 401 on expiry. Never replay an ambiguous write.

The browser receives a secure, HttpOnly, host-only __Host-DEVSYNC cookie. Defaults are a 30-minute idle timeout and an eight-hour absolute limit. The product principal is the local UUID. Authify's ID and access tokens are discarded. The shared binding lookup uses issuer, client, sid and subject. Expired Spring Session rows are removed by JDBC cleanup with cascading binding deletion. Absolute expiry is enforced on access. Central status checks, logout notifications and provider sign-out remain Stage 3 work.

## Import and verification

Use the audited Authify CSV in a restricted directory as verified_mapping.csv. After migrations, run psql against the product database from that directory with `-X -v issuer=https://your-issuer -v batch=reviewed-batch -f /path/to/import-onboarding.sql`. Review onboarding_quarantine after import. A missing name requires onboarding. An existing conflicting profile is preserved.

Run `mvn test` with DEVSYNC_TEST_URL, DEVSYNC_TEST_USER and DEVSYNC_TEST_PASSWORD for a disposable PostgreSQL database with schema creation rights. The integration suite creates and removes a unique schema, starts two embedded servers and uses a loopback signing issuer. Without the test URL, the database suite is skipped. The test client handles cookies explicitly, so test real browser and ingress behavior separately before cutover.
