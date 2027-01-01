import assert from "node:assert/strict";
import { describe, it } from "node:test";
import path from "node:path";
import { loadConfig } from "../src/config.js";
import { shouldManageRepo } from "../src/github.js";

const baseSettings = loadConfig(path.resolve(process.cwd(), "config")).settings;

describe("shouldManageRepo", () => {
  it("skips private repositories when skip_private is true", () => {
    const privateRepo = {
      owner: "alice",
      repo: "secret-project",
      fullName: "alice/secret-project",
      archived: false,
      fork: false,
      private: true,
    };
    const publicRepo = { ...privateRepo, repo: "open-project", fullName: "alice/open-project", private: false };

    assert.equal(shouldManageRepo(privateRepo, { ...baseSettings, skip_private: true }), false);
    assert.equal(shouldManageRepo(publicRepo, { ...baseSettings, skip_private: true }), true);
  });

  it("skips archived, forked, and excluded repositories", () => {
    const settings = { ...baseSettings, skip_archived: true, skip_forks: true, exclude: ["*/sandbox-*"] };

    assert.equal(
      shouldManageRepo(
        { owner: "alice", repo: "old", fullName: "alice/old", archived: true, fork: false, private: false },
        settings
      ),
      false
    );
    assert.equal(
      shouldManageRepo(
        { owner: "alice", repo: "forked", fullName: "alice/forked", archived: false, fork: true, private: false },
        settings
      ),
      false
    );
    assert.equal(
      shouldManageRepo(
        { owner: "alice", repo: "sandbox-demo", fullName: "alice/sandbox-demo", archived: false, fork: false, private: false },
        settings
      ),
      false
    );
  });
});
