import {
  computeMetaBadge,
  decorateCardElement,
  formatCompactPrice,
  formatPlayablePositions,
  getNonCommonRarityBadge,
  renderPlayerDetailBar,
  type MetaRatingService,
  type PriceService,
} from '../core/cardEnhancer';
import { calcSquadRatingDecimal, calcStreamlinedItemScore } from '../core/eaMath';
import {
  analyzeFodderInventory,
  type FodderRarityFilter,
} from '../core/fodderAnalyzer';
import {
  executeUnassignedPlan,
  planUnassignedActions,
} from '../core/packDuplicateTools';
import { getProtectionReason, type LockManager } from '../core/protection';
import {
  buildStreamlinedResultFromItems,
  findStreamlinedItemReplacements,
  solveStreamlinedSBC,
  solveStreamlinedSBCPlansAsync,
} from '../core/sbcSolverStreamlined';
import {
  buildTraditionalResultFromSquad,
  countTransferListSlotsFreed,
  findTraditionalSlotReplacements,
  getTraditionalPlanPolicy,
  solveTraditionalSBCAsync,
  solveTraditionalSBCPlansAsync,
} from '../core/sbcSolverTraditional';
import { SBCHubPreferencesStore, SoftbanTracker } from '../core/sbcTools';
import {
  evaluateSBCChallengeValue,
  evaluateSBCSetTileValue,
  extractRewardDefIds,
  type SBCCommunityService,
} from '../core/sbcValueAnalyzer';
import {
  applyTemplate,
  formatTemplateRecipe,
  parseTemplateRecipe,
  type TemplateStore,
} from '../core/templateEngine';
import {
  PLUGIN_VERSION,
  REPO_HOMEPAGE_URL,
  USERSCRIPT_DOWNLOAD_URL,
  type CompanionBridge,
  type ConnectionStatus,
  type InventoryProgress,
  type NormalizedPlayerItem,
  type PluginSettings,
  type PoolMutationEvent,
  type SBCChallenge,
  type SBCHubSortMode,
  type SBCPlanId,
  type SBCSetSummary,
  type SBCTemplate,
  type SBCValueAssessment,
  type SquadDecimalRating,
  type StreamlinedSBCChallenge,
  type StreamlinedSBCPlan,
  type StreamlinedSolveResult,
  type TemplateRarityFilter,
  type TraditionalSBCChallenge,
  type TraditionalSBCPlan,
  type TraditionalSolveResult,
} from '../types';
import { type ActionQueue, safeLocalStorageSet } from '../utils/env';

export type DrawerTab = 'sbc' | 'templates' | 'locks' | 'fodder' | 'pack';

type LiveStage = 'pool' | 'solve' | 'save' | 'pack' | 'done' | 'warning' | 'error';

interface LiveStatusState {
  visible: boolean;
  active: boolean;
  stage: LiveStage;
  message: string;
  percent: number | null;
  startedAt: number;
}

const STAGE_LABELS: Record<LiveStage, string> = {
  pool: '讀卡池',
  solve: '求解中',
  save: '寫入 EA',
  pack: '整理中',
  done: '完成',
  warning: '提示',
  error: '錯誤',
};

/** Crisp monochrome geometric SVGs matching EA FC 27 Web App native iconography */
const UI_ICONS = {
  navLogo: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2.5 21 7.6 21 16.4 12 21.5 3 16.4 3 7.6 12 2.5"/><path d="M13 6.8 8.8 12.6h3.4l-1.2 4.6 4.2-5.8h-3.4L13 6.8Z" fill="currentColor" stroke="none"/></svg>`,
  brandMark: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2.5 21 7.6 21 16.4 12 21.5 3 16.4 3 7.6 12 2.5"/><path d="M13 6.8 8.8 12.6h3.4l-1.2 4.6 4.2-5.8h-3.4L13 6.8Z" fill="currentColor" stroke="none"/></svg>`,
  backChevron: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>`,
  bolt: `<svg class="fc27e-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.2 1.8 3.6 9h4.1l-.9 5.2L12.4 7H8.3l.9-5.2Z"/></svg>`,
  layers: `<svg class="fc27e-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m8 2 6 3.2L8 8.4 2 5.2 8 2Z"/><path d="m2 8.4 6 3.2 6-3.2"/><path d="m2 11.4 6 3.2 6-3.2"/></svg>`,
  doc: `<svg class="fc27e-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="2.2" width="10" height="11.6" rx="1.6"/><path d="M5.6 6h4.8M5.6 8.8h4.8M5.6 11.4h3"/></svg>`,
  pin: `<svg class="fc27e-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 2.5h5l-.8 4 2 2H4.3l2-2-.8-4Z"/><path d="M8 8.5v5"/></svg>`,
  inbox: `<svg class="fc27e-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 9.5h3.2l1 1.6h2.6l1-1.6h3.2"/><path d="M3.5 3.5h9l1 6v3.2a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V9.5l1-6Z"/></svg>`,
  trash: `<svg class="fc27e-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5h10M6.2 4.5V3.1a.9.9 0 0 1 .9-.9h1.8a.9.9 0 0 1 .9.9v1.4"/><path d="M4.5 4.5l.6 8.5a1 1 0 0 0 1 .9h3.8a1 1 0 0 0 1-.9l.6-8.5"/></svg>`,
  sliders: `<svg class="fc27e-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11"/><circle cx="5.5" cy="4.5" r="1.4" fill="currentColor"/><circle cx="10.5" cy="8" r="1.4" fill="currentColor"/><circle cx="6.5" cy="11.5" r="1.4" fill="currentColor"/></svg>`,
  pack: `<svg class="fc27e-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="2.2" width="10" height="11.6" rx="1.6"/><path d="M3 6.2h10"/><path d="M6.4 9.5h3.2"/></svg>`,
  check: `<svg class="fc27e-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3.5 8.3 3 3 6-6.2"/></svg>`,
  stop: `<svg class="fc27e-ico" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="4" y="4" width="8" height="8" rx="1.2"/></svg>`,
  refresh: `<svg class="fc27e-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 8a5 5 0 1 1-1.3-3.4"/><path d="M13 2.8v2.7h-2.7"/></svg>`,
  close: `<svg class="fc27e-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg>`,
  shield: `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.2 13 4.2v3.6c0 3.1-2.1 5.2-5 6.2-2.9-1-5-3.1-5-6.2V4.2L8 2.2Z"/></svg>`,
  star: `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="m8 2.2 1.8 3.6 4 .6-2.9 2.8.7 4L8 11.3l-3.6 1.9.7-4-2.9-2.8 4-.6L8 2.2Z"/></svg>`,
  repeat: `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.5 2.8 13.5 4.8l-2 2"/><path d="M3 7.5V6.2a1.4 1.4 0 0 1 1.4-1.4h9.1"/><path d="M4.5 13.2 2.5 11.2l2-2"/><path d="M13 8.5v1.3a1.4 1.4 0 0 1-1.4 1.4H2.5"/></svg>`,
  eyeOff: `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 2.5 13.5 13.5"/><path d="M6.4 6.5a2.2 2.2 0 0 0 3.1 3.1"/><path d="M3.2 5.4A7.6 7.6 0 0 0 1.8 8c1.1 2.2 3.4 3.8 6.2 3.8 1.2 0 2.3-.3 3.2-.8"/><path d="M6.5 4.4A6.7 6.7 0 0 1 8 4.2c2.8 0 5.1 1.6 6.2 3.8a7.4 7.4 0 0 1-1.3 1.9"/></svg>`,
  eye: `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.8 8C2.9 5.8 5.2 4.2 8 4.2s5.1 1.6 6.2 3.8c-1.1 2.2-3.4 3.8-6.2 3.8S2.9 10.2 1.8 8Z"/><circle cx="8" cy="8" r="2"/></svg>`,
  starFilled: `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" aria-hidden="true"><path d="m8 2.2 1.8 3.6 4 .6-2.9 2.8.7 4L8 11.3l-3.6 1.9.7-4-2.9-2.8 4-.6L8 2.2Z"/></svg>`,
  diamond: `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.2 2.8h7.6L14 6.2 8 13.4 2 6.2l2.2-3.4Z"/><path d="M2 6.2h12"/></svg>`,
  trophy: `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 2.6h6v4.1a3 3 0 0 1-6 0V2.6Z"/><path d="M5 3.8H2.8v1.5A2.2 2.2 0 0 0 5 7.5"/><path d="M11 3.8h2.2v1.5A2.2 2.2 0 0 1 11 7.5"/><path d="M8 9.7v3.1M5.5 13.2h5"/></svg>`,
  archive: `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.2" y="2.8" width="11.6" height="3.2" rx="0.8"/><path d="M3.4 6v6.5a1 1 0 0 0 1 1h7.2a1 1 0 0 0 1-1V6"/><path d="M6.4 9h3.2"/></svg>`,
  home: `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.4 7.5 8 2.8l5.6 4.7"/><path d="M4 6.5v6.5h8V6.5"/></svg>`,
  ban: `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M4.2 4.2 11.8 11.8"/></svg>`,
  coin: `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M8 5v6M6.4 6.5h2.6a1 1 0 0 1 0 2H7a1 1 0 0 0 0 2h2.6"/></svg>`,
  upload: `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 10.5V3"/><path d="m5 5.8 3-3 3 3"/><path d="M2.8 11v1.5a1 1 0 0 0 1 1h8.4a1 1 0 0 0 1-1V11"/></svg>`,
  swap: `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 3.2 13.4 5.6 11 8"/><path d="M2.6 5.6h10.8"/><path d="M5 12.8 2.6 10.4 5 8"/><path d="M13.4 10.4H2.6"/></svg>`,
  lock: `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.2" y="7.2" width="9.6" height="6.8" rx="1.4"/><path d="M5.4 7.2V5.2a2.6 2.6 0 0 1 5.2 0v2"/></svg>`,
  unlock: `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.2" y="7.2" width="9.6" height="6.8" rx="1.4"/><path d="M5.4 7.2V5.1a2.6 2.6 0 0 1 4.8-1.3"/></svg>`,
  thumbUp: `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.2 7.2V13H3a.8.8 0 0 1-.8-.8V8a.8.8 0 0 1 .8-.8h2.2Zm0 0L7.8 2.6a1.4 1.4 0 0 1 2.2 1.2l-.5 2.4h2.9a1.2 1.2 0 0 1 1.2 1.4l-.8 4.2a1.4 1.4 0 0 1-1.4 1.2H5.2"/></svg>`,
  thumbDown: `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.2 8.8V3H3a.8.8 0 0 0-.8.8V8a.8.8 0 0 0 .8.8h2.2Zm0 0 2.6 4.6a1.4 1.4 0 0 0 2.2-1.2l-.5-2.4h2.9a1.2 1.2 0 0 0 1.2-1.4l-.8-4.2A1.4 1.4 0 0 0 11.4 3H5.2"/></svg>`,
  ext: `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 3H13v3.5"/><path d="M13 3 7.5 8.5"/><path d="M11 9.2V12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h2.8"/></svg>`,
  gamepad: `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4.5" width="12" height="7" rx="3"/><path d="M5.2 6.8v2.4M4 8h2.4"/><circle cx="10.8" cy="7.4" r="0.6" fill="currentColor"/><circle cx="11.8" cy="8.6" r="0.6" fill="currentColor"/></svg>`,
  monitor: `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="2.8" width="12" height="8.2" rx="1.2"/><path d="M5.5 13.4h5M8 11v2.4"/></svg>`,
};

const SBC_PLAN_CHOICES: Array<{ id: SBCPlanId; label: string }> = [
  { id: 'min_streamlined_cost', label: '最平 Streamlined 成本（推薦）' },
  { id: 'balanced', label: '綜合最優' },
  { id: 'transfer_first', label: '優先清轉會' },
  { id: 'storage_only', label: '全 SBC 倉庫' },
  { id: 'no_storage', label: '無 SBC 倉庫' },
  { id: 'untradeable_only', label: '全不可交易' },
  { id: 'tradeable_only', label: '全可交易' },
];

function renderPlanIcon(planId: SBCPlanId): string {
  switch (planId) {
    case 'min_streamlined_cost':
      return UI_ICONS.diamond;
    case 'balanced':
      return UI_ICONS.trophy;
    case 'transfer_first':
      return UI_ICONS.upload;
    case 'storage_only':
      return UI_ICONS.archive;
    case 'no_storage':
      return UI_ICONS.home;
    case 'untradeable_only':
      return UI_ICONS.ban;
    case 'tradeable_only':
      return UI_ICONS.coin;
    default:
      return UI_ICONS.bolt;
  }
}

const SETTINGS_LS_KEY = 'fc27_enhancer_settings_v1';

export interface AutoRefreshTimings {
  sbcSubmitMs: number;
  packOpenMs: number;
  itemMoveMs: number;
  minGapMs: number;
}

const DEFAULT_AUTO_REFRESH_TIMINGS: AutoRefreshTimings = {
  sbcSubmitMs: 1200,
  packOpenMs: 1400,
  itemMoveMs: 1400,
  minGapMs: 4500,
};

export interface AppUIDeps {
  bridge: CompanionBridge;
  lockManager: LockManager;
  priceService: PriceService;
  metaRatingService?: MetaRatingService;
  sbcCommunityService?: SBCCommunityService;
  softbanTracker?: SoftbanTracker;
  sbcHubPrefs?: SBCHubPreferencesStore;
  templateStore: TemplateStore;
  actionQueue: ActionQueue;
  settings: PluginSettings;
  initialConnectionStatus?: ConnectionStatus;
  autoRefreshTimings?: Partial<AutoRefreshTimings>;
  onHotReload?: () => void;
  onStateChange?: () => void;
}

export class AppUI {
  private fab: HTMLButtonElement | null = null;
  private drawer: HTMLDivElement | null = null;
  private nativeNavBtn: HTMLButtonElement | null = null;
  private nativeNavClickHandler: ((e: Event) => void) | null = null;
  private isNativeWorkspaceMode = false;
  private softbanTracker: SoftbanTracker;
  private sbcHubPrefs: SBCHubPreferencesStore;
  private liveDecimalRating: SquadDecimalRating | null = null;
  private inlineBindOpen = false;
  private pendingReturnTlDefIds = new Set<number>();
  private postSubmitTlTimer: ReturnType<typeof setTimeout> | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private elapsedTimer: ReturnType<typeof setInterval> | null = null;
  private liveFadeTimer: ReturnType<typeof setTimeout> | null = null;
  private autoRefreshTimer: ReturnType<typeof setTimeout> | null = null;
  private cardsByDefId = new Map<number, Set<HTMLElement>>();
  private detailsByDefId = new Map<number, Set<HTMLElement>>();
  private lastNavTabBar: HTMLElement | null = null;
  private lastNavViewportKey = '';
  private autoRefreshTimings: AutoRefreshTimings;
  private connectionStatus: ConnectionStatus;
  private mounted = false;
  private activeTab: DrawerTab = 'sbc';
  private isOpen = false;
  private busy = false;
  private autoRefreshInFlight = false;
  private lastPoolRefreshAt = 0;
  private lastPoolCount: number | null = null;
  private poolStale = false;
  private solvedChallengeId: string | null = null;
  private lastTradResult: TraditionalSolveResult | null = null;
  private lastStreamResult: StreamlinedSolveResult | null = null;
  private tradPlans: TraditionalSBCPlan[] = [];
  private streamPlans: StreamlinedSBCPlan[] = [];
  private selectedPlanId: SBCPlanId = 'min_streamlined_cost';
  private lastSolvePool: NormalizedPlayerItem[] = [];
  private lastSolveActiveIds = new Set<number>();
  private slotSwapHistory = new Map<number, Set<number>>();
  private excludedSwapIds = new Set<number>();
  private openSwapPickerSlot: number | null = null;
  private statusText = '';
  private keyHandler: ((e: KeyboardEvent) => void) | null = null;
  private resizeHandler: (() => void) | null = null;
  private packBarCaptureHandler: ((e: Event) => void) | null = null;
  private lastPackBarAct = '';
  private lastPackBarEventType = '';
  private lastPackBarActAt = 0;
  private lastNavToggleAt = 0;
  private lastNavToggleEventType = '';
  private unsubscribeLock: (() => void) | null = null;
  private unsubscribePrices: (() => void) | null = null;
  private unsubscribeMeta: (() => void) | null = null;
  private unsubscribeSbcCommunity: (() => void) | null = null;
  private unsubscribeSoftban: (() => void) | null = null;
  private unsubscribeSbcHub: (() => void) | null = null;
  private unsubscribeTemplates: (() => void) | null = null;
  private decoratedCards = new WeakMap<HTMLElement, NormalizedPlayerItem>();
  private decoratedSbcTiles = new WeakMap<HTMLElement, SBCSetSummary>();
  private decoratedSbcTileMeta = new WeakMap<
    HTMLElement,
    { summary: SBCSetSummary; assessment: SBCValueAssessment }
  >();
  private decoratedDetailPanels = new WeakMap<HTMLElement, NormalizedPlayerItem>();
  private fodderRarityFilter: FodderRarityFilter = 'standard_gsb';
  private lockSearch = '';
  private liveStatus: LiveStatusState = {
    visible: false,
    active: false,
    stage: 'done',
    message: '',
    percent: null,
    startedAt: 0,
  };

  constructor(private deps: AppUIDeps) {
    this.autoRefreshTimings = {
      ...DEFAULT_AUTO_REFRESH_TIMINGS,
      ...(deps.autoRefreshTimings ?? {}),
    };
    this.connectionStatus =
      deps.initialConnectionStatus ?? (deps.bridge.isMock ? 'sandbox' : 'live');
    this.softbanTracker = deps.softbanTracker ?? new SoftbanTracker(false);
    this.sbcHubPrefs = deps.sbcHubPrefs ?? new SBCHubPreferencesStore(false);
  }

  public getConnectionStatus(): ConnectionStatus {
    return this.connectionStatus;
  }

  public setConnectionStatus(status: ConnectionStatus): void {
    if (this.connectionStatus === status && this.fab?.dataset.connectionStatus === status) {
      return;
    }
    this.connectionStatus = status;
    this.applyConnectionStatusDom();
  }

  public isDrawerOpen(): boolean {
    return this.isOpen;
  }

  public isNativeWorkspaceOpen(): boolean {
    return this.isOpen && this.isNativeWorkspaceMode;
  }

  private applyConnectionStatusDom(): void {
    const status = this.connectionStatus;
    if (this.fab) {
      this.fab.classList.remove('is-live', 'is-sandbox', 'is-disconnected');
      this.fab.classList.add(`is-${status}`);
      this.fab.dataset.connectionStatus = status;
      this.fab.title =
        status === 'live'
          ? 'FC 27 Companion Enhancer · 🟢 已連線至 FC 27 Web App（LIVE EA）'
          : status === 'sandbox'
          ? 'FC 27 Companion Enhancer · 🟠 Sandbox 模擬模式（未連線至 FC 27）'
          : 'FC 27 Companion Enhancer · 🟠 未連線至 FC 27（等待登入或重連）';
    }
    if (this.nativeNavBtn) {
      this.nativeNavBtn.classList.toggle('is-live', status === 'live');
      this.nativeNavBtn.dataset.connectionStatus = status;
    }
    if (this.drawer) {
      const modeBadge = this.drawer.querySelector('.fc27e-mode-badge') as HTMLElement | null;
      if (modeBadge) {
        modeBadge.classList.toggle('is-mock', status !== 'live');
        modeBadge.textContent =
          status === 'live' ? 'LIVE EA' : status === 'sandbox' ? 'SANDBOX' : '未連線';
      }
    }
  }

  private toggleNativeNav(eventType: string): void {
    const now = Date.now();
    if (
      now - this.lastNavToggleAt < 350 &&
      this.lastNavToggleEventType !== '' &&
      this.lastNavToggleEventType !== eventType
    ) {
      return;
    }
    this.lastNavToggleAt = now;
    this.lastNavToggleEventType = eventType;
    if (this.isOpen) {
      this.closeDrawer();
    } else {
      this.openDrawer(undefined, true);
    }
  }

