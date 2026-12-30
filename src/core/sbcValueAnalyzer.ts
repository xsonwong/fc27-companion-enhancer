import type {
  MetaTier,
  NormalizedPlayerItem,
  SBCChallenge,
  SBCCommunityRating,
  SBCRequirement,
  SBCRewardMeta,
  SBCSetSummary,
  SBCValueAssessment,
  SBCValueVerdict,
  StreamlinedSBCChallenge,
  StreamlinedSolveResult,
  TraditionalSBCChallenge,
  TraditionalSolveResult,
} from '../types';
import { httpGetJson, safeLocalStorageGet, safeLocalStorageSet } from '../utils/env';
import {
  computeMetaBadge,
  EASYSBC_API_FALLBACK,
  EASYSBC_API_PRIMARY,
  EASYSBC_HEADERS,
  estimateFodderFloorPrice,
  formatCompactPrice,
  type JsonFetcher,
} from './cardEnhancer';
import { getRawCoinPrice } from './sbcSolverTraditional';

const TOTW_RARITY_IDS = new Set([3]);
const SBC_COMMUNITY_LS_KEY = 'fc27_enhancer_sbc_community_v1';
const SBC_COMMUNITY_TTL_MS = 15 * 60 * 1000; // 15 minutes live cache
const SBC_COMMUNITY_STALE_MAX_MS = 24 * 60 * 60 * 1000; // Keep stale ratings up to 24h while refreshing

const VERDICT_META: Record<SBCValueVerdict, { badgeText: string; verdictLabel: string }> = {
  must_do: { badgeText: '🔥 必做', verdictLabel: '高性價比必做' },
  worth_it: { badgeText: '👍 值得', verdictLabel: '回報唔錯值得做' },
  gamble: { badgeText: '🎲 賭包', verdictLabel: '高波動抽獎（宜用倉庫卡）' },
  situational: { badgeText: '⚖️ 睇需要', verdictLabel: '性價比一般視乎陣容' },
  skip: { badgeText: '💸 偏貴', verdictLabel: '溢價偏貴唔建議硬做' },
};

