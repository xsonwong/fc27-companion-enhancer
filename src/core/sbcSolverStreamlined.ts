import type {
  NormalizedPlayerItem,
  PluginSettings,
  SBCPlanId,
  SolverProgress,
  StreamlinedReplacementCandidate,
  StreamlinedSBCChallenge,
  StreamlinedSBCPlan,
  StreamlinedSolveResult,
} from '../types';
import { calcStreamlinedItemScore } from './eaMath';
import { getProtectionReason, type LockManager } from './protection';
import { computeEffectiveSolverCost, getRawCoinPrice } from './sbcSolverTraditional';

export type StreamlinedSolveMode = 'complete' | 'duplicates_only';
export type StreamlinedObjective = 'min_cost' | 'min_overshoot' | 'transfer_first';

function isEligibleForStreamlined(
  item: NormalizedPlayerItem,
  challenge: StreamlinedSBCChallenge
): boolean {
  if (challenge.minRating !== undefined && item.rating < challenge.minRating) return false;
  if (challenge.maxRating !== undefined && item.rating > challenge.maxRating) return false;
  if (
    challenge.allowedQualities &&
    challenge.allowedQualities.length > 0 &&
    !challenge.allowedQualities.includes(item.quality)
  ) {
    return false;
  }
  if (
    challenge.leagueIds &&
    challenge.leagueIds.length > 0 &&
    !challenge.leagueIds.includes(item.leagueId)
  ) {
    return false;
  }
  if (
    challenge.nationIds &&
    challenge.nationIds.length > 0 &&
    !challenge.nationIds.includes(item.nationId)
  ) {
    return false;
  }
  return true;
}

/**
 * FC 27 Streamlined Score-Target SBC Solver.
 * Supports:
 * - Multiple copies of the same definitionId (different item.id).
 * - Partial progress submission ('duplicates_only').
 * - Optimal minimum-cost, minimum-overshoot cover via bucketed 0-1 DP ('complete').
 */
