import type {
  ConstraintDetail,
  ConstraintEvaluation,
  NormalizedPlayerItem,
  PlayerSourceScope,
  PluginSettings,
  RequirementScope,
  SBCPlanId,
  SBCRequirement,
  SBCRequirementTerm,
  SlotReplacementCandidate,
  SolverProgress,
  TraditionalSBCChallenge,
  TraditionalSBCPlan,
  TraditionalSolveResult,
} from '../types';
import { estimateFodderFloorPrice } from './cardEnhancer';
import {
  calcChemistry,
  calcSquadRating,
  calcSquadRatingDecimal,
  calcStreamlinedItemScore,
  isPlayerInPosition,
} from './eaMath';
import { getProtectionReason, type LockManager } from './protection';

/** EA ItemRatingTier: 1 = Bronze (<=64), 2 = Silver (65-74), 3 = Gold (>=75, including specials) */
export function getItemRatingTier(item: Pick<NormalizedPlayerItem, 'rating' | 'ratingTier'>): number {
  if (typeof item.ratingTier === 'number' && item.ratingTier >= 1 && item.ratingTier <= 3) {
    return item.ratingTier;
  }
  if (item.rating <= 64) return 1;
  if (item.rating <= 74) return 2;
  return 3;
}

const TIER_LABELS: Record<number, string> = {
  1: '銅卡 (Bronze)',
  2: '銀卡 (Silver)',
  3: '金卡 (Gold)',
};

function satisfiesScope(actual: number, target: number, scope: RequirementScope): boolean {
  if (scope === 'GREATER') return actual >= target;
  if (scope === 'LOWER') return actual <= target;
  return actual === target;
}

function qualityRankFromVal(v: number | string): number {
  if (typeof v === 'string') {
    const low = v.toLowerCase();
    if (low === 'bronze') return 1;
    if (low === 'silver') return 2;
    if (low === 'gold') return 3;
    return Number(v) || 0;
  }
  return v;
}

function scopeLabel(scope: RequirementScope): string {
  if (scope === 'GREATER') return '≥';
  if (scope === 'LOWER') return '≤';
  return '=';
}

function numericValueList(vals: (number | string)[]): number[] {
  return vals
    .map((v) => Number(v))
    .filter((n) => Number.isFinite(n) && n !== -1);
}

/**
 * Checks whether a single player satisfies an atomic player-level term
 * (used for combined EA requirements and squad-wide pre-filtering).
 */
function playerMatchesTerm(
  player: NormalizedPlayerItem,
  term: SBCRequirementTerm,
  scopeForQuality: RequirementScope = 'EXACT',
  playerChem?: number
): boolean {
  const nums = numericValueList(term.eligibilityValues);
  const first = nums[0] ?? 0;
  switch (term.requirementKey) {
    case 'PLAYER_QUALITY': {
      const targetTier = qualityRankFromVal(term.eligibilityValues[0] ?? 0);
      return satisfiesScope(getItemRatingTier(player), targetTier, scopeForQuality);
    }
    case 'PLAYER_LEVEL': {
      const targetRanks = term.eligibilityValues.map(qualityRankFromVal);
      return targetRanks.includes(getItemRatingTier(player));
    }
    case 'PLAYER_MIN_OVR':
      return player.rating >= first;
    case 'PLAYER_MAX_OVR':
      return player.rating <= first;
    case 'PLAYER_EXACT_OVR':
      return player.rating === first;
    case 'PLAYER_RARITY':
      return nums.includes(player.rarityId);
    case 'PLAYER_RARITY_GROUP':
      return player.groups.some((g) => nums.includes(g));
    case 'CLUB_ID':
      return nums.includes(player.teamId) || nums.includes(player.normalizedClubId);
    case 'LEAGUE_ID':
      return nums.includes(player.leagueId);
    case 'NATION_ID':
      return nums.includes(player.nationId);
    case 'PLAYER_TRADABILITY':
      // EA: 1 = Untradeable, 0 = Tradeable
      return first === 1 ? !player.isTradeable : player.isTradeable;
    case 'FIRST_OWNER_PLAYERS_COUNT':
      return Boolean(player.isFirstOwner);
    case 'LEGEND_COUNT':
      return player.isIcon;
    case 'ALL_PLAYERS_CHEMISTRY_POINTS':
      return playerChem !== undefined ? playerChem >= first : true;
    default:
      return true;
  }
}

/**
 * In EA's UTSBCEligibilityDTO, `count === -1` (or `count <= 0`) on player-level constraints
 * like `PLAYER_QUALITY` means "ALL non-brick players in the squad".
 */
function resolveRequiredCount(rawCount: number | undefined, requiredSlots: number): {
  effectiveCount: number;
  isAllSquad: boolean;
} {
  if (typeof rawCount !== 'number' || !Number.isFinite(rawCount) || rawCount < 0) {
    return { effectiveCount: requiredSlots, isAllSquad: true };
  }
  return { effectiveCount: rawCount, isAllSquad: rawCount >= requiredSlots && requiredSlots > 0 };
}

