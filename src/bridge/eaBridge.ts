/* eslint-disable @typescript-eslint/no-explicit-any */
import { normalizePositionCode } from '../core/eaMath';
import type {
  CachedScopeCounts,
  CardQuality,
  CardSourceTag,
  CompanionBridge,
  HolographicTier,
  InventoryCacheScope,
  InventoryProgress,
  NormalizedPlayerItem,
  PoolMutationEvent,
  RequirementScope,
  SBCChallenge,
  SBCRequirement,
  SBCRequirementTerm,
  SBCRewardMeta,
  SBCSetSummary,
  StreamlinedSBCChallenge,
  TraditionalSBCChallenge,
} from '../types';
import { getPageWindow } from '../utils/env';

const BATCH_SIZE = 91;
const CLUB_CACHE_TTL_MS = 180 * 60_000; // 3-hour Club session cache (incrementally patched on SBC/moves/discards)
const STORAGE_CACHE_TTL_MS = 180 * 60_000; // 3-hour SBC Storage session cache (incrementally patched)
const UNASSIGNED_CACHE_TTL_MS = 30 * 60_000; // 30-minute Unassigned cache (silently invalidated on pack open, patched on moves)
const TRANSFER_CACHE_TTL_MS = 20 * 60_000; // 20-minute Transfer List cache (patched on moves/listings/SBC)
const STOP_STATUS_CODES = new Set([401, 426, 429, 458, 512, 521]);

const sleep = (ms: number) =>
  ms <= 0 ? Promise.resolve() : new Promise<void>((r) => setTimeout(r, ms));

const randomPagePause = () => 250 + Math.floor(Math.random() * 200);

/** Official EA FC 27 SBCEligibilityKey fallback map (merged with live page SBCEligibilityKey). */
export const EA_ELIGIBILITY_KEYS: Record<string, number> = {
  TEAM_STAR_RATING: 0,
  PLAYER_COUNT: 2,
  PLAYER_QUALITY: 3,
  SAME_NATION_COUNT: 4,
  SAME_LEAGUE_COUNT: 5,
  SAME_CLUB_COUNT: 6,
  NATION_COUNT: 7,
  LEAGUE_COUNT: 8,
  CLUB_COUNT: 9,
  NATION_ID: 10,
  LEAGUE_ID: 11,
  CLUB_ID: 12,
  LEGEND_COUNT: 15,
  PLAYER_LEVEL: 17,
  PLAYER_RARITY: 18,
  TEAM_RATING: 19,
  PLAYER_RARITY_GROUP: 25,
  PLAYER_MIN_OVR: 26,
  PLAYER_EXACT_OVR: 27,
  PLAYER_MAX_OVR: 28,
  FIRST_OWNER_PLAYERS_COUNT: 30,
  PLAYER_TRADABILITY: 33,
  CHEMISTRY_POINTS: 35,
  ALL_PLAYERS_CHEMISTRY_POINTS: 36,
};

function safeCall(target: any, method: string, ...args: any[]): any {
  try {
    return target && typeof target[method] === 'function' ? target[method](...args) : undefined;
  } catch {
    return undefined;
  }
}

function buildKeyIdToNameMap(liveKeys?: Record<string, any>): Map<number, string> {
  const nameToId: Record<string, number> = { ...EA_ELIGIBILITY_KEYS };
  if (liveKeys && typeof liveKeys === 'object') {
    for (const [k, v] of Object.entries(liveKeys)) {
      if (typeof v === 'number' && Number.isFinite(v) && Number.isNaN(Number(k))) {
        nameToId[k] = v;
      }
    }
  }
  const map = new Map<number, string>();
  for (const [name, id] of Object.entries(nameToId)) {
    map.set(id, name);
  }
  if (liveKeys && typeof liveKeys === 'object') {
    for (const [k, v] of Object.entries(liveKeys)) {
      const numKey = Number(k);
      if (Number.isFinite(numKey) && typeof v === 'string') {
        map.set(numKey, v);
      }
    }
  }
  return map;
}

export function resolveScopeValue(
  rawScope: unknown,
  liveScopeEnum?: Record<string, any>
): RequirementScope {
  if (typeof rawScope === 'string') {
    const upper = rawScope.toUpperCase();
    if (upper === 'GREATER' || upper === 'LOWER' || upper === 'EXACT') return upper;
  }
  const num = Number(rawScope);
  if (liveScopeEnum && typeof liveScopeEnum === 'object' && Number.isFinite(num)) {
    const rev = liveScopeEnum[num];
    if (typeof rev === 'string') {
      const u = rev.toUpperCase();
      if (u === 'GREATER' || u === 'LOWER' || u === 'EXACT') return u;
    }
    if (liveScopeEnum.GREATER === num) return 'GREATER';
    if (liveScopeEnum.LOWER === num) return 'LOWER';
    if (liveScopeEnum.EXACT === num) return 'EXACT';
  }
  // EA default enum: 0 = GREATER, 1 = LOWER, 2 = EXACT
  if (num === 0) return 'GREATER';
  if (num === 1) return 'LOWER';
  if (num === 2) return 'EXACT';
  return 'GREATER';
}

function toNumericValues(val: unknown): number[] {
  const list =
    val == null
      ? []
      : Array.isArray(val)
      ? val
      : typeof val === 'object' && typeof (val as any).length === 'number'
      ? Array.from(val as ArrayLike<unknown>)
      : [val];
  return list
    .map((entry) => (typeof entry === 'boolean' ? (entry ? 1 : 0) : Number(entry)))
    .filter((n) => Number.isFinite(n) && n !== -1);
}

/**
 * Robust parser for EA FC 27 `UTSBCEligibilityDTO` objects.
 * Supports single & combined requirements, `count === -1` ("all players"),
 * numeric/reverse enum lookup, club normalization, and EA localized labels via `buildString()`.
 */
export function parseEAEligibilityRequirement(
  el: any,
  liveKeys?: Record<string, any>,
  liveScopes?: Record<string, any>,
  normalizeClub?: (clubId: number) => number
): SBCRequirement | null {
  if (!el) return null;
  const idToName = buildKeyIdToNameMap(liveKeys);

  // Read keys via DTO.keys(), kvPairs.keys(), or kvPairs._collection
  let rawKeys: unknown[] = [];
  const dtoKeys = safeCall(el, 'keys');
  if (dtoKeys && typeof dtoKeys.length === 'number') {
    rawKeys = Array.from(dtoKeys);
  } else {
    const kvKeys = safeCall(el?.kvPairs, 'keys');
    if (kvKeys && typeof kvKeys.length === 'number') {
      rawKeys = Array.from(kvKeys);
    } else if (el?.kvPairs?._collection && typeof el.kvPairs._collection === 'object') {
      rawKeys = Object.keys(el.kvPairs._collection);
    }
  }

  const terms: SBCRequirementTerm[] = [];
  for (const rk of rawKeys) {
    const numId = Number(rk);
    const keyName = Number.isFinite(numId)
      ? idToName.get(numId) ?? String(rk)
      : String(rk);

    let rawVal = safeCall(el, 'getValue', Number.isFinite(numId) ? numId : rk);
    if (rawVal == null) rawVal = safeCall(el?.kvPairs, 'getValue', Number.isFinite(numId) ? numId : rk);
    if (rawVal == null) rawVal = safeCall(el?.kvPairs, 'get', Number.isFinite(numId) ? numId : rk);
    if (rawVal == null && el?.kvPairs?._collection) {
      rawVal = el.kvPairs._collection[String(rk)];
    }

    let vals = toNumericValues(rawVal);
    if (keyName === 'CLUB_ID' && normalizeClub && vals.length > 0) {
      const expanded = new Set<number>(vals);
      for (const v of vals) {
        const linked = normalizeClub(v);
        if (linked && linked !== v) expanded.add(linked);
      }
      vals = Array.from(expanded);
    }

    terms.push({
      requirementKey: keyName,
      eligibilityValues: vals,
    });
  }

  if (terms.length === 0) return null;

  const first = terms[0];
  const scope = resolveScopeValue(el.scope, liveScopes);
  const rawCount = Number(el.count);
  const count = Number.isFinite(rawCount) ? rawCount : -1;

  const rawLabel = safeCall(el, 'buildString');
  const label =
    typeof rawLabel === 'string' && rawLabel.trim() && rawLabel.trim()[0] !== '*'
      ? rawLabel.trim()
      : undefined;

  return {
    requirementKey: first.requirementKey,
    scope,
    count,
    eligibilityValues: first.eligibilityValues,
    terms: terms.length > 1 ? terms : undefined,
    label,
  };
}

function detectQuality(raw: any): CardQuality {
  try {
    if (typeof raw?.isSpecial === 'function' && raw.isSpecial()) return 'special';
  } catch {
    // ignore
  }
  const rating = Number(raw?.rating ?? raw?._rating ?? 0);
  if (raw?.isSpecialCard || (typeof raw?.rareflag === 'number' && raw.rareflag > 1)) return 'special';
  if (rating >= 75) return 'gold';
  if (rating >= 65) return 'silver';
  return 'bronze';
}

function detectHolographic(raw: any): HolographicTier {
  try {
    const holo =
      raw?.holographicTier ??
      raw?._metaData?.holographicTier ??
      raw?.foilType ??
      raw?.getHolographicTier?.();
    if (typeof holo === 'string') {
      const low = holo.toLowerCase();
      if (low.includes('pristine')) return 'pristine';
      if (low.includes('holo') || low.includes('regular') || low.includes('foil')) return 'regular';
    }
    if (raw?.isPristineHolographic === true || raw?.isPristine === true) return 'pristine';
    if (raw?.isHolographic === true || raw?.isHolo === true) return 'regular';
  } catch {
    // ignore
  }
  return 'none';
}

function detectSourceTag(
  raw: any,
  opts: {
    isTradeable: boolean;
    isDuplicate: boolean;
    isStorage: boolean;
    isTransferList?: boolean;
    holographic: HolographicTier;
  }
): CardSourceTag {
  if (opts.isStorage) return 'STO';
  if (opts.isTransferList) return 'TL';
  if (opts.isDuplicate) return 'DUP';
  if (opts.holographic !== 'none') return 'HOLO';
  if (
    safeCall(raw, 'isEvolutionPlayer') === true ||
    Boolean(raw?.upgrades) ||
    raw?.isEvolution === true ||
    raw?.isEvo === true ||
    raw?._metaData?.isEvolution === true ||
    (typeof raw?.evolutionId === 'number' && raw.evolutionId > 0)
  ) {
    return 'EVO';
  }
  const sourceStr = String(raw?.source ?? raw?._source ?? '').toUpperCase();
  if (sourceStr.includes('SBC')) return 'SBC';
  if (sourceStr.includes('OBJ')) return 'OBJ';
  if (sourceStr.includes('SEASON') || sourceStr === 'SP') return 'SP';
  return opts.isTradeable ? 'TRD' : 'UT';
}

/**
 * Returns true ONLY when genuinely connected to a logged-in EA FC 27 Ultimate Team Web App session
 * (core UT services loaded, login overlay not active, and UTAS session or UT tab bar ready).
 */
export function isEAWebAppReady(pw: any = getPageWindow()): boolean {
  if (!pw || !pw.services?.Club) return false;
  const hasCoreServices = Boolean(pw.services.Item || pw.services.SBC || pw.services.User);
  if (!hasCoreServices) return false;

  if (typeof document !== 'undefined') {
    const loginEl = document.querySelector('.ut-login, .ut-login-content');
    if (loginEl) {
      const style = typeof getComputedStyle === 'function' ? getComputedStyle(loginEl) : null;
      if (!style || (style.display !== 'none' && style.visibility !== 'hidden')) {
        return false;
      }
    }
  }

  const auth = pw.services.Authentication;
  if (auth && typeof auth === 'object') {
    const hasSessionUrl = Boolean(auth.utasSession?.url || auth.session?.url);
    const hasActiveFn =
      typeof auth.hasActiveSession === 'function' ? Boolean(auth.hasActiveSession()) : false;
    const hasTabBar =
      typeof document !== 'undefined' && Boolean(document.querySelector('.ut-tab-bar'));
    if (
      ('utasSession' in auth || typeof auth.hasActiveSession === 'function') &&
      !hasSessionUrl &&
      !hasActiveFn &&
      !hasTabBar
    ) {
      return false;
    }
  }

  return true;
}

/**
 * Returns true ONLY for idle (unlisted or expired-unsold) Transfer List items.
 * Strictly excludes active market listings and sold/bid items so they are NEVER touched by SBCs.
 */
export function isIdleTransferListRawItem(raw: any): boolean {
  if (!raw) return false;
  const auction =
    typeof raw.getAuctionData === 'function' ? raw.getAuctionData() : raw._auction ?? raw.auction;
  if (!auction || typeof auction !== 'object') return true;

  const state = String(auction.tradeState ?? '').toLowerCase();
  const bidState = String(auction.bidState ?? '').toLowerCase();
  const currentBid = Number(auction.currentBid ?? 0);

  if (state === 'active') return false;
  if (state === 'closed' || bidState === 'buynow' || currentBid > 0) return false;
  if (typeof auction.isSold === 'function' && auction.isSold()) return false;
  if (typeof auction.isActive === 'function' && auction.isActive()) return false;

  if (typeof auction.isValid === 'function') {
    if (!auction.isValid()) return true;
    const isExpired =
      state === 'expired' || (typeof auction.isExpired === 'function' && auction.isExpired());
    return isExpired && currentBid === 0;
  }

  return state === '' || state === 'inactive' || state === 'none' || state === 'expired';
}

/**
 * Merges Storage, Unassigned, Club, and idle Transfer List items into a unified SBC-safe inventory:
 * - Idle Transfer List items whose definitionId is NOT in Club enter directly (`isTransferList: true`,
 *   max 1 copy per definitionId because EA Club only holds 1 copy per definitionId at a time).
 * - Idle Transfer List items whose definitionId IS already in Club are NOT added directly (EA blocks
 *   moving a duplicate into Club); instead, the matching Club copy is tagged `hasTransferListDuplicate: true`
 *   so the SBC solver prioritizes submitting the Club copy to unblock the Transfer List slot!
 */
export function mergeInventoryWithTransferList(
  storage: NormalizedPlayerItem[],
  unassigned: NormalizedPlayerItem[],
  club: NormalizedPlayerItem[],
  transfer: NormalizedPlayerItem[],
  consumedIds?: Set<number>
): NormalizedPlayerItem[] {
  const isAlive = (p: NormalizedPlayerItem) =>
    !(consumedIds && p.id > 0 && consumedIds.has(p.id));

  const liveStorage = storage.filter(isAlive);
  const liveUnassigned = unassigned.filter(isAlive);
  const liveClub = club.filter(isAlive);
  const liveTransfer = transfer.filter(isAlive);

  const tlCountByDefId = new Map<number, number>();
  const firstTlByDefId = new Map<number, NormalizedPlayerItem>();
  for (const t of liveTransfer) {
    const defId = t.definitionId || t.id;
    tlCountByDefId.set(defId, (tlCountByDefId.get(defId) ?? 0) + 1);
    if (!firstTlByDefId.has(defId)) {
      firstTlByDefId.set(defId, t);
    }
  }

  const clubDefIds = new Set<number>();
  const annotatedClub: NormalizedPlayerItem[] = liveClub.map((c) => {
    const defId = c.definitionId || c.id;
    clubDefIds.add(defId);
    const dupCount = tlCountByDefId.get(defId) ?? 0;
    if (dupCount > 0) {
      return {
        ...c,
        isTransferList: false,
        hasTransferListDuplicate: true,
        transferListDupCount: dupCount,
      };
    }
    if (c.hasTransferListDuplicate || c.transferListDupCount) {
      return {
        ...c,
        isTransferList: false,
        hasTransferListDuplicate: undefined,
        transferListDupCount: undefined,
      };
    }
    return c;
  });

  const directTransfer: NormalizedPlayerItem[] = [];
  for (const [defId, tlItem] of firstTlByDefId.entries()) {
    if (clubDefIds.has(defId)) continue;
    const count = tlCountByDefId.get(defId) ?? 1;
    directTransfer.push({
      ...tlItem,
      isTransferList: true,
      isStorage: false,
      isUnassigned: false,
      isTradeable: true,
      hasTransferListDuplicate: undefined,
      transferListDupCount: count > 1 ? count : undefined,
      sourceTag: 'TL',
    });
  }

  const seen = new Set<number>();
  const all: NormalizedPlayerItem[] = [];
  for (const item of [...directTransfer, ...liveStorage, ...liveUnassigned, ...annotatedClub]) {
    if (item.id > 0) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
    }
    all.push(item);
  }
  return all;
}

export function normalizeEAItem(
  raw: any,
  scopeFlags: { isStorage?: boolean; isUnassigned?: boolean; isTransferList?: boolean } = {}
): NormalizedPlayerItem {
  const pw = getPageWindow();
  let chemUtil: any = null;
  try {
    if (pw.UTSquadChemCalculatorUtils && pw.services?.Chemistry) {
      chemUtil = new pw.UTSquadChemCalculatorUtils();
      chemUtil.chemService = pw.services.Chemistry;
      chemUtil.teamConfigRepo = pw.repositories?.TeamConfig;
    }
  } catch {
    chemUtil = null;
  }

  const meta = raw?._metaData ?? {};
  const id = Number(raw?.id ?? meta?.id ?? 0);
  const definitionId = Number(raw?.definitionId ?? raw?.resourceId ?? id);
  const baseId =
    Number(raw?.databaseId ?? meta?.databaseId ?? raw?.baseId ?? meta?.baseId) ||
    (definitionId & 0xffffff) ||
    definitionId;
  const rating = Number(raw?.rating ?? raw?._rating ?? 75);

  let ratingTier = rating <= 64 ? 1 : rating <= 74 ? 2 : 3;
  const eaTier = safeCall(raw, 'getTier');
  if (typeof eaTier === 'number' && eaTier >= 1 && eaTier <= 3) {
    ratingTier = eaTier;
  }

  const name =
    raw?._staticData?.name ||
    raw?._staticData?.knownAs ||
    meta?.name ||
    raw?.name ||
    `Player #${definitionId}`;

  const rawPos =
    raw?.preferredPosition ??
    meta?.preferredPosition ??
    raw?.position ??
    raw?.possiblePositions?.[0] ??
    'CM';
  const preferredPosition = normalizePositionCode(rawPos);
  const posCandidates: unknown[] = [];
  const pushPosList = (src: unknown) => {
    if (Array.isArray(src)) {
      for (const p of src) posCandidates.push(p);
    }
  };
  pushPosList(raw?.possiblePositions);
  pushPosList(safeCall(raw, 'getPossiblePositions'));
  pushPosList(raw?.alternatePositions);
  pushPosList(raw?._staticData?.possiblePositions);
  pushPosList(meta?.possiblePositions);
  pushPosList(raw?.positions);
  const possiblePositions = Array.from(
    new Set(
      [preferredPosition, ...posCandidates.map(normalizePositionCode)].filter(
        (pos) => Boolean(pos) && pos !== 'BRICK'
      )
    )
  );

  const teamId = Number(raw?.teamId ?? meta?.teamId ?? 0);
  let normalizedClubId = teamId;
  try {
    const linked =
      safeCall(pw.repositories?.TeamConfig, 'getLinkedTeam', teamId) ??
      safeCall(chemUtil, 'normalizeClubId', teamId);
    if (typeof linked === 'number' && Number.isFinite(linked) && linked > 0) {
      normalizedClubId = linked;
    }
  } catch {
    normalizedClubId = teamId;
  }

  const leagueId = Number(raw?.leagueId ?? meta?.leagueId ?? 0);
  const nationId = Number(raw?.nationId ?? meta?.nationId ?? 0);
  const rarityId = Number(raw?.rareflag ?? meta?.rareflag ?? 0);
  let rarityName: string | undefined;
  try {
    const locKey = `item.raretype${rarityId}`;
    const localized = safeCall(pw.services?.Localization, 'localize', locKey);
    if (
      typeof localized === 'string' &&
      localized.trim() &&
      !localized.startsWith('*') &&
      localized !== locKey
    ) {
      rarityName = localized.trim();
    }
  } catch {
    rarityName = undefined;
  }
  const groups: number[] = Array.isArray(raw?.groups) && raw.groups.length > 0 ? raw.groups.map(Number) : [0];
  const maxChem = Number(raw?.maxChem ?? (leagueId === 2118 ? 3 : 0));
  const isIcon =
    safeCall(raw, 'isLegend') === true ||
    leagueId === 2118 ||
    (normalizedClubId === 0 && maxChem === 3);
  const isHero =
    !isIcon &&
    (safeCall(raw, 'isLeagueHeroItem') === true ||
      (maxChem === 3 && (groups.includes(72) || rarityId === 72)));

  let isTradeable = true;
  if (
    raw?.untradeable === true ||
    safeCall(raw, 'isUntradeable') === true ||
    raw?.tradable === false ||
    safeCall(raw, 'isTradeable') === false
  ) {
    isTradeable = false;
  } else if (typeof raw?.tradable === 'boolean') {
    isTradeable = raw.tradable;
  } else if (typeof raw?.isTradeable === 'function') {
    isTradeable = Boolean(safeCall(raw, 'isTradeable'));
  } else if (typeof raw?.untradeable === 'boolean') {
    isTradeable = !raw.untradeable;
  }

  // IMPORTANT: On EA's UTItemEntity, `item.isDuplicate` is a METHOD, not a boolean!
  // Always invoke it if it's a function so we don't falsely mark every card as DUP.
  const isDuplicate =
    typeof raw?.isDuplicate === 'function'
      ? Boolean(safeCall(raw, 'isDuplicate'))
      : Boolean((Number(raw?.duplicateId) || 0) > 0 || raw?.isDuplicate === true);

  const isStorage = Boolean(scopeFlags.isStorage || raw?.isStorage === true || raw?.pile === 11);
  if (isStorage) isTradeable = false;
  const isUnassigned = Boolean(scopeFlags.isUnassigned || raw?.isUnassigned === true || raw?.pile === 6);
  const isTransferList = Boolean(
    !isStorage &&
      !isUnassigned &&
      (scopeFlags.isTransferList || raw?.isTransferList === true || raw?.pile === 5)
  );
  if (isTransferList) isTradeable = true;
  const isLimitedUse = safeCall(raw, 'isLimitedUse') === true;
  const isTimeLimited = safeCall(raw, 'isTimeLimited') === true;
  const isLoanedFlag =
    safeCall(raw, 'isLoaned') === true ||
    raw?.isLoan === true ||
    (typeof raw?.loan === 'number' && raw.loan >= 0);
  const rawLoans = typeof raw?.loans === 'number' ? raw.loans : -1;
  const loans = rawLoans >= 0 ? rawLoans : isLimitedUse || isLoanedFlag ? 1 : -1;
  const isAcademy = safeCall(raw, 'isEnrolledInAcademy') === true;
  const inSquad =
    !isStorage &&
    !isUnassigned &&
    !isTransferList &&
    (safeCall(raw, 'isInSquad') === true ||
      raw?.inSquad === true ||
      raw?.isInSquad === true ||
      (typeof raw?.squadId === 'number' && raw.squadId > 0) ||
      (Array.isArray(raw?.squads) && raw.squads.length > 0));
  const isFirstOwner = Number(raw?.owners) === 1;
  const concept = Boolean(raw?.concept);

  const holographic = detectHolographic(raw);
  const quality = detectQuality(raw);
  const isSpecial = quality === 'special';
  const sourceTag = detectSourceTag(raw, {
    isTradeable,
    isDuplicate,
    isStorage,
    isTransferList,
    holographic,
  });

  const attrs = Array.isArray(raw?.attributes)
    ? raw.attributes.map((a: any) => Number(a?.value ?? a ?? 70))
    : Array.isArray(meta?.attributes)
    ? meta.attributes.map((a: any) => Number(a ?? 70))
    : [rating, rating, rating, rating, rating, rating];

  const rawPlayStylePlus = Array.isArray(raw?.playStylePlus)
    ? raw.playStylePlus
    : Array.isArray(raw?.playStylesPlus)
    ? raw.playStylesPlus
    : [];
  const playStylesPlusCount =
    rawPlayStylePlus.length > 0
      ? rawPlayStylePlus.length
      : Number(meta?.playStylesPlusCount ?? 0);
  const playStylePlusNames = rawPlayStylePlus
    .map((ps: any) => {
      if (typeof ps === 'string' && ps.trim()) return ps.trim();
      if (ps && typeof ps === 'object') {
        const nm = ps.name ?? ps.label ?? ps.title;
        if (typeof nm === 'string' && nm.trim()) return nm.trim();
      }
      return '';
    })
    .filter(Boolean);

  const rawPlayStyles = Array.isArray(raw?.playStyles)
    ? raw.playStyles
    : Array.isArray(raw?.traits)
    ? raw.traits
    : [];
  const playStylesCount =
    rawPlayStyles.length > 0
      ? rawPlayStyles.length
      : typeof meta?.playStylesCount === 'number'
      ? meta.playStylesCount
      : undefined;

  const rawRelist =
    raw?.timesListed ??
    raw?.relistCount ??
    raw?._auction?.timesListed ??
    raw?.auction?.timesListed ??
    raw?.tradeState?.timesListed;
  const relistCount =
    typeof rawRelist === 'number' && Number.isFinite(rawRelist) && rawRelist > 0
      ? Math.round(rawRelist)
      : undefined;

  const rawBought = Number(raw?.lastSalePrice ?? raw?._lastSalePrice ?? 0);
  const boughtFor = Number.isFinite(rawBought) && rawBought > 0 ? Math.round(rawBought) : undefined;
  const rawOwners = Number(raw?.owners ?? 0);
  const owners = Number.isFinite(rawOwners) && rawOwners > 0 ? Math.round(rawOwners) : undefined;

  const sbsScore =
    typeof raw?.sbsScore === 'number'
      ? raw.sbsScore
      : typeof raw?.sbcScore === 'number'
      ? raw.sbcScore
      : typeof raw?.streamlinedScore === 'number'
      ? raw.streamlinedScore
      : undefined;

  return {
    id,
    definitionId,
    baseId,
    name,
    rating,
    ratingTier,
    quality,
    rarityId,
    rarityName,
    groups,
    isSpecial,
    holographic,
    preferredPosition,
    possiblePositions,
    teamId,
    normalizedClubId,
    leagueId,
    nationId,
    isIcon,
    isHero,
    isTradeable,
    isFirstOwner,
    isDuplicate,
    isStorage,
    isUnassigned,
    isTransferList: isTransferList || undefined,
    relistCount,
    boughtFor,
    owners,
    playStylePlusNames: playStylePlusNames.length > 0 ? playStylePlusNames : undefined,
    inSquad: inSquad || undefined,
    isAcademy,
    concept,
    loans,
    isTimeLimited,
    sourceTag,
    marketPrice: typeof raw?.marketPrice === 'number' ? raw.marketPrice : null,
    eaStreamlinedScore: sbsScore,
    stats: {
      pace: attrs[0] ?? rating,
      shooting: attrs[1] ?? rating,
      passing: attrs[2] ?? rating,
      dribbling: attrs[3] ?? rating,
      defending: attrs[4] ?? rating,
      physicality: attrs[5] ?? rating,
      skillMoves: Number(raw?.skillMoves ?? meta?.skillMoves ?? 3),
      weakFoot: Number(raw?.weakFoot ?? meta?.weakFoot ?? 3),
      playStylesPlusCount,
      playStylesCount,
    },
    rawRef: raw,
  };
}

function tryLocalizeKey(pw: any, key: string): string | undefined {
  if (!key) return undefined;
  try {
    const val = safeCall(pw?.services?.Localization, 'localize', key);
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (trimmed && !trimmed.startsWith('*') && trimmed !== key) {
        return trimmed;
      }
    }
  } catch {
    // ignore
  }
  return undefined;
}

/**
 * Extracts normalized SBC reward metadata (player items, packs, picks, coins) from EA's
 * `UTSBCSet.awards` or `UTSBCChallenge.awards` array.
 */
