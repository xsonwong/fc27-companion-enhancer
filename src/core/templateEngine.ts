import type {
  CardQuality,
  NormalizedPlayerItem,
  PlayerSourceScope,
  PluginSettings,
  SBCChallenge,
  SBCTemplate,
  SBCTemplateSegment,
  StreamlinedSolveResult,
  TemplateRarityFilter,
  TraditionalSolveResult,
} from '../types';
import { safeLocalStorageGet, safeLocalStorageSet } from '../utils/env';
import { calcStreamlinedItemScore, isPlayerInPosition } from './eaMath';
import { getProtectionReason, type LockManager } from './protection';
import { evaluateConstraints, getRawCoinPrice } from './sbcSolverTraditional';

const TEMPLATES_STORAGE_KEY = 'fc27_enhancer_templates_v1';
const TEMPLATE_BINDINGS_STORAGE_KEY = 'fc27_enhancer_tpl_bindings_v1';

/**
 * Parses PaleTools-style shorthand recipe strings into multi-segment template rules.
 * Examples:
 * - `"2x85 + 7x84 + 2x82"`
 * - `"1x84 TOTW + 2x84 + 8x83 Rare"`
 * - `"3×83-84, 8×81-82 Common"`
 */
export function parseTemplateRecipe(recipeText: string): SBCTemplateSegment[] {
  const clean = String(recipeText || '').trim();
  if (!clean) return [];
  const parts = clean
    .split(/[+,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const segments: SBCTemplateSegment[] = [];

  for (const part of parts) {
    const m = part.match(/^(\d{1,2})\s*[x×*]\s*(\d{2})(?:\s*[-–~]\s*(\d{2}))?(?:\s+(.*))?$/i);
    if (!m) continue;
    const count = Math.max(1, Math.min(15, Number(m[1])));
    const r1 = Math.max(45, Math.min(99, Number(m[2])));
    const r2 = m[3] ? Math.max(45, Math.min(99, Number(m[3]))) : r1;
    const minRating = Math.min(r1, r2);
    const maxRating = Math.max(r1, r2);
    const tail = (m[4] || '').toLowerCase();

    let rarityFilter: TemplateRarityFilter | undefined;
    if (/\b(totw|if|週黑)\b/i.test(tail)) rarityFilter = 'totw';
    else if (/\b(special|spec|特殊)\b/i.test(tail)) rarityFilter = 'special';
    else if (/\b(rare|稀有)\b/i.test(tail)) rarityFilter = 'rare';
    else if (/\b(common|普|普通)\b/i.test(tail)) rarityFilter = 'common';

    const allowedQualities: CardQuality[] = [];
    if (/\b(bronze|銅)\b/i.test(tail)) allowedQualities.push('bronze');
    if (/\b(silver|銀)\b/i.test(tail)) allowedQualities.push('silver');
    if (/\b(gold|金)\b/i.test(tail)) allowedQualities.push('gold');

    const untradeableOnly = /\b(ut|untradeable|不可交易)\b/i.test(tail) ? true : undefined;

    segments.push({
      count,
      minRating,
      maxRating,
      rarityFilter,
      allowedQualities: allowedQualities.length > 0 ? allowedQualities : undefined,
      untradeableOnly,
    });
  }

  return segments;
}

export function formatTemplateRecipe(segments?: SBCTemplateSegment[]): string {
  if (!Array.isArray(segments) || segments.length === 0) return '';
  return segments
    .map((seg) => {
      const ovr =
        seg.minRating !== undefined && seg.maxRating !== undefined
          ? seg.minRating === seg.maxRating
            ? String(seg.minRating)
            : `${seg.minRating}-${seg.maxRating}`
          : seg.minRating !== undefined
          ? `${seg.minRating}+`
          : seg.maxRating !== undefined
          ? `≤${seg.maxRating}`
          : 'Any';
      const tags: string[] = [];
      if (seg.rarityFilter && seg.rarityFilter !== 'any') {
        tags.push(seg.rarityFilter.toUpperCase());
      }
      if (seg.untradeableOnly) tags.push('UT');
      return `${seg.count}×${ovr}${tags.length ? ` ${tags.join(' ')}` : ''}`;
    })
    .join(' + ');
}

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
    id: 'preset-recipe-84',
    name: '84 隊標準多段配方',
    description: 'PaleTools 經典分段配方：2×85 + 7×84 + 2×82（精準達標 84 OVR，倉庫/重複優先）。',
    targetMode: 'traditional',
    isPreset: true,
    includeScopes: ['storage', 'unassigned', 'club', 'transfer'],
    untradeableOnly: true,
    duplicatesFirst: true,
    ignorePosition: true,
    sortOrder: 'price_asc',
    recipeText: '2x85 + 7x84 + 2x82',
    segments: [
      { count: 2, minRating: 85, maxRating: 85 },
      { count: 7, minRating: 84, maxRating: 84 },
      { count: 2, minRating: 82, maxRating: 82 },
    ],
    maxCards: 11,
  },
  {
    id: 'preset-recipe-83',
    name: '83 隊標準多段配方',
    description: 'PaleTools 經典分段配方：2×84 + 7×83 + 2×81（精準達標 83 OVR，倉庫/重複優先）。',
    targetMode: 'traditional',
    isPreset: true,
    includeScopes: ['storage', 'unassigned', 'club', 'transfer'],
    untradeableOnly: true,
    duplicatesFirst: true,
    ignorePosition: true,
    sortOrder: 'price_asc',
    recipeText: '2x84 + 7x83 + 2x81',
    segments: [
      { count: 2, minRating: 84, maxRating: 84 },
      { count: 7, minRating: 83, maxRating: 83 },
      { count: 2, minRating: 81, maxRating: 81 },
    ],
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

export function getChallengeBindingKey(
  challenge: Pick<SBCChallenge, 'id' | 'setId'> | string
): string {
  if (typeof challenge === 'string') return challenge.trim();
  return String(challenge.setId || challenge.id || '').trim();
}

export class TemplateStore {
  private customTemplates: SBCTemplate[] = [];
  private bindings: Record<string, string> = {};
  private listeners = new Set<() => void>();

  constructor(private persist = true) {
    if (persist) this.load();
  }

  public onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(): void {
    for (const cb of Array.from(this.listeners)) {
      try {
        cb();
      } catch {
        // ignore listener errors
      }
    }
  }

  public load(): void {
    const raw = safeLocalStorageGet(TEMPLATES_STORAGE_KEY);
    if (raw) {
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
    const rawBindings = safeLocalStorageGet(TEMPLATE_BINDINGS_STORAGE_KEY);
    if (rawBindings) {
      try {
        const parsed = JSON.parse(rawBindings);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const clean: Record<string, string> = {};
          for (const [k, v] of Object.entries(parsed)) {
            if (typeof k === 'string' && typeof v === 'string' && k && v) {
              clean[k] = v;
            }
          }
          this.bindings = clean;
        }
      } catch {
        // Ignore corrupt bindings.
      }
    }
  }

  private save(): void {
    if (!this.persist) return;
    safeLocalStorageSet(TEMPLATES_STORAGE_KEY, JSON.stringify(this.customTemplates));
  }

  private saveBindings(): void {
    if (!this.persist) return;
    safeLocalStorageSet(TEMPLATE_BINDINGS_STORAGE_KEY, JSON.stringify(this.bindings));
  }

  public getAll(): SBCTemplate[] {
    return [...PRESET_TEMPLATES, ...this.customTemplates];
  }

  public getById(id: string): SBCTemplate | null {
    return this.getAll().find((t) => t.id === id) ?? null;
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
    this.emit();
  }

  public deleteTemplate(id: string): boolean {
    const before = this.customTemplates.length;
    this.customTemplates = this.customTemplates.filter((t) => t.id !== id);
    let bindingsChanged = false;
    for (const [k, v] of Object.entries(this.bindings)) {
      if (v === id) {
        delete this.bindings[k];
        bindingsChanged = true;
      }
    }
    if (bindingsChanged) this.saveBindings();
    if (this.customTemplates.length !== before) {
      this.save();
      this.emit();
      return true;
    }
    return false;
  }

  public bindToChallenge(
    challenge: Pick<SBCChallenge, 'id' | 'setId'> | string,
    templateId: string
  ): boolean {
    const key = getChallengeBindingKey(challenge);
    if (!key || !this.getById(templateId)) return false;
    this.bindings[key] = templateId;
    this.saveBindings();
    this.emit();
    return true;
  }

  public unbindChallenge(challenge: Pick<SBCChallenge, 'id' | 'setId'> | string): boolean {
    const key = getChallengeBindingKey(challenge);
    if (!key || !(key in this.bindings)) return false;
    delete this.bindings[key];
    this.saveBindings();
    this.emit();
    return true;
  }

  public getBoundTemplate(
    challenge: Pick<SBCChallenge, 'id' | 'setId'> | string
  ): SBCTemplate | null {
    const key = getChallengeBindingKey(challenge);
    if (!key) return null;
    const tplId =
      this.bindings[key] ??
      (typeof challenge !== 'string' && challenge.id ? this.bindings[challenge.id] : undefined);
    if (!tplId) return null;
    return this.getById(tplId);
  }

  public getAllBindings(): Record<string, string> {
    return { ...this.bindings };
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
        const segments = Array.isArray(item.segments)
          ? (item.segments as SBCTemplateSegment[]).filter(
              (s) => s && typeof s.count === 'number' && s.count > 0
            )
          : typeof item.recipeText === 'string'
          ? parseTemplateRecipe(item.recipeText)
          : undefined;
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
          rarityFilter: item.rarityFilter,
          segments: segments && segments.length > 0 ? segments : undefined,
          recipeText:
            typeof item.recipeText === 'string'
              ? item.recipeText
              : segments && segments.length > 0
              ? formatTemplateRecipe(segments)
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

function rarityMatches(item: NormalizedPlayerItem, filter?: TemplateRarityFilter): boolean {
  if (!filter || filter === 'any') return true;
  if (filter === 'common') return item.rarityId === 0 && !item.isSpecial && !item.isIcon && !item.isHero;
  if (filter === 'rare') return item.rarityId === 1 && !item.isSpecial;
  if (filter === 'totw') return item.rarityId === 3;
  if (filter === 'special') return item.isSpecial || item.isIcon || item.isHero || item.rarityId > 1;
  return true;
}

function compareByTemplate(
  a: NormalizedPlayerItem,
  b: NormalizedPlayerItem,
  sortOrder: SBCTemplate['sortOrder'],
  duplicatesFirst: boolean
): number {
  if (duplicatesFirst) {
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
  switch (sortOrder) {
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
  const duplicatesFirst = template.duplicatesFirst !== false;

  const matchesRule = (item: NormalizedPlayerItem, seg?: SBCTemplateSegment): boolean => {
    const scopes = seg?.includeScopes ?? template.includeScopes;
    if (!scopeMatches(item, scopes)) return false;
    const minR = seg?.minRating ?? template.minRating;
    const maxR = seg?.maxRating ?? template.maxRating;
    if (minR !== undefined && item.rating < minR) return false;
    if (maxR !== undefined && item.rating > maxR) return false;
    const utOnly = seg?.untradeableOnly ?? template.untradeableOnly;
    if (utOnly && item.isTradeable) return false;
    const qualities = seg?.allowedQualities ?? template.allowedQualities;
    if (qualities && qualities.length > 0 && !qualities.includes(item.quality)) {
      return false;
    }
    const rFilter = seg?.rarityFilter ?? template.rarityFilter;
    if (!rarityMatches(item, rFilter)) return false;
    const leagues = seg?.leagueIds ?? template.leagueIds;
    if (leagues?.length && !leagues.includes(item.leagueId)) return false;
    const nations = seg?.nationIds ?? template.nationIds;
    if (nations?.length && !nations.includes(item.nationId)) return false;
    if (getProtectionReason(item, settings.protection, lockManager, activeSquadIds)) {
      return false;
    }
    return true;
  };

  if (challenge.kind === 'streamlined') {
    const remaining = Math.max(0, challenge.targetScore - challenge.currentScore);
    const maxCards = Math.min(template.maxCards ?? 15, challenge.maxSubmitBatch || 15);
    const selected: NormalizedPlayerItem[] = [];
    const usedIds = new Set<number>();
    let addedScore = 0;

    const segments =
      template.segments && template.segments.length > 0
        ? template.segments
        : [{ count: maxCards }];

    for (const seg of segments) {
      const segPool = candidatePool
        .filter((item) => !usedIds.has(item.id) && matchesRule(item, seg))
        .sort((a, b) =>
          compareByTemplate(a, b, seg.sortOrder ?? template.sortOrder, duplicatesFirst)
        );
      let segPicked = 0;
      for (const item of segPool) {
        if (selected.length >= maxCards || segPicked >= seg.count) break;
        if (challenge.minRating !== undefined && item.rating < challenge.minRating) continue;
        if (challenge.maxRating !== undefined && item.rating > challenge.maxRating) continue;
        if (template.stopAtTargetScore !== false && addedScore >= remaining && remaining > 0) break;
        selected.push(item);
        usedIds.add(item.id);
        addedScore += calcStreamlinedItemScore(item);
        segPicked += 1;
      }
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

  // Traditional 11-player template fill (supports multi-segment PaleTools recipes!)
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

  const freeSlots: number[] = [];
  for (let i = 0; i < 11; i++) {
    if (!fixedIndices.has(i) && formation[i] !== 'BRICK') {
      freeSlots.push(i);
    }
  }

  const maxCards = Math.min(template.maxCards ?? 11, freeSlots.length);
  let placed = 0;

  const placeIntoFreeSlot = (chosen: NormalizedPlayerItem): boolean => {
    // Prefer an empty slot matching player's playable positions when ignorePosition is false
    let targetSlot = -1;
    if (!template.ignorePosition) {
      targetSlot = freeSlots.find(
        (idx) => squad[idx] === null && isPlayerInPosition(chosen, formation[idx])
      ) ?? -1;
    }
    if (targetSlot === -1) {
      targetSlot = freeSlots.find((idx) => squad[idx] === null) ?? -1;
    }
    if (targetSlot === -1) return false;
    squad[targetSlot] = chosen;
    usedBaseIds.add(chosen.baseId || chosen.definitionId);
    placed += 1;
    return true;
  };

  if (template.segments && template.segments.length > 0) {
    for (const seg of template.segments) {
      const segPool = candidatePool
        .filter((item) => matchesRule(item, seg))
        .sort((a, b) =>
          compareByTemplate(a, b, seg.sortOrder ?? template.sortOrder, duplicatesFirst)
        );
      let segFilled = 0;
      for (const candidate of segPool) {
        if (placed >= maxCards || segFilled >= seg.count) break;
        const baseKey = candidate.baseId || candidate.definitionId;
        if (usedBaseIds.has(baseKey)) continue;
        if (placeIntoFreeSlot(candidate)) {
          segFilled += 1;
        }
      }
      if (segFilled < seg.count) {
        warnings.push(
          `分段 ${formatTemplateRecipe([seg])} 只搵到 ${segFilled}/${seg.count} 張可用卡`
        );
      }
    }
  } else {
    const filtered = candidatePool
      .filter((item) => matchesRule(item))
      .sort((a, b) => compareByTemplate(a, b, template.sortOrder, duplicatesFirst));

    for (const slotIdx of freeSlots) {
      if (placed >= maxCards) break;
      const pos = formation[slotIdx];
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
      squad[slotIdx] = chosen;
      usedBaseIds.add(chosen.baseId || chosen.definitionId);
      placed += 1;
    }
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

  if (placed < 11 - fixedIndices.size && warnings.length === 0) {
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
