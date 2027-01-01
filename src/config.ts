import fs from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";

export interface CategoryConfig {
  exclusive: boolean;
  always_recompute?: boolean;
  description?: string;
}

export interface LabelDefinition {
  name: string;
  color: string;
  description: string;
  aliases: string[];
}

export interface LabelsConfig {
  version: number;
  categories: Record<string, CategoryConfig>;
  labels: LabelDefinition[];
}

export interface SizeRule {
  label: string;
  max_lines: number | null;
  risk_label?: string;
}

export interface TitlePrefixRule {
  pattern: string;
  labels: string[];
}

export interface BranchPrefixRule {
  prefix: string;
  labels: string[];
}

export interface AuthorRule {
  login: string;
  labels: string[];
}

export interface KeywordRule {
  pattern: string;
  match_in: Array<"title" | "body">;
  labels: string[];
}

export interface PathRule {
  globs: string[];
  labels: string[];
}

export interface RulesConfig {
  version: number;
  size: SizeRule[];
  title_prefixes: TitlePrefixRule[];
  branch_prefixes: BranchPrefixRule[];
  authors: AuthorRule[];
  keywords: KeywordRule[];
  paths: PathRule[];
  fallback_labels: string[];
}

export interface SettingsConfig {
  version: number;
  owner: string;
  orgs: string[];
  skip_archived: boolean;
  skip_forks: boolean;
  skip_private: boolean;
  exclude: string[];
  prune_unknown_labels: boolean;
  migrate_aliases: boolean;
  enable_auto_labeling: boolean;
  backfill_state: "open" | "all";
  max_issues_per_repo: number;
  dry_run: boolean;
  respect_human_overrides: boolean;
  respect_human_exclusive: boolean;
  bot_actors: string[];
}

export interface BotConfig {
  labels: LabelsConfig;
  rules: RulesConfig;
  settings: SettingsConfig;
}

const HEX_COLOR_RE = /^[0-9a-fA-F]{6}$/;