export function solveStreamlinedSBC(
  challenge: StreamlinedSBCChallenge,
  candidatePool: NormalizedPlayerItem[],
  lockManager: LockManager,
  settings: PluginSettings,
  activeSquadIds: Set<number>,
  mode: StreamlinedSolveMode = 'complete',
  objective: StreamlinedObjective = 'min_cost'
): StreamlinedSolveResult {
  const start = Date.now();
  const warnings: string[] = [];
  const remainingScore = Math.max(0, challenge.targetScore - challenge.currentScore);
  const maxBatch = Math.max(1, challenge.maxSubmitBatch || 15);

  if (remainingScore <= 0) {
    return {
      success: true,
      partial: false,
      selectedItems: [],
      addedScore: 0,
      newTotalScore: challenge.currentScore,
      targetScore: challenge.targetScore,
      totalCoinValue: 0,
      totalEffectiveCost: 0,
      overshoot: 0,
      warnings: ['此 Streamlined SBC 已經達標！'],
      elapsedMs: Date.now() - start,
    };
  }

  // Note: Do NOT deduplicate by baseId/definitionId — FC 27 allows duplicates in Streamlined SBCs.
  const seenItemIds = new Set<number>();
  const scoredPool: {
    item: NormalizedPlayerItem;
    score: number;
    effCost: number;
    coinPrice: number;
    ratio: number;
  }[] = [];

  for (const item of candidatePool) {
    if (item.isTransferList) continue;
    if (seenItemIds.has(item.id)) continue;
    seenItemIds.add(item.id);
    if (!isEligibleForStreamlined(item, challenge)) continue;
    if (getProtectionReason(item, settings.protection, lockManager, activeSquadIds)) {
      continue;
    }
    if (mode === 'duplicates_only') {
      const isDupCandidate = !item.isTradeable && (item.isDuplicate || item.isStorage);
      if (!isDupCandidate) continue;
    }

    const score = calcStreamlinedItemScore(item);
    const coinPrice = getRawCoinPrice(item);
    const effCost =
      objective === 'transfer_first'
        ? computeEffectiveSolverCost(item, settings, 'transfer_first')
        : objective === 'min_overshoot'
        ? computeEffectiveSolverCost(item, settings, 'min_streamlined_score')
        : computeEffectiveSolverCost(item, settings);
    scoredPool.push({
      item,
      score,
      effCost,
      coinPrice,
      ratio: effCost / Math.max(1, score),
    });
  }

  if (scoredPool.length === 0) {
    warnings.push(
      mode === 'duplicates_only'
        ? '暫無符合條件嘅不可交易重複卡／SBC 倉庫卡'
        : '暫無符合條件嘅非保護球員'
    );
    return {
      success: false,
      partial: false,
      selectedItems: [],
      addedScore: 0,
      newTotalScore: challenge.currentScore,
      targetScore: challenge.targetScore,
      totalCoinValue: 0,
      totalEffectiveCost: 0,
      overshoot: 0,
      warnings,
      elapsedMs: Date.now() - start,
    };
  }

  let chosen: typeof scoredPool = [];

  if (mode === 'duplicates_only') {
    scoredPool.sort((a, b) => a.ratio - b.ratio || a.score - b.score);
    let acc = 0;
    for (const entry of scoredPool) {
      if (chosen.length >= maxBatch) break;
      if (acc >= remainingScore) break;
      chosen.push(entry);
      acc += entry.score;
    }
  } else {
    // Discretized minimum-cost cover 0-1 DP when target is manageable
    const bucketSize = Math.max(1, Math.ceil(remainingScore / 350));
    const targetBuckets = Math.ceil(remainingScore / bucketSize);
    const maxScoreLimit = targetBuckets + Math.max(20, Math.ceil(targetBuckets * 0.2));

    if (targetBuckets <= 400 && scoredPool.length <= 220) {
      // dp[b] = min cost to achieve bucket b
      const INF = 1e15;
      const dp = new Array<number>(maxScoreLimit + 1).fill(INF);
      const countUsed = new Array<number>(maxScoreLimit + 1).fill(0);
      const parent: ({ prev: number; itemIdx: number } | null)[] = new Array(
        maxScoreLimit + 1
      ).fill(null);
      dp[0] = 0;

      // Sort by ratio so ties naturally prefer efficient fodder
      scoredPool.sort((a, b) => a.ratio - b.ratio);

      for (let i = 0; i < scoredPool.length; i++) {
        const entry = scoredPool[i];
        const w = Math.max(1, Math.round(entry.score / bucketSize));
        // Weight slightly favors smaller overshoot when effCost ties
        const c = entry.effCost + entry.score * 0.02;

        for (let b = maxScoreLimit; b >= 0; b--) {
          if (dp[b] >= INF) continue;
          if (countUsed[b] >= maxBatch) continue;
          const nb = Math.min(maxScoreLimit, b + w);
          const nc = dp[b] + c;
          if (nc < dp[nb]) {
            dp[nb] = nc;
            countUsed[nb] = countUsed[b] + 1;
            parent[nb] = { prev: b, itemIdx: i };
          }
        }
      }

      // Pick best bucket >= targetBuckets
      let bestBucket = -1;
      let bestObj = INF;
      const overshootWeight = objective === 'min_overshoot' ? 400.0 : 0.8;
      for (let b = targetBuckets; b <= maxScoreLimit; b++) {
        if (dp[b] < INF) {
          const overshootPenalty = (b - targetBuckets) * bucketSize * overshootWeight;
          const obj = dp[b] + overshootPenalty;
          if (obj < bestObj) {
            bestObj = obj;
            bestBucket = b;
          }
        }
      }

      if (bestBucket !== -1) {
        const pickedIndices = new Set<number>();
        let cur = bestBucket;
        let safety = 0;
        while (cur > 0 && parent[cur] && safety++ < maxBatch + 5) {
          const step = parent[cur]!;
          if (!pickedIndices.has(step.itemIdx)) {
            pickedIndices.add(step.itemIdx);
            chosen.push(scoredPool[step.itemIdx]);
          }
          cur = step.prev;
        }
      }
    }

    // Fallback or partial greedy fill (also covers huge targets or insufficient club score)
    if (chosen.length === 0) {
      scoredPool.sort((a, b) => a.ratio - b.ratio || b.score - a.score);
      let acc = 0;
      for (const entry of scoredPool) {
        if (chosen.length >= maxBatch) break;
        if (acc >= remainingScore) break;
        chosen.push(entry);
        acc += entry.score;
      }
    }

    // Verify if DP underestimated bucket due to rounding; top up greedily if slightly short
    let actualSum = chosen.reduce((s, e) => s + e.score, 0);
    if (actualSum < remainingScore && chosen.length < maxBatch) {
      const pickedIds = new Set(chosen.map((e) => e.item.id));
      const extras = scoredPool
        .filter((e) => !pickedIds.has(e.item.id))
        .sort((a, b) => a.ratio - b.ratio);
      for (const extra of extras) {
        if (actualSum >= remainingScore || chosen.length >= maxBatch) break;
        chosen.push(extra);
        actualSum += extra.score;
      }
    }

    // Prune redundant lowest-score/highest-cost cards if we still stay >= remainingScore
    chosen.sort((a, b) => b.effCost - a.effCost || a.score - b.score);
    actualSum = chosen.reduce((s, e) => s + e.score, 0);
    const trimmed: typeof scoredPool = [];
    for (const entry of chosen) {
      if (actualSum - entry.score >= remainingScore) {
        actualSum -= entry.score;
      } else {
        trimmed.push(entry);
      }
    }
    chosen = trimmed;
  }

  const selectedItems = chosen.map((c) => c.item);
  const addedScore = chosen.reduce((s, c) => s + c.score, 0);
  const newTotalScore = challenge.currentScore + addedScore;
  const totalCoinValue = chosen.reduce((s, c) => s + c.coinPrice, 0);
  const totalEffectiveCost = chosen.reduce((s, c) => s + c.effCost, 0);
  const hitTarget = newTotalScore >= challenge.targetScore;
  const overshoot = hitTarget ? newTotalScore - challenge.targetScore : 0;

  if (!hitTarget) {
    warnings.push(
      mode === 'duplicates_only'
        ? `重複卡可先行部分提交 +${addedScore} 分（進度 ${newTotalScore}/${challenge.targetScore}）`
        : `目前可用球員最高可補 +${addedScore} 分，距離目標仲差 ${challenge.targetScore - newTotalScore} 分（支援部分提交）`
    );
  }

  return {
    success: hitTarget,
    partial: !hitTarget && selectedItems.length > 0,
    selectedItems,
    addedScore,
    newTotalScore,
    targetScore: challenge.targetScore,
    totalCoinValue,
    totalEffectiveCost,
    overshoot,
    warnings,
    elapsedMs: Date.now() - start,
  };
}

