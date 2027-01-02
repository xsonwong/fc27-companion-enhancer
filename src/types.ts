export const PLUGIN_VERSION = '2.2.4';
export type ConnectionStatus = 'live' | 'sandbox' | 'disconnected';
export const REPO_HOMEPAGE_URL = 'https://github.com/xsonwong/fc27-companion-enhancer';
export const USERSCRIPT_DOWNLOAD_URL =
  'https://raw.githubusercontent.com/xsonwong/fc27-companion-enhancer/main/dist/fc27-companion-enhancer.user.js';
export const USERSCRIPT_META_URL =
  'https://raw.githubusercontent.com/xsonwong/fc27-companion-enhancer/main/dist/fc27-companion-enhancer.meta.js';

export type PlayerSourceScope = 'club' | 'storage' | 'unassigned' | 'transfer';

export type CardSourceTag =
  | 'UT'
  | 'TRD'
  | 'SBC'
  | 'OBJ'
  | 'SP'
  | 'EVO'
  | 'DUP'
  | 'STO'
  | 'TL'
  | 'HOLO';

export type MetaTier = 'S' | 'A' | 'B' | 'C' | 'D' | 'E';

export type HolographicTier = 'none' | 'regular' | 'pristine';

export type CardQuality = 'bronze' | 'silver' | 'gold' | 'special';

export interface PlayerStats {
  pace: number;
  shooting: number;
  passing: number;
  dribbling: number;
  defending: number;
  physicality: number;
  skillMoves: number;
  weakFoot: number;
  playStylesPlusCount: number;
  playStylesCount?: number;
}

export interface NormalizedPlayerItem {
  id: number;
  definitionId: number;
  baseId: number;
  name: string;
  rating: number;
  /** EA ItemRatingTier: 1 = Bronze (<=64), 2 = Silver (65-74), 3 = Gold (>=75, incl. specials) */
  ratingTier?: number;
  quality: CardQuality;
  rarityId: number;
  /** Localized EA rarity name when available (e.g. 'Rare', 'Team of the Week', 'Icon') */
  rarityName?: string;
  groups: number[];
  isSpecial: boolean;
  holographic: HolographicTier;
  preferredPosition: string;
  possiblePositions: string[];
  teamId: number;
  normalizedClubId: number;
  leagueId: number;
  nationId: number;
  isIcon: boolean;
  isHero: boolean;
  isTradeable: boolean;
  isFirstOwner?: boolean;
  isDuplicate: boolean;
  isStorage: boolean;
  isUnassigned: boolean;
  /** True when the player is currently sitting idle (unlisted / expired unsold) in Transfer List */
  isTransferList?: boolean;
  /** True after a Transfer List player was moved to Club during SBC fill (for UI badges & scope counts) */
  freedFromTransferList?: boolean;
  /** True on a Club player when an idle copy of the same definitionId is waiting on Transfer List */
  hasTransferListDuplicate?: boolean;
  /** Number of idle copies of this player currently sitting in Transfer List */
  transferListDupCount?: number;
  /** Number of times this item has been relisted on the Transfer List (when reported by EA) */
  relistCount?: number;
  /** Last purchase price in coins (from EA `lastSalePrice`) */
  boughtFor?: number;
  /** Number of owners (1 = First Owner) */
  owners?: number;
  /** PlayStyle+ display labels if reported by EA */
  playStylePlusNames?: string[];
  /** True when this Club card is assigned to any user Squad (Starters / Bench / Reserves) */
  inSquad?: boolean;
  isAcademy?: boolean;
  concept?: boolean;
  loans: number;
  isTimeLimited: boolean;
  sourceTag: CardSourceTag;
  marketPrice: number | null;
  isExtinct?: boolean;
  eaStreamlinedScore?: number;
  stats: PlayerStats;
  rawRef?: unknown;
}

export type RequirementScope = 'GREATER' | 'LOWER' | 'EXACT';

export type SBCConstraintKey =
  | 'TEAM_RATING'
  | 'TEAM_STAR_RATING'
  | 'CHEMISTRY_POINTS'
  | 'ALL_PLAYERS_CHEMISTRY_POINTS'
  | 'PLAYER_COUNT'
  | 'PLAYER_MIN_OVR'
  | 'PLAYER_MAX_OVR'
  | 'PLAYER_EXACT_OVR'
  | 'PLAYER_QUALITY'
  | 'PLAYER_LEVEL'
  | 'PLAYER_RARITY'
  | 'PLAYER_RARITY_GROUP'
  | 'SAME_CLUB_COUNT'
  | 'SAME_LEAGUE_COUNT'
  | 'SAME_NATION_COUNT'
  | 'CLUB_COUNT'
  | 'LEAGUE_COUNT'
  | 'NATION_COUNT'
  | 'CLUB_ID'
  | 'LEAGUE_ID'
  | 'NATION_ID'
  | 'FIRST_OWNER_PLAYERS_COUNT'
  | 'PLAYER_TRADABILITY'
  | 'LEGEND_COUNT'
  | 'PLAYERS_IN_SQUAD';

