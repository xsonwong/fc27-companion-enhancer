import type { NormalizedPlayerItem, PluginSettings } from '../types';
import { calcSquadRating } from './eaMath';
import { getProtectionReason, type LockManager } from './protection';
import { getRawCoinPrice } from './sbcSolverTraditional';

export type FodderBucketKey =
  | '<=74'
  | '75-80'
  | '81'
  | '82'
  | '83'
  | '84'
  | '85'
  | '86'
  | '87'
  | '88'
  | '89'
  | '90'
  | '91+';

export const FODDER_BUCKET_ORDER: FodderBucketKey[] = [
  '<=74',
  '75-80',
  '81',
  '82',
  '83',
  '84',
  '85',
  '86',
  '87',
  '88',
  '89',
  '90',
  '91+',
];

export interface FodderBucketStats {
  bucket: FodderBucketKey;
  total: number;
  unlocked: number;
  lockedOrProtected: number;
  club: number;
  storage: number;
  unassigned: number;
  transfer: number;
  duplicates: number;
  estimatedValue: number;
}

export interface SquadReadiness {
  targetRating: number;
  possibleSquads: number;
}

export type FodderRarityFilter = 'standard_gsb' | 'common_only';

export interface FodderAnalysisReport {
  rarityFilter: FodderRarityFilter;
  totalCards: number;
  totalUnlocked: number;
  totalProtected: number;
  totalDuplicates: number;
  totalStorage: number;
  totalUnassigned: number;
  totalTransfer: number;
  excludedLoans: number;
  excludedNonMatchingRarity: number;
  totalEstimatedValue: number;
  buckets: FodderBucketStats[];
  squadReadiness: SquadReadiness[];
}

export function isLoanPlayer(
  item: Pick<NormalizedPlayerItem, 'loans' | 'isTimeLimited'>
): boolean {
  return item.loans >= 0 || item.isTimeLimited;
}

/**
 * Standard Gold / Silver / Bronze cards (Common + Rare, rarityId 0 or 1),
 * excluding all Special / TOTW / Promo / Icon / Hero / Holographic / EVO / SBC / OBJ / SP cards.
 */
export function isStandardGoldSilverBronze(
  item: Pick<
    NormalizedPlayerItem,
    'quality' | 'rarityId' | 'isSpecial' | 'isIcon' | 'isHero' | 'holographic' | 'sourceTag'
  >
): boolean {
  if (item.quality === 'special') return false;
  if (item.isSpecial || item.isIcon || item.isHero) return false;
  if (item.rarityId !== 0 && item.rarityId !== 1) return false;
  if (item.holographic !== 'none') return false;
  if (
    item.sourceTag === 'EVO' ||
    item.sourceTag === 'SBC' ||
    item.sourceTag === 'OBJ' ||
    item.sourceTag === 'SP'
  ) {
    return false;
  }
  return true;
}

/**
 * Strictly Common Gold / Silver / Bronze cards (rarityId === 0 only; also excludes Rare).
 */
export function isCommonGoldSilverBronze(
  item: Pick<
    NormalizedPlayerItem,
    'quality' | 'rarityId' | 'isSpecial' | 'isIcon' | 'isHero' | 'holographic' | 'sourceTag'
  >
): boolean {
  return item.rarityId === 0 && isStandardGoldSilverBronze(item);
}

export function getFodderBucket(rating: number): FodderBucketKey {
  if (rating <= 74) return '<=74';
  if (rating <= 80) return '75-80';
  if (rating <= 90) return String(rating) as FodderBucketKey;
  return '91+';
}

