import { calcStreamlinedItemScore } from '../core/eaMath';
import type {
  CardQuality,
  CardSourceTag,
  CompanionBridge,
  HolographicTier,
  NormalizedPlayerItem,
  SBCChallenge,
  StreamlinedSBCChallenge,
  TraditionalSBCChallenge,
} from '../types';
import { mergeInventoryWithTransferList } from './eaBridge';

function makePlayer(p: {
  id: number;
  defId: number;
  name: string;
  rating: number;
  pos: string;
  altPos?: string[];
  teamId: number;
  normClubId?: number;
  leagueId: number;
  nationId: number;
  quality?: CardQuality;
  rarityId?: number;
  rarityName?: string;
  isIcon?: boolean;
  isHero?: boolean;
  isTradeable?: boolean;
  isDuplicate?: boolean;
  isStorage?: boolean;
  isUnassigned?: boolean;
  isTransferList?: boolean;
  holographic?: HolographicTier;
  sourceTag?: CardSourceTag;
  price?: number;
  pac?: number;
  sho?: number;
  pas?: number;
  dri?: number;
  def?: number;
  phy?: number;
  sm?: number;
  wf?: number;
  psPlus?: number;
}): NormalizedPlayerItem {
  const quality: CardQuality =
    p.quality ?? (p.rating >= 75 ? 'gold' : p.rating >= 65 ? 'silver' : 'bronze');
  const isSpecial = quality === 'special';
  const holographic: HolographicTier = p.holographic ?? 'none';
  const isTransferList = p.isTransferList ?? false;
  const isTradeable = isTransferList ? true : p.isTradeable ?? false;
  const isDuplicate = p.isDuplicate ?? false;
  const isStorage = p.isStorage ?? false;
  const isUnassigned = p.isUnassigned ?? false;
  const sourceTag: CardSourceTag =
    p.sourceTag ??
    (isStorage
      ? 'STO'
      : isTransferList
      ? 'TL'
      : isDuplicate
      ? 'DUP'
      : holographic !== 'none'
      ? 'HOLO'
      : isTradeable
      ? 'TRD'
      : 'UT');
  const rarityId =
    p.rarityId !== undefined
      ? p.rarityId
      : p.isIcon
      ? 12
      : p.isHero
      ? 72
      : isSpecial
      ? 3
      : p.rating >= 80
      ? 1
      : 0;

  return {
    id: p.id,
    definitionId: p.defId,
    baseId: p.defId,
    name: p.name,
    rating: p.rating,
    quality,
    rarityId,
    rarityName: p.rarityName,
    groups: isSpecial ? [1] : [0],
    isSpecial,
    holographic,
    preferredPosition: p.pos,
    possiblePositions: [p.pos, ...(p.altPos ?? [])],
    teamId: p.teamId,
    normalizedClubId: p.normClubId ?? p.teamId,
    leagueId: p.leagueId,
    nationId: p.nationId,
    isIcon: Boolean(p.isIcon),
    isHero: Boolean(p.isHero),
    isTradeable,
    isDuplicate,
    isStorage,
    isUnassigned,
    isTransferList: isTransferList || undefined,
    loans: -1,
    isTimeLimited: false,
    sourceTag,
    marketPrice: p.price ?? null,
    stats: {
      pace: p.pac ?? Math.max(45, p.rating - 4),
      shooting: p.sho ?? Math.max(40, p.rating - 8),
      passing: p.pas ?? Math.max(50, p.rating - 5),
      dribbling: p.dri ?? Math.max(50, p.rating - 4),
      defending: p.def ?? Math.max(35, p.rating - 14),
      physicality: p.phy ?? Math.max(50, p.rating - 6),
      skillMoves: p.sm ?? 3,
      weakFoot: p.wf ?? 3,
      playStylesPlusCount: p.psPlus ?? (isSpecial ? 2 : p.rating >= 88 ? 1 : 0),
    },
  };
}

/**
 * Rich, realistic FC 27 Companion dataset used for sandbox testing & jsdom integration tests.
 * Leagues: 13=Premier League, 53=LaLiga, 2222=Liga F, 31=Serie A, 19=Bundesliga, 16=Ligue 1, 2118=ICON
 * Nations: 14=England, 45=Spain, 18=France, 54=Brazil, 27=Italy, 21=Germany, 52=Argentina, 34=Netherlands
 */
export class MockEABridge implements CompanionBridge {
  public readonly isMock = true;
  private clubPlayers: NormalizedPlayerItem[] = [];
  private storagePlayers: NormalizedPlayerItem[] = [];
  private unassignedPlayers: NormalizedPlayerItem[] = [];
  private transferPlayers: NormalizedPlayerItem[] = [];
  private activeSquadIds = new Set<number>();
  private challenges: SBCChallenge[] = [];
  private currentChallengeId = 'trad-84-hybrid';
  private maxStorage = 100;
  public lastNotification = '';