export function evaluateConstraints(
  squad: (NormalizedPlayerItem | null)[],
  formation: string[],
  brickIndices: number[],
  constraints: SBCRequirement[],
  eligibilityOperation: 'AND' | 'OR' = 'AND'
): ConstraintEvaluation {
  const brickSet = new Set(brickIndices);
  const requiredFreeSlots: number[] = [];
  const activePlayers: NormalizedPlayerItem[] = [];
  const activeSlotIndices: number[] = [];
  const ratingsForCalc: number[] = new Array(11).fill(0);

  for (let i = 0; i < 11; i++) {
    const pos = formation[i] ?? 'ANY';
    if (brickSet.has(i) || pos === 'BRICK') continue;
    requiredFreeSlots.push(i);
    const p = squad[i];
    if (p) {
      activePlayers.push(p);
      activeSlotIndices.push(i);
      ratingsForCalc[i] = p.rating;
    }
  }

  const requiredSlots = requiredFreeSlots.length;
  const ratingDetail = calcSquadRatingDecimal(ratingsForCalc);
  const squadRating = ratingDetail.integerRating;
  const { totalChem, playerChems } = calcChemistry(squad, formation);
  const details: ConstraintDetail[] = [];

  const allFilled = activePlayers.length >= requiredSlots;
  let passedCount = 0;
  let feasibilityScore = allFilled ? 10 : activePlayers.length * 0.8;

  for (const req of constraints) {
    const key = req.requirementKey;
    const scope = req.scope;
    const rawCount = req.count;
    const nums = numericValueList(req.eligibilityValues);
    const firstNum = nums[0] ?? 0;
    let passed = true;
    let actual: number | string = 0;
    let target = '';
    let message = '';

    // Combined EA requirement (multiple terms must hold simultaneously on the same N players)
    if (Array.isArray(req.terms) && req.terms.length > 1) {
      const { effectiveCount } = resolveRequiredCount(rawCount, requiredSlots);
      const cnt = activePlayers.filter((p, idx) => {
        const slotChem = playerChems[activeSlotIndices[idx]] ?? 0;
        return req.terms!.every((t) => playerMatchesTerm(p, t, scope, slotChem));
      }).length;
      actual = cnt;
      target = `${scopeLabel(scope)} ${effectiveCount} 位`;
      passed = satisfiesScope(cnt, effectiveCount, scope);
      if (!passed) feasibilityScore -= Math.abs(cnt - effectiveCount) * 1.8;
      message = req.label ? `${req.label}（${cnt}/${effectiveCount}）` : `組合條件 ${cnt} (${target})`;
    } else {
      switch (key) {
        case 'PLAYER_COUNT':
        case 'PLAYERS_IN_SQUAD': {
          const t = (firstNum > 0 ? firstNum : rawCount > 0 ? rawCount : requiredSlots);
          actual = activePlayers.length;
          target = `${scopeLabel(scope)} ${t}`;
          passed = satisfiesScope(activePlayers.length, t, scope);
          if (!passed) feasibilityScore -= Math.abs(activePlayers.length - t) * 2.5;
          message = `陣容人數 ${actual} (${target})`;
          break;
        }
        case 'TEAM_RATING': {
          actual = squadRating;
          target = `${scopeLabel(scope)} ${firstNum}`;
          passed = satisfiesScope(squadRating, firstNum, scope);
          if (!passed) {
            const diff =
              scope === 'GREATER'
                ? Math.max(0, firstNum - squadRating)
                : scope === 'LOWER'
                ? Math.max(0, squadRating - firstNum)
                : Math.abs(squadRating - firstNum);
            feasibilityScore -= diff * 2.5;
          }
          message = `球隊評分 ${actual} (${target})`;
          break;
        }
        case 'TEAM_STAR_RATING': {
          // EA half-star units (e.g. 8 = 4.0 stars, 10 = 5.0 stars); approximate from squad rating
          const stars =
            squadRating >= 85 ? 10 : squadRating >= 80 ? 9 : squadRating >= 75 ? 8 : squadRating >= 70 ? 7 : squadRating >= 65 ? 6 : 5;
          actual = stars / 2;
          target = `${scopeLabel(scope)} ${firstNum / 2}★`;
          passed = satisfiesScope(stars, firstNum, scope);
          if (!passed) feasibilityScore -= Math.abs(stars - firstNum) * 1.5;
          message = `球隊星級 ${actual}★ (${target})`;
          break;
        }
        case 'CHEMISTRY_POINTS': {
          actual = totalChem;
          target = `${scopeLabel(scope)} ${firstNum}`;
          passed = satisfiesScope(totalChem, firstNum, scope);
          if (!passed) {
            const diff =
              scope === 'GREATER'
                ? Math.max(0, firstNum - totalChem)
                : scope === 'LOWER'
                ? Math.max(0, totalChem - firstNum)
                : Math.abs(totalChem - firstNum);
            feasibilityScore -= diff * 0.9;
          }
          message = `球隊化學 ${actual} (${target})`;
          break;
        }
        case 'ALL_PLAYERS_CHEMISTRY_POINTS': {
          const minC =
            requiredFreeSlots.length > 0
              ? Math.min(...requiredFreeSlots.map((idx) => (squad[idx] ? playerChems[idx] : 0)))
              : 0;
          const maxC =
            requiredFreeSlots.length > 0
              ? Math.max(...requiredFreeSlots.map((idx) => (squad[idx] ? playerChems[idx] : 0)))
              : 0;
          actual = `${minC}–${maxC}`;
          target = `每位 ${scopeLabel(scope)} ${firstNum}`;
          passed =
            allFilled &&
            requiredFreeSlots.every((idx) => satisfiesScope(playerChems[idx] ?? 0, firstNum, scope));
          if (!passed) {
            let deficit = 0;
            for (const idx of requiredFreeSlots) {
              const c = squad[idx] ? playerChems[idx] : 0;
              if (!satisfiesScope(c, firstNum, scope)) deficit += Math.abs(firstNum - c) + 0.5;
            }
            feasibilityScore -= deficit;
          }
          message = `單人化學 ${actual} (${target})`;
          break;
        }
        case 'PLAYER_MIN_OVR': {
          const { effectiveCount } = resolveRequiredCount(rawCount, requiredSlots);
          const cnt = activePlayers.filter((p) => p.rating >= firstNum).length;
          actual = cnt;
          target = `${scopeLabel(scope)} ${effectiveCount} 位 ≥${firstNum}`;
          passed = satisfiesScope(cnt, effectiveCount, scope);
          if (!passed) feasibilityScore -= Math.abs(cnt - effectiveCount) * 1.6;
          message = `評分≥${firstNum}: ${cnt}/${effectiveCount} 位`;
          break;
        }
        case 'PLAYER_MAX_OVR': {
          const { effectiveCount } = resolveRequiredCount(rawCount, requiredSlots);
          const cnt = activePlayers.filter((p) => p.rating <= firstNum).length;
          actual = cnt;
          target = `${scopeLabel(scope)} ${effectiveCount} 位 ≤${firstNum}`;
          passed = satisfiesScope(cnt, effectiveCount, scope);
          if (!passed) feasibilityScore -= Math.abs(cnt - effectiveCount) * 1.6;
          message = `評分≤${firstNum}: ${cnt}/${effectiveCount} 位`;
          break;
        }
        case 'PLAYER_EXACT_OVR': {
          const { effectiveCount } = resolveRequiredCount(rawCount, requiredSlots);
          const cnt = activePlayers.filter((p) => p.rating === firstNum).length;
          actual = cnt;
          target = `${scopeLabel(scope)} ${effectiveCount} 位 =${firstNum}`;
          passed = satisfiesScope(cnt, effectiveCount, scope);
          if (!passed) feasibilityScore -= Math.abs(cnt - effectiveCount) * 1.6;
          message = `評分=${firstNum}: ${cnt}/${effectiveCount} 位`;
          break;
        }
        case 'PLAYER_QUALITY': {
          // Crucial EA rule: PLAYER_QUALITY uses scope on the tier (Min. Gold => tier >= 3),
          // and count === -1 means EVERY non-brick player in the squad must match!
          const targetTier = qualityRankFromVal(req.eligibilityValues[0] ?? 0);
          const { effectiveCount, isAllSquad } = resolveRequiredCount(rawCount, requiredSlots);
          const cnt = activePlayers.filter((p) =>
            satisfiesScope(getItemRatingTier(p), targetTier, scope)
          ).length;
          actual = cnt;
          const tierStr = TIER_LABELS[targetTier] ?? `Tier ${targetTier}`;
          target = isAllSquad
            ? `全員 ${scopeLabel(scope)} ${tierStr}`
            : `≥ ${effectiveCount} 位 (${scopeLabel(scope)} ${tierStr})`;
          passed = isAllSquad ? allFilled && cnt === requiredSlots : cnt >= effectiveCount;
          if (!passed) {
            const need = isAllSquad ? requiredSlots : effectiveCount;
            feasibilityScore -= Math.max(1, need - cnt) * 3.0;
          }
          message = `品質要求 ${scopeLabel(scope)} ${tierStr}: ${cnt}/${isAllSquad ? requiredSlots : effectiveCount} 位`;
          break;
        }
        case 'PLAYER_LEVEL': {
          const targetRanks = req.eligibilityValues.map(qualityRankFromVal);
          const { effectiveCount, isAllSquad } = resolveRequiredCount(rawCount, requiredSlots);
          const cnt = activePlayers.filter((p) =>
            targetRanks.includes(getItemRatingTier(p))
          ).length;
          actual = cnt;
          target = isAllSquad ? `全員 (${requiredSlots} 位)` : `${scopeLabel(scope)} ${effectiveCount} 位`;
          passed = isAllSquad
            ? allFilled && cnt === requiredSlots
            : satisfiesScope(cnt, effectiveCount, scope);
          if (!passed) {
            feasibilityScore -= Math.max(1, Math.abs(cnt - effectiveCount)) * 2.2;
          }
          message = `卡階級要求: ${cnt}/${effectiveCount} 位`;
          break;
        }
        case 'PLAYER_RARITY': {
          const { effectiveCount, isAllSquad } = resolveRequiredCount(rawCount, requiredSlots);
          const cnt = activePlayers.filter((p) => nums.includes(p.rarityId)).length;
          actual = cnt;
          target = `${scopeLabel(scope)} ${effectiveCount} 位`;
          passed = isAllSquad
            ? allFilled && cnt === requiredSlots
            : satisfiesScope(cnt, effectiveCount, scope);
          if (!passed) feasibilityScore -= Math.abs(cnt - effectiveCount) * 1.8;
          message = `指定卡種: ${cnt}/${effectiveCount} 位`;
          break;
        }
        case 'PLAYER_RARITY_GROUP': {
          const { effectiveCount, isAllSquad } = resolveRequiredCount(rawCount, requiredSlots);
          const cnt = activePlayers.filter((p) =>
            p.groups.some((g) => nums.includes(g))
          ).length;
          actual = cnt;
          target = `${scopeLabel(scope)} ${effectiveCount} 位`;
          passed = isAllSquad
            ? allFilled && cnt === requiredSlots
            : satisfiesScope(cnt, effectiveCount, scope);
          if (!passed) feasibilityScore -= Math.abs(cnt - effectiveCount) * 1.8;
          message = `指定卡組: ${cnt}/${effectiveCount} 位`;
          break;
        }
        case 'SAME_CLUB_COUNT': {
          const counts = new Map<number, number>();
          for (const p of activePlayers) {
            const k = p.normalizedClubId || p.teamId;
            counts.set(k, (counts.get(k) ?? 0) + 1);
          }
          const maxSame = counts.size > 0 ? Math.max(...counts.values()) : 0;
          actual = maxSame;
          target = `${scopeLabel(scope)} ${firstNum}`;
          passed = activePlayers.length > 0 && satisfiesScope(maxSame, firstNum, scope);
          if (!passed) feasibilityScore -= Math.abs(maxSame - firstNum) * 1.6;
          message = `同球會最多 ${maxSame} 人 (${target})`;
          break;
        }
        case 'SAME_LEAGUE_COUNT': {
          const counts = new Map<number, number>();
          for (const p of activePlayers) {
            counts.set(p.leagueId, (counts.get(p.leagueId) ?? 0) + 1);
          }
          const maxSame = counts.size > 0 ? Math.max(...counts.values()) : 0;
          actual = maxSame;
          target = `${scopeLabel(scope)} ${firstNum}`;
          passed = activePlayers.length > 0 && satisfiesScope(maxSame, firstNum, scope);
          if (!passed) feasibilityScore -= Math.abs(maxSame - firstNum) * 1.6;
          message = `同聯賽最多 ${maxSame} 人 (${target})`;
          break;
        }
        case 'SAME_NATION_COUNT': {
          const counts = new Map<number, number>();
          for (const p of activePlayers) {
            counts.set(p.nationId, (counts.get(p.nationId) ?? 0) + 1);
          }
          const maxSame = counts.size > 0 ? Math.max(...counts.values()) : 0;
          actual = maxSame;
          target = `${scopeLabel(scope)} ${firstNum}`;
          passed = activePlayers.length > 0 && satisfiesScope(maxSame, firstNum, scope);
          if (!passed) feasibilityScore -= Math.abs(maxSame - firstNum) * 1.6;
          message = `同國籍最多 ${maxSame} 人 (${target})`;
          break;
        }
        case 'CLUB_COUNT': {
          const uniq = new Set(activePlayers.map((p) => p.normalizedClubId || p.teamId)).size;
          actual = uniq;
          target = `${scopeLabel(scope)} ${firstNum}`;
          passed = satisfiesScope(uniq, firstNum, scope);
          if (!passed) feasibilityScore -= Math.abs(uniq - firstNum) * 1.4;
          message = `不同球會數 ${uniq} (${target})`;
          break;
        }
        case 'LEAGUE_COUNT': {
          const uniq = new Set(activePlayers.map((p) => p.leagueId)).size;
          actual = uniq;
          target = `${scopeLabel(scope)} ${firstNum}`;
          passed = satisfiesScope(uniq, firstNum, scope);
          if (!passed) feasibilityScore -= Math.abs(uniq - firstNum) * 1.4;
          message = `不同聯賽數 ${uniq} (${target})`;
          break;
        }
        case 'NATION_COUNT': {
          const uniq = new Set(activePlayers.map((p) => p.nationId)).size;
          actual = uniq;
          target = `${scopeLabel(scope)} ${firstNum}`;
          passed = satisfiesScope(uniq, firstNum, scope);
          if (!passed) feasibilityScore -= Math.abs(uniq - firstNum) * 1.4;
          message = `不同國籍數 ${uniq} (${target})`;
          break;
        }
        case 'CLUB_ID': {
          const { effectiveCount, isAllSquad } = resolveRequiredCount(rawCount, requiredSlots);
          const cnt = activePlayers.filter(
            (p) => nums.includes(p.teamId) || nums.includes(p.normalizedClubId)
          ).length;
          actual = cnt;
          target = `${scopeLabel(scope)} ${effectiveCount} 位`;
          passed = isAllSquad
            ? allFilled && cnt === requiredSlots
            : satisfiesScope(cnt, effectiveCount, scope);
          if (!passed) feasibilityScore -= Math.abs(cnt - effectiveCount) * 1.6;
          message = `指定球會球員 ${cnt}/${effectiveCount} 位`;
          break;
        }
        case 'LEAGUE_ID': {
          const { effectiveCount, isAllSquad } = resolveRequiredCount(rawCount, requiredSlots);
          const cnt = activePlayers.filter((p) => nums.includes(p.leagueId)).length;
          actual = cnt;
          target = `${scopeLabel(scope)} ${effectiveCount} 位`;
          passed = isAllSquad
            ? allFilled && cnt === requiredSlots
            : satisfiesScope(cnt, effectiveCount, scope);
          if (!passed) feasibilityScore -= Math.abs(cnt - effectiveCount) * 1.6;
          message = `指定聯賽球員 ${cnt}/${effectiveCount} 位`;
          break;
        }
        case 'NATION_ID': {
          const { effectiveCount, isAllSquad } = resolveRequiredCount(rawCount, requiredSlots);
          const cnt = activePlayers.filter((p) => nums.includes(p.nationId)).length;
          actual = cnt;
          target = `${scopeLabel(scope)} ${effectiveCount} 位`;
          passed = isAllSquad
            ? allFilled && cnt === requiredSlots
            : satisfiesScope(cnt, effectiveCount, scope);
          if (!passed) feasibilityScore -= Math.abs(cnt - effectiveCount) * 1.6;
          message = `指定國籍球員 ${cnt}/${effectiveCount} 位`;
          break;
        }
        case 'FIRST_OWNER_PLAYERS_COUNT': {
          const t = firstNum > 0 ? firstNum : resolveRequiredCount(rawCount, requiredSlots).effectiveCount;
          const cnt = activePlayers.filter((p) => p.isFirstOwner).length;
          actual = cnt;
          target = `${scopeLabel(scope)} ${t} 位`;
          passed = satisfiesScope(cnt, t, scope);
          if (!passed) feasibilityScore -= Math.abs(cnt - t) * 1.6;
          message = `一手球員 ${cnt}/${t} 位`;
          break;
        }
        case 'PLAYER_TRADABILITY': {
          const { effectiveCount } = resolveRequiredCount(rawCount, requiredSlots);
          const cnt = activePlayers.filter((p) =>
            firstNum === 1 ? !p.isTradeable : p.isTradeable
          ).length;
          actual = cnt;
          target = `${scopeLabel(scope)} ${effectiveCount} 位`;
          passed = satisfiesScope(cnt, effectiveCount, scope);
          if (!passed) feasibilityScore -= Math.abs(cnt - effectiveCount) * 1.6;
          message = `${firstNum === 1 ? '不可交易' : '可交易'}球員 ${cnt}/${effectiveCount} 位`;
          break;
        }
        case 'LEGEND_COUNT': {
          const t = firstNum > 0 ? firstNum : resolveRequiredCount(rawCount, requiredSlots).effectiveCount;
          const cnt = activePlayers.filter((p) => p.isIcon).length;
          actual = cnt;
          target = `${scopeLabel(scope)} ${t} 位`;
          passed = satisfiesScope(cnt, t, scope);
          if (!passed) feasibilityScore -= Math.abs(cnt - t) * 1.6;
          message = `傳奇球員 ${cnt}/${t} 位`;
          break;
        }
        default: {
          message = req.label || key;
          actual = 'N/A';
          target = '-';
          break;
        }
      }
    }

    if (passed) {
      passedCount += 1;
      feasibilityScore += 2.0;
    }

    details.push({
      requirement: req,
      passed,
      actual,
      target,
      message: req.label ? `${req.label}（${actual}）` : message,
    });
  }

  const valid =
    allFilled &&
    (constraints.length === 0 ||
      (eligibilityOperation === 'OR' ? passedCount > 0 : passedCount === constraints.length));
  if (valid) {
    feasibilityScore += 100;
  }

  return {
    valid,
    passedCount,
    totalCount: constraints.length,
    feasibilityScore,
    squadRating,
    decimalRating: ratingDetail.decimalRating,
    pointsToNextRating: ratingDetail.pointsToNext,
    totalChem,
    playerChems,
    details,
  };
}