const yieldTick = () => new Promise<void>((r) => setTimeout(r, 0));

/**
 * Generates 6 distinct FC 27 Streamlined SBC candidate plans:
 * 1. 綜合最優方案 (Balanced)
 * 2. 全 SBC 倉庫方案 (SBC Storage Only)
 * 3. 無 SBC 倉庫方案 (No SBC Storage)
 * 4. 全不可交易方案 (Untradeable Only)
 * 5. 全可交易方案 (Tradeable Only)
 * 6. 最平 Streamlined 成本方案 (Lowest coin cost + minimum score overshoot)
 */
export async function solveStreamlinedSBCPlansAsync(
  challenge: StreamlinedSBCChallenge,
  candidatePool: NormalizedPlayerItem[],
  lockManager: LockManager,
  settings: PluginSettings,
  activeSquadIds: Set<number>,
  onProgress?: (progress: SolverProgress) => void
): Promise<StreamlinedSBCPlan[]> {
  const start = Date.now();
  const defaultPlanId: SBCPlanId = settings.defaultSbcPlan ?? 'min_streamlined_cost';
  const rawSpecs: {
    id: SBCPlanId;
    name: string;
    badge: string;
    description: string;
    filter: (p: NormalizedPlayerItem) => boolean;
    overrideSettings: (b: PluginSettings) => PluginSettings;
    objective: StreamlinedObjective;
  }[] = [
    {
      id: 'min_streamlined_cost',
      name: '最平 Streamlined 成本',
      badge: 'MIN',
      description: '嚴格壓低分數溢出與實際 Streamlined 分值消耗，盡量唔浪費每一分',
      filter: () => true,
      overrideSettings: (b) => ({ ...b, protection: { ...b.protection } }),
      objective: 'min_overshoot',
    },
    {
      id: 'balanced',
      name: '綜合最優',
      badge: 'BAL',
      description: '優先消耗「轉會名單有同卡」嘅球會卡、重複卡與 SBC 倉庫（不動轉會名單），最低綜合成本達標',
      filter: () => true,
      overrideSettings: (b) => ({ ...b, protection: { ...b.protection } }),
      objective: 'min_cost',
    },
    {
      id: 'transfer_first',
      name: '優先清轉會',
      badge: 'TL',
      description: '最高優先級消耗球會內「轉會名單有同卡」嘅球員，提交後再將轉會同卡送返球會騰出名單位',
      filter: () => true,
      overrideSettings: (b) => ({
        ...b,
        preferTransferList: true,
        protection: { ...b.protection, untradeableOnly: false },
      }),
      objective: 'transfer_first',
    },
    {
      id: 'storage_only',
      name: '全 SBC 倉庫',
      badge: 'STO',
      description: '只用 SBC Storage 倉庫卡（達標或先行部分進度）',
      filter: (p) => p.isStorage,
      overrideSettings: (b) => ({ ...b, protection: { ...b.protection } }),
      objective: 'min_cost',
    },
    {
      id: 'no_storage',
      name: '無 SBC 倉庫',
      badge: 'CLUB',
      description: '完全唔動 SBC 倉庫，只用球會／未分配卡',
      filter: (p) => !p.isStorage,
      overrideSettings: (b) => ({ ...b, protection: { ...b.protection } }),
      objective: 'min_cost',
    },
    {
      id: 'untradeable_only',
      name: '全不可交易',
      badge: 'UT',
      description: '只用 Untradeable 不可交易卡，零可交易金幣消耗',
      filter: (p) => !p.isTradeable,
      overrideSettings: (b) => ({
        ...b,
        protection: { ...b.protection, untradeableOnly: true },
      }),
      objective: 'min_cost',
    },
    {
      id: 'tradeable_only',
      name: '全可交易',
      badge: 'TRD',
      description: '只用球會內 Tradeable 可交易卡（優先釋放轉會名單同卡），保留所有不可交易卡',
      filter: (p) => p.isTradeable,
      overrideSettings: (b) => ({
        ...b,
        protection: { ...b.protection, untradeableOnly: false },
      }),
      objective: 'min_cost',
    },
  ];

  const defaultSpec = rawSpecs.find((s) => s.id === defaultPlanId);
  const specs = defaultSpec
    ? [defaultSpec, ...rawSpecs.filter((s) => s.id !== defaultPlanId)]
    : rawSpecs;

  const plans: StreamlinedSBCPlan[] = [];
  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    onProgress?.({
      phase: 'searching',
      restart: i + 1,
      totalRestarts: specs.length,
      percent: Math.round(15 + (i / specs.length) * 80),
      elapsedMs: Date.now() - start,
      message: `正在計算 Streamlined 方案 (${i + 1}/${specs.length})：${spec.name}...`,
    });
    await yieldTick();

    const filteredPool = candidatePool.filter(spec.filter);
    const result = solveStreamlinedSBC(
      challenge,
      filteredPool,
      lockManager,
      spec.overrideSettings(settings),
      activeSquadIds,
      'complete',
      spec.objective
    );
    plans.push({
      id: spec.id,
      name: spec.name,
      badge: spec.badge,
      description: spec.description,
      result,
    });
  }

  const minPlan = plans.find((p) => p.id === 'min_streamlined_cost');
  if (minPlan) {
    for (const other of plans) {
      if (other === minPlan || !other.result.success) continue;
      const otherBetter =
        !minPlan.result.success ||
        other.result.overshoot < minPlan.result.overshoot ||
        (other.result.overshoot === minPlan.result.overshoot &&
          other.result.totalCoinValue < minPlan.result.totalCoinValue);
      if (otherBetter) {
        minPlan.result = buildStreamlinedResultFromItems(
          challenge,
          other.result.selectedItems,
          settings,
          'min_streamlined_cost',
          minPlan.result.elapsedMs
        );
      }
    }
  }

  const validCount = plans.filter((p) => p.result.success).length;
  onProgress?.({
    phase: 'done',
    percent: 100,
    bestValid: validCount > 0,
    elapsedMs: Date.now() - start,
    message: `Streamlined 多方案完成：${validCount}/${plans.length} 個方案達標`,
  });

  return plans;
}