  /**
   * Idempotently mounts or removes the EA-native left navigation item inside `.ut-tab-bar`.
   * When mounted, the floating FAB shrinks to backup mode and automatically hides when
   * `hideFabWhenNativeNav` is enabled so no floating corner widget clutters the screen.
   */
  public syncNativeNav(): void {
    if (typeof document === 'undefined' || !this.mounted) return;
    const tabBar = document.querySelector('nav.ut-tab-bar, .ut-tab-bar') as HTMLElement | null;

    if (!this.deps.settings.enableNativeNav || !tabBar) {
      document.querySelectorAll('.fc27e-nav-btn').forEach((el) => el.remove());
      this.nativeNavBtn = null;
      this.lastNavTabBar = null;
      this.lastNavViewportKey = '';
      this.fab?.classList.remove('is-backup', 'is-hidden-native');
      if (this.isNativeWorkspaceMode) {
        this.isNativeWorkspaceMode = false;
        this.drawer?.classList.remove('is-native-workspace');
      }
      return;
    }

    let navBtn = tabBar.querySelector('.fc27e-nav-btn') as HTMLButtonElement | null;
    if (!navBtn) {
      navBtn = document.createElement('button');
      navBtn.type = 'button';
      navBtn.className = 'ut-tab-bar-item fc27e-nav-btn';
      navBtn.dataset.el = 'fc27e-native-nav';
      navBtn.title = 'FC 27 Companion Enhancer（點擊展開／收合面板）';
      navBtn.innerHTML = `<span class="fc27e-nav-icon">${UI_ICONS.navLogo}<span class="fc27e-nav-dot"></span></span><span>FC27</span>`;
      for (const evName of ['pointerdown', 'mousedown', 'touchstart']) {
        navBtn.addEventListener(evName, (e) => {
          e.stopPropagation();
        });
      }
      navBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.toggleNativeNav('click');
      });
      tabBar.appendChild(navBtn);
    }

    this.nativeNavBtn = navBtn;
    navBtn.classList.toggle('is-active', this.isOpen);
    this.fab?.classList.add('is-backup');
    this.fab?.classList.toggle('is-hidden-native', Boolean(this.deps.settings.hideFabWhenNativeNav));

    if (this.drawer) {
      const vpKey =
        typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : '0x0';
      if (this.lastNavTabBar !== tabBar || this.lastNavViewportKey !== vpKey) {
        const rect = tabBar.getBoundingClientRect?.();
        const hasRealSize = Boolean(rect && rect.width > 0 && rect.height > 0);
        if (hasRealSize) {
          this.lastNavTabBar = tabBar;
          this.lastNavViewportKey = vpKey;
        }
        const isBottomBar = Boolean(
          hasRealSize && rect && rect.width > 180 && rect.width > rect.height
        );
        if (isBottomBar && rect) {
          this.drawer.style.setProperty('--fc27e-nav-offset', '0px');
          this.drawer.style.setProperty('--fc27e-nav-bottom', `${Math.round(rect.height)}px`);
        } else {
          const offset = rect && rect.width >= 48 && rect.width <= 160 ? Math.round(rect.width) : 76;
          this.drawer.style.setProperty('--fc27e-nav-offset', `${offset}px`);
          this.drawer.style.setProperty('--fc27e-nav-bottom', '0px');
        }
      }
    }

    this.applyConnectionStatusDom();
  }

  /**
   * Idempotently mounts compact EA-styled SBC action controls directly inside EA's native top
   * navigation header bar (`.ut-navigation-bar-view`) while on an SBC squad/challenge screen,
   * and removes them cleanly on non-SBC views so other EA screens stay untouched.
   */
  public async syncNativeHeaderSbcActions(opts?: { lightweight?: boolean }): Promise<void> {
    if (typeof document === 'undefined' || !this.mounted) return;
    if (!this.deps.settings.enableHeaderSbcActions) {
      document.querySelectorAll('.fc27e-header-sbc-actions').forEach((el) => el.remove());
      return;
    }

    const isOnSbcScreen = Boolean(
      document.querySelector(
        '.ut-sbc-squad-split-view, .ut-sbc-challenge-requirements-view, .ut-one-click-sbc-work-area-view, .ut-one-click-sbc-view, .ut-streamlined-sbc-view, .fc27e-inline-sbc-bar, [data-fc27e-sbc-screen="1"]'
      )
    );
    if (!isOnSbcScreen) {
      if (document.querySelector('.fc27e-header-sbc-actions')) {
        document.querySelectorAll('.fc27e-header-sbc-actions').forEach((el) => el.remove());
      }
      return;
    }

    const navBars = Array.from(
      document.querySelectorAll<HTMLElement>('.ut-navigation-bar-view')
    ).filter((el) => !el.closest?.('#fc27e-drawer'));
    if (navBars.length === 0) return;

    // Avoid getComputedStyle forced layout when only a single nav bar exists (99% of views)
    const targetNavBar =
      navBars.length === 1
        ? navBars[0]
        : navBars.find((el) => {
            const st = typeof getComputedStyle === 'function' ? getComputedStyle(el) : null;
            return !st || (st.display !== 'none' && st.visibility !== 'hidden');
          }) ?? navBars[0];
    if (!targetNavBar) return;

    // Remove stale strips on other nav bars
    document.querySelectorAll<HTMLElement>('.fc27e-header-sbc-actions').forEach((el) => {
      if (el.parentElement !== targetNavBar) el.remove();
    });

    let strip = targetNavBar.querySelector(':scope > .fc27e-header-sbc-actions') as HTMLElement | null;
    const freshlyCreated = !strip;
    if (!strip) {
      strip = document.createElement('div');
      strip.className = 'fc27e-header-sbc-actions';
      strip.innerHTML = `
        <button type="button" class="fc27e-hdr-btn is-primary" data-hdr-act="solve" title="智能一鍵求解並填入陣容 (Alt+S)">${UI_ICONS.bolt}<span>一鍵填陣</span></button>
        <button type="button" class="fc27e-hdr-btn" data-hdr-act="dups" title="只使用重複卡／SBC 倉庫填入">${UI_ICONS.layers}<span>重複卡</span></button>
        <button type="button" class="fc27e-hdr-btn" data-hdr-act="tpl" title="套用已綁定或常用模板 (Alt+T)">${UI_ICONS.doc}<span data-hdr-el="tpl-label">模板</span></button>
        <button type="button" class="fc27e-hdr-btn is-success" data-hdr-act="return-tl" style="display:none;" title="將剛提交 SBC 釋放嘅轉會名單同卡送返球會">${UI_ICONS.inbox}<span data-hdr-el="return-tl-label">送返TL</span></button>
        <span class="fc27e-hdr-divider" aria-hidden="true"></span>
        <button type="button" class="fc27e-hdr-btn is-icon-only" data-hdr-act="clear" title="清空目前 SBC 陣容" aria-label="清空陣容">${UI_ICONS.trash}</button>
        <button type="button" class="fc27e-hdr-btn is-icon-only" data-hdr-act="open" title="打開 FC 27 工具面板 (Alt+P)" aria-label="打開工具面板">${UI_ICONS.sliders}</button>
      `;
      for (const evName of ['mousedown', 'pointerdown', 'click']) {
        strip.addEventListener(evName, (e) => e.stopPropagation());
      }
      strip.querySelector('[data-hdr-act="solve"]')?.addEventListener('click', () => {
        void this.handleSolveCurrent('complete');
      });
      strip.querySelector('[data-hdr-act="dups"]')?.addEventListener('click', () => {
        void this.handleSolveCurrent('duplicates_only');
      });
      strip.querySelector('[data-hdr-act="tpl"]')?.addEventListener('click', async () => {
        const challenge = await this.deps.bridge.getCurrentChallenge();
        const bound = challenge ? this.deps.templateStore.getBoundTemplate(challenge) : null;
        if (bound) {
          await this.handleApplyTemplate(bound);
        } else {
          this.openDrawer('templates');
        }
      });
      strip.querySelector('[data-hdr-act="return-tl"]')?.addEventListener('click', () => {
        void this.handleReturnUnblockedTransferToClub();
      });
      strip.querySelector('[data-hdr-act="clear"]')?.addEventListener('click', () => {
        void this.handleClearCurrent();
      });
      strip.querySelector('[data-hdr-act="open"]')?.addEventListener('click', () => {
        this.openDrawer('sbc');
      });
      targetNavBar.appendChild(strip);
    }

    // On periodic lightweight health ticks, avoid walking EA's 500-node controller tree if strip is already mounted
    if (!opts?.lightweight || freshlyCreated) {
      const challenge = await this.deps.bridge.getCurrentChallenge();
      if (!this.mounted || typeof document === 'undefined') return;
      const boundTpl = challenge ? this.deps.templateStore.getBoundTemplate(challenge) : null;
      const tplBtn = strip.querySelector('[data-hdr-act="tpl"]') as HTMLButtonElement | null;
      const tplLabel = strip.querySelector('[data-hdr-el="tpl-label"]') as HTMLElement | null;
      if (tplBtn && tplLabel) {
        if (boundTpl) {
          const shortName = boundTpl.name.length > 9 ? `${boundTpl.name.slice(0, 9)}…` : boundTpl.name;
          tplLabel.textContent = shortName;
          tplBtn.title = `已綁定模板「${boundTpl.name}」— 點擊或 Alt+T 立即套用`;
          tplBtn.dataset.boundTplId = boundTpl.id;
        } else {
          tplLabel.textContent = '模板';
          tplBtn.title = '打開條件模板（或 Alt+T 套用）';
          delete tplBtn.dataset.boundTplId;
        }
      }
    }

    const returnTlBtn = strip.querySelector('[data-hdr-act="return-tl"]') as HTMLButtonElement | null;
    const returnTlLabel = strip.querySelector('[data-hdr-el="return-tl-label"]') as HTMLElement | null;
    if (returnTlBtn && returnTlLabel) {
      const pendingCount = this.pendingReturnTlDefIds.size;
      if (pendingCount > 0) {
        returnTlBtn.style.display = '';
        returnTlLabel.textContent = `送返TL (${pendingCount})`;
        returnTlBtn.disabled = this.busy;
      } else {
        returnTlBtn.style.display = 'none';
      }
    }

    const solveBtn = strip.querySelector('[data-hdr-act="solve"]') as HTMLButtonElement | null;
    const dupsBtn = strip.querySelector('[data-hdr-act="dups"]') as HTMLButtonElement | null;
    if (solveBtn) solveBtn.disabled = this.busy;
    if (dupsBtn) dupsBtn.disabled = this.busy;
  }

  /**
   * Appends a subtle native inline decimal rating suffix directly beside EA's SBC pitch Rating value.
   */
  private syncNativePitchDecimal(dec: SquadDecimalRating | null): void {
    if (typeof document === 'undefined') return;
    const ratingHosts = Array.from(
      document.querySelectorAll<HTMLElement>(
        '.ut-sbc-challenge-requirements-view .rating, .ut-sbc-challenge-requirements-view .squad-rating, .ut-squad-pitch-view .rating-value, [data-fc27e-pitch-rating]'
      )
    );
    if (ratingHosts.length === 0) return;

    for (const host of ratingHosts) {
      if (host.closest?.('#fc27e-drawer') || host.closest?.('.fc27e-inline-sbc-bar')) continue;
      let pill = host.querySelector(':scope > .fc27e-pitch-decimal') as HTMLElement | null;
      if (!dec || dec.filledCount === 0) {
        pill?.remove();
        continue;
      }
      if (!pill) {
        pill = document.createElement('span');
        pill.className = 'fc27e-pitch-decimal';
        pill.dataset.el = 'pitch-decimal';
        host.appendChild(pill);
      }
      const decStr = dec.decimalRating.toFixed(2);
      const gapHtml =
        dec.pointsToNext > 0 && dec.nextRating <= 99
          ? `<small>+${dec.pointsToNext}→${dec.nextRating}</small>`
          : '';
      pill.innerHTML = `${decStr}${gapHtml ? ` ${gapHtml}` : ''}`;
      pill.title = `EA 官方精確陣容評分：${dec.integerRating}（小數 ${decStr} · 已放 ${dec.filledCount}/11 人${
        dec.pointsToNext > 0 && dec.nextRating <= 99
          ? ` · 再加 ${dec.pointsToNext} 評分點升至 ${dec.nextRating}`
          : ''
      }）`;
      pill.dataset.decimalRating = decStr;
    }
  }

  public setAutoRefreshTimings(timings: Partial<AutoRefreshTimings>): void {
    this.autoRefreshTimings = { ...this.autoRefreshTimings, ...timings };
  }

  private dispatchPackBarAction(act: string, eventType: string): void {
    const now = Date.now();
    // Deduplicate pointerup/touchend followed immediately by synthetic click for the same button
    if (
      act !== 'abort' &&
      this.lastPackBarAct === act &&
      this.lastPackBarEventType !== eventType &&
      now - this.lastPackBarActAt < 450
    ) {
      return;
    }
    this.lastPackBarAct = act;
    this.lastPackBarEventType = eventType;
    this.lastPackBarActAt = now;

    if (act === 'smart-org') {
      void this.handleOrganizeUnassigned('smart_organize');
    } else if (act === 'dup-storage') {
      void this.handleOrganizeUnassigned('duplicates_to_storage');
    } else if (act === 'abort') {
      this.deps.actionQueue.abort();
    } else if (act === 'open-pack') {
      this.openDrawer('pack');
    }
  }

  public mount(): void {
    this.unmount();
    this.mounted = true;

    const fab = document.createElement('button');
    fab.id = 'fc27e-fab';
    fab.type = 'button';
    fab.innerHTML = `<span class="fc27e-fab-dot"></span>${UI_ICONS.brandMark}<span class="fc27e-fab-label">FC27</span>`;
    this.attachDragAndClick(fab);
    document.body.appendChild(fab);
    this.fab = fab;
    this.applyConnectionStatusDom();

    const drawer = document.createElement('div');
    drawer.id = 'fc27e-drawer';
    drawer.setAttribute('role', 'dialog');
    drawer.setAttribute('aria-label', 'FC 27 Companion Enhancer');
    document.body.appendChild(drawer);
    this.drawer = drawer;

    this.syncNativeNav();
    void this.syncNativeHeaderSbcActions();

    // Clicking any native EA left/bottom-nav item automatically collapses the FC27 drawer/workspace
    this.nativeNavClickHandler = (e: Event) => {
      if (!this.isOpen) return;
      const target = e.target as HTMLElement | null;
      const navItem = target?.closest?.('.ut-tab-bar-item') as HTMLElement | null;
      if (navItem && !navItem.classList.contains('fc27e-nav-btn')) {
        this.closeDrawer();
      }
    };
    document.addEventListener('click', this.nativeNavClickHandler, true);

    this.resizeHandler = () => {
      this.syncNativeNav();
    };
    window.addEventListener('resize', this.resizeHandler, { passive: true });
    window.addEventListener('orientationchange', this.resizeHandler, { passive: true });

    this.unsubscribeLock = this.deps.lockManager.onChange(() => {
      this.redecorateVisibleCards();
      if (this.isOpen && (this.activeTab === 'locks' || this.activeTab === 'sbc')) {
        void this.renderDrawer();
      }
    });

    this.unsubscribePrices = this.deps.priceService.onUpdate(() => {
      if (this.lastSolvePool.length > 0) {
        this.deps.priceService.applyPricesToItems(this.lastSolvePool);
      }
      this.redecorateVisibleCards();
      this.updateExternalDataStatsDom();
    });

    this.unsubscribeMeta =
      this.deps.metaRatingService?.onUpdate((definitionId) => {
        this.redecorateCardsByDefId(definitionId);
        this.updateExternalDataStatsDom();
      }) ?? null;

    this.unsubscribeSbcCommunity =
      this.deps.sbcCommunityService?.onUpdate(() => {
        this.redecorateVisibleCards();
        this.applySBCHubFilters();
        this.updateExternalDataStatsDom();
        void this.syncInlineSBCBarDom();
        if (this.isOpen && this.activeTab === 'sbc') {
          const activeEl = document.activeElement as HTMLElement | null;
          const editingInput =
            activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA');
          if (!editingInput) {
            void this.renderDrawer();
          }
        }
      }) ?? null;

    this.unsubscribeSoftban = this.softbanTracker.onChange(() => {
      this.syncSoftbanDom();
      const st = this.softbanTracker.getStatus();
      if (st.level === 'danger') {
        this.showToast(
          `⚠️ Softban 風險警告：過去 1 小時已提交 ${st.lastHourCount} 次 SBC（24h: ${st.last24hCount}），建議暫停幾分鐘！`,
          'warning'
        );
      }
    });

    this.unsubscribeSbcHub = this.sbcHubPrefs.onChange(() => {
      this.applySBCHubFilters();
      this.syncSBCHubToolbarDom();
    });

    this.unsubscribeTemplates = this.deps.templateStore.onChange(() => {
      void this.syncInlineSBCBarDom();
      void this.syncNativeHeaderSbcActions();
    });

    this.keyHandler = (e: KeyboardEvent) => {
      if (!this.deps.settings.enableKeyboardShortcuts) return;
      if (!e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'p') {
        e.preventDefault();
        this.toggleDrawer();
      } else if (key === 's') {
        e.preventDefault();
        void this.handleSolveCurrent('complete');
      } else if (key === 't') {
        e.preventDefault();
        void this.handleApplyBoundOrDefaultTemplate();
      } else if (key === 'd') {
        e.preventDefault();
        void this.handleOrganizeUnassigned('duplicates_to_storage');
      }
    };
    window.addEventListener('keydown', this.keyHandler);

    // Capture-phase delegate beats EA UTScrollView / UTClickShield / UTTabBarView gesture interception
    this.packBarCaptureHandler = (e: Event) => {
      const rawTarget = e.target as HTMLElement | null;
      if (e.type === 'pointerup' && typeof (e as PointerEvent).button === 'number' && (e as PointerEvent).button !== 0) {
        return;
      }
      const navBtn = rawTarget?.closest?.('.fc27e-nav-btn') as HTMLElement | null;
      if (navBtn) {
        e.preventDefault();
        e.stopPropagation();
        this.toggleNativeNav(e.type);
        return;
      }
      const btn = rawTarget?.closest?.('.fc27e-inline-pack-bar [data-act]') as HTMLElement | null;
      if (!btn) return;
      const act = btn.dataset.act;
      if (!act) return;
      e.preventDefault();
      e.stopPropagation();
      this.dispatchPackBarAction(act, e.type);
    };
    document.addEventListener('pointerup', this.packBarCaptureHandler, true);
    document.addEventListener('touchend', this.packBarCaptureHandler, true);
    document.addEventListener('click', this.packBarCaptureHandler, true);
  }

  public unmount(): void {
    this.mounted = false;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    if (this.elapsedTimer) clearInterval(this.elapsedTimer);
    if (this.liveFadeTimer) clearTimeout(this.liveFadeTimer);
    if (this.autoRefreshTimer) clearTimeout(this.autoRefreshTimer);
    if (this.postSubmitTlTimer) clearTimeout(this.postSubmitTlTimer);
    this.toastTimer = null;
    this.elapsedTimer = null;
    this.liveFadeTimer = null;
    this.autoRefreshTimer = null;
    this.postSubmitTlTimer = null;
    this.cardsByDefId.clear();
    this.detailsByDefId.clear();
    this.lastNavTabBar = null;
    this.lastNavViewportKey = '';
    document.getElementById('fc27e-fab')?.remove();
    document.getElementById('fc27e-drawer')?.remove();
    document.querySelectorAll('.fc27e-nav-btn').forEach((el) => el.remove());
    document.querySelectorAll('.fc27e-header-sbc-actions').forEach((el) => el.remove());
    document.querySelectorAll('.fc27e-pitch-decimal').forEach((el) => el.remove());
    document.querySelectorAll('.fc27e-toast').forEach((el) => el.remove());
    document.querySelectorAll('.fc27e-inline-sbc-bar').forEach((el) => el.remove());
    document.querySelectorAll('.fc27e-inline-pack-bar').forEach((el) => el.remove());
    document.querySelectorAll('.fc27e-sbc-tile-badge').forEach((el) => el.remove());
    document.querySelectorAll('.fc27e-sbc-hub-toolbar').forEach((el) => el.remove());
    document.querySelectorAll('.fc27e-detail-bar').forEach((el) => el.remove());
    document.querySelectorAll('.fc27e-sbc-tile-host').forEach((el) => {
      el.classList.remove('fc27e-tile-hidden', 'fc27e-tile-fav', 'fc27e-tile-is-hidden-marked');
      (el as HTMLElement).style.order = '';
    });
    if (this.keyHandler) {
      window.removeEventListener('keydown', this.keyHandler);
      this.keyHandler = null;
    }
    if (this.resizeHandler) {
      window.removeEventListener('resize', this.resizeHandler);
      window.removeEventListener('orientationchange', this.resizeHandler);
      this.resizeHandler = null;
    }
    if (this.nativeNavClickHandler) {
      document.removeEventListener('click', this.nativeNavClickHandler, true);
      this.nativeNavClickHandler = null;
    }
    if (this.packBarCaptureHandler) {
      document.removeEventListener('pointerup', this.packBarCaptureHandler, true);
      document.removeEventListener('touchend', this.packBarCaptureHandler, true);
      document.removeEventListener('click', this.packBarCaptureHandler, true);
      this.packBarCaptureHandler = null;
    }
    this.unsubscribeLock?.();
    this.unsubscribeLock = null;
    this.unsubscribePrices?.();
    this.unsubscribePrices = null;
    this.unsubscribeMeta?.();
    this.unsubscribeMeta = null;
    this.unsubscribeSbcCommunity?.();
    this.unsubscribeSbcCommunity = null;
    this.unsubscribeSoftban?.();
    this.unsubscribeSoftban = null;
    this.unsubscribeSbcHub?.();
    this.unsubscribeSbcHub = null;
    this.unsubscribeTemplates?.();
    this.unsubscribeTemplates = null;
    this.fab = null;
    this.drawer = null;
    this.nativeNavBtn = null;
    this.isNativeWorkspaceMode = false;
  }

  public openDrawer(tab?: DrawerTab, nativeWorkspace = false): void {
    if (tab) this.activeTab = tab;
    if (!this.lastNavViewportKey) {
      this.syncNativeNav();
    }
    this.isOpen = true;
    this.isNativeWorkspaceMode = Boolean(nativeWorkspace && this.nativeNavBtn);
    this.drawer?.classList.add('is-open');
    this.drawer?.classList.toggle('is-native-workspace', this.isNativeWorkspaceMode);
    this.nativeNavBtn?.classList.toggle('is-active', true);
    void this.renderDrawer();
  }

  public closeDrawer(): void {
    this.isOpen = false;
    this.isNativeWorkspaceMode = false;
    this.drawer?.classList.remove('is-open', 'is-native-workspace');
    this.nativeNavBtn?.classList.remove('is-active');
  }

  public toggleDrawer(): void {
    if (this.isOpen) this.closeDrawer();
    else this.openDrawer();
  }

  public showToast(
    message: string,
    type: 'info' | 'success' | 'warning' | 'error' = 'info'
  ): void {
    document.querySelectorAll('.fc27e-toast').forEach((el) => el.remove());
    const toast = document.createElement('div');
    toast.className = `fc27e-toast is-${type}`;
    toast.textContent = message;
    document.body.appendChild(toast);
    this.deps.bridge.notify(message, type);
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => toast.remove(), 3200);
  }

  private setLiveStatus(update: {
    active: boolean;
    stage: LiveStage;
    message: string;
    percent?: number | null;
    resetTimer?: boolean;
  }): void {
    if (this.liveFadeTimer) {
      clearTimeout(this.liveFadeTimer);
      this.liveFadeTimer = null;
    }
    const now = Date.now();
    const startedAt =
      update.resetTimer || !this.liveStatus.startedAt || (!this.liveStatus.active && update.active)
        ? now
        : this.liveStatus.startedAt;

    this.liveStatus = {
      visible: true,
      active: update.active,
      stage: update.stage,
      message: update.message,
      percent: update.percent === undefined ? null : update.percent,
      startedAt,
    };

    if (update.active) {
      if (!this.elapsedTimer) {
        this.elapsedTimer = setInterval(() => this.syncLiveStatusDom(), 250);
      }
    } else {
      if (this.elapsedTimer) {
        clearInterval(this.elapsedTimer);
        this.elapsedTimer = null;
      }
      // Keep final status visible for 6s so user can read it cleanly
      this.liveFadeTimer = setTimeout(() => {
        if (!this.liveStatus.active) {
          this.liveStatus.visible = false;
          this.syncLiveStatusDom();
        }
      }, 6000);
    }

    this.syncLiveStatusDom();
  }

  private syncLiveStatusDom(): void {
    const st = this.liveStatus;
    const elapsedSec = st.startedAt
      ? ((Date.now() - st.startedAt) / 1000).toFixed(1)
      : '0.0';
    const stageText = STAGE_LABELS[st.stage] ?? '';

    // 1. Drawer live status banner (in-place update, zero flicker)
    const banner = this.drawer?.querySelector('#fc27e-live-status') as HTMLDivElement | null;
    if (banner) {
      banner.className = [
        st.visible ? 'is-visible' : '',
        !st.active && st.stage === 'done' ? 'is-done' : '',
        !st.active && st.stage === 'warning' ? 'is-warning' : '',
        !st.active && st.stage === 'error' ? 'is-error' : '',
      ]
        .filter(Boolean)
        .join(' ');
      if (st.visible) {
        const showIndeterminate = st.active && st.percent === null;
        const pct = st.percent !== null ? Math.min(100, Math.max(0, st.percent)) : 100;
        banner.innerHTML = `
          <div class="fc27e-live-status-row">
            <div class="fc27e-live-status-main">
              ${st.active ? '<span class="fc27e-spinner"></span>' : ''}
              <span class="fc27e-live-stage">${stageText}</span>
              <span class="fc27e-live-status-text" title="${st.message}">${st.message}</span>
            </div>
            <span class="fc27e-live-status-time">${elapsedSec}s</span>
          </div>
          ${
            st.active
              ? `<div class="fc27e-bar-track" style="height:5px;"><div class="fc27e-bar-fill ${
                  showIndeterminate ? 'is-indeterminate' : ''
                }" style="${showIndeterminate ? '' : `width:${pct}%`}"></div></div>`
              : ''
          }
        `;
      }
    }

    // 2. Floating FAB indicator
    if (this.fab) {
      this.fab.classList.toggle('is-busy', st.active);
      const labelEl = this.fab.querySelector('.fc27e-fab-label');
      if (labelEl) {
        labelEl.textContent = st.active ? `⚡ ${stageText}...` : '⚡ FC27';
      }
    }

    // 3. Inline SBC & Pack Results bar status pill, button lock & live abort
    document.querySelectorAll('.fc27e-inline-sbc-bar, .fc27e-inline-pack-bar').forEach((bar) => {
      const pill = bar.querySelector('.fc27e-inline-status') as HTMLElement | null;
      if (pill) {
        pill.classList.toggle('is-visible', st.active);
        if (st.active) {
          pill.innerHTML = `<span class="fc27e-spinner"></span><span>${st.message} (${elapsedSec}s)</span>`;
        }
      }
      bar
        .querySelectorAll(
          'button[data-act="solve"], button[data-act="dups"], button[data-act="smart-org"], button[data-act="dup-storage"]'
        )
        .forEach((b) => {
          (b as HTMLButtonElement).disabled = this.busy;
        });
      const abortBtn = bar.querySelector('button[data-act="abort"]') as HTMLElement | null;
      if (abortBtn) {
        abortBtn.classList.toggle('is-visible', this.deps.actionQueue.isRunning());
      }
    });

    // 4. Disable drawer solve/template/swap action buttons while busy
    this.drawer
      ?.querySelectorAll(
        '[data-el="btn-solve"], [data-el="btn-solve-dups"], [data-tpl-apply], [data-swap-slot], [data-swap-stream], [data-pick-slot], [data-pick-stream], [data-exclude-slot]'
      )
      .forEach((b) => {
        (b as HTMLButtonElement).disabled = this.busy;
      });

    // 5. Persistent bottom loading pill when drawer is closed so status is always visible
    if (st.active && !this.isOpen) {
      if (this.toastTimer) {
        clearTimeout(this.toastTimer);
        this.toastTimer = null;
      }
      let loadingToast = document.querySelector('.fc27e-toast.is-loading') as HTMLElement | null;
      if (!loadingToast) {
        document.querySelectorAll('.fc27e-toast').forEach((el) => el.remove());
        loadingToast = document.createElement('div');
        loadingToast.className = 'fc27e-toast is-loading';
        document.body.appendChild(loadingToast);
      }
      loadingToast.innerHTML = `<span class="fc27e-spinner"></span><span>[${stageText}] ${st.message} (${elapsedSec}s)</span>`;
    } else if (!st.active) {
      document.querySelectorAll('.fc27e-toast.is-loading').forEach((el) => el.remove());
    }
  }

  private handleInventoryProgress = (p: InventoryProgress): void => {
    if (p.fromCache) return;
    const percentMap: Record<InventoryProgress['phase'], number | null> = {
      storage: 15,
      unassigned: 28,
      transfer: 40,
      club: null, // indeterminate while paginating club pages
      done: 100,
      stopped: 100,
    };
    this.setLiveStatus({
      active: p.phase !== 'done' && p.phase !== 'stopped',
      stage: p.phase === 'stopped' ? 'warning' : 'pool',
      message: p.message,
      percent: percentMap[p.phase],
    });
  };

  private cancelPendingAutoRefresh(): void {
    if (this.autoRefreshTimer) {
      clearTimeout(this.autoRefreshTimer);
      this.autoRefreshTimer = null;
    }
  }

  private collectUnblockedTransferDefIds(event: PoolMutationEvent): Set<number> {
    const unblocked = new Set<number>();
    if (event.reason !== 'sbc_submit') return unblocked;

    const clubById = new Map<number, NormalizedPlayerItem>();
    const knownTlDefIds = new Set<number>();
    const inspectItem = (p: NormalizedPlayerItem | null | undefined) => {
      if (!p) return;
      const defId = p.definitionId || p.id;
      if (p.isTransferList || p.hasTransferListDuplicate) {
        if (defId > 0) knownTlDefIds.add(defId);
      }
      if (!p.isStorage && !p.isUnassigned && !p.isTransferList && p.id > 0) {
        const existing = clubById.get(p.id);
        if (!existing || p.hasTransferListDuplicate) {
          clubById.set(p.id, p);
        }
      }
    };

    for (const p of this.lastSolvePool) inspectItem(p);
    for (const p of this.deps.bridge.getCachedInventorySnapshot?.() ?? []) inspectItem(p);
    for (const p of this.lastTradResult?.squad ?? []) inspectItem(p);
    for (const p of this.lastStreamResult?.selectedItems ?? []) inspectItem(p);

    const removedIds = (event.removedIds ?? []).filter((n) => Number.isFinite(n) && n > 0);
    if (removedIds.length > 0) {
      for (const id of removedIds) {
        const clubItem = clubById.get(id);
        if (!clubItem) continue;
        const defId = clubItem.definitionId || clubItem.id;
        if (defId > 0 && (clubItem.hasTransferListDuplicate || knownTlDefIds.has(defId))) {
          unblocked.add(defId);
        }
      }
    } else {
      // Fallback if submitted IDs were unavailable: inspect last solved squad's Club TL duplicates
      for (const p of [
        ...(this.lastTradResult?.squad ?? []),
        ...(this.lastStreamResult?.selectedItems ?? []),
      ]) {
        if (p && !p.isStorage && !p.isUnassigned && !p.isTransferList && p.hasTransferListDuplicate) {
          const defId = p.definitionId || p.id;
          if (defId > 0) unblocked.add(defId);
        }
      }
    }

    return unblocked;
  }

  private onPostSubmitUnblockedTransferDuplicates(unblockedDefIds: Set<number>): void {
    if (unblockedDefIds.size === 0) return;
    for (const defId of unblockedDefIds) {
      this.pendingReturnTlDefIds.add(defId);
    }
    void this.syncInlineSBCBarDom();

    if (this.deps.settings.autoReturnTransferDuplicatesAfterSubmit) {
      this.schedulePostSubmitTransferReturn();
    } else {
      this.showToast(
        `📥 SBC 提交完成：剛釋放 ${unblockedDefIds.size} 位轉會名單同卡，可按「轉會同卡送返球會」一鍵收回`,
        'info'
      );
    }
  }

  private schedulePostSubmitTransferReturn(): void {
    if (this.postSubmitTlTimer) {
      clearTimeout(this.postSubmitTlTimer);
      this.postSubmitTlTimer = null;
    }
    if (!this.mounted || this.pendingReturnTlDefIds.size === 0) return;
    // Brief polite delay on live EA so EA finishes committing the SBC submit before moving TL copies back to Club
    const delayMs = this.deps.bridge.isMock ? 25 : 900;
    this.postSubmitTlTimer = setTimeout(() => {
      this.postSubmitTlTimer = null;
      if (!this.mounted || this.pendingReturnTlDefIds.size === 0) return;
      if (this.busy) {
        this.postSubmitTlTimer = setTimeout(() => {
          this.postSubmitTlTimer = null;
          if (this.mounted && !this.busy && this.pendingReturnTlDefIds.size > 0) {
            void this.handleReturnUnblockedTransferToClub(undefined, true);
          }
        }, 700);
        return;
      }
      void this.handleReturnUnblockedTransferToClub(undefined, true);
    }, delayMs);
  }

  /**
   * Moves newly-unblocked idle Transfer List duplicate copies back into Club AFTER an SBC is submitted.
   * Only touches idle Transfer List items whose definitionId matches a just-submitted Club card (max 1 per defId)
   * and is verified to no longer exist in Club. Unrelated Transfer List investments stay untouched!
   */
  public async handleReturnUnblockedTransferToClub(
    specificDefIds?: Set<number>,
    isAuto = false
  ): Promise<{ movedCount: number; message: string }> {
    if (this.busy) {
      if (!isAuto) this.showToast('正在處理其他操作，請稍候...', 'info');
      return { movedCount: 0, message: 'busy' };
    }
    const targetDefIds =
      specificDefIds && specificDefIds.size > 0
        ? new Set(specificDefIds)
        : new Set(this.pendingReturnTlDefIds);
    if (targetDefIds.size === 0) {
      return { movedCount: 0, message: '目前無待送返球會嘅轉會同卡' };
    }

    this.busy = true;
    this.setLiveStatus({
      active: true,
      stage: 'pack',
      message: `正在將 SBC 提交後釋放嘅轉會名單同卡送返球會 (${targetDefIds.size})...`,
      percent: 25,
      resetTimer: true,
    });
    try {
      const [transferItems, clubItems] = await Promise.all([
        this.deps.bridge.getTransferPlayers(true),
        this.deps.bridge.getClubPlayers(false),
      ]);
      const clubDefIds = new Set(clubItems.map((c) => c.definitionId || c.id));
      const seenDefIds = new Set<number>();
      const toReturn: NormalizedPlayerItem[] = [];

      for (const item of transferItems) {
        const defId = item.definitionId || item.id;
        if (!targetDefIds.has(defId)) continue;
        if (clubDefIds.has(defId) || seenDefIds.has(defId)) continue;
        seenDefIds.add(defId);
        toReturn.push(item);
      }

      if (toReturn.length === 0) {
        for (const d of targetDefIds) this.pendingReturnTlDefIds.delete(d);
        const msg = '轉會名單中未搵到可送返球會嘅同卡（可能已送返或已掛牌）';
        this.setLiveStatus({ active: false, stage: 'done', message: msg, percent: 100 });
        if (!isAuto) this.showToast(msg, 'info');
        void this.syncInlineSBCBarDom();
        return { movedCount: 0, message: msg };
      }

      const movedIds: number[] = [];
      const tasks = [
        {
          label: `轉會名單同卡 → 球會 (${toReturn.length} 位)`,
          run: async () => {
            if (this.deps.bridge.moveItemsBatch) {
              const res = await this.deps.bridge.moveItemsBatch(toReturn, 'club');
              if (res.movedIds.length > 0) movedIds.push(...res.movedIds);
            } else {
              for (const it of toReturn) {
                const res = await this.deps.bridge.moveItem(it, 'club');
                if (res.success && it.id > 0) movedIds.push(it.id);
              }
            }
          },
        },
      ];

      await this.deps.actionQueue.runBatch(tasks);

      const movedIdSet = new Set(movedIds);
      for (const it of toReturn) {
        if (movedIdSet.has(it.id)) {
          this.pendingReturnTlDefIds.delete(it.definitionId || it.id);
        }
      }
      // Clear any target defIds that weren't in toReturn (e.g. already moved or gone)
      for (const d of targetDefIds) {
        if (!toReturn.some((it) => (it.definitionId || it.id) === d)) {
          this.pendingReturnTlDefIds.delete(d);
        }
      }

      if (movedIds.length > 0) {
        await this.deps.bridge.syncMainView?.({
          movedDestinations: ['transfer', 'club'],
          movedIds,
          skipUnassignedFallback: true,
        });
        const snap = this.deps.bridge.getCachedInventorySnapshot?.();
        if (snap) {
          this.deps.priceService.applyPricesToItems(snap);
          this.lastSolvePool = snap.slice();
          this.lastPoolCount = snap.length;
          this.lastPoolRefreshAt = Date.now();
          this.poolStale = false;
        }
      }

      const msg =
        movedIds.length > 0
          ? `📥 SBC 提交後已自動將 ${movedIds.length} 位轉會名單同卡送返球會（騰出 ${movedIds.length} 個轉會名單位）`
          : '未能將轉會同卡送返球會（EA 可能仍在同步剛提交嘅 SBC，請稍後按按鈕重試）';
      this.setLiveStatus({
        active: false,
        stage: movedIds.length > 0 ? 'done' : 'warning',
        message: msg,
        percent: 100,
      });
      this.showToast(msg, movedIds.length > 0 ? 'success' : 'warning');
      void this.syncInlineSBCBarDom();
      this.deps.onStateChange?.();
      if (this.isOpen) await this.renderDrawer();
      return { movedCount: movedIds.length, message: msg };
    } catch (err) {
      const msg = `轉會同卡送返球會失敗：${String(err)}`;
      this.setLiveStatus({ active: false, stage: 'warning', message: msg, percent: 100 });
      this.showToast(msg, 'warning');
      void this.syncInlineSBCBarDom();
      return { movedCount: 0, message: msg };
    } finally {
      this.busy = false;
      this.syncLiveStatusDom();
    }
  }

  public handlePoolMutated(event: PoolMutationEvent): void {
    this.slotSwapHistory.clear();
    this.excludedSwapIds.clear();
    this.openSwapPickerSlot = null;

    // Inspect submitted Club cards BEFORE clearing results or patching caches so we know which
    // Transfer List duplicate copies were just unblocked and can now be returned to Club!
    const unblockedTlDefIds = this.collectUnblockedTransferDefIds(event);

    if (event.reason === 'sbc_submit') {
      this.softbanTracker.recordSubmit(event.challengeId);
      this.solvedChallengeId = null;
      this.lastTradResult = null;
      this.lastStreamResult = null;
      this.tradPlans = [];
      this.streamPlans = [];
      this.liveDecimalRating = null;
      void this.syncInlineSBCBarDom();
    }

    const isWarm = Boolean(
      this.deps.bridge.hasWarmInventoryCache?.() || this.lastSolvePool.length > 0
    );

    const syncLocalPoolFromSnapshot = (): boolean => {
      const snap = this.deps.bridge.getCachedInventorySnapshot?.();
      if (!snap) return false;
      this.deps.priceService.applyPricesToItems(snap);
      this.lastSolvePool = snap.slice();
      this.lastPoolCount = snap.length;
      return true;
    };

    // Fast-path A: Known removed IDs (SBC submit / discard / list) when cache is already warm ->
    // patch locally in 0ms without re-scanning Club, Storage, Transfer, or Unassigned!
    if (
      (event.reason === 'sbc_submit' || event.reason === 'item_discard') &&
      event.removedIds &&
      event.removedIds.length > 0 &&
      isWarm
    ) {
      const permanent = event.permanent !== false;
      const idSet = new Set(event.removedIds.filter((n) => Number.isFinite(n) && n > 0));
      this.deps.bridge.removeItemsFromCache?.(Array.from(idSet), permanent);
      if (!syncLocalPoolFromSnapshot()) {
        if (this.lastSolvePool.length > 0) {
          this.lastSolvePool = this.lastSolvePool.filter((p) => !idSet.has(p.id));
          this.lastPoolCount = this.lastSolvePool.length;
        } else if (this.lastPoolCount !== null) {
          this.lastPoolCount = Math.max(0, this.lastPoolCount - idSet.size);
        }
      }
      this.lastPoolRefreshAt = Date.now();
      this.poolStale = false;

      if (!this.busy) {
        const countSuffix =
          this.lastPoolCount !== null ? ` · 剩餘 ${this.lastPoolCount} 張` : '';
        const tlReturnHint =
          event.reason === 'sbc_submit' && unblockedTlDefIds.size > 0
            ? this.deps.settings.autoReturnTransferDuplicatesAfterSubmit
              ? ` · 即將自動送回 ${unblockedTlDefIds.size} 位轉會同卡`
              : ` · 可送回 ${unblockedTlDefIds.size} 位轉會同卡`
            : '';
        const msg =
          event.reason === 'sbc_submit'
            ? `✅ SBC 已提交：已從快取扣除 ${idSet.size} 張卡${countSuffix}${tlReturnHint}（免重讀球會）`
            : `✅ 已從快取扣除 ${idSet.size} 張卡${countSuffix}（免重讀球會）`;
        this.setLiveStatus({
          active: false,
          stage: 'done',
          message: msg,
          percent: 100,
          resetTimer: true,
        });
        if (event.reason === 'sbc_submit') {
          this.showToast(msg, 'success');
        }
        this.deps.onStateChange?.();
      }
      if (event.reason === 'sbc_submit') {
        this.onPostSubmitUnblockedTransferDuplicates(unblockedTlDefIds);
      }
      if (this.isOpen && this.activeTab !== 'templates') {
        const activeEl = document.activeElement as HTMLElement | null;
        const editingInput =
          activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA');
        if (!editingInput) {
          void this.renderDrawer();
        }
      }
      return;
    }

    // Fast-path B: Known moved items + destination (EA native Send to Club / Storage / Transfer) ->
    // patch local caches in 0ms without re-scanning Club!
    if (
      event.reason === 'item_move' &&
      event.movedItems &&
      event.movedItems.length > 0 &&
      event.moveDestination &&
      isWarm
    ) {
      this.deps.bridge.applyLocalMoveToCache?.(event.movedItems, event.moveDestination);
      if (!syncLocalPoolFromSnapshot() && this.lastSolvePool.length > 0) {
        const movedIds = new Set(event.movedItems.map((it) => it.id));
        const kept = this.lastSolvePool.filter((p) => !movedIds.has(p.id));
        if (event.moveDestination === 'club') {
          this.lastSolvePool = [
            ...kept,
            ...event.movedItems.map((it) => ({
              ...it,
              isStorage: false,
              isUnassigned: false,
              isTransferList: false,
              isDuplicate: false,
            })),
          ];
        } else if (event.moveDestination === 'storage') {
          this.lastSolvePool = [
            ...kept,
            ...event.movedItems.map((it) => ({
              ...it,
              isStorage: true,
              isUnassigned: false,
              isTransferList: false,
              isTradeable: false,
              sourceTag: 'STO' as const,
            })),
          ];
        } else {
          this.lastSolvePool = kept;
        }
        this.lastPoolCount = this.lastSolvePool.length;
      }
      this.lastPoolRefreshAt = Date.now();
      this.poolStale = false;

      if (!this.busy) {
        const msg = `✅ 已即時同步移動 ${event.movedItems.length} 張卡（免重讀球會）`;
        this.setLiveStatus({
          active: false,
          stage: 'done',
          message: msg,
          percent: 100,
          resetTimer: true,
        });
        this.deps.onStateChange?.();
      }
      if (this.isOpen && this.activeTab !== 'templates') {
        const activeEl = document.activeElement as HTMLElement | null;
        const editingInput =
          activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA');
        if (!editingInput) {
          void this.renderDrawer();
        }
      }
      return;
    }

    // Fast-path C: Pack open / objective claim / item redeem ONLY affects Unassigned ->
    // silently mark Unassigned dirty without firing ANY background network scan or loading toast!
    if (event.reason === 'pack_open') {
      this.deps.bridge.invalidateCache?.(['unassigned']);
      if (this.isOpen && this.activeTab === 'pack') {
        const activeEl = document.activeElement as HTMLElement | null;
        const editingInput =
          activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA');
        if (!editingInput) {
          void this.renderDrawer();
        }
      }
      return;
    }

    // Safe scoped lazy invalidation: NEVER trigger unrequested background 45-page Club scans!
    if (event.removedIds && event.removedIds.length > 0) {
      this.deps.bridge.removeItemsFromCache?.(event.removedIds, event.permanent !== false);
    }

    let scopesToInvalidate: Array<'club' | 'storage' | 'unassigned' | 'transfer'>;
    if (event.reason === 'sbc_submit') {
      // Rare fallback when submitted player IDs couldn't be read pre-submit: mark stale lazily for next Solve
      scopesToInvalidate = ['club', 'storage'];
    } else if (event.reason === 'item_move' && event.moveDestination === 'storage') {
      scopesToInvalidate = ['unassigned', 'storage'];
    } else if (event.reason === 'item_move' || event.reason === 'item_discard') {
      // Never nuke all 45 pages of Club on an unrecognized move/discard shape; only mark lightweight scopes dirty
      scopesToInvalidate = ['unassigned', 'transfer'];
    } else {
      scopesToInvalidate = ['unassigned'];
    }

    this.deps.bridge.invalidateCache?.(scopesToInvalidate);
    if (scopesToInvalidate.includes('club') || scopesToInvalidate.includes('storage')) {
      this.poolStale = true;
      this.lastSolvePool = [];
    } else {
      syncLocalPoolFromSnapshot();
    }

    if (event.reason === 'sbc_submit') {
      if (!this.busy) {
        const removedCount = event.removedIds?.length ?? 0;
        const msg =
          removedCount > 0
            ? `✅ SBC 已提交（已記錄消耗 ${removedCount} 張卡，待下次求解時同步）`
            : '✅ SBC 已提交（已標記卡池待同步，下次求解時自動更新）';
        this.setLiveStatus({
          active: false,
          stage: 'done',
          message: msg,
          percent: 100,
          resetTimer: true,
        });
      }
      this.onPostSubmitUnblockedTransferDuplicates(unblockedTlDefIds);
      if (this.isOpen && this.activeTab === 'sbc') {
        void this.renderDrawer();
      }
    }
  }

  private scheduleAutoRefresh(event: PoolMutationEvent): void {
    this.cancelPendingAutoRefresh();
    if (!this.mounted) return;

    const baseDelay =
      event.reason === 'sbc_submit'
        ? this.autoRefreshTimings.sbcSubmitMs
        : event.reason === 'pack_open'
        ? this.autoRefreshTimings.packOpenMs
        : this.autoRefreshTimings.itemMoveMs;
    const elapsedSinceLast =
      this.lastPoolRefreshAt > 0 ? Date.now() - this.lastPoolRefreshAt : Infinity;
    const gapWait =
      event.reason === 'sbc_submit' || !Number.isFinite(elapsedSinceLast)
        ? 0
        : Math.max(0, this.autoRefreshTimings.minGapMs - elapsedSinceLast);
    const delay = Math.max(baseDelay, gapWait);

    this.autoRefreshTimer = setTimeout(() => {
      this.autoRefreshTimer = null;
      if (!this.mounted) return;
      if (this.busy) {
        // Postpone until active solve/organize finishes; cache is already invalidated.
        this.autoRefreshTimer = setTimeout(() => {
          this.autoRefreshTimer = null;
          if (this.mounted && !this.busy && (this.poolStale || event.reason === 'pack_open')) {
            void this.runBackgroundPoolRefresh(event, false);
          }
        }, 800);
        return;
      }
      void this.runBackgroundPoolRefresh(event, false);
    }, delay);
  }

  public async runBackgroundPoolRefresh(
    event?: PoolMutationEvent,
    forceFull = false
  ): Promise<NormalizedPlayerItem[] | null> {
    if (!this.mounted) return null;
    this.autoRefreshInFlight = true;
    try {
      // If opening a pack before user ever scanned Club, only refresh Unassigned (1 request, 0 Club pages!)
      if (
        !forceFull &&
        event?.reason === 'pack_open' &&
        !this.deps.bridge.hasWarmInventoryCache?.()
      ) {
        const unassigned = await this.deps.bridge.getUnassignedPlayers((p) => {
          if (!this.busy && this.mounted) {
            this.handleInventoryProgress(p);
          }
        }, true);
        this.lastPoolRefreshAt = Date.now();
        if (!this.mounted) return unassigned;
        if (!this.busy) {
          const msg = `✅ 開包完成，已更新未分配區（${unassigned.length} 張，免重掃球會）`;
          this.setLiveStatus({ active: false, stage: 'done', message: msg, percent: 100 });
          this.deps.onStateChange?.();
          if (this.isOpen && this.activeTab === 'pack') {
            await this.renderDrawer();
          }
        }
        return unassigned;
      }

      // forceFull=false only re-fetches invalidated scopes while reusing warm Club & Storage caches!
      const inventory = await this.fetchEnrichedInventory((p) => {
        if (!this.busy && this.mounted) {
          this.handleInventoryProgress(p);
        }
      }, forceFull);
      this.lastPoolRefreshAt = Date.now();
      this.lastPoolCount = inventory.length;
      this.poolStale = false;
      this.lastSolvePool = inventory.slice();

      if (!this.mounted) return inventory;
      if (!this.busy) {
        const unassignedCount = inventory.filter((p) => p.isUnassigned).length;
        let msg = `✅ 卡池已重新整理（共 ${inventory.length} 張）`;
        if (event?.reason === 'sbc_submit') {
          msg = `✅ SBC 提交後卡池已自動更新（共 ${inventory.length} 張）`;
        } else if (event?.reason === 'pack_open') {
          msg =
            unassignedCount > 0
              ? `✅ 開包後已更新未分配區（未分配 ${unassignedCount} 張 · 總計 ${inventory.length} 張）`
              : `✅ 開包後卡池已同步（共 ${inventory.length} 張）`;
        } else if (event?.reason === 'item_move' || event?.reason === 'item_discard') {
          msg = `✅ 卡池已局部同步（共 ${inventory.length} 張）`;
        }
        this.setLiveStatus({ active: false, stage: 'done', message: msg, percent: 100 });
        this.showToast(msg, 'success');
        this.deps.onStateChange?.();

        if (this.isOpen && this.activeTab !== 'templates') {
          const activeEl = document.activeElement as HTMLElement | null;
          const editingInput =
            activeEl &&
            (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA');
          if (!editingInput) {
            await this.renderDrawer();
          }
        }
      }
      return inventory;
    } catch (err) {
      if (this.mounted && !this.busy) {
        const msg = `自動刷新卡池失敗：${String(err)}`;
        this.setLiveStatus({ active: false, stage: 'warning', message: msg, percent: 100 });
      }
      return null;
    } finally {
      this.autoRefreshInFlight = false;
    }
  }

  public async handleManualRefreshPool(): Promise<void> {
    if (this.busy) {
      this.showToast('正在讀取或求解中，請稍候...', 'info');
      return;
    }
    this.cancelPendingAutoRefresh();
    this.deps.bridge.invalidateCache?.();
    this.poolStale = true;
    this.setLiveStatus({
      active: true,
      stage: 'pool',
      message: '正在手動完整重新讀取球會、SBC 倉庫及未分配卡池...',
      percent: 5,
      resetTimer: true,
    });
    await this.runBackgroundPoolRefresh(undefined, true);
  }

  public getPoolSyncState(): {
    lastPoolCount: number | null;
    lastPoolRefreshAt: number;
    poolStale: boolean;
    autoRefreshInFlight: boolean;
  } {
    return {
      lastPoolCount: this.lastPoolCount,
      lastPoolRefreshAt: this.lastPoolRefreshAt,
      poolStale: this.poolStale,
      autoRefreshInFlight: this.autoRefreshInFlight,
    };
  }

  private async fetchEnrichedInventory(
    onProgress?: (progress: InventoryProgress) => void,
    forceRefresh?: boolean
  ): Promise<NormalizedPlayerItem[]> {
    const items = await this.deps.bridge.getAllInventory(onProgress, forceRefresh);
    this.deps.priceService.applyPricesToItems(items);
    return items;
  }

  private countClubCards(items: NormalizedPlayerItem[]): number {
    let count = 0;
    for (const p of items) {
      if (!p.isStorage && !p.isUnassigned && !p.isTransferList) count += 1;
    }
    return count;
  }

  /**
   * Fetches inventory for SBC solving / templates with automatic cold-login recovery:
   * on live EA, if the first read returns 0 Club players, immediately invalidates caches
   * and performs one clean forceRefresh retry so the first SBC after login never fails
   * with a stale/empty Club pool.
   */
  private async fetchSolveReadyInventory(
    onProgress?: (progress: InventoryProgress) => void
  ): Promise<{ inventory: NormalizedPlayerItem[]; retriedColdEmpty: boolean }> {
    let inventory = await this.fetchEnrichedInventory(onProgress, false);
    let retriedColdEmpty = false;

    if (!this.deps.bridge.isMock && this.countClubCards(inventory) === 0) {
      retriedColdEmpty = true;
      this.deps.bridge.invalidateCache?.();
      this.setLiveStatus({
        active: true,
        stage: 'pool',
        message: '首次讀取球會未就緒，正在自動重新讀取卡池...',
        percent: 12,
      });
      const fastRetry =
        typeof window !== 'undefined' &&
        Boolean((window as unknown as Record<string, unknown>).__FC27_FAST_RETRY__);
      await new Promise<void>((r) => setTimeout(r, fastRetry ? 10 : 450));
      inventory = await this.fetchEnrichedInventory(onProgress, true);
    }

    const clubCount = this.countClubCards(inventory);
    if (this.deps.bridge.isMock || clubCount > 0) {
      this.lastPoolCount = inventory.length;
      this.lastPoolRefreshAt = Date.now();
      this.poolStale = false;
      this.lastSolvePool = inventory.slice();
    } else {
      this.lastPoolCount = inventory.length;
      this.poolStale = true;
      this.lastSolvePool = [];
    }

    return { inventory, retriedColdEmpty };
  }

  /**
   * Zero-network inventory getter for non-destructive tabs (Locks / Fodder):
   * immediately reuses warm local Club+Storage snapshot (or lastSolvePool) without hitting EA.
   * Only scans EA if cache is cold or explicitly marked stale.
   */
  private async getWarmOrFetchInventory(
    onProgress?: (progress: InventoryProgress) => void
  ): Promise<NormalizedPlayerItem[]> {
    if (!this.poolStale) {
      const snap = this.deps.bridge.getCachedInventorySnapshot?.();
      if (snap) {
        this.deps.priceService.applyPricesToItems(snap);
        this.lastSolvePool = snap.slice();
        this.lastPoolCount = snap.length;
        return snap;
      }
      if (this.lastSolvePool.length > 0) {
        this.deps.priceService.applyPricesToItems(this.lastSolvePool);
        return this.lastSolvePool.slice();
      }
    }
    const items = await this.fetchEnrichedInventory(onProgress, false);
    const clubCount = this.countClubCards(items);
    this.lastPoolCount = items.length;
    if (this.deps.bridge.isMock || clubCount > 0) {
      this.lastPoolRefreshAt = Date.now();
      this.poolStale = false;
      this.lastSolvePool = items.slice();
    } else {
      this.poolStale = true;
      this.lastSolvePool = [];
    }
    return items;
  }

  private formatExternalDataStatsHtml(): string {
    const r2Stats = this.deps.priceService.getR2Stats();
    const metaStats = this.deps.metaRatingService?.getStats() ?? {
      cachedCount: 0,
      negativeCount: 0,
      pendingCount: 0,
      draining: false,
    };
    const commStats = this.deps.sbcCommunityService?.getStats() ?? {
      count: 0,
      updatedAt: 0,
      syncing: false,
    };
    const r2AgeMin =
      r2Stats.updatedAt > 0
        ? Math.max(0, Math.round((Date.now() - r2Stats.updatedAt) / 60_000))
        : null;
    const r2StatusText = r2Stats.syncing
      ? '同步中...'
      : r2Stats.loadedCount > 0
      ? `已載入 ${r2Stats.loadedCount.toLocaleString()} 張（${
          r2Stats.platform === 'pc' ? 'PC' : 'PS5/Console'
        }${r2AgeMin !== null ? ` · ${r2AgeMin === 0 ? '剛剛' : `${r2AgeMin} 分鐘前`}` : ''}）`
      : '尚未同步（使用本地肥料估值）';
    const metaStatusText = `已快取 ${metaStats.cachedCount.toLocaleString()} 張（7 日有效${
      metaStats.pendingCount > 0 ? ` · 抓取中 ${metaStats.pendingCount}` : ''
    }）`;
    const commAgeMin =
      commStats.updatedAt > 0
        ? Math.max(0, Math.round((Date.now() - commStats.updatedAt) / 60_000))
        : null;
    const commStatusText = commStats.syncing
      ? '同步中...'
      : commStats.count > 0
      ? `已載入 ${commStats.count} 個活躍 SBC（15 分鐘快取${
          commAgeMin !== null ? ` · ${commAgeMin === 0 ? '剛剛' : `${commAgeMin} 分鐘前`}` : ''
        }）`
      : commStats.lastError
      ? '同步失敗（可手動重試）'
      : '尚未同步';
    return `<div>FUT.GG 市價：<strong>${r2StatusText}</strong></div><div>EasySBC 球員 Meta：<strong>${metaStatusText}</strong></div><div>EasySBC SBC 社群評分：<strong>${commStatusText}</strong></div>`;
  }

  private updateExternalDataStatsDom(): void {
    if (!this.isOpen || this.activeTab !== 'pack' || !this.drawer) return;
    const el = this.drawer.querySelector('[data-el="ext-data-stats"]') as HTMLElement | null;
    if (el) {
      el.innerHTML = this.formatExternalDataStatsHtml();
    }
  }

  private escapeHtml(s: string): string {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  private indexElementByDefId(
    map: Map<number, Set<HTMLElement>>,
    el: HTMLElement,
    prevDefId: number | undefined,
    nextDefId: number
  ): void {
    if (prevDefId !== undefined && prevDefId !== nextDefId) {
      const prevSet = map.get(prevDefId);
      if (prevSet) {
        prevSet.delete(el);
        if (prevSet.size === 0) map.delete(prevDefId);
      }
    }
    let set = map.get(nextDefId);
    if (!set) {
      if (map.size > 240) {
        for (const [k, s] of map) {
          for (const node of s) {
            if (node.isConnected === false) s.delete(node);
          }
          if (s.size === 0) map.delete(k);
        }
      }
      set = new Set<HTMLElement>();
      map.set(nextDefId, set);
    }
    set.add(el);
  }

  public decorateCard(rootEl: HTMLElement, item: NormalizedPlayerItem): void {
    if (!rootEl) return;
    const prev = this.decoratedCards.get(rootEl);
    this.decoratedCards.set(rootEl, item);
    this.indexElementByDefId(this.cardsByDefId, rootEl, prev?.definitionId, item.definitionId);
    rootEl.dataset.fc27eCard = '1';
    decorateCardElement(rootEl, item, {
      priceService: this.deps.priceService,
      metaRatingService: this.deps.metaRatingService,
      lockManager: this.deps.lockManager,
      preciousThreshold: this.deps.settings.protection.maxCardPrice,
      showBadges: this.deps.settings.showCardBadges,
      showPositions: this.deps.settings.showCardPositions,
      allowExternalMetaFetch:
        !this.deps.bridge.isMock && this.deps.settings.autoFetchMetaRatings,
      onLockToggle: (it, locked) => {
        this.showToast(
          locked ? `已鎖定 ${it.name} (${it.rating})` : `已解鎖 ${it.name}`,
          locked ? 'warning' : 'info'
        );
        this.deps.onStateChange?.();
      },
    });
  }

  public decoratePlayerDetail(containerEl: HTMLElement, item: NormalizedPlayerItem): void {
    if (!containerEl || !item) return;
    const prev = this.decoratedDetailPanels.get(containerEl);
    this.decoratedDetailPanels.set(containerEl, item);
    this.indexElementByDefId(this.detailsByDefId, containerEl, prev?.definitionId, item.definitionId);
    containerEl.dataset.fc27eDetail = '1';

    if (!this.deps.settings.enablePlayerDetailBar) {
      containerEl.querySelector(':scope > .fc27e-detail-bar')?.remove();
      return;
    }

    renderPlayerDetailBar(containerEl, item, {
      priceService: this.deps.priceService,
      metaRatingService: this.deps.metaRatingService,
      lockManager: this.deps.lockManager,
      preciousThreshold: this.deps.settings.protection.maxCardPrice,
      showBadges: this.deps.settings.showCardBadges,
      showPositions: this.deps.settings.showCardPositions,
      allowExternalMetaFetch:
        !this.deps.bridge.isMock && this.deps.settings.autoFetchMetaRatings,
      onLockToggle: (it, locked) => {
        this.showToast(
          locked ? `已鎖定 ${it.name} (${it.rating})` : `已解鎖 ${it.name}`,
          locked ? 'warning' : 'info'
        );
        this.deps.onStateChange?.();
      },
    });
  }

  private redecorateCardsByDefId(definitionId: number): void {
    if (typeof document === 'undefined') return;
    const cardSet = this.cardsByDefId.get(definitionId);
    if (cardSet) {
      for (const el of cardSet) {
        if (el.isConnected === false) {
          cardSet.delete(el);
          continue;
        }
        const item = this.decoratedCards.get(el);
        if (item && item.definitionId === definitionId) {
          this.decorateCard(el, item);
        }
      }
      if (cardSet.size === 0) this.cardsByDefId.delete(definitionId);
    }
    const detailSet = this.detailsByDefId.get(definitionId);
    if (detailSet) {
      for (const el of detailSet) {
        if (el.isConnected === false) {
          detailSet.delete(el);
          continue;
        }
        const item = this.decoratedDetailPanels.get(el);
        if (item && item.definitionId === definitionId) {
          this.decoratePlayerDetail(el, item);
        }
      }
      if (detailSet.size === 0) this.detailsByDefId.delete(definitionId);
    }
  }

  public decorateSBCTile(rootEl: HTMLElement, setSummary: SBCSetSummary): void {
    if (!rootEl) return;
    this.decoratedSbcTiles.set(rootEl, setSummary);
    rootEl.dataset.fc27eSbcTile = '1';
    rootEl.dataset.sbcSetId = String(setSummary.id);

    const communityRating =
      this.deps.sbcCommunityService?.lookup({
        setId: setSummary.id,
        imageId: setSummary.imageId,
        rewardDefIds: extractRewardDefIds(setSummary.awards),
        name: setSummary.name,
      }) ?? null;
    const assessment = evaluateSBCSetTileValue(setSummary, {
      communityRating,
      platform: this.deps.settings.pricePlatform,
    });
    this.decoratedSbcTileMeta.set(rootEl, { summary: setSummary, assessment });
    rootEl.classList.add('fc27e-sbc-tile-host');

    rootEl.querySelectorAll('.fc27e-sbc-tile-badge').forEach((el) => el.remove());
    if (!this.deps.settings.showCardBadges) {
      this.applySBCHubFilterToTile(rootEl);
      return;
    }

    const isFav = this.sbcHubPrefs.isFavorite(setSummary.id);
    const isHidden = this.sbcHubPrefs.isHidden(setSummary.id);

    const badge = document.createElement('div');
    badge.className = `fc27e-sbc-tile-badge is-${assessment.verdict}`;
    badge.dataset.sbcVerdict = assessment.verdict;
    badge.dataset.sbcScore = String(assessment.score);
    if (communityRating && communityRating.totalVotes > 0) {
      badge.dataset.sbcCommunityPct = String(communityRating.upvotePct);
      badge.dataset.sbcCommunityVotes = String(communityRating.totalVotes);
    }

    const subText = assessment.requiresTotw
      ? 'TOTW'
      : assessment.rewardMetaTier
      ? `Meta ${assessment.rewardMetaTier}`
      : assessment.estimatedMarketCost
      ? `~${formatCompactPrice(assessment.estimatedMarketCost)}`
      : '';

    const labelSpan = document.createElement('span');
    labelSpan.textContent = assessment.badgeText;
    badge.appendChild(labelSpan);

    if (communityRating && communityRating.totalVotes > 0) {
      const tierCls =
        communityRating.upvotePct >= 75
          ? 'is-high'
          : communityRating.upvotePct >= 50
          ? 'is-mid'
          : 'is-low';
      const commSpan = document.createElement('span');
      commSpan.className = `fc27e-sbc-comm-pill ${tierCls}`;
      commSpan.dataset.commPct = String(communityRating.upvotePct);
      const isUp = communityRating.upvotePct >= 50;
      commSpan.innerHTML = `${isUp ? UI_ICONS.thumbUp : UI_ICONS.thumbDown}<span class="fc27e-sr-only">${
        isUp ? '👍' : '👎'
      }</span>${communityRating.upvotePct}%`;
      badge.appendChild(commSpan);
    }

    if (subText) {
      const subSpan = document.createElement('span');
      subSpan.className = 'fc27e-sbc-tile-sub';
      subSpan.textContent = subText;
      badge.appendChild(subSpan);
    }

    const favBtn = document.createElement('button');
    favBtn.type = 'button';
    favBtn.className = `fc27e-tile-act${isFav ? ' is-fav' : ''}`;
    favBtn.dataset.tileAct = 'fav';
    favBtn.title = isFav ? '取消收藏此 SBC' : '收藏此 SBC（置頂／快速篩選）';
    favBtn.innerHTML = `${isFav ? UI_ICONS.starFilled : UI_ICONS.star}<span class="fc27e-sr-only">${
      isFav ? '★' : '☆'
    }</span>`;
    favBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const nowFav = this.sbcHubPrefs.toggleFavorite(setSummary.id);
      this.decorateSBCTile(rootEl, setSummary);
      this.showToast(
        nowFav ? `已收藏 SBC「${setSummary.name}」` : `已取消收藏「${setSummary.name}」`,
        'info'
      );
    });
    badge.appendChild(favBtn);

    const hideBtn = document.createElement('button');
    hideBtn.type = 'button';
    hideBtn.className = 'fc27e-tile-act';
    hideBtn.dataset.tileAct = 'hide';
    hideBtn.title = isHidden ? '還原顯示此 SBC' : '隱藏此 SBC（可在頂部工具列還原）';
    hideBtn.innerHTML = isHidden ? UI_ICONS.eye : UI_ICONS.eyeOff;
    hideBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const nowHidden = this.sbcHubPrefs.toggleHidden(setSummary.id);
      this.decorateSBCTile(rootEl, setSummary);
      this.showToast(
        nowHidden ? `已隱藏 SBC「${setSummary.name}」` : `已還原「${setSummary.name}」`,
        'info'
      );
    });
    badge.appendChild(hideBtn);

    const tipLines: string[] = [
      `${setSummary.name} · ${assessment.badgeText} (${assessment.score}/100)`,
      `獎勵：${assessment.rewardSummary}${
        assessment.estimatedRewardValue
          ? ` (保守估值 ~${formatCompactPrice(assessment.estimatedRewardValue)})`
          : ''
      }`,
    ];
    if (communityRating && communityRating.totalVotes > 0) {
      tipLines.push(
        `EasySBC 社群評分：${communityRating.upvotePct}% 好評（${communityRating.upVotes} 讚 / ${communityRating.downVotes} 踩 · 共 ${communityRating.totalVotes} 票）`
      );
    }
    if (assessment.estimatedMarketCost) {
      tipLines.push(
        `預估成本：~${formatCompactPrice(assessment.estimatedMarketCost)}${
          communityRating && (communityRating.psPrice || communityRating.pcPrice)
            ? `（EasySBC ${this.deps.settings.pricePlatform === 'pc' ? 'PC' : 'PS5'} 實時）`
            : ''
        }`
      );
    }
    if (assessment.flags.length > 0) {
      tipLines.push(`標籤：${assessment.flags.join(' · ')}`);
    }
    if (assessment.reasons.length > 0) {
      tipLines.push(assessment.reasons.join('；'));
    }
    badge.title = tipLines.join('\n');

    rootEl.appendChild(badge);
    this.applySBCHubFilterToTile(rootEl);
  }

  public redecorateVisibleCards(): void {
    if (typeof document === 'undefined') return;
    document.querySelectorAll<HTMLElement>('[data-fc27e-card="1"]').forEach((el) => {
      const item = this.decoratedCards.get(el);
      if (item) {
        this.decorateCard(el, item);
      }
    });
    document.querySelectorAll<HTMLElement>('[data-fc27e-detail="1"]').forEach((el) => {
      const item = this.decoratedDetailPanels.get(el);
      if (item) {
        this.decoratePlayerDetail(el, item);
      }
    });
    document.querySelectorAll<HTMLElement>('[data-fc27e-sbc-tile="1"]').forEach((el) => {
      const summary = this.decoratedSbcTiles.get(el);
      if (summary) {
        this.decorateSBCTile(el, summary);
      }
    });
    this.applySBCHubFilters();
  }

  private getSoftbanPillInfo(): {
    text: string;
    html: string;
    className: string;
    title: string;
    level: 'safe' | 'caution' | 'danger';
  } {
    const st = this.softbanTracker.getStatus();
    const text = `SBC ${st.lastHourCount}/${st.hourlyLimit}h · ${st.last24hCount}/24h`;
    const html = `${UI_ICONS.shield}<span>${text}</span>`;
    const resetHint =
      st.nextResetInMin > 0 ? `\n最快 ${st.nextResetInMin} 分鐘後釋放最早 1 次 1h 額度` : '';
    const levelLabel =
      st.level === 'danger'
        ? '高風險（接近 EA Softban 上限，建議暫停幾分鐘）'
        : st.level === 'caution'
        ? '注意（接近 1 小時高頻區）'
        : '安全';
    const title = `PaleTools 防 Softban 計數器（本地記錄）\n過去 1 小時：${st.lastHourCount} / ${st.hourlyLimit} 次\n過去 24 小時：${st.last24hCount} / ${st.dailyLimit} 次\n狀態：${levelLabel}${resetHint}`;
    return {
      text,
      html,
      className: `fc27e-softban-pill is-${st.level}`,
      title,
      level: st.level,
    };
  }

  private renderSoftbanPillHtml(): string {
    const info = this.getSoftbanPillInfo();
    return `<span class="${info.className}" data-el="softban-pill" data-softban-level="${info.level}" title="${this.escapeHtml(info.title)}">${info.html}</span>`;
  }

  private syncSoftbanDom(): void {
    if (typeof document === 'undefined') return;
    const info = this.getSoftbanPillInfo();
    document.querySelectorAll<HTMLElement>('[data-el="softban-pill"]').forEach((el) => {
      el.className = info.className;
      el.dataset.softbanLevel = info.level;
      el.title = info.title;
      el.innerHTML = info.html;
    });
  }

  public injectSBCHubToolbar(containerEl: HTMLElement): void {
    if (!containerEl) return;
    if (!this.deps.settings.enableSbcHubToolbar) {
      containerEl.querySelectorAll('.fc27e-sbc-hub-toolbar').forEach((el) => el.remove());
      return;
    }

    const existing = containerEl.querySelector('.fc27e-sbc-hub-toolbar') as HTMLElement | null;
    if (existing) {
      this.syncSBCHubToolbarDom();
      this.applySBCHubFilters();
      return;
    }

    const bar = document.createElement('div');
    bar.className = 'fc27e-sbc-hub-toolbar';
    bar.style.order = '-9999';
    bar.innerHTML = `
      <input type="search" class="fc27e-hub-search" data-hub="search" placeholder="搜尋 SBC 名稱 / 獎勵..." />
      <button type="button" class="fc27e-hub-chip" data-hub-toggle="onlyFavorites">${UI_ICONS.star}<span>收藏</span></button>
      <button type="button" class="fc27e-hub-chip" data-hub-toggle="onlyRepeatable">${UI_ICONS.repeat}<span>可重複</span></button>
      <button type="button" class="fc27e-hub-chip" data-hub-toggle="onlyHighCommunity"><span>好評 ≥75%</span></button>
      <button type="button" class="fc27e-hub-chip" data-hub-toggle="onlyWorthDoing"><span>必做 / 值得</span></button>
      <button type="button" class="fc27e-hub-chip" data-hub-toggle="showHidden">${UI_ICONS.eyeOff}<span>已隱藏</span></button>
      <select class="fc27e-hub-sort" data-hub="sort" aria-label="SBC 排序">
        <option value="default">排序：預設（收藏置頂）</option>
        <option value="community_desc">排序：社群好評高→低</option>
        <option value="score_desc">排序：性價比評分高→低</option>
        <option value="cost_asc">排序：預估成本低→高</option>
        <option value="name_asc">排序：名稱 A→Z</option>
      </select>
      <button type="button" class="fc27e-btn fc27e-btn-sm" data-hub="unhide-all" style="display:none;">${UI_ICONS.eye}<span>全部還原</span></button>
      ${this.renderSoftbanPillHtml()}
      <span style="margin-left:auto;color:var(--fc-text-2);font-size:10px;" data-hub="count"></span>
    `;

    for (const evName of ['mousedown', 'pointerdown', 'click', 'keydown']) {
      bar.addEventListener(evName, (e) => e.stopPropagation());
    }

    const searchInput = bar.querySelector('[data-hub="search"]') as HTMLInputElement | null;
    searchInput?.addEventListener('input', () => {
      this.sbcHubPrefs.setFilter({ searchQuery: searchInput.value });
    });

    bar.querySelectorAll<HTMLButtonElement>('[data-hub-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.hubToggle as
          | 'onlyFavorites'
          | 'onlyRepeatable'
          | 'onlyHighCommunity'
          | 'onlyWorthDoing'
          | 'showHidden';
        const cur = this.sbcHubPrefs.getFilter();
        this.sbcHubPrefs.setFilter({ [key]: !cur[key] });
      });
    });

    const sortSel = bar.querySelector('[data-hub="sort"]') as HTMLSelectElement | null;
    sortSel?.addEventListener('change', () => {
      this.sbcHubPrefs.setFilter({ sortBy: sortSel.value as SBCHubSortMode });
    });

    bar.querySelector('[data-hub="unhide-all"]')?.addEventListener('click', () => {
      const restored = this.sbcHubPrefs.unhideAll();
      if (restored > 0) {
        this.redecorateVisibleCards();
        this.showToast(`已還原 ${restored} 個已隱藏 SBC`, 'info');
      }
    });

    containerEl.prepend(bar);
    this.syncSBCHubToolbarDom();
    this.applySBCHubFilters();
  }

  private syncSBCHubToolbarDom(): void {
    if (typeof document === 'undefined') return;
    const f = this.sbcHubPrefs.getFilter();
    const counts = this.sbcHubPrefs.getCounts();

    document.querySelectorAll<HTMLElement>('.fc27e-sbc-hub-toolbar').forEach((bar) => {
      const searchEl = bar.querySelector('[data-hub="search"]') as HTMLInputElement | null;
      if (searchEl && document.activeElement !== searchEl && searchEl.value !== f.searchQuery) {
        searchEl.value = f.searchQuery;
      }
      const toggleLabels: Record<string, { active: boolean; html: string }> = {
        onlyFavorites: {
          active: f.onlyFavorites,
          html: `${UI_ICONS.star}<span>${counts.favoriteCount > 0 ? `收藏 (${counts.favoriteCount})` : '收藏'}</span>`,
        },
        onlyRepeatable: { active: f.onlyRepeatable, html: `${UI_ICONS.repeat}<span>可重複</span>` },
        onlyHighCommunity: { active: f.onlyHighCommunity, html: '<span>好評 ≥75%</span>' },
        onlyWorthDoing: { active: f.onlyWorthDoing, html: '<span>必做 / 值得</span>' },
        showHidden: {
          active: f.showHidden,
          html: `${UI_ICONS.eyeOff}<span>${counts.hiddenCount > 0 ? `已隱藏 (${counts.hiddenCount})` : '已隱藏'}</span>`,
        },
      };
      bar.querySelectorAll<HTMLButtonElement>('[data-hub-toggle]').forEach((btn) => {
        const key = btn.dataset.hubToggle ?? '';
        const info = toggleLabels[key];
        if (!info) return;
        btn.classList.toggle('is-active', info.active);
        btn.innerHTML = info.html;
      });
      const sortEl = bar.querySelector('[data-hub="sort"]') as HTMLSelectElement | null;
      if (sortEl && sortEl.value !== f.sortBy) {
        sortEl.value = f.sortBy;
      }
      const unhideBtn = bar.querySelector('[data-hub="unhide-all"]') as HTMLButtonElement | null;
      if (unhideBtn) {
        unhideBtn.style.display = counts.hiddenCount > 0 ? '' : 'none';
      }
    });
    this.syncSoftbanDom();
  }

  private applySBCHubFilterToTile(tileEl: HTMLElement): boolean {
    const meta = this.decoratedSbcTileMeta.get(tileEl);
    if (!meta) return true;
    const { summary, assessment } = meta;
    const f = this.sbcHubPrefs.getFilter();
    const isFav = this.sbcHubPrefs.isFavorite(summary.id);
    const isHidden = this.sbcHubPrefs.isHidden(summary.id);

    let visible = true;
    if (!this.deps.settings.enableSbcHubToolbar) {
      tileEl.classList.remove('fc27e-tile-hidden', 'fc27e-tile-fav', 'fc27e-tile-is-hidden-marked');
      tileEl.style.order = '';
      return true;
    }

    if (isHidden && !f.showHidden) visible = false;
    if (visible && f.onlyFavorites && !isFav) visible = false;
    if (visible && f.onlyRepeatable && !summary.repeatable) visible = false;
    if (visible && f.onlyHighCommunity) {
      const comm = assessment.communityRating;
      if (!comm || comm.totalVotes <= 0 || comm.upvotePct < 75) visible = false;
    }
    if (visible && f.onlyWorthDoing) {
      if (assessment.verdict !== 'must_do' && assessment.verdict !== 'worth_it') visible = false;
    }
    if (visible && f.searchQuery.trim()) {
      const q = f.searchQuery.trim().toLowerCase();
      const hay = `${summary.name} ${summary.description ?? ''} ${assessment.rewardSummary}`.toLowerCase();
      if (!hay.includes(q)) visible = false;
    }

    tileEl.classList.toggle('fc27e-tile-hidden', !visible);
    tileEl.classList.toggle('fc27e-tile-fav', isFav);
    tileEl.classList.toggle('fc27e-tile-is-hidden-marked', isHidden && f.showHidden);
    return visible;
  }

  public applySBCHubFilters(): void {
    if (typeof document === 'undefined') return;
    const tiles = Array.from(document.querySelectorAll<HTMLElement>('[data-fc27e-sbc-tile="1"]'));
    const f = this.sbcHubPrefs.getFilter();
    let visibleCount = 0;

    const byParent = new Map<HTMLElement, HTMLElement[]>();
    for (const tile of tiles) {
      if (this.applySBCHubFilterToTile(tile)) {
        visibleCount += 1;
      }
      const parent = tile.parentElement;
      if (parent) {
        const arr = byParent.get(parent) ?? [];
        arr.push(tile);
        byParent.set(parent, arr);
      }
    }

    if (this.deps.settings.enableSbcHubToolbar) {
      for (const [, group] of byParent.entries()) {
        if (f.sortBy === 'default') {
          for (const el of group) {
            const setId = el.dataset.sbcSetId ?? '';
            el.style.order = this.sbcHubPrefs.isFavorite(setId) ? '-1' : '';
          }
          continue;
        }
        const sorted = group.slice().sort((a, b) => {
          const ma = this.decoratedSbcTileMeta.get(a);
          const mb = this.decoratedSbcTileMeta.get(b);
          if (!ma || !mb) return 0;
          if (f.sortBy === 'community_desc') {
            const pa = ma.assessment.communityRating?.totalVotes
              ? ma.assessment.communityRating.upvotePct
              : -1;
            const pb = mb.assessment.communityRating?.totalVotes
              ? mb.assessment.communityRating.upvotePct
              : -1;
            if (pb !== pa) return pb - pa;
          } else if (f.sortBy === 'score_desc') {
            if (mb.assessment.score !== ma.assessment.score) {
              return mb.assessment.score - ma.assessment.score;
            }
          } else if (f.sortBy === 'cost_asc') {
            const ca = ma.assessment.estimatedMarketCost ?? Number.MAX_SAFE_INTEGER;
            const cb = mb.assessment.estimatedMarketCost ?? Number.MAX_SAFE_INTEGER;
            if (ca !== cb) return ca - cb;
          } else if (f.sortBy === 'name_asc') {
            const cmp = ma.summary.name.localeCompare(mb.summary.name);
            if (cmp !== 0) return cmp;
          }
          const fa = this.sbcHubPrefs.isFavorite(ma.summary.id) ? 1 : 0;
          const fb = this.sbcHubPrefs.isFavorite(mb.summary.id) ? 1 : 0;
          return fb - fa;
        });
        sorted.forEach((el, idx) => {
          el.style.order = String(idx + 1);
        });
      }
    }

    document.querySelectorAll<HTMLElement>('.fc27e-sbc-hub-toolbar [data-hub="count"]').forEach((el) => {
      el.textContent = tiles.length > 0 ? `顯示 ${visibleCount}/${tiles.length}` : '';
    });
  }

  private formatDecimalPillContent(dec: SquadDecimalRating | null): {
    html: string;
    title: string;
  } {
    if (!dec || dec.filledCount === 0) {
      return {
        html: 'OVR —',
        title: '精確小數陣容評分（填入球員後即時計算）',
      };
    }
    const decStr = dec.decimalRating.toFixed(2);
    const gapHtml =
      dec.pointsToNext > 0 && dec.nextRating <= 99
        ? ` <small>· 差 ${dec.pointsToNext} 分升 ${dec.nextRating}</small>`
        : '';
    return {
      html: `OVR ${decStr}${gapHtml}`,
      title: `EA 官方精確陣容評分：${dec.integerRating}（小數 ${decStr} · 已放 ${dec.filledCount}/11 人${
        dec.pointsToNext > 0 && dec.nextRating <= 99
          ? ` · 再加 ${dec.pointsToNext} 評分點升至 ${dec.nextRating}`
          : ''
      }）`,
    };
  }

  public updateLiveSquadRatings(ratings: number[]): void {
    this.liveDecimalRating = calcSquadRatingDecimal(ratings);
    if (typeof document === 'undefined') return;
    const fmt = this.formatDecimalPillContent(this.liveDecimalRating);
    document.querySelectorAll<HTMLElement>('[data-el="decimal-pill"]').forEach((el) => {
      el.style.display = '';
      el.innerHTML = fmt.html;
      el.title = fmt.title;
      el.dataset.decimalRating = this.liveDecimalRating
        ? this.liveDecimalRating.decimalRating.toFixed(2)
        : '';
      el.dataset.pointsToNext = this.liveDecimalRating
        ? String(this.liveDecimalRating.pointsToNext)
        : '';
    });
    this.syncNativePitchDecimal(this.liveDecimalRating);
  }

  public async handleApplyBoundOrDefaultTemplate(): Promise<void> {
    const challenge = await this.deps.bridge.getCurrentChallenge();
    if (!challenge) {
      this.showToast('請先進入任何 SBC 挑戰頁面', 'warning');
      return;
    }
    const bound = this.deps.templateStore.getBoundTemplate(challenge);
    if (bound) {
      await this.handleApplyTemplate(bound);
      return;
    }
    const all = this.deps.templateStore.getAll();
    const fallback =
      challenge.kind === 'streamlined'
        ? all.find((t) => t.targetMode === 'streamlined') ?? all[0]
        : all.find((t) => t.id === 'preset-dups-storage') ?? all[0];
    if (fallback) {
      await this.handleApplyTemplate(fallback);
    }
  }

  private async syncInlineSBCBarDom(): Promise<void> {
    if (typeof document === 'undefined') return;
    const bars = Array.from(document.querySelectorAll<HTMLElement>('.fc27e-inline-sbc-bar'));
    void this.syncNativeHeaderSbcActions();
    if (bars.length === 0) return;

    const challenge = await this.deps.bridge.getCurrentChallenge();
    if (!this.mounted || typeof document === 'undefined') return;
    const boundTpl = challenge ? this.deps.templateStore.getBoundTemplate(challenge) : null;
    const allTemplates = this.deps.templateStore.getAll();

    const effectiveDec: SquadDecimalRating | null =
      challenge?.kind === 'streamlined'
        ? null
        : this.liveDecimalRating ??
          (this.lastTradResult && this.solvedChallengeId === challenge?.id
            ? calcSquadRatingDecimal(this.lastTradResult.squad.map((p) => p?.rating ?? 0))
            : null);
    const decFmt = this.formatDecimalPillContent(effectiveDec);
    this.syncNativePitchDecimal(effectiveDec);

    let verdictBadgeHtml = '';
    let verdictClass = 'fc27e-verdict-pill';
    let verdictTitle = '';
    if (challenge) {
      const comm =
        this.deps.sbcCommunityService?.lookup({
          setId: challenge.setId,
          imageId: challenge.setImageId,
          rewardDefIds: extractRewardDefIds(challenge.awards),
          setName: challenge.setName,
          name: challenge.name,
        }) ?? null;
      const assessment = evaluateSBCChallengeValue(
        challenge,
        {
          traditional:
            challenge.kind === 'traditional' && this.solvedChallengeId === challenge.id
              ? this.lastTradResult
              : null,
          streamlined:
            challenge.kind === 'streamlined' && this.solvedChallengeId === challenge.id
              ? this.lastStreamResult
              : null,
        },
        { communityRating: comm, platform: this.deps.settings.pricePlatform }
      );
      verdictClass = `fc27e-verdict-pill is-${assessment.verdict}`;
      const commSuffix =
        comm && comm.totalVotes > 0
          ? ` · ${comm.upvotePct >= 50 ? UI_ICONS.thumbUp : UI_ICONS.thumbDown}${comm.upvotePct}%`
          : '';
      verdictBadgeHtml = `${this.escapeHtml(assessment.badgeText)}${commSuffix}`;
      verdictTitle = `${assessment.verdictLabel} (${assessment.score}/100)${
        assessment.estimatedMarketCost
          ? ` · 預估市價 ~${formatCompactPrice(assessment.estimatedMarketCost)}`
          : ''
      }`;
    }

    const plans =
      challenge && this.solvedChallengeId === challenge.id
        ? challenge.kind === 'traditional'
          ? this.tradPlans.map((p) => ({
              id: p.id,
              label: p.name,
              ok: p.result.success,
              meta: `OVR ${p.result.evaluation.squadRating} · ${p.totalStreamlinedScore}分`,
            }))
          : this.streamPlans.map((p) => ({
              id: p.id,
              label: p.name,
              ok: p.result.success,
              meta: `+${p.result.addedScore}`,
            }))
        : [];

    for (const bar of bars) {
      const decEl = bar.querySelector('[data-el="decimal-pill"]') as HTMLElement | null;
      if (decEl) {
        if (challenge?.kind === 'streamlined') {
          decEl.style.display = 'none';
        } else {
          decEl.style.display = '';
          decEl.innerHTML = decFmt.html;
          decEl.title = decFmt.title;
          decEl.dataset.decimalRating = effectiveDec ? effectiveDec.decimalRating.toFixed(2) : '';
          decEl.dataset.pointsToNext = effectiveDec ? String(effectiveDec.pointsToNext) : '';
        }
      }

      const verdictEl = bar.querySelector('[data-el="inline-verdict"]') as HTMLElement | null;
      if (verdictEl) {
        if (verdictBadgeHtml) {
          verdictEl.style.display = '';
          verdictEl.className = verdictClass;
          verdictEl.innerHTML = verdictBadgeHtml;
          verdictEl.title = verdictTitle;
        } else {
          verdictEl.style.display = 'none';
        }
      }

      const tplBtn = bar.querySelector('[data-act="tpl"]') as HTMLButtonElement | null;
      if (tplBtn) {
        if (boundTpl) {
          const shortName =
            boundTpl.name.length > 12 ? `${boundTpl.name.slice(0, 12)}…` : boundTpl.name;
          tplBtn.innerHTML = `${UI_ICONS.doc}<span>${this.escapeHtml(shortName)}</span>`;
          tplBtn.title = `已綁定模板「${boundTpl.name}」${
            boundTpl.recipeText ? ` (${boundTpl.recipeText})` : ''
          } — 點擊或 Alt+T 立即套用`;
          tplBtn.dataset.boundTplId = boundTpl.id;
        } else {
          tplBtn.innerHTML = `${UI_ICONS.doc}<span>套用模板</span>`;
          tplBtn.title = '打開模板頁（按綁定圖示可為呢個 SBC 綁定專屬模板，Alt+T 一鍵套用）';
          delete tplBtn.dataset.boundTplId;
        }
      }

      const bindRow = bar.querySelector('[data-el="inline-bind-row"]') as HTMLElement | null;
      if (bindRow) {
        if (this.inlineBindOpen && challenge) {
          bindRow.style.display = '';
          bindRow.innerHTML = `
            <span>綁定模板到此 SBC：</span>
            <select class="fc27e-hub-sort" data-act="bind-select" style="flex:1;min-width:140px;">
              <option value="">（未綁定）</option>
              ${allTemplates
                .map(
                  (t) =>
                    `<option value="${this.escapeHtml(t.id)}" ${
                      boundTpl?.id === t.id ? 'selected' : ''
                    }>${this.escapeHtml(t.name)}${
                      t.recipeText ? ` [${this.escapeHtml(t.recipeText)}]` : ''
                    }</option>`
                )
                .join('')}
            </select>
          `;
        } else {
          bindRow.style.display = 'none';
        }
      }

      const returnTlBtn = bar.querySelector('[data-act="return-tl"]') as HTMLButtonElement | null;
      if (returnTlBtn) {
        const pendingCount = this.pendingReturnTlDefIds.size;
        if (pendingCount > 0) {
          returnTlBtn.style.display = '';
          returnTlBtn.innerHTML = `${UI_ICONS.inbox}<span>轉會同卡送返球會 (${pendingCount})</span>`;
          returnTlBtn.disabled = this.busy;
        } else {
          returnTlBtn.style.display = 'none';
        }
      }

      const plansRow = bar.querySelector('[data-el="inline-plans"]') as HTMLElement | null;
      if (plansRow) {
        if (plans.length > 0) {
          plansRow.style.display = '';
          plansRow.innerHTML = plans
            .map(
              (p) =>
                `<button type="button" class="fc27e-inline-plan-chip ${
                  p.id === this.selectedPlanId ? 'is-selected' : ''
                }" data-inline-plan="${p.id}" style="${p.ok ? '' : 'opacity:0.5;'}">${renderPlanIcon(
                  p.id
                )}<span>${this.escapeHtml(p.label)} · ${this.escapeHtml(p.meta)}</span></button>`
            )
            .join('');
        } else {
          plansRow.style.display = 'none';
          plansRow.innerHTML = '';
        }
      }
    }

    this.syncSoftbanDom();
  }

  public injectInlineSBCBar(containerEl: HTMLElement): void {
    if (!containerEl) return;
    if (containerEl.querySelector('.fc27e-inline-sbc-bar')) {
      void this.syncInlineSBCBarDom();
      return;
    }
    const bar = document.createElement('div');
    bar.className = 'fc27e-inline-sbc-bar';
    bar.innerHTML = `
      <div class="fc27e-inline-sbc-top">
        <div class="fc27e-inline-sbc-meta">
          <span class="fc27e-decimal-pill" data-el="decimal-pill">OVR —</span>
          <span class="fc27e-verdict-pill" data-el="inline-verdict" style="display:none;"></span>
        </div>
        <div class="fc27e-inline-sbc-meta">
          ${this.renderSoftbanPillHtml()}
          <span class="fc27e-inline-status"></span>
        </div>
      </div>
      <div class="fc27e-inline-sbc-actions">
        <button type="button" class="fc27e-btn fc27e-btn-primary fc27e-btn-sm" data-act="solve">${UI_ICONS.bolt}<span>智能一鍵填陣</span></button>
        <button type="button" class="fc27e-btn fc27e-btn-sm" data-act="dups">${UI_ICONS.layers}<span>只交重複卡</span></button>
        <button type="button" class="fc27e-btn fc27e-btn-sm" data-act="tpl">${UI_ICONS.doc}<span>套用模板</span></button>
        <button type="button" class="fc27e-btn fc27e-btn-sm" data-act="bind-toggle" title="綁定常用模板到呢個 SBC（之後一按或 Alt+T 即用）" aria-label="綁定模板">${UI_ICONS.pin}</button>
        <button type="button" class="fc27e-btn fc27e-btn-success fc27e-btn-sm" data-act="return-tl" style="display:none;" title="將剛才提交 SBC 所釋放嘅轉會名單同卡送返球會">${UI_ICONS.inbox}<span>轉會同卡送返球會</span></button>
        <button type="button" class="fc27e-btn fc27e-btn-sm" data-act="clear" title="清空目前陣容" aria-label="清空陣容">${UI_ICONS.trash}</button>
        <button type="button" class="fc27e-btn fc27e-btn-sm" data-act="open">${UI_ICONS.sliders}<span>面板</span></button>
      </div>
      <div class="fc27e-inline-bind-row" data-el="inline-bind-row" style="display:none;"></div>
      <div class="fc27e-inline-plans" data-el="inline-plans" style="display:none;"></div>
    `;
    bar.querySelector('[data-act="solve"]')?.addEventListener('click', () => {
      void this.handleSolveCurrent('complete');
    });
    bar.querySelector('[data-act="dups"]')?.addEventListener('click', () => {
      void this.handleSolveCurrent('duplicates_only');
    });
    bar.querySelector('[data-act="tpl"]')?.addEventListener('click', async () => {
      const challenge = await this.deps.bridge.getCurrentChallenge();
      const bound = challenge ? this.deps.templateStore.getBoundTemplate(challenge) : null;
      if (bound) {
        await this.handleApplyTemplate(bound);
      } else {
        this.openDrawer('templates');
      }
    });
    bar.querySelector('[data-act="bind-toggle"]')?.addEventListener('click', () => {
      this.inlineBindOpen = !this.inlineBindOpen;
      void this.syncInlineSBCBarDom();
    });
    bar.querySelector('[data-act="return-tl"]')?.addEventListener('click', () => {
      void this.handleReturnUnblockedTransferToClub();
    });
    bar.querySelector('[data-act="clear"]')?.addEventListener('click', () => {
      void this.handleClearCurrent();
    });
    bar.querySelector('[data-act="open"]')?.addEventListener('click', () => {
      this.openDrawer('sbc');
    });
    bar.addEventListener('click', (e) => {
      const target = e.target as HTMLElement | null;
      const planBtn = target?.closest?.('[data-inline-plan]') as HTMLElement | null;
      if (planBtn) {
        const pid = planBtn.dataset.inlinePlan as SBCPlanId | undefined;
        if (pid) void this.handleSelectPlan(pid);
      }
    });
    bar.addEventListener('change', async (e) => {
      const target = e.target as HTMLSelectElement | null;
      if (target?.dataset.act !== 'bind-select') return;
      const challenge = await this.deps.bridge.getCurrentChallenge();
      if (!challenge) return;
      const tplId = target.value;
      if (!tplId) {
        this.deps.templateStore.unbindChallenge(challenge);
        this.showToast(`已取消「${challenge.name}」嘅模板綁定`, 'info');
      } else if (this.deps.templateStore.bindToChallenge(challenge, tplId)) {
        const tpl = this.deps.templateStore.getById(tplId);
        this.showToast(`已將模板「${tpl?.name ?? tplId}」綁定至「${challenge.name}」`, 'success');
      }
      this.inlineBindOpen = false;
      void this.syncInlineSBCBarDom();
    });
    containerEl.prepend(bar);
    this.syncLiveStatusDom();
    void this.syncInlineSBCBarDom();
  }

  private isPreviewPackContainer(containerEl: HTMLElement): boolean {
    try {
      if (
        containerEl.matches?.('.ut-unassigned-view, .ut-unassigned-items-view') ||
        Boolean(containerEl.closest?.('.ut-unassigned-view, .ut-unassigned-items-view'))
      ) {
        return false;
      }
      const cls = typeof containerEl.className === 'string' ? containerEl.className : '';
      if (/pack-?preview|preview-?pack/i.test(cls)) {
        return true;
      }
      const modal =
        (containerEl.closest?.(
          '.ea-dialog-view, .ut-store-reveal-modal, [role="dialog"]'
        ) as HTMLElement | null) ?? containerEl;
      // Only match FC Points or explicit pack-preview timers/views — NEVER .currency-coins
      // (regular opened packs render .currency-coins on Quick Sell All / discard buttons!).
      if (
        modal.querySelector(
          '.currency-points, .pack-preview-timer, .preview-timer, .ut-pack-preview-timer, .ut-store-pack-preview-view'
        )
      ) {
        return true;
      }
      const headerEl = modal.querySelector(
        'header, .ut-navigation-bar-view, .ea-dialog-view-header, .dialog-header, .title, h1, h2'
      );
      const headerText = headerEl?.textContent ?? '';
      if (/preview\s*pack|pack\s*preview|預覽組合包|预览组合包|預覽包|预览包/i.test(headerText)) {
        return true;
      }
    } catch {
      // ignore
    }
    return false;
  }

  public injectInlinePackBar(
    containerEl: HTMLElement,
    stats?: { totalCount?: number; duplicateCount?: number; hasItems: boolean }
  ): void {
    if (!containerEl) return;
    if (containerEl.closest?.('.fc27e-inline-pack-bar')) return;

    const existing = containerEl.querySelector('.fc27e-inline-pack-bar') as HTMLDivElement | null;
    if ((stats && stats.hasItems === false) || this.isPreviewPackContainer(containerEl)) {
      existing?.remove();
      return;
    }

    const isInModal = Boolean(
      containerEl.matches?.('.ut-store-reveal-modal-list-view, .ea-dialog-view, .view-modal-container, [role="dialog"]') ||
        containerEl.closest?.('.ut-store-reveal-modal-list-view, .ea-dialog-view, .view-modal-container, [role="dialog"]')
    );

    let bar = existing;
    if (!bar) {
      bar = document.createElement('div');
      bar.className = `fc27e-inline-pack-bar${isInModal ? ' is-in-modal' : ''}`;
      bar.innerHTML = `
        <span class="fc27e-inline-pack-meta" data-el="pack-bar-meta">${UI_ICONS.pack}<span>開包／未分配</span></span>
        <button type="button" class="fc27e-btn fc27e-btn-success fc27e-btn-sm" data-act="smart-org" title="新卡入球會、不可交易重複入 SBC 倉庫、可交易重複入轉會名單（絕不 Quick Sell）">${UI_ICONS.check}<span>一鍵全整理</span></button>
        <button type="button" class="fc27e-btn fc27e-btn-primary fc27e-btn-sm" data-act="dup-storage" title="只將不可交易重複卡批量送入 SBC 倉庫">${UI_ICONS.inbox}<span>重複卡入倉庫</span></button>
        <button type="button" class="fc27e-btn fc27e-btn-danger fc27e-btn-sm" data-act="abort">${UI_ICONS.stop}<span>停止</span></button>
        <button type="button" class="fc27e-btn fc27e-btn-sm" data-act="open-pack" title="打開開包與設定分頁">${UI_ICONS.sliders}<span>面板</span></button>
        <span class="fc27e-inline-status"></span>
      `;
      const blockParentGestures = (e: Event) => {
        e.stopPropagation();
      };
      for (const evName of ['pointerdown', 'mousedown', 'touchstart', 'mouseup', 'touchend', 'click']) {
        bar.addEventListener(evName, blockParentGestures);
      }
      bar.querySelectorAll<HTMLElement>('[data-act]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const act = btn.dataset.act;
          if (act) this.dispatchPackBarAction(act, 'click');
        });
      });

      // Place bar cleanly AFTER modal headers / close X buttons (and before item lists) so it never covers EA's X button
      const directList = Array.from(containerEl.children).find((ch) =>
        ch.matches?.(
          'ul.itemList, .itemList, .ut-list-view, .ut-item-list-view, .paginated-item-list, .list-container, .ut-store-reveal-modal-list-view-list'
        )
      ) as HTMLElement | undefined;
      if (directList) {
        containerEl.insertBefore(bar, directList);
      } else {
        let insertAfter: Element | null = null;
        for (const ch of Array.from(containerEl.children)) {
          if (
            ch.matches?.(
              'header, .ut-navigation-bar-view, [class*="header" i], [class*="close" i], button'
            )
          ) {
            insertAfter = ch;
          } else {
            break;
          }
        }
        if (insertAfter && insertAfter.nextSibling) {
          containerEl.insertBefore(bar, insertAfter.nextSibling);
        } else if (insertAfter) {
          containerEl.appendChild(bar);
        } else {
          containerEl.prepend(bar);
        }
      }
    } else {
      bar.classList.toggle('is-in-modal', isInModal);
    }

    const metaEl = bar.querySelector('[data-el="pack-bar-meta"]');
    if (metaEl) {
      if (typeof stats?.totalCount === 'number' && stats.totalCount > 0) {
        metaEl.innerHTML =
          typeof stats.duplicateCount === 'number'
            ? `${UI_ICONS.pack}<span>開包結果：${stats.totalCount} 張（重複 ${stats.duplicateCount}）</span>`
            : `${UI_ICONS.pack}<span>開包結果：${stats.totalCount} 張</span>`;
      } else {
        metaEl.innerHTML = `${UI_ICONS.pack}<span>開包／未分配一鍵處理</span>`;
      }
    }

    const dupBtn = bar.querySelector('[data-act="dup-storage"]');
    if (dupBtn) {
      dupBtn.innerHTML =
        typeof stats?.duplicateCount === 'number' && stats.duplicateCount > 0
          ? `${UI_ICONS.inbox}<span>重複卡入倉庫 (${stats.duplicateCount})</span>`
          : `${UI_ICONS.inbox}<span>重複卡入倉庫</span>`;
    }

    this.syncLiveStatusDom();
  }

  private persistSettings(): void {
    safeLocalStorageSet(SETTINGS_LS_KEY, JSON.stringify(this.deps.settings));
    this.deps.actionQueue.updateOptions({
      minDelayMs: this.deps.settings.rateLimitMinDelayMs,
      maxDelayMs: this.deps.settings.rateLimitMaxDelayMs,
      maxPerMinute: this.deps.settings.rateLimitMaxPerMinute,
    });
    this.deps.onStateChange?.();
  }

  private attachDragAndClick(el: HTMLButtonElement): void {
    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let initRight = 16;
    let initBottom = 18;
    let lastToggleAt = 0;
    let lastToggleEvent = '';

    const fireFabToggle = (evType: string) => {
      const now = Date.now();
      if (now - lastToggleAt < 350 && lastToggleEvent !== '' && lastToggleEvent !== evType) {
        return;
      }
      lastToggleAt = now;
      lastToggleEvent = evType;
      this.toggleDrawer();
    };

    el.addEventListener('pointerdown', (e) => {
      dragging = true;
      moved = false;
      startX = e.clientX;
      startY = e.clientY;
      initRight = parseFloat(el.style.right) || 16;
      initBottom = parseFloat(el.style.bottom) || 18;
      el.setPointerCapture?.(e.pointerId);
    });

    el.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.abs(dx) > 12 || Math.abs(dy) > 12) moved = true;
      if (!moved) return;
      const maxR = Math.max(12, window.innerWidth - 96);
      const maxB = Math.max(12, window.innerHeight - 48);
      el.style.right = `${Math.min(maxR, Math.max(8, initRight - dx))}px`;
      el.style.bottom = `${Math.min(maxB, Math.max(8, initBottom - dy))}px`;
    });

    el.addEventListener('pointerup', () => {
      if (!dragging) return;
      dragging = false;
      if (!moved) fireFabToggle('pointerup');
    });

    el.addEventListener('pointercancel', () => {
      dragging = false;
    });

    el.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!moved) fireFabToggle('click');
      moved = false;
    });
  }

  private mergeInSquadFlags(target: Set<number>, items?: NormalizedPlayerItem[]): void {
    if (!items) return;
    for (const it of items) {
      if (it.inSquad && !it.isStorage && !it.isUnassigned) {
        target.add(it.id);
      }
    }
  }

  public async handleSolveCurrent(
    streamMode: 'complete' | 'duplicates_only' = 'complete'
  ): Promise<TraditionalSolveResult | StreamlinedSolveResult | null> {
    if (this.busy) {
      this.showToast('正在讀取或求解中，請稍候...', 'info');
      return null;
    }

    const challenge = await this.deps.bridge.getCurrentChallenge();
    if (!challenge) {
      this.showToast('請先進入任何 SBC 挑戰頁面', 'warning');
      return null;
    }

    const isCoreWarm = Boolean(this.deps.bridge.hasWarmInventoryCache?.()) && !this.poolStale;
    const isAllWarm =
      Boolean(this.deps.bridge.hasAllInventoryScopesWarm?.()) && !this.poolStale;

    this.cancelPendingAutoRefresh();
    this.busy = true;
    this.setLiveStatus({
      active: true,
      stage: isAllWarm ? 'solve' : 'pool',
      message: isAllWarm
        ? '⚡ 使用本地快取（免重讀卡池），準備計算 SBC 方案...'
        : isCoreWarm
        ? '⚡ 沿用球會與倉庫快取，僅快速同步未分配／轉會區...'
        : '正在讀取球會、SBC 倉庫及轉會名單...',
      percent: isAllWarm ? 10 : 5,
      resetTimer: true,
    });

    try {
      const activeIds = await this.deps.bridge.getActiveSquadPlayerIds();
      let { inventory, retriedColdEmpty } = await this.fetchSolveReadyInventory(
        this.handleInventoryProgress
      );
      this.mergeInSquadFlags(activeIds, inventory);
      const usedWarmCache = isCoreWarm && !retriedColdEmpty;
      this.solvedChallengeId = challenge.id;
      this.lastSolveActiveIds = new Set(activeIds);
      this.slotSwapHistory.clear();
      this.excludedSwapIds.clear();
      this.openSwapPickerSlot = null;

      if (!this.deps.bridge.isMock && this.countClubCards(inventory) === 0) {
        const msg = '未能讀取球會卡池（EA 剛登入尚未就緒），請稍等數秒後再按一鍵填陣';
        this.setLiveStatus({ active: false, stage: 'warning', message: msg, percent: 100 });
        this.showToast(msg, 'warning');
        void this.syncInlineSBCBarDom();
        if (this.isOpen) await this.renderDrawer();
        return null;
      }

      if (challenge.kind === 'traditional') {
        const runTradPlans = async (pool: NormalizedPlayerItem[], warm: boolean) => {
          this.setLiveStatus({
            active: true,
            stage: 'solve',
            message: warm
              ? `⚡ 本地快取 ${pool.length} 張（免重讀），正在計算 7 個 SBC 方案...`
              : `已取得 ${pool.length} 張卡，開始計算 7 個 SBC 方案...`,
            percent: 10,
          });
          return solveTraditionalSBCPlansAsync(
            challenge,
            pool,
            this.deps.lockManager,
            this.deps.settings,
            activeIds,
            (sp) => {
              this.setLiveStatus({
                active: true,
                stage: 'solve',
                message: sp.message,
                percent: sp.percent,
              });
            }
          );
        };

        const pickPreferredTrad = (list: TraditionalSBCPlan[]): TraditionalSBCPlan => {
          const prefId = this.deps.settings.defaultSbcPlan ?? 'min_streamlined_cost';
          return (
            list.find((p) => p.id === prefId && p.result.success) ??
            list.find((p) => p.id === 'min_streamlined_cost' && p.result.success) ??
            list.find((p) => p.id === 'balanced' && p.result.success) ??
            list.find((p) => p.result.success) ??
            list.find((p) => p.id === prefId) ??
            list[0]
          );
        };

        let plans = await runTradPlans(inventory, usedWarmCache);
        let preferred = pickPreferredTrad(plans);

        // If the first live scan was incomplete (bridge refused to cache it) and solve failed,
        // automatically refresh once and re-solve so the user never needs to click "刷新卡池" manually.
        if (
          !this.deps.bridge.isMock &&
          !preferred.result.success &&
          !retriedColdEmpty &&
          !this.deps.bridge.hasWarmInventoryCache?.()
        ) {
          this.setLiveStatus({
            active: true,
            stage: 'pool',
            message: '偵測到首次卡池讀取未完整，正在自動刷新卡池並重新求解...',
            percent: 15,
          });
          this.deps.bridge.invalidateCache?.();
          const retryPool = await this.fetchEnrichedInventory(this.handleInventoryProgress, true);
          if (this.countClubCards(retryPool) > 0) {
            inventory = retryPool;
            this.lastPoolCount = inventory.length;
            this.lastPoolRefreshAt = Date.now();
            this.poolStale = false;
            this.lastSolvePool = inventory.slice();
            plans = await runTradPlans(inventory, false);
            preferred = pickPreferredTrad(plans);
          }
        }

        this.tradPlans = plans;
        this.streamPlans = [];
        this.selectedPlanId = preferred.id;
        const res = preferred.result;
        this.lastTradResult = res;
        this.lastStreamResult = null;
        this.liveDecimalRating = calcSquadRatingDecimal(res.squad.map((p) => p?.rating ?? 0));

        this.setLiveStatus({
          active: true,
          stage: 'save',
          message: `正在將「${preferred.name}」寫入 EA 伺服器...`,
          percent: 95,
        });
        const saveRes = await this.deps.bridge.saveTraditionalSquad(challenge, res.squad);
        const validCount = plans.filter((p) => p.result.success).length;
        const tlFreed = countTransferListSlotsFreed(res.squad);

        if (res.success && saveRes.success) {
          const tlHint = tlFreed.dupUnblock > 0 ? ` · 提交後可送回轉會同卡 ${tlFreed.dupUnblock} 位` : '';
          const msg = `已出 ${validCount}/${plans.length} 個達標方案，已套用「${preferred.name}」OVR ${res.evaluation.squadRating} / 化學 ${res.evaluation.totalChem} / ${preferred.totalStreamlinedScore} 分${tlHint}`;
          this.setLiveStatus({ active: false, stage: 'done', message: msg, percent: 100 });
          this.showToast(msg, 'success');
        } else {
          const msg = res.warnings[0] || saveRes.message || '未能完全滿足所有 SBC 條件';
          this.setLiveStatus({ active: false, stage: 'warning', message: msg, percent: 100 });
          this.showToast(msg, 'warning');
        }

        void this.syncInlineSBCBarDom();
        this.deps.onStateChange?.();
        if (this.isOpen) await this.renderDrawer();
        return res;
      }

      if (streamMode === 'duplicates_only') {
        this.setLiveStatus({
          active: true,
          stage: 'solve',
          message: `正在篩選重複卡／倉庫卡（卡池 ${inventory.length} 張）...`,
          percent: 60,
        });
        await new Promise<void>((r) => setTimeout(r, 0));
        const res = solveStreamlinedSBC(
          challenge,
          inventory,
          this.deps.lockManager,
          this.deps.settings,
          activeIds,
          'duplicates_only'
        );
        this.streamPlans = [];
        this.tradPlans = [];
        this.lastStreamResult = res;
        this.lastTradResult = null;
        this.liveDecimalRating = null;
        if (res.selectedItems.length > 0) {
          this.setLiveStatus({
            active: true,
            stage: 'save',
            message: `正在於 EA Streamlined 畫面自動勾選 ${res.selectedItems.length} 位重複卡...`,
            percent: 92,
          });
          const selRes = await this.applyStreamlinedSelection(challenge, res.selectedItems);
          const msg = selRes.success
            ? `重複卡方案：已自動勾選 ${selRes.selectedCount} 張 (+${res.addedScore} 分)`
            : `已篩選重複卡 ${res.selectedItems.length} 張 (+${res.addedScore} 分)，但未能自動勾選：${selRes.message}`;
          this.setLiveStatus({
            active: false,
            stage: selRes.success ? 'done' : 'warning',
            message: msg,
            percent: 100,
          });
          this.showToast(msg, selRes.success ? 'success' : 'warning');
        } else {
          const msg = res.warnings[0] || '搵唔到可用重複卡';
          this.setLiveStatus({
            active: false,
            stage: 'warning',
            message: msg,
            percent: 100,
          });
          this.showToast(msg, 'warning');
        }
        void this.syncInlineSBCBarDom();
        this.deps.onStateChange?.();
        if (this.isOpen) await this.renderDrawer();
        return res;
      }

      this.setLiveStatus({
        active: true,
        stage: 'solve',
        message: `已取得 ${inventory.length} 張卡，計算 7 個 FC 27 Streamlined 方案...`,
        percent: 15,
      });

      const runStreamPlans = async (pool: NormalizedPlayerItem[]) =>
        solveStreamlinedSBCPlansAsync(
          challenge,
          pool,
          this.deps.lockManager,
          this.deps.settings,
          activeIds,
          (sp) => {
            this.setLiveStatus({
              active: true,
              stage: 'solve',
              message: sp.message,
              percent: sp.percent,
            });
          }
        );

      const pickPreferredStream = (list: StreamlinedSBCPlan[]): StreamlinedSBCPlan => {
        const prefId = this.deps.settings.defaultSbcPlan ?? 'min_streamlined_cost';
        return (
          list.find((p) => p.id === prefId && p.result.success) ??
          list.find((p) => p.id === 'min_streamlined_cost' && p.result.success) ??
          list.find((p) => p.id === 'balanced' && p.result.success) ??
          list.find((p) => p.result.success) ??
          list.find((p) => p.id === prefId && p.result.selectedItems.length > 0) ??
          list.find((p) => p.result.selectedItems.length > 0) ??
          list[0]
        );
      };

      let plans = await runStreamPlans(inventory);
      let preferred = pickPreferredStream(plans);

      // Mirror cold-incomplete auto-retry for live Streamlined SBC
      if (
        !this.deps.bridge.isMock &&
        preferred.result.selectedItems.length === 0 &&
        !retriedColdEmpty &&
        !this.deps.bridge.hasWarmInventoryCache?.()
      ) {
        this.setLiveStatus({
          active: true,
          stage: 'pool',
          message: '偵測到首次卡池讀取未完整，正在自動刷新卡池並重新計算 Streamlined 方案...',
          percent: 15,
        });
        this.deps.bridge.invalidateCache?.();
        const retryPool = await this.fetchEnrichedInventory(this.handleInventoryProgress, true);
        if (this.countClubCards(retryPool) > 0) {
          inventory = retryPool;
          this.lastPoolCount = inventory.length;
          this.lastPoolRefreshAt = Date.now();
          this.poolStale = false;
          this.lastSolvePool = inventory.slice();
          plans = await runStreamPlans(inventory);
          preferred = pickPreferredStream(plans);
        }
      }

      this.streamPlans = plans;
      this.tradPlans = [];
      this.selectedPlanId = preferred.id;
      const res = preferred.result;
      this.lastStreamResult = res;
      this.lastTradResult = null;
      this.liveDecimalRating = null;
      const validCount = plans.filter((p) => p.result.success).length;
      const tlFreed = countTransferListSlotsFreed(res.selectedItems);

      if (res.selectedItems.length > 0) {
        this.setLiveStatus({
          active: true,
          stage: 'save',
          message: `正在於 EA Streamlined 畫面自動勾選「${preferred.name}」(${res.selectedItems.length} 張)...`,
          percent: 92,
        });
        const selRes = await this.applyStreamlinedSelection(challenge, res.selectedItems);
        const tlHint = tlFreed.dupUnblock > 0 ? ` · 提交後可送回轉會同卡 ${tlFreed.dupUnblock} 位` : '';
        if (selRes.success) {
          const partialSelNote =
            selRes.selectedCount < res.selectedItems.length
              ? `（畫面勾選 ${selRes.selectedCount}/${res.selectedItems.length} 張）`
              : '';
          const msg = res.success
            ? `Streamlined 已出 ${validCount}/${plans.length} 個達標方案，已自動勾選「${preferred.name}」${selRes.selectedCount} 張 (+${res.addedScore} 分${tlHint})${partialSelNote}`
            : `部分進度「${preferred.name}」：已自動勾選 ${selRes.selectedCount} 張 (+${res.addedScore} 分${tlHint})${partialSelNote}`;
          this.setLiveStatus({
            active: false,
            stage: selRes.selectedCount < res.selectedItems.length ? 'warning' : 'done',
            message: msg,
            percent: 100,
          });
          this.showToast(
            msg,
            res.success && selRes.selectedCount === res.selectedItems.length ? 'success' : 'info'
          );
        } else {
          const msg = `已出 ${validCount}/${plans.length} 個方案（${preferred.name} +${res.addedScore} 分），但未能自動勾選：${selRes.message}`;
          this.setLiveStatus({ active: false, stage: 'warning', message: msg, percent: 100 });
          this.showToast(msg, 'warning');
        }
      } else {
        const msg = res.warnings[0] || '搵唔到合適球員';
        this.setLiveStatus({ active: false, stage: 'warning', message: msg, percent: 100 });
        this.showToast(msg, 'warning');
      }
      void this.syncInlineSBCBarDom();
      this.deps.onStateChange?.();
      if (this.isOpen) await this.renderDrawer();
      return res;
    } catch (err) {
      const msg = `求解發生錯誤：${String(err)}`;
      this.setLiveStatus({ active: false, stage: 'error', message: msg, percent: 100 });
      this.showToast(msg, 'error');
      return null;
    } finally {
      this.busy = false;
      this.syncLiveStatusDom();
    }
  }

  private async applyStreamlinedSelection(
    challenge: StreamlinedSBCChallenge,
    items: NormalizedPlayerItem[]
  ): Promise<{ success: boolean; selectedCount: number; message: string }> {
    if (typeof this.deps.bridge.selectStreamlinedItems === 'function') {
      return this.deps.bridge.selectStreamlinedItems(challenge, items);
    }
    return {
      success: true,
      selectedCount: items.length,
      message: items.length > 0 ? `已預選 ${items.length} 位球員` : '已清空預選球員',
    };
  }

  public async handleSelectPlan(planId: SBCPlanId): Promise<void> {
    if (this.busy) return;
    const challenge = await this.deps.bridge.getCurrentChallenge();
    if (!challenge) return;

    if (this.solvedChallengeId && this.solvedChallengeId !== challenge.id) {
      this.solvedChallengeId = null;
      this.lastTradResult = null;
      this.lastStreamResult = null;
      this.tradPlans = [];
      this.streamPlans = [];
      await this.handleSolveCurrent('complete');
      return;
    }

    if (challenge.kind === 'traditional') {
      const plan = this.tradPlans.find((p) => p.id === planId);
      if (!plan) return;
      this.selectedPlanId = plan.id;
      this.lastTradResult = plan.result;
      this.lastStreamResult = null;
      this.liveDecimalRating = calcSquadRatingDecimal(plan.result.squad.map((p) => p?.rating ?? 0));
      this.slotSwapHistory.clear();
      this.excludedSwapIds.clear();
      this.openSwapPickerSlot = null;
      if (plan.result.squad.filter(Boolean).length > 0) {
        this.busy = true;
        this.setLiveStatus({
          active: true,
          stage: 'save',
          message: `正在切換並儲存「${plan.name}」至 EA...`,
          percent: 80,
          resetTimer: true,
        });
        try {
          const saveRes = await this.deps.bridge.saveTraditionalSquad(challenge, plan.result.squad);
          const tlFreed = countTransferListSlotsFreed(plan.result.squad);
          const tlHint = tlFreed.dupUnblock > 0 ? ` · 提交後可送回轉會同卡 ${tlFreed.dupUnblock} 位` : '';
          const msg = saveRes.success
            ? `已切換至「${plan.name}」OVR ${plan.result.evaluation.squadRating} / 化學 ${plan.result.evaluation.totalChem} / ${plan.totalStreamlinedScore} 分${tlHint}`
            : saveRes.message;
          this.setLiveStatus({
            active: false,
            stage: saveRes.success ? 'done' : 'warning',
            message: msg,
            percent: 100,
          });
          this.showToast(msg, saveRes.success ? 'success' : 'warning');
        } finally {
          this.busy = false;
          this.syncLiveStatusDom();
        }
      }
      void this.syncInlineSBCBarDom();
      this.deps.onStateChange?.();
      if (this.isOpen) await this.renderDrawer();
      return;
    }

    const plan = this.streamPlans.find((p) => p.id === planId);
    if (!plan) return;
    this.selectedPlanId = plan.id;
    this.lastStreamResult = plan.result;
    this.lastTradResult = null;
    this.liveDecimalRating = null;
    this.slotSwapHistory.clear();
    this.excludedSwapIds.clear();
    this.openSwapPickerSlot = null;
    this.busy = true;
    this.setLiveStatus({
      active: true,
      stage: 'save',
      message: `正在切換並勾選「${plan.name}」到 EA 畫面...`,
      percent: 85,
      resetTimer: true,
    });
    try {
      const selRes = await this.applyStreamlinedSelection(challenge, plan.result.selectedItems);
      const msg = selRes.success
        ? plan.result.selectedItems.length > 0
          ? `已切換並自動勾選「${plan.name}」（${selRes.selectedCount} 張 · +${plan.result.addedScore} 分）`
          : `已切換至「${plan.name}」（無可用球員，已清空勾選）`
        : `已切換至「${plan.name}」，但未能自動勾選：${selRes.message}`;
      this.setLiveStatus({
        active: false,
        stage: selRes.success ? 'done' : 'warning',
        message: msg,
        percent: 100,
      });
      this.showToast(
        msg,
        selRes.success ? (plan.result.selectedItems.length > 0 ? 'success' : 'info') : 'warning'
      );
    } finally {
      this.busy = false;
      this.syncLiveStatusDom();
    }
    void this.syncInlineSBCBarDom();
    this.deps.onStateChange?.();
    if (this.isOpen) await this.renderDrawer();
  }

  public async handleMoveIdleTransferToClub(): Promise<{ movedCount: number; message: string }> {
    if (this.busy) {
      this.showToast('正在處理其他操作，請稍候...', 'info');
      return { movedCount: 0, message: 'busy' };
    }
    this.busy = true;
    this.setLiveStatus({
      active: true,
      stage: 'pack',
      message: '正在檢查轉會名單未掛牌且球會無重複嘅球員...',
      percent: 15,
      resetTimer: true,
    });
    try {
      const [transferItems, clubItems] = await Promise.all([
        this.deps.bridge.getTransferPlayers(true),
        this.deps.bridge.getClubPlayers(false),
      ]);
      const clubDefIds = new Set(clubItems.map((c) => c.definitionId || c.id));
      const seenDefIds = new Set<number>();
      const movable: NormalizedPlayerItem[] = [];
      for (const item of transferItems) {
        const defId = item.definitionId || item.id;
        if (clubDefIds.has(defId) || seenDefIds.has(defId)) continue;
        seenDefIds.add(defId);
        movable.push(item);
      }

      if (movable.length === 0) {
        const msg =
          transferItems.length === 0
            ? '轉會名單目前無未掛牌嘅閒置球員'
            : `轉會名單有 ${transferItems.length} 位閒置球員，但球會已有同卡（可先提交 SBC 消化球會同卡再移入）`;
        this.setLiveStatus({ active: false, stage: 'done', message: msg, percent: 100 });
        this.showToast(msg, 'info');
        return { movedCount: 0, message: msg };
      }

      const movedIds: number[] = [];
      const chunkSize = 10;
      const chunks: NormalizedPlayerItem[][] = [];
      for (let i = 0; i < movable.length; i += chunkSize) {
        chunks.push(movable.slice(i, i + chunkSize));
      }

      const tasks = chunks.map((chunk, idx) => ({
        label: `轉會名單 → 球會 (${Math.min((idx + 1) * chunkSize, movable.length)}/${movable.length})`,
        run: async () => {
          if (this.deps.bridge.moveItemsBatch) {
            const res = await this.deps.bridge.moveItemsBatch(chunk, 'club');
            if (res.movedIds.length > 0) movedIds.push(...res.movedIds);
          } else {
            for (const it of chunk) {
              const res = await this.deps.bridge.moveItem(it, 'club');
              if (res.success && it.id > 0) movedIds.push(it.id);
            }
          }
        },
      }));

      await this.deps.actionQueue.runBatch(tasks, (qp) => {
        const pct = Math.max(20, Math.min(92, Math.round((qp.done / Math.max(1, qp.total)) * 90)));
        this.setLiveStatus({
          active: true,
          stage: 'pack',
          message: `正在將轉會名單移入球會 (${qp.done}/${qp.total})...`,
          percent: pct,
        });
      });

      if (movedIds.length > 0) {
        await this.deps.bridge.syncMainView?.({
          movedDestinations: ['transfer', 'club'],
          movedIds,
          skipUnassignedFallback: true,
        });
        const snap = this.deps.bridge.getCachedInventorySnapshot?.();
        if (snap) {
          this.deps.priceService.applyPricesToItems(snap);
          this.lastSolvePool = snap.slice();
          this.lastPoolCount = snap.length;
          this.lastPoolRefreshAt = Date.now();
          this.poolStale = false;
        }
      }

      const msg =
        movedIds.length > 0
          ? `✅ 已將 ${movedIds.length} 位轉會名單球員移入球會，騰出 ${movedIds.length} 個轉會名單位`
          : '未有球員成功移入球會（請刷新轉會名單確認狀態）';
      this.setLiveStatus({
        active: false,
        stage: movedIds.length > 0 ? 'done' : 'warning',
        message: msg,
        percent: 100,
      });
      this.showToast(msg, movedIds.length > 0 ? 'success' : 'warning');
      this.deps.onStateChange?.();
      if (this.isOpen) await this.renderDrawer();
      return { movedCount: movedIds.length, message: msg };
    } catch (err) {
      const msg = `移入球會失敗：${String(err)}`;
      this.setLiveStatus({ active: false, stage: 'error', message: msg, percent: 100 });
      this.showToast(msg, 'error');
      return { movedCount: 0, message: msg };
    } finally {
      this.busy = false;
      this.syncLiveStatusDom();
    }
  }

  public async handleSwapTraditionalSlot(
    slotIndex: number,
    specificPlayerId?: number
  ): Promise<boolean> {
    if (this.busy) {
      this.showToast('正在處理中，請稍候...', 'info');
      return false;
    }
    const challenge = await this.deps.bridge.getCurrentChallenge();
    if (!challenge || challenge.kind !== 'traditional' || !this.lastTradResult) return false;
    const oldPlayer = this.lastTradResult.squad[slotIndex];
    if (!oldPlayer) return false;

    if (this.lastSolvePool.length === 0) {
      const inv = await this.fetchEnrichedInventory(this.handleInventoryProgress);
      this.lastSolvePool = inv.slice();
    }
    const activeIds = await this.deps.bridge.getActiveSquadPlayerIds();
    this.mergeInSquadFlags(activeIds, this.lastSolvePool);
    this.lastSolveActiveIds = new Set(activeIds);

    const history = this.slotSwapHistory.get(slotIndex) ?? new Set<number>();
    const candidates = findTraditionalSlotReplacements(
      challenge,
      this.lastTradResult.squad,
      slotIndex,
      this.lastSolvePool,
      this.deps.lockManager,
      this.deps.settings,
      this.lastSolveActiveIds,
      {
        planId: this.selectedPlanId,
        excludedIds: specificPlayerId !== undefined ? new Set<number>() : history,
        limit: specificPlayerId !== undefined ? 200 : 20,
      }
    );

    const chosen =
      specificPlayerId !== undefined
        ? candidates.find((c) => c.player.id === specificPlayerId)
        : candidates[0];

    if (!chosen) {
      this.openSwapPickerSlot = slotIndex;
      const activePlan = this.tradPlans.find((p) => p.id === this.selectedPlanId);
      const planLabel = activePlan ? `「${activePlan.name}」` : '目前方案';
      this.showToast(
        `${planLabel} 無單換替代（需連動調整評分/化學），已展開選單可按「排除此卡重算」`,
        'warning'
      );
      if (this.isOpen) await this.renderDrawer();
      return false;
    }

    // Track cycled IDs so repeated single-clicks rotate through distinct valid replacements
    if (specificPlayerId === undefined) {
      history.add(oldPlayer.id);
      if (history.has(chosen.player.id)) {
        history.clear();
        history.add(oldPlayer.id);
      }
      this.slotSwapHistory.set(slotIndex, history);
    }

    const newSquad = this.lastTradResult.squad.slice();
    newSquad[slotIndex] = chosen.player;
    const updatedResult = buildTraditionalResultFromSquad(
      challenge,
      newSquad,
      this.deps.settings,
      this.selectedPlanId,
      this.lastTradResult.elapsedMs
    );

    this.lastTradResult = updatedResult;
    this.liveDecimalRating = calcSquadRatingDecimal(updatedResult.squad.map((p) => p?.rating ?? 0));
    const planEntry = this.tradPlans.find((p) => p.id === this.selectedPlanId);
    if (planEntry) {
      planEntry.result = updatedResult;
      planEntry.totalStreamlinedScore = updatedResult.totalStreamlinedScore ?? 0;
    }
    this.openSwapPickerSlot = null;

    this.busy = true;
    this.setLiveStatus({
      active: true,
      stage: 'save',
      message: `正在單點換人：${oldPlayer.name} → ${chosen.player.name} (${chosen.player.rating})...`,
      percent: 85,
      resetTimer: true,
    });
    try {
      const saveRes = await this.deps.bridge.saveTraditionalSquad(challenge, newSquad);
      const msg = saveRes.success
        ? `🔄 已換人：${oldPlayer.name} (${oldPlayer.rating}) → ${chosen.player.name} (${chosen.player.rating}) · OVR ${updatedResult.evaluation.squadRating}`
        : saveRes.message;
      this.setLiveStatus({
        active: false,
        stage: saveRes.success ? 'done' : 'warning',
        message: msg,
        percent: 100,
      });
      this.showToast(msg, saveRes.success ? 'success' : 'warning');
      void this.syncInlineSBCBarDom();
      this.deps.onStateChange?.();
      if (this.isOpen) await this.renderDrawer();
      return saveRes.success;
    } finally {
      this.busy = false;
      this.syncLiveStatusDom();
    }
  }

  public async handleExcludeAndResolveTraditional(slotIndex: number): Promise<boolean> {
    if (this.busy) {
      this.showToast('正在處理中，請稍候...', 'info');
      return false;
    }
    const challenge = await this.deps.bridge.getCurrentChallenge();
    if (!challenge || challenge.kind !== 'traditional' || !this.lastTradResult) return false;
    const oldPlayer = this.lastTradResult.squad[slotIndex];
    if (!oldPlayer) return false;

    if (this.lastSolvePool.length === 0) {
      const inv = await this.fetchEnrichedInventory(this.handleInventoryProgress);
      this.lastSolvePool = inv.slice();
    }
    const activeIds = await this.deps.bridge.getActiveSquadPlayerIds();
    this.mergeInSquadFlags(activeIds, this.lastSolvePool);
    this.lastSolveActiveIds = new Set(activeIds);

    this.excludedSwapIds.add(oldPlayer.id);
    const { filter, effectiveSettings, costStrategy } = getTraditionalPlanPolicy(
      this.selectedPlanId,
      this.deps.settings
    );
    const filteredPool = this.lastSolvePool.filter(
      (p) => filter(p) && !this.excludedSwapIds.has(p.id)
    );

    this.busy = true;
    this.setLiveStatus({
      active: true,
      stage: 'solve',
      message: `正在排除 ${oldPlayer.name} (${oldPlayer.rating}) 並微調重算陣容...`,
      percent: 55,
      resetTimer: true,
    });
    try {
      const res = await solveTraditionalSBCAsync(
        challenge,
        filteredPool,
        this.deps.lockManager,
        effectiveSettings,
        this.lastSolveActiveIds,
        undefined,
        costStrategy
      );
      if (!res.success) {
        this.excludedSwapIds.delete(oldPlayer.id);
        const msg = `排除 ${oldPlayer.name} 後目前方案剩餘卡池無法達標（可切換「綜合最優」再試）`;
        this.setLiveStatus({ active: false, stage: 'warning', message: msg, percent: 100 });
        this.showToast(msg, 'warning');
        return false;
      }

      this.lastTradResult = res;
      this.liveDecimalRating = calcSquadRatingDecimal(res.squad.map((p) => p?.rating ?? 0));
      const planEntry = this.tradPlans.find((p) => p.id === this.selectedPlanId);
      if (planEntry) {
        planEntry.result = res;
        planEntry.totalStreamlinedScore = res.totalStreamlinedScore ?? 0;
      }
      this.slotSwapHistory.clear();
      this.openSwapPickerSlot = null;

      const saveRes = await this.deps.bridge.saveTraditionalSquad(challenge, res.squad);
      const msg = saveRes.success
        ? `🚫 已排除 ${oldPlayer.name} 並重算達標（OVR ${res.evaluation.squadRating} / 化學 ${res.evaluation.totalChem}）`
        : saveRes.message;
      this.setLiveStatus({
        active: false,
        stage: saveRes.success ? 'done' : 'warning',
        message: msg,
        percent: 100,
      });
      this.showToast(msg, saveRes.success ? 'success' : 'warning');
      void this.syncInlineSBCBarDom();
      this.deps.onStateChange?.();
      if (this.isOpen) await this.renderDrawer();
      return saveRes.success;
    } finally {
      this.busy = false;
      this.syncLiveStatusDom();
    }
  }

  public async handleSwapStreamlinedItem(
    itemIndex: number,
    specificPlayerId?: number
  ): Promise<boolean> {
    if (this.busy) {
      this.showToast('正在處理中，請稍候...', 'info');
      return false;
    }
    const challenge = await this.deps.bridge.getCurrentChallenge();
    if (!challenge || challenge.kind !== 'streamlined' || !this.lastStreamResult) return false;
    const oldItem = this.lastStreamResult.selectedItems[itemIndex];
    if (!oldItem) return false;

    if (this.lastSolvePool.length === 0) {
      const inv = await this.fetchEnrichedInventory(this.handleInventoryProgress);
      this.lastSolvePool = inv.slice();
    }
    const activeIds = await this.deps.bridge.getActiveSquadPlayerIds();
    this.mergeInSquadFlags(activeIds, this.lastSolvePool);
    this.lastSolveActiveIds = new Set(activeIds);

    const history = this.slotSwapHistory.get(itemIndex) ?? new Set<number>();
    const candidates = findStreamlinedItemReplacements(
      challenge,
      this.lastStreamResult.selectedItems,
      itemIndex,
      this.lastSolvePool,
      this.deps.lockManager,
      this.deps.settings,
      this.lastSolveActiveIds,
      {
        planId: this.selectedPlanId,
        excludedIds: specificPlayerId !== undefined ? new Set<number>() : history,
        limit: specificPlayerId !== undefined ? 200 : 20,
      }
    );

    const chosen =
      specificPlayerId !== undefined
        ? candidates.find((c) => c.player.id === specificPlayerId)
        : candidates[0];

    if (!chosen) {
      this.showToast('目前方案池內搵唔到其他達標替代球員', 'warning');
      return false;
    }

    if (specificPlayerId === undefined) {
      history.add(oldItem.id);
      if (history.has(chosen.player.id)) {
        history.clear();
        history.add(oldItem.id);
      }
      this.slotSwapHistory.set(itemIndex, history);
    }

    const newItems = this.lastStreamResult.selectedItems.slice();
    newItems[itemIndex] = chosen.player;
    const updatedResult = buildStreamlinedResultFromItems(
      challenge,
      newItems,
      this.deps.settings,
      this.selectedPlanId,
      this.lastStreamResult.elapsedMs
    );

    this.lastStreamResult = updatedResult;
    const planEntry = this.streamPlans.find((p) => p.id === this.selectedPlanId);
    if (planEntry) {
      planEntry.result = updatedResult;
    }
    this.openSwapPickerSlot = null;

    this.busy = true;
    try {
      const selRes = await this.applyStreamlinedSelection(challenge, updatedResult.selectedItems);
      this.showToast(
        selRes.success
          ? `🔄 已換人並同步勾選：${oldItem.name} (${oldItem.rating}) → ${chosen.player.name} (${chosen.player.rating}) · +${updatedResult.addedScore} 分`
          : `🔄 已換人（${oldItem.name} → ${chosen.player.name}），但同步勾選失敗：${selRes.message}`,
        selRes.success ? 'success' : 'warning'
      );
    } finally {
      this.busy = false;
      this.syncLiveStatusDom();
    }
    void this.syncInlineSBCBarDom();
    this.deps.onStateChange?.();
    if (this.isOpen) await this.renderDrawer();
    return true;
  }

  public async handleClearCurrent(): Promise<void> {
    const challenge = await this.deps.bridge.getCurrentChallenge();
    if (!challenge) return;
    if (challenge.kind === 'traditional') {
      const empty = new Array<NormalizedPlayerItem | null>(11).fill(null);
      await this.deps.bridge.saveTraditionalSquad(challenge, empty);
      this.lastTradResult = null;
      this.tradPlans = [];
    } else {
      await this.applyStreamlinedSelection(challenge, []);
      this.lastStreamResult = null;
      this.streamPlans = [];
    }
    this.liveDecimalRating = null;
    this.slotSwapHistory.clear();
    this.excludedSwapIds.clear();
    this.openSwapPickerSlot = null;
    this.showToast('已清空目前 SBC 預選陣容', 'info');
    void this.syncInlineSBCBarDom();
    this.deps.onStateChange?.();
    if (this.isOpen) await this.renderDrawer();
  }

  public async handleSubmitStreamlined(): Promise<void> {
    const challenge = await this.deps.bridge.getCurrentChallenge();
    if (!challenge || challenge.kind !== 'streamlined' || !this.lastStreamResult) return;
    if (this.lastStreamResult.selectedItems.length === 0) return;

    const selectedItems = this.lastStreamResult.selectedItems.slice();
    const prevScore = challenge.currentScore;

    this.setLiveStatus({
      active: true,
      stage: 'save',
      message: `正在套用 ${selectedItems.length} 位球員到 Streamlined SBC...`,
      percent: 85,
      resetTimer: true,
    });
    const submitRes = await this.deps.bridge.submitStreamlinedItems(
      challenge,
      selectedItems
    );
    this.setLiveStatus({
      active: false,
      stage: submitRes.success ? 'done' : 'warning',
      message: submitRes.message,
      percent: 100,
    });
    this.showToast(submitRes.message, submitRes.success ? 'success' : 'warning');
    if (submitRes.success) {
      // Only clear solved plan UI & trigger pool mutation when cards were actually consumed (Mock or direct submit API).
      // When live EA safe-mode only re-synced native selection, keep plans & 1-click swap visible until user clicks Submit!
      if (this.deps.bridge.isMock || submitRes.newScore > prevScore) {
        this.lastStreamResult = null;
        this.streamPlans = [];
        this.handlePoolMutated({
          reason: 'sbc_submit',
          challengeId: challenge.id,
          removedIds: selectedItems.map((p) => p.id),
          label: `Streamlined SBC 已提交（消耗 ${selectedItems.length} 張卡），正在自動刷新卡池...`,
        });
      }
    }
    this.deps.onStateChange?.();
    if (this.isOpen) await this.renderDrawer();
  }

  public async handleApplyTemplate(template: SBCTemplate): Promise<void> {
    if (this.busy) {
      this.showToast('正在讀取或求解中，請稍候...', 'info');
      return;
    }

    const challenge = await this.deps.bridge.getCurrentChallenge();
    if (!challenge) {
      this.showToast('請先進入任何 SBC 挑戰頁面', 'warning');
      return;
    }

    this.cancelPendingAutoRefresh();
    this.busy = true;
    this.setLiveStatus({
      active: true,
      stage: 'pool',
      message: `正在讀取卡池以套用模板「${template.name}」...`,
      percent: 10,
      resetTimer: true,
    });

    try {
      const activeIds = await this.deps.bridge.getActiveSquadPlayerIds();
      const { inventory } = await this.fetchSolveReadyInventory(this.handleInventoryProgress);
      this.mergeInSquadFlags(activeIds, inventory);
      this.solvedChallengeId = challenge.id;
      this.lastSolveActiveIds = new Set(activeIds);
      this.selectedPlanId = this.deps.settings.defaultSbcPlan ?? 'min_streamlined_cost';
      this.slotSwapHistory.clear();
      this.excludedSwapIds.clear();
      this.openSwapPickerSlot = null;

      if (!this.deps.bridge.isMock && this.countClubCards(inventory) === 0) {
        const msg = '未能讀取球會卡池（EA 剛登入尚未就緒），請稍等數秒後再試';
        this.setLiveStatus({ active: false, stage: 'warning', message: msg, percent: 100 });
        this.showToast(msg, 'warning');
        if (this.isOpen) await this.renderDrawer();
        return;
      }

      this.setLiveStatus({
        active: true,
        stage: 'solve',
        message: `正在套用模板「${template.name}」篩選 ${inventory.length} 張卡...`,
        percent: 65,
      });
      await new Promise<void>((r) => setTimeout(r, 0));

      const res = applyTemplate(
        template,
        challenge,
        inventory,
        this.deps.lockManager,
        this.deps.settings,
        activeIds
      );
      if (challenge.kind === 'traditional') {
        this.lastTradResult = res as TraditionalSolveResult;
        this.lastStreamResult = null;
        this.liveDecimalRating = calcSquadRatingDecimal(
          this.lastTradResult.squad.map((p) => p?.rating ?? 0)
        );
        this.setLiveStatus({
          active: true,
          stage: 'save',
          message: '正在儲存模板陣容到 EA...',
          percent: 90,
        });
        await this.deps.bridge.saveTraditionalSquad(challenge, this.lastTradResult.squad);
        const msg = `📋 已套用模板「${template.name}」· OVR ${this.lastTradResult.evaluation.squadRating} (${this.liveDecimalRating.decimalRating.toFixed(2)})`;
        this.setLiveStatus({ active: false, stage: 'done', message: msg, percent: 100 });
        this.showToast(msg, 'success');
      } else {
        this.lastStreamResult = res as StreamlinedSolveResult;
        this.lastTradResult = null;
        this.liveDecimalRating = null;
        if (this.lastStreamResult.selectedItems.length > 0) {
          this.setLiveStatus({
            active: true,
            stage: 'save',
            message: `正在於 EA Streamlined 畫面自動勾選模板「${template.name}」球員...`,
            percent: 90,
          });
          const selRes = await this.applyStreamlinedSelection(
            challenge,
            this.lastStreamResult.selectedItems
          );
          const msg = selRes.success
            ? `📋 已套用模板「${template.name}」並自動勾選 ${selRes.selectedCount} 張 (+${this.lastStreamResult.addedScore} 分)`
            : `📋 已套用模板「${template.name}」(+${this.lastStreamResult.addedScore} 分)，但未能自動勾選：${selRes.message}`;
          this.setLiveStatus({
            active: false,
            stage: selRes.success ? 'done' : 'warning',
            message: msg,
            percent: 100,
          });
          this.showToast(msg, selRes.success ? 'success' : 'warning');
        } else {
          const msg = `模板「${template.name}」未搵到合適球員`;
          this.setLiveStatus({ active: false, stage: 'warning', message: msg, percent: 100 });
          this.showToast(msg, 'warning');
        }
      }
      this.activeTab = 'sbc';
      void this.syncInlineSBCBarDom();
      this.deps.onStateChange?.();
      if (this.isOpen) await this.renderDrawer();
    } catch (err) {
      const msg = `套用模板錯誤：${String(err)}`;
      this.setLiveStatus({ active: false, stage: 'error', message: msg, percent: 100 });
      this.showToast(msg, 'error');
    } finally {
      this.busy = false;
      this.syncLiveStatusDom();
    }
  }

  public async handleOrganizeUnassigned(
    mode: 'duplicates_to_storage' | 'smart_organize'
  ): Promise<void> {
    if (this.busy) {
      this.showToast('正在處理中，請稍候...', 'info');
      return;
    }

    this.cancelPendingAutoRefresh();
    this.busy = true;
    const initMsg =
      mode === 'smart_organize'
        ? '⏳ 正在讀取開包／未分配卡片並準備一鍵整理...'
        : '⏳ 正在讀取未分配重複卡...';
    this.setLiveStatus({
      active: true,
      stage: 'pool',
      message: initMsg,
      percent: 15,
      resetTimer: true,
    });
    this.showToast(initMsg, 'info');

    try {
      const unassigned = await this.deps.bridge.getUnassignedPlayers(
        this.handleInventoryProgress,
        true
      );

      // Only query SBC Storage capacity when duplicate players actually need Storage; never block Club/Transfer!
      const needsStorageCap = unassigned.some(
        (it) => it.isDuplicate && (!it.isTradeable || mode === 'duplicates_to_storage')
      );
      let cap = { used: 0, max: 100 };
      if (needsStorageCap) {
        try {
          cap = await this.deps.bridge.getStorageCapacity();
        } catch {
          cap = { used: 0, max: 100 };
        }
      }

      const plan = planUnassignedActions(
        unassigned,
        cap.used,
        cap.max,
        this.deps.lockManager,
        mode
      );
      const totalMoves = plan.toStorageCount + plan.toClubCount + plan.toTransferCount;

      let summary: {
        movedToStorage: number;
        movedToClub: number;
        movedToTransfer: number;
        movedIds: number[];
        failed: number;
        aborted: boolean;
        lastError?: string;
      } = {
        movedToStorage: 0,
        movedToClub: 0,
        movedToTransfer: 0,
        movedIds: [],
        failed: 0,
        aborted: false,
      };
      let liveSyncedBatches = 0;

      if (totalMoves > 0) {
        this.statusText = `正在整理 ${totalMoves} 張未分配球員卡...`;
        this.setLiveStatus({
          active: true,
          stage: 'pack',
          message: this.statusText,
          percent: 25,
        });
        if (this.isOpen) await this.renderDrawer();

        summary = await executeUnassignedPlan(
          plan,
          this.deps.bridge,
          this.deps.actionQueue,
          (p) => {
            this.statusText = `處理中 ${p.done}/${p.total}：${p.currentLabel}`;
            const pct = p.total > 0 ? Math.round((p.done / p.total) * 100) : 100;
            this.setLiveStatus({
              active: true,
              stage: 'pack',
              message: this.statusText,
              percent: pct,
            });
            const statusEl = this.drawer?.querySelector('.fc27e-queue-status');
            if (statusEl) statusEl.textContent = this.statusText;
          },
          async (batch) => {
            // moveItem/moveItemsBatch already patched Unassigned/Club/Storage/Transfer caches locally!
            liveSyncedBatches += 1;
            await this.deps.bridge.syncMainView?.({
              movedDestinations: [batch.destination],
              movedIds: batch.movedIds,
              skipUnassignedFallback: true,
            });
          }
        );
      }

      // In Smart Organize mode, also safely store non-duplicate non-player consumables/club items to Club
      let nonPlayerMoved = 0;
      let nonPlayerIds: number[] = [];
      if (
        mode === 'smart_organize' &&
        !summary.aborted &&
        typeof this.deps.bridge.moveUnassignedNonPlayersToClub === 'function'
      ) {
        try {
          const nonRes = await this.deps.bridge.moveUnassignedNonPlayersToClub();
          nonPlayerMoved = nonRes.movedCount ?? 0;
          nonPlayerIds = nonRes.movedIds ?? [];
          if (nonPlayerMoved > 0) {
            liveSyncedBatches += 1;
            await this.deps.bridge.syncMainView?.({
              movedDestinations: ['club'],
              movedIds: nonPlayerIds,
              skipUnassignedFallback: true,
            });
          }
        } catch {
          // Never block player summary if non-player move fails
        }
      }

      const movedTotal =
        summary.movedToStorage + summary.movedToClub + summary.movedToTransfer;
      const grandMoved = movedTotal + nonPlayerMoved;

      if (unassigned.length === 0 && nonPlayerMoved === 0) {
        const msg =
          '目前未分配區冇待整理嘅卡片（如有待兌換金幣／選卡包，請先喺 EA 畫面領取）';
        this.setLiveStatus({ active: false, stage: 'done', message: msg, percent: 100 });
        this.showToast(msg, 'info');
        return;
      }

      if (totalMoves === 0 && nonPlayerMoved === 0) {
        const msg = '冇需要移動嘅卡牌（可能全部已鎖定、非重複卡或 SBC 倉庫已滿）';
        this.setLiveStatus({ active: false, stage: 'warning', message: msg, percent: 100 });
        this.showToast(msg, 'warning');
        return;
      }

      if (grandMoved > 0) {
        if (liveSyncedBatches === 0) {
          const movedDestinations: Array<'club' | 'storage' | 'transfer'> = [];
          if (summary.movedToStorage > 0) movedDestinations.push('storage');
          if (summary.movedToClub > 0 || nonPlayerMoved > 0) movedDestinations.push('club');
          if (summary.movedToTransfer > 0) movedDestinations.push('transfer');

          this.setLiveStatus({
            active: true,
            stage: 'pack',
            message: '移動完成，正在同步更新 EA 主介面...',
            percent: 95,
          });
          await this.deps.bridge.syncMainView?.({
            movedDestinations,
            movedIds: [...summary.movedIds, ...nonPlayerIds],
            skipUnassignedFallback: true,
          });
        }

        // Update local counts purely from warm patched cache (0 network requests!)
        const snap = this.deps.bridge.getCachedInventorySnapshot?.();
        if (snap) {
          this.deps.priceService.applyPricesToItems(snap);
          this.lastPoolCount = snap.length;
          this.lastPoolRefreshAt = Date.now();
          this.lastSolvePool = snap.slice();
          this.poolStale = false;
        }

        const remainingCount = Math.max(0, unassigned.length - movedTotal);
        document.querySelectorAll<HTMLElement>('.fc27e-inline-pack-bar').forEach((bar) => {
          if (remainingCount === 0) {
            bar.remove();
          } else {
            const meta = bar.querySelector('[data-el="pack-bar-meta"]');
            if (meta) meta.textContent = `🎁 剩餘未分配：${remainingCount} 張`;
          }
        });
      }

      if (summary.aborted) {
        this.statusText = '已取消執行';
        this.setLiveStatus({ active: false, stage: 'warning', message: this.statusText, percent: 100 });
        this.showToast(this.statusText, 'warning');
      } else if (grandMoved === 0 && summary.failed > 0) {
        this.statusText = `⚠️ 整理失敗（${summary.failed} 張未能移動${
          summary.lastError ? `：${summary.lastError}` : ''
        }）`;
        this.setLiveStatus({ active: false, stage: 'error', message: this.statusText, percent: 100 });
        this.showToast(this.statusText, 'error');
      } else {
        const nonPlayerText = nonPlayerMoved > 0 ? `、消耗品 ${nonPlayerMoved}` : '';
        const failText = summary.failed > 0 ? `（失敗 ${summary.failed} 張）` : '';
        this.statusText = `完成：倉庫 ${summary.movedToStorage}、球會 ${summary.movedToClub}、轉會 ${summary.movedToTransfer}${nonPlayerText}${failText}${
          grandMoved > 0 && summary.failed === 0 ? '（已即時同步，免重讀球會）' : ''
        }`;
        this.setLiveStatus({
          active: false,
          stage: summary.failed > 0 ? 'warning' : 'done',
          message: this.statusText,
          percent: 100,
        });
        this.showToast(this.statusText, summary.failed > 0 ? 'warning' : 'success');
      }
      this.deps.onStateChange?.();
      if (this.isOpen) await this.renderDrawer();
    } catch (err) {
      const msg = `❌ 一鍵整理發生錯誤：${String(err)}`;
      this.statusText = msg;
      this.setLiveStatus({ active: false, stage: 'error', message: msg, percent: 100 });
      this.showToast(msg, 'error');
    } finally {
      this.busy = false;
      this.syncLiveStatusDom();
    }
  }

  private async renderDrawer(): Promise<void> {
    if (!this.drawer) return;
    const status = this.connectionStatus;
    const modeLabel =
      status === 'live' ? 'LIVE EA' : status === 'sandbox' ? 'SANDBOX' : '未連線';

    const tabs: { id: DrawerTab; label: string }[] = [
      { id: 'sbc', label: '一鍵 SBC' },
      { id: 'templates', label: '條件模板' },
      { id: 'locks', label: '鎖定防呆' },
      { id: 'fodder', label: 'Fodder 分析' },
      { id: 'pack', label: '開包 & 設定' },
    ];

    this.drawer.innerHTML = `
      <div class="fc27e-drawer-header">
        <div class="fc27e-brand">
          <button type="button" class="fc27e-ws-back" data-action="close" title="返回 EA 主畫面" aria-label="返回">${UI_ICONS.backChevron}</button>
          ${UI_ICONS.brandMark}
          <span>FC27 Enhancer</span>
          <span class="fc27e-version-tag" data-el="plugin-version">v${PLUGIN_VERSION}</span>
          <span class="fc27e-mode-badge ${status !== 'live' ? 'is-mock' : ''}">${modeLabel}</span>
        </div>
        <div class="fc27e-row">
          <button type="button" class="fc27e-btn fc27e-btn-sm" data-action="reload" title="熱重載插件">${UI_ICONS.refresh}<span>重載</span></button>
          <button type="button" class="fc27e-btn fc27e-btn-sm" data-action="close" aria-label="關閉">${UI_ICONS.close}</button>
        </div>
      </div>
      <div class="fc27e-tabs">
        ${tabs
          .map(
            (t) =>
              `<button type="button" class="fc27e-tab-btn ${
                this.activeTab === t.id ? 'is-active' : ''
              }" data-tab="${t.id}">${t.label}</button>`
          )
          .join('')}
      </div>
      <div id="fc27e-live-status" aria-live="polite"></div>
      <div class="fc27e-drawer-body"></div>
    `;
    this.syncLiveStatusDom();

    this.drawer.querySelectorAll('[data-action="close"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.closeDrawer();
      });
    });
    this.drawer.querySelector('[data-action="reload"]')?.addEventListener('click', () => {
      this.deps.onHotReload?.();
    });
    this.drawer.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeTab = (btn as HTMLElement).dataset.tab as DrawerTab;
        void this.renderDrawer();
      });
    });

    const body = this.drawer.querySelector('.fc27e-drawer-body') as HTMLDivElement;
    switch (this.activeTab) {
      case 'sbc':
        await this.renderSbcTab(body);
        break;
      case 'templates':
        await this.renderTemplatesTab(body);
        break;
      case 'locks':
        await this.renderLocksTab(body);
        break;
      case 'fodder':
        await this.renderFodderTab(body);
        break;
      case 'pack':
        await this.renderPackAndSettingsTab(body);
        break;
    }
  }

  private async renderSbcTab(body: HTMLDivElement): Promise<void> {
    const challenges = (await this.deps.bridge.listChallenges?.()) ?? [];
    const current = await this.deps.bridge.getCurrentChallenge();

    const selectorHtml =
      challenges.length > 0
        ? `
      <div class="fc27e-card">
        <div class="fc27e-card-title"><span>切換 SBC 挑戰（模擬/快捷）</span></div>
        <select class="fc27e-select" data-el="challenge-select">
          ${challenges
            .map(
              (c) =>
                `<option value="${c.id}" ${current?.id === c.id ? 'selected' : ''}>[${
                  c.kind === 'streamlined' ? '分數制' : '傳統 11 人'
                }] ${c.name}</option>`
            )
            .join('')}
        </select>
      </div>`
        : '';

    if (!current) {
      body.innerHTML = `${selectorHtml}
        <div class="fc27e-card">
          <div class="fc27e-card-title">尚未偵測到 SBC 挑戰</div>
          <p style="margin:0;color:var(--fc-text-2);">請先喺 FC 27 Web App 打開任何傳統或 Streamlined SBC 畫面，再按「智能一鍵填陣」。</p>
        </div>`;
      return;
    }

    if (this.solvedChallengeId && current.id !== this.solvedChallengeId) {
      this.solvedChallengeId = null;
      this.lastTradResult = null;
      this.lastStreamResult = null;
      this.tradPlans = [];
      this.streamPlans = [];
      this.slotSwapHistory.clear();
      this.excludedSwapIds.clear();
      this.openSwapPickerSlot = null;
    }

    const esc = (s: string) =>
      String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const renderBadges = (p: NormalizedPlayerItem) => {
      const rb = getNonCommonRarityBadge(p);
      const rarityHtml = rb
        ? `<span class="fc27e-rarity-badge is-inline is-${rb.variant}" title="${esc(rb.title)}">${esc(rb.label)}</span>`
        : '';
      const utBadge = p.isTradeable
        ? '<span class="fc27e-ut-badge is-trd" title="可交易">TRD</span>'
        : '<span class="fc27e-ut-badge is-ut" title="不可交易">⊘UT</span>';
      const tlBadge = p.hasTransferListDuplicate
        ? `<span class="fc27e-ut-badge is-tl-dup" title="轉會名單有 ${p.transferListDupCount ?? 1} 張同卡等入會；先用球會呢張提交 SBC，提交後再將轉會同卡送返球會">釋放TL</span>`
        : '';
      const origin =
        p.sourceTag !== 'UT' && p.sourceTag !== 'TRD' && p.sourceTag !== 'TL'
          ? `<span class="fc27e-source-tag fc27e-tag-${p.sourceTag.toLowerCase()}">${p.sourceTag}</span>`
          : '';
      return `<span class="fc27e-row" style="gap:3px;">${rarityHtml}${utBadge}${tlBadge}${origin}</span>`;
    };

    const lookupChallengeCommunity = (ch: SBCChallenge) =>
      this.deps.sbcCommunityService?.lookup({
        setId: ch.setId,
        imageId: ch.setImageId,
        rewardDefIds: extractRewardDefIds(ch.awards),
        setName: ch.setName,
        name: ch.name,
      }) ?? null;

    const renderVerdictCardHtml = (assessment: SBCValueAssessment): string => {
      const marketStr =
        assessment.estimatedMarketCost !== null
          ? formatCompactPrice(assessment.estimatedMarketCost)
          : '—';

      let cashValHtml: string;
      let cashLblHtml: string;
      if (assessment.personalCashCost === 0) {
        cashValHtml = `<div class="fc27e-stat-val is-free" data-el="verdict-cash">0 金幣</div>`;
        cashLblHtml = `<div class="fc27e-stat-lbl">你實付 (${assessment.untradeableCoveragePct ?? 100}% UT)</div>`;
      } else if (assessment.personalCashCost !== null && assessment.personalCashCost > 0) {
        cashValHtml = `<div class="fc27e-stat-val" data-el="verdict-cash">${formatCompactPrice(
          assessment.personalCashCost
        )}</div>`;
        cashLblHtml = `<div class="fc27e-stat-lbl">你實付 (${assessment.untradeableCoveragePct ?? 0}% UT)</div>`;
      } else {
        cashValHtml = `<div class="fc27e-stat-val" data-el="verdict-cash" style="font-size:12px;color:var(--fc-text-2);">待求解</div>`;
        cashLblHtml = `<div class="fc27e-stat-lbl">按求解計實付</div>`;
      }

      const rewardValText =
        assessment.estimatedRewardValue !== null
          ? formatCompactPrice(assessment.estimatedRewardValue)
          : assessment.rewardMetaTier
          ? `Meta ${assessment.rewardMetaTier}`
          : '查社群';
      const rewardLblText =
        assessment.estimatedRewardValue !== null && assessment.roiRatio !== null
          ? `獎勵估值 (${assessment.roiRatio.toFixed(2)}×)`
          : assessment.rewardMetaTier
          ? '球員強度'
          : '獎勵估值';

      const comm = assessment.communityRating;
      let communityBoxHtml = '';
      if (comm && comm.totalVotes > 0) {
        const tierCls =
          comm.upvotePct >= 75 ? 'is-high' : comm.upvotePct >= 50 ? 'is-mid' : 'is-low';
        const isUp = comm.upvotePct >= 50;
        communityBoxHtml = `
          <div class="fc27e-comm-box" data-el="sbc-community-box" data-comm-pct="${comm.upvotePct}" data-comm-votes="${comm.totalVotes}">
            <div class="fc27e-comm-head">
              <span>社群評分 <span class="fc27e-comm-pct ${tierCls}">${isUp ? UI_ICONS.thumbUp : UI_ICONS.thumbDown}${comm.upvotePct}% 好評</span></span>
              <span class="fc27e-comm-votes">${comm.upVotes}${UI_ICONS.thumbUp}<span class="fc27e-sr-only">👍</span> / ${comm.downVotes}${UI_ICONS.thumbDown}<span class="fc27e-sr-only">👎</span> · 共 ${comm.totalVotes} 票</span>
            </div>
            <div class="fc27e-comm-bar-track" title="EasySBC 實時社群投票：${comm.upVotes} 讚 / ${comm.downVotes} 踩">
              <div class="fc27e-comm-bar-up" style="width:${Math.max(0, Math.min(100, comm.upvotePct))}%"></div>
            </div>
          </div>`;
      }

      const flagsHtml =
        assessment.flags.length > 0
          ? `<div class="fc27e-verdict-flags">${assessment.flags
              .map((f) => `<span class="fc27e-chip">${esc(f)}</span>`)
              .join('')}</div>`
          : '';

      const reasonsHtml =
        assessment.reasons.length > 0
          ? `<ul class="fc27e-verdict-reasons">${assessment.reasons
              .map((r) => `<li>${esc(r)}</li>`)
              .join('')}</ul>`
          : '';

      const easySbcUrl = assessment.easySbcUrl || 'https://www.easysbc.io/sbc';

      return `
        <div class="fc27e-card fc27e-verdict-card is-${assessment.verdict}" data-el="sbc-verdict-card" data-verdict="${assessment.verdict}">
          <div class="fc27e-verdict-head">
            <div class="fc27e-verdict-head-main">
              <span class="fc27e-verdict-pill is-${assessment.verdict}" data-el="verdict-pill">${esc(assessment.badgeText)}</span>
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(assessment.verdictLabel)}">${esc(assessment.verdictLabel)}</span>
            </div>
            <span class="fc27e-verdict-score" data-el="verdict-score">${assessment.score}/100</span>
          </div>
          ${communityBoxHtml}
          <div class="fc27e-verdict-metrics">
            <div class="fc27e-stat"><div class="fc27e-stat-val">${marketStr}</div><div class="fc27e-stat-lbl">預估市價</div></div>
            <div class="fc27e-stat">${cashValHtml}${cashLblHtml}</div>
            <div class="fc27e-stat"><div class="fc27e-stat-val">${esc(rewardValText)}</div><div class="fc27e-stat-lbl">${esc(rewardLblText)}</div></div>
          </div>
          <div class="fc27e-verdict-reward"><strong>獎勵：</strong>${esc(assessment.rewardSummary)}</div>
          ${flagsHtml}
          ${reasonsHtml}
          <div class="fc27e-ext-links has-3">
            <a class="fc27e-ext-link" href="${esc(easySbcUrl)}" target="_blank" rel="noopener noreferrer" data-ext-link="easysbc">EasySBC ${UI_ICONS.ext}</a>
            <a class="fc27e-ext-link" href="${esc(assessment.futGgUrl)}" target="_blank" rel="noopener noreferrer" data-ext-link="futgg">FUT.GG ${UI_ICONS.ext}</a>
            <a class="fc27e-ext-link" href="${esc(assessment.futbinUrl)}" target="_blank" rel="noopener noreferrer" data-ext-link="futbin">FUTBIN ${UI_ICONS.ext}</a>
          </div>
        </div>`;
    };

    const boundTpl = this.deps.templateStore.getBoundTemplate(current);
    const allTemplates = this.deps.templateStore.getAll();
    const softbanPillHtml = this.renderSoftbanPillHtml();
    const defaultPlanId: SBCPlanId = this.deps.settings.defaultSbcPlan ?? 'min_streamlined_cost';
    const defaultPlanBarHtml = `
      <div class="fc27e-inline-bind-row" style="margin-top:8px;">
        <span style="display:inline-flex;align-items:center;gap:4px;white-space:nowrap;">${UI_ICONS.diamond}<span>預設方案</span></span>
        <select class="fc27e-hub-sort" data-el="sbc-default-plan" style="flex:1;min-width:120px;">
          ${SBC_PLAN_CHOICES.map(
            (opt) =>
              `<option value="${opt.id}" ${defaultPlanId === opt.id ? 'selected' : ''}>${esc(
                opt.label
              )}</option>`
          ).join('')}
        </select>
      </div>`;
    const boundTplBarHtml = `
      ${defaultPlanBarHtml}
      <div class="fc27e-inline-bind-row" style="margin-top:6px;">
        <span style="display:inline-flex;align-items:center;gap:4px;white-space:nowrap;">${UI_ICONS.pin}<span>綁定模板</span></span>
        <select class="fc27e-hub-sort" data-el="sbc-bind-select" style="flex:1;min-width:120px;">
          <option value="">（未綁定 · Alt+T 用預設）</option>
          ${allTemplates
            .map(
              (t) =>
                `<option value="${esc(t.id)}" ${boundTpl?.id === t.id ? 'selected' : ''}>${esc(
                  t.name
                )}${t.recipeText ? ` [${esc(t.recipeText)}]` : ''}</option>`
            )
            .join('')}
        </select>
        <button type="button" class="fc27e-btn fc27e-btn-sm" data-el="btn-apply-bound" ${
          boundTpl ? '' : 'disabled'
        }>${UI_ICONS.doc}<span>套用</span></button>
      </div>`;

    if (current.kind === 'traditional') {
      const trad = current as TraditionalSBCChallenge;
      const ev = this.lastTradResult?.evaluation;
      const activePlan = this.tradPlans.find((p) => p.id === this.selectedPlanId);
      const tradVerdictHtml = renderVerdictCardHtml(
        evaluateSBCChallengeValue(
          trad,
          { traditional: this.lastTradResult },
          {
            communityRating: lookupChallengeCommunity(trad),
            platform: this.deps.settings.pricePlatform,
          }
        )
      );
      const sbsCost =
        this.lastTradResult?.totalStreamlinedScore ??
        activePlan?.totalStreamlinedScore ??
        this.lastTradResult?.squad.reduce((s, p) => s + (p ? calcStreamlinedItemScore(p) : 0), 0) ??
        0;

      const plansHtml =
        this.tradPlans.length > 0
          ? `
        <div class="fc27e-card">
          <div class="fc27e-card-title">
            <span>多方案對比（點擊即時切換填入）</span>
            <span class="fc27e-chip is-pass">${this.tradPlans.filter((p) => p.result.success).length}/${this.tradPlans.length} 達標</span>
          </div>
          <div class="fc27e-plan-grid">
            ${this.tradPlans
              .map((plan) => {
                const ok = plan.result.success;
                const sel = plan.id === this.selectedPlanId;
                const isDef = plan.id === defaultPlanId;
                const featured = isDef ? 'is-featured' : '';
                const tlFreed = countTransferListSlotsFreed(plan.result.squad);
                return `<button type="button" class="fc27e-plan-card ${featured} ${sel ? 'is-selected' : ''} ${
                  ok ? '' : 'is-failed'
                }" data-plan-id="${plan.id}" title="${esc(plan.description)}">
                  <div class="fc27e-plan-head">
                    <span class="fc27e-plan-title">${renderPlanIcon(plan.id)}<span>${plan.name}</span>${
                  isDef ? '<span class="fc27e-chip is-default-tag">預設</span>' : ''
                }</span>
                    <span class="fc27e-chip ${ok ? 'is-pass' : 'is-fail'}">${ok ? '達標' : '不足'}</span>
                  </div>
                  <div class="fc27e-plan-metrics">
                    <span>OVR <strong>${plan.result.evaluation.squadRating}</strong></span>
                    <span>市價 <strong>${formatCompactPrice(plan.result.totalCoinValue)}</strong></span>
                    <span>分值 <strong>${plan.totalStreamlinedScore}</strong></span>
                    ${tlFreed.total > 0 ? `<span style="color:var(--fc-amber);">釋放TL <strong>${tlFreed.total}</strong></span>` : ''}
                  </div>
                </button>`;
              })
              .join('')}
          </div>
        </div>`
          : '';

      const poolBadgeHtml =
        this.lastPoolCount !== null
          ? `<span class="fc27e-chip ${this.poolStale ? 'is-fail' : 'is-pass'}">${
              this.poolStale ? '卡池待更新' : `卡池 ${this.lastPoolCount} 張 · 已同步`
            }</span>`
          : '';

      const tradRowsHtml = this.lastTradResult
        ? this.lastTradResult.squad
            .map((p, i) => {
              if (!p) return '';
              const pPosText = formatPlayablePositions(p);
              const pickerOpen = this.openSwapPickerSlot === i;
              let pickerHtml = '';
              if (pickerOpen) {
                const cands = findTraditionalSlotReplacements(
                  trad,
                  this.lastTradResult!.squad,
                  i,
                  this.lastSolvePool,
                  this.deps.lockManager,
                  this.deps.settings,
                  this.lastSolveActiveIds,
                  { planId: this.selectedPlanId, limit: 8 }
                );
                pickerHtml = `
                  <div class="fc27e-swap-picker" data-picker-slot="${i}">
                    <div class="fc27e-swap-picker-head">
                      <span>替換 <strong>${trad.formation[i]} ${esc(p.name)}</strong>（合規候選 ${cands.length} 位）</span>
                      <button type="button" class="fc27e-swap-btn" data-close-picker="1">${UI_ICONS.close}</button>
                    </div>
                    ${
                      cands.length === 0
                        ? '<div style="font-size:11px;color:var(--fc-amber);padding:4px 2px;">此位屬評分／化學關鍵位，無法單換而不影響其他位置；可按下方排除此卡並微調重算：</div>'
                        : cands
                            .map(
                              (c) => `
                          <button type="button" class="fc27e-swap-option" data-pick-trad-slot="${i}" data-pick-trad-id="${c.player.id}">
                            <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                              <strong>${c.player.rating}</strong> ${esc(c.player.name)}
                              <span class="fc27e-pos-inline">${esc(formatPlayablePositions(c.player))}${
                                c.inPosition ? '·對位' : ''
                              }</span>
                            </span>
                            <span class="fc27e-row" style="gap:3px;flex-shrink:0;">
                              ${renderBadges(c.player)}
                              <span style="color:var(--fc-text-2);font-size:10px;">OVR ${c.squadRating} · ${formatCompactPrice(
                                c.coinValue
                              )}</span>
                            </span>
                          </button>`
                            )
                            .join('')
                    }
                    <button type="button" class="fc27e-btn fc27e-btn-sm" style="margin-top:2px;width:100%;" data-exclude-slot="${i}">
                      ${UI_ICONS.ban}<span>排除 ${esc(p.name)} 並微調重算（可連動調整其他位置）</span>
                    </button>
                  </div>`;
              }
              return `<div class="fc27e-player-row" data-squad-slot="${i}">
                <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="可打位置：${esc(pPosText)}">
                  <strong>${trad.formation[i]}</strong> ${esc(p.name)} (${p.rating})<span class="fc27e-pos-inline">${esc(pPosText)}</span>
                </span>
                <span class="fc27e-row" style="gap:3px;flex-shrink:0;">
                  ${renderBadges(p)}
                  <button type="button" class="fc27e-swap-btn" data-swap-slot="${i}" title="單點即時換走呢位球員（保持目前方案規則及達標）">${UI_ICONS.swap}<span>換</span></button>
                  <button type="button" class="fc27e-swap-btn ${pickerOpen ? 'is-active' : ''}" data-pick-slot="${i}" title="展開候選替代球員清單">▾</button>
                </span>
              </div>${pickerHtml}`;
            })
            .join('')
        : '';

      const tradDecimal = this.lastTradResult
        ? calcSquadRatingDecimal(this.lastTradResult.squad.map((p) => p?.rating ?? 0))
        : null;

      body.innerHTML = `
        ${selectorHtml}
        <div class="fc27e-card">
          <div class="fc27e-card-title">
            <span>${esc(trad.name)}</span>
            <span class="fc27e-row" style="gap:4px;">${softbanPillHtml}${poolBadgeHtml}<span class="fc27e-chip">${trad.formationName}</span></span>
          </div>
          <div class="fc27e-row" style="margin-bottom:8px;">
            <button type="button" class="fc27e-btn fc27e-btn-primary" data-el="btn-solve">${UI_ICONS.bolt}<span>多方案一鍵求解</span></button>
            <button type="button" class="fc27e-btn" data-el="btn-clear">${UI_ICONS.trash}<span>清空</span></button>
            <button type="button" class="fc27e-btn fc27e-btn-sm" data-el="btn-refresh-pool" title="立即重新讀取球會、倉庫與未分配卡池">${UI_ICONS.refresh}<span>刷新卡池</span></button>
            ${
              this.pendingReturnTlDefIds.size > 0
                ? `<button type="button" class="fc27e-btn fc27e-btn-success fc27e-btn-sm" data-el="btn-return-tl" title="將剛才提交 SBC 所釋放嘅轉會名單同卡送返球會">${UI_ICONS.inbox}<span>轉會同卡送返球會 (${this.pendingReturnTlDefIds.size})</span></button>`
                : ''
            }
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:5px;">
            ${
              ev
                ? ev.details
                    .map(
                      (d) =>
                        `<span class="fc27e-chip ${d.passed ? 'is-pass' : 'is-fail'}">${
                          d.passed ? '✓' : '✗'
                        } ${esc(d.message)}</span>`
                    )
                    .join('')
                : trad.constraints
                    .map((c) => {
                      if (c.label) return `<span class="fc27e-chip">${esc(c.label)}</span>`;
                      const val = c.count > 0 ? c.count : c.eligibilityValues[0] ?? '全員';
                      return `<span class="fc27e-chip">${c.requirementKey} ${
                        c.scope === 'GREATER' ? '≥' : c.scope === 'LOWER' ? '≤' : '='
                      } ${val}</span>`;
                    })
                    .join('')
            }
          </div>
          ${boundTplBarHtml}
        </div>
        ${tradVerdictHtml}
        ${plansHtml}
        ${
          this.lastTradResult
            ? `
        <div class="fc27e-card">
          <div class="fc27e-card-title">
            <span class="fc27e-card-title-main">${activePlan ? `${renderPlanIcon(activePlan.id)}<span>${activePlan.name}</span>` : '<span>求解結果</span>'}<span class="fc27e-chip ${
                this.lastTradResult.success ? 'is-pass' : 'is-fail'
              }">${this.lastTradResult.success ? '達標' : '部分符合'}</span></span>
            <span style="font-size:11px;color:var(--fc-text-2);">${this.lastTradResult.elapsedMs}ms</span>
          </div>
          <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px;margin-bottom:8px;">
            <div class="fc27e-stat" title="EA 官方 11 人精確公式（小數 ${
              tradDecimal ? tradDecimal.decimalRating.toFixed(2) : '—'
            }${
              tradDecimal && tradDecimal.pointsToNext > 0 && tradDecimal.nextRating <= 99
                ? ` · 再加 ${tradDecimal.pointsToNext} 分升 ${tradDecimal.nextRating}`
                : ''
            }）"><div class="fc27e-stat-val">${this.lastTradResult.evaluation.squadRating}</div><div class="fc27e-stat-lbl" data-el="drawer-decimal-rating">${
              tradDecimal
                ? `${tradDecimal.decimalRating.toFixed(2)}${
                    tradDecimal.pointsToNext > 0 && tradDecimal.nextRating <= 99
                      ? ` · 差${tradDecimal.pointsToNext}升${tradDecimal.nextRating}`
                      : ''
                  }`
                : trad.brickIndices.length > 0
                ? `評分(含${trad.brickIndices.length}磚)`
                : '評分'
            }</div></div>
            <div class="fc27e-stat"><div class="fc27e-stat-val">${this.lastTradResult.evaluation.totalChem}</div><div class="fc27e-stat-lbl">化學</div></div>
            <div class="fc27e-stat"><div class="fc27e-stat-val">${formatCompactPrice(this.lastTradResult.totalCoinValue)}</div><div class="fc27e-stat-lbl">預估金幣</div></div>
            <div class="fc27e-stat"><div class="fc27e-stat-val">${sbsCost}</div><div class="fc27e-stat-lbl">Streamline分</div></div>
          </div>
          <div style="font-size:11px;color:var(--fc-text-2);margin-bottom:4px;">
            來源：倉庫 ${this.lastTradResult.usedScopesSummary.storage} · 重複卡 ${this.lastTradResult.usedScopesSummary.duplicate} · 球會 ${this.lastTradResult.usedScopesSummary.club} · 未分配 ${this.lastTradResult.usedScopesSummary.unassigned}${(() => {
              const dupUnblock = countTransferListSlotsFreed(this.lastTradResult!.squad).dupUnblock;
              return dupUnblock > 0 ? ` · <strong style="color:var(--fc-green);">提交後可送回轉會同卡 ${dupUnblock} 位</strong>` : '';
            })()}
          </div>
          <div style="font-size:10px;color:var(--fc-text-3);margin-bottom:6px;">
            按「換」單點即時換走該球員（保持其餘位置不變），按「▾」自選替代卡
          </div>
          ${tradRowsHtml}
        </div>`
            : ''
        }
      `;
    } else {
      const st = current as StreamlinedSBCChallenge;
      const pct = Math.min(100, Math.round((st.currentScore / Math.max(1, st.targetScore)) * 100));
      const preview = this.lastStreamResult;
      const activePlan = this.streamPlans.find((p) => p.id === this.selectedPlanId);
      const streamVerdictHtml = renderVerdictCardHtml(
        evaluateSBCChallengeValue(
          st,
          { streamlined: preview },
          {
            communityRating: lookupChallengeCommunity(st),
            platform: this.deps.settings.pricePlatform,
          }
        )
      );
      const poolBadgeHtml =
        this.lastPoolCount !== null
          ? `<span class="fc27e-chip ${this.poolStale ? 'is-fail' : 'is-pass'}">${
              this.poolStale ? '卡池待更新' : `卡池 ${this.lastPoolCount} 張 · 已同步`
            }</span>`
          : '';

      const streamPlansHtml =
        this.streamPlans.length > 0
          ? `
        <div class="fc27e-card">
          <div class="fc27e-card-title">
            <span>Streamlined 多方案（點擊切換）</span>
            <span class="fc27e-chip is-pass">${this.streamPlans.filter((p) => p.result.success).length}/${this.streamPlans.length} 達標</span>
          </div>
          <div class="fc27e-plan-grid">
            ${this.streamPlans
              .map((plan) => {
                const ok = plan.result.success;
                const partial = plan.result.partial;
                const sel = plan.id === this.selectedPlanId;
                const isDef = plan.id === defaultPlanId;
                const featured = isDef ? 'is-featured' : '';
                const tlFreed = countTransferListSlotsFreed(plan.result.selectedItems);
                return `<button type="button" class="fc27e-plan-card ${featured} ${sel ? 'is-selected' : ''} ${
                  ok || partial ? '' : 'is-failed'
                }" data-plan-id="${plan.id}" title="${esc(plan.description)}">
                  <div class="fc27e-plan-head">
                    <span class="fc27e-plan-title">${renderPlanIcon(plan.id)}<span>${plan.name}</span>${
                  isDef ? '<span class="fc27e-chip is-default-tag">預設</span>' : ''
                }</span>
                    <span class="fc27e-chip ${ok ? 'is-pass' : 'is-fail'}">${
                  ok ? '達標' : partial ? '部分' : '無卡'
                }</span>
                  </div>
                  <div class="fc27e-plan-metrics">
                    <span>+<strong>${plan.result.addedScore}</strong>分</span>
                    <span>溢出 <strong>${plan.result.overshoot}</strong></span>
                    <span>市價 <strong>${formatCompactPrice(plan.result.totalCoinValue)}</strong></span>
                    ${tlFreed.total > 0 ? `<span style="color:var(--fc-amber);">釋放TL <strong>${tlFreed.total}</strong></span>` : ''}
                  </div>
                </button>`;
              })
              .join('')}
          </div>
        </div>`
          : '';

      const streamRowsHtml = preview
        ? preview.selectedItems
            .map((p, idx) => {
              const pPosText = formatPlayablePositions(p);
              const pickerOpen = this.openSwapPickerSlot === idx;
              let pickerHtml = '';
              if (pickerOpen) {
                const cands = findStreamlinedItemReplacements(
                  st,
                  preview.selectedItems,
                  idx,
                  this.lastSolvePool,
                  this.deps.lockManager,
                  this.deps.settings,
                  this.lastSolveActiveIds,
                  { planId: this.selectedPlanId, limit: 8 }
                );
                pickerHtml = `
                  <div class="fc27e-swap-picker" data-picker-stream="${idx}">
                    <div class="fc27e-swap-picker-head">
                      <span>替換 <strong>${esc(p.name)} (${p.rating})</strong>（合規候選 ${cands.length} 位）</span>
                      <button type="button" class="fc27e-swap-btn" data-close-picker="1">${UI_ICONS.close}</button>
                    </div>
                    ${
                      cands.length === 0
                        ? '<div style="font-size:11px;color:var(--fc-amber);padding:4px 2px;">此方案池內無其他達標替代球員</div>'
                        : cands
                            .map(
                              (c) => `
                          <button type="button" class="fc27e-swap-option" data-pick-stream-idx="${idx}" data-pick-stream-id="${c.player.id}">
                            <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                              <strong>${c.player.rating}</strong> ${esc(c.player.name)}
                              <span class="fc27e-pos-inline">${esc(formatPlayablePositions(c.player))}</span>
                            </span>
                            <span class="fc27e-row" style="gap:3px;flex-shrink:0;">
                              ${renderBadges(c.player)}
                              <strong style="color:var(--fc-text-1);font-size:10px;">+${calcStreamlinedItemScore(c.player)}</strong>
                              <span style="color:var(--fc-text-2);font-size:10px;">${formatCompactPrice(c.coinValue)}</span>
                            </span>
                          </button>`
                            )
                            .join('')
                    }
                  </div>`;
              }
              return `<div class="fc27e-player-row" data-stream-slot="${idx}">
                <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="可打位置：${esc(pPosText)}">
                  ${esc(p.name)} (${p.rating})<span class="fc27e-pos-inline">${esc(pPosText)}</span>
                </span>
                <span class="fc27e-row" style="gap:3px;flex-shrink:0;">
                  ${renderBadges(p)}
                  <strong style="color:var(--fc-text-1);font-size:11px;">+${calcStreamlinedItemScore(p)}</strong>
                  <button type="button" class="fc27e-swap-btn" data-swap-stream="${idx}" title="單點即時更換此張卡">${UI_ICONS.swap}<span>換</span></button>
                  <button type="button" class="fc27e-swap-btn ${pickerOpen ? 'is-active' : ''}" data-pick-stream="${idx}" title="展開候選替代球員清單">▾</button>
                </span>
              </div>${pickerHtml}`;
            })
            .join('')
        : '';

      body.innerHTML = `
        ${selectorHtml}
        <div class="fc27e-card">
          <div class="fc27e-card-title">
            <span>${esc(st.name)}</span>
            <span class="fc27e-row" style="gap:4px;">${softbanPillHtml}${poolBadgeHtml}<span class="fc27e-chip is-pass">FC 27 分數制</span></span>
          </div>
          <div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:4px;color:var(--fc-text-2);">
            <span>目前進度：<strong>${st.currentScore}</strong> / ${st.targetScore}</span>
            <span>${pct}%</span>
          </div>
          <div class="fc27e-bar-track" style="margin-bottom:10px;">
            <div class="fc27e-bar-fill" style="width:${pct}%"></div>
          </div>
          <div class="fc27e-row">
            <button type="button" class="fc27e-btn fc27e-btn-primary" data-el="btn-solve">${UI_ICONS.bolt}<span>多方案一鍵計算</span></button>
            <button type="button" class="fc27e-btn" data-el="btn-solve-dups">${UI_ICONS.layers}<span>只交重複卡</span></button>
            <button type="button" class="fc27e-btn" data-el="btn-clear">${UI_ICONS.trash}<span>重置</span></button>
            <button type="button" class="fc27e-btn fc27e-btn-sm" data-el="btn-refresh-pool" title="立即重新讀取球會、倉庫與未分配卡池">${UI_ICONS.refresh}<span>刷新卡池</span></button>
            ${
              this.pendingReturnTlDefIds.size > 0
                ? `<button type="button" class="fc27e-btn fc27e-btn-success fc27e-btn-sm" data-el="btn-return-tl" title="將剛才提交 SBC 所釋放嘅轉會名單同卡送返球會">${UI_ICONS.inbox}<span>轉會同卡送返球會 (${this.pendingReturnTlDefIds.size})</span></button>`
                : ''
            }
          </div>
          ${boundTplBarHtml}
        </div>
        ${streamVerdictHtml}
        ${streamPlansHtml}
        ${
          preview
            ? `
        <div class="fc27e-card">
          <div class="fc27e-card-title">
            <span class="fc27e-card-title-main">${activePlan ? `${renderPlanIcon(activePlan.id)}<span>${activePlan.name}：</span>` : ''}<span>預選 ${preview.selectedItems.length} 張 (+${preview.addedScore} 分)</span></span>
            <span class="fc27e-chip ${preview.success ? 'is-pass' : 'is-fail'}">${
              preview.success ? `達標 (超出 ${preview.overshoot})` : '部分進度'
            }</span>
          </div>
          <div style="font-size:10px;color:var(--fc-text-3);margin-bottom:6px;">
            按「換」單點更換單張卡，或按「▾」自選替代卡
          </div>
          <div style="margin-bottom:8px;">
            ${streamRowsHtml}
          </div>
          <button type="button" class="fc27e-btn fc27e-btn-success" style="width:100%;" data-el="btn-submit-stream">
            ${UI_ICONS.check}<span>${
              this.deps.bridge.isMock
                ? `提交呢 ${preview.selectedItems.length} 張球員進度`
                : `重新同步勾選呢 ${preview.selectedItems.length} 張到 EA 畫面`
            }</span>
          </button>
        </div>`
            : ''
        }
      `;
    }

    body.querySelector('[data-el="challenge-select"]')?.addEventListener('change', async (e) => {
      const id = (e.target as HTMLSelectElement).value;
      await this.deps.bridge.selectChallenge?.(id);
      this.lastTradResult = null;
      this.lastStreamResult = null;
      this.tradPlans = [];
      this.streamPlans = [];
      this.liveDecimalRating = null;
      this.slotSwapHistory.clear();
      this.excludedSwapIds.clear();
      this.openSwapPickerSlot = null;
      void this.syncInlineSBCBarDom();
      this.deps.onStateChange?.();
      void this.renderDrawer();
    });
    body.querySelector('[data-el="sbc-default-plan"]')?.addEventListener('change', (e) => {
      const nextPlan = (e.target as HTMLSelectElement).value as SBCPlanId;
      if (!nextPlan) return;
      this.deps.settings.defaultSbcPlan = nextPlan;
      this.persistSettings();
      const label = SBC_PLAN_CHOICES.find((c) => c.id === nextPlan)?.label ?? nextPlan;
      this.showToast(`預設 SBC 求解方案已設為「${label}」`, 'info');
      if (this.tradPlans.some((p) => p.id === nextPlan) || this.streamPlans.some((p) => p.id === nextPlan)) {
        void this.handleSelectPlan(nextPlan);
      } else {
        void this.renderDrawer();
      }
    });
    body.querySelector('[data-el="sbc-bind-select"]')?.addEventListener('change', (e) => {
      const tplId = (e.target as HTMLSelectElement).value;
      if (!tplId) {
        this.deps.templateStore.unbindChallenge(current);
        this.showToast(`已取消「${current.name}」嘅模板綁定`, 'info');
      } else if (this.deps.templateStore.bindToChallenge(current, tplId)) {
        const tpl = this.deps.templateStore.getById(tplId);
        this.showToast(`已將模板「${tpl?.name ?? tplId}」綁定至「${current.name}」`, 'success');
      }
      void this.renderDrawer();
    });
    body.querySelector('[data-el="btn-apply-bound"]')?.addEventListener('click', () => {
      const bound = this.deps.templateStore.getBoundTemplate(current);
      if (bound) void this.handleApplyTemplate(bound);
    });
    body.querySelectorAll('[data-plan-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = (btn as HTMLElement).dataset.planId as SBCPlanId;
        if (pid) void this.handleSelectPlan(pid);
      });
    });
    body.querySelectorAll('[data-swap-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number((btn as HTMLElement).dataset.swapSlot);
        if (Number.isInteger(idx)) void this.handleSwapTraditionalSlot(idx);
      });
    });
    body.querySelectorAll('[data-exclude-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number((btn as HTMLElement).dataset.excludeSlot);
        if (Number.isInteger(idx)) void this.handleExcludeAndResolveTraditional(idx);
      });
    });
    body.querySelectorAll('[data-pick-slot]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number((btn as HTMLElement).dataset.pickSlot);
        if (!Number.isInteger(idx)) return;
        if (this.openSwapPickerSlot === idx) {
          this.openSwapPickerSlot = null;
          void this.renderDrawer();
          return;
        }
        if (this.lastSolvePool.length === 0) {
          const [inv, activeIds] = await Promise.all([
            this.fetchEnrichedInventory(this.handleInventoryProgress),
            this.deps.bridge.getActiveSquadPlayerIds(),
          ]);
          this.lastSolvePool = inv.slice();
          this.lastSolveActiveIds = new Set(activeIds);
        }
        this.openSwapPickerSlot = idx;
        void this.renderDrawer();
      });
    });
    body.querySelectorAll('[data-pick-trad-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const el = btn as HTMLElement;
        const slotIdx = Number(el.dataset.pickTradSlot);
        const playerId = Number(el.dataset.pickTradId);
        if (Number.isInteger(slotIdx) && Number.isFinite(playerId)) {
          void this.handleSwapTraditionalSlot(slotIdx, playerId);
        }
      });
    });
    body.querySelectorAll('[data-swap-stream]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number((btn as HTMLElement).dataset.swapStream);
        if (Number.isInteger(idx)) void this.handleSwapStreamlinedItem(idx);
      });
    });
    body.querySelectorAll('[data-pick-stream]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number((btn as HTMLElement).dataset.pickStream);
        if (!Number.isInteger(idx)) return;
        if (this.openSwapPickerSlot === idx) {
          this.openSwapPickerSlot = null;
          void this.renderDrawer();
          return;
        }
        if (this.lastSolvePool.length === 0) {
          const [inv, activeIds] = await Promise.all([
            this.fetchEnrichedInventory(this.handleInventoryProgress),
            this.deps.bridge.getActiveSquadPlayerIds(),
          ]);
          this.lastSolvePool = inv.slice();
          this.lastSolveActiveIds = new Set(activeIds);
        }
        this.openSwapPickerSlot = idx;
        void this.renderDrawer();
      });
    });
    body.querySelectorAll('[data-pick-stream-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const el = btn as HTMLElement;
        const itemIdx = Number(el.dataset.pickStreamIdx);
        const playerId = Number(el.dataset.pickStreamId);
        if (Number.isInteger(itemIdx) && Number.isFinite(playerId)) {
          void this.handleSwapStreamlinedItem(itemIdx, playerId);
        }
      });
    });
    body.querySelectorAll('[data-close-picker]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.openSwapPickerSlot = null;
        void this.renderDrawer();
      });
    });
    body.querySelector('[data-el="btn-solve"]')?.addEventListener('click', () => {
      void this.handleSolveCurrent('complete');
    });
    body.querySelector('[data-el="btn-solve-dups"]')?.addEventListener('click', () => {
      void this.handleSolveCurrent('duplicates_only');
    });
    body.querySelector('[data-el="btn-clear"]')?.addEventListener('click', () => {
      void this.handleClearCurrent();
    });
    body.querySelector('[data-el="btn-refresh-pool"]')?.addEventListener('click', () => {
      void this.handleManualRefreshPool();
    });
    body.querySelector('[data-el="btn-return-tl"]')?.addEventListener('click', () => {
      void this.handleReturnUnblockedTransferToClub();
    });
    body.querySelector('[data-el="btn-submit-stream"]')?.addEventListener('click', () => {
      void this.handleSubmitStreamlined();
    });
  }

  private async renderTemplatesTab(body: HTMLDivElement): Promise<void> {
    const templates = this.deps.templateStore.getAll();
    const currentChallenge = await this.deps.bridge.getCurrentChallenge();
    const boundTpl = currentChallenge
      ? this.deps.templateStore.getBoundTemplate(currentChallenge)
      : null;
    const esc = (s: string) => this.escapeHtml(s);

    body.innerHTML = `
      <div class="fc27e-card">
        <div class="fc27e-card-title">
          <span>預設與自訂 SBC 模板</span>
          ${
            currentChallenge
              ? `<span class="fc27e-chip">${
                  boundTpl ? `${UI_ICONS.pin}<span>已綁定：${esc(boundTpl.name)}</span>` : '未綁定模板'
                }</span>`
              : ''
          }
        </div>
        ${templates
          .map((t) => {
            const recipeLabel =
              t.recipeText || (t.segments && t.segments.length > 0 ? formatTemplateRecipe(t.segments) : '');
            const isBound = Boolean(boundTpl && boundTpl.id === t.id);
            return `
          <div class="fc27e-player-row" style="align-items:flex-start;flex-direction:column;gap:5px;margin-bottom:6px;">
            <div style="display:flex;width:100%;justify-content:space-between;align-items:center;gap:6px;">
              <strong>${esc(t.name)}</strong>
              <span class="fc27e-row" style="gap:4px;">
                ${recipeLabel ? `<span class="fc27e-recipe-badge">${esc(recipeLabel)}</span>` : ''}
                <span class="fc27e-chip">${t.targetMode === 'streamlined' ? '分數制' : '11 人'}</span>
              </span>
            </div>
            <div style="font-size:11px;color:var(--fc-text-2);">${esc(t.description)}</div>
            <div class="fc27e-row">
              <button type="button" class="fc27e-btn fc27e-btn-primary fc27e-btn-sm" data-tpl-apply="${esc(t.id)}">套用模板</button>
              ${
                currentChallenge
                  ? `<button type="button" class="fc27e-btn fc27e-btn-sm ${
                      isBound ? 'fc27e-btn-success' : ''
                    }" data-tpl-bind="${esc(t.id)}">${
                      isBound
                        ? `${UI_ICONS.check}<span>已綁定（取消）</span>`
                        : `${UI_ICONS.pin}<span>綁定到此 SBC</span>`
                    }</button>`
                  : ''
              }
              ${
                !t.isPreset
                  ? `<button type="button" class="fc27e-btn fc27e-btn-danger fc27e-btn-sm" data-tpl-del="${esc(t.id)}">刪除</button>`
                  : ''
              }
            </div>
          </div>`;
          })
          .join('')}
      </div>
      <div class="fc27e-card">
        <div class="fc27e-card-title"><span>新增自訂模板（支援 PaleTools 多段配方）</span></div>
        <div style="display:flex;flex-direction:column;gap:6px;">
          <input class="fc27e-input" data-el="tpl-name" placeholder="模板名稱，例如：84 隊精準配比 / 82-84 倉儲清倉" />
          <input class="fc27e-input" data-el="tpl-recipe" placeholder="多段配方（選填），例：2x85 + 7x84 + 2x82 或 1x84 TOTW + 10x82 Rare" />
          <div style="font-size:10px;color:var(--fc-text-2);">留空則按下方 OVR 區間填陣；填寫配方時會嚴格按分段數量抽取。</div>
          <div class="fc27e-grid-2">
            <input class="fc27e-input" data-el="tpl-min" type="number" min="45" max="99" placeholder="最低 OVR" value="81" />
            <input class="fc27e-input" data-el="tpl-max" type="number" min="45" max="99" placeholder="最高 OVR" value="84" />
          </div>
          <select class="fc27e-select" data-el="tpl-rarity" aria-label="稀有度篩選">
            <option value="any">稀有度：不限</option>
            <option value="common">稀有度：普通 Common</option>
            <option value="rare">稀有度：稀有 Rare</option>
            <option value="totw">稀有度：週黑 TOTW</option>
            <option value="special">稀有度：特殊卡 Special</option>
          </select>
          <label class="fc27e-toggle-row">
            <span>只用不可交易卡</span>
            <input type="checkbox" data-el="tpl-ut" checked />
          </label>
          <button type="button" class="fc27e-btn fc27e-btn-success" data-el="tpl-create">＋ 儲存模板</button>
        </div>
      </div>
      <div class="fc27e-card">
        <div class="fc27e-card-title"><span>匯入 / 匯出 JSON</span></div>
        <textarea class="fc27e-textarea" rows="3" data-el="tpl-json" placeholder="貼上模板 JSON 陣列..."></textarea>
        <div class="fc27e-row" style="margin-top:6px;">
          <button type="button" class="fc27e-btn fc27e-btn-sm" data-el="tpl-export">匯出到文字框</button>
          <button type="button" class="fc27e-btn fc27e-btn-sm" data-el="tpl-import">匯入 JSON</button>
        </div>
      </div>
    `;

    body.querySelectorAll('[data-tpl-apply]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = (btn as HTMLElement).dataset.tplApply;
        const tpl = templates.find((t) => t.id === id);
        if (tpl) void this.handleApplyTemplate(tpl);
      });
    });
    body.querySelectorAll('[data-tpl-bind]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!currentChallenge) return;
        const id = (btn as HTMLElement).dataset.tplBind;
        if (!id) return;
        if (boundTpl?.id === id) {
          this.deps.templateStore.unbindChallenge(currentChallenge);
          this.showToast(`已取消「${currentChallenge.name}」嘅模板綁定`, 'info');
        } else if (this.deps.templateStore.bindToChallenge(currentChallenge, id)) {
          const tpl = this.deps.templateStore.getById(id);
          this.showToast(`📌 已綁定「${tpl?.name ?? id}」到「${currentChallenge.name}」（Alt+T 即用）`, 'success');
        }
        void this.renderDrawer();
      });
    });
    body.querySelectorAll('[data-tpl-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = (btn as HTMLElement).dataset.tplDel;
        if (id) {
          this.deps.templateStore.deleteTemplate(id);
          void this.renderDrawer();
        }
      });
    });
    body.querySelector('[data-el="tpl-create"]')?.addEventListener('click', () => {
      const name = (body.querySelector('[data-el="tpl-name"]') as HTMLInputElement).value.trim();
      const recipeInput = (body.querySelector('[data-el="tpl-recipe"]') as HTMLInputElement).value.trim();
      const minR = Number((body.querySelector('[data-el="tpl-min"]') as HTMLInputElement).value) || undefined;
      const maxR = Number((body.querySelector('[data-el="tpl-max"]') as HTMLInputElement).value) || undefined;
      const rarity = ((body.querySelector('[data-el="tpl-rarity"]') as HTMLSelectElement)?.value ||
        'any') as TemplateRarityFilter;
      const ut = (body.querySelector('[data-el="tpl-ut"]') as HTMLInputElement).checked;
      if (!name) {
        this.showToast('請輸入模板名稱', 'warning');
        return;
      }
      const segments = recipeInput ? parseTemplateRecipe(recipeInput) : [];
      if (recipeInput && segments.length === 0) {
        this.showToast('配方格式無法解析，範例：2x85 + 7x84 + 2x82 或 1x84 TOTW + 10x82', 'warning');
        return;
      }
      const formattedRecipe = segments.length > 0 ? formatTemplateRecipe(segments) : undefined;
      const rarityNote = rarity !== 'any' ? ` · ${rarity.toUpperCase()}` : '';
      this.deps.templateStore.saveTemplate({
        id: `custom-${Date.now()}`,
        name,
        description: formattedRecipe
          ? `多段配方：${formattedRecipe}（${ut ? '不可交易' : '全部'}${rarityNote}）`
          : `自訂 ${minR ?? 45}–${maxR ?? 99} OVR ${ut ? '不可交易' : '全部'}${rarityNote} 模板`,
        targetMode: 'traditional',
        includeScopes: ['storage', 'unassigned', 'club'],
        minRating: segments.length > 0 ? undefined : minR,
        maxRating: segments.length > 0 ? undefined : maxR,
        rarityFilter: rarity !== 'any' ? rarity : undefined,
        segments: segments.length > 0 ? segments : undefined,
        recipeText: formattedRecipe,
        untradeableOnly: ut,
        duplicatesFirst: true,
        ignorePosition: true,
        sortOrder: 'price_asc',
        maxCards: segments.length > 0 ? segments.reduce((s, seg) => s + seg.count, 0) : 11,
      });
      this.showToast(`已新增模板「${name}」`, 'success');
      void this.renderDrawer();
    });
    body.querySelector('[data-el="tpl-export"]')?.addEventListener('click', () => {
      (body.querySelector('[data-el="tpl-json"]') as HTMLTextAreaElement).value =
        this.deps.templateStore.exportJson();
      this.showToast('已匯出自訂模板 JSON', 'info');
    });
    body.querySelector('[data-el="tpl-import"]')?.addEventListener('click', () => {
      const txt = (body.querySelector('[data-el="tpl-json"]') as HTMLTextAreaElement).value;
      const res = this.deps.templateStore.importJson(txt);
      if (res.error) this.showToast(res.error, 'error');
      else {
        this.showToast(`已成功匯入 ${res.imported} 個模板`, 'success');
        void this.renderDrawer();
      }
    });
  }

  private async renderLocksTab(body: HTMLDivElement): Promise<void> {
    if (!body.querySelector('[data-el="lock-search"]') && !this.deps.bridge.hasWarmInventoryCache?.() && this.lastSolvePool.length === 0) {
      body.innerHTML = `<div class="fc27e-card"><div class="fc27e-live-status-main"><span class="fc27e-spinner"></span><span>正在讀取球會與倉庫卡池...</span></div></div>`;
    }
    const [inventory, activeIds] = await Promise.all([
      this.getWarmOrFetchInventory(this.handleInventoryProgress),
      this.deps.bridge.getActiveSquadPlayerIds(),
    ]);
    this.mergeInSquadFlags(activeIds, inventory);
    const p = this.deps.settings.protection;

    body.innerHTML = `
      <div class="fc27e-card">
        <div class="fc27e-card-title"><span>防呆保護規則</span></div>
        <label class="fc27e-toggle-row"><span>保護所有陣容 (Squad) 球員（主力／後備／預備 · 已偵測 ${activeIds.size} 人）</span><input type="checkbox" data-p="protectActiveSquad" ${p.protectActiveSquad ? 'checked' : ''} /></label>
        <label class="fc27e-toggle-row"><span>保護 FC 27 Holographic 閃卡</span><input type="checkbox" data-p="protectHolographic" ${p.protectHolographic ? 'checked' : ''} /></label>
        <label class="fc27e-toggle-row"><span>保護 Evolution 進化卡</span><input type="checkbox" data-p="protectEvo" ${p.protectEvo ? 'checked' : ''} /></label>
        <label class="fc27e-toggle-row"><span>保護 SBC / OBJ / SP 獎勵卡</span><input type="checkbox" data-p="protectRewardCards" ${p.protectRewardCards ? 'checked' : ''} /></label>
        <label class="fc27e-toggle-row"><span>允許使用不可交易重複特殊卡</span><input type="checkbox" data-p="allowDuplicateSpecial" ${p.allowDuplicateSpecial ? 'checked' : ''} /></label>
        <label class="fc27e-toggle-row"><span>僅用不可交易卡（保護金幣卡）</span><input type="checkbox" data-p="untradeableOnly" ${p.untradeableOnly ? 'checked' : ''} /></label>
        <div class="fc27e-toggle-row">
          <span>高價保護上限（Coins）</span>
          <input type="number" class="fc27e-input" style="width:120px;" data-p="maxCardPrice" value="${p.maxCardPrice}" min="0" step="1000" />
        </div>
      </div>
      <div class="fc27e-card">
        <div class="fc27e-card-title">
          <span data-el="lock-count-title">手動鎖定名單 (${this.deps.lockManager.getStats().itemCount})</span>
          <button type="button" class="fc27e-btn fc27e-btn-sm" data-el="clear-locks">清空鎖定</button>
        </div>
        <input class="fc27e-input" data-el="lock-search" placeholder="搜尋球員名稱、OVR 或位置（如 RW / CAM）..." value="${this.lockSearch.replace(/"/g, '&quot;')}" style="margin-bottom:8px;" />
        <div data-el="lock-list"></div>
      </div>
    `;

    const listEl = body.querySelector('[data-el="lock-list"]') as HTMLDivElement;
    const renderLockList = () => {
      const titleEl = body.querySelector('[data-el="lock-count-title"]');
      if (titleEl) {
        titleEl.textContent = `手動鎖定名單 (${this.deps.lockManager.getStats().itemCount})`;
      }
      const query = this.lockSearch.trim().toLowerCase();
      const filtered = inventory
        .filter(
          (it) =>
            !query ||
            it.name.toLowerCase().includes(query) ||
            String(it.rating).includes(query) ||
            formatPlayablePositions(it).toLowerCase().includes(query)
        )
        .sort((a, b) => b.rating - a.rating)
        .slice(0, 35);

      listEl.innerHTML = filtered
        .map((item) => {
          const locked = this.deps.lockManager.isLocked(item);
          const reason = getProtectionReason(item, p, this.deps.lockManager, activeIds);
          const posText = formatPlayablePositions(item);
          const meta = this.deps.metaRatingService
            ? this.deps.metaRatingService.getDisplayMeta(item)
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
          const metaLabel =
            meta.source === 'easysbc' && !meta.isEstimated
              ? `${meta.displayTier} ${Math.round(meta.score)}`
              : `~${meta.tier}`;
          const rb = getNonCommonRarityBadge(item);
          const rarityHtml = rb
            ? `<span class="fc27e-rarity-badge is-inline is-${rb.variant}" title="${rb.title.replace(/"/g, '&quot;')}">${rb.label}</span>`
            : '';
          const price = this.deps.priceService.getDisplayPrice(item);
          const priceLabel = `${price.isEstimated ? '~' : ''}${formatCompactPrice(price.price, price.isExtinct)}`;
          return `<div class="fc27e-player-row">
            <div style="min-width:0;">
              <div style="font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="可打位置：${posText}">
                [${metaLabel}] ${item.name} (${item.rating})<span class="fc27e-pos-inline">${posText}</span>
              </div>
              <div style="font-size:10px;color:${reason ? '#fca5a5' : '#34d399'};display:flex;align-items:center;gap:4px;flex-wrap:wrap;">
                ${rarityHtml}
                <span class="fc27e-ut-badge ${item.isTradeable ? 'is-trd' : 'is-ut'}">${item.isTradeable ? 'TRD' : '⊘UT'}</span>
                <span>${item.sourceTag} · ${priceLabel} · ${reason ?? '可用作 SBC'}</span>
              </div>
            </div>
            <button type="button" class="fc27e-btn fc27e-btn-sm ${locked ? 'fc27e-btn-danger' : ''}" data-lock-id="${item.id}">
              ${locked ? `${UI_ICONS.lock}<span>已鎖</span>` : `${UI_ICONS.unlock}<span>鎖定</span>`}
            </button>
          </div>`;
        })
        .join('');

      listEl.querySelectorAll('[data-lock-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = Number((btn as HTMLElement).dataset.lockId);
          const item = inventory.find((it) => it.id === id);
          if (item) {
            this.deps.lockManager.toggleLock(item);
            this.deps.onStateChange?.();
          }
        });
      });
    };

    renderLockList();

    body.querySelectorAll('[data-p]').forEach((input) => {
      input.addEventListener('change', () => {
        const key = (input as HTMLElement).dataset.p as keyof PluginSettings['protection'];
        if (key === 'maxCardPrice') {
          this.deps.settings.protection.maxCardPrice = Math.max(0, Number((input as HTMLInputElement).value) || 0);
          this.redecorateVisibleCards();
        } else {
          this.deps.settings.protection[key] = (input as HTMLInputElement).checked;
        }
        this.persistSettings();
        renderLockList();
      });
    });
    body.querySelector('[data-el="clear-locks"]')?.addEventListener('click', () => {
      this.deps.lockManager.clearAll();
      this.showToast('已清空手動鎖定名單', 'info');
    });
    const searchInput = body.querySelector('[data-el="lock-search"]') as HTMLInputElement | null;
    searchInput?.addEventListener('input', () => {
      this.lockSearch = searchInput.value;
      renderLockList();
    });
  }

  private async renderFodderTab(body: HTMLDivElement): Promise<void> {
    if (!this.deps.bridge.hasWarmInventoryCache?.() && this.lastSolvePool.length === 0) {
      body.innerHTML = `<div class="fc27e-card"><div class="fc27e-live-status-main"><span class="fc27e-spinner"></span><span>正在讀取卡池並統計各 OVR 肥料庫存...</span></div></div>`;
    }
    const [inventory, activeIds] = await Promise.all([
      this.getWarmOrFetchInventory(this.handleInventoryProgress),
      this.deps.bridge.getActiveSquadPlayerIds(),
    ]);
    this.mergeInSquadFlags(activeIds, inventory);

    const renderReport = () => {
      const mode = this.fodderRarityFilter;
      const report = analyzeFodderInventory(
        inventory,
        this.deps.lockManager,
        this.deps.settings,
        activeIds,
        { rarityFilter: mode }
      );
      const excludedParts: string[] = [];
      if (report.excludedNonMatchingRarity > 0) {
        excludedParts.push(
          mode === 'common_only'
            ? `非Common ${report.excludedNonMatchingRarity}`
            : `特殊卡 ${report.excludedNonMatchingRarity}`
        );
      }
      if (report.excludedLoans > 0) {
        excludedParts.push(`租借 ${report.excludedLoans}`);
      }
      const excludedChipText =
        excludedParts.length > 0
          ? `已剔除 ${excludedParts.join(' · ')}`
          : mode === 'common_only'
          ? '只計純 Common 普金銀銅'
          : '已剔除特殊卡／租借';

      const nonEmptyBuckets = report.buckets.filter((b) => b.total > 0);

      body.innerHTML = `
        <div class="fc27e-card">
          <div class="fc27e-card-title">
            <span>球會肥料總覽</span>
            <span class="fc27e-chip">${excludedChipText}</span>
          </div>
          <div class="fc27e-seg-toggle" role="tablist" aria-label="Fodder 稀有度篩選">
            <button type="button" class="fc27e-seg-btn ${
              mode === 'standard_gsb' ? 'is-active' : ''
            }" data-fodder-mode="standard_gsb" title="標準金銀銅（Common + Rare 閃卡），剔除 TOTW / Icon / Hero / 活動卡 / EVO / 閃光卡">
              標準金銀銅 (含Rare)
            </button>
            <button type="button" class="fc27e-seg-btn ${
              mode === 'common_only' ? 'is-active' : ''
            }" data-fodder-mode="common_only" title="嚴格只計純 Common 普金／普銀／普銅（rarityId = 0），剔除 Rare 與所有特殊卡">
              純 Common 普金銀銅
            </button>
          </div>
          <div class="fc27e-grid-3">
            <div class="fc27e-stat"><div class="fc27e-stat-val">${report.totalUnlocked}</div><div class="fc27e-stat-lbl">可用肥料</div></div>
            <div class="fc27e-stat"><div class="fc27e-stat-val">${report.totalStorage}</div><div class="fc27e-stat-lbl">SBC 倉庫</div></div>
            <div class="fc27e-stat"><div class="fc27e-stat-val">${report.totalDuplicates}</div><div class="fc27e-stat-lbl">重複卡</div></div>
          </div>
          <div style="font-size:11px;color:var(--fc-text-2);margin-top:8px;">
            符合總卡數：${report.totalCards}（保護鎖定 ${report.totalProtected}、未分配 ${report.totalUnassigned}${
              report.totalTransfer > 0 ? `、轉會名單閒置 ${report.totalTransfer}` : ''
            }${
              excludedParts.length > 0 ? `；已剔除 ${excludedParts.join('、')}` : ''
            }）· 估算總值：${formatCompactPrice(report.totalEstimatedValue)}
          </div>
        </div>
        <div class="fc27e-card">
          <div class="fc27e-card-title"><span>可組 SBC 陣容估算（解鎖肥料）</span></div>
          <div style="display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:5px;">
            ${report.squadReadiness
              .map(
                (r) => `<div class="fc27e-stat">
                  <div class="fc27e-stat-val">${r.possibleSquads}</div>
                  <div class="fc27e-stat-lbl">${r.targetRating} 隊</div>
                </div>`
              )
              .join('')}
          </div>
        </div>
        <div class="fc27e-card">
          <div class="fc27e-card-title"><span>評分段明細</span></div>
          <table class="fc27e-table">
            <thead><tr><th>OVR</th><th>可用</th><th>鎖定</th><th>倉庫</th><th>重複</th><th>估值</th></tr></thead>
            <tbody>
              ${
                nonEmptyBuckets.length > 0
                  ? nonEmptyBuckets
                      .map(
                        (b) => `<tr>
                          <td><strong>${b.bucket}</strong></td>
                          <td style="color:var(--fc-green);">${b.unlocked}</td>
                          <td style="color:#fca5a5;">${b.lockedOrProtected}</td>
                          <td>${b.storage}</td>
                          <td>${b.duplicates}</td>
                          <td>${formatCompactPrice(b.estimatedValue)}</td>
                        </tr>`
                      )
                      .join('')
                  : '<tr><td colspan="6" style="text-align:center;color:var(--fc-text-2);padding:10px;">目前篩選範圍下無符合嘅肥料卡</td></tr>'
              }
            </tbody>
          </table>
        </div>
      `;

      body.querySelectorAll<HTMLButtonElement>('[data-fodder-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const next = btn.dataset.fodderMode as FodderRarityFilter | undefined;
          if (next && next !== this.fodderRarityFilter) {
            this.fodderRarityFilter = next;
            renderReport();
          }
        });
      });
    };

    renderReport();
  }

  private async renderPackAndSettingsTab(body: HTMLDivElement): Promise<void> {
    // Strictly zero-network render: read cached counts from memory so opening Settings never triggers EA scans!
    const counts = this.deps.bridge.getCachedScopeCounts?.() ?? {
      club: null,
      storage: null,
      storageMax: 100,
      unassigned: null,
      unassignedDuplicates: null,
      transferIdle: null,
      clubAgeMs: null,
    };
    const s = this.deps.settings;
    const defaultPlanId: SBCPlanId = s.defaultSbcPlan ?? 'min_streamlined_cost';
    const storageChip =
      counts.storage !== null ? `倉庫 ${counts.storage}/${counts.storageMax}` : '倉庫 待讀取';
    const unassignedText =
      counts.unassigned !== null
        ? `未分配球員：<strong>${counts.unassigned}</strong> 張（重複卡 ${counts.unassignedDuplicates ?? 0} 張）`
        : '未分配球員：<strong>待讀取</strong>（按整理時自動讀取）';
    const transferText =
      counts.transferIdle !== null
        ? `轉會名單未掛牌：<strong>${counts.transferIdle}</strong> 張`
        : '轉會名單：待讀取';
    const clubAgeMin =
      counts.clubAgeMs !== null ? Math.max(0, Math.round(counts.clubAgeMs / 60_000)) : null;
    const clubCacheText =
      counts.club !== null
        ? `球會快取：<strong>${counts.club}</strong> 張（${
            clubAgeMin === 0 ? '剛剛' : `${clubAgeMin} 分鐘前`
          }，3 小時內免重讀）`
        : '球會快取：尚未掃描（首次求解 SBC 時自動讀取）';

    body.innerHTML = `
      <div class="fc27e-card">
        <div class="fc27e-card-title">
          <span>開包重複卡 & 轉會名單整理</span>
          <span class="fc27e-chip">${storageChip}</span>
        </div>
        <div style="font-size:12px;color:var(--fc-text-2);margin-bottom:4px;">
          ${unassignedText} · ${transferText}
        </div>
        <div style="font-size:11px;color:var(--fc-text-2);margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;gap:6px;">
          <span>${clubCacheText}</span>
          <button type="button" class="fc27e-btn fc27e-btn-sm" data-el="btn-refresh-pool-pack" title="手動完整重新讀取球會、SBC 倉庫、轉會名單與未分配">${UI_ICONS.refresh}<span>刷新卡池</span></button>
        </div>
        <div class="fc27e-row" style="margin-bottom:6px;">
          <button type="button" class="fc27e-btn fc27e-btn-primary" data-el="btn-dup-storage">${UI_ICONS.archive}<span>重複卡送入 SBC 倉庫</span></button>
          <button type="button" class="fc27e-btn" data-el="btn-smart-org">${UI_ICONS.check}<span>一鍵整理未分配</span></button>
          <button type="button" class="fc27e-btn fc27e-btn-sm" data-el="btn-tl-to-club" title="將轉會名單中未掛牌且球會未有同卡嘅球員移入球會，立即釋放轉會名單位">${UI_ICONS.inbox}<span>轉會無重複入球會</span></button>
          ${this.deps.actionQueue.isRunning() ? `<button type="button" class="fc27e-btn fc27e-btn-danger fc27e-btn-sm" data-el="btn-abort">${UI_ICONS.stop}<span>停止</span></button>` : ''}
        </div>
        <div style="border-top:1px solid var(--fc-border);margin-top:8px;padding-top:6px;">
          <label class="fc27e-toggle-row"><span>跳過開包動畫（即時直入開包結果，避免卡頓）</span><input type="checkbox" data-s="skipPackAnimation" ${s.skipPackAnimation ? 'checked' : ''} /></label>
          <div class="fc27e-toggle-row">
            <span style="font-size:11px;color:var(--fc-text-2);">保留高分 Walkout 動畫門檻（OVR，0 = 全部跳過）</span>
            <input type="number" class="fc27e-input" style="width:74px;" data-s="skipPackAnimationKeepMinOvr" value="${s.skipPackAnimationKeepMinOvr}" min="0" max="99" />
          </div>
        </div>
        <div class="fc27e-queue-status" style="font-size:11px;color:var(--fc-text-2);">${this.statusText}</div>
      </div>
      <div class="fc27e-card">
        <div class="fc27e-card-title">
          <span>權威評分 & 實時市價</span>
          <span class="fc27e-chip">EasySBC + FUT.GG</span>
        </div>
        <label class="fc27e-toggle-row"><span>自動抓取 EasySBC 權威 Meta 評分（7 日本地快取）</span><input type="checkbox" data-s="autoFetchMetaRatings" ${s.autoFetchMetaRatings ? 'checked' : ''} /></label>
        <label class="fc27e-toggle-row"><span>自動同步 EasySBC SBC 社群評分（15 分鐘快取）</span><input type="checkbox" data-s="autoFetchSbcCommunity" ${s.autoFetchSbcCommunity ? 'checked' : ''} /></label>
        <label class="fc27e-toggle-row"><span>自動同步 FUT.GG 全庫實時市價（R2 公開源）</span><input type="checkbox" data-s="autoFetchPrices" ${s.autoFetchPrices ? 'checked' : ''} /></label>
        <div style="font-size:10px;color:var(--fc-text-2);margin:6px 0 4px;">市價平台（套用於卡面、SBC 求解、肥料估值與高價鎖）</div>
        <div class="fc27e-seg-toggle" role="tablist" aria-label="市價平台選擇" style="margin-bottom:8px;">
          <button type="button" class="fc27e-seg-btn ${s.pricePlatform === 'console' ? 'is-active' : ''}" data-price-platform="console">${UI_ICONS.gamepad}<span>Console (PS5/Xbox)</span></button>
          <button type="button" class="fc27e-seg-btn ${s.pricePlatform === 'pc' ? 'is-active' : ''}" data-price-platform="pc">${UI_ICONS.monitor}<span>PC</span></button>
        </div>
        <div style="font-size:11px;color:var(--fc-text-2);line-height:1.5;margin-bottom:8px;" data-el="ext-data-stats">
          ${this.formatExternalDataStatsHtml()}
        </div>
        <div class="fc27e-row">
          <button type="button" class="fc27e-btn fc27e-btn-primary fc27e-btn-sm" data-el="btn-sync-r2">${UI_ICONS.refresh}<span>刷新 FUT.GG 市價</span></button>
          <button type="button" class="fc27e-btn fc27e-btn-sm" data-el="btn-sync-sbc-comm">${UI_ICONS.refresh}<span>刷新 SBC 社群評分</span></button>
          <button type="button" class="fc27e-btn fc27e-btn-sm" data-el="btn-clear-meta">${UI_ICONS.trash}<span>清除 Meta 快取</span></button>
        </div>
      </div>
      <div class="fc27e-card">
        <div class="fc27e-card-title">
          <span>顯示與安全設定（原生融合 & 防 Softban）</span>
          ${this.renderSoftbanPillHtml()}
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11px;color:var(--fc-text-2);margin-bottom:8px;padding-bottom:6px;border-bottom:1px solid var(--fc-border);">
          <span style="display:inline-flex;align-items:center;gap:4px;">${UI_ICONS.shield}<span>SBC 提交監測（防 Softban）：過去 1h / 24h 自動計數</span></span>
          <button type="button" class="fc27e-btn fc27e-btn-sm" data-el="btn-reset-softban">${UI_ICONS.refresh}<span>重置計數</span></button>
        </div>
        <div class="fc27e-toggle-row">
          <span>預設 SBC 一鍵求解方案</span>
          <select class="fc27e-select" style="width:190px;" data-s="defaultSbcPlan">
            ${SBC_PLAN_CHOICES.map(
              (opt) =>
                `<option value="${opt.id}" ${defaultPlanId === opt.id ? 'selected' : ''}>${this.escapeHtml(
                  opt.label
                )}</option>`
            ).join('')}
          </select>
        </div>
        <label class="fc27e-toggle-row"><span>左側 EA 原生導覽欄整合（全頁工作台模式）</span><input type="checkbox" data-s="enableNativeNav" ${s.enableNativeNav ? 'checked' : ''} /></label>
        <label class="fc27e-toggle-row"><span>已整合左側導覽欄時，自動隱藏右下浮動按鈕</span><input type="checkbox" data-s="hideFabWhenNativeNav" ${s.hideFabWhenNativeNav ? 'checked' : ''} /></label>
        <label class="fc27e-toggle-row"><span>於 SBC 頂部原生標題欄整合快捷按鈕（一鍵填陣／模板／清空）</span><input type="checkbox" data-s="enableHeaderSbcActions" ${s.enableHeaderSbcActions ? 'checked' : ''} /></label>
        <label class="fc27e-toggle-row"><span>SBC 列表原生篩選／排序／收藏／隱藏工具列</span><input type="checkbox" data-s="enableSbcHubToolbar" ${s.enableSbcHubToolbar ? 'checked' : ''} /></label>
        <label class="fc27e-toggle-row"><span>球員詳情面板數據列（SM/WF、PS+、稅後價、重掛次數、外鏈）</span><input type="checkbox" data-s="enablePlayerDetailBar" ${s.enablePlayerDetailBar ? 'checked' : ''} /></label>
        <label class="fc27e-toggle-row"><span>SBC 優先消耗「轉會名單有同卡」嘅球會球員（不直接動轉會名單）</span><input type="checkbox" data-s="preferTransferList" ${s.preferTransferList ? 'checked' : ''} /></label>
        <label class="fc27e-toggle-row"><span>SBC 提交完成後，自動將剛釋放嘅轉會名單同卡送返球會</span><input type="checkbox" data-s="autoReturnTransferDuplicatesAfterSubmit" ${s.autoReturnTransferDuplicatesAfterSubmit ? 'checked' : ''} /></label>
        <label class="fc27e-toggle-row"><span>優先消耗重複卡與 SBC 倉庫</span><input type="checkbox" data-s="preferStorageAndDuplicates" ${s.preferStorageAndDuplicates ? 'checked' : ''} /></label>
        <label class="fc27e-toggle-row"><span>SBC／搬卡／棄置時即時同步本地快取（免背景重掃球會）</span><input type="checkbox" data-s="autoRefreshPool" ${s.autoRefreshPool ? 'checked' : ''} /></label>
        <label class="fc27e-toggle-row"><span>顯示卡面徽章 / 價格及 SBC 評級標籤</span><input type="checkbox" data-s="showCardBadges" ${s.showCardBadges ? 'checked' : ''} /></label>
        <label class="fc27e-toggle-row"><span>卡面顯示球員可打位置（主位 + 副位）</span><input type="checkbox" data-s="showCardPositions" ${s.showCardPositions ? 'checked' : ''} /></label>
        <label class="fc27e-toggle-row"><span>啟用鍵盤快捷鍵（Alt+S / T / D / P）</span><input type="checkbox" data-s="enableKeyboardShortcuts" ${s.enableKeyboardShortcuts ? 'checked' : ''} /></label>
        <div class="fc27e-toggle-row">
          <span>每分鐘操作上限（防 Softban）</span>
          <input type="number" class="fc27e-input" style="width:90px;" data-s="rateLimitMaxPerMinute" value="${s.rateLimitMaxPerMinute}" min="10" max="60" />
        </div>
        <div class="fc27e-grid-2" style="margin-top:6px;">
          <div>
            <div style="font-size:10px;color:var(--fc-text-2);margin-bottom:2px;">最小延遲 (ms)</div>
            <input type="number" class="fc27e-input" data-s="rateLimitMinDelayMs" value="${s.rateLimitMinDelayMs}" min="100" max="3000" />
          </div>
          <div>
            <div style="font-size:10px;color:var(--fc-text-2);margin-bottom:2px;">最大延遲 (ms)</div>
            <input type="number" class="fc27e-input" data-s="rateLimitMaxDelayMs" value="${s.rateLimitMaxDelayMs}" min="100" max="5000" />
          </div>
        </div>
      </div>
      <div class="fc27e-card">
        <div class="fc27e-card-title">
          <span>版本與自動更新</span>
          <span class="fc27e-version-tag">v${PLUGIN_VERSION}</span>
        </div>
        <div style="font-size:11px;color:var(--fc-text-2);line-height:1.45;margin-bottom:8px;">
          Tampermonkey / Violentmonkey 會自動經 GitHub 檢查新版本；如果想即時手動拉取最新更新，直接按下方按鈕（會彈出擴充套件更新視窗）：
        </div>
        <div class="fc27e-row">
          <a class="fc27e-btn fc27e-btn-primary fc27e-btn-sm" style="text-decoration:none;" href="${USERSCRIPT_DOWNLOAD_URL}" target="_blank" rel="noopener noreferrer" data-el="btn-check-update">${UI_ICONS.refresh}<span>一鍵檢查／更新至最新版</span></a>
          <a class="fc27e-btn fc27e-btn-sm" style="text-decoration:none;" href="${REPO_HOMEPAGE_URL}" target="_blank" rel="noopener noreferrer" data-el="btn-github-repo">GitHub ${UI_ICONS.ext}</a>
        </div>
      </div>
      <div class="fc27e-card">
        <div style="font-size:11px;color:var(--fc-text-2);line-height:1.5;">
          <strong>安全聲明</strong>：本插件只輔助你已登入嘅 Companion / Web App 操作，不含任何自動搶卡（Sniping）或驗證碼繞過功能。所有批量移動會經由速率限制佇列執行。
        </div>
      </div>
    `;

    body.querySelector('[data-el="btn-refresh-pool-pack"]')?.addEventListener('click', () => {
      void this.handleManualRefreshPool();
    });
    body.querySelector('[data-el="btn-dup-storage"]')?.addEventListener('click', () => {
      void this.handleOrganizeUnassigned('duplicates_to_storage');
    });
    body.querySelector('[data-el="btn-smart-org"]')?.addEventListener('click', () => {
      void this.handleOrganizeUnassigned('smart_organize');
    });
    body.querySelector('[data-el="btn-tl-to-club"]')?.addEventListener('click', () => {
      void this.handleMoveIdleTransferToClub();
    });
    body.querySelector('[data-el="btn-abort"]')?.addEventListener('click', () => {
      this.deps.actionQueue.abort();
    });
    body.querySelector('[data-el="btn-reset-softban"]')?.addEventListener('click', () => {
      this.softbanTracker.reset();
      this.showToast('已重置 SBC Softban 計數器', 'info');
      void this.renderDrawer();
    });
    body.querySelectorAll<HTMLButtonElement>('[data-price-platform]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const next = btn.dataset.pricePlatform as 'console' | 'pc' | undefined;
        if (!next || next === this.deps.settings.pricePlatform) return;
        this.deps.settings.pricePlatform = next;
        this.persistSettings();
        this.deps.priceService.setPlatform(next);
        if (!this.deps.bridge.isMock) {
          this.showToast(
            `正在切換並同步 FUT.GG ${next === 'pc' ? 'PC' : 'PS5/Console'} 市價...`,
            'info'
          );
          const res = await this.deps.priceService.syncFromFutggR2(true);
          if (res.error) {
            this.showToast(`FUT.GG 市價同步失敗：${res.error}`, 'warning');
          } else {
            this.deps.priceService.applyPricesToItems(this.lastSolvePool);
            this.showToast(
              `已載入 FUT.GG ${next === 'pc' ? 'PC' : 'PS5'} 市價（${res.loaded.toLocaleString()} 張）`,
              'success'
            );
          }
        } else {
          this.showToast(
            `已切換市價平台為 ${next === 'pc' ? 'PC' : 'Console (PS5/Xbox)'}`,
            'info'
          );
        }
        this.redecorateVisibleCards();
        void this.renderDrawer();
      });
    });
    body.querySelector('[data-el="btn-sync-r2"]')?.addEventListener('click', async () => {
      if (this.deps.bridge.isMock) {
        this.showToast('模擬模式下不會連線外部 FUT.GG 伺服器', 'info');
        return;
      }
      this.showToast('正在同步 FUT.GG R2 全庫實時市價...', 'info');
      const res = await this.deps.priceService.syncFromFutggR2(true);
      if (res.error) {
        this.showToast(`FUT.GG 市價同步失敗：${res.error}`, 'warning');
      } else {
        this.deps.priceService.applyPricesToItems(this.lastSolvePool);
        this.redecorateVisibleCards();
        this.showToast(
          `已更新 FUT.GG ${res.platform === 'pc' ? 'PC' : 'PS5'} 實時市價（${res.loaded.toLocaleString()} 張）`,
          'success'
        );
      }
      void this.renderDrawer();
    });
    body.querySelector('[data-el="btn-sync-sbc-comm"]')?.addEventListener('click', async () => {
      if (!this.deps.sbcCommunityService) return;
      if (this.deps.bridge.isMock) {
        this.showToast('模擬模式下已預載示範 SBC 社群評分', 'info');
        return;
      }
      this.showToast('正在同步 EasySBC 活躍 SBC 社群評分...', 'info');
      const res = await this.deps.sbcCommunityService.syncFromEasySBC(true);
      if (res.error) {
        this.showToast(`EasySBC SBC 社群評分同步失敗：${res.error}`, 'warning');
      } else {
        this.redecorateVisibleCards();
        this.showToast(`已同步 ${res.loaded} 個活躍 SBC 社群評分`, 'success');
      }
      void this.renderDrawer();
    });
    body.querySelector('[data-el="btn-clear-meta"]')?.addEventListener('click', async () => {
      if (!this.deps.metaRatingService) return;
      await this.deps.metaRatingService.clearCache();
      this.redecorateVisibleCards();
      this.showToast('已清除 EasySBC 本地評分快取', 'info');
      void this.renderDrawer();
    });
    body.querySelectorAll('[data-s]').forEach((input) => {
      input.addEventListener('change', () => {
        const key = (input as HTMLElement).dataset.s as keyof PluginSettings;
        if (key === 'defaultSbcPlan') {
          const val = (input as HTMLSelectElement).value as SBCPlanId;
          if (val) {
            this.deps.settings.defaultSbcPlan = val;
            const label = SBC_PLAN_CHOICES.find((c) => c.id === val)?.label ?? val;
            this.showToast(`預設 SBC 求解方案已設為「${label}」`, 'info');
          }
        } else if (key === 'skipPackAnimationKeepMinOvr') {
          const val = Math.max(0, Math.min(99, Math.round(Number((input as HTMLInputElement).value) || 0)));
          this.deps.settings.skipPackAnimationKeepMinOvr = val;
          (input as HTMLInputElement).value = String(val);
        } else if (
          key === 'rateLimitMaxPerMinute' ||
          key === 'rateLimitMinDelayMs' ||
          key === 'rateLimitMaxDelayMs'
        ) {
          this.deps.settings[key] = Math.max(0, Number((input as HTMLInputElement).value) || 0);
        } else {
          const checked = (input as HTMLInputElement).checked;
          (this.deps.settings as unknown as Record<string, unknown>)[key] = checked;
          if (key === 'enableNativeNav' || key === 'hideFabWhenNativeNav') {
            this.syncNativeNav();
          }
          if (key === 'enableHeaderSbcActions') {
            void this.syncNativeHeaderSbcActions();
          }
          if (key === 'enableSbcHubToolbar') {
            if (!checked) {
              document.querySelectorAll('.fc27e-sbc-hub-toolbar').forEach((el) => el.remove());
            }
            this.applySBCHubFilters();
          }
          if (
            key === 'showCardBadges' ||
            key === 'showCardPositions' ||
            key === 'autoFetchMetaRatings' ||
            key === 'enablePlayerDetailBar'
          ) {
            this.redecorateVisibleCards();
          }
          if (key === 'autoFetchPrices' && checked && !this.deps.bridge.isMock) {
            void this.deps.priceService.syncFromFutggR2(false);
          }
          if (key === 'autoFetchSbcCommunity' && checked && !this.deps.bridge.isMock) {
            void this.deps.sbcCommunityService?.syncFromEasySBC(false);
          }
        }
        this.persistSettings();
      });
    });
  }
}
