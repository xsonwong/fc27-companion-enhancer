import type {
  CompanionBridge,
  NormalizedPlayerItem,
  QueueProgress,
  UnassignedActionItem,
  UnassignedPlan,
} from '../types';
import type { ActionQueue, QueuedTask } from '../utils/env';
import type { LockManager } from './protection';

export type UnassignedPlanMode = 'duplicates_to_storage' | 'smart_organize';

/**
 * Computes a safe action plan for Unassigned items.
 * Never quick-sells cards automatically — only routes to Club, SBC Storage, or Transfer List.
 */
export function planUnassignedActions(
  unassignedItems: NormalizedPlayerItem[],
  currentStorageCount: number,
  maxStorageCapacity: number,
  lockManager: LockManager,
  mode: UnassignedPlanMode = 'smart_organize'
): UnassignedPlan {
  let remaining = Math.max(0, maxStorageCapacity - currentStorageCount);
  const items: UnassignedActionItem[] = [];
  let toStorageCount = 0;
  let toClubCount = 0;
  let toTransferCount = 0;
  let skippedCount = 0;

  for (const item of unassignedItems) {
    if (lockManager.isLocked(item) && mode === 'duplicates_to_storage') {
      items.push({ item, action: 'skip', reason: '已鎖定保護' });
      skippedCount += 1;
      continue;
    }

    if (item.isDuplicate) {
      if (!item.isTradeable) {
        if (remaining > 0) {
          items.push({ item, action: 'storage', reason: '不可交易重複卡 → 送入 SBC 倉庫' });
          remaining -= 1;
          toStorageCount += 1;
        } else {
          items.push({ item, action: 'skip', reason: 'SBC 倉庫已滿' });
          skippedCount += 1;
        }
      } else if (mode === 'smart_organize') {
        items.push({ item, action: 'transfer', reason: '可交易重複卡 → 轉會名單' });
        toTransferCount += 1;
      } else if (remaining > 0) {
        items.push({ item, action: 'storage', reason: '重複卡 → 送入 SBC 倉庫' });
        remaining -= 1;
        toStorageCount += 1;
      } else {
        items.push({ item, action: 'skip', reason: 'SBC 倉庫已滿' });
        skippedCount += 1;
      }
      continue;
    }

    if (mode === 'duplicates_to_storage') {
      items.push({ item, action: 'skip', reason: '非重複卡，保持不動' });
      skippedCount += 1;
    } else {
      items.push({ item, action: 'club', reason: '新卡 → 收入球會' });
      toClubCount += 1;
    }
  }

  return {
    items,
    toStorageCount,
    toClubCount,
    toTransferCount,
    skippedCount,
    storageSlotsRemaining: remaining,
  };
}

export interface BatchMovedEvent {
  destination: 'club' | 'storage' | 'transfer';
  movedIds: number[];
}

const BATCH_MOVE_CHUNK_SIZE = 15;

export async function executeUnassignedPlan(
  plan: UnassignedPlan,
  bridge: CompanionBridge,
  queue: ActionQueue,
  onProgress?: (progress: QueueProgress) => void,
  onBatchMoved?: (event: BatchMovedEvent) => Promise<void> | void
): Promise<{
  movedToStorage: number;
  movedToClub: number;
  movedToTransfer: number;
  movedIds: number[];
  failed: number;
  aborted: boolean;
  lastError?: string;
}> {
  const actionable = plan.items.filter((entry) => entry.action !== 'skip');
  let movedToStorage = 0;
  let movedToClub = 0;
  let movedToTransfer = 0;
  const movedIds: number[] = [];
  let failed = 0;
  let lastError: string | undefined;

  const destLabel = (dest: 'club' | 'storage' | 'transfer') =>
    dest === 'storage' ? 'SBC 倉庫' : dest === 'club' ? '球會' : '轉會名單';

  const recordMoved = (dest: 'club' | 'storage' | 'transfer', ids: number[]) => {
    for (const id of ids) movedIds.push(id);
    if (dest === 'storage') movedToStorage += ids.length;
    else if (dest === 'club') movedToClub += ids.length;
    else movedToTransfer += ids.length;
  };

  const tasks: QueuedTask<boolean>[] = [];

  if (typeof bridge.moveItemsBatch === 'function') {
    const order: Array<'storage' | 'club' | 'transfer'> = ['storage', 'club', 'transfer'];
    for (const dest of order) {
      const group = actionable.filter((e) => e.action === dest).map((e) => e.item);
      for (let i = 0; i < group.length; i += BATCH_MOVE_CHUNK_SIZE) {
        const chunk = group.slice(i, i + BATCH_MOVE_CHUNK_SIZE);
        const label =
          chunk.length === 1
            ? `${chunk[0].name} (${chunk[0].rating}) → ${destLabel(dest)}`
            : `${chunk.length} 張卡 → ${destLabel(dest)}`;
        tasks.push({
          label,
          run: async () => {
            const res = await bridge.moveItemsBatch!(chunk, dest);
            const okIds = res.movedIds ?? [];
            if (okIds.length > 0) {
              recordMoved(dest, okIds);
              await onBatchMoved?.({ destination: dest, movedIds: okIds });
            }
            const missed = Math.max(0, chunk.length - okIds.length);
            if (missed > 0) {
              failed += missed;
              if (res.message) lastError = res.message;
            }
            return okIds.length > 0;
          },
        });
      }
    }
  } else {
    for (const entry of actionable) {
      const dest = entry.action as 'club' | 'storage' | 'transfer';
      tasks.push({
        label: `${entry.item.name} (${entry.item.rating}) → ${destLabel(dest)}`,
        run: async () => {
          const res = await bridge.moveItem(entry.item, dest);
          if (!res.success) {
            failed += 1;
            if (res.message) lastError = res.message;
            return false;
          }
          recordMoved(dest, [entry.item.id]);
          await onBatchMoved?.({ destination: dest, movedIds: [entry.item.id] });
          return true;
        },
      });
    }
  }

  const { aborted } = await queue.runBatch(tasks, onProgress);
  return { movedToStorage, movedToClub, movedToTransfer, movedIds, failed, aborted, lastError };
}
