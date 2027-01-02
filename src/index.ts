import {
  installEAPrototypeHooks,
  isEAWebAppReady,
  RealEABridge,
  scanVisiblePackOverlay,
} from './bridge/eaBridge';
import { MockEABridge } from './bridge/mockBridge';
import { MetaRatingService, PriceService } from './core/cardEnhancer';
import { LockManager } from './core/protection';
import { SBCHubPreferencesStore, SoftbanTracker } from './core/sbcTools';
import { SBCCommunityService } from './core/sbcValueAnalyzer';
import { TemplateStore } from './core/templateEngine';
import {
  DEFAULT_SETTINGS,
  PLUGIN_VERSION,
  type CompanionBridge,
  type ConnectionStatus,
  type PluginSettings,
} from './types';
import { AppUI } from './ui/appUI';
import { PLUGIN_CSS } from './ui/styles';
import {
  ActionQueue,
  getPageWindow,
  injectStyles,
  safeLocalStorageGet,
} from './utils/env';

const SETTINGS_LS_KEY = 'fc27_enhancer_settings_v1';
const STYLE_ID = 'fc27e-styles';

function loadSettings(): PluginSettings {
  const merged: PluginSettings = {
    ...DEFAULT_SETTINGS,
    protection: { ...DEFAULT_SETTINGS.protection },
  };
  const raw = safeLocalStorageGet(SETTINGS_LS_KEY);
  if (!raw) return merged;
  try {
    const parsed = JSON.parse(raw) as Partial<PluginSettings>;
    if (parsed.protection && typeof parsed.protection === 'object') {
      merged.protection = { ...merged.protection, ...parsed.protection };
    }
    if (typeof parsed.showCardBadges === 'boolean') merged.showCardBadges = parsed.showCardBadges;
    if (typeof parsed.showCardPositions === 'boolean') {
      merged.showCardPositions = parsed.showCardPositions;
    }
    if (typeof parsed.enableNativeNav === 'boolean') {
      merged.enableNativeNav = parsed.enableNativeNav;
    }
    if (typeof parsed.hideFabWhenNativeNav === 'boolean') {
      merged.hideFabWhenNativeNav = parsed.hideFabWhenNativeNav;
    }
    if (typeof parsed.enableHeaderSbcActions === 'boolean') {
      merged.enableHeaderSbcActions = parsed.enableHeaderSbcActions;
    }
    if (typeof parsed.enableSbcHubToolbar === 'boolean') {
      merged.enableSbcHubToolbar = parsed.enableSbcHubToolbar;
    }
    if (typeof parsed.enablePlayerDetailBar === 'boolean') {
      merged.enablePlayerDetailBar = parsed.enablePlayerDetailBar;
    }
    if (typeof parsed.enableKeyboardShortcuts === 'boolean') {
      merged.enableKeyboardShortcuts = parsed.enableKeyboardShortcuts;
    }
    if (typeof parsed.autoFetchPrices === 'boolean') {
      merged.autoFetchPrices = parsed.autoFetchPrices;
    }
    if (typeof parsed.autoFetchMetaRatings === 'boolean') {
      merged.autoFetchMetaRatings = parsed.autoFetchMetaRatings;
    }
    if (typeof parsed.autoFetchSbcCommunity === 'boolean') {
      merged.autoFetchSbcCommunity = parsed.autoFetchSbcCommunity;
    }
    if (parsed.pricePlatform === 'pc' || parsed.pricePlatform === 'console') {
      merged.pricePlatform = parsed.pricePlatform;
    }
    if (typeof parsed.autoRefreshPool === 'boolean') {
      merged.autoRefreshPool = parsed.autoRefreshPool;
    }
    if (
      parsed.defaultSbcPlan === 'min_streamlined_cost' ||
      parsed.defaultSbcPlan === 'balanced' ||
      parsed.defaultSbcPlan === 'transfer_first' ||
      parsed.defaultSbcPlan === 'storage_only' ||
      parsed.defaultSbcPlan === 'no_storage' ||
      parsed.defaultSbcPlan === 'untradeable_only' ||
      parsed.defaultSbcPlan === 'tradeable_only'
    ) {
      merged.defaultSbcPlan = parsed.defaultSbcPlan;
    }
    if (typeof parsed.preferStorageAndDuplicates === 'boolean') {
      merged.preferStorageAndDuplicates = parsed.preferStorageAndDuplicates;
    }
    if (typeof parsed.preferTransferList === 'boolean') {
      merged.preferTransferList = parsed.preferTransferList;
    }
    if (typeof parsed.autoReturnTransferDuplicatesAfterSubmit === 'boolean') {
      merged.autoReturnTransferDuplicatesAfterSubmit = parsed.autoReturnTransferDuplicatesAfterSubmit;
    }
    if (typeof parsed.skipPackAnimation === 'boolean') {
      merged.skipPackAnimation = parsed.skipPackAnimation;
    }
    if (typeof parsed.skipPackAnimationKeepMinOvr === 'number' && Number.isFinite(parsed.skipPackAnimationKeepMinOvr)) {
      merged.skipPackAnimationKeepMinOvr = Math.max(0, Math.min(99, Math.round(parsed.skipPackAnimationKeepMinOvr)));
    }
    if (typeof parsed.rateLimitMinDelayMs === 'number') {
      merged.rateLimitMinDelayMs = parsed.rateLimitMinDelayMs;
    }
    if (typeof parsed.rateLimitMaxDelayMs === 'number') {
      merged.rateLimitMaxDelayMs = parsed.rateLimitMaxDelayMs;
    }
    if (typeof parsed.rateLimitMaxPerMinute === 'number') {
      merged.rateLimitMaxPerMinute = parsed.rateLimitMaxPerMinute;
    }
  } catch {
    // Keep defaults on corrupted JSON.
  }
  return merged;
}