export interface SBCRequirementTerm {
  requirementKey: SBCConstraintKey | string;
  eligibilityValues: (number | string)[];
}

export interface SBCRequirement {
  requirementKey: SBCConstraintKey | string;
  scope: RequirementScope;
  count: number;
  eligibilityValues: (number | string)[];
  /** Populated for EA combined requirements (e.g. League + Min OVR on the same players) */
  terms?: SBCRequirementTerm[];
  label?: string;
}

export interface TraditionalSBCChallenge {
  kind: 'traditional';
  id: string;
  name: string;
  setId?: string;
  setImageId?: string;
  setName?: string;
  description?: string;
  awards?: SBCRewardMeta[];
  repeatable?: boolean;
  timesCompleted?: number;
  challengesCount?: number;
  endTime?: number;
  formationName: string;
  /** 11 position codes, e.g. ['GK','LB','CB','CB','RB','CDM','CM','CM','LW','ST','RW']. 'BRICK' for fixed EA bricks. */
  formation: string[];
  brickIndices: number[];
  existingPlayers: (NormalizedPlayerItem | null)[];
  constraints: SBCRequirement[];
  eligibilityOperation?: 'AND' | 'OR';
  rawChallenge?: unknown;
}

export interface StreamlinedSBCChallenge {
  kind: 'streamlined';
  id: string;
  name: string;
  setId?: string;
  setImageId?: string;
  setName?: string;
  description?: string;
  awards?: SBCRewardMeta[];
  repeatable?: boolean;
  timesCompleted?: number;
  challengesCount?: number;
  endTime?: number;
  targetScore: number;
  currentScore: number;
  minRating?: number;
  maxRating?: number;
  allowedQualities?: CardQuality[];
  leagueIds?: number[];
  nationIds?: number[];
  maxSubmitBatch: number;
  rawChallenge?: unknown;
}

export type SBCChallenge = TraditionalSBCChallenge | StreamlinedSBCChallenge;

export type SBCRewardKind = 'player' | 'pick' | 'pack' | 'coins' | 'unknown';

export interface SBCRewardMeta {
  kind: SBCRewardKind;
  label: string;
  isTradeable: boolean;
  isGroupReward?: boolean;
  rewardPlayer?: NormalizedPlayerItem;
  minRating?: number;
  playerCount?: number;
  pickChoices?: number;
  estimatedValue?: number;
}

export interface SBCCommunityRating {
  setId: string;
  name: string;
  slug?: string;
  imageId?: string;
  rewardDefIds: number[];
  upVotes: number;
  downVotes: number;
  totalVotes: number;
  /** 0-100 rounded integer approval percentage */
  upvotePct: number;
  psPrice: number | null;
  pcPrice: number | null;
  rewardMetaScore?: number;
  easySbcUrl: string;
  source: 'easysbc';
  updatedAt: number;
}

export interface SBCSetSummary {
  id: string;
  name: string;
  imageId?: string;
  description?: string;
  challengesCount: number;
  challengesCompletedCount: number;
  repeatable: boolean;
  timesCompleted: number;
  endTime?: number;
  isCompleted?: boolean;
  requiresTotw?: boolean;
  awards: SBCRewardMeta[];
  estimatedTotalCost?: number;
}

export type SBCValueVerdict = 'must_do' | 'worth_it' | 'gamble' | 'situational' | 'skip';

export interface SBCValueAssessment {
  verdict: SBCValueVerdict;
  badgeText: string;
  verdictLabel: string;
  score: number; // 0-100
  estimatedMarketCost: number | null;
  personalCashCost: number | null;
  untradeableCoveragePct: number | null;
  storageOrDupUsed: number;
  estimatedRewardValue: number | null;
  rewardSummary: string;
  rewardMetaTier?: MetaTier;
  roiRatio: number | null;
  requiresTotw: boolean;
  isLottery: boolean;
  communityRating?: SBCCommunityRating | null;
  flags: string[];
  reasons: string[];
  futGgUrl: string;
  futbinUrl: string;
  easySbcUrl?: string;
}