/**
 * Pre-filters the candidate pool for squad-wide constraints (count === -1 or count === requiredSlots)
 * when eligibilityOperation === 'AND', preventing ineligible cards from ever being chosen.
 */
function preFilterSquadWideConstraints(
  pool: NormalizedPlayerItem[],
  constraints: SBCRequirement[],
  requiredSlots: number,
  eligibilityOperation: 'AND' | 'OR'
): NormalizedPlayerItem[] {
  if (eligibilityOperation === 'OR') return pool;

  let filtered = pool;
  for (const req of constraints) {
    const isCombined = Array.isArray(req.terms) && req.terms.length > 1;
    const { isAllSquad } = resolveRequiredCount(req.count, requiredSlots);
    if (!isAllSquad) continue;

    if (isCombined) {
      if (req.scope === 'GREATER' || req.scope === 'EXACT') {
        filtered = filtered.filter((p) =>
          req.terms!.every((t) => playerMatchesTerm(p, t, req.scope))
        );
      }
      continue;
    }

    if (req.requirementKey === 'PLAYER_QUALITY') {
      const targetTier = qualityRankFromVal(req.eligibilityValues[0] ?? 0);
      filtered = filtered.filter((p) =>
        satisfiesScope(getItemRatingTier(p), targetTier, req.scope)
      );
    } else if (
      (req.scope === 'GREATER' || req.scope === 'EXACT') &&
      [
        'PLAYER_LEVEL',
        'PLAYER_MIN_OVR',
        'PLAYER_MAX_OVR',
        'PLAYER_EXACT_OVR',
        'PLAYER_RARITY',
        'PLAYER_RARITY_GROUP',
        'CLUB_ID',
        'LEAGUE_ID',
        'NATION_ID',
        'PLAYER_TRADABILITY',
      ].includes(req.requirementKey)
    ) {
      filtered = filtered.filter((p) =>
        playerMatchesTerm(
          p,
          { requirementKey: req.requirementKey, eligibilityValues: req.eligibilityValues },
          req.scope
        )
      );
    }
  }
  return filtered;
}

export function getRawCoinPrice(item: NormalizedPlayerItem): number {
  if (item.marketPrice !== null && item.marketPrice > 0) return item.marketPrice;
  return estimateFodderFloorPrice(item.rating, item.quality, item.isSpecial);
}

export type SolverCostStrategy = 'default' | 'min_streamlined_score' | 'transfer_first';

