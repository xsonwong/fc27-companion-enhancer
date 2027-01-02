import type { NormalizedPlayerItem, ProtectionSettings } from '../types';
import { safeLocalStorageGet, safeLocalStorageSet } from '../utils/env';

const LOCKS_STORAGE_KEY = 'fc27_enhancer_locks_v1';

interface SerializedLocks {
  itemIds: number[];
  definitionIds: number[];
}

export class LockManager {
  private lockedItemIds = new Set<number>();
  private lockedDefIds = new Set<number>();
  private listeners = new Set<() => void>();

  constructor(private persist = true) {
    if (persist) this.load();
  }

  public load(): void {
    const raw = safeLocalStorageGet(LOCKS_STORAGE_KEY);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as Partial<SerializedLocks>;
      this.lockedItemIds = new Set(
        Array.isArray(parsed.itemIds) ? parsed.itemIds.map(Number) : []
      );
      this.lockedDefIds = new Set(
        Array.isArray(parsed.definitionIds) ? parsed.definitionIds.map(Number) : []
      );
    } catch {
      // Ignore corrupted cache.
    }
  }

  private save(): void {
    if (!this.persist) return;
    const payload: SerializedLocks = {
      itemIds: Array.from(this.lockedItemIds),
      definitionIds: Array.from(this.lockedDefIds),
    };
    safeLocalStorageSet(LOCKS_STORAGE_KEY, JSON.stringify(payload));
  }

  private emit(): void {
    for (const cb of this.listeners) {
      try {
        cb();
      } catch {
        // Ignore subscriber error.
      }
    }
  }

  public onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  public isLocked(item: Pick<NormalizedPlayerItem, 'id' | 'definitionId'>): boolean {
    return this.lockedItemIds.has(item.id) || this.lockedDefIds.has(item.definitionId);
  }

  public isItemIdLocked(itemId: number): boolean {
    return this.lockedItemIds.has(itemId);
  }

  public isDefinitionLocked(definitionId: number): boolean {
    return this.lockedDefIds.has(definitionId);
  }

  public lockItem(item: Pick<NormalizedPlayerItem, 'id' | 'definitionId'>, byDefinition = false): void {
    if (byDefinition) {
      this.lockedDefIds.add(item.definitionId);
    } else {
      this.lockedItemIds.add(item.id);
    }
    this.save();
    this.emit();
  }

  public unlockItem(item: Pick<NormalizedPlayerItem, 'id' | 'definitionId'>): void {
    this.lockedItemIds.delete(item.id);
    this.lockedDefIds.delete(item.definitionId);
    this.save();
    this.emit();
  }

  public toggleLock(
    item: Pick<NormalizedPlayerItem, 'id' | 'definitionId'>,
    byDefinition = false
  ): boolean {
    if (this.isLocked(item)) {
      this.unlockItem(item);
      return false;
    }
    this.lockItem(item, byDefinition);
    return true;
  }

  public clearAll(): void {
    this.lockedItemIds.clear();
    this.lockedDefIds.clear();
    this.save();
    this.emit();
  }

  public getStats(): { itemCount: number; defCount: number; itemIds: number[]; definitionIds: number[] } {
    return {
      itemCount: this.lockedItemIds.size,
      defCount: this.lockedDefIds.size,
      itemIds: Array.from(this.lockedItemIds),
      definitionIds: Array.from(this.lockedDefIds),
    };
  }
}

/**
 * Returns a human-readable protection reason if the card must NOT be used by SBC solvers,
 * or null if the card is eligible for submission.
 */
export function getProtectionReason(
  item: NormalizedPlayerItem,
  settings: ProtectionSettings,
  lockManager: LockManager,
  activeSquadIds: Set<number>
): string | null {
  if (item.concept) return '概念球員';
  if (item.loans >= 0) return '租借球員';
  if (item.isTimeLimited) return '限時球員';
  if (item.isAcademy) return '進化中球員 (Academy)';
  if (item.isTransferList) return '轉會名單球員（不可直接填入 SBC，請先用球會同卡提交後再送返球會）';
  if (lockManager.isLocked(item)) return '已手動鎖定';

  const isUntradeableDup =
    !item.isTradeable && (item.isDuplicate || item.isStorage || item.isUnassigned);

  if (
    settings.protectActiveSquad &&
    !item.isStorage &&
    !item.isUnassigned &&
    (activeSquadIds.has(item.id) || item.inSquad === true)
  ) {
    return '陣容中球員 (Squad 保護)';
  }

  if (settings.protectHolographic && item.holographic !== 'none') {
    if (!(isUntradeableDup && settings.allowDuplicateSpecial)) {
      return item.holographic === 'pristine'
        ? 'Pristine Holographic 閃卡保護'
        : 'Holographic 閃卡保護';
    }
  }

  if (settings.protectEvo && item.sourceTag === 'EVO') {
    return 'Evolution 進化卡保護';
  }

  if (
    settings.protectRewardCards &&
    (item.sourceTag === 'SBC' || item.sourceTag === 'OBJ' || item.sourceTag === 'SP')
  ) {
    if (!(isUntradeableDup && settings.allowDuplicateSpecial)) {
      return `${item.sourceTag} 獎勵卡保護`;
    }
  }

  if (settings.untradeableOnly && item.isTradeable) {
    return '已開啟「僅用不可交易」';
  }

  if (
    settings.maxCardPrice > 0 &&
    item.marketPrice !== null &&
    item.marketPrice > settings.maxCardPrice &&
    !isUntradeableDup
  ) {
    return `高價保護 (> ${settings.maxCardPrice.toLocaleString()})`;
  }

  return null;
}