export function getSBCExternalLinks(name: string): { futGgUrl: string; futbinUrl: string } {
  const clean = String(name || '')
    .replace(/\[.*?\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const q = encodeURIComponent(clean || 'SBC');
  return {
    futGgUrl: `https://www.fut.gg/sbc/?search=${q}`,
    futbinUrl: `https://www.futbin.com/squad-building-challenges?search=${q}`,
  };
}

// ─── EasySBC Live SBC Community Ratings (15-min Local Cache) ─────────────────

function normalizeSbcMatchKey(text: string): string {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff+]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractRewardDefIds(awards?: SBCRewardMeta[]): number[] {
  if (!Array.isArray(awards)) return [];
  const ids: number[] = [];
  for (const aw of awards) {
    const defId = aw.rewardPlayer?.definitionId;
    if (typeof defId === 'number' && Number.isFinite(defId) && defId > 0) {
      ids.push(defId);
    }
  }
  return ids;
}

/**
 * Parses live EasySBC `/sbc-sets?page=1&limit=100` responses (supporting both top-level arrays
 * and wrapped `{ sets / sbcSets / data / items }` objects).
 */
export function parseEasySBCSbcSetsResponse(payload: unknown): SBCCommunityRating[] {
  if (!payload) return [];
  let rows: unknown[] = [];
  if (Array.isArray(payload)) {
    rows = payload;
  } else if (typeof payload === 'object') {
    const root = payload as Record<string, unknown>;
    const nested = root.data && typeof root.data === 'object' ? (root.data as Record<string, unknown>) : null;
    const candidate =
      root.sets ??
      root.sbcSets ??
      root.items ??
      root.results ??
      (Array.isArray(root.data) ? root.data : null) ??
      nested?.sets ??
      nested?.sbcSets ??
      nested?.items ??
      nested?.results;
    if (Array.isArray(candidate)) {
      rows = candidate;
    }
  }

  const now = Date.now();
  const parsed: SBCCommunityRating[] = [];

  for (const item of rows) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const rawId = row.id ?? row.setId;
    const setId = rawId !== undefined && rawId !== null ? String(rawId).trim() : '';
    if (!setId) continue;

    const name = String(row.name ?? row.title ?? '').trim() || `SBC #${setId}`;
    const slug =
      typeof row.slug === 'string' && row.slug.trim() ? row.slug.trim() : undefined;
    const rawImg = row.imageId ?? row.setImageId;
    const imageId =
      typeof rawImg === 'string' && rawImg.trim() ? rawImg.trim() : undefined;

    const rewardDefIds: number[] = [];
    const seenDef = new Set<number>();
    let rewardMetaScore: number | undefined;
    const rawRewards = Array.isArray(row.rewards) ? row.rewards : [];
    for (const rw of rawRewards) {
      if (!rw || typeof rw !== 'object') continue;
      const rObj = rw as Record<string, unknown>;
      const rid = Number(rObj.resourceId ?? rObj.definitionId ?? rObj.itemId ?? 0);
      if (Number.isFinite(rid) && rid > 0 && !seenDef.has(rid)) {
        seenDef.add(rid);
        rewardDefIds.push(rid);
      }
      const metaObj =
        rObj.metaRating && typeof rObj.metaRating === 'object'
          ? (rObj.metaRating as Record<string, unknown>)
          : null;
      const mVal = Number(
        metaObj?.metarating ?? metaObj?.metaRating ?? (typeof rObj.metaRating === 'number' ? rObj.metaRating : 0)
      );
      if (Number.isFinite(mVal) && mVal > 0 && (rewardMetaScore === undefined || mVal > rewardMetaScore)) {
        rewardMetaScore = Math.round(mVal * 10) / 10;
      }
    }

    const upVotes = Math.max(0, Math.round(Number(row.upVotes ?? row.upvotes ?? 0) || 0));
    const downVotes = Math.max(0, Math.round(Number(row.downVotes ?? row.downvotes ?? 0) || 0));
    const totalVotes = upVotes + downVotes;
    const upvotePct = totalVotes > 0 ? Math.round((upVotes / totalVotes) * 100) : 0;

    const rawPs = Number(row.psPrice ?? row.consolePrice ?? 0);
    const rawPc = Number(row.pcPrice ?? 0);
    const psPrice = Number.isFinite(rawPs) && rawPs > 0 ? Math.round(rawPs) : null;
    const pcPrice = Number.isFinite(rawPc) && rawPc > 0 ? Math.round(rawPc) : null;

    const easySbcUrl = slug
      ? `https://www.easysbc.io/sbc/${encodeURIComponent(slug)}/${encodeURIComponent(setId)}`
      : 'https://www.easysbc.io/sbc';

    parsed.push({
      setId,
      name,
      slug,
      imageId,
      rewardDefIds,
      upVotes,
      downVotes,
      totalVotes,
      upvotePct,
      psPrice,
      pcPrice,
      rewardMetaScore,
      easySbcUrl,
      source: 'easysbc',
      updatedAt: now,
    });
  }

  return parsed;
}

export interface SBCCommunityLookupQuery {
  setId?: string;
  imageId?: string;
  rewardDefIds?: number[];
  name?: string;
  setName?: string;
}

interface PersistedSBCCommunityCache {
  updatedAt: number;
  ratings: SBCCommunityRating[];
}

export class SBCCommunityService {
  private ratings: SBCCommunityRating[] = [];
  private bySetId = new Map<string, SBCCommunityRating>();
  private byImageId = new Map<string, SBCCommunityRating>();
  private byRewardDefId = new Map<number, SBCCommunityRating>();
  private byNameKey = new Map<string, SBCCommunityRating>();
  private updatedAt = 0;
  private lastError?: string;
  private initialized = false;
  private inFlightSync: Promise<{
    loaded: number;
    fromCache: boolean;
    updatedAt: number;
    error?: string;
  }> | null = null;
  private updateListeners = new Set<() => void>();
  private fetcher: JsonFetcher;

  constructor(options: { fetcher?: JsonFetcher } = {}) {
    this.fetcher = options.fetcher ?? httpGetJson;
  }

  public onUpdate(cb: () => void): () => void {
    this.updateListeners.add(cb);
    return () => this.updateListeners.delete(cb);
  }

  private emitUpdate(): void {
    for (const cb of Array.from(this.updateListeners)) {
      try {
        cb();
      } catch {
        // ignore listener errors
      }
    }
  }

  public init(): void {
    if (this.initialized) return;
    this.initialized = true;
    const raw = safeLocalStorageGet(SBC_COMMUNITY_LS_KEY);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as PersistedSBCCommunityCache;
      if (
        parsed &&
        typeof parsed.updatedAt === 'number' &&
        Array.isArray(parsed.ratings) &&
        Date.now() - parsed.updatedAt <= SBC_COMMUNITY_STALE_MAX_MS
      ) {
        this.rebuildIndexes(parsed.ratings, parsed.updatedAt);
      }
    } catch {
      // ignore corrupt cache
    }
  }

  private rebuildIndexes(list: SBCCommunityRating[], updatedAt: number): void {
    this.ratings = list.slice();
    this.bySetId.clear();
    this.byImageId.clear();
    this.byRewardDefId.clear();
    this.byNameKey.clear();
    this.updatedAt = updatedAt;

    for (const r of this.ratings) {
      if (r.setId) this.bySetId.set(String(r.setId).trim(), r);
      if (r.imageId) this.byImageId.set(r.imageId.trim(), r);
      for (const defId of r.rewardDefIds || []) {
        if (defId > 0 && !this.byRewardDefId.has(defId)) {
          this.byRewardDefId.set(defId, r);
        }
      }
      const nameKey = normalizeSbcMatchKey(r.name);
      if (nameKey && !this.byNameKey.has(nameKey)) {
        this.byNameKey.set(nameKey, r);
      }
      if (r.slug) {
        const slugKey = normalizeSbcMatchKey(r.slug.replace(/-/g, ' '));
        if (slugKey && !this.byNameKey.has(slugKey)) {
          this.byNameKey.set(slugKey, r);
        }
      }
    }
  }

  /**
   * Directly populates community ratings (used by unit tests, Sandbox preview, and sync).
   */
  public setRatings(
    ratings: SBCCommunityRating[],
    updatedAt = Date.now(),
    persist = false
  ): void {
    this.rebuildIndexes(ratings, updatedAt);
    this.lastError = undefined;
    if (persist) {
      const payload: PersistedSBCCommunityCache = {
        updatedAt,
        ratings: this.ratings,
      };
      safeLocalStorageSet(SBC_COMMUNITY_LS_KEY, JSON.stringify(payload));
    }
    this.emitUpdate();
  }

  /**
   * Fetches all active FC 27 SBC community ratings from EasySBC in ONE unauthenticated GET
   * request (15-min localStorage + memory cache).
   */
  public async syncFromEasySBC(forceRefresh = false): Promise<{
    loaded: number;
    fromCache: boolean;
    updatedAt: number;
    error?: string;
  }> {
    this.init();

    if (
      !forceRefresh &&
      this.ratings.length > 0 &&
      Date.now() - this.updatedAt < SBC_COMMUNITY_TTL_MS
    ) {
      return {
        loaded: this.ratings.length,
        fromCache: true,
        updatedAt: this.updatedAt,
      };
    }

    if (this.inFlightSync && !forceRefresh) {
      return this.inFlightSync;
    }

    const run = (async () => {
      const urls = [
        `${EASYSBC_API_PRIMARY}/sbc-sets?page=1&limit=100`,
        `${EASYSBC_API_FALLBACK}/sbc-sets?page=1&limit=100`,
      ];
      try {
        for (const url of urls) {
          const payload = await this.fetcher<unknown>(url, 8000, EASYSBC_HEADERS);
          const parsed = parseEasySBCSbcSetsResponse(payload);
          if (parsed.length > 0) {
            const now = Date.now();
            this.setRatings(parsed, now, true);
            return {
              loaded: parsed.length,
              fromCache: false,
              updatedAt: now,
            };
          }
        }
        this.lastError = '未能讀取 EasySBC SBC 社群評分（請確認擴充套件已允許連線 api-fc27.easysbc.io）';
        this.emitUpdate();
        return {
          loaded: this.ratings.length,
          fromCache: false,
          updatedAt: this.updatedAt,
          error: this.lastError,
        };
      } catch (err) {
        this.lastError = String(err);
        this.emitUpdate();
        return {
          loaded: this.ratings.length,
          fromCache: false,
          updatedAt: this.updatedAt,
          error: this.lastError,
        };
      }
    })();

    this.inFlightSync = run;
    try {
      return await run;
    } finally {
      if (this.inFlightSync === run) {
        this.inFlightSync = null;
      }
    }
  }

  /**
   * 4-tier language-independent lookup (works identically in zh-HK / zh-TW / EN Web App):
   * 1. Exact EA SBC Set ID
   * 2. Exact EA SBC Image ID
   * 3. Exact reward player definitionId / resourceId
   * 4. Normalized English/localized name or slug fallback
   */
  public lookup(query: SBCCommunityLookupQuery): SBCCommunityRating | null {
    if (this.ratings.length === 0) return null;

    if (query.setId) {
      const hit = this.bySetId.get(String(query.setId).trim());
      if (hit) return hit;
    }

    if (query.imageId) {
      const hit = this.byImageId.get(query.imageId.trim());
      if (hit) return hit;
    }

    if (Array.isArray(query.rewardDefIds)) {
      for (const defId of query.rewardDefIds) {
        if (defId > 0) {
          const hit = this.byRewardDefId.get(defId);
          if (hit) return hit;
        }
      }
    }

    const candidates = [query.setName, query.name].filter(
      (s): s is string => typeof s === 'string' && s.trim().length > 0
    );
    for (const text of candidates) {
      const key = normalizeSbcMatchKey(text);
      if (!key) continue;
      const exact = this.byNameKey.get(key);
      if (exact) return exact;
    }

    // Gentle substring fallback for long English titles (e.g. "Premier League POTM Saka" <-> "POTM Saka")
    for (const text of candidates) {
      const key = normalizeSbcMatchKey(text);
      if (key.length < 6) continue;
      let best: SBCCommunityRating | null = null;
      let bestLen = 0;
      for (const r of this.ratings) {
        const rk = normalizeSbcMatchKey(r.name);
        if (rk.length < 6) continue;
        if (key.includes(rk) || rk.includes(key)) {
          const overlap = Math.min(key.length, rk.length);
          if (overlap > bestLen) {
            bestLen = overlap;
            best = r;
          }
        }
      }
      if (best) return best;
    }

    return null;
  }

  public getStats(): {
    count: number;
    updatedAt: number;
    syncing: boolean;
    lastError?: string;
  } {
    return {
      count: this.ratings.length,
      updatedAt: this.updatedAt,
      syncing: Boolean(this.inFlightSync),
      lastError: this.lastError,
    };
  }
}

