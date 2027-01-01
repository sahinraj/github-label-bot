import assert from "node:assert/strict";
import { describe, it } from "node:test";
import path from "node:path";
import { loadConfig } from "../src/config.js";
import { planLabelSync } from "../src/sync.js";

const config = loadConfig(path.resolve(process.cwd(), "config"));

describe("planLabelSync", () => {
  it("creates missing labels, updates drifted metadata, migrates aliases, and prunes unknown labels", () => {
    const existing = [
      { name: "bug", color: "d73a4a", description: "Something isn't working" },
      { name: "enhancement", color: "a2eeef", description: "New feature or request" },
      { name: "type:docs", color: "ff0000", description: "Old desc" },
      { name: "TYPE:BUG", color: "d73a4a", description: "Something isn't working as expected" },
      { name: "random-stale-label", color: "123456", description: "Legacy custom label" },
    ];

    const plan = planLabelSync(existing, config.labels, {
      pruneUnknown: true,
      migrateAliases: true,
    });

    // type:bug matched case-insensitively so it should be updated (casing), not recreated.
    assert.ok(!plan.create.some((l) => l.name === "type:bug"));
    const bugUpdate = plan.update.find((u) => u.currentName === "TYPE:BUG");
    assert.ok(bugUpdate);
    assert.equal(bugUpdate.target.name, "type:bug");

    // type:docs drifted color and description.
    const docsUpdate = plan.update.find((u) => u.currentName === "type:docs");
    assert.ok(docsUpdate);
    assert.equal(docsUpdate.changes.length, 2);

    // Aliases should migrate before deletion.
    assert.deepEqual(
      plan.migrate.sort((a, b) => a.aliasName.localeCompare(b.aliasName)),
      [
        { aliasName: "bug", targetName: "type:bug" },
        { aliasName: "enhancement", targetName: "type:feat" },
      ]
    );

    // All non-canonical labels should be scheduled for pruning.
    assert.deepEqual(
      plan.delete.sort(),
      ["bug", "enhancement", "random-stale-label"]
    );
  });

  it("keeps unknown labels when pruneUnknown is false", () => {
    const existing = [
      { name: "custom-team-label", color: "111111", description: "Keep me" },
      { name: "bug", color: "d73a4a", description: "Default bug" },
    ];

    const plan = planLabelSync(existing, config.labels, {
      pruneUnknown: false,
      migrateAliases: true,
    });

    assert.equal(plan.delete.length, 0);
    assert.equal(plan.migrate.length, 1);
    assert.equal(plan.migrate[0]?.aliasName, "bug");
    assert.equal(plan.migrate[0]?.targetName, "type:bug");
  });

  it("migrates legacy status:ready and unstyled risk/status aliases cleanly", () => {
    const existing = [
      { name: "status:ready", color: "0e8a16", description: "Old name" },
      { name: "merge-risk:high", color: "ededed", description: "" },
      { name: "needs-review:HIGH", color: "ffa500", description: "" },
      { name: "requires-submitter-fixes", color: "d93f0b", description: "" },
    ];

    const plan = planLabelSync(existing, config.labels, {
      pruneUnknown: true,
      migrateAliases: true,
    });

    assert.deepEqual(
      plan.migrate.sort((a, b) => a.aliasName.localeCompare(b.aliasName)),
      [
        { aliasName: "merge-risk:high", targetName: "risk:high" },
        { aliasName: "needs-review:HIGH", targetName: "risk:high" },
        { aliasName: "requires-submitter-fixes", targetName: "status:needs-fixes" },
        { aliasName: "status:ready", targetName: "status:ready-for-review" },
      ]
    );
    assert.equal(plan.delete.length, 4);
  });
});