export type TemplateRarityFilter = 'any' | 'common' | 'rare' | 'totw' | 'special';

export interface SBCTemplateSegment {
  count: number;
  minRating?: number;
  maxRating?: number;
  rarityFilter?: TemplateRarityFilter;
  allowedQualities?: CardQuality[];
  untradeableOnly?: boolean;
  includeScopes?: PlayerSourceScope[];
  leagueIds?: number[];
  nationIds?: number[];
  sortOrder?: 'rating_asc' | 'rating_desc' | 'price_asc' | 'score_efficiency';
}

export interface SBCTemplate {
  id: string;
  name: string;
  description: string;
  targetMode: 'traditional' | 'streamlined';
  isPreset?: boolean;
  includeScopes: PlayerSourceScope[];
  minRating?: number;
  maxRating?: number;
  untradeableOnly?: boolean;
  duplicatesFirst?: boolean;
  ignorePosition?: boolean;
  sortOrder: 'rating_asc' | 'rating_desc' | 'price_asc' | 'score_efficiency';
  allowedQualities?: CardQuality[];
  rarityFilter?: TemplateRarityFilter;
  leagueIds?: number[];
  nationIds?: number[];
  maxCards?: number;
  /** PaleTools-style multi-segment recipe (e.g. 2x85 + 7x84 + 2x82) */
  segments?: SBCTemplateSegment[];
  /** Human-readable shorthand recipe string (e.g. "2x85 + 7x84 + 2x82") */
  recipeText?: string;
  /** For streamlined templates: stop automatically once remaining score target is hit */
  stopAtTargetScore?: boolean;
}

export interface SquadDecimalRating {
  integerRating: number;
  decimalRating: number;
  nextRating: number;
  pointsToNext: number;
  filledCount: number;
}

export interface SoftbanStatus {
  lastHourCount: number;
  last24hCount: number;
  hourlyLimit: number;
  dailyLimit: number;
  level: 'safe' | 'caution' | 'danger';
  nextResetInMin: number;
}

export type SBCHubSortMode = 'default' | 'community_desc' | 'score_desc' | 'cost_asc' | 'name_asc';

export interface SBCHubFilterState {
  searchQuery: string;
  onlyFavorites: boolean;
  onlyRepeatable: boolean;
  onlyHighCommunity: boolean;
  onlyWorthDoing: boolean;
  showHidden: boolean;
  sortBy: SBCHubSortMode;
}

export interface ProtectionSettings {
  protectActiveSquad: boolean;
  protectHolographic: boolean;
  protectEvo: boolean;
  protectRewardCards: boolean;
  allowDuplicateSpecial: boolean;
  untradeableOnly: boolean;
  maxCardPrice: number;
}

export interface PluginSettings {
  protection: ProtectionSettings;
  showCardBadges: boolean;
  showCardPositions: boolean;
  enableNativeNav: boolean;
  /** Automatically hide the floating bottom-right button when integrated into EA's native left navigation bar */
  hideFabWhenNativeNav: boolean;
  /** Mount compact native-styled SBC actions directly into EA's top navigation header bar on SBC screens */
  enableHeaderSbcActions: boolean;
  enableSbcHubToolbar: boolean;
  enablePlayerDetailBar: boolean;
  enableKeyboardShortcuts: boolean;
  autoFetchPrices: boolean;
  autoFetchMetaRatings: boolean;
  autoFetchSbcCommunity: boolean;
  pricePlatform: 'console' | 'pc';
  autoRefreshPool: boolean;
  /** Default SBC plan auto-applied on 1-click solve (defaults to lowest Streamlined SBC score cost) */
  defaultSbcPlan: SBCPlanId;
  preferStorageAndDuplicates: boolean;
  preferTransferList: boolean;
  /** Automatically send newly-unblocked Transfer List duplicates back to Club right after an SBC is submitted */
  autoReturnTransferDuplicatesAfterSubmit: boolean;
  skipPackAnimation: boolean;
  /** Keep walkout animation when highest pull OVR >= threshold (0 = skip all pack animations) */
  skipPackAnimationKeepMinOvr: number;
  solverMaxIterations: number;
  solverRestarts: number;
  rateLimitMinDelayMs: number;
  rateLimitMaxDelayMs: number;
  rateLimitMaxPerMinute: number;
}