/**
 * Checks whether a challenge's requirements demand at least one TOTW / In-Form player.
 */
export function challengeRequiresTotw(constraints: SBCRequirement[]): boolean {
  for (const req of constraints) {
    if (
      req.requirementKey === 'PLAYER_RARITY' &&
      req.eligibilityValues.some((v) => TOTW_RARITY_IDS.has(Number(v)))
    ) {
      return true;
    }
    if (req.terms) {
      for (const t of req.terms) {
        if (
          t.requirementKey === 'PLAYER_RARITY' &&
          t.eligibilityValues.some((v) => TOTW_RARITY_IDS.has(Number(v)))
        ) {
          return true;
        }
      }
    }
    if (req.label && /\b(totw|team of the week|in-?form)\b|週黑|每週最佳/i.test(req.label)) {
      return true;
    }
  }
  return false;
}

/**
 * Conservative expected fodder floor value for a single guaranteed `minRating+` card.
 */
function expectedSingleGuaranteedCardValue(minRating: number, pickChoices = 1): number {
  const r = Math.max(75, Math.min(94, Math.round(minRating)));
  const f0 = estimateFodderFloorPrice(r, 'gold', false);
  const f1 = estimateFodderFloorPrice(Math.min(95, r + 1), 'gold', false);
  const f2 = estimateFodderFloorPrice(Math.min(95, r + 2), 'gold', false);
  const f3 = estimateFodderFloorPrice(Math.min(95, r + 3), 'gold', false);

  // Realistic EA pack-weight distribution skewed toward the minimum rating
  const baseSingle = f0 * 0.6 + f1 * 0.25 + f2 * 0.11 + f3 * 0.04;
  if (pickChoices <= 1) return Math.round(baseSingle);

  // Player pick (e.g. 1 of 3 / 1 of 4) lifts expected best-of-N outcome realistically
  const pickMultiplier = pickChoices >= 4 ? 1.48 : pickChoices === 3 ? 1.35 : 1.18;
  return Math.round(baseSingle * pickMultiplier);
}

/**
 * Estimates fair market value of a specific SBC Player Card reward using rating, Meta tier,
 * PlayStyle+ count, SM/WF, and Icon/Hero status.
 */
export function estimatePlayerRewardBenchmark(player: NormalizedPlayerItem): {
  value: number;
  metaTier: MetaTier;
  metaScore: number;
} {
  const { tier, score } = computeMetaBadge(player);
  if (player.marketPrice && player.marketPrice > 0) {
    return { value: player.marketPrice, metaTier: tier, metaScore: score };
  }

  const floor = estimateFodderFloorPrice(player.rating, player.quality, player.isSpecial);
  const tierMult: Record<MetaTier, number> = {
    S: 10.5,
    A: 5.5,
    B: 2.6,
    C: 1.4,
    D: 1.05,
    E: 1.0,
  };
  let mult = tierMult[tier];
  if (player.isIcon) mult *= 1.55;
  else if (player.isHero) mult *= 1.25;
  if ((player.stats.playStylesPlusCount ?? 0) >= 2) mult *= 1.2;
  if ((player.stats.skillMoves ?? 3) >= 5 || (player.stats.weakFoot ?? 3) >= 5) {
    mult *= 1.15;
  }

  return {
    value: Math.round(Math.max(floor, floor * mult)),
    metaTier: tier,
    metaScore: score,
  };
}

function isLotteryText(text: string): boolean {
  return /\b(icon|hero|campaign|encore|party\s*bag|year\s*in\s*review|promo|thunderstruck|winter\s*wildcards|toty|tots)\b.*(pack|pick|upgrade|player\s*pick)|傳奇包|英雄包|活動混合|抽獎|盲盒/i.test(
    text
  );
}

/**
 * Parses guaranteed OVR packs, player picks, upgrades, and named EA packs from text + award metadata.
 */
