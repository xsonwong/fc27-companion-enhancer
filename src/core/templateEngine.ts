import type {
  NormalizedPlayerItem,
  PlayerSourceScope,
  PluginSettings,
  SBCChallenge,
  SBCTemplate,
  StreamlinedSolveResult,
  TraditionalSolveResult,
} from '../types';
import { safeLocalStorageGet, safeLocalStorageSet } from '../utils/env';
import { calcStreamlinedItemScore, isPlayerInPosition } from './eaMath';
import { getProtectionReason, type LockManager } from './protection';
import { evaluateConstraints, getRawCoinPrice } from './sbcSolverTraditional';

const TEMPLATES_STORAGE_KEY = 'fc27_enhancer_templates_v1';

export const PRESET_TEMPLATES: SBCTemplate[] = [
  {
    id: 'preset-dups-storage',
    name: '重複卡 + SBC 倉庫清倉',
    description: '優先使用不可交易重複卡與 SBC Storage 倉庫卡，低分優先，節省球會主力肥料。',
    targetMode: 'traditional',
    isPreset: true,
    includeScopes: ['storage', 'unassigned', 'club'],
    untradeableOnly: true,
    duplicatesFirst: true,
    ignorePosition: false,
    sortOrder: 'rating_asc',
    maxCards: 11,
  },
  {
    id: 'preset-ut-81-83',
    name: '81–83 不可交易肥料',
    description: '從球會及倉庫抽取 81–83 分不可交易金卡，快速填滿日常 Upgrade SBC。',
    targetMode: 'traditional',
    isPreset: true,
    includeScopes: ['storage', 'club'],
    minRating: 81,
    maxRating: 83,
    untradeableOnly: true,
    duplicatesFirst: true,
    ignorePosition: true,
    sortOrder: 'price_asc',
    allowedQualities: ['gold'],
    maxCards: 11,
  },
  {
    id: 'preset-bronze-silver-daily',
    name: '日常銅銀卡升級',
    description: '優先清空低價不可交易銅銀卡（忽略位置），適合 Daily Upgrade SBC。',
    targetMode: 'traditional',
    isPreset: true,
    includeScopes: ['unassigned', 'storage', 'club'],
    maxRating: 74,
    untradeableOnly: false,
    duplicatesFirst: true,
    ignorePosition: true,
    sortOrder: 'rating_asc',
    allowedQualities: ['bronze', 'silver'],
    maxCards: 11,
  },
  {
    id: 'preset-streamlined-dup-dump',
    name: 'Streamlined 重複卡一鍵傾倒',
    description: '將所有符合資格的不可交易重複卡及 SBC 倉庫卡按分數效率投入 FC 27 分數制 SBC。',
    targetMode: 'streamlined',
    isPreset: true,
    includeScopes: ['storage', 'unassigned', 'club'],
    untradeableOnly: true,
    duplicatesFirst: true,
    ignorePosition: true,
    sortOrder: 'score_efficiency',
    maxCards: 15,
    stopAtTargetScore: true,
  },
];

export class TemplateStore {
  private customTemplates: SBCTemplate[] = [];

  constructor(private persist = true) {
    if (persist) this.load();
  }