export function countTransferListSlotsFreed(
  items: (NormalizedPlayerItem | null | undefined)[]
): { direct: number; dupUnblock: number; total: number } {
  let dupUnblock = 0;
  for (const p of items) {
    if (!p || p.isTransferList) continue;
    if (p.hasTransferListDuplicate) {
      dupUnblock += 1;
    }
  }
  return { direct: 0, dupUnblock, total: dupUnblock };
}

/**
 * Effective solver cost favors untradeable duplicates, Club players whose duplicate is waiting
 * on Transfer List (so submitting the Club copy lets the user send the Transfer List copy back
 * to Club after submit), SBC storage, and unassigned items while preserving high-value tradeable
 * cards. Transfer List items themselves are NEVER directly eligible for SBCs.
 * Under `min_streamlined_score`, minimizes total FC 27 Streamlined SBC score sacrificed.
 * Under `transfer_first`, aggressively prioritizes Club players that unblock Transfer List slots.
 */
export function computeEffectiveSolverCost(
  item: NormalizedPlayerItem,
  settings: PluginSettings,
  costStrategy: SolverCostStrategy = 'default'
): number {
  const basePrice = getRawCoinPrice(item);
  const isTlDupUnblock = Boolean(!item.isTransferList && item.hasTransferListDuplicate);

  if (costStrategy === 'min_streamlined_score') {
    const sbsScore = calcStreamlinedItemScore(item);
    // Strictly minimize total FC 27 Streamlined score first; use narrow ±1.2% scope/coin tie-breaks
    // so we never sacrifice extra Streamlined points just for a tie-break.
    const scopeTieBreak =
      settings.preferTransferList && isTlDupUnblock
        ? 0.986
        : item.isStorage || item.isDuplicate
        ? 0.991
        : !item.isTradeable
        ? 0.996
        : 1.004;
    return Math.max(1, Math.round(sbsScore * 1000 * scopeTieBreak + Math.min(basePrice, 50_000) * 0.005));
  }

  if (costStrategy === 'transfer_first') {
    let multiplier = 1.0;
    if (isTlDupUnblock && !item.isTradeable) multiplier = 0.08;
    else if (isTlDupUnblock) multiplier = 0.1;
    else if (!item.isTradeable && item.isDuplicate) multiplier = 0.25;
    else if (item.isStorage) multiplier = 0.55;
    else if (item.isUnassigned) multiplier = 0.6;
    else if (!item.isTradeable) multiplier = 0.9;
    else multiplier = 1.45;
    return Math.max(1, Math.round(basePrice * multiplier + item.rating * 5));
  }

  let multiplier = 1.0;

  if (settings.preferTransferList && isTlDupUnblock) {
    if (!item.isTradeable && item.isDuplicate) multiplier = 0.12;
    else if (!item.isTradeable) multiplier = 0.16;
    else multiplier = 0.22;
  } else if (settings.preferStorageAndDuplicates) {
    if (!item.isTradeable && item.isDuplicate) multiplier = 0.15;
    else if (item.isStorage) multiplier = 0.35;
    else if (item.isUnassigned) multiplier = 0.4;
    else if (!item.isTradeable) multiplier = 0.75;
    else multiplier = 1.35;
  } else {
    multiplier = item.isTradeable ? 1.1 : 0.9;
  }

  return Math.max(1, Math.round(basePrice * multiplier + item.rating * 5));
}

function getDedupKey(item: NormalizedPlayerItem): number {
  return item.baseId || item.definitionId;
}

function computeSquadCost(
  squad: (NormalizedPlayerItem | null)[],
  fixedIndices: Set<number>,
  costMap: Map<number, number>
): number {
  let sum = 0;
  for (let i = 0; i < 11; i++) {
    if (fixedIndices.has(i)) continue;
    const p = squad[i];
    if (p) sum += costMap.get(p.id) ?? 15_000_000;
  }
  return sum;
}

function buildSeedSquad(
  mode: 'target_ovr' | 'chem_cluster' | 'cheapest',
  formation: string[],
  freeSlots: number[],
  fixedSquad: (NormalizedPlayerItem | null)[],
  pool: NormalizedPlayerItem[],
  targetOvr: number,
  costMap: Map<number, number>,
  dominantLeague: number | null,
  dominantNation: number | null
): (NormalizedPlayerItem | null)[] {
  const squad = fixedSquad.slice(0, 11);
  while (squad.length < 11) squad.push(null);

  const usedBaseIds = new Set<number>();
  for (const p of squad) {
    if (p) usedBaseIds.add(getDedupKey(p));
  }

  for (const slotIdx of freeSlots) {
    const slotPos = formation[slotIdx] ?? 'ANY';
    const candidates = pool.filter((p) => !usedBaseIds.has(getDedupKey(p)));
    if (candidates.length === 0) break;

    candidates.sort((a, b) => {
      const aInPos = isPlayerInPosition(a, slotPos) ? 1 : 0;
      const bInPos = isPlayerInPosition(b, slotPos) ? 1 : 0;
      if (mode === 'chem_cluster') {
        const aLink =
          (dominantLeague && a.leagueId === dominantLeague ? 2 : 0) +
          (dominantNation && a.nationId === dominantNation ? 1 : 0) +
          aInPos * 3;
        const bLink =
          (dominantLeague && b.leagueId === dominantLeague ? 2 : 0) +
          (dominantNation && b.nationId === dominantNation ? 1 : 0) +
          bInPos * 3;
        if (bLink !== aLink) return bLink - aLink;
      } else if (mode === 'target_ovr') {
        if (bInPos !== aInPos) return bInPos - aInPos;
        const da = Math.abs(a.rating - targetOvr);
        const db = Math.abs(b.rating - targetOvr);
        if (da !== db) return da - db;
      } else {
        if (bInPos !== aInPos) return bInPos - aInPos;
      }
      return (costMap.get(a.id) ?? 0) - (costMap.get(b.id) ?? 0);
    });

    const chosen = candidates[0];
    squad[slotIdx] = chosen;
    usedBaseIds.add(getDedupKey(chosen));
  }

  return squad;
}

function summarizeUsedScopes(
  squad: (NormalizedPlayerItem | null)[],
  fixedIndices: Set<number>
): Record<PlayerSourceScope | 'duplicate', number> {
  const summary: Record<PlayerSourceScope | 'duplicate', number> = {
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
    if (p.isDuplicate) summary.duplicate += 1;
    if (p.isTransferList || p.freedFromTransferList) summary.transfer += 1;
    else if (p.isStorage) summary.storage += 1;
    else if (p.isUnassigned) summary.unassigned += 1;
    else summary.club += 1;
  }
  return summary;
}

const yieldToBrowser = () => new Promise<void>((r) => setTimeout(r, 0));

