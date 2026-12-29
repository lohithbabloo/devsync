---
name: devsync-security-review
description: Review source code for functional bugs, API mismatches, defensive security controls and deployment readiness for DevSync, Authify and AiService. Use for requested vulnerability checks, pre-deployment audits and verification of previously reported fixes.
---

# DevSync security review

Find the sibling repositories from the workspace roots. DevSync has web, userloginservice has web and userloginservice, and aiservice has a root Maven project. Respect narrower requests. Read applicable AGENTS.md, record git status and short HEAD per repository, and distinguish tracked release inputs from local overrides. Never print secrets, environment files, JWTs, raw provider errors or user data. Preserve local work.

Read devsync/docs/deployment-readiness.md for prior issue IDs and docs/authentication-recovery.md for invariants when available. Recheck the current source before carrying a finding forward.

## Source review on every full scan

Trace active routes and actual callers before summarizing tests. Cover both React apps and both Java modules. Inspect changed code and the unchanged consumers it affects. For an incremental review, identify the baseline and state which checks were reused. Never substitute a green build or a pattern match for reading the relevant execution paths.

- Follow login, denial, profile save and reload, repository listing, commit selection and detail, summary generation and session recovery. Compare HTTP method, path prefix, DTO field names, optional values, response status, timing and UI state across each handoff.
- Trace writes to the saved entity and the subsequent read. Check duplicate submissions, cancellation, stale navigation responses, empty pages, missing patches, null provider responses and failure paths that still display success. Look for unused configuration, inconsistent durations, partial persistence and missing rollback behavior.
- Verify expected defensive controls in source and existing tests. Distinguish implementation, configured behavior and observed behavior. Use synthetic fixtures and local mock providers for functional checks. No probing live targets, exploit development or secret disclosure.
- For each finding give the source path and symbol, downstream effect, evidence level (reproduced, source-confirmed, conditional or unverified), suggested fix and regression check. Group related symptoms under previous IDs. Report working controls as well as gaps.

## Local checks

- Trace browser calls through proxy paths, security chains, DTOs, persistence and provider clients. Check HTTPS origins at build and runtime, cookie scope, CSRF, OAuth state, authorization, logout, storage and log redaction. Preserve typed errors, one refresh per tab, one safe replay with its original request ID and validated deep-link returns.
- Check repository ownership, input validation, server-side batch and byte limits, provider timeouts, model policy, consent for sending diffs, spend limits and safe errors. Verify what each Dockerfile copies and how clean builds receive configuration. Check migrations and rollback readiness.
- Inspect installed, trusted local advisory and secret scanners. Use offline databases and redacted output. Record scanner, database freshness, lockfiles and coverage. Do not treat an empty offline npm audit as clearance. Do not upload code, secrets or dependency inventories without explicit approval. Avoid live probes, exploit tests and paid API calls.
- Inspect test setup for external side effects. Use isolated settings and mocks. From each Java module run mvn -o test when cached. From each web folder with dependencies run node node_modules/react-scripts/scripts/test.js --watchAll=false --runInBand --watchman=false then node node_modules/react-scripts/scripts/build.js with BUILD_PATH set to a fresh relative subfolder under build. Record exit codes, test counts, missing suites and any fallback commands separately. Check Git status again.

## Report

Separate code correctness, defensive control verification, dependency and image advisories, and staging evidence. Mark blocked or stale checks explicitly. For a deadline, identify the smallest viable scope, remaining release gates and optional features that can stay disabled. Return a release decision by component, prioritized findings with file and symbol, observed behavior, impact, repair and a measurable acceptance test. Separate confirmed failures from conditional risks and unverified checks. Compare stable issue IDs with the previous report and mark fixed only with evidence. Keep the report in chat unless a file is requested. Do not implement changes or deploy as part of the scan.
