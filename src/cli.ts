#!/usr/bin/env node
import path from "node:path";
import { loadConfig, type BotConfig } from "./config.js";
import {
  createOctokit,
  fetchLabelTimeline,
  fetchSingleIssueInput,
  getAuthenticatedIdentity,
  listIssuesWithLabel,
  listManagedRepos,
  listRepoLabels,
  listTargetIssues,
  shouldManageRepo,
  type AuthIdentity,
  type ManagedRepo,
} from "./github.js";
import { planIssueLabels } from "./labeler.js";
import { matchLabels } from "./matcher.js";
import { planLabelSync } from "./sync.js";
import type { Octokit } from "@octokit/rest";

interface CliArgs {
  configDir: string;
  dryRun: boolean | null;
  syncOnly: boolean;
  noPrune: boolean;
  targetRepo: string | null;
  issueNumber: number | null;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    configDir: path.resolve(process.cwd(), "config"),
    dryRun: null,
    syncOnly: false,
    noPrune: false,
    targetRepo: null,
    issueNumber: null,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--dry-run") {
      args.dryRun = true;
    } else if (token === "--no-dry-run") {
      args.dryRun = false;
    } else if (token === "--sync-only") {
      args.syncOnly = true;
    } else if (token === "--no-prune") {
      args.noPrune = true;
    } else if (token === "--config-dir" && argv[i + 1]) {
      args.configDir = path.resolve(argv[++i]!);
    } else if (token === "--repo" && argv[i + 1]) {
      args.targetRepo = argv[++i]!.trim();
    } else if (token === "--issue" && argv[i + 1]) {
      const n = Number.parseInt(argv[++i]!, 10);
      if (Number.isNaN(n) || n <= 0) {
        throw new Error(`Invalid --issue number: ${argv[i]}`);
      }
      args.issueNumber = n;
    } else if (token === "--help" || token === "-h") {
      printUsage();
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${token}`);
    }
  }

  return args;
}

function printUsage(): void {
  console.log(`github-label-bot — zero-cloud, zero-LLM GitHub label sync & auto-labeler

Usage:
  github-label-bot [options]

Options:
  --config-dir <path>   Path to directory with labels.yml, rules.yml, settings.yml (default: ./config)
  --repo <owner/repo>   Run against a single repository only
  --issue <number>      Auto-label a single issue or PR (requires --repo)
  --sync-only           Only sync/migrate/prune labels; skip issue/PR auto-labeling
  --dry-run             Preview changes without modifying GitHub
  --no-dry-run          Force live writes even if settings.yml sets dry_run: true
  --no-prune            Override prune_unknown_labels for this run
  -h, --help            Show this help message
`);
}

interface RepoStats {
  created: number;
  updated: number;
  migrated: number;
  deleted: number;
  labeled: number;
  removedFromIssues: number;
  skippedIssues: number;
}

async function processRepo(params: {
  octokit: Octokit;
  repo: ManagedRepo;
  config: BotConfig;
  identity: AuthIdentity;
  dryRun: boolean;
  syncOnly: boolean;
  pruneUnknown: boolean;
  issueNumber: number | null;
}): Promise<RepoStats> {
  const { octokit, repo, config, identity, dryRun, syncOnly, pruneUnknown, issueNumber } = params;
  const stats: RepoStats = {
    created: 0,
    updated: 0,
    migrated: 0,
    deleted: 0,
    labeled: 0,
    removedFromIssues: 0,
    skippedIssues: 0,
  };
  const prefix = dryRun ? "[DRY-RUN] " : "";
  const redact = repo.private;
  const log = (message: string) => {
    if (!redact) console.log(message);
  };

  console.log(`\n=== ${prefix}${redact ? "[private repository]" : repo.fullName} ===`);

  // 1. Sync repository label definitions (create -> update -> migrate aliases -> prune).
  const existingLabels = await listRepoLabels(octokit, repo.owner, repo.repo);
  const syncPlan = planLabelSync(existingLabels, config.labels, {
    pruneUnknown,
    migrateAliases: config.settings.migrate_aliases,
  });

  for (const lbl of syncPlan.create) {
    log(`  + create label "${lbl.name}" (#${lbl.color})`);
    if (!dryRun) {
      try {
        await octokit.issues.createLabel({
          owner: repo.owner,
          repo: repo.repo,
          name: lbl.name,
          color: lbl.color,
          description: lbl.description,
        });
      } catch (err: unknown) {
        if ((err as { status?: number })?.status !== 422) throw err;
      }
    }
    stats.created += 1;
  }

  for (const upd of syncPlan.update) {
    log(`  ~ update label "${upd.currentName}": ${upd.changes.join(", ")}`);
    if (!dryRun) {
      await octokit.issues.updateLabel({
        owner: repo.owner,
        repo: repo.repo,
        name: upd.currentName,
        new_name: upd.target.name,
        color: upd.target.color,
        description: upd.target.description,
      });
    }
    stats.updated += 1;
  }

  for (const mig of syncPlan.migrate) {
    const affected = await listIssuesWithLabel(octokit, repo.owner, repo.repo, mig.aliasName);
    log(
      `  ↪ migrate alias "${mig.aliasName}" -> "${mig.targetName}" (${affected.length} issue(s)/PR(s))`
    );
    if (!dryRun) {
      for (const issue of affected) {
        const hasTarget = issue.labels.some(
          (l) => l.toLowerCase() === mig.targetName.toLowerCase()
        );
        if (!hasTarget) {
          await octokit.issues.addLabels({
            owner: repo.owner,
            repo: repo.repo,
            issue_number: issue.number,
            labels: [mig.targetName],
          });
        }
      }
    }
    stats.migrated += affected.length;
  }

  for (const name of syncPlan.delete) {
    log(`  - prune unknown label "${name}"`);
    if (!dryRun) {
      try {
        await octokit.issues.deleteLabel({
          owner: repo.owner,
          repo: repo.repo,
          name,
        });
      } catch (err: unknown) {
        if ((err as { status?: number })?.status !== 404) throw err;
      }
    }
    stats.deleted += 1;
  }

  if (syncOnly || !config.settings.enable_auto_labeling) {
    if (redact) {
      console.log(
        `  [redacted] ${stats.created} created, ${stats.updated} updated, ${stats.migrated} migrated, ${stats.deleted} pruned.`
      );
    }
    return stats;
  }

  // 2. Auto-label target issues / PRs.
  const issues =
    issueNumber !== null
      ? [await fetchSingleIssueInput(octokit, repo.owner, repo.repo, issueNumber)]
      : await listTargetIssues(
          octokit,
          repo.owner,
          repo.repo,
          config.settings.backfill_state,
          config.settings.max_issues_per_repo
        );

  for (const issue of issues) {
    const match = matchLabels(issue, config.rules, config.labels);
    const timeline =
      config.settings.respect_human_overrides || config.settings.respect_human_exclusive
        ? await fetchLabelTimeline(octokit, repo.owner, repo.repo, issue.number)
        : [];

    const plan = planIssueLabels({
      match,
      existingLabels: issue.existingLabels,
      timeline,
      labelsConfig: config.labels,
      settings: config.settings,
      authenticatedLogin: identity.login,
      authenticatedIsBot: identity.isBot,
    });

    if (plan.add.length === 0 && plan.remove.length === 0) {
      stats.skippedIssues += 1;
      continue;
    }

    const kind = issue.isPullRequest ? "PR" : "Issue";
    if (plan.add.length > 0) {
      const details = plan.add
        .map((l) => `${l} (${match.reasons[l] ?? "rule"})`)
        .join(", ");
      log(`  #${issue.number} (${kind}) +add: ${details}`);
      if (!dryRun) {
        await octokit.issues.addLabels({
          owner: repo.owner,
          repo: repo.repo,
          issue_number: issue.number,
          labels: plan.add,
        });
      }
      stats.labeled += plan.add.length;
    }

    if (plan.remove.length > 0) {
      log(`  #${issue.number} (${kind}) -remove: ${plan.remove.join(", ")}`);
      if (!dryRun) {
        for (const labelName of plan.remove) {
          try {
            await octokit.issues.removeLabel({
              owner: repo.owner,
              repo: repo.repo,
              issue_number: issue.number,
              name: labelName,
            });
          } catch (err: unknown) {
            if ((err as { status?: number })?.status !== 404) throw err;
          }
        }
      }
      stats.removedFromIssues += plan.remove.length;
    }

    if (plan.skippedHumanOverrides.length > 0) {
      log(
        `  #${issue.number} (${kind}) skipped (human removed): ${plan.skippedHumanOverrides.join(", ")}`
      );
    }
    if (plan.skippedHumanExclusive.length > 0) {
      log(
        `  #${issue.number} (${kind}) skipped (existing exclusive): ${plan.skippedHumanExclusive.join(", ")}`
      );
    }
  }

  if (redact) {
    console.log(
      `  [redacted] ${stats.created} created, ${stats.updated} updated, ${stats.migrated} migrated, ` +
        `${stats.deleted} pruned, ${stats.labeled} labels added, ${stats.removedFromIssues} removed.`
    );
  }

  return stats;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.issueNumber !== null && !args.targetRepo) {
    throw new Error("--issue requires --repo <owner/repo>");
  }

  const token = process.env.LABEL_BOT_TOKEN || process.env.GITHUB_TOKEN || "";
  if (!token) {
    console.error("Missing LABEL_BOT_TOKEN or GITHUB_TOKEN environment variable.");
    process.exit(1);
  }

  const config = loadConfig(args.configDir);
  const dryRun = args.dryRun ?? config.settings.dry_run;
  const pruneUnknown = args.noPrune ? false : config.settings.prune_unknown_labels;

  const octokit = createOctokit(token);
  const identity = await getAuthenticatedIdentity(octokit);

  console.log(
    `Running github-label-bot as ${identity.login} (bot=${identity.isBot}, dry_run=${dryRun}, prune=${pruneUnknown})`
  );
  if (!identity.isBot && !config.settings.bot_actors.includes(identity.login.toLowerCase())) {
    console.log(
      "Note: running with a personal user token — existing exclusive labels (type:*, priority:*) will be preserved conservatively."
    );
  }

  let repos: ManagedRepo[];
  if (args.targetRepo) {
    const parts = args.targetRepo.split("/");
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new Error(`Invalid --repo "${args.targetRepo}" (expected owner/repo)`);
    }
    const { data } = await octokit.repos.get({ owner: parts[0], repo: parts[1] });
    const candidate: ManagedRepo = {
      owner: data.owner.login,
      repo: data.name,
      fullName: data.full_name,
      archived: Boolean(data.archived),
      fork: data.fork,
      private: data.private,
    };
    if (!shouldManageRepo(candidate, config.settings)) {
      const display = candidate.private ? "[private repository]" : candidate.fullName;
      console.log(`Skipping ${display} (excluded by settings.yml).`);
      repos = [];
    } else {
      repos = [candidate];
    }
  } else {
    repos = await listManagedRepos(octokit, config.settings, identity);
  }

  console.log(`Found ${repos.length} managed repositor${repos.length === 1 ? "y" : "ies"}.`);

  const totals: RepoStats = {
    created: 0,
    updated: 0,
    migrated: 0,
    deleted: 0,
    labeled: 0,
    removedFromIssues: 0,
    skippedIssues: 0,
  };

  for (const repo of repos) {
    try {
      const s = await processRepo({
        octokit,
        repo,
        config,
        identity,
        dryRun,
        syncOnly: args.syncOnly,
        pruneUnknown,
        issueNumber: args.issueNumber,
      });
      totals.created += s.created;
      totals.updated += s.updated;
      totals.migrated += s.migrated;
      totals.deleted += s.deleted;
      totals.labeled += s.labeled;
      totals.removedFromIssues += s.removedFromIssues;
      totals.skippedIssues += s.skippedIssues;
    } catch (err) {
      if (repo.private) {
        // Avoid logging raw error messages that may embed private repository API URLs.
        const status = (err as { status?: number })?.status;
        console.error(
          `Error processing [private repository]: ${status ? `HTTP ${status}` : "unexpected error"}`
        );
      } else {
        console.error(`Error processing ${repo.fullName}:`, err instanceof Error ? err.message : err);
      }
      process.exitCode = 1;
    }
  }

  console.log(
    `\nDone${dryRun ? " (DRY-RUN)" : ""}: ` +
      `${totals.created} created, ${totals.updated} updated, ${totals.migrated} alias-migrated, ` +
      `${totals.deleted} pruned, ${totals.labeled} labels added, ${totals.removedFromIssues} removed from issues/PRs.`
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
