import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractEAAwards,
  installEAPrototypeHooks,
  isEAWebAppReady,
  isIdleTransferListRawItem,
  mergeInventoryWithTransferList,
  normalizeEAItem,
  normalizeEASBCSet,
  parseEAEligibilityRequirement,
  RealEABridge,
  scanVisiblePackOverlay,
  shouldSkipPackAnimation,
} from '../src/bridge/eaBridge.ts';
import { MockEABridge } from '../src/bridge/mockBridge.ts';
import {
  calcAfterTaxPrice,
  computeMetaBadge,
  decodeFutggDeltaIds,
  formatCompactPrice,
  formatPlayablePositions,
  getNonCommonRarityBadge,
  getPlayablePositions,
  getPlayerExternalLinks,
  isNonCommonCard,
  MetaRatingService,
  parseEasySBCPlayerResponse,
  PriceService,
} from '../src/core/cardEnhancer.ts';
import { calcSquadRatingDecimal, normalizePositionCode } from '../src/core/eaMath.ts';
import {
  analyzeFodderInventory,
  isCommonGoldSilverBronze,
  isStandardGoldSilverBronze,
} from '../src/core/fodderAnalyzer.ts';
import { executeUnassignedPlan, planUnassignedActions } from '../src/core/packDuplicateTools.ts';
import { getProtectionReason, LockManager } from '../src/core/protection.ts';
import {
  buildStreamlinedResultFromItems,
  findStreamlinedItemReplacements,
  solveStreamlinedSBC,
  solveStreamlinedSBCPlansAsync,
} from '../src/core/sbcSolverStreamlined.ts';
import {
  buildTraditionalResultFromSquad,
  computeEffectiveSolverCost,
  countTransferListSlotsFreed,
  evaluateConstraints,
  findTraditionalSlotReplacements,
  solveTraditionalSBC,
  solveTraditionalSBCAsync,
  solveTraditionalSBCPlansAsync,
} from '../src/core/sbcSolverTraditional.ts';
import { SBCHubPreferencesStore, SoftbanTracker } from '../src/core/sbcTools.ts';
import {
  estimatePlayerRewardBenchmark,
  evaluateSBCChallengeValue,
  evaluateSBCSetTileValue,
  parseEasySBCSbcSetsResponse,
  SBCCommunityService,
} from '../src/core/sbcValueAnalyzer.ts';
import {
  applyTemplate,
  formatTemplateRecipe,
  parseTemplateRecipe,
  PRESET_TEMPLATES,
  TemplateStore,
} from '../src/core/templateEngine.ts';
import {
  DEFAULT_SETTINGS,
  type PoolMutationEvent,
  type SBCSetSummary,
  type StreamlinedSBCChallenge,
  type TraditionalSBCChallenge,
} from '../src/types.ts';
import { ActionQueue } from '../src/utils/env.ts';

function freshSettings() {
  return {
    ...DEFAULT_SETTINGS,
    protection: { ...DEFAULT_SETTINGS.protection },
  };
}

test('solveTraditionalSBC meets TEAM_RATING, CHEMISTRY_POINTS, LEAGUE_ID and protects locked/active/holographic cards', async () => {
  const bridge = new MockEABridge();
  const inv = await bridge.getAllInventory();
  const activeIds = await bridge.getActiveSquadPlayerIds();
  const locks = new LockManager(false);
  const settings = freshSettings();

  // Explicitly lock Alisson (1117) so solver must skip him
  const alisson = inv.find((p) => p.id === 1117)!;
  locks.lockItem(alisson);

  const challenge = (await bridge.getCurrentChallenge()) as TraditionalSBCChallenge;
  const result = solveTraditionalSBC(challenge, inv, locks, settings, activeIds);

  assert.equal(result.success, true, `Expected valid solution, warnings: ${result.warnings.join('; ')}`);
  assert.ok(result.evaluation.squadRating >= 84);
  assert.ok(result.evaluation.totalChem >= 18);

  const usedIds = new Set(result.squad.filter(Boolean).map((p) => p!.id));
  const usedBaseIds = result.squad.filter(Boolean).map((p) => p!.baseId);
  // No duplicate baseId in traditional 11-player SBC
  assert.equal(new Set(usedBaseIds).size, 11);
  // Locked & Active squad & Holographic cards never used
  assert.equal(usedIds.has(1117), false);
  for (const activeId of activeIds) {
    assert.equal(usedIds.has(activeId), false);
  }
  // Should prefer SBC storage / duplicate cards when available
  assert.ok(result.usedScopesSummary.storage + result.usedScopesSummary.duplicate >= 1);
});

test('evaluateConstraints enforces PLAYER_EXACT_OVR strictly (not >=)', async () => {
  const bridge = new MockEABridge();
  const inv = await bridge.getClubPlayers();
  const formation = ['GK', 'LB', 'CB', 'CB', 'RB', 'CDM', 'CM', 'CM', 'LW', 'ST', 'RW'];
  const eleven = inv.slice(0, 11);
  // Require exactly 11 players with OVR = 85 -> must fail on mixed OVR squad
  const ev = evaluateConstraints(eleven, formation, [], [
    { requirementKey: 'PLAYER_EXACT_OVR', scope: 'EXACT', count: 11, eligibilityValues: [85] },
  ]);
  assert.equal(ev.valid, false);
  assert.equal(ev.details[0].passed, false);
});

test('solveStreamlinedSBC meets score target allowing duplicates and supports duplicates_only partial progress', async () => {
  const bridge = new MockEABridge();
  const inv = await bridge.getAllInventory();
  const activeIds = await bridge.getActiveSquadPlayerIds();
  const locks = new LockManager(false);
  const settings = freshSettings();

  const streamlined: StreamlinedSBCChallenge = {
    kind: 'streamlined',
    id: 'test-stream',
    name: 'Test Streamlined',
    targetScore: 1400,
    currentScore: 320,
    minRating: 75,
    maxSubmitBatch: 15,
  };

  const fullRes = solveStreamlinedSBC(streamlined, inv, locks, settings, activeIds, 'complete');
  assert.equal(fullRes.success, true);
  assert.ok(fullRes.newTotalScore >= streamlined.targetScore);
  assert.ok(fullRes.selectedItems.length > 0);
  // Must never include active squad starters
  for (const p of fullRes.selectedItems) {
    assert.equal(activeIds.has(p.id), false);
  }

  // Duplicate-only partial mode should pick only duplicate / storage untradeables
  const dupRes = solveStreamlinedSBC(
    { ...streamlined, targetScore: 5000 },
    inv,
    locks,
    settings,
    activeIds,
    'duplicates_only'
  );
  assert.ok(dupRes.selectedItems.length > 0);
  assert.equal(dupRes.partial, true);
  for (const p of dupRes.selectedItems) {
    assert.equal(p.isDuplicate || p.isStorage, true);
    assert.equal(p.isTradeable, false);
  }
});

test('templateEngine, fodderAnalyzer, cardEnhancer helpers, and packDuplicateTools work cleanly', async () => {
  const bridge = new MockEABridge();
  const inv = await bridge.getAllInventory();
  const activeIds = await bridge.getActiveSquadPlayerIds();
  const locks = new LockManager(false);
  const settings = freshSettings();

  // Template application
  const challenge = (await bridge.getCurrentChallenge()) as TraditionalSBCChallenge;
  const tplRes = applyTemplate(PRESET_TEMPLATES[0], challenge, inv, locks, settings, activeIds);
  assert.ok('squad' in tplRes);
  assert.ok(tplRes.squad.filter(Boolean).length >= 5);

  // Fodder analyzer (defaults to standard Gold/Silver/Bronze, excluding special/promo/icon/hero/evo/holo)
  const report = analyzeFodderInventory(inv, locks, settings, activeIds);
  assert.equal(report.rarityFilter, 'standard_gsb');
  assert.ok(report.excludedNonMatchingRarity > 0);
  assert.equal(report.totalCards + report.excludedNonMatchingRarity + report.excludedLoans, inv.length);
  assert.ok(report.totalStorage >= 5);
  assert.ok(report.totalDuplicates >= 5);
  assert.ok(report.squadReadiness.some((r) => r.targetRating === 84 && r.possibleSquads >= 1));

  // Price formatting & Meta badge
  assert.equal(formatCompactPrice(17800), '17.8K');
  assert.equal(formatCompactPrice(184000), '184K');
  assert.equal(formatCompactPrice(1250000), '1.25M');
  assert.equal(formatCompactPrice(null, true), 'EXT');
  const mbappe = inv.find((p) => p.id === 1001)!;
  assert.equal(computeMetaBadge(mbappe).tier, 'S');

  // Unassigned pack organizer + ActionQueue execution
  const unassigned = await bridge.getUnassignedPlayers();
  const cap = await bridge.getStorageCapacity();
  const plan = planUnassignedActions(unassigned, cap.used, cap.max, locks, 'smart_organize');
  assert.equal(plan.toStorageCount, 2); // Palhinha + Pope (UT dupes)
  assert.equal(plan.toTransferCount, 1); // Bowen (tradeable dupe)
  assert.equal(plan.toClubCount, 1); // Merino (new card)

  const queue = new ActionQueue({ minDelayMs: 0, maxDelayMs: 0, maxPerMinute: 60 });
  const exec = await executeUnassignedPlan(plan, bridge, queue);
  assert.equal(exec.movedToStorage, 2);
  assert.equal(exec.movedToTransfer, 1);
  assert.equal(exec.movedToClub, 1);
  assert.equal((await bridge.getUnassignedPlayers()).length, 0);
});

test('ActionQueue supports abort mid-batch', async () => {
  const queue = new ActionQueue({ minDelayMs: 0, maxDelayMs: 0, maxPerMinute: 60 });
  let ran = 0;
  const tasks = [1, 2, 3, 4].map((n) => ({
    label: `Task ${n}`,
    run: async () => {
      ran += 1;
      if (n === 2) queue.abort();
      return n;
    },
  }));
  const res = await queue.runBatch(tasks);
  assert.equal(res.aborted, true);
  assert.equal(ran, 2);
});

test('Regression: Winter Wildcards Crafting Upgrade (7 players, 4 bricks, PLAYER_QUALITY Min. Gold with count=-1) selects ONLY Gold cards', async () => {
  const bridge = new MockEABridge();
  const inv = await bridge.getAllInventory();
  const activeIds = await bridge.getActiveSquadPlayerIds();
  const locks = new LockManager(false);
  const settings = freshSettings();

  // Simulate exact EA UTSBCEligibilityDTO for "Player Quality: Min. Gold" (key=3, scope=0, val=[3], count=-1)
  const rawQualityDto = {
    scope: 0, // GREATER
    count: -1, // EA sentinel meaning ALL players in squad
    keys: () => [3],
    getValue: (k: number) => (k === 3 ? [3] : [-1]),
    buildString: () => 'Player Quality: Min. Gold',
  };
  const rawCountDto = {
    scope: 2, // EXACT
    count: 7,
    keys: () => [2],
    getValue: (k: number) => (k === 2 ? [7] : [-1]),
    buildString: () => 'Number of Players in the Squad: 7',
  };

  const parsedQuality = parseEAEligibilityRequirement(rawQualityDto)!;
  const parsedCount = parseEAEligibilityRequirement(rawCountDto)!;
  assert.equal(parsedQuality.requirementKey, 'PLAYER_QUALITY');
  assert.equal(parsedQuality.scope, 'GREATER');
  assert.equal(parsedQuality.count, -1);
  assert.deepEqual(parsedQuality.eligibilityValues, [3]);
  assert.equal(parsedQuality.label, 'Player Quality: Min. Gold');

  const craftingUpgrade: TraditionalSBCChallenge = {
    kind: 'traditional',
    id: 'ww-crafting-upgrade',
    name: 'Winter Wildcards Crafting Upgrade',
    formationName: 'f352',
    formation: ['BRICK', 'BRICK', 'BRICK', 'BRICK', 'LM', 'CDM', 'CDM', 'RM', 'CAM', 'ST', 'ST'],
    brickIndices: [0, 1, 2, 3],
    existingPlayers: new Array(11).fill(null),
    constraints: [parsedQuality, parsedCount],
  };

  const res = solveTraditionalSBC(craftingUpgrade, inv, locks, settings, activeIds);
  assert.equal(res.success, true, `Expected valid gold squad, warnings: ${res.warnings.join('; ')}`);

  const filled = res.squad.filter(Boolean);
  assert.equal(filled.length, 7);
  // Every single chosen player MUST be Gold (rating >= 75, tier === 3) — NEVER Bronze 62-63!
  for (const p of filled) {
    assert.ok(p!.rating >= 75, `Found non-gold player ${p!.name} (${p!.rating})`);
  }

  // Verify bronze squad explicitly FAILS PLAYER_QUALITY count=-1
  const bronzeSeven = inv.filter((p) => p.rating <= 74).slice(0, 7);
  const badSquad = [null, null, null, null, ...bronzeSeven];
  while (badSquad.length < 11) badSquad.push(null);
  const badEval = evaluateConstraints(
    badSquad,
    craftingUpgrade.formation,
    craftingUpgrade.brickIndices,
    craftingUpgrade.constraints
  );
  assert.equal(badEval.valid, false);
  assert.equal(badEval.details[0].passed, false);
});

test('Regression: normalizeEAItem invokes UTItemEntity.isDuplicate() method instead of treating function as truthy', () => {
  // Stub minimal window so getPageWindow() works in Node
  const origWindow = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).window = globalThis;
  try {
    const rawNonDup = {
      id: 999001,
      definitionId: 200100,
      databaseId: 200100,
      rating: 62,
      rareflag: 0,
      tradable: false,
      duplicateId: 0,
      isDuplicate: () => false,
      getTier: () => 1,
      isPlayer: () => true,
      _staticData: { name: 'Dürr' },
    };
    const item = normalizeEAItem(rawNonDup);
    assert.equal(item.isDuplicate, false);
    assert.equal(item.isTradeable, false);
    assert.equal(item.sourceTag, 'UT');
    assert.equal(item.ratingTier, 1);

    const rawActualDup = {
      ...rawNonDup,
      id: 999002,
      duplicateId: 999001,
      isDuplicate: () => true,
    };
    const dupItem = normalizeEAItem(rawActualDup);
    assert.equal(dupItem.isDuplicate, true);
    assert.equal(dupItem.sourceTag, 'DUP');
  } finally {
    if (origWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = origWindow;
  }
});

test('Regression: parseEAEligibilityRequirement and evaluateConstraints handle combined requirements', async () => {
  const bridge = new MockEABridge();
  const inv = await bridge.getAllInventory();
  const rawCombined = {
    scope: 0, // GREATER
    count: 2,
    keys: () => [11, 26], // LEAGUE_ID + PLAYER_MIN_OVR
    getValue: (k: number) => (k === 11 ? [13] : k === 26 ? [85] : [-1]),
    buildString: () => 'Premier League + Min. 85 OVR: Min. 2',
  };
  const parsed = parseEAEligibilityRequirement(rawCombined)!;
  assert.equal(parsed.terms?.length, 2);

  const formation = ['GK', 'LB', 'CB', 'CB', 'RB', 'CDM', 'CM', 'CM', 'LW', 'ST', 'RW'];
  // Pick 11 players with at least 2 EPL >= 85
  const eplHigh = inv.filter((p) => p.leagueId === 13 && p.rating >= 85).slice(0, 3);
  const others = inv.filter((p) => !eplHigh.some((h) => h.baseId === p.baseId)).slice(0, 8);
  const squad = [...eplHigh, ...others];
  const ev = evaluateConstraints(squad, formation, [], [parsed]);
  assert.equal(ev.valid, true);
  assert.equal(ev.details[0].passed, true);
});

test('Inventory reading and async SBC solving emit structured progress events', async () => {
  const bridge = new MockEABridge();
  const invPhases: string[] = [];
  const inv = await bridge.getAllInventory((p) => invPhases.push(p.phase));
  assert.deepEqual(invPhases, ['storage', 'unassigned', 'transfer', 'club', 'done']);

  const activeIds = await bridge.getActiveSquadPlayerIds();
  const locks = new LockManager(false);
  const settings = freshSettings();
  const challenge = (await bridge.getCurrentChallenge()) as TraditionalSBCChallenge;

  const solvePhases: string[] = [];
  const res = await solveTraditionalSBCAsync(challenge, inv, locks, settings, activeIds, (sp) => {
    solvePhases.push(sp.phase);
  });

  assert.equal(res.success, true);
  assert.ok(solvePhases.includes('filtering'));
  assert.ok(solvePhases.includes('searching'));
  assert.ok(solvePhases.includes('polishing'));
  assert.equal(solvePhases[solvePhases.length - 1], 'done');
});

test('Multi-plan Traditional & Streamlined solvers generate all 7 plans (incl. transfer_first) respecting each pool boundary', async () => {
  const bridge = new MockEABridge();
  const baseInv = await bridge.getAllInventory();
  // Add extra tradeable gold cards so tradeable_only plan has enough cards to verify strict filtering
  const extraTradeables = baseInv
    .filter((p) => !p.isStorage && !p.isUnassigned && !p.isTransferList && p.rating >= 82 && p.rating <= 87)
    .slice(0, 12)
    .map((p, idx) => ({
      ...p,
      id: 9000 + idx,
      definitionId: 90000 + idx,
      baseId: 90000 + idx,
      isTradeable: true,
      isStorage: false,
      isDuplicate: false,
      sourceTag: 'TRD' as const,
    }));
  const inv = [...baseInv, ...extraTradeables];
  const activeIds = await bridge.getActiveSquadPlayerIds();
  const locks = new LockManager(false);
  const settings = freshSettings();
  // Even if global untradeableOnly is true, tradeable_only & transfer_first plans must still solve with tradeable cards
  settings.protection.untradeableOnly = true;

  const challenge = (await bridge.getCurrentChallenge()) as TraditionalSBCChallenge;
  const tradPlans = await solveTraditionalSBCPlansAsync(challenge, inv, locks, settings, activeIds);
  assert.equal(tradPlans.length, 7);
  const byId = Object.fromEntries(tradPlans.map((p) => [p.id, p]));

  assert.equal(byId.balanced.result.success, true);
  assert.equal(byId.transfer_first.result.success, true);
  const tradTfFreed = countTransferListSlotsFreed(byId.transfer_first.result.squad);
  assert.equal(tradTfFreed.direct, 0, 'SBC plans must NEVER directly pick Transfer List players');
  assert.ok(
    tradTfFreed.dupUnblock >= 1,
    'transfer_first plan must prioritize Club copies whose duplicate is waiting on Transfer List'
  );
  for (const plan of tradPlans) {
    assert.equal(
      plan.result.squad.some((p) => Boolean(p?.isTransferList)),
      false,
      `Traditional plan "${plan.id}" must NEVER place Transfer List players directly into SBC`
    );
  }
  assert.equal(byId.no_storage.result.success, true);
  assert.equal(byId.untradeable_only.result.success, true);
  assert.equal(byId.tradeable_only.result.success, true);
  assert.equal(byId.min_streamlined_cost.result.success, true);

  // Verify strict pool boundaries
  assert.equal(byId.no_storage.result.squad.some((p) => p?.isStorage), false);
  assert.equal(byId.untradeable_only.result.squad.some((p) => p?.isTradeable), false);
  assert.equal(byId.tradeable_only.result.squad.some((p) => p && !p.isTradeable), false);
  assert.equal(byId.storage_only.result.squad.filter(Boolean).every((p) => p!.isStorage), true);
  assert.ok(byId.min_streamlined_cost.totalStreamlinedScore > 0);

  // Streamlined 7-plan solver
  const streamlined: StreamlinedSBCChallenge = {
    kind: 'streamlined',
    id: 'multi-stream',
    name: 'Multi Streamlined',
    targetScore: 1200,
    currentScore: 200,
    minRating: 75,
    maxSubmitBatch: 15,
  };
  const streamPlans = await solveStreamlinedSBCPlansAsync(
    streamlined,
    inv,
    locks,
    settings,
    activeIds
  );
  assert.equal(streamPlans.length, 7);
  const sById = Object.fromEntries(streamPlans.map((p) => [p.id, p]));
  assert.equal(sById.balanced.result.success, true);
  assert.equal(sById.transfer_first.result.success, true);
  const streamTfFreed = countTransferListSlotsFreed(sById.transfer_first.result.selectedItems);
  assert.equal(streamTfFreed.direct, 0, 'Streamlined plans must NEVER pick Transfer List players directly');
  assert.ok(streamTfFreed.dupUnblock >= 1, 'Streamlined transfer_first must pick Club TL-duplicate copy');
  for (const plan of streamPlans) {
    assert.equal(
      plan.result.selectedItems.some((p) => Boolean(p.isTransferList)),
      false,
      `Streamlined plan "${plan.id}" must NEVER pick Transfer List players directly`
    );
  }
  assert.equal(sById.no_storage.result.selectedItems.some((p) => p.isStorage), false);
  assert.equal(sById.untradeable_only.result.selectedItems.some((p) => p.isTradeable), false);
  assert.equal(sById.tradeable_only.result.selectedItems.some((p) => !p.isTradeable), false);
  assert.equal(sById.storage_only.result.selectedItems.every((p) => p.isStorage), true);
  assert.equal(sById.min_streamlined_cost.result.success, true);
});