export const DEFAULT_SETTINGS: PluginSettings = {
  protection: {
    protectActiveSquad: true,
    protectHolographic: true,
    protectEvo: true,
    protectRewardCards: true,
    allowDuplicateSpecial: true,
    untradeableOnly: false,
    maxCardPrice: 50000,
  },
  showCardBadges: true,
  showCardPositions: true,
  enableNativeNav: true,
  hideFabWhenNativeNav: true,
  enableHeaderSbcActions: true,
  enableSbcHubToolbar: true,
  enablePlayerDetailBar: true,
  enableKeyboardShortcuts: true,
  autoFetchPrices: true,
  autoFetchMetaRatings: true,
  autoFetchSbcCommunity: true,
  pricePlatform: 'console',
  autoRefreshPool: true,
  defaultSbcPlan: 'min_streamlined_cost',
  preferStorageAndDuplicates: true,
  preferTransferList: true,
  autoReturnTransferDuplicatesAfterSubmit: true,
  skipPackAnimation: true,
  skipPackAnimationKeepMinOvr: 0,
  solverMaxIterations: 5000,
  solverRestarts: 4,
  rateLimitMinDelayMs: 380,
  rateLimitMaxDelayMs: 760,
  rateLimitMaxPerMinute: 45,
};

export interface ChemistryResult {
  totalChem: number;
  playerChems: number[];
}

export interface ConstraintDetail {
  requirement: SBCRequirement;
  passed: boolean;
  actual: number | string;
  target: string;
  message: string;
}

export interface ConstraintEvaluation {
  valid: boolean;
  passedCount: number;
  totalCount: number;
  feasibilityScore: number;
  squadRating: number;
  decimalRating?: number;
  pointsToNextRating?: number;
  totalChem: number;
  playerChems: number[];
  details: ConstraintDetail[];
}

export interface TraditionalSolveResult {
  success: boolean;
  squad: (NormalizedPlayerItem | null)[];
  evaluation: ConstraintEvaluation;
  totalEffectiveCost: number;
  totalCoinValue: number;
  totalStreamlinedScore?: number;
  usedScopesSummary: Record<PlayerSourceScope | 'duplicate', number>;
  warnings: string[];
  elapsedMs: number;
}

export interface StreamlinedSolveResult {
  success: boolean;
  partial: boolean;
  selectedItems: NormalizedPlayerItem[];
  addedScore: number;
  newTotalScore: number;
  targetScore: number;
  totalCoinValue: number;
  totalEffectiveCost: number;
  overshoot: number;
  warnings: string[];
  elapsedMs: number;
}

export type SBCPlanId =
  | 'balanced'
  | 'transfer_first'
  | 'storage_only'
  | 'no_storage'
  | 'untradeable_only'
  | 'tradeable_only'
  | 'min_streamlined_cost';

export interface TraditionalSBCPlan {
  id: SBCPlanId;
  name: string;
  badge: string;
  description: string;
  result: TraditionalSolveResult;
  totalStreamlinedScore: number;
}

export interface StreamlinedSBCPlan {
  id: SBCPlanId;
  name: string;
  badge: string;
  description: string;
  result: StreamlinedSolveResult;
}

export interface SlotReplacementCandidate {
  player: NormalizedPlayerItem;
  evaluation: ConstraintEvaluation;
  squadRating: number;
  totalChem: number;
  effectiveCost: number;
  coinValue: number;
  streamlinedScore: number;
  inPosition: boolean;
}

export interface StreamlinedReplacementCandidate {
  player: NormalizedPlayerItem;
  addedScore: number;
  newTotalScore: number;
  overshoot: number;
  coinValue: number;
  effectiveCost: number;
  meetsTarget: boolean;
}

export interface UnassignedActionItem {
  item: NormalizedPlayerItem;
  action: 'storage' | 'club' | 'transfer' | 'skip';
  reason: string;
}

export interface UnassignedPlan {
  items: UnassignedActionItem[];
  toStorageCount: number;
  toClubCount: number;
  toTransferCount: number;
  skippedCount: number;
  storageSlotsRemaining: number;
}

export interface QueueProgress {
  done: number;
  total: number;
  currentLabel: string;
  rateLimitedWaitMs?: number;
  aborted?: boolean;
}

export interface InventoryProgress {
  phase: 'storage' | 'unassigned' | 'transfer' | 'club' | 'done' | 'stopped';
  page?: number;
  fetchedCount: number;
  fromCache?: boolean;
  message: string;
}

export interface SolverProgress {
  phase: 'filtering' | 'searching' | 'polishing' | 'saving' | 'done';
  restart?: number;
  totalRestarts?: number;
  percent: number;
  bestRating?: number;
  bestChem?: number;
  bestValid?: boolean;
  elapsedMs: number;
  message: string;
}