export function extractEAAwards(
  rawAwards: any,
  pw: any = getPageWindow(),
  defaultGroupReward = false
): SBCRewardMeta[] {
  const list: any[] = Array.isArray(rawAwards)
    ? rawAwards
    : Array.isArray(rawAwards?.awards)
    ? rawAwards.awards
    : [];
  if (list.length === 0) return [];

  const out: SBCRewardMeta[] = [];
  for (const aw of list) {
    if (!aw || typeof aw !== 'object') continue;
    const isGroupReward = Boolean(aw.isGroupReward ?? defaultGroupReward);
    const rawItem = safeCall(aw, 'getItem') ?? aw.item ?? aw._item;
    const isUntradeable = Boolean(
      aw.isUntradable === true ||
        aw.isUntradeable === true ||
        aw.untradable === true ||
        aw.untradeable === true ||
        rawItem?.untradeable === true ||
        safeCall(rawItem, 'isUntradeable') === true
    );
    const isTradeable =
      aw.isTradeable === true || aw.tradable === true ? true : !isUntradeable;

    if (
      rawItem &&
      Number(rawItem.definitionId ?? rawItem.resourceId ?? rawItem.id ?? 0) > 0 &&
      (typeof rawItem.isPlayer !== 'function' || safeCall(rawItem, 'isPlayer') !== false)
    ) {
      const rewardPlayer = normalizeEAItem(rawItem);
      out.push({
        kind: 'player',
        label: `${rewardPlayer.name} (${rewardPlayer.rating})`,
        isTradeable,
        isGroupReward,
        rewardPlayer,
        minRating: rewardPlayer.rating,
        playerCount: 1,
      });
      continue;
    }

    const typeStr = String(aw.type ?? aw.awardType ?? '').toLowerCase();
    const numericVal = Number(aw.value ?? aw.packId ?? aw.count ?? 0);
    if (typeStr.includes('coin') && Number.isFinite(numericVal) && numericVal > 0) {
      out.push({
        kind: 'coins',
        label: `${numericVal} Coins`,
        isTradeable: true,
        isGroupReward,
        estimatedValue: numericVal,
      });
      continue;
    }

    let label =
      (typeof aw.packName === 'string' && aw.packName.trim()) ||
      (typeof aw.name === 'string' && aw.name.trim()) ||
      (typeof aw.title === 'string' && aw.title.trim()) ||
      (typeof aw.description === 'string' && aw.description.trim()) ||
      (typeof aw._packName === 'string' && aw._packName.trim()) ||
      (typeof aw.pack?.packName === 'string' && aw.pack.packName.trim()) ||
      (typeof aw.pack?.name === 'string' && aw.pack.name.trim()) ||
      '';

    if (!label && Number.isFinite(numericVal) && numericVal > 0) {
      label =
        tryLocalizeKey(pw, `pack.name.${numericVal}`) ||
        tryLocalizeKey(pw, `store.pack.${numericVal}.name`) ||
        tryLocalizeKey(pw, `pack.${numericVal}`) ||
        '';
    }

    const kind: SBCRewardMeta['kind'] =
      /pick|選/i.test(label) || typeStr.includes('pick')
        ? 'pick'
        : typeStr.includes('pack') || aw.pack || aw.packName || label
        ? 'pack'
        : 'unknown';

    out.push({
      kind,
      label: label || '獎勵包',
      isTradeable,
      isGroupReward,
    });
  }
  return out;
}

/**
 * Normalizes an EA `UTSBCSet` object (from SBC Hub tile views or `initWithSBCSet`) into a
 * lightweight `SBCSetSummary` for Hub badges and challenge enrichment.
 */
export function normalizeEASBCSet(rawSet: any, pw: any = getPageWindow()): SBCSetSummary {
  const rawChallenges = safeCall(rawSet, 'getChallenges') ?? rawSet?.challenges;
  const challengeList = Array.isArray(rawChallenges) ? rawChallenges : [];
  const challengesCount = Math.max(
    1,
    Number(rawSet?.challengesCount ?? (challengeList.length || 1))
  );
  const challengesCompletedCount = Math.max(
    0,
    Number(rawSet?.challengesCompletedCount ?? 0)
  );
  const repeatabilityMode = rawSet?.repeatabilityMode;
  const repeatable = Boolean(
    rawSet?.repeatable ||
      (typeof repeatabilityMode === 'string' &&
        repeatabilityMode.toUpperCase() !== 'NON_REPEATABLE' &&
        repeatabilityMode.toUpperCase() !== 'NONE') ||
      (typeof repeatabilityMode === 'number' && repeatabilityMode > 0)
  );
  const timesCompleted = Math.max(0, Number(rawSet?.timesCompleted ?? 0));
  const endTimeNum = Number(rawSet?.endTime ?? 0);
  const endTime = Number.isFinite(endTimeNum) && endTimeNum > 0 ? endTimeNum : undefined;
  const isCompleted = Boolean(
    safeCall(rawSet, 'isCompleted') ??
      rawSet?.completed ??
      (challengesCompletedCount >= challengesCount && !repeatable)
  );

  let requiresTotw = false;
  for (const ch of challengeList) {
    const reqs = ch?.eligibilityRequirements;
    if (!Array.isArray(reqs)) continue;
    for (const el of reqs) {
      const parsed = parseEAEligibilityRequirement(el, pw?.SBCEligibilityKey, pw?.SBCEligibilityScope);
      if (!parsed) continue;
      if (
        (parsed.requirementKey === 'PLAYER_RARITY' &&
          parsed.eligibilityValues.some((v) => Number(v) === 3)) ||
        parsed.terms?.some(
          (t) =>
            t.requirementKey === 'PLAYER_RARITY' &&
            t.eligibilityValues.some((v) => Number(v) === 3)
        ) ||
        (parsed.label && /\b(totw|team of the week|in-?form)\b|週黑|每週最佳/i.test(parsed.label))
      ) {
        requiresTotw = true;
        break;
      }
    }
    if (requiresTotw) break;
  }

  const awards = extractEAAwards(safeCall(rawSet, 'getAwards') ?? rawSet?.awards, pw, true);
  const estCostNum = Number(rawSet?.estimatedTotalCost);
  const rawImageId = rawSet?.setImageId ?? rawSet?.imageId;
  const imageId =
    typeof rawImageId === 'string' && rawImageId.trim() ? rawImageId.trim() : undefined;

  return {
    id: String(rawSet?.id ?? rawSet?.setId ?? ''),
    name: String(rawSet?.name ?? rawSet?.title ?? '').trim() || 'SBC',
    imageId,
    description:
      typeof rawSet?.description === 'string' && rawSet.description.trim()
        ? rawSet.description.trim()
        : undefined,
    challengesCount,
    challengesCompletedCount,
    repeatable,
    timesCompleted,
    endTime,
    isCompleted,
    requiresTotw: requiresTotw || undefined,
    awards,
    estimatedTotalCost: Number.isFinite(estCostNum) && estCostNum > 0 ? estCostNum : undefined,
  };
}

function observeAsPromise<T = any>(observable: any, timeoutMs = 12_000): Promise<T> {
  if (!observable) return Promise.resolve({ success: false } as unknown as T);
  if (typeof observable.observe !== 'function' && typeof observable.then === 'function') {
    return new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        resolve({ success: false, status: 408 } as unknown as T);
      }, timeoutMs);
      observable.then(
        (res: any) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve((res ?? { success: true }) as T);
        },
        () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve({ success: false } as unknown as T);
        }
      );
    });
  }
  return new Promise((resolve) => {
    let settled = false;
    const token = {};
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        observable.unobserve?.(token);
      } catch {
        // ignore
      }
      resolve({ success: false, status: 408 } as unknown as T);
    }, timeoutMs);
    try {
      observable.observe(token, (_sender: any, response: any) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          observable.unobserve?.(token);
        } catch {
          // ignore
        }
        resolve(response as T);
      });
    } catch {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ success: false } as unknown as T);
      }
    }
  });
}

const SQUAD_CACHE_TTL_MS = 10 * 60 * 1000;

function isClubSquadUrl(urlRaw: unknown): { matched: boolean; squadId?: string; isList?: boolean } {
  const url = String(urlRaw || '');
  if (!url || /(?:^|\/)(?:sbs|sbc)(?:\/|\?|$)/i.test(url)) {
    return { matched: false };
  }
  if (/(?:^|\/)squad\/list(?:\?|$)/i.test(url)) {
    return { matched: true, isList: true };
  }
  if (/(?:^|\/)squad\/active(?:\?|$)/i.test(url)) {
    return { matched: true, squadId: 'active' };
  }
  const idMatch = url.match(/(?:^|\/)squad\/(\d+)(?:\?|$)/i);
  if (idMatch) {
    return { matched: true, squadId: idMatch[1] };
  }
  return { matched: false };
}

function isLikelySBCSquadObj(sq: any): boolean {
  if (!sq || typeof sq !== 'object') return false;
  if (sq.isSBC === true || sq._isSBC === true) return true;
  const typ = String(sq.type ?? sq.squadType ?? sq._type ?? '').toLowerCase();
  if (typ.includes('sbc') || typ.includes('sbs') || typ.includes('draft')) return true;
  const clsName = String(sq.className ?? sq.constructor?.name ?? '');
  if (/SBC|Draft/i.test(clsName)) return true;
  return false;
}

function extractPlayerIdsFromSquadObj(squad: any, outIds: Set<number>): number {
  if (!squad || typeof squad !== 'object' || isLikelySBCSquadObj(squad)) return 0;
  const before = outIds.size;
  const slotArrays: any[] = [];
  const pushArr = (v: any) => {
    if (Array.isArray(v) && v.length > 0) slotArrays.push(v);
  };
  pushArr(safeCall(squad, 'getAllPlayers'));
  pushArr(safeCall(squad, 'getPlayers'));
  pushArr(safeCall(squad, 'getFieldAndSubPlayers'));
  pushArr(safeCall(squad, 'getFieldPlayers'));
  pushArr(safeCall(squad, 'getSubs'));
  pushArr(safeCall(squad, 'getSubPlayers'));
  pushArr(safeCall(squad, 'getBench'));
  pushArr(safeCall(squad, 'getReserves'));
  pushArr(safeCall(squad, 'getReservePlayers'));
  pushArr(squad.players);
  pushArr(squad._players);
  pushArr(squad.subs);
  pushArr(squad._subs);
  pushArr(squad.bench);
  pushArr(squad._bench);
  pushArr(squad.reserves);
  pushArr(squad._reserves);
  pushArr(squad.slots);
  pushArr(squad._slots);

  for (const arr of slotArrays) {
    for (const slot of arr) {
      if (!slot || typeof slot !== 'object') continue;
      const item = safeCall(slot, 'getItem') ?? slot.item ?? slot._item ?? slot.itemData ?? slot;
      if (!item || typeof item !== 'object') continue;
      if (item.isBrick === true || item.concept === true || safeCall(item, 'isConcept') === true) {
        continue;
      }
      if (
        item.itemType === 'manager' ||
        item.type === 'manager' ||
        safeCall(item, 'isManager') === true ||
        (typeof item.isPlayer === 'function' && safeCall(item, 'isPlayer') === false)
      ) {
        continue;
      }
      const id = Number(
        item.id ?? item._id ?? safeCall(item, 'getId') ?? slot.itemId ?? slot._itemId ?? 0
      );
      if (Number.isFinite(id) && id > 0) {
        outIds.add(id);
      }
    }
  }
  return outIds.size - before;
}

function getCapturedSquadStore(pw: any): {
  bySquadId: Map<string, Set<number>>;
  knownIds: Set<number>;
} {
  if (!(pw.__FC27E_CAPTURED_SQUADS__ instanceof Map)) {
    pw.__FC27E_CAPTURED_SQUADS__ = new Map<string, Set<number>>();
  }
  if (!(pw.__FC27E_KNOWN_SQUAD_IDS__ instanceof Set)) {
    pw.__FC27E_KNOWN_SQUAD_IDS__ = new Set<number>();
  }
  return {
    bySquadId: pw.__FC27E_CAPTURED_SQUADS__ as Map<string, Set<number>>,
    knownIds: pw.__FC27E_KNOWN_SQUAD_IDS__ as Set<number>,
  };
}

function captureSquadsFromPayload(
  pw: any,
  rawPayload: any,
  opts?: { explicitSquadId?: string; pruneMissing?: boolean; markDirty?: boolean }
): number {
  let payload = rawPayload;
  if (typeof payload === 'string') {
    const trimmed = payload.trim();
    if (!trimmed || (trimmed[0] !== '{' && trimmed[0] !== '[')) return 0;
    try {
      payload = JSON.parse(trimmed);
    } catch {
      return 0;
    }
  }
  if (!payload || typeof payload !== 'object') return 0;

  const store = getCapturedSquadStore(pw);
  const squadEntries: any[] = [];
  if (Array.isArray(payload)) {
    squadEntries.push(...payload);
  } else if (Array.isArray(payload.squad)) {
    squadEntries.push(...payload.squad);
  } else if (Array.isArray(payload.squads)) {
    squadEntries.push(...payload.squads);
  } else if (payload.squad && typeof payload.squad === 'object') {
    squadEntries.push(payload.squad);
  } else if (
    Array.isArray(payload.players) ||
    Array.isArray(payload._players) ||
    typeof payload.getPlayers === 'function' ||
    typeof payload.getAllPlayers === 'function' ||
    (Number(payload.id) > 0 && typeof payload.squadName === 'string')
  ) {
    squadEntries.push(payload);
  }

  let totalIdsCaptured = 0;
  const seenKeys = new Set<string>();
  for (const sq of squadEntries) {
    if (!sq || typeof sq !== 'object' || isLikelySBCSquadObj(sq)) continue;
    const rawId = Number(sq.id ?? sq.squadId ?? opts?.explicitSquadId ?? 0);
    const key =
      Number.isFinite(rawId) && rawId > 0
        ? String(rawId)
        : opts?.explicitSquadId || (typeof sq.squadName === 'string' && sq.squadName ? `name:${sq.squadName}` : '');
    if (!key) continue;
    if (Number.isFinite(rawId) && rawId > 0) {
      store.knownIds.add(rawId);
    }
    seenKeys.add(key);

    const extracted = new Set<number>();
    extractPlayerIdsFromSquadObj(sq, extracted);
    const hasPlayerArrays =
      Array.isArray(sq.players) ||
      Array.isArray(sq._players) ||
      Array.isArray(sq.subs) ||
      Array.isArray(sq.reserves) ||
      typeof sq.getAllPlayers === 'function' ||
      typeof sq.getPlayers === 'function';
    if (extracted.size > 0 || (hasPlayerArrays && opts?.markDirty)) {
      store.bySquadId.set(key, extracted);
      totalIdsCaptured += extracted.size;
    }
  }

  if (opts?.pruneMissing && seenKeys.size > 0) {
    for (const existingKey of Array.from(store.bySquadId.keys())) {
      if (existingKey !== 'active' && !seenKeys.has(existingKey)) {
        store.bySquadId.delete(existingKey);
      }
    }
  }
  if (opts?.markDirty) {
    pw.__FC27E_SQUADS_DIRTY_AT__ = Date.now();
  }
  return totalIdsCaptured;
}

function isSquadLikeEntity(obj: any): boolean {
  if (!obj || typeof obj !== 'object' || isLikelySBCSquadObj(obj)) return false;
  return (
    typeof obj.getAllPlayers === 'function' ||
    typeof obj.getPlayers === 'function' ||
    typeof obj.getFieldPlayers === 'function' ||
    Array.isArray(obj.players) ||
    Array.isArray(obj._players) ||
    (Number(obj.id ?? obj.squadId ?? 0) > 0 &&
      (typeof obj.squadName === 'string' || typeof obj.formation === 'string'))
  );
}

function collectSquadEntitiesFromContainer(
  container: any,
  outSquads: Set<any>,
  visited: Set<any>,
  depth = 0
): void {
  if (!container || typeof container !== 'object' || depth > 3 || visited.has(container)) return;
  visited.add(container);

  if (isSquadLikeEntity(container)) {
    outSquads.add(container);
    return;
  }

  if (Array.isArray(container)) {
    for (const item of container) {
      collectSquadEntitiesFromContainer(item, outSquads, visited, depth + 1);
    }
    return;
  }

  if (container instanceof Map || container instanceof Set) {
    container.forEach((v: any) => {
      collectSquadEntitiesFromContainer(v, outSquads, visited, depth + 1);
    });
    return;
  }

  if (typeof container.values === 'function') {
    try {
      const vals = container.values();
      if (Array.isArray(vals)) {
        for (const v of vals) collectSquadEntitiesFromContainer(v, outSquads, visited, depth + 1);
      } else if (vals && typeof vals[Symbol.iterator] === 'function') {
        for (const v of vals) collectSquadEntitiesFromContainer(v, outSquads, visited, depth + 1);
      }
    } catch {
      // ignore
    }
  } else if (typeof container.forEach === 'function') {
    try {
      container.forEach((v: any) => {
        collectSquadEntitiesFromContainer(v, outSquads, visited, depth + 1);
      });
    } catch {
      // ignore
    }
  }

  for (const prop of ['_collection', '_map', 'items', 'squads', '_squads']) {
    const child = container[prop];
    if (child && typeof child === 'object') {
      collectSquadEntitiesFromContainer(child, outSquads, visited, depth + 1);
    }
  }

  // Plain object dictionary (e.g. { [squadId]: UTSquadEntity } or { [personaId]: Map })
  if (Object.getPrototypeOf(container) === Object.prototype) {
    const vals = Object.values(container);
    if (vals.length <= 64) {
      for (const v of vals) {
        if (v && typeof v === 'object') {
          collectSquadEntitiesFromContainer(v, outSquads, visited, depth + 1);
        }
      }
    }
  }
}

function collectSquadPlayerIdsFromMemory(pw: any): {
  ids: Set<number>;
  knownSquadIds: Set<number>;
  unloadedSquadIds: number[];
  activeSquadId: number | null;
  loadedSquadCount: number;
} {
  const ids = new Set<number>();
  const squads = new Set<any>();
  const visited = new Set<any>();
  const store = getCapturedSquadStore(pw);
  const knownSquadIds = new Set<number>(store.knownIds);

  const persona = safeCall(safeCall(pw.services?.User, 'getUser'), 'getSelectedPersona');
  const personaId = Number(persona?.id ?? persona?._id ?? 0);
  const svcSquad = pw.services?.Squad;
  const repoSquad = pw.repositories?.Squad;

  let activeSquadId: number | null = null;
  const rawActiveRef =
    svcSquad?.activeSquad ??
    svcSquad?._activeSquad ??
    safeCall(svcSquad, 'getActiveSquad') ??
    safeCall(repoSquad, 'getActiveSquad');
  if (typeof rawActiveRef === 'number' && rawActiveRef > 0) {
    activeSquadId = rawActiveRef;
  } else if (typeof rawActiveRef === 'string' && /^\d+$/.test(rawActiveRef)) {
    activeSquadId = Number(rawActiveRef);
  } else if (rawActiveRef && typeof rawActiveRef === 'object') {
    const aid = Number(rawActiveRef.id ?? rawActiveRef.squadId ?? 0);
    if (aid > 0) activeSquadId = aid;
  }
  if (activeSquadId) knownSquadIds.add(activeSquadId);

  const roots = [
    safeCall(repoSquad, 'getSquads'),
    safeCall(repoSquad, 'getAll'),
    safeCall(repoSquad, 'getActiveSquad'),
    persona ? safeCall(repoSquad?.squads, 'get', persona) : null,
    personaId > 0 ? safeCall(repoSquad?.squads, 'get', personaId) : null,
    personaId > 0 ? safeCall(repoSquad?.squads, 'get', String(personaId)) : null,
    persona ? safeCall(repoSquad, 'get', persona) : null,
    personaId > 0 ? safeCall(repoSquad, 'get', personaId) : null,
    repoSquad?.squads,
    repoSquad?._squads,
    repoSquad?.activeSquad,
    repoSquad?._activeSquad,
    safeCall(svcSquad, 'getSquads'),
    safeCall(svcSquad, 'getActiveSquad'),
    svcSquad?.activeSquad,
    svcSquad?._activeSquad,
    svcSquad?.squads,
    svcSquad?._squads,
    safeCall(persona, 'getActiveSquad'),
    persona?.activeSquad,
    persona?.squads,
  ];
  for (const r of roots) {
    if (r && typeof r === 'object') {
      collectSquadEntitiesFromContainer(r, squads, visited, 0);
    }
  }

  const loadedSquadIds = new Set<number>();
  let loadedSquadCount = 0;

  for (const sq of squads) {
    const sqId = Number(sq?.id ?? sq?.squadId ?? 0);
    if (Number.isFinite(sqId) && sqId > 0) {
      knownSquadIds.add(sqId);
    }
    const localIds = new Set<number>();
    extractPlayerIdsFromSquadObj(sq, localIds);
    if (localIds.size > 0) {
      loadedSquadCount += 1;
      if (sqId > 0) {
        loadedSquadIds.add(sqId);
        store.bySquadId.set(String(sqId), localIds);
      }
      localIds.forEach((id) => ids.add(id));
    }
  }

  // Merge passively captured XHR/Fetch/service squad snapshots
  store.bySquadId.forEach((set, key) => {
    const numId = Number(key);
    if (Number.isFinite(numId) && numId > 0) {
      knownSquadIds.add(numId);
    }
    if (set.size > 0) {
      if (Number.isFinite(numId) && numId > 0) {
        if (!loadedSquadIds.has(numId)) loadedSquadCount += 1;
        loadedSquadIds.add(numId);
      }
      set.forEach((id) => ids.add(id));
    }
  });

  const unloadedSquadIds: number[] = [];
  if (activeSquadId && !loadedSquadIds.has(activeSquadId)) {
    unloadedSquadIds.push(activeSquadId);
  }
  knownSquadIds.forEach((sqId) => {
    if (sqId > 0 && !loadedSquadIds.has(sqId) && sqId !== activeSquadId) {
      unloadedSquadIds.push(sqId);
    }
  });

  return { ids, knownSquadIds, unloadedSquadIds, activeSquadId, loadedSquadCount };
}

export class RealEABridge implements CompanionBridge {
  public readonly isMock = false;
  private clubCache: { items: NormalizedPlayerItem[]; fetchedAt: number } | null = null;
  private storageCache: { items: NormalizedPlayerItem[]; fetchedAt: number } | null = null;
  private unassignedCache: { items: NormalizedPlayerItem[]; fetchedAt: number } | null = null;
  private transferCache: { items: NormalizedPlayerItem[]; fetchedAt: number } | null = null;
  private squadIdsCache: { ids: Set<number>; fetchedAt: number; complete: boolean } | null = null;
  private inFlightSquadIds: Promise<Set<number>> | null = null;
  private lastUnassignedNonPlayerRaws: any[] = [];
  private consumedItemIds = new Set<number>();
  private cacheGeneration = 0;
  private clubGen = 0;
  private storageGen = 0;
  private unassignedGen = 0;
  private transferGen = 0;
  private inFlightInventory: {
    generation: number;
    promise: Promise<NormalizedPlayerItem[]>;
    listeners: Set<(progress: InventoryProgress) => void>;
  } | null = null;

  public hasWarmInventoryCache(): boolean {
    const now = Date.now();
    return Boolean(
      this.clubCache &&
        this.clubCache.items.length > 0 &&
        now - this.clubCache.fetchedAt < CLUB_CACHE_TTL_MS &&
        this.storageCache &&
        now - this.storageCache.fetchedAt < STORAGE_CACHE_TTL_MS
    );
  }

  public hasAllInventoryScopesWarm(): boolean {
    const now = Date.now();
    return Boolean(
      this.clubCache &&
        this.clubCache.items.length > 0 &&
        now - this.clubCache.fetchedAt < CLUB_CACHE_TTL_MS &&
        this.storageCache &&
        now - this.storageCache.fetchedAt < STORAGE_CACHE_TTL_MS &&
        this.unassignedCache &&
        now - this.unassignedCache.fetchedAt < UNASSIGNED_CACHE_TTL_MS &&
        this.transferCache &&
        now - this.transferCache.fetchedAt < TRANSFER_CACHE_TTL_MS
    );
  }

  /**
   * Returns a merged inventory snapshot purely from warm in-memory caches (0 network calls).
   * Available whenever Club & Storage caches are warm, even if Unassigned or Transfer was invalidated.
   */
  public getCachedInventorySnapshot(): NormalizedPlayerItem[] | null {
    if (!this.hasWarmInventoryCache() || !this.clubCache || !this.storageCache) {
      return null;
    }
    const now = Date.now();
    const unassignedItems =
      this.unassignedCache && now - this.unassignedCache.fetchedAt < UNASSIGNED_CACHE_TTL_MS
        ? this.unassignedCache.items
        : [];
    const transferItems =
      this.transferCache && now - this.transferCache.fetchedAt < TRANSFER_CACHE_TTL_MS
        ? this.transferCache.items
        : [];
    return mergeInventoryWithTransferList(
      this.storageCache.items,
      unassignedItems,
      this.clubCache.items,
      transferItems,
      this.consumedItemIds
    );
  }

  public getCachedScopeCounts(): CachedScopeCounts {
    const now = Date.now();
    const liveCount = (cache: { items: NormalizedPlayerItem[]; fetchedAt: number } | null, ttl: number) => {
      if (!cache || now - cache.fetchedAt >= ttl) return null;
      return cache.items.filter((p) => !this.consumedItemIds.has(p.id));
    };
    const club = liveCount(this.clubCache, CLUB_CACHE_TTL_MS);
    const storage = liveCount(this.storageCache, STORAGE_CACHE_TTL_MS);
    const unassigned = liveCount(this.unassignedCache, UNASSIGNED_CACHE_TTL_MS);
    const transfer = liveCount(this.transferCache, TRANSFER_CACHE_TTL_MS);
    return {
      club: club ? club.length : null,
      storage: storage ? storage.length : null,
      storageMax: 100,
      unassigned: unassigned ? unassigned.length : null,
      unassignedDuplicates: unassigned ? unassigned.filter((i) => i.isDuplicate).length : null,
      transferIdle: transfer ? transfer.length : null,
      clubAgeMs: club && this.clubCache ? Math.max(0, now - this.clubCache.fetchedAt) : null,
    };
  }

  public invalidateCache(scopes?: InventoryCacheScope[]): void {
    const target = scopes && scopes.length > 0 ? new Set(scopes) : null;
    const all = !target;
    this.cacheGeneration += 1;
    if (all || target?.has('club')) {
      this.clubGen += 1;
      this.clubCache = null;
      this.squadIdsCache = null;
      this.inFlightSquadIds = null;
    }
    if (all || target?.has('storage')) {
      this.storageGen += 1;
      this.storageCache = null;
    }
    if (all || target?.has('unassigned')) {
      this.unassignedGen += 1;
      this.unassignedCache = null;
    }
    if (all || target?.has('transfer')) {
      this.transferGen += 1;
      this.transferCache = null;
    }
    this.inFlightInventory = null;
  }

  public removeItemsFromCache(ids: number[], permanent = true): void {
    if (!ids || ids.length === 0) return;
    const idSet = new Set(ids.filter((n) => Number.isFinite(n) && n > 0));
    if (idSet.size === 0) return;
    // EA item IDs are unique per card instance; once submitted to an SBC or discarded,
    // that exact ID can never return (even a newly packed duplicate gets a new ID).
    // Tombstoning prevents eventually-consistent EA search responses from resurrecting old cards.
    if (permanent) {
      for (const id of idSet) {
        this.consumedItemIds.add(id);
      }
    }
    if (this.clubCache) {
      this.clubCache = {
        ...this.clubCache,
        items: this.clubCache.items.filter((p) => !idSet.has(p.id)),
      };
    }
    if (this.storageCache) {
      this.storageCache = {
        ...this.storageCache,
        items: this.storageCache.items.filter((p) => !idSet.has(p.id)),
      };
    }
    if (this.unassignedCache) {
      this.unassignedCache = {
        ...this.unassignedCache,
        items: this.unassignedCache.items.filter((p) => !idSet.has(p.id)),
      };
    }
    if (this.transferCache) {
      this.transferCache = {
        ...this.transferCache,
        items: this.transferCache.items.filter((p) => !idSet.has(p.id)),
      };
    }
  }