function getStreamlinedPlanPolicy(
  planId: SBCPlanId,
  baseSettings: PluginSettings
): {
  filter: (p: NormalizedPlayerItem) => boolean;
  effectiveSettings: PluginSettings;
  objective: StreamlinedObjective;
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
        objective: 'transfer_first',
      };
    case 'storage_only':
      return { filter: (p) => p.isStorage, effectiveSettings: baseSettings, objective: 'min_cost' };
    case 'no_storage':
      return { filter: (p) => !p.isStorage, effectiveSettings: baseSettings, objective: 'min_cost' };
    case 'untradeable_only':
      return {
        filter: (p) => !p.isTradeable,
        effectiveSettings: {
          ...baseSettings,
          protection: { ...baseSettings.protection, untradeableOnly: true },
        },
        objective: 'min_cost',
      };
    case 'tradeable_only':
      return {
        filter: (p) => p.isTradeable,
        effectiveSettings: {
          ...baseSettings,
          protection: { ...baseSettings.protection, untradeableOnly: false },
        },
        objective: 'min_cost',
      };
    case 'min_streamlined_cost':
      return { filter: () => true, effectiveSettings: baseSettings, objective: 'min_overshoot' };
    default:
      return { filter: () => true, effectiveSettings: baseSettings, objective: 'min_cost' };
  }
}