export type InventoryCacheScope = 'club' | 'storage' | 'unassigned' | 'transfer';

export type PoolMutationReason =
  | 'sbc_submit'
  | 'pack_open'
  | 'item_move'
  | 'item_discard';

export interface PoolMutationEvent {
  reason: PoolMutationReason;
  /** Optional SBC challenge ID for SoftbanTracker deduplication */
  challengeId?: string;
  removedIds?: number[];
  /** True when cards are permanently destroyed (SBC submit / quick sell); false for reversible actions like transfer listing */
  permanent?: boolean;
  /** Exact moved player items when intercepted from EA Item.move(items, pile) */
  movedItems?: NormalizedPlayerItem[];
  /** Destination pile when intercepted from EA Item.move(items, pile) */
  moveDestination?: 'club' | 'storage' | 'transfer';
  label: string;
}

export interface CachedScopeCounts {
  club: number | null;
  storage: number | null;
  storageMax: number;
  unassigned: number | null;
  unassignedDuplicates: number | null;
  transferIdle: number | null;
  clubAgeMs: number | null;
}

export interface CompanionBridge {
  readonly isMock: boolean;
  getClubPlayers(
    forceRefresh?: boolean,
    onProgress?: (progress: InventoryProgress) => void
  ): Promise<NormalizedPlayerItem[]>;
  getStoragePlayers(
    forceRefresh?: boolean,
    onProgress?: (progress: InventoryProgress) => void
  ): Promise<NormalizedPlayerItem[]>;
  getUnassignedPlayers(
    onProgress?: (progress: InventoryProgress) => void,
    forceRefresh?: boolean
  ): Promise<NormalizedPlayerItem[]>;
  getTransferPlayers(
    forceRefresh?: boolean,
    onProgress?: (progress: InventoryProgress) => void
  ): Promise<NormalizedPlayerItem[]>;
  getAllInventory(
    onProgress?: (progress: InventoryProgress) => void,
    forceRefresh?: boolean
  ): Promise<NormalizedPlayerItem[]>;
  invalidateCache?(scopes?: InventoryCacheScope[]): void;
  removeItemsFromCache?(ids: number[], permanent?: boolean): void;
  applyLocalMoveToCache?(
    items: NormalizedPlayerItem[],
    destination: 'club' | 'storage' | 'transfer'
  ): void;
  hasWarmInventoryCache?(): boolean;
  hasAllInventoryScopesWarm?(): boolean;
  getCachedInventorySnapshot?(): NormalizedPlayerItem[] | null;
  getCachedScopeCounts?(): CachedScopeCounts;
  getActiveSquadPlayerIds(): Promise<Set<number>>;
  getCurrentChallenge(): Promise<SBCChallenge | null>;
  listChallenges?(): Promise<SBCChallenge[]>;
  selectChallenge?(id: string): Promise<SBCChallenge | null>;
  getStorageCapacity(): Promise<{ used: number; max: number }>;
  saveTraditionalSquad(
    challenge: TraditionalSBCChallenge,
    squad: (NormalizedPlayerItem | null)[]
  ): Promise<{ success: boolean; message: string }>;
  selectStreamlinedItems?(
    challenge: StreamlinedSBCChallenge,
    items: NormalizedPlayerItem[]
  ): Promise<{ success: boolean; selectedCount: number; message: string }>;
  submitStreamlinedItems(
    challenge: StreamlinedSBCChallenge,
    items: NormalizedPlayerItem[]
  ): Promise<{ success: boolean; newScore: number; message: string }>;
  moveItem(
    item: NormalizedPlayerItem,
    destination: 'club' | 'storage' | 'transfer'
  ): Promise<{ success: boolean; message: string }>;
  moveItemsBatch?(
    items: NormalizedPlayerItem[],
    destination: 'club' | 'storage' | 'transfer'
  ): Promise<{ success: boolean; movedIds: number[]; message: string }>;
  moveUnassignedNonPlayersToClub?(): Promise<{
    success: boolean;
    movedCount: number;
    movedIds: number[];
    message: string;
  }>;
  syncMainView?(options?: {
    movedDestinations?: Array<'club' | 'storage' | 'transfer'>;
    movedIds?: number[];
    sbcRefresh?: boolean;
    skipUnassignedFallback?: boolean;
  }): Promise<void>;
  notify(message: string, type?: 'info' | 'success' | 'warning' | 'error'): void;
}