  /**
   * Incrementally patches local caches when cards move between Unassigned / Club / Storage / Transfer
   * so we never have to re-scan 20-45 pages of Club after organizing packs or moving duplicates.
   */
  public applyLocalMoveToCache(
    items: NormalizedPlayerItem[],
    destination: 'club' | 'storage' | 'transfer'
  ): void {
    const valid = items.filter((it) => it && Number.isFinite(it.id) && it.id > 0);
    if (valid.length === 0) return;
    const idSet = new Set(valid.map((it) => it.id));

    if (destination === 'club' || destination === 'storage' || destination === 'transfer') {
      for (const id of idSet) {
        this.consumedItemIds.delete(id);
      }
    }

    if (this.unassignedCache) {
      this.unassignedCache = {
        ...this.unassignedCache,
        items: this.unassignedCache.items.filter((p) => !idSet.has(p.id)),
        fetchedAt: Date.now(),
      };
    }
    if (this.clubCache) {
      if (destination === 'club') {
        // EA Club holds at most 1 non-loan copy per definitionId (covers swapDuplicateWithClub cleanly)
        const incomingNonLoanDefs = new Set(
          valid.filter((it) => it.loans < 0 && it.definitionId > 0).map((it) => it.definitionId)
        );
        const remaining = this.clubCache.items.filter(
          (p) => !idSet.has(p.id) && !(p.loans < 0 && incomingNonLoanDefs.has(p.definitionId))
        );
        const movedToClub = valid.map<NormalizedPlayerItem>((it) => ({
          ...it,
          isStorage: false,
          isUnassigned: false,
          isTransferList: false,
          isDuplicate: false,
          sourceTag:
            it.sourceTag === 'STO' || it.sourceTag === 'DUP' || it.sourceTag === 'TL'
              ? it.isTradeable
                ? 'TRD'
                : 'UT'
              : it.sourceTag,
        }));
        this.clubCache = {
          items: [...remaining, ...movedToClub],
          fetchedAt: Date.now(),
        };
      } else {
        const remaining = this.clubCache.items.filter((p) => !idSet.has(p.id));
        this.clubCache = { ...this.clubCache, items: remaining };
      }
    }
    if (this.storageCache) {
      const remaining = this.storageCache.items.filter((p) => !idSet.has(p.id));
      if (destination === 'storage') {
        const movedToStorage = valid.map<NormalizedPlayerItem>((it) => ({
          ...it,
          isStorage: true,
          isUnassigned: false,
          isTransferList: false,
          isTradeable: false,
          sourceTag: 'STO',
        }));
        this.storageCache = {
          items: [...remaining, ...movedToStorage],
          fetchedAt: Date.now(),
        };
      } else {
        this.storageCache = { ...this.storageCache, items: remaining };
      }
    }
    if (this.transferCache) {
      const remaining = this.transferCache.items.filter((p) => !idSet.has(p.id));
      if (destination === 'transfer') {
        const movedToTransfer = valid.map<NormalizedPlayerItem>((it) => ({
          ...it,
          isStorage: false,
          isUnassigned: false,
          isTransferList: true,
          isTradeable: true,
          sourceTag: 'TL',
        }));
        this.transferCache = {
          items: [...remaining, ...movedToTransfer],
          fetchedAt: Date.now(),
        };
      } else {
        this.transferCache = { ...this.transferCache, items: remaining };
      }
    }
  }

  public async getClubPlayers(
    forceRefresh = false,
    onProgress?: (progress: InventoryProgress) => void
  ): Promise<NormalizedPlayerItem[]> {
    if (
      !forceRefresh &&
      this.clubCache &&
      this.clubCache.items.length > 0 &&
      Date.now() - this.clubCache.fetchedAt < CLUB_CACHE_TTL_MS
    ) {
      const liveCached = this.clubCache.items.filter((p) => !this.consumedItemIds.has(p.id));
      onProgress?.({
        phase: 'club',
        fetchedCount: liveCached.length,
        fromCache: true,
        message: `使用球會快取（${liveCached.length} 張）`,
      });
      return liveCached;
    }

    const pw = getPageWindow();
    if (!pw.services?.Club?.search) return [];

    const startGen = this.clubGen;
    const hydrateClubStats = async (resetStats: boolean): Promise<void> => {
      try {
        if (resetStats) {
          pw.services.Club.clubDao?.resetStatsCache?.();
        }
        if (typeof pw.services.Club.getStats === 'function') {
          const obs = pw.services.Club.getStats();
          if (obs && (typeof obs.observe === 'function' || typeof obs.then === 'function')) {
            await observeAsPromise(obs, 3500);
          }
        }
      } catch {
        // ignore stats hydration failure and proceed to search
      }
    };

    const retryDelay = (attempt: number) =>
      pw.__FC27_FAST_RETRY__ ? 10 : attempt === 1 ? 450 : 900;

    let finalGathered: NormalizedPlayerItem[] = [];
    let finalPage0Succeeded = false;
    let finalAbortedByError = false;
    const maxAttempts = 3;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (attempt > 0) {
        onProgress?.({
          phase: 'club',
          page: 1,
          fetchedCount: 0,
          message: `球會首次讀取未就緒，正在自動重試 (${attempt}/${maxAttempts - 1})...`,
        });
        await sleep(retryDelay(attempt));
      }

      const preferDtoFallback = attempt === 1;
      const testCriteria = createPlayerSearchCriteria(pw, 0, false, preferDtoFallback);
      if (!testCriteria) continue;

      markEAItemPilesDirty(pw, ['CLUB']);
      await hydrateClubStats(forceRefresh || attempt > 0);

      const gathered: NormalizedPlayerItem[] = [];
      const seenIds = new Set<number>();
      let offset = 0;
      let page0Succeeded = false;
      let page0Status = 0;
      let abortedByError = false;
      const maxPages = 45;

      for (let page = 0; page < maxPages; page++) {
        onProgress?.({
          phase: 'club',
          page: page + 1,
          fetchedCount: gathered.length,
          message: `正在讀取球會卡池（第 ${page + 1} 頁，已讀取 ${gathered.length} 張）...`,
        });
        if (page > 0) await sleep(pw.__FC27_FAST_RETRY__ ? 0 : randomPagePause());
        const criteria =
          page === 0
            ? testCriteria
            : createPlayerSearchCriteria(pw, offset, false, preferDtoFallback);
        if (!criteria) {
          abortedByError = true;
          break;
        }
        const res = await observeAsPromise(pw.services.Club.search(criteria));
        const status = Number(res?.status ?? 0);
        if (page === 0) page0Status = status;

        if (STOP_STATUS_CODES.has(status)) {
          abortedByError = true;
          onProgress?.({
            phase: 'stopped',
            page: page + 1,
            fetchedCount: gathered.length,
            message: `⚠️ EA 返回狀態碼 ${res?.status}，已安全暫停讀取（已取得 ${gathered.length} 張）`,
          });
          break;
        }
        if (!res?.success || status === 400) {
          abortedByError = true;
          break;
        }
        if (page === 0) page0Succeeded = true;

        const items = res?.response?.items ?? [];
        let newRawCount = 0;
        for (const raw of items) {
          const rawId = Number(raw?.id ?? raw?._metaData?.id ?? 0);
          if (rawId > 0) {
            if (seenIds.has(rawId)) continue;
            seenIds.add(rawId);
          }
          newRawCount += 1;
          if (rawId > 0 && this.consumedItemIds.has(rawId)) continue;
          if (typeof raw?.isPlayer === 'function' && !raw.isPlayer()) continue;
          gathered.push(normalizeEAItem(raw));
        }
        if (
          res?.response?.retrievedAll ||
          res?.response?.endOfList ||
          items.length === 0 ||
          newRawCount === 0
        ) {
          break;
        }
        offset += items.length;
      }

      if (gathered.length > finalGathered.length || finalGathered.length === 0) {
        finalGathered = gathered;
        finalPage0Succeeded = page0Succeeded;
        finalAbortedByError = abortedByError;
      }

      // Complete, non-empty Club scan -> done!
      if (page0Succeeded && !abortedByError && gathered.length > 0) {
        break;
      }
      // Fatal auth / version errors -> do not retry
      if (page0Status === 401 || page0Status === 426) {
        break;
      }
    }

    // Strictly guard the 3-hour Club cache: NEVER poison it with failed, truncated, or 0-card cold reads!
    if (this.clubGen === startGen) {
      if (finalPage0Succeeded && !finalAbortedByError && finalGathered.length > 0) {
        this.clubCache = { items: finalGathered, fetchedAt: Date.now() };
      } else {
        this.clubCache = null;
      }
    }