  constructor() {
    this.resetData();
  }

  public resetData(): void {
    // Active squad starters (protected)
    const active = [
      makePlayer({ id: 1001, defId: 5001, name: 'K. Mbappé', rating: 91, pos: 'ST', altPos: ['LW'], teamId: 243, leagueId: 53, nationId: 18, price: 1450000, pac: 97, sho: 90, pas: 80, dri: 92, def: 36, phy: 78, sm: 5, wf: 4, psPlus: 2 }),
      makePlayer({ id: 1002, defId: 5002, name: 'A. Putellas', rating: 90, pos: 'CM', altPos: ['CAM'], teamId: 116325, normClubId: 241, leagueId: 2222, nationId: 45, quality: 'special', holographic: 'pristine', price: 980000, pac: 84, sho: 90, pas: 92, dri: 92, def: 72, phy: 78, sm: 5, wf: 5, psPlus: 3 }),
      makePlayer({ id: 1003, defId: 5003, name: 'R. Gullit', rating: 90, pos: 'CAM', altPos: ['CM', 'ST'], teamId: 0, leagueId: 2118, nationId: 34, quality: 'special', isIcon: true, price: 3200000, pac: 86, sho: 88, pas: 89, dri: 88, def: 82, phy: 89, sm: 4, wf: 5, psPlus: 2 }),
      makePlayer({ id: 1004, defId: 5004, name: 'L. Yamal', rating: 88, pos: 'RW', altPos: ['RM'], teamId: 241, leagueId: 53, nationId: 45, quality: 'special', holographic: 'regular', sourceTag: 'EVO', price: 420000, pac: 91, sho: 85, pas: 87, dri: 93, def: 42, phy: 66, sm: 5, wf: 4, psPlus: 2 }),
    ];
    this.activeSquadIds = new Set(active.map((p) => p.id));

    // Club fodder & reward cards across leagues/nations/positions
    const club = [
      ...active,
      makePlayer({ id: 1010, defId: 5010, name: 'J. Maddison', rating: 86, pos: 'CAM', altPos: ['CM'], teamId: 18, leagueId: 13, nationId: 14, sourceTag: 'SBC', price: 18500, pac: 79, sho: 84, pas: 88, dri: 88, def: 58, phy: 65, sm: 4, wf: 4 }),
      makePlayer({ id: 1011, defId: 5011, name: 'A. Mac Allister', rating: 86, pos: 'CM', altPos: ['CDM'], teamId: 9, leagueId: 13, nationId: 52, sourceTag: 'OBJ', price: 16200, pac: 72, sho: 82, pas: 86, dri: 85, def: 77, phy: 76, sm: 3, wf: 4 }),
      makePlayer({ id: 1012, defId: 5012, name: 'M. Terrier', rating: 85, pos: 'LW', altPos: ['LM'], teamId: 32, leagueId: 19, nationId: 18, sourceTag: 'SP', price: 11000, pac: 83, sho: 84, pas: 80, dri: 85, def: 48, phy: 74 }),
      // Premier League fodder
      makePlayer({ id: 1101, defId: 6101, name: 'G. Vicario', rating: 84, pos: 'GK', teamId: 18, leagueId: 13, nationId: 27, price: 1700 }),
      makePlayer({ id: 1102, defId: 6102, name: 'N. Pope', rating: 83, pos: 'GK', teamId: 13, leagueId: 13, nationId: 14, price: 950 }),
      makePlayer({ id: 1103, defId: 6103, name: 'A. Robertson', rating: 85, pos: 'LB', altPos: ['LWB'], teamId: 9, leagueId: 13, nationId: 42, price: 4300 }),
      makePlayer({ id: 1104, defId: 6104, name: 'L. Shaw', rating: 82, pos: 'LB', altPos: ['CB'], teamId: 11, leagueId: 13, nationId: 14, price: 750 }),
      makePlayer({ id: 1105, defId: 6105, name: 'J. Stones', rating: 85, pos: 'CB', altPos: ['CDM'], teamId: 10, leagueId: 13, nationId: 14, price: 4200 }),
      makePlayer({ id: 1106, defId: 6106, name: 'L. Martínez', rating: 84, pos: 'CB', altPos: ['LB'], teamId: 11, leagueId: 13, nationId: 52, price: 1650 }),
      makePlayer({ id: 1107, defId: 6107, name: 'K. Trippier', rating: 83, pos: 'RB', altPos: ['RM'], teamId: 13, leagueId: 13, nationId: 14, price: 900 }),
      makePlayer({ id: 1108, defId: 6108, name: 'B. White', rating: 84, pos: 'RB', altPos: ['CB'], teamId: 1, leagueId: 13, nationId: 14, price: 1600 }),
      makePlayer({ id: 1109, defId: 6109, name: 'J. Palhinha', rating: 85, pos: 'CDM', altPos: ['CM'], teamId: 144, leagueId: 13, nationId: 38, price: 4400 }),
      makePlayer({ id: 1110, defId: 6110, name: 'D. Rice', rating: 87, pos: 'CDM', altPos: ['CM'], teamId: 1, leagueId: 13, nationId: 14, price: 11800, isTradeable: true }),
      makePlayer({ id: 1111, defId: 6111, name: 'B. Guimarães', rating: 85, pos: 'CM', altPos: ['CDM'], teamId: 13, leagueId: 13, nationId: 54, price: 4500 }),
      makePlayer({ id: 1112, defId: 6112, name: 'M. Kovačić', rating: 83, pos: 'CM', altPos: ['CDM'], teamId: 10, leagueId: 13, nationId: 10, price: 950 }),
      makePlayer({ id: 1113, defId: 6113, name: 'J. Grealish', rating: 84, pos: 'LW', altPos: ['LM'], teamId: 10, leagueId: 13, nationId: 14, price: 1650 }),
      makePlayer({ id: 1114, defId: 6114, name: 'J. Bowen', rating: 83, pos: 'RW', altPos: ['RM', 'ST'], teamId: 19, leagueId: 13, nationId: 14, price: 950 }),
      makePlayer({ id: 1115, defId: 6115, name: 'O. Watkins', rating: 85, pos: 'ST', teamId: 2, leagueId: 13, nationId: 14, price: 4300 }),
      makePlayer({ id: 1116, defId: 6116, name: 'B. Silva', rating: 88, pos: 'CM', altPos: ['RW', 'CAM'], teamId: 10, leagueId: 13, nationId: 38, price: 16800 }),
      makePlayer({ id: 1117, defId: 6117, name: 'Alisson', rating: 89, pos: 'GK', teamId: 9, leagueId: 13, nationId: 54, price: 24500 }),
      makePlayer({ id: 1118, defId: 6118, name: 'M. Ødegaard', rating: 89, pos: 'CAM', altPos: ['CM'], teamId: 1, leagueId: 13, nationId: 36, price: 24200 }),
      makePlayer({ id: 1119, defId: 6119, name: 'Saka', rating: 87, pos: 'RW', altPos: ['RM'], teamId: 1, leagueId: 13, nationId: 14, price: 12500 }),
      // LaLiga & Liga F (testing Men's/Women's normalized clubId)
      makePlayer({ id: 1201, defId: 6201, name: 'U. Simón', rating: 83, pos: 'GK', teamId: 448, leagueId: 53, nationId: 45, price: 950 }),
      makePlayer({ id: 1202, defId: 6202, name: 'I. Martínez', rating: 83, pos: 'CB', teamId: 241, leagueId: 53, nationId: 45, price: 950 }),
      makePlayer({ id: 1203, defId: 6203, name: 'A. Christensen', rating: 83, pos: 'CB', altPos: ['CDM'], teamId: 241, leagueId: 53, nationId: 13, price: 900 }),
      makePlayer({ id: 1204, defId: 6204, name: 'M. León', rating: 88, pos: 'CB', teamId: 116325, normClubId: 241, leagueId: 2222, nationId: 45, price: 16500 }),
      makePlayer({ id: 1205, defId: 6205, name: 'D. Carvajal', rating: 86, pos: 'RB', altPos: ['RWB'], teamId: 243, leagueId: 53, nationId: 45, price: 7600 }),
      makePlayer({ id: 1206, defId: 6206, name: 'D. Parejo', rating: 85, pos: 'CM', altPos: ['CDM'], teamId: 483, leagueId: 53, nationId: 45, price: 4200 }),
      makePlayer({ id: 1207, defId: 6207, name: 'Koke', rating: 83, pos: 'CM', altPos: ['CDM'], teamId: 240, leagueId: 53, nationId: 45, price: 900 }),
      makePlayer({ id: 1208, defId: 6208, name: 'A. Morata', rating: 83, pos: 'ST', teamId: 47, leagueId: 31, nationId: 45, price: 900 }),
      makePlayer({ id: 1209, defId: 6209, name: 'F. Torres', rating: 82, pos: 'LW', altPos: ['RW', 'ST'], teamId: 241, leagueId: 53, nationId: 45, price: 700 }),
      makePlayer({ id: 1210, defId: 6210, name: 'L. Modrić', rating: 86, pos: 'CM', teamId: 243, leagueId: 53, nationId: 10, price: 7500, isTradeable: true }),
      // Low-rated & bronze/silver fodder for Daily Upgrade
      makePlayer({ id: 1301, defId: 6301, name: 'J. Ward', rating: 74, pos: 'RB', teamId: 1799, leagueId: 13, nationId: 14, quality: 'silver', price: 250 }),
      makePlayer({ id: 1302, defId: 6302, name: 'T. Cairney', rating: 73, pos: 'CM', teamId: 144, leagueId: 13, nationId: 42, quality: 'silver', price: 250 }),
      makePlayer({ id: 1303, defId: 6303, name: 'S. Longstaff', rating: 76, pos: 'CM', teamId: 13, leagueId: 13, nationId: 14, quality: 'gold', price: 400 }),
      makePlayer({ id: 1304, defId: 6304, name: 'H. Reed', rating: 77, pos: 'CDM', teamId: 144, leagueId: 13, nationId: 14, quality: 'gold', price: 400 }),
      makePlayer({ id: 1305, defId: 6305, name: 'A. Barnes', rating: 64, pos: 'ST', teamId: 1792, leagueId: 14, nationId: 14, quality: 'bronze', price: 200 }),
      makePlayer({ id: 1306, defId: 6306, name: 'L. Evans', rating: 63, pos: 'CB', teamId: 1939, leagueId: 60, nationId: 50, quality: 'bronze', price: 200 }),
      makePlayer({ id: 1307, defId: 6307, name: 'M. Kelly', rating: 62, pos: 'GK', teamId: 1961, leagueId: 60, nationId: 14, quality: 'bronze', price: 200 }),
      makePlayer({ id: 1308, defId: 6308, name: 'C. Gallagher', rating: 81, pos: 'CM', altPos: ['CAM', 'CDM'], teamId: 240, leagueId: 53, nationId: 14, quality: 'gold', price: 550 }),
      makePlayer({ id: 1309, defId: 6309, name: 'D. Calvert-Lewin', rating: 81, pos: 'ST', teamId: 7, leagueId: 13, nationId: 14, quality: 'gold', price: 550 }),
      makePlayer({ id: 1310, defId: 6310, name: 'E. Konsa', rating: 82, pos: 'CB', altPos: ['RB'], teamId: 2, leagueId: 13, nationId: 14, quality: 'gold', price: 700 }),
      makePlayer({ id: 1311, defId: 6311, name: 'R. James', rating: 82, pos: 'RB', teamId: 5, leagueId: 13, nationId: 14, quality: 'gold', price: 750 }),
      // Extra Serie A / Bundesliga for hybrid / chem testing
      makePlayer({ id: 1401, defId: 6401, name: 'A. Bastoni', rating: 87, pos: 'CB', teamId: 44, leagueId: 31, nationId: 27, price: 11800 }),
      makePlayer({ id: 1402, defId: 6402, name: 'N. Barella', rating: 87, pos: 'CM', teamId: 44, leagueId: 31, nationId: 27, price: 11900 }),
      makePlayer({ id: 1403, defId: 6403, name: 'L. Martínez', rating: 89, pos: 'ST', teamId: 44, leagueId: 31, nationId: 52, price: 24600 }),
      makePlayer({ id: 1404, defId: 6404, name: 'J. Tah', rating: 86, pos: 'CB', teamId: 32, leagueId: 19, nationId: 21, price: 7500 }),
      makePlayer({ id: 1405, defId: 6405, name: 'M. Neuer', rating: 86, pos: 'GK', teamId: 21, leagueId: 19, nationId: 21, price: 7600 }),
    ];

    // SBC Storage duplicates (should be prioritized by solver)
    const storage = [
      makePlayer({ id: 2001, defId: 6101, name: 'G. Vicario', rating: 84, pos: 'GK', teamId: 18, leagueId: 13, nationId: 27, isStorage: true, isDuplicate: true, price: 1700 }),
      makePlayer({ id: 2002, defId: 6106, name: 'L. Martínez', rating: 84, pos: 'CB', altPos: ['LB'], teamId: 11, leagueId: 13, nationId: 52, isStorage: true, isDuplicate: true, price: 1650 }),
      makePlayer({ id: 2003, defId: 6108, name: 'B. White', rating: 84, pos: 'RB', altPos: ['CB'], teamId: 1, leagueId: 13, nationId: 14, isStorage: true, isDuplicate: true, price: 1600 }),
      makePlayer({ id: 2004, defId: 6113, name: 'J. Grealish', rating: 84, pos: 'LW', altPos: ['LM'], teamId: 10, leagueId: 13, nationId: 14, isStorage: true, isDuplicate: true, price: 1650 }),
      makePlayer({ id: 2005, defId: 6206, name: 'D. Parejo', rating: 85, pos: 'CM', altPos: ['CDM'], teamId: 483, leagueId: 53, nationId: 45, isStorage: true, isDuplicate: true, price: 4200 }),
      makePlayer({ id: 2006, defId: 6206, name: 'D. Parejo', rating: 85, pos: 'CM', altPos: ['CDM'], teamId: 483, leagueId: 53, nationId: 45, isStorage: true, isDuplicate: true, price: 4200 }),
    ];

    // Unassigned freshly packed items
    const unassigned = [
      makePlayer({ id: 3001, defId: 6109, name: 'J. Palhinha', rating: 85, pos: 'CDM', altPos: ['CM'], teamId: 144, leagueId: 13, nationId: 38, isUnassigned: true, isDuplicate: true, isTradeable: false, price: 4400 }),
      makePlayer({ id: 3002, defId: 6102, name: 'N. Pope', rating: 83, pos: 'GK', teamId: 13, leagueId: 13, nationId: 14, isUnassigned: true, isDuplicate: true, isTradeable: false, price: 950 }),
      makePlayer({ id: 3003, defId: 6114, name: 'J. Bowen', rating: 83, pos: 'RW', altPos: ['RM', 'ST'], teamId: 19, leagueId: 13, nationId: 14, isUnassigned: true, isDuplicate: true, isTradeable: true, price: 950 }),
      makePlayer({ id: 3004, defId: 7999, name: 'M. Merino', rating: 84, pos: 'CM', teamId: 1, leagueId: 13, nationId: 45, isUnassigned: true, isDuplicate: false, isTradeable: false, price: 1800 }),
    ];

    this.clubPlayers = club;
    this.storagePlayers = storage;
    this.unassignedPlayers = unassigned;
    this.transferPlayers = [
      // Duplicate of Club L. Modrić (id 1210) -> submitting Club Modrić unblocks this TL slot
      {
        ...makePlayer({ id: 4001, defId: 6210, name: 'L. Modrić', rating: 86, pos: 'CM', teamId: 243, leagueId: 53, nationId: 10, isTradeable: true, isTransferList: true, price: 7500 }),
        relistCount: 3,
        boughtFor: 6800,
      },
      // Unrelated idle Transfer List card (not in Club) -> MUST NEVER be picked directly by SBC or moved before/after submit
      {
        ...makePlayer({ id: 4002, defId: 6491, name: 'J. Maddison', rating: 84, pos: 'CAM', altPos: ['CM'], teamId: 18, leagueId: 13, nationId: 14, isTradeable: true, isTransferList: true, price: 1650 }),
        relistCount: 1,
        boughtFor: 1400,
      },
    ];

    const trad84: TraditionalSBCChallenge = {
      kind: 'traditional',
      id: 'trad-84-hybrid',
      setId: 'mock-84x5',
      name: '84+ 英超混合升級挑戰',
      setName: '84+ x5 Upgrade',
      description: '換取 1 個 84+ x5 稀有金卡球員包（不可交易）',
      repeatable: true,
      timesCompleted: 0,
      challengesCount: 1,
      awards: [
        {
          kind: 'pack',
          label: '84+ x5 Rare Gold Players Pack',
          isTradeable: false,
          isGroupReward: true,
          minRating: 84,
          playerCount: 5,
        },
      ],
      formationName: '4-3-3',
      formation: ['GK', 'LB', 'CB', 'CB', 'RB', 'CDM', 'CM', 'CM', 'LW', 'ST', 'RW'],
      brickIndices: [],
      existingPlayers: new Array(11).fill(null),
      constraints: [
        { requirementKey: 'TEAM_RATING', scope: 'GREATER', count: 0, eligibilityValues: [84], label: '球隊評分' },
        { requirementKey: 'CHEMISTRY_POINTS', scope: 'GREATER', count: 0, eligibilityValues: [18], label: '球隊化學' },
        { requirementKey: 'LEAGUE_ID', scope: 'GREATER', count: 5, eligibilityValues: [13], label: '英超球員' },
      ],
    };

    const tradPuzzle: TraditionalSBCChallenge = {
      kind: 'traditional',
      id: 'trad-club-puzzle',
      setId: 'mock-club-puzzle',
      name: '國家球會拼圖挑戰',
      setName: '基礎進階挑戰',
      description: '完成拼圖即可獲得 Rare Players Pack (可交易)',
      repeatable: false,
      timesCompleted: 0,
      challengesCount: 1,
      awards: [
        {
          kind: 'pack',
          label: 'Rare Players Pack',
          isTradeable: true,
          isGroupReward: true,
        },
      ],
      formationName: '4-4-2',
      formation: ['GK', 'LB', 'CB', 'CB', 'RB', 'LM', 'CM', 'CM', 'RM', 'ST', 'ST'],
      brickIndices: [],
      existingPlayers: new Array(11).fill(null),
      constraints: [
        { requirementKey: 'TEAM_RATING', scope: 'GREATER', count: 0, eligibilityValues: [83], label: '球隊評分' },
        { requirementKey: 'LEAGUE_COUNT', scope: 'GREATER', count: 0, eligibilityValues: [2], label: '不同聯賽數' },
        { requirementKey: 'SAME_CLUB_COUNT', scope: 'LOWER', count: 0, eligibilityValues: [3], label: '同球會最多' },
        { requirementKey: 'PLAYER_MIN_OVR', scope: 'GREATER', count: 3, eligibilityValues: [85], label: '85+ 球員數' },
      ],
    };

    const potmReward = makePlayer({
      id: 99001,
      defId: 99001,
      name: 'B. Saka POTM',
      rating: 90,
      pos: 'RW',
      altPos: ['RM', 'LW'],
      teamId: 1,
      leagueId: 13,
      nationId: 14,
      quality: 'special',
      rarityId: 42,
      rarityName: 'POTM',
      pac: 91,
      sho: 88,
      pas: 89,
      dri: 92,
      def: 62,
      phy: 79,
      sm: 4,
      wf: 4,
      psPlus: 2,
    });

    const streamlined: StreamlinedSBCChallenge = {
      kind: 'streamlined',
      id: 'streamlined-potm',
      setId: 'mock-potm-saka',
      name: '本月最佳球員 (FC 27 Streamlined)',
      setName: 'Premier League POTM Saka',
      description: '累積 Streamlined 分數換取 90 OVR POTM Saka',
      repeatable: false,
      timesCompleted: 0,
      challengesCount: 1,
      awards: [
        {
          kind: 'player',
          label: 'B. Saka POTM (90)',
          isTradeable: false,
          isGroupReward: true,
          rewardPlayer: potmReward,
          minRating: 90,
          playerCount: 1,
        },
      ],
      targetScore: 1400,
      currentScore: 320,
      minRating: 75,
      maxSubmitBatch: 15,
    };

    this.challenges = [trad84, tradPuzzle, streamlined];
    this.currentChallengeId = trad84.id;
  }