export function estimateRewardFromText(
  text: string,
  isTradeable = false
): {
  kind: SBCRewardMeta['kind'];
  label: string;
  value: number | null;
  isLottery: boolean;
  minRating?: number;
  playerCount?: number;
  pickChoices?: number;
} {
  const raw = String(text || '').trim();
  const tradeFactor = isTradeable ? 1.0 : 0.78;
  const lottery = isLotteryText(raw);

  // 1. Player Pick with guaranteed OVR: e.g. "85+ Player Pick", "1 of 3 84+ Player Pick", "80+ 球員挑選"
  const pickOvrMatch =
    raw.match(/(?:1\s*(?:of|\/)\s*(\d+)\s*)?(\d{2})\+\s*(?:rare\s*)?(?:gold\s*)?(?:player\s*pick|pp|球員挑選|三選一|四選一)/i) ??
    raw.match(/(?:player\s*pick|球員挑選)[^0-9]*(\d{2})\+/i);
  if (pickOvrMatch) {
    const choicesRaw = pickOvrMatch[1] && Number(pickOvrMatch[1]) <= 6 ? Number(pickOvrMatch[1]) : 0;
    const ovr = Number(pickOvrMatch[2] ?? pickOvrMatch[1]);
    const choices =
      choicesRaw > 1
        ? choicesRaw
        : /1\s*(?:of|\/)\s*4|四選一/i.test(raw)
        ? 4
        : /1\s*(?:of|\/)\s*5|五選一/i.test(raw)
        ? 5
        : /1\s*(?:of|\/)\s*2|二選一/i.test(raw)
        ? 2
        : 3;
    if (Number.isFinite(ovr) && ovr >= 75 && ovr <= 95) {
      const ev = Math.round(expectedSingleGuaranteedCardValue(ovr, choices) * tradeFactor);
      return {
        kind: 'pick',
        label: `${ovr}+ 球員 ${choices} 選 1${isTradeable ? ' (可交易)' : ''}`,
        value: ev,
        isLottery: lottery,
        minRating: ovr,
        playerCount: 1,
        pickChoices: choices,
      };
    }
  }

  // 2. Guaranteed Multi-Player OVR Pack: e.g. "83+ x10", "84+ x5 Upgrade", "85+ Double Upgrade", "5x 84+"
  const multiOvrMatch =
    raw.match(/(\d{2})\+\s*(?:rare\s*)?(?:gold\s*)?(?:players?\s*)?[x×]\s*(\d{1,2})/i) ??
    raw.match(/(\d{1,2})\s*[x×]\s*(\d{2})\+/i);
  if (multiOvrMatch) {
    const first = Number(multiOvrMatch[1]);
    const second = Number(multiOvrMatch[2]);
    const ovr = first >= 75 ? first : second;
    const count = first >= 75 ? second : first;
    if (ovr >= 75 && ovr <= 95 && count >= 1 && count <= 50) {
      const ev = Math.round(expectedSingleGuaranteedCardValue(ovr, 1) * count * tradeFactor);
      return {
        kind: 'pack',
        label: `${ovr}+ ×${count} 球員包${isTradeable ? ' (可交易)' : ''}`,
        value: ev,
        isLottery: lottery,
        minRating: ovr,
        playerCount: count,
      };
    }
  }

  const doubleTripleMatch = raw.match(/(\d{2})\+\s*(double|triple)\s*(?:upgrade|pack|players?)?/i);
  if (doubleTripleMatch) {
    const ovr = Number(doubleTripleMatch[1]);
    const count = doubleTripleMatch[2].toLowerCase() === 'triple' ? 3 : 2;
    if (ovr >= 75 && ovr <= 95) {
      const ev = Math.round(expectedSingleGuaranteedCardValue(ovr, 1) * count * tradeFactor);
      return {
        kind: 'pack',
        label: `${ovr}+ ×${count} 球員包${isTradeable ? ' (可交易)' : ''}`,
        value: ev,
        isLottery: lottery,
        minRating: ovr,
        playerCount: count,
      };
    }
  }

  // 3. TOTW Upgrade
  if (/\b(totw|team\s+of\s+the\s+week)\b.*(upgrade|pack|pick)|週黑升級|每週最佳升級/i.test(raw)) {
    const ovrMatch = raw.match(/(\d{2})\+/);
    const minR = ovrMatch ? Number(ovrMatch[1]) : 83;
    const ev = Math.round(Math.max(12_000, expectedSingleGuaranteedCardValue(minR, 1) * 1.6) * tradeFactor);
    return {
      kind: 'pack',
      label: `${minR}+ TOTW 週黑升級`,
      value: ev,
      isLottery: false,
      minRating: minR,
      playerCount: 1,
    };
  }

  // 4. Daily Bronze / Silver / Gold / Super Daily / Crafting Upgrade
  if (/daily\s*gold\s*upgrade|每日金卡升級/i.test(raw)) {
    return {
      kind: 'pack',
      label: '每日金卡升級（11 金卡肥料）',
      value: Math.round(4800 * tradeFactor),
      isLottery: false,
      playerCount: 11,
    };
  }
  if (/daily\s*(bronze|silver)\s*upgrade|每日(銅|銀)卡升級/i.test(raw)) {
    return {
      kind: 'pack',
      label: '每日低成本升級包（超高回報）',
      value: Math.round(3200 * tradeFactor),
      isLottery: false,
      playerCount: 12,
    };
  }
  if (/crafting\s*upgrade|製作升級/i.test(raw)) {
    const ovrMatch = raw.match(/(\d{2})\+/);
    const minR = ovrMatch ? Number(ovrMatch[1]) : 77;
    return {
      kind: 'pack',
      label: `${minR}+ 製作升級（兼刷里程碑任務包）`,
      value: Math.round(expectedSingleGuaranteedCardValue(minR, 1) * 3 * tradeFactor + 2500),
      isLottery: false,
      minRating: minR,
      playerCount: 3,
    };
  }

  // 5. Icon / Hero / Campaign Lottery Packs
  if (lottery) {
    const isIcon = /\bicon\b|傳奇/i.test(raw);
    const isHero = /\bhero\b|英雄/i.test(raw);
    const ovrMatch = raw.match(/(\d{2})\+/);
    const minR = ovrMatch ? Number(ovrMatch[1]) : isIcon ? 87 : isHero ? 86 : 85;
    // Lottery packs have high variance; median pull is around fodder/mid tier
    const medianEv = Math.round(
      (isIcon ? 95_000 : isHero ? 48_000 : 28_000) * tradeFactor
    );
    return {
      kind: /pick|選/i.test(raw) ? 'pick' : 'pack',
      label: isIcon ? 'Icon 傳奇抽獎包' : isHero ? 'Hero 英雄抽獎包' : '活動卡抽獎包',
      value: medianEv,
      isLottery: true,
      minRating: minR,
      playerCount: 1,
    };
  }

  // 6. Single guaranteed OVR Upgrade (e.g. "85+ Upgrade", "82+ Rare Gold")
  const singleOvrMatch = raw.match(/(\d{2})\+\s*(?:rare\s*)?(?:gold\s*)?(?:upgrade|player|pack|升級|球員)/i);
  if (singleOvrMatch) {
    const ovr = Number(singleOvrMatch[1]);
    if (ovr >= 75 && ovr <= 95) {
      return {
        kind: 'pack',
        label: `${ovr}+ 球員升級包`,
        value: Math.round(expectedSingleGuaranteedCardValue(ovr, 1) * tradeFactor),
        isLottery: false,
        minRating: ovr,
        playerCount: 1,
      };
    }
  }

  // 7. Standard Named EA Store Packs (conservative real fodder EV, NOT inflated store coin price!)
  const namedPackTable: Array<[RegExp, string, number]> = [
    [/ultimate\s*pack|終極包/i, 'Ultimate Pack (30 Rare)', 26_000],
    [/jumbo\s*rare\s*players?\s*pack|巨型稀有球員包/i, 'Jumbo Rare Players Pack (24 Rare)', 21_000],
    [/rare\s*players?\s*pack|稀有球員包/i, 'Rare Players Pack (12 Rare)', 14_500],
    [/rare\s*mega\s*pack|稀有超級包/i, 'Rare Mega Pack', 13_500],
    [/prime\s*gold\s*players?\s*pack|精選金球員包/i, 'Prime Gold Players Pack', 11_000],
    [/mega\s*pack|超級包/i, 'Mega Pack', 9_500],
    [/prime\s*electrum|精選混金/i, 'Prime Electrum Players Pack', 8_500],
    [/rare\s*electrum|稀有混金/i, 'Rare Electrum Players Pack', 9_500],
    [/small\s*rare\s*gold|小型稀有金/i, 'Small Rare Gold Players Pack', 7_500],
    [/small\s*prime\s*gold|小型精選金/i, 'Small Prime Gold Players Pack', 6_000],
    [/rare\s*gold\s*pack|稀有金包/i, 'Rare Gold Pack', 6_500],
    [/premium\s*gold\s*players?|高級金球員/i, 'Premium Gold Players Pack', 6_500],
    [/electrum\s*players?|混金球員/i, 'Electrum Players Pack', 4_500],
    [/two\s*rare\s*gold|雙稀有金/i, 'Two Rare Gold Players Pack', 2_400],
    [/gold\s*players?\s*pack|金球員包/i, 'Gold Players Pack', 4_800],
    [/gold\s*pack|金包/i, 'Gold Pack', 2_200],
    [/silver\s*players?\s*pack|銀球員包/i, 'Silver Players Pack', 3_000],
    [/bronze\s*players?\s*pack|銅球員包/i, 'Bronze Players Pack', 2_000],
  ];
  for (const [re, label, baseEv] of namedPackTable) {
    if (re.test(raw)) {
      return {
        kind: 'pack',
        label: `${label}${isTradeable ? ' (可交易)' : ''}`,
        value: Math.round(baseEv * tradeFactor),
        isLottery: false,
      };
    }
  }

  return {
    kind: 'unknown',
    label: raw || '未知獎勵',
    value: null,
    isLottery: false,
  };
}

