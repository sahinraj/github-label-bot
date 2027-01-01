import assert from "node:assert/strict";
import { describe, it } from "node:test";
import path from "node:path";
import { loadConfig } from "../src/config.js";
import { planIssueLabels } from "../src/labeler.js";
import { matchLabels } from "../src/matcher.js";

const config = loadConfig(path.resolve(process.cwd(), "config"));

describe("planIssueLabels", () => {
  it("never re-adds a label explicitly removed by a human", () => {
    const match = matchLabels(
      { number: 1, title: "fix: crash on startup", body: "", author: "alice", isPullRequest: false, existingLabels: [] },
      config.rules,
      config.labels
    );

    const plan = planIssueLabels({
      match,
      existingLabels: [],
      timeline: [
        { event: "labeled", labelName: "type:bug", actorLogin: "label-bot[bot]", actorIsBot: true },
        { event: "unlabeled", labelName: "type:bug", actorLogin: "alice", actorIsBot: false },
      ],
      labelsConfig: config.labels,
      settings: config.settings,
      authenticatedLogin: "label-bot[bot]",
      authenticatedIsBot: true,
    });

    assert.deepEqual(plan.add, []);
    assert.deepEqual(plan.skippedHumanOverrides, ["type:bug"]);
  });

  it("replaces a bot-applied exclusive label when running as a dedicated bot", () => {
    const match = matchLabels(
      { number: 2, title: "feat: add dark mode", body: "", author: "alice", isPullRequest: false, existingLabels: ["type:bug"] },
      config.rules,
      config.labels
    );

    const plan = planIssueLabels({
      match,
      existingLabels: ["type:bug"],
      timeline: [
        { event: "labeled", labelName: "type:bug", actorLogin: "label-bot[bot]", actorIsBot: true },
      ],
      labelsConfig: config.labels,
      settings: config.settings,
      authenticatedLogin: "label-bot[bot]",
      authenticatedIsBot: true,
    });

    assert.deepEqual(plan.add, ["type:feat"]);
    assert.deepEqual(plan.remove, ["type:bug"]);
  });

  it("preserves a human-applied exclusive label", () => {
    const match = matchLabels(
      { number: 3, title: "feat: add dark mode", body: "", author: "alice", isPullRequest: false, existingLabels: ["type:bug"] },
      config.rules,
      config.labels
    );

    const plan = planIssueLabels({
      match,
      existingLabels: ["type:bug"],
      timeline: [
        { event: "labeled", labelName: "type:bug", actorLogin: "alice", actorIsBot: false },
      ],
      labelsConfig: config.labels,
      settings: config.settings,
      authenticatedLogin: "label-bot[bot]",
      authenticatedIsBot: true,
    });

    assert.deepEqual(plan.add, []);
    assert.deepEqual(plan.remove, []);
    assert.deepEqual(plan.skippedHumanExclusive, ["type:feat"]);
  });

  it("always recomputes size:* labels on PR updates even with a personal PAT", () => {
    const match = matchLabels(
      {
        number: 4,
        title: "feat: big change",
        body: "",
        author: "alice",
        isPullRequest: true,
        additions: 300,
        deletions: 50,
        existingLabels: ["size:s", "type:chore"],
      },
      config.rules,
      config.labels
    );

    const plan = planIssueLabels({
      match,
      existingLabels: ["size:s", "type:chore"],
      timeline: [
        { event: "labeled", labelName: "size:s", actorLogin: "owner", actorIsBot: false },
        { event: "labeled", labelName: "type:chore", actorLogin: "owner", actorIsBot: false },
      ],
      labelsConfig: config.labels,
      settings: config.settings,
      authenticatedLogin: "owner",
      authenticatedIsBot: false,
    });

    assert.deepEqual(plan.add, ["risk:high", "size:l"]);
    assert.deepEqual(plan.remove, ["size:s"]);
    assert.deepEqual(plan.skippedHumanExclusive, ["type:feat"]);
  });

  it("clears bot-applied status:needs-triage when a real label is matched", () => {
    const match = matchLabels(
      { number: 5, title: "fix: memory leak", body: "", author: "alice", isPullRequest: false, existingLabels: ["status:needs-triage"] },
      config.rules,
      config.labels
    );

    const plan = planIssueLabels({
      match,
      existingLabels: ["status:needs-triage"],
      timeline: [
        { event: "labeled", labelName: "status:needs-triage", actorLogin: "label-bot[bot]", actorIsBot: true },
      ],
      labelsConfig: config.labels,
      settings: config.settings,
      authenticatedLogin: "label-bot[bot]",
      authenticatedIsBot: true,
    });

    assert.ok(plan.add.includes("type:bug"));
    assert.ok(plan.remove.includes("status:needs-triage"));
  });
});