  public async getClubPlayers(
    _forceRefresh = false,
    onProgress?: (progress: import('../types').InventoryProgress) => void
  ): Promise<NormalizedPlayerItem[]> {
    onProgress?.({
      phase: 'club',
      page: 1,
      fetchedCount: this.clubPlayers.length,
      message: `正在讀取球會卡池（${this.clubPlayers.length} 張）...`,
    });
    return this.clubPlayers.slice();
  }

  public async getStoragePlayers(
    _forceRefresh = false,
    onProgress?: (progress: import('../types').InventoryProgress) => void
  ): Promise<NormalizedPlayerItem[]> {
    onProgress?.({
      phase: 'storage',
      page: 1,
      fetchedCount: this.storagePlayers.length,
      message: `正在讀取 SBC 倉庫（${this.storagePlayers.length} 張）...`,
    });
    return this.storagePlayers.slice();
  }

  public async getUnassignedPlayers(
    onProgress?: (progress: import('../types').InventoryProgress) => void,
    _forceRefresh = false
  ): Promise<NormalizedPlayerItem[]> {
    onProgress?.({
      phase: 'unassigned',
      fetchedCount: this.unassignedPlayers.length,
      message: `正在讀取未分配區（${this.unassignedPlayers.length} 張）...`,
    });
    return this.unassignedPlayers.slice();
  }

