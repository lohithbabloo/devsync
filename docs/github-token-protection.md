# AUTH-02 · GitHub credentials in Authify

> Current implementation baseline. See the [accepted architecture](architecture.md) and [migration plan](authify-devsync-implementation.md) for the target design. The migration has not shipped.

## What changed

DevSync still sends Authify cookies and calls the same five GitHub read routes. The new account action **Disconnect GitHub** is separate from both sign-out actions. AiService has no role in this flow.

| Boundary | Previous behavior | Current behavior |
| --- | --- | --- |
| GitHub OAuth callback | Copied the GitHub token to a string column | Encrypts the token before JPA sees it and removes the temporary Spring authorized client |
| Credential lookup | Parsed the cookie again and passed a map containing the token | Uses the authenticated principal and retrieves the active GitHub provider for that user |
| Outbound calls | Multiple HTTP clients and bearer-header call sites | One WebClient adapter decrypts for a request to the public GitHub HTTPS API |
| Persistence | Raw access_token | Versioned encrypted_access_token and a null legacy column after migration |
| Disconnect | No coordinated GitHub disconnect | Requests grant revocation, clears the matching ciphertext, then ends all Authify sessions |

No additional service or dependency was introduced. Every Authify replica now needs the same persistent encryption key, separate from all JWT and GitHub app secrets. This implementation supports the public GitHub API. GitHub Enterprise would need its own approved destination policy.

## Coding concepts to study

1. **Authentication and authorization.** The JWT filter establishes the Authify user. Spring injects that principal into GithubController. The repository queries the active provider for that account. A GitHub access token delegates GitHub API permissions and stays on the server. The session JWT and provider credential have independent lifetimes.
2. **Authenticated encryption.** GitHub needs the original bearer value, so a one-way password hash cannot support these requests. GithubTokenCipher uses Java's AES-256-GCM implementation with a fresh random 12-byte nonce per write and a 128-bit authentication tag. The v1 envelope stores the nonce and ciphertext with tag in Base64. Base64 is only an encoding. The account ID and provider ID are authenticated as additional data. Decryption requires the same identities. See the [Java Cipher contract](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/javax/crypto/Cipher.html) and [OWASP storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html).
3. **Secret lifetime.** The login DTO excludes the token from JSON and has no generated field dump. The JPA entity only holds ciphertext. Decrypted strings still exist briefly in JVM memory. Protect heap dumps, request tracing, DB bind logging and access to secrets. Encryption at rest cannot defend against a compromised application that can read the key.
4. **Transactions and concurrency.** OauthUserService persists the user, encrypted provider and AUTH-01 session in a transaction. The migration takes row locks and rolls back on inconsistent or unreadable credentials. Disconnect uses a conditional update against the previous ciphertext so a concurrent replacement cannot be silently erased.
5. **Testing at boundaries.** GithubTokenCipherTest checks round trips, identity binding, bad configuration, altered data and serialization. GithubProviderPostgresTest uses real JPA repositories and PostgreSQL with synthetic GitHub responses. It exercises two OAuth callbacks, all five read paths, database migration, key rotation and disconnect.

## System design decisions

- **Independent failure domains.** PostgreSQL holds ciphertext. Inject a high-entropy key at runtime from a managed secret store. Keep key access narrower than database access and audit it. This is application-level encryption with a shared symmetric key. There is no cloud KMS integration or automatic rotation.
- **Login versus disconnect.** Signing out expires DevSync sessions only. Confirming disconnect sends a CSRF-protected POST to `/api/v1/github/disconnect`. Authify calls [GitHub's delete-authorization endpoint](https://docs.github.com/en/rest/apps/oauth-applications#delete-an-app-authorization). This revokes the app grant for that GitHub account, including its other tokens. The local profile remains for future authorization.
- **Distributed failure.** A database transaction cannot roll back a GitHub revocation. A confirmed upstream 204 is required before local removal. A timeout, rejected request or local commit failure can leave different state on either side. Check GitHub's authorized applications and the local link before retrying. A 409 indicates a changed credential. Reauthorize if necessary. There is no background reconciliation worker.
- **Errors.** Missing or unreadable credentials yield 503 GITHUB_CREDENTIAL_UNAVAILABLE. Provider rejection yields 502 GITHUB_REAUTH_REQUIRED for a GitHub 401, or 502 GITHUB_UNAVAILABLE for other upstream failures. These are separate from Authify's refreshable 401s. No provider response body is echoed by this adapter.

## Rollout and key rotation

1. Verify the baseline account tables exist and [AUTH-01](authentication-recovery.md#rollout) has been applied. Back up PostgreSQL securely. Drain traffic and stop old writers. Use a maintenance window because the migration handles all linked rows in one transaction.
2. From the Authify repository with the target database selected, run `psql -v ON_ERROR_STOP=1 -1 -f userloginservice/src/main/resources/db/migration/V002__github_credentials.sql`. The SQL prepares columns. It does not encrypt data. Keep the legacy column for startup checks.
3. Generate 32 cryptographically random bytes once in a secret manager, encode in standard Base64 and inject as `GITHUB_TOKEN_KEY`. Do not put the value in source, Docker build arguments, shell history or React environment variables. Keep the same value across restarts. Missing or malformed configuration prevents startup.
4. Start a single isolated Authify instance with `GITHUB_TOKEN_MIGRATE=true`. The Spring runner encrypts legacy values, rewrites existing envelopes and clears legacy fields atomically. Conflicting fields or authentication failures require investigation before retry. Do not route traffic to the instance during this step.
5. Verify the count below is zero. With migration off the startup runner refuses lingering legacy GitHub values. Check a synthetic login and repository read. Restart all instances with `GITHUB_TOKEN_MIGRATE=false` and the same key, then admit traffic.

```sql
SELECT count(*) FROM oauth_provider
WHERE oauth_provider = 'github' AND access_token IS NOT NULL;
```

For rotation, drain traffic and repeat the migration with a new current key and the old one in `GITHUB_TOKEN_PREVIOUS_KEY`. Restart without the previous key after verification. Keep protected historical keys only as required for backup recovery. Do not roll back to a plaintext writer. A failed migration leaves the previous data in place. A lost key requires backup recovery or user reauthorization. Old backups and WAL may still contain legacy plaintext until they expire. Review retained copies, authorized scopes and revocation needs separately.

## Release checks

Use the disposable PostgreSQL settings in the [test guide](authentication-recovery.md#automated-verification). The PostgreSQL tests skip if AUTH_TEST_JDBC_URL is absent. In staging, use a dedicated test GitHub account. Check initial authorization, a second login, repository listing, commit history and detail, language totals, and logout with access recovery. Confirm regular sign-out retains the provider grant. Exercise disconnect only with the test account and confirm the grant is gone in GitHub, both browser profiles lose access, and later authorization reconnects the same account. Inspect sanitized logs and trace settings without printing credential values.
