import type { LabelDefinition, LabelsConfig } from "./config.js";

export interface RepoLabel {
  name: string;
  color: string;
  description: string | null;
}

export interface LabelUpdateOp {
  currentName: string;
  target: LabelDefinition;
  changes: string[];
}

export interface AliasMigrationOp {
  aliasName: string;
  targetName: string;
}

export interface LabelSyncPlan {
  create: LabelDefinition[];
  update: LabelUpdateOp[];
  migrate: AliasMigrationOp[];
  delete: string[];
}

export interface SyncOptions {
  pruneUnknown: boolean;
  migrateAliases: boolean;
}

/**
 * Computes the minimal ordered sync plan to make a repository match labels.yml:
 * 1. create missing canonical labels
 * 2. update drifted color/description/casing on existing canonical labels
 * 3. migrate legacy alias labels onto canonical labels (before deletion!)
 * 4. delete unknown labels (if pruneUnknown is true)
 */
export function planLabelSync(
  existingLabels: RepoLabel[],
  labelsConfig: LabelsConfig,
  options: SyncOptions
): LabelSyncPlan {
  const existingByLower = new Map<string, RepoLabel>();
  for (const lbl of existingLabels) {
    existingByLower.set(lbl.name.toLowerCase(), lbl);
  }

  const canonicalLowerSet = new Set<string>();
  const aliasToCanonical = new Map<string, string>();
  for (const def of labelsConfig.labels) {
    canonicalLowerSet.add(def.name.toLowerCase());
    for (const alias of def.aliases) {
      aliasToCanonical.set(alias.toLowerCase(), def.name);
    }
  }

  const create: LabelDefinition[] = [];
  const update: LabelUpdateOp[] = [];
  const migrate: AliasMigrationOp[] = [];
  const del: string[] = [];

  for (const def of labelsConfig.labels) {
    const existing = existingByLower.get(def.name.toLowerCase());
    if (!existing) {
      create.push(def);
      continue;
    }

    const changes: string[] = [];
    if (existing.name !== def.name) {
      changes.push(`name: "${existing.name}" -> "${def.name}"`);
    }
    const existingColor = existing.color.replace(/^#/, "").toLowerCase();
    if (existingColor !== def.color.toLowerCase()) {
      changes.push(`color: #${existingColor} -> #${def.color}`);
    }
    const existingDesc = (existing.description ?? "").trim();
    if (existingDesc !== def.description) {
      changes.push(`description: "${existingDesc}" -> "${def.description}"`);
    }
    if (changes.length > 0) {
      update.push({ currentName: existing.name, target: def, changes });
    }
  }

  for (const existing of existingLabels) {
    const lower = existing.name.toLowerCase();
    if (canonicalLowerSet.has(lower)) continue;

    const aliasTarget = aliasToCanonical.get(lower);
    if (aliasTarget && options.migrateAliases) {
      migrate.push({ aliasName: existing.name, targetName: aliasTarget });
    }

    if (options.pruneUnknown) {
      del.push(existing.name);
    }
  }

  return { create, update, migrate, delete: del };
}