  public async getTransferPlayers(
    _forceRefresh = false,
    onProgress?: (progress: import('../types').InventoryProgress) => void
  ): Promise<NormalizedPlayerItem[]> {
    onProgress?.({
      phase: 'transfer',
      fetchedCount: this.transferPlayers.length,
      message: `正在讀取轉會名單（閒置 ${this.transferPlayers.length} 張）...`,
    });
    return this.transferPlayers.slice();
  }

  public invalidateCache(_scopes?: import('../types').InventoryCacheScope[]): void {
    // Mock bridge reads live in-memory arrays directly.
  }

  public hasWarmInventoryCache(): boolean {
    return true;
  }

  public hasAllInventoryScopesWarm(): boolean {
    return true;
  }

  public getCachedInventorySnapshot(): NormalizedPlayerItem[] {
    return mergeInventoryWithTransferList(
      this.storagePlayers,
      this.unassignedPlayers,
      this.clubPlayers,
      this.transferPlayers
    );
  }

  public getCachedScopeCounts(): import('../types').CachedScopeCounts {
    return {
      club: this.clubPlayers.length,
      storage: this.storagePlayers.length,
      storageMax: this.maxStorage,
      unassigned: this.unassignedPlayers.length,
      unassignedDuplicates: this.unassignedPlayers.filter((i) => i.isDuplicate).length,
      transferIdle: this.transferPlayers.length,
      clubAgeMs: 0,
    };
  }

