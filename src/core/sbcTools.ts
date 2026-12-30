import type { SBCHubFilterState, SoftbanStatus } from '../types';
import { safeLocalStorageGet, safeLocalStorageSet } from '../utils/env';

const SOFTBAN_LS_KEY = 'fc27_enhancer_softban_v1';
const SBC_HUB_PREFS_LS_KEY = 'fc27_enhancer_sbc_hub_v1';

const ONE_HOUR_MS = 60 * 60 * 1000;
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

export const SOFTBAN_HOURLY_LIMIT = 90;
export const SOFTBAN_DAILY_LIMIT = 300;
export const SOFTBAN_HOURLY_CAUTION = 65;
export const SOFTBAN_HOURLY_DANGER = 82;
export const SOFTBAN_DAILY_CAUTION = 220;
export const SOFTBAN_DAILY_DANGER = 275;

interface SoftbanRecord {
  at: number;
  challengeId?: string;
}

/**
 * Local rolling-window SBC submission counter (1h & 24h) that warns users before EA's SBC softban zone.
 * Purely local (`localStorage`), zero extra network traffic.
 */
export class SoftbanTracker {
  private records: SoftbanRecord[] = [];
  private listeners = new Set<() => void>();

  constructor(private persist = true) {
    if (persist) this.load();
  }

  public onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(): void {
    for (const cb of Array.from(this.listeners)) {
      try {
        cb();
      } catch {
        // ignore listener errors
      }
    }
  }

  private prune(now = Date.now()): void {
    const cutoff = now - TWENTY_FOUR_HOURS_MS;
    if (this.records.length > 0 && this.records[0].at < cutoff) {
      this.records = this.records.filter((r) => r.at >= cutoff);
    }
  }

  private load(): void {
    const raw = safeLocalStorageGet(SOFTBAN_LS_KEY);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        this.records = parsed
          .filter((r) => r && typeof r.at === 'number' && Number.isFinite(r.at))
          .map((r) => ({
            at: r.at,
            challengeId: typeof r.challengeId === 'string' ? r.challengeId : undefined,
          }))
          .sort((a, b) => a.at - b.at);
        this.prune();
      }
    } catch {
      // ignore corrupt history
    }
  }

  private save(): void {
    if (!this.persist) return;
    safeLocalStorageSet(SOFTBAN_LS_KEY, JSON.stringify(this.records));
  }

  /**
   * Records a completed SBC submit with a 2-second dedupe window so overlapping EA hooks never double-count.
   */
  public recordSubmit(challengeId?: string, now = Date.now()): boolean {
    this.prune(now);
    const last = this.records[this.records.length - 1];
    if (
      last &&
      now - last.at < 2000 &&
      (!challengeId || !last.challengeId || last.challengeId === challengeId)
    ) {
      return false;
    }
    this.records.push({ at: now, challengeId });
    this.save();
    this.emit();
    return true;
  }

  public reset(): void {
    this.records = [];
    this.save();
    this.emit();
  }

  public getStatus(now = Date.now()): SoftbanStatus {
    this.prune(now);
    const hourCutoff = now - ONE_HOUR_MS;
    const hourRecords = this.records.filter((r) => r.at >= hourCutoff);
    const lastHourCount = hourRecords.length;
    const last24hCount = this.records.length;

    let level: SoftbanStatus['level'] = 'safe';
    if (lastHourCount >= SOFTBAN_HOURLY_DANGER || last24hCount >= SOFTBAN_DAILY_DANGER) {
      level = 'danger';
    } else if (lastHourCount >= SOFTBAN_HOURLY_CAUTION || last24hCount >= SOFTBAN_DAILY_CAUTION) {
      level = 'caution';
    }

    const nextResetInMin =
      hourRecords.length > 0
        ? Math.max(1, Math.ceil((hourRecords[0].at + ONE_HOUR_MS - now) / 60_000))
        : 0;

    return {
      lastHourCount,
      last24hCount,
      hourlyLimit: SOFTBAN_HOURLY_LIMIT,
      dailyLimit: SOFTBAN_DAILY_LIMIT,
      level,
      nextResetInMin,
    };
  }
}

export const DEFAULT_SBC_HUB_FILTER: SBCHubFilterState = {
  searchQuery: '',
  onlyFavorites: false,
  onlyRepeatable: false,
  onlyHighCommunity: false,
  onlyWorthDoing: false,
  showHidden: false,
  sortBy: 'default',
};

interface PersistedSBCHubPrefs {
  favorites: string[];
  hidden: string[];
}

/**
 * Persists PaleTools-style SBC Hub favorites (⭐), hidden SBCs (🙈), and active filter/sort state.
 */
export class SBCHubPreferencesStore {
  private favorites = new Set<string>();
  private hidden = new Set<string>();
  private filter: SBCHubFilterState = { ...DEFAULT_SBC_HUB_FILTER };
  private listeners = new Set<() => void>();

  constructor(private persist = true) {
    if (persist) this.load();
  }

  public onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(): void {
    for (const cb of Array.from(this.listeners)) {
      try {
        cb();
      } catch {
        // ignore listener errors
      }
    }
  }

  private load(): void {
    const raw = safeLocalStorageGet(SBC_HUB_PREFS_LS_KEY);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as Partial<PersistedSBCHubPrefs>;
      if (Array.isArray(parsed.favorites)) {
        this.favorites = new Set(parsed.favorites.filter((s) => typeof s === 'string' && s));
      }
      if (Array.isArray(parsed.hidden)) {
        this.hidden = new Set(parsed.hidden.filter((s) => typeof s === 'string' && s));
      }
    } catch {
      // ignore corrupt prefs
    }
  }

  private save(): void {
    if (!this.persist) return;
    const payload: PersistedSBCHubPrefs = {
      favorites: Array.from(this.favorites),
      hidden: Array.from(this.hidden),
    };
    safeLocalStorageSet(SBC_HUB_PREFS_LS_KEY, JSON.stringify(payload));
  }

  public isFavorite(setId: string): boolean {
    return this.favorites.has(String(setId));
  }

  public toggleFavorite(setId: string): boolean {
    const key = String(setId);
    let nowFav = false;
    if (this.favorites.has(key)) {
      this.favorites.delete(key);
    } else {
      this.favorites.add(key);
      // Favoriting an SBC automatically unhides it
      this.hidden.delete(key);
      nowFav = true;
    }
    this.save();
    this.emit();
    return nowFav;
  }

  public isHidden(setId: string): boolean {
    return this.hidden.has(String(setId));
  }

  public toggleHidden(setId: string): boolean {
    const key = String(setId);
    let nowHidden = false;
    if (this.hidden.has(key)) {
      this.hidden.delete(key);
    } else {
      this.hidden.add(key);
      this.favorites.delete(key);
      nowHidden = true;
    }
    this.save();
    this.emit();
    return nowHidden;
  }

  public unhideAll(): number {
    const count = this.hidden.size;
    if (count === 0) return 0;
    this.hidden.clear();
    this.save();
    this.emit();
    return count;
  }

  public getCounts(): { favoriteCount: number; hiddenCount: number } {
    return {
      favoriteCount: this.favorites.size,
      hiddenCount: this.hidden.size,
    };
  }

  public getFilter(): SBCHubFilterState {
    return { ...this.filter };
  }

  public setFilter(partial: Partial<SBCHubFilterState>): SBCHubFilterState {
    this.filter = { ...this.filter, ...partial };
    this.emit();
    return this.getFilter();
  }

  public resetFilter(): SBCHubFilterState {
    this.filter = { ...DEFAULT_SBC_HUB_FILTER };
    this.emit();
    return this.getFilter();
  }
}