function createTraditionalSolverSession(
  challenge: TraditionalSBCChallenge,
  candidatePool: NormalizedPlayerItem[],
  lockManager: LockManager,
  settings: PluginSettings,
  activeSquadIds: Set<number>,
  costStrategy: SolverCostStrategy = 'default'
) {
  const start = Date.now();
  const warnings: string[] = [];
  const eligibilityOp = challenge.eligibilityOperation ?? 'AND';

  const formation = challenge.formation.slice(0, 11);
  while (formation.length < 11) formation.push('ANY');

  const brickSet = new Set(challenge.brickIndices);
  for (let i = 0; i < 11; i++) {
    if (formation[i] === 'BRICK') brickSet.add(i);
  }

  // Keep existing brick/locked players fixed in place
  const baseSquad: (NormalizedPlayerItem | null)[] = new Array(11).fill(null);
  const fixedIndices = new Set<number>(brickSet);
  const fixedBaseIds = new Set<number>();

  for (let i = 0; i < 11; i++) {
    if (brickSet.has(i)) {
      const existing = challenge.existingPlayers[i];
      if (existing) {
        baseSquad[i] = existing;
        fixedBaseIds.add(getDedupKey(existing));
      }
      continue;
    }
    const existing = challenge.existingPlayers[i];
    if (existing && lockManager.isLocked(existing)) {
      baseSquad[i] = existing;
      fixedIndices.add(i);
      fixedBaseIds.add(getDedupKey(existing));
    }
  }

  const freeSlots: number[] = [];
  for (let i = 0; i < 11; i++) {
    if (!fixedIndices.has(i)) freeSlots.push(i);
  }
  const requiredSlots = 11 - brickSet.size;

  // Filter protected cards & deduplicate by baseId keeping cheapest effective cost
  const costMap = new Map<number, number>();
  const bestByBaseId = new Map<number, NormalizedPlayerItem>();

  for (const item of candidatePool) {
    if (item.isTransferList) continue;
    const baseKey = getDedupKey(item);
    if (fixedBaseIds.has(baseKey)) continue;
    const reason = getProtectionReason(item, settings.protection, lockManager, activeSquadIds);
    if (reason) continue;

    const effCost = computeEffectiveSolverCost(item, settings, costStrategy);
    costMap.set(item.id, effCost);

    const prev = bestByBaseId.get(baseKey);
    if (!prev || effCost < (costMap.get(prev.id) ?? Infinity)) {
      bestByBaseId.set(baseKey, item);
    }
  }

  const rawPool = Array.from(bestByBaseId.values());
  const pool = preFilterSquadWideConstraints(
    rawPool,
    challenge.constraints,
    requiredSlots,
    eligibilityOp
  );

  if (pool.length < freeSlots.length) {
    warnings.push(
      `符合此 SBC 條件嘅可用球員唔夠（有 ${pool.length} 位，需要 ${freeSlots.length} 位）`
    );
  }

  const ratingReq = challenge.constraints.find((c) => c.requirementKey === 'TEAM_RATING');
  const targetOvr = ratingReq ? Number(ratingReq.eligibilityValues[0]) || 82 : 76;

  const leagueFreq = new Map<number, number>();
  const nationFreq = new Map<number, number>();
  for (const p of pool) {
    leagueFreq.set(p.leagueId, (leagueFreq.get(p.leagueId) ?? 0) + 1);
    nationFreq.set(p.nationId, (nationFreq.get(p.nationId) ?? 0) + 1);
  }
  const dominantLeague =
    leagueFreq.size > 0
      ? [...leagueFreq.entries()].sort((a, b) => b[1] - a[1])[0][0]
      : null;
  const dominantNation =
    nationFreq.size > 0
      ? [...nationFreq.entries()].sort((a, b) => b[1] - a[1])[0][0]
      : null;

  let rngState = 133742;
  const rand = () => {
    rngState = (rngState * 1664525 + 1013904223) >>> 0;
    return rngState / 0x100000000;
  };

  let bestSquad = baseSquad.slice();
  let bestEval = evaluateConstraints(
    bestSquad,
    formation,
    [...brickSet],
    challenge.constraints,
    eligibilityOp
  );
  let bestCost = computeSquadCost(bestSquad, fixedIndices, costMap);

  const isBetter = (
    candEval: ConstraintEvaluation,
    candCost: number,
    refEval: ConstraintEvaluation,
    refCost: number
  ): boolean => {
    if (candEval.valid && !refEval.valid) return true;
    if (!candEval.valid && refEval.valid) return false;
    if (candEval.valid && refEval.valid) return candCost < refCost;
    if (Math.abs(candEval.feasibilityScore - refEval.feasibilityScore) > 1e-6) {
      return candEval.feasibilityScore > refEval.feasibilityScore;
    }
    return candCost < refCost;
  };

  const seeds: ('cheapest' | 'target_ovr' | 'chem_cluster')[] = [
    'cheapest',
    'target_ovr',
    'chem_cluster',
  ];
  const restarts = Math.max(seeds.length, settings.solverRestarts || 4);
  const maxIterPerRestart = Math.max(400, Math.min(settings.solverMaxIterations || 5000, 6000));

  const slotCandidates = new Map<number, NormalizedPlayerItem[]>();
  for (const s of freeSlots) {
    const pos = formation[s] ?? 'ANY';
    const inPos = pool.filter((p) => isPlayerInPosition(p, pos));
    const list =
      inPos.length > 0 ? [...inPos, ...pool.filter((p) => !isPlayerInPosition(p, pos))] : pool;
    slotCandidates.set(s, list);
  }

  const runSearchFrom = (initialSquad: (NormalizedPlayerItem | null)[], iterations: number) => {
    let currSquad = initialSquad.slice();
    let currEval = evaluateConstraints(
      currSquad,
      formation,
      [...brickSet],
      challenge.constraints,
      eligibilityOp
    );
    let currCost = computeSquadCost(currSquad, fixedIndices, costMap);
    const usedBases = new Set<number>();
    for (const p of currSquad) {
      if (p) usedBases.add(getDedupKey(p));
    }

    if (isBetter(currEval, currCost, bestEval, bestCost)) {
      bestSquad = currSquad.slice();
      bestEval = currEval;
      bestCost = currCost;
    }

    if (freeSlots.length === 0 || pool.length === 0) return;

    let noImprove = 0;
    for (let it = 0; it < iterations; it++) {
      const slotIdx = freeSlots[Math.floor(rand() * freeSlots.length)];
      const oldPlayer = currSquad[slotIdx];
      const cands = slotCandidates.get(slotIdx) ?? pool;
      const pickPoolLen =
        rand() < 0.72
          ? Math.min(cands.length, Math.max(8, Math.floor(cands.length * 0.6)))
          : cands.length;
      const newPlayer = cands[Math.floor(rand() * pickPoolLen)];
      if (!newPlayer) continue;

      const newBase = getDedupKey(newPlayer);
      const oldBase = oldPlayer ? getDedupKey(oldPlayer) : null;
      if (oldPlayer && newPlayer.id === oldPlayer.id) continue;

      let swapSlot = -1;
      let origSwapPlayer: NormalizedPlayerItem | null = null;
      if (usedBases.has(newBase) && newBase !== oldBase) {
        swapSlot =
          freeSlots.find(
            (idx) => idx !== slotIdx && currSquad[idx] && getDedupKey(currSquad[idx]!) === newBase
          ) ?? -1;
        if (swapSlot === -1) continue;
      }

      if (swapSlot !== -1) {
        origSwapPlayer = currSquad[swapSlot];
        currSquad[swapSlot] = oldPlayer;
        currSquad[slotIdx] = origSwapPlayer;
      } else {
        currSquad[slotIdx] = newPlayer;
        if (oldBase !== null) usedBases.delete(oldBase);
        usedBases.add(newBase);
      }

      const nextEval = evaluateConstraints(
        currSquad,
        formation,
        [...brickSet],
        challenge.constraints,
        eligibilityOp
      );
      const nextCost = computeSquadCost(currSquad, fixedIndices, costMap);

      if (isBetter(nextEval, nextCost, currEval, currCost)) {
        currEval = nextEval;
        currCost = nextCost;
        noImprove = 0;
        if (isBetter(currEval, currCost, bestEval, bestCost)) {
          bestSquad = currSquad.slice();
          bestEval = currEval;
          bestCost = currCost;
        }
      } else {
        if (swapSlot !== -1) {
          currSquad[swapSlot] = origSwapPlayer;
          currSquad[slotIdx] = oldPlayer;
        } else {
          currSquad[slotIdx] = oldPlayer;
          usedBases.delete(newBase);
          if (oldBase !== null) usedBases.add(oldBase);
        }
        noImprove += 1;

        if (noImprove >= 260 && bestEval.valid === false) {
          noImprove = 0;
          const kicks = Math.min(3, freeSlots.length);
          for (let k = 0; k < kicks; k++) {
            const ks = freeSlots[Math.floor(rand() * freeSlots.length)];
            const kp = pool[Math.floor(rand() * pool.length)];
            if (!kp) continue;
            const kBase = getDedupKey(kp);
            if (usedBases.has(kBase)) continue;
            const prev = currSquad[ks];
            if (prev) usedBases.delete(getDedupKey(prev));
            currSquad[ks] = kp;
            usedBases.add(kBase);
          }
          currEval = evaluateConstraints(
            currSquad,
            formation,
            [...brickSet],
            challenge.constraints,
            eligibilityOp
          );
          currCost = computeSquadCost(currSquad, fixedIndices, costMap);
        }
      }
    }
  };

  const runRestart = (r: number) => {
    const mode = seeds[r % seeds.length];
    const seedSquad =
      r === 0
        ? buildSeedSquad(
            mode,
            formation,
            freeSlots,
            baseSquad,
            pool,
            targetOvr,
            costMap,
            dominantLeague,
            dominantNation
          )
        : buildSeedSquad(
            mode,
            formation,
            freeSlots,
            baseSquad,
            pool.slice().sort(() => rand() - 0.5),
            targetOvr,
            costMap,
            dominantLeague,
            dominantNation
          );
    runSearchFrom(seedSquad, Math.floor(maxIterPerRestart / 2));
  };

  const runPolish = () => {
    if (!bestEval.valid || pool.length <= freeSlots.length) return;
    const polishUsed = new Set<number>();
    for (const p of bestSquad) {
      if (p) polishUsed.add(getDedupKey(p));
    }

    const sortedSlots = [...freeSlots].sort(
      (a, b) => (costMap.get(bestSquad[b]?.id ?? -1) ?? 0) - (costMap.get(bestSquad[a]?.id ?? -1) ?? 0)
    );
    const poolByCost = [...pool].sort(
      (a, b) => (costMap.get(a.id) ?? 0) - (costMap.get(b.id) ?? 0)
    );

    let improved = true;
    let rounds = 0;
    while (improved && rounds++ < 8) {
      improved = false;
      // 1-for-1 single-slot downgrade pass
      for (const slotIdx of sortedSlots) {
        const currP = bestSquad[slotIdx];
        if (!currP) continue;
        const currSlotCost = costMap.get(currP.id) ?? Infinity;
        const currBase = getDedupKey(currP);

        for (const cand of poolByCost) {
          const candCost = costMap.get(cand.id) ?? Infinity;
          if (candCost >= currSlotCost) break;
          const candBase = getDedupKey(cand);
          if (polishUsed.has(candBase) && candBase !== currBase) continue;

          bestSquad[slotIdx] = cand;
          const ev = evaluateConstraints(
            bestSquad,
            formation,
            [...brickSet],
            challenge.constraints,
            eligibilityOp
          );
          if (ev.valid) {
            polishUsed.delete(currBase);
            polishUsed.add(candBase);
            bestEval = ev;
            bestCost = computeSquadCost(bestSquad, fixedIndices, costMap);
            improved = true;
            break;
          } else {
            bestSquad[slotIdx] = currP;
          }
        }
      }

      // 2-for-2 pair flattening pass: downgrade an expensive high-OVR card + upgrade a cheaper low-OVR card
      // (Crucial for convex Streamlined score minimization: e.g. 87+82 -> 85+84 saves ~196 pts at same squad OVR!)
      if (!improved && freeSlots.length >= 2) {
        const slotsByCostDesc = [...freeSlots].sort(
          (a, b) => (costMap.get(bestSquad[b]?.id ?? -1) ?? 0) - (costMap.get(bestSquad[a]?.id ?? -1) ?? 0)
        );
        const slotsByRatingAsc = [...freeSlots].sort(
          (a, b) => (bestSquad[a]?.rating ?? 99) - (bestSquad[b]?.rating ?? 99)
        );
        const topExpensive = slotsByCostDesc.slice(0, Math.min(4, slotsByCostDesc.length));
        const bottomLow = slotsByRatingAsc.slice(0, Math.min(4, slotsByRatingAsc.length));

        outerPair: for (const slotA of topExpensive) {
          const currA = bestSquad[slotA];
          if (!currA) continue;
          const costA = costMap.get(currA.id) ?? Infinity;
          const baseA = getDedupKey(currA);

          // Candidate downgrades for slotA: strictly lower OVR & lower cost
          const downCands = poolByCost
            .filter(
              (c) =>
                c.rating < currA.rating &&
                (costMap.get(c.id) ?? Infinity) < costA &&
                (!polishUsed.has(getDedupKey(c)) || getDedupKey(c) === baseA)
            )
            .slice(0, 14);
          if (downCands.length === 0) continue;

          for (const slotB of bottomLow) {
            if (slotB === slotA) continue;
            const currB = bestSquad[slotB];
            if (!currB || currB.rating >= currA.rating - 1) continue;
            const costB = costMap.get(currB.id) ?? Infinity;
            const baseB = getDedupKey(currB);
            const pairCost = costA + costB;

            // Candidate upgrades for slotB: higher OVR than currB, cheaper than currA
            const upCands = poolByCost
              .filter(
                (c) =>
                  c.rating > currB.rating &&
                  c.rating < currA.rating &&
                  (costMap.get(c.id) ?? Infinity) < costA &&
                  (!polishUsed.has(getDedupKey(c)) || getDedupKey(c) === baseB)
              )
              .slice(0, 14);
            if (upCands.length === 0) continue;

            for (const candA of downCands) {
              const candACost = costMap.get(candA.id) ?? Infinity;
              const candABase = getDedupKey(candA);
              for (const candB of upCands) {
                const candBCost = costMap.get(candB.id) ?? Infinity;
                if (candACost + candBCost >= pairCost) continue;
                const candBBase = getDedupKey(candB);
                if (candABase === candBBase) continue;
                if (polishUsed.has(candABase) && candABase !== baseA && candABase !== baseB) continue;
                if (polishUsed.has(candBBase) && candBBase !== baseA && candBBase !== baseB) continue;

                bestSquad[slotA] = candA;
                bestSquad[slotB] = candB;
                const ev = evaluateConstraints(
                  bestSquad,
                  formation,
                  [...brickSet],
                  challenge.constraints,
                  eligibilityOp
                );
                if (ev.valid) {
                  polishUsed.delete(baseA);
                  polishUsed.delete(baseB);
                  polishUsed.add(candABase);
                  polishUsed.add(candBBase);
                  bestEval = ev;
                  bestCost = computeSquadCost(bestSquad, fixedIndices, costMap);
                  improved = true;
                  break outerPair;
                } else {
                  bestSquad[slotA] = currA;
                  bestSquad[slotB] = currB;
                }
              }
            }
          }
        }
      }
    }
  };

  const finalize = (): TraditionalSolveResult => {
    const totalCoinValue = bestSquad.reduce((sum, p, idx) => {
      if (!p || fixedIndices.has(idx)) return sum;
      return sum + getRawCoinPrice(p);
    }, 0);
    const totalStreamlinedScore = bestSquad.reduce((sum, p, idx) => {
      if (!p || fixedIndices.has(idx)) return sum;
      return sum + calcStreamlinedItemScore(p);
    }, 0);

    if (!bestEval.valid) {
      const failed = bestEval.details.filter((d) => !d.passed).map((d) => d.message);
      if (failed.length > 0) {
        warnings.push(`未完全符合條件：${failed.slice(0, 3).join('、')}`);
      }
    }

    return {
      success: bestEval.valid,
      squad: bestSquad,
      evaluation: bestEval,
      totalEffectiveCost: bestCost,
      totalCoinValue,
      totalStreamlinedScore,
      usedScopesSummary: summarizeUsedScopes(bestSquad, fixedIndices),
      warnings,
      elapsedMs: Date.now() - start,
    };
  };

  return {
    start,
    rawPoolSize: rawPool.length,
    filteredPoolSize: pool.length,
    restarts,
    getBestEval: () => bestEval,
    runRestart,
    runPolish,
    finalize,
  };
}

