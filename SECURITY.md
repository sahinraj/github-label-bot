# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in `github-label-bot`, please **do not** open a public GitHub issue.

Instead, report it privately via **GitHub Security Advisories** on this repository:
https://github.com/sahinraj/github-label-bot/security/advisories/new

Please include a clear description, reproduction steps, and potential impact. You should receive an acknowledgment within a few days.

## Supported Versions

| Version | Supported |
| --- | --- |
| `1.x` | Yes |

## Security Model & Hardening Checklist

When running your own copy of `github-label-bot` in a **public** repository:

1. **Scope `LABEL_BOT_TOKEN` to the minimum required permissions:**
   - **Issues:** Read and write
   - **Pull requests:** Read and write
   - **Metadata:** Read (automatic)
   - Prefer **Only select repositories** (public repos only) over **All repositories** if you do not need private repo access.
   - Set an expiration (e.g., 30–90 days) and rotate regularly.
2. **Keep `skip_private: true` in `config/settings.yml`** when running in a public repo so private repositories are neither queried from the GitHub API nor logged in public Actions runs.
   - Even if you explicitly opt in (`skip_private: false`), private repo names, label names, issue numbers, file paths, and raw HTTP error messages are redacted from logs.
3. **Never trigger the privileged workflow on `pull_request`:**
   - `.github/workflows/label-bot.yml` only runs on `push` to `main`, `schedule`, and `workflow_dispatch`.
   - Third-party Actions are pinned to immutable commit SHAs with `persist-credentials: false`.
4. **Protect `main` with branch rulesets:**
   - Require pull requests and the `verify` CI check before merging changes that run with `LABEL_BOT_TOKEN`.
5. **Keep secrets out of git:**
   - Enable GitHub Secret Scanning and Push Protection (both enabled on this repository).