  public removeItemsFromCache(ids: number[], _permanent = true): void {
    if (!ids || ids.length === 0) return;
    const idSet = new Set(ids);
    this.clubPlayers = this.clubPlayers.filter((p) => !idSet.has(p.id));
    this.storagePlayers = this.storagePlayers.filter((p) => !idSet.has(p.id));
    this.unassignedPlayers = this.unassignedPlayers.filter((p) => !idSet.has(p.id));
    this.transferPlayers = this.transferPlayers.filter((p) => !idSet.has(p.id));
  }

  public applyLocalMoveToCache(
    items: NormalizedPlayerItem[],
    destination: 'club' | 'storage' | 'transfer'
  ): void {
    for (const item of items) {
      const removeFrom = (arr: NormalizedPlayerItem[]) => arr.filter((p) => p.id !== item.id);
      this.unassignedPlayers = removeFrom(this.unassignedPlayers);
      this.storagePlayers = removeFrom(this.storagePlayers);
      this.clubPlayers = removeFrom(this.clubPlayers);
      this.transferPlayers = removeFrom(this.transferPlayers);
      if (destination === 'storage') {
        this.storagePlayers.push({
          ...item,
          isStorage: true,
          isUnassigned: false,
          isTransferList: false,
          isTradeable: false,
          sourceTag: 'STO',
        });
      } else if (destination === 'club') {
        this.clubPlayers.push({
          ...item,
          isStorage: false,
          isUnassigned: false,
          isTransferList: false,
          isDuplicate: false,
          sourceTag: item.isTradeable ? 'TRD' : 'UT',
        });
      } else {
        this.transferPlayers.push({
          ...item,
          isStorage: false,
          isUnassigned: false,
          isTransferList: true,
          isTradeable: true,
          sourceTag: 'TL',
        });
      }
    }
  }