/**
 * Estimates baseline market cost of a single Traditional or Streamlined SBC challenge
 * directly from its constraints (before solving with the user's club).
 */
export function estimateChallengeMarketCost(challenge: SBCChallenge): number {
  if (challenge.kind === 'streamlined') {
    const remaining = Math.max(1, challenge.targetScore - challenge.currentScore);
    // ~1.45 coins per Streamlined score point using efficient 83-85 fodder
    return Math.round(remaining * 1.45);
  }

  const trad = challenge as TraditionalSBCChallenge;
  const activeSlots = Math.max(1, 11 - trad.brickIndices.length);

  let targetOvr = 0;
  let requiredQuality: 'bronze' | 'silver' | 'gold' | null = null;
  let requiredRareCount = 0;
  let requiredTotwCount = 0;

  for (const c of trad.constraints) {
    const key = c.requirementKey;
    if (key === 'TEAM_RATING' && c.eligibilityValues[0]) {
      targetOvr = Math.max(targetOvr, Number(c.eligibilityValues[0]));
    } else if (key === 'PLAYER_MIN_OVR' && c.eligibilityValues[0]) {
      targetOvr = Math.max(targetOvr, Number(c.eligibilityValues[0]));
    } else if (key === 'PLAYER_QUALITY' && c.eligibilityValues[0]) {
      const qv = Number(c.eligibilityValues[0]);
      if (qv >= 3) requiredQuality = 'gold';
      else if (qv === 2 && !requiredQuality) requiredQuality = 'silver';
      else if (qv === 1 && !requiredQuality) requiredQuality = 'bronze';
    } else if (key === 'PLAYER_RARITY') {
      if (c.eligibilityValues.some((v) => TOTW_RARITY_IDS.has(Number(v)))) {
        requiredTotwCount = Math.max(requiredTotwCount, c.count > 0 ? c.count : 1);
      } else if (c.eligibilityValues.includes(1)) {
        requiredRareCount = Math.max(requiredRareCount, c.count > 0 ? c.count : activeSlots);
      }
    }
  }

  let baseCost: number;
  if (targetOvr >= 75) {
    // Mixed-rating squads typically cost ~88% of 11 identical targetOvr cards
    const singleFloor = estimateFodderFloorPrice(targetOvr, 'gold', false);
    baseCost = Math.round(singleFloor * activeSlots * 0.88);
  } else if (requiredQuality === 'gold') {
    baseCost = activeSlots * 450 + requiredRareCount * 220;
  } else if (requiredQuality === 'silver') {
    baseCost = activeSlots * 260;
  } else if (requiredQuality === 'bronze') {
    baseCost = activeSlots * 200;
  } else {
    baseCost = activeSlots * 380;
  }

  if (requiredTotwCount > 0) {
    // TOTW cards have an ~11.5K floor premium over non-IF fodder
    baseCost += requiredTotwCount * 11_500;
  }

  return Math.max(500, baseCost);
}

function summarizeAwards(
  awards: SBCRewardMeta[] | undefined,
  fallbackText: string
): {
  totalValue: number | null;
  summary: string;
  metaTier?: MetaTier;
  minRating?: number;
  hasGroupReward: boolean;
  isLottery: boolean;
  isTradeableReward: boolean;
} {
  if (awards && awards.length > 0) {
    let sum = 0;
    let hasValue = false;
    let isLottery = false;
    let isTradeableReward = false;
    let hasGroupReward = false;
    let metaTier: MetaTier | undefined;
    let minRating: number | undefined;
    const labels: string[] = [];

    for (const aw of awards) {
      if (aw.isTradeable) isTradeableReward = true;
      if (aw.isGroupReward) hasGroupReward = true;
      if (aw.kind === 'player' && aw.rewardPlayer) {
        const bench = estimatePlayerRewardBenchmark(aw.rewardPlayer);
        sum += aw.estimatedValue ?? bench.value;
        hasValue = true;
        metaTier = bench.metaTier;
        minRating = Math.max(minRating ?? 0, aw.rewardPlayer.rating);
        labels.push(
          `${aw.rewardPlayer.name} (${aw.rewardPlayer.rating} · Meta ${bench.metaTier})`
        );
        continue;
      }
      if (aw.kind === 'coins' && aw.estimatedValue && aw.estimatedValue > 0) {
        sum += aw.estimatedValue;
        hasValue = true;
        labels.push(`${formatCompactPrice(aw.estimatedValue)} 金幣`);
        continue;
      }
      let parsed = estimateRewardFromText(aw.label || fallbackText, aw.isTradeable);
      if (parsed.value === null && !parsed.isLottery && fallbackText && aw.label && aw.label !== fallbackText) {
        const fbParsed = estimateRewardFromText(fallbackText, aw.isTradeable);
        if (fbParsed.value !== null || fbParsed.isLottery) {
          parsed = fbParsed;
        }
      }
      if (parsed.isLottery) isLottery = true;
      const r = aw.minRating ?? parsed.minRating;
      if (r && r > 0) minRating = Math.max(minRating ?? 0, r);
      const val = aw.estimatedValue ?? parsed.value;
      if (val !== null && val > 0) {
        sum += val;
        hasValue = true;
      }
      labels.push(aw.label || parsed.label);
    }

    return {
      totalValue: hasValue ? Math.round(sum) : null,
      summary: labels.filter(Boolean).slice(0, 2).join(' + ') || fallbackText,
      metaTier,
      minRating,
      hasGroupReward,
      isLottery,
      isTradeableReward,
    };
  }

  const parsed = estimateRewardFromText(fallbackText, false);
  return {
    totalValue: parsed.value,
    summary: parsed.label,
    minRating: parsed.minRating,
    hasGroupReward: false,
    isLottery: parsed.isLottery,
    isTradeableReward: false,
  };
}

