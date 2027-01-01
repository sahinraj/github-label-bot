import {
  getCategory,
  isAlwaysRecomputeCategory,
  isExclusiveCategory,
  type LabelsConfig,
  type SettingsConfig,
} from "./config.js";
import type { MatchResult } from "./matcher.js";

export interface TimelineLabelEvent {
  event: "labeled" | "unlabeled";
  labelName: string;
  actorLogin: string;
  actorIsBot: boolean;
}

export interface LabelApplicationPlan {
  add: string[];
  remove: string[];
  skippedHumanOverrides: string[];
  skippedHumanExclusive: string[];
}

export function isBotActor(
  actorLogin: string,
  actorIsBot: boolean,
  botLogin: string,
  settings: SettingsConfig
): boolean {
  if (actorIsBot) return true;
  const lower = actorLogin.toLowerCase();
  if (lower === botLogin.toLowerCase() && settings.bot_actors.includes(lower)) return true;
  return settings.bot_actors.includes(lower);
}

/**
 * Given matched labels, current labels on an issue/PR, and timeline events,
 * computes exact labels to add/remove while enforcing:
 * - exclusive (single-select) categories
 * - human override protection (never re-add a label a human removed)
 * - human-applied exclusive protection (never swap out a human's type:/priority:)
 * - personal-PAT safe mode (when running as a non-Bot user, avoid replacing existing
 *   non-always_recompute exclusive labels)
 */
export function planIssueLabels(params: {
  match: MatchResult;
  existingLabels: string[];
  timeline: TimelineLabelEvent[];
  labelsConfig: LabelsConfig;
  settings: SettingsConfig;
  authenticatedLogin: string;
  authenticatedIsBot: boolean;
}): LabelApplicationPlan {
  const {
    match,
    existingLabels,
    timeline,
    labelsConfig,
    settings,
    authenticatedLogin,
    authenticatedIsBot,
  } = params;

  const existingByLower = new Map<string, string>();
  for (const l of existingLabels) existingByLower.set(l.toLowerCase(), l);

  // Track latest event per label (lower-cased) to know who last labeled/unlabeled it.
  const humanRemoved = new Set<string>();
  const lastLabeledBy = new Map<string, { login: string; isBot: boolean }>();

  for (const ev of timeline) {
    const lower = ev.labelName.toLowerCase();
    const isBot = isBotActor(ev.actorLogin, ev.actorIsBot, authenticatedLogin, settings);
    if (ev.event === "unlabeled") {
      if (!isBot) humanRemoved.add(lower);
      lastLabeledBy.delete(lower);
    } else if (ev.event === "labeled") {
      humanRemoved.delete(lower);
      lastLabeledBy.set(lower, { login: ev.actorLogin, isBot });
    }
  }

  const runningAsDedicatedBot =
    authenticatedIsBot || settings.bot_actors.includes(authenticatedLogin.toLowerCase());

  const add: string[] = [];
  const remove = new Set<string>();
  const skippedHumanOverrides: string[] = [];
  const skippedHumanExclusive: string[] = [];

  for (const target of match.labels) {
    const targetLower = target.toLowerCase();
    if (existingByLower.has(targetLower)) continue;

    // Never re-add a label explicitly removed by a human.
    if (settings.respect_human_overrides && humanRemoved.has(targetLower)) {
      skippedHumanOverrides.push(target);
      continue;
    }

    if (isExclusiveCategory(target, labelsConfig)) {
      const targetCat = getCategory(target)!;
      const alwaysRecompute = isAlwaysRecomputeCategory(target, labelsConfig);
      const existingInCategory = existingLabels.filter((lbl) => getCategory(lbl) === targetCat);

      if (existingInCategory.length > 0) {
        if (!alwaysRecompute && settings.respect_human_exclusive) {
          // If running with a personal PAT (not a dedicated Bot account), we can't safely
          // distinguish owner-applied vs bot-applied labels, so leave existing choice intact.
          if (!runningAsDedicatedBot) {
            skippedHumanExclusive.push(target);
            continue;
          }
          const hasHumanApplied = existingInCategory.some((lbl) => {
            const info = lastLabeledBy.get(lbl.toLowerCase());
            return !info || !info.isBot;
          });
          if (hasHumanApplied) {
            skippedHumanExclusive.push(target);
            continue;
          }
        }

        // Safe to swap previous label(s) in this exclusive category.
        for (const oldLbl of existingInCategory) {
          remove.add(oldLbl);
        }
      }
    }

    add.push(target);
  }

  // If the item now has a non-fallback label added (or already present), clean up status:needs-triage
  // if it was previously bot-applied.
  const needsTriageLower = "status:needs-triage";
  const hasRealMatch = match.labels.some(
    (l) => l.toLowerCase() !== needsTriageLower && getCategory(l) !== "size"
  );
  if (hasRealMatch && existingByLower.has(needsTriageLower)) {
    const info = lastLabeledBy.get(needsTriageLower);
    if (runningAsDedicatedBot && info?.isBot) {
      remove.add(existingByLower.get(needsTriageLower)!);
    }
  }

  return {
    add,
    remove: Array.from(remove),
    skippedHumanOverrides,
    skippedHumanExclusive,
  };
}
