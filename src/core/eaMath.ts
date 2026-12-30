import type { ChemistryResult, NormalizedPlayerItem, SquadDecimalRating } from '../types';

/**
 * Exact EA Sports FC squad rating formula (integer + exact decimal + points needed for next OVR).
 * Pads the ratings array to length 11 with 0 for empty/brick slots.
 */
export function calcSquadRatingDecimal(ratings: number[]): SquadDecimalRating {
  const padded = new Array<number>(11).fill(0);
  let filledCount = 0;
  for (let i = 0; i < Math.min(11, ratings.length); i++) {
    const r = Number(ratings[i]);
    if (Number.isFinite(r) && r > 0) {
      padded[i] = r;
      filledCount += 1;
    }
  }
  const total = padded.reduce((acc, r) => acc + r, 0);
  const avg = Math.min(total / 11, 99);
  const excess = padded.reduce((acc, r) => acc + (r > avg ? r - avg : 0), 0);
  const numerator = Math.round(total + excess);
  const integerRating = Math.min(99, Math.max(0, Math.floor(numerator / 11)));
  const decimalRating = Number(Math.min(99, Math.max(0, (total + excess) / 11)).toFixed(2));
  const nextRating = Math.min(99, integerRating + 1);
  const pointsToNext =
    integerRating >= 99 ? 0 : Math.max(0, nextRating * 11 - numerator);
  return {
    integerRating,
    decimalRating,
    nextRating,
    pointsToNext,
    filledCount,
  };
}

/**
 * Exact EA Sports FC squad rating formula.
 * Pads the ratings array to length 11 with 0 for empty/brick slots.
 */
export function calcSquadRating(ratings: number[]): number {
  return calcSquadRatingDecimal(ratings).integerRating;
}

const CLUB_THRESHOLDS: readonly [number, number][] = [
  [2, 1],
  [4, 2],
  [7, 3],
];
const LEAGUE_THRESHOLDS: readonly [number, number][] = [
  [3, 1],
  [5, 2],
  [8, 3],
];
const NATION_THRESHOLDS: readonly [number, number][] = [
  [2, 1],
  [5, 2],
  [8, 3],
];

function bucketPoints(count: number, thresholds: readonly [number, number][]): number {
  let pts = 0;
  for (const [minCount, value] of thresholds) {
    if (count >= minCount) pts = value;
  }
  return pts;
}

export function isPlayerInPosition(
  player: NormalizedPlayerItem,
  slotPosition: string
): boolean {
  if (!slotPosition || slotPosition === 'ANY') return true;
  if (slotPosition === 'BRICK') return false;
  const normSlot = slotPosition.toUpperCase();
  if (player.preferredPosition?.toUpperCase() === normSlot) return true;
  return player.possiblePositions.some((p) => p.toUpperCase() === normSlot);
}

/**
 * Modern EA FC 0–33 chemistry calculation.
 * - Icons in position: 3 chem, +2 nation, +1 league, 0 club.
 * - Heroes in position: 3 chem, +2 league, +1 nation, 0 club.
 * - Normal players in position: +1 club (normalized men's/women's), +1 league, +1 nation.
 * - Out-of-position players receive 0 chem and contribute 0 links.
 */
export function calcChemistry(
  squad: (NormalizedPlayerItem | null)[],
  formation: string[]
): ChemistryResult {
  const clubCounts = new Map<number, number>();
  const leagueCounts = new Map<number, number>();
  const nationCounts = new Map<number, number>();

  for (let i = 0; i < 11; i++) {
    const player = squad[i];
    const slotPos = formation[i] ?? 'ANY';
    if (!player || slotPos === 'BRICK') continue;
    if (!isPlayerInPosition(player, slotPos)) continue;

    if (player.isIcon) {
      if (player.nationId > 0) {
        nationCounts.set(player.nationId, (nationCounts.get(player.nationId) ?? 0) + 2);
      }
      if (player.leagueId > 0) {
        leagueCounts.set(player.leagueId, (leagueCounts.get(player.leagueId) ?? 0) + 1);
      }
    } else if (player.isHero) {
      if (player.leagueId > 0) {
        leagueCounts.set(player.leagueId, (leagueCounts.get(player.leagueId) ?? 0) + 2);
      }
      if (player.nationId > 0) {
        nationCounts.set(player.nationId, (nationCounts.get(player.nationId) ?? 0) + 1);
      }
    } else {
      const clubKey = player.normalizedClubId || player.teamId;
      if (clubKey > 0) {
        clubCounts.set(clubKey, (clubCounts.get(clubKey) ?? 0) + 1);
      }
      if (player.leagueId > 0) {
        leagueCounts.set(player.leagueId, (leagueCounts.get(player.leagueId) ?? 0) + 1);
      }
      if (player.nationId > 0) {
        nationCounts.set(player.nationId, (nationCounts.get(player.nationId) ?? 0) + 1);
      }
    }
  }

  const playerChems: number[] = [];
  let totalChem = 0;

  for (let i = 0; i < 11; i++) {
    const player = squad[i];
    const slotPos = formation[i] ?? 'ANY';
    if (!player || slotPos === 'BRICK') {
      playerChems.push(0);
      continue;
    }
    if (!isPlayerInPosition(player, slotPos)) {
      playerChems.push(0);
      continue;
    }
    if (player.isIcon || player.isHero) {
      playerChems.push(3);
      totalChem += 3;
      continue;
    }

    const clubKey = player.normalizedClubId || player.teamId;
    const cPts = bucketPoints(clubCounts.get(clubKey) ?? 0, CLUB_THRESHOLDS);
    const lPts = bucketPoints(leagueCounts.get(player.leagueId) ?? 0, LEAGUE_THRESHOLDS);
    const nPts = bucketPoints(nationCounts.get(player.nationId) ?? 0, NATION_THRESHOLDS);
    const chem = Math.min(3, cPts + lPts + nPts);
    playerChems.push(chem);
    totalChem += chem;
  }

  return { totalChem, playerChems };
}