export function buildStreamlinedResultFromItems(
  challenge: StreamlinedSBCChallenge,
  selectedItems: NormalizedPlayerItem[],
  settings: PluginSettings,
  planId: SBCPlanId = 'balanced',
  elapsedMs = 0
): StreamlinedSolveResult {
  const { effectiveSettings, objective } = getStreamlinedPlanPolicy(planId, settings);
  const addedScore = selectedItems.reduce((s, p) => s + calcStreamlinedItemScore(p), 0);
  const newTotalScore = challenge.currentScore + addedScore;
  const hitTarget = newTotalScore >= challenge.targetScore;
  const overshoot = hitTarget ? newTotalScore - challenge.targetScore : 0;
  const totalCoinValue = selectedItems.reduce((s, p) => s + getRawCoinPrice(p), 0);
  const totalEffectiveCost = selectedItems.reduce((s, p) => {
    const score = calcStreamlinedItemScore(p);
    const coinPrice = getRawCoinPrice(p);
    return (
      s +
      (objective === 'min_overshoot'
        ? Math.max(1, Math.round(coinPrice * 0.9 + score * 2))
        : computeEffectiveSolverCost(p, effectiveSettings))
    );
  }, 0);

  return {
    success: hitTarget,
    partial: !hitTarget && selectedItems.length > 0,
    selectedItems: selectedItems.slice(),
    addedScore,
    newTotalScore,
    targetScore: challenge.targetScore,
    totalCoinValue,
    totalEffectiveCost,
    overshoot,
    warnings: hitTarget
      ? []
      : [`距離目標仲差 ${challenge.targetScore - newTotalScore} 分（支援部分提交）`],
    elapsedMs,
  };
}