  public async getAllInventory(
    onProgress?: (progress: import('../types').InventoryProgress) => void,
    _forceRefresh = false
  ): Promise<NormalizedPlayerItem[]> {
    const storage = await this.getStoragePlayers(false, onProgress);
    const unassigned = await this.getUnassignedPlayers(onProgress);
    const transfer = await this.getTransferPlayers(false, onProgress);
    const club = await this.getClubPlayers(false, onProgress);
    const all = mergeInventoryWithTransferList(storage, unassigned, club, transfer);
    onProgress?.({
      phase: 'done',
      fetchedCount: all.length,
      message: `卡池讀取完成：共 ${all.length} 張（球會 ${club.length} · 倉庫 ${storage.length} · 轉會名單閒置 ${transfer.length} · 未分配 ${unassigned.length}）`,
    });
    return all;
  }

  public async getActiveSquadPlayerIds(): Promise<Set<number>> {
    return new Set(this.activeSquadIds);
  }

  public async getStorageCapacity(): Promise<{ used: number; max: number }> {
    return { used: this.storagePlayers.length, max: this.maxStorage };
  }

  public async listChallenges(): Promise<SBCChallenge[]> {
    return this.challenges.slice();
  }

  public selectedStreamlinedItemIds: number[] = [];

  public async selectChallenge(id: string): Promise<SBCChallenge | null> {
    const found = this.challenges.find((c) => c.id === id);
    if (found) {
      this.currentChallengeId = found.id;
      this.selectedStreamlinedItemIds = [];
    }
    return found ?? null;
  }