    onProgress?.({
      phase: 'club',
      fetchedCount: finalGathered.length,
      message:
        finalGathered.length > 0
          ? `球會卡池讀取完成（${finalGathered.length} 張）`
          : '球會卡池讀取未完成（0 張，未寫入快取）',
    });
    return finalGathered.slice();
  }

  public async getStoragePlayers(
    forceRefresh = false,
    onProgress?: (progress: InventoryProgress) => void
  ): Promise<NormalizedPlayerItem[]> {
    if (
      !forceRefresh &&
      this.storageCache &&
      Date.now() - this.storageCache.fetchedAt < STORAGE_CACHE_TTL_MS
    ) {
      const liveCached = this.storageCache.items.filter((p) => !this.consumedItemIds.has(p.id));
      onProgress?.({
        phase: 'storage',
        fetchedCount: liveCached.length,
        fromCache: true,
        message: `使用 SBC 倉庫快取（${liveCached.length} 張）`,
      });
      return liveCached;
    }

    const pw = getPageWindow();
    if (!pw.services?.Item?.searchStorageItems) return [];

    const startGen = this.storageGen;
    let finalGathered: NormalizedPlayerItem[] = [];
    let finalPage0Succeeded = false;
    let finalAbortedByError = false;
    const maxAttempts = 2;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (attempt > 0) {
        await sleep(pw.__FC27_FAST_RETRY__ ? 10 : 350);
      }
      const preferVmFallback = attempt === 1;
      const testCriteria = createPlayerSearchCriteria(pw, 0, true, !preferVmFallback);
      if (!testCriteria) continue;

      markEAItemPilesDirty(pw, ['STORAGE']);
      const gathered: NormalizedPlayerItem[] = [];
      const seenIds = new Set<number>();
      let offset = 0;
      let page0Succeeded = false;
      let page0Status = 0;
      let abortedByError = false;

      for (let page = 0; page < 10; page++) {
        onProgress?.({
          phase: 'storage',
          page: page + 1,
          fetchedCount: gathered.length,
          message: `正在讀取 SBC 倉庫（第 ${page + 1} 頁，已讀取 ${gathered.length} 張）...`,
        });
        if (page > 0) await sleep(pw.__FC27_FAST_RETRY__ ? 0 : randomPagePause());
        const criteria =
          page === 0
            ? testCriteria
            : createPlayerSearchCriteria(pw, offset, true, !preferVmFallback);
        if (!criteria) {
          abortedByError = true;
          break;
        }
        const res = await observeAsPromise(pw.services.Item.searchStorageItems(criteria));
        const status = Number(res?.status ?? 0);
        if (page === 0) page0Status = status;

        if (STOP_STATUS_CODES.has(status)) {
          abortedByError = true;
          onProgress?.({
            phase: 'stopped',
            page: page + 1,
            fetchedCount: gathered.length,
            message: `⚠️ EA 返回狀態碼 ${res?.status}，已安全暫停讀取倉庫`,
          });
          break;
        }
        if (!res?.success || status === 400) {
          abortedByError = true;
          break;
        }
        if (page === 0) page0Succeeded = true;

        const items = res?.response?.items ?? [];
        let newRawCount = 0;
        for (const raw of items) {
          const rawId = Number(raw?.id ?? raw?._metaData?.id ?? 0);
          if (rawId > 0) {
            if (seenIds.has(rawId)) continue;
            seenIds.add(rawId);
          }
          newRawCount += 1;
          if (rawId > 0 && this.consumedItemIds.has(rawId)) continue;
          if (typeof raw?.isPlayer === 'function' && !raw.isPlayer()) continue;
          gathered.push(normalizeEAItem(raw, { isStorage: true }));
        }
        if (
          res?.response?.retrievedAll ||
          res?.response?.endOfList ||
          items.length === 0 ||
          newRawCount === 0
        ) {
          break;
        }
        offset += items.length;
      }

      finalGathered = gathered;
      finalPage0Succeeded = page0Succeeded;
      finalAbortedByError = abortedByError;

      if (page0Succeeded && !abortedByError) {
        break;
      }
      if (page0Status === 401 || page0Status === 426) {
        break;
      }
    }

    if (this.storageGen === startGen) {
      if (finalPage0Succeeded && !finalAbortedByError) {
        this.storageCache = { items: finalGathered, fetchedAt: Date.now() };
      } else {
        this.storageCache = null;
      }
    }
    onProgress?.({
      phase: 'storage',
      fetchedCount: finalGathered.length,
      message: `SBC 倉庫讀取完成（${finalGathered.length} 張）`,
    });
    return finalGathered.slice();
  }

  public async getUnassignedPlayers(
    onProgress?: (progress: InventoryProgress) => void,
    forceRefresh = false
  ): Promise<NormalizedPlayerItem[]> {
    if (
      !forceRefresh &&
      this.unassignedCache &&
      Date.now() - this.unassignedCache.fetchedAt < UNASSIGNED_CACHE_TTL_MS
    ) {
      const liveCached = this.unassignedCache.items.filter((p) => !this.consumedItemIds.has(p.id));
      onProgress?.({
        phase: 'unassigned',
        fetchedCount: liveCached.length,
        fromCache: true,
        message: `使用未分配快取（${liveCached.length} 張）`,
      });
      return liveCached;
    }

    const pw = getPageWindow();
    const startGen = this.unassignedGen;
    let items: any[] = [];
    let apiSucceeded = !pw.services?.Item?.requestUnassignedItems;
    if (pw.services?.Item?.requestUnassignedItems) {
      markEAItemPilesDirty(pw, ['PURCHASED', 'INBOX'], true);
      onProgress?.({
        phase: 'unassigned',
        fetchedCount: 0,
        message: '正在讀取未分配區...',
      });
      const res = await observeAsPromise(pw.services.Item.requestUnassignedItems());
      if (res?.success) apiSucceeded = true;
      const fetched = res?.response?.items ?? res?.data?.items;
      if (Array.isArray(fetched) && fetched.length > 0) {
        items = fetched;
      }
    }

    // Live fallback: if requestUnassignedItems returned empty/timed out while Pack Reveal or Unassigned
    // screen is mounted, read the live UTItemEntity instances directly from EA's viewmodel / listRows!
    if (items.length === 0) {
      items = collectLiveUnassignedRawItems(pw);
    }

    const nonPlayerRaws: any[] = [];
    const playerRaws: any[] = [];
    for (const r of items) {
      if (!r || typeof r !== 'object') continue;
      const isPlayer = typeof r.isPlayer === 'function' ? Boolean(safeCall(r, 'isPlayer')) : true;
      if (isPlayer) {
        playerRaws.push(r);
      } else {
        nonPlayerRaws.push(r);
      }
    }
    this.lastUnassignedNonPlayerRaws = nonPlayerRaws;

    const normalized = playerRaws
      .map((r: any) => normalizeEAItem(r, { isUnassigned: true }))
      .filter((item: NormalizedPlayerItem) => !this.consumedItemIds.has(item.id));
    if (this.unassignedGen === startGen && (apiSucceeded || normalized.length > 0)) {
      this.unassignedCache = { items: normalized, fetchedAt: Date.now() };
    }
    onProgress?.({
      phase: 'unassigned',
      fetchedCount: normalized.length,
      message: `未分配區讀取完成（${normalized.length} 張）`,
    });
    return normalized;
  }

  public async getTransferPlayers(
    forceRefresh = false,
    onProgress?: (progress: InventoryProgress) => void
  ): Promise<NormalizedPlayerItem[]> {
    if (
      !forceRefresh &&
      this.transferCache &&
      Date.now() - this.transferCache.fetchedAt < TRANSFER_CACHE_TTL_MS
    ) {
      const liveCached = this.transferCache.items.filter((p) => !this.consumedItemIds.has(p.id));
      onProgress?.({
        phase: 'transfer',
        fetchedCount: liveCached.length,
        fromCache: true,
        message: `使用轉會名單快取（閒置 ${liveCached.length} 張）`,
      });
      return liveCached;
    }

    const startGen = this.transferGen;
    const pw = getPageWindow();
    if (!pw.services?.Item?.requestTransferItems) {
      if (this.transferGen === startGen) {
        this.transferCache = { items: [], fetchedAt: Date.now() };
      }
      return [];
    }

    onProgress?.({
      phase: 'transfer',
      fetchedCount: 0,
      message: '正在讀取轉會名單（只納入未掛牌閒置球員）...',
    });

    try {
      const res = await observeAsPromise(pw.services.Item.requestTransferItems());
      const items = res?.response?.items ?? [];
      const idlePlayers: NormalizedPlayerItem[] = items
        .filter(
          (r: any) =>
            (typeof r?.isPlayer === 'function' ? r.isPlayer() : true) &&
            isIdleTransferListRawItem(r)
        )
        .map((r: any) => normalizeEAItem(r, { isTransferList: true }))
        .filter((item: NormalizedPlayerItem) => !this.consumedItemIds.has(item.id));
      if (this.transferGen === startGen && res?.success) {
        this.transferCache = { items: idlePlayers, fetchedAt: Date.now() };
      }
      onProgress?.({
        phase: 'transfer',
        fetchedCount: idlePlayers.length,
        message: `轉會名單讀取完成（閒置 ${idlePlayers.length} 張）`,
      });
      return idlePlayers;
    } catch {
      return [];
    }
  }

  public async getAllInventory(
    onProgress?: (progress: InventoryProgress) => void,
    forceRefresh = false
  ): Promise<NormalizedPlayerItem[]> {
    if (forceRefresh) {
      this.invalidateCache();
    }

    // 0ms zero-network fast path when all 4 local caches are warm & unexpired
    const now = Date.now();
    if (
      !forceRefresh &&
      this.clubCache &&
      this.clubCache.items.length > 0 &&
      now - this.clubCache.fetchedAt < CLUB_CACHE_TTL_MS &&
      this.storageCache &&
      now - this.storageCache.fetchedAt < STORAGE_CACHE_TTL_MS &&
      this.unassignedCache &&
      now - this.unassignedCache.fetchedAt < UNASSIGNED_CACHE_TTL_MS &&
      this.transferCache &&
      now - this.transferCache.fetchedAt < TRANSFER_CACHE_TTL_MS
    ) {
      const all = mergeInventoryWithTransferList(
        this.storageCache.items,
        this.unassignedCache.items,
        this.clubCache.items,
        this.transferCache.items,
        this.consumedItemIds
      );
      onProgress?.({
        phase: 'done',
        fetchedCount: all.length,
        fromCache: true,
        message: `使用本地快取（共 ${all.length} 張，免重讀）`,
      });
      return all;
    }

    const existing = this.inFlightInventory;
    if (existing && existing.generation === this.cacheGeneration) {
      if (onProgress) existing.listeners.add(onProgress);
      try {
        return (await existing.promise).filter((p) => !this.consumedItemIds.has(p.id));
      } finally {
        if (onProgress) existing.listeners.delete(onProgress);
      }
    }

    const gen = this.cacheGeneration;
    const listeners = new Set<(progress: InventoryProgress) => void>();
    if (onProgress) listeners.add(onProgress);

    const emit = (progress: InventoryProgress) => {
      for (const cb of Array.from(listeners)) {
        try {
          cb(progress);
        } catch {
          // ignore subscriber error
        }
      }
    };

    const run = (async () => {
      const pw = getPageWindow();
      const clubWasCold = forceRefresh || !this.clubCache || this.clubCache.items.length === 0;
      const hadColdPreScope =
        forceRefresh || !this.storageCache || !this.unassignedCache || !this.transferCache;
      const storage = await this.getStoragePlayers(forceRefresh, emit);
      const unassigned = await this.getUnassignedPlayers(emit, forceRefresh);
      const transfer = await this.getTransferPlayers(forceRefresh, emit);
      if (clubWasCold && hadColdPreScope && !pw.__FC27_FAST_RETRY__) {
        await sleep(120);
      }
      const club = await this.getClubPlayers(forceRefresh, emit);
      const all = mergeInventoryWithTransferList(
        storage,
        unassigned,
        club,
        transfer,
        this.consumedItemIds
      );
      emit({
        phase: 'done',
        fetchedCount: all.length,
        message: `卡池讀取完成：共 ${all.length} 張（球會 ${club.length} · 倉庫 ${storage.length} · 轉會名單閒置 ${transfer.length} · 未分配 ${unassigned.length}）`,
      });
      return all;
    })();

    const entry = { generation: gen, promise: run, listeners };
    this.inFlightInventory = entry;
    try {
      return (await run).slice();
    } finally {
      if (this.inFlightInventory === entry) {
        this.inFlightInventory = null;
      }
    }
  }

  public async getActiveSquadPlayerIds(): Promise<Set<number>> {
    const pw = getPageWindow();
    const now = Date.now();
    const dirtyAt = Number(pw.__FC27E_SQUADS_DIRTY_AT__ || 0);

    const mergeClubInSquadFlags = (target: Set<number>) => {
      if (this.clubCache?.items) {
        for (const it of this.clubCache.items) {
          if (it.inSquad && !it.isStorage && !it.isUnassigned && !this.consumedItemIds.has(it.id)) {
            target.add(it.id);
          }
        }
      }
    };

    // 0-network warm fast path when squads were already fetched & not dirtied by user edits
    if (
      this.squadIdsCache &&
      this.squadIdsCache.complete &&
      now - this.squadIdsCache.fetchedAt < SQUAD_CACHE_TTL_MS &&
      dirtyAt <= this.squadIdsCache.fetchedAt
    ) {
      const snap = collectSquadPlayerIdsFromMemory(pw);
      const merged = new Set<number>(this.squadIdsCache.ids);
      snap.ids.forEach((id) => merged.add(id));
      mergeClubInSquadFlags(merged);
      if (snap.unloadedSquadIds.length === 0) {
        return merged;
      }
    }

    if (this.inFlightSquadIds) {
      return new Set(await this.inFlightSquadIds);
    }

    const fetchPromise = (async (): Promise<Set<number>> => {
      try {
        let snap = collectSquadPlayerIdsFromMemory(pw);
        const svcSquad = pw.services?.Squad;

        // Cold-start or squad-list refresh: call requestSquads() once to discover ALL user squads
        const needSquadList =
          typeof svcSquad?.requestSquads === 'function' &&
          (snap.knownSquadIds.size === 0 ||
            !this.squadIdsCache ||
            dirtyAt > this.squadIdsCache.fetchedAt);
        if (needSquadList) {
          try {
            const listRes = await observeAsPromise(svcSquad.requestSquads(), 8000);
            const rawList = listRes?.response ?? listRes?.data ?? listRes;
            captureSquadsFromPayload(pw, rawList, { pruneMissing: true });
            snap = collectSquadPlayerIdsFromMemory(pw);
          } catch {
            // ignore
          }
        }

        // Fetch individual unloaded squads (active squad first, capped at 6 to stay rate-limit safe)
        if (snap.unloadedSquadIds.length > 0 && typeof svcSquad?.requestSquad === 'function') {
          const toFetch = snap.unloadedSquadIds.slice(0, 6);
          for (let i = 0; i < toFetch.length; i++) {
            const sqId = toFetch[i];
            if (i > 0) {
              await new Promise((r) => setTimeout(r, 100));
            }
            try {
              const sqRes = await observeAsPromise(svcSquad.requestSquad(sqId), 6000);
              const rawSq = sqRes?.response ?? sqRes?.data ?? sqRes;
              captureSquadsFromPayload(pw, rawSq, { explicitSquadId: String(sqId) });
            } catch {
              // ignore individual squad fetch failure
            }
          }
          snap = collectSquadPlayerIdsFromMemory(pw);
        }

        // Fallback for EA builds exposing requestActiveSquad()
        if (snap.ids.size === 0 && typeof svcSquad?.requestActiveSquad === 'function') {
          try {
            const actRes = await observeAsPromise(svcSquad.requestActiveSquad(), 6000);
            const rawAct = actRes?.response ?? actRes?.data ?? actRes;
            captureSquadsFromPayload(pw, rawAct, { explicitSquadId: 'active' });
            snap = collectSquadPlayerIdsFromMemory(pw);
          } catch {
            // ignore
          }
        }

        const result = new Set<number>(snap.ids);
        mergeClubInSquadFlags(result);

        // Only populate long warm cache if we actually saw squads or squad players (never poison cold boot!)
        if (result.size > 0 || snap.knownSquadIds.size > 0 || snap.loadedSquadCount > 0) {
          this.squadIdsCache = {
            ids: new Set(result),
            fetchedAt: Date.now(),
            complete: snap.unloadedSquadIds.length === 0 || result.size > 0,
          };
        }
        return result;
      } catch {
        const fallback = collectSquadPlayerIdsFromMemory(pw).ids;
        mergeClubInSquadFlags(fallback);
        return fallback;
      }
    })();

    this.inFlightSquadIds = fetchPromise;
    try {
      return new Set(await fetchPromise);
    } finally {
      if (this.inFlightSquadIds === fetchPromise) {
        this.inFlightSquadIds = null;
      }
    }
  }

  public async getStorageCapacity(): Promise<{ used: number; max: number }> {
    const storage = await this.getStoragePlayers();
    return { used: storage.length, max: 100 };
  }

  private resolveCurrentRawChallenge(): {
    challenge: any;
    workAreaCtrl?: any;
    sbcSet?: any;
  } | null {
    const pw = getPageWindow();
    try {
      const controllers = collectMountedControllers(pw, true);
      let foundSet: any = null;
      let bestWorkAreaCtrl: any = null;
      let bestWorkAreaScore = 0;
      let workAreaChallenge: any = null;
      let workAreaSet: any = null;
      let streamlinedChallenge: any = null;
      let streamlinedSet: any = null;
      let fallbackChallenge: any = null;
      let fallbackSet: any = null;

      for (const ctrl of controllers) {
        if (!ctrl || typeof ctrl !== 'object') continue;
        const ctrlSet = ctrl._sbcSet ?? ctrl.sbcSet ?? ctrl._set ?? ctrl.set;
        if (
          ctrlSet &&
          typeof ctrlSet === 'object' &&
          (ctrlSet.awards || ctrlSet.challengesCount || ctrlSet.name)
        ) {
          foundSet = ctrlSet;
        }

        const vm = getControllerViewModel(ctrl);
        const view = safeCall(ctrl, 'getView') ?? ctrl._view ?? ctrl.view;
        const ch =
          ctrl._challenge ??
          ctrl.challenge ??
          ctrl._sbcChallenge ??
          ctrl.sbcChallenge ??
          vm?.challenge ??
          vm?._challenge ??
          safeCall(vm, 'getChallenge') ??
          view?.challenge ??
          view?._challenge;

        const oneClickScore = scoreOneClickController(ctrl);
        if (oneClickScore > bestWorkAreaScore) {
          bestWorkAreaScore = oneClickScore;
          bestWorkAreaCtrl = ctrl;
          if (isLikelyChallengeObject(ch)) {
            workAreaChallenge = ch;
            workAreaSet = ctrlSet ?? foundSet;
          }
        } else if (oneClickScore > 0 && !workAreaChallenge && isLikelyChallengeObject(ch)) {
          workAreaChallenge = ch;
          workAreaSet = ctrlSet ?? foundSet;
        }

        if (isLikelyChallengeObject(ch)) {
          if (isLikelyStreamlinedChallengeObj(ch) && !streamlinedChallenge) {
            streamlinedChallenge = ch;
            streamlinedSet = ctrlSet ?? foundSet;
          }
          if (!fallbackChallenge) {
            fallbackChallenge = ch;
            fallbackSet = ctrlSet ?? foundSet;
          }
        }
      }

      // Also check latest mounted One-Click view captured by prototype hook if tree walk missed challenge
      const lastView = pw.__FC27E_LAST_ONE_CLICK_VIEW__;
      const lastViewRoot =
        lastView && (safeCall(lastView, 'getRootElement') ?? lastView.__root ?? lastView._root);
      const lastViewAlive = Boolean(lastView && (!lastViewRoot || lastViewRoot.isConnected !== false));
      if (lastViewAlive && !workAreaChallenge && !streamlinedChallenge) {
        const lastVm =
          safeCall(lastView, 'getViewModel') ?? lastView._viewModel ?? lastView.viewModel;
        const viewCh =
          lastView.challenge ??
          lastView._challenge ??
          lastVm?.challenge ??
          lastVm?._challenge ??
          safeCall(lastVm, 'getChallenge');
        if (isLikelyChallengeObject(viewCh)) {
          streamlinedChallenge = viewCh;
        }
      }

      const challenge = workAreaChallenge ?? streamlinedChallenge ?? fallbackChallenge;
      if (!challenge) return null;
      const winningSet =
        (challenge === workAreaChallenge ? workAreaSet : null) ??
        (challenge === streamlinedChallenge ? streamlinedSet : null) ??
        fallbackSet ??
        foundSet;
      return {
        challenge,
        workAreaCtrl: bestWorkAreaCtrl ?? undefined,
        sbcSet: winningSet ?? undefined,
      };
    } catch {
      // ignore
    }
    return null;
  }

  public async getCurrentChallenge(): Promise<SBCChallenge | null> {
    const pw = getPageWindow();
    const resolved = this.resolveCurrentRawChallenge();
    if (!resolved?.challenge) return null;
    const raw = resolved.challenge;

    const matchesSet = (candidateSet: any): boolean => {
      if (!candidateSet || typeof candidateSet !== 'object') return false;
      const rawSetId = raw.setId ?? raw.sbcSetId;
      if (rawSetId !== undefined && candidateSet.id !== undefined) {
        return String(rawSetId) === String(candidateSet.id);
      }
      const chList = safeCall(candidateSet, 'getChallenges') ?? candidateSet.challenges;
      if (Array.isArray(chList) && chList.length > 0 && raw.id !== undefined) {
        return chList.some((c: any) => String(c?.id ?? '') === String(raw.id));
      }
      return true;
    };

    const candidateSet =
      resolved.sbcSet ??
      raw.sbcSet ??
      raw.set ??
      (matchesSet(pw.__FC27E_CURRENT_SBC_SET__) ? pw.__FC27E_CURRENT_SBC_SET__ : null);
    const parentSet = candidateSet && matchesSet(candidateSet) ? candidateSet : null;
    const setSummary = parentSet ? normalizeEASBCSet(parentSet, pw) : null;
    const challengeAwards = extractEAAwards(safeCall(raw, 'getAwards') ?? raw.awards, pw, false);
    const mergedAwards =
      setSummary && setSummary.awards.length > 0 ? setSummary.awards : challengeAwards;

    const rawSetId = raw.setId ?? raw.sbcSetId;
    const resolvedSetId =
      setSummary?.id ||
      (rawSetId !== undefined && rawSetId !== null && String(rawSetId).trim()
        ? String(rawSetId).trim()
        : undefined);
    const rawSetImg = raw.setImageId ?? raw.imageId;
    const resolvedSetImageId =
      setSummary?.imageId ??
      (typeof rawSetImg === 'string' && rawSetImg.trim() ? rawSetImg.trim() : undefined);

    const sharedMeta = {
      setId: resolvedSetId,
      setImageId: resolvedSetImageId,
      setName:
        setSummary?.name ??
        (typeof raw.setName === 'string' && raw.setName.trim() ? raw.setName.trim() : undefined),
      description:
        (typeof raw.description === 'string' && raw.description.trim()
          ? raw.description.trim()
          : undefined) ?? setSummary?.description,
      awards: mergedAwards.length > 0 ? mergedAwards : undefined,
      repeatable:
        setSummary?.repeatable ??
        (typeof raw.repeatable === 'boolean' ? raw.repeatable : undefined),
      timesCompleted:
        setSummary?.timesCompleted ??
        (typeof raw.timesCompleted === 'number' ? raw.timesCompleted : undefined),
      challengesCount: setSummary?.challengesCount,
      endTime:
        (typeof raw.endTime === 'number' && raw.endTime > 0 ? raw.endTime : undefined) ??
        setSummary?.endTime,
    };

    // Detect FC 27 Streamlined / One-Click Score-Target SBC
    const vm = getControllerViewModel(resolved.workAreaCtrl);
    const targetScoreNum = Number(
      raw.scoreRequirement ??
        raw.targetScore ??
        raw.requiredScore ??
        raw.scoreTarget ??
        safeCall(vm, 'getTargetScore') ??
        vm?.targetScore ??
        vm?.scoreRequirement
    );
    if (
      raw.isStreamlined ||
      raw.isOneClick ||
      String(raw.challengeType ?? '').toUpperCase() === 'STREAMLINED' ||
      resolved.workAreaCtrl ||
      (Number.isFinite(targetScoreNum) && targetScoreNum > 0)
    ) {
      const limit = Number(
        safeCall(vm, 'getSelectionLimit') ??
          safeCall(resolved.workAreaCtrl, 'getSelectionLimit') ??
          vm?.selectionLimit ??
          raw.maxSubmitBatch ??
          15
      );
      const currentScoreRaw = Number(
        raw.submittedScore ??
          raw.currentScore ??
          raw.progressScore ??
          safeCall(vm, 'getCurrentScore') ??
          safeCall(vm, 'getSubmittedScore') ??
          vm?.currentScore ??
          vm?.submittedScore ??
          0
      );
      const streamlined: StreamlinedSBCChallenge = {
        kind: 'streamlined',
        id: String(raw.id ?? raw.challengeId ?? 'streamlined-current'),
        name: String(raw.name ?? 'Streamlined SBC'),
        ...sharedMeta,
        targetScore: Number.isFinite(targetScoreNum) && targetScoreNum > 0 ? targetScoreNum : 1000,
        currentScore: Number.isFinite(currentScoreRaw) && currentScoreRaw >= 0 ? currentScoreRaw : 0,
        minRating: typeof raw.minRating === 'number' ? raw.minRating : undefined,
        maxRating: typeof raw.maxRating === 'number' ? raw.maxRating : undefined,
        maxSubmitBatch: Number.isFinite(limit) && limit > 0 ? limit : 15,
        rawChallenge: { raw, workAreaCtrl: resolved.workAreaCtrl },
      };
      return streamlined;
    }

    const rawPlayers: any[] =
      (Array.isArray(safeCall(raw.squad, 'getPlayers'))
        ? safeCall(raw.squad, 'getPlayers').slice(0, 11)
        : Array.isArray(raw.squad?._players)
        ? raw.squad._players.slice(0, 11)
        : []);

    const brickSet = new Set<number>(
      Array.isArray(raw.squad?.simpleBrickIndices)
        ? raw.squad.simpleBrickIndices.map(Number).filter((n: number) => Number.isFinite(n) && n >= 0 && n < 11)
        : []
    );
    rawPlayers.forEach((slot: any, idx: number) => {
      if (
        safeCall(slot, 'isBrick') === true ||
        slot?.isBrick === true ||
        (slot?.requirement &&
          pw.SBCPlayerRequirementType?.DEFAULT !== undefined &&
          slot.requirement.playerType !== undefined &&
          slot.requirement.playerType !== pw.SBCPlayerRequirementType.DEFAULT)
      ) {
        brickSet.add(idx);
      }
    });
    const brickIndices = Array.from(brickSet).sort((a, b) => a - b);

    const generalPositions: unknown[] = Array.isArray(raw.squad?._formation?.generalPositions)
      ? raw.squad._formation.generalPositions
      : [];
    const formation = generalPositions.map((pos, idx) =>
      brickSet.has(idx) ? 'BRICK' : normalizePositionCode(pos)
    );
    while (formation.length < 11) formation.push('CM');

    const existingPlayers = rawPlayers.map((slot) => {
      const it =
        safeCall(slot, 'getItem') ??
        slot?._item ??
        slot?.item ??
        (slot && Number(slot.id ?? 0) > 0 && Number(slot.definitionId ?? slot.resourceId ?? 0) > 0
          ? slot
          : null);
      return it && Number(it.id ?? 0) > 0 ? normalizeEAItem(it) : null;
    });
    while (existingPlayers.length < 11) existingPlayers.push(null);

    const normalizeClub = (clubId: number) => {
      const linked = safeCall(pw.repositories?.TeamConfig, 'getLinkedTeam', clubId);
      return typeof linked === 'number' && Number.isFinite(linked) && linked > 0 ? linked : clubId;
    };

    const constraints: SBCRequirement[] = [];
    for (const el of raw.eligibilityRequirements ?? []) {
      const parsed = parseEAEligibilityRequirement(
        el,
        pw.SBCEligibilityKey,
        pw.SBCEligibilityScope,
        normalizeClub
      );
      if (parsed) constraints.push(parsed);
    }

    const opRaw = String(raw.eligibilityOperation ?? 'AND').toUpperCase();
    const eligibilityOperation: 'AND' | 'OR' = opRaw === 'OR' || opRaw === '1' ? 'OR' : 'AND';

    const trad: TraditionalSBCChallenge = {
      kind: 'traditional',
      id: String(raw.id ?? raw.challengeId ?? 'traditional-current'),
      name: String(raw.name ?? 'SBC Challenge'),
      ...sharedMeta,
      formationName: String(raw.squad?._formation?.name ?? '4-3-3'),
      formation,
      brickIndices,
      existingPlayers,
      constraints,
      eligibilityOperation,
      rawChallenge: raw,
    };
    return trad;
  }

  private syncSBCSquadViews(pw: any, rawChallenge: any): void {
    try {
      const controllers = collectMountedControllers(pw);
      for (const ctrl of controllers) {
        const clsName = String(ctrl?.className ?? ctrl?.constructor?.name ?? '');
        const isSbcView =
          (pw.UTSBCSquadSplitViewController && ctrl instanceof pw.UTSBCSquadSplitViewController) ||
          (pw.UTSBCSquadOverviewViewController && ctrl instanceof pw.UTSBCSquadOverviewViewController) ||
          (pw.UTSBCSquadDetailPanelViewController &&
            ctrl instanceof pw.UTSBCSquadDetailPanelViewController) ||
          /SBCSquad/i.test(clsName);
        if (!isSbcView) continue;

        if (typeof ctrl.updateSquad === 'function') {
          safeCall(ctrl, 'updateSquad', rawChallenge?.squad);
        }
        if (typeof ctrl.updateView === 'function') {
          safeCall(ctrl, 'updateView');
        } else if (typeof ctrl.renderView === 'function') {
          safeCall(ctrl, 'renderView');
        } else if (typeof ctrl.refresh === 'function') {
          safeCall(ctrl, 'refresh');
        }

        const view = safeCall(ctrl, 'getView') ?? ctrl._view;
        if (view && typeof view.render === 'function' && /DetailPanel/i.test(clsName)) {
          safeCall(view, 'render', rawChallenge);
        }
      }
    } catch {
      // Never disrupt EA SBC screen lifecycle
    }
  }

  public async saveTraditionalSquad(
    challenge: TraditionalSBCChallenge,
    squad: (NormalizedPlayerItem | null)[]
  ): Promise<{ success: boolean; message: string }> {
    const pw = getPageWindow();
    const raw = challenge.rawChallenge as any;
    if (!raw?.squad || !pw.services?.SBC?.saveChallenge) {
      return { success: false, message: '找不到 EA SBC 服務實例' };
    }
    try {
      const hasTransferListPick = squad.some((p) => Boolean(p && p.isTransferList));
      if (hasTransferListPick) {
        return {
          success: false,
          message:
            '不可直接用轉會名單（Transfer List）球員填入 SBC；請只使用球會／SBC 倉庫球員，提交後再將轉會名單同卡送返球會',
        };
      }

      const rawItems = squad.map((p) => (p ? p.rawRef ?? null : null));
      raw.squad.removeAllItems?.();
      raw.squad.setPlayers?.(rawItems, true);
      const saveRes = await observeAsPromise(pw.services.SBC.saveChallenge(raw));
      if (!saveRes?.success) {
        return { success: false, message: 'EA 儲存 SBC 陣容失敗' };
      }
      const savedIds = squad
        .filter((p): p is NormalizedPlayerItem => Boolean(p && p.id > 0))
        .map((p) => p.id);
      recordSavedSBCSquad(pw, challenge.id, savedIds);
      let reloadedSquad = raw.squad;
      if (pw.services.SBC.loadChallengeData) {
        const reloadRes = await observeAsPromise(pw.services.SBC.loadChallengeData(raw));
        if (reloadRes?.response?.squad) {
          reloadedSquad = reloadRes.response.squad;
        }
      }
      safeCall(raw.onDataChange, 'notify', { squad: reloadedSquad });
      safeCall(raw.squad?.onDataChange, 'notify', reloadedSquad);
      this.syncSBCSquadViews(pw, raw);
      const unblockCount = squad.filter((p) => Boolean(p && p.hasTransferListDuplicate)).length;
      return {
        success: true,
        message:
          unblockCount > 0
            ? `已填入球會／倉庫陣容（含 ${unblockCount} 位轉會同卡，按 Submit 提交後將自動送返球會）`
            : '已成功填入並儲存 SBC 陣容（請於原畫面手動按 Submit 提交）',
      };
    } catch (err) {
      return { success: false, message: `儲存錯誤：${String(err)}` };
    }
  }

  private refreshStreamlinedViews(pw: any, ctrls: any[], vms: any[], views: any[]): void {
    try {
      const notified = new Set<any>();
      const notifyObs = (obs: any, payload?: any) => {
        if (!obs || typeof obs !== 'object' || notified.has(obs)) return;
        if (typeof obs.notify === 'function') {
          notified.add(obs);
          safeCall(obs, 'notify', payload);
        }
      };

      const obsNames = [
        'onSelectionChange',
        'onSelectionChanged',
        'onSelectedItemsChange',
        'onSelectedItemsChanged',
        'onItemsSelected',
        'onScoreChange',
        'onDataChange',
        'onChange',
      ];
      for (const vm of vms) {
        for (const fn of ['recalculateScore', 'recalculate', 'updateScore', 'updateProgress', 'updateState', 'refresh']) {
          if (typeof vm?.[fn] === 'function') safeCall(vm, fn);
        }
        const payload = safeCall(vm, 'getSelectedItems') ?? vm?.selectedItems ?? vm?._selectedItems;
        for (const obsName of obsNames) notifyObs(vm?.[obsName], payload);
      }

      const allCtrls = new Set<any>(ctrls);
      for (const c of collectMountedControllers(pw, true)) {
        const clsName = String(c?.className ?? c?.constructor?.name ?? '');
        if (scoreOneClickController(c) > 0 || /OneClickSBC|StreamlinedSBC/i.test(clsName)) {
          allCtrls.add(c);
        }
      }

      const allViews = new Set<any>(views);
      for (const ctrl of allCtrls) {
        for (const obsName of obsNames) notifyObs(ctrl?.[obsName]);
        for (const fn of [
          'updateSelection',
          'onSelectionChanged',
          'updateSubmitButton',
          'updateProgress',
          'updateScore',
          'updateView',
          'renderView',
          'refresh',
        ]) {
          if (typeof ctrl?.[fn] === 'function') safeCall(ctrl, fn);
        }
        const v = safeCall(ctrl, 'getView') ?? ctrl?._view ?? ctrl?.view;
        if (v) allViews.add(v);
      }

      for (const view of allViews) {
        if (!view || typeof view !== 'object') continue;
        for (const fn of [
          'updateSelection',
          'updateSubmitButton',
          'updateProgress',
          'updateScore',
          'updateView',
          'update',
          'refresh',
          'renderRows',
        ]) {
          if (typeof view[fn] === 'function') safeCall(view, fn);
        }
        if (typeof view.render === 'function' && view.render.length === 0) {
          safeCall(view, 'render');
        }
        for (const listKey of ['listView', '_listView', 'itemListView', '_itemListView', 'paginatedListView', '_paginatedListView']) {
          const lv = view[listKey];
          if (!lv || typeof lv !== 'object') continue;
          for (const fn of ['updateSelection', 'updateView', 'refresh', 'renderRows', 'update']) {
            if (typeof lv[fn] === 'function') safeCall(lv, fn);
          }
        }
      }
    } catch {
      // Never disrupt EA Streamlined SBC screen lifecycle
    }
  }

  public async selectStreamlinedItems(
    challenge: StreamlinedSBCChallenge,
    items: NormalizedPlayerItem[]
  ): Promise<{ success: boolean; selectedCount: number; message: string }> {
    const pw = getPageWindow();
    const wrapped = challenge.rawChallenge as any;

    try {
      if (items.some((p) => Boolean(p && p.isTransferList))) {
        return {
          success: false,
          selectedCount: 0,
          message:
            '不可直接用轉會名單（Transfer List）球員勾選 SBC；請只使用球會／SBC 倉庫球員，提交後再將轉會名單同卡送返球會',
        };
      }

      // 1. Discover ALL currently mounted Streamlined / One-Click controllers, views & viewModels
      const freshResolved = this.resolveCurrentRawChallenge();
      const ctrlCandidates: Array<{ ctrl: any; score: number }> = [];
      const seenCtrls = new Set<any>();
      const addCtrl = (ctrl: any, bonus = 0) => {
        if (!ctrl || typeof ctrl !== 'object' || seenCtrls.has(ctrl)) return;
        if (isControllerViewDisconnected(ctrl) || safeCall(ctrl, 'isViewDisplayed') === false) return;
        seenCtrls.add(ctrl);
        ctrlCandidates.push({ ctrl, score: scoreOneClickController(ctrl) + bonus });
      };

      addCtrl(freshResolved?.workAreaCtrl, 5);
      addCtrl(wrapped?.workAreaCtrl, 3);
      for (const c of collectMountedControllers(pw, true)) {
        if (scoreOneClickController(c) > 0) addCtrl(c, 0);
      }
      addCtrl(pw.__FC27E_LAST_ONE_CLICK_CTRL__, 1);

      ctrlCandidates.sort((a, b) => b.score - a.score);
      const ctrls = ctrlCandidates.map((c) => c.ctrl);

      const views: any[] = [];
      const seenViews = new Set<any>();
      const addView = (v: any) => {
        if (!v || typeof v !== 'object' || seenViews.has(v)) return;
        const rootEl = safeCall(v, 'getRootElement') ?? v.__root ?? v._root;
        if (rootEl && rootEl.isConnected === false) return;
        seenViews.add(v);
        views.push(v);
      };
      for (const c of ctrls) addView(safeCall(c, 'getView') ?? c._view ?? c.view);
      addView(pw.__FC27E_LAST_ONE_CLICK_VIEW__);

      const vms: any[] = [];
      const seenVms = new Set<any>();
      const addVm = (vm: any) => {
        if (!vm || typeof vm !== 'object' || seenVms.has(vm)) return;
        seenVms.add(vm);
        vms.push(vm);
      };
      for (const c of ctrls) addVm(getControllerViewModel(c));
      for (const v of views) {
        addVm(safeCall(v, 'getViewModel') ?? v._viewModel ?? v.viewModel ?? v.viewmodel);
      }

      // 2. Build live UTItemEntity + RowView + RowDOM index from mounted Streamlined UI
      interface LiveStreamlinedTarget {
        raw?: any;
        rowViews: any[];
        rowEls: HTMLElement[];
      }
      const liveMap = new Map<number, LiveStreamlinedTarget>();
      const allRowViews: any[] = [];
      const allRowEls: HTMLElement[] = [];
      const seenRowViews = new Set<any>();
      const seenRowEls = new Set<HTMLElement>();

      const getOrCreateTarget = (id: number): LiveStreamlinedTarget => {
        let entry = liveMap.get(id);
        if (!entry) {
          entry = { rowViews: [], rowEls: [] };
          liveMap.set(id, entry);
        }
        return entry;
      };

      const extractEntity = (obj: any): any => {
        if (!obj || typeof obj !== 'object') return null;
        const inner =
          safeCall(obj, 'getData') ??
          safeCall(obj, 'getItem') ??
          obj.data ??
          obj._data ??
          obj.item ??
          obj._item ??
          obj._itemView?.data ??
          obj._itemView?._data ??
          obj;
        return inner && typeof inner === 'object' ? inner : null;
      };

      const extractEntityId = (entry: any): number => {
        if (typeof entry === 'number') return Number.isFinite(entry) && entry > 0 ? entry : 0;
        if (typeof entry === 'string' && /^\d+$/.test(entry.trim())) {
          const n = Number(entry.trim());
          return Number.isFinite(n) && n > 0 ? n : 0;
        }
        if (!entry || typeof entry !== 'object') return 0;
        const inner = extractEntity(entry);
        const n = Number(inner?.id ?? inner?.itemId ?? entry.id ?? entry.itemId ?? 0);
        return Number.isFinite(n) && n > 0 ? n : 0;
      };

      const registerRawEntity = (ent: any) => {
        if (!ent || typeof ent !== 'object') return;
        const id = Number(ent.id ?? ent.itemId ?? 0);
        if (!Number.isFinite(id) || id <= 0) return;
        const t = getOrCreateTarget(id);
        if (!t.raw) t.raw = ent;
      };

      const registerRowView = (rv: any) => {
        if (!rv || typeof rv !== 'object' || seenRowViews.has(rv)) return;
        seenRowViews.add(rv);
        allRowViews.push(rv);
        const ent = extractEntity(rv);
        const id = extractEntityId(ent);
        if (id > 0) {
          const t = getOrCreateTarget(id);
          if (ent && ent !== rv && !t.raw) t.raw = ent;
          else if (ent && !t.raw && (ent.definitionId || ent.resourceId || ent.rating)) t.raw = ent;
          if (!t.rowViews.includes(rv)) t.rowViews.push(rv);
          const el = (safeCall(rv, 'getRootElement') ?? rv.__root ?? rv._root) as HTMLElement | undefined;
          if (el && typeof el === 'object' && typeof (el as any).click === 'function') {
            if (!t.rowEls.includes(el)) t.rowEls.push(el);
            if (!seenRowEls.has(el)) {
              seenRowEls.add(el);
              allRowEls.push(el);
            }
          }
        }
      };

      const registerIterableEntities = (src: any) => {
        if (!src) return;
        if (Array.isArray(src)) {
          for (const el of src) registerRawEntity(el);
        } else if (src instanceof Set) {
          for (const el of src.values()) registerRawEntity(el);
        } else if (src instanceof Map) {
          for (const el of src.values()) registerRawEntity(el);
        }
      };

      const visitedContainers = new Set<any>();
      const scanContainer = (obj: any, depth: number) => {
        if (!obj || typeof obj !== 'object' || visitedContainers.has(obj) || depth > 2) return;
        visitedContainers.add(obj);

        for (const fn of ['getItems', 'getAllItems', 'getEligibleItems', 'getAvailableItems', 'getData']) {
          registerIterableEntities(safeCall(obj, fn));
        }
        for (const prop of [
          'items',
          '_items',
          'eligibleItems',
          '_eligibleItems',
          'availableItems',
          '_availableItems',
          'itemsById',
          '_itemsById',
          '_itemMap',
          'data',
          '_data',
        ]) {
          registerIterableEntities(obj[prop]);
        }

        for (const fn of ['getListRows', 'getRows', 'getRowViews', 'getItemViews', 'getSubviews', 'getSubViews']) {
          const rows = safeCall(obj, fn);
          if (Array.isArray(rows)) {
            for (const rv of rows) registerRowView(rv);
          }
        }
        for (const prop of [
          'listRows',
          '_listRows',
          'rows',
          '_rows',
          'itemViews',
          '_itemViews',
          'subviews',
          '_subviews',
          '__rows',
        ]) {
          const rows = obj[prop];
          if (Array.isArray(rows)) {
            for (const rv of rows) registerRowView(rv);
          }
        }

        for (const childKey of [
          'listView',
          '_listView',
          'itemListView',
          '_itemListView',
          'paginatedListView',
          '_paginatedListView',
          'listViewController',
          '_listViewController',
          'workAreaView',
          '_workAreaView',
          'clubListView',
          'storageListView',
        ]) {
          if (obj[childKey] && typeof obj[childKey] === 'object') {
            scanContainer(obj[childKey], depth + 1);
          }
        }
      };

      for (const vm of vms) scanContainer(vm, 0);
      for (const ctrl of ctrls) scanContainer(ctrl, 0);
      for (const view of views) scanContainer(view, 0);

      // Scan rendered DOM cards inside Streamlined roots tagged by UTPlayerItemView hook or EA attributes
      const domRoots: HTMLElement[] = [];
      const seenDomRoots = new Set<HTMLElement>();
      const pushDomRoot = (el: any) => {
        if (!el || typeof el.querySelectorAll !== 'function' || seenDomRoots.has(el)) return;
        if (el.isConnected === false) return;
        seenDomRoots.add(el);
        domRoots.push(el);
      };
      for (const v of views) pushDomRoot(safeCall(v, 'getRootElement') ?? v.__root ?? v._root);
      if (typeof document !== 'undefined') {
        document
          .querySelectorAll<HTMLElement>(
            '.ut-one-click-sbc-work-area-view, .ut-one-click-sbc-view, .ut-streamlined-sbc-view'
          )
          .forEach((el) => pushDomRoot(el));
      }
      for (const domRoot of domRoots) {
        domRoot
          .querySelectorAll<HTMLElement>('[data-fc27e-item-id], [data-item-id]')
          .forEach((cardEl) => {
            const rawId =
              cardEl.getAttribute('data-fc27e-item-id') || cardEl.getAttribute('data-item-id') || '';
            const id = Number(rawId);
            if (!Number.isFinite(id) || id <= 0) return;
            const clickable =
              (cardEl.closest?.(
                '.listFUTItem, li, .ut-item-row, .ut-one-click-sbc-item, [role="listitem"], [role="option"]'
              ) as HTMLElement | null) ?? cardEl;
            const t = getOrCreateTarget(id);
            if (!t.rowEls.includes(clickable)) t.rowEls.push(clickable);
            if (!seenRowEls.has(clickable)) {
              seenRowEls.add(clickable);
              allRowEls.push(clickable);
            }
          });
      }

      const isRowElSelected = (el: HTMLElement | undefined): boolean => {
        if (!el) return false;
        if (el.classList?.contains('selected') || el.classList?.contains('is-selected')) return true;
        if (el.getAttribute?.('aria-selected') === 'true') return true;
        const cb = el.querySelector?.('input[type="checkbox"]') as HTMLInputElement | null;
        return Boolean(cb?.checked);
      };

      const readSelectionSnapshot = (): {
        hasReadableState: boolean;
        selectedIds: Set<number>;
        selectedEntries: any[];
      } => {
        let hasReadableState = false;
        const selectedIds = new Set<number>();
        const selectedEntries: any[] = [];
        const seenEntryIds = new Set<number>();

        const addEntry = (val: any, fallbackKey?: string) => {
          if (val === false || val === null || val === undefined) return;
          const id = extractEntityId(val) || (fallbackKey && /^\d+$/.test(fallbackKey) ? Number(fallbackKey) : 0);
          if (id > 0) {
            selectedIds.add(id);
            if (!seenEntryIds.has(id)) {
              seenEntryIds.add(id);
              selectedEntries.push(typeof val === 'object' ? val : liveMap.get(id)?.raw ?? id);
            }
          }
        };

        const ingestSource = (src: any) => {
          if (src === undefined || src === null) return;
          if (Array.isArray(src)) {
            hasReadableState = true;
            for (const el of src) addEntry(el);
          } else if (src instanceof Set) {
            hasReadableState = true;
            for (const el of src.values()) addEntry(el);
          } else if (src instanceof Map) {
            hasReadableState = true;
            for (const [k, v] of src.entries()) {
              addEntry(v && typeof v === 'object' ? v : k, String(k));
            }
          } else if (typeof src === 'object') {
            hasReadableState = true;
            const directId = Number(src.id ?? src.itemId ?? 0);
            if (directId > 0 && (src.definitionId || src.resourceId)) {
              addEntry(src);
            } else {
              for (const [k, v] of Object.entries(src)) addEntry(v, k);
            }
          }
        };

        for (const obj of [...vms, ...ctrls]) {
          ingestSource(safeCall(obj, 'getSelectedItems'));
          ingestSource(obj?.selectedItems);
          ingestSource(obj?._selectedItems);
          ingestSource(safeCall(obj, 'getSelectedItemIds'));
          ingestSource(obj?.selectedItemIds);
          ingestSource(obj?._selectedItemIds);
        }

        if (!hasReadableState) {
          for (const rv of allRowViews) {
            if (
              safeCall(rv, 'isSelected') === true ||
              rv?.selected === true ||
              rv?._selected === true
            ) {
              const ent = extractEntity(rv);
              addEntry(ent ?? rv);
            }
          }
          for (const [id, target] of liveMap.entries()) {
            if (target.rowEls.some((el) => isRowElSelected(el))) {
              selectedIds.add(id);
            }
          }
        }

        return { hasReadableState, selectedIds, selectedEntries };
      };

      const apiTargets = [...vms, ...ctrls];
      const hasAnyJsSelectionApi = apiTargets.some((t) =>
        hasAnyFunction(t, [
          'selectItem',
          'selectItemById',
          'addSelectedItem',
          'addSelectedItemById',
          'addItem',
          'setItemSelected',
          'onItemSelected',
          'onSelectItem',
          'setSelectedItems',
          'selectItems',
          'setSelectedItemIds',
          'toggleItemSelection',
          'toggleItem',
          'toggleSelection',
          'toggleItemById',
        ])
      );
      const hasRowHandler = ctrls.some((c) =>
        hasAnyFunction(c, ['_onRowSelected', 'onRowSelected', '_onItemSelected', 'handleRowClick'])
      );
      const hasDomFallback = allRowEls.length > 0;

      if (!hasAnyJsSelectionApi && !hasRowHandler && !hasDomFallback) {
        return {
          success: false,
          selectedCount: 0,
          message:
            '未偵測到 EA Streamlined 選卡控制器（請先進入 Streamlined SBC 選卡畫面並確認球員列表已載入）',
        };
      }

      // 3. Clear any stale selection cleanly before applying the new plan
      let clearedViaBulk = false;
      for (const target of apiTargets) {
        for (const clearFn of [
          'clearSelection',
          'deselectAll',
          'deselectAllItems',
          'unselectAll',
          'resetSelection',
          'clearSelectedItems',
          'removeAllSelectedItems',
        ]) {
          if (typeof target?.[clearFn] === 'function') {
            safeCall(target, clearFn);
            clearedViaBulk = true;
            break;
          }
        }
        if (clearedViaBulk) break;
      }

      let afterClearSnap = readSelectionSnapshot();
      if (afterClearSnap.selectedIds.size > 0) {
        // Fallback bulk reset via empty array setter
        for (const target of apiTargets) {
          if (typeof target?.setSelectedItems === 'function') {
            safeCall(target, 'setSelectedItems', []);
            break;
          }
          if (typeof target?.selectItems === 'function') {
            safeCall(target, 'selectItems', []);
            break;
          }
          if (typeof target?.setSelectedItemIds === 'function') {
            safeCall(target, 'setSelectedItemIds', []);
            break;
          }
        }
        afterClearSnap = readSelectionSnapshot();
      }

      if (afterClearSnap.selectedIds.size > 0) {
        // Fallback per-item deselect / toggle off for leftover selected items
        for (const entry of afterClearSnap.selectedEntries) {
          const entryId = extractEntityId(entry);
          const argObj = typeof entry === 'object' ? entry : liveMap.get(entryId)?.raw;
          let handled = false;
          for (const target of apiTargets) {
            for (const deselFn of ['deselectItem', 'unselectItem', 'removeSelectedItem', 'removeItem']) {
              if (argObj && typeof target?.[deselFn] === 'function') {
                safeCall(target, deselFn, argObj);
                handled = true;
                break;
              }
            }
            if (!handled && argObj && typeof target?.setItemSelected === 'function') {
              safeCall(target, 'setItemSelected', argObj, false);
              handled = true;
            }
            if (!handled) {
              for (const togFn of ['toggleItemSelection', 'toggleItem', 'toggleSelection']) {
                if (argObj && typeof target?.[togFn] === 'function') {
                  safeCall(target, togFn, argObj);
                  handled = true;
                  break;
                }
              }
            }
            if (!handled && entryId > 0 && typeof target?.toggleItemById === 'function') {
              safeCall(target, 'toggleItemById', entryId);
              handled = true;
            }
            if (handled) break;
          }
        }
      }

      // If no JS selection API exists, also uncheck currently selected DOM rows
      if (!hasAnyJsSelectionApi) {
        for (const el of allRowEls) {
          if (isRowElSelected(el)) {
            const cb = el.querySelector?.('input[type="checkbox"]') as HTMLInputElement | null;
            if (cb && cb.checked) cb.click();
            else el.click();
          }
        }
      }

      for (const rv of allRowViews) {
        if (
          typeof rv?.setSelected === 'function' &&
          (safeCall(rv, 'isSelected') === true || rv.selected === true || rv._selected === true)
        ) {
          safeCall(rv, 'setSelected', false);
        }
      }

      // Early return on Clear (items.length === 0)
      if (items.length === 0) {
        recordSavedSBCSquad(pw, challenge.id, []);
        this.refreshStreamlinedViews(pw, ctrls, vms, views);
        return {
          success: true,
          selectedCount: 0,
          message: '已清空 EA Streamlined SBC 勾選',
        };
      }

      // 4. Select each target item using layered native strategies (live entity preferred over cached rawRef)
      const invokedIds = new Set<number>();
      const getCandidateArgs = (it: NormalizedPlayerItem): any[] => {
        const liveRaw = liveMap.get(it.id)?.raw;
        const args: any[] = [];
        if (liveRaw) args.push(liveRaw);
        if (it.rawRef && it.rawRef !== liveRaw) args.push(it.rawRef);
        return args;
      };

      const isAlreadySelected = (id: number): boolean => {
        const snap = readSelectionSnapshot();
        if (snap.hasReadableState) return snap.selectedIds.has(id);
        return invokedIds.has(id);
      };

      const callAndCheck = (
        target: any,
        fnName: string,
        itemId: number,
        callArgs: any[]
      ): boolean => {
        try {
          const ret = target[fnName](...callArgs);
          if (ret === false) return false;
          const snap = readSelectionSnapshot();
          if (snap.hasReadableState) {
            if (snap.selectedIds.has(itemId)) {
              invokedIds.add(itemId);
              return true;
            }
            return false;
          }
          invokedIds.add(itemId);
          return true;
        } catch {
          return false;
        }
      };

      // Layer 1: Explicit per-item select APIs (selectItem / addSelectedItem / addItem / setItemSelected / onItemSelected / *ById)
      const explicitObjFns = ['selectItem', 'addSelectedItem', 'addItem', 'onItemSelected', 'onSelectItem'];
      const explicitIdFns = ['selectItemById', 'addSelectedItemById'];
      for (const it of items) {
        if (it.id <= 0 || isAlreadySelected(it.id)) continue;
        const entityArgs = getCandidateArgs(it);
        let picked = false;
        for (const target of apiTargets) {
          for (const fn of explicitObjFns) {
            if (typeof target?.[fn] !== 'function') continue;
            for (const ent of entityArgs) {
              if (callAndCheck(target, fn, it.id, [ent])) {
                picked = true;
                break;
              }
            }
            if (picked) break;
          }
          if (!picked && typeof target?.setItemSelected === 'function') {
            for (const ent of entityArgs) {
              if (callAndCheck(target, 'setItemSelected', it.id, [ent, true])) {
                picked = true;
                break;
              }
            }
          }
          if (!picked) {
            for (const fn of explicitIdFns) {
              if (typeof target?.[fn] !== 'function') continue;
              if (callAndCheck(target, fn, it.id, [it.id])) {
                picked = true;
                break;
              }
            }
          }
          if (picked) break;
        }
      }

      // Layer 2: Batch select APIs (setSelectedItems / selectItems / setSelectedItemIds) if items still remain unselected
      const remainingAfterL1 = items.filter((it) => it.id > 0 && !isAlreadySelected(it.id));
      if (remainingAfterL1.length > 0) {
        const allEntities = items
          .map((it) => liveMap.get(it.id)?.raw ?? it.rawRef)
          .filter(Boolean);
        const allIds = items.map((it) => it.id).filter((id) => id > 0);
        for (const target of apiTargets) {
          let batchCalled = false;
          for (const fn of ['setSelectedItems', 'selectItems']) {
            if (allEntities.length > 0 && typeof target?.[fn] === 'function') {
              try {
                const ret = target[fn](allEntities);
                if (ret !== false) batchCalled = true;
              } catch {
                // try next
              }
              if (batchCalled) break;
            }
          }
          if (!batchCalled && allIds.length > 0 && typeof target?.setSelectedItemIds === 'function') {
            try {
              const ret = target.setSelectedItemIds(allIds);
              if (ret !== false) batchCalled = true;
            } catch {
              // ignore
            }
          }
          if (batchCalled) {
            const snap = readSelectionSnapshot();
            if (snap.hasReadableState) {
              for (const id of allIds) {
                if (snap.selectedIds.has(id)) invokedIds.add(id);
              }
            } else {
              for (const id of allIds) invokedIds.add(id);
            }
            break;
          }
        }
      }

      // Layer 3: Toggle APIs (only for items NOT already selected, so we never double-toggle!)
      const toggleObjFns = ['toggleItemSelection', 'toggleItem', 'toggleSelection'];
      for (const it of items) {
        if (it.id <= 0 || isAlreadySelected(it.id)) continue;
        const entityArgs = getCandidateArgs(it);
        let toggled = false;
        for (const target of apiTargets) {
          for (const fn of toggleObjFns) {
            if (typeof target?.[fn] !== 'function') continue;
            for (const ent of entityArgs) {
              if (callAndCheck(target, fn, it.id, [ent])) {
                toggled = true;
                break;
              }
            }
            if (toggled) break;
          }
          if (!toggled && typeof target?.toggleItemById === 'function') {
            if (callAndCheck(target, 'toggleItemById', it.id, [it.id])) {
              toggled = true;
            }
          }
          if (toggled) break;
        }
      }

      // Layer 4: Controller row-selection handler (_onRowSelected / onRowSelected) for still-unselected items
      for (const it of items) {
        if (it.id <= 0 || isAlreadySelected(it.id)) continue;
        const rvs = liveMap.get(it.id)?.rowViews ?? [];
        if (rvs.length === 0) continue;
        let tapped = false;
        for (const ctrl of ctrls) {
          for (const fn of ['_onRowSelected', 'onRowSelected', '_onItemSelected', 'handleRowClick']) {
            if (typeof ctrl?.[fn] !== 'function') continue;
            for (const rv of rvs) {
              if (callAndCheck(ctrl, fn, it.id, [rv])) {
                tapped = true;
                break;
              }
            }
            if (tapped) break;
          }
          if (tapped) break;
        }
      }

      // Layer 5: DOM row / checkbox click fallback for still-unselected rendered items
      for (const it of items) {
        if (it.id <= 0 || isAlreadySelected(it.id)) continue;
        const els = liveMap.get(it.id)?.rowEls ?? [];
        for (const el of els) {
          if (isRowElSelected(el)) {
            invokedIds.add(it.id);
            break;
          }
          const cb = el.querySelector?.('input[type="checkbox"]') as HTMLInputElement | null;
          if (cb && !cb.checked) cb.click();
          else el.click();
          if (isRowElSelected(el) || readSelectionSnapshot().selectedIds.has(it.id)) {
            invokedIds.add(it.id);
            break;
          }
        }
      }

      // Sync visual selection flag on matched rowViews for selected items
      const postSelectSnap = readSelectionSnapshot();
      for (const it of items) {
        const isPicked = postSelectSnap.hasReadableState
          ? postSelectSnap.selectedIds.has(it.id)
          : invokedIds.has(it.id);
        if (!isPicked) continue;
        for (const rv of liveMap.get(it.id)?.rowViews ?? []) {
          if (
            typeof rv?.setSelected === 'function' &&
            safeCall(rv, 'isSelected') !== true &&
            rv.selected !== true
          ) {
            safeCall(rv, 'setSelected', true);
          }
        }
      }

      // 5. Notify EA observables and refresh One-Click SBC views/score/submit button
      this.refreshStreamlinedViews(pw, ctrls, vms, views);

      // 6. Verify actual selection count and report truthfully
      const finalSnap = readSelectionSnapshot();
      const targetIds = items.map((p) => p.id).filter((id) => id > 0);
      const selectedIds = finalSnap.hasReadableState
        ? targetIds.filter((id) => finalSnap.selectedIds.has(id))
        : targetIds.filter((id) => invokedIds.has(id) || finalSnap.selectedIds.has(id));

      if (selectedIds.length === 0) {
        return {
          success: false,
          selectedCount: 0,
          message:
            '已計算方案，但未能於 EA Streamlined 畫面勾選球員（請確認已進入 Streamlined 選卡畫面並載入球員列表，或捲動列表後再試）',
        };
      }

      recordSavedSBCSquad(pw, challenge.id, selectedIds);
      const unblockCount = items.filter(
        (p) =>
          Boolean(
            p &&
              selectedIds.includes(p.id) &&
              !p.isStorage &&
              !p.isUnassigned &&
              !p.isTransferList &&
              p.hasTransferListDuplicate
          )
      ).length;

      let message: string;
      if (selectedIds.length < items.length) {
        message = `已喺 EA 畫面勾選 ${selectedIds.length}/${items.length} 位球員（其餘球員可能未載入於目前分頁，請捲動列表或切換篩選後再試）`;
      } else if (unblockCount > 0) {
        message = `已喺 EA 畫面自動勾選 ${selectedIds.length} 位球員（含 ${unblockCount} 位轉會同卡，提交後會自動送返球會）`;
      } else {
        message = `已喺 EA 畫面自動勾選 ${selectedIds.length} 位球員，確認後即可按 Submit 提交`;
      }

      return {
        success: true,
        selectedCount: selectedIds.length,
        message,
      };
    } catch (err) {
      return {
        success: false,
        selectedCount: 0,
        message: `自動勾選錯誤：${String(err)}`,
      };
    }
  }

  public async submitStreamlinedItems(
    challenge: StreamlinedSBCChallenge,
    items: NormalizedPlayerItem[]
  ): Promise<{ success: boolean; newScore: number; message: string }> {
    const pw = getPageWindow();
    const wrapped = challenge.rawChallenge as any;
    const raw = wrapped?.raw ?? wrapped;
    const workAreaCtrl = wrapped?.workAreaCtrl;

    try {
      if (items.some((p) => Boolean(p && p.isTransferList))) {
        return {
          success: false,
          newScore: challenge.currentScore,
          message:
            '不可直接用轉會名單（Transfer List）球員提交 SBC；請只使用球會／SBC 倉庫球員，提交後再將轉會名單同卡送返球會',
        };
      }

      // Safe mode: select items inside EA's native One-Click SBC screen so the user reviews & clicks Submit manually
      const selRes = await this.selectStreamlinedItems(challenge, items);
      if (selRes.success && selRes.selectedCount > 0) {
        return {
          success: true,
          newScore: challenge.currentScore,
          message: selRes.message,
        };
      }

      if (pw.services?.SBC?.submitStreamlinedChallenge && raw) {
        const itemIds = items.map((i) => i.id);
        const res = await observeAsPromise(
          pw.services.SBC.submitStreamlinedChallenge(raw, itemIds)
        );
        if (res?.success) {
          this.removeItemsFromCache(itemIds, true);
          safeCall(workAreaCtrl, 'refresh');
          safeCall(workAreaCtrl, 'updateView');
          await this.syncMainView({
            movedDestinations: ['storage', 'club'],
            movedIds: itemIds,
            skipUnassignedFallback: true,
          });
          const newScore = Number(res?.response?.currentScore ?? challenge.currentScore);
          return {
            success: true,
            newScore,
            message: 'Streamlined SBC 已提交進度並同步主介面',
          };
        }
      }
      return {
        success: false,
        newScore: challenge.currentScore,
        message: selRes.message || '請喺 EA 原生 Streamlined 畫面確認已選球員後手動提交',
      };
    } catch (err) {
      return {
        success: false,
        newScore: challenge.currentScore,
        message: `操作錯誤：${String(err)}`,
      };
    }
  }

  public async moveItem(
    item: NormalizedPlayerItem,
    destination: 'club' | 'storage' | 'transfer'
  ): Promise<{ success: boolean; message: string }> {
    const pw = getPageWindow();
    if (!pw.services?.Item?.move || !item.rawRef) {
      return { success: false, message: '找不到 EA Item.move 服務' };
    }
    const ItemPile = pw.ItemPile ?? { CLUB: 7, TRANSFER: 5, STORAGE: 11 };
    const pile =
      destination === 'storage'
        ? ItemPile.STORAGE ?? 11
        : destination === 'transfer'
        ? ItemPile.TRANSFER ?? 5
        : ItemPile.CLUB ?? 7;
    try {
      pw.__FC27E_INTERNAL_MOVE_DEPTH__ = (Number(pw.__FC27E_INTERNAL_MOVE_DEPTH__) || 0) + 1;
      let moveObservable: any;
      try {
        moveObservable = pw.services.Item.move(item.rawRef, pile);
      } finally {
        pw.__FC27E_INTERNAL_MOVE_DEPTH__ = Math.max(
          0,
          (Number(pw.__FC27E_INTERNAL_MOVE_DEPTH__) || 1) - 1
        );
      }
      const res = await observeAsPromise(moveObservable);
      if (res?.success) {
        this.applyLocalMoveToCache([item], destination);
        const destPile =
          destination === 'storage'
            ? 'STORAGE'
            : destination === 'transfer'
            ? 'TRANSFER'
            : 'CLUB';
        markEAItemPilesDirty(pw, ['PURCHASED', 'INBOX', destPile], true);
      }
      const errDetail =
        res?.status !== undefined
          ? `EA 狀態碼 ${res.status}`
          : res?.error?.message
          ? String(res.error.message)
          : 'EA 拒絕移動';
      return {
        success: Boolean(res?.success),
        message: res?.success ? '已移動' : `移動失敗（${errDetail}）`,
      };
    } catch (err) {
      return { success: false, message: String(err) };
    }
  }

  /**
   * Moves multiple items to the same destination in one native EA `services.Item.move(items[], pile)`
   * request (matching EA's own "Send All to Club / Storage" call), falling back per-item if EA
   * rejects the batch so partial progress still succeeds cleanly.
   */
  public async moveItemsBatch(
    items: NormalizedPlayerItem[],
    destination: 'club' | 'storage' | 'transfer'
  ): Promise<{ success: boolean; movedIds: number[]; message: string }> {
    const valid = items.filter((it) => Boolean(it.rawRef));
    if (valid.length === 0) {
      return { success: false, movedIds: [], message: '找不到可移動的 EA 卡片參照' };
    }
    if (valid.length === 1) {
      const single = await this.moveItem(valid[0], destination);
      return {
        success: single.success,
        movedIds: single.success ? [valid[0].id] : [],
        message: single.message,
      };
    }

    const pw = getPageWindow();
    if (!pw.services?.Item?.move) {
      return { success: false, movedIds: [], message: '找不到 EA Item.move 服務' };
    }
    const ItemPile = pw.ItemPile ?? { CLUB: 7, TRANSFER: 5, STORAGE: 11 };
    const pile =
      destination === 'storage'
        ? ItemPile.STORAGE ?? 11
        : destination === 'transfer'
        ? ItemPile.TRANSFER ?? 5
        : ItemPile.CLUB ?? 7;

    let batchError = '';
    try {
      pw.__FC27E_INTERNAL_MOVE_DEPTH__ = (Number(pw.__FC27E_INTERNAL_MOVE_DEPTH__) || 0) + 1;
      let moveObservable: any;
      try {
        moveObservable = pw.services.Item.move(
          valid.map((it) => it.rawRef),
          pile
        );
      } finally {
        pw.__FC27E_INTERNAL_MOVE_DEPTH__ = Math.max(
          0,
          (Number(pw.__FC27E_INTERNAL_MOVE_DEPTH__) || 1) - 1
        );
      }
      const res = await observeAsPromise(moveObservable);
      if (res?.success) {
        this.applyLocalMoveToCache(valid, destination);
        const destPile =
          destination === 'storage'
            ? 'STORAGE'
            : destination === 'transfer'
            ? 'TRANSFER'
            : 'CLUB';
        markEAItemPilesDirty(pw, ['PURCHASED', 'INBOX', destPile], true);
        return {
          success: true,
          movedIds: valid.map((it) => it.id),
          message: `已批次移動 ${valid.length} 張卡`,
        };
      }
      if (res?.status !== undefined) batchError = `EA 狀態碼 ${res.status}`;
    } catch (err) {
      batchError = String(err);
    }

    // Graceful per-item fallback if EA rejects a mixed batch
    const movedIds: number[] = [];
    let lastSingleErr = batchError;
    for (const it of valid) {
      const r = await this.moveItem(it, destination);
      if (r.success) movedIds.push(it.id);
      else if (r.message) lastSingleErr = r.message;
    }
    return {
      success: movedIds.length > 0,
      movedIds,
      message:
        movedIds.length > 0
          ? `已移動 ${movedIds.length}/${valid.length} 張卡`
          : lastSingleErr || '批次與單張移動均失敗',
    };
  }

  /**
   * Moves non-duplicate non-player pack items (consumables, managers, badges, kits, chem styles)
   * safely to Club during Smart Organize (never quick-sells, never touches player picks or coins).
   */
  public async moveUnassignedNonPlayersToClub(): Promise<{
    success: boolean;
    movedCount: number;
    movedIds: number[];
    message: string;
  }> {
    const pw = getPageWindow();
    if (!pw.services?.Item?.move) {
      return { success: false, movedCount: 0, movedIds: [], message: '找不到 EA Item.move 服務' };
    }

    const candidates =
      this.lastUnassignedNonPlayerRaws.length > 0
        ? this.lastUnassignedNonPlayerRaws.slice()
        : collectLiveUnassignedRawItems(pw).filter(
            (r) => typeof r?.isPlayer === 'function' && safeCall(r, 'isPlayer') === false
          );

    const movable = candidates.filter((r) => {
      if (!r || typeof r !== 'object') return false;
      const isDup =
        typeof r.isDuplicate === 'function'
          ? Boolean(safeCall(r, 'isDuplicate'))
          : Boolean((Number(r.duplicateId) || 0) > 0 || r.isDuplicate === true);
      if (isDup) return false;
      if (safeCall(r, 'isPlayerPickItem') === true) return false;
      if (safeCall(r, 'isRedeemable') === true) return false;
      const typeStr = String(r.type ?? '').toLowerCase();
      if (typeStr.includes('pack') || typeStr.includes('coin') || typeStr.includes('pick')) {
        return false;
      }
      return true;
    });

    if (movable.length === 0) {
      return { success: true, movedCount: 0, movedIds: [], message: '' };
    }

    const ItemPile = pw.ItemPile ?? { CLUB: 7, TRANSFER: 5, STORAGE: 11 };
    const clubPile = ItemPile.CLUB ?? 7;

    try {
      pw.__FC27E_INTERNAL_MOVE_DEPTH__ = (Number(pw.__FC27E_INTERNAL_MOVE_DEPTH__) || 0) + 1;
      let obs: any;
      try {
        obs = pw.services.Item.move(movable, clubPile);
      } finally {
        pw.__FC27E_INTERNAL_MOVE_DEPTH__ = Math.max(
          0,
          (Number(pw.__FC27E_INTERNAL_MOVE_DEPTH__) || 1) - 1
        );
      }
      const res = await observeAsPromise(obs);
      if (res?.success) {
        const movedIds = movable
          .map((r) => Number(r?.id ?? r?._metaData?.id ?? 0))
          .filter((n) => Number.isFinite(n) && n > 0);
        this.lastUnassignedNonPlayerRaws = [];
        markEAItemPilesDirty(pw, ['PURCHASED', 'INBOX', 'CLUB'], true);
        return {
          success: true,
          movedCount: movable.length,
          movedIds,
          message: `已收入 ${movable.length} 件非球員物品至球會`,
        };
      }
    } catch {
      // ignore and fall back to per-item
    }

    const movedIds: number[] = [];
    for (const raw of movable) {
      try {
        pw.__FC27E_INTERNAL_MOVE_DEPTH__ = (Number(pw.__FC27E_INTERNAL_MOVE_DEPTH__) || 0) + 1;
        let obs: any;
        try {
          obs = pw.services.Item.move(raw, clubPile);
        } finally {
          pw.__FC27E_INTERNAL_MOVE_DEPTH__ = Math.max(
            0,
            (Number(pw.__FC27E_INTERNAL_MOVE_DEPTH__) || 1) - 1
          );
        }
        const res = await observeAsPromise(obs);
        if (res?.success) {
          const rid = Number(raw?.id ?? raw?._metaData?.id ?? 0);
          if (rid > 0) movedIds.push(rid);
        }
      } catch {
        // ignore single item error
      }
    }
    this.lastUnassignedNonPlayerRaws = [];
    if (movedIds.length > 0) {
      markEAItemPilesDirty(pw, ['PURCHASED', 'INBOX', 'CLUB'], true);
    }
    return {
      success: movedIds.length > 0,
      movedCount: movedIds.length,
      movedIds,
      message: movedIds.length > 0 ? `已收入 ${movedIds.length} 件非球員物品至球會` : '',
    };
  }

  /**
   * Synchronizes EA Companion Web App's native main view (Unassigned / Pack Reveal,
   * Detail panel, Transfer List, SBC Storage / Club, Home Unassigned Tile) after plugin
   * item moves so moved cards disappear immediately from EA's UI without manually leaving
   * and re-entering the screen.
   */
  public async syncMainView(
    options: {
      movedDestinations?: Array<'club' | 'storage' | 'transfer'>;
      movedIds?: number[];
      sbcRefresh?: boolean;
      skipUnassignedFallback?: boolean;
    } = {}
  ): Promise<void> {
    const pw = getPageWindow();
    markEAItemPilesDirty(pw, ['PURCHASED', 'INBOX', 'STORAGE', 'CLUB', 'TRANSFER'], true);

    // Let EA backend commit the pile update before re-querying active controllers
    await sleep(80);

    const controllers = collectMountedControllers(pw);
    const dests = new Set(options.movedDestinations ?? ['storage', 'club', 'transfer']);
    const movedIdSet = new Set(options.movedIds ?? []);
    const refreshedCtrls = new Set<any>();
    let refreshedUnassigned = false;

    for (const ctrl of controllers) {
      if (refreshedCtrls.has(ctrl)) continue;
      const clsName = String(ctrl?.className ?? ctrl?.constructor?.name ?? '');

      // Clear stale right-hand card detail view if its shown item was just moved away
      const isDetailCtrl =
        (pw.UTItemDetailsViewController && ctrl instanceof pw.UTItemDetailsViewController) ||
        /ItemDetails/i.test(clsName);
      if (isDetailCtrl && movedIdSet.size > 0) {
        try {
          const shownItem = safeCall(ctrl, 'getItem') ?? ctrl._item ?? ctrl.item;
          const shownId = Number(shownItem?.id ?? 0);
          if (shownId > 0 && movedIdSet.has(shownId)) {
            if (typeof ctrl.clear === 'function') ctrl.clear();
            else if (typeof ctrl.reset === 'function') ctrl.reset();
            else if (typeof ctrl.setItem === 'function') ctrl.setItem(null);
            refreshedCtrls.add(ctrl);
          }
        } catch {
          // ignore
        }
        continue;
      }

      // Unassigned Split View: unwrap listViewController so we refresh the real list controller
      const isUnassignedSplit =
        (pw.UTUnassignedItemsSplitViewController &&
          ctrl instanceof pw.UTUnassignedItemsSplitViewController) ||
        /Unassigned.*Split/i.test(clsName);
      const targetCtrl =
        isUnassignedSplit && (ctrl.listViewController || ctrl._listViewController)
          ? ctrl.listViewController || ctrl._listViewController
          : ctrl;

      if (refreshedCtrls.has(targetCtrl)) continue;
      const targetClsName = String(targetCtrl?.className ?? targetCtrl?.constructor?.name ?? '');

      const isUnassignedCtrl =
        (pw.UTUnassignedItemsViewController &&
          targetCtrl instanceof pw.UTUnassignedItemsViewController) ||
        typeof targetCtrl.getUnassignedItems === 'function' ||
        typeof targetCtrl._getUnassignedItems === 'function' ||
        /Unassigned|StoreReveal|PackReveal/i.test(targetClsName);

      if (isUnassignedCtrl && !/Split/i.test(targetClsName)) {
        refreshedUnassigned = true;
        refreshedCtrls.add(targetCtrl);
        try {
          // Match EA Web App / PaleTools native signature: getUnassignedItems() with 0 args
          if (typeof targetCtrl.getUnassignedItems === 'function') {
            targetCtrl.getUnassignedItems();
          } else if (typeof targetCtrl._getUnassignedItems === 'function') {
            targetCtrl._getUnassignedItems();
          } else if (typeof targetCtrl.viewmodel?.requestUnassignedItems === 'function') {
            const res = await observeAsPromise(targetCtrl.viewmodel.requestUnassignedItems());
            const view = safeCall(targetCtrl, 'getView') ?? targetCtrl._view;
            if (view) {
              safeCall(view, 'setInteractionState', true);
              if (res?.success !== false) {
                safeCall(targetCtrl, 'renderView');
                safeCall(targetCtrl.onDataChange, 'notify');
              }
            }
          } else if (typeof targetCtrl.refreshList === 'function') {
            targetCtrl.refreshList();
          }
        } catch {
          // Never break EA view lifecycle
        }
        continue;
      }

      const isTransferCtrl =
        (pw.UTTransferListViewController && ctrl instanceof pw.UTTransferListViewController) ||
        (/TransferList/i.test(clsName) && typeof ctrl.refreshList === 'function');
      if (isTransferCtrl && dests.has('transfer')) {
        refreshedCtrls.add(ctrl);
        try {
          ctrl.refreshList?.();
        } catch {
          // ignore
        }
        continue;
      }

      const isStorageOrClubCtrl =
        (pw.UTClubSearchResultsViewController &&
          ctrl instanceof pw.UTClubSearchResultsViewController) ||
        /Storage|ClubSearch|ClubItems/i.test(clsName);
      if (isStorageOrClubCtrl && (dests.has('storage') || dests.has('club'))) {
        refreshedCtrls.add(ctrl);
        try {
          if (typeof ctrl.refreshList === 'function') ctrl.refreshList();
          else if (typeof ctrl.reloadItems === 'function') ctrl.reloadItems();
          else if (typeof ctrl._requestItems === 'function') ctrl._requestItems();
        } catch {
          // ignore
        }
      }
    }

    // Visually remove moved cards from an open Pack Reveal Modal (UTStoreRevealModalListView)
    if (movedIdSet.size > 0 && pw.__FC27E_LAST_REVEAL_VIEW__) {
      try {
        const modalView = pw.__FC27E_LAST_REVEAL_VIEW__;
        const modalRoot =
          safeCall(modalView, 'getRealElement') ||
          safeCall(modalView, 'getRootElement') ||
          modalView.__root ||
          modalView.__actionContainer?.parentElement ||
          modalView.__actionContainer;
        if (modalRoot && modalRoot.isConnected !== false && Array.isArray(modalView.listRows)) {
          const remainingRows: any[] = [];
          for (const row of modalView.listRows) {
            const rid = Number(row?.data?.id ?? row?._data?.id ?? 0);
            if (rid > 0 && movedIdSet.has(rid)) {
              const rowEl =
                safeCall(row, 'getRealElement') || safeCall(row, 'getRootElement') || row?.__root;
              rowEl?.remove?.();
            } else {
              remainingRows.push(row);
            }
          }
          modalView.listRows = remainingRows;
        }
      } catch {
        // Never disrupt EA modal lifecycle
      }
    }

    // Refresh EA's background unassigned pile + Home hub unassigned tile count when not on Unassigned screen
    if (!options.skipUnassignedFallback && !refreshedUnassigned && pw.services?.Item?.requestUnassignedItems) {
      try {
        const res = await observeAsPromise(pw.services.Item.requestUnassignedItems());
        const remaining = Array.isArray(res?.response?.items) ? res.response.items.length : null;
        if (remaining !== null) {
          for (const ctrl of controllers) {
            const view = safeCall(ctrl, 'getView') ?? ctrl._view;
            const tile = view?._unassignedTile ?? view?.unassignedTile ?? ctrl?._unassignedTile;
            if (tile && typeof tile.setNumberOfItems === 'function') {
              safeCall(tile, 'setNumberOfItems', remaining);
            }
          }
        }
      } catch {
        // ignore
      }
    }
  }

  public notify(
    message: string,
    type: 'info' | 'success' | 'warning' | 'error' = 'info'
  ): void {
    const pw = getPageWindow();
    try {
      if (pw.services?.Notification?.queue && pw.UINotificationType) {
        const map = {
          info: pw.UINotificationType.NEUTRAL,
          success: pw.UINotificationType.POSITIVE,
          warning: pw.UINotificationType.NEUTRAL,
          error: pw.UINotificationType.NEGATIVE,
        };
        pw.services.Notification.queue([message, map[type]]);
      }
    } catch {
      // Fallback to UI toast handled by AppUI.
    }
  }
}