export function findStreamlinedItemReplacements(
  challenge: StreamlinedSBCChallenge,
  selectedItems: NormalizedPlayerItem[],
  itemIndex: number,
  candidatePool: NormalizedPlayerItem[],
  lockManager: LockManager,
  settings: PluginSettings,
  activeSquadIds: Set<number>,
  options: {
    planId?: SBCPlanId;
    excludedIds?: Set<number>;
    limit?: number;
  } = {}
): StreamlinedReplacementCandidate[] {
  const planId = options.planId ?? 'balanced';
  const excludedIds = options.excludedIds ?? new Set<number>();
  const limit = Math.max(1, options.limit ?? 12);

  if (itemIndex < 0 || itemIndex >= selectedItems.length) return [];

  const { filter, effectiveSettings, objective } = getStreamlinedPlanPolicy(planId, settings);
  const currentItem = selectedItems[itemIndex];
  const baseAddedWithoutTarget = selectedItems.reduce(
    (s, p, idx) => (idx === itemIndex ? s : s + calcStreamlinedItemScore(p)),
    0
  );
  const currentTotal =
    challenge.currentScore + baseAddedWithoutTarget + calcStreamlinedItemScore(currentItem);
  const currentlyMeetsTarget = currentTotal >= challenge.targetScore;

  const usedItemIds = new Set(selectedItems.map((p) => p.id));
  const seenCandidateIds = new Set<number>();
  const ranked: { candidate: StreamlinedReplacementCandidate; skipped: boolean }[] = [];

  for (const cand of candidatePool) {
    if (cand.isTransferList) continue;
    if (seenCandidateIds.has(cand.id)) continue;
    seenCandidateIds.add(cand.id);
    if (usedItemIds.has(cand.id)) continue;
    if (!filter(cand)) continue;
    if (!isEligibleForStreamlined(cand, challenge)) continue;
    if (getProtectionReason(cand, effectiveSettings.protection, lockManager, activeSquadIds)) {
      continue;
    }

    const candScore = calcStreamlinedItemScore(cand);
    const addedScore = baseAddedWithoutTarget + candScore;
    const newTotalScore = challenge.currentScore + addedScore;
    const meetsTarget = newTotalScore >= challenge.targetScore;
    if (currentlyMeetsTarget && !meetsTarget) continue;

    const overshoot = meetsTarget ? newTotalScore - challenge.targetScore : 0;
    const coinValue = getRawCoinPrice(cand);
    const effectiveCost =
      objective === 'min_overshoot'
        ? Math.max(1, Math.round(coinValue * 0.9 + candScore * 2))
        : computeEffectiveSolverCost(cand, effectiveSettings);

    ranked.push({
      skipped: excludedIds.has(cand.id),
      candidate: {
        player: cand,
        addedScore,
        newTotalScore,
        overshoot,
        coinValue,
        effectiveCost,
        meetsTarget,
      },
    });
  }

  ranked.sort((a, b) => {
    if (a.skipped !== b.skipped) return a.skipped ? 1 : -1;
    if (a.candidate.meetsTarget !== b.candidate.meetsTarget) {
      return a.candidate.meetsTarget ? -1 : 1;
    }
    if (objective === 'min_overshoot' && a.candidate.overshoot !== b.candidate.overshoot) {
      return a.candidate.overshoot - b.candidate.overshoot;
    }
    if (a.candidate.effectiveCost !== b.candidate.effectiveCost) {
      return a.candidate.effectiveCost - b.candidate.effectiveCost;
    }
    return a.candidate.overshoot - b.candidate.overshoot;
  });

  return ranked.slice(0, limit).map((r) => r.candidate);
}