  public load(): void {
    const raw = safeLocalStorageGet(TEMPLATES_STORAGE_KEY);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        this.customTemplates = parsed.filter(
          (t) => t && typeof t.id === 'string' && typeof t.name === 'string'
        );
      }
    } catch {
      // Ignore corrupt template store.
    }
  }

  private save(): void {
    if (!this.persist) return;
    safeLocalStorageSet(TEMPLATES_STORAGE_KEY, JSON.stringify(this.customTemplates));
  }

  public getAll(): SBCTemplate[] {
    return [...PRESET_TEMPLATES, ...this.customTemplates];
  }

  public getCustom(): SBCTemplate[] {
    return [...this.customTemplates];
  }

  public saveTemplate(template: SBCTemplate): void {
    const idx = this.customTemplates.findIndex((t) => t.id === template.id);
    const clean: SBCTemplate = { ...template, isPreset: false };
    if (idx >= 0) this.customTemplates[idx] = clean;
    else this.customTemplates.push(clean);
    this.save();
  }

  public deleteTemplate(id: string): boolean {
    const before = this.customTemplates.length;
    this.customTemplates = this.customTemplates.filter((t) => t.id !== id);
    if (this.customTemplates.length !== before) {
      this.save();
      return true;
    }
    return false;
  }

  public exportJson(): string {
    return JSON.stringify(this.customTemplates, null, 2);
  }

  public importJson(json: string): { imported: number; error?: string } {
    try {
      const parsed = JSON.parse(json);
      if (!Array.isArray(parsed)) return { imported: 0, error: 'JSON 必須係模板陣列' };
      let imported = 0;
      for (const item of parsed) {
        if (!item || typeof item.name !== 'string') continue;
        const tpl: SBCTemplate = {
          id: typeof item.id === 'string' ? item.id : `tpl-${Date.now()}-${imported}`,
          name: item.name,
          description: typeof item.description === 'string' ? item.description : '自訂模板',
          targetMode: item.targetMode === 'streamlined' ? 'streamlined' : 'traditional',
          isPreset: false,
          includeScopes: Array.isArray(item.includeScopes)
            ? item.includeScopes
            : ['storage', 'club'],
          minRating: typeof item.minRating === 'number' ? item.minRating : undefined,
          maxRating: typeof item.maxRating === 'number' ? item.maxRating : undefined,
          untradeableOnly: Boolean(item.untradeableOnly),
          duplicatesFirst: item.duplicatesFirst !== false,
          ignorePosition: Boolean(item.ignorePosition),
          sortOrder: item.sortOrder || 'rating_asc',
          allowedQualities: Array.isArray(item.allowedQualities)
            ? item.allowedQualities
            : undefined,
          maxCards: typeof item.maxCards === 'number' ? item.maxCards : 11,
          stopAtTargetScore: item.stopAtTargetScore !== false,
        };
        this.saveTemplate(tpl);
        imported += 1;
      }
      return { imported };
    } catch {
      return { imported: 0, error: '無效 JSON 格式' };
    }
  }
}

function scopeMatches(item: NormalizedPlayerItem, scopes: PlayerSourceScope[]): boolean {
  if (scopes.length === 0) return true;
  if (item.isTransferList && scopes.includes('transfer')) return true;
  if (item.isStorage && scopes.includes('storage')) return true;
  if (item.isUnassigned && scopes.includes('unassigned')) return true;
  if (!item.isStorage && !item.isUnassigned && !item.isTransferList && scopes.includes('club')) {
    return true;
  }
  return false;
}

function compareByTemplate(a: NormalizedPlayerItem, b: NormalizedPlayerItem, tpl: SBCTemplate): number {
  if (tpl.duplicatesFirst) {
    const aDup =
      a.isDuplicate || a.isStorage || a.isUnassigned || a.isTransferList || a.hasTransferListDuplicate
        ? 1
        : 0;
    const bDup =
      b.isDuplicate || b.isStorage || b.isUnassigned || b.isTransferList || b.hasTransferListDuplicate
        ? 1
        : 0;
    if (bDup !== aDup) return bDup - aDup;
  }
  switch (tpl.sortOrder) {
    case 'rating_desc':
      return b.rating - a.rating || getRawCoinPrice(a) - getRawCoinPrice(b);
    case 'price_asc':
      return getRawCoinPrice(a) - getRawCoinPrice(b) || a.rating - b.rating;
    case 'score_efficiency': {
      const aRatio = getRawCoinPrice(a) / Math.max(1, calcStreamlinedItemScore(a));
      const bRatio = getRawCoinPrice(b) / Math.max(1, calcStreamlinedItemScore(b));
      return aRatio - bRatio;
    }
    case 'rating_asc':
    default:
      return a.rating - b.rating || getRawCoinPrice(a) - getRawCoinPrice(b);
  }
}