function createPlayerSearchCriteria(
  pw: any,
  offset: number,
  forStorage: boolean,
  preferDtoFallback = forStorage
): any | null {
  const tryMake = (fn: () => any): any | null => {
    try {
      const c = fn();
      return c && typeof c === 'object' ? c : null;
    } catch {
      return null;
    }
  };

  const candidates = preferDtoFallback
    ? [
        () => (pw?.UTSearchCriteriaDTO ? new pw.UTSearchCriteriaDTO() : null),
        () => (pw?.UTItemSearchViewModel ? new pw.UTItemSearchViewModel()?.searchCriteria : null),
        () =>
          pw?.UTBucketedItemSearchViewModel
            ? new pw.UTBucketedItemSearchViewModel()?.searchCriteria
            : null,
      ]
    : [
        () => (pw?.UTItemSearchViewModel ? new pw.UTItemSearchViewModel()?.searchCriteria : null),
        () =>
          pw?.UTBucketedItemSearchViewModel
            ? new pw.UTBucketedItemSearchViewModel()?.searchCriteria
            : null,
        () => (pw?.UTSearchCriteriaDTO ? new pw.UTSearchCriteriaDTO() : null),
      ];

  let criteria: any = null;
  for (const make of candidates) {
    criteria = tryMake(make);
    if (criteria) break;
  }
  if (!criteria) return null;

  criteria.count = BATCH_SIZE;
  criteria.offset = offset;
  if (!forStorage) {
    if (pw?.SearchType?.PLAYER !== undefined) {
      criteria.type = pw.SearchType.PLAYER;
    } else if (!criteria.type) {
      criteria.type = 'player';
    }
    if (pw?.SearchSortType?.RATING !== undefined && !criteria.sortBy) {
      criteria.sortBy = pw.SearchSortType.RATING;
    }
    if (pw?.SearchSortOrder?.ASCENDING !== undefined && !criteria.sort) {
      criteria.sort = pw.SearchSortOrder.ASCENDING;
    }
  }
  return criteria;
}