/**
 * Synchronous Traditional SBC solver (kept for direct unit tests & callers).
 */
export function solveTraditionalSBC(
  challenge: TraditionalSBCChallenge,
  candidatePool: NormalizedPlayerItem[],
  lockManager: LockManager,
  settings: PluginSettings,
  activeSquadIds: Set<number>,
  costStrategy: SolverCostStrategy = 'default'
): TraditionalSolveResult {
  const session = createTraditionalSolverSession(
    challenge,
    candidatePool,
    lockManager,
    settings,
    activeSquadIds,
    costStrategy
  );
  for (let r = 0; r < session.restarts; r++) {
    session.runRestart(r);
    if (session.getBestEval().valid && r >= 2) break;
  }
  session.runPolish();
  return session.finalize();
}

/**
 * Non-blocking async Traditional SBC solver that yields to the browser between phases/restarts
 * so UI status banners and progress bars repaint smoothly during solving.
 */
export async function solveTraditionalSBCAsync(
  challenge: TraditionalSBCChallenge,
  candidatePool: NormalizedPlayerItem[],
  lockManager: LockManager,
  settings: PluginSettings,
  activeSquadIds: Set<number>,
  onProgress?: (progress: SolverProgress) => void,
  costStrategy: SolverCostStrategy = 'default'
): Promise<TraditionalSolveResult> {
  const session = createTraditionalSolverSession(
    challenge,
    candidatePool,
    lockManager,
    settings,
    activeSquadIds,
    costStrategy
  );

  onProgress?.({
    phase: 'filtering',
    percent: 15,
    elapsedMs: Date.now() - session.start,
    message: `篩選卡池完成（${session.rawPoolSize} 張 → 符合資格 ${session.filteredPoolSize} 張），準備求解...`,
  });
  await yieldToBrowser();

  for (let r = 0; r < session.restarts; r++) {
    const pct = Math.round(20 + (r / session.restarts) * 60);
    onProgress?.({
      phase: 'searching',
      restart: r + 1,
      totalRestarts: session.restarts,
      percent: pct,
      bestRating: session.getBestEval().squadRating,
      bestChem: session.getBestEval().totalChem,
      bestValid: session.getBestEval().valid,
      elapsedMs: Date.now() - session.start,
      message: `正在求解陣容（第 ${r + 1}/${session.restarts} 輪${
        session.getBestEval().valid ? '，已達標，繼續壓低成本' : ''
      }）...`,
    });
    await yieldToBrowser();
    session.runRestart(r);
    if (session.getBestEval().valid && r >= 2) break;
  }

  onProgress?.({
    phase: 'polishing',
    percent: 88,
    bestRating: session.getBestEval().squadRating,
    bestChem: session.getBestEval().totalChem,
    bestValid: session.getBestEval().valid,
    elapsedMs: Date.now() - session.start,
    message: '正在精煉降費（優先替換更平／重複肥料）...',
  });
  await yieldToBrowser();
  session.runPolish();

  const result = session.finalize();
  onProgress?.({
    phase: 'done',
    percent: 100,
    bestRating: result.evaluation.squadRating,
    bestChem: result.evaluation.totalChem,
    bestValid: result.success,
    elapsedMs: result.elapsedMs,
    message: result.success
      ? `求解完成：OVR ${result.evaluation.squadRating} / 化學 ${result.evaluation.totalChem}`
      : '求解完成（未能滿足全部條件）',
  });
  return result;
}