  public async getCurrentChallenge(): Promise<SBCChallenge | null> {
    return this.challenges.find((c) => c.id === this.currentChallengeId) ?? this.challenges[0] ?? null;
  }

  public async saveTraditionalSquad(
    challenge: TraditionalSBCChallenge,
    squad: (NormalizedPlayerItem | null)[]
  ): Promise<{ success: boolean; message: string }> {
    if (squad.some((p) => Boolean(p && p.isTransferList))) {
      return {
        success: false,
        message:
          '不可直接用轉會名單（Transfer List）球員填入 SBC；請只使用球會／SBC 倉庫球員，提交後再將轉會名單同卡送返球會',
      };
    }
    const idx = this.challenges.findIndex((c) => c.id === challenge.id);
    if (idx >= 0 && this.challenges[idx].kind === 'traditional') {
      (this.challenges[idx] as TraditionalSBCChallenge).existingPlayers = squad.slice(0, 11);
    }
    const unblockCount = squad.filter((p) => Boolean(p && p.hasTransferListDuplicate)).length;
    return {
      success: true,
      message:
        unblockCount > 0
          ? `已填入球會／倉庫陣容（含 ${unblockCount} 位轉會同卡，提交後即可將轉會同卡送返球會）`
          : `已將 ${squad.filter(Boolean).length} 位球員填入「${challenge.name}」`,
    };
  }