function markEAItemPilesDirty(
  pw: any,
  piles: Array<'PURCHASED' | 'INBOX' | 'STORAGE' | 'CLUB' | 'TRANSFER'>,
  resetUnassignedRepo = false
): void {
  const fallbackCodes: Record<string, number> = {
    TRANSFER: 5,
    PURCHASED: 6,
    CLUB: 7,
    STORAGE: 11,
  };
  const repo = pw?.repositories?.Item;
  if (repo && typeof repo.setDirty === 'function') {
    for (const key of piles) {
      const code = pw?.ItemPile?.[key] ?? fallbackCodes[key];
      if (code !== undefined) {
        try {
          repo.setDirty(code);
        } catch {
          // ignore
        }
      }
    }
  }
  if (resetUnassignedRepo) {
    try {
      pw?.services?.Item?.itemDao?.itemRepo?.unassigned?.reset?.();
    } catch {
      // ignore
    }
  }
}

function isControllerViewDisconnected(ctrl: any): boolean {
  try {
    const view = safeCall(ctrl, 'getView') ?? ctrl?._view ?? ctrl?.view;
    if (!view) return false;
    const rootEl = safeCall(view, 'getRootElement') ?? view.__root ?? view._root;
    return Boolean(rootEl && rootEl.isConnected === false);
  } catch {
    return false;
  }
}

function getControllerViewModel(ctrl: any): any {
  if (!ctrl || typeof ctrl !== 'object') return null;
  const direct =
    safeCall(ctrl, 'getViewModel') ?? ctrl._viewModel ?? ctrl.viewModel ?? ctrl.viewmodel;
  if (direct && typeof direct === 'object') return direct;
  const view = safeCall(ctrl, 'getView') ?? ctrl._view ?? ctrl.view;
  if (view && typeof view === 'object') {
    const fromView =
      safeCall(view, 'getViewModel') ?? view._viewModel ?? view.viewModel ?? view.viewmodel;
    if (fromView && typeof fromView === 'object') return fromView;
  }
  return null;
}

function hasAnyFunction(obj: any, names: string[]): boolean {
  if (!obj || typeof obj !== 'object') return false;
  return names.some((n) => typeof obj[n] === 'function');
}

function isLikelyChallengeObject(ch: any): boolean {
  if (!ch || typeof ch !== 'object') return false;
  if (Array.isArray(ch.eligibilityRequirements)) return true;
  if (
    typeof ch.scoreRequirement === 'number' ||
    typeof ch.targetScore === 'number' ||
    typeof ch.requiredScore === 'number' ||
    typeof ch.scoreTarget === 'number'
  ) {
    return true;
  }
  if (
    ch.isStreamlined === true ||
    ch.isOneClick === true ||
    String(ch.challengeType ?? '').toUpperCase() === 'STREAMLINED'
  ) {
    return true;
  }
  if (
    ch.squad &&
    typeof ch.squad === 'object' &&
    (typeof ch.squad.getPlayers === 'function' || Array.isArray(ch.squad._players))
  ) {
    return true;
  }
  return false;
}

function isLikelyStreamlinedChallengeObj(ch: any): boolean {
  if (!ch || typeof ch !== 'object') return false;
  const targetNum = Number(
    ch.scoreRequirement ?? ch.targetScore ?? ch.requiredScore ?? ch.scoreTarget
  );
  return Boolean(
    ch.isStreamlined === true ||
      ch.isOneClick === true ||
      String(ch.challengeType ?? '').toUpperCase() === 'STREAMLINED' ||
      (Number.isFinite(targetNum) && targetNum > 0)
  );
}

function scoreOneClickController(ctrl: any): number {
  if (!ctrl || typeof ctrl !== 'object') return 0;
  if (safeCall(ctrl, 'isViewDisplayed') === false) return 0;
  if (isControllerViewDisconnected(ctrl)) return 0;

  const clsName = String(ctrl.className ?? ctrl.constructor?.name ?? '');
  const view = safeCall(ctrl, 'getView') ?? ctrl._view ?? ctrl.view;
  const viewClsName = String(view?.className ?? view?.constructor?.name ?? '');
  const vm = getControllerViewModel(ctrl);
  const selectFns = [
    'selectItem',
    'selectItems',
    'setSelectedItems',
    'addSelectedItem',
    'addItem',
    'toggleItemSelection',
    'toggleItem',
    'toggleSelection',
    'setItemSelected',
    'selectItemById',
    'toggleItemById',
  ];
  const stateFns = ['getSelectionLimit', 'getSelectedItems', 'getSelectedItemIds'];

  let score = 0;
  if (/OneClickSBCWorkArea|StreamlinedSBCWorkArea/i.test(clsName)) score += 12;
  else if (/OneClickSBC|StreamlinedSBC/i.test(clsName)) score += 7;
  if (/OneClickSBCWorkArea|StreamlinedSBCWorkArea/i.test(viewClsName)) score += 10;
  else if (/OneClickSBC|StreamlinedSBC/i.test(viewClsName)) score += 5;

  const vmHasSelect = hasAnyFunction(vm, selectFns);
  const ctrlHasSelect = hasAnyFunction(ctrl, [...selectFns, 'onItemSelected', 'onSelectItem']);
  const vmHasState =
    hasAnyFunction(vm, stateFns) ||
    Boolean(vm && (vm.selectedItems || vm._selectedItems || vm.selectedItemIds || vm._selectedItemIds));
  const ctrlHasState =
    hasAnyFunction(ctrl, stateFns) ||
    Boolean(ctrl.selectedItems || ctrl._selectedItems || ctrl.selectedItemIds || ctrl._selectedItemIds);

  if (vmHasSelect) score += 10;
  if (ctrlHasSelect) score += 7;
  if (vmHasState) score += 5;
  if (ctrlHasState) score += 4;

  // Avoid matching generic list controllers that only have an unrelated addItem/selectedItems
  if (score > 0 && !/OneClickSBC|StreamlinedSBC/i.test(`${clsName} ${viewClsName}`)) {
    const ch =
      ctrl._challenge ??
      ctrl.challenge ??
      ctrl._sbcChallenge ??
      vm?.challenge ??
      vm?._challenge ??
      view?.challenge;
    const hasStreamlinedHint =
      isLikelyStreamlinedChallengeObj(ch) ||
      hasAnyFunction(vm, ['getSelectionLimit']) ||
      hasAnyFunction(ctrl, ['getSelectionLimit']);
    if (!hasStreamlinedHint) return 0;
  }

  return score;
}

function collectMountedControllers(pw: any, includeViewless = false): any[] {
  const mounted: any[] = [];
  const seen = new Set<any>();

  const pushNext = (stack: any[], ctrl: any) => {
    if (ctrl && typeof ctrl === 'object' && !seen.has(ctrl)) {
      stack.push(ctrl);
    }
  };

  const traverse = (start: any) => {
    if (!start) return;
    const stack: any[] = [start];
    for (let steps = 0; stack.length && steps < 500; steps++) {
      const ctrl = stack.pop();
      if (!ctrl || seen.has(ctrl)) continue;
      seen.add(ctrl);

      const view = safeCall(ctrl, 'getView') ?? ctrl._view ?? ctrl.view;
      if (view) {
        const rootEl = safeCall(view, 'getRootElement') ?? view.__root ?? view._root;
        if (!rootEl || rootEl.isConnected !== false) {
          mounted.push(ctrl);
        }
      } else if (includeViewless && safeCall(ctrl, 'isViewDisplayed') !== false) {
        mounted.push(ctrl);
      }

      pushNext(stack, safeCall(ctrl, 'getPresentedViewController'));
      pushNext(stack, ctrl.presentedViewController);
      pushNext(stack, ctrl._presentedViewController);
      pushNext(stack, safeCall(ctrl, 'getCurrentViewController'));
      pushNext(stack, ctrl.currentViewController);
      pushNext(stack, ctrl._currentViewController);
      pushNext(stack, safeCall(ctrl, 'getCurrentController'));
      pushNext(stack, ctrl.currentController);
      pushNext(stack, ctrl._currentController);
      pushNext(stack, safeCall(ctrl, 'getTopViewController'));
      pushNext(stack, ctrl.topViewController);
      pushNext(stack, ctrl._topViewController);
      pushNext(stack, safeCall(ctrl, 'getWorkAreaController'));
      pushNext(stack, ctrl.workAreaController);
      pushNext(stack, ctrl._workAreaController);
      pushNext(stack, ctrl.workAreaViewController);
      pushNext(stack, ctrl._workAreaViewController);
      pushNext(stack, ctrl.listViewController);
      pushNext(stack, ctrl._listViewController);
      pushNext(stack, ctrl.leftController);
      pushNext(stack, ctrl._leftController);
      pushNext(stack, ctrl.rightController);
      pushNext(stack, ctrl._rightController);
      pushNext(stack, ctrl.detailViewController);
      pushNext(stack, ctrl._detailViewController);
      pushNext(stack, ctrl.contentViewController);
      pushNext(stack, ctrl._contentViewController);
      pushNext(stack, ctrl.sbcViewController);
      pushNext(stack, ctrl._sbcViewController);
      pushNext(stack, ctrl.searchViewController);
      pushNext(stack, ctrl._searchViewController);
      pushNext(stack, ctrl.clubViewController);
      pushNext(stack, ctrl._clubViewController);

      for (const list of [
        ctrl.childViewControllers,
        ctrl._childViewControllers,
        ctrl.viewControllers,
        ctrl._viewControllers,
        ctrl.subViewControllers,
        ctrl._subViewControllers,
      ]) {
        if (Array.isArray(list)) {
          for (const ch of list) pushNext(stack, ch);
        }
      }
    }
  };

  try {
    const root =
      safeCall(pw?.getAppMain?.(), 'getRootViewController') ?? pw?._appMain?._rootViewController;
    const presented = safeCall(root, 'getPresentedViewController') ?? root?.presentedViewController;
    const currentView =
      safeCall(presented, 'getCurrentViewController') ?? presented?.currentViewController;
    const active = safeCall(currentView, 'getCurrentController') ?? currentView?.currentController;

    // Prioritize the active screen branch first, then walk full tree for split/nested views
    if (active) traverse(active);
    if (root) traverse(root);
    const lastOneClick = pw?.__FC27E_LAST_ONE_CLICK_CTRL__;
    if (
      lastOneClick &&
      typeof lastOneClick === 'object' &&
      !isControllerViewDisconnected(lastOneClick) &&
      safeCall(lastOneClick, 'isViewDisplayed') !== false
    ) {
      traverse(lastOneClick);
    }
  } catch {
    // ignore
  }
  return mounted;
}

/**
 * Harvests live UTItemEntity instances directly from any currently mounted EA Pack Reveal Modal
 * (`UTStoreRevealModalListView.listRows`) or Unassigned controller (`UTUnassignedItemsViewController.viewmodel`),
 * guaranteeing 1-click Pack Organize still works even if `services.Item.requestUnassignedItems()` returns empty.
 */
function collectLiveUnassignedRawItems(pw: any): any[] {
  const results: any[] = [];
  const seenObjs = new Set<any>();
  const seenIds = new Set<number>();

  const pushRaw = (entry: any) => {
    const it = entry?.data ?? entry?._data ?? entry?._item ?? entry?.item ?? entry;
    if (!it || typeof it !== 'object') return;
    if (Array.isArray(it.listRows)) {
      for (const r of it.listRows) pushRaw(r);
      return;
    }
    if (seenObjs.has(it)) return;
    const id = Number(it.id ?? it._metaData?.id ?? 0);
    if (id > 0) {
      if (seenIds.has(id)) return;
      seenIds.add(id);
    }
    // Must look like an item entity (has id or definitionId or isPlayer)
    if (
      id <= 0 &&
      Number(it.definitionId ?? it.resourceId ?? 0) <= 0 &&
      typeof it.isPlayer !== 'function'
    ) {
      return;
    }
    seenObjs.add(it);
    results.push(it);
  };

  const pushArray = (arr: any) => {
    if (!Array.isArray(arr)) return;
    for (const el of arr) pushRaw(el);
  };

  // 1. Active Pack Reveal Modal (UTStoreRevealModalListView)
  try {
    const revealView = pw?.__FC27E_LAST_REVEAL_VIEW__;
    if (revealView) {
      const root =
        safeCall(revealView, 'getRealElement') ||
        safeCall(revealView, 'getRootElement') ||
        revealView.__root ||
        revealView.__actionContainer?.parentElement ||
        revealView.__actionContainer;
      if (!root || root.isConnected !== false) {
        pushArray(revealView.listRows);
        const vm = revealView.viewmodel ?? revealView._viewmodel ?? safeCall(revealView, 'getViewModel');
        if (vm) {
          pushArray(safeCall(vm, 'getItems') ?? vm.items ?? vm._items ?? vm._collection);
        }
      }
    }
  } catch {
    // ignore
  }

  // 2. Mounted Unassigned / Pack Reveal controllers
  try {
    for (const ctrl of collectMountedControllers(pw)) {
      const clsName = String(ctrl?.className ?? ctrl?.constructor?.name ?? '');
      const isUnassigned =
        (pw?.UTUnassignedItemsViewController && ctrl instanceof pw.UTUnassignedItemsViewController) ||
        (/UnassignedItemsViewController|StoreReveal|PackReveal/i.test(clsName) && !/Split/i.test(clsName));
      if (!isUnassigned) continue;

      const vm = ctrl.viewmodel ?? ctrl._viewmodel ?? safeCall(ctrl, 'getViewModel');
      if (vm) {
        pushArray(safeCall(vm, 'getItems') ?? vm.items ?? vm._items ?? vm._collection);
        pushArray(safeCall(vm, 'getRegularItemsSection'));
        pushArray(safeCall(vm, 'getMovableItems'));
        pushArray(safeCall(vm, 'getUntradeableDuplicates'));
        pushArray(safeCall(vm, 'getTradeableDuplicates'));
        const disc = safeCall(vm, 'getDiscardableInfo');
        pushArray(disc?.untradeableDuplicates?.entities);
        pushArray(disc?.tradeableDuplicates?.entities);
      }

      const view = safeCall(ctrl, 'getView') ?? ctrl._view;
      if (view) {
        pushArray(view.listRows);
        const sections = view.sections ?? view._sections;
        if (Array.isArray(sections)) {
          for (const sec of sections) {
            pushArray(sec?.listRows ?? sec?._listRows ?? sec?.items ?? sec?._items ?? sec?.data ?? safeCall(sec, 'getItems'));
          }
        }
      }
    }
  } catch {
    // ignore
  }

  return results;
}

export interface CardHookHandlers {
  onRenderCard: (rootEl: HTMLElement, item: NormalizedPlayerItem) => void;
  onSBCPanelReady: (containerEl: HTMLElement) => void;
  onSBCSquadUpdated?: (ratings: number[]) => void;
  onSBCHubReady?: (containerEl: HTMLElement) => void;
  onPlayerDetailReady?: (containerEl: HTMLElement, item: NormalizedPlayerItem) => void;
  onPackResultsReady?: (
    containerEl: HTMLElement,
    stats?: { totalCount?: number; duplicateCount?: number; hasItems: boolean }
  ) => void;
  onRenderSBCTile?: (rootEl: HTMLElement, setSummary: SBCSetSummary) => void;
  onPoolMutated?: (event: PoolMutationEvent) => void;
  getPackAnimationConfig?: () => {
    skipPackAnimation: boolean;
    skipPackAnimationKeepMinOvr: number;
  };
}

/**
 * Decides whether to skip EA's heavy WebGL/Canvas pack opening animation for the given pull.
 * When `skipPackAnimationKeepMinOvr > 0`, cards rated >= threshold still play the walkout animation.
 */
export function shouldSkipPackAnimation(
  rawItem: any,
  config: { skipPackAnimation?: boolean; skipPackAnimationKeepMinOvr?: number } | null | undefined
): boolean {
  if (!config?.skipPackAnimation) return false;
  const keepMinOvr = Number(config.skipPackAnimationKeepMinOvr ?? 0);
  if (keepMinOvr > 0 && rawItem && typeof rawItem === 'object') {
    const rating = Number(rawItem.rating ?? rawItem._rating ?? 0);
    if (Number.isFinite(rating) && rating >= keepMinOvr) {
      return false;
    }
  }
  return true;
}

function findMethodOwner(rootObj: any, method: string): any | null {
  let cur = rootObj;
  let depth = 0;
  while (cur && cur !== Object.prototype && depth < 6) {
    if (Object.prototype.hasOwnProperty.call(cur, method)) {
      try {
        const desc = Object.getOwnPropertyDescriptor(cur, method);
        if (desc && typeof desc.value === 'function') return cur;
      } catch {
        return null;
      }
    }
    cur = Object.getPrototypeOf(cur);
    depth += 1;
  }
  return null;
}

function discoverMethodNames(rootObj: any, pattern: RegExp): string[] {
  const names = new Set<string>();
  let cur = rootObj;
  let depth = 0;
  while (cur && cur !== Object.prototype && depth < 6) {
    for (const key of Object.getOwnPropertyNames(cur)) {
      if (key === 'constructor' || key.startsWith('__fc27eHooked_')) continue;
      if (!pattern.test(key)) continue;
      try {
        const desc = Object.getOwnPropertyDescriptor(cur, key);
        if (desc && typeof desc.value === 'function') {
          names.add(key);
        }
      } catch {
        // ignore
      }
    }
    cur = Object.getPrototypeOf(cur);
    depth += 1;
  }
  return Array.from(names);
}

function extractItemIdsFromArg(arg: any): number[] {
  const ids = new Set<number>();
  const addId = (val: unknown) => {
    const n = Number(val);
    if (Number.isFinite(n) && n > 0) ids.add(n);
  };
  const visit = (entry: any) => {
    if (entry == null) return;
    if (typeof entry === 'number') {
      addId(entry);
      return;
    }
    if (Array.isArray(entry)) {
      for (const el of entry) visit(el);
      return;
    }
    if (typeof entry === 'object') {
      addId(entry._item?.id ?? entry.item?.id ?? entry.id);
    }
  };
  visit(arg);
  return Array.from(ids);
}

function recordSavedSBCSquad(pw: any, challengeId: unknown, ids: number[]): void {
  const cleanIds = Array.from(new Set(ids.filter((n) => Number.isFinite(n) && n > 0)));
  if (!pw.__FC27E_SAVED_SBC_SQUADS__) {
    pw.__FC27E_SAVED_SBC_SQUADS__ = new Map<string, number[]>();
  }
  const store = pw.__FC27E_SAVED_SBC_SQUADS__ as Map<string, number[]>;
  const key = challengeId !== undefined && challengeId !== null ? String(challengeId) : '';
  if (cleanIds.length === 0) {
    if (key) store.delete(key);
    return;
  }
  if (key) store.set(key, cleanIds);
  store.set('__last__', cleanIds);
}

function getSavedSBCSquadIds(pw: any, challengeId?: unknown): number[] {
  const store = pw?.__FC27E_SAVED_SBC_SQUADS__ as Map<string, number[]> | undefined;
  if (!store) return [];
  const key = challengeId !== undefined && challengeId !== null ? String(challengeId) : '';
  if (key && store.has(key)) return (store.get(key) ?? []).slice();
  return (store.get('__last__') ?? []).slice();
}

function clearSavedSBCSquad(pw: any, challengeId?: unknown): void {
  const store = pw?.__FC27E_SAVED_SBC_SQUADS__ as Map<string, number[]> | undefined;
  if (!store) return;
  const key = challengeId !== undefined && challengeId !== null ? String(challengeId) : '';
  if (key) store.delete(key);
  store.delete('__last__');
}

function recordPendingSBCSubmit(pw: any, challengeId: unknown, ids: number[]): void {
  const cleanIds = Array.from(new Set(ids.filter((n) => Number.isFinite(n) && n > 0)));
  if (cleanIds.length === 0) return;
  const key = challengeId !== undefined && challengeId !== null ? String(challengeId) : '';
  pw.__FC27E_PENDING_SBC_SUBMIT__ = {
    challengeId: key,
    ids: cleanIds,
    at: Date.now(),
  };
}

function getPendingSBCSubmitIds(pw: any, challengeId?: unknown): number[] {
  const pending = pw?.__FC27E_PENDING_SBC_SUBMIT__;
  if (!pending || !Array.isArray(pending.ids)) return [];
  if (Date.now() - Number(pending.at || 0) > 15_000) return [];
  const key = challengeId !== undefined && challengeId !== null ? String(challengeId) : '';
  if (key && pending.challengeId && pending.challengeId !== key) return [];
  return pending.ids.slice();
}

function clearPendingSBCSubmit(pw: any): void {
  if (pw) pw.__FC27E_PENDING_SBC_SUBMIT__ = null;
}

function extractSquadSlotIds(squad: any): number[] {
  if (!squad || typeof squad !== 'object') return [];
  const ids = new Set<number>();
  const slotSources = [
    safeCall(squad, 'getNonBrickSlots'),
    safeCall(squad, 'getFieldPlayers'),
    safeCall(squad, 'getPlayers'),
    squad._players,
    squad.players,
  ];
  for (const slots of slotSources) {
    if (!Array.isArray(slots)) continue;
    for (const slot of slots) {
      if (!slot || typeof slot !== 'object') continue;
      if (slot.isBrick === true || safeCall(slot, 'isBrick') === true) continue;
      const slotItem = safeCall(slot, 'getItem') ?? slot._item ?? slot.item ?? slot;
      if (!slotItem || typeof slotItem !== 'object') continue;
      if (slotItem.concept === true || slotItem.isConceptPlayer === true) continue;
      if (typeof slotItem.isPlayer === 'function' && safeCall(slotItem, 'isPlayer') === false) {
        continue;
      }
      const n = Number(slotItem.id ?? slotItem._metaData?.id ?? 0);
      if (Number.isFinite(n) && n > 0) ids.add(n);
    }
  }
  return Array.from(ids);
}

/**
 * Reads the player IDs currently placed in any mounted EA Traditional or One-Click/Streamlined
 * SBC screen RIGHT BEFORE submit leaves the browser (works even if the user filled or edited
 * the SBC manually without using our plugin's Solve button).
 */
function readMountedSBCSquadIds(pw: any, targetChallengeId?: unknown): number[] {
  if (!pw) return [];
  const targetKey =
    targetChallengeId !== undefined && targetChallengeId !== null && String(targetChallengeId) !== ''
      ? String(targetChallengeId)
      : '';
  const exactIds = new Set<number>();
  const fallbackIds = new Set<number>();

  try {
    for (const ctrl of collectMountedControllers(pw)) {
      const vm = safeCall(ctrl, 'getViewModel') ?? ctrl._viewModel ?? ctrl.viewModel;
      const ch = ctrl._challenge ?? ctrl.challenge ?? ctrl._sbcChallenge ?? vm?.challenge ?? vm?._challenge;
      const chId =
        ch && (ch.id !== undefined || ch.challengeId !== undefined)
          ? String(ch.id ?? ch.challengeId)
          : '';
      const bucket = targetKey && chId === targetKey ? exactIds : fallbackIds;

      const squadCandidates = [
        ch?.squad,
        ch?._squad,
        safeCall(ch, 'getSquad'),
        ctrl._squad,
        ctrl.squad,
        safeCall(ctrl, 'getSquad'),
      ];
      for (const sq of squadCandidates) {
        for (const id of extractSquadSlotIds(sq)) bucket.add(id);
      }

      if (vm) {
        const selectedSources = [
          safeCall(vm, 'getSelectedItems'),
          vm.selectedItems,
          vm._selectedItems,
          safeCall(vm, 'getSelectedItemIds'),
          vm.selectedItemIds,
          vm._selectedItemIds,
        ];
        for (const src of selectedSources) {
          for (const id of extractItemIdsFromArg(src)) bucket.add(id);
        }
      }
    }
  } catch {
    // Never disrupt EA submit lifecycle
  }

  return exactIds.size > 0 ? Array.from(exactIds) : Array.from(fallbackIds);
}

function extractItemIdsFromPayload(payload: unknown): number[] {
  const ids = new Set<number>();
  const addId = (val: unknown) => {
    const n = Number(val);
    if (Number.isFinite(n) && n > 0) ids.add(n);
  };
  let parsed: any = payload;
  if (typeof payload === 'string') {
    const trimmed = payload.trim();
    if (!trimmed || (trimmed[0] !== '{' && trimmed[0] !== '[')) return [];
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return [];
    }
  }
  const visit = (node: any, depth: number) => {
    if (!node || depth > 5) return;
    if (Array.isArray(node)) {
      for (const el of node) visit(el, depth + 1);
      return;
    }
    if (typeof node !== 'object') return;
    if (node.itemData && typeof node.itemData === 'object') {
      addId(node.itemData.id);
    }
    if (Array.isArray(node.itemIds)) {
      for (const id of node.itemIds) addId(id);
    }
    if (Array.isArray(node.players)) {
      for (const p of node.players) {
        if (typeof p === 'number') addId(p);
        else visit(p, depth + 1);
      }
    }
    if (Array.isArray(node.squad)) {
      visit(node.squad, depth + 1);
    }
    if (Array.isArray(node.items)) {
      for (const it of node.items) {
        if (typeof it === 'number') addId(it);
        else if (it && typeof it === 'object') addId(it.id ?? it.itemData?.id);
      }
    }
    if (Array.isArray(node.removedItems)) {
      for (const it of node.removedItems) {
        if (typeof it === 'number') addId(it);
        else if (it && typeof it === 'object') addId(it.id ?? it.itemData?.id);
      }
    }
    if (Array.isArray(node.selectedItems)) {
      for (const it of node.selectedItems) {
        if (typeof it === 'number') addId(it);
        else if (it && typeof it === 'object') addId(it.id ?? it.itemData?.id);
      }
    }
  };
  visit(parsed, 0);
  return Array.from(ids);
}

