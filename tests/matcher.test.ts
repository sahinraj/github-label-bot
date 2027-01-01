import assert from "node:assert/strict";
import { describe, it } from "node:test";
import path from "node:path";
import { loadConfig } from "../src/config.js";
import { matchLabels } from "../src/matcher.js";

const config = loadConfig(path.resolve(process.cwd(), "config"));

describe("matchLabels", () => {
  it("computes PR size labels accurately across boundaries", () => {
    const xs = matchLabels(
      { number: 1, title: "Update", body: "", author: "alice", isPullRequest: true, additions: 4, deletions: 6, existingLabels: [] },
      config.rules,
      config.labels
    );
    assert.equal(xs.sizeLabel, "size:xs");
    assert.ok(xs.labels.includes("size:xs"));

    const m = matchLabels(
      { number: 2, title: "Update", body: "", author: "alice", isPullRequest: true, additions: 120, deletions: 30, existingLabels: [] },
      config.rules,
      config.labels
    );
    assert.equal(m.sizeLabel, "size:m");

    const xl = matchLabels(
      { number: 3, title: "Update", body: "", author: "alice", isPullRequest: true, additions: 600, deletions: 25, existingLabels: [] },
      config.rules,
      config.labels
    );
    assert.equal(xl.sizeLabel, "size:xl");
  });

  it("gives title prefix precedence over file paths for exclusive type:* while keeping area:*", () => {
    const res = matchLabels(
      {
        number: 10,
        title: "fix: repair broken CI workflow",
        body: "",
        author: "alice",
        isPullRequest: true,
        branch: "patch-1",
        files: [".github/workflows/ci.yml", "README.md"],
        additions: 12,
        deletions: 3,
        existingLabels: [],
      },
      config.rules,
      config.labels
    );
    assert.ok(res.labels.includes("type:bug"));
    assert.ok(!res.labels.includes("type:chore"));
    assert.ok(!res.labels.includes("type:docs"));
    assert.ok(res.labels.includes("area:ci"));
    assert.ok(res.labels.includes("area:docs"));
    assert.ok(res.labels.includes("size:s"));
    assert.equal(res.usedFallback, false);
  });

  it("matches dependabot and branch prefixes", () => {
    const res = matchLabels(
      {
        number: 11,
        title: "Bump yaml from 2.6.0 to 2.7.0",
        body: "",
        author: "dependabot[bot]",
        isPullRequest: true,
        branch: "dependabot/npm_and_yarn/yaml-2.7.0",
        files: ["package.json", "package-lock.json"],
        additions: 5,
        deletions: 5,
        existingLabels: [],
      },
      config.rules,
      config.labels
    );
    assert.ok(res.labels.includes("type:chore"));
    assert.ok(res.labels.includes("area:deps"));
    assert.ok(res.labels.includes("size:xs"));
  });

  it("detects security & priority keywords from title and body", () => {
    const res = matchLabels(
      {
        number: 12,
        title: "Token validation bypass",
        body: "Critical CVE-2026-12345 vulnerability causing auth bypass in production.",
        author: "bob",
        isPullRequest: false,
        existingLabels: [],
      },
      config.rules,
      config.labels
    );
    assert.ok(res.labels.includes("type:security"));
    assert.ok(res.labels.includes("area:security"));
    assert.ok(res.labels.includes("risk:high"));
    assert.ok(res.labels.includes("priority:p0-critical"));
  });

  it("lets CI path risk:high override tiny PR diff-size risk:low, while using size fallback otherwise", () => {
    const ciPr = matchLabels(
      {
        number: 15,
        title: "chore: tweak timeout",
        body: "",
        author: "alice",
        isPullRequest: true,
        branch: "patch-2",
        files: [".github/workflows/release.yml"],
        additions: 1,
        deletions: 1,
        existingLabels: [],
      },
      config.rules,
      config.labels
    );
    assert.ok(ciPr.labels.includes("size:xs"));
    assert.ok(ciPr.labels.includes("risk:high"));
    assert.ok(!ciPr.labels.includes("risk:low"));

    const plainLargePr = matchLabels(
      {
        number: 16,
        title: "refactor: reorganize internals",
        body: "",
        author: "alice",
        isPullRequest: true,
        branch: "refactor/core",
        files: ["src/engine.ts"],
        additions: 220,
        deletions: 100,
        existingLabels: [],
      },
      config.rules,
      config.labels
    );
    assert.ok(plainLargePr.labels.includes("size:l"));
    assert.ok(plainLargePr.labels.includes("risk:high"));
  });

  it("matches action-oriented status keywords", () => {
    const res = matchLabels(
      {
        number: 17,
        title: "Update docs [ready for review]",
        body: "",
        author: "carol",
        isPullRequest: false,
        existingLabels: [],
      },
      config.rules,
      config.labels
    );
    assert.ok(res.labels.includes("status:ready-for-review"));
    assert.ok(res.labels.includes("type:docs"));
    assert.ok(res.labels.includes("risk:low"));
  });

  it("falls back to status:needs-triage when nothing matches and issue has no labels", () => {
    const res = matchLabels(
      {
        number: 13,
        title: "Thoughts on naming conventions?",
        body: "Just wondering what people prefer here.",
        author: "carol",
        isPullRequest: false,
        existingLabels: [],
      },
      config.rules,
      config.labels
    );
    assert.deepEqual(res.labels, ["status:needs-triage"]);
    assert.equal(res.usedFallback, true);
  });

  it("does not apply fallback when issue already has a non-size label", () => {
    const res = matchLabels(
      {
        number: 14,
        title: "Thoughts on naming conventions?",
        body: "",
        author: "carol",
        isPullRequest: false,
        existingLabels: ["area:docs"],
      },
      config.rules,
      config.labels
    );
    assert.deepEqual(res.labels, []);
    assert.equal(res.usedFallback, false);
  });
});
