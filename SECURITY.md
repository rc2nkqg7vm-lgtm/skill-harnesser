# Security Policy

## Supported Versions

Security updates and static-analysis fixes are maintained for the current `v7.01.020127` (`7.1.x`) release line:

| Version | Supported |
| ------- | --------- |
| `v7.01.020127` (`7.1.x`) | Yes |
| `< 7.1` | No |

## Reporting a Vulnerability

Please **do not** disclose unpatched security vulnerabilities in public GitHub Issues, Discussions, or Pull Requests.

Instead, report vulnerabilities privately through GitHub's private vulnerability reporting channel:

1. Open the repository **Security** tab -> **Advisories** -> **Report a vulnerability** (`https://github.com/rc2nkqg7vm-lgtm/skill-harnesser/security/advisories/new`).
2. Include reproduction steps, affected script paths (for example `scripts/skill-audit.mjs`, `scripts/clean-git.mjs`, `scripts/destructive-gate.mjs`, or `scripts/constraint-keeper.mjs`), and expected vs actual behavior.

## Response & Disclosure Timeline

- **Initial acknowledgment:** within 48 hours of report submission.
- **Triage & severity assessment:** within 5 business days.
- **Fix & advisory publication:** coordinated privately on `rc2nkqg7vm-lgtm/skill-harnesser` once a verified patch and regression test pass CI.

## Scope Notes

`skill-harnesser` enforces zero external runtime dependencies and runs local pre-command gating (`scripts/destructive-gate.mjs`), git diff secret/URI auditing (`scripts/clean-git.mjs`), constraint checking (`scripts/constraint-keeper.mjs`), and fail-closed supply-chain vetting (`scripts/skill-audit.mjs`) in offline Node.js >= 20. Bypassing host-scoped `GITHUB_TOKEN` checks, fail-closed gates, or approval guards constitutes a security defect.