function formatExpiryFlag(endTime?: number): string | null {
  if (!endTime || !Number.isFinite(endTime) || endTime <= 0) return null;
  const secLeft = endTime - Math.floor(Date.now() / 1000);
  if (secLeft <= 0 || secLeft > 365 * 86400) return null;
  if (secLeft < 86400) {
    const hrs = Math.max(1, Math.round(secLeft / 3600));
    return `⏳ 剩 ${hrs} 小時`;
  }
  const days = Math.round(secLeft / 86400);
  if (days <= 3) return `⏳ 剩 ${days} 日`;
  return null;
}

function getCommunityMarketPrice(
  rating: SBCCommunityRating | null | undefined,
  platform: 'console' | 'pc' = 'console'
): number | null {
  if (!rating) return null;
  const preferred = platform === 'pc' ? rating.pcPrice : rating.psPrice;
  const fallback = platform === 'pc' ? rating.psPrice : rating.pcPrice;
  if (preferred && preferred > 0) return preferred;
  if (fallback && fallback > 0) return fallback;
  return null;
}

export interface SBCEvaluationOptions {
  communityRating?: SBCCommunityRating | null;
  platform?: 'console' | 'pc';
}

/**
 * Evaluates an open SBC Challenge (both before and after solving with the user's club/storage).
 */
