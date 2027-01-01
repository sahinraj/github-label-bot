import { minimatch } from "minimatch";
import { getCategory, isExclusiveCategory, type LabelsConfig, type RulesConfig } from "./config.js";

export interface IssueInput {
  number: number;
  title: string;
  body: string;
  author: string;
  isPullRequest: boolean;
  branch?: string;
  files?: string[];
  additions?: number;
  deletions?: number;
  existingLabels: string[];
}

export interface MatchResult {
  labels: string[];
  sizeLabel: string | null;
  usedFallback: boolean;
  reasons: Record<string, string>;
}

/**
 * Pure deterministic classifier.
 * Precedence for exclusive categories (e.g. type:*, priority:*):
 *   title_prefixes > branch_prefixes > authors > keywords(title) > keywords(body) > paths
 * Multi-select categories (area:*, status:*) accumulate matches from all sources.
 */
export function matchLabels(
  input: IssueInput,
  rules: RulesConfig,
  labelsConfig: LabelsConfig
): MatchResult {
  const canonicalByLower = new Map<string, string>();
  for (const def of labelsConfig.labels) {
    canonicalByLower.set(def.name.toLowerCase(), def.name);
  }

  const reasons: Record<string, string> = {};
  const chosenExclusive = new Map<string, string>(); // category -> label
  const multiLabels = new Set<string>();

  const recordMatch = (rawName: string, reason: string) => {
    const canonical = canonicalByLower.get(rawName.toLowerCase()) ?? rawName;
    if (isExclusiveCategory(canonical, labelsConfig)) {
      const cat = getCategory(canonical)!;
      if (!chosenExclusive.has(cat)) {
        chosenExclusive.set(cat, canonical);
        reasons[canonical] = reason;
      }
    } else if (!multiLabels.has(canonical)) {
      multiLabels.add(canonical);
      reasons[canonical] = reason;
    }
  };

  // 1. PR size label (always computed independently for PRs).
  let sizeLabel: string | null = null;
  let sizeRiskFallback: { label: string; totalLines: number } | null = null;
  if (input.isPullRequest && typeof input.additions === "number" && typeof input.deletions === "number") {
    const totalLines = input.additions + input.deletions;
    for (const rule of rules.size) {
      if (rule.max_lines === null || totalLines <= rule.max_lines) {
        sizeLabel = canonicalByLower.get(rule.label.toLowerCase()) ?? rule.label;
        recordMatch(sizeLabel, `diff size: ${totalLines} lines`);
        if (rule.risk_label) {
          sizeRiskFallback = { label: rule.risk_label, totalLines };
        }
        break;
      }
    }
  }

  // 2. Title prefixes (highest precedence).
  const title = input.title ?? "";
  for (const rule of rules.title_prefixes) {
    const re = new RegExp(rule.pattern, "i");
    if (re.test(title.trim())) {
      for (const lbl of rule.labels) {
        recordMatch(lbl, `title prefix: /${rule.pattern}/i`);
      }
    }
  }

  // 3. Branch prefixes (PRs only).
  if (input.isPullRequest && input.branch) {
    const branchLower = input.branch.toLowerCase();
    for (const rule of rules.branch_prefixes) {
      if (branchLower.startsWith(rule.prefix.toLowerCase())) {
        for (const lbl of rule.labels) {
          recordMatch(lbl, `branch prefix: ${rule.prefix}`);
        }
      }
    }
  }

  // 4. Author rules.
  if (input.author) {
    const authorLower = input.author.toLowerCase();
    for (const rule of rules.authors) {
      if (minimatch(authorLower, rule.login.toLowerCase(), { nocase: true })) {
        for (const lbl of rule.labels) {
          recordMatch(lbl, `author: ${input.author}`);
        }
      }
    }
  }

  // 5a. Keyword rules in title first (higher precedence than body).
  for (const rule of rules.keywords) {
    if (!rule.match_in.includes("title")) continue;
    const re = new RegExp(rule.pattern, "i");
    if (re.test(title)) {
      for (const lbl of rule.labels) {
        recordMatch(lbl, `title keyword: /${rule.pattern}/i`);
      }
    }
  }

  // 5b. Keyword rules in body.
  const body = input.body ?? "";
  if (body) {
    for (const rule of rules.keywords) {
      if (!rule.match_in.includes("body")) continue;
      const re = new RegExp(rule.pattern, "i");
      if (re.test(body)) {
        for (const lbl of rule.labels) {
          recordMatch(lbl, `body keyword: /${rule.pattern}/i`);
        }
      }
    }
  }

  // 6. File path globs (PRs only).
  if (input.isPullRequest && Array.isArray(input.files) && input.files.length > 0) {
    for (const rule of rules.paths) {
      const matchedFile = input.files.find((file) =>
        rule.globs.some((glob) => minimatch(file, glob, { dot: true, nocase: true }))
      );
      if (matchedFile) {
        for (const lbl of rule.labels) {
          recordMatch(lbl, `path: ${matchedFile}`);
        }
      }
    }
  }

  // 7. Size-based risk fallback (lowest precedence — never overrides security/CI/infra/docs rules).
  let usedSizeRiskFallback = false;
  if (sizeRiskFallback && !chosenExclusive.has("risk")) {
    recordMatch(
      sizeRiskFallback.label,
      `diff size risk: ${sizeRiskFallback.totalLines} lines`
    );
    usedSizeRiskFallback = true;
  }

  // Collect matched content labels (exclude size:* and automatic size-derived risk:* fallback).
  const sizeRiskLabel = usedSizeRiskFallback ? sizeRiskFallback?.label : null;
  const contentMatches = [
    ...Array.from(chosenExclusive.values()).filter((l) => l !== sizeLabel && l !== sizeRiskLabel),
    ...Array.from(multiLabels),
  ];

  // Fallback only if nothing meaningful matched AND item has no existing content labels.
  let usedFallback = false;
  const hasExistingContent = input.existingLabels.some((lbl) => {
    const cat = getCategory(lbl);
    return cat !== "size" && cat !== "risk";
  });
  if (contentMatches.length === 0 && !hasExistingContent && rules.fallback_labels.length > 0) {
    usedFallback = true;
    for (const fb of rules.fallback_labels) {
      recordMatch(fb, "fallback (no rule matched)");
    }
  }

  const all = [...Array.from(chosenExclusive.values()), ...Array.from(multiLabels)].sort();
  return { labels: all, sizeLabel, usedFallback, reasons };
}