function extractSubmittedPlayerIds(args: any[], pw?: any): number[] {
  const ids = new Set<number>();
  let challengeId: string | undefined;
  const addId = (val: unknown) => {
    const n = Number(val);
    if (Number.isFinite(n) && n > 0) ids.add(n);
  };

  for (const arg of args) {
    if (arg == null) continue;
    if (Array.isArray(arg)) {
      for (const id of extractItemIdsFromArg(arg)) ids.add(id);
      continue;
    }
    if (typeof arg === 'object') {
      if (challengeId === undefined && (arg.id !== undefined || arg.challengeId !== undefined)) {
        challengeId = String(arg.id ?? arg.challengeId);
      }
      for (const sq of [arg.squad, arg._squad, safeCall(arg, 'getSquad')]) {
        for (const id of extractSquadSlotIds(sq)) ids.add(id);
      }
      if (Array.isArray(arg.selectedItems)) {
        for (const id of extractItemIdsFromArg(arg.selectedItems)) ids.add(id);
      }
      if (Array.isArray(arg._selectedItems)) {
        for (const id of extractItemIdsFromArg(arg._selectedItems)) ids.add(id);
      }
      if (Array.isArray(arg.itemIds)) {
        for (const id of arg.itemIds) addId(id);
      }
    }
  }
  if (pw) {
    if (ids.size === 0) {
      for (const id of readMountedSBCSquadIds(pw, challengeId)) ids.add(id);
    }
    if (ids.size === 0) {
      for (const id of getSavedSBCSquadIds(pw, challengeId)) ids.add(id);
    }
  }
  return Array.from(ids);
}