export interface EnhancerInstance {
  version: string;
  bridge: CompanionBridge;
  lockManager: LockManager;
  priceService: PriceService;
  metaRatingService: MetaRatingService;
  sbcCommunityService: SBCCommunityService;
  softbanTracker: SoftbanTracker;
  sbcHubPrefs: SBCHubPreferencesStore;
  templateStore: TemplateStore;
  actionQueue: ActionQueue;
  settings: PluginSettings;
  ui: AppUI;
  unmount: () => void;
  reload: () => EnhancerInstance;
}

export function bootstrapEnhancer(options: { forceMock?: boolean; customBridge?: CompanionBridge } = {}): EnhancerInstance {
  const pw = getPageWindow();

  // Idempotent teardown if clicked multiple times via Bookmarklet or hot-reloaded
  if (pw.__FC27_ENHANCER__?.unmount) {
    try {
      pw.__FC27_ENHANCER__.unmount();
    } catch {
      // ignore teardown errors
    }
  }

  injectStyles(STYLE_ID, PLUGIN_CSS);

  const settings = loadSettings();
  const lockManager = new LockManager(true);
  const priceService = new PriceService({ platform: settings.pricePlatform });
  const metaRatingService = new MetaRatingService();
  const sbcCommunityService = new SBCCommunityService();
  const softbanTracker = new SoftbanTracker(true);
  const sbcHubPrefs = new SBCHubPreferencesStore(true);
  const templateStore = new TemplateStore(true);
  const actionQueue = new ActionQueue({
    minDelayMs: settings.rateLimitMinDelayMs,
    maxDelayMs: settings.rateLimitMaxDelayMs,
    maxPerMinute: settings.rateLimitMaxPerMinute,
  });

  const explicitMock = Boolean(options.forceMock || pw.__FC27_FORCE_MOCK__);
  const eaReadyAtBoot = isEAWebAppReady(pw);
  const useMock = Boolean(explicitMock || (!options.customBridge && !eaReadyAtBoot));
  const bridge: CompanionBridge =
    options.customBridge ?? (useMock ? new MockEABridge() : new RealEABridge());
  const initialConnectionStatus: ConnectionStatus = bridge.isMock
    ? 'sandbox'
    : options.customBridge || eaReadyAtBoot
    ? 'live'
    : 'disconnected';

  void priceService.init().then(() => {
    if (!bridge.isMock && settings.autoFetchPrices) {
      void priceService.syncFromFutggR2(false);
    }
  });
  void metaRatingService.init();

  if (bridge.isMock) {
    const now = Date.now();
    sbcCommunityService.setRatings(
      [
        {
          setId: 'mock-84x5',
          name: '84+ x5 Upgrade',
          slug: '84-x5-upgrade',
          rewardDefIds: [],
          upVotes: 412,
          downVotes: 56,
          totalVotes: 468,
          upvotePct: 88,
          psPrice: 28500,
          pcPrice: 29800,
          easySbcUrl: 'https://www.easysbc.io/sbc',
          source: 'easysbc',
          updatedAt: now,
        },
        {
          setId: 'mock-club-puzzle',
          name: '基礎進階挑戰',
          slug: 'club-puzzle',
          rewardDefIds: [],
          upVotes: 128,
          downVotes: 72,
          totalVotes: 200,
          upvotePct: 64,
          psPrice: 14500,
          pcPrice: 15200,
          easySbcUrl: 'https://www.easysbc.io/sbc',
          source: 'easysbc',
          updatedAt: now,
        },
        {
          setId: 'mock-potm-saka',
          name: 'Premier League POTM Saka',
          slug: 'potm-saka',
          rewardDefIds: [99001],
          upVotes: 684,
          downVotes: 68,
          totalVotes: 752,
          upvotePct: 91,
          psPrice: 185000,
          pcPrice: 192000,
          rewardMetaScore: 91.2,
          easySbcUrl: 'https://www.easysbc.io/sbc',
          source: 'easysbc',
          updatedAt: now,
        },
      ],
      now,
      false
    );
  } else {
    sbcCommunityService.init();
    if (settings.autoFetchSbcCommunity) {
      void sbcCommunityService.syncFromEasySBC(false);
    }
  }

  const ui = new AppUI({
    bridge,
    lockManager,
    priceService,
    metaRatingService,
    sbcCommunityService,
    softbanTracker,
    sbcHubPrefs,
    templateStore,
    actionQueue,
    settings,
    initialConnectionStatus,
    onHotReload: () => {
      const next = bootstrapEnhancer(options);
      next.ui.openDrawer();
    },
    onStateChange: () => {
      try {
        pw.__FC27_ENHANCER_ON_CHANGE__?.();
      } catch {
        // ignore
      }
    },
  });

  ui.mount();

  let hookRetryTimer: ReturnType<typeof setInterval> | null = null;
  let eaWaitTimer: ReturnType<typeof setInterval> | null = null;
  let liveHealthTimer: ReturnType<typeof setInterval> | null = null;
  let domScanTimer: ReturnType<typeof setTimeout> | null = null;
  let domObserver: MutationObserver | null = null;

  if (bridge.isMock && !explicitMock && !options.customBridge) {
    // Loaded on EA page before login/boot finished: stay orange in Sandbox standby until FC 27 UT is genuinely ready, then auto-upgrade to LIVE green!
    eaWaitTimer = setInterval(() => {
      if (isEAWebAppReady(pw)) {
        if (eaWaitTimer) {
          clearInterval(eaWaitTimer);
          eaWaitTimer = null;
        }
        const wasOpen = ui.isDrawerOpen();
        const upgraded = bootstrapEnhancer(options);
        if (wasOpen) upgraded.ui.openDrawer();
        upgraded.ui.showToast('🟢 已連線至 FC 27 Web App（已自動切換為 LIVE 模式）', 'success');
      }
    }, 1500);
  }

  if (!bridge.isMock) {
    const handlersRef = {
      current: {
        onRenderCard: (rootEl: HTMLElement, item: import('./types').NormalizedPlayerItem) =>
          ui.decorateCard(rootEl, item),
        onSBCPanelReady: (containerEl: HTMLElement) => ui.injectInlineSBCBar(containerEl),
        onSBCSquadUpdated: (ratings: number[]) => ui.updateLiveSquadRatings(ratings),
        onSBCHubReady: (containerEl: HTMLElement) => ui.injectSBCHubToolbar(containerEl),
        onPlayerDetailReady: (
          containerEl: HTMLElement,
          item: import('./types').NormalizedPlayerItem
        ) => ui.decoratePlayerDetail(containerEl, item),
        onPackResultsReady: (
          containerEl: HTMLElement,
          stats?: { totalCount?: number; duplicateCount?: number; hasItems: boolean }
        ) => ui.injectInlinePackBar(containerEl, stats),
        onRenderSBCTile: (rootEl: HTMLElement, setSummary: import('./types').SBCSetSummary) =>
          ui.decorateSBCTile(rootEl, setSummary),
        onPoolMutated: (ev: import('./types').PoolMutationEvent) => ui.handlePoolMutated(ev),
        getPackAnimationConfig: () => ({
          skipPackAnimation: settings.skipPackAnimation,
          skipPackAnimationKeepMinOvr: settings.skipPackAnimationKeepMinOvr,
        }),
      },
    };
    installEAPrototypeHooks(handlersRef);

    let allHooksInstalled = false;
    const checkAllHooksReady = () =>
      Boolean(
        pw.services?.SBC &&
          pw.services?.Item &&
          pw.UTSBCSetTileView?.prototype &&
          pw.UTUnassignedItemsView?.prototype &&
          pw.UTStoreRevealModalListView?.prototype &&
          pw.UTPackAnimationView?.prototype &&
          pw.UTPackAnimationViewController?.prototype &&
          (pw.services?.Store || pw.UTStorePackEntity?.prototype)
      );
    allHooksInstalled = checkAllHooksReady();

    if (!options.customBridge) {
      liveHealthTimer = setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) return;
        ui.setConnectionStatus(isEAWebAppReady(pw) ? 'live' : 'disconnected');
        ui.syncNativeNav();
        void ui.syncNativeHeaderSbcActions({ lightweight: true });
      }, 10000);
    }

    // Re-apply idempotent hooks briefly in case Store/Pack/SBC views finish lazy-loading
    let attempts = 0;
    hookRetryTimer = setInterval(() => {
      attempts += 1;
      installEAPrototypeHooks(handlersRef);
      ui.syncNativeNav();
      void ui.syncNativeHeaderSbcActions({ lightweight: true });
      if (!options.customBridge) {
        ui.setConnectionStatus(isEAWebAppReady(pw) ? 'live' : 'disconnected');
      }
      allHooksInstalled = checkAllHooksReady();
      if (allHooksInstalled || attempts >= 10) {
        if (hookRetryTimer) clearInterval(hookRetryTimer);
        hookRetryTimer = null;
      }
    }, 2500);

    // Throttled passive DOM observer: catches lazy-loaded EA Nav / Header / Pack Reveal / Unassigned / SBC screens
    // without running expensive querySelector or controller walks during card list scrolling on mobile.
    if (typeof MutationObserver !== 'undefined' && document.body) {
      let pendingPackScan = false;
      const STRUCTURAL_CLS_RE =
        /(?:ut-navigation-container|ut-navigation-bar|ut-tab-bar|ut-store-reveal|ut-unassigned|ut-sbc-|ut-one-click-sbc|ut-streamlined-sbc|pack-reveal|ea-dialog-view|view-modal-container)/i;
      const PACK_CLS_RE = /(?:ut-store-reveal|ut-unassigned|pack-reveal|ea-dialog-view|view-modal-container)/i;
      const CARD_LEAF_CLS_RE = /(?:listFUTItem|ut-item-view|entityContainer|fc27e-)/;

      const scheduleScan = (needsPackScan = false) => {
        if (needsPackScan) pendingPackScan = true;
        if (domScanTimer) return;
        domScanTimer = setTimeout(() => {
          const runPackScan = pendingPackScan;
          pendingPackScan = false;
          domScanTimer = null;
          try {
            if (!allHooksInstalled) {
              installEAPrototypeHooks(handlersRef);
              allHooksInstalled = checkAllHooksReady();
            }
            ui.syncNativeNav();
            void ui.syncNativeHeaderSbcActions();
            if (
              runPackScan ||
              pw.__FC27E_LAST_REVEAL_VIEW__ ||
              document.querySelector(
                '.ut-store-reveal-modal-list-view, .ut-unassigned-items-view, .ut-unassigned-view'
              )
            ) {
              scanVisiblePackOverlay(handlersRef.current);
            }
          } catch {
            // ignore
          }
        }, 500);
      };

      domObserver = new MutationObserver((mutations) => {
        // If both a structural scan and pack scan are already queued, skip all inspection for this burst!
        if (domScanTimer && pendingPackScan) return;
        for (const m of mutations) {
          if (m.addedNodes.length === 0) continue;
          const targetEl = m.target as HTMLElement | null;
          const targetCls = typeof targetEl?.className === 'string' ? targetEl.className : '';
          if (
            targetCls &&
            (targetCls.includes('fc27e-') ||
              targetCls.includes('ut-item-view') ||
              targetCls.includes('listFUTItem'))
          ) {
            continue;
          }
          for (let i = 0; i < m.addedNodes.length; i++) {
            const node = m.addedNodes[i];
            if (node.nodeType !== 1) continue;
            const el = node as HTMLElement;
            const cls = typeof el.className === 'string' ? el.className : '';
            if (
              el.id === 'fc27e-drawer' ||
              el.id === 'fc27e-fab' ||
              CARD_LEAF_CLS_RE.test(cls)
            ) {
              continue;
            }
            if (STRUCTURAL_CLS_RE.test(cls)) {
              scheduleScan(PACK_CLS_RE.test(cls));
              if (pendingPackScan) return;
              continue;
            }
            if (el.childElementCount === 0) continue;
            const matched = el.querySelector?.(
              '.ut-tab-bar, .ut-navigation-bar-view, .ut-store-reveal-modal-list-view, .ut-unassigned-view, .ut-unassigned-items-view'
            );
            if (matched) {
              const mCls = typeof matched.className === 'string' ? matched.className : '';
              scheduleScan(PACK_CLS_RE.test(mCls));
              if (pendingPackScan) return;
            }
          }
        }
      });
      domObserver.observe(document.body, { childList: true, subtree: true });
    }
  }

  const instance: EnhancerInstance = {
    version: PLUGIN_VERSION,
    bridge,
    lockManager,
    priceService,
    metaRatingService,
    sbcCommunityService,
    softbanTracker,
    sbcHubPrefs,
    templateStore,
    actionQueue,
    settings,
    ui,
    unmount: () => {
      if (hookRetryTimer) {
        clearInterval(hookRetryTimer);
        hookRetryTimer = null;
      }
      if (eaWaitTimer) {
        clearInterval(eaWaitTimer);
        eaWaitTimer = null;
      }
      if (liveHealthTimer) {
        clearInterval(liveHealthTimer);
        liveHealthTimer = null;
      }
      if (domScanTimer) {
        clearTimeout(domScanTimer);
        domScanTimer = null;
      }
      if (domObserver) {
        domObserver.disconnect();
        domObserver = null;
      }
      actionQueue.abort();
      ui.unmount();
    },
    reload: () => bootstrapEnhancer(options),
  };

  pw.__FC27_ENHANCER__ = instance;
  return instance;
}

// Auto-mount when loaded directly in browser (Userscript / Bookmarklet / Sandbox)
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const start = () => {
    const pw = getPageWindow();
    if (!pw.__FC27_DISABLE_AUTO_MOUNT__) {
      bootstrapEnhancer();
    }
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
}