interface PlanSpec {
  id: SBCPlanId;
  name: string;
  badge: string;
  description: string;
  filter: (item: NormalizedPlayerItem) => boolean;
  overrideSettings: (base: PluginSettings) => PluginSettings;
  costStrategy: SolverCostStrategy;
}

/**
 * Generates 6 distinct Traditional SBC candidate plans so the user can compare & pick:
 * 1. 綜合最優方案 (Balanced)
 * 2. 全 SBC 倉庫方案 (SBC Storage Only)
 * 3. 無 SBC 倉庫方案 (No SBC Storage)
 * 4. 全不可交易方案 (Untradeable Only)
 * 5. 全可交易方案 (Tradeable Only)
 * 6. 最平 Streamlined 成本方案 (Lowest FC 27 Streamlined Score Cost)
 */
export async function solveTraditionalSBCPlansAsync(
  challenge: TraditionalSBCChallenge,
  candidatePool: NormalizedPlayerItem[],
  lockManager: LockManager,
  settings: PluginSettings,
  activeSquadIds: Set<number>,
  onProgress?: (progress: SolverProgress) => void
): Promise<TraditionalSBCPlan[]> {
  const start = Date.now();
  const isMobileViewport =
    typeof window !== 'undefined' &&
    (window.innerWidth <= 768 ||
      Boolean(window.matchMedia?.('(pointer: coarse)')?.matches));
  const compactSettings = (base: PluginSettings, overrides: Partial<PluginSettings['protection']> = {}): PluginSettings => ({
    ...base,
    solverRestarts: Math.min(base.solverRestarts || 4, isMobileViewport ? 2 : 3),
    solverMaxIterations: Math.min(base.solverMaxIterations || 5000, isMobileViewport ? 1800 : 3000),
    protection: {
      ...base.protection,
      ...overrides,
    },
  });

  const defaultPlanId: SBCPlanId = settings.defaultSbcPlan ?? 'min_streamlined_cost';
  const fullSettings = (base: PluginSettings, overrides: Partial<PluginSettings['protection']> = {}): PluginSettings => ({
    ...base,
    protection: {
      ...base.protection,
      ...overrides,
    },
  });
  const budgetFor = (
    planId: SBCPlanId,
    base: PluginSettings,
    overrides: Partial<PluginSettings['protection']> = {}
  ): PluginSettings =>
    planId === defaultPlanId ? fullSettings(base, overrides) : compactSettings(base, overrides);

  const rawSpecs: PlanSpec[] = [
    {
      id: 'min_streamlined_cost',
      name: '最平 Streamlined 成本',
      badge: 'MIN',
      description: '最小化 FC 27 Streamlined SBC 總分值消耗，優先保留高分值肥料',
      filter: () => true,
      overrideSettings: (b) => budgetFor('min_streamlined_cost', b),
      costStrategy: 'min_streamlined_score',
    },
    {
      id: 'balanced',
      name: '綜合最優',
      badge: 'BAL',
      description: '全卡池混合（只用球會／倉庫卡），優先消耗轉會名單有同卡嘅球會卡、重複卡與 SBC 倉庫',
      filter: () => true,
      overrideSettings: (b) => budgetFor('balanced', b),
      costStrategy: 'default',
    },
    {
      id: 'transfer_first',
      name: '優先清轉會',
      badge: 'TL',
      description: '最高優先級消耗球會內「轉會名單有同卡」嘅球員（絕不直接用轉會名單），提交後將轉會同卡送返球會騰出名單位',
      filter: () => true,
      overrideSettings: (b) => ({
        ...budgetFor('transfer_first', b, { untradeableOnly: false }),
        preferTransferList: true,
      }),
      costStrategy: 'transfer_first',
    },
    {
      id: 'storage_only',
      name: '全 SBC 倉庫',
      badge: 'STO',
      description: '只用 SBC Storage 倉庫卡，完全唔動球會卡池',
      filter: (p) => p.isStorage,
      overrideSettings: (b) => budgetFor('storage_only', b),
      costStrategy: 'default',
    },
    {
      id: 'no_storage',
      name: '無 SBC 倉庫',
      badge: 'CLUB',
      description: '完全唔用 SBC 倉庫卡，保留倉庫高分重複卡留給大 SBC',
      filter: (p) => !p.isStorage,
      overrideSettings: (b) => budgetFor('no_storage', b),
      costStrategy: 'default',
    },
    {
      id: 'untradeable_only',
      name: '全不可交易',
      badge: 'UT',
      description: '只用 Untradeable 不可交易卡（含可釋放轉會同卡嘅不可交易球會卡），零可交易金幣消耗',
      filter: (p) => !p.isTradeable,
      overrideSettings: (b) => budgetFor('untradeable_only', b, { untradeableOnly: true }),
      costStrategy: 'default',
    },
    {
      id: 'tradeable_only',
      name: '全可交易',
      badge: 'TRD',
      description: '只用球會內 Tradeable 可交易卡（優先釋放轉會名單同卡），保留所有不可交易卡',
      filter: (p) => p.isTradeable,
      overrideSettings: (b) => budgetFor('tradeable_only', b, { untradeableOnly: false }),
      costStrategy: 'default',
    },
  ];

  const defaultSpec = rawSpecs.find((s) => s.id === defaultPlanId);
  const specs: PlanSpec[] = defaultSpec
    ? [defaultSpec, ...rawSpecs.filter((s) => s.id !== defaultPlanId)]
    : rawSpecs;

  const plans: TraditionalSBCPlan[] = [];
  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    const pct = Math.round(10 + (i / specs.length) * 82);
    onProgress?.({
      phase: 'searching',
      restart: i + 1,
      totalRestarts: specs.length,
      percent: pct,
      elapsedMs: Date.now() - start,
      message: `正在計算多方案 (${i + 1}/${specs.length})：${spec.name}...`,
    });
    await yieldToBrowser();

    const filteredPool = candidatePool.filter(spec.filter);
    const planSettings = spec.overrideSettings(settings);
    const session = createTraditionalSolverSession(
      challenge,
      filteredPool,
      lockManager,
      planSettings,
      activeSquadIds,
      spec.costStrategy
    );
    for (let r = 0; r < session.restarts; r++) {
      if (r > 0) await yieldToBrowser();
      session.runRestart(r);
      if (session.getBestEval().valid && r >= (spec.id === defaultPlanId ? 2 : 1)) break;
    }
    await yieldToBrowser();
    session.runPolish();
    const result = session.finalize();

    plans.push({
      id: spec.id,
      name: spec.name,
      badge: spec.badge,
      description: spec.description,
      result,
      totalStreamlinedScore: result.totalStreamlinedScore ?? 0,
    });
  }

  // Every other plan's pool is a subset of min_streamlined_cost's full pool; guarantee dominance
  // if another restart/subset discovered an even lower totalStreamlinedScore valid squad!
  const minPlan = plans.find((p) => p.id === 'min_streamlined_cost');
  if (minPlan) {
    for (const other of plans) {
      if (other === minPlan || !other.result.success) continue;
      const otherBetter =
        !minPlan.result.success ||
        other.totalStreamlinedScore < minPlan.totalStreamlinedScore ||
        (other.totalStreamlinedScore === minPlan.totalStreamlinedScore &&
          other.result.totalCoinValue < minPlan.result.totalCoinValue);
      if (otherBetter) {
        const adopted = buildTraditionalResultFromSquad(
          challenge,
          other.result.squad,
          settings,
          'min_streamlined_cost',
          minPlan.result.elapsedMs
        );
        minPlan.result = adopted;
        minPlan.totalStreamlinedScore = adopted.totalStreamlinedScore ?? other.totalStreamlinedScore;
      }
    }
  }

  const validCount = plans.filter((p) => p.result.success).length;
  onProgress?.({
    phase: 'done',
    percent: 100,
    bestValid: validCount > 0,
    elapsedMs: Date.now() - start,
    message: `多方案計算完成：${validCount}/${plans.length} 個方案達標`,
  });

  return plans;
}