export function evaluateSBCChallengeValue(
  challenge: SBCChallenge,
  solved?: {
    traditional?: TraditionalSolveResult | null;
    streamlined?: StreamlinedSolveResult | null;
  },
  options?: SBCEvaluationOptions
): SBCValueAssessment {
  const combinedName = [challenge.setName, challenge.name, challenge.description]
    .filter(Boolean)
    .join(' ');
  const links = getSBCExternalLinks(challenge.setName || challenge.name);
  const communityRating = options?.communityRating ?? null;
  const platform = options?.platform ?? 'console';
  const communityPrice = getCommunityMarketPrice(communityRating, platform);
  const requiresTotw =
    challenge.kind === 'traditional' ? challengeRequiresTotw(challenge.constraints) : false;

  const baselineMarketCost = estimateChallengeMarketCost(challenge);
  const multiSegmentCount = Math.max(1, challenge.challengesCount ?? 1);
  let estimatedMarketCost =
    communityPrice && multiSegmentCount <= 1 ? communityPrice : baselineMarketCost;
  let personalCashCost: number | null = null;
  let untradeableCoveragePct: number | null = null;
  let storageOrDupUsed = 0;

  if (challenge.kind === 'traditional' && solved?.traditional) {
    const squadPlayers = solved.traditional.squad.filter(
      (p): p is NormalizedPlayerItem => p !== null
    );
    if (squadPlayers.length > 0) {
      estimatedMarketCost = solved.traditional.totalCoinValue;
      personalCashCost = squadPlayers.reduce(
        (s, p) => s + (p.isTradeable ? getRawCoinPrice(p) : 0),
        0
      );
      const utCount = squadPlayers.filter((p) => !p.isTradeable).length;
      untradeableCoveragePct = Math.round((utCount / squadPlayers.length) * 100);
      storageOrDupUsed = squadPlayers.filter((p) => p.isStorage || p.isDuplicate).length;
    }
  } else if (challenge.kind === 'streamlined' && solved?.streamlined) {
    const items = solved.streamlined.selectedItems;
    if (items.length > 0) {
      estimatedMarketCost = solved.streamlined.totalCoinValue;
      personalCashCost = items.reduce(
        (s, p) => s + (p.isTradeable ? getRawCoinPrice(p) : 0),
        0
      );
      const utCount = items.filter((p) => !p.isTradeable).length;
      untradeableCoveragePct = Math.round((utCount / items.length) * 100);
      storageOrDupUsed = items.filter((p) => p.isStorage || p.isDuplicate).length;
    }
  }

  const rewardInfo = summarizeAwards(challenge.awards, combinedName);
  // If parent set has multiple squads and award is the overall set reward, prefer live EasySBC set cost
  const effectiveComparisonCost =
    multiSegmentCount > 1 && (rewardInfo.metaTier || rewardInfo.hasGroupReward)
      ? communityPrice ?? estimatedMarketCost * multiSegmentCount
      : estimatedMarketCost;

  const roiRatio =
    rewardInfo.totalValue !== null && effectiveComparisonCost > 0
      ? Number((rewardInfo.totalValue / effectiveComparisonCost).toFixed(2))
      : null;

  const flags: string[] = [];
  const reasons: string[] = [];

  if (communityRating && communityRating.totalVotes > 0) {
    flags.push(
      `${communityRating.upvotePct >= 50 ? '👍' : '👎'} 社群 ${communityRating.upvotePct}% (${communityRating.totalVotes}票)`
    );
  }
  if (personalCashCost === 0 && untradeableCoveragePct === 100) {
    flags.push('💰 0金幣可做');
  }
  if (storageOrDupUsed >= 2) {
    flags.push(`📦 消化倉庫/重複 ${storageOrDupUsed} 張`);
  }
  if (requiresTotw) {
    flags.push('⚠️ 需 TOTW');
  }
  if (challenge.repeatable) {
    flags.push('♻️ 可重複');
  }
  if (rewardInfo.isTradeableReward) {
    flags.push('🪙 獎勵可交易');
  }
  if (rewardInfo.metaTier) {
    flags.push(`⭐ Meta ${rewardInfo.metaTier}`);
  }
  const expiry = formatExpiryFlag(challenge.endTime);
  if (expiry) flags.push(expiry);

  // Score & verdict computation (transparent, deterministic, honest)
  let score = 55;
  let verdict: SBCValueVerdict = 'situational';

  if (rewardInfo.isLottery) {
    verdict = 'gamble';
    score = roiRatio !== null ? Math.min(74, Math.max(35, Math.round(45 + roiRatio * 20))) : 52;
    reasons.push('屬於抽獎／盲盒類 SBC，上限高但波動大，唔建議洗現金買卡做');
    if (personalCashCost === 0 && storageOrDupUsed >= 3) {
      score = Math.min(78, score + 10);
      reasons.push(`你用不可交易＋${storageOrDupUsed} 張倉庫/重複卡即可 0 金幣搏一搏`);
    }
  } else if (roiRatio !== null) {
    if (roiRatio >= 1.25) {
      verdict = 'must_do';
      score = Math.min(96, Math.round(78 + Math.min(18, (roiRatio - 1.25) * 20)));
      reasons.push(
        `保守回報估值約 ${formatCompactPrice(rewardInfo.totalValue)}，回報率 ~${roiRatio.toFixed(2)}×（高於投入成本）`
      );
    } else if (roiRatio >= 0.88) {
      verdict = 'worth_it';
      score = Math.round(68 + (roiRatio - 0.88) * 30);
      reasons.push(
        `保守回報約 ${formatCompactPrice(rewardInfo.totalValue)} vs 成本 ${formatCompactPrice(effectiveComparisonCost)}（約 ${roiRatio.toFixed(2)}×），整體抵做`
      );
    } else if (roiRatio >= 0.58) {
      verdict = 'situational';
      score = Math.round(48 + (roiRatio - 0.58) * 60);
      reasons.push(
        `以市價計回報約 ${roiRatio.toFixed(2)}×，純買卡做偏貴，較適合清多餘不可交易卡`
      );
    } else {
      verdict = 'skip';
      score = Math.max(18, Math.round(25 + roiRatio * 35));
      reasons.push(
        `保守回報約 ${formatCompactPrice(rewardInfo.totalValue)} 明顯低於成本 ${formatCompactPrice(effectiveComparisonCost)}（僅 ~${roiRatio.toFixed(2)}×）`
      );
    }
  } else {
    // Reward type couldn't be priced cleanly from EA metadata
    if (estimatedMarketCost <= 5500) {
      verdict = 'worth_it';
      score = 70;
      reasons.push(`門檻極低（約 ${formatCompactPrice(estimatedMarketCost)}），用低分肥料輕鬆完成`);
    } else if (requiresTotw && estimatedMarketCost >= 18_000) {
      verdict = 'situational';
      score = 48;
      reasons.push('需要交 TOTW 週黑卡，建議先喺 EasySBC / FUT.GG 核對社群評價');
    } else {
      verdict = 'situational';
      score = 55;
      reasons.push(
        communityRating && communityRating.totalVotes > 0
          ? 'EA 獎勵未能直接折算金幣，已整合 EasySBC 實時社群投票作參考'
          : '未能由 EA 獎勵文字直接估算精確回報，可一鍵查 EasySBC / FUT.GG 社群讚好率'
      );
    }
  }

  // Personal Club/Storage boost: 0-coin completion upgrades borderline SBCs honestly
  if (personalCashCost === 0 && untradeableCoveragePct === 100) {
    score = Math.min(98, score + 10);
    if (verdict === 'situational' && (roiRatio === null || roiRatio >= 0.65)) {
      verdict = 'worth_it';
    }
    reasons.push(
      storageOrDupUsed > 0
        ? `你現有卡池可 0 金幣免費砌完（含 ${storageOrDupUsed} 張倉庫/重複卡）`
        : '你現有不可交易卡已可 0 金幣免費完成，無需消耗金幣'
    );
  } else if (personalCashCost !== null && personalCashCost > 0) {
    reasons.push(
      `此方案需消耗約 ${formatCompactPrice(personalCashCost)} 可交易卡（不可交易覆蓋 ${untradeableCoveragePct ?? 0}%）`
    );
  }

  if (requiresTotw) {
    if (verdict === 'must_do' && roiRatio !== null && roiRatio < 1.4) {
      verdict = 'worth_it';
    }
    reasons.push('需消耗至少 1 張 TOTW 週黑（市價溢價約 11.5K）');
  }

  if (rewardInfo.metaTier === 'S' || rewardInfo.metaTier === 'A') {
    reasons.push(`獎勵球員評定為 Meta ${rewardInfo.metaTier} 級，實戰強度高`);
  } else if (rewardInfo.metaTier === 'D' || rewardInfo.metaTier === 'E') {
    reasons.push(`獎勵球員 Meta 僅 ${rewardInfo.metaTier} 級，主要當高分肥料或情懷收藏`);
  }

  // Gentle live community consensus calibration (EasySBC upvotes/downvotes)
  if (communityRating && communityRating.totalVotes > 0) {
    reasons.unshift(
      `EasySBC 社群評分：${communityRating.upvotePct >= 50 ? '👍' : '👎'} ${
        communityRating.upvotePct
      }% 好評（${communityRating.upVotes} 讚 / ${communityRating.downVotes} 踩${
        communityPrice ? ` · 市價約 ${formatCompactPrice(communityPrice)}` : ''
      }）`
    );
    if (communityRating.totalVotes >= 20) {
      if (communityRating.upvotePct >= 82) {
        score = Math.min(98, score + 8);
        if (verdict === 'situational') verdict = 'worth_it';
      } else if (communityRating.upvotePct >= 68) {
        score = Math.min(96, score + 4);
      } else if (communityRating.upvotePct <= 30) {
        score = Math.max(15, score - 10);
        if (personalCashCost !== 0) {
          if (verdict === 'worth_it') verdict = 'situational';
          else if (verdict === 'situational' && roiRatio === null) verdict = 'skip';
        }
      } else if (communityRating.upvotePct <= 45) {
        score = Math.max(20, score - 5);
      }
    }
  }

  const meta = VERDICT_META[verdict];
  return {
    verdict,
    badgeText: meta.badgeText,
    verdictLabel: meta.verdictLabel,
    score,
    estimatedMarketCost,
    personalCashCost,
    untradeableCoveragePct,
    storageOrDupUsed,
    estimatedRewardValue: rewardInfo.totalValue,
    rewardSummary: rewardInfo.summary,
    rewardMetaTier: rewardInfo.metaTier,
    roiRatio,
    requiresTotw,
    isLottery: rewardInfo.isLottery,
    flags,
    reasons: reasons.slice(0, 5),
    communityRating,
    easySbcUrl: communityRating?.easySbcUrl ?? 'https://www.easysbc.io/sbc',
    futGgUrl: links.futGgUrl,
    futbinUrl: links.futbinUrl,
  };
}

/**
 * Lightweight evaluator for EA SBC Hub Set Tiles (`UTSBCSetTileView`) where full per-squad
 * constraints may not be loaded yet. Produces a compact badge & hover tooltip instantly.
 */