function matchSBCSubmitUrl(
  methodRaw: unknown,
  urlRaw: unknown
): { matched: boolean; challengeId?: string } {
  const method = String(methodRaw || 'GET').toUpperCase();
  const url = String(urlRaw || '');
  if (!url || (method !== 'PUT' && method !== 'POST')) return { matched: false };
  const isSquadPath = /\/squad(?:\/|$|\?)/i.test(url);
  if (isSquadPath) return { matched: false };
  const sbcChallengeMatch = url.match(/(?:^|\/)(?:sbs|sbc)\/challenge\/(\d+)(?:\/submit)?(?:$|\?)/i);
  if (sbcChallengeMatch) return { matched: true, challengeId: sbcChallengeMatch[1] };
  const isOtherSbcSubmit =
    /(?:^|\/)(?:sbs|sbc)\/(?:[^?#]*\/)?(?:submit|complete|oneclick|streamlined|exchange)(?:\/|$|\?)/i.test(
      url
    );
  return isOtherSbcSubmit ? { matched: true } : { matched: false };
}

function emitSBCSubmitOnce(
  pw: any,
  challengeId: string | undefined,
  candidateIds: number[]
): void {
  const cleanCandidates = Array.from(
    new Set(candidateIds.filter((n) => Number.isFinite(n) && n > 0))
  );
  const resolved =
    cleanCandidates.length > 0
      ? cleanCandidates
      : getPendingSBCSubmitIds(pw, challengeId).length > 0
      ? getPendingSBCSubmitIds(pw, challengeId)
      : getSavedSBCSquadIds(pw, challengeId);
  const removedIds = Array.from(new Set(resolved.filter((n) => Number.isFinite(n) && n > 0)));

  const lastProto = pw.__FC27E_LAST_PROTO_MUTATION__;
  if (lastProto?.reason === 'sbc_submit' && Date.now() - Number(lastProto.at || 0) < 2000) {
    const extraIds = removedIds.filter((id) => !lastProto.ids?.has?.(id));
    if (extraIds.length === 0) return;
    for (const id of extraIds) lastProto.ids?.add?.(id);
    lastProto.at = Date.now();
    clearSavedSBCSquad(pw, challengeId);
    clearPendingSBCSubmit(pw);
    pw.__FC27E_HOOK_HANDLERS__?.current?.onPoolMutated?.({
      reason: 'sbc_submit',
      removedIds: extraIds,
      permanent: true,
      label: `SBC 已提交（補同步 ${extraIds.length} 張消耗卡）...`,
    });
    return;
  }

  markEAItemPilesDirty(pw, ['CLUB', 'STORAGE', 'PURCHASED', 'INBOX'], true);
  try {
    pw.services?.Club?.clubDao?.resetStatsCache?.();
  } catch {
    // ignore
  }
  clearSavedSBCSquad(pw, challengeId);
  clearPendingSBCSubmit(pw);
  pw.__FC27E_LAST_PROTO_MUTATION__ = {
    reason: 'sbc_submit',
    at: Date.now(),
    ids: new Set(removedIds),
  };
  pw.__FC27E_HOOK_HANDLERS__?.current?.onPoolMutated?.({
    reason: 'sbc_submit',
    removedIds,
    permanent: true,
    label:
      removedIds.length > 0
        ? `SBC 已提交（已讀取 ${removedIds.length} 張提交卡），正在更新本地快取...`
        : 'SBC 已提交，正在自動刷新卡池...',
  });
}

function containsAnyPlayerOrUnknown(arg: any): boolean {
  if (arg == null) return true;
  const list = Array.isArray(arg) ? arg : [arg];
  if (list.length === 0) return false;
  return list.some((entry) => {
    const item = entry?._item ?? entry?.item ?? entry;
    if (!item || typeof item !== 'object') return true;
    if (typeof item.isPlayer === 'function') {
      return Boolean(safeCall(item, 'isPlayer'));
    }
    return true;
  });
}

function attachSuccessObserver(result: any, onSuccess: (response: any) => void): void {
  if (!result) return;
  if (typeof result.observe === 'function') {
    let fired = false;
    const token = {};
    try {
      result.observe(token, (_sender: any, response: any) => {
        try {
          result.unobserve?.(token);
        } catch {
          // ignore
        }
        if (fired) return;
        fired = true;
        if (response?.success === true) {
          onSuccess(response);
        }
      });
    } catch {
      // Never disrupt EA observables
    }
    return;
  }
  if (typeof result.then === 'function') {
    result.then(
      (response: any) => {
        if (!response || response.success !== false) {
          onSuccess(response);
        }
      },
      () => {
        // ignore rejection
      }
    );
  }
}

/**
 * Idempotently hooks EA Web App view & service prototypes so re-running the Bookmarklet
 * or hot-reloading NEVER double-wraps prototypes.
 * Also observes SBC submissions, pack openings, and item pile mutations to auto-refresh the pool.
 */
export function installEAPrototypeHooks(handlersRef: { current: CardHookHandlers }): void {
  const pw = getPageWindow();
  pw.__FC27E_HOOK_HANDLERS__ = handlersRef;

  const hookOnce = (
    target: any,
    method: string,
    factory: (orig: (...args: any[]) => any) => (...args: any[]) => any
  ) => {
    const owner = findMethodOwner(target, method);
    if (!owner) return;
    const guardKey = `__fc27eHooked_${method}`;
    if (Object.prototype.hasOwnProperty.call(owner, guardKey)) return;
    Object.defineProperty(owner, guardKey, {
      value: true,
      enumerable: false,
      configurable: true,
    });
    const orig = owner[method];
    owner[method] = factory(orig);
  };

  // 1. Card rendering & SBC panel hooks
  if (pw.UTPlayerItemView?.prototype) {
    hookOnce(pw.UTPlayerItemView.prototype, 'renderItem', (orig) => function (this: any, item: any, ...rest: any[]) {
      const res = orig.call(this, item, ...rest);
      try {
        const root = this.__mainViewDiv || this.__root || this.getRootElement?.();
        if (root && item && Number(item.definitionId ?? item.id ?? 0) > 0) {
          if (typeof root.setAttribute === 'function' && Number(item.id ?? 0) > 0) {
            root.setAttribute('data-fc27e-item-id', String(item.id));
          }
          pw.__FC27E_HOOK_HANDLERS__?.current?.onRenderCard(root, normalizeEAItem(item));
        }
      } catch {
        // Never break EA rendering.
      }
      return res;
    });
  }

  if (pw.UTSquadPitchView?.prototype) {
    hookOnce(pw.UTSquadPitchView.prototype, 'setSlots', (orig) => function (this: any, slots: any, ...rest: any[]) {
      const res = orig.call(this, slots, ...rest);
      try {
        const ratings: number[] = [];
        if (Array.isArray(slots)) {
          for (let i = 0; i < Math.min(11, slots.length); i++) {
            const slot = slots[i];
            const item = safeCall(slot, 'getItem') ?? slot?._item ?? slot?.item ?? slot;
            const ovr = Number(item?.rating ?? 0);
            const isPlayerItem =
              item &&
              typeof item === 'object' &&
              !item.isBrick &&
              (typeof item.isPlayer !== 'function' || safeCall(item, 'isPlayer') !== false) &&
              Number.isFinite(ovr) &&
              ovr > 0;
            ratings.push(isPlayerItem ? ovr : 0);
          }
        }
        const views = this.getSlotViews?.() ?? [];
        views.forEach((sv: any, idx: number) => {
          const slot = slots?.[idx];
          const item = safeCall(slot, 'getItem') ?? slot?._item ?? slot?.item ?? slot;
          const slotEl = sv?.getRootElement?.();
          const cardEl =
            sv?._itemView?.__mainViewDiv ||
            sv?._itemView?.__root ||
            slotEl?.querySelector?.('.ut-item-view, .item.player') ||
            slotEl;
          if (cardEl && item && Number(item.id ?? 0) > 0 && Number(item.definitionId ?? 0) > 0) {
            if (cardEl instanceof HTMLElement) {
              cardEl.dataset.fc27ePitchCard = '1';
            }
            pw.__FC27E_HOOK_HANDLERS__?.current?.onRenderCard(cardEl, normalizeEAItem(item));
          }
        });
        if (ratings.length > 0) {
          pw.__FC27E_HOOK_HANDLERS__?.current?.onSBCSquadUpdated?.(ratings);
        }
      } catch {
        // ignore
      }
      return res;
    });
  }

  const extractRatingsFromSquadObj = (sq: any): number[] => {
    if (!sq) return [];
    const players = safeCall(sq, 'getFieldPlayers') ?? sq._players ?? sq.players;
    if (!Array.isArray(players)) return [];
    const ratings: number[] = [];
    for (let i = 0; i < Math.min(11, players.length); i++) {
      const slot = players[i];
      const item = safeCall(slot, 'getItem') ?? slot?._item ?? slot?.item ?? slot;
      const ovr = Number(item?.rating ?? 0);
      ratings.push(
        item && Number(item.id ?? 0) > 0 && Number(item.definitionId ?? 0) > 0 && ovr > 0 ? ovr : 0
      );
    }
    return ratings;
  };

  if (pw.UTSBCSquadDetailPanelView?.prototype) {
    for (const method of ['init', 'render']) {
      hookOnce(pw.UTSBCSquadDetailPanelView.prototype, method, (orig) => function (this: any, ...args: any[]) {
        const res = orig.apply(this, args);
        try {
          const root = this.getRootElement?.() || this.__root;
          if (root) {
            if (method === 'init') {
              setTimeout(() => {
                pw.__FC27E_HOOK_HANDLERS__?.current?.onSBCPanelReady(root);
              }, 50);
            } else {
              pw.__FC27E_HOOK_HANDLERS__?.current?.onSBCPanelReady(root);
            }
          }
          const sq = this._squad ?? this.squad ?? args[0]?.squad ?? args[0];
          const ratings = extractRatingsFromSquadObj(sq);
          if (ratings.length > 0) {
            pw.__FC27E_HOOK_HANDLERS__?.current?.onSBCSquadUpdated?.(ratings);
          }
        } catch {
          // ignore
        }
        return res;
      });
    }
  }

  for (const ViewCtor of [pw.UTOneClickSBCWorkAreaView, pw.UTStreamlinedSBCWorkAreaView]) {
    if (ViewCtor?.prototype) {
      for (const method of ['init', 'render', 'updateView', 'setViewModel']) {
        hookOnce(ViewCtor.prototype, method, (orig) => function (this: any, ...args: any[]) {
          const res = orig.apply(this, args);
          try {
            pw.__FC27E_LAST_ONE_CLICK_VIEW__ = this;
            const delegateCtrl =
              this._delegate ?? this.delegate ?? this._controller ?? this.controller;
            if (delegateCtrl && typeof delegateCtrl === 'object') {
              pw.__FC27E_LAST_ONE_CLICK_CTRL__ = delegateCtrl;
            }
            const root = this.getRootElement?.() || this.__root;
            if (root && (method === 'init' || method === 'render')) {
              pw.__FC27E_HOOK_HANDLERS__?.current?.onSBCPanelReady(root);
            }
          } catch {
            // ignore
          }
          return res;
        });
      }
    }
  }

  for (const CtrlCtor of [
    pw.UTOneClickSBCWorkAreaViewController,
    pw.UTOneClickSBCViewController,
    pw.UTOneClickSBCSplitViewController,
    pw.UTStreamlinedSBCWorkAreaViewController,
    pw.UTStreamlinedSBCViewController,
  ]) {
    if (CtrlCtor?.prototype) {
      for (const method of ['init', 'viewDidAppear', 'viewWillAppear', 'renderView', 'updateView']) {
        hookOnce(CtrlCtor.prototype, method, (orig) => function (this: any, ...args: any[]) {
          try {
            pw.__FC27E_LAST_ONE_CLICK_CTRL__ = this;
          } catch {
            // ignore
          }
          return orig.apply(this, args);
        });
      }
    }
  }

  for (const CtrlCtor of [pw.UTSBCSquadSplitViewController, pw.UTSBCChallengesViewController]) {
    if (CtrlCtor?.prototype) {
      hookOnce(CtrlCtor.prototype, 'initWithSBCSet', (orig) => function (this: any, ...args: any[]) {
        try {
          if (args[0] && typeof args[0] === 'object') {
            pw.__FC27E_CURRENT_SBC_SET__ = args[0];
          }
        } catch {
          // ignore
        }
        return orig.apply(this, args);
      });
    }
  }

  if (pw.UTSBCSetTileView?.prototype) {
    hookOnce(pw.UTSBCSetTileView.prototype, 'render', (orig) => function (this: any, ...args: any[]) {
      const res = orig.apply(this, args);
      try {
        const root = this.getRootElement?.() || this.__root;
        const rawSet = this.data ?? this._data ?? args[0];
        if (root && rawSet && typeof rawSet === 'object') {
          const summary = normalizeEASBCSet(rawSet, pw);
          pw.__FC27E_HOOK_HANDLERS__?.current?.onRenderSBCTile?.(root, summary);
          const hubRoot =
            root.closest?.('.ut-sbc-challenges-view, .ut-sbc-hub-view, .ut-sbc-set-list-view, .sbc-set-list') ||
            root.parentElement;
          if (hubRoot && (typeof document === 'undefined' || hubRoot !== document.body)) {
            pw.__FC27E_HOOK_HANDLERS__?.current?.onSBCHubReady?.(hubRoot as HTMLElement);
          }
        }
      } catch {
        // Never break EA SBC Hub tile rendering
      }
      return res;
    });
  }

  // 1a-ii. EA Player Detail Panel hooks (UTItemDetailsView / UTPlayerItemDetailsView / DetailPanel)
  const detailViewProtos = [
    pw.UTItemDetailsView?.prototype,
    pw.UTPlayerItemDetailsView?.prototype,
    pw.UTItemDetailsPanelView?.prototype,
  ].filter(Boolean);
  for (const proto of detailViewProtos) {
    for (const method of ['render', 'renderItem', 'setItem', 'showItemDetails']) {
      hookOnce(proto, method, (orig) => function (this: any, ...args: any[]) {
        const res = orig.apply(this, args);
        try {
          const root = this.getRootElement?.() || this.__root || this.__detailPanel;
          const rawItem =
            args[0]?.item ??
            args[0]?._item ??
            (args[0] && Number(args[0].definitionId ?? args[0].id ?? 0) > 0 ? args[0] : null) ??
            this._item ??
            this.item ??
            this.data ??
            this._data;
          if (
            root &&
            rawItem &&
            typeof rawItem === 'object' &&
            Number(rawItem.definitionId ?? rawItem.resourceId ?? 0) > 0 &&
            (typeof rawItem.isPlayer !== 'function' || safeCall(rawItem, 'isPlayer') !== false)
          ) {
            pw.__FC27E_HOOK_HANDLERS__?.current?.onPlayerDetailReady?.(
              root as HTMLElement,
              normalizeEAItem(rawItem)
            );
          }
        } catch {
          // Never break EA item details rendering
        }
        return res;
      });
    }
  }

  // 1b. Pack Results / Unassigned main-screen quick action overlay hooks
  const inspectPackStats = (
    primary: any,
    root: HTMLElement,
    secondary?: any
  ): { totalCount?: number; duplicateCount?: number; hasItems: boolean; knownEmpty: boolean } => {
    const rawList: any[] = [];
    const seen = new Set<any>();
    const addItems = (arr: any) => {
      if (!Array.isArray(arr)) return;
      for (const entry of arr) {
        const it = entry?.data ?? entry?._data ?? entry?._item ?? entry?.item ?? entry;
        if (!it || typeof it !== 'object' || seen.has(it)) continue;
        // Skip section/row wrappers that aren't actual item entities
        if (Array.isArray(it.listRows)) {
          addItems(it.listRows);
          continue;
        }
        seen.add(it);
        rawList.push(it);
      }
    };

    const sources = [primary, secondary].filter(Boolean);
    let vmLength: number | null = null;
    let sectionsLen: number | null = null;
    let listRowsLen: number | null = null;

    for (let idx = 0; idx < sources.length; idx++) {
      const src = sources[idx];
      const vm = src?.viewmodel ?? src?._viewmodel ?? safeCall(src, 'getViewModel');
      if (vm) {
        if (typeof vm.length === 'number') {
          vmLength = vmLength === null ? vm.length : Math.max(vmLength, vm.length);
        }
        addItems(safeCall(vm, 'getItems') ?? vm.items ?? vm._items ?? vm._collection);
        addItems(safeCall(vm, 'getRegularItemsSection'));
        addItems(safeCall(vm, 'getMovableItems'));
        addItems(safeCall(vm, 'getUntradeableDuplicates'));
        addItems(safeCall(vm, 'getTradeableDuplicates'));
        const disc = safeCall(vm, 'getDiscardableInfo');
        addItems(disc?.untradeableDuplicates?.entities);
        addItems(disc?.tradeableDuplicates?.entities);
      }

      if (Array.isArray(src.listRows)) {
        listRowsLen =
          listRowsLen === null ? src.listRows.length : Math.max(listRowsLen, src.listRows.length);
        addItems(src.listRows);
      }

      const sections = src.sections ?? src._sections;
      if (Array.isArray(sections)) {
        sectionsLen =
          sectionsLen === null ? sections.length : Math.max(sectionsLen, sections.length);
        for (const sec of sections) {
          addItems(
            sec?.listRows ??
              sec?._listRows ??
              sec?.items ??
              sec?._items ??
              sec?.data ??
              sec?._data ??
              safeCall(sec, 'getItems')
          );
        }
      }

      // If the primary controller's viewmodel authoritatively reports 0 items, don't read stale view.sections
      if (idx === 0 && vm && typeof vm.length === 'number' && vm.length === 0 && rawList.length === 0) {
        return {
          totalCount: 0,
          duplicateCount: 0,
          hasItems: false,
          knownEmpty: true,
        };
      }
    }

    if (rawList.length > 0) {
      const players = rawList.filter((it) =>
        typeof it.isPlayer === 'function' ? Boolean(safeCall(it, 'isPlayer')) : true
      );
      const dupCount = players.filter((it) =>
        typeof it.isDuplicate === 'function'
          ? Boolean(safeCall(it, 'isDuplicate'))
          : Boolean((Number(it.duplicateId) || 0) > 0 || it.isDuplicate === true)
      ).length;
      return {
        totalCount: players.length > 0 ? players.length : rawList.length,
        duplicateCount: players.length > 0 ? dupCount : 0,
        hasItems: true,
        knownEmpty: false,
      };
    }

    const domItems =
      typeof root?.querySelectorAll === 'function'
        ? root.querySelectorAll('.listFUTItem').length
        : 0;
    const totalCount =
      domItems > 0
        ? domItems
        : vmLength && vmLength > 0
        ? vmLength
        : listRowsLen && listRowsLen > 0
        ? listRowsLen
        : undefined;
    const hasItems = Boolean(
      (totalCount && totalCount > 0) ||
        (sectionsLen !== null && sectionsLen > 0) ||
        (listRowsLen !== null && listRowsLen > 0)
    );
    const knownEmpty =
      !hasItems &&
      domItems === 0 &&
      (vmLength === 0 || (sectionsLen === 0 && listRowsLen === null) || listRowsLen === 0);

    return {
      totalCount,
      hasItems,
      knownEmpty,
    };
  };

  const getViewRootEl = (view: any): HTMLElement | null => {
    const el =
      safeCall(view, 'getRealElement') ||
      safeCall(view, 'getRootElement') ||
      view?.__root ||
      view?.__actionContainer?.parentElement ||
      view?.__actionContainer ||
      null;
    return el && typeof el === 'object' ? (el as HTMLElement) : null;
  };

  const notifyPackContainer = (
    primary: any,
    rootEl: HTMLElement | null | undefined,
    secondary?: any,
    allowRemove = false
  ) => {
    if (!rootEl) return;
    const stats = inspectPackStats(primary, rootEl, secondary);
    if (!stats.hasItems && (!allowRemove || !stats.knownEmpty)) {
      // Never delete an already-injected bar when an intermediate/controller hook couldn't read counts
      return;
    }
    pw.__FC27E_HOOK_HANDLERS__?.current?.onPackResultsReady?.(rootEl, {
      totalCount: stats.totalCount,
      duplicateCount: stats.duplicateCount,
      hasItems: stats.hasItems,
    });
  };

  // EA Unassigned Items screen (also shown after opening packs when navigating to Unassigned)
  if (pw.UTUnassignedItemsView?.prototype) {
    hookOnce(
      pw.UTUnassignedItemsView.prototype,
      'renderSection',
      (orig) =>
        function (this: any, ...args: any[]) {
          const res = orig.apply(this, args);
          try {
            // Guard against shared base-class inheritance (never inject on Transfer List!)
            if (pw.UTUnassignedItemsView && !(this instanceof pw.UTUnassignedItemsView)) {
              return res;
            }
            const root = getViewRootEl(this);
            notifyPackContainer(this, root, res, false);
          } catch {
            // Never break EA Unassigned / Pack Result rendering
          }
          return res;
        }
    );
  }

  if (pw.UTUnassignedItemsViewController?.prototype) {
    hookOnce(
      pw.UTUnassignedItemsViewController.prototype,
      'renderView',
      (orig) =>
        function (this: any, ...args: any[]) {
          const res = orig.apply(this, args);
          try {
            if (
              pw.UTUnassignedItemsViewController &&
              !(this instanceof pw.UTUnassignedItemsViewController)
            ) {
              return res;
            }
            const view = safeCall(this, 'getView') ?? this._view;
            const root = getViewRootEl(view);
            // Inspect BOTH controller viewmodel AND view sections; only remove when definitively empty!
            notifyPackContainer(this, root, view, true);
          } catch {
            // ignore
          }
          return res;
        }
    );
  }

  const isPreviewPackContext = (viewOrCtrl: any, root?: HTMLElement | null): boolean => {
    try {
      if (
        root &&
        (root.matches?.('.ut-unassigned-view, .ut-unassigned-items-view') ||
          Boolean(root.closest?.('.ut-unassigned-view, .ut-unassigned-items-view')))
      ) {
        return false;
      }
      const candidates = [
        viewOrCtrl,
        viewOrCtrl?.viewmodel,
        viewOrCtrl?._viewmodel,
        safeCall(viewOrCtrl, 'getViewModel'),
        viewOrCtrl?.pack,
        viewOrCtrl?._pack,
        viewOrCtrl?.data,
        viewOrCtrl?._data,
      ].filter(Boolean);
      for (const obj of candidates) {
        if (
          obj.isPreview === true ||
          obj._isPreview === true ||
          obj.isPreviewPack === true ||
          obj._isPreviewPack === true ||
          (typeof obj.isPreview === 'function' && safeCall(obj, 'isPreview') === true) ||
          (typeof obj.isPreviewPack === 'function' && safeCall(obj, 'isPreviewPack') === true)
        ) {
          return true;
        }
      }
      if (root && typeof root.querySelector === 'function') {
        const rootCls = typeof root.className === 'string' ? root.className : '';
        if (/pack-?preview|preview-?pack/i.test(rootCls)) {
          return true;
        }
        const modal =
          (root.closest?.('.ea-dialog-view, .ut-store-reveal-modal, [role="dialog"]') as HTMLElement | null) ??
          root;
        // NOTE: NEVER match .currency-coins or .currency-call-to-action — regular opened packs
        // use .currency-coins for Quick Sell All / discard values! Only FC Points (.currency-points)
        // and explicit pack preview timers/views are unique to unbought Preview Packs.
        if (
          modal.querySelector(
            '.currency-points, .pack-preview-timer, .preview-timer, .ut-pack-preview-timer, .ut-store-pack-preview-view'
          )
        ) {
          return true;
        }
        const headerEl = modal.querySelector(
          'header, .ut-navigation-bar-view, .ea-dialog-view-header, .dialog-header, .title, h1, h2'
        );
        const headerText = headerEl?.textContent ?? '';
        if (/preview\s*pack|pack\s*preview|預覽組合包|预览组合包|預覽包|预览包/i.test(headerText)) {
          return true;
        }
      }
    } catch {
      // ignore
    }
    return false;
  };

  // EA Pack Opening Result Modal (UTStoreRevealModalListView uses addItems + setupFooter!)
  if (pw.UTStoreRevealModalListView?.prototype) {
    for (const method of ['setupFooter', 'addItems', 'render']) {
      hookOnce(
        pw.UTStoreRevealModalListView.prototype,
        method,
        (orig) =>
          function (this: any, ...args: any[]) {
            const res = orig.apply(this, args);
            try {
              if (
                pw.UTStoreRevealModalListView &&
                !(this instanceof pw.UTStoreRevealModalListView)
              ) {
                return res;
              }
              const root = getViewRootEl(this);
              if (root && isPreviewPackContext(this, root)) {
                pw.__FC27E_HOOK_HANDLERS__?.current?.onPackResultsReady?.(root, {
                  hasItems: false,
                });
                return res;
              }
              pw.__FC27E_LAST_REVEAL_VIEW__ = this;
              if (root) {
                const secondary =
                  method === 'addItems' && Array.isArray(args[0]) ? { listRows: args[0] } : undefined;
                const stats = inspectPackStats(this, root, secondary);
                // setupFooter often runs while listRows is still []; always inject bar and let addItems enrich counts
                const showBar = method === 'setupFooter' ? true : stats.hasItems || !stats.knownEmpty;
                pw.__FC27E_HOOK_HANDLERS__?.current?.onPackResultsReady?.(root, {
                  totalCount: stats.totalCount,
                  duplicateCount: stats.duplicateCount,
                  hasItems: showBar,
                });
              }
            } catch {
              // Never break EA Store Pack Reveal modal
            }
            return res;
          }
      );
    }
  }

  // If user loads/reloads plugin while already on Pack Results / Unassigned screen, inject immediately
  try {
    scanVisiblePackOverlay(pw.__FC27E_HOOK_HANDLERS__?.current);
  } catch {
    // ignore
  }

  // 2. SBC Submission & Save hooks (Traditional & FC 27 Streamlined / One-Click SBC)
  const sbcTargets = [pw.UTSBCService?.prototype, pw.services?.SBC].filter(Boolean);
  for (const target of sbcTargets) {
    // 2a. Track EA native saveChallenge so manual card edits in EA UI stay recorded pre-submit
    hookOnce(target, 'saveChallenge', (orig) => function (this: any, ...args: any[]) {
      try {
        const first = args[0];
        if (first && typeof first === 'object') {
          const chId =
            first.id !== undefined || first.challengeId !== undefined
              ? String(first.id ?? first.challengeId)
              : undefined;
          const sq = first.squad ?? first._squad ?? safeCall(first, 'getSquad');
          if (sq) {
            recordSavedSBCSquad(pw, chId, extractSquadSlotIds(sq));
          }
        }
      } catch {
        // ignore
      }
      return orig.apply(this, args);
    });

    // 2b. Snapshot ALL submitted player IDs BEFORE orig.apply sends the submit request
    const methods = new Set<string>([
      'submitChallenge',
      'submitStreamlinedChallenge',
      'submitOneClickChallenge',
      'submitOneClickSBC',
      'completeChallenge',
      ...discoverMethodNames(target, /^(submit|complete|exchange)/i),
    ]);
    for (const method of methods) {
      hookOnce(target, method, (orig) => function (this: any, ...args: any[]) {
        let preSubmitIds: number[] = [];
        let challengeId: string | undefined;
        try {
          const first = args[0];
          if (first && typeof first === 'object') {
            if (first.id !== undefined || first.challengeId !== undefined) {
              challengeId = String(first.id ?? first.challengeId);
            }
          } else if (typeof first === 'number' || (typeof first === 'string' && first.trim())) {
            challengeId = String(first).trim();
          }
          clearPendingSBCSubmit(pw);
          const directIds = extractSubmittedPlayerIds(args);
          const liveIds =
            directIds.length > 0 ? directIds : readMountedSBCSquadIds(pw, challengeId);
          preSubmitIds = liveIds.length > 0 ? liveIds : getSavedSBCSquadIds(pw, challengeId);
          if (preSubmitIds.length > 0) {
            recordPendingSBCSubmit(pw, challengeId, preSubmitIds);
            recordSavedSBCSquad(pw, challengeId, preSubmitIds);
          }
        } catch {
          preSubmitIds = [];
        }
        const res = orig.apply(this, args);
        attachSuccessObserver(res, () => {
          try {
            emitSBCSubmitOnce(pw, challengeId, preSubmitIds);
          } catch {
            // ignore
          }
        });
        return res;
      });
    }
  }

  // 3. Pack Animation Skip (idempotent; calls EA's own runCallback() so pack reveal never stalls)
  const readPackAnimCfg = () =>
    pw.__FC27E_HOOK_HANDLERS__?.current?.getPackAnimationConfig?.() ??
    pw.__FC27_ENHANCER__?.settings;

  if (pw.UTPackAnimationView?.prototype) {
    hookOnce(
      pw.UTPackAnimationView.prototype,
      'runAnimation',
      (orig) =>
        function (this: any, ...args: any[]) {
          if (shouldSkipPackAnimation(args[0], readPackAnimCfg())) {
            return;
          }
          return orig.apply(this, args);
        }
    );
  }

  if (pw.UTPackAnimationViewController?.prototype) {
    hookOnce(
      pw.UTPackAnimationViewController.prototype,
      'runAnimation',
      (orig) =>
        function (this: any, ...args: any[]) {
          const item = this?.presentedItem ?? this?._presentedItem ?? args[0];
          if (
            shouldSkipPackAnimation(item, readPackAnimCfg()) &&
            typeof this?.runCallback === 'function'
          ) {
            try {
              return this.runCallback();
            } catch {
              // Fall back to original animation if callback fails so pack flow never hangs
            }
          }
          return orig.apply(this, args);
        }
    );
  }

  // 3b. Pack Open / Purchase / Player Pick hooks
  const packEntityProtos = [pw.UTStorePackEntity?.prototype, pw.UTPackEntity?.prototype].filter(Boolean);
  for (const proto of packEntityProtos) {
    const methods = new Set<string>([
      'open',
      'openPack',
      'purchase',
      'purchasePack',
      ...discoverMethodNames(proto, /^(open|purchase)/i),
    ]);
    for (const method of methods) {
      hookOnce(proto, method, (orig) => function (this: any, ...args: any[]) {
        const res = orig.apply(this, args);
        attachSuccessObserver(res, () => {
          try {
            pw.__FC27E_LAST_PROTO_MUTATION__ = {
              reason: 'pack_open',
              at: Date.now(),
              ids: new Set(),
            };
            pw.__FC27E_HOOK_HANDLERS__?.current?.onPoolMutated?.({
              reason: 'pack_open',
              label: '開包完成，已標記未分配區更新',
            });
          } catch {
            // ignore
          }
        });
        return res;
      });
    }
  }

  const storeTargets = [pw.UTStoreService?.prototype, pw.services?.Store].filter(Boolean);
  for (const target of storeTargets) {
    const methods = new Set<string>([
      'openPack',
      'openMyPack',
      'openPreviewPack',
      'purchasePack',
      'purchase',
      'buyPack',
      'redeemPack',
      'claimPack',
      ...discoverMethodNames(target, /^(open.*pack|purchase|buy.*pack|redeem.*pack|claim.*pack)/i),
    ]);
    for (const method of methods) {
      hookOnce(target, method, (orig) => function (this: any, ...args: any[]) {
        const res = orig.apply(this, args);
        attachSuccessObserver(res, () => {
          try {
            pw.__FC27E_LAST_PROTO_MUTATION__ = {
              reason: 'pack_open',
              at: Date.now(),
              ids: new Set(),
            };
            pw.__FC27E_HOOK_HANDLERS__?.current?.onPoolMutated?.({
              reason: 'pack_open',
              label: '開包完成，已標記未分配區更新',
            });
          } catch {
            // ignore
          }
        });
        return res;
      });
    }
  }

  const objectiveTargets = [pw.UTObjectivesService?.prototype, pw.services?.Objectives].filter(Boolean);
  for (const target of objectiveTargets) {
    const methods = discoverMethodNames(target, /^(claim|redeem)/i);
    for (const method of methods) {
      hookOnce(target, method, (orig) => function (this: any, ...args: any[]) {
        const res = orig.apply(this, args);
        attachSuccessObserver(res, () => {
          try {
            pw.__FC27E_LAST_PROTO_MUTATION__ = {
              reason: 'pack_open',
              at: Date.now(),
              ids: new Set(),
            };
            pw.__FC27E_HOOK_HANDLERS__?.current?.onPoolMutated?.({
              reason: 'pack_open',
              label: '獎勵已領取，已標記未分配區更新',
            });
          } catch {
            // ignore
          }
        });
        return res;
      });
    }
  }

  // 4. Item pile mutation hooks (Pack claim to club/storage, quick sell, transfer list, player picks)
  const itemTargets = [pw.UTItemService?.prototype, pw.services?.Item].filter(Boolean);
  for (const target of itemTargets) {
    const packLikeItemMethods = discoverMethodNames(
      target,
      /^(open.*pack|select.*pick|claim.*pick)/i
    );
    for (const method of packLikeItemMethods) {
      hookOnce(target, method, (orig) => function (this: any, ...args: any[]) {
        const res = orig.apply(this, args);
        attachSuccessObserver(res, () => {
          try {
            pw.__FC27E_LAST_PROTO_MUTATION__ = {
              reason: 'pack_open',
              at: Date.now(),
              ids: new Set(),
            };
            pw.__FC27E_HOOK_HANDLERS__?.current?.onPoolMutated?.({
              reason: 'pack_open',
              label: '開包／選卡完成，已標記未分配區更新',
            });
          } catch {
            // ignore
          }
        });
        return res;
      });
    }

    const resolvePileDest = (rawPile: unknown): 'club' | 'storage' | 'transfer' | undefined => {
      const ItemPile = pw.ItemPile ?? pw.enums?.ItemPile ?? { CLUB: 7, TRANSFER: 5, STORAGE: 11 };
      const num = Number(rawPile);
      if (Number.isFinite(num)) {
        if (num === (ItemPile.STORAGE ?? 11)) return 'storage';
        if (num === (ItemPile.CLUB ?? 7)) return 'club';
        if (num === (ItemPile.TRANSFER ?? 5)) return 'transfer';
      }
      if (typeof rawPile === 'string') {
        const low = rawPile.toLowerCase();
        if (low.includes('storage')) return 'storage';
        if (low.includes('club')) return 'club';
        if (low.includes('transfer') || low.includes('trade')) return 'transfer';
      }
      return undefined;
    };

    const extractMovedPlayers = (
      arg: any,
      dest?: 'club' | 'storage' | 'transfer'
    ): NormalizedPlayerItem[] => {
      const list = Array.isArray(arg) ? arg : [arg];
      const moved: NormalizedPlayerItem[] = [];
      for (const entry of list) {
        const rawItem = entry?._item ?? entry?.item ?? entry;
        if (!rawItem || typeof rawItem !== 'object') continue;
        if (typeof rawItem.isPlayer === 'function' && safeCall(rawItem, 'isPlayer') === false) {
          continue;
        }
        const id = Number(rawItem.id ?? rawItem._metaData?.id ?? 0);
        const defId = Number(rawItem.definitionId ?? rawItem.resourceId ?? 0);
        if (id > 0 && defId > 0) {
          moved.push(
            normalizeEAItem(rawItem, {
              isStorage: dest === 'storage',
              isTransferList: dest === 'transfer',
            })
          );
        }
      }
      return moved;
    };

    for (const method of ['move', 'swapDuplicateWithClub']) {
      hookOnce(target, method, (orig) => function (this: any, ...args: any[]) {
        const isInternal = (Number(pw.__FC27E_INTERNAL_MOVE_DEPTH__) || 0) > 0;
        const hasPlayer = containsAnyPlayerOrUnknown(args[0]);
        const moveDestination =
          method === 'swapDuplicateWithClub' ? 'club' : resolvePileDest(args[1]);
        let movedItems: NormalizedPlayerItem[] = [];
        let removedIds: number[] = [];
        try {
          if (!isInternal && hasPlayer) {
            removedIds = extractItemIdsFromArg(args[0]);
            movedItems = extractMovedPlayers(args[0], moveDestination);
          }
        } catch {
          movedItems = [];
        }
        const res = orig.apply(this, args);
        if (!isInternal && hasPlayer) {
          attachSuccessObserver(res, () => {
            try {
              markEAItemPilesDirty(pw, ['PURCHASED', 'INBOX', 'STORAGE', 'CLUB', 'TRANSFER']);
              pw.__FC27E_HOOK_HANDLERS__?.current?.onPoolMutated?.({
                reason: 'item_move',
                removedIds: removedIds.length > 0 ? removedIds : undefined,
                movedItems: movedItems.length > 0 ? movedItems : undefined,
                moveDestination,
                permanent: false,
                label: '卡片移動完成，正在同步本地快取...',
              });
            } catch {
              // ignore
            }
          });
        }
        return res;
      });
    }

    // Redeeming coins / free packs / draft tokens only touches Unassigned — NEVER nukes Club!
    hookOnce(target, 'redeem', (orig) => function (this: any, ...args: any[]) {
      const res = orig.apply(this, args);
      attachSuccessObserver(res, () => {
        try {
          pw.__FC27E_LAST_PROTO_MUTATION__ = {
            reason: 'pack_open',
            at: Date.now(),
            ids: new Set(),
          };
          pw.__FC27E_HOOK_HANDLERS__?.current?.onPoolMutated?.({
            reason: 'pack_open',
            label: '道具已兌換，已標記未分配區更新',
          });
        } catch {
          // ignore
        }
      });
      return res;
    });

    for (const method of ['discard', 'list']) {
      hookOnce(target, method, (orig) => function (this: any, ...args: any[]) {
        const hasPlayer = containsAnyPlayerOrUnknown(args[0]);
        let removedIds: number[] = [];
        try {
          if (hasPlayer) removedIds = extractItemIdsFromArg(args[0]);
        } catch {
          removedIds = [];
        }
        const res = orig.apply(this, args);
        if (hasPlayer) {
          attachSuccessObserver(res, () => {
            try {
              pw.__FC27E_LAST_PROTO_MUTATION__ = {
                reason: 'item_discard',
                at: Date.now(),
                ids: new Set(removedIds),
              };
              pw.__FC27E_HOOK_HANDLERS__?.current?.onPoolMutated?.({
                reason: 'item_discard',
                removedIds,
                permanent: method === 'discard',
                label:
                  method === 'discard'
                    ? '卡片已棄置，正在更新本地快取...'
                    : '卡片已上架轉會市場，正在更新本地快取...',
              });
            } catch {
              // ignore
            }
          });
        }
        return res;
      });
    }
  }

  // 5. Ensure EA's native Unassigned reload always bypasses stale cached piles
  if (pw.UTUnassignedItemsViewController?.prototype) {
    hookOnce(
      pw.UTUnassignedItemsViewController.prototype,
      '_getUnassignedItems',
      (orig) =>
        function (this: any, ...args: any[]) {
          try {
            markEAItemPilesDirty(pw, ['PURCHASED', 'INBOX']);
          } catch {
            // ignore
          }
          return orig.apply(this, args);
        }
    );
  }

  // 5b. Passively track EA Squad service fetches/edits so all-squads protection stays fresh at 0 network cost
  const squadTargets = [pw.UTSquadService?.prototype, pw.services?.Squad].filter(Boolean);
  for (const target of squadTargets) {
    for (const method of ['requestSquads', 'requestSquad', 'requestActiveSquad']) {
      hookOnce(target, method, (orig) => function (this: any, ...args: any[]) {
        const obs = orig.apply(this, args);
        if (obs && typeof obs.observe === 'function') {
          obs.observe(this, (_sender: any, response: any) => {
            try {
              const raw = response?.response ?? response?.data ?? response;
              const explicitId =
                method === 'requestSquad' && Number(args[0]) > 0
                  ? String(args[0])
                  : method === 'requestActiveSquad'
                  ? 'active'
                  : undefined;
              captureSquadsFromPayload(pw, raw, {
                explicitSquadId: explicitId,
                pruneMissing: method === 'requestSquads',
              });
            } catch {
              // ignore
            }
          });
        }
        return obs;
      });
    }
    for (const method of ['saveSquad', 'setActiveSquad', 'deleteSquad']) {
      hookOnce(target, method, (orig) => function (this: any, ...args: any[]) {
        try {
          if (method === 'deleteSquad') {
            const delId = Number(args[0]?.id ?? args[0] ?? 0);
            if (delId > 0) {
              const store = getCapturedSquadStore(pw);
              store.bySquadId.delete(String(delId));
              store.knownIds.delete(delId);
            }
            pw.__FC27E_SQUADS_DIRTY_AT__ = Date.now();
          } else {
            captureSquadsFromPayload(pw, args[0], { markDirty: true });
          }
        } catch {
          // ignore
        }
        return orig.apply(this, args);
      });
    }
  }

  // 6. Passive read-only XHR/fetch observer (fallback when EA lazy-loads or renames SBC/Pack/Squad service methods)
  const capturePreSubmitIdsForHttp = (
    methodRaw: unknown,
    urlRaw: unknown,
    reqBody: unknown
  ): number[] => {
    try {
      const sbcMatch = matchSBCSubmitUrl(methodRaw, urlRaw);
      if (!sbcMatch.matched) return [];
      const fromBody = extractItemIdsFromPayload(reqBody);
      const fromMounted = readMountedSBCSquadIds(pw, sbcMatch.challengeId);
      const fromPending = getPendingSBCSubmitIds(pw, sbcMatch.challengeId);
      const captured =
        fromBody.length > 0
          ? fromBody
          : fromMounted.length > 0
          ? fromMounted
          : fromPending.length > 0
          ? fromPending
          : getSavedSBCSquadIds(pw, sbcMatch.challengeId);
      if (captured.length > 0) {
        recordPendingSBCSubmit(pw, sbcMatch.challengeId, captured);
      }
      return captured;
    } catch {
      return [];
    }
  };

  const handleObservedHttpSuccess = (
    methodRaw: string,
    urlRaw: string,
    reqBody: unknown,
    resText?: string,
    preSubmitIds: number[] = []
  ) => {
    const method = String(methodRaw || 'GET').toUpperCase();
    const url = String(urlRaw || '');
    if (!url || method === 'HEAD' || method === 'OPTIONS') return;

    // 6.0 Passively capture Club Squad endpoints (/squad/list, /squad/{id}, /squad/active; excludes /sbs/!)
    const clubSquadMatch = isClubSquadUrl(url);
    if (clubSquadMatch.matched) {
      if (method === 'DELETE' && clubSquadMatch.squadId) {
        const store = getCapturedSquadStore(pw);
        store.bySquadId.delete(clubSquadMatch.squadId);
        const numId = Number(clubSquadMatch.squadId);
        if (Number.isFinite(numId) && numId > 0) store.knownIds.delete(numId);
        pw.__FC27E_SQUADS_DIRTY_AT__ = Date.now();
        return;
      }
      const isMutation = method === 'PUT' || method === 'POST';
      if (resText) {
        captureSquadsFromPayload(pw, resText, {
          explicitSquadId: clubSquadMatch.squadId,
          pruneMissing: Boolean(clubSquadMatch.isList),
          markDirty: isMutation,
        });
      }
      if (isMutation && reqBody) {
        captureSquadsFromPayload(pw, reqBody, {
          explicitSquadId: clubSquadMatch.squadId,
          markDirty: true,
        });
      }
      return;
    }

    if (method === 'GET') return;

    // 6a. Track SBC draft squad saves so empty-body SBC submit PUTs still know every submitted player ID
    const squadSaveMatch = url.match(/(?:^|\/)(?:sbs|sbc)\/challenge\/(\d+)\/squad(?:$|\?)/i);
    if (squadSaveMatch && (method === 'PUT' || method === 'POST')) {
      const savedIds = extractItemIdsFromPayload(reqBody);
      recordSavedSBCSquad(pw, squadSaveMatch[1], savedIds);
      return;
    }

    // 6b. Detect SBC Submit (Traditional PUT /sbs/challenge/{id}, or Streamlined/One-Click submit)
    const sbcMatch = matchSBCSubmitUrl(method, url);
    if (sbcMatch.matched) {
      const reqIds = [...preSubmitIds, ...extractItemIdsFromPayload(reqBody)];
      // Only fall back to resText when request/mounted snapshot had no IDs (never tombstone SBC reward items!)
      const candidateIds =
        reqIds.length > 0 ? reqIds : extractItemIdsFromPayload(resText);
      emitSBCSubmitOnce(pw, sbcMatch.challengeId, candidateIds);
      return;
    }

    // 6c. Detect Pack Open / Purchase fallback
    if (
      method === 'POST' &&
      /(?:^|\/)(?:purchased\/items|store\/[^?#]*pack|packs?\/)/i.test(url)
    ) {
      const lastProto = pw.__FC27E_LAST_PROTO_MUTATION__;
      if (lastProto?.reason === 'pack_open' && Date.now() - Number(lastProto.at || 0) < 1500) {
        return;
      }
      markEAItemPilesDirty(pw, ['PURCHASED', 'INBOX'], true);
      pw.__FC27E_LAST_PROTO_MUTATION__ = { reason: 'pack_open', at: Date.now(), ids: new Set() };
      pw.__FC27E_HOOK_HANDLERS__?.current?.onPoolMutated?.({
        reason: 'pack_open',
        label: '開包完成，已標記未分配區更新',
      });
      return;
    }

    // 6d. Detect DELETE /item/{ids} discard fallback
    if (method === 'DELETE' && /(?:^|\/)item(?:\/|\?|$)/i.test(url)) {
      const match = url.match(/(?:\/item\/|itemIds=)([\d,]+)/i);
      const removedIds = match
        ? match[1]
            .split(',')
            .map(Number)
            .filter((n) => Number.isFinite(n) && n > 0)
        : [];
      const lastProto = pw.__FC27E_LAST_PROTO_MUTATION__;
      if (lastProto?.reason === 'item_discard' && Date.now() - Number(lastProto.at || 0) < 1500) {
        return;
      }
      pw.__FC27E_LAST_PROTO_MUTATION__ = {
        reason: 'item_discard',
        at: Date.now(),
        ids: new Set(removedIds),
      };
      pw.__FC27E_HOOK_HANDLERS__?.current?.onPoolMutated?.({
        reason: 'item_discard',
        removedIds,
        label: '卡片已移除，正在更新本地快取...',
      });
    }
  };

  if (
    pw.XMLHttpRequest?.prototype &&
    !Object.prototype.hasOwnProperty.call(pw.XMLHttpRequest.prototype, '__fc27eHooked_xhr')
  ) {
    Object.defineProperty(pw.XMLHttpRequest.prototype, '__fc27eHooked_xhr', {
      value: true,
      enumerable: false,
      configurable: true,
    });
    const origOpen = pw.XMLHttpRequest.prototype.open;
    const origSend = pw.XMLHttpRequest.prototype.send;
    pw.XMLHttpRequest.prototype.open = function (this: any, ...args: any[]) {
      this.__fc27eMethod = args[0];
      this.__fc27eUrl = typeof args[1] === 'string' ? args[1] : String(args[1] ?? '');
      return (origOpen as (...a: any[]) => any).apply(this, args);
    };
    pw.XMLHttpRequest.prototype.send = function (this: any, body?: any) {
      const method = this.__fc27eMethod;
      const url = this.__fc27eUrl;
      const reqBody = body;
      const upperMethod = String(method || 'GET').toUpperCase();
      const shouldObserve = upperMethod !== 'GET' || isClubSquadUrl(url).matched;
      // Read the exact cards on screen BEFORE the SBC submit request leaves the browser
      const preSubmitIds = capturePreSubmitIdsForHttp(method, url, reqBody);
      if (shouldObserve && typeof this.addEventListener === 'function' && url) {
        this.addEventListener(
          'load',
          () => {
            try {
              if (this.status >= 200 && this.status < 300) {
                const canReadText = !this.responseType || this.responseType === 'text';
                const resText =
                  canReadText && typeof this.responseText === 'string'
                    ? this.responseText
                    : undefined;
                handleObservedHttpSuccess(method, url, reqBody, resText, preSubmitIds);
              }
            } catch {
              // Never interfere with EA XHR callbacks
            }
          },
          { once: true }
        );
      }
      return origSend.call(this, body);
    };
  }

  if (
    typeof pw.fetch === 'function' &&
    !Object.prototype.hasOwnProperty.call(pw, '__fc27eHooked_fetch')
  ) {
    Object.defineProperty(pw, '__fc27eHooked_fetch', {
      value: true,
      enumerable: false,
      configurable: true,
    });
    const origFetch = pw.fetch.bind(pw);
    pw.fetch = function (input: any, init?: any) {
      const url =
        typeof input === 'string'
          ? input
          : typeof input?.url === 'string'
          ? input.url
          : String(input ?? '');
      const method = String(init?.method ?? input?.method ?? 'GET').toUpperCase();
      const reqBody = init?.body;
      const shouldObserve = method !== 'GET' || isClubSquadUrl(url).matched;
      // Read the exact cards on screen BEFORE fetch sends the SBC submit request
      const preSubmitIds = capturePreSubmitIdsForHttp(method, url, reqBody);
      const promise = origFetch(input, init);
      if (promise && typeof promise.then === 'function' && shouldObserve) {
        promise.then(
          (resp: any) => {
            try {
              if (resp && resp.ok) {
                const cloned = typeof resp.clone === 'function' ? resp.clone() : null;
                if (cloned && typeof cloned.text === 'function') {
                  cloned.text().then(
                    (txt: string) =>
                      handleObservedHttpSuccess(method, url, reqBody, txt, preSubmitIds),
                    () => handleObservedHttpSuccess(method, url, reqBody, undefined, preSubmitIds)
                  );
                } else {
                  handleObservedHttpSuccess(method, url, reqBody, undefined, preSubmitIds);
                }
              }
            } catch {
              // ignore
            }
          },
          () => {
            // ignore network error
          }
        );
      }
      return promise;
    };
  }
}

/**
 * Scans currently mounted EA Unassigned / Pack Reveal controllers AND visible DOM pack containers
 * as a rock-solid fallback for lazy-loaded views or hot-reloads while already viewing pack results.
 */
export function scanVisiblePackOverlay(handlers?: CardHookHandlers): void {
  if (!handlers?.onPackResultsReady) return;
  const pw = getPageWindow();

  const extractStatsFromObj = (
    primary: any,
    root: HTMLElement,
    secondary?: any
  ): { totalCount?: number; duplicateCount?: number; hasItems: boolean } => {
    const rawList: any[] = [];
    const seen = new Set<any>();
    const add = (arr: any) => {
      if (!Array.isArray(arr)) return;
      for (const entry of arr) {
        const it = entry?.data ?? entry?._data ?? entry?._item ?? entry?.item ?? entry;
        if (!it || typeof it !== 'object' || seen.has(it)) continue;
        if (Array.isArray(it.listRows)) {
          add(it.listRows);
          continue;
        }
        seen.add(it);
        rawList.push(it);
      }
    };
    for (const src of [primary, secondary].filter(Boolean)) {
      const vm = src?.viewmodel ?? src?._viewmodel ?? safeCall(src, 'getViewModel');
      if (vm) {
        add(safeCall(vm, 'getItems') ?? vm.items ?? vm._items ?? vm._collection);
        add(safeCall(vm, 'getRegularItemsSection'));
        add(safeCall(vm, 'getMovableItems'));
        add(safeCall(vm, 'getUntradeableDuplicates'));
        add(safeCall(vm, 'getTradeableDuplicates'));
      }
      if (Array.isArray(src.listRows)) add(src.listRows);
      const sections = src.sections ?? src._sections;
      if (Array.isArray(sections)) {
        for (const sec of sections) {
          add(sec?.listRows ?? sec?.items ?? sec?.data ?? safeCall(sec, 'getItems'));
        }
      }
    }
    if (rawList.length > 0) {
      const players = rawList.filter((it) =>
        typeof it.isPlayer === 'function' ? Boolean(safeCall(it, 'isPlayer')) : true
      );
      const dupCount = players.filter((it) =>
        typeof it.isDuplicate === 'function'
          ? Boolean(safeCall(it, 'isDuplicate'))
          : Boolean((Number(it.duplicateId) || 0) > 0 || it.isDuplicate === true)
      ).length;
      return {
        totalCount: players.length > 0 ? players.length : rawList.length,
        duplicateCount: players.length > 0 ? dupCount : 0,
        hasItems: true,
      };
    }
    const domItems =
      typeof root?.querySelectorAll === 'function'
        ? root.querySelectorAll('.listFUTItem').length
        : 0;
    return {
      totalCount: domItems > 0 ? domItems : undefined,
      hasItems: domItems > 0,
    };
  };

  const handledRoots = new Set<HTMLElement>();

  // 1. Check active Pack Reveal Modal view if mounted
  try {
    const revealView = pw.__FC27E_LAST_REVEAL_VIEW__;
    if (revealView) {
      const root =
        safeCall(revealView, 'getRealElement') ||
        safeCall(revealView, 'getRootElement') ||
        revealView.__root ||
        revealView.__actionContainer?.parentElement ||
        revealView.__actionContainer;
      if (root && root.isConnected !== false) {
        const stats = extractStatsFromObj(revealView, root);
        if (stats.hasItems) {
          handledRoots.add(root);
          handlers.onPackResultsReady(root, stats);
        }
      }
    }
  } catch {
    // ignore
  }

  // 2. Check mounted EA Unassigned / Pack Reveal controllers
  try {
    for (const ctrl of collectMountedControllers(pw)) {
      const clsName = String(ctrl?.className ?? ctrl?.constructor?.name ?? '');
      const isUnassigned =
        (pw.UTUnassignedItemsViewController && ctrl instanceof pw.UTUnassignedItemsViewController) ||
        (/UnassignedItemsViewController|StoreReveal/i.test(clsName) && !/Split/i.test(clsName));
      if (!isUnassigned) continue;
      const view = safeCall(ctrl, 'getView') ?? ctrl._view;
      if (
        ctrl?.isPreview === true ||
        ctrl?._isPreview === true ||
        ctrl?.isPreviewPack === true ||
        view?.isPreview === true ||
        view?._isPreview === true ||
        view?.isPreviewPack === true
      ) {
        continue;
      }
      const root =
        safeCall(view, 'getRealElement') ||
        safeCall(view, 'getRootElement') ||
        view?.__root;
      if (!root || root.isConnected === false || handledRoots.has(root)) continue;
      const stats = extractStatsFromObj(ctrl, root, view);
      if (stats.hasItems) {
        handledRoots.add(root);
        handlers.onPackResultsReady(root, stats);
      }
    }
  } catch {
    // ignore
  }

  // 3. DOM fallback for EA Pack Reveal / Unassigned views (even if EA renames classes or lazy-loads chunks)
  if (typeof document === 'undefined') return;
  try {
    const selectors = [
      '.ut-store-reveal-modal-list-view',
      '.ut-unassigned-items-view',
      '.ut-unassigned-view',
    ];
    for (const sel of selectors) {
      document.querySelectorAll<HTMLElement>(sel).forEach((el) => {
        if (!el || el.isConnected === false) return;
        const overlapsHandled = Array.from(handledRoots).some(
          (r) => r === el || r.contains?.(el) || el.contains?.(r)
        );
        if (overlapsHandled || el.querySelector('.fc27e-inline-pack-bar')) {
          handledRoots.add(el);
          return;
        }
        const domCount = el.querySelectorAll('.listFUTItem').length;
        if (domCount > 0) {
          handledRoots.add(el);
          handlers.onPackResultsReady?.(el, {
            totalCount: domCount,
            hasItems: true,
          });
        }
      });
    }
  } catch {
    // ignore
  }
}

