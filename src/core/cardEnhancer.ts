import type {
  CardQuality,
  CardSourceTag,
  MetaTier,
  NormalizedPlayerItem,
} from '../types';
import { httpGetJson, safeLocalStorageGet, safeLocalStorageSet } from '../utils/env';
import type { LockManager } from './protection';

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

export interface PriceCacheEntry {
  price: number;
  isExtinct?: boolean;
  sourceTag?: CardSourceTag;
  updatedAt: number;
  platform: 'pc' | 'console';
}

const PRICE_LS_KEY = 'fc27_enhancer_prices_v1';
const PRICE_DB_NAME = 'fc27EnhancerDB';
const PRICE_STORE_NAME = 'prices';
const PRICE_TTL_MS = 30 * 60 * 1000; // 30 minutes

export class PriceService {
  private memoryCache = new Map<number, PriceCacheEntry>();
  private dbPromise: Promise<IDBDatabase | null> | null = null;
  private platform: 'pc' | 'console' = 'console';
  private initialized = false;

  public setPlatform(platform: 'pc' | 'console'): void {
    this.platform = platform;
  }

  public getPlatform(): 'pc' | 'console' {
    return this.platform;
  }

  public async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    this.loadFromLocalStorage();
    const db = await this.openDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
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
    });
  }

  private openDb(): Promise<IDBDatabase | null> {
    if (this.dbPromise) return this.dbPromise;
    if (typeof indexedDB === 'undefined') {
      this.dbPromise = Promise.resolve(null);
      return this.dbPromise;
    }
    this.dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(PRICE_DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(PRICE_STORE_NAME)) {
            db.createObjectStore(PRICE_STORE_NAME, { keyPath: 'definitionId' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return this.dbPromise;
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
    // Persist compact map in localStorage for instant Bookmarklet boot.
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
    this.openDb().then((db) => {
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
  } {
    const cached = this.getCachedPrice(item.definitionId);
    if (cached) {
      return {
        price: cached.price,
        isExtinct: Boolean(cached.isExtinct),
        isEstimated: false,
      };
    }
    if (item.marketPrice !== null && item.marketPrice > 0) {
      return {
        price: item.marketPrice,
        isExtinct: Boolean(item.isExtinct),
        isEstimated: false,
      };
    }
    return {
      price: estimateFodderFloorPrice(item.rating, item.quality, item.isSpecial),
      isExtinct: Boolean(item.isExtinct),
      isEstimated: true,
    };
  }

  /**
   * Optional remote price lookup via GM_xmlhttpRequest (Tampermonkey) or fetch (if CORS allowed).
   * Always gracefully falls back to local cache / fodder floor with zero thrown errors.
   */
  public async fetchPriceIfNeeded(
    item: NormalizedPlayerItem,
    allowNetwork = true
  ): Promise<PriceCacheEntry | null> {
    const cached = this.getCachedPrice(item.definitionId);
    if (cached) return cached;
    if (!allowNetwork) return null;

    const url = `https://www.fut.gg/api/fut/player-prices/27/?ids=${encodeURIComponent(
      String(item.definitionId)
    )}`;
    const payload = await httpGetJson<{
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
  lockManager: LockManager;
  preciousThreshold: number;
  showBadges: boolean;
  onLockToggle?: (item: NormalizedPlayerItem, nowLocked: boolean) => void;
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
  HOLO: 'HOLO',
};

export type NonCommonBadgeVariant = 'rare' | 'totw' | 'icon' | 'hero' | 'special';

export interface NonCommonRarityBadge {
  label: string;
  title: string;
  variant: NonCommonBadgeVariant;
}

const KNOWN_SPECIAL_RARITY_LABELS: Record<number, { label: string; title: string; variant: NonCommonBadgeVariant }> = {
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
  item: Pick<NormalizedPlayerItem, 'rarityId' | 'isSpecial' | 'isIcon' | 'isHero' | 'holographic' | 'sourceTag'>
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
    return {
      label: '★RARE',
      title: item.rarityName || '稀有卡 (Rare)',
      variant: 'rare',
    };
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

/**
 * Idempotently injects/updates fut.to-style Meta tier badge, non-Common rarity badge,
 * Source+Price pill, and interactive Lock toggle button onto any card DOM element.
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
  if (getComputedStyle(rootEl).position === 'static') {
    rootEl.style.position = 'relative';
  }

  const locked = ctx.lockManager.isLocked(item);
  const { tier } = computeMetaBadge(item);
  const rarityBadge = getNonCommonRarityBadge(item);
  const priceInfo = ctx.priceService.getDisplayPrice(item);
  const isPrecious = priceInfo.price >= ctx.preciousThreshold && ctx.preciousThreshold > 0;
  const priceText = formatCompactPrice(priceInfo.price, priceInfo.isExtinct);
  const tagText = SOURCE_TAG_LABELS[item.sourceTag] ?? item.sourceTag;

  let overlay = existingLayer;
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.className = 'fc27e-card-overlay';
    overlay.innerHTML = `
      <span class="fc27e-meta-badge"></span>
      <span class="fc27e-rarity-badge"></span>
      <button type="button" class="fc27e-lock-btn" title="鎖定/解鎖此球員（防止 SBC 誤交）" aria-label="鎖定球員"></button>
      <div class="fc27e-price-pill">
        <span class="fc27e-ut-badge"></span>
        <span class="fc27e-source-tag"></span>
        <span class="fc27e-price-val"></span>
      </div>
    `;
    rootEl.appendChild(overlay);
  }

  rootEl.classList.toggle('fc27e-card-locked', locked);
  rootEl.classList.toggle('fc27e-card-holo', item.holographic !== 'none');
  rootEl.classList.toggle('fc27e-card-ut', !item.isTradeable);
  rootEl.classList.toggle('fc27e-card-trd', item.isTradeable);
  rootEl.classList.toggle('fc27e-card-noncommon', Boolean(rarityBadge));
  rootEl.dataset.tradeable = item.isTradeable ? 'true' : 'false';
  rootEl.dataset.nonCommon = rarityBadge ? 'true' : 'false';

  const metaEl = overlay.querySelector('.fc27e-meta-badge') as HTMLElement;
  metaEl.textContent = tier;
  metaEl.className = `fc27e-meta-badge fc27e-meta-${tier.toLowerCase()}`;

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
  lockBtn.textContent = locked ? '🔒' : '🔓';
  lockBtn.classList.toggle('is-locked', locked);
  lockBtn.onclick = (ev) => {
    ev.stopPropagation();
    ev.preventDefault();
    const nowLocked = ctx.lockManager.toggleLock(item);
    decorateCardElement(rootEl, item, ctx);
    ctx.onLockToggle?.(item, nowLocked);
  };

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
  const showOriginTag = item.sourceTag !== 'UT' && item.sourceTag !== 'TRD';
  if (showOriginTag) {
    tagEl.style.display = '';
    tagEl.textContent = tagText;
    tagEl.className = `fc27e-source-tag fc27e-tag-${item.sourceTag.toLowerCase()}`;
  } else {
    tagEl.style.display = 'none';
    tagEl.textContent = '';
  }

  const priceEl = overlay.querySelector('.fc27e-price-val') as HTMLElement;
  priceEl.textContent = priceInfo.isEstimated ? `~${priceText}` : priceText;
}