test('EA mutation hooks fire idempotently on SBC submit, pack open, and item move/discard, while deduplicating concurrent RealEABridge scans', async () => {
  const origWindow = (globalThis as Record<string, unknown>).window;
  const fakeWin: Record<string, any> = {};

  function makeEAObservable(response: any, delayMs = 5) {
    const observers = new Map<any, (sender: any, res: any) => void>();
    setTimeout(() => {
      for (const [, cb] of Array.from(observers.entries())) {
        cb(null, response);
      }
    }, delayMs);
    return {
      observe(scope: any, cb: (sender: any, res: any) => void) {
        observers.set(scope, cb);
      },
      unobserve(scope: any) {
        observers.delete(scope);
      },
    };
  }

  let clubSearchCalls = 0;
  let storageSearchCalls = 0;
  let liveClubRaw = [
    { id: 501, definitionId: 9501, rating: 84, tradable: false, isPlayer: () => true, _staticData: { name: 'Card A' } },
    { id: 502, definitionId: 9502, rating: 85, tradable: false, isPlayer: () => true, _staticData: { name: 'Card B' } },
  ];
  let liveStorageRaw = [
    { id: 601, definitionId: 9601, rating: 84, tradable: false, isPlayer: () => true, _staticData: { name: 'Storage A' } },
  ];
  let liveUnassignedRaw: any[] = [];

  class MockUTSBCService {
    submitChallenge(_challenge: any) {
      return makeEAObservable({ success: true, status: 200 });
    }
    submitFailedChallenge(_challenge: any) {
      return makeEAObservable({ success: false, status: 461 });
    }
  }
  class MockUTStorePackEntity {
    open() {
      return makeEAObservable({ success: true, status: 200 });
    }
  }
  class MockUTStoreService {
    openPack() {
      return makeEAObservable({ success: true, status: 200 });
    }
  }
  class MockUTItemService {
    move(_items: any, _pile: number) {
      return makeEAObservable({ success: true, status: 200 });
    }
    discard(_items: any) {
      return makeEAObservable({ success: true, status: 200 });
    }
    searchStorageItems(_criteria: any) {
      storageSearchCalls += 1;
      return makeEAObservable({ success: true, status: 200, response: { items: liveStorageRaw, endOfList: true } }, 15);
    }
    requestUnassignedItems() {
      return makeEAObservable({ success: true, status: 200, response: { items: liveUnassignedRaw } }, 5);
    }
  }

  fakeWin.UTSBCService = MockUTSBCService;
  fakeWin.UTStorePackEntity = MockUTStorePackEntity;
  fakeWin.UTStoreService = MockUTStoreService;
  fakeWin.UTItemService = MockUTItemService;
  fakeWin.UTBucketedItemSearchViewModel = class {
    searchCriteria = { count: 91, offset: 0 };
  };
  fakeWin.services = {
    SBC: new MockUTSBCService(),
    Store: new MockUTStoreService(),
    Item: new MockUTItemService(),
    Club: {
      search: (_criteria: any) => {
        clubSearchCalls += 1;
        return makeEAObservable({ success: true, status: 200, response: { items: liveClubRaw, endOfList: true } }, 15);
      },
    },
  };

  (globalThis as Record<string, unknown>).window = fakeWin;
  try {
    const events: PoolMutationEvent[] = [];
    const handlersRef = {
      current: {
        onRenderCard: () => {},
        onSBCPanelReady: () => {},
        onPoolMutated: (ev: PoolMutationEvent) => events.push(ev),
      },
    };

    // Call installEAPrototypeHooks TWICE to prove strict idempotency
    installEAPrototypeHooks(handlersRef);
    installEAPrototypeHooks(handlersRef);

    // 1. RealEABridge concurrent getAllInventory deduplicates into ONE scan
    const bridge = new RealEABridge();
    const [inv1, inv2] = await Promise.all([
      bridge.getAllInventory(),
      bridge.getAllInventory(),
    ]);
    assert.equal(clubSearchCalls, 1);
    assert.equal(storageSearchCalls, 1);
    assert.equal(inv1.length, 3);
    assert.equal(inv2.length, 3);

    // 2. SBC submit succeeds -> extracts player IDs (not challenge.id!) and fires ONCE
    const fakeChallenge = {
      id: 77777, // challenge ID must NOT leak into removedIds
      squad: {
        _players: [{ _item: { id: 501 } }, { _item: { id: 601 } }, { _item: null }],
      },
    };
    fakeWin.services.SBC.submitChallenge(fakeChallenge);
    fakeWin.services.SBC.submitFailedChallenge(fakeChallenge); // failed response must NOT emit
    await new Promise((r) => setTimeout(r, 25));

    const sbcEvents = events.filter((e) => e.reason === 'sbc_submit');
    assert.equal(sbcEvents.length, 1);
    assert.deepEqual(sbcEvents[0].removedIds?.sort((a, b) => a - b), [501, 601]);

    // Immediate cache removal strips submitted IDs even before full re-fetch
    bridge.removeItemsFromCache(sbcEvents[0].removedIds ?? []);
    const cachedAfterRemove = await bridge.getClubPlayers(false);
    assert.deepEqual(cachedAfterRemove.map((p) => p.id), [502]);

    // 3. Pack open via UTStorePackEntity.prototype.open & services.Store.openPack
    const pack = new MockUTStorePackEntity();
    pack.open();
    fakeWin.services.Store.openPack();
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(events.filter((e) => e.reason === 'pack_open').length, 2);

    // 4. Item.move: external player move emits item_move; non-player move skipped; internal bridge.moveItem skipped
    fakeWin.services.Item.move({ id: 502, isPlayer: () => true }, 7);
    fakeWin.services.Item.move({ id: 888, isPlayer: () => false }, 7); // badge/contract
    await bridge.moveItem(inv1[0], 'storage'); // internal ActionQueue move
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(events.filter((e) => e.reason === 'item_move').length, 1);

    // 5. Item.discard extracts discarded player IDs
    fakeWin.services.Item.discard([{ id: 502, isPlayer: () => true }]);
    await new Promise((r) => setTimeout(r, 25));
    const discardEv = events.find((e) => e.reason === 'item_discard');
    assert.ok(discardEv);
    assert.deepEqual(discardEv.removedIds, [502]);

    // 6. After invalidateCache(), next getAllInventory re-fetches newly packed cards & drops submitted ones
    liveClubRaw = [
      { id: 502, definitionId: 9502, rating: 85, tradable: false, isPlayer: () => true, _staticData: { name: 'Card B' } },
    ];
    liveStorageRaw = [];
    liveUnassignedRaw = [
      { id: 901, definitionId: 9901, rating: 88, tradable: false, isPlayer: () => true, _staticData: { name: 'New Pack Pull' } },
    ];
    bridge.invalidateCache();
    const freshInv = await bridge.getAllInventory();
    assert.equal(clubSearchCalls, 2);
    assert.equal(freshInv.some((p) => p.id === 501), false);
    assert.equal(freshInv.some((p) => p.id === 901 && p.isUnassigned), true);
  } finally {
    if (origWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = origWindow;
  }
});

test('Regression: RealEABridge.syncMainView dirties EA item piles and refreshes mounted Unassigned view while skipping detached controllers', async () => {
  const origWindow = (globalThis as Record<string, unknown>).window;
  const dirtyCalls: number[] = [];
  let unassignedResetCount = 0;
  let mountedRefreshCalls = 0;
  let detachedRefreshCalls = 0;
  let transferRefreshCalls = 0;
  let hookedInternalCalls = 0;

  let detailClearCalls = 0;

  class MockUnassignedCtrl {
    public viewObj: any;
    constructor(viewObj: any) {
      this.viewObj = viewObj;
    }
    getView() {
      return this.viewObj;
    }
    getUnassignedItems(...args: any[]) {
      assert.equal(args.length, 0, 'EA native getUnassignedItems should be called with 0 args');
      if (this.viewObj) mountedRefreshCalls += 1;
      else detachedRefreshCalls += 1;
    }
    _getUnassignedItems() {
      hookedInternalCalls += 1;
    }
  }

  class MockDetailCtrl {
    getView() {
      return { getRootElement: () => ({ isConnected: true }) };
    }
    getItem() {
      return { id: 101 };
    }
    clear() {
      detailClearCalls += 1;
    }
  }

  class MockTransferCtrl {
    getView() {
      return { getRootElement: () => ({ isConnected: true }) };
    }
    refreshList() {
      transferRefreshCalls += 1;
    }
  }

  const mountedUnassigned = new MockUnassignedCtrl({
    getRootElement: () => ({ isConnected: true }),
  });
  const detachedUnassigned = new MockUnassignedCtrl(null);
  const disconnectedUnassigned = new MockUnassignedCtrl({
    getRootElement: () => ({ isConnected: false }),
  });
  disconnectedUnassigned.getUnassignedItems = () => {
    detachedRefreshCalls += 1;
  };
  const detailCtrl = new MockDetailCtrl();
  const transferCtrl = new MockTransferCtrl();

  const splitView = {
    listViewController: mountedUnassigned,
    detailViewController: detailCtrl,
    childViewControllers: [detachedUnassigned, disconnectedUnassigned, transferCtrl],
  };

  const fakeWin: Record<string, any> = {
    ItemPile: { TRANSFER: 5, PURCHASED: 6, CLUB: 7, INBOX: 8, STORAGE: 11 },
    UTUnassignedItemsViewController: MockUnassignedCtrl,
    UTItemDetailsViewController: MockDetailCtrl,
    UTTransferListViewController: MockTransferCtrl,
    repositories: {
      Item: {
        setDirty: (pile: number) => dirtyCalls.push(pile),
      },
    },
    services: {
      Item: {
        itemDao: {
          itemRepo: {
            unassigned: {
              reset: () => {
                unassignedResetCount += 1;
              },
            },
          },
        },
      },
    },
    getAppMain: () => ({
      getRootViewController: () => ({
        getPresentedViewController: () => ({
          getCurrentViewController: () => ({
            getCurrentController: () => splitView,
          }),
        }),
      }),
    }),
  };

  (globalThis as Record<string, unknown>).window = fakeWin;
  try {
    installEAPrototypeHooks({
      current: { onRenderCard: () => {}, onSBCPanelReady: () => {} },
    });

    const bridge = new RealEABridge();
    await bridge.syncMainView({ movedDestinations: ['storage', 'transfer'], movedIds: [101, 102] });

    assert.equal(unassignedResetCount, 1);
    assert.ok(dirtyCalls.includes(6)); // PURCHASED
    assert.ok(dirtyCalls.includes(8)); // INBOX
    assert.ok(dirtyCalls.includes(11)); // STORAGE
    assert.equal(mountedRefreshCalls, 1);
    assert.equal(detachedRefreshCalls, 0);
    assert.equal(detailClearCalls, 1);
    assert.equal(transferRefreshCalls, 1);

    // Verify _getUnassignedItems hook dirties PURCHASED & INBOX automatically
    dirtyCalls.length = 0;
    mountedUnassigned._getUnassignedItems();
    assert.equal(hookedInternalCalls, 1);
    assert.deepEqual(dirtyCalls, [6, 8]);
  } finally {
    if (origWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = origWindow;
  }
});

test('Fodder analysis excludes match-count loans, expired loans, and time-limited loans completely', async () => {
  const bridge = new MockEABridge();
  const baseInv = await bridge.getAllInventory();
  const activeIds = await bridge.getActiveSquadPlayerIds();
  const locks = new LockManager(false);
  const settings = freshSettings();

  const baseReport = analyzeFodderInventory(baseInv, locks, settings, activeIds);
  assert.equal(baseReport.excludedLoans, 0);

  const sample = baseInv.find((p) => p.rating === 88)!;
  const loanCards = [
    { ...sample, id: 88001, name: 'Loan Icon 94', rating: 94, loans: 5, isTimeLimited: false, marketPrice: 1200000 },
    { ...sample, id: 88002, name: 'Expired Loan 91', rating: 91, loans: 0, isTimeLimited: false, marketPrice: 500000 },
    { ...sample, id: 88003, name: 'Timed Loan 92', rating: 92, loans: -1, isTimeLimited: true, marketPrice: 800000 },
  ];

  const reportWithLoans = analyzeFodderInventory(
    [...baseInv, ...loanCards],
    locks,
    settings,
    activeIds
  );

  assert.equal(reportWithLoans.excludedLoans, 3);
  assert.equal(reportWithLoans.totalCards, baseReport.totalCards);
  assert.equal(reportWithLoans.totalUnlocked, baseReport.totalUnlocked);
  assert.equal(reportWithLoans.totalProtected, baseReport.totalProtected);
  assert.equal(reportWithLoans.totalEstimatedValue, baseReport.totalEstimatedValue);
  assert.deepEqual(reportWithLoans.squadReadiness, baseReport.squadReadiness);
  const b91Base = baseReport.buckets.find((b) => b.bucket === '91+')!;
  const b91WithLoans = reportWithLoans.buckets.find((b) => b.bucket === '91+')!;
  assert.equal(b91WithLoans.total, b91Base.total);
  assert.equal(b91WithLoans.lockedOrProtected, b91Base.lockedOrProtected);
  assert.equal(b91WithLoans.estimatedValue, b91Base.estimatedValue);
});

test('Regression: RealEABridge club & storage searches honor retrievedAll, set SearchType.PLAYER, and never duplicate cards across pages', async () => {
  const origWindow = (globalThis as Record<string, unknown>).window;
  let storageCalls = 0;
  let clubCalls = 0;
  const seenClubCriteriaTypes: unknown[] = [];

  function syncObs(response: any) {
    return {
      observe(_scope: any, cb: (s: any, r: any) => void) {
        setTimeout(() => cb(null, response), 1);
      },
      unobserve() {},
    };
  }

  const fakeWin: Record<string, any> = {
    SearchType: { PLAYER: 'player' },
    UTItemSearchViewModel: class {
      searchCriteria: Record<string, any> = {};
    },
    UTSearchCriteriaDTO: class {},
    services: {
      Item: {
        // Simulate EA searchStorageItems returning same 2 items without `endOfList`
        searchStorageItems: () => {
          storageCalls += 1;
          return syncObs({
            success: true,
            status: 200,
            response: {
              items: [
                { id: 701, definitionId: 9701, rating: 84, isPlayer: () => true, _staticData: { name: 'Sto 84' } },
                { id: 702, definitionId: 9702, rating: 86, isPlayer: () => true, _staticData: { name: 'Sto 86' } },
              ],
            },
          });
        },
        requestUnassignedItems: () =>
          syncObs({ success: true, status: 200, response: { items: [] } }),
      },
      Club: {
        // Simulate EA returning smaller page size (2 items/page < 91) until retrievedAll: true
        search: (criteria: any) => {
          clubCalls += 1;
          seenClubCriteriaTypes.push(criteria.type);
          if (criteria.offset === 0) {
            return syncObs({
              success: true,
              status: 200,
              response: {
                retrievedAll: false,
                items: [
                  { id: 801, definitionId: 9801, rating: 83, isPlayer: () => true, _staticData: { name: 'Club 83' } },
                  { id: 802, definitionId: 9802, rating: 85, isPlayer: () => true, _staticData: { name: 'Club 85' } },
                ],
              },
            });
          }
          return syncObs({
            success: true,
            status: 200,
            response: {
              retrievedAll: true,
              items: [
                { id: 802, definitionId: 9802, rating: 85, isPlayer: () => true, _staticData: { name: 'Club 85' } }, // overlapping dup
                { id: 803, definitionId: 9803, rating: 88, isPlayer: () => true, _staticData: { name: 'Club 88' } },
              ],
            },
          });
        },
      },
    },
  };

  (globalThis as Record<string, unknown>).window = fakeWin;
  try {
    const bridge = new RealEABridge();
    const all = await bridge.getAllInventory();

    // Storage returned same IDs on page 2 -> stopped immediately instead of looping 10x
    assert.ok(storageCalls <= 2);
    // Club paginated across 2 pages despite page size 2 < 91 and stopped on retrievedAll: true
    assert.equal(clubCalls, 2);
    assert.deepEqual(seenClubCriteriaTypes, ['player', 'player']);

    // Exact unique count: 2 storage + 3 unique club = 5 cards (zero duplicates!)
    assert.equal(all.length, 5);
    assert.deepEqual(
      all.map((p) => p.rating).sort((a, b) => a - b),
      [83, 84, 85, 86, 88]
    );
  } finally {
    if (origWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = origWindow;
  }
});

test('Non-Common rarity badge returns null for Common cards and labels every Rare, TOTW, Icon, Hero, EVO, and Special card', () => {
  const baseCommon = {
    rarityId: 0,
    rarityName: undefined as string | undefined,
    isSpecial: false,
    isIcon: false,
    isHero: false,
    holographic: 'none' as const,
    sourceTag: 'UT' as const,
  };

  assert.equal(isNonCommonCard(baseCommon), false);
  assert.equal(getNonCommonRarityBadge(baseCommon), null);

  // Rare Gold/Silver/Bronze (rarityId = 1)
  const rare = getNonCommonRarityBadge({ ...baseCommon, rarityId: 1 });
  assert.deepEqual(rare, { label: '★RARE', title: '稀有卡 (Rare)', variant: 'rare' });

  // TOTW (rarityId = 3)
  const totw = getNonCommonRarityBadge({ ...baseCommon, rarityId: 3, isSpecial: true });
  assert.equal(totw?.label, 'TOTW');
  assert.equal(totw?.variant, 'totw');

  // Icon & Hero
  const icon = getNonCommonRarityBadge({ ...baseCommon, rarityId: 12, isSpecial: true, isIcon: true });
  assert.equal(icon?.label, 'ICON');
  assert.equal(icon?.variant, 'icon');

  const hero = getNonCommonRarityBadge({ ...baseCommon, rarityId: 72, isSpecial: true, isHero: true });
  assert.equal(hero?.label, 'HERO');
  assert.equal(hero?.variant, 'hero');

  // Evolution card even if rarityId === 0
  const evo = getNonCommonRarityBadge({ ...baseCommon, sourceTag: 'EVO' });
  assert.equal(evo?.label, 'EVO');
  assert.equal(evo?.variant, 'special');

  // Short EA localized promo name vs long promo name fallback
  const shortPromo = getNonCommonRarityBadge({
    ...baseCommon,
    rarityId: 99,
    isSpecial: true,
    rarityName: 'WW',
  });
  assert.equal(shortPromo?.label, 'WW');
  assert.equal(shortPromo?.variant, 'special');

  const longPromo = getNonCommonRarityBadge({
    ...baseCommon,
    rarityId: 105,
    isSpecial: true,
    rarityName: 'Winter Wildcards',
  });
  assert.equal(longPromo?.label, '★SPEC');
  assert.equal(longPromo?.title, 'Winter Wildcards');
  assert.equal(longPromo?.variant, 'special');

  // Verify normalizeEAItem extracts localized rarityName from EA's Localization service
  const origWindow = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).window = {
    services: {
      Localization: {
        localize: (key: string) => (key === 'item.raretype11' ? 'Team of the Season' : key),
      },
    },
  };
  try {
    const normalized = normalizeEAItem({
      id: 7701,
      definitionId: 97701,
      rating: 91,
      rareflag: 11,
      tradable: false,
      isPlayer: () => true,
      _staticData: { name: 'TOTS Star' },
    });
    assert.equal(normalized?.rarityId, 11);
    assert.equal(normalized?.rarityName, 'Team of the Season');
    const badge = getNonCommonRarityBadge(normalized!);
    assert.equal(badge?.label, 'TOTS');
    assert.equal(badge?.title, 'Team of the Season');
  } finally {
    if (origWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = origWindow;
  }
});

test('Single-slot SBC replacement respects active plan boundaries, preserves constraints, avoids duplicate baseIds, and cycles candidates', async () => {
  const bridge = new MockEABridge();
  const inv = await bridge.getAllInventory();
  const activeIds = await bridge.getActiveSquadPlayerIds();
  const locks = new LockManager(false);
  const settings = freshSettings();

  // 1. Traditional SBC: solve untradeable_only plan and swap slot 0
  const tradChallenge = (await bridge.getCurrentChallenge()) as TraditionalSBCChallenge;
  const tradPlans = await solveTraditionalSBCPlansAsync(tradChallenge, inv, locks, settings, activeIds);
  const utPlan = tradPlans.find((p) => p.id === 'untradeable_only')!;
  assert.equal(utPlan.result.success, true);

  const originalSlot0 = utPlan.result.squad[0]!;
  const otherBaseIds = new Set(
    utPlan.result.squad
      .filter((p, idx) => idx !== 0 && p !== null)
      .map((p) => p!.baseId || p!.definitionId)
  );

  const cands1 = findTraditionalSlotReplacements(
    tradChallenge,
    utPlan.result.squad,
    0,
    inv,
    locks,
    settings,
    activeIds,
    { planId: 'untradeable_only', limit: 15 }
  );
  assert.ok(cands1.length >= 2, `Expected >=2 valid untradeable replacements for slot 0, got ${cands1.length}`);
  for (const c of cands1) {
    assert.equal(c.player.isTradeable, false, 'untradeable_only replacement must be untradeable');
    assert.notEqual(c.player.id, originalSlot0.id);
    assert.equal(otherBaseIds.has(c.player.baseId || c.player.definitionId), false);
    assert.equal(c.evaluation.valid, true);
  }

  // Apply first replacement and verify updated squad result stays valid with only slot 0 changed
  const swappedSquad = utPlan.result.squad.slice();
  swappedSquad[0] = cands1[0].player;
  const updatedTrad = buildTraditionalResultFromSquad(tradChallenge, swappedSquad, settings, 'untradeable_only');
  assert.equal(updatedTrad.success, true);
  assert.equal(updatedTrad.squad[0]?.id, cands1[0].player.id);

  // Cycling with excludedIds rotates to a different replacement candidate
  const cands2 = findTraditionalSlotReplacements(
    tradChallenge,
    swappedSquad,
    0,
    inv,
    locks,
    settings,
    activeIds,
    { planId: 'untradeable_only', excludedIds: new Set([originalSlot0.id, cands1[0].player.id]), limit: 15 }
  );
  assert.ok(cands2.length >= 1);
  assert.notEqual(cands2[0].player.id, originalSlot0.id);
  assert.notEqual(cands2[0].player.id, cands1[0].player.id);

  // 2. Streamlined SBC: solve no_storage plan and verify single-item swap stays >= targetScore and avoids storage
  const streamlined: StreamlinedSBCChallenge = {
    kind: 'streamlined',
    id: 'swap-stream-test',
    name: 'Swap Streamlined Test',
    targetScore: 1000,
    currentScore: 100,
    minRating: 75,
    maxSubmitBatch: 15,
  };
  const streamPlans = await solveStreamlinedSBCPlansAsync(streamlined, inv, locks, settings, activeIds);
  const noStoPlan = streamPlans.find((p) => p.id === 'no_storage')!;
  assert.equal(noStoPlan.result.success, true);

  const streamCands = findStreamlinedItemReplacements(
    streamlined,
    noStoPlan.result.selectedItems,
    0,
    inv,
    locks,
    settings,
    activeIds,
    { planId: 'no_storage', limit: 10 }
  );
  assert.ok(streamCands.length >= 1, 'Expected valid streamlined replacement under no_storage');
  for (const c of streamCands) {
    assert.equal(c.player.isStorage, false);
    assert.equal(c.meetsTarget, true);
  }

  const newItems = noStoPlan.result.selectedItems.slice();
  newItems[0] = streamCands[0].player;
  const updatedStream = buildStreamlinedResultFromItems(streamlined, newItems, settings, 'no_storage');
  assert.equal(updatedStream.success, true);
  assert.equal(updatedStream.selectedItems[0].id, streamCands[0].player.id);
});

test('RealEABridge.moveItemsBatch, Home Unassigned tile sync, and saveTraditionalSquad refresh EA main UI controllers reliably', async () => {
  const origWindow = (globalThis as Record<string, unknown>).window;
  const moveCalls: Array<{ items: any; pile: number }> = [];
  const dirtyCalls: number[] = [];
  let unassignedResetCount = 0;
  let tileCountSet: number | null = null;
  let challengeDataNotified = 0;
  let squadDataNotified = 0;
  let sbcUpdateSquadCalls = 0;
  let sbcDetailRenderCalls = 0;

  const syncObs = (res: any) => ({
    observe(_s: any, cb: (sender: any, r: any) => void) {
      cb(null, res);
    },
    unobserve() {},
  });

  class MockSbcSplitCtrl {
    getView() {
      return { getRootElement: () => ({ isConnected: true }) };
    }
    updateSquad() {
      sbcUpdateSquadCalls += 1;
    }
  }
  class MockSbcDetailCtrl {
    public className = 'UTSBCSquadDetailPanelViewController';
    getView() {
      return {
        getRootElement: () => ({ isConnected: true }),
        render: () => {
          sbcDetailRenderCalls += 1;
        },
      };
    }
  }
  class MockHomeCtrl {
    getView() {
      return {
        getRootElement: () => ({ isConnected: true }),
        _unassignedTile: {
          setNumberOfItems: (n: number) => {
            tileCountSet = n;
          },
        },
      };
    }
  }

  const rootCtrl = {
    getView: () => ({ getRootElement: () => ({ isConnected: true }) }),
    childViewControllers: [new MockHomeCtrl(), new MockSbcSplitCtrl(), new MockSbcDetailCtrl()],
  };

  const fakeWin: Record<string, any> = {
    ItemPile: { TRANSFER: 5, PURCHASED: 6, CLUB: 7, INBOX: 8, STORAGE: 11 },
    UTSBCSquadSplitViewController: MockSbcSplitCtrl,
    UTSBCSquadDetailPanelViewController: MockSbcDetailCtrl,
    repositories: {
      Item: {
        setDirty: (pile: number) => dirtyCalls.push(pile),
      },
    },
    services: {
      Item: {
        itemDao: {
          itemRepo: {
            unassigned: {
              reset: () => {
                unassignedResetCount += 1;
              },
            },
          },
        },
        move: (items: any, pile: number) => {
          moveCalls.push({ items, pile });
          return syncObs({ success: true, status: 200 });
        },
        requestUnassignedItems: () =>
          syncObs({ success: true, status: 200, response: { items: [{ id: 999 }] } }),
      },
      SBC: {
        saveChallenge: () => syncObs({ success: true, status: 200 }),
        // Simulate loadChallengeData returning empty response (no response.squad)
        loadChallengeData: () => syncObs({ success: true, status: 200, response: {} }),
      },
    },
    getAppMain: () => ({
      getRootViewController: () => rootCtrl,
    }),
  };

  (globalThis as Record<string, unknown>).window = fakeWin;
  try {
    const bridge = new RealEABridge();
    const mockBridge = new MockEABridge();
    const inv = await mockBridge.getAllInventory();
    const pair = inv.slice(0, 2).map((p) => ({ ...p, rawRef: { id: p.id } }));

    // 1. Batch move to CLUB uses ONE native array call & marks piles dirty + resets unassigned repo
    const batchRes = await bridge.moveItemsBatch(pair, 'club');
    assert.equal(batchRes.success, true);
    assert.deepEqual(batchRes.movedIds, [pair[0].id, pair[1].id]);
    assert.equal(moveCalls.length, 1);
    assert.equal(Array.isArray(moveCalls[0].items), true);
    assert.equal(moveCalls[0].pile, 7); // CLUB
    assert.ok(dirtyCalls.includes(6) && dirtyCalls.includes(7));
    assert.equal(unassignedResetCount, 1);

    // 2. syncMainView updates Home Hub Unassigned tile count when user is not on Unassigned screen
    await bridge.syncMainView({ movedDestinations: ['club'], movedIds: batchRes.movedIds });
    assert.equal(tileCountSet, 1);

    // 3. saveTraditionalSquad always notifies challenge + squad + mounted SBC controllers
    const rawChallenge = {
      squad: {
        removeAllItems: () => {},
        setPlayers: () => {},
        onDataChange: {
          notify: () => {
            squadDataNotified += 1;
          },
        },
      },
      onDataChange: {
        notify: () => {
          challengeDataNotified += 1;
        },
      },
    };
    const clubSample = inv.find((p) => !p.isTransferList && !p.isStorage && !p.isUnassigned)!;
    const saveRes = await bridge.saveTraditionalSquad(
      {
        kind: 'traditional',
        id: 'sbc-sync-test',
        name: 'SBC Sync Test',
        formationName: '4-3-3',
        formation: new Array(11).fill('CM'),
        brickIndices: [],
        existingPlayers: new Array(11).fill(null),
        constraints: [],
        rawChallenge,
      },
      [{ ...clubSample, rawRef: { id: clubSample.id } }, ...new Array(10).fill(null)]
    );
    assert.equal(saveRes.success, true);
    assert.equal(challengeDataNotified, 1);
    assert.equal(squadDataNotified, 1);
    assert.equal(sbcUpdateSquadCalls, 1);
    assert.equal(sbcDetailRenderCalls, 1);
  } finally {
    if (origWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = origWindow;
  }
});

test('Fodder analysis excludes special/non-standard cards by default (standard_gsb) and supports strict Common-only mode (common_only)', async () => {
  const bridge = new MockEABridge();
  const inv = await bridge.getAllInventory();
  const activeIds = await bridge.getActiveSquadPlayerIds();
  const locks = new LockManager(false);
  const settings = freshSettings();

  const template = inv.find((p) => p.rating === 84 && p.rarityId === 1)!;
  const customPool = [
    // Common Bronze, Silver, Gold (rarityId = 0)
    { ...template, id: 90001, name: 'Common Bronze', rating: 62, quality: 'bronze' as const, rarityId: 0, isSpecial: false, isIcon: false, isHero: false, holographic: 'none' as const, sourceTag: 'UT' as const },
    { ...template, id: 90002, name: 'Common Silver', rating: 72, quality: 'silver' as const, rarityId: 0, isSpecial: false, isIcon: false, isHero: false, holographic: 'none' as const, sourceTag: 'UT' as const },
    { ...template, id: 90003, name: 'Common Gold', rating: 78, quality: 'gold' as const, rarityId: 0, isSpecial: false, isIcon: false, isHero: false, holographic: 'none' as const, sourceTag: 'STO' as const, isStorage: true },
    // Rare Gold (rarityId = 1) — included in standard_gsb, excluded in common_only
    { ...template, id: 90004, name: 'Rare Gold 88', rating: 88, quality: 'gold' as const, rarityId: 1, isSpecial: false, isIcon: false, isHero: false, holographic: 'none' as const, sourceTag: 'UT' as const },
    // Non-standard Special / TOTW / Icon / Hero / EVO / Holo — excluded in BOTH modes
    { ...template, id: 90005, name: 'TOTW 86', rating: 86, quality: 'special' as const, rarityId: 3, isSpecial: true, isIcon: false, isHero: false, holographic: 'none' as const, sourceTag: 'UT' as const },
    { ...template, id: 90006, name: 'Icon 92', rating: 92, quality: 'special' as const, rarityId: 12, isSpecial: true, isIcon: true, isHero: false, holographic: 'none' as const, sourceTag: 'UT' as const },
    { ...template, id: 90007, name: 'Hero 89', rating: 89, quality: 'special' as const, rarityId: 72, isSpecial: true, isIcon: false, isHero: true, holographic: 'none' as const, sourceTag: 'UT' as const },
    { ...template, id: 90008, name: 'Evo 85', rating: 85, quality: 'gold' as const, rarityId: 0, isSpecial: false, isIcon: false, isHero: false, holographic: 'none' as const, sourceTag: 'EVO' as const },
    { ...template, id: 90009, name: 'Holo 87', rating: 87, quality: 'gold' as const, rarityId: 1, isSpecial: false, isIcon: false, isHero: false, holographic: 'regular' as const, sourceTag: 'HOLO' as const },
  ];

  // Predicate checks
  assert.equal(isStandardGoldSilverBronze(customPool[0]), true);
  assert.equal(isStandardGoldSilverBronze(customPool[3]), true); // Rare Gold
  assert.equal(isStandardGoldSilverBronze(customPool[4]), false); // TOTW
  assert.equal(isStandardGoldSilverBronze(customPool[5]), false); // Icon
  assert.equal(isStandardGoldSilverBronze(customPool[7]), false); // EVO
  assert.equal(isStandardGoldSilverBronze(customPool[8]), false); // Holo

  assert.equal(isCommonGoldSilverBronze(customPool[0]), true);
  assert.equal(isCommonGoldSilverBronze(customPool[2]), true); // Common Gold in Storage
  assert.equal(isCommonGoldSilverBronze(customPool[3]), false); // Rare Gold excluded

  // Default standard_gsb report: 4 cards (3 Common + 1 Rare Gold 88), 5 specials excluded
  const stdReport = analyzeFodderInventory(customPool, locks, settings, activeIds);
  assert.equal(stdReport.rarityFilter, 'standard_gsb');
  assert.equal(stdReport.totalCards, 4);
  assert.equal(stdReport.excludedNonMatchingRarity, 5);
  assert.equal(stdReport.buckets.find((b) => b.bucket === '88')?.total, 1);
  assert.equal(stdReport.buckets.find((b) => b.bucket === '86')?.total, 0); // TOTW excluded
  assert.equal(stdReport.buckets.find((b) => b.bucket === '91+')?.total, 0); // Icon excluded

  // Strict common_only report: 3 cards (only Common Bronze/Silver/Gold), 6 non-common excluded
  const commonReport = analyzeFodderInventory(customPool, locks, settings, activeIds, {
    rarityFilter: 'common_only',
  });
  assert.equal(commonReport.rarityFilter, 'common_only');
  assert.equal(commonReport.totalCards, 3);
  assert.equal(commonReport.excludedNonMatchingRarity, 6);
  assert.equal(commonReport.buckets.find((b) => b.bucket === '88')?.total, 0); // Rare Gold excluded
  assert.equal(commonReport.buckets.find((b) => b.bucket === '<=74')?.total, 2);
  assert.equal(commonReport.buckets.find((b) => b.bucket === '75-80')?.total, 1);
});

test('Regression: SBC submit tombstones prevent stale EA search results from re-adding submitted cards, and passive XHR observer catches empty-body SBC submits', async () => {
  const origWindow = (globalThis as Record<string, unknown>).window;
  const dirtyCalls: number[] = [];

  const syncObs = (res: any) => ({
    observe(_s: any, cb: (sender: any, r: any) => void) {
      cb(null, res);
    },
    unobserve() {},
  });

  // Fake XHR class to test passive network observer fallback (no UTSBCService hook present!)
  class FakeXHR {
    public status = 200;
    public responseText = '{}';
    private listeners: Record<string, Array<() => void>> = {};
    addEventListener(type: string, cb: () => void) {
      (this.listeners[type] ||= []).push(cb);
    }
    open(_method: string, _url: string) {}
    send(_body?: any) {
      for (const cb of this.listeners.load ?? []) cb();
    }
  }

  // EA backend stays eventually-consistent and STILL returns submitted IDs 501 & 601 after submit!
  const staleClubRaw = [
    { id: 501, definitionId: 9501, rating: 84, tradable: false, isPlayer: () => true, _staticData: { name: 'Submitted Club Card' } },
    { id: 502, definitionId: 9502, rating: 85, tradable: false, isPlayer: () => true, _staticData: { name: 'Remaining Club Card' } },
  ];
  const staleStorageRaw = [
    { id: 601, definitionId: 9601, rating: 84, tradable: false, isPlayer: () => true, _staticData: { name: 'Submitted Storage Card' } },
    { id: 602, definitionId: 9602, rating: 86, tradable: false, isPlayer: () => true, _staticData: { name: 'Remaining Storage Card' } },
  ];

  const fakeWin: Record<string, any> = {
    ItemPile: { TRANSFER: 5, PURCHASED: 6, CLUB: 7, INBOX: 8, STORAGE: 11 },
    XMLHttpRequest: FakeXHR,
    UTSearchCriteriaDTO: class {
      count = 91;
      offset = 0;
    },
    repositories: {
      Item: {
        setDirty: (pile: number) => dirtyCalls.push(pile),
      },
    },
    services: {
      Club: {
        search: () =>
          syncObs({ success: true, status: 200, response: { items: staleClubRaw, retrievedAll: true } }),
      },
      Item: {
        searchStorageItems: () =>
          syncObs({ success: true, status: 200, response: { items: staleStorageRaw, retrievedAll: true } }),
        requestUnassignedItems: () =>
          syncObs({ success: true, status: 200, response: { items: [] } }),
      },
    },
  };

  (globalThis as Record<string, unknown>).window = fakeWin;
  try {
    const bridge = new RealEABridge();
    const events: PoolMutationEvent[] = [];
    installEAPrototypeHooks({
      current: {
        onRenderCard: () => {},
        onSBCPanelReady: () => {},
        onPoolMutated: (ev) => {
          events.push(ev);
          if (ev.removedIds && ev.removedIds.length > 0) {
            bridge.removeItemsFromCache(ev.removedIds);
          }
          bridge.invalidateCache();
        },
      },
    });

    // Initial scan has all 4 cards
    const before = await bridge.getAllInventory();
    assert.deepEqual(before.map((p) => p.id).sort((a, b) => a - b), [501, 502, 601, 602]);

    // 1. Draft squad save XHR records saved IDs [501, 601] without emitting sbc_submit
    const saveXhr = new fakeWin.XMLHttpRequest();
    saveXhr.open('PUT', 'https://utas.mob.v4.fut.ea.com/ut/game/fc27/sbs/challenge/999/squad');
    saveXhr.send(JSON.stringify({ players: [{ itemData: { id: 501 } }, { itemData: { id: 601 } }] }));
    assert.equal(events.length, 0, 'Squad save must not fire sbc_submit');

    // 2. Empty-body SBC submit XHR fires sbc_submit with [501, 601], dirties CLUB/STORAGE, and tombstones them
    const submitXhr = new fakeWin.XMLHttpRequest();
    submitXhr.open(
      'PUT',
      'https://utas.mob.v4.fut.ea.com/ut/game/fc27/sbs/challenge/999?skipUserSquadValidation=true'
    );
    submitXhr.send();

    const submitEvents = events.filter((e) => e.reason === 'sbc_submit');
    assert.equal(submitEvents.length, 1);
    assert.deepEqual(submitEvents[0].removedIds?.sort((a, b) => a - b), [501, 601]);
    assert.ok(dirtyCalls.includes(7) && dirtyCalls.includes(11));

    // 3. Forced re-fetch against still-stale EA backend MUST NOT resurrect submitted IDs 501 & 601!
    const after = await bridge.getAllInventory(undefined, true);
    assert.deepEqual(after.map((p) => p.id).sort((a, b) => a - b), [502, 602]);
  } finally {
    if (origWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = origWindow;
  }
});

test('SBC Value Analyzer classifies must_do, skip, gamble, S-tier player rewards, and upgrades personal 0-coin untradeable solutions', async () => {
  const bridge = new MockEABridge();
  const inv = await bridge.getAllInventory();

  // 1. High-ROI 83+ x10 Upgrade (83 squad, no TOTW) -> must_do
  const greatUpgrade: TraditionalSBCChallenge = {
    kind: 'traditional',
    id: 'val-83x10',
    name: '83+ x10 Upgrade',
    setName: '83+ x10 Upgrade',
    repeatable: true,
    challengesCount: 1,
    awards: [{ kind: 'pack', label: '83+ x10 Rare Gold Players Pack', isTradeable: false, isGroupReward: true }],
    formationName: '4-3-3',
    formation: new Array(11).fill('CM'),
    brickIndices: [],
    existingPlayers: new Array(11).fill(null),
    constraints: [{ requirementKey: 'TEAM_RATING', scope: 'GREATER', count: 0, eligibilityValues: [83] }],
  };
  const greatEval = evaluateSBCChallengeValue(greatUpgrade);
  assert.equal(greatEval.verdict, 'must_do');
  assert.ok(greatEval.roiRatio !== null && greatEval.roiRatio >= 1.25);
  assert.ok(greatEval.futGgUrl.includes('fut.gg/sbc/?search='));
  assert.ok(greatEval.futbinUrl.includes('futbin.com/squad-building-challenges?search='));

  // 2. Overpriced 86 squad + TOTW rewarding weak Gold Pack -> skip
  const badSbc: TraditionalSBCChallenge = {
    kind: 'traditional',
    id: 'val-bad-totw',
    name: 'Overpriced TOTW Trap',
    setName: 'Overpriced TOTW Trap',
    challengesCount: 1,
    awards: [{ kind: 'pack', label: 'Gold Pack', isTradeable: false, isGroupReward: true }],
    formationName: '4-3-3',
    formation: new Array(11).fill('CM'),
    brickIndices: [],
    existingPlayers: new Array(11).fill(null),
    constraints: [
      { requirementKey: 'TEAM_RATING', scope: 'GREATER', count: 0, eligibilityValues: [86] },
      { requirementKey: 'PLAYER_RARITY', scope: 'GREATER', count: 1, eligibilityValues: [3], label: 'TOTW' },
    ],
  };
  const badEval = evaluateSBCChallengeValue(badSbc);
  assert.equal(badEval.verdict, 'skip');
  assert.equal(badEval.requiresTotw, true);
  assert.ok(badEval.flags.includes('⚠️ 需 TOTW'));

  // 3. Lottery Icon Pack -> gamble
  const iconPack: TraditionalSBCChallenge = {
    kind: 'traditional',
    id: 'val-icon-lottery',
    name: '87+ Base Icon Pack',
    setName: '87+ Base Icon Upgrade',
    challengesCount: 1,
    awards: [{ kind: 'pack', label: '87+ Base Icon Pack', isTradeable: false, isGroupReward: true }],
    formationName: '4-3-3',
    formation: new Array(11).fill('CM'),
    brickIndices: [],
    existingPlayers: new Array(11).fill(null),
    constraints: [{ requirementKey: 'TEAM_RATING', scope: 'GREATER', count: 0, eligibilityValues: [87] }],
  };
  const iconEval = evaluateSBCChallengeValue(iconPack);
  assert.equal(iconEval.verdict, 'gamble');
  assert.equal(iconEval.isLottery, true);

  // 4. Borderline SBC (84 squad for untradeable Rare Players Pack, ROI ~0.69 -> situational)
  // solved with 100% untradeable + storage cards -> personalCashCost === 0 upgrades situational -> worth_it
  const borderline: TraditionalSBCChallenge = {
    kind: 'traditional',
    id: 'val-borderline',
    name: 'Rare Players Upgrade',
    setName: 'Rare Players Upgrade',
    challengesCount: 1,
    awards: [{ kind: 'pack', label: 'Rare Players Pack', isTradeable: false, isGroupReward: true }],
    formationName: '4-3-3',
    formation: new Array(11).fill('CM'),
    brickIndices: [],
    existingPlayers: new Array(11).fill(null),
    constraints: [{ requirementKey: 'TEAM_RATING', scope: 'GREATER', count: 0, eligibilityValues: [84] }],
  };
  const preBorderline = evaluateSBCChallengeValue(borderline);
  assert.equal(preBorderline.personalCashCost, null);
  assert.equal(preBorderline.verdict, 'situational');

  const utSquad = inv.filter((p) => !p.isTradeable && p.rating <= 84).slice(0, 11);
  assert.equal(utSquad.length, 11);
  const solvedUt = buildTraditionalResultFromSquad(borderline, utSquad, freshSettings(), 'untradeable_only');
  // Adjust totalCoinValue cleanly so ROI sits right in the 0.65-0.85 borderline band
  solvedUt.totalCoinValue = 15_000;
  const postBorderline = evaluateSBCChallengeValue(borderline, { traditional: solvedUt });
  assert.equal(postBorderline.personalCashCost, 0);
  assert.equal(postBorderline.untradeableCoveragePct, 100);
  assert.equal(postBorderline.verdict, 'worth_it');
  assert.ok(postBorderline.score > preBorderline.score);
  assert.ok(postBorderline.flags.includes('💰 0金幣可做'));

  // 5. S-tier Meta player reward benchmark
  const gullit = inv.find((p) => p.name.includes('Gullit'))!;
  const bench = estimatePlayerRewardBenchmark(gullit);
  assert.equal(bench.metaTier, 'S');
  assert.ok(bench.value >= 1_000_000);

  // 6. Hub tile lightweight evaluator
  const dailySummary: SBCSetSummary = {
    id: 'hub-daily',
    name: 'Daily Gold Upgrade',
    challengesCount: 1,
    challengesCompletedCount: 0,
    repeatable: true,
    timesCompleted: 0,
    awards: [{ kind: 'pack', label: 'Daily Gold Upgrade', isTradeable: false, isGroupReward: true }],
  };
  assert.equal(evaluateSBCSetTileValue(dailySummary).verdict, 'must_do');
});

test('EA SBC Hub tile render hook and initWithSBCSet enrich getCurrentChallenge() with set awards idempotently', async () => {
  const origWindow = (globalThis as Record<string, unknown>).window;
  const renderedTiles: Array<{ root: any; summary: SBCSetSummary }> = [];

  class MockTileView {
    public data: any;
    public __root: any;
    constructor(data: any, root: any) {
      this.data = data;
      this.__root = root;
    }
    getRootElement() {
      return this.__root;
    }
    render() {
      return this.__root;
    }
  }

  class MockSquadSplitCtrl {
    public _sbcSet: any = null;
    initWithSBCSet(sbcSet: any) {
      this._sbcSet = sbcSet;
    }
  }

  const rawSet = {
    id: 5001,
    name: '85+ Player Pick',
    description: '1 of 3 85+ Rare Gold Player Pick',
    challengesCount: 1,
    challengesCompletedCount: 0,
    repeatable: true,
    timesCompleted: 1,
    endTime: Math.floor(Date.now() / 1000) + 7200,
    awards: [
      {
        type: 'pack',
        value: 8801,
        isUntradable: true,
        isGroupReward: true,
      },
    ],
    challenges: [
      {
        id: 50011,
        setId: 5001,
        name: '85+ Player Pick',
        eligibilityRequirements: [
          {
            scope: 0,
            count: 1,
            kvPairs: { _collection: { 18: [3] } }, // PLAYER_RARITY: TOTW
          },
        ],
      },
    ],
  };

  const activeRawChallenge = {
    id: 50011,
    setId: 5001,
    name: '85+ Player Pick',
    squad: {
      _formation: { name: '4-3-3', generalPositions: new Array(11).fill('CM') },
      getPlayers: () => new Array(11).fill(null),
    },
    eligibilityRequirements: [
      {
        scope: 0,
        count: 0,
        kvPairs: { _collection: { 19: [84] } }, // TEAM_RATING 84
      },
    ],
  };

  const fakeWin: Record<string, any> = {
    UTSBCSetTileView: MockTileView,
    UTSBCSquadSplitViewController: MockSquadSplitCtrl,
    services: {
      Localization: {
        localize: (k: string) => (k === 'pack.name.8801' ? '1 of 3 85+ Player Pick' : k),
      },
    },
    getAppMain: () => ({
      getRootViewController: () => ({
        currentController: {
          _challenge: activeRawChallenge,
        },
      }),
    }),
  };

  (globalThis as Record<string, unknown>).window = fakeWin;
  try {
    const handlersRef = {
      current: {
        onRenderCard: () => {},
        onSBCPanelReady: () => {},
        onRenderSBCTile: (root: any, summary: SBCSetSummary) => {
          renderedTiles.push({ root, summary });
        },
      },
    };
    // Installing twice must stay strictly idempotent
    installEAPrototypeHooks(handlersRef);
    installEAPrototypeHooks(handlersRef);

    const fakeRoot = { tagName: 'DIV' };
    const tile = new MockTileView(rawSet, fakeRoot);
    tile.render();
    assert.equal(renderedTiles.length, 1, 'Idempotent tile hook must fire exactly once per render');
    assert.equal(renderedTiles[0].summary.name, '85+ Player Pick');
    assert.equal(renderedTiles[0].summary.repeatable, true);
    assert.equal(renderedTiles[0].summary.requiresTotw, true);
    assert.equal(renderedTiles[0].summary.awards.length, 1);
    assert.equal(renderedTiles[0].summary.awards[0].kind, 'pick');
    assert.equal(renderedTiles[0].summary.awards[0].label, '1 of 3 85+ Player Pick');
    assert.equal(renderedTiles[0].summary.awards[0].isTradeable, false);

    // Also test extractEAAwards on a Player Reward item
    const playerAwards = extractEAAwards(
      [
        {
          isUntradable: true,
          item: {
            id: 9123,
            definitionId: 99123,
            rating: 90,
            rareflag: 42,
            isPlayer: () => true,
            _staticData: { name: 'SBC Reward Hero' },
          },
        },
      ],
      fakeWin
    );
    assert.equal(playerAwards.length, 1);
    assert.equal(playerAwards[0].kind, 'player');
    assert.equal(playerAwards[0].rewardPlayer?.name, 'SBC Reward Hero');
    assert.equal(normalizeEASBCSet(rawSet, fakeWin).awards[0].label, '1 of 3 85+ Player Pick');

    // Capture set via initWithSBCSet and confirm getCurrentChallenge() inherits parent set awards & metadata
    const splitCtrl = new MockSquadSplitCtrl();
    splitCtrl.initWithSBCSet(rawSet);

    const bridge = new RealEABridge();
    const challenge = await bridge.getCurrentChallenge();
    assert.ok(challenge && challenge.kind === 'traditional');
    assert.equal(challenge.setName, '85+ Player Pick');
    assert.equal(challenge.repeatable, true);
    assert.equal(challenge.challengesCount, 1);
    assert.equal(challenge.awards?.[0]?.label, '1 of 3 85+ Player Pick');
  } finally {
    if (origWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = origWindow;
  }
});

test('RealEABridge incremental cache: 0ms warm fast-path, Unassigned-only pack refresh, local move patching, and reversible transfer list', async () => {
  const origWindow = (globalThis as Record<string, unknown>).window;
  let clubCalls = 0;
  let storageCalls = 0;
  let unassignedCalls = 0;

  const syncObs = (res: any) => ({
    observe(_s: any, cb: (sender: any, r: any) => void) {
      cb(null, res);
    },
    unobserve() {},
  });

  const clubRaw = [
    { id: 101, definitionId: 9101, rating: 84, tradable: true, isPlayer: () => true, _staticData: { name: 'Club A' } },
  ];
  const storageRaw = [
    { id: 201, definitionId: 9201, rating: 85, tradable: false, isPlayer: () => true, _staticData: { name: 'Sto A' } },
  ];
  let unassignedRaw: any[] = [];

  const fakeWin: Record<string, any> = {
    ItemPile: { TRANSFER: 5, PURCHASED: 6, CLUB: 7, INBOX: 8, STORAGE: 11 },
    UTSearchCriteriaDTO: class {
      count = 91;
      offset = 0;
    },
    services: {
      Club: {
        search: () => {
          clubCalls += 1;
          return syncObs({ success: true, status: 200, response: { items: clubRaw, retrievedAll: true } });
        },
      },
      Item: {
        searchStorageItems: () => {
          storageCalls += 1;
          return syncObs({ success: true, status: 200, response: { items: storageRaw, retrievedAll: true } });
        },
        requestUnassignedItems: () => {
          unassignedCalls += 1;
          return syncObs({ success: true, status: 200, response: { items: unassignedRaw } });
        },
        move: () => syncObs({ success: true, status: 200 }),
        list: () => syncObs({ success: true, status: 200 }),
      },
    },
  };

  (globalThis as Record<string, unknown>).window = fakeWin;
  try {
    const events: PoolMutationEvent[] = [];
    installEAPrototypeHooks({
      current: {
        onRenderCard: () => {},
        onSBCPanelReady: () => {},
        onPoolMutated: (ev) => events.push(ev),
      },
    });

    const bridge = new RealEABridge();
    assert.equal(bridge.hasWarmInventoryCache(), false);

    // 1. Initial scan fetches all 3 scopes once
    const first = await bridge.getAllInventory();
    assert.equal(first.length, 2);
    assert.equal(clubCalls, 1);
    assert.equal(storageCalls, 1);
    assert.equal(unassignedCalls, 1);
    assert.equal(bridge.hasWarmInventoryCache(), true);

    // 2. Repeated getAllInventory hits 0ms all-warm fast path -> ZERO network calls!
    let sawFromCache = false;
    const second = await bridge.getAllInventory((p) => {
      if (p.fromCache) sawFromCache = true;
    });
    assert.equal(second.length, 2);
    assert.equal(sawFromCache, true);
    assert.equal(clubCalls, 1);
    assert.equal(storageCalls, 1);
    assert.equal(unassignedCalls, 1);

    // 3. Pack open invalidates ONLY ['unassigned'] -> Club & Storage stay cached (0 re-scans!)
    unassignedRaw = [
      { id: 301, definitionId: 9301, rating: 88, tradable: false, isPlayer: () => true, _staticData: { name: 'Packed 88' } },
      { id: 302, definitionId: 9302, rating: 83, tradable: false, isPlayer: () => true, _staticData: { name: 'Dup 83' } },
    ];
    bridge.invalidateCache(['unassigned']);
    const afterPack = await bridge.getAllInventory();
    assert.equal(afterPack.length, 4);
    assert.equal(clubCalls, 1, 'Pack open must NOT re-scan Club');
    assert.equal(storageCalls, 1, 'Pack open must NOT re-scan Storage');
    assert.equal(unassignedCalls, 2, 'Pack open refreshes ONLY Unassigned');

    // 4. Plugin moveItem (Unassigned -> Club) and moveItemsBatch (Unassigned -> Storage) patch cache in-place!
    const packedCard = afterPack.find((p) => p.id === 301)!;
    const dupCard = afterPack.find((p) => p.id === 302)!;
    await bridge.moveItem(packedCard, 'club');
    await bridge.moveItemsBatch([dupCard], 'storage');
    const afterMoves = await bridge.getAllInventory();
    assert.equal(clubCalls, 1, 'moveItem must NOT re-scan Club');
    assert.equal(storageCalls, 1, 'moveItemsBatch must NOT re-scan Storage');
    assert.equal(unassignedCalls, 2, 'moveItem/moveItemsBatch must NOT re-scan Unassigned');
    assert.equal(afterMoves.find((p) => p.id === 301)?.isUnassigned, false);
    assert.equal(afterMoves.find((p) => p.id === 301)?.isStorage, false);
    assert.equal(afterMoves.find((p) => p.id === 302)?.isStorage, true);
    assert.equal(afterMoves.find((p) => p.id === 302)?.sourceTag, 'STO');

    // 5. External EA Item.move hook extracts movedItems & moveDestination; Item.list uses permanent: false
    const extRaw = { id: 401, definitionId: 9401, rating: 87, tradable: false, isPlayer: () => true, _staticData: { name: 'Ext Sto' } };
    fakeWin.services.Item.move(extRaw, 11);
    fakeWin.services.Item.list({ id: 101, isPlayer: () => true });
    const moveEv = events.find((e) => e.reason === 'item_move');
    assert.equal(moveEv?.moveDestination, 'storage');
    assert.equal(moveEv?.movedItems?.length, 1);
    assert.equal(moveEv?.movedItems?.[0]?.id, 401);
    const listEv = events.find((e) => e.reason === 'item_discard');
    assert.equal(listEv?.permanent, false, 'Listing on transfer market must not permanently tombstone card');

    // Returning a previously listed card (101) back to Club works cleanly
    bridge.removeItemsFromCache([101], false);
    assert.equal((await bridge.getAllInventory()).some((p) => p.id === 101), false);
    const listedCard = first.find((p) => p.id === 101)!;
    bridge.applyLocalMoveToCache([listedCard], 'club');
    assert.equal((await bridge.getAllInventory()).some((p) => p.id === 101), true);
    assert.equal(clubCalls, 1, 'All local removals and returns used ZERO extra Club scans');

    // 6. Explicit forceRefresh=true (manual button) still performs full scan cleanly
    await bridge.getAllInventory(undefined, true);
    assert.equal(clubCalls, 2);
    assert.equal(storageCalls, 2);
    assert.equal(unassignedCalls, 3);
  } finally {
    if (origWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = origWindow;
  }
});

test('EA Pack Results / Unassigned hooks fire onPackResultsReady idempotently with player/duplicate stats and clear when empty', () => {
  const origWindow = (globalThis as Record<string, unknown>).window;
  const calls: Array<{ root: any; stats: any }> = [];

  const packItems = [
    { id: 1, isPlayer: () => true, isDuplicate: () => false },
    { id: 2, isPlayer: () => true, isDuplicate: () => true },
    { id: 3, isPlayer: () => true, isDuplicate: () => true },
    { id: 4, isPlayer: () => false, isDuplicate: () => false }, // consumable ignored in player count
  ];

  const mainRoot = { tagName: 'DIV', isConnected: true };
  const modalRoot = { tagName: 'DIV', isConnected: true };

  class MockUnassignedView {
    public sections: any[] = [{ items: packItems }];
    getRealElement() {
      return mainRoot;
    }
    renderSection() {
      return mainRoot;
    }
  }

  class MockUnassignedCtrl {
    public viewmodel: any = { items: packItems, length: packItems.length };
    public view = new MockUnassignedView();
    getView() {
      return this.view;
    }
    renderView() {
      return this.view;
    }
  }

  class MockStoreRevealModal {
    public viewmodel: any = { items: packItems.slice(0, 2), length: 2 };
    getRootElement() {
      return modalRoot;
    }
    render() {
      return modalRoot;
    }
  }

  const mountedCtrl = new MockUnassignedCtrl();

  const fakeWin: Record<string, any> = {
    UTUnassignedItemsView: MockUnassignedView,
    UTUnassignedItemsViewController: MockUnassignedCtrl,
    UTStoreRevealModalListView: MockStoreRevealModal,
    getAppMain: () => ({
      getRootViewController: () => ({
        currentController: mountedCtrl,
      }),
    }),
  };

  (globalThis as Record<string, unknown>).window = fakeWin;
  try {
    const handlersRef = {
      current: {
        onRenderCard: () => {},
        onSBCPanelReady: () => {},
        onPackResultsReady: (root: any, stats: any) => {
          calls.push({ root, stats });
        },
      },
    };

    // First install detects already-mounted Pack Results screen immediately
    installEAPrototypeHooks(handlersRef);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].root, mainRoot);
    assert.deepEqual(calls[0].stats, { totalCount: 3, duplicateCount: 2, hasItems: true });

    // Second install stays strictly idempotent on prototype hooks
    calls.length = 0;
    installEAPrototypeHooks(handlersRef);
    calls.length = 0;

    // 1. renderSection fires ONCE with exact counts
    mountedCtrl.view.renderSection();
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].stats, { totalCount: 3, duplicateCount: 2, hasItems: true });

    // 2. renderView with 0 remaining items fires hasItems: false so bar auto-removes
    mountedCtrl.viewmodel = { items: [], length: 0 };
    mountedCtrl.renderView();
    assert.equal(calls.length, 2);
    assert.equal(calls[1].stats.hasItems, false);

    // 3. Store Reveal Modal render fires onPackResultsReady cleanly
    const modal = new MockStoreRevealModal();
    modal.render();
    assert.equal(calls.length, 3);
    assert.equal(calls[2].root, modalRoot);
    assert.deepEqual(calls[2].stats, { totalCount: 2, duplicateCount: 1, hasItems: true });
  } finally {
    if (origWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = origWindow;
  }
});

test('v1.3.3 real EA Pack Reveal Modal (setupFooter/addItems), viewmodel methods, inheritance guard, syncMainView row removal & DOM fallback', async () => {
  const origWindow = (globalThis as Record<string, unknown>).window;
  const origDocument = (globalThis as Record<string, unknown>).document;
  const calls: Array<{ root: any; stats: any }> = [];

  const regularPlayers = [
    { id: 901, isPlayer: () => true, isDuplicate: () => false },
    { id: 902, isPlayer: () => true, isDuplicate: () => false },
  ];
  const dupPlayers = [{ id: 903, isPlayer: () => true, isDuplicate: () => true }];
  const consumable = { id: 904, isPlayer: () => false, isDuplicate: () => false };

  const unassignedRoot = { tagName: 'DIV', isConnected: true };
  const transferRoot = { tagName: 'DIV', isConnected: true };
  const modalRoot = { tagName: 'DIV', isConnected: true };

  // Base list view shared between Unassigned and Transfer List (real EA inheritance!)
  class MockBaseSectionedListView {
    public sections: any[] = [];
    getRealElement() {
      return transferRoot;
    }
    renderSection() {
      return null;
    }
  }

  class MockRealUnassignedView extends MockBaseSectionedListView {
    constructor() {
      super();
      this.sections = [
        { listRows: [...regularPlayers, ...dupPlayers, consumable].map((item) => ({ data: item })) },
      ];
    }
    override getRealElement() {
      return unassignedRoot;
    }
  }

  class MockTransferListView extends MockBaseSectionedListView {
    constructor() {
      super();
      this.sections = [{ listRows: [{ data: regularPlayers[0] }] }];
    }
  }

  // Real EA UTUnassignedItemsViewController: viewmodel uses methods (NO .items property!)
  class MockRealUnassignedCtrl {
    public viewmodel: any = {
      length: 4,
      getRegularItemsSection: () => [...regularPlayers, consumable],
      getUntradeableDuplicates: () => dupPlayers,
      getTradeableDuplicates: () => [],
      getMovableItems: () => regularPlayers,
    };
    public view = new MockRealUnassignedView();
    getView() {
      return this.view;
    }
    renderView() {
      return this.view;
    }
  }

  const removedRowIds: number[] = [];
  const makeRow = (item: any) => ({
    data: item,
    getRootElement: () => ({
      remove: () => {
        removedRowIds.push(item.id);
      },
    }),
  });

  // Real EA UTStoreRevealModalListView: setupFooter runs BEFORE addItems; uses listRows[{ data }]
  class MockRealRevealModal {
    public listRows: any[] = [];
    public __actionContainer = { parentElement: modalRoot };
    setupFooter() {
      return this.__actionContainer;
    }
    addItems(items: any[]) {
      this.listRows = items.map(makeRow);
      return this.listRows;
    }
  }

  const fakeWin: Record<string, any> = {
    UTUnassignedItemsView: MockRealUnassignedView,
    UTUnassignedItemsViewController: MockRealUnassignedCtrl,
    UTStoreRevealModalListView: MockRealRevealModal,
    services: {
      Item: {
        itemDao: { itemRepo: { unassigned: { reset: () => {} } } },
        requestUnassignedItems: () => ({
          observe: (_ctx: any, cb: any) => cb(null, { success: true, response: { items: [] } }),
        }),
      },
    },
    repositories: { Item: { setDirty: () => {} } },
    ItemPile: { TRANSFER: 5, PURCHASED: 6, CLUB: 7, STORAGE: 11 },
  };

  (globalThis as Record<string, unknown>).window = fakeWin;
  try {
    const handlersRef = {
      current: {
        onRenderCard: () => {},
        onSBCPanelReady: () => {},
        onPackResultsReady: (root: any, stats: any) => {
          calls.push({ root, stats });
        },
      },
    };
    installEAPrototypeHooks(handlersRef);

    // 1. Transfer List subclass calling inherited renderSection must NOT fire pack overlay!
    const transferView = new MockTransferListView();
    transferView.renderSection();
    assert.equal(calls.length, 0, 'Inherited renderSection on Transfer List must never inject pack bar');

    // 2. Unassigned renderSection -> renderView with EA viewmodel methods (NO .items!) stays visible with exact counts
    const ctrl = new MockRealUnassignedCtrl();
    ctrl.view.renderSection();
    assert.equal(calls.length, 1);
    assert.equal(calls[0].root, unassignedRoot);
    assert.deepEqual(calls[0].stats, { totalCount: 3, duplicateCount: 1, hasItems: true });

    ctrl.renderView();
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1].stats, { totalCount: 3, duplicateCount: 1, hasItems: true });

    // 3. When controller viewmodel.length hits 0 (even if view.sections still holds stale refs), emit hasItems: false
    ctrl.viewmodel = {
      length: 0,
      getRegularItemsSection: () => [],
      getUntradeableDuplicates: () => [],
      getTradeableDuplicates: () => [],
      getMovableItems: () => [],
    };
    ctrl.renderView();
    assert.equal(calls.length, 3);
    assert.equal(calls[2].stats.hasItems, false);

    // 4. Pack Reveal Modal: setupFooter (while listRows=[]) still shows bar, then addItems populates exact stats
    const modal = new MockRealRevealModal();
    modal.setupFooter();
    assert.equal(calls.length, 4);
    assert.equal(calls[3].root, modalRoot);
    assert.equal(calls[3].stats.hasItems, true, 'setupFooter must inject bar even before addItems runs');

    modal.addItems([...regularPlayers, ...dupPlayers, consumable]);
    assert.equal(calls.length, 5);
    assert.equal(calls[4].root, modalRoot);
    assert.deepEqual(calls[4].stats, { totalCount: 3, duplicateCount: 1, hasItems: true });

    // 5. RealEABridge.syncMainView removes moved rows visually from open Pack Reveal Modal
    const bridge = new RealEABridge();
    await bridge.syncMainView({ movedDestinations: ['storage'], movedIds: [903] });
    assert.deepEqual(removedRowIds, [903]);
    assert.equal(modal.listRows.length, 3);
    assert.equal(modal.listRows.some((r) => r.data.id === 903), false);

    // 6. DOM-only fallback in scanVisiblePackOverlay catches .ut-store-reveal-modal-list-view with .listFUTItem
    delete fakeWin.__FC27E_LAST_REVEAL_VIEW__;
    const domModal: any = {
      isConnected: true,
      contains: () => false,
      querySelector: () => null,
      querySelectorAll: (sel: string) => (sel === '.listFUTItem' ? [{}, {}, {}] : []),
    };
    (globalThis as Record<string, unknown>).document = {
      querySelectorAll: (sel: string) => (sel === '.ut-store-reveal-modal-list-view' ? [domModal] : []),
    };
    const domCalls: Array<{ root: any; stats: any }> = [];
    scanVisiblePackOverlay({
      onRenderCard: () => {},
      onSBCPanelReady: () => {},
      onPackResultsReady: (root, stats) => domCalls.push({ root, stats }),
    });
    assert.equal(domCalls.length, 1);
    assert.equal(domCalls[0].root, domModal);
    assert.deepEqual(domCalls[0].stats, { totalCount: 3, hasItems: true });
  } finally {
    if (origWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = origWindow;
    if (origDocument === undefined) delete (globalThis as Record<string, unknown>).document;
    else (globalThis as Record<string, unknown>).document = origDocument;
  }
});

test('v1.3.4 pre-submit SBC capture reads live mounted squad before XHR/service submit, dedups bidirectionally, and keeps next SBC solve 100% 0-rescan', async () => {
  const origWindow = (globalThis as Record<string, unknown>).window;
  let clubCalls = 0;
  let storageCalls = 0;
  let unassignedCalls = 0;
  const events: any[] = [];

  const mkRaw = (id: number, defId: number, rating: number, name: string) => ({
    id,
    definitionId: defId,
    rating,
    preferredPosition: 'CM',
    possiblePositions: ['CM'],
    teamId: 10,
    leagueId: 13,
    nationId: 14,
    rareflag: 1,
    untradeable: true,
    isPlayer: () => true,
    isDuplicate: () => false,
    getStaticData: () => ({ name, firstName: name, lastName: '' }),
  });

  const clubRaw = [
    mkRaw(5001, 50001, 84, 'Card A'),
    mkRaw(5002, 50002, 84, 'Card B'),
    mkRaw(5003, 50003, 84, 'Card C'),
    mkRaw(5004, 50004, 84, 'Card X'),
  ];
  const storageRaw = [mkRaw(6001, 60001, 85, 'Storage S1')];
  const unassignedRaw = [mkRaw(7001, 70001, 82, 'Unassigned U1')];

  const makeSlot = (item: any, brick = false) => ({
    isBrick: () => brick,
    getItem: () => item,
  });

  // Mounted EA Traditional SBC controller (user built squad manually; never used plugin Save!)
  let mountedSlots = [
    makeSlot(clubRaw[0]), // 5001
    makeSlot(storageRaw[0]), // 6001
    makeSlot({ id: 99999, concept: true, isPlayer: () => true }), // concept card ignored
    makeSlot(null, true), // brick ignored
  ];
  const mountedSbcCtrl: any = {
    _challenge: {
      id: 777,
      squad: {
        getNonBrickSlots: () => mountedSlots,
      },
    },
    getView: () => ({ getRootElement: () => ({ isConnected: true }) }),
  };

  class FakeXHR {
    public status = 200;
    public responseText = '{"awards":[]}';
    private listeners: Record<string, Array<() => void>> = {};
    addEventListener(ev: string, fn: () => void) {
      (this.listeners[ev] ??= []).push(fn);
    }
    open(_m: string, _u: string) {}
    send(_body?: any) {
      // Simulate EA clearing squad immediately when submit is sent; pre-send hook MUST have captured IDs already!
      mountedSlots = [];
      for (const fn of this.listeners.load ?? []) fn();
    }
  }

  let submitObserverCb: any = null;
  const fakeWin: Record<string, any> = {
    XMLHttpRequest: FakeXHR,
    UTSearchCriteriaDTO: class {
      count = 91;
      offset = 0;
    },
    ItemPile: { TRANSFER: 5, PURCHASED: 6, CLUB: 7, STORAGE: 11 },
    repositories: { Item: { setDirty: () => {} } },
    getAppMain: () => ({
      getRootViewController: () => ({
        currentController: mountedSbcCtrl,
      }),
    }),
    services: {
      Club: {
        search: () => {
          clubCalls += 1;
          return {
            observe: (_ctx: any, cb: any) =>
              cb(null, { success: true, response: { items: clubRaw, retrievedAll: true } }),
          };
        },
      },
      Item: {
        searchStorageItems: () => {
          storageCalls += 1;
          return {
            observe: (_ctx: any, cb: any) =>
              cb(null, { success: true, response: { items: storageRaw, retrievedAll: true } }),
          };
        },
        requestUnassignedItems: () => {
          unassignedCalls += 1;
          return {
            observe: (_ctx: any, cb: any) =>
              cb(null, { success: true, response: { items: unassignedRaw } }),
          };
        },
      },
      SBC: {
        saveChallenge: (_ch: any) => ({
          observe: (_ctx: any, cb: any) => cb(null, { success: true }),
        }),
        submitChallenge: (_ch: any) => {
          // Simulate EA sending XHR INSIDE submitChallenge where XHR onload fires BEFORE observable callback!
          const xhr = new (fakeWin.XMLHttpRequest as any)();
          xhr.open('PUT', 'https://utas.mob.v5.prd.futc-ext.gcp.ea.com/ut/game/fc27/sbs/challenge/777');
          xhr.send('');
          return {
            observe: (_ctx: any, cb: any) => {
              submitObserverCb = () => cb(null, { success: true });
            },
          };
        },
      },
    },
  };

  (globalThis as Record<string, unknown>).window = fakeWin;
  try {
    const bridge = new RealEABridge();
    installEAPrototypeHooks({
      current: {
        onRenderCard: () => {},
        onSBCPanelReady: () => {},
        onPoolMutated: (ev) => {
          events.push(ev);
          if (ev.removedIds && ev.removedIds.length > 0) {
            bridge.removeItemsFromCache(ev.removedIds, ev.permanent !== false);
          }
        },
      },
    });

    // 1. Warm all 3 caches once
    const initial = await bridge.getAllInventory();
    assert.equal(initial.length, 6);
    assert.equal(clubCalls, 1);
    assert.equal(storageCalls, 1);
    assert.equal(unassignedCalls, 1);

    // 2. Submit SBC #1: XHR fires BEFORE observable callback AND clears mountedSlots on send!
    // Pre-submit snapshot MUST read [5001, 6001] BEFORE send, fire ONCE, and ignore concept/brick slots.
    fakeWin.services.SBC.submitChallenge({ id: 777 }); // no squad on arg -> forces live mounted controller read!
    submitObserverCb?.(); // observable callback finishes 5ms later -> must dedup cleanly!
    assert.equal(events.length, 1, 'XHR + submitChallenge must dedup bidirectionally into ONE event');
    assert.deepEqual((events[0].removedIds ?? []).slice().sort(), [5001, 6001]);

    // 3. Immediately solve next SBC -> 0ms warm cache hit across ALL 3 scopes (0 Club, 0 Storage, 0 Unassigned!)
    const afterSubmit1 = await bridge.getAllInventory();
    assert.equal(clubCalls, 1, 'Club must NOT be re-scanned after SBC submit');
    assert.equal(storageCalls, 1, 'Storage must NOT be re-scanned after SBC submit');
    assert.equal(unassignedCalls, 1, 'Unassigned must NOT be re-scanned after SBC submit');
    assert.equal(afterSubmit1.some((p) => p.id === 5001 || p.id === 6001), false);
    assert.equal(afterSubmit1.length, 4);

    // 4. Draft save with card 5002, then user swaps 5002 -> 5004 before submitting:
    // ONLY 5004 (+ 5003) must be removed; swapped-out 5002 MUST stay in cache!
    fakeWin.services.SBC.saveChallenge({
      id: 888,
      squad: { getNonBrickSlots: () => [makeSlot(clubRaw[1]), makeSlot(clubRaw[2])] }, // [5002, 5003]
    });
    // Now user swaps 5002 out for 5004 on screen and submits via pure XHR (no submitChallenge hook)
    mountedSbcCtrl._challenge = {
      id: 888,
      squad: { getNonBrickSlots: () => [makeSlot(clubRaw[3]), makeSlot(clubRaw[2])] }, // [5004, 5003]
    };
    const xhr2 = new (fakeWin.XMLHttpRequest as any)();
    xhr2.open('PUT', 'https://utas.mob.v5.prd.futc-ext.gcp.ea.com/ut/game/fc27/sbs/challenge/888');
    xhr2.send('');
    assert.equal(events.length, 2);
    assert.deepEqual((events[1].removedIds ?? []).slice().sort(), [5003, 5004]);

    const afterSubmit2 = await bridge.getAllInventory();
    assert.equal(clubCalls, 1);
    assert.equal(storageCalls, 1);
    assert.equal(unassignedCalls, 1);
    assert.equal(afterSubmit2.some((p) => p.id === 5002), true, 'Swapped-out card 5002 must stay in cache!');
    assert.equal(afterSubmit2.some((p) => p.id === 5003 || p.id === 5004), false);
    assert.equal(afterSubmit2.length, 2);
  } finally {
    if (origWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = origWindow;
  }
});

test('v1.3.5 pack organize harvests live Reveal Modal / Unassigned items when API returns empty, stores non-player consumables, and surfaces EA move errors', async () => {
  const origWindow = (globalThis as Record<string, unknown>).window;
  const moveCalls: Array<{ ids: number[]; pile: number }> = [];

  const livePlayer = {
    id: 8101,
    definitionId: 81001,
    rating: 83,
    preferredPosition: 'ST',
    possiblePositions: ['ST'],
    teamId: 10,
    leagueId: 13,
    nationId: 14,
    rareflag: 1,
    untradeable: true,
    isPlayer: () => true,
    isDuplicate: () => false,
    _staticData: { name: 'Live Reveal Player', firstName: 'Live', lastName: 'Player' },
    getStaticData: () => ({ name: 'Live Reveal Player', firstName: 'Live', lastName: 'Player' }),
  };
  const liveConsumable = {
    id: 8201,
    type: 'consumable',
    isPlayer: () => false,
    isDuplicate: () => false,
    isPlayerPickItem: () => false,
    isRedeemable: () => false,
  };
  const dupConsumable = {
    id: 8202,
    type: 'consumable',
    isPlayer: () => false,
    isDuplicate: () => true,
  };
  const coinRedeem = {
    id: 8203,
    type: 'coin',
    isPlayer: () => false,
    isDuplicate: () => false,
    isRedeemable: () => true,
  };

  let failNextMove = false;
  const fakeWin: Record<string, any> = {
    ItemPile: { TRANSFER: 5, PURCHASED: 6, CLUB: 7, STORAGE: 11 },
    repositories: { Item: { setDirty: () => {} } },
    __FC27E_LAST_REVEAL_VIEW__: {
      getRootElement: () => ({ isConnected: true }),
      listRows: [
        { data: livePlayer },
        { data: liveConsumable },
        { data: dupConsumable },
        { data: coinRedeem },
      ],
    },
    services: {
      Item: {
        // Simulate EA requestUnassignedItems returning empty [] while Pack Reveal Modal holds live rows!
        requestUnassignedItems: () => ({
          observe: (_ctx: any, cb: any) => cb(null, { success: true, response: { items: [] } }),
        }),
        move: (itemsArg: any, pile: number) => {
          const arr = Array.isArray(itemsArg) ? itemsArg : [itemsArg];
          moveCalls.push({ ids: arr.map((x: any) => x.id), pile });
          return {
            observe: (_ctx: any, cb: any) => {
              if (failNextMove) {
                cb(null, { success: false, status: 461 });
              } else {
                cb(null, { success: true });
              }
            },
          };
        },
      },
    },
  };

  (globalThis as Record<string, unknown>).window = fakeWin;
  try {
    const bridge = new RealEABridge();

    // 1. Live fallback harvests player from Pack Reveal Modal even when requestUnassignedItems() returned []
    const unassigned = await bridge.getUnassignedPlayers(undefined, true);
    assert.equal(unassigned.length, 1);
    assert.equal(unassigned[0].id, 8101);
    assert.equal(unassigned[0].name, 'Live Reveal Player');

    // 2. moveUnassignedNonPlayersToClub moves ONLY safe non-duplicate consumable (8201), skipping dup (8202) & coin (8203)
    const nonRes = await bridge.moveUnassignedNonPlayersToClub();
    assert.equal(nonRes.success, true);
    assert.equal(nonRes.movedCount, 1);
    assert.deepEqual(nonRes.movedIds, [8201]);
    assert.deepEqual(moveCalls[0], { ids: [8201], pile: 7 });

    // 3. Failed move surfaces exact EA HTTP status code instead of silent failure
    failNextMove = true;
    const failedMove = await bridge.moveItem(unassigned[0], 'club');
    assert.equal(failedMove.success, false);
    assert.ok(failedMove.message.includes('461'), `Expected EA status 461 in message, got: ${failedMove.message}`);
  } finally {
    if (origWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = origWindow;
  }
});

test('FUT.GG R2 PriceService decodes delta IDs, syncs PS5/PC catalogs, tags SBC/OBJ/Extinct, and uses 5-min warm cache', async () => {
  assert.deepEqual(decodeFutggDeltaIds({ id0: 100000, d: [50, 200, 10] }), [
    100000, 100050, 100250, 100260,
  ]);

  const bridge = new MockEABridge();
  const inv = await bridge.getAllInventory();
  const base = inv[0];
  const cardNormal = { ...base, id: 9101, definitionId: 100000, marketPrice: null, sourceTag: 'TRD' as const, isTradeable: true };
  const cardSbc = { ...base, id: 9102, definitionId: 100050, marketPrice: null, sourceTag: 'UT' as const, isTradeable: false };
  const cardObj = { ...base, id: 9103, definitionId: 100250, marketPrice: null, sourceTag: 'UT' as const, isTradeable: false };
  const cardExtinct = { ...base, id: 9104, definitionId: 100260, marketPrice: null, sourceTag: 'TRD' as const, isTradeable: true };

  const requestedUrls: string[] = [];
  const mockFetcher = async <T = unknown>(url: string): Promise<T | null> => {
    requestedUrls.push(url);
    if (url.endsWith('/manifest.json')) {
      return {
        _version: 2,
        'player-prices-index': 'idx123',
        'player-prices-ps5-dyn': 'ps5abc',
        'player-prices-pc-dyn': 'pcxyz',
      } as T;
    }
    if (url.includes('player-prices-index.v2.idx123.json')) {
      return { id0: 100000, d: [50, 200, 10] } as T;
    }
    if (url.includes('player-prices-ps5-dyn.v2.ps5abc.json')) {
      return { p: [45000, null, null, 0], s: [0, 1, 2, 4] } as T;
    }
    if (url.includes('player-prices-pc-dyn.v2.pcxyz.json')) {
      return { p: [62000, null, null, 18500], s: [0, 1, 2, 0] } as T;
    }
    return null;
  };

  const priceService = new PriceService({ platform: 'console', fetcher: mockFetcher });
  let updates = 0;
  priceService.onUpdate(() => {
    updates += 1;
  });

  // 1. Initial Console/PS5 sync downloads manifest + index + ps5-dyn (3 requests)
  const sync1 = await priceService.syncFromFutggR2(false);
  assert.equal(sync1.error, undefined);
  assert.equal(sync1.loaded, 4);
  assert.equal(sync1.platform, 'console');
  assert.equal(sync1.fromCache, false);
  assert.equal(requestedUrls.length, 3);
  assert.equal(updates, 1);

  // 2. Immediate second call hits 5-minute warm cache (0 extra requests)
  const sync2 = await priceService.syncFromFutggR2(false);
  assert.equal(sync2.fromCache, true);
  assert.equal(sync2.loaded, 4);
  assert.equal(requestedUrls.length, 3);

  // 3. Display prices & SBC/OBJ/Extinct tags match PS5 feed
  const dispNormal = priceService.getDisplayPrice(cardNormal);
  assert.equal(dispNormal.price, 45000);
  assert.equal(dispNormal.isEstimated, false);
  assert.equal(dispNormal.source, 'futgg_r2');

  const dispSbc = priceService.getDisplayPrice(cardSbc);
  assert.equal(dispSbc.isSbc, true);

  const dispObj = priceService.getDisplayPrice(cardObj);
  assert.equal(dispObj.isObjective, true);

  const dispExtinct = priceService.getDisplayPrice(cardExtinct);
  assert.equal(dispExtinct.isExtinct, true);
  assert.equal(dispExtinct.isEstimated, false);
  assert.equal(dispExtinct.source, 'futgg_r2');

  // 4. applyPricesToItems injects real marketPrice & SBC/OBJ/Extinct flags directly onto inventory
  const applied = priceService.applyPricesToItems([cardNormal, cardSbc, cardObj, cardExtinct]);
  assert.equal(applied, 1);
  assert.equal(cardNormal.marketPrice, 45000);
  assert.equal(cardSbc.sourceTag, 'SBC');
  assert.equal(cardObj.sourceTag, 'OBJ');
  assert.equal(cardExtinct.isExtinct, true);

  // 5. Switching to PC platform clears PS5 map & fetches player-prices-pc-dyn
  priceService.setPlatform('pc');
  assert.equal(priceService.getR2Stats().loadedCount, 0);
  const syncPc = await priceService.syncFromFutggR2(false);
  assert.equal(syncPc.platform, 'pc');
  assert.equal(syncPc.loaded, 4);
  assert.ok(requestedUrls.some((u) => u.includes('player-prices-pc-dyn.v2.pcxyz.json')));
  assert.equal(priceService.getDisplayPrice(cardNormal).price, 62000);
  priceService.applyPricesToItems([cardNormal, cardExtinct]);
  assert.equal(cardNormal.marketPrice, 62000);
  assert.equal(cardExtinct.marketPrice, 18500);
  assert.equal(cardExtinct.isExtinct, false);
});

test('EasySBC MetaRatingService parses best 3-chem role/chemstyle + 0-chem subScore, caches 7d hits & 24h misses, and skips low common cards', async () => {
  const samplePayload = {
    bestPlayerRoleId: 36,
    metaRatings: [
      { playerRoleId: 35, chemistry: 3, chemstyleId: 260, metaRating: 84.1 },
      { playerRoleId: 36, chemistry: 3, chemstyleId: 266, metaRating: 87.4, isBestChemstyleAtChem: true },
      { playerRoleId: 36, chemistry: 0, chemstyleId: 250, metaRating: 81.2 },
    ],
  };

  const parsed = parseEasySBCPlayerResponse(50583254, samplePayload);
  assert.ok(parsed);
  assert.equal(parsed.score, 87.4);
  assert.equal(parsed.subScore, 81.2);
  assert.equal(parsed.tier, 'A');
  assert.equal(parsed.displayTier, 'A+');
  assert.equal(parsed.bestRole, 'RW Inside Forward');
  assert.equal(parsed.bestChemStyle, 'Hunter');

  let fetchCalls = 0;
  const mockFetcher = async <T = unknown>(url: string): Promise<T | null> => {
    fetchCalls += 1;
    if (url.includes('/players/50583254?expanded=false')) {
      return samplePayload as T;
    }
    return null;
  };

  const metaService = new MetaRatingService({ fetcher: mockFetcher, minIntervalMs: 0 });
  const updatedIds: number[] = [];
  metaService.onUpdate((defId) => updatedIds.push(defId));

  const bridge = new MockEABridge();
  const inv = await bridge.getAllInventory();
  const sample = inv[0];
  const fujinoTotw = {
    ...sample,
    id: 9201,
    definitionId: 50583254,
    rating: 85,
    rarityId: 3,
    isSpecial: true,
    preferredPosition: 'RW',
  };
  const commonSilver = {
    ...sample,
    id: 9202,
    definitionId: 123456,
    rating: 71,
    rarityId: 0,
    isSpecial: false,
    isIcon: false,
    isHero: false,
    concept: false,
  };

  assert.equal(metaService.shouldAutoFetch(commonSilver), false, 'Should skip low-rated common bronze/silver cards');
  assert.equal(metaService.shouldAutoFetch(fujinoTotw), true, 'Should fetch 85 TOTW card');

  // Before fetch -> falls back to local estimation
  const before = metaService.getDisplayMeta(fujinoTotw);
  assert.equal(before.source, 'local');
  assert.equal(before.isEstimated, true);

  // Fetch once -> hits primary EasySBC endpoint, caches for 7 days, emits update
  const hit = await metaService.fetchOne(50583254, 'RW');
  assert.ok(hit);
  assert.equal(fetchCalls, 1);
  assert.deepEqual(updatedIds, [50583254]);

  const after = metaService.getDisplayMeta(fujinoTotw);
  assert.equal(after.source, 'easysbc');
  assert.equal(after.isEstimated, false);
  assert.equal(after.displayTier, 'A+');
  assert.equal(after.score, 87.4);
  assert.equal(after.subScore, 81.2);
  assert.equal(after.bestRole, 'RW Inside Forward');
  assert.equal(after.bestChemStyle, 'Hunter');

  // Second fetch -> 0 extra network requests (7-day cache hit)
  const hit2 = await metaService.fetchOne(50583254, 'RW');
  assert.ok(hit2);
  assert.equal(fetchCalls, 1);

  // Unknown card -> negative 24h cache prevents duplicate retries
  const callsBeforeMiss = fetchCalls;
  const miss1 = await metaService.fetchOne(9999999, 'ST');
  assert.equal(miss1, null);
  const callsAfterMiss1 = fetchCalls;
  assert.ok(callsAfterMiss1 > callsBeforeMiss);
  const miss2 = await metaService.fetchOne(9999999, 'ST');
  assert.equal(miss2, null);
  assert.equal(fetchCalls, callsAfterMiss1, '24h negative cache must prevent repeated fetches for unknown cards');

  const stats = metaService.getStats();
  assert.equal(stats.cachedCount, 1);
  assert.equal(stats.negativeCount, 1);

  // Clear cache restores local fallback
  await metaService.clearCache();
  assert.equal(metaService.getStats().cachedCount, 0);
  assert.equal(metaService.getDisplayMeta(fujinoTotw).source, 'local');
});

test('v2.0.1 Club-only Transfer List SBC rule: filters active/sold listings, prioritizes Club TL-duplicates, strictly blocks direct Transfer List items in solvers/templates/saveChallenge', async () => {
  // 1. Auction state filter: ONLY unlisted or expired-unsold items are eligible
  assert.equal(isIdleTransferListRawItem({ getAuctionData: () => ({ isValid: () => false, tradeState: 'inactive', currentBid: 0 }) }), true);
  assert.equal(isIdleTransferListRawItem({ getAuctionData: () => ({ isValid: () => true, tradeState: 'expired', currentBid: 0 }) }), true);
  assert.equal(isIdleTransferListRawItem({ getAuctionData: () => ({ isValid: () => true, tradeState: 'active', currentBid: 0 }) }), false);
  assert.equal(isIdleTransferListRawItem({ getAuctionData: () => ({ isValid: () => true, tradeState: 'closed', currentBid: 4200 }) }), false);
  assert.equal(isIdleTransferListRawItem({ getAuctionData: () => ({ isValid: () => true, tradeState: 'expired', currentBid: 1500 }) }), false);

  // 2. mergeInventoryWithTransferList tags Club TL-duplicates and keeps Transfer List items marked isTransferList: true
  const bridge = new MockEABridge();
  const baseClub = await bridge.getClubPlayers();
  const baseNormal = baseClub.find((p) => p.holographic === 'none' && p.loans < 0 && !p.isSpecial && p.rating === 84)!;
  const sampleA = { ...baseNormal, id: 5001, definitionId: 88001, baseId: 88001, name: 'TL Direct 84', rating: 84, isTradeable: true, marketPrice: 1650, holographic: 'none' as const, loans: -1 };
  const sampleACopy2 = { ...sampleA, id: 5002 };
  const sampleClubB = { ...baseNormal, id: 5010, definitionId: 88002, baseId: 88002, name: 'Club With TL Dup', rating: 84, isTradeable: false, marketPrice: 1650, holographic: 'none' as const, loans: -1 };
  const sampleTlB = { ...sampleClubB, id: 5011, isTradeable: true, isTransferList: true, sourceTag: 'TL' as const };

  const merged1 = mergeInventoryWithTransferList([], [], [sampleClubB], [sampleA, sampleACopy2, sampleTlB]);
  const directTl = merged1.filter((p) => p.isTransferList);
  assert.equal(directTl.length, 1);
  assert.equal(directTl[0].id, 5001);
  assert.equal(directTl[0].sourceTag, 'TL');

  const clubBAnnotated = merged1.find((p) => p.id === 5010)!;
  assert.equal(clubBAnnotated.hasTransferListDuplicate, true);
  assert.equal(clubBAnnotated.transferListDupCount, 1);
  assert.equal(merged1.some((p) => p.id === 5011), false, 'TL duplicate of Club player must NOT enter direct pool while Club holds same definitionId');

  // 3. getProtectionReason & applyTemplate MUST strictly block any isTransferList item!
  const locks = new LockManager(false);
  const settings = freshSettings();
  const tlProtectReason = getProtectionReason(directTl[0], settings.protection, locks, new Set());
  assert.ok(tlProtectReason && tlProtectReason.includes('轉會名單'), `Expected Transfer List protection reason, got ${tlProtectReason}`);
  assert.equal(getProtectionReason(clubBAnnotated, settings.protection, locks, new Set()), null, 'Club copy with TL duplicate MUST remain SBC-eligible');

  const tradChallenge = (await bridge.getCurrentChallenge()) as TraditionalSBCChallenge;
  const tplRes = applyTemplate(
    {
      ...PRESET_TEMPLATES[0],
      includeScopes: ['transfer', 'club', 'storage'],
      untradeableOnly: false,
    },
    tradChallenge,
    merged1,
    locks,
    settings,
    new Set()
  ) as import('../src/types.ts').TraditionalSolveResult;
  assert.equal(tplRes.squad.some((p) => Boolean(p?.isTransferList)), false, 'applyTemplate must NEVER pick Transfer List items');
  assert.equal(tplRes.squad.some((p) => p?.id === 5010), true, 'applyTemplate may pick Club copy 5010');

  // 4. Cost ordering under preferTransferList: Club copy w/ TL dup < Storage < Club UT < Club TRD,
  //    while expensive Club copy w/ TL dup still won't beat cheap fodder unreasonably
  const equalStorage = { ...sampleClubB, id: 6001, isStorage: true, hasTransferListDuplicate: undefined };
  const equalClubUt = { ...sampleClubB, id: 6002, isStorage: false, hasTransferListDuplicate: undefined, isTradeable: false };
  const equalClubTrd = { ...sampleClubB, id: 6003, isStorage: false, hasTransferListDuplicate: undefined, isTradeable: true };
  const expensiveClubTlDup = { ...clubBAnnotated, id: 6004, marketPrice: 35000 };

  const cClubTlDup = computeEffectiveSolverCost(clubBAnnotated, settings);
  const cStorage = computeEffectiveSolverCost(equalStorage, settings);
  const cClubUt = computeEffectiveSolverCost(equalClubUt, settings);
  const cClubTrd = computeEffectiveSolverCost(equalClubTrd, settings);
  const cExpensiveClubTlDup = computeEffectiveSolverCost(expensiveClubTlDup, settings);

  assert.ok(cClubTlDup < cStorage && cStorage < cClubUt && cClubUt < cClubTrd);
  assert.ok(cExpensiveClubTlDup > cClubUt, 'Expensive 35K card must NOT beat 1.65K Club fodder');

  // Turning preferTransferList=false restores Storage < Club UT
  const settingsNoTl = { ...settings, preferTransferList: false };
  assert.ok(computeEffectiveSolverCost(equalStorage, settingsNoTl) < computeEffectiveSolverCost(clubBAnnotated, settingsNoTl));

  // 5. RealEABridge.saveTraditionalSquad MUST REJECT isTransferList players without moving them or calling saveChallenge!
  const origWindow = (globalThis as Record<string, unknown>).window;
  const callOrder: string[] = [];
  const rawTlItem: any = {
    id: 7701,
    definitionId: 97701,
    rating: 84,
    pile: 5,
    tradable: true,
    isPlayer: () => true,
    getAuctionData: () => ({ isValid: () => false, tradeState: 'inactive', currentBid: 0 }),
    _staticData: { name: 'Idle TL 84' },
  };
  const rawActiveListed: any = {
    id: 7702,
    definitionId: 97702,
    rating: 84,
    pile: 5,
    tradable: true,
    isPlayer: () => true,
    getAuctionData: () => ({ isValid: () => true, tradeState: 'active', currentBid: 0 }),
    _staticData: { name: 'Active Listed 84' },
  };

  const fakeWin: Record<string, any> = {
    ItemPile: { TRANSFER: 5, PURCHASED: 6, CLUB: 7, INBOX: 8, STORAGE: 11 },
    repositories: { Item: { setDirty: () => {} } },
    services: {
      Item: {
        requestTransferItems: () => ({
          observe: (_ctx: any, cb: any) =>
            cb(null, { success: true, response: { items: [rawTlItem, rawActiveListed] } }),
        }),
        move: (itemsArg: any, pile: number) => {
          const arr = Array.isArray(itemsArg) ? itemsArg : [itemsArg];
          callOrder.push(`move:${arr.map((x: any) => x.id).join(',')}:pile=${pile}`);
          return { observe: (_ctx: any, cb: any) => cb(null, { success: true }) };
        },
      },
      SBC: {
        saveChallenge: () => {
          callOrder.push('saveChallenge');
          return { observe: (_ctx: any, cb: any) => cb(null, { success: true }) };
        },
      },
    },
  };

  (globalThis as Record<string, unknown>).window = fakeWin;
  try {
    const realBridge = new RealEABridge();
    const idleTl = await realBridge.getTransferPlayers(true);
    assert.equal(idleTl.length, 1, 'getTransferPlayers must exclude actively listed players');
    assert.equal(idleTl[0].id, 7701);
    assert.equal(idleTl[0].isTransferList, true);

    const mockChallenge: TraditionalSBCChallenge = {
      kind: 'traditional',
      id: 'tl-save-test',
      name: 'TL Save Test',
      formationName: '4-3-3',
      formation: ['GK', 'LB', 'CB', 'CB', 'RB', 'CDM', 'CM', 'CM', 'LW', 'ST', 'RW'],
      brickIndices: [],
      existingPlayers: new Array(11).fill(null),
      constraints: [],
      rawChallenge: {
        squad: { removeAllItems: () => {}, setPlayers: () => {} },
      },
    };

    // Passing a Transfer List player directly MUST be rejected with 0 EA move/save calls!
    const rejectedSave = await realBridge.saveTraditionalSquad(mockChallenge, [
      idleTl[0],
      ...new Array(10).fill(null),
    ]);
    assert.equal(rejectedSave.success, false);
    assert.ok(rejectedSave.message.includes('不可直接用轉會名單'));
    assert.deepEqual(callOrder, [], 'saveTraditionalSquad must NEVER move TL cards or call saveChallenge when TL card passed');
    assert.equal(rawTlItem.pile, 5, 'TL card must stay untouched on Transfer List');

    // Passing a Club copy with hasTransferListDuplicate succeeds cleanly without touching Transfer List!
    const okClubSave = await realBridge.saveTraditionalSquad(mockChallenge, [
      clubBAnnotated,
      ...new Array(10).fill(null),
    ]);
    assert.equal(okClubSave.success, true);
    assert.deepEqual(callOrder, ['saveChallenge']);
    assert.ok(okClubSave.message.includes('提交後將自動送返球會'));
  } finally {
    if (origWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = origWindow;
  }
});

test('v1.4.2 isEAWebAppReady returns true ONLY when FC 27 UT services and session are actually connected', () => {
  assert.equal(isEAWebAppReady({}), false);
  assert.equal(isEAWebAppReady({ services: { Club: {} } }), false, 'Club alone without Item/SBC/User is not ready');
  assert.equal(
    isEAWebAppReady({
      services: {
        Club: {},
        Item: {},
        Authentication: { utasSession: { url: null } },
      },
    }),
    false,
    'Active Authentication service with empty utasSession.url must NOT report connected'
  );
  assert.equal(
    isEAWebAppReady({
      services: {
        Club: {},
        Item: {},
        Authentication: { utasSession: { url: 'https://utas.mob.v4.fut.ea.com' } },
      },
    }),
    true
  );
  assert.equal(
    isEAWebAppReady({
      services: { Club: {}, SBC: {} },
    }),
    true
  );
});

test('v1.4.3 Pack Animation Skip hooks UTPackAnimationView & Controller idempotently, fires runCallback(), honors OVR threshold, and never stalls if runCallback missing', () => {
  // 1. Pure decision helper
  assert.equal(shouldSkipPackAnimation({ rating: 84 }, { skipPackAnimation: false, skipPackAnimationKeepMinOvr: 0 }), false);
  assert.equal(shouldSkipPackAnimation({ rating: 91 }, { skipPackAnimation: true, skipPackAnimationKeepMinOvr: 0 }), true);
  assert.equal(shouldSkipPackAnimation({ rating: 84 }, { skipPackAnimation: true, skipPackAnimationKeepMinOvr: 88 }), true);
  assert.equal(shouldSkipPackAnimation({ rating: 88 }, { skipPackAnimation: true, skipPackAnimationKeepMinOvr: 88 }), false);
  assert.equal(shouldSkipPackAnimation({ rating: 91 }, { skipPackAnimation: true, skipPackAnimationKeepMinOvr: 88 }), false);

  // 2. Prototype hooks on UTPackAnimationView & UTPackAnimationViewController
  const origWindow = (globalThis as Record<string, unknown>).window;
  let viewOrigCalls = 0;
  let ctrlOrigCalls = 0;
  let callbackCalls = 0;
  const cfg = { skipPackAnimation: true, skipPackAnimationKeepMinOvr: 88 };

  class MockPackAnimView {
    runAnimation(_item?: any) {
      viewOrigCalls += 1;
    }
  }
  class MockPackAnimCtrl {
    public presentedItem: any;
    public runCallback?: () => void;
    constructor(item: any, withCb = true) {
      this.presentedItem = item;
      if (withCb) {
        this.runCallback = () => {
          callbackCalls += 1;
        };
      }
    }
    runAnimation() {
      ctrlOrigCalls += 1;
    }
  }

  (globalThis as Record<string, unknown>).window = {
    UTPackAnimationView: MockPackAnimView,
    UTPackAnimationViewController: MockPackAnimCtrl,
  };

  try {
    const handlersRef = {
      current: {
        onRenderCard: () => {},
        onSBCPanelReady: () => {},
        getPackAnimationConfig: () => cfg,
      },
    };
    installEAPrototypeHooks(handlersRef);
    installEAPrototypeHooks(handlersRef); // idempotent double install

    const view = new MockPackAnimView();
    // 83 OVR < 88 -> skip view animation & invoke ctrl.runCallback() directly
    view.runAnimation({ rating: 83 });
    assert.equal(viewOrigCalls, 0);

    const ctrl83 = new MockPackAnimCtrl({ rating: 83 });
    ctrl83.runAnimation();
    assert.equal(ctrlOrigCalls, 0);
    assert.equal(callbackCalls, 1);

    // 90 OVR >= 88 -> keep walkout animation!
    view.runAnimation({ rating: 90 });
    assert.equal(viewOrigCalls, 1);
    const ctrl90 = new MockPackAnimCtrl({ rating: 90 });
    ctrl90.runAnimation();
    assert.equal(ctrlOrigCalls, 1);
    assert.equal(callbackCalls, 1);

    // Missing runCallback on controller -> safely falls back to original runAnimation so pack flow never stalls
    const ctrlNoCb = new MockPackAnimCtrl({ rating: 82 }, false);
    ctrlNoCb.runAnimation();
    assert.equal(ctrlOrigCalls, 2);

    // Turning skipPackAnimation OFF dynamically restores animation immediately
    cfg.skipPackAnimation = false;
    view.runAnimation({ rating: 75 });
    assert.equal(viewOrigCalls, 2);
    ctrl83.runAnimation();
    assert.equal(ctrlOrigCalls, 3);
    assert.equal(callbackCalls, 1);
  } finally {
    if (origWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = origWindow;
  }
});

test('v1.4.4 Zero-network snapshots, redeem/swapDuplicate Club safety, SBC reward ID protection, and skipUnassignedFallback', async () => {
  const origWindow = (globalThis as Record<string, unknown>).window;
  let clubCalls = 0;
  let storageCalls = 0;
  let unassignedCalls = 0;
  let transferCalls = 0;

  const makeObs = (res: any) => ({
    observe(_tok: any, cb: (sender: any, response: any) => void) {
      cb(null, res);
    },
    unobserve() {},
  });

  const clubRaw = [
    { id: 101, definitionId: 9101, rating: 85, tradable: false, isPlayer: () => true, _staticData: { name: 'Club Old Copy' } },
    { id: 102, definitionId: 9102, rating: 84, tradable: true, isPlayer: () => true, _staticData: { name: 'Club Keeper' } },
  ];
  const storageRaw = [
    { id: 201, definitionId: 9201, rating: 86, tradable: false, isPlayer: () => true, _staticData: { name: 'Storage 86' } },
  ];
  const unassignedRaw = [
    { id: 301, definitionId: 9101, rating: 85, tradable: true, isDuplicate: () => true, isPlayer: () => true, _staticData: { name: 'Club New Swapped Copy' } },
  ];
  const transferRaw = [
    { id: 401, definitionId: 9401, rating: 83, tradable: true, isPlayer: () => true, _staticData: { name: 'TL Idle 83' } },
  ];

  const fakeWin: any = {
    ItemPile: { TRANSFER: 5, PURCHASED: 6, CLUB: 7, STORAGE: 11 },
    UTSearchCriteriaDTO: class {},
    services: {
      Club: {
        search: () => {
          clubCalls += 1;
          return makeObs({ success: true, response: { items: clubRaw, retrievedAll: true } });
        },
      },
      Item: {
        searchStorageItems: () => {
          storageCalls += 1;
          return makeObs({ success: true, response: { items: storageRaw, retrievedAll: true } });
        },
        requestUnassignedItems: () => {
          unassignedCalls += 1;
          return makeObs({ success: true, response: { items: unassignedRaw } });
        },
        requestTransferItems: () => {
          transferCalls += 1;
          return makeObs({ success: true, response: { items: transferRaw } });
        },
        move: () => makeObs({ success: true }),
        swapDuplicateWithClub: () => makeObs({ success: true }),
        redeem: () => makeObs({ success: true }),
        discard: () => makeObs({ success: true }),
        list: () => makeObs({ success: true }),
      },
      SBC: {
        submitChallenge: () => makeObs({ success: true }),
      },
    },
  };

  (globalThis as Record<string, unknown>).window = fakeWin;
  try {
    const events: PoolMutationEvent[] = [];
    installEAPrototypeHooks({
      current: {
        onRenderCard: () => {},
        onSBCPanelReady: () => {},
        onPoolMutated: (ev) => events.push(ev),
      },
    });

    const bridge = new RealEABridge();
    // Before first scan: snapshot is null and scope counts are null (0 network calls!)
    assert.equal(bridge.getCachedInventorySnapshot(), null);
    assert.equal(bridge.getCachedScopeCounts().club, null);
    assert.equal(clubCalls, 0);

    // Warm once
    await bridge.getAllInventory();
    assert.equal(clubCalls, 1);
    assert.equal(storageCalls, 1);
    assert.equal(unassignedCalls, 1);
    assert.equal(transferCalls, 1);
    assert.equal(bridge.hasAllInventoryScopesWarm(), true);

    // Pack open invalidates ONLY unassigned -> getCachedInventorySnapshot & getCachedScopeCounts still work with 0 network calls!
    bridge.invalidateCache(['unassigned']);
    assert.equal(bridge.hasWarmInventoryCache(), true);
    assert.equal(bridge.hasAllInventoryScopesWarm(), false);
    const snap = bridge.getCachedInventorySnapshot();
    assert.ok(snap && snap.length === 4); // 2 club + 1 storage + 1 transfer
    const counts = bridge.getCachedScopeCounts();
    assert.equal(counts.club, 2);
    assert.equal(counts.storage, 1);
    assert.equal(counts.unassigned, null);
    assert.equal(counts.transferIdle, 1);
    assert.equal(clubCalls, 1);
    assert.equal(unassignedCalls, 1);

    // services.Item.redeem emits pack_open (NOT item_move that nukes Club!)
    fakeWin.services.Item.redeem({ id: 9999, type: 'coins' });
    const redeemEv = events.at(-1);
    assert.equal(redeemEv?.reason, 'pack_open');

    // services.Item.swapDuplicateWithClub emits item_move with moveDestination='club' and dedupes Club by definitionId locally!
    fakeWin.services.Item.swapDuplicateWithClub(unassignedRaw[0]);
    const swapEv = events.at(-1);
    assert.equal(swapEv?.reason, 'item_move');
    assert.equal(swapEv?.moveDestination, 'club');
    assert.equal(swapEv?.movedItems?.[0]?.id, 301);
    bridge.applyLocalMoveToCache(swapEv!.movedItems!, 'club');
    const afterSwap = bridge.getCachedInventorySnapshot()!;
    assert.equal(afterSwap.some((p) => p.id === 301 && !p.isUnassigned), true, 'New swapped copy must enter Club');
    assert.equal(afterSwap.some((p) => p.id === 101), false, 'Old duplicate Club copy with same definitionId must be replaced');
    assert.equal(clubCalls, 1, 'swapDuplicateWithClub must use 0 extra Club rescans');

    // syncMainView with skipUnassignedFallback: true must NOT hit requestUnassignedItems()
    const beforeSyncUnassigned = unassignedCalls;
    await bridge.syncMainView({ movedDestinations: ['transfer', 'club'], movedIds: [401], skipUnassignedFallback: true });
    assert.equal(unassignedCalls, beforeSyncUnassigned, 'skipUnassignedFallback must prevent extra requestUnassignedItems calls');
  } finally {
    if (origWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = origWindow;
  }
});

test('v1.5.0 Playable positions: normalizePositionCode numeric IDs, normalizeEAItem multi-source harvesting, and getPlayablePositions formatting', () => {
  // Numeric EA position IDs & stringified numbers canonicalize cleanly
  assert.equal(normalizePositionCode(0), 'GK');
  assert.equal(normalizePositionCode(4), 'CB');
  assert.equal(normalizePositionCode(6), 'CB');
  assert.equal(normalizePositionCode(15), 'CM');
  assert.equal(normalizePositionCode('25'), 'ST');
  assert.equal(normalizePositionCode('27'), 'LW');
  assert.equal(normalizePositionCode('rw'), 'RW');

  const origWindow = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).window = {};
  try {
    // normalizeEAItem harvests possiblePositions across EA properties + getPossiblePositions() + _staticData, deduped with primary first
    const item = normalizeEAItem({
      id: 88101,
      definitionId: 231747,
      rating: 91,
      preferredPosition: 'ST',
      possiblePositions: ['LW', 23, 'BRICK'], // 23 -> RW
      getPossiblePositions: () => ['ST', 'LM', '27'], // 27 -> LW (duplicate)
      alternatePositions: ['CF'],
      _staticData: {
        name: 'K. Mbappé',
        possiblePositions: ['RW', 'LW'],
      },
      isPlayer: () => true,
    });
    assert.ok(item);
    assert.equal(item.preferredPosition, 'ST');
    assert.deepEqual(item.possiblePositions, ['ST', 'LW', 'RW', 'LM', 'CF']);

    const parsed = getPlayablePositions(item);
    assert.equal(parsed.primary, 'ST');
    assert.deepEqual(parsed.alternates, ['LW', 'RW', 'LM', 'CF']);
    assert.equal(formatPlayablePositions(item), 'ST / LW / RW / LM / CF');
  } finally {
    if (origWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = origWindow;
  }

  // Single-position card (GK) has empty alternates
  const gkPos = getPlayablePositions({ preferredPosition: 'GK', possiblePositions: ['GK'] });
  assert.deepEqual(gkPos, { primary: 'GK', alternates: [], all: ['GK'] });
  assert.equal(formatPlayablePositions({ preferredPosition: 'GK', possiblePositions: ['GK'] }), 'GK');
});

test('v1.5.0 EasySBC SBC Community Ratings: parser, 15-min cache, 4-tier language-independent lookup, and verdict calibration', async () => {
  // 1. Live EasySBC /sbc-sets?page=1&limit=100 top-level array payload
  const liveArrayPayload = [
    {
      id: 335,
      name: 'Thierno Barry',
      slug: 'thierno-barry',
      imageId: '1000179-abfe5148-ad7c',
      pcPrice: 21500,
      psPrice: 19200,
      upVotes: 45,
      downVotes: 124,
      rewards: [
        { type: 'player', resourceId: 117716807, metaRating: { metarating: 81.13 } },
      ],
    },
    {
      id: 410,
      name: '84+ x5 Upgrade',
      slug: '84-x5-upgrade',
      imageId: '1000222-upgrade-84x5',
      pcPrice: 29000,
      psPrice: 26500,
      upVotes: 340,
      downVotes: 40,
      rewards: [{ type: 'pack', resourceId: 0 }],
    },
  ];

  const parsed = parseEasySBCSbcSetsResponse(liveArrayPayload);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].setId, '335');
  assert.equal(parsed[0].upvotePct, 27); // 45 / 169 = 26.6% -> 27
  assert.equal(parsed[0].totalVotes, 169);
  assert.equal(parsed[0].psPrice, 19200);
  assert.equal(parsed[0].pcPrice, 21500);
  assert.deepEqual(parsed[0].rewardDefIds, [117716807]);
  assert.equal(parsed[0].rewardMetaScore, 81.1);
  assert.equal(parsed[0].easySbcUrl, 'https://www.easysbc.io/sbc/thierno-barry/335');

  // Also supports wrapped `{ sets: [...] }` payload cleanly
  const wrapped = parseEasySBCSbcSetsResponse({ sets: [liveArrayPayload[1]] });
  assert.equal(wrapped.length, 1);
  assert.equal(wrapped[0].upvotePct, 89);

  // 2. SBCCommunityService fetches once with ?page=1&limit=100, caches 15 min, supports force refresh
  let fetchCalls = 0;
  let lastUrl = '';
  const service = new SBCCommunityService({
    fetcher: async <T>(url: string): Promise<T | null> => {
      fetchCalls += 1;
      lastUrl = url;
      return liveArrayPayload as unknown as T;
    },
  });

  const sync1 = await service.syncFromEasySBC(false);
  assert.equal(sync1.loaded, 2);
  assert.equal(sync1.fromCache, false);
  assert.equal(fetchCalls, 1);
  assert.ok(lastUrl.includes('/sbc-sets?page=1&limit=100'), `Expected page=1&limit=100 in URL, got ${lastUrl}`);

  const sync2 = await service.syncFromEasySBC(false);
  assert.equal(sync2.fromCache, true);
  assert.equal(fetchCalls, 1, 'Second sync within 15 min must hit memory cache');

  const syncForce = await service.syncFromEasySBC(true);
  assert.equal(syncForce.fromCache, false);
  assert.equal(fetchCalls, 2);

  // 3. 4-tier language-independent matching (works in Traditional Chinese Web App!)
  const bySetId = service.lookup({ setId: '335', name: '冬日野卡 蒂爾諾·巴里' });
  assert.equal(bySetId?.setId, '335');

  const byImageId = service.lookup({ imageId: '1000179-abfe5148-ad7c', name: '中文譯名完全不同' });
  assert.equal(byImageId?.setId, '335');

  const byRewardDefId = service.lookup({ rewardDefIds: [117716807], name: '完全不同中文名' });
  assert.equal(byRewardDefId?.setId, '335');

  const byName = service.lookup({ setName: '84+ x5 Upgrade' });
  assert.equal(byName?.setId, '410');

  // 4. normalizeEASBCSet extracts setImageId / imageId
  const normalizedSet = normalizeEASBCSet(
    {
      id: 335,
      name: '冬日野卡 巴里',
      setImageId: '1000179-abfe5148-ad7c',
      challengesCount: 1,
      challengesCompletedCount: 0,
      repeatable: false,
    },
    {}
  );
  assert.equal(normalizedSet.id, '335');
  assert.equal(normalizedSet.imageId, '1000179-abfe5148-ad7c');

  // 5. Evaluator integration: live PS5/PC market price + community upvote/downvote flags & gentle calibration
  const tileHigh = evaluateSBCSetTileValue(
    {
      id: '410',
      name: '84+ x5 Upgrade',
      challengesCount: 1,
      challengesCompletedCount: 0,
      repeatable: true,
      timesCompleted: 0,
      isCompleted: false,
      awards: [],
    },
    { communityRating: byName, platform: 'pc' }
  );
  assert.equal(tileHigh.estimatedMarketCost, 29000, 'Must prefer live EasySBC PC price when platform=pc');
  assert.equal(tileHigh.communityRating?.upvotePct, 89);
  assert.equal(tileHigh.easySbcUrl, 'https://www.easysbc.io/sbc/84-x5-upgrade/410');
  assert.ok(tileHigh.flags.some((f) => f.includes('89%')));
  assert.ok(tileHigh.reasons[0].includes('340 讚 / 40 踩'));

  const chLow: TraditionalSBCChallenge = {
    kind: 'traditional',
    id: 'ch-335',
    setId: '335',
    name: 'Thierno Barry',
    formationName: '4-4-2',
    formation: ['GK', 'LB', 'CB', 'CB', 'RB', 'LM', 'CM', 'CM', 'RM', 'ST', 'ST'],
    brickIndices: [],
    existingPlayers: new Array(11).fill(null),
    constraints: [{ requirementKey: 'TEAM_RATING', scope: 'GREATER', count: 0, eligibilityValues: [83] }],
  };
  const evalWithoutComm = evaluateSBCChallengeValue(chLow);
  const evalWithLowComm = evaluateSBCChallengeValue(chLow, undefined, {
    communityRating: bySetId,
    platform: 'console',
  });
  assert.equal(evalWithLowComm.estimatedMarketCost, 19200, 'Must prefer live EasySBC PS5 price on console');
  assert.ok(
    evalWithLowComm.score < evalWithoutComm.score,
    `27% community rating should lower score (${evalWithLowComm.score} < ${evalWithoutComm.score})`
  );
  assert.equal(evalWithLowComm.verdict, 'skip');
  assert.ok(evalWithLowComm.flags.some((f) => f.includes('27%')));
});

test('v2.0.0 calcSquadRatingDecimal computes exact EA decimal rating and points-to-next-OVR gap accurately', () => {
  const empty = calcSquadRatingDecimal([]);
  assert.equal(empty.integerRating, 0);
  assert.equal(empty.decimalRating, 0);
  assert.equal(empty.filledCount, 0);

  // 9x84 + 2x82: avg = 83.636..., excess = 9 * 0.3636 = 3.2727, adjustedSum = 923.27 -> 83.93 -> integer 83, 1 pt to reach 84!
  const near84 = calcSquadRatingDecimal([84, 84, 84, 84, 84, 84, 84, 84, 84, 82, 82]);
  assert.equal(near84.integerRating, 83);
  assert.ok(near84.decimalRating > 83.8 && near84.decimalRating < 84, `Got ${near84.decimalRating}`);
  assert.equal(near84.nextRating, 84);
  assert.equal(near84.pointsToNext, 1);
  assert.equal(near84.filledCount, 11);

  // Adding +1 OVR to a below-average 82 card shrinks excess so 9x84 + 83 + 82 stays 83,
  // whereas upgrading one above-average 84 -> 85 (+1 OVR) immediately flips integerRating to 84!
  const belowAvgUpgrade = calcSquadRatingDecimal([84, 84, 84, 84, 84, 84, 84, 84, 84, 83, 82]);
  assert.equal(belowAvgUpgrade.integerRating, 83);
  const exact84 = calcSquadRatingDecimal([85, 84, 84, 84, 84, 84, 84, 84, 84, 82, 82]);
  assert.equal(exact84.integerRating, 84);
  assert.ok(exact84.decimalRating >= 84);

  // PaleTools classic 84 recipe: 2x85 + 7x84 + 2x82 -> 84 OVR
  const recipe84 = calcSquadRatingDecimal([85, 85, 84, 84, 84, 84, 84, 84, 84, 82, 82]);
  assert.equal(recipe84.integerRating, 84);
  assert.ok(recipe84.decimalRating >= 84 && recipe84.decimalRating < 85);
  assert.equal(recipe84.nextRating, 85);
  assert.ok(recipe84.pointsToNext > 0);
});

test('v2.0.0 SoftbanTracker tracks 1h/24h rolling submits, dedupes 2s double-fires, escalates risk levels, and resets', () => {
  const tracker = new SoftbanTracker(false);
  let notifications = 0;
  const unsub = tracker.onChange(() => {
    notifications += 1;
  });

  const base = 1_700_000_000_000;
  assert.equal(tracker.recordSubmit('sbc-1', base), true);
  // Same challenge within 2s must be deduped
  assert.equal(tracker.recordSubmit('sbc-1', base + 500), false);
  // Different challenge within 2s is distinct
  assert.equal(tracker.recordSubmit('sbc-2', base + 700), true);
  // Same challenge after 2s is counted again
  assert.equal(tracker.recordSubmit('sbc-1', base + 2500), true);

  let st = tracker.getStatus(base + 3000);
  assert.equal(st.lastHourCount, 3);
  assert.equal(st.last24hCount, 3);
  assert.equal(st.level, 'safe');
  assert.ok(st.nextResetInMin >= 59);

  // Push to caution (>=65/h)
  for (let i = 0; i < 62; i++) {
    tracker.recordSubmit(`batch-c-${i}`, base + 5000 + i * 3000);
  }
  st = tracker.getStatus(base + 200_000);
  assert.equal(st.lastHourCount, 65);
  assert.equal(st.level, 'caution');

  // Push to danger (>=82/h)
  for (let i = 0; i < 17; i++) {
    tracker.recordSubmit(`batch-d-${i}`, base + 250_000 + i * 3000);
  }
  st = tracker.getStatus(base + 320_000);
  assert.equal(st.lastHourCount, 82);
  assert.equal(st.level, 'danger');

  // 2 hours later: 1h window cleared, 24h still tracks all 82
  const twoHoursLater = base + 2 * 60 * 60 * 1000;
  st = tracker.getStatus(twoHoursLater);
  assert.equal(st.lastHourCount, 0);
  assert.equal(st.last24hCount, 82);
  assert.equal(st.level, 'safe');

  // Reset clears everything
  tracker.reset();
  st = tracker.getStatus(twoHoursLater);
  assert.equal(st.lastHourCount, 0);
  assert.equal(st.last24hCount, 0);
  assert.ok(notifications >= 80);
  unsub();
});

test('v2.0.0 SBCHubPreferencesStore enforces fav/hide exclusivity, unhideAll, and filter/sort state updates', () => {
  const store = new SBCHubPreferencesStore(false);
  let changes = 0;
  store.onChange(() => {
    changes += 1;
  });

  assert.equal(store.toggleFavorite('set-1'), true);
  assert.equal(store.isFavorite('set-1'), true);
  assert.equal(store.isHidden('set-1'), false);

  // Hiding a favorited set removes it from favorites
  assert.equal(store.toggleHidden('set-1'), true);
  assert.equal(store.isHidden('set-1'), true);
  assert.equal(store.isFavorite('set-1'), false);

  // Favoriting a hidden set unhides it
  assert.equal(store.toggleFavorite('set-1'), true);
  assert.equal(store.isHidden('set-1'), false);
  assert.equal(store.isFavorite('set-1'), true);

  store.toggleHidden('set-2');
  store.toggleHidden('set-3');
  assert.deepEqual(store.getCounts(), { favoriteCount: 1, hiddenCount: 2 });
  assert.equal(store.unhideAll(), 2);
  assert.deepEqual(store.getCounts(), { favoriteCount: 1, hiddenCount: 0 });

  store.setFilter({ onlyFavorites: true, sortBy: 'community_desc', searchQuery: '84+' });
  const f = store.getFilter();
  assert.equal(f.onlyFavorites, true);
  assert.equal(f.sortBy, 'community_desc');
  assert.equal(f.searchQuery, '84+');
  store.resetFilter();
  assert.equal(store.getFilter().sortBy, 'default');
  assert.equal(store.getFilter().onlyFavorites, false);
  assert.ok(changes >= 7);
});

test('v2.0.0 PaleTools multi-segment recipe parser, executor, rarity filter, and per-SBC TemplateStore bindings', async () => {
  const segs = parseTemplateRecipe('2x85 + 7x84 + 2x82');
  assert.equal(segs.length, 3);
  assert.deepEqual(
    segs.map((s) => [s.count, s.minRating, s.maxRating]),
    [
      [2, 85, 85],
      [7, 84, 84],
      [2, 82, 82],
    ]
  );
  assert.equal(formatTemplateRecipe(segs), '2×85 + 7×84 + 2×82');

  const richSegs = parseTemplateRecipe('1x84 TOTW + 2x83-84 Rare + 8x81 Common UT');
  assert.equal(richSegs.length, 3);
  assert.equal(richSegs[0].rarityFilter, 'totw');
  assert.equal(richSegs[1].rarityFilter, 'rare');
  assert.equal(richSegs[1].minRating, 83);
  assert.equal(richSegs[1].maxRating, 84);
  assert.equal(richSegs[2].rarityFilter, 'common');
  assert.equal(richSegs[2].untradeableOnly, true);

  // Execute multi-segment recipe against MockEABridge pool
  const bridge = new MockEABridge();
  const inv = await bridge.getAllInventory();
  const activeIds = await bridge.getActiveSquadPlayerIds();
  const challenge = (await bridge.getCurrentChallenge()) as TraditionalSBCChallenge;
  const locks = new LockManager(false);
  const settings = freshSettings();

  const customRecipeTpl = {
    id: 'test-multi-seg',
    name: 'Test Multi Segment',
    description: '2x85 + 3x84 + 6x82-84',
    targetMode: 'traditional' as const,
    includeScopes: ['storage', 'unassigned', 'club', 'transfer'] as const,
    untradeableOnly: false,
    duplicatesFirst: true,
    ignorePosition: true,
    sortOrder: 'price_asc' as const,
    segments: parseTemplateRecipe('2x85 + 3x84 + 6x82-84'),
    recipeText: '2×85 + 3×84 + 6×82-84',
    maxCards: 11,
  };
  const res = applyTemplate(
    { ...customRecipeTpl, includeScopes: [...customRecipeTpl.includeScopes] },
    challenge,
    inv,
    locks,
    settings,
    activeIds
  ) as import('../src/types.ts').TraditionalSolveResult;

  const filled = res.squad.filter(Boolean);
  assert.equal(filled.length, 11, 'Multi-segment template must fill all 11 slots');
  assert.ok(filled.filter((p) => p!.rating === 85).length >= 2, 'Must include at least 2x 85-rated cards');
  assert.ok(
    typeof res.evaluation.decimalRating === 'number' && res.evaluation.decimalRating > 80,
    'evaluateConstraints must expose decimalRating'
  );
  assert.equal(new Set(filled.map((p) => p!.baseId)).size, 11, 'No duplicate baseIds allowed');

  // TemplateStore per-SBC bindings
  const store = new TemplateStore(false);
  store.saveTemplate({ ...customRecipeTpl, includeScopes: [...customRecipeTpl.includeScopes] });
  assert.equal(store.bindToChallenge(challenge, 'test-multi-seg'), true);
  assert.equal(store.getBoundTemplate(challenge)?.id, 'test-multi-seg');

  // Deleting bound custom template automatically cleans up binding
  assert.equal(store.deleteTemplate('test-multi-seg'), true);
  assert.equal(store.getBoundTemplate(challenge), null);

  // Preset binding & explicit unbind
  assert.equal(store.bindToChallenge(challenge, 'preset-recipe-84'), true);
  assert.equal(store.getBoundTemplate(challenge)?.id, 'preset-recipe-84');
  assert.equal(store.unbindChallenge(challenge), true);
  assert.equal(store.getBoundTemplate(challenge), null);
});

test('v2.0.0 Extra card metadata, EA 5% tax helper, external links, and idempotent v2.0.0 EA hooks (pitch/hub/detail)', () => {
  // 1. Metadata extraction & price helpers
  const raw = {
    id: 77001,
    definitionId: 239085,
    baseId: 239085,
    rating: 91,
    preferredPosition: 'ST',
    possiblePositions: ['ST', 'CF'],
    tradable: true,
    skillMoves: 4,
    weakFootAbilityTypeCode: 4,
    playStylePlus: ['Finesse Shot+', 'Quick Step+'],
    playStyles: [1, 2, 3, 4, 5],
    relistCount: 7,
    lastSalePrice: 480000,
    owners: 2,
    _staticData: { name: 'Erling Haaland', firstName: 'Erling', lastName: 'Haaland' },
  };
  const norm = normalizeEAItem(raw, { isTransferList: true });
  assert.equal(norm.relistCount, 7);
  assert.equal(norm.boughtFor, 480000);
  assert.equal(norm.owners, 2);
  assert.equal(norm.stats.playStylesPlusCount, 2);
  assert.equal(norm.stats.playStylesCount, 5);
  assert.deepEqual(norm.playStylePlusNames, ['Finesse Shot+', 'Quick Step+']);

  assert.equal(calcAfterTaxPrice(100000), 95000);
  assert.equal(calcAfterTaxPrice(2500), 2375);
  const links = getPlayerExternalLinks(norm);
  assert.equal(links.easySbcUrl, 'https://www.easysbc.io/players/239085');
  assert.equal(links.futGgUrl, 'https://www.fut.gg/players/239085/');
  assert.ok(links.futbinUrl.includes('futbin.com/27/players?search=Erling%20Haaland'));

  // 2. Idempotent v2.0.0 EA prototype hooks: UTSquadPitchView, UTSBCSetTileView hub ready, UTItemDetailsView
  const origWindow = (globalThis as Record<string, unknown>).window;
  const squadUpdates: number[][] = [];
  const hubReadyEls: any[] = [];
  const detailCallbacks: Array<{ el: any; name: string; relist?: number }> = [];

  const mockHubParent = { className: 'ut-sbc-hub-list' };
  const mockTileRoot = { parentElement: mockHubParent };
  const mockDetailRoot = { className: 'DetailPanel' };

  class MockPitchView {
    setSlots(_slots: any[]) {
      return true;
    }
  }
  class MockTileView {
    data = { id: 901, name: 'Test Hub SBC', challengesCount: 1, challengesCompletedCount: 0 };
    getRootElement() {
      return mockTileRoot;
    }
    render() {
      return mockTileRoot;
    }
  }
  class MockItemDetailsView {
    item = raw;
    getRootElement() {
      return mockDetailRoot;
    }
    render() {
      return mockDetailRoot;
    }
  }

  const fakeWin: Record<string, any> = {
    UTSquadPitchView: MockPitchView,
    UTSBCSetTileView: MockTileView,
    UTItemDetailsView: MockItemDetailsView,
  };
  (globalThis as Record<string, unknown>).window = fakeWin;
  try {
    const handlersRef = {
      current: {
        onRenderCard: () => {},
        onSBCPanelReady: () => {},
        onSBCSquadUpdated: (ratings: number[]) => squadUpdates.push(ratings),
        onSBCHubReady: (el: any) => hubReadyEls.push(el),
        onPlayerDetailReady: (el: any, item: import('../src/types.ts').NormalizedPlayerItem) =>
          detailCallbacks.push({ el, name: item.name, relist: item.relistCount }),
      },
    };

    // Call twice to prove strict idempotency
    installEAPrototypeHooks(handlersRef);
    installEAPrototypeHooks(handlersRef);

    const pitch = new MockPitchView();
    pitch.setSlots([
      { item: { rating: 85, isPlayer: () => true } },
      { item: { rating: 84, isPlayer: () => true } },
      { item: null },
    ]);
    assert.equal(squadUpdates.length, 1, 'onSBCSquadUpdated must fire exactly once');
    assert.deepEqual(squadUpdates[0], [85, 84, 0]);

    const tile = new MockTileView();
    tile.render();
    assert.equal(hubReadyEls.length, 1, 'onSBCHubReady must fire exactly once');
    assert.equal(hubReadyEls[0], mockHubParent);

    const details = new MockItemDetailsView();
    details.render();
    assert.equal(detailCallbacks.length, 1, 'onPlayerDetailReady must fire exactly once');
    assert.equal(detailCallbacks[0].el, mockDetailRoot);
    assert.equal(detailCallbacks[0].name, 'Erling Haaland');
    assert.equal(detailCallbacks[0].relist, 7);
  } finally {
    if (origWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = origWindow;
  }
});

test('v2.1.1 Cold-login first-SBC fix: awaits Club.getStats before Club.search, falls back cleanly when UTItemSearchViewModel throws, auto-retries cold-empty Club, and never poisons 3h cache on failed/truncated reads', async () => {
  const origWindow = (globalThis as Record<string, unknown>).window;
  const order: string[] = [];
  let resetStatsCalls = 0;
  let clubAttempt = 0;
  let storageAttempt = 0;
  let shouldFailClubAll = false;

  const asyncObs = (response: any, delayMs = 15, tag?: string) => ({
    observe(_s: any, cb: (sender: any, r: any) => void) {
      setTimeout(() => {
        if (tag) order.push(`${tag}:done`);
        cb(null, response);
      }, delayMs);
    },
    unobserve() {},
  });

  const clubCard = {
    id: 9101,
    definitionId: 19101,
    rating: 84,
    tradable: false,
    isPlayer: () => true,
    _staticData: { name: 'Cold Boot 84' },
  };

  const fakeWin: Record<string, any> = {
    __FC27_FAST_RETRY__: true,
    SearchType: { PLAYER: 'player' },
    // Simulate EA UTItemSearchViewModel throwing on cold start right after login!
    UTItemSearchViewModel: class {
      constructor() {
        throw new Error('ViewModel not hydrated yet');
      }
    },
    UTSearchCriteriaDTO: class {
      kind = 'dto';
      count = 91;
      offset = 0;
    },
    services: {
      Club: {
        clubDao: {
          resetStatsCache: () => {
            resetStatsCalls += 1;
          },
        },
        getStats: () => {
          order.push('getStats:start');
          return asyncObs({ success: true, status: 200, response: { stats: { players: 500 } } }, 15, 'getStats');
        },
        search: (criteria: any) => {
          clubAttempt += 1;
          order.push(`clubSearch:${clubAttempt}:${criteria.kind}:${criteria.type}`);
          if (shouldFailClubAll) {
            return asyncObs({ success: false, status: 429, response: { items: [] } }, 2);
          }
          // Attempt 1 simulates EA returning empty items on first cold boot; attempt 2 returns real Club players!
          if (clubAttempt === 1) {
            return asyncObs({ success: true, status: 200, response: { items: [], retrievedAll: true } }, 2);
          }
          return asyncObs({ success: true, status: 200, response: { items: [clubCard], retrievedAll: true } }, 2);
        },
      },
      Item: {
        searchStorageItems: () => {
          storageAttempt += 1;
          // Attempt 1 fails cold with 408; attempt 2 succeeds cleanly
          if (storageAttempt === 1) {
            return asyncObs({ success: false, status: 408, response: { items: [] } }, 2);
          }
          return asyncObs({ success: true, status: 200, response: { items: [], retrievedAll: true } }, 2);
        },
        requestUnassignedItems: () => asyncObs({ success: true, status: 200, response: { items: [] } }, 2),
        requestTransferItems: () => asyncObs({ success: true, status: 200, response: { items: [] } }, 2),
      },
    },
  };

  (globalThis as Record<string, unknown>).window = fakeWin;
  try {
    const bridge = new RealEABridge();

    // 1. First cold getAllInventory right after login MUST succeed automatically without manual refresh!
    const inv = await bridge.getAllInventory(undefined, false);
    assert.equal(inv.length, 1, 'Cold-login fetch must auto-retry empty Club and return real player');
    assert.equal(inv[0].id, 9101);
    assert.equal(storageAttempt, 2, 'Cold Storage 408 must auto-retry once cleanly');
    assert.equal(clubAttempt, 2, 'Cold empty Club must auto-retry once and succeed on attempt 2');

    // Verify strict ordering: getStats MUST finish BEFORE Club.search fires!
    const firstStatsDone = order.indexOf('getStats:done');
    const firstClubSearch = order.findIndex((x) => x.startsWith('clubSearch:1:'));
    assert.ok(
      firstStatsDone >= 0 && firstClubSearch > firstStatsDone,
      `Club.getStats() must be awaited before Club.search() (order: ${order.join(' -> ')})`
    );
    assert.ok(
      order[firstClubSearch].includes(':dto:player'),
      'Independent fallback must fall back to UTSearchCriteriaDTO with SearchType.PLAYER when UTItemSearchViewModel throws'
    );
    assert.equal(
      resetStatsCalls,
      1,
      'Initial cold read must NOT wipe clubDao stats cache (only retry/forceRefresh resets it)'
    );
    assert.equal(bridge.hasWarmInventoryCache(), true, 'Successful retry must warm cache cleanly');

    // 2. If a fetch fails with 429 across all attempts, cache MUST NOT be poisoned with empty []!
    bridge.invalidateCache();
    shouldFailClubAll = true;
    clubAttempt = 0;
    const failedClub = await bridge.getClubPlayers(false);
    assert.equal(failedClub.length, 0);
    assert.equal(
      bridge.hasWarmInventoryCache(),
      false,
      'Failed Club read must NEVER poison the 3-hour warm cache'
    );

    // Next call (without forceRefresh!) immediately retries EA and succeeds once EA recovers!
    shouldFailClubAll = false;
    clubAttempt = 1; // so next call succeeds on attempt 1
    const recovered = await bridge.getClubPlayers(false);
    assert.equal(recovered.length, 1, 'Subsequent non-forced call must retry cleanly because cache was never poisoned');
    assert.equal(recovered[0].id, 9101);
  } finally {
    if (origWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = origWindow;
  }
});

test('v2.1.2 Streamlined SBC native selection: full controller-tree workAreaCtrl discovery, live entity resolution, stale clear, toggle/batch/row-click fallbacks, and Transfer List guard', async () => {
  const origWindow = (globalThis as Record<string, unknown>).window;

  const makeNormalized = (id: number, rating: number, rawRef: any, extra: Record<string, any> = {}) => ({
    id,
    definitionId: 50000 + id,
    baseId: 50000 + id,
    name: `Player ${id}`,
    rating,
    quality: 'gold' as const,
    rarityId: 1,
    groups: [],
    isSpecial: false,
    holographic: 'none' as const,
    preferredPosition: 'CM',
    possiblePositions: ['CM'],
    teamId: 10,
    normalizedClubId: 10,
    leagueId: 13,
    nationId: 14,
    isIcon: false,
    isHero: false,
    isTradeable: false,
    isDuplicate: false,
    isStorage: false,
    isUnassigned: false,
    loans: -1,
    isTimeLimited: false,
    sourceTag: 'UT' as const,
    marketPrice: 1200,
    stats: {
      pace: 75,
      shooting: 75,
      passing: 75,
      dribbling: 75,
      defending: 75,
      physicality: 75,
      skillMoves: 3,
      weakFoot: 3,
      playStylesPlusCount: 0,
    },
    rawRef,
    ...extra,
  });

  // --- Scenario 1: Parent controller holds _challenge BEFORE child UTOneClickSBCWorkAreaViewController ---
  // Child VM strictly requires live entity references from its own listRows (simulating EA entity identity checks)
  const liveA = { id: 8101, definitionId: 58101, rating: 84, __live: true };
  const liveB = { id: 8102, definitionId: 58102, rating: 85, __live: true };
  const staleRaw = { id: 8999, definitionId: 58999, rating: 82, __live: true };
  const liveList = [liveA, liveB, staleRaw];

  const rowViewA = {
    data: liveA,
    selected: false,
    isSelected() { return this.selected; },
    setSelected(v: boolean) { this.selected = v; },
  };
  const rowViewB = {
    data: liveB,
    selected: false,
    isSelected() { return this.selected; },
    setSelected(v: boolean) { this.selected = v; },
  };

  let selectedRefs: any[] = [staleRaw];
  let notifyCount = 0;
  let workAreaUpdateCount = 0;
  let parentSubmitUpdateCount = 0;

  const vm1 = {
    _items: liveList,
    getSelectionLimit: () => 12,
    getSelectedItems: () => selectedRefs.slice(),
    clearSelection: () => {
      selectedRefs = [];
    },
    selectItem: (ent: any) => {
      // Strictly reject detached Club.search clones; only accept live entity reference!
      if (!liveList.includes(ent)) return false;
      if (!selectedRefs.includes(ent)) selectedRefs.push(ent);
      return true;
    },
    onSelectionChanged: {
      notify: () => {
        notifyCount += 1;
      },
    },
  };

  const childWorkAreaCtrl = {
    className: 'UTOneClickSBCWorkAreaViewController',
    isViewDisplayed: () => true,
    getViewModel: () => vm1,
    getView: () => ({
      listView: { listRows: [rowViewA, rowViewB] },
    }),
    updateView: () => {
      workAreaUpdateCount += 1;
    },
  };

  const rawChallenge = {
    id: 8801,
    name: 'FC 27 Streamlined POTM',
    scoreRequirement: 500,
    submittedScore: 100,
    isStreamlined: true,
  };

  const parentSbcCtrl = {
    className: 'UTOneClickSBCViewController',
    _challenge: rawChallenge,
    _workAreaController: childWorkAreaCtrl,
    updateSubmitButton: () => {
      parentSubmitUpdateCount += 1;
    },
  };

  const fakeWin: Record<string, any> = {
    _appMain: {
      _rootViewController: {
        presentedViewController: parentSbcCtrl,
      },
    },
  };

  (globalThis as Record<string, unknown>).window = fakeWin;
  try {
    const bridge = new RealEABridge();

    // 1a. Full-tree discovery MUST find BOTH challenge AND child workAreaCtrl despite parent holding _challenge first
    const ch = await bridge.getCurrentChallenge();
    assert.ok(ch && ch.kind === 'streamlined', 'Must detect Streamlined challenge');
    assert.equal(ch.id, '8801');
    assert.equal(ch.targetScore, 500);
    assert.equal(ch.currentScore, 100);
    assert.equal(ch.maxSubmitBatch, 12, 'Must read getSelectionLimit from child workAreaCtrl VM');
    assert.equal(
      (ch.rawChallenge as any)?.workAreaCtrl,
      childWorkAreaCtrl,
      'Must preserve child workAreaCtrl instead of short-circuiting on parent controller'
    );

    // 1b. Detached Club.search clones MUST resolve to liveA/liveB, clear stale 8999, select both, and refresh views
    const detachedA = makeNormalized(8101, 84, { id: 8101, definitionId: 58101, rating: 84, __detached: true });
    const detachedB = makeNormalized(8102, 85, { id: 8102, definitionId: 58102, rating: 85, __detached: true });
    const selRes = await bridge.selectStreamlinedItems(ch, [detachedA, detachedB]);
    assert.equal(selRes.success, true, `Expected live selection success, got: ${selRes.message}`);
    assert.equal(selRes.selectedCount, 2);
    assert.deepEqual(selectedRefs, [liveA, liveB], 'Must clear stale item and select exact live EA entity references');
    assert.equal(rowViewA.selected, true, 'RowView visual selected state must be synced');
    assert.equal(rowViewB.selected, true);
    assert.ok(notifyCount >= 1, 'VM onSelectionChanged observable must be notified');
    assert.ok(workAreaUpdateCount >= 1, 'workAreaCtrl.updateView must be triggered');
    assert.ok(parentSubmitUpdateCount >= 1, 'Parent controller updateSubmitButton must be triggered');

    // 1c. Empty array clears EA native selection cleanly
    const clearRes = await bridge.selectStreamlinedItems(ch, []);
    assert.equal(clearRes.success, true);
    assert.equal(clearRes.selectedCount, 0);
    assert.deepEqual(selectedRefs, [], 'Clearing with [] must empty VM selectedItems');

    // 1d. Transfer List items MUST be strictly rejected
    const tlCard = makeNormalized(8103, 86, { id: 8103 }, { isTransferList: true, sourceTag: 'TL' });
    const tlReject = await bridge.selectStreamlinedItems(ch, [tlCard]);
    assert.equal(tlReject.success, false);
    assert.equal(tlReject.selectedCount, 0);
    assert.ok(tlReject.message.includes('Transfer List'));

    // --- Scenario 2: toggleItemSelection-only VM (no selectItem, no clearSelection) ---
    const tLive1 = { id: 8201, definitionId: 58201, rating: 84 };
    const tLive2 = { id: 8202, definitionId: 58202, rating: 85 };
    const tStale = { id: 8299, definitionId: 58299, rating: 82 };
    const toggleSelected = new Set<any>([tStale]);
    const toggleCalls: number[] = [];
    const toggleVm = {
      items: [tLive1, tLive2, tStale],
      getSelectionLimit: () => 15,
      getSelectedItems: () => Array.from(toggleSelected),
      toggleItemSelection: (ent: any) => {
        toggleCalls.push(ent.id);
        if (toggleSelected.has(ent)) toggleSelected.delete(ent);
        else toggleSelected.add(ent);
      },
    };
    parentSbcCtrl._workAreaController = {
      className: 'UTOneClickSBCWorkAreaViewController',
      isViewDisplayed: () => true,
      getViewModel: () => toggleVm,
    } as any;
    const chToggle = await bridge.getCurrentChallenge();
    assert.ok(chToggle && chToggle.kind === 'streamlined');
    const toggleRes = await bridge.selectStreamlinedItems(chToggle, [
      makeNormalized(8201, 84, { id: 8201 }),
      makeNormalized(8202, 85, { id: 8202 }),
    ]);
    assert.equal(toggleRes.success, true, `Toggle VM should succeed: ${toggleRes.message}`);
    assert.equal(toggleRes.selectedCount, 2);
    assert.deepEqual(
      Array.from(toggleSelected).map((x: any) => x.id).sort(),
      [8201, 8202],
      'Toggle VM must unselect stale 8299 and select 8201 & 8202 exactly once without double-toggling'
    );
    assert.deepEqual(toggleCalls, [8299, 8201, 8202]);

    // --- Scenario 3: Batch setSelectedItems-only VM ---
    let batchSelected: any[] = [];
    const batchVm = {
      items: [tLive1, tLive2],
      getSelectionLimit: () => 15,
      getSelectedItems: () => batchSelected,
      setSelectedItems: (arr: any[]) => {
        batchSelected = arr.slice();
      },
    };
    parentSbcCtrl._workAreaController = {
      className: 'UTOneClickSBCWorkAreaViewController',
      isViewDisplayed: () => true,
      getViewModel: () => batchVm,
    } as any;
    const chBatch = await bridge.getCurrentChallenge();
    assert.ok(chBatch && chBatch.kind === 'streamlined');
    const batchRes = await bridge.selectStreamlinedItems(chBatch, [
      makeNormalized(8201, 84, { id: 8201 }),
      makeNormalized(8202, 85, { id: 8202 }),
    ]);
    assert.equal(batchRes.success, true);
    assert.equal(batchRes.selectedCount, 2);
    assert.deepEqual(batchSelected, [tLive1, tLive2]);

    // --- Scenario 4: Pure DOM row click fallback when JS VM selection methods are absent ---
    const makeFakeRowEl = (id: number, initiallySelected: boolean) => {
      const classes = new Set<string>(initiallySelected ? ['listFUTItem', 'selected'] : ['listFUTItem']);
      const el: any = {
        isConnected: true,
        classList: {
          contains: (c: string) => classes.has(c),
        },
        getAttribute: (attr: string) => (attr === 'data-fc27e-item-id' ? String(id) : null),
        querySelector: () => null,
        closest: () => el,
        click: () => {
          if (classes.has('selected')) classes.delete('selected');
          else classes.add('selected');
        },
      };
      return el;
    };
    const domRowStale = makeFakeRowEl(8399, true);
    const domRow1 = makeFakeRowEl(8301, false);
    const domRow2 = makeFakeRowEl(8302, false);
    const fakeRootEl = {
      isConnected: true,
      querySelectorAll: () => [domRowStale, domRow1, domRow2],
    };
    parentSbcCtrl._workAreaController = {
      className: 'UTOneClickSBCWorkAreaViewController',
      isViewDisplayed: () => true,
      getView: () => ({ getRootElement: () => fakeRootEl }),
    } as any;
    const chDom = await bridge.getCurrentChallenge();
    assert.ok(chDom && chDom.kind === 'streamlined');
    const domRes = await bridge.selectStreamlinedItems(chDom, [
      makeNormalized(8301, 84, undefined),
      makeNormalized(8302, 85, undefined),
    ]);
    assert.equal(domRes.success, true, `DOM click fallback must succeed: ${domRes.message}`);
    assert.equal(domRes.selectedCount, 2);
    assert.equal(domRowStale.classList.contains('selected'), false, 'Stale DOM row must be deselected');
    assert.equal(domRow1.classList.contains('selected'), true, 'Target DOM row 8301 must be selected');
    assert.equal(domRow2.classList.contains('selected'), true, 'Target DOM row 8302 must be selected');
  } finally {
    if (origWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = origWindow;
  }
});

test('v2.2.0 Default SBC plan = min_streamlined_cost: strict Streamlined score minimization, plan ordering, full solver budget, and clean emoji-free verdicts', async () => {
  assert.equal(DEFAULT_SETTINGS.defaultSbcPlan, 'min_streamlined_cost');

  const bridge = new MockEABridge();
  const lockManager = new LockManager(false);
  const inv = await bridge.getAllInventory();
  const activeIds = await bridge.getActiveSquadPlayerIds();

  // 1. Tight tie-break check: 84+84 (230 pts, tradeable) MUST beat 85+83 (263 pts, storage/TL-dup) under min_streamlined_score!
  const base = inv.find((p) => p.rating === 84 && !p.isSpecial && p.loans < 0)!;
  const p85Sto = { ...base, id: 7001, rating: 85, isStorage: true, isDuplicate: true, isTradeable: false, hasTransferListDuplicate: true, marketPrice: 4200 };
  const p83Sto = { ...base, id: 7002, rating: 83, isStorage: true, isDuplicate: true, isTradeable: false, hasTransferListDuplicate: true, marketPrice: 900 };
  const p84TrdA = { ...base, id: 7003, rating: 84, isStorage: false, isDuplicate: false, isTradeable: true, hasTransferListDuplicate: false, marketPrice: 1700 };
  const p84TrdB = { ...base, id: 7004, rating: 84, isStorage: false, isDuplicate: false, isTradeable: true, hasTransferListDuplicate: false, marketPrice: 1700 };
  const cost85plus83 =
    computeEffectiveSolverCost(p85Sto, DEFAULT_SETTINGS, 'min_streamlined_score') +
    computeEffectiveSolverCost(p83Sto, DEFAULT_SETTINGS, 'min_streamlined_score');
  const cost84plus84 =
    computeEffectiveSolverCost(p84TrdA, DEFAULT_SETTINGS, 'min_streamlined_score') +
    computeEffectiveSolverCost(p84TrdB, DEFAULT_SETTINGS, 'min_streamlined_score');
  assert.ok(
    cost84plus84 < cost85plus83,
    `Strict min_streamlined_score must prefer 84+84 (230 pts, cost=${cost84plus84}) over 85+83 (263 pts, cost=${cost85plus83})`
  );

  // 2. Traditional multi-plan solver puts defaultSbcPlan (min_streamlined_cost) first and minimizes totalStreamlinedScore
  const tradChallenge = (await bridge.selectChallenge('trad-84-hybrid')) as TraditionalSBCChallenge;
  const tradPlans = await solveTraditionalSBCPlansAsync(
    tradChallenge,
    inv,
    lockManager,
    DEFAULT_SETTINGS,
    activeIds
  );
  assert.equal(tradPlans[0].id, 'min_streamlined_cost', 'Default plan must be ordered first');
  const tradMin = tradPlans.find((p) => p.id === 'min_streamlined_cost')!;
  const tradBal = tradPlans.find((p) => p.id === 'balanced')!;
  assert.equal(tradMin.result.success, true);
  assert.ok(
    tradMin.totalStreamlinedScore <= tradBal.totalStreamlinedScore,
    `min_streamlined_cost (${tradMin.totalStreamlinedScore}) should not exceed balanced (${tradBal.totalStreamlinedScore}) Streamlined score`
  );

  // 3. Streamlined multi-plan solver puts defaultSbcPlan first and minimizes overshoot
  const streamChallenge = (await bridge.selectChallenge('streamlined-potm')) as StreamlinedSBCChallenge;
  const streamPlans = await solveStreamlinedSBCPlansAsync(
    streamChallenge,
    inv,
    lockManager,
    DEFAULT_SETTINGS,
    activeIds
  );
  assert.equal(streamPlans[0].id, 'min_streamlined_cost');
  const sMin = streamPlans.find((p) => p.id === 'min_streamlined_cost')!;
  const sBal = streamPlans.find((p) => p.id === 'balanced')!;
  assert.equal(sMin.result.success, true);
  assert.ok(
    sMin.result.overshoot <= sBal.result.overshoot,
    `min_streamlined_cost overshoot (${sMin.result.overshoot}) should be <= balanced overshoot (${sBal.result.overshoot})`
  );

  // 4. Switching defaultSbcPlan promotes the chosen plan to slot 0
  const customPlans = await solveTraditionalSBCPlansAsync(
    tradChallenge,
    inv,
    lockManager,
    { ...DEFAULT_SETTINGS, defaultSbcPlan: 'transfer_first' },
    activeIds
  );
  assert.equal(customPlans[0].id, 'transfer_first');

  // 5. Verdict badgeText is clean and emoji-free for native EA UI blending
  const v = evaluateSBCChallengeValue(tradChallenge, { traditional: tradMin.result });
  assert.equal(/[\u{1F300}-\u{1FAFF}]/u.test(v.badgeText), false, `Expected emoji-free verdict badgeText, got: ${v.badgeText}`);
});

test('v2.2.4 All-Squads SBC protection: reads ALL saved squads (Starters/Bench/Reserves) on cold start, caches 0-network, captures XHR squad edits, honors item.isInSquad(), excludes SBC squads, and protects across Traditional/Streamlined/Templates/Swaps while allowing SBC Storage duplicates', async () => {
  const g = globalThis as any;
  const savedKeys = [
    'services',
    'repositories',
    'UTSquadService',
    'XMLHttpRequest',
    '__FC27E_CAPTURED_SQUADS__',
    '__FC27E_KNOWN_SQUAD_IDS__',
    '__FC27E_SQUADS_DIRTY_AT__',
    '__FC27E_HOOK_HANDLERS__',
  ];
  const backup = new Map<string, any>();
  for (const k of savedKeys) backup.set(k, g[k]);

  try {
    delete g.__FC27E_CAPTURED_SQUADS__;
    delete g.__FC27E_KNOWN_SQUAD_IDS__;
    delete g.__FC27E_SQUADS_DIRTY_AT__;

    let requestSquadsCalls = 0;
    const requestedSquadIds: number[] = [];

    const makeObs = (response: any) => ({
      observe: (_ctx: any, cb: (sender: any, resp: any) => void) => {
        setTimeout(() => cb({}, response), 0);
        return 'tok';
      },
      unobserve: () => {},
    });

    // Squad 101 (Active Main Squad): already in repositories.Squad under persona.id (not persona object!)
    // Uses slot.getItem() for starters, subs for bench, reserves for reserves, plus a Manager & Concept slot
    const mainSquadEntity = {
      id: 101,
      squadName: 'Main Champs',
      getFieldPlayers: () => [
        { getItem: () => ({ id: 50001, isPlayer: () => true }) },
        { getItem: () => ({ id: 50002, isPlayer: () => true }) },
        { getItem: () => ({ id: 50099, concept: true, isPlayer: () => true }) }, // concept -> ignore
        { getItem: () => ({ id: 50098, itemType: 'manager', isPlayer: () => false }) }, // manager -> ignore
      ],
      getSubs: () => [{ _item: { id: 50003 } }],
      getReserves: () => [{ itemData: { id: 50004 } }],
    };

    // Fake SBC squad inside repo -> MUST be ignored so SBC drafts never block Club cards
    const sbcDraftSquadEntity = {
      id: 999,
      isSBC: true,
      type: 'sbc',
      players: [{ item: { id: 50077 } }],
    };

    // Squad 202 (Secondary Evo/Objectives Squad): summary only in /squad/list until requestSquad(202) runs
    const squad202Full = {
      id: 202,
      squadName: 'Evo Cup',
      players: [
        { itemData: { id: 50005 } },
        { item: { id: 50006 } },
      ],
      subs: [{ itemData: { id: 50007 } }],
    };

    const personaObj = { id: 777001 };
    const squadsByPersonaId = new Map<number, any>([
      [
        777001,
        new Map<number, any>([
          [101, mainSquadEntity],
          [999, sbcDraftSquadEntity],
        ]),
      ],
    ]);

    g.repositories = {
      Squad: {
        squads: squadsByPersonaId,
      },
    };
    g.services = {
      User: { getUser: () => ({ getSelectedPersona: () => personaObj }) },
      Squad: {
        activeSquad: 101,
        requestSquads: () => {
          requestSquadsCalls += 1;
          return makeObs({
            success: true,
            response: {
              squad: [
                { id: 101, squadName: 'Main Champs' },
                { id: 202, squadName: 'Evo Cup' },
              ],
            },
          });
        },
        requestSquad: (sqId: number) => {
          requestedSquadIds.push(sqId);
          return makeObs({
            success: true,
            response: sqId === 202 ? squad202Full : {},
          });
        },
      },
    };

    // Mock minimal XHR class so installEAPrototypeHooks hooks it
    class MockXHR {
      public status = 200;
      public responseType = '';
      public responseText = '';
      private listeners = new Map<string, Array<() => void>>();
      public open(_m: string, _u: string) {}
      public addEventListener(ev: string, fn: () => void) {
        const arr = this.listeners.get(ev) ?? [];
        arr.push(fn);
        this.listeners.set(ev, arr);
      }
      public send(_body?: any) {}
      public triggerLoad(respText: string) {
        this.responseText = respText;
        for (const fn of this.listeners.get('load') ?? []) fn();
      }
    }
    g.XMLHttpRequest = MockXHR;

    installEAPrototypeHooks({ current: {} as any });

    const bridge = new RealEABridge();

    // 1. Cold start: reads Squad 101 (starters/bench/reserves via persona.id map) + fetches unloaded Squad 202
    const ids1 = await bridge.getActiveSquadPlayerIds();
    assert.equal(requestSquadsCalls, 1, 'Must call requestSquads once on cold start');
    assert.deepEqual(requestedSquadIds, [202], 'Must fetch ONLY unloaded secondary squad 202');
    for (const expectedId of [50001, 50002, 50003, 50004, 50005, 50006, 50007]) {
      assert.equal(ids1.has(expectedId), true, `Expected squad player ${expectedId} to be protected`);
    }
    assert.equal(ids1.has(50099), false, 'Concept slot must NOT be added to protected squad IDs');
    assert.equal(ids1.has(50098), false, 'Manager slot must NOT be added to protected squad IDs');
    assert.equal(ids1.has(50077), false, 'SBC draft squad must NOT be treated as a Club squad');

    // 2. Warm second call: 0 additional network requests!
    const ids2 = await bridge.getActiveSquadPlayerIds();
    assert.equal(requestSquadsCalls, 1, 'Warm cache must NOT call requestSquads again');
    assert.deepEqual(requestedSquadIds, [202], 'Warm cache must NOT call requestSquad again');
    assert.equal(ids2.size, ids1.size);

    // 3. Passive XHR observer captures PUT /ut/game/fc27/squad/202 (adds 50008, removes 50006) & ignores /sbs/challenge/1/squad
    const xhrPut = new MockXHR();
    xhrPut.open('PUT', 'https://utas.mob.v4.fut.ea.com/ut/game/fc27/squad/202');
    xhrPut.send(JSON.stringify({ id: 202, players: [{ itemData: { id: 50005 } }, { itemData: { id: 50008 } }] }));
    xhrPut.triggerLoad(JSON.stringify({ id: 202, players: [{ itemData: { id: 50005 } }, { itemData: { id: 50008 } }] }));

    const xhrSbc = new MockXHR();
    xhrSbc.open('PUT', 'https://utas.mob.v4.fut.ea.com/ut/game/fc27/sbs/challenge/99/squad');
    xhrSbc.send(JSON.stringify({ players: [{ itemData: { id: 50088 } }] }));
    xhrSbc.triggerLoad('{}');

    const idsAfterEdit = await bridge.getActiveSquadPlayerIds();
    assert.equal(idsAfterEdit.has(50008), true, 'Newly added squad player 50008 must be protected after PUT /squad/202');
    assert.equal(idsAfterEdit.has(50006), false, 'Removed player 50006 from edited Squad 202 must no longer be blocked');
    assert.equal(idsAfterEdit.has(50088), false, 'SBC squad PUT must NEVER pollute protected Club squad IDs');

    // 4. normalizeEAItem reads item-level isInSquad() on Club cards ONLY (never blocks SBC Storage duplicates)
    const clubInSquadItem = normalizeEAItem({
      id: 60001,
      definitionId: 9001,
      rating: 84,
      preferredPosition: 'CM',
      isInSquad: () => true,
      untradeable: true,
    });
    const storageDupItem = normalizeEAItem(
      {
        id: 60002,
        definitionId: 9001,
        rating: 84,
        preferredPosition: 'CM',
        isInSquad: () => true,
        untradeable: true,
      },
      { isStorage: true }
    );
    assert.equal(clubInSquadItem.inSquad, true, 'Club item with isInSquad()===true must carry inSquad=true');
    assert.equal(storageDupItem.inSquad, undefined, 'SBC Storage duplicate must NEVER be marked inSquad');

    const lockManager = new LockManager();
    assert.ok(
      getProtectionReason(clubInSquadItem, DEFAULT_SETTINGS.protection, lockManager, new Set()),
      'Club card with inSquad=true must be protected even if activeSquadIds is empty'
    );
    assert.equal(
      getProtectionReason(storageDupItem, DEFAULT_SETTINGS.protection, lockManager, new Set([60001, 60002])),
      null,
      'SBC Storage duplicate must remain usable in SBC even if Club original is in a Squad'
    );

    // 5. End-to-end solvers (Traditional, Streamlined, Template, Single-Slot Swap) strictly avoid ALL squad players
    const mockBridge = new MockEABridge();
    const inv = await mockBridge.getAllInventory();
    const clubCards = inv.filter(
      (p) => !p.isStorage && !p.isUnassigned && !p.isTransferList && p.rating >= 82 && p.rating <= 85
    );
    assert.ok(clubCards.length >= 16, 'Need enough Club 82-85 cards for solver verification');

    // Put 4 cheapest eligible Club cards into activeIds (simulating Squad 1 + Squad 2) + mark 1 with inSquad=true
    const squadBlockedIds = new Set<number>(clubCards.slice(0, 4).map((c) => c.id));
    const itemFlagCard = clubCards[4];
    itemFlagCard.inSquad = true;
    const allForbidden = new Set<number>([...squadBlockedIds, itemFlagCard.id]);

    const tradCh = (await mockBridge.selectChallenge('trad-84-hybrid')) as TraditionalSBCChallenge;
    const tradRes = solveTraditionalSBC(tradCh, inv, lockManager, DEFAULT_SETTINGS, squadBlockedIds);
    assert.equal(tradRes.success, true);
    for (const p of tradRes.squad) {
      assert.ok(p && !allForbidden.has(p.id), `Traditional SBC must NOT use Squad player ${p?.id}`);
    }

    // Single-slot replacement must also exclude all squad players
    const repls = findTraditionalSlotReplacements(
      tradCh,
      tradRes.squad,
      0,
      inv,
      lockManager,
      DEFAULT_SETTINGS,
      squadBlockedIds,
      { limit: 200 }
    );
    assert.equal(
      repls.some((r) => allForbidden.has(r.player.id)),
      false,
      'Single-slot replacement must NEVER offer a Squad player'
    );

    // Streamlined solver must also exclude all squad players
    const streamCh = (await mockBridge.selectChallenge('streamlined-potm')) as StreamlinedSBCChallenge;
    const streamRes = solveStreamlinedSBC(streamCh, inv, lockManager, DEFAULT_SETTINGS, squadBlockedIds);
    assert.equal(streamRes.success, true);
    assert.equal(
      streamRes.selectedItems.some((p) => allForbidden.has(p.id)),
      false,
      'Streamlined SBC must NEVER pick a Squad player'
    );

    // Template execution must also exclude all squad players
    const tplRes = applyTemplate(
      PRESET_TEMPLATES[0],
      tradCh,
      inv,
      lockManager,
      DEFAULT_SETTINGS,
      squadBlockedIds
    );
    const tplPicked =
      'squad' in tplRes
        ? tplRes.squad.filter((p): p is NonNullable<typeof p> => Boolean(p))
        : tplRes.selectedItems;
    assert.equal(
      tplPicked.some((p) => allForbidden.has(p.id)),
      false,
      'Template execution must NEVER pick a Squad player'
    );
  } finally {
    for (const k of savedKeys) {
      const val = backup.get(k);
      if (val === undefined) delete g[k];
      else g[k] = val;
    }
  }
});























