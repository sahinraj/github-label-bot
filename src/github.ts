import { Octokit } from "@octokit/rest";
import { minimatch } from "minimatch";
import type { SettingsConfig } from "./config.js";
import type { IssueInput } from "./matcher.js";
import type { RepoLabel } from "./sync.js";
import type { TimelineLabelEvent } from "./labeler.js";

export interface ManagedRepo {
  owner: string;
  repo: string;
  fullName: string;
  archived: boolean;
  fork: boolean;
  private: boolean;
}

export interface AuthIdentity {
  login: string;
  isBot: boolean;
}

export function createOctokit(token: string): Octokit {
  return new Octokit({
    auth: token,
    userAgent: "github-label-bot/1.0",
  });
}

export async function getAuthenticatedIdentity(octokit: Octokit): Promise<AuthIdentity> {
  // Fine-grained PATs and classic PATs support users.getAuthenticated();
  // GITHUB_TOKEN inside Actions may return 403, so fall back cleanly to env.
  try {
    const { data } = await octokit.users.getAuthenticated();
    return { login: data.login, isBot: data.type === "Bot" };
  } catch {
    const actor = process.env.GITHUB_ACTOR ?? "github-actions[bot]";
    return { login: actor, isBot: actor.endsWith("[bot]") };
  }
}

export function shouldManageRepo(repo: ManagedRepo, settings: SettingsConfig): boolean {
  if (settings.skip_archived && repo.archived) return false;
  if (settings.skip_forks && repo.fork) return false;
  if (settings.skip_private && repo.private) return false;

  for (const pattern of settings.exclude) {
    if (
      minimatch(repo.fullName, pattern, { nocase: true }) ||
      minimatch(repo.repo, pattern, { nocase: true })
    ) {
      return false;
    }
  }
  return true;
}

export async function listManagedRepos(
  octokit: Octokit,
  settings: SettingsConfig,
  identity: AuthIdentity
): Promise<ManagedRepo[]> {
  const seen = new Map<string, ManagedRepo>();

  const addRepo = (r: {
    name: string;
    full_name: string;
    owner?: { login: string } | null;
    archived?: boolean;
    fork: boolean;
    private: boolean;
  }) => {
    const owner = r.owner?.login;
    if (!owner) return;
    const item: ManagedRepo = {
      owner,
      repo: r.name,
      fullName: r.full_name,
      archived: Boolean(r.archived),
      fork: r.fork,
      private: r.private,
    };
    if (shouldManageRepo(item, settings)) {
      seen.set(item.fullName.toLowerCase(), item);
    }
  };

  const targetOwner = settings.owner || identity.login;

  const visibility = settings.skip_private ? "public" : "all";

  if (!settings.owner && !identity.isBot) {
    const repos = await octokit.paginate(octokit.repos.listForAuthenticatedUser, {
      affiliation: "owner",
      visibility,
      per_page: 100,
    });
    for (const r of repos) addRepo(r);
  } else if (targetOwner) {
    try {
      const repos = await octokit.paginate(octokit.repos.listForOrg, {
        org: targetOwner,
        type: visibility,
        per_page: 100,
      });
      for (const r of repos) addRepo(r);
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status === 404) {
        const repos = await octokit.paginate(octokit.repos.listForUser, {
          username: targetOwner,
          per_page: 100,
        });
        for (const r of repos) addRepo(r);
      } else {
        throw err;
      }
    }
  }

  for (const org of settings.orgs) {
    if (org.toLowerCase() === targetOwner.toLowerCase()) continue;
    const repos = await octokit.paginate(octokit.repos.listForOrg, {
      org,
      type: visibility,
      per_page: 100,
    });
    for (const r of repos) addRepo(r);
  }

  return Array.from(seen.values()).sort((a, b) => a.fullName.localeCompare(b.fullName));
}

export async function listRepoLabels(
  octokit: Octokit,
  owner: string,
  repo: string
): Promise<RepoLabel[]> {
  const data = await octokit.paginate(octokit.issues.listLabelsForRepo, {
    owner,
    repo,
    per_page: 100,
  });
  return data.map((l) => ({
    name: l.name,
    color: l.color,
    description: l.description ?? null,
  }));
}

