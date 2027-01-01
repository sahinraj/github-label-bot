(() => {
  "use strict";

  // Mirrors config/labels.yml exactly.
  const CATEGORIES = {
    type: { exclusive: true, description: "Kind of work or report (single-select per issue/PR)." },
    priority: { exclusive: true, description: "Urgency level (single-select per issue/PR)." },
    risk: { exclusive: true, description: "Merge and review risk level (single-select per issue/PR)." },
    status: { exclusive: false, description: "Action-oriented workflow state (multi-select allowed)." },
    area: { exclusive: false, description: "System component or surface touched (multi-select allowed)." },
    size: { exclusive: true, alwaysRecompute: true, description: "Pull request diff size — lines added + deleted (always recomputed)." },
  };

  const LABELS = [
    { name: "type:bug", color: "D73A4A", description: "Something isn't working as expected", aliases: ["bug", "defect", "regression"] },
    { name: "type:feat", color: "1A7F37", description: "New feature or enhancement", aliases: ["enhancement", "feature", "feat"] },
    { name: "type:docs", color: "0969DA", description: "Documentation improvements or additions", aliases: ["documentation", "docs"] },
    { name: "type:chore", color: "6E7781", description: "Maintenance, dependencies, or routine housekeeping", aliases: ["chore", "maintenance"] },
    { name: "type:refactor", color: "8250DF", description: "Code restructuring without behavior change", aliases: ["refactor", "cleanup"] },
    { name: "type:perf", color: "BF8700", description: "Performance improvement or optimization", aliases: ["performance", "perf"] },
    { name: "type:security", color: "A40E26", description: "Security vulnerability, hardening, or audit", aliases: ["security", "vulnerability"] },
    { name: "type:test", color: "0A7C86", description: "Tests, fixtures, or testing infrastructure", aliases: ["test", "tests", "testing"] },

    { name: "priority:p0-critical", color: "B60205", description: "Critical outage, data loss, or urgent blocker", aliases: ["p0", "critical", "sev0"] },
    { name: "priority:p1-high", color: "D93F0B", description: "High priority — address soon", aliases: ["p1", "high priority", "sev1"] },
    { name: "priority:p2-medium", color: "E3B341", description: "Normal priority", aliases: ["p2", "medium priority", "sev2"] },
    { name: "priority:p3-low", color: "2DA44E", description: "Low priority / nice to have", aliases: ["p3", "low priority", "sev3"] },

    { name: "risk:high", color: "CF222E", description: "High merge risk — security, CI/infra, or large diff", aliases: ["merge-risk:high", "needs-review:HIGH"] },
    { name: "risk:medium", color: "BC4C00", description: "Medium merge risk — API, deps, or moderate diff", aliases: ["merge-risk:medium", "needs-review:MEDIUM"] },
    { name: "risk:low", color: "1F883D", description: "Low merge risk — docs, tests, or small diff", aliases: ["merge-risk:low"] },

    { name: "status:needs-triage", color: "FBCA04", description: "Needs initial review and classification", aliases: ["needs-triage", "triage", "question"] },
    { name: "status:ready-for-review", color: "0E8A16", description: "Scoped and ready for maintainer review", aliases: ["status:ready", "ready", "ready-for-review", "good first issue", "help wanted"] },
    { name: "status:needs-fixes", color: "D93F0B", description: "Author changes required before review can proceed", aliases: ["requires-submitter-fixes", "needs-fix", "changes-requested"] },
    { name: "status:needs-reviewer", color: "006B75", description: "Waiting on an assigned reviewer", aliases: ["needs-reviewer"] },
    { name: "status:blocked", color: "9A1B41", description: "Blocked by another issue, PR, or external dependency", aliases: ["blocked"] },
    { name: "status:approved", color: "0969DA", description: "Approved by a maintainer and ready to merge", aliases: ["approved"] },
    { name: "status:wontfix", color: "57606A", description: "This will not be worked on", aliases: ["wontfix", "invalid"] },
    { name: "status:duplicate", color: "8C959F", description: "Duplicate of an existing issue or PR", aliases: ["duplicate", "duplicate-review"] },

    { name: "area:ci", color: "006B75", description: "CI/CD workflows, GitHub Actions, and automation", aliases: ["ci", "github-actions", "workflow"] },
    { name: "area:deps", color: "0550AE", description: "Package dependencies and lockfiles", aliases: ["dependencies", "deps"] },
    { name: "area:infra", color: "6639BA", description: "Infrastructure, containers, and deployment config", aliases: ["infra", "docker", "devops"] },
    { name: "area:docs", color: "0969DA", description: "Docs site, guides, and README files", aliases: [] },
    { name: "area:api", color: "1D76DB", description: "Backend, endpoints, schemas, and data layer", aliases: ["api", "backend"] },
    { name: "area:ui", color: "BF3989", description: "Frontend, components, styles, and UX", aliases: ["ui", "frontend"] },
    { name: "area:security", color: "A40E26", description: "Auth, permissions, cryptography, and secrets handling", aliases: [] },

    { name: "size:xs", color: "2DA44E", description: "Pull request with <= 10 lines changed", aliases: [] },
    { name: "size:s", color: "7EE787", description: "Pull request with 11–50 lines changed", aliases: [] },
    { name: "size:m", color: "F2CC60", description: "Pull request with 51–200 lines changed", aliases: [] },
    { name: "size:l", color: "E16F24", description: "Pull request with 201–500 lines changed", aliases: [] },
    { name: "size:xl", color: "CF222E", description: "Pull request with > 500 lines changed", aliases: [] },
  ];

  // Mirrors config/rules.yml exactly.
  const RULES = {
    size: [
      { label: "size:xs", maxLines: 10, riskLabel: "risk:low" },
      { label: "size:s", maxLines: 50, riskLabel: "risk:low" },
      { label: "size:m", maxLines: 200, riskLabel: "risk:medium" },
      { label: "size:l", maxLines: 500, riskLabel: "risk:high" },
      { label: "size:xl", maxLines: null, riskLabel: "risk:high" },
    ],
    titlePrefixes: [
      { pattern: "^fix(\\([^)]+\\))?!?:", labels: ["type:bug"] },
      { pattern: "^feat(\\([^)]+\\))?!?:", labels: ["type:feat"] },
      { pattern: "^docs(\\([^)]+\\))?!?:", labels: ["type:docs", "area:docs", "risk:low"] },
      { pattern: "^chore(\\([^)]+\\))?!?:", labels: ["type:chore"] },
      { pattern: "^refactor(\\([^)]+\\))?!?:", labels: ["type:refactor"] },
      { pattern: "^perf(\\([^)]+\\))?!?:", labels: ["type:perf"] },
      { pattern: "^test(\\([^)]+\\))?!?:", labels: ["type:test", "risk:low"] },
      { pattern: "^ci(\\([^)]+\\))?!?:", labels: ["type:chore", "area:ci", "risk:high"] },
      { pattern: "^build(\\([^)]+\\))?!?:", labels: ["type:chore"] },
      { pattern: "^(sec|security)(\\([^)]+\\))?!?:", labels: ["type:security", "area:security", "risk:high"] },
    ],
    branchPrefixes: [
      { prefix: "fix/", labels: ["type:bug"] },
      { prefix: "bugfix/", labels: ["type:bug"] },
      { prefix: "hotfix/", labels: ["type:bug", "priority:p1-high", "risk:high"] },
      { prefix: "feat/", labels: ["type:feat"] },
      { prefix: "feature/", labels: ["type:feat"] },
      { prefix: "docs/", labels: ["type:docs", "area:docs", "risk:low"] },
      { prefix: "chore/", labels: ["type:chore"] },
      { prefix: "refactor/", labels: ["type:refactor"] },
      { prefix: "perf/", labels: ["type:perf"] },
      { prefix: "test/", labels: ["type:test", "risk:low"] },
      { prefix: "ci/", labels: ["area:ci", "type:chore", "risk:high"] },
      { prefix: "security/", labels: ["type:security", "area:security", "risk:high"] },
      { prefix: "dependabot/", labels: ["type:chore", "area:deps", "risk:medium"] },
      { prefix: "renovate/", labels: ["type:chore", "area:deps", "risk:medium"] },
    ],
    authors: [
      { login: "dependabot[bot]", labels: ["type:chore", "area:deps", "risk:medium"] },
      { login: "dependabot-preview[bot]", labels: ["type:chore", "area:deps", "risk:medium"] },
      { login: "renovate[bot]", labels: ["type:chore", "area:deps", "risk:medium"] },
      { login: "github-actions[bot]", labels: ["type:chore", "area:ci"] },
    ],
    keywords: [
      { pattern: "\\b(security|vuln(erability)?|cve-\\d{4}-\\d+|xss|sql\\s*injection|csrf|auth\\s*bypass|secret\\s*leak)\\b", matchIn: ["title", "body"], labels: ["type:security", "area:security", "risk:high"] },
      { pattern: "\\b(bug|crash(es|ed|ing)?|broken|regression|exception|stack\\s*trace|fails?|failing|failure|error)\\b", matchIn: ["title"], labels: ["type:bug"] },
      { pattern: "\\b(feature|request|add\\s+support|implement|enhance(ment)?|proposal)\\b", matchIn: ["title"], labels: ["type:feat"] },
      { pattern: "\\b(perf(ormance)?|slow(ness)?|latency|memory\\s*leak|optimi[sz]e|timeout)\\b", matchIn: ["title"], labels: ["type:perf"] },
      { pattern: "\\b(refactor|clean\\s*up|tech\\s*debt|simplify|restructure)\\b", matchIn: ["title"], labels: ["type:refactor"] },
      { pattern: "\\b(docs?|readme|typo|documentation|guide)\\b", matchIn: ["title"], labels: ["type:docs", "area:docs", "risk:low"] },
      { pattern: "\\b(tests?|unit\\s*test|integration\\s*test|e2e|coverage|flaky)\\b", matchIn: ["title"], labels: ["type:test", "risk:low"] },
      { pattern: "\\b(p0|sev0|critical|outage|production\\s+down|data\\s+loss|emergency)\\b", matchIn: ["title", "body"], labels: ["priority:p0-critical", "risk:high"] },
      { pattern: "\\b(p1|sev1|urgent|blocker|high\\s+priority)\\b", matchIn: ["title"], labels: ["priority:p1-high", "risk:high"] },
      { pattern: "\\b(p2|sev2|medium\\s+priority)\\b", matchIn: ["title"], labels: ["priority:p2-medium"] },
      { pattern: "\\b(p3|sev3|low\\s+priority|nice\\s+to\\s+have|minor)\\b", matchIn: ["title"], labels: ["priority:p3-low"] },
      { pattern: "\\b(blocked|waiting\\s+on|depends\\s+on)\\b", matchIn: ["title"], labels: ["status:blocked"] },
      { pattern: "\\b(ready\\s+for\\s+review)\\b", matchIn: ["title"], labels: ["status:ready-for-review"] },
      { pattern: "\\b(needs\\s+fix(es)?|changes\\s+requested|requires\\s+submitter\\s+fixes)\\b", matchIn: ["title"], labels: ["status:needs-fixes"] },
      { pattern: "\\b(needs\\s+reviewer)\\b", matchIn: ["title"], labels: ["status:needs-reviewer"] },
      { pattern: "\\b(duplicate\\s+of|dup\\s+of)\\b", matchIn: ["title", "body"], labels: ["status:duplicate"] },
    ],
    paths: [
      { globs: [".github/**"], labels: ["area:ci", "type:chore", "risk:high"] },
      { globs: ["**/auth/**", "**/security/**", "**/crypto/**", "SECURITY.md"], labels: ["area:security", "risk:high"] },
      { globs: ["Dockerfile*", "**/Dockerfile*", "docker-compose*", "**/docker-compose*", "terraform/**", "k8s/**", "helm/**", "infra/**"], labels: ["area:infra", "risk:high"] },
      { globs: ["**/*.md", "**/*.mdx", "docs/**"], labels: ["area:docs", "type:docs", "risk:low"] },
      { globs: ["package.json", "package-lock.json", "pnpm-lock.yaml", "yarn.lock", "requirements*.txt", "pyproject.toml", "poetry.lock", "go.mod", "go.sum", "Cargo.toml", "Cargo.lock", "Gemfile", "Gemfile.lock"], labels: ["area:deps", "type:chore", "risk:medium"] },
      { globs: ["test/**", "tests/**", "__tests__/**", "**/*.test.*", "**/*.spec.*"], labels: ["type:test", "risk:low"] },
      { globs: ["**/*.css", "**/*.scss", "**/*.tsx", "**/*.jsx", "**/*.vue", "**/*.svelte", "src/ui/**", "src/components/**", "web/**", "frontend/**"], labels: ["area:ui"] },
      { globs: ["api/**", "server/**", "backend/**", "src/api/**", "src/routes/**", "src/controllers/**", "**/schema.prisma", "migrations/**"], labels: ["area:api", "risk:medium"] },
    ],
    fallbackLabels: ["status:needs-triage"],
  };

  const PRESETS = {
    bugfix: {
      kind: "pr",
      author: "alice",
      title: "fix(ci): repair broken pages workflow on Node 24",
      body: "",
      branch: "patch-1",
      lines: 15,
      files: ".github/workflows/pages.yml, README.md",
    },
    dependabot: {
      kind: "pr",
      author: "dependabot[bot]",
      title: "chore(deps): bump minimatch from 10.2.6 to 11.0.25",
      body: "Bumps minimatch from 10.2.6 to 11.0.25.",
      branch: "dependabot/npm_and_yarn/minimatch-11.0.25",
      lines: 21,
      files: "package.json, package-lock.json",
    },
    security: {
      kind: "issue",
      author: "bob",
      title: "Token validation bypass on callback endpoint",
      body: "Critical CVE-2026-12345 vulnerability allowing auth bypass in production.",
      branch: "",
      lines: 0,
      files: "",
    },
    triage: {
      kind: "issue",
      author: "carol",
      title: "Thoughts on naming conventions?",
      body: "Just wondering what people prefer here.",
      branch: "",
      lines: 0,
      files: "",
    },
  };

  const CODE_SNIPPETS = {
    labels: {
      path: "config/labels.yml",
      content: `version: 1

categories:
  type:
    exclusive: true      # single-select per issue/PR
  priority:
    exclusive: true
  risk:
    exclusive: true
  status:
    exclusive: false     # multi-select allowed
  area:
    exclusive: false
  size:
    exclusive: true
    always_recompute: true

labels:
  - name: "type:bug"
    color: "D73A4A"
    description: "Something isn't working as expected"
    aliases: ["bug", "defect", "regression"]
  - name: "risk:high"
    color: "CF222E"
    description: "High merge risk — security, CI/infra, or large diff"
    aliases: ["merge-risk:high", "needs-review:HIGH"]`,
    },
    rules: {
      path: "config/rules.yml",
      content: `version: 1

size:
  - { label: "size:xs", max_lines: 10,   risk_label: "risk:low" }
  - { label: "size:s",  max_lines: 50,   risk_label: "risk:low" }
  - { label: "size:m",  max_lines: 200,  risk_label: "risk:medium" }
  - { label: "size:l",  max_lines: 500,  risk_label: "risk:high" }
  - { label: "size:xl", max_lines: null, risk_label: "risk:high" }

paths:
  - globs: [".github/**"]
    labels: ["area:ci", "type:chore", "risk:high"]
  - globs: ["**/*.md", "docs/**"]
    labels: ["area:docs", "type:docs", "risk:low"]

fallback_labels:
  - "status:needs-triage"`,
    },
    settings: {
      path: "config/settings.yml",
      content: `version: 1

owner: ""                # defaults to token owner
orgs: []

skip_archived: true
skip_forks: true
skip_private: true       # safe default for public repos

exclude: []              # e.g. ["*/sandbox-*"]

prune_unknown_labels: true
migrate_aliases: true

enable_auto_labeling: true
backfill_state: "open"
dry_run: false

respect_human_overrides: true
respect_human_exclusive: true`,
    },
    instant: {
      path: ".github/workflows/auto-label.yml (optional caller)",
      content: `name: Auto Label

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
      issue_number: \${{ github.event.issue.number || github.event.pull_request.number }}`,
    },
  };

  const labelByName = new Map(LABELS.map((l) => [l.name, l]));

  function getCategory(name) {
    const idx = name.indexOf(":");
    return idx > 0 ? name.slice(0, idx).toLowerCase() : null;
  }

  function contrastText(hex) {
    const clean = hex.replace(/^#/, "");
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    // Relative luminance (WCAG)
    const toLin = (c) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    const lum = 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
    return lum > 0.36 ? "#14282e" : "#ffffff";
  }

  function globToRegex(glob) {
    let re = "^";
    for (let i = 0; i < glob.length; i++) {
      const ch = glob[i];
      const next = glob[i + 1];
      if (ch === "*" && next === "*") {
        const after = glob[i + 2];
        if (after === "/") {
          re += "(?:.*/)?";
          i += 2;
        } else {
          re += ".*";
          i += 1;
        }
      } else if (ch === "*") {
        re += "[^/]*";
      } else if (ch === "?") {
        re += "[^/]";
      } else if (/[.+^${}()|[\]\\]/.test(ch)) {
        re += "\\" + ch;
      } else {
        re += ch;
      }
    }
    return new RegExp(re + "$", "i");
  }

  function evaluateRules(input) {
    const chosenExclusive = new Map();
    const multiLabels = new Set();
    const reasons = {};

    const record = (name, reason) => {
      const cat = getCategory(name);
      if (cat && CATEGORIES[cat]?.exclusive) {
        if (!chosenExclusive.has(cat)) {
          chosenExclusive.set(cat, name);
          reasons[name] = reason;
        }
      } else if (!multiLabels.has(name)) {
        multiLabels.add(name);
        reasons[name] = reason;
      }
    };

    let sizeLabel = null;
    let sizeRiskFallback = null;
    if (input.isPullRequest && Number.isFinite(input.lines) && input.lines >= 0) {
      for (const rule of RULES.size) {
        if (rule.maxLines === null || input.lines <= rule.maxLines) {
          sizeLabel = rule.label;
          record(sizeLabel, `diff size: ${input.lines} lines`);
          if (rule.riskLabel) {
            sizeRiskFallback = { label: rule.riskLabel, lines: input.lines };
          }
          break;
        }
      }
    }

    const title = (input.title || "").trim();
    for (const rule of RULES.titlePrefixes) {
      if (new RegExp(rule.pattern, "i").test(title)) {
        rule.labels.forEach((lbl) => record(lbl, `title prefix: /${rule.pattern}/i`));
      }
    }

    if (input.isPullRequest && input.branch) {
      const branchLower = input.branch.toLowerCase();
      for (const rule of RULES.branchPrefixes) {
        if (branchLower.startsWith(rule.prefix.toLowerCase())) {
          rule.labels.forEach((lbl) => record(lbl, `branch prefix: ${rule.prefix}`));
        }
      }
    }

    if (input.author) {
      const authorLower = input.author.toLowerCase();
      for (const rule of RULES.authors) {
        if (authorLower === rule.login.toLowerCase()) {
          rule.labels.forEach((lbl) => record(lbl, `author: ${input.author}`));
        }
      }
    }

    for (const rule of RULES.keywords) {
      if (rule.matchIn.includes("title") && new RegExp(rule.pattern, "i").test(input.title || "")) {
        rule.labels.forEach((lbl) => record(lbl, "title keyword match"));
      }
    }

    if (input.body) {
      for (const rule of RULES.keywords) {
        if (rule.matchIn.includes("body") && new RegExp(rule.pattern, "i").test(input.body)) {
          rule.labels.forEach((lbl) => record(lbl, "body keyword match"));
        }
      }
    }

    if (input.isPullRequest && input.files.length > 0) {
      for (const rule of RULES.paths) {
        const hit = input.files.find((f) => rule.globs.some((g) => globToRegex(g).test(f)));
        if (hit) {
          rule.labels.forEach((lbl) => record(lbl, `path: ${hit}`));
        }
      }
    }

    let usedSizeRiskFallback = false;
    if (sizeRiskFallback && !chosenExclusive.has("risk")) {
      record(sizeRiskFallback.label, `diff size risk: ${sizeRiskFallback.lines} lines`);
      usedSizeRiskFallback = true;
    }

    const sizeRiskLabel = usedSizeRiskFallback ? sizeRiskFallback.label : null;
    const contentMatches = [
      ...Array.from(chosenExclusive.values()).filter((l) => l !== sizeLabel && l !== sizeRiskLabel),
      ...Array.from(multiLabels),
    ];

    let usedFallback = false;
    if (contentMatches.length === 0) {
      usedFallback = true;
      RULES.fallbackLabels.forEach((fb) => record(fb, "fallback (no rule matched)"));
    }

    const labels = [...Array.from(chosenExclusive.values()), ...Array.from(multiLabels)].sort();
    return { labels, reasons, usedFallback };
  }

  function makeChip(name) {
    const def = labelByName.get(name);
    const bg = def ? `#${def.color}` : "#ededed";
    const fg = contrastText(bg);
    const span = document.createElement("span");
    span.className = "label-chip";
    span.style.setProperty("--chip-bg", bg);
    span.style.setProperty("--chip-fg", fg);
    span.textContent = name;
    return span;
  }

  // --- Taxonomy explorer ---
  const taxonomyGrid = document.getElementById("taxonomy-grid");
  const categorySummary = document.getElementById("category-summary");
  const filterButtons = Array.from(document.querySelectorAll(".filter-btn"));

  function renderTaxonomy(category) {
    const filtered = category === "all" ? LABELS : LABELS.filter((l) => getCategory(l.name) === category);

    if (category === "all") {
      categorySummary.textContent =
        "Showing all 35 canonical labels. Single-select categories (type, priority, risk, size) keep at most one label per item; status and area allow multiple.";
    } else {
      const meta = CATEGORIES[category];
      const mode = meta.exclusive ? "single-select" : "multi-select";
      categorySummary.textContent = `${category}:* (${mode}) — ${meta.description}`;
    }

    taxonomyGrid.replaceChildren();
    for (const lbl of filtered) {
      const cat = getCategory(lbl.name);
      const isExcl = CATEGORIES[cat]?.exclusive;

      const card = document.createElement("article");
      card.className = "tax-item";

      const top = document.createElement("div");
      top.className = "tax-top";
      top.appendChild(makeChip(lbl.name));

      const hex = document.createElement("span");
      hex.className = "tax-hex";
      hex.textContent = `#${lbl.color.toLowerCase()}`;
      top.appendChild(hex);

      const desc = document.createElement("p");
      desc.className = "tax-desc";
      desc.textContent = lbl.description;

      const meta = document.createElement("div");
      meta.className = "tax-meta";

      const mode = document.createElement("span");
      mode.className = "tax-mode";
      mode.textContent = isExcl ? "single-select" : "multi-select";
      meta.appendChild(mode);

      if (lbl.aliases.length > 0) {
        const aliases = document.createElement("span");
        aliases.textContent = `migrates: ${lbl.aliases.join(", ")}`;
        meta.appendChild(aliases);
      }

      card.append(top, desc, meta);
      taxonomyGrid.appendChild(card);
    }
  }

  filterButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      filterButtons.forEach((b) => {
        b.classList.remove("is-active");
        b.setAttribute("aria-selected", "false");
      });
      btn.classList.add("is-active");
      btn.setAttribute("aria-selected", "true");
      renderTaxonomy(btn.dataset.category);
    });
  });

  // --- Rule tester ---
  let currentKind = "pr";
  const kindPrBtn = document.getElementById("kind-pr");
  const kindIssueBtn = document.getElementById("kind-issue");
  const prOnlyFields = document.getElementById("pr-only-fields");
  const inputAuthor = document.getElementById("input-author");
  const inputTitle = document.getElementById("input-title");
  const inputBody = document.getElementById("input-body");
  const inputBranch = document.getElementById("input-branch");
  const inputLines = document.getElementById("input-lines");
  const inputFiles = document.getElementById("input-files");
  const outputCount = document.getElementById("output-count");
  const outputChips = document.getElementById("output-chips");
  const outputTrace = document.getElementById("output-trace");
  const outputNote = document.getElementById("output-note");
  const presetBtns = Array.from(document.querySelectorAll(".preset-btn"));

  function setKind(kind) {
    currentKind = kind;
    const isPr = kind === "pr";
    kindPrBtn.classList.toggle("is-active", isPr);
    kindIssueBtn.classList.toggle("is-active", !isPr);
    prOnlyFields.classList.toggle("is-hidden", !isPr);
  }

  function updateTester() {
    const files = inputFiles.value
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const linesRaw = Number.parseInt(inputLines.value, 10);

    const result = evaluateRules({
      isPullRequest: currentKind === "pr",
      author: inputAuthor.value.trim(),
      title: inputTitle.value,
      body: inputBody.value,
      branch: inputBranch.value.trim(),
      lines: Number.isNaN(linesRaw) ? 0 : Math.max(0, linesRaw),
      files,
    });

    outputCount.textContent = `${result.labels.length} label${result.labels.length === 1 ? "" : "s"}`;

    outputChips.replaceChildren();
    result.labels.forEach((name) => outputChips.appendChild(makeChip(name)));

    outputTrace.replaceChildren();
    result.labels.forEach((name) => {
      const li = document.createElement("li");
      const n = document.createElement("span");
      n.className = "trace-name";
      n.textContent = name;
      const r = document.createElement("span");
      r.className = "trace-reason";
      r.textContent = result.reasons[name] || "rule";
      li.append(n, r);
      outputTrace.appendChild(li);
    });

    if (result.usedFallback) {
      outputNote.textContent =
        "No content rule matched, so the bot applies status:needs-triage as a safe fallback for unlabeled items.";
    } else if (currentKind === "pr") {
      outputNote.textContent =
        "Exclusive categories (type:*, priority:*, size:*) pick only the highest-precedence match. Existing human labels are preserved.";
    } else {
      outputNote.textContent =
        "Issues ignore branch, file path, and diff-size rules. Existing human labels are preserved.";
    }
  }

  function applyPreset(key) {
    const p = PRESETS[key];
    if (!p) return;
    setKind(p.kind);
    inputAuthor.value = p.author;
    inputTitle.value = p.title;
    inputBody.value = p.body;
    inputBranch.value = p.branch;
    inputLines.value = String(p.lines);
    inputFiles.value = p.files;
    updateTester();
  }

  kindPrBtn.addEventListener("click", () => {
    setKind("pr");
    presetBtns.forEach((b) => b.classList.remove("is-active"));
    updateTester();
  });

  kindIssueBtn.addEventListener("click", () => {
    setKind("issue");
    presetBtns.forEach((b) => b.classList.remove("is-active"));
    updateTester();
  });

  [inputAuthor, inputTitle, inputBody, inputBranch, inputLines, inputFiles].forEach((el) => {
    el.addEventListener("input", () => {
      presetBtns.forEach((b) => b.classList.remove("is-active"));
      updateTester();
    });
  });

  presetBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      presetBtns.forEach((b) => b.classList.remove("is-active"));
      btn.classList.add("is-active");
      applyPreset(btn.dataset.preset);
    });
  });

  // --- Code viewer tabs + copy ---
  const codeTabs = Array.from(document.querySelectorAll(".code-tab"));
  const codePath = document.getElementById("code-path");
  const codeContent = document.getElementById("code-content");
  const copyBtn = document.getElementById("copy-code-btn");
  let activeSnippet = "labels";

  function renderCodeTab(tab) {
    const snippet = CODE_SNIPPETS[tab];
    if (!snippet) return;
    activeSnippet = tab;
    codePath.textContent = snippet.path;
    codeContent.textContent = snippet.content;
    copyBtn.textContent = "Copy";
  }

  codeTabs.forEach((btn) => {
    btn.addEventListener("click", () => {
      codeTabs.forEach((b) => {
        b.classList.remove("is-active");
        b.setAttribute("aria-selected", "false");
      });
      btn.classList.add("is-active");
      btn.setAttribute("aria-selected", "true");
      renderCodeTab(btn.dataset.tab);
    });
  });

  copyBtn.addEventListener("click", async () => {
    const text = CODE_SNIPPETS[activeSnippet]?.content || "";
    try {
      await navigator.clipboard.writeText(text);
      copyBtn.textContent = "Copied";
    } catch {
      copyBtn.textContent = "Select text";
    }
    window.setTimeout(() => {
      copyBtn.textContent = "Copy";
    }, 1800);
  });

  // Initial render
  renderTaxonomy("all");
  updateTester();
  renderCodeTab("labels");
})();
