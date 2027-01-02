import type {
  CardQuality,
  CardSourceTag,
  MetaTier,
  NormalizedPlayerItem,
} from '../types';
import { httpGetJson, safeLocalStorageGet, safeLocalStorageSet } from '../utils/env';
import { normalizePositionCode } from './eaMath';
import type { LockManager } from './protection';

export type JsonFetcher = <T = unknown>(
  url: string,
  timeoutMs?: number,
  extraHeaders?: Record<string, string>
) => Promise<T | null>;

export function formatCompactPrice(
  price: number | null | undefined,
  isExtinct = false
): string {
  if (isExtinct) return 'EXT';
  if (price === null || price === undefined || !Number.isFinite(price) || price <= 0) {
    return '--';
  }
  if (price >= 1_000_000) {
    const m = price / 1_000_000;
    return `${m >= 10 ? m.toFixed(1) : m.toFixed(2).replace(/\.?0+$/, '')}M`;
  }
  if (price >= 1000) {
    const k = price / 1000;
    if (k >= 100) return `${Math.round(k)}K`;
    return `${k.toFixed(1).replace(/\.0$/, '')}K`;
  }
  return `${Math.round(price)}`;
}

export function estimateFodderFloorPrice(
  rating: number,
  quality: CardQuality,
  isSpecial = false
): number {
  const ovr = Math.round(rating);
  let floor: number;
  if (ovr <= 74) {
    floor = quality === 'silver' ? 250 : 200;
  } else if (ovr <= 80) {
    floor = 400;
  } else if (ovr === 81) {
    floor = 550;
  } else if (ovr === 82) {
    floor = 700;
  } else if (ovr === 83) {
    floor = 900;
  } else if (ovr === 84) {
    floor = 1600;
  } else if (ovr === 85) {
    floor = 4200;
  } else if (ovr === 86) {
    floor = 7500;
  } else if (ovr === 87) {
    floor = 11500;
  } else if (ovr === 88) {
    floor = 16500;
  } else if (ovr === 89) {
    floor = 24000;
  } else if (ovr === 90) {
    floor = 36000;
  } else {
    floor = 52000 + (ovr - 91) * 18000;
  }
  return isSpecial ? Math.max(floor, 10_000) : floor;
}

// ─── Shared IndexedDB Helper (fc27EnhancerDB v2) ─────────────────────────────

const ENHANCER_DB_NAME = 'fc27EnhancerDB';
const ENHANCER_DB_VERSION = 2;
const PRICE_STORE_NAME = 'prices';
const R2_SNAPSHOT_STORE_NAME = 'r2Snapshots';
const META_RATING_STORE_NAME = 'metaRatings';

let sharedDbPromise: Promise<IDBDatabase | null> | null = null;