export async function listIssuesWithLabel(
  octokit: Octokit,
  owner: string,
  repo: string,
  label: string
): Promise<Array<{ number: number; labels: string[] }>> {
  const data = await octokit.paginate(octokit.issues.listForRepo, {
    owner,
    repo,
    state: "all",
    labels: label,
    per_page: 100,
  });
  return data.map((i) => ({
    number: i.number,
    labels: i.labels.map((l) => (typeof l === "string" ? l : l.name ?? "")).filter(Boolean),
  }));
}

export async function listTargetIssues(
  octokit: Octokit,
  owner: string,
  repo: string,
  state: "open" | "all",
  maxItems: number
): Promise<IssueInput[]> {
  const results: IssueInput[] = [];
  let page = 1;

  while (true) {
    const perPage = maxItems > 0 ? Math.min(100, maxItems - results.length) : 100;
    if (perPage <= 0) break;

    const { data } = await octokit.issues.listForRepo({
      owner,
      repo,
      state,
      per_page: perPage,
      page,
      sort: "updated",
      direction: "desc",
    });

    if (data.length === 0) break;

    for (const item of data) {
      const existingLabels = item.labels
        .map((l) => (typeof l === "string" ? l : l.name ?? ""))
        .filter(Boolean);
      const isPullRequest = Boolean(item.pull_request);

      const input: IssueInput = {
        number: item.number,
        title: item.title,
        body: item.body ?? "",
        author: item.user?.login ?? "",
        isPullRequest,
        existingLabels,
      };

      if (isPullRequest) {
        const prDetails = await fetchPullRequestDetails(octokit, owner, repo, item.number);
        Object.assign(input, prDetails);
      }

      results.push(input);
      if (maxItems > 0 && results.length >= maxItems) break;
    }

    if (data.length < perPage) break;
    page += 1;
  }

  return results;
}

export async function fetchPullRequestDetails(
  octokit: Octokit,
  owner: string,
  repo: string,
  pullNumber: number
): Promise<Pick<IssueInput, "branch" | "files" | "additions" | "deletions">> {
  const { data: pr } = await octokit.pulls.get({
    owner,
    repo,
    pull_number: pullNumber,
  });

  const files: string[] = [];
  for (let page = 1; page <= 3; page += 1) {
    const { data } = await octokit.pulls.listFiles({
      owner,
      repo,
      pull_number: pullNumber,
      per_page: 100,
      page,
    });
    for (const f of data) files.push(f.filename);
    if (data.length < 100) break;
  }

  return {
    branch: pr.head.ref,
    files,
    additions: pr.additions,
    deletions: pr.deletions,
  };
}

export async function fetchSingleIssueInput(
  octokit: Octokit,
  owner: string,
  repo: string,
  issueNumber: number
): Promise<IssueInput> {
  const { data: item } = await octokit.issues.get({
    owner,
    repo,
    issue_number: issueNumber,
  });

  const isPullRequest = Boolean(item.pull_request);
  const input: IssueInput = {
    number: item.number,
    title: item.title,
    body: item.body ?? "",
    author: item.user?.login ?? "",
    isPullRequest,
    existingLabels: item.labels
      .map((l) => (typeof l === "string" ? l : l.name ?? ""))
      .filter(Boolean),
  };

  if (isPullRequest) {
    Object.assign(input, await fetchPullRequestDetails(octokit, owner, repo, issueNumber));
  }

  return input;
}

export async function fetchLabelTimeline(
  octokit: Octokit,
  owner: string,
  repo: string,
  issueNumber: number
): Promise<TimelineLabelEvent[]> {
  const events = await octokit.paginate(octokit.issues.listEventsForTimeline, {
    owner,
    repo,
    issue_number: issueNumber,
    per_page: 100,
  });

  const result: TimelineLabelEvent[] = [];
  for (const ev of events) {
    const e = ev as {
      event?: string;
      label?: { name?: string };
      actor?: { login?: string; type?: string } | null;
    };
    if ((e.event === "labeled" || e.event === "unlabeled") && e.label?.name) {
      result.push({
        event: e.event,
        labelName: e.label.name,
        actorLogin: e.actor?.login ?? "",
        actorIsBot: e.actor?.type === "Bot",
      });
    }
  }
  return result;
}