  public async selectStreamlinedItems(
    challenge: StreamlinedSBCChallenge,
    items: NormalizedPlayerItem[]
  ): Promise<{ success: boolean; selectedCount: number; message: string }> {
    if (items.some((p) => Boolean(p && p.isTransferList))) {
      return {
        success: false,
        selectedCount: 0,
        message:
          '不可直接用轉會名單（Transfer List）球員勾選 SBC；請只使用球會／SBC 倉庫球員，提交後再將轉會名單同卡送返球會',
      };
    }
    this.selectedStreamlinedItemIds = items
      .filter((p): p is NormalizedPlayerItem => Boolean(p && p.id > 0))
      .map((p) => p.id);
    if (this.selectedStreamlinedItemIds.length === 0) {
      return {
        success: true,
        selectedCount: 0,
        message: `已清空「${challenge.name}」Streamlined 勾選`,
      };
    }
    return {
      success: true,
      selectedCount: this.selectedStreamlinedItemIds.length,
      message: `已自動勾選 ${this.selectedStreamlinedItemIds.length} 位球員到「${challenge.name}」`,
    };
  }

  public async submitStreamlinedItems(
    challenge: StreamlinedSBCChallenge,
    items: NormalizedPlayerItem[]
  ): Promise<{ success: boolean; newScore: number; message: string }> {
    if (items.some((p) => Boolean(p && p.isTransferList))) {
      return {
        success: false,
        newScore: challenge.currentScore,
        message:
          '不可直接用轉會名單（Transfer List）球員提交 SBC；請只使用球會／SBC 倉庫球員，提交後再將轉會名單同卡送返球會',
      };
    }
    const added = items.reduce((s, p) => s + calcStreamlinedItemScore(p), 0);
    const ids = new Set(items.map((p) => p.id));
    this.storagePlayers = this.storagePlayers.filter((p) => !ids.has(p.id));
    this.unassignedPlayers = this.unassignedPlayers.filter((p) => !ids.has(p.id));
    this.clubPlayers = this.clubPlayers.filter((p) => !ids.has(p.id));
    this.selectedStreamlinedItemIds = [];

    const newScore = challenge.currentScore + added;
    const idx = this.challenges.findIndex((c) => c.id === challenge.id);
    if (idx >= 0 && this.challenges[idx].kind === 'streamlined') {
      (this.challenges[idx] as StreamlinedSBCChallenge).currentScore = newScore;
    }
    return {
      success: true,
      newScore,
      message: `已提交 ${items.length} 位球員 (+${added} 分，總進度 ${newScore}/${challenge.targetScore})`,
    };
  }

  public async moveItem(
    item: NormalizedPlayerItem,
    destination: 'club' | 'storage' | 'transfer'
  ): Promise<{ success: boolean; message: string }> {
    const removeFrom = (arr: NormalizedPlayerItem[]) => arr.filter((p) => p.id !== item.id);
    this.unassignedPlayers = removeFrom(this.unassignedPlayers);
    this.storagePlayers = removeFrom(this.storagePlayers);
    this.clubPlayers = removeFrom(this.clubPlayers);
    this.transferPlayers = removeFrom(this.transferPlayers);

    if (destination === 'storage') {
      if (this.storagePlayers.length >= this.maxStorage) {
        return { success: false, message: 'SBC 倉庫已滿' };
      }
      this.storagePlayers.push({
        ...item,
        isStorage: true,
        isUnassigned: false,
        isTransferList: false,
        sourceTag: 'STO',
      });
      return { success: true, message: `${item.name} 已送入 SBC 倉庫` };
    }
    if (destination === 'transfer') {
      this.transferPlayers.push({
        ...item,
        isStorage: false,
        isUnassigned: false,
        isTransferList: true,
        isTradeable: true,
        sourceTag: 'TL',
      });
      return { success: true, message: `${item.name} 已送至轉會名單` };
    }
    this.clubPlayers.push({
      ...item,
      isStorage: false,
      isUnassigned: false,
      isTransferList: false,
      isDuplicate: false,
      sourceTag: item.isTradeable ? 'TRD' : 'UT',
    });
    return { success: true, message: `${item.name} 已收入球會` };
  }

  public async moveItemsBatch(
    items: NormalizedPlayerItem[],
    destination: 'club' | 'storage' | 'transfer'
  ): Promise<{ success: boolean; movedIds: number[]; message: string }> {
    const movedIds: number[] = [];
    for (const item of items) {
      const res = await this.moveItem(item, destination);
      if (res.success) movedIds.push(item.id);
    }
    return {
      success: movedIds.length > 0,
      movedIds,
      message: `已批次移動 ${movedIds.length}/${items.length} 張卡`,
    };
  }

  public syncMainViewCount = 0;
  public syncMainViewHistory: Array<{
    movedDestinations?: Array<'club' | 'storage' | 'transfer'>;
    movedIds?: number[];
    sbcRefresh?: boolean;
  }> = [];

  public async syncMainView(
    options: {
      movedDestinations?: Array<'club' | 'storage' | 'transfer'>;
      movedIds?: number[];
      sbcRefresh?: boolean;
    } = {}
  ): Promise<void> {
    this.syncMainViewCount += 1;
    this.syncMainViewHistory.push(options);
  }

  public notify(message: string): void {
    this.lastNotification = message;
  }
}