function estimateBuildableSquads(unlockedRatings: number[], targetRating: number): number {
  const pool = [...unlockedRatings].sort((a, b) => a - b);
  let built = 0;

  while (pool.length >= 11) {
    // Pick a greedy 11-card mix around targetRating - 1 .. targetRating + 2
    const chosenIndices: number[] = [];
    const chosenRatings: number[] = [];

    // First pick cards near targetRating
    for (let i = 0; i < pool.length && chosenRatings.length < 11; i++) {
      if (pool[i] >= targetRating - 2) {
        chosenIndices.push(i);
        chosenRatings.push(pool[i]);
      }
    }

    // Fill remaining from highest available
    for (let i = pool.length - 1; i >= 0 && chosenRatings.length < 11; i--) {
      if (!chosenIndices.includes(i)) {
        chosenIndices.push(i);
        chosenRatings.push(pool[i]);
      }
    }

    if (chosenRatings.length < 11 || calcSquadRating(chosenRatings) < targetRating) {
      // Try top 11 outright to see if still achievable
      if (pool.length < 11) break;
      const topRatings = pool.slice(pool.length - 11);
      if (calcSquadRating(topRatings) < targetRating) break;
      pool.splice(pool.length - 11, 11);
      built += 1;
      continue;
    }

    // Remove chosen indices descending
    chosenIndices.sort((a, b) => b - a);
    for (const idx of chosenIndices) pool.splice(idx, 1);
    built += 1;
  }

  return built;
}

export function analyzeFodderInventory(
  allItems: NormalizedPlayerItem[],
  lockManager: LockManager,
  settings: PluginSettings,
  activeSquadIds: Set<number>,
  options: { rarityFilter?: FodderRarityFilter } = {}
): FodderAnalysisReport {
  const rarityFilter: FodderRarityFilter = options.rarityFilter ?? 'standard_gsb';
  const bucketMap = new Map<FodderBucketKey, FodderBucketStats>();
  for (const key of FODDER_BUCKET_ORDER) {
    bucketMap.set(key, {
      bucket: key,
      total: 0,
      unlocked: 0,
      lockedOrProtected: 0,
      club: 0,
      storage: 0,
      unassigned: 0,
      transfer: 0,
      duplicates: 0,
      estimatedValue: 0,
    });
  }

  let totalCards = 0;
  let totalUnlocked = 0;
  let totalProtected = 0;
  let totalDuplicates = 0;
  let totalStorage = 0;
  let totalUnassigned = 0;
  let totalTransfer = 0;
  let excludedLoans = 0;
  let excludedNonMatchingRarity = 0;
  let totalEstimatedValue = 0;
  const unlockedRatings: number[] = [];

  for (const item of allItems) {
    if (item.concept) continue;
    if (isLoanPlayer(item)) {
      excludedLoans += 1;
      continue;
    }
    const matchesRarity =
      rarityFilter === 'common_only'
        ? isCommonGoldSilverBronze(item)
        : isStandardGoldSilverBronze(item);
    if (!matchesRarity) {
      excludedNonMatchingRarity += 1;
      continue;
    }

    const key = getFodderBucket(item.rating);
    const stat = bucketMap.get(key)!;
    const isProtected = Boolean(
      getProtectionReason(item, settings.protection, lockManager, activeSquadIds)
    );
    const val = getRawCoinPrice(item);

    totalCards += 1;
    stat.total += 1;
    stat.estimatedValue += val;
    totalEstimatedValue += val;

    if (isProtected) {
      stat.lockedOrProtected += 1;
      totalProtected += 1;
    } else {
      stat.unlocked += 1;
      totalUnlocked += 1;
      unlockedRatings.push(item.rating);
    }

    if (item.isDuplicate) {
      stat.duplicates += 1;
      totalDuplicates += 1;
    }
    if (item.isTransferList) {
      stat.transfer += 1;
      totalTransfer += 1;
    } else if (item.isStorage) {
      stat.storage += 1;
      totalStorage += 1;
    } else if (item.isUnassigned) {
      stat.unassigned += 1;
      totalUnassigned += 1;
    } else {
      stat.club += 1;
    }
  }

  const squadReadiness: SquadReadiness[] = [84, 85, 86, 87, 88].map((targetRating) => ({
    targetRating,
    possibleSquads: estimateBuildableSquads(unlockedRatings, targetRating),
  }));

  return {
    rarityFilter,
    totalCards,
    totalUnlocked,
    totalProtected,
    totalDuplicates,
    totalStorage,
    totalUnassigned,
    totalTransfer,
    excludedLoans,
    excludedNonMatchingRarity,
    totalEstimatedValue,
    buckets: FODDER_BUCKET_ORDER.map((k) => bucketMap.get(k)!),
    squadReadiness,
  };
}
