# Security Policy

## Supported Versions

Security updates and dependency/static-analysis fixes are maintained for the current `7.0.x` release line:

| Version | Supported |
| ------- | --------- |
| `7.0.x` | Yes |
| `< 7.0` | No |

## Reporting a Vulnerability

Please **do not** disclose unpatched security vulnerabilities in public GitHub Issues, Discussions, or Pull Requests.

Instead, report vulnerabilities privately through GitHub's private vulnerability reporting channel:

1. Open the repository **Security** tab -> **Advisories** -> **Report a vulnerability** (`https://github.com/rc2nkqg7vm-lgtm/skill-harnesser/security/advisories/new`).
2. Include reproduction steps, affected script or module paths (for example `scripts/fetch-remote-skill.mjs`, `scripts/git-hygiene-guard.mjs`, or `scripts/decide-harness.mjs`), and expected vs actual behavior.

## Response & Disclosure Timeline

- **Initial acknowledgment:** within 48 hours of report submission.
- **Triage & severity assessment:** within 5 business days.
- **Fix & advisory publication:** coordinated privately on `rc2nkqg7vm-lgtm/skill-harnesser` once a verified patch and regression test pass CI.

## Scope Notes

`skill-harnesser` enforces zero external runtime dependencies and runs local security vetting (`vetSkillSecurity`), prompt-injection sanitization, secret-leak gates, and staged-git hygiene auditing (`cleanGitAudit`) deterministically in offline Node.js >= 20. Bypassing any of these gates constitutes a security defect.