export function applyTemplate(
  template: SBCTemplate,
  challenge: SBCChallenge,
  candidatePool: NormalizedPlayerItem[],
  lockManager: LockManager,
  settings: PluginSettings,
  activeSquadIds: Set<number>
): TraditionalSolveResult | StreamlinedSolveResult {
  const start = Date.now();
  const warnings: string[] = [];

  const filtered = candidatePool
    .filter((item) => {
      if (!scopeMatches(item, template.includeScopes)) return false;
      if (template.minRating !== undefined && item.rating < template.minRating) return false;
      if (template.maxRating !== undefined && item.rating > template.maxRating) return false;
      if (template.untradeableOnly && item.isTradeable) return false;
      if (
        template.allowedQualities &&
        template.allowedQualities.length > 0 &&
        !template.allowedQualities.includes(item.quality)
      ) {
        return false;
      }
      if (template.leagueIds?.length && !template.leagueIds.includes(item.leagueId)) return false;
      if (template.nationIds?.length && !template.nationIds.includes(item.nationId)) return false;
      if (getProtectionReason(item, settings.protection, lockManager, activeSquadIds)) {
        return false;
      }
      return true;
    })
    .sort((a, b) => compareByTemplate(a, b, template));

  if (challenge.kind === 'streamlined') {
    const remaining = Math.max(0, challenge.targetScore - challenge.currentScore);
    const maxCards = Math.min(template.maxCards ?? 15, challenge.maxSubmitBatch || 15);
    const selected: NormalizedPlayerItem[] = [];
    let addedScore = 0;

    for (const item of filtered) {
      if (selected.length >= maxCards) break;
      if (challenge.minRating !== undefined && item.rating < challenge.minRating) continue;
      if (challenge.maxRating !== undefined && item.rating > challenge.maxRating) continue;
      if (template.stopAtTargetScore !== false && addedScore >= remaining && remaining > 0) break;
      selected.push(item);
      addedScore += calcStreamlinedItemScore(item);
    }

    const newTotalScore = challenge.currentScore + addedScore;
    const hitTarget = newTotalScore >= challenge.targetScore;
    const totalCoinValue = selected.reduce((s, p) => s + getRawCoinPrice(p), 0);
    if (selected.length === 0) {
      warnings.push(`模板「${template.name}」冇搵到符合條件嘅球員`);
    }

    return {
      success: hitTarget,
      partial: !hitTarget && selected.length > 0,
      selectedItems: selected,
      addedScore,
      newTotalScore,
      targetScore: challenge.targetScore,
      totalCoinValue,
      totalEffectiveCost: totalCoinValue,
      overshoot: hitTarget ? newTotalScore - challenge.targetScore : 0,
      warnings,
      elapsedMs: Date.now() - start,
    };
  }

  // Traditional 11-player template fill
  const formation = challenge.formation.slice(0, 11);
  while (formation.length < 11) formation.push('ANY');
  const brickSet = new Set(challenge.brickIndices);
  const squad: (NormalizedPlayerItem | null)[] = new Array(11).fill(null);
  const fixedIndices = new Set<number>(brickSet);
  const usedBaseIds = new Set<number>();

  for (let i = 0; i < 11; i++) {
    const existing = challenge.existingPlayers[i];
    if (existing && (brickSet.has(i) || lockManager.isLocked(existing))) {
      squad[i] = existing;
      fixedIndices.add(i);
      usedBaseIds.add(existing.baseId || existing.definitionId);
    }
  }

  const maxCards = Math.min(template.maxCards ?? 11, 11);
  let placed = 0;
  for (let i = 0; i < 11 && placed < maxCards; i++) {
    if (fixedIndices.has(i) || formation[i] === 'BRICK') continue;
    const pos = formation[i];
    let candidateIdx = -1;
    if (!template.ignorePosition) {
      candidateIdx = filtered.findIndex(
        (p) => !usedBaseIds.has(p.baseId || p.definitionId) && isPlayerInPosition(p, pos)
      );
    }
    if (candidateIdx === -1) {
      candidateIdx = filtered.findIndex((p) => !usedBaseIds.has(p.baseId || p.definitionId));
    }
    if (candidateIdx === -1) break;
    const chosen = filtered[candidateIdx];
    squad[i] = chosen;
    usedBaseIds.add(chosen.baseId || chosen.definitionId);
    placed += 1;
  }

  const evaluation = evaluateConstraints(squad, formation, [...brickSet], challenge.constraints);
  const totalCoinValue = squad.reduce(
    (sum, p, idx) => (!p || fixedIndices.has(idx) ? sum : sum + getRawCoinPrice(p)),
    0
  );
  const usedScopesSummary: Record<PlayerSourceScope | 'duplicate', number> = {
    club: 0,
    storage: 0,
    unassigned: 0,
    transfer: 0,
    duplicate: 0,
  };
  for (let i = 0; i < 11; i++) {
    if (fixedIndices.has(i)) continue;
    const p = squad[i];
    if (!p) continue;
    if (p.isDuplicate) usedScopesSummary.duplicate += 1;
    if (p.isTransferList || p.freedFromTransferList) usedScopesSummary.transfer += 1;
    else if (p.isStorage) usedScopesSummary.storage += 1;
    else if (p.isUnassigned) usedScopesSummary.unassigned += 1;
    else usedScopesSummary.club += 1;
  }

  if (placed < 11 - fixedIndices.size) {
    warnings.push(`模板只填入 ${placed} 位球員（可用球員不足）`);
  }

  return {
    success: evaluation.valid,
    squad,
    evaluation,
    totalEffectiveCost: totalCoinValue,
    totalCoinValue,
    usedScopesSummary,
    warnings,
    elapsedMs: Date.now() - start,
  };
}
