import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calcChemistry,
  calcSquadRating,
  calcStreamlinedItemScore,
} from '../src/core/eaMath.ts';
import type { NormalizedPlayerItem } from '../src/types.ts';

function player(overrides: Partial<NormalizedPlayerItem>): NormalizedPlayerItem {
  return {
    id: overrides.id ?? 1,
    definitionId: overrides.definitionId ?? 100,
    baseId: overrides.baseId ?? 100,
    name: overrides.name ?? 'Test Player',
    rating: overrides.rating ?? 84,
    quality: overrides.quality ?? 'gold',
    rarityId: overrides.rarityId ?? 1,
    groups: overrides.groups ?? [0],
    isSpecial: overrides.isSpecial ?? false,
    holographic: overrides.holographic ?? 'none',
    preferredPosition: overrides.preferredPosition ?? 'CM',
    possiblePositions: overrides.possiblePositions ?? [overrides.preferredPosition ?? 'CM'],
    teamId: overrides.teamId ?? 1,
    normalizedClubId: overrides.normalizedClubId ?? overrides.teamId ?? 1,
    leagueId: overrides.leagueId ?? 13,
    nationId: overrides.nationId ?? 14,
    isIcon: overrides.isIcon ?? false,
    isHero: overrides.isHero ?? false,
    isTradeable: overrides.isTradeable ?? false,
    isDuplicate: overrides.isDuplicate ?? false,
    isStorage: overrides.isStorage ?? false,
    isUnassigned: overrides.isUnassigned ?? false,
    loans: overrides.loans ?? -1,
    isTimeLimited: overrides.isTimeLimited ?? false,
    sourceTag: overrides.sourceTag ?? 'UT',
    marketPrice: overrides.marketPrice ?? 1600,
    eaStreamlinedScore: overrides.eaStreamlinedScore,
    stats: overrides.stats ?? {
      pace: 80,
      shooting: 80,
      passing: 80,
      dribbling: 80,
      defending: 80,
      physicality: 80,
      skillMoves: 3,
      weakFoot: 3,
      playStylesPlusCount: 0,
    },
  };
}

test('calcSquadRating computes exact EA above-average excess formula', () => {
  // All 84s -> 84
  assert.equal(calcSquadRating([84, 84, 84, 84, 84, 84, 84, 84, 84, 84, 84]), 84);
  // Classic 84-rated SBC combo: two 86s + nine 83s -> sum=919, avg=83.545, excess=4.909 -> floor((919+4.909+0.5)/11)=84
  assert.equal(calcSquadRating([86, 86, 83, 83, 83, 83, 83, 83, 83, 83, 83]), 84);
  // Brick/empty slots padded with 0: total=425, avg=38.636, excess=5*(85-38.636)=231.818 -> floor(round(656.818)/11)=59
  assert.equal(calcSquadRating([85, 85, 85, 85, 85]), 59);
  // Live FC 27 screenshot verification: 7 players [83,82,82,83,82,82,83] + 4 bricks -> EA Rating 71
  assert.equal(calcSquadRating([83, 82, 82, 83, 82, 82, 83]), 71);
  // Clamped bounds
  assert.equal(calcSquadRating([]), 0);
  assert.equal(calcSquadRating([99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99]), 99);
});

test('calcChemistry enforces 0-33 thresholds, Icon/Hero bonuses, out-of-position 0, and Men/Women club normalization', () => {
  const formation = ['GK', 'LB', 'CB', 'CB', 'RB', 'CDM', 'CM', 'CM', 'LW', 'ST', 'RW'];
  // 2 players same club (normalized Men's 241 & Women's 116325 -> 241) + 1 Icon (England + league 2118) + 1 Hero (LaLiga 53)
  const squad: (NormalizedPlayerItem | null)[] = [
    player({ id: 1, preferredPosition: 'GK', teamId: 241, leagueId: 53, nationId: 45 }),
    player({ id: 2, preferredPosition: 'LB', teamId: 116325, normalizedClubId: 241, leagueId: 2222, nationId: 45 }),
    player({ id: 3, preferredPosition: 'CB', isIcon: true, teamId: 0, leagueId: 2118, nationId: 45 }),
    player({ id: 4, preferredPosition: 'CB', isHero: true, teamId: 0, leagueId: 53, nationId: 45 }),
    // Out of position player (ST in RB slot) -> 0 chem and contributes 0 links
    player({ id: 5, preferredPosition: 'ST', teamId: 241, leagueId: 53, nationId: 45 }),
    null,
    null,
    null,
    null,
    null,
    null,
  ];

  const res = calcChemistry(squad, formation);
  // GK (in pos): club=2 (+1), league=1(GK)+2(Hero)=3 (+1), nation=1(GK)+1(LB)+2(Icon)+1(Hero)=5 (+2) => capped 3
  assert.equal(res.playerChems[0], 3);
  // LB (in pos, Liga F, normalized club 241): club=2 (+1), league=1 (+0), nation=5 (+2) => 3
  assert.equal(res.playerChems[1], 3);
  // Icon in pos => 3
  assert.equal(res.playerChems[2], 3);
  // Hero in pos => 3
  assert.equal(res.playerChems[3], 3);
  // Out of position => 0
  assert.equal(res.playerChems[4], 0);
  assert.equal(res.totalChem, 12);
});

test('calcStreamlinedItemScore scales higher OVR & respects EA override and holographic bonuses', () => {
  const g82 = player({ rating: 82 });
  const g86 = player({ rating: 86 });
  const holo86 = player({ rating: 86, isSpecial: true, holographic: 'pristine' });
  const override = player({ rating: 80, eaStreamlinedScore: 777 });

  assert.ok(calcStreamlinedItemScore(g86) > calcStreamlinedItemScore(g82));
  assert.ok(calcStreamlinedItemScore(holo86) > calcStreamlinedItemScore(g86));
  assert.equal(calcStreamlinedItemScore(override), 777);
});