function openEnhancerDb(): Promise<IDBDatabase | null> {
  if (sharedDbPromise) return sharedDbPromise;
  if (typeof indexedDB === 'undefined') {
    sharedDbPromise = Promise.resolve(null);
    return sharedDbPromise;
  }
  sharedDbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(ENHANCER_DB_NAME, ENHANCER_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(PRICE_STORE_NAME)) {
          db.createObjectStore(PRICE_STORE_NAME, { keyPath: 'definitionId' });
        }
        if (!db.objectStoreNames.contains(R2_SNAPSHOT_STORE_NAME)) {
          db.createObjectStore(R2_SNAPSHOT_STORE_NAME, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(META_RATING_STORE_NAME)) {
          db.createObjectStore(META_RATING_STORE_NAME, { keyPath: 'definitionId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return sharedDbPromise;
}

// ─── FUT.GG R2 Full-Catalog Real Prices + Per-Card Cache ─────────────────────

export interface PriceCacheEntry {
  price: number;
  isExtinct?: boolean;
  isSbc?: boolean;
  isObjective?: boolean;
  sourceTag?: CardSourceTag;
  updatedAt: number;
  platform: 'pc' | 'console';
}

export interface FutggR2PriceEntry {
  price: number | null;
  isExtinct: boolean;
  isSbc: boolean;
  isObjective: boolean;
}

interface FutggR2Manifest {
  _version?: number | string;
  _published_at?: string;
  [key: string]: unknown;
}

interface FutggR2IndexFile {
  id0: number;
  d: number[];
}

interface FutggR2DynFile {
  p: Array<number | null>;
  s: Array<number | null>;
}

interface PersistedR2Snapshot {
  key: string;
  platform: 'pc' | 'console';
  updatedAt: number;
  id0: number;
  d: number[];
  p: Array<number | null>;
  s: Array<number | null>;
}

const PRICE_LS_KEY = 'fc27_enhancer_prices_v1';
const PRICE_TTL_MS = 30 * 60 * 1000; // 30 minutes for single-card cache
const R2_PRICE_TTL_MS = 5 * 60 * 1000; // 5 minutes (matches FUT.GG R2 refresh cadence)
const FUTGG_R2_BASE = 'https://r2.fut.gg/27';

export function decodeFutggDeltaIds(encoded: FutggR2IndexFile): number[] {
  if (!encoded || !Number.isFinite(Number(encoded.id0)) || !Array.isArray(encoded.d)) {
    return [];
  }
  const ids: number[] = [Number(encoded.id0)];
  let cur = Number(encoded.id0);
  for (const delta of encoded.d) {
    cur += Number(delta) || 0;
    ids.push(cur);
  }
  return ids;
}

export class PriceService {
  private memoryCache = new Map<number, PriceCacheEntry>();
  private r2PriceMap = new Map<number, FutggR2PriceEntry>();
  private r2UpdatedAt = 0;
  private r2Platform: 'pc' | 'console' | null = null;
  private inFlightR2Sync: Promise<{
    loaded: number;
    platform: 'pc' | 'console';
    fromCache: boolean;
    updatedAt: number;
    error?: string;
  }> | null = null;
  private platform: 'pc' | 'console' = 'console';
  private initialized = false;
  private updateListeners = new Set<() => void>();
  private fetcher: JsonFetcher;

  constructor(options: { platform?: 'pc' | 'console'; fetcher?: JsonFetcher } = {}) {
    this.platform = options.platform ?? 'console';
    this.fetcher = options.fetcher ?? httpGetJson;
  }

  public onUpdate(cb: () => void): () => void {
    this.updateListeners.add(cb);
    return () => this.updateListeners.delete(cb);
  }

  private emitUpdate(): void {
    for (const cb of Array.from(this.updateListeners)) {
      try {
        cb();
      } catch {
        // ignore listener errors
      }
    }
  }

  public setPlatform(platform: 'pc' | 'console'): void {
    if (this.platform === platform) return;
    this.platform = platform;
    if (this.r2Platform && this.r2Platform !== platform) {
      this.r2PriceMap.clear();
      this.r2UpdatedAt = 0;
      this.r2Platform = null;
    }
  }

  public getPlatform(): 'pc' | 'console' {
    return this.platform;
  }

  public getR2Stats(): {
    loadedCount: number;
    platform: 'pc' | 'console';
    updatedAt: number;
    syncing: boolean;
  } {
    return {
      loadedCount: this.r2PriceMap.size,
      platform: this.platform,
      updatedAt: this.r2UpdatedAt,
      syncing: Boolean(this.inFlightR2Sync),
    };
  }

  public async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    this.loadFromLocalStorage();
    const db = await openEnhancerDb();
    if (!db) return;

    await Promise.all([
      new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(PRICE_STORE_NAME, 'readonly');
          const store = tx.objectStore(PRICE_STORE_NAME);
          const req = store.getAll();
          req.onsuccess = () => {
            const rows = Array.isArray(req.result) ? req.result : [];
            for (const row of rows) {
              if (row && typeof row.definitionId === 'number' && typeof row.price === 'number') {
                this.memoryCache.set(row.definitionId, {
                  price: row.price,
                  isExtinct: Boolean(row.isExtinct),
                  isSbc: Boolean(row.isSbc),
                  isObjective: Boolean(row.isObjective),
                  sourceTag: row.sourceTag,
                  updatedAt: row.updatedAt || 0,
                  platform: row.platform === 'pc' ? 'pc' : 'console',
                });
              }
            }
            resolve();
          };
          req.onerror = () => resolve();
        } catch {
          resolve();
        }
      }),
      this.hydrateR2FromDb(db, this.platform),
    ]);
  }

  private hydrateR2FromDb(db: IDBDatabase, platform: 'pc' | 'console'): Promise<void> {
    return new Promise<void>((resolve) => {
      try {
        if (!db.objectStoreNames.contains(R2_SNAPSHOT_STORE_NAME)) {
          resolve();
          return;
        }
        const tx = db.transaction(R2_SNAPSHOT_STORE_NAME, 'readonly');
        const req = tx.objectStore(R2_SNAPSHOT_STORE_NAME).get(`27-${platform}`);
        req.onsuccess = () => {
          const snap = req.result as PersistedR2Snapshot | undefined;
          if (snap && Array.isArray(snap.d) && Array.isArray(snap.p) && Array.isArray(snap.s)) {
            this.populateR2Map(snap.id0, snap.d, snap.p, snap.s, platform, snap.updatedAt || 0);
            if (this.r2PriceMap.size > 0) this.emitUpdate();
          }
          resolve();
        };
        req.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  private populateR2Map(
    id0: number,
    d: number[],
    p: Array<number | null>,
    s: Array<number | null>,
    platform: 'pc' | 'console',
    updatedAt: number
  ): number {
    const ids = decodeFutggDeltaIds({ id0, d });
    if (ids.length === 0 || p.length !== ids.length || s.length !== ids.length) {
      return 0;
    }
    const next = new Map<number, FutggR2PriceEntry>();
    for (let i = 0; i < ids.length; i++) {
      const defId = ids[i];
      const rawPrice = Number(p[i] ?? 0);
      const status = Number(s[i] ?? 0);
      const isSbc = status === 1;
      const isObjective = status === 2;
      const isExtinct = status === 4 && rawPrice <= 0;
      next.set(defId, {
        price: rawPrice > 0 ? Math.round(rawPrice) : null,
        isExtinct,
        isSbc,
        isObjective,
      });
    }
    this.r2PriceMap = next;
    this.r2Platform = platform;
    this.r2UpdatedAt = updatedAt;
    return next.size;
  }

  /**
   * Loads a delta-encoded FUT.GG R2 catalog directly into memory and notifies listeners.
   */
  public loadR2Data(
    id0: number,
    d: number[],
    p: Array<number | null>,
    s: Array<number | null>,
    platform: 'pc' | 'console' = this.platform,
    updatedAt = Date.now()
  ): number {
    const loaded = this.populateR2Map(id0, d, p, s, platform, updatedAt);
    if (loaded > 0) this.emitUpdate();
    return loaded;
  }

  private persistR2Snapshot(snap: PersistedR2Snapshot): void {
    openEnhancerDb().then((db) => {
      if (!db || !db.objectStoreNames.contains(R2_SNAPSHOT_STORE_NAME)) return;
      try {
        const tx = db.transaction(R2_SNAPSHOT_STORE_NAME, 'readwrite');
        tx.objectStore(R2_SNAPSHOT_STORE_NAME).put(snap);
      } catch {
        // Ignore IDB quota errors.
      }
    });
  }

  /**
   * Downloads the full FUT.GG public Cloudflare R2 price catalog (~20,800 FC 27 cards) in 3 small
   * static JSON requests (same public CDN used by PaleTools — zero Cloudflare challenge).
   */
  public async syncFromFutggR2(forceRefresh = false): Promise<{
    loaded: number;
    platform: 'pc' | 'console';
    fromCache: boolean;
    updatedAt: number;
    error?: string;
  }> {
    const targetPlatform = this.platform;

    if (
      !forceRefresh &&
      this.r2Platform === targetPlatform &&
      this.r2PriceMap.size > 0 &&
      Date.now() - this.r2UpdatedAt < R2_PRICE_TTL_MS
    ) {
      return {
        loaded: this.r2PriceMap.size,
        platform: targetPlatform,
        fromCache: true,
        updatedAt: this.r2UpdatedAt,
      };
    }

    if (this.inFlightR2Sync && !forceRefresh) {
      return this.inFlightR2Sync;
    }

    const run = (async () => {
      try {
        const manifest = await this.fetcher<FutggR2Manifest>(`${FUTGG_R2_BASE}/manifest.json`, 8000);
        if (!manifest || manifest._version === undefined) {
          return {
            loaded: this.r2PriceMap.size,
            platform: targetPlatform,
            fromCache: false,
            updatedAt: this.r2UpdatedAt,
            error: '無法讀取 FUT.GG R2 manifest（請確認擴充套件已允許連線 r2.fut.gg）',
          };
        }

        const version = String(manifest._version);
        const indexKey = 'player-prices-index';
        const dynKey = targetPlatform === 'pc' ? 'player-prices-pc-dyn' : 'player-prices-ps5-dyn';
        const indexHash = manifest[indexKey];
        const dynHash = manifest[dynKey];
        if (typeof indexHash !== 'string' || typeof dynHash !== 'string') {
          return {
            loaded: this.r2PriceMap.size,
            platform: targetPlatform,
            fromCache: false,
            updatedAt: this.r2UpdatedAt,
            error: `FUT.GG R2 manifest 缺少 ${dynKey}`,
          };
        }

        const [indexFile, dynFile] = await Promise.all([
          this.fetcher<FutggR2IndexFile>(
            `${FUTGG_R2_BASE}/${indexKey}.v${version}.${indexHash}.json`,
            12_000
          ),
          this.fetcher<FutggR2DynFile>(
            `${FUTGG_R2_BASE}/${dynKey}.v${version}.${dynHash}.json`,
            12_000
          ),
        ]);

        if (!indexFile || !dynFile || !Array.isArray(dynFile.p) || !Array.isArray(dynFile.s)) {
          return {
            loaded: this.r2PriceMap.size,
            platform: targetPlatform,
            fromCache: false,
            updatedAt: this.r2UpdatedAt,
            error: 'FUT.GG R2 價格檔下載失敗',
          };
        }

        const now = Date.now();
        const loaded = this.populateR2Map(
          indexFile.id0,
          indexFile.d,
          dynFile.p,
          dynFile.s,
          targetPlatform,
          now
        );
        if (loaded === 0) {
          return {
            loaded: 0,
            platform: targetPlatform,
            fromCache: false,
            updatedAt: this.r2UpdatedAt,
            error: 'FUT.GG R2 價格索引長度不一致',
          };
        }

        this.persistR2Snapshot({
          key: `27-${targetPlatform}`,
          platform: targetPlatform,
          updatedAt: now,
          id0: indexFile.id0,
          d: indexFile.d,
          p: dynFile.p,
          s: dynFile.s,
        });
        this.emitUpdate();

        return {
          loaded,
          platform: targetPlatform,
          fromCache: false,
          updatedAt: now,
        };
      } catch (err) {
        return {
          loaded: this.r2PriceMap.size,
          platform: targetPlatform,
          fromCache: false,
          updatedAt: this.r2UpdatedAt,
          error: String(err),
        };
      }
    })();

    this.inFlightR2Sync = run;
    try {
      return await run;
    } finally {
      if (this.inFlightR2Sync === run) {
        this.inFlightR2Sync = null;
      }
    }
  }

  /**
   * Injects real FUT.GG R2 market prices (and SBC/OBJ flags) onto an inventory array in < 1ms
   * so SBC solvers, Fodder Analyzer, and price protection locks all use live market values.
   */
  public applyPricesToItems(items: NormalizedPlayerItem[]): number {
    let applied = 0;
    for (const item of items) {
      const r2 = this.r2PriceMap.get(item.definitionId);
      if (r2) {
        if (r2.price !== null && r2.price > 0) {
          item.marketPrice = r2.price;
          applied += 1;
        }
        item.isExtinct = r2.isExtinct;
        if (item.sourceTag === 'UT') {
          if (r2.isSbc) item.sourceTag = 'SBC';
          else if (r2.isObjective) item.sourceTag = 'OBJ';
        }
        continue;
      }
      const cached = this.getCachedPrice(item.definitionId);
      if (cached && cached.price > 0) {
        item.marketPrice = cached.price;
        if (cached.isExtinct) item.isExtinct = true;
        applied += 1;
      }
    }
    return applied;
  }

  private loadFromLocalStorage(): void {
    const raw = safeLocalStorageGet(PRICE_LS_KEY);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as Record<string, PriceCacheEntry>;
      for (const [defId, entry] of Object.entries(parsed)) {
        if (entry && typeof entry.price === 'number') {
          this.memoryCache.set(Number(defId), entry);
        }
      }
    } catch {
      // Ignore corrupt cache.
    }
  }

  private persistEntry(definitionId: number, entry: PriceCacheEntry): void {
    this.memoryCache.set(definitionId, entry);
    try {
      const serialized: Record<string, PriceCacheEntry> = {};
      let count = 0;
      for (const [k, v] of this.memoryCache.entries()) {
        if (count++ >= 600) break;
        serialized[String(k)] = v;
      }
      safeLocalStorageSet(PRICE_LS_KEY, JSON.stringify(serialized));
    } catch {
      // Ignore quota errors.
    }
    openEnhancerDb().then((db) => {
      if (!db) return;
      try {
        const tx = db.transaction(PRICE_STORE_NAME, 'readwrite');
        tx.objectStore(PRICE_STORE_NAME).put({ definitionId, ...entry });
      } catch {
        // Ignore IDB errors.
      }
    });
  }

  public getCachedPrice(definitionId: number): PriceCacheEntry | null {
    const entry = this.memoryCache.get(definitionId);
    if (!entry) return null;
    if (Date.now() - entry.updatedAt > PRICE_TTL_MS) return null;
    return entry;
  }

  public getDisplayPrice(item: NormalizedPlayerItem): {
    price: number;
    isExtinct: boolean;
    isEstimated: boolean;
    isSbc?: boolean;
    isObjective?: boolean;
    source: 'futgg_r2' | 'cache' | 'item' | 'estimated';
  } {
    const r2 = this.r2PriceMap.get(item.definitionId);
    if (r2) {
      if (r2.price !== null && r2.price > 0) {
        return {
          price: r2.price,
          isExtinct: r2.isExtinct,
          isEstimated: false,
          isSbc: r2.isSbc,
          isObjective: r2.isObjective,
          source: 'futgg_r2',
        };
      }
      if (r2.isExtinct) {
        return {
          price: estimateFodderFloorPrice(item.rating, item.quality, item.isSpecial),
          isExtinct: true,
          isEstimated: false,
          isSbc: r2.isSbc,
          isObjective: r2.isObjective,
          source: 'futgg_r2',
        };
      }
    }

    const cached = this.getCachedPrice(item.definitionId);
    if (cached && cached.platform === this.platform) {
      return {
        price: cached.price,
        isExtinct: Boolean(cached.isExtinct),
        isEstimated: false,
        isSbc: cached.isSbc,
        isObjective: cached.isObjective,
        source: 'cache',
      };
    }

    if (item.marketPrice !== null && item.marketPrice > 0) {
      return {
        price: item.marketPrice,
        isExtinct: Boolean(item.isExtinct),
        isEstimated: false,
        isSbc: r2?.isSbc,
        isObjective: r2?.isObjective,
        source: 'item',
      };
    }

    return {
      price: estimateFodderFloorPrice(item.rating, item.quality, item.isSpecial),
      isExtinct: Boolean(item.isExtinct),
      isEstimated: true,
      isSbc: r2?.isSbc,
      isObjective: r2?.isObjective,
      source: 'estimated',
    };
  }

  /**
   * Optional per-card price lookup fallback (uses R2 catalog first, then per-card FUT.GG API).
   */
  public async fetchPriceIfNeeded(
    item: NormalizedPlayerItem,
    allowNetwork = true
  ): Promise<PriceCacheEntry | null> {
    const r2 = this.r2PriceMap.get(item.definitionId);
    if (r2 && r2.price && r2.price > 0) {
      return {
        price: r2.price,
        isExtinct: r2.isExtinct,
        isSbc: r2.isSbc,
        isObjective: r2.isObjective,
        updatedAt: this.r2UpdatedAt || Date.now(),
        platform: this.platform,
      };
    }
    const cached = this.getCachedPrice(item.definitionId);
    if (cached && cached.platform === this.platform) return cached;
    if (!allowNetwork) return null;

    if (this.r2PriceMap.size === 0) {
      await this.syncFromFutggR2(false);
      const afterR2 = this.r2PriceMap.get(item.definitionId);
      if (afterR2 && afterR2.price && afterR2.price > 0) {
        return {
          price: afterR2.price,
          isExtinct: afterR2.isExtinct,
          isSbc: afterR2.isSbc,
          isObjective: afterR2.isObjective,
          updatedAt: this.r2UpdatedAt || Date.now(),
          platform: this.platform,
        };
      }
    }

    const url = `https://www.fut.gg/api/fut/player-prices/27/?ids=${encodeURIComponent(
      String(item.definitionId)
    )}`;
    const payload = await this.fetcher<{
      data?: Array<{
        eaId?: number;
        price?: number;
        pcPrice?: number;
        isExtinct?: boolean;
      }>;
    }>(url, 4500);

    const row = payload?.data?.find((d) => Number(d.eaId) === item.definitionId);
    if (!row) return null;
    const rawPrice = this.platform === 'pc' ? row.pcPrice ?? row.price : row.price;
    if (!rawPrice || rawPrice <= 0) return null;

    const entry: PriceCacheEntry = {
      price: Math.round(rawPrice),
      isExtinct: Boolean(row.isExtinct),
      updatedAt: Date.now(),
      platform: this.platform,
    };
    this.persistEntry(item.definitionId, entry);
    return entry;
  }
}

// ─── EasySBC Authoritative Meta Rating + 7-Day IndexedDB Cache ───────────────

export type DisplayMetaTier = 'S' | 'A+' | 'A' | 'B+' | 'B' | 'C' | 'D' | 'E';

export interface MetaRatingCacheEntry {
  definitionId: number;
  score: number;
  subScore?: number;
  tier: MetaTier;
  displayTier: DisplayMetaTier;
  bestRole?: string;
  bestChemStyle?: string;
  source: 'easysbc';
  updatedAt: number;
  notFound?: boolean;
}

export interface DisplayMetaInfo {
  tier: MetaTier;
  displayTier: DisplayMetaTier;
  score: number;
  subScore?: number;
  bestRole?: string;
  bestChemStyle?: string;
  source: 'easysbc' | 'local';
  isEstimated: boolean;
}

const META_LS_KEY = 'fc27_enhancer_meta_v1';
const META_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days for EasySBC hits
const META_NEGATIVE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours for unranked cards
export const EASYSBC_API_PRIMARY = 'https://api-fc27.easysbc.io';
export const EASYSBC_API_FALLBACK = 'https://api.easysbc.io';

export const EASYSBC_HEADERS: Record<string, string> = {
  Platform: 'Playstation',
  Origin: 'https://www.easysbc.io',
  Referer: 'https://www.easysbc.io/',
};

const ES_CHEM_STYLE_NAMES: Record<number, string> = {
  250: 'Basic',
  251: 'Sniper',
  252: 'Finisher',
  253: 'Deadeye',
  254: 'Marksman',
  255: 'Hawk',
  256: 'Artist',
  257: 'Architect',
  258: 'Powerhouse',
  259: 'Maestro',
  260: 'Engine',
  261: 'Sentinel',
  262: 'Guardian',
  263: 'Gladiator',
  264: 'Backbone',
  265: 'Anchor',
  266: 'Hunter',
  267: 'Catalyst',
  268: 'Shadow',
  269: 'GK Wall',
  270: 'GK Shield',
  271: 'GK Cat',
  272: 'GK Glove',
  273: 'GK Basic',
};

const ES_ROLE_NAMES: Record<number, string> = {
  1: 'GK Goalkeeper',
  2: 'GK Sweeper Keeper',
  3: 'RB Fullback',
  4: 'RB Falseback',
  5: 'RB Wingback',
  6: 'RB Attacking Wingback',
  7: 'LB Fullback',
  8: 'LB Falseback',
  9: 'LB Wingback',
  10: 'LB Attacking Wingback',
  11: 'CB Defender',
  12: 'CB Stopper',
  13: 'CB Ball-Playing Defender',
  14: 'CDM Holding',
  15: 'CDM Centre-Half',
  16: 'CDM Deep-Lying Playmaker',
  17: 'CDM Wide Half',
  18: 'CM Box to Box',
  19: 'CM Holding',
  20: 'CM Deep-Lying Playmaker',
  21: 'CM Playmaker',
  22: 'CM Half-Winger',
  23: 'RM Winger',
  24: 'RM Wide Midfielder',
  25: 'RM Wide Playmaker',
  26: 'RM Inside Forward',
  27: 'LM Winger',
  28: 'LM Wide Midfielder',
  29: 'LM Wide Playmaker',
  30: 'LM Inside Forward',
  31: 'CAM Playmaker',
  32: 'CAM Shadow Striker',
  33: 'CAM Half Winger',
  34: 'CAM Classic 10',
  35: 'RW Winger',
  36: 'RW Inside Forward',
  37: 'RW Wide Playmaker',
  38: 'LW Winger',
  39: 'LW Inside Forward',
  40: 'LW Wide Playmaker',
  41: 'ST Advanced Forward',
  42: 'ST Poacher',
  43: 'ST False 9',
  44: 'ST Target Forward',
  45: 'GK Ball Playing Keeper',
  46: 'RB Inverted Wingback',
  47: 'LB Inverted Wingback',
  48: 'CB Wide Back',
  49: 'CDM Box Crasher',
};

const DEFAULT_ES_ROLE_BY_POS: Record<string, number> = {
  GK: 1,
  RB: 3,
  RWB: 5,
  LB: 7,
  LWB: 9,
  CB: 11,
  CDM: 14,
  CM: 18,
  RM: 23,
  LM: 27,
  CAM: 31,
  RW: 36,
  LW: 39,
  ST: 41,
  CF: 41,
};

export function mapEasySBCScoreToTier(score: number): {
  tier: MetaTier;
  displayTier: DisplayMetaTier;
} {
  if (score >= 90) return { tier: 'S', displayTier: 'S' };
  if (score >= 86) return { tier: 'A', displayTier: 'A+' };
  if (score >= 82) return { tier: 'A', displayTier: 'A' };
  if (score >= 78) return { tier: 'B', displayTier: 'B+' };
  if (score >= 74) return { tier: 'B', displayTier: 'B' };
  if (score >= 68) return { tier: 'C', displayTier: 'C' };
  if (score >= 62) return { tier: 'D', displayTier: 'D' };
  return { tier: 'E', displayTier: 'E' };
}

interface EasySBCMetaRow {
  playerRoleId?: number;
  chemistry?: number;
  chemstyleId?: number;
  metaRating?: number;
  isBestChemstyleAtChem?: boolean;
}

export function parseEasySBCPlayerResponse(
  definitionId: number,
  payload: unknown
): MetaRatingCacheEntry | null {
  if (!payload || typeof payload !== 'object') return null;
  const root = payload as Record<string, unknown>;
  const data =
    root.data && typeof root.data === 'object' ? (root.data as Record<string, unknown>) : root;

  const rawRows = Array.isArray(data.metaRatings)
    ? (data.metaRatings as EasySBCMetaRow[])
    : Array.isArray(root.metaRatings)
    ? (root.metaRatings as EasySBCMetaRow[])
    : [];

  const validRows = rawRows.filter(
    (r) => r && typeof r.metaRating === 'number' && Number.isFinite(r.metaRating) && r.metaRating > 0
  );

  if (validRows.length > 0) {
    const chem3Rows = validRows.filter((r) => r.chemistry === 3);
    const pool = chem3Rows.length > 0 ? chem3Rows : validRows;
    let best = pool[0];
    for (const row of pool) {
      if ((row.metaRating ?? 0) > (best.metaRating ?? 0)) {
        best = row;
      }
    }

    const chem0Rows = validRows.filter((r) => r.chemistry === 0);
    let bestSub: EasySBCMetaRow | null = null;
    for (const row of chem0Rows) {
      if (!bestSub || (row.metaRating ?? 0) > (bestSub.metaRating ?? 0)) {
        bestSub = row;
      }
    }

    const score = Math.round((best.metaRating ?? 0) * 10) / 10;
    const subScore =
      bestSub && typeof bestSub.metaRating === 'number'
        ? Math.round(bestSub.metaRating * 10) / 10
        : undefined;
    const roleId = Number(best.playerRoleId ?? data.bestPlayerRoleId ?? 0);
    const chemId = Number(best.chemstyleId ?? 0);
    const { tier, displayTier } = mapEasySBCScoreToTier(score);

    return {
      definitionId,
      score,
      subScore,
      tier,
      displayTier,
      bestRole: roleId > 0 ? ES_ROLE_NAMES[roleId] : undefined,
      bestChemStyle: chemId > 0 ? ES_CHEM_STYLE_NAMES[chemId] : undefined,
      source: 'easysbc',
      updatedAt: Date.now(),
    };
  }

  // Fallback for compact scalar EasySBC responses (if API returns bestMetaRating / metaRating)
  const scalar = Number(
    data.bestMetaRating ?? data.metaRating ?? root.bestMetaRating ?? root.metaRating ?? 0
  );
  if (Number.isFinite(scalar) && scalar > 0 && scalar <= 99.9) {
    const score = Math.round(scalar * 10) / 10;
    const roleId = Number(data.bestPlayerRoleId ?? root.bestPlayerRoleId ?? 0);
    const { tier, displayTier } = mapEasySBCScoreToTier(score);
    return {
      definitionId,
      score,
      tier,
      displayTier,
      bestRole: roleId > 0 ? ES_ROLE_NAMES[roleId] : undefined,
      source: 'easysbc',
      updatedAt: Date.now(),
    };
  }

  return null;
}

export class MetaRatingService {
  private memoryCache = new Map<number, MetaRatingCacheEntry>();
  private queuedIds = new Set<number>();
  private queue: Array<{ definitionId: number; preferredPosition: string }> = [];
  private draining = false;
  private initialized = false;
  private updateListeners = new Set<(definitionId: number, entry: MetaRatingCacheEntry) => void>();
  private fetcher: JsonFetcher;
  private minIntervalMs: number;

  constructor(options: { fetcher?: JsonFetcher; minIntervalMs?: number } = {}) {
    this.fetcher = options.fetcher ?? httpGetJson;
    this.minIntervalMs = options.minIntervalMs ?? 180;
  }

  public onUpdate(cb: (definitionId: number, entry: MetaRatingCacheEntry) => void): () => void {
    this.updateListeners.add(cb);
    return () => this.updateListeners.delete(cb);
  }

  private emitUpdate(definitionId: number, entry: MetaRatingCacheEntry): void {
    for (const cb of Array.from(this.updateListeners)) {
      try {
        cb(definitionId, entry);
      } catch {
        // ignore
      }
    }
  }

  public async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    this.loadFromLocalStorage();
    const db = await openEnhancerDb();
    if (!db || !db.objectStoreNames.contains(META_RATING_STORE_NAME)) return;

    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(META_RATING_STORE_NAME, 'readonly');
        const req = tx.objectStore(META_RATING_STORE_NAME).getAll();
        req.onsuccess = () => {
          const rows = Array.isArray(req.result) ? req.result : [];
          const now = Date.now();
          for (const row of rows) {
            if (!row || typeof row.definitionId !== 'number') continue;
            const ttl = row.notFound ? META_NEGATIVE_TTL_MS : META_CACHE_TTL_MS;
            if (now - (row.updatedAt || 0) <= ttl) {
              this.memoryCache.set(row.definitionId, row as MetaRatingCacheEntry);
            }
          }
          resolve();
        };
        req.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  private loadFromLocalStorage(): void {
    const raw = safeLocalStorageGet(META_LS_KEY);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as Record<string, MetaRatingCacheEntry>;
      const now = Date.now();
      for (const [defId, entry] of Object.entries(parsed)) {
        if (!entry || typeof entry.updatedAt !== 'number') continue;
        const ttl = entry.notFound ? META_NEGATIVE_TTL_MS : META_CACHE_TTL_MS;
        if (now - entry.updatedAt <= ttl) {
          this.memoryCache.set(Number(defId), entry);
        }
      }
    } catch {
      // ignore corrupt cache
    }
  }

  private persistEntry(entry: MetaRatingCacheEntry): void {
    this.memoryCache.set(entry.definitionId, entry);
    try {
      const serialized: Record<string, MetaRatingCacheEntry> = {};
      let count = 0;
      // Keep up to 1,200 hits in localStorage for instant synchronous boot
      for (const [k, v] of this.memoryCache.entries()) {
        if (v.notFound) continue;
        if (count++ >= 1200) break;
        serialized[String(k)] = v;
      }
      safeLocalStorageSet(META_LS_KEY, JSON.stringify(serialized));
    } catch {
      // ignore quota errors
    }
    openEnhancerDb().then((db) => {
      if (!db || !db.objectStoreNames.contains(META_RATING_STORE_NAME)) return;
      try {
        const tx = db.transaction(META_RATING_STORE_NAME, 'readwrite');
        tx.objectStore(META_RATING_STORE_NAME).put(entry);
      } catch {
        // ignore IDB errors
      }
    });
  }

  public getCachedRating(definitionId: number): MetaRatingCacheEntry | null {
    const entry = this.memoryCache.get(definitionId);
    if (!entry) return null;
    const ttl = entry.notFound ? META_NEGATIVE_TTL_MS : META_CACHE_TTL_MS;
    if (Date.now() - entry.updatedAt > ttl) {
      this.memoryCache.delete(definitionId);
      return null;
    }
    return entry;
  }

  public getDisplayMeta(item: NormalizedPlayerItem): DisplayMetaInfo {
    const cached = this.getCachedRating(item.definitionId);
    if (cached && !cached.notFound && cached.score > 0) {
      return {
        tier: cached.tier,
        displayTier: cached.displayTier,
        score: cached.score,
        subScore: cached.subScore,
        bestRole: cached.bestRole,
        bestChemStyle: cached.bestChemStyle,
        source: 'easysbc',
        isEstimated: false,
      };
    }
    const local = computeMetaBadge(item);
    return {
      tier: local.tier,
      displayTier: local.tier,
      score: local.score,
      source: 'local',
      isEstimated: true,
    };
  }

  public shouldAutoFetch(item: NormalizedPlayerItem): boolean {
    if (!item || item.definitionId <= 0 || item.concept) return false;
    // Skip low-rated common bronze/silver fodder cards to avoid unnecessary network traffic
    if (item.rating < 78 && !item.isSpecial && !item.isIcon && !item.isHero && item.rarityId === 0) {
      return false;
    }
    return true;
  }

  public enqueueFetch(item: NormalizedPlayerItem, allowNetwork = true): void {
    if (!allowNetwork || !this.shouldAutoFetch(item)) return;
    const defId = item.definitionId;
    if (this.getCachedRating(defId) !== null) return;
    if (this.queuedIds.has(defId)) return;

    this.queuedIds.add(defId);
    this.queue.push({
      definitionId: defId,
      preferredPosition: (item.preferredPosition || 'CM').toUpperCase(),
    });
    if (!this.draining) {
      void this.drainQueue();
    }
  }

  public async fetchOne(
    definitionId: number,
    preferredPosition = 'CM'
  ): Promise<MetaRatingCacheEntry | null> {
    const existing = this.getCachedRating(definitionId);
    if (existing) return existing.notFound ? null : existing;

    const pos = preferredPosition.toUpperCase();
    const roleId = DEFAULT_ES_ROLE_BY_POS[pos] ?? 18;
    const urls = [
      `${EASYSBC_API_PRIMARY}/players/${encodeURIComponent(String(definitionId))}?expanded=false`,
      `${EASYSBC_API_PRIMARY}/players/${encodeURIComponent(
        String(definitionId)
      )}?player-role-id=${roleId}&expanded=false`,
      `${EASYSBC_API_FALLBACK}/players/${encodeURIComponent(
        String(definitionId)
      )}?player-role-id=${roleId}&expanded=false`,
    ];

    for (const url of urls) {
      const payload = await this.fetcher<unknown>(url, 7000, EASYSBC_HEADERS);
      const parsed = parseEasySBCPlayerResponse(definitionId, payload);
      if (parsed) {
        this.persistEntry(parsed);
        this.emitUpdate(definitionId, parsed);
        return parsed;
      }
    }

    // Negative cache for 24h so unranked/unknown cards are not re-fetched repeatedly
    const miss: MetaRatingCacheEntry = {
      definitionId,
      score: 0,
      tier: 'E',
      displayTier: 'E',
      source: 'easysbc',
      updatedAt: Date.now(),
      notFound: true,
    };
    this.persistEntry(miss);
    return null;
  }

  /**
   * Stores a pre-parsed EasySBC rating in the 7-day local cache and notifies card observers.
   */
  public setCachedRating(entry: MetaRatingCacheEntry): void {
    this.persistEntry(entry);
    this.emitUpdate(entry.definitionId, entry);
  }

  private async drainQueue(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    try {
      while (this.queue.length > 0) {
        const next = this.queue.shift()!;
        try {
          await this.fetchOne(next.definitionId, next.preferredPosition);
        } catch {
          // ignore single-card network failure
        } finally {
          this.queuedIds.delete(next.definitionId);
        }
        if (this.queue.length > 0 && this.minIntervalMs > 0) {
          await new Promise<void>((r) => setTimeout(r, this.minIntervalMs));
        }
      }
    } finally {
      this.draining = false;
    }
  }

  public async clearCache(): Promise<void> {
    this.memoryCache.clear();
    this.queue.length = 0;
    this.queuedIds.clear();
    safeLocalStorageSet(META_LS_KEY, '{}');
    const db = await openEnhancerDb();
    if (!db || !db.objectStoreNames.contains(META_RATING_STORE_NAME)) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(META_RATING_STORE_NAME, 'readwrite');
        const req = tx.objectStore(META_RATING_STORE_NAME).clear();
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  public getStats(): {
    cachedCount: number;
    negativeCount: number;
    pendingCount: number;
    draining: boolean;
  } {
    let cachedCount = 0;
    let negativeCount = 0;
    const now = Date.now();
    for (const entry of this.memoryCache.values()) {
      const ttl = entry.notFound ? META_NEGATIVE_TTL_MS : META_CACHE_TTL_MS;
      if (now - entry.updatedAt > ttl) continue;
      if (entry.notFound) negativeCount += 1;
      else cachedCount += 1;
    }
    return {
      cachedCount,
      negativeCount,
      pendingCount: this.queue.length,
      draining: this.draining,
    };
  }
}

// ─── Local Fallback Meta Evaluation (Offline / Unranked Cards) ───────────────

/**
 * Position-aware FC 27 Meta evaluation returning E–S badge tier and numeric score.
 */
export function computeMetaBadge(item: NormalizedPlayerItem): {
  tier: MetaTier;
  score: number;
} {
  const s = item.stats;
  const pos = (item.preferredPosition || 'CM').toUpperCase();
  let weighted: number;

  if (pos === 'GK') {
    weighted =
      s.pace * 0.1 +
      s.shooting * 0.05 +
      s.passing * 0.15 +
      s.dribbling * 0.1 +
      s.defending * 0.35 +
      s.physicality * 0.25;
    weighted = Math.max(weighted, item.rating - 1);
  } else if (pos === 'ST' || pos === 'CF' || pos === 'LW' || pos === 'RW') {
    weighted =
      s.pace * 0.3 +
      s.shooting * 0.28 +
      s.passing * 0.1 +
      s.dribbling * 0.24 +
      s.defending * 0.02 +
      s.physicality * 0.06;
  } else if (pos === 'CAM' || pos === 'LM' || pos === 'RM') {
    weighted =
      s.pace * 0.25 +
      s.shooting * 0.18 +
      s.passing * 0.23 +
      s.dribbling * 0.27 +
      s.defending * 0.02 +
      s.physicality * 0.05;
  } else if (pos === 'CM' || pos === 'CDM') {
    weighted =
      s.pace * 0.18 +
      s.shooting * 0.1 +
      s.passing * 0.24 +
      s.dribbling * 0.2 +
      s.defending * 0.16 +
      s.physicality * 0.12;
  } else {
    // CB, LB, RB, LWB, RWB
    weighted =
      s.pace * 0.26 +
      s.shooting * 0.02 +
      s.passing * 0.1 +
      s.dribbling * 0.12 +
      s.defending * 0.3 +
      s.physicality * 0.2;
  }

  // FC 27 PlayStyle+ (max 3 in FC 27) & SM/WF bonuses
  const psBonus = Math.min(3, s.playStylesPlusCount || 0) * 1.8;
  const smWfBonus =
    (Math.max(0, (s.skillMoves || 3) - 3) + Math.max(0, (s.weakFoot || 3) - 3)) *
    (pos === 'CB' || pos === 'GK' ? 0.4 : 1.0);
  const holoBonus = item.holographic === 'pristine' ? 0.5 : 0;

  const score = Math.min(99, Math.max(30, Math.round(weighted + psBonus + smWfBonus + holoBonus)));
  let tier: MetaTier;
  if (score >= 90) tier = 'S';
  else if (score >= 84) tier = 'A';
  else if (score >= 78) tier = 'B';
  else if (score >= 71) tier = 'C';
  else if (score >= 64) tier = 'D';
  else tier = 'E';

  return { tier, score };
}

export interface CardDecorateContext {
  priceService: PriceService;
  metaRatingService?: MetaRatingService;
  lockManager: LockManager;
  preciousThreshold: number;
  showBadges: boolean;
  showPositions?: boolean;
  allowExternalMetaFetch?: boolean;
  onLockToggle?: (item: NormalizedPlayerItem, nowLocked: boolean) => void;
}

/**
 * Extracts canonical primary + alternate playable positions for a player card (deduplicated,
 * with `preferredPosition` always first and `BRICK` excluded).
 */
export function getPlayablePositions(
  item: Pick<NormalizedPlayerItem, 'preferredPosition' | 'possiblePositions'>
): { primary: string; alternates: string[]; all: string[] } {
  const all: string[] = [];
  const seen = new Set<string>();
  const addPos = (raw: unknown) => {
    if (raw === null || raw === undefined) return;
    const code = normalizePositionCode(String(raw));
    if (!code || code === 'BRICK' || seen.has(code)) return;
    seen.add(code);
    all.push(code);
  };
  if (item.preferredPosition) addPos(item.preferredPosition);
  if (Array.isArray(item.possiblePositions)) {
    for (const pos of item.possiblePositions) {
      addPos(pos);
    }
  }
  return {
    primary: all[0] ?? '',
    alternates: all.slice(1),
    all,
  };
}

/**
 * Formats playable positions as compact text, e.g. `ST / LW / RW` or `GK`.
 */
export function formatPlayablePositions(
  item: Pick<NormalizedPlayerItem, 'preferredPosition' | 'possiblePositions'>
): string {
  const { all } = getPlayablePositions(item);
  return all.length > 0 ? all.join(' / ') : item.preferredPosition || '';
}

const SOURCE_TAG_LABELS: Record<CardSourceTag, string> = {
  UT: 'UT',
  TRD: 'TRD',
  SBC: 'SBC',
  OBJ: 'OBJ',
  SP: 'SP',
  EVO: 'EVO',
  DUP: 'DUP',
  STO: 'STO',
  TL: 'TL',
  HOLO: 'HOLO',
};

export type NonCommonBadgeVariant = 'rare' | 'totw' | 'icon' | 'hero' | 'special';

export interface NonCommonRarityBadge {
  label: string;
  title: string;
  variant: NonCommonBadgeVariant;
}

const KNOWN_SPECIAL_RARITY_LABELS: Record<
  number,
  { label: string; title: string; variant: NonCommonBadgeVariant }
> = {
  3: { label: 'TOTW', title: '週黑 (TOTW)', variant: 'totw' },
  5: { label: 'TOTY', title: '年度最佳 (TOTY)', variant: 'special' },
  11: { label: 'TOTS', title: '賽季最佳 (TOTS)', variant: 'special' },
  12: { label: 'ICON', title: 'Icon 傳奇', variant: 'icon' },
  16: { label: 'FUTTIES', title: 'FUTTIES', variant: 'special' },
  18: { label: 'ICON', title: 'Special Icon', variant: 'icon' },
  31: { label: 'RTTK', title: 'UWCL RTTK', variant: 'special' },
  32: { label: 'RTTF', title: 'UWCL RTTF', variant: 'special' },
  45: { label: 'POTM', title: 'UEL POTM', variant: 'special' },
  46: { label: 'RTTK', title: 'UEL RTTK', variant: 'special' },
  47: { label: 'UCL', title: 'UCL Common', variant: 'special' },
  48: { label: 'UCL★', title: 'UCL Rare', variant: 'special' },
  49: { label: 'POTM', title: 'UCL POTM', variant: 'special' },
  57: { label: 'SD', title: 'Showdown', variant: 'special' },
  58: { label: 'SD+', title: 'Showdown Upgrade', variant: 'special' },
  62: { label: 'SD', title: 'Showdown', variant: 'special' },
  63: { label: 'SD+', title: 'Showdown Upgrade', variant: 'special' },
  72: { label: 'HERO', title: 'Hero 英雄', variant: 'hero' },
  87: { label: 'FND', title: 'Squad Foundations', variant: 'special' },
  90: { label: 'MOM', title: 'Moments', variant: 'special' },
  116: { label: 'ICON', title: 'Captains Icon', variant: 'icon' },
  124: { label: 'RTTF', title: 'UCL RTTF', variant: 'special' },
  125: { label: 'RTTF', title: 'UEL RTTF', variant: 'special' },
  126: { label: 'RTTF', title: 'UECL RTTF', variant: 'special' },
  130: { label: 'HERO', title: 'Greats of the Game Hero', variant: 'hero' },
  131: { label: 'ICON', title: 'Greats of the Game Icon', variant: 'icon' },
  155: { label: 'ICON', title: 'TOTY Icon', variant: 'icon' },
};

/**
 * Returns true for EVERY non-Common card (Rare, TOTW, Promo/Special, Icon, Hero, Holo, EVO, SBC/OBJ/SP).
 */
export function isNonCommonCard(
  item: Pick<
    NormalizedPlayerItem,
    'rarityId' | 'isSpecial' | 'isIcon' | 'isHero' | 'holographic' | 'sourceTag'
  >
): boolean {
  if (item.rarityId !== 0) return true;
  if (item.isSpecial || item.isIcon || item.isHero) return true;
  if (item.holographic !== 'none') return true;
  if (
    item.sourceTag === 'EVO' ||
    item.sourceTag === 'SBC' ||
    item.sourceTag === 'OBJ' ||
    item.sourceTag === 'SP'
  ) {
    return true;
  }
  return false;
}

/**
 * Computes a high-visibility compact badge for EVERY non-Common card, or null for Common cards.
 */
export function getNonCommonRarityBadge(
  item: Pick<
    NormalizedPlayerItem,
    'rarityId' | 'rarityName' | 'isSpecial' | 'isIcon' | 'isHero' | 'holographic' | 'sourceTag'
  >
): NonCommonRarityBadge | null {
  if (!isNonCommonCard(item)) return null;

  if (item.isIcon) {
    return { label: 'ICON', title: item.rarityName || 'Icon 傳奇', variant: 'icon' };
  }
  if (item.isHero) {
    return { label: 'HERO', title: item.rarityName || 'Hero 英雄', variant: 'hero' };
  }

  const known = KNOWN_SPECIAL_RARITY_LABELS[item.rarityId];
  if (known) {
    return {
      label: known.label,
      title: item.rarityName || known.title,
      variant: known.variant,
    };
  }

  if (item.rarityId === 1 && !item.isSpecial) {
    if (item.holographic !== 'none') {
      return {
        label: item.holographic === 'pristine' ? 'HOLO★' : 'HOLO',
        title: `全息稀有卡 (${item.holographic})`,
        variant: 'special',
      };
    }
    return { label: '★RARE', title: item.rarityName || '稀有卡 (Rare)', variant: 'rare' };
  }

  if (item.sourceTag === 'EVO') {
    return { label: 'EVO', title: item.rarityName || 'Evolution 進化卡', variant: 'special' };
  }

  const cleanName = item.rarityName?.trim();
  if (cleanName && cleanName.length <= 7) {
    return {
      label: cleanName.toUpperCase(),
      title: cleanName,
      variant: 'special',
    };
  }

  return {
    label: '★SPEC',
    title: cleanName || (item.rarityId > 1 ? `特殊卡 (Rarity #${item.rarityId})` : '特殊卡 (Special)'),
    variant: 'special',
  };
}

export function calcAfterTaxPrice(price: number): number {
  if (!Number.isFinite(price) || price <= 0) return 0;
  return Math.round(price * 0.95);
}

export function getPlayerExternalLinks(
  item: Pick<NormalizedPlayerItem, 'definitionId' | 'baseId' | 'name'>
): { easySbcUrl: string; futGgUrl: string; futbinUrl: string } {
  const defId = Number(item.definitionId) || 0;
  const baseId = Number(item.baseId) || defId;
  const cleanName = String(item.name || '')
    .replace(/\s+/g, ' ')
    .trim();
  const q = encodeURIComponent(cleanName || String(defId || ''));
  return {
    easySbcUrl:
      defId > 0
        ? `https://www.easysbc.io/players/${encodeURIComponent(String(defId))}`
        : `https://www.easysbc.io/players?search=${q}`,
    futGgUrl:
      baseId > 0
        ? `https://www.fut.gg/players/${encodeURIComponent(String(baseId))}/`
        : `https://www.fut.gg/players/?search=${q}`,
    futbinUrl: `https://www.futbin.com/27/players?search=${q}`,
  };
}

function buildMetaBadgeTooltip(item: NormalizedPlayerItem, meta: DisplayMetaInfo): string {
  const posText = formatPlayablePositions(item) || (item.preferredPosition || 'CM').toUpperCase();
  const smWfPs = `SM ${item.stats.skillMoves}★ / WF ${item.stats.weakFoot}★ · PS+ ${item.stats.playStylesPlusCount}${
    item.stats.playStylesCount ? ` · PS ${item.stats.playStylesCount}` : ''
  }`;
  const relistLine =
    typeof item.relistCount === 'number' && item.relistCount > 0
      ? `轉會重掛：${item.relistCount} 次`
      : null;

  if (meta.source === 'easysbc' && !meta.isEstimated) {
    const lines = [`EasySBC 權威 Meta 評分：${meta.score.toFixed(1)} (${meta.displayTier})`];
    lines.push(`可打位置：${posText}`);
    lines.push(smWfPs);
    if (meta.bestRole) lines.push(`最佳位置角色：${meta.bestRole}`);
    if (meta.bestChemStyle) lines.push(`建議化學風格：${meta.bestChemStyle}`);
    if (typeof meta.subScore === 'number') lines.push(`後備（0 Chem）：${meta.subScore.toFixed(1)}`);
    if (relistLine) lines.push(relistLine);
    lines.push('來源：EasySBC（已本地快取 7 日）');
    return lines.join('\n');
  }
  const lines = [
    `本地估算 Meta：${meta.score} 分 (${meta.tier})`,
    `可打位置：${posText} · ${smWfPs}`,
  ];
  if (relistLine) lines.push(relistLine);
  lines.push('來源：本地加權估算（未命中 EasySBC 快取）');
  return lines.join('\n');
}

/**
 * Renders a crisp FUT.to-style native inline player info strip inside EA's Player Detail Panel
 * (SM/WF, PS+, playable positions, EasySBC role/chem, FUT.GG live price + 5% tax net, relist count,
 * quick Lock button, and 1-click links to EasySBC / FUT.GG / FUTBIN). Keeps card faces minimalist.
 */
export function renderPlayerDetailBar(
  containerEl: HTMLElement,
  item: NormalizedPlayerItem,
  ctx: CardDecorateContext
): void {
  if (!containerEl || !item) return;

  const esc = (s: string) =>
    String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const meta: DisplayMetaInfo = ctx.metaRatingService
    ? ctx.metaRatingService.getDisplayMeta(item)
    : (() => {
        const local = computeMetaBadge(item);
        return {
          tier: local.tier,
          displayTier: local.tier,
          score: local.score,
          source: 'local' as const,
          isEstimated: true,
        };
      })();

  if (ctx.metaRatingService && ctx.allowExternalMetaFetch && meta.isEstimated) {
    ctx.metaRatingService.enqueueFetch(item, true);
  }

  const locked = ctx.lockManager.isLocked(item);
  const priceInfo = ctx.priceService.getDisplayPrice(item);
  const priceText = formatCompactPrice(priceInfo.price, priceInfo.isExtinct);
  const afterTaxText =
    item.isTradeable && !priceInfo.isExtinct && priceInfo.price > 0
      ? formatCompactPrice(calcAfterTaxPrice(priceInfo.price))
      : null;
  const posText = formatPlayablePositions(item) || item.preferredPosition || '—';
  const links = getPlayerExternalLinks(item);
  const metaBadgeText =
    meta.source === 'easysbc' && !meta.isEstimated
      ? `${meta.displayTier} ${meta.score.toFixed(1)}`
      : `~${meta.tier} ${meta.score}`;

  let bar = containerEl.querySelector(':scope > .fc27e-detail-bar') as HTMLElement | null;
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'fc27e-detail-bar';
    containerEl.prepend(bar);
  }
  bar.dataset.playerDefId = String(item.definitionId);
  bar.dataset.playerItemId = String(item.id);

  const lockSvg = (isLocked: boolean) =>
    isLocked
      ? `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.2" y="7.2" width="9.6" height="6.8" rx="1.6"/><path d="M5.4 7.2V5.2a2.6 2.6 0 0 1 5.2 0v2"/></svg>`
      : `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.2" y="7.2" width="9.6" height="6.8" rx="1.6"/><path d="M5.4 7.2V5.1a2.6 2.6 0 0 1 4.8-1.3"/></svg>`;
  const extSvg = `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 3H13v3.5"/><path d="M13 3 7.5 8.5"/><path d="M11 9.2V12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h2.8"/></svg>`;

  const chips: string[] = [
    `<span class="fc27e-detail-chip" data-detail="sm-wf" title="花式技巧 / 逆足">SM ${item.stats.skillMoves}★ / WF ${item.stats.weakFoot}★</span>`,
    `<span class="fc27e-detail-chip" data-detail="ps-plus" title="PlayStyle+ 數量${
      item.playStylePlusNames?.length ? `：${esc(item.playStylePlusNames.join('、'))}` : ''
    }">PS+ ${item.stats.playStylesPlusCount}${
      item.stats.playStylesCount ? ` · PS ${item.stats.playStylesCount}` : ''
    }</span>`,
    `<span class="fc27e-detail-chip" data-detail="price" title="FUT.GG 參考價${
      afterTaxText ? `（扣除 EA 5% 交易稅實袋約 ${afterTaxText}）` : ''
    }">${priceInfo.isEstimated ? '~' : ''}${esc(priceText)}${
      afterTaxText ? ` <small>(稅後 ${esc(afterTaxText)})</small>` : ''
    }</span>`,
  ];
  if (typeof item.relistCount === 'number' && item.relistCount > 0) {
    chips.push(
      `<span class="fc27e-detail-chip is-warn" data-detail="relist">重掛 ${item.relistCount} 次</span>`
    );
  }
  if (typeof item.boughtFor === 'number' && item.boughtFor > 0) {
    chips.push(
      `<span class="fc27e-detail-chip" data-detail="bought">買入 ${esc(formatCompactPrice(item.boughtFor))}</span>`
    );
  }
  if (item.isFirstOwner) {
    chips.push(`<span class="fc27e-detail-chip is-accent" data-detail="first-owner">首任</span>`);
  }

  const roleChemText = [meta.bestRole, meta.bestChemStyle].filter(Boolean).join(' · ');

  bar.innerHTML = `
    <div class="fc27e-detail-head">
      <div class="fc27e-detail-head-main">
        <span class="fc27e-detail-meta fc27e-meta-${meta.tier.toLowerCase()}${
          meta.source === 'easysbc' && !meta.isEstimated ? ' is-verified' : ''
        }" title="${esc(buildMetaBadgeTooltip(item, meta))}">${esc(metaBadgeText)}</span>
        <span class="fc27e-detail-pos" data-detail="positions" title="可打位置">${esc(posText)}</span>
        ${
          roleChemText
            ? `<span class="fc27e-detail-role" title="EasySBC 最佳角色與化學">${esc(roleChemText)}</span>`
            : ''
        }
      </div>
      <button type="button" class="fc27e-detail-lock ${locked ? 'is-locked' : ''}" data-detail-act="lock" title="鎖定/解鎖此球員（防 SBC 誤交）">
        ${lockSvg(locked)}<span>${locked ? '已鎖定' : '鎖定'}</span>
      </button>
    </div>
    <div class="fc27e-detail-chips">${chips.join('')}</div>
    <div class="fc27e-detail-links">
      <a class="fc27e-detail-link" href="${esc(links.easySbcUrl)}" target="_blank" rel="noopener noreferrer" data-player-link="easysbc">EasySBC ${extSvg}</a>
      <a class="fc27e-detail-link" href="${esc(links.futGgUrl)}" target="_blank" rel="noopener noreferrer" data-player-link="futgg">FUT.GG ${extSvg}</a>
      <a class="fc27e-detail-link" href="${esc(links.futbinUrl)}" target="_blank" rel="noopener noreferrer" data-player-link="futbin">FUTBIN ${extSvg}</a>
    </div>
  `;

  const lockBtn = bar.querySelector('[data-detail-act="lock"]') as HTMLButtonElement | null;
  if (lockBtn) {
    lockBtn.onclick = (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
      const nowLocked = ctx.lockManager.toggleLock(item);
      renderPlayerDetailBar(containerEl, item, ctx);
      ctx.onLockToggle?.(item, nowLocked);
    };
  }
}

/**
 * Idempotently injects/updates fut.to-style Meta tier badge (EasySBC authoritative + 7d cache),
 * non-Common rarity badge, playable positions chip stack, Source+Price pill (FUT.GG R2 real
 * PS5/PC prices), and monochrome Lock button.
 */
export function decorateCardElement(
  rootEl: HTMLElement,
  item: NormalizedPlayerItem,
  ctx: CardDecorateContext
): void {
  if (!rootEl) return;

  const existingLayer = rootEl.querySelector(':scope > .fc27e-card-overlay') as HTMLElement | null;
  if (!ctx.showBadges) {
    existingLayer?.remove();
    rootEl.classList.remove('fc27e-card-host');
    return;
  }

  rootEl.classList.add('fc27e-card-host');

  const locked = ctx.lockManager.isLocked(item);
  const meta: DisplayMetaInfo = ctx.metaRatingService
    ? ctx.metaRatingService.getDisplayMeta(item)
    : (() => {
        const local = computeMetaBadge(item);
        return {
          tier: local.tier,
          displayTier: local.tier,
          score: local.score,
          source: 'local' as const,
          isEstimated: true,
        };
      })();

  if (ctx.metaRatingService && ctx.allowExternalMetaFetch && meta.isEstimated) {
    ctx.metaRatingService.enqueueFetch(item, true);
  }

  const rarityBadge = getNonCommonRarityBadge(item);
  const posInfo = getPlayablePositions(item);
  const showPositions = ctx.showPositions !== false;
  const priceInfo = ctx.priceService.getDisplayPrice(item);
  const isPrecious = priceInfo.price >= ctx.preciousThreshold && ctx.preciousThreshold > 0;
  const priceText = formatCompactPrice(priceInfo.price, priceInfo.isExtinct);
  const effectiveSourceTag: CardSourceTag =
    item.sourceTag === 'UT' && priceInfo.isSbc
      ? 'SBC'
      : item.sourceTag === 'UT' && priceInfo.isObjective
      ? 'OBJ'
      : item.sourceTag;
  const tagText = SOURCE_TAG_LABELS[effectiveSourceTag] ?? effectiveSourceTag;

  const renderSig = `${item.id}|${item.definitionId}|${item.rating}|${locked ? 1 : 0}|${meta.displayTier}|${meta.tier}|${Math.round(meta.score)}|${meta.source}|${meta.isEstimated ? 1 : 0}|${meta.bestRole ?? ''}|${rarityBadge ? `${rarityBadge.label}:${rarityBadge.variant}` : ''}|${showPositions ? posInfo.all.join(',') : '-'}|${priceInfo.price}|${priceInfo.isExtinct ? 1 : 0}|${priceInfo.source}|${priceInfo.isEstimated ? 1 : 0}|${isPrecious ? 1 : 0}|${effectiveSourceTag}|${item.isTradeable ? 1 : 0}|${item.holographic}`;
  if (existingLayer && existingLayer.dataset.fc27eSig === renderSig) {
    return;
  }

  let overlay = existingLayer;
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.className = 'fc27e-card-overlay';
    overlay.innerHTML = `
      <span class="fc27e-meta-badge"></span>
      <span class="fc27e-rarity-badge"></span>
      <button type="button" class="fc27e-lock-btn" title="鎖定/解鎖此球員（防止 SBC 誤交）" aria-label="鎖定球員"></button>
      <div class="fc27e-pos-stack"></div>
      <div class="fc27e-price-pill">
        <span class="fc27e-ut-badge"></span>
        <span class="fc27e-source-tag"></span>
        <span class="fc27e-price-val"></span>
      </div>
    `;
    rootEl.appendChild(overlay);
  }
  overlay.dataset.fc27eSig = renderSig;

  rootEl.classList.toggle('fc27e-card-locked', locked);
  rootEl.classList.toggle('fc27e-card-holo', item.holographic !== 'none');
  rootEl.classList.toggle('fc27e-card-ut', !item.isTradeable);
  rootEl.classList.toggle('fc27e-card-trd', item.isTradeable);
  rootEl.classList.toggle('fc27e-card-noncommon', Boolean(rarityBadge));
  rootEl.dataset.tradeable = item.isTradeable ? 'true' : 'false';
  rootEl.dataset.nonCommon = rarityBadge ? 'true' : 'false';
  rootEl.dataset.playablePositions = posInfo.all.join(',');

  const metaEl = overlay.querySelector('.fc27e-meta-badge') as HTMLElement;
  metaEl.textContent =
    meta.source === 'easysbc' && !meta.isEstimated
      ? `${meta.displayTier} ${Math.round(meta.score)}`
      : `~${meta.tier}`;
  metaEl.title = buildMetaBadgeTooltip(item, meta);
  metaEl.dataset.metaSource = meta.source;
  metaEl.className = `fc27e-meta-badge fc27e-meta-${meta.tier.toLowerCase()}${
    meta.source === 'easysbc' && !meta.isEstimated ? ' is-verified' : ''
  }`;

  let rarityEl = overlay.querySelector('.fc27e-rarity-badge') as HTMLElement | null;
  if (!rarityEl) {
    rarityEl = document.createElement('span');
    rarityEl.className = 'fc27e-rarity-badge';
    overlay.appendChild(rarityEl);
  }
  if (rarityBadge) {
    rarityEl.style.display = '';
    rarityEl.textContent = rarityBadge.label;
    rarityEl.title = rarityBadge.title;
    rarityEl.className = `fc27e-rarity-badge is-${rarityBadge.variant}`;
  } else {
    rarityEl.style.display = 'none';
    rarityEl.textContent = '';
    rarityEl.title = '';
  }

  const lockBtn = overlay.querySelector('.fc27e-lock-btn') as HTMLButtonElement;
  const lockFlag = locked ? '1' : '0';
  if (lockBtn.dataset.locked !== lockFlag) {
    lockBtn.dataset.locked = lockFlag;
    lockBtn.innerHTML = locked
      ? `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.2" y="7.2" width="9.6" height="6.8" rx="1.6"/><path d="M5.4 7.2V5.2a2.6 2.6 0 0 1 5.2 0v2"/></svg><span class="fc27e-sr-only">🔒</span>`
      : `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.2" y="7.2" width="9.6" height="6.8" rx="1.6"/><path d="M5.4 7.2V5.1a2.6 2.6 0 0 1 4.8-1.3"/></svg><span class="fc27e-sr-only">🔓</span>`;
  }
  lockBtn.classList.toggle('is-locked', locked);
  lockBtn.onclick = (ev) => {
    ev.stopPropagation();
    ev.preventDefault();
    const nowLocked = ctx.lockManager.toggleLock(item);
    decorateCardElement(rootEl, item, ctx);
    ctx.onLockToggle?.(item, nowLocked);
  };

  let posStackEl = overlay.querySelector('.fc27e-pos-stack') as HTMLElement | null;
  if (!posStackEl) {
    posStackEl = document.createElement('div');
    posStackEl.className = 'fc27e-pos-stack';
    overlay.appendChild(posStackEl);
  }
  if (showPositions && posInfo.all.length > 0) {
    posStackEl.style.display = '';
    const sig = posInfo.all.join(',');
    if (posStackEl.dataset.posSig !== sig) {
      posStackEl.dataset.posSig = sig;
      posStackEl.innerHTML = '';
      const visiblePositions =
        posInfo.all.length <= 4 ? posInfo.all : posInfo.all.slice(0, 3);
      visiblePositions.forEach((pos, idx) => {
        const chip = document.createElement('span');
        chip.className = `fc27e-pos-chip${idx === 0 ? ' is-primary' : ''}`;
        chip.textContent = pos;
        posStackEl!.appendChild(chip);
      });
      if (posInfo.all.length > 4) {
        const moreChip = document.createElement('span');
        moreChip.className = 'fc27e-pos-chip is-more';
        moreChip.textContent = `+${posInfo.all.length - 3}`;
        posStackEl.appendChild(moreChip);
      }
    }
    const altLabel =
      posInfo.alternates.length > 0 ? posInfo.alternates.join(' / ') : '無副位';
    const roleHint = meta.bestRole ? `\nEasySBC 最佳角色：${meta.bestRole}` : '';
    posStackEl.title = `可打位置：${posInfo.all.join(' / ')}\n主位：${posInfo.primary} · 副位：${altLabel}${roleHint}`;
  } else {
    posStackEl.style.display = 'none';
    if (posStackEl.dataset.posSig) {
      posStackEl.innerHTML = '';
      delete posStackEl.dataset.posSig;
    }
  }

  const pillEl = overlay.querySelector('.fc27e-price-pill') as HTMLElement;
  pillEl.classList.toggle('is-precious', isPrecious);

  // Explicit Tradeability badge (ALWAYS visible on every card overlay)
  const utEl = overlay.querySelector('.fc27e-ut-badge') as HTMLElement;
  if (item.isTradeable) {
    utEl.textContent = 'TRD';
    utEl.title = '可交易 (Tradeable)';
    utEl.className = 'fc27e-ut-badge is-trd';
  } else {
    utEl.textContent = '⊘UT';
    utEl.title = '不可交易 (Untradeable)';
    utEl.className = 'fc27e-ut-badge is-ut';
  }

  // Show secondary origin tag (STO / DUP / HOLO / EVO / SBC / OBJ / SP) without duplicating UT/TRD
  const tagEl = overlay.querySelector('.fc27e-source-tag') as HTMLElement;
  const showOriginTag = effectiveSourceTag !== 'UT' && effectiveSourceTag !== 'TRD';
  if (showOriginTag) {
    tagEl.style.display = '';
    tagEl.textContent = tagText;
    tagEl.className = `fc27e-source-tag fc27e-tag-${effectiveSourceTag.toLowerCase()}`;
  } else {
    tagEl.style.display = 'none';
    tagEl.textContent = '';
  }

  const priceEl = overlay.querySelector('.fc27e-price-val') as HTMLElement;
  priceEl.textContent = priceInfo.isEstimated ? `~${priceText}` : priceText;
  priceEl.title =
    priceInfo.source === 'futgg_r2'
      ? `FUT.GG 實時市價 (${ctx.priceService.getPlatform() === 'pc' ? 'PC' : 'PS5/Console'})：${
          priceInfo.isExtinct ? '絕版 (EXT)' : `${priceInfo.price.toLocaleString()} 金幣`
        }`
      : priceInfo.isEstimated
      ? '本地肥料底價估算（可喺「開包 & 設定」載入 FUT.GG 全庫實時市價）'
      : `參考市價：${priceInfo.price.toLocaleString()} 金幣`;
}