export function evaluateSBCSetTileValue(
  setSummary: SBCSetSummary,
  options?: SBCEvaluationOptions
): SBCValueAssessment {
  const combinedText = [setSummary.name, setSummary.description].filter(Boolean).join(' ');
  const links = getSBCExternalLinks(setSummary.name);
  const communityRating = options?.communityRating ?? null;
  const platform = options?.platform ?? 'console';
  const communityPrice = getCommunityMarketPrice(communityRating, platform);
  const rewardInfo = summarizeAwards(setSummary.awards, combinedText);
  const requiresTotw = Boolean(setSummary.requiresTotw);

  // Prefer live EasySBC SBC market cost when available; fallback to EA metadata or heuristics
  let estimatedMarketCost: number | null = communityPrice ?? setSummary.estimatedTotalCost ?? null;
  if (estimatedMarketCost === null) {
    if (/daily\s*(bronze|silver)\s*upgrade|每日(銅|銀)卡升級/i.test(combinedText)) {
      estimatedMarketCost = 400;
    } else if (/daily\s*gold\s*upgrade|每日金卡升級/i.test(combinedText)) {
      estimatedMarketCost = 2_400;
    } else if (/crafting\s*upgrade|製作升級/i.test(combinedText)) {
      estimatedMarketCost = 3_200;
    } else if (setSummary.challengesCount === 1 && rewardInfo.minRating) {
      // Single-squad upgrade heuristic when exact squad rating isn't fetched yet
      estimatedMarketCost =
        estimateFodderFloorPrice(Math.max(78, rewardInfo.minRating - 1), 'gold', false) * 9 +
        (requiresTotw ? 11_500 : 0);
    } else if (setSummary.challengesCount >= 2) {
      estimatedMarketCost = setSummary.challengesCount * 22_000;
    }
  }

  const roiRatio =
    rewardInfo.totalValue !== null && estimatedMarketCost && estimatedMarketCost > 0
      ? Number((rewardInfo.totalValue / estimatedMarketCost).toFixed(2))
      : null;

  let verdict: SBCValueVerdict = 'situational';
  let score = 55;
  const reasons: string[] = [];
  const flags: string[] = [];

  if (communityRating && communityRating.totalVotes > 0) {
    flags.push(
      `${communityRating.upvotePct >= 50 ? '👍' : '👎'} 社群 ${communityRating.upvotePct}% (${communityRating.totalVotes}票)`
    );
  }
  if (requiresTotw) flags.push('⚠️ 需 TOTW');
  if (setSummary.repeatable) flags.push('♻️ 可重複');
  if (setSummary.challengesCount > 1) flags.push(`${setSummary.challengesCount} 關`);
  if (rewardInfo.metaTier) flags.push(`⭐ Meta ${rewardInfo.metaTier}`);
  const expiry = formatExpiryFlag(setSummary.endTime);
  if (expiry) flags.push(expiry);

  if (rewardInfo.isLottery) {
    verdict = 'gamble';
    score = 54;
    reasons.push('抽獎類 SBC，建議只用多餘倉庫／重複卡博一博');
  } else if (/daily\s*(bronze|silver|gold)\s*upgrade|crafting\s*upgrade|每日(銅|銀|金)卡升級|製作升級/i.test(combinedText)) {
    verdict = 'must_do';
    score = 90;
    reasons.push('低成本高肥料回報升級 SBC，每日必刷');
  } else if (roiRatio !== null) {
    if (roiRatio >= 1.2) {
      verdict = 'must_do';
      score = 86;
      reasons.push(`預估獎勵回報約 ${roiRatio.toFixed(2)}×，高性價比`);
    } else if (roiRatio >= 0.85) {
      verdict = 'worth_it';
      score = 72;
      reasons.push(`預估回報約 ${roiRatio.toFixed(2)}×，整體值得做`);
    } else if (roiRatio >= 0.58) {
      verdict = 'situational';
      score = 54;
      reasons.push('點入挑戰後再按求解可睇你嘅 0 金幣實付成本');
    } else {
      verdict = 'skip';
      score = 34;
      reasons.push('預估造價偏高，建議入去睇實際要求或查 EasySBC / FUT.GG');
    }
  } else if (rewardInfo.metaTier === 'S' || rewardInfo.metaTier === 'A') {
    verdict = 'worth_it';
    score = 78;
    reasons.push(`獎勵球員評定 Meta ${rewardInfo.metaTier} 級，入內可計算你嘅個人實付成本`);
  } else if (rewardInfo.metaTier === 'D' || rewardInfo.metaTier === 'E') {
    verdict = 'skip';
    score = 38;
    reasons.push(`獎勵球員 Meta 僅 ${rewardInfo.metaTier} 級，建議入內對比成本`);
  } else {
    reasons.push('點入挑戰頁可即時計算你用倉庫／不可交易卡嘅實付成本');
  }

  if (communityRating && communityRating.totalVotes > 0) {
    reasons.unshift(
      `EasySBC 社群評分：${communityRating.upvotePct >= 50 ? '👍' : '👎'} ${
        communityRating.upvotePct
      }% 好評（${communityRating.upVotes} 讚 / ${communityRating.downVotes} 踩${
        communityPrice ? ` · 市價約 ${formatCompactPrice(communityPrice)}` : ''
      }）`
    );
    if (communityRating.totalVotes >= 20) {
      if (communityRating.upvotePct >= 82) {
        score = Math.min(98, score + 8);
        if (verdict === 'situational') verdict = 'worth_it';
      } else if (communityRating.upvotePct >= 68) {
        score = Math.min(96, score + 4);
      } else if (communityRating.upvotePct <= 30) {
        score = Math.max(15, score - 10);
        if (verdict === 'worth_it') verdict = 'situational';
        else if (verdict === 'situational' && roiRatio === null) verdict = 'skip';
      } else if (communityRating.upvotePct <= 45) {
        score = Math.max(20, score - 5);
      }
    }
  }

  const meta = VERDICT_META[verdict];
  return {
    verdict,
    badgeText: meta.badgeText,
    verdictLabel: meta.verdictLabel,
    score,
    estimatedMarketCost,
    personalCashCost: null,
    untradeableCoveragePct: null,
    storageOrDupUsed: 0,
    estimatedRewardValue: rewardInfo.totalValue,
    rewardSummary: rewardInfo.summary,
    rewardMetaTier: rewardInfo.metaTier,
    roiRatio,
    requiresTotw,
    isLottery: rewardInfo.isLottery,
    flags,
    reasons: reasons.slice(0, 5),
    communityRating,
    easySbcUrl: communityRating?.easySbcUrl ?? 'https://www.easysbc.io/sbc',
    futGgUrl: links.futGgUrl,
    futbinUrl: links.futbinUrl,
  };
}
