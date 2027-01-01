# github-label-bot

A **zero-cloud, zero-LLM, 100% GitHub-native** bot that enforces the exact same label taxonomy across all your repositories and deterministically auto-labels open issues and pull requests.

No servers to host. No database. No AI API keys. Just one repository, three YAML files, and GitHub Actions.

---

## Features

- **Single source of truth** (`config/labels.yml`): consistent names, colors, and descriptions synced across every managed repository.
- **Strict enforcement with safe migration**: prunes unknown/drifted labels so every repo matches `config/labels.yml` — and migrates alias labels (e.g. `bug` → `type:bug`, `enhancement` → `type:feat`, `documentation` → `type:docs`) onto issues and PRs **before** deleting the old label.
- **Deterministic auto-labeling** (`config/rules.yml`):
  - **PR diff size** (`size:xs` → `size:xl`)
  - **Conventional commit / title prefixes** (`fix:`, `feat:`, `docs:`, …)
  - **Branch prefixes** (`fix/`, `feat/`, `dependabot/`, …)
  - **Author rules** (`dependabot[bot]`, `renovate[bot]`, `github-actions[bot]`)
  - **Title/body keyword regexes**
  - **File path globs** (e.g. `.github/**` → `area:ci`, `**/*.md` → `area:docs`)
  - **Fallback**: `status:needs-triage` when nothing matches an unlabeled item
- **Single-select categories**: `type:*`, `priority:*`, and `size:*` are enforced as `exclusive: true`; `status:*` and `area:*` allow multiple labels.
- **Respects human edits**: checks GitHub's timeline API so it never re-adds a label a human removed, and never overwrites a human-applied exclusive label.
- **Safe exclusions**: skips archived and forked repos by default, plus custom glob patterns in `config/settings.yml`.
- **Two modes**:
  1. **Zero per-repo files** (default): central GitHub Actions workflow runs on config pushes, schedule (every 15 min on public repos; hourly recommended on private free-tier repos), and manual dispatch.
  2. **Optional instant per-repo labeling**: reusable `workflow_call` included in `.github/workflows/reusable-label.yml`.

---

## Quick Start (2 Minutes)

1. **Fork or copy** this repository (keep it **public** for unlimited free GitHub Actions minutes).
2. **Create a fine-grained Personal Access Token (PAT)** on GitHub:
   - *Resource owner*: your account (or org)
   - *Repository access*: **All repositories**
   - *Permissions* → Repository permissions:
     - **Issues**: Read and write
     - **Pull requests**: Read and write
     - **Metadata**: Read (auto-selected)
3. **Add it as a secret** in your copy of this repo:
   - Go to **Settings → Secrets and variables → Actions → New repository secret**
   - Name: `LABEL_BOT_TOKEN`
   - Value: your PAT
4. **Customize the 3 config files** (optional — works out of the box):
   - [`config/labels.yml`](config/labels.yml) — labels, colors, descriptions, categories, aliases
   - [`config/rules.yml`](config/rules.yml) — deterministic matching rules
   - [`config/settings.yml`](config/settings.yml) — exclusions, pruning, backfill scope, `dry_run`
5. **Test safely with Dry Run**:
   - Go to **Actions → Label Bot → Run workflow**
   - Leave **`dry_run: true`** checked and inspect the planned creates, updates, alias migrations, prunes, and issue/PR labels in the log.
6. **Go live**: push a config change or run the workflow manually with `dry_run: false`. From then on it runs automatically on schedule and on every config push.

> **Note on pruning:** `prune_unknown_labels: true` is enabled by default so every repo stays 100% identical to `config/labels.yml`. Standard GitHub default labels (`bug`, `enhancement`, `documentation`, `wontfix`, `invalid`, `duplicate`, `question`, `good first issue`, `help wanted`) are automatically mapped via `aliases` **before** deletion. Set `prune_unknown_labels: false` in `config/settings.yml` if you want to keep extra repo-specific labels untouched.

---

## Optional: Instant Per-Repo Labeling

If you want labels applied within seconds of opening an issue or PR (instead of waiting for the central schedule), add this tiny file to any repository as `.github/workflows/auto-label.yml`:

```yaml
name: Auto Label

on:
  issues:
    types: [opened, edited]
  pull_request:
    types: [opened, edited, synchronize]

jobs:
  label:
    uses: <your-username>/github-label-bot/.github/workflows/reusable-label.yml@main
    with:
      config_repo: <your-username>/github-label-bot
      issue_number: ${{ github.event.issue.number || github.event.pull_request.number }}
```

---

## Default Label Taxonomy

35 lowercase `category:value` labels with distinct, high-contrast colors and descriptions on every label:

| Category | Mode | Labels |
| --- | --- | --- |
| `type:*` | single-select | `bug`, `feat`, `docs`, `chore`, `refactor`, `perf`, `security`, `test` |
| `priority:*` | single-select | `p0-critical`, `p1-high`, `p2-medium`, `p3-low` |
| `risk:*` | single-select | `high`, `medium`, `low` |
| `status:*` | multi-select | `needs-triage`, `ready-for-review`, `needs-fixes`, `needs-reviewer`, `blocked`, `approved`, `wontfix`, `duplicate` |
| `area:*` | multi-select | `ci`, `deps`, `infra`, `docs`, `api`, `ui`, `security` |
| `size:*` | single-select (always recomputed) | `xs` (≤10), `s` (≤50), `m` (≤200), `l` (≤500), `xl` (>500) |

### Rule Precedence (for single-select categories)

When multiple rules match an exclusive category like `type:*`, `priority:*`, or `risk:*`, the highest-precedence match wins:

1. `title_prefixes` (e.g. `fix: ...`)
2. `branch_prefixes` (e.g. `feat/...`)
3. `authors` (e.g. `dependabot[bot]`)
4. `keywords` in **title**
5. `keywords` in **body**
6. `paths` (PR changed files — e.g. `.github/**` sets `risk:high`)
7. `size` `risk_label` fallback (lowest — applies `risk:*` from diff size only if no explicit risk rule matched)

Multi-select categories (`area:*`, `status:*`) collect matches from all sources.

---

## Local Development & CLI

```bash
npm install
npm run typecheck
npm test

# Dry-run against one repo or all repos
LABEL_BOT_TOKEN=ghp_... npm run dry-run
LABEL_BOT_TOKEN=ghp_... node dist/src/cli.js --repo owner/repo --dry-run
LABEL_BOT_TOKEN=ghp_... node dist/src/cli.js --repo owner/repo --issue 42 --dry-run
LABEL_BOT_TOKEN=ghp_... node dist/src/cli.js --sync-only --no-prune --dry-run
```

## Security Notes

- `LABEL_BOT_TOKEN` is stored as an encrypted GitHub Actions secret and never exposed to fork PRs (`label-bot.yml` does not trigger on `pull_request`).
- `skip_private: true` is enabled by default so private repo names, custom label names, and PR file paths are never exposed in public Actions logs. If you opt in to private repos (`skip_private: false`), detailed per-repo log lines are automatically redacted.
- Scope your fine-grained PAT strictly to **Issues (Read & write)** and **Pull requests (Read & write)**, and rotate it on expiration.
- Keep `main` protected if you add collaborators, since code merged to `main` runs with `LABEL_BOT_TOKEN`.

---

## License

[MIT](LICENSE)