/**
 * Calibrated FC 27 Gallery / Streamlined SBC item score table by OVR.
 * Prefers EA's runtime `eaStreamlinedScore` when available.
 */
const STREAMLINED_BASE_SCORES: Record<number, number> = {
  75: 12,
  76: 14,
  77: 17,
  78: 21,
  79: 26,
  80: 32,
  81: 42,
  82: 56,
  83: 78,
  84: 115,
  85: 185,
  86: 290,
  87: 440,
  88: 660,
  89: 980,
  90: 1420,
  91: 2050,
  92: 2900,
  93: 4050,
  94: 5600,
};

export function calcStreamlinedItemScore(item: NormalizedPlayerItem): number {
  if (
    typeof item.eaStreamlinedScore === 'number' &&
    Number.isFinite(item.eaStreamlinedScore) &&
    item.eaStreamlinedScore > 0
  ) {
    return Math.round(item.eaStreamlinedScore);
  }

  const ovr = Math.min(99, Math.max(45, Math.round(item.rating)));
  let base: number;
  if (ovr < 75) {
    base = ovr >= 65 ? Math.max(4, Math.round((ovr - 60) * 0.7)) : Math.max(1, Math.round((ovr - 44) * 0.2));
  } else if (ovr <= 94) {
    base = STREAMLINED_BASE_SCORES[ovr] ?? 10;
  } else {
    base = Math.round(5600 * Math.pow(1.32, ovr - 94));
  }

  let multiplier = 1;
  if (item.isSpecial) multiplier *= 1.15;
  if (item.holographic === 'regular') multiplier *= 1.1;
  if (item.holographic === 'pristine') multiplier *= 1.2;

  return Math.max(1, Math.round(base * multiplier));
}

export const POSITION_CODES: Record<number, string> = {
  0: 'GK',
  1: 'SW',
  2: 'RWB',
  3: 'RB',
  4: 'RCB',
  5: 'CB',
  6: 'LCB',
  7: 'LB',
  8: 'LWB',
  9: 'RDM',
  10: 'CDM',
  11: 'LDM',
  12: 'RM',
  13: 'RCM',
  14: 'CM',
  15: 'LCM',
  16: 'LM',
  17: 'RAM',
  18: 'CAM',
  19: 'LAM',
  20: 'RF',
  21: 'CF',
  22: 'LF',
  23: 'RW',
  24: 'RS',
  25: 'ST',
  26: 'LS',
  27: 'LW',
};

export function normalizePositionCode(raw: unknown): string {
  const canonicalize = (code: string): string => {
    const upper = code.trim().toUpperCase();
    if (upper === 'BRICK') return 'BRICK';
    if (upper === 'RCB' || upper === 'LCB') return 'CB';
    if (upper === 'RCM' || upper === 'LCM') return 'CM';
    if (upper === 'RDM' || upper === 'LDM') return 'CDM';
    if (upper === 'RAM' || upper === 'LAM') return 'CAM';
    if (upper === 'RS' || upper === 'LS') return 'ST';
    return upper || 'CM';
  };
  if (typeof raw === 'number') {
    if (raw === -1) return 'BRICK';
    return canonicalize(POSITION_CODES[raw] ?? 'CM');
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (/^-?\d+$/.test(trimmed)) {
      const num = Number(trimmed);
      if (num === -1) return 'BRICK';
      if (POSITION_CODES[num]) return canonicalize(POSITION_CODES[num]);
    }
    return canonicalize(trimmed);
  }
  return 'CM';
}