export function getTraditionalPlanPolicy(
  planId: SBCPlanId,
  baseSettings: PluginSettings
): {
  filter: (item: NormalizedPlayerItem) => boolean;
  effectiveSettings: PluginSettings;
  costStrategy: SolverCostStrategy;
} {
  switch (planId) {
    case 'transfer_first':
      return {
        filter: () => true,
        effectiveSettings: {
          ...baseSettings,
          preferTransferList: true,
          protection: { ...baseSettings.protection, untradeableOnly: false },
        },
        costStrategy: 'transfer_first',
      };
    case 'storage_only':
      return {
        filter: (p) => p.isStorage,
        effectiveSettings: baseSettings,
        costStrategy: 'default',
      };
    case 'no_storage':
      return {
        filter: (p) => !p.isStorage,
        effectiveSettings: baseSettings,
        costStrategy: 'default',
      };
    case 'untradeable_only':
      return {
        filter: (p) => !p.isTradeable,
        effectiveSettings: {
          ...baseSettings,
          protection: { ...baseSettings.protection, untradeableOnly: true },
        },
        costStrategy: 'default',
      };
    case 'tradeable_only':
      return {
        filter: (p) => p.isTradeable,
        effectiveSettings: {
          ...baseSettings,
          protection: { ...baseSettings.protection, untradeableOnly: false },
        },
        costStrategy: 'default',
      };
    case 'min_streamlined_cost':
      return {
        filter: () => true,
        effectiveSettings: baseSettings,
        costStrategy: 'min_streamlined_score',
      };
    default:
      return {
        filter: () => true,
        effectiveSettings: baseSettings,
        costStrategy: 'default',
      };
  }
}

/**
 * Recomputes a complete TraditionalSolveResult from an edited/swapped squad.
 */
export function buildTraditionalResultFromSquad(
  challenge: TraditionalSBCChallenge,
  squad: (NormalizedPlayerItem | null)[],
  settings: PluginSettings,
  planId: SBCPlanId = 'balanced',
  elapsedMs = 0
): TraditionalSolveResult {
  const { effectiveSettings, costStrategy } = getTraditionalPlanPolicy(planId, settings);
  const normalizedSquad = squad.slice(0, 11);
  while (normalizedSquad.length < 11) normalizedSquad.push(null);

  const evaluation = evaluateConstraints(
    normalizedSquad,
    challenge.formation,
    challenge.brickIndices,
    challenge.constraints,
    challenge.eligibilityOperation ?? 'AND'
  );

  const usedScopesSummary: Record<PlayerSourceScope | 'duplicate', number> = {
    club: 0,
    storage: 0,
    unassigned: 0,
    transfer: 0,
    duplicate: 0,
  };
  let totalCoinValue = 0;
  let totalEffectiveCost = 0;
  let totalStreamlinedScore = 0;

  for (const p of normalizedSquad) {
    if (!p) continue;
    totalCoinValue += getRawCoinPrice(p);
    totalEffectiveCost += computeEffectiveSolverCost(p, effectiveSettings, costStrategy);
    totalStreamlinedScore += calcStreamlinedItemScore(p);
    if (p.isTransferList || p.freedFromTransferList) usedScopesSummary.transfer += 1;
    else if (p.isStorage) usedScopesSummary.storage += 1;
    else if (p.isUnassigned) usedScopesSummary.unassigned += 1;
    else usedScopesSummary.club += 1;
    if (p.isDuplicate) usedScopesSummary.duplicate += 1;
  }

  const warnings = evaluation.valid
    ? []
    : evaluation.details.filter((d) => !d.passed).map((d) => `未滿足：${d.message}`);

  return {
    success: evaluation.valid,
    squad: normalizedSquad,
    evaluation,
    totalEffectiveCost,
    totalCoinValue,
    totalStreamlinedScore,
    usedScopesSummary,
    warnings,
    elapsedMs,
  };
}

/**
 * Finds valid single-slot replacement candidates for `currentSquad[slotIndex]` while preserving
 * the active plan's pool rules (storage_only / untradeable_only / etc.) and keeping the squad
 * compliant with every SBC requirement.
 */
export function findTraditionalSlotReplacements(
  challenge: TraditionalSBCChallenge,
  currentSquad: (NormalizedPlayerItem | null)[],
  slotIndex: number,
  candidatePool: NormalizedPlayerItem[],
  lockManager: LockManager,
  settings: PluginSettings,
  activeSquadIds: Set<number>,
  options: {
    planId?: SBCPlanId;
    excludedIds?: Set<number>;
    limit?: number;
  } = {}
): SlotReplacementCandidate[] {
  const planId = options.planId ?? 'balanced';
  const excludedIds = options.excludedIds ?? new Set<number>();
  const limit = Math.max(1, options.limit ?? 12);

  if (slotIndex < 0 || slotIndex >= 11) return [];
  const brickSet = new Set(challenge.brickIndices);
  if (brickSet.has(slotIndex) || challenge.formation[slotIndex] === 'BRICK') return [];

  const { filter, effectiveSettings, costStrategy } = getTraditionalPlanPolicy(planId, settings);
  const currentPlayer = currentSquad[slotIndex] ?? null;
  const currentEval = evaluateConstraints(
    currentSquad,
    challenge.formation,
    challenge.brickIndices,
    challenge.constraints,
    challenge.eligibilityOperation ?? 'AND'
  );

  const otherBaseIds = new Set<number>();
  const otherItemIds = new Set<number>();
  for (let i = 0; i < 11; i++) {
    if (i === slotIndex) continue;
    const p = currentSquad[i];
    if (!p) continue;
    otherItemIds.add(p.id);
    otherBaseIds.add(getDedupKey(p));
  }

  const requiredSlots = challenge.formation.filter(
    (pos, idx) => idx < 11 && !brickSet.has(idx) && pos !== 'BRICK'
  ).length;

  let eligible = candidatePool.filter((p) => {
    if (p.isTransferList) return false;
    if (!filter(p)) return false;
    if (currentPlayer && p.id === currentPlayer.id) return false;
    if (otherItemIds.has(p.id)) return false;
    if (otherBaseIds.has(getDedupKey(p))) return false;
    if (getProtectionReason(p, effectiveSettings.protection, lockManager, activeSquadIds)) {
      return false;
    }
    return true;
  });

  eligible = preFilterSquadWideConstraints(
    eligible,
    challenge.constraints,
    requiredSlots,
    challenge.eligibilityOperation ?? 'AND'
  );

  // Deduplicate identical card copies (preferring storage / duplicate / cheaper copy)
  const bestByBase = new Map<number, NormalizedPlayerItem>();
  for (const cand of eligible) {
    const key = getDedupKey(cand);
    const prev = bestByBase.get(key);
    if (!prev) {
      bestByBase.set(key, cand);
    } else {
      const prevSkipped = excludedIds.has(prev.id) ? 1 : 0;
      const candSkipped = excludedIds.has(cand.id) ? 1 : 0;
      const prevCost = computeEffectiveSolverCost(prev, effectiveSettings, costStrategy);
      const candCost = computeEffectiveSolverCost(cand, effectiveSettings, costStrategy);
      if (candSkipped < prevSkipped || (candSkipped === prevSkipped && candCost < prevCost)) {
        bestByBase.set(key, cand);
      }
    }
  }

  const slotPos = challenge.formation[slotIndex] ?? 'ANY';
  const ranked: { candidate: SlotReplacementCandidate; skipped: boolean }[] = [];
  const trialSquad = currentSquad.slice(0, 11);
  while (trialSquad.length < 11) trialSquad.push(null);

  for (const cand of bestByBase.values()) {
    trialSquad[slotIndex] = cand;
    const ev = evaluateConstraints(
      trialSquad,
      challenge.formation,
      challenge.brickIndices,
      challenge.constraints,
      challenge.eligibilityOperation ?? 'AND'
    );

    if (currentEval.valid && !ev.valid) continue;
    if (!currentEval.valid && ev.feasibilityScore + 0.01 < currentEval.feasibilityScore) {
      continue;
    }

    ranked.push({
      skipped: excludedIds.has(cand.id),
      candidate: {
        player: cand,
        evaluation: ev,
        squadRating: ev.squadRating,
        totalChem: ev.totalChem,
        effectiveCost: computeEffectiveSolverCost(cand, effectiveSettings, costStrategy),
        coinValue: getRawCoinPrice(cand),
        streamlinedScore: calcStreamlinedItemScore(cand),
        inPosition: isPlayerInPosition(cand, slotPos),
      },
    });
  }

  ranked.sort((a, b) => {
    if (a.skipped !== b.skipped) return a.skipped ? 1 : -1;
    if (a.candidate.evaluation.valid !== b.candidate.evaluation.valid) {
      return a.candidate.evaluation.valid ? -1 : 1;
    }
    if (!a.candidate.evaluation.valid) {
      const feasDiff =
        b.candidate.evaluation.feasibilityScore - a.candidate.evaluation.feasibilityScore;
      if (Math.abs(feasDiff) > 0.01) return feasDiff;
    }
    if (costStrategy === 'min_streamlined_score') {
      const sDiff = a.candidate.streamlinedScore - b.candidate.streamlinedScore;
      if (sDiff !== 0) return sDiff;
    }
    const costDiff = a.candidate.effectiveCost - b.candidate.effectiveCost;
    if (costDiff !== 0) return costDiff;
    if (a.candidate.inPosition !== b.candidate.inPosition) {
      return a.candidate.inPosition ? -1 : 1;
    }
    return a.candidate.player.rating - b.candidate.player.rating;
  });

  return ranked.slice(0, limit).map((r) => r.candidate);
}