export function normalizeColor(raw: string, labelName: string): string {
  const cleaned = raw.trim().replace(/^#/, "").toLowerCase();
  if (!HEX_COLOR_RE.test(cleaned)) {
    throw new Error(`Invalid hex color "${raw}" for label "${labelName}" (expected 6 hex digits)`);
  }
  return cleaned;
}

export function getCategory(labelName: string): string | null {
  const idx = labelName.indexOf(":");
  if (idx <= 0) return null;
  return labelName.slice(0, idx).toLowerCase();
}

export function isExclusiveCategory(labelName: string, config: LabelsConfig): boolean {
  const cat = getCategory(labelName);
  if (!cat) return false;
  return config.categories[cat]?.exclusive === true;
}

export function isAlwaysRecomputeCategory(labelName: string, config: LabelsConfig): boolean {
  const cat = getCategory(labelName);
  if (!cat) return false;
  return config.categories[cat]?.always_recompute === true;
}

function readYamlFile<T>(filePath: string): T {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Config file not found: ${filePath}`);
  }
  const raw = fs.readFileSync(filePath, "utf8");
  const parsed = parseYaml(raw);
  if (!parsed || typeof parsed !== "object") {
    throw new Error(`Invalid YAML object in ${filePath}`);
  }
  return parsed as T;
}

export function validateConfig(labelsRaw: LabelsConfig, rulesRaw: RulesConfig, settingsRaw: SettingsConfig): BotConfig {
  if (!Array.isArray(labelsRaw.labels) || labelsRaw.labels.length === 0) {
    throw new Error("labels.yml must define at least one label");
  }

  const seenNames = new Set<string>();
  const seenAliases = new Map<string, string>();
  const normalizedLabels: LabelDefinition[] = [];

  for (const label of labelsRaw.labels) {
    const name = label.name?.trim();
    if (!name) {
      throw new Error("Every label in labels.yml must have a non-empty name");
    }
    const lowerName = name.toLowerCase();
    if (seenNames.has(lowerName)) {
      throw new Error(`Duplicate label name in labels.yml: "${name}"`);
    }
    seenNames.add(lowerName);

    const color = normalizeColor(label.color ?? "", name);
    const description = (label.description ?? "").trim();
    if (description.length > 100) {
      throw new Error(`Description for "${name}" exceeds GitHub's 100-character limit (${description.length})`);
    }

    const aliases = Array.isArray(label.aliases)
      ? label.aliases.map((a) => a.trim()).filter(Boolean)
      : [];

    for (const alias of aliases) {
      const lowerAlias = alias.toLowerCase();
      if (lowerAlias === lowerName) continue;
      const existing = seenAliases.get(lowerAlias);
      if (existing && existing !== name) {
        throw new Error(`Alias "${alias}" is mapped to both "${existing}" and "${name}" in labels.yml`);
      }
      seenAliases.set(lowerAlias, name);
    }

    normalizedLabels.push({ name, color, description, aliases });
  }

  // Ensure aliases do not collide with canonical label names.
  for (const [aliasLower, target] of seenAliases.entries()) {
    if (seenNames.has(aliasLower)) {
      throw new Error(`Alias "${aliasLower}" (for "${target}") conflicts with an existing canonical label name`);
    }
  }

  const labels: LabelsConfig = {
    version: labelsRaw.version ?? 1,
    categories: labelsRaw.categories ?? {},
    labels: normalizedLabels,
  };

  // Validate that all labels referenced by rules.yml exist in labels.yml.
  const ensureLabelsExist = (ruleLabels: string[], context: string) => {
    for (const name of ruleLabels) {
      if (!seenNames.has(name.toLowerCase())) {
        throw new Error(`rules.yml (${context}) references unknown label "${name}" not present in labels.yml`);
      }
    }
  };

  const size = Array.isArray(rulesRaw.size) ? rulesRaw.size : [];
  for (const rule of size) {
    ensureLabelsExist([rule.label], "size");
    if (rule.risk_label) ensureLabelsExist([rule.risk_label], "size.risk_label");
  }

  const title_prefixes = Array.isArray(rulesRaw.title_prefixes) ? rulesRaw.title_prefixes : [];
  for (const rule of title_prefixes) ensureLabelsExist(rule.labels, `title_prefixes:${rule.pattern}`);

  const branch_prefixes = Array.isArray(rulesRaw.branch_prefixes) ? rulesRaw.branch_prefixes : [];
  for (const rule of branch_prefixes) ensureLabelsExist(rule.labels, `branch_prefixes:${rule.prefix}`);

  const authors = Array.isArray(rulesRaw.authors) ? rulesRaw.authors : [];
  for (const rule of authors) ensureLabelsExist(rule.labels, `authors:${rule.login}`);

  const keywords = Array.isArray(rulesRaw.keywords) ? rulesRaw.keywords : [];
  for (const rule of keywords) ensureLabelsExist(rule.labels, `keywords:${rule.pattern}`);

  const paths = Array.isArray(rulesRaw.paths) ? rulesRaw.paths : [];
  for (const rule of paths) ensureLabelsExist(rule.labels, `paths:${rule.globs.join(",")}`);

  const fallback_labels = Array.isArray(rulesRaw.fallback_labels) ? rulesRaw.fallback_labels : [];
  ensureLabelsExist(fallback_labels, "fallback_labels");

  const rules: RulesConfig = {
    version: rulesRaw.version ?? 1,
    size,
    title_prefixes,
    branch_prefixes,
    authors,
    keywords,
    paths,
    fallback_labels,
  };

  const settings: SettingsConfig = {
    version: settingsRaw.version ?? 1,
    owner: (settingsRaw.owner ?? "").trim(),
    orgs: Array.isArray(settingsRaw.orgs) ? settingsRaw.orgs.map((o) => o.trim()).filter(Boolean) : [],
    skip_archived: settingsRaw.skip_archived ?? true,
    skip_forks: settingsRaw.skip_forks ?? true,
    skip_private: settingsRaw.skip_private ?? false,
    exclude: Array.isArray(settingsRaw.exclude) ? settingsRaw.exclude.map((p) => p.trim()).filter(Boolean) : [],
    prune_unknown_labels: settingsRaw.prune_unknown_labels ?? true,
    migrate_aliases: settingsRaw.migrate_aliases ?? true,
    enable_auto_labeling: settingsRaw.enable_auto_labeling ?? true,
    backfill_state: settingsRaw.backfill_state === "all" ? "all" : "open",
    max_issues_per_repo: typeof settingsRaw.max_issues_per_repo === "number" ? settingsRaw.max_issues_per_repo : 200,
    dry_run: settingsRaw.dry_run ?? false,
    respect_human_overrides: settingsRaw.respect_human_overrides ?? true,
    respect_human_exclusive: settingsRaw.respect_human_exclusive ?? true,
    bot_actors: Array.isArray(settingsRaw.bot_actors)
      ? settingsRaw.bot_actors.map((a) => a.trim().toLowerCase()).filter(Boolean)
      : ["github-actions[bot]", "dependabot[bot]", "renovate[bot]"],
  };

  return { labels, rules, settings };
}

export function loadConfig(configDir: string): BotConfig {
  const labelsRaw = readYamlFile<LabelsConfig>(path.join(configDir, "labels.yml"));
  const rulesRaw = readYamlFile<RulesConfig>(path.join(configDir, "rules.yml"));
  const settingsRaw = readYamlFile<SettingsConfig>(path.join(configDir, "settings.yml"));
  return validateConfig(labelsRaw, rulesRaw, settingsRaw);
}
