// ==UserScript==
// @name         FC 27 Companion Enhancer (SBC 一鍵填陣 / fut.to 卡面增強)
// @namespace    https://github.com/xsonwong/fc27-companion-enhancer
// @version      2.2.4
// @description  EA SPORTS FC 27 Web App / Companion 插件：支援傳統 11 人及 FC 27 Streamlined 分數制一鍵 SBC、SBC 性價比「值唔值得做」評級與 FUT.GG/FUTBIN 快速查評、條件模板、卡面價格/Meta 徽章、Holographic/主力防呆鎖定、Fodder 庫存分析及重複卡整理。
// @author       FC 27 Community
// @license      MIT
// @homepageURL  https://github.com/xsonwong/fc27-companion-enhancer
// @supportURL   https://github.com/xsonwong/fc27-companion-enhancer/issues
// @updateURL    https://raw.githubusercontent.com/xsonwong/fc27-companion-enhancer/main/dist/fc27-companion-enhancer.meta.js
// @downloadURL  https://raw.githubusercontent.com/xsonwong/fc27-companion-enhancer/main/dist/fc27-companion-enhancer.user.js
// @match        https://www.ea.com/ea-sports-fc/ultimate-team/web-app/*
// @match        https://www.ea.com/*/ea-sports-fc/ultimate-team/web-app/*
// @match        https://www.easports.com/ea-sports-fc/ultimate-team/web-app/*
// @match        https://www.easports.com/*/ea-sports-fc/ultimate-team/web-app/*
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @grant        GM_addStyle
// @connect      r2.fut.gg
// @connect      api-fc27.easysbc.io
// @connect      api.easysbc.io
// @connect      fut.gg
// @connect      api.fut.gg
// @run-at       document-idle
// ==/UserScript==

"use strict";
(() => {
  var __defProp = Object.defineProperty;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

  // src/core/eaMath.ts
  function calcSquadRatingDecimal(ratings) {
    const padded = new Array(11).fill(0);
    let filledCount = 0;
    for (let i = 0; i < Math.min(11, ratings.length); i++) {
      const r = Number(ratings[i]);
      if (Number.isFinite(r) && r > 0) {
        padded[i] = r;
        filledCount += 1;
      }
    }
    const total = padded.reduce((acc, r) => acc + r, 0);
    const avg = Math.min(total / 11, 99);
    const excess = padded.reduce((acc, r) => acc + (r > avg ? r - avg : 0), 0);
    const numerator = Math.round(total + excess);
    const integerRating = Math.min(99, Math.max(0, Math.floor(numerator / 11)));
    const decimalRating = Number(Math.min(99, Math.max(0, (total + excess) / 11)).toFixed(2));
    const nextRating = Math.min(99, integerRating + 1);
    const pointsToNext = integerRating >= 99 ? 0 : Math.max(0, nextRating * 11 - numerator);
    return {
      integerRating,
      decimalRating,
      nextRating,
      pointsToNext,
      filledCount
    };
  }
  function calcSquadRating(ratings) {
    return calcSquadRatingDecimal(ratings).integerRating;
  }
  var CLUB_THRESHOLDS = [
    [2, 1],
    [4, 2],
    [7, 3]
  ];
  var LEAGUE_THRESHOLDS = [
    [3, 1],
    [5, 2],
    [8, 3]
  ];
  var NATION_THRESHOLDS = [
    [2, 1],
    [5, 2],
    [8, 3]
  ];
  function bucketPoints(count, thresholds) {
    let pts = 0;
    for (const [minCount, value] of thresholds) {
      if (count >= minCount) pts = value;
    }
    return pts;
  }
  function isPlayerInPosition(player, slotPosition) {
    if (!slotPosition || slotPosition === "ANY") return true;
    if (slotPosition === "BRICK") return false;
    const normSlot = slotPosition.toUpperCase();
    if (player.preferredPosition?.toUpperCase() === normSlot) return true;
    return player.possiblePositions.some((p) => p.toUpperCase() === normSlot);
  }
  function calcChemistry(squad, formation) {
    const clubCounts = /* @__PURE__ */ new Map();
    const leagueCounts = /* @__PURE__ */ new Map();
    const nationCounts = /* @__PURE__ */ new Map();
    for (let i = 0; i < 11; i++) {
      const player = squad[i];
      const slotPos = formation[i] ?? "ANY";
      if (!player || slotPos === "BRICK") continue;
      if (!isPlayerInPosition(player, slotPos)) continue;
      if (player.isIcon) {
        if (player.nationId > 0) {
          nationCounts.set(player.nationId, (nationCounts.get(player.nationId) ?? 0) + 2);
        }
        if (player.leagueId > 0) {
          leagueCounts.set(player.leagueId, (leagueCounts.get(player.leagueId) ?? 0) + 1);
        }
      } else if (player.isHero) {
        if (player.leagueId > 0) {
          leagueCounts.set(player.leagueId, (leagueCounts.get(player.leagueId) ?? 0) + 2);
        }
        if (player.nationId > 0) {
          nationCounts.set(player.nationId, (nationCounts.get(player.nationId) ?? 0) + 1);
        }
      } else {
        const clubKey = player.normalizedClubId || player.teamId;
        if (clubKey > 0) {
          clubCounts.set(clubKey, (clubCounts.get(clubKey) ?? 0) + 1);
        }
        if (player.leagueId > 0) {
          leagueCounts.set(player.leagueId, (leagueCounts.get(player.leagueId) ?? 0) + 1);
        }
        if (player.nationId > 0) {
          nationCounts.set(player.nationId, (nationCounts.get(player.nationId) ?? 0) + 1);
        }
      }
    }
    const playerChems = [];
    let totalChem = 0;
    for (let i = 0; i < 11; i++) {
      const player = squad[i];
      const slotPos = formation[i] ?? "ANY";
      if (!player || slotPos === "BRICK") {
        playerChems.push(0);
        continue;
      }
      if (!isPlayerInPosition(player, slotPos)) {
        playerChems.push(0);
        continue;
      }
      if (player.isIcon || player.isHero) {
        playerChems.push(3);
        totalChem += 3;
        continue;
      }
      const clubKey = player.normalizedClubId || player.teamId;
      const cPts = bucketPoints(clubCounts.get(clubKey) ?? 0, CLUB_THRESHOLDS);
      const lPts = bucketPoints(leagueCounts.get(player.leagueId) ?? 0, LEAGUE_THRESHOLDS);
      const nPts = bucketPoints(nationCounts.get(player.nationId) ?? 0, NATION_THRESHOLDS);
      const chem = Math.min(3, cPts + lPts + nPts);
      playerChems.push(chem);
      totalChem += chem;
    }
    return { totalChem, playerChems };
  }
  var STREAMLINED_BASE_SCORES = {
    75: 12,
    76: 14,
    77: 17,
    78: 21,
    79: 26,
    80: 32,
    81: 42,
    82: 56,
    83: 78,
    84: 115,
    85: 185,
    86: 290,
    87: 440,
    88: 660,
    89: 980,
    90: 1420,
    91: 2050,
    92: 2900,
    93: 4050,
    94: 5600
  };
  function calcStreamlinedItemScore(item) {
    if (typeof item.eaStreamlinedScore === "number" && Number.isFinite(item.eaStreamlinedScore) && item.eaStreamlinedScore > 0) {
      return Math.round(item.eaStreamlinedScore);
    }
    const ovr = Math.min(99, Math.max(45, Math.round(item.rating)));
    let base;
    if (ovr < 75) {
      base = ovr >= 65 ? Math.max(4, Math.round((ovr - 60) * 0.7)) : Math.max(1, Math.round((ovr - 44) * 0.2));
    } else if (ovr <= 94) {
      base = STREAMLINED_BASE_SCORES[ovr] ?? 10;
    } else {
      base = Math.round(5600 * Math.pow(1.32, ovr - 94));
    }
    let multiplier = 1;
    if (item.isSpecial) multiplier *= 1.15;
    if (item.holographic === "regular") multiplier *= 1.1;
    if (item.holographic === "pristine") multiplier *= 1.2;
    return Math.max(1, Math.round(base * multiplier));
  }
  var POSITION_CODES = {
    0: "GK",
    1: "SW",
    2: "RWB",
    3: "RB",
    4: "RCB",
    5: "CB",
    6: "LCB",
    7: "LB",
    8: "LWB",
    9: "RDM",
    10: "CDM",
    11: "LDM",
    12: "RM",
    13: "RCM",
    14: "CM",
    15: "LCM",
    16: "LM",
    17: "RAM",
    18: "CAM",
    19: "LAM",
    20: "RF",
    21: "CF",
    22: "LF",
    23: "RW",
    24: "RS",
    25: "ST",
    26: "LS",
    27: "LW"
  };
  function normalizePositionCode(raw) {
    const canonicalize = (code) => {
      const upper = code.trim().toUpperCase();
      if (upper === "BRICK") return "BRICK";
      if (upper === "RCB" || upper === "LCB") return "CB";
      if (upper === "RCM" || upper === "LCM") return "CM";
      if (upper === "RDM" || upper === "LDM") return "CDM";
      if (upper === "RAM" || upper === "LAM") return "CAM";
      if (upper === "RS" || upper === "LS") return "ST";
      return upper || "CM";
    };
    if (typeof raw === "number") {
      if (raw === -1) return "BRICK";
      return canonicalize(POSITION_CODES[raw] ?? "CM");
    }
    if (typeof raw === "string") {
      const trimmed = raw.trim();
      if (/^-?\d+$/.test(trimmed)) {
        const num = Number(trimmed);
        if (num === -1) return "BRICK";
        if (POSITION_CODES[num]) return canonicalize(POSITION_CODES[num]);
      }
      return canonicalize(trimmed);
    }
    return "CM";
  }

  // src/utils/env.ts
  function getPageWindow() {
    try {
      if (typeof unsafeWindow !== "undefined" && unsafeWindow) {
        return unsafeWindow;
      }
    } catch {
    }
    return typeof window !== "undefined" ? window : globalThis;
  }
  function injectStyles(id, css) {
    const existing = document.getElementById(id);
    if (existing) {
      existing.textContent = css;
      return existing;
    }
    const style = document.createElement("style");
    style.id = id;
    style.textContent = css;
    (document.head || document.documentElement).appendChild(style);
    return style;
  }
  async function httpGetJson(url, timeoutMs = 6e3, extraHeaders) {
    try {
      if (typeof GM_xmlhttpRequest === "function") {
        return await new Promise((resolve) => {
          try {
            GM_xmlhttpRequest({
              method: "GET",
              url,
              timeout: timeoutMs,
              headers: { Accept: "application/json", ...extraHeaders ?? {} },
              onload: (res) => {
                if (res.status >= 200 && res.status < 300) {
                  try {
                    resolve(JSON.parse(res.responseText));
                  } catch {
                    resolve(null);
                  }
                } else {
                  resolve(null);
                }
              },
              onerror: () => resolve(null),
              ontimeout: () => resolve(null)
            });
          } catch {
            resolve(null);
          }
        });
      }
      if (typeof fetch !== "function") return null;
      const controller = typeof AbortController !== "undefined" ? new AbortController() : void 0;
      const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : void 0;
      try {
        const safeHeaders = { Accept: "application/json" };
        if (extraHeaders) {
          for (const [k, v] of Object.entries(extraHeaders)) {
            const low = k.toLowerCase();
            if (low === "origin" || low === "referer" || low === "user-agent") continue;
            safeHeaders[k] = v;
          }
        }
        const res = await fetch(url, {
          method: "GET",
          headers: safeHeaders,
          signal: controller?.signal
        });
        if (!res.ok) return null;
        return await res.json();
      } finally {
        if (timer) clearTimeout(timer);
      }
    } catch {
      return null;
    }
  }
  var sleep = (ms) => ms <= 0 ? Promise.resolve() : new Promise((r) => setTimeout(r, ms));
  var ActionQueue = class {
    constructor(options = {}) {
      __publicField(this, "minDelayMs");
      __publicField(this, "maxDelayMs");
      __publicField(this, "maxPerMinute");
      __publicField(this, "timestamps", []);
      __publicField(this, "aborted", false);
      __publicField(this, "running", false);
      this.minDelayMs = options.minDelayMs ?? 380;
      this.maxDelayMs = options.maxDelayMs ?? 760;
      this.maxPerMinute = options.maxPerMinute ?? 45;
    }
    updateOptions(options) {
      if (options.minDelayMs !== void 0) this.minDelayMs = Math.max(0, options.minDelayMs);
      if (options.maxDelayMs !== void 0)
        this.maxDelayMs = Math.max(this.minDelayMs, options.maxDelayMs);
      if (options.maxPerMinute !== void 0)
        this.maxPerMinute = Math.max(1, options.maxPerMinute);
    }
    isRunning() {
      return this.running;
    }
    abort() {
      this.aborted = true;
    }
    async runBatch(tasks, onProgress) {
      this.aborted = false;
      this.running = true;
      const results = [];
      const total = tasks.length;
      try {
        for (let i = 0; i < total; i++) {
          if (this.aborted) {
            onProgress?.({
              done: i,
              total,
              currentLabel: "\u5DF2\u53D6\u6D88\u57F7\u884C",
              aborted: true
            });
            return { results, completed: i, aborted: true };
          }
          const task = tasks[i];
          const now = Date.now();
          this.timestamps = this.timestamps.filter((t) => now - t < 6e4);
          if (this.timestamps.length >= this.maxPerMinute) {
            const oldest = this.timestamps[0];
            const waitMs = Math.max(0, 6e4 - (now - oldest) + 250);
            onProgress?.({
              done: i,
              total,
              currentLabel: `\u9632 Softban \u51B7\u537B\u4E2D (${Math.ceil(waitMs / 1e3)}s)...`,
              rateLimitedWaitMs: waitMs
            });
            await sleep(waitMs);
            if (this.aborted) {
              return { results, completed: i, aborted: true };
            }
          }
          if (i > 0 && this.maxDelayMs > 0) {
            const delay = this.minDelayMs + Math.floor(Math.random() * Math.max(1, this.maxDelayMs - this.minDelayMs + 1));
            await sleep(delay);
            if (this.aborted) {
              return { results, completed: i, aborted: true };
            }
          }
          onProgress?.({ done: i, total, currentLabel: task.label });
          this.timestamps.push(Date.now());
          const res = await task.run();
          results.push(res);
        }
        onProgress?.({ done: total, total, currentLabel: "\u5B8C\u6210" });
        return { results, completed: total, aborted: false };
      } finally {
        this.running = false;
      }
    }
  };
  function safeLocalStorageGet(key) {
    try {
      return typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
    } catch {
      return null;
    }
  }
  function safeLocalStorageSet(key, value) {
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(key, value);
      }
    } catch {
    }
  }

  // src/bridge/eaBridge.ts
  var BATCH_SIZE = 91;
  var CLUB_CACHE_TTL_MS = 180 * 6e4;
  var STORAGE_CACHE_TTL_MS = 180 * 6e4;
  var UNASSIGNED_CACHE_TTL_MS = 30 * 6e4;
  var TRANSFER_CACHE_TTL_MS = 20 * 6e4;
  var STOP_STATUS_CODES = /* @__PURE__ */ new Set([401, 426, 429, 458, 512, 521]);
  var sleep2 = (ms) => ms <= 0 ? Promise.resolve() : new Promise((r) => setTimeout(r, ms));
  var randomPagePause = () => 250 + Math.floor(Math.random() * 200);
  var EA_ELIGIBILITY_KEYS = {
    TEAM_STAR_RATING: 0,
    PLAYER_COUNT: 2,
    PLAYER_QUALITY: 3,
    SAME_NATION_COUNT: 4,
    SAME_LEAGUE_COUNT: 5,
    SAME_CLUB_COUNT: 6,
    NATION_COUNT: 7,
    LEAGUE_COUNT: 8,
    CLUB_COUNT: 9,
    NATION_ID: 10,
    LEAGUE_ID: 11,
    CLUB_ID: 12,
    LEGEND_COUNT: 15,
    PLAYER_LEVEL: 17,
    PLAYER_RARITY: 18,
    TEAM_RATING: 19,
    PLAYER_RARITY_GROUP: 25,
    PLAYER_MIN_OVR: 26,
    PLAYER_EXACT_OVR: 27,
    PLAYER_MAX_OVR: 28,
    FIRST_OWNER_PLAYERS_COUNT: 30,
    PLAYER_TRADABILITY: 33,
    CHEMISTRY_POINTS: 35,
    ALL_PLAYERS_CHEMISTRY_POINTS: 36
  };
  function safeCall(target, method, ...args) {
    try {
      return target && typeof target[method] === "function" ? target[method](...args) : void 0;
    } catch {
      return void 0;
    }
  }
  function buildKeyIdToNameMap(liveKeys) {
    const nameToId = { ...EA_ELIGIBILITY_KEYS };
    if (liveKeys && typeof liveKeys === "object") {
      for (const [k, v] of Object.entries(liveKeys)) {
        if (typeof v === "number" && Number.isFinite(v) && Number.isNaN(Number(k))) {
          nameToId[k] = v;
        }
      }
    }
    const map = /* @__PURE__ */ new Map();
    for (const [name, id] of Object.entries(nameToId)) {
      map.set(id, name);
    }
    if (liveKeys && typeof liveKeys === "object") {
      for (const [k, v] of Object.entries(liveKeys)) {
        const numKey = Number(k);
        if (Number.isFinite(numKey) && typeof v === "string") {
          map.set(numKey, v);
        }
      }
    }
    return map;
  }
  function resolveScopeValue(rawScope, liveScopeEnum) {
    if (typeof rawScope === "string") {
      const upper = rawScope.toUpperCase();
      if (upper === "GREATER" || upper === "LOWER" || upper === "EXACT") return upper;
    }
    const num = Number(rawScope);
    if (liveScopeEnum && typeof liveScopeEnum === "object" && Number.isFinite(num)) {
      const rev = liveScopeEnum[num];
      if (typeof rev === "string") {
        const u = rev.toUpperCase();
        if (u === "GREATER" || u === "LOWER" || u === "EXACT") return u;
      }
      if (liveScopeEnum.GREATER === num) return "GREATER";
      if (liveScopeEnum.LOWER === num) return "LOWER";
      if (liveScopeEnum.EXACT === num) return "EXACT";
    }
    if (num === 0) return "GREATER";
    if (num === 1) return "LOWER";
    if (num === 2) return "EXACT";
    return "GREATER";
  }
  function toNumericValues(val) {
    const list = val == null ? [] : Array.isArray(val) ? val : typeof val === "object" && typeof val.length === "number" ? Array.from(val) : [val];
    return list.map((entry) => typeof entry === "boolean" ? entry ? 1 : 0 : Number(entry)).filter((n) => Number.isFinite(n) && n !== -1);
  }
  function parseEAEligibilityRequirement(el, liveKeys, liveScopes, normalizeClub) {
    if (!el) return null;
    const idToName = buildKeyIdToNameMap(liveKeys);
    let rawKeys = [];
    const dtoKeys = safeCall(el, "keys");
    if (dtoKeys && typeof dtoKeys.length === "number") {
      rawKeys = Array.from(dtoKeys);
    } else {
      const kvKeys = safeCall(el?.kvPairs, "keys");
      if (kvKeys && typeof kvKeys.length === "number") {
        rawKeys = Array.from(kvKeys);
      } else if (el?.kvPairs?._collection && typeof el.kvPairs._collection === "object") {
        rawKeys = Object.keys(el.kvPairs._collection);
      }
    }
    const terms = [];
    for (const rk of rawKeys) {
      const numId = Number(rk);
      const keyName = Number.isFinite(numId) ? idToName.get(numId) ?? String(rk) : String(rk);
      let rawVal = safeCall(el, "getValue", Number.isFinite(numId) ? numId : rk);
      if (rawVal == null) rawVal = safeCall(el?.kvPairs, "getValue", Number.isFinite(numId) ? numId : rk);
      if (rawVal == null) rawVal = safeCall(el?.kvPairs, "get", Number.isFinite(numId) ? numId : rk);
      if (rawVal == null && el?.kvPairs?._collection) {
        rawVal = el.kvPairs._collection[String(rk)];
      }
      let vals = toNumericValues(rawVal);
      if (keyName === "CLUB_ID" && normalizeClub && vals.length > 0) {
        const expanded = new Set(vals);
        for (const v of vals) {
          const linked = normalizeClub(v);
          if (linked && linked !== v) expanded.add(linked);
        }
        vals = Array.from(expanded);
      }
      terms.push({
        requirementKey: keyName,
        eligibilityValues: vals
      });
    }
    if (terms.length === 0) return null;
    const first = terms[0];
    const scope = resolveScopeValue(el.scope, liveScopes);
    const rawCount = Number(el.count);
    const count = Number.isFinite(rawCount) ? rawCount : -1;
    const rawLabel = safeCall(el, "buildString");
    const label = typeof rawLabel === "string" && rawLabel.trim() && rawLabel.trim()[0] !== "*" ? rawLabel.trim() : void 0;
    return {
      requirementKey: first.requirementKey,
      scope,
      count,
      eligibilityValues: first.eligibilityValues,
      terms: terms.length > 1 ? terms : void 0,
      label
    };
  }
  function detectQuality(raw) {
    try {
      if (typeof raw?.isSpecial === "function" && raw.isSpecial()) return "special";
    } catch {
    }
    const rating = Number(raw?.rating ?? raw?._rating ?? 0);
    if (raw?.isSpecialCard || typeof raw?.rareflag === "number" && raw.rareflag > 1) return "special";
    if (rating >= 75) return "gold";
    if (rating >= 65) return "silver";
    return "bronze";
  }
  function detectHolographic(raw) {
    try {
      const holo = raw?.holographicTier ?? raw?._metaData?.holographicTier ?? raw?.foilType ?? raw?.getHolographicTier?.();
      if (typeof holo === "string") {
        const low = holo.toLowerCase();
        if (low.includes("pristine")) return "pristine";
        if (low.includes("holo") || low.includes("regular") || low.includes("foil")) return "regular";
      }
      if (raw?.isPristineHolographic === true || raw?.isPristine === true) return "pristine";
      if (raw?.isHolographic === true || raw?.isHolo === true) return "regular";
    } catch {
    }
    return "none";
  }
  function detectSourceTag(raw, opts) {
    if (opts.isStorage) return "STO";
    if (opts.isTransferList) return "TL";
    if (opts.isDuplicate) return "DUP";
    if (opts.holographic !== "none") return "HOLO";
    if (safeCall(raw, "isEvolutionPlayer") === true || Boolean(raw?.upgrades) || raw?.isEvolution === true || raw?.isEvo === true || raw?._metaData?.isEvolution === true || typeof raw?.evolutionId === "number" && raw.evolutionId > 0) {
      return "EVO";
    }
    const sourceStr = String(raw?.source ?? raw?._source ?? "").toUpperCase();
    if (sourceStr.includes("SBC")) return "SBC";
    if (sourceStr.includes("OBJ")) return "OBJ";
    if (sourceStr.includes("SEASON") || sourceStr === "SP") return "SP";
    return opts.isTradeable ? "TRD" : "UT";
  }
  function isEAWebAppReady(pw = getPageWindow()) {
    if (!pw || !pw.services?.Club) return false;
    const hasCoreServices = Boolean(pw.services.Item || pw.services.SBC || pw.services.User);
    if (!hasCoreServices) return false;
    if (typeof document !== "undefined") {
      const loginEl = document.querySelector(".ut-login, .ut-login-content");
      if (loginEl) {
        const style = typeof getComputedStyle === "function" ? getComputedStyle(loginEl) : null;
        if (!style || style.display !== "none" && style.visibility !== "hidden") {
          return false;
        }
      }
    }
    const auth = pw.services.Authentication;
    if (auth && typeof auth === "object") {
      const hasSessionUrl = Boolean(auth.utasSession?.url || auth.session?.url);
      const hasActiveFn = typeof auth.hasActiveSession === "function" ? Boolean(auth.hasActiveSession()) : false;
      const hasTabBar = typeof document !== "undefined" && Boolean(document.querySelector(".ut-tab-bar"));
      if (("utasSession" in auth || typeof auth.hasActiveSession === "function") && !hasSessionUrl && !hasActiveFn && !hasTabBar) {
        return false;
      }
    }
    return true;
  }
  function isIdleTransferListRawItem(raw) {
    if (!raw) return false;
    const auction = typeof raw.getAuctionData === "function" ? raw.getAuctionData() : raw._auction ?? raw.auction;
    if (!auction || typeof auction !== "object") return true;
    const state = String(auction.tradeState ?? "").toLowerCase();
    const bidState = String(auction.bidState ?? "").toLowerCase();
    const currentBid = Number(auction.currentBid ?? 0);
    if (state === "active") return false;
    if (state === "closed" || bidState === "buynow" || currentBid > 0) return false;
    if (typeof auction.isSold === "function" && auction.isSold()) return false;
    if (typeof auction.isActive === "function" && auction.isActive()) return false;
    if (typeof auction.isValid === "function") {
      if (!auction.isValid()) return true;
      const isExpired = state === "expired" || typeof auction.isExpired === "function" && auction.isExpired();
      return isExpired && currentBid === 0;
    }
    return state === "" || state === "inactive" || state === "none" || state === "expired";
  }
  function mergeInventoryWithTransferList(storage, unassigned, club, transfer, consumedIds) {
    const isAlive = (p) => !(consumedIds && p.id > 0 && consumedIds.has(p.id));
    const liveStorage = storage.filter(isAlive);
    const liveUnassigned = unassigned.filter(isAlive);
    const liveClub = club.filter(isAlive);
    const liveTransfer = transfer.filter(isAlive);
    const tlCountByDefId = /* @__PURE__ */ new Map();
    const firstTlByDefId = /* @__PURE__ */ new Map();
    for (const t of liveTransfer) {
      const defId = t.definitionId || t.id;
      tlCountByDefId.set(defId, (tlCountByDefId.get(defId) ?? 0) + 1);
      if (!firstTlByDefId.has(defId)) {
        firstTlByDefId.set(defId, t);
      }
    }
    const clubDefIds = /* @__PURE__ */ new Set();
    const annotatedClub = liveClub.map((c) => {
      const defId = c.definitionId || c.id;
      clubDefIds.add(defId);
      const dupCount = tlCountByDefId.get(defId) ?? 0;
      if (dupCount > 0) {
        return {
          ...c,
          isTransferList: false,
          hasTransferListDuplicate: true,
          transferListDupCount: dupCount
        };
      }
      if (c.hasTransferListDuplicate || c.transferListDupCount) {
        return {
          ...c,
          isTransferList: false,
          hasTransferListDuplicate: void 0,
          transferListDupCount: void 0
        };
      }
      return c;
    });
    const directTransfer = [];
    for (const [defId, tlItem] of firstTlByDefId.entries()) {
      if (clubDefIds.has(defId)) continue;
      const count = tlCountByDefId.get(defId) ?? 1;
      directTransfer.push({
        ...tlItem,
        isTransferList: true,
        isStorage: false,
        isUnassigned: false,
        isTradeable: true,
        hasTransferListDuplicate: void 0,
        transferListDupCount: count > 1 ? count : void 0,
        sourceTag: "TL"
      });
    }
    const seen = /* @__PURE__ */ new Set();
    const all = [];
    for (const item of [...directTransfer, ...liveStorage, ...liveUnassigned, ...annotatedClub]) {
      if (item.id > 0) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
      }
      all.push(item);
    }
    return all;
  }
  function normalizeEAItem(raw, scopeFlags = {}) {
    const pw = getPageWindow();
    let chemUtil = null;
    try {
      if (pw.UTSquadChemCalculatorUtils && pw.services?.Chemistry) {
        chemUtil = new pw.UTSquadChemCalculatorUtils();
        chemUtil.chemService = pw.services.Chemistry;
        chemUtil.teamConfigRepo = pw.repositories?.TeamConfig;
      }
    } catch {
      chemUtil = null;
    }
    const meta = raw?._metaData ?? {};
    const id = Number(raw?.id ?? meta?.id ?? 0);
    const definitionId = Number(raw?.definitionId ?? raw?.resourceId ?? id);
    const baseId = Number(raw?.databaseId ?? meta?.databaseId ?? raw?.baseId ?? meta?.baseId) || definitionId & 16777215 || definitionId;
    const rating = Number(raw?.rating ?? raw?._rating ?? 75);
    let ratingTier = rating <= 64 ? 1 : rating <= 74 ? 2 : 3;
    const eaTier = safeCall(raw, "getTier");
    if (typeof eaTier === "number" && eaTier >= 1 && eaTier <= 3) {
      ratingTier = eaTier;
    }
    const name = raw?._staticData?.name || raw?._staticData?.knownAs || meta?.name || raw?.name || `Player #${definitionId}`;
    const rawPos = raw?.preferredPosition ?? meta?.preferredPosition ?? raw?.position ?? raw?.possiblePositions?.[0] ?? "CM";
    const preferredPosition = normalizePositionCode(rawPos);
    const posCandidates = [];
    const pushPosList = (src) => {
      if (Array.isArray(src)) {
        for (const p of src) posCandidates.push(p);
      }
    };
    pushPosList(raw?.possiblePositions);
    pushPosList(safeCall(raw, "getPossiblePositions"));
    pushPosList(raw?.alternatePositions);
    pushPosList(raw?._staticData?.possiblePositions);
    pushPosList(meta?.possiblePositions);
    pushPosList(raw?.positions);
    const possiblePositions = Array.from(
      new Set(
        [preferredPosition, ...posCandidates.map(normalizePositionCode)].filter(
          (pos) => Boolean(pos) && pos !== "BRICK"
        )
      )
    );
    const teamId = Number(raw?.teamId ?? meta?.teamId ?? 0);
    let normalizedClubId = teamId;
    try {
      const linked = safeCall(pw.repositories?.TeamConfig, "getLinkedTeam", teamId) ?? safeCall(chemUtil, "normalizeClubId", teamId);
      if (typeof linked === "number" && Number.isFinite(linked) && linked > 0) {
        normalizedClubId = linked;
      }
    } catch {
      normalizedClubId = teamId;
    }
    const leagueId = Number(raw?.leagueId ?? meta?.leagueId ?? 0);
    const nationId = Number(raw?.nationId ?? meta?.nationId ?? 0);
    const rarityId = Number(raw?.rareflag ?? meta?.rareflag ?? 0);
    let rarityName;
    try {
      const locKey = `item.raretype${rarityId}`;
      const localized = safeCall(pw.services?.Localization, "localize", locKey);
      if (typeof localized === "string" && localized.trim() && !localized.startsWith("*") && localized !== locKey) {
        rarityName = localized.trim();
      }
    } catch {
      rarityName = void 0;
    }
    const groups = Array.isArray(raw?.groups) && raw.groups.length > 0 ? raw.groups.map(Number) : [0];
    const maxChem = Number(raw?.maxChem ?? (leagueId === 2118 ? 3 : 0));
    const isIcon = safeCall(raw, "isLegend") === true || leagueId === 2118 || normalizedClubId === 0 && maxChem === 3;
    const isHero = !isIcon && (safeCall(raw, "isLeagueHeroItem") === true || maxChem === 3 && (groups.includes(72) || rarityId === 72));
    let isTradeable = true;
    if (raw?.untradeable === true || safeCall(raw, "isUntradeable") === true || raw?.tradable === false || safeCall(raw, "isTradeable") === false) {
      isTradeable = false;
    } else if (typeof raw?.tradable === "boolean") {
      isTradeable = raw.tradable;
    } else if (typeof raw?.isTradeable === "function") {
      isTradeable = Boolean(safeCall(raw, "isTradeable"));
    } else if (typeof raw?.untradeable === "boolean") {
      isTradeable = !raw.untradeable;
    }
    const isDuplicate = typeof raw?.isDuplicate === "function" ? Boolean(safeCall(raw, "isDuplicate")) : Boolean((Number(raw?.duplicateId) || 0) > 0 || raw?.isDuplicate === true);
    const isStorage = Boolean(scopeFlags.isStorage || raw?.isStorage === true || raw?.pile === 11);
    if (isStorage) isTradeable = false;
    const isUnassigned = Boolean(scopeFlags.isUnassigned || raw?.isUnassigned === true || raw?.pile === 6);
    const isTransferList = Boolean(
      !isStorage && !isUnassigned && (scopeFlags.isTransferList || raw?.isTransferList === true || raw?.pile === 5)
    );
    if (isTransferList) isTradeable = true;
    const isLimitedUse = safeCall(raw, "isLimitedUse") === true;
    const isTimeLimited = safeCall(raw, "isTimeLimited") === true;
    const isLoanedFlag = safeCall(raw, "isLoaned") === true || raw?.isLoan === true || typeof raw?.loan === "number" && raw.loan >= 0;
    const rawLoans = typeof raw?.loans === "number" ? raw.loans : -1;
    const loans = rawLoans >= 0 ? rawLoans : isLimitedUse || isLoanedFlag ? 1 : -1;
    const isAcademy = safeCall(raw, "isEnrolledInAcademy") === true;
    const inSquad = !isStorage && !isUnassigned && !isTransferList && (safeCall(raw, "isInSquad") === true || raw?.inSquad === true || raw?.isInSquad === true || typeof raw?.squadId === "number" && raw.squadId > 0 || Array.isArray(raw?.squads) && raw.squads.length > 0);
    const isFirstOwner = Number(raw?.owners) === 1;
    const concept = Boolean(raw?.concept);
    const holographic = detectHolographic(raw);
    const quality = detectQuality(raw);
    const isSpecial = quality === "special";
    const sourceTag = detectSourceTag(raw, {
      isTradeable,
      isDuplicate,
      isStorage,
      isTransferList,
      holographic
    });
    const attrs = Array.isArray(raw?.attributes) ? raw.attributes.map((a) => Number(a?.value ?? a ?? 70)) : Array.isArray(meta?.attributes) ? meta.attributes.map((a) => Number(a ?? 70)) : [rating, rating, rating, rating, rating, rating];
    const rawPlayStylePlus = Array.isArray(raw?.playStylePlus) ? raw.playStylePlus : Array.isArray(raw?.playStylesPlus) ? raw.playStylesPlus : [];
    const playStylesPlusCount = rawPlayStylePlus.length > 0 ? rawPlayStylePlus.length : Number(meta?.playStylesPlusCount ?? 0);
    const playStylePlusNames = rawPlayStylePlus.map((ps) => {
      if (typeof ps === "string" && ps.trim()) return ps.trim();
      if (ps && typeof ps === "object") {
        const nm = ps.name ?? ps.label ?? ps.title;
        if (typeof nm === "string" && nm.trim()) return nm.trim();
      }
      return "";
    }).filter(Boolean);
    const rawPlayStyles = Array.isArray(raw?.playStyles) ? raw.playStyles : Array.isArray(raw?.traits) ? raw.traits : [];
    const playStylesCount = rawPlayStyles.length > 0 ? rawPlayStyles.length : typeof meta?.playStylesCount === "number" ? meta.playStylesCount : void 0;
    const rawRelist = raw?.timesListed ?? raw?.relistCount ?? raw?._auction?.timesListed ?? raw?.auction?.timesListed ?? raw?.tradeState?.timesListed;
    const relistCount = typeof rawRelist === "number" && Number.isFinite(rawRelist) && rawRelist > 0 ? Math.round(rawRelist) : void 0;
    const rawBought = Number(raw?.lastSalePrice ?? raw?._lastSalePrice ?? 0);
    const boughtFor = Number.isFinite(rawBought) && rawBought > 0 ? Math.round(rawBought) : void 0;
    const rawOwners = Number(raw?.owners ?? 0);
    const owners = Number.isFinite(rawOwners) && rawOwners > 0 ? Math.round(rawOwners) : void 0;
    const sbsScore = typeof raw?.sbsScore === "number" ? raw.sbsScore : typeof raw?.sbcScore === "number" ? raw.sbcScore : typeof raw?.streamlinedScore === "number" ? raw.streamlinedScore : void 0;
    return {
      id,
      definitionId,
      baseId,
      name,
      rating,
      ratingTier,
      quality,
      rarityId,
      rarityName,
      groups,
      isSpecial,
      holographic,
      preferredPosition,
      possiblePositions,
      teamId,
      normalizedClubId,
      leagueId,
      nationId,
      isIcon,
      isHero,
      isTradeable,
      isFirstOwner,
      isDuplicate,
      isStorage,
      isUnassigned,
      isTransferList: isTransferList || void 0,
      relistCount,
      boughtFor,
      owners,
      playStylePlusNames: playStylePlusNames.length > 0 ? playStylePlusNames : void 0,
      inSquad: inSquad || void 0,
      isAcademy,
      concept,
      loans,
      isTimeLimited,
      sourceTag,
      marketPrice: typeof raw?.marketPrice === "number" ? raw.marketPrice : null,
      eaStreamlinedScore: sbsScore,
      stats: {
        pace: attrs[0] ?? rating,
        shooting: attrs[1] ?? rating,
        passing: attrs[2] ?? rating,
        dribbling: attrs[3] ?? rating,
        defending: attrs[4] ?? rating,
        physicality: attrs[5] ?? rating,
        skillMoves: Number(raw?.skillMoves ?? meta?.skillMoves ?? 3),
        weakFoot: Number(raw?.weakFoot ?? meta?.weakFoot ?? 3),
        playStylesPlusCount,
        playStylesCount
      },
      rawRef: raw
    };
  }
  function tryLocalizeKey(pw, key) {
    if (!key) return void 0;
    try {
      const val = safeCall(pw?.services?.Localization, "localize", key);
      if (typeof val === "string") {
        const trimmed = val.trim();
        if (trimmed && !trimmed.startsWith("*") && trimmed !== key) {
          return trimmed;
        }
      }
    } catch {
    }
    return void 0;
  }
  function extractEAAwards(rawAwards, pw = getPageWindow(), defaultGroupReward = false) {
    const list = Array.isArray(rawAwards) ? rawAwards : Array.isArray(rawAwards?.awards) ? rawAwards.awards : [];
    if (list.length === 0) return [];
    const out = [];
    for (const aw of list) {
      if (!aw || typeof aw !== "object") continue;
      const isGroupReward = Boolean(aw.isGroupReward ?? defaultGroupReward);
      const rawItem = safeCall(aw, "getItem") ?? aw.item ?? aw._item;
      const isUntradeable = Boolean(
        aw.isUntradable === true || aw.isUntradeable === true || aw.untradable === true || aw.untradeable === true || rawItem?.untradeable === true || safeCall(rawItem, "isUntradeable") === true
      );
      const isTradeable = aw.isTradeable === true || aw.tradable === true ? true : !isUntradeable;
      if (rawItem && Number(rawItem.definitionId ?? rawItem.resourceId ?? rawItem.id ?? 0) > 0 && (typeof rawItem.isPlayer !== "function" || safeCall(rawItem, "isPlayer") !== false)) {
        const rewardPlayer = normalizeEAItem(rawItem);
        out.push({
          kind: "player",
          label: `${rewardPlayer.name} (${rewardPlayer.rating})`,
          isTradeable,
          isGroupReward,
          rewardPlayer,
          minRating: rewardPlayer.rating,
          playerCount: 1
        });
        continue;
      }
      const typeStr = String(aw.type ?? aw.awardType ?? "").toLowerCase();
      const numericVal = Number(aw.value ?? aw.packId ?? aw.count ?? 0);
      if (typeStr.includes("coin") && Number.isFinite(numericVal) && numericVal > 0) {
        out.push({
          kind: "coins",
          label: `${numericVal} Coins`,
          isTradeable: true,
          isGroupReward,
          estimatedValue: numericVal
        });
        continue;
      }
      let label = typeof aw.packName === "string" && aw.packName.trim() || typeof aw.name === "string" && aw.name.trim() || typeof aw.title === "string" && aw.title.trim() || typeof aw.description === "string" && aw.description.trim() || typeof aw._packName === "string" && aw._packName.trim() || typeof aw.pack?.packName === "string" && aw.pack.packName.trim() || typeof aw.pack?.name === "string" && aw.pack.name.trim() || "";
      if (!label && Number.isFinite(numericVal) && numericVal > 0) {
        label = tryLocalizeKey(pw, `pack.name.${numericVal}`) || tryLocalizeKey(pw, `store.pack.${numericVal}.name`) || tryLocalizeKey(pw, `pack.${numericVal}`) || "";
      }
      const kind = /pick|選/i.test(label) || typeStr.includes("pick") ? "pick" : typeStr.includes("pack") || aw.pack || aw.packName || label ? "pack" : "unknown";
      out.push({
        kind,
        label: label || "\u734E\u52F5\u5305",
        isTradeable,
        isGroupReward
      });
    }
    return out;
  }
  function normalizeEASBCSet(rawSet, pw = getPageWindow()) {
    const rawChallenges = safeCall(rawSet, "getChallenges") ?? rawSet?.challenges;
    const challengeList = Array.isArray(rawChallenges) ? rawChallenges : [];
    const challengesCount = Math.max(
      1,
      Number(rawSet?.challengesCount ?? (challengeList.length || 1))
    );
    const challengesCompletedCount = Math.max(
      0,
      Number(rawSet?.challengesCompletedCount ?? 0)
    );
    const repeatabilityMode = rawSet?.repeatabilityMode;
    const repeatable = Boolean(
      rawSet?.repeatable || typeof repeatabilityMode === "string" && repeatabilityMode.toUpperCase() !== "NON_REPEATABLE" && repeatabilityMode.toUpperCase() !== "NONE" || typeof repeatabilityMode === "number" && repeatabilityMode > 0
    );
    const timesCompleted = Math.max(0, Number(rawSet?.timesCompleted ?? 0));
    const endTimeNum = Number(rawSet?.endTime ?? 0);
    const endTime = Number.isFinite(endTimeNum) && endTimeNum > 0 ? endTimeNum : void 0;
    const isCompleted = Boolean(
      safeCall(rawSet, "isCompleted") ?? rawSet?.completed ?? (challengesCompletedCount >= challengesCount && !repeatable)
    );
    let requiresTotw = false;
    for (const ch of challengeList) {
      const reqs = ch?.eligibilityRequirements;
      if (!Array.isArray(reqs)) continue;
      for (const el of reqs) {
        const parsed = parseEAEligibilityRequirement(el, pw?.SBCEligibilityKey, pw?.SBCEligibilityScope);
        if (!parsed) continue;
        if (parsed.requirementKey === "PLAYER_RARITY" && parsed.eligibilityValues.some((v) => Number(v) === 3) || parsed.terms?.some(
          (t) => t.requirementKey === "PLAYER_RARITY" && t.eligibilityValues.some((v) => Number(v) === 3)
        ) || parsed.label && /\b(totw|team of the week|in-?form)\b|週黑|每週最佳/i.test(parsed.label)) {
          requiresTotw = true;
          break;
        }
      }
      if (requiresTotw) break;
    }
    const awards = extractEAAwards(safeCall(rawSet, "getAwards") ?? rawSet?.awards, pw, true);
    const estCostNum = Number(rawSet?.estimatedTotalCost);
    const rawImageId = rawSet?.setImageId ?? rawSet?.imageId;
    const imageId = typeof rawImageId === "string" && rawImageId.trim() ? rawImageId.trim() : void 0;
    return {
      id: String(rawSet?.id ?? rawSet?.setId ?? ""),
      name: String(rawSet?.name ?? rawSet?.title ?? "").trim() || "SBC",
      imageId,
      description: typeof rawSet?.description === "string" && rawSet.description.trim() ? rawSet.description.trim() : void 0,
      challengesCount,
      challengesCompletedCount,
      repeatable,
      timesCompleted,
      endTime,
      isCompleted,
      requiresTotw: requiresTotw || void 0,
      awards,
      estimatedTotalCost: Number.isFinite(estCostNum) && estCostNum > 0 ? estCostNum : void 0
    };
  }
  function observeAsPromise(observable, timeoutMs = 12e3) {
    if (!observable) return Promise.resolve({ success: false });
    if (typeof observable.observe !== "function" && typeof observable.then === "function") {
      return new Promise((resolve) => {
        let settled = false;
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          resolve({ success: false, status: 408 });
        }, timeoutMs);
        observable.then(
          (res) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(res ?? { success: true });
          },
          () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve({ success: false });
          }
        );
      });
    }
    return new Promise((resolve) => {
      let settled = false;
      const token = {};
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          observable.unobserve?.(token);
        } catch {
        }
        resolve({ success: false, status: 408 });
      }, timeoutMs);
      try {
        observable.observe(token, (_sender, response) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          try {
            observable.unobserve?.(token);
          } catch {
          }
          resolve(response);
        });
      } catch {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve({ success: false });
        }
      }
    });
  }
  var SQUAD_CACHE_TTL_MS = 10 * 60 * 1e3;
  function isClubSquadUrl(urlRaw) {
    const url = String(urlRaw || "");
    if (!url || /(?:^|\/)(?:sbs|sbc)(?:\/|\?|$)/i.test(url)) {
      return { matched: false };
    }
    if (/(?:^|\/)squad\/list(?:\?|$)/i.test(url)) {
      return { matched: true, isList: true };
    }
    if (/(?:^|\/)squad\/active(?:\?|$)/i.test(url)) {
      return { matched: true, squadId: "active" };
    }
    const idMatch = url.match(/(?:^|\/)squad\/(\d+)(?:\?|$)/i);
    if (idMatch) {
      return { matched: true, squadId: idMatch[1] };
    }
    return { matched: false };
  }
  function isLikelySBCSquadObj(sq) {
    if (!sq || typeof sq !== "object") return false;
    if (sq.isSBC === true || sq._isSBC === true) return true;
    const typ = String(sq.type ?? sq.squadType ?? sq._type ?? "").toLowerCase();
    if (typ.includes("sbc") || typ.includes("sbs") || typ.includes("draft")) return true;
    const clsName = String(sq.className ?? sq.constructor?.name ?? "");
    if (/SBC|Draft/i.test(clsName)) return true;
    return false;
  }
  function extractPlayerIdsFromSquadObj(squad, outIds) {
    if (!squad || typeof squad !== "object" || isLikelySBCSquadObj(squad)) return 0;
    const before = outIds.size;
    const slotArrays = [];
    const pushArr = (v) => {
      if (Array.isArray(v) && v.length > 0) slotArrays.push(v);
    };
    pushArr(safeCall(squad, "getAllPlayers"));
    pushArr(safeCall(squad, "getPlayers"));
    pushArr(safeCall(squad, "getFieldAndSubPlayers"));
    pushArr(safeCall(squad, "getFieldPlayers"));
    pushArr(safeCall(squad, "getSubs"));
    pushArr(safeCall(squad, "getSubPlayers"));
    pushArr(safeCall(squad, "getBench"));
    pushArr(safeCall(squad, "getReserves"));
    pushArr(safeCall(squad, "getReservePlayers"));
    pushArr(squad.players);
    pushArr(squad._players);
    pushArr(squad.subs);
    pushArr(squad._subs);
    pushArr(squad.bench);
    pushArr(squad._bench);
    pushArr(squad.reserves);
    pushArr(squad._reserves);
    pushArr(squad.slots);
    pushArr(squad._slots);
    for (const arr of slotArrays) {
      for (const slot of arr) {
        if (!slot || typeof slot !== "object") continue;
        const item = safeCall(slot, "getItem") ?? slot.item ?? slot._item ?? slot.itemData ?? slot;
        if (!item || typeof item !== "object") continue;
        if (item.isBrick === true || item.concept === true || safeCall(item, "isConcept") === true) {
          continue;
        }
        if (item.itemType === "manager" || item.type === "manager" || safeCall(item, "isManager") === true || typeof item.isPlayer === "function" && safeCall(item, "isPlayer") === false) {
          continue;
        }
        const id = Number(
          item.id ?? item._id ?? safeCall(item, "getId") ?? slot.itemId ?? slot._itemId ?? 0
        );
        if (Number.isFinite(id) && id > 0) {
          outIds.add(id);
        }
      }
    }
    return outIds.size - before;
  }
  function getCapturedSquadStore(pw) {
    if (!(pw.__FC27E_CAPTURED_SQUADS__ instanceof Map)) {
      pw.__FC27E_CAPTURED_SQUADS__ = /* @__PURE__ */ new Map();
    }
    if (!(pw.__FC27E_KNOWN_SQUAD_IDS__ instanceof Set)) {
      pw.__FC27E_KNOWN_SQUAD_IDS__ = /* @__PURE__ */ new Set();
    }
    return {
      bySquadId: pw.__FC27E_CAPTURED_SQUADS__,
      knownIds: pw.__FC27E_KNOWN_SQUAD_IDS__
    };
  }
  function captureSquadsFromPayload(pw, rawPayload, opts) {
    let payload = rawPayload;
    if (typeof payload === "string") {
      const trimmed = payload.trim();
      if (!trimmed || trimmed[0] !== "{" && trimmed[0] !== "[") return 0;
      try {
        payload = JSON.parse(trimmed);
      } catch {
        return 0;
      }
    }
    if (!payload || typeof payload !== "object") return 0;
    const store = getCapturedSquadStore(pw);
    const squadEntries = [];
    if (Array.isArray(payload)) {
      squadEntries.push(...payload);
    } else if (Array.isArray(payload.squad)) {
      squadEntries.push(...payload.squad);
    } else if (Array.isArray(payload.squads)) {
      squadEntries.push(...payload.squads);
    } else if (payload.squad && typeof payload.squad === "object") {
      squadEntries.push(payload.squad);
    } else if (Array.isArray(payload.players) || Array.isArray(payload._players) || typeof payload.getPlayers === "function" || typeof payload.getAllPlayers === "function" || Number(payload.id) > 0 && typeof payload.squadName === "string") {
      squadEntries.push(payload);
    }
    let totalIdsCaptured = 0;
    const seenKeys = /* @__PURE__ */ new Set();
    for (const sq of squadEntries) {
      if (!sq || typeof sq !== "object" || isLikelySBCSquadObj(sq)) continue;
      const rawId = Number(sq.id ?? sq.squadId ?? opts?.explicitSquadId ?? 0);
      const key = Number.isFinite(rawId) && rawId > 0 ? String(rawId) : opts?.explicitSquadId || (typeof sq.squadName === "string" && sq.squadName ? `name:${sq.squadName}` : "");
      if (!key) continue;
      if (Number.isFinite(rawId) && rawId > 0) {
        store.knownIds.add(rawId);
      }
      seenKeys.add(key);
      const extracted = /* @__PURE__ */ new Set();
      extractPlayerIdsFromSquadObj(sq, extracted);
      const hasPlayerArrays = Array.isArray(sq.players) || Array.isArray(sq._players) || Array.isArray(sq.subs) || Array.isArray(sq.reserves) || typeof sq.getAllPlayers === "function" || typeof sq.getPlayers === "function";
      if (extracted.size > 0 || hasPlayerArrays && opts?.markDirty) {
        store.bySquadId.set(key, extracted);
        totalIdsCaptured += extracted.size;
      }
    }
    if (opts?.pruneMissing && seenKeys.size > 0) {
      for (const existingKey of Array.from(store.bySquadId.keys())) {
        if (existingKey !== "active" && !seenKeys.has(existingKey)) {
          store.bySquadId.delete(existingKey);
        }
      }
    }
    if (opts?.markDirty) {
      pw.__FC27E_SQUADS_DIRTY_AT__ = Date.now();
    }
    return totalIdsCaptured;
  }
  function isSquadLikeEntity(obj) {
    if (!obj || typeof obj !== "object" || isLikelySBCSquadObj(obj)) return false;
    return typeof obj.getAllPlayers === "function" || typeof obj.getPlayers === "function" || typeof obj.getFieldPlayers === "function" || Array.isArray(obj.players) || Array.isArray(obj._players) || Number(obj.id ?? obj.squadId ?? 0) > 0 && (typeof obj.squadName === "string" || typeof obj.formation === "string");
  }
  function collectSquadEntitiesFromContainer(container, outSquads, visited, depth = 0) {
    if (!container || typeof container !== "object" || depth > 3 || visited.has(container)) return;
    visited.add(container);
    if (isSquadLikeEntity(container)) {
      outSquads.add(container);
      return;
    }
    if (Array.isArray(container)) {
      for (const item of container) {
        collectSquadEntitiesFromContainer(item, outSquads, visited, depth + 1);
      }
      return;
    }
    if (container instanceof Map || container instanceof Set) {
      container.forEach((v) => {
        collectSquadEntitiesFromContainer(v, outSquads, visited, depth + 1);
      });
      return;
    }
    if (typeof container.values === "function") {
      try {
        const vals = container.values();
        if (Array.isArray(vals)) {
          for (const v of vals) collectSquadEntitiesFromContainer(v, outSquads, visited, depth + 1);
        } else if (vals && typeof vals[Symbol.iterator] === "function") {
          for (const v of vals) collectSquadEntitiesFromContainer(v, outSquads, visited, depth + 1);
        }
      } catch {
      }
    } else if (typeof container.forEach === "function") {
      try {
        container.forEach((v) => {
          collectSquadEntitiesFromContainer(v, outSquads, visited, depth + 1);
        });
      } catch {
      }
    }
    for (const prop of ["_collection", "_map", "items", "squads", "_squads"]) {
      const child = container[prop];
      if (child && typeof child === "object") {
        collectSquadEntitiesFromContainer(child, outSquads, visited, depth + 1);
      }
    }
    if (Object.getPrototypeOf(container) === Object.prototype) {
      const vals = Object.values(container);
      if (vals.length <= 64) {
        for (const v of vals) {
          if (v && typeof v === "object") {
            collectSquadEntitiesFromContainer(v, outSquads, visited, depth + 1);
          }
        }
      }
    }
  }
  function collectSquadPlayerIdsFromMemory(pw) {
    const ids = /* @__PURE__ */ new Set();
    const squads = /* @__PURE__ */ new Set();
    const visited = /* @__PURE__ */ new Set();
    const store = getCapturedSquadStore(pw);
    const knownSquadIds = new Set(store.knownIds);
    const persona = safeCall(safeCall(pw.services?.User, "getUser"), "getSelectedPersona");
    const personaId = Number(persona?.id ?? persona?._id ?? 0);
    const svcSquad = pw.services?.Squad;
    const repoSquad = pw.repositories?.Squad;
    let activeSquadId = null;
    const rawActiveRef = svcSquad?.activeSquad ?? svcSquad?._activeSquad ?? safeCall(svcSquad, "getActiveSquad") ?? safeCall(repoSquad, "getActiveSquad");
    if (typeof rawActiveRef === "number" && rawActiveRef > 0) {
      activeSquadId = rawActiveRef;
    } else if (typeof rawActiveRef === "string" && /^\d+$/.test(rawActiveRef)) {
      activeSquadId = Number(rawActiveRef);
    } else if (rawActiveRef && typeof rawActiveRef === "object") {
      const aid = Number(rawActiveRef.id ?? rawActiveRef.squadId ?? 0);
      if (aid > 0) activeSquadId = aid;
    }
    if (activeSquadId) knownSquadIds.add(activeSquadId);
    const roots = [
      safeCall(repoSquad, "getSquads"),
      safeCall(repoSquad, "getAll"),
      safeCall(repoSquad, "getActiveSquad"),
      persona ? safeCall(repoSquad?.squads, "get", persona) : null,
      personaId > 0 ? safeCall(repoSquad?.squads, "get", personaId) : null,
      personaId > 0 ? safeCall(repoSquad?.squads, "get", String(personaId)) : null,
      persona ? safeCall(repoSquad, "get", persona) : null,
      personaId > 0 ? safeCall(repoSquad, "get", personaId) : null,
      repoSquad?.squads,
      repoSquad?._squads,
      repoSquad?.activeSquad,
      repoSquad?._activeSquad,
      safeCall(svcSquad, "getSquads"),
      safeCall(svcSquad, "getActiveSquad"),
      svcSquad?.activeSquad,
      svcSquad?._activeSquad,
      svcSquad?.squads,
      svcSquad?._squads,
      safeCall(persona, "getActiveSquad"),
      persona?.activeSquad,
      persona?.squads
    ];
    for (const r of roots) {
      if (r && typeof r === "object") {
        collectSquadEntitiesFromContainer(r, squads, visited, 0);
      }
    }
    const loadedSquadIds = /* @__PURE__ */ new Set();
    let loadedSquadCount = 0;
    for (const sq of squads) {
      const sqId = Number(sq?.id ?? sq?.squadId ?? 0);
      if (Number.isFinite(sqId) && sqId > 0) {
        knownSquadIds.add(sqId);
      }
      const localIds = /* @__PURE__ */ new Set();
      extractPlayerIdsFromSquadObj(sq, localIds);
      if (localIds.size > 0) {
        loadedSquadCount += 1;
        if (sqId > 0) {
          loadedSquadIds.add(sqId);
          store.bySquadId.set(String(sqId), localIds);
        }
        localIds.forEach((id) => ids.add(id));
      }
    }
    store.bySquadId.forEach((set, key) => {
      const numId = Number(key);
      if (Number.isFinite(numId) && numId > 0) {
        knownSquadIds.add(numId);
      }
      if (set.size > 0) {
        if (Number.isFinite(numId) && numId > 0) {
          if (!loadedSquadIds.has(numId)) loadedSquadCount += 1;
          loadedSquadIds.add(numId);
        }
        set.forEach((id) => ids.add(id));
      }
    });
    const unloadedSquadIds = [];
    if (activeSquadId && !loadedSquadIds.has(activeSquadId)) {
      unloadedSquadIds.push(activeSquadId);
    }
    knownSquadIds.forEach((sqId) => {
      if (sqId > 0 && !loadedSquadIds.has(sqId) && sqId !== activeSquadId) {
        unloadedSquadIds.push(sqId);
      }
    });
    return { ids, knownSquadIds, unloadedSquadIds, activeSquadId, loadedSquadCount };
  }
  var RealEABridge = class {
    constructor() {
      __publicField(this, "isMock", false);
      __publicField(this, "clubCache", null);
      __publicField(this, "storageCache", null);
      __publicField(this, "unassignedCache", null);
      __publicField(this, "transferCache", null);
      __publicField(this, "squadIdsCache", null);
      __publicField(this, "inFlightSquadIds", null);
      __publicField(this, "lastUnassignedNonPlayerRaws", []);
      __publicField(this, "consumedItemIds", /* @__PURE__ */ new Set());
      __publicField(this, "cacheGeneration", 0);
      __publicField(this, "clubGen", 0);
      __publicField(this, "storageGen", 0);
      __publicField(this, "unassignedGen", 0);
      __publicField(this, "transferGen", 0);
      __publicField(this, "inFlightInventory", null);
    }
    hasWarmInventoryCache() {
      const now = Date.now();
      return Boolean(
        this.clubCache && this.clubCache.items.length > 0 && now - this.clubCache.fetchedAt < CLUB_CACHE_TTL_MS && this.storageCache && now - this.storageCache.fetchedAt < STORAGE_CACHE_TTL_MS
      );
    }
    hasAllInventoryScopesWarm() {
      const now = Date.now();
      return Boolean(
        this.clubCache && this.clubCache.items.length > 0 && now - this.clubCache.fetchedAt < CLUB_CACHE_TTL_MS && this.storageCache && now - this.storageCache.fetchedAt < STORAGE_CACHE_TTL_MS && this.unassignedCache && now - this.unassignedCache.fetchedAt < UNASSIGNED_CACHE_TTL_MS && this.transferCache && now - this.transferCache.fetchedAt < TRANSFER_CACHE_TTL_MS
      );
    }
    /**
     * Returns a merged inventory snapshot purely from warm in-memory caches (0 network calls).
     * Available whenever Club & Storage caches are warm, even if Unassigned or Transfer was invalidated.
     */
    getCachedInventorySnapshot() {
      if (!this.hasWarmInventoryCache() || !this.clubCache || !this.storageCache) {
        return null;
      }
      const now = Date.now();
      const unassignedItems = this.unassignedCache && now - this.unassignedCache.fetchedAt < UNASSIGNED_CACHE_TTL_MS ? this.unassignedCache.items : [];
      const transferItems = this.transferCache && now - this.transferCache.fetchedAt < TRANSFER_CACHE_TTL_MS ? this.transferCache.items : [];
      return mergeInventoryWithTransferList(
        this.storageCache.items,
        unassignedItems,
        this.clubCache.items,
        transferItems,
        this.consumedItemIds
      );
    }
    getCachedScopeCounts() {
      const now = Date.now();
      const liveCount = (cache, ttl) => {
        if (!cache || now - cache.fetchedAt >= ttl) return null;
        return cache.items.filter((p) => !this.consumedItemIds.has(p.id));
      };
      const club = liveCount(this.clubCache, CLUB_CACHE_TTL_MS);
      const storage = liveCount(this.storageCache, STORAGE_CACHE_TTL_MS);
      const unassigned = liveCount(this.unassignedCache, UNASSIGNED_CACHE_TTL_MS);
      const transfer = liveCount(this.transferCache, TRANSFER_CACHE_TTL_MS);
      return {
        club: club ? club.length : null,
        storage: storage ? storage.length : null,
        storageMax: 100,
        unassigned: unassigned ? unassigned.length : null,
        unassignedDuplicates: unassigned ? unassigned.filter((i) => i.isDuplicate).length : null,
        transferIdle: transfer ? transfer.length : null,
        clubAgeMs: club && this.clubCache ? Math.max(0, now - this.clubCache.fetchedAt) : null
      };
    }
    invalidateCache(scopes) {
      const target = scopes && scopes.length > 0 ? new Set(scopes) : null;
      const all = !target;
      this.cacheGeneration += 1;
      if (all || target?.has("club")) {
        this.clubGen += 1;
        this.clubCache = null;
        this.squadIdsCache = null;
        this.inFlightSquadIds = null;
      }
      if (all || target?.has("storage")) {
        this.storageGen += 1;
        this.storageCache = null;
      }
      if (all || target?.has("unassigned")) {
        this.unassignedGen += 1;
        this.unassignedCache = null;
      }
      if (all || target?.has("transfer")) {
        this.transferGen += 1;
        this.transferCache = null;
      }
      this.inFlightInventory = null;
    }
    removeItemsFromCache(ids, permanent = true) {
      if (!ids || ids.length === 0) return;
      const idSet = new Set(ids.filter((n) => Number.isFinite(n) && n > 0));
      if (idSet.size === 0) return;
      if (permanent) {
        for (const id of idSet) {
          this.consumedItemIds.add(id);
        }
      }
      if (this.clubCache) {
        this.clubCache = {
          ...this.clubCache,
          items: this.clubCache.items.filter((p) => !idSet.has(p.id))
        };
      }
      if (this.storageCache) {
        this.storageCache = {
          ...this.storageCache,
          items: this.storageCache.items.filter((p) => !idSet.has(p.id))
        };
      }
      if (this.unassignedCache) {
        this.unassignedCache = {
          ...this.unassignedCache,
          items: this.unassignedCache.items.filter((p) => !idSet.has(p.id))
        };
      }
      if (this.transferCache) {
        this.transferCache = {
          ...this.transferCache,
          items: this.transferCache.items.filter((p) => !idSet.has(p.id))
        };
      }
    }
    /**
     * Incrementally patches local caches when cards move between Unassigned / Club / Storage / Transfer
     * so we never have to re-scan 20-45 pages of Club after organizing packs or moving duplicates.
     */
    applyLocalMoveToCache(items, destination) {
      const valid = items.filter((it) => it && Number.isFinite(it.id) && it.id > 0);
      if (valid.length === 0) return;
      const idSet = new Set(valid.map((it) => it.id));
      if (destination === "club" || destination === "storage" || destination === "transfer") {
        for (const id of idSet) {
          this.consumedItemIds.delete(id);
        }
      }
      if (this.unassignedCache) {
        this.unassignedCache = {
          ...this.unassignedCache,
          items: this.unassignedCache.items.filter((p) => !idSet.has(p.id)),
          fetchedAt: Date.now()
        };
      }
      if (this.clubCache) {
        if (destination === "club") {
          const incomingNonLoanDefs = new Set(
            valid.filter((it) => it.loans < 0 && it.definitionId > 0).map((it) => it.definitionId)
          );
          const remaining = this.clubCache.items.filter(
            (p) => !idSet.has(p.id) && !(p.loans < 0 && incomingNonLoanDefs.has(p.definitionId))
          );
          const movedToClub = valid.map((it) => ({
            ...it,
            isStorage: false,
            isUnassigned: false,
            isTransferList: false,
            isDuplicate: false,
            sourceTag: it.sourceTag === "STO" || it.sourceTag === "DUP" || it.sourceTag === "TL" ? it.isTradeable ? "TRD" : "UT" : it.sourceTag
          }));
          this.clubCache = {
            items: [...remaining, ...movedToClub],
            fetchedAt: Date.now()
          };
        } else {
          const remaining = this.clubCache.items.filter((p) => !idSet.has(p.id));
          this.clubCache = { ...this.clubCache, items: remaining };
        }
      }
      if (this.storageCache) {
        const remaining = this.storageCache.items.filter((p) => !idSet.has(p.id));
        if (destination === "storage") {
          const movedToStorage = valid.map((it) => ({
            ...it,
            isStorage: true,
            isUnassigned: false,
            isTransferList: false,
            isTradeable: false,
            sourceTag: "STO"
          }));
          this.storageCache = {
            items: [...remaining, ...movedToStorage],
            fetchedAt: Date.now()
          };
        } else {
          this.storageCache = { ...this.storageCache, items: remaining };
        }
      }
      if (this.transferCache) {
        const remaining = this.transferCache.items.filter((p) => !idSet.has(p.id));
        if (destination === "transfer") {
          const movedToTransfer = valid.map((it) => ({
            ...it,
            isStorage: false,
            isUnassigned: false,
            isTransferList: true,
            isTradeable: true,
            sourceTag: "TL"
          }));
          this.transferCache = {
            items: [...remaining, ...movedToTransfer],
            fetchedAt: Date.now()
          };
        } else {
          this.transferCache = { ...this.transferCache, items: remaining };
        }
      }
    }
    async getClubPlayers(forceRefresh = false, onProgress) {
      if (!forceRefresh && this.clubCache && this.clubCache.items.length > 0 && Date.now() - this.clubCache.fetchedAt < CLUB_CACHE_TTL_MS) {
        const liveCached = this.clubCache.items.filter((p) => !this.consumedItemIds.has(p.id));
        onProgress?.({
          phase: "club",
          fetchedCount: liveCached.length,
          fromCache: true,
          message: `\u4F7F\u7528\u7403\u6703\u5FEB\u53D6\uFF08${liveCached.length} \u5F35\uFF09`
        });
        return liveCached;
      }
      const pw = getPageWindow();
      if (!pw.services?.Club?.search) return [];
      const startGen = this.clubGen;
      const hydrateClubStats = async (resetStats) => {
        try {
          if (resetStats) {
            pw.services.Club.clubDao?.resetStatsCache?.();
          }
          if (typeof pw.services.Club.getStats === "function") {
            const obs = pw.services.Club.getStats();
            if (obs && (typeof obs.observe === "function" || typeof obs.then === "function")) {
              await observeAsPromise(obs, 3500);
            }
          }
        } catch {
        }
      };
      const retryDelay = (attempt) => pw.__FC27_FAST_RETRY__ ? 10 : attempt === 1 ? 450 : 900;
      let finalGathered = [];
      let finalPage0Succeeded = false;
      let finalAbortedByError = false;
      const maxAttempts = 3;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        if (attempt > 0) {
          onProgress?.({
            phase: "club",
            page: 1,
            fetchedCount: 0,
            message: `\u7403\u6703\u9996\u6B21\u8B80\u53D6\u672A\u5C31\u7DD2\uFF0C\u6B63\u5728\u81EA\u52D5\u91CD\u8A66 (${attempt}/${maxAttempts - 1})...`
          });
          await sleep2(retryDelay(attempt));
        }
        const preferDtoFallback = attempt === 1;
        const testCriteria = createPlayerSearchCriteria(pw, 0, false, preferDtoFallback);
        if (!testCriteria) continue;
        markEAItemPilesDirty(pw, ["CLUB"]);
        await hydrateClubStats(forceRefresh || attempt > 0);
        const gathered = [];
        const seenIds = /* @__PURE__ */ new Set();
        let offset = 0;
        let page0Succeeded = false;
        let page0Status = 0;
        let abortedByError = false;
        const maxPages = 45;
        for (let page = 0; page < maxPages; page++) {
          onProgress?.({
            phase: "club",
            page: page + 1,
            fetchedCount: gathered.length,
            message: `\u6B63\u5728\u8B80\u53D6\u7403\u6703\u5361\u6C60\uFF08\u7B2C ${page + 1} \u9801\uFF0C\u5DF2\u8B80\u53D6 ${gathered.length} \u5F35\uFF09...`
          });
          if (page > 0) await sleep2(pw.__FC27_FAST_RETRY__ ? 0 : randomPagePause());
          const criteria = page === 0 ? testCriteria : createPlayerSearchCriteria(pw, offset, false, preferDtoFallback);
          if (!criteria) {
            abortedByError = true;
            break;
          }
          const res = await observeAsPromise(pw.services.Club.search(criteria));
          const status = Number(res?.status ?? 0);
          if (page === 0) page0Status = status;
          if (STOP_STATUS_CODES.has(status)) {
            abortedByError = true;
            onProgress?.({
              phase: "stopped",
              page: page + 1,
              fetchedCount: gathered.length,
              message: `\u26A0\uFE0F EA \u8FD4\u56DE\u72C0\u614B\u78BC ${res?.status}\uFF0C\u5DF2\u5B89\u5168\u66AB\u505C\u8B80\u53D6\uFF08\u5DF2\u53D6\u5F97 ${gathered.length} \u5F35\uFF09`
            });
            break;
          }
          if (!res?.success || status === 400) {
            abortedByError = true;
            break;
          }
          if (page === 0) page0Succeeded = true;
          const items = res?.response?.items ?? [];
          let newRawCount = 0;
          for (const raw of items) {
            const rawId = Number(raw?.id ?? raw?._metaData?.id ?? 0);
            if (rawId > 0) {
              if (seenIds.has(rawId)) continue;
              seenIds.add(rawId);
            }
            newRawCount += 1;
            if (rawId > 0 && this.consumedItemIds.has(rawId)) continue;
            if (typeof raw?.isPlayer === "function" && !raw.isPlayer()) continue;
            gathered.push(normalizeEAItem(raw));
          }
          if (res?.response?.retrievedAll || res?.response?.endOfList || items.length === 0 || newRawCount === 0) {
            break;
          }
          offset += items.length;
        }
        if (gathered.length > finalGathered.length || finalGathered.length === 0) {
          finalGathered = gathered;
          finalPage0Succeeded = page0Succeeded;
          finalAbortedByError = abortedByError;
        }
        if (page0Succeeded && !abortedByError && gathered.length > 0) {
          break;
        }
        if (page0Status === 401 || page0Status === 426) {
          break;
        }
      }
      if (this.clubGen === startGen) {
        if (finalPage0Succeeded && !finalAbortedByError && finalGathered.length > 0) {
          this.clubCache = { items: finalGathered, fetchedAt: Date.now() };
        } else {
          this.clubCache = null;
        }
      }
      onProgress?.({
        phase: "club",
        fetchedCount: finalGathered.length,
        message: finalGathered.length > 0 ? `\u7403\u6703\u5361\u6C60\u8B80\u53D6\u5B8C\u6210\uFF08${finalGathered.length} \u5F35\uFF09` : "\u7403\u6703\u5361\u6C60\u8B80\u53D6\u672A\u5B8C\u6210\uFF080 \u5F35\uFF0C\u672A\u5BEB\u5165\u5FEB\u53D6\uFF09"
      });
      return finalGathered.slice();
    }
    async getStoragePlayers(forceRefresh = false, onProgress) {
      if (!forceRefresh && this.storageCache && Date.now() - this.storageCache.fetchedAt < STORAGE_CACHE_TTL_MS) {
        const liveCached = this.storageCache.items.filter((p) => !this.consumedItemIds.has(p.id));
        onProgress?.({
          phase: "storage",
          fetchedCount: liveCached.length,
          fromCache: true,
          message: `\u4F7F\u7528 SBC \u5009\u5EAB\u5FEB\u53D6\uFF08${liveCached.length} \u5F35\uFF09`
        });
        return liveCached;
      }
      const pw = getPageWindow();
      if (!pw.services?.Item?.searchStorageItems) return [];
      const startGen = this.storageGen;
      let finalGathered = [];
      let finalPage0Succeeded = false;
      let finalAbortedByError = false;
      const maxAttempts = 2;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        if (attempt > 0) {
          await sleep2(pw.__FC27_FAST_RETRY__ ? 10 : 350);
        }
        const preferVmFallback = attempt === 1;
        const testCriteria = createPlayerSearchCriteria(pw, 0, true, !preferVmFallback);
        if (!testCriteria) continue;
        markEAItemPilesDirty(pw, ["STORAGE"]);
        const gathered = [];
        const seenIds = /* @__PURE__ */ new Set();
        let offset = 0;
        let page0Succeeded = false;
        let page0Status = 0;
        let abortedByError = false;
        for (let page = 0; page < 10; page++) {
          onProgress?.({
            phase: "storage",
            page: page + 1,
            fetchedCount: gathered.length,
            message: `\u6B63\u5728\u8B80\u53D6 SBC \u5009\u5EAB\uFF08\u7B2C ${page + 1} \u9801\uFF0C\u5DF2\u8B80\u53D6 ${gathered.length} \u5F35\uFF09...`
          });
          if (page > 0) await sleep2(pw.__FC27_FAST_RETRY__ ? 0 : randomPagePause());
          const criteria = page === 0 ? testCriteria : createPlayerSearchCriteria(pw, offset, true, !preferVmFallback);
          if (!criteria) {
            abortedByError = true;
            break;
          }
          const res = await observeAsPromise(pw.services.Item.searchStorageItems(criteria));
          const status = Number(res?.status ?? 0);
          if (page === 0) page0Status = status;
          if (STOP_STATUS_CODES.has(status)) {
            abortedByError = true;
            onProgress?.({
              phase: "stopped",
              page: page + 1,
              fetchedCount: gathered.length,
              message: `\u26A0\uFE0F EA \u8FD4\u56DE\u72C0\u614B\u78BC ${res?.status}\uFF0C\u5DF2\u5B89\u5168\u66AB\u505C\u8B80\u53D6\u5009\u5EAB`
            });
            break;
          }
          if (!res?.success || status === 400) {
            abortedByError = true;
            break;
          }
          if (page === 0) page0Succeeded = true;
          const items = res?.response?.items ?? [];
          let newRawCount = 0;
          for (const raw of items) {
            const rawId = Number(raw?.id ?? raw?._metaData?.id ?? 0);
            if (rawId > 0) {
              if (seenIds.has(rawId)) continue;
              seenIds.add(rawId);
            }
            newRawCount += 1;
            if (rawId > 0 && this.consumedItemIds.has(rawId)) continue;
            if (typeof raw?.isPlayer === "function" && !raw.isPlayer()) continue;
            gathered.push(normalizeEAItem(raw, { isStorage: true }));
          }
          if (res?.response?.retrievedAll || res?.response?.endOfList || items.length === 0 || newRawCount === 0) {
            break;
          }
          offset += items.length;
        }
        finalGathered = gathered;
        finalPage0Succeeded = page0Succeeded;
        finalAbortedByError = abortedByError;
        if (page0Succeeded && !abortedByError) {
          break;
        }
        if (page0Status === 401 || page0Status === 426) {
          break;
        }
      }
      if (this.storageGen === startGen) {
        if (finalPage0Succeeded && !finalAbortedByError) {
          this.storageCache = { items: finalGathered, fetchedAt: Date.now() };
        } else {
          this.storageCache = null;
        }
      }
      onProgress?.({
        phase: "storage",
        fetchedCount: finalGathered.length,
        message: `SBC \u5009\u5EAB\u8B80\u53D6\u5B8C\u6210\uFF08${finalGathered.length} \u5F35\uFF09`
      });
      return finalGathered.slice();
    }
    async getUnassignedPlayers(onProgress, forceRefresh = false) {
      if (!forceRefresh && this.unassignedCache && Date.now() - this.unassignedCache.fetchedAt < UNASSIGNED_CACHE_TTL_MS) {
        const liveCached = this.unassignedCache.items.filter((p) => !this.consumedItemIds.has(p.id));
        onProgress?.({
          phase: "unassigned",
          fetchedCount: liveCached.length,
          fromCache: true,
          message: `\u4F7F\u7528\u672A\u5206\u914D\u5FEB\u53D6\uFF08${liveCached.length} \u5F35\uFF09`
        });
        return liveCached;
      }
      const pw = getPageWindow();
      const startGen = this.unassignedGen;
      let items = [];
      let apiSucceeded = !pw.services?.Item?.requestUnassignedItems;
      if (pw.services?.Item?.requestUnassignedItems) {
        markEAItemPilesDirty(pw, ["PURCHASED", "INBOX"], true);
        onProgress?.({
          phase: "unassigned",
          fetchedCount: 0,
          message: "\u6B63\u5728\u8B80\u53D6\u672A\u5206\u914D\u5340..."
        });
        const res = await observeAsPromise(pw.services.Item.requestUnassignedItems());
        if (res?.success) apiSucceeded = true;
        const fetched = res?.response?.items ?? res?.data?.items;
        if (Array.isArray(fetched) && fetched.length > 0) {
          items = fetched;
        }
      }
      if (items.length === 0) {
        items = collectLiveUnassignedRawItems(pw);
      }
      const nonPlayerRaws = [];
      const playerRaws = [];
      for (const r of items) {
        if (!r || typeof r !== "object") continue;
        const isPlayer = typeof r.isPlayer === "function" ? Boolean(safeCall(r, "isPlayer")) : true;
        if (isPlayer) {
          playerRaws.push(r);
        } else {
          nonPlayerRaws.push(r);
        }
      }
      this.lastUnassignedNonPlayerRaws = nonPlayerRaws;
      const normalized = playerRaws.map((r) => normalizeEAItem(r, { isUnassigned: true })).filter((item) => !this.consumedItemIds.has(item.id));
      if (this.unassignedGen === startGen && (apiSucceeded || normalized.length > 0)) {
        this.unassignedCache = { items: normalized, fetchedAt: Date.now() };
      }
      onProgress?.({
        phase: "unassigned",
        fetchedCount: normalized.length,
        message: `\u672A\u5206\u914D\u5340\u8B80\u53D6\u5B8C\u6210\uFF08${normalized.length} \u5F35\uFF09`
      });
      return normalized;
    }
    async getTransferPlayers(forceRefresh = false, onProgress) {
      if (!forceRefresh && this.transferCache && Date.now() - this.transferCache.fetchedAt < TRANSFER_CACHE_TTL_MS) {
        const liveCached = this.transferCache.items.filter((p) => !this.consumedItemIds.has(p.id));
        onProgress?.({
          phase: "transfer",
          fetchedCount: liveCached.length,
          fromCache: true,
          message: `\u4F7F\u7528\u8F49\u6703\u540D\u55AE\u5FEB\u53D6\uFF08\u9592\u7F6E ${liveCached.length} \u5F35\uFF09`
        });
        return liveCached;
      }
      const startGen = this.transferGen;
      const pw = getPageWindow();
      if (!pw.services?.Item?.requestTransferItems) {
        if (this.transferGen === startGen) {
          this.transferCache = { items: [], fetchedAt: Date.now() };
        }
        return [];
      }
      onProgress?.({
        phase: "transfer",
        fetchedCount: 0,
        message: "\u6B63\u5728\u8B80\u53D6\u8F49\u6703\u540D\u55AE\uFF08\u53EA\u7D0D\u5165\u672A\u639B\u724C\u9592\u7F6E\u7403\u54E1\uFF09..."
      });
      try {
        const res = await observeAsPromise(pw.services.Item.requestTransferItems());
        const items = res?.response?.items ?? [];
        const idlePlayers = items.filter(
          (r) => (typeof r?.isPlayer === "function" ? r.isPlayer() : true) && isIdleTransferListRawItem(r)
        ).map((r) => normalizeEAItem(r, { isTransferList: true })).filter((item) => !this.consumedItemIds.has(item.id));
        if (this.transferGen === startGen && res?.success) {
          this.transferCache = { items: idlePlayers, fetchedAt: Date.now() };
        }
        onProgress?.({
          phase: "transfer",
          fetchedCount: idlePlayers.length,
          message: `\u8F49\u6703\u540D\u55AE\u8B80\u53D6\u5B8C\u6210\uFF08\u9592\u7F6E ${idlePlayers.length} \u5F35\uFF09`
        });
        return idlePlayers;
      } catch {
        return [];
      }
    }
    async getAllInventory(onProgress, forceRefresh = false) {
      if (forceRefresh) {
        this.invalidateCache();
      }
      const now = Date.now();
      if (!forceRefresh && this.clubCache && this.clubCache.items.length > 0 && now - this.clubCache.fetchedAt < CLUB_CACHE_TTL_MS && this.storageCache && now - this.storageCache.fetchedAt < STORAGE_CACHE_TTL_MS && this.unassignedCache && now - this.unassignedCache.fetchedAt < UNASSIGNED_CACHE_TTL_MS && this.transferCache && now - this.transferCache.fetchedAt < TRANSFER_CACHE_TTL_MS) {
        const all = mergeInventoryWithTransferList(
          this.storageCache.items,
          this.unassignedCache.items,
          this.clubCache.items,
          this.transferCache.items,
          this.consumedItemIds
        );
        onProgress?.({
          phase: "done",
          fetchedCount: all.length,
          fromCache: true,
          message: `\u4F7F\u7528\u672C\u5730\u5FEB\u53D6\uFF08\u5171 ${all.length} \u5F35\uFF0C\u514D\u91CD\u8B80\uFF09`
        });
        return all;
      }
      const existing = this.inFlightInventory;
      if (existing && existing.generation === this.cacheGeneration) {
        if (onProgress) existing.listeners.add(onProgress);
        try {
          return (await existing.promise).filter((p) => !this.consumedItemIds.has(p.id));
        } finally {
          if (onProgress) existing.listeners.delete(onProgress);
        }
      }
      const gen = this.cacheGeneration;
      const listeners = /* @__PURE__ */ new Set();
      if (onProgress) listeners.add(onProgress);
      const emit = (progress) => {
        for (const cb of Array.from(listeners)) {
          try {
            cb(progress);
          } catch {
          }
        }
      };
      const run = (async () => {
        const pw = getPageWindow();
        const clubWasCold = forceRefresh || !this.clubCache || this.clubCache.items.length === 0;
        const hadColdPreScope = forceRefresh || !this.storageCache || !this.unassignedCache || !this.transferCache;
        const storage = await this.getStoragePlayers(forceRefresh, emit);
        const unassigned = await this.getUnassignedPlayers(emit, forceRefresh);
        const transfer = await this.getTransferPlayers(forceRefresh, emit);
        if (clubWasCold && hadColdPreScope && !pw.__FC27_FAST_RETRY__) {
          await sleep2(120);
        }
        const club = await this.getClubPlayers(forceRefresh, emit);
        const all = mergeInventoryWithTransferList(
          storage,
          unassigned,
          club,
          transfer,
          this.consumedItemIds
        );
        emit({
          phase: "done",
          fetchedCount: all.length,
          message: `\u5361\u6C60\u8B80\u53D6\u5B8C\u6210\uFF1A\u5171 ${all.length} \u5F35\uFF08\u7403\u6703 ${club.length} \xB7 \u5009\u5EAB ${storage.length} \xB7 \u8F49\u6703\u540D\u55AE\u9592\u7F6E ${transfer.length} \xB7 \u672A\u5206\u914D ${unassigned.length}\uFF09`
        });
        return all;
      })();
      const entry = { generation: gen, promise: run, listeners };
      this.inFlightInventory = entry;
      try {
        return (await run).slice();
      } finally {
        if (this.inFlightInventory === entry) {
          this.inFlightInventory = null;
        }
      }
    }
    async getActiveSquadPlayerIds() {
      const pw = getPageWindow();
      const now = Date.now();
      const dirtyAt = Number(pw.__FC27E_SQUADS_DIRTY_AT__ || 0);
      const mergeClubInSquadFlags = (target) => {
        if (this.clubCache?.items) {
          for (const it of this.clubCache.items) {
            if (it.inSquad && !it.isStorage && !it.isUnassigned && !this.consumedItemIds.has(it.id)) {
              target.add(it.id);
            }
          }
        }
      };
      if (this.squadIdsCache && this.squadIdsCache.complete && now - this.squadIdsCache.fetchedAt < SQUAD_CACHE_TTL_MS && dirtyAt <= this.squadIdsCache.fetchedAt) {
        const snap = collectSquadPlayerIdsFromMemory(pw);
        const merged = new Set(this.squadIdsCache.ids);
        snap.ids.forEach((id) => merged.add(id));
        mergeClubInSquadFlags(merged);
        if (snap.unloadedSquadIds.length === 0) {
          return merged;
        }
      }
      if (this.inFlightSquadIds) {
        return new Set(await this.inFlightSquadIds);
      }
      const fetchPromise = (async () => {
        try {
          let snap = collectSquadPlayerIdsFromMemory(pw);
          const svcSquad = pw.services?.Squad;
          const needSquadList = typeof svcSquad?.requestSquads === "function" && (snap.knownSquadIds.size === 0 || !this.squadIdsCache || dirtyAt > this.squadIdsCache.fetchedAt);
          if (needSquadList) {
            try {
              const listRes = await observeAsPromise(svcSquad.requestSquads(), 8e3);
              const rawList = listRes?.response ?? listRes?.data ?? listRes;
              captureSquadsFromPayload(pw, rawList, { pruneMissing: true });
              snap = collectSquadPlayerIdsFromMemory(pw);
            } catch {
            }
          }
          if (snap.unloadedSquadIds.length > 0 && typeof svcSquad?.requestSquad === "function") {
            const toFetch = snap.unloadedSquadIds.slice(0, 6);
            for (let i = 0; i < toFetch.length; i++) {
              const sqId = toFetch[i];
              if (i > 0) {
                await new Promise((r) => setTimeout(r, 100));
              }
              try {
                const sqRes = await observeAsPromise(svcSquad.requestSquad(sqId), 6e3);
                const rawSq = sqRes?.response ?? sqRes?.data ?? sqRes;
                captureSquadsFromPayload(pw, rawSq, { explicitSquadId: String(sqId) });
              } catch {
              }
            }
            snap = collectSquadPlayerIdsFromMemory(pw);
          }
          if (snap.ids.size === 0 && typeof svcSquad?.requestActiveSquad === "function") {
            try {
              const actRes = await observeAsPromise(svcSquad.requestActiveSquad(), 6e3);
              const rawAct = actRes?.response ?? actRes?.data ?? actRes;
              captureSquadsFromPayload(pw, rawAct, { explicitSquadId: "active" });
              snap = collectSquadPlayerIdsFromMemory(pw);
            } catch {
            }
          }
          const result = new Set(snap.ids);
          mergeClubInSquadFlags(result);
          if (result.size > 0 || snap.knownSquadIds.size > 0 || snap.loadedSquadCount > 0) {
            this.squadIdsCache = {
              ids: new Set(result),
              fetchedAt: Date.now(),
              complete: snap.unloadedSquadIds.length === 0 || result.size > 0
            };
          }
          return result;
        } catch {
          const fallback = collectSquadPlayerIdsFromMemory(pw).ids;
          mergeClubInSquadFlags(fallback);
          return fallback;
        }
      })();
      this.inFlightSquadIds = fetchPromise;
      try {
        return new Set(await fetchPromise);
      } finally {
        if (this.inFlightSquadIds === fetchPromise) {
          this.inFlightSquadIds = null;
        }
      }
    }
    async getStorageCapacity() {
      const storage = await this.getStoragePlayers();
      return { used: storage.length, max: 100 };
    }
    resolveCurrentRawChallenge() {
      const pw = getPageWindow();
      try {
        const controllers = collectMountedControllers(pw, true);
        let foundSet = null;
        let bestWorkAreaCtrl = null;
        let bestWorkAreaScore = 0;
        let workAreaChallenge = null;
        let workAreaSet = null;
        let streamlinedChallenge = null;
        let streamlinedSet = null;
        let fallbackChallenge = null;
        let fallbackSet = null;
        for (const ctrl of controllers) {
          if (!ctrl || typeof ctrl !== "object") continue;
          const ctrlSet = ctrl._sbcSet ?? ctrl.sbcSet ?? ctrl._set ?? ctrl.set;
          if (ctrlSet && typeof ctrlSet === "object" && (ctrlSet.awards || ctrlSet.challengesCount || ctrlSet.name)) {
            foundSet = ctrlSet;
          }
          const vm = getControllerViewModel(ctrl);
          const view = safeCall(ctrl, "getView") ?? ctrl._view ?? ctrl.view;
          const ch = ctrl._challenge ?? ctrl.challenge ?? ctrl._sbcChallenge ?? ctrl.sbcChallenge ?? vm?.challenge ?? vm?._challenge ?? safeCall(vm, "getChallenge") ?? view?.challenge ?? view?._challenge;
          const oneClickScore = scoreOneClickController(ctrl);
          if (oneClickScore > bestWorkAreaScore) {
            bestWorkAreaScore = oneClickScore;
            bestWorkAreaCtrl = ctrl;
            if (isLikelyChallengeObject(ch)) {
              workAreaChallenge = ch;
              workAreaSet = ctrlSet ?? foundSet;
            }
          } else if (oneClickScore > 0 && !workAreaChallenge && isLikelyChallengeObject(ch)) {
            workAreaChallenge = ch;
            workAreaSet = ctrlSet ?? foundSet;
          }
          if (isLikelyChallengeObject(ch)) {
            if (isLikelyStreamlinedChallengeObj(ch) && !streamlinedChallenge) {
              streamlinedChallenge = ch;
              streamlinedSet = ctrlSet ?? foundSet;
            }
            if (!fallbackChallenge) {
              fallbackChallenge = ch;
              fallbackSet = ctrlSet ?? foundSet;
            }
          }
        }
        const lastView = pw.__FC27E_LAST_ONE_CLICK_VIEW__;
        const lastViewRoot = lastView && (safeCall(lastView, "getRootElement") ?? lastView.__root ?? lastView._root);
        const lastViewAlive = Boolean(lastView && (!lastViewRoot || lastViewRoot.isConnected !== false));
        if (lastViewAlive && !workAreaChallenge && !streamlinedChallenge) {
          const lastVm = safeCall(lastView, "getViewModel") ?? lastView._viewModel ?? lastView.viewModel;
          const viewCh = lastView.challenge ?? lastView._challenge ?? lastVm?.challenge ?? lastVm?._challenge ?? safeCall(lastVm, "getChallenge");
          if (isLikelyChallengeObject(viewCh)) {
            streamlinedChallenge = viewCh;
          }
        }
        const challenge = workAreaChallenge ?? streamlinedChallenge ?? fallbackChallenge;
        if (!challenge) return null;
        const winningSet = (challenge === workAreaChallenge ? workAreaSet : null) ?? (challenge === streamlinedChallenge ? streamlinedSet : null) ?? fallbackSet ?? foundSet;
        return {
          challenge,
          workAreaCtrl: bestWorkAreaCtrl ?? void 0,
          sbcSet: winningSet ?? void 0
        };
      } catch {
      }
      return null;
    }
    async getCurrentChallenge() {
      const pw = getPageWindow();
      const resolved = this.resolveCurrentRawChallenge();
      if (!resolved?.challenge) return null;
      const raw = resolved.challenge;
      const matchesSet = (candidateSet2) => {
        if (!candidateSet2 || typeof candidateSet2 !== "object") return false;
        const rawSetId2 = raw.setId ?? raw.sbcSetId;
        if (rawSetId2 !== void 0 && candidateSet2.id !== void 0) {
          return String(rawSetId2) === String(candidateSet2.id);
        }
        const chList = safeCall(candidateSet2, "getChallenges") ?? candidateSet2.challenges;
        if (Array.isArray(chList) && chList.length > 0 && raw.id !== void 0) {
          return chList.some((c) => String(c?.id ?? "") === String(raw.id));
        }
        return true;
      };
      const candidateSet = resolved.sbcSet ?? raw.sbcSet ?? raw.set ?? (matchesSet(pw.__FC27E_CURRENT_SBC_SET__) ? pw.__FC27E_CURRENT_SBC_SET__ : null);
      const parentSet = candidateSet && matchesSet(candidateSet) ? candidateSet : null;
      const setSummary = parentSet ? normalizeEASBCSet(parentSet, pw) : null;
      const challengeAwards = extractEAAwards(safeCall(raw, "getAwards") ?? raw.awards, pw, false);
      const mergedAwards = setSummary && setSummary.awards.length > 0 ? setSummary.awards : challengeAwards;
      const rawSetId = raw.setId ?? raw.sbcSetId;
      const resolvedSetId = setSummary?.id || (rawSetId !== void 0 && rawSetId !== null && String(rawSetId).trim() ? String(rawSetId).trim() : void 0);
      const rawSetImg = raw.setImageId ?? raw.imageId;
      const resolvedSetImageId = setSummary?.imageId ?? (typeof rawSetImg === "string" && rawSetImg.trim() ? rawSetImg.trim() : void 0);
      const sharedMeta = {
        setId: resolvedSetId,
        setImageId: resolvedSetImageId,
        setName: setSummary?.name ?? (typeof raw.setName === "string" && raw.setName.trim() ? raw.setName.trim() : void 0),
        description: (typeof raw.description === "string" && raw.description.trim() ? raw.description.trim() : void 0) ?? setSummary?.description,
        awards: mergedAwards.length > 0 ? mergedAwards : void 0,
        repeatable: setSummary?.repeatable ?? (typeof raw.repeatable === "boolean" ? raw.repeatable : void 0),
        timesCompleted: setSummary?.timesCompleted ?? (typeof raw.timesCompleted === "number" ? raw.timesCompleted : void 0),
        challengesCount: setSummary?.challengesCount,
        endTime: (typeof raw.endTime === "number" && raw.endTime > 0 ? raw.endTime : void 0) ?? setSummary?.endTime
      };
      const vm = getControllerViewModel(resolved.workAreaCtrl);
      const targetScoreNum = Number(
        raw.scoreRequirement ?? raw.targetScore ?? raw.requiredScore ?? raw.scoreTarget ?? safeCall(vm, "getTargetScore") ?? vm?.targetScore ?? vm?.scoreRequirement
      );
      if (raw.isStreamlined || raw.isOneClick || String(raw.challengeType ?? "").toUpperCase() === "STREAMLINED" || resolved.workAreaCtrl || Number.isFinite(targetScoreNum) && targetScoreNum > 0) {
        const limit = Number(
          safeCall(vm, "getSelectionLimit") ?? safeCall(resolved.workAreaCtrl, "getSelectionLimit") ?? vm?.selectionLimit ?? raw.maxSubmitBatch ?? 15
        );
        const currentScoreRaw = Number(
          raw.submittedScore ?? raw.currentScore ?? raw.progressScore ?? safeCall(vm, "getCurrentScore") ?? safeCall(vm, "getSubmittedScore") ?? vm?.currentScore ?? vm?.submittedScore ?? 0
        );
        const streamlined = {
          kind: "streamlined",
          id: String(raw.id ?? raw.challengeId ?? "streamlined-current"),
          name: String(raw.name ?? "Streamlined SBC"),
          ...sharedMeta,
          targetScore: Number.isFinite(targetScoreNum) && targetScoreNum > 0 ? targetScoreNum : 1e3,
          currentScore: Number.isFinite(currentScoreRaw) && currentScoreRaw >= 0 ? currentScoreRaw : 0,
          minRating: typeof raw.minRating === "number" ? raw.minRating : void 0,
          maxRating: typeof raw.maxRating === "number" ? raw.maxRating : void 0,
          maxSubmitBatch: Number.isFinite(limit) && limit > 0 ? limit : 15,
          rawChallenge: { raw, workAreaCtrl: resolved.workAreaCtrl }
        };
        return streamlined;
      }
      const rawPlayers = Array.isArray(safeCall(raw.squad, "getPlayers")) ? safeCall(raw.squad, "getPlayers").slice(0, 11) : Array.isArray(raw.squad?._players) ? raw.squad._players.slice(0, 11) : [];
      const brickSet = new Set(
        Array.isArray(raw.squad?.simpleBrickIndices) ? raw.squad.simpleBrickIndices.map(Number).filter((n) => Number.isFinite(n) && n >= 0 && n < 11) : []
      );
      rawPlayers.forEach((slot, idx) => {
        if (safeCall(slot, "isBrick") === true || slot?.isBrick === true || slot?.requirement && pw.SBCPlayerRequirementType?.DEFAULT !== void 0 && slot.requirement.playerType !== void 0 && slot.requirement.playerType !== pw.SBCPlayerRequirementType.DEFAULT) {
          brickSet.add(idx);
        }
      });
      const brickIndices = Array.from(brickSet).sort((a, b) => a - b);
      const generalPositions = Array.isArray(raw.squad?._formation?.generalPositions) ? raw.squad._formation.generalPositions : [];
      const formation = generalPositions.map(
        (pos, idx) => brickSet.has(idx) ? "BRICK" : normalizePositionCode(pos)
      );
      while (formation.length < 11) formation.push("CM");
      const existingPlayers = rawPlayers.map((slot) => {
        const it = safeCall(slot, "getItem") ?? slot?._item ?? slot?.item ?? (slot && Number(slot.id ?? 0) > 0 && Number(slot.definitionId ?? slot.resourceId ?? 0) > 0 ? slot : null);
        return it && Number(it.id ?? 0) > 0 ? normalizeEAItem(it) : null;
      });
      while (existingPlayers.length < 11) existingPlayers.push(null);
      const normalizeClub = (clubId) => {
        const linked = safeCall(pw.repositories?.TeamConfig, "getLinkedTeam", clubId);
        return typeof linked === "number" && Number.isFinite(linked) && linked > 0 ? linked : clubId;
      };
      const constraints = [];
      for (const el of raw.eligibilityRequirements ?? []) {
        const parsed = parseEAEligibilityRequirement(
          el,
          pw.SBCEligibilityKey,
          pw.SBCEligibilityScope,
          normalizeClub
        );
        if (parsed) constraints.push(parsed);
      }
      const opRaw = String(raw.eligibilityOperation ?? "AND").toUpperCase();
      const eligibilityOperation = opRaw === "OR" || opRaw === "1" ? "OR" : "AND";
      const trad = {
        kind: "traditional",
        id: String(raw.id ?? raw.challengeId ?? "traditional-current"),
        name: String(raw.name ?? "SBC Challenge"),
        ...sharedMeta,
        formationName: String(raw.squad?._formation?.name ?? "4-3-3"),
        formation,
        brickIndices,
        existingPlayers,
        constraints,
        eligibilityOperation,
        rawChallenge: raw
      };
      return trad;
    }
    syncSBCSquadViews(pw, rawChallenge) {
      try {
        const controllers = collectMountedControllers(pw);
        for (const ctrl of controllers) {
          const clsName = String(ctrl?.className ?? ctrl?.constructor?.name ?? "");
          const isSbcView = pw.UTSBCSquadSplitViewController && ctrl instanceof pw.UTSBCSquadSplitViewController || pw.UTSBCSquadOverviewViewController && ctrl instanceof pw.UTSBCSquadOverviewViewController || pw.UTSBCSquadDetailPanelViewController && ctrl instanceof pw.UTSBCSquadDetailPanelViewController || /SBCSquad/i.test(clsName);
          if (!isSbcView) continue;
          if (typeof ctrl.updateSquad === "function") {
            safeCall(ctrl, "updateSquad", rawChallenge?.squad);
          }
          if (typeof ctrl.updateView === "function") {
            safeCall(ctrl, "updateView");
          } else if (typeof ctrl.renderView === "function") {
            safeCall(ctrl, "renderView");
          } else if (typeof ctrl.refresh === "function") {
            safeCall(ctrl, "refresh");
          }
          const view = safeCall(ctrl, "getView") ?? ctrl._view;
          if (view && typeof view.render === "function" && /DetailPanel/i.test(clsName)) {
            safeCall(view, "render", rawChallenge);
          }
        }
      } catch {
      }
    }
    async saveTraditionalSquad(challenge, squad) {
      const pw = getPageWindow();
      const raw = challenge.rawChallenge;
      if (!raw?.squad || !pw.services?.SBC?.saveChallenge) {
        return { success: false, message: "\u627E\u4E0D\u5230 EA SBC \u670D\u52D9\u5BE6\u4F8B" };
      }
      try {
        const hasTransferListPick = squad.some((p) => Boolean(p && p.isTransferList));
        if (hasTransferListPick) {
          return {
            success: false,
            message: "\u4E0D\u53EF\u76F4\u63A5\u7528\u8F49\u6703\u540D\u55AE\uFF08Transfer List\uFF09\u7403\u54E1\u586B\u5165 SBC\uFF1B\u8ACB\u53EA\u4F7F\u7528\u7403\u6703\uFF0FSBC \u5009\u5EAB\u7403\u54E1\uFF0C\u63D0\u4EA4\u5F8C\u518D\u5C07\u8F49\u6703\u540D\u55AE\u540C\u5361\u9001\u8FD4\u7403\u6703"
          };
        }
        const rawItems = squad.map((p) => p ? p.rawRef ?? null : null);
        raw.squad.removeAllItems?.();
        raw.squad.setPlayers?.(rawItems, true);
        const saveRes = await observeAsPromise(pw.services.SBC.saveChallenge(raw));
        if (!saveRes?.success) {
          return { success: false, message: "EA \u5132\u5B58 SBC \u9663\u5BB9\u5931\u6557" };
        }
        const savedIds = squad.filter((p) => Boolean(p && p.id > 0)).map((p) => p.id);
        recordSavedSBCSquad(pw, challenge.id, savedIds);
        let reloadedSquad = raw.squad;
        if (pw.services.SBC.loadChallengeData) {
          const reloadRes = await observeAsPromise(pw.services.SBC.loadChallengeData(raw));
          if (reloadRes?.response?.squad) {
            reloadedSquad = reloadRes.response.squad;
          }
        }
        safeCall(raw.onDataChange, "notify", { squad: reloadedSquad });
        safeCall(raw.squad?.onDataChange, "notify", reloadedSquad);
        this.syncSBCSquadViews(pw, raw);
        const unblockCount = squad.filter((p) => Boolean(p && p.hasTransferListDuplicate)).length;
        return {
          success: true,
          message: unblockCount > 0 ? `\u5DF2\u586B\u5165\u7403\u6703\uFF0F\u5009\u5EAB\u9663\u5BB9\uFF08\u542B ${unblockCount} \u4F4D\u8F49\u6703\u540C\u5361\uFF0C\u6309 Submit \u63D0\u4EA4\u5F8C\u5C07\u81EA\u52D5\u9001\u8FD4\u7403\u6703\uFF09` : "\u5DF2\u6210\u529F\u586B\u5165\u4E26\u5132\u5B58 SBC \u9663\u5BB9\uFF08\u8ACB\u65BC\u539F\u756B\u9762\u624B\u52D5\u6309 Submit \u63D0\u4EA4\uFF09"
        };
      } catch (err) {
        return { success: false, message: `\u5132\u5B58\u932F\u8AA4\uFF1A${String(err)}` };
      }
    }
    refreshStreamlinedViews(pw, ctrls, vms, views) {
      try {
        const notified = /* @__PURE__ */ new Set();
        const notifyObs = (obs, payload) => {
          if (!obs || typeof obs !== "object" || notified.has(obs)) return;
          if (typeof obs.notify === "function") {
            notified.add(obs);
            safeCall(obs, "notify", payload);
          }
        };
        const obsNames = [
          "onSelectionChange",
          "onSelectionChanged",
          "onSelectedItemsChange",
          "onSelectedItemsChanged",
          "onItemsSelected",
          "onScoreChange",
          "onDataChange",
          "onChange"
        ];
        for (const vm of vms) {
          for (const fn of ["recalculateScore", "recalculate", "updateScore", "updateProgress", "updateState", "refresh"]) {
            if (typeof vm?.[fn] === "function") safeCall(vm, fn);
          }
          const payload = safeCall(vm, "getSelectedItems") ?? vm?.selectedItems ?? vm?._selectedItems;
          for (const obsName of obsNames) notifyObs(vm?.[obsName], payload);
        }
        const allCtrls = new Set(ctrls);
        for (const c of collectMountedControllers(pw, true)) {
          const clsName = String(c?.className ?? c?.constructor?.name ?? "");
          if (scoreOneClickController(c) > 0 || /OneClickSBC|StreamlinedSBC/i.test(clsName)) {
            allCtrls.add(c);
          }
        }
        const allViews = new Set(views);
        for (const ctrl of allCtrls) {
          for (const obsName of obsNames) notifyObs(ctrl?.[obsName]);
          for (const fn of [
            "updateSelection",
            "onSelectionChanged",
            "updateSubmitButton",
            "updateProgress",
            "updateScore",
            "updateView",
            "renderView",
            "refresh"
          ]) {
            if (typeof ctrl?.[fn] === "function") safeCall(ctrl, fn);
          }
          const v = safeCall(ctrl, "getView") ?? ctrl?._view ?? ctrl?.view;
          if (v) allViews.add(v);
        }
        for (const view of allViews) {
          if (!view || typeof view !== "object") continue;
          for (const fn of [
            "updateSelection",
            "updateSubmitButton",
            "updateProgress",
            "updateScore",
            "updateView",
            "update",
            "refresh",
            "renderRows"
          ]) {
            if (typeof view[fn] === "function") safeCall(view, fn);
          }
          if (typeof view.render === "function" && view.render.length === 0) {
            safeCall(view, "render");
          }
          for (const listKey of ["listView", "_listView", "itemListView", "_itemListView", "paginatedListView", "_paginatedListView"]) {
            const lv = view[listKey];
            if (!lv || typeof lv !== "object") continue;
            for (const fn of ["updateSelection", "updateView", "refresh", "renderRows", "update"]) {
              if (typeof lv[fn] === "function") safeCall(lv, fn);
            }
          }
        }
      } catch {
      }
    }
    async selectStreamlinedItems(challenge, items) {
      const pw = getPageWindow();
      const wrapped = challenge.rawChallenge;
      try {
        if (items.some((p) => Boolean(p && p.isTransferList))) {
          return {
            success: false,
            selectedCount: 0,
            message: "\u4E0D\u53EF\u76F4\u63A5\u7528\u8F49\u6703\u540D\u55AE\uFF08Transfer List\uFF09\u7403\u54E1\u52FE\u9078 SBC\uFF1B\u8ACB\u53EA\u4F7F\u7528\u7403\u6703\uFF0FSBC \u5009\u5EAB\u7403\u54E1\uFF0C\u63D0\u4EA4\u5F8C\u518D\u5C07\u8F49\u6703\u540D\u55AE\u540C\u5361\u9001\u8FD4\u7403\u6703"
          };
        }
        const freshResolved = this.resolveCurrentRawChallenge();
        const ctrlCandidates = [];
        const seenCtrls = /* @__PURE__ */ new Set();
        const addCtrl = (ctrl, bonus = 0) => {
          if (!ctrl || typeof ctrl !== "object" || seenCtrls.has(ctrl)) return;
          if (isControllerViewDisconnected(ctrl) || safeCall(ctrl, "isViewDisplayed") === false) return;
          seenCtrls.add(ctrl);
          ctrlCandidates.push({ ctrl, score: scoreOneClickController(ctrl) + bonus });
        };
        addCtrl(freshResolved?.workAreaCtrl, 5);
        addCtrl(wrapped?.workAreaCtrl, 3);
        for (const c of collectMountedControllers(pw, true)) {
          if (scoreOneClickController(c) > 0) addCtrl(c, 0);
        }
        addCtrl(pw.__FC27E_LAST_ONE_CLICK_CTRL__, 1);
        ctrlCandidates.sort((a, b) => b.score - a.score);
        const ctrls = ctrlCandidates.map((c) => c.ctrl);
        const views = [];
        const seenViews = /* @__PURE__ */ new Set();
        const addView = (v) => {
          if (!v || typeof v !== "object" || seenViews.has(v)) return;
          const rootEl = safeCall(v, "getRootElement") ?? v.__root ?? v._root;
          if (rootEl && rootEl.isConnected === false) return;
          seenViews.add(v);
          views.push(v);
        };
        for (const c of ctrls) addView(safeCall(c, "getView") ?? c._view ?? c.view);
        addView(pw.__FC27E_LAST_ONE_CLICK_VIEW__);
        const vms = [];
        const seenVms = /* @__PURE__ */ new Set();
        const addVm = (vm) => {
          if (!vm || typeof vm !== "object" || seenVms.has(vm)) return;
          seenVms.add(vm);
          vms.push(vm);
        };
        for (const c of ctrls) addVm(getControllerViewModel(c));
        for (const v of views) {
          addVm(safeCall(v, "getViewModel") ?? v._viewModel ?? v.viewModel ?? v.viewmodel);
        }
        const liveMap = /* @__PURE__ */ new Map();
        const allRowViews = [];
        const allRowEls = [];
        const seenRowViews = /* @__PURE__ */ new Set();
        const seenRowEls = /* @__PURE__ */ new Set();
        const getOrCreateTarget = (id) => {
          let entry = liveMap.get(id);
          if (!entry) {
            entry = { rowViews: [], rowEls: [] };
            liveMap.set(id, entry);
          }
          return entry;
        };
        const extractEntity = (obj) => {
          if (!obj || typeof obj !== "object") return null;
          const inner = safeCall(obj, "getData") ?? safeCall(obj, "getItem") ?? obj.data ?? obj._data ?? obj.item ?? obj._item ?? obj._itemView?.data ?? obj._itemView?._data ?? obj;
          return inner && typeof inner === "object" ? inner : null;
        };
        const extractEntityId = (entry) => {
          if (typeof entry === "number") return Number.isFinite(entry) && entry > 0 ? entry : 0;
          if (typeof entry === "string" && /^\d+$/.test(entry.trim())) {
            const n2 = Number(entry.trim());
            return Number.isFinite(n2) && n2 > 0 ? n2 : 0;
          }
          if (!entry || typeof entry !== "object") return 0;
          const inner = extractEntity(entry);
          const n = Number(inner?.id ?? inner?.itemId ?? entry.id ?? entry.itemId ?? 0);
          return Number.isFinite(n) && n > 0 ? n : 0;
        };
        const registerRawEntity = (ent) => {
          if (!ent || typeof ent !== "object") return;
          const id = Number(ent.id ?? ent.itemId ?? 0);
          if (!Number.isFinite(id) || id <= 0) return;
          const t = getOrCreateTarget(id);
          if (!t.raw) t.raw = ent;
        };
        const registerRowView = (rv) => {
          if (!rv || typeof rv !== "object" || seenRowViews.has(rv)) return;
          seenRowViews.add(rv);
          allRowViews.push(rv);
          const ent = extractEntity(rv);
          const id = extractEntityId(ent);
          if (id > 0) {
            const t = getOrCreateTarget(id);
            if (ent && ent !== rv && !t.raw) t.raw = ent;
            else if (ent && !t.raw && (ent.definitionId || ent.resourceId || ent.rating)) t.raw = ent;
            if (!t.rowViews.includes(rv)) t.rowViews.push(rv);
            const el = safeCall(rv, "getRootElement") ?? rv.__root ?? rv._root;
            if (el && typeof el === "object" && typeof el.click === "function") {
              if (!t.rowEls.includes(el)) t.rowEls.push(el);
              if (!seenRowEls.has(el)) {
                seenRowEls.add(el);
                allRowEls.push(el);
              }
            }
          }
        };
        const registerIterableEntities = (src) => {
          if (!src) return;
          if (Array.isArray(src)) {
            for (const el of src) registerRawEntity(el);
          } else if (src instanceof Set) {
            for (const el of src.values()) registerRawEntity(el);
          } else if (src instanceof Map) {
            for (const el of src.values()) registerRawEntity(el);
          }
        };
        const visitedContainers = /* @__PURE__ */ new Set();
        const scanContainer = (obj, depth) => {
          if (!obj || typeof obj !== "object" || visitedContainers.has(obj) || depth > 2) return;
          visitedContainers.add(obj);
          for (const fn of ["getItems", "getAllItems", "getEligibleItems", "getAvailableItems", "getData"]) {
            registerIterableEntities(safeCall(obj, fn));
          }
          for (const prop of [
            "items",
            "_items",
            "eligibleItems",
            "_eligibleItems",
            "availableItems",
            "_availableItems",
            "itemsById",
            "_itemsById",
            "_itemMap",
            "data",
            "_data"
          ]) {
            registerIterableEntities(obj[prop]);
          }
          for (const fn of ["getListRows", "getRows", "getRowViews", "getItemViews", "getSubviews", "getSubViews"]) {
            const rows = safeCall(obj, fn);
            if (Array.isArray(rows)) {
              for (const rv of rows) registerRowView(rv);
            }
          }
          for (const prop of [
            "listRows",
            "_listRows",
            "rows",
            "_rows",
            "itemViews",
            "_itemViews",
            "subviews",
            "_subviews",
            "__rows"
          ]) {
            const rows = obj[prop];
            if (Array.isArray(rows)) {
              for (const rv of rows) registerRowView(rv);
            }
          }
          for (const childKey of [
            "listView",
            "_listView",
            "itemListView",
            "_itemListView",
            "paginatedListView",
            "_paginatedListView",
            "listViewController",
            "_listViewController",
            "workAreaView",
            "_workAreaView",
            "clubListView",
            "storageListView"
          ]) {
            if (obj[childKey] && typeof obj[childKey] === "object") {
              scanContainer(obj[childKey], depth + 1);
            }
          }
        };
        for (const vm of vms) scanContainer(vm, 0);
        for (const ctrl of ctrls) scanContainer(ctrl, 0);
        for (const view of views) scanContainer(view, 0);
        const domRoots = [];
        const seenDomRoots = /* @__PURE__ */ new Set();
        const pushDomRoot = (el) => {
          if (!el || typeof el.querySelectorAll !== "function" || seenDomRoots.has(el)) return;
          if (el.isConnected === false) return;
          seenDomRoots.add(el);
          domRoots.push(el);
        };
        for (const v of views) pushDomRoot(safeCall(v, "getRootElement") ?? v.__root ?? v._root);
        if (typeof document !== "undefined") {
          document.querySelectorAll(
            ".ut-one-click-sbc-work-area-view, .ut-one-click-sbc-view, .ut-streamlined-sbc-view"
          ).forEach((el) => pushDomRoot(el));
        }
        for (const domRoot of domRoots) {
          domRoot.querySelectorAll("[data-fc27e-item-id], [data-item-id]").forEach((cardEl) => {
            const rawId = cardEl.getAttribute("data-fc27e-item-id") || cardEl.getAttribute("data-item-id") || "";
            const id = Number(rawId);
            if (!Number.isFinite(id) || id <= 0) return;
            const clickable = cardEl.closest?.(
              '.listFUTItem, li, .ut-item-row, .ut-one-click-sbc-item, [role="listitem"], [role="option"]'
            ) ?? cardEl;
            const t = getOrCreateTarget(id);
            if (!t.rowEls.includes(clickable)) t.rowEls.push(clickable);
            if (!seenRowEls.has(clickable)) {
              seenRowEls.add(clickable);
              allRowEls.push(clickable);
            }
          });
        }
        const isRowElSelected = (el) => {
          if (!el) return false;
          if (el.classList?.contains("selected") || el.classList?.contains("is-selected")) return true;
          if (el.getAttribute?.("aria-selected") === "true") return true;
          const cb = el.querySelector?.('input[type="checkbox"]');
          return Boolean(cb?.checked);
        };
        const readSelectionSnapshot = () => {
          let hasReadableState = false;
          const selectedIds2 = /* @__PURE__ */ new Set();
          const selectedEntries = [];
          const seenEntryIds = /* @__PURE__ */ new Set();
          const addEntry = (val, fallbackKey) => {
            if (val === false || val === null || val === void 0) return;
            const id = extractEntityId(val) || (fallbackKey && /^\d+$/.test(fallbackKey) ? Number(fallbackKey) : 0);
            if (id > 0) {
              selectedIds2.add(id);
              if (!seenEntryIds.has(id)) {
                seenEntryIds.add(id);
                selectedEntries.push(typeof val === "object" ? val : liveMap.get(id)?.raw ?? id);
              }
            }
          };
          const ingestSource = (src) => {
            if (src === void 0 || src === null) return;
            if (Array.isArray(src)) {
              hasReadableState = true;
              for (const el of src) addEntry(el);
            } else if (src instanceof Set) {
              hasReadableState = true;
              for (const el of src.values()) addEntry(el);
            } else if (src instanceof Map) {
              hasReadableState = true;
              for (const [k, v] of src.entries()) {
                addEntry(v && typeof v === "object" ? v : k, String(k));
              }
            } else if (typeof src === "object") {
              hasReadableState = true;
              const directId = Number(src.id ?? src.itemId ?? 0);
              if (directId > 0 && (src.definitionId || src.resourceId)) {
                addEntry(src);
              } else {
                for (const [k, v] of Object.entries(src)) addEntry(v, k);
              }
            }
          };
          for (const obj of [...vms, ...ctrls]) {
            ingestSource(safeCall(obj, "getSelectedItems"));
            ingestSource(obj?.selectedItems);
            ingestSource(obj?._selectedItems);
            ingestSource(safeCall(obj, "getSelectedItemIds"));
            ingestSource(obj?.selectedItemIds);
            ingestSource(obj?._selectedItemIds);
          }
          if (!hasReadableState) {
            for (const rv of allRowViews) {
              if (safeCall(rv, "isSelected") === true || rv?.selected === true || rv?._selected === true) {
                const ent = extractEntity(rv);
                addEntry(ent ?? rv);
              }
            }
            for (const [id, target] of liveMap.entries()) {
              if (target.rowEls.some((el) => isRowElSelected(el))) {
                selectedIds2.add(id);
              }
            }
          }
          return { hasReadableState, selectedIds: selectedIds2, selectedEntries };
        };
        const apiTargets = [...vms, ...ctrls];
        const hasAnyJsSelectionApi = apiTargets.some(
          (t) => hasAnyFunction(t, [
            "selectItem",
            "selectItemById",
            "addSelectedItem",
            "addSelectedItemById",
            "addItem",
            "setItemSelected",
            "onItemSelected",
            "onSelectItem",
            "setSelectedItems",
            "selectItems",
            "setSelectedItemIds",
            "toggleItemSelection",
            "toggleItem",
            "toggleSelection",
            "toggleItemById"
          ])
        );
        const hasRowHandler = ctrls.some(
          (c) => hasAnyFunction(c, ["_onRowSelected", "onRowSelected", "_onItemSelected", "handleRowClick"])
        );
        const hasDomFallback = allRowEls.length > 0;
        if (!hasAnyJsSelectionApi && !hasRowHandler && !hasDomFallback) {
          return {
            success: false,
            selectedCount: 0,
            message: "\u672A\u5075\u6E2C\u5230 EA Streamlined \u9078\u5361\u63A7\u5236\u5668\uFF08\u8ACB\u5148\u9032\u5165 Streamlined SBC \u9078\u5361\u756B\u9762\u4E26\u78BA\u8A8D\u7403\u54E1\u5217\u8868\u5DF2\u8F09\u5165\uFF09"
          };
        }
        let clearedViaBulk = false;
        for (const target of apiTargets) {
          for (const clearFn of [
            "clearSelection",
            "deselectAll",
            "deselectAllItems",
            "unselectAll",
            "resetSelection",
            "clearSelectedItems",
            "removeAllSelectedItems"
          ]) {
            if (typeof target?.[clearFn] === "function") {
              safeCall(target, clearFn);
              clearedViaBulk = true;
              break;
            }
          }
          if (clearedViaBulk) break;
        }
        let afterClearSnap = readSelectionSnapshot();
        if (afterClearSnap.selectedIds.size > 0) {
          for (const target of apiTargets) {
            if (typeof target?.setSelectedItems === "function") {
              safeCall(target, "setSelectedItems", []);
              break;
            }
            if (typeof target?.selectItems === "function") {
              safeCall(target, "selectItems", []);
              break;
            }
            if (typeof target?.setSelectedItemIds === "function") {
              safeCall(target, "setSelectedItemIds", []);
              break;
            }
          }
          afterClearSnap = readSelectionSnapshot();
        }
        if (afterClearSnap.selectedIds.size > 0) {
          for (const entry of afterClearSnap.selectedEntries) {
            const entryId = extractEntityId(entry);
            const argObj = typeof entry === "object" ? entry : liveMap.get(entryId)?.raw;
            let handled = false;
            for (const target of apiTargets) {
              for (const deselFn of ["deselectItem", "unselectItem", "removeSelectedItem", "removeItem"]) {
                if (argObj && typeof target?.[deselFn] === "function") {
                  safeCall(target, deselFn, argObj);
                  handled = true;
                  break;
                }
              }
              if (!handled && argObj && typeof target?.setItemSelected === "function") {
                safeCall(target, "setItemSelected", argObj, false);
                handled = true;
              }
              if (!handled) {
                for (const togFn of ["toggleItemSelection", "toggleItem", "toggleSelection"]) {
                  if (argObj && typeof target?.[togFn] === "function") {
                    safeCall(target, togFn, argObj);
                    handled = true;
                    break;
                  }
                }
              }
              if (!handled && entryId > 0 && typeof target?.toggleItemById === "function") {
                safeCall(target, "toggleItemById", entryId);
                handled = true;
              }
              if (handled) break;
            }
          }
        }
        if (!hasAnyJsSelectionApi) {
          for (const el of allRowEls) {
            if (isRowElSelected(el)) {
              const cb = el.querySelector?.('input[type="checkbox"]');
              if (cb && cb.checked) cb.click();
              else el.click();
            }
          }
        }
        for (const rv of allRowViews) {
          if (typeof rv?.setSelected === "function" && (safeCall(rv, "isSelected") === true || rv.selected === true || rv._selected === true)) {
            safeCall(rv, "setSelected", false);
          }
        }
        if (items.length === 0) {
          recordSavedSBCSquad(pw, challenge.id, []);
          this.refreshStreamlinedViews(pw, ctrls, vms, views);
          return {
            success: true,
            selectedCount: 0,
            message: "\u5DF2\u6E05\u7A7A EA Streamlined SBC \u52FE\u9078"
          };
        }
        const invokedIds = /* @__PURE__ */ new Set();
        const getCandidateArgs = (it) => {
          const liveRaw = liveMap.get(it.id)?.raw;
          const args = [];
          if (liveRaw) args.push(liveRaw);
          if (it.rawRef && it.rawRef !== liveRaw) args.push(it.rawRef);
          return args;
        };
        const isAlreadySelected = (id) => {
          const snap = readSelectionSnapshot();
          if (snap.hasReadableState) return snap.selectedIds.has(id);
          return invokedIds.has(id);
        };
        const callAndCheck = (target, fnName, itemId, callArgs) => {
          try {
            const ret = target[fnName](...callArgs);
            if (ret === false) return false;
            const snap = readSelectionSnapshot();
            if (snap.hasReadableState) {
              if (snap.selectedIds.has(itemId)) {
                invokedIds.add(itemId);
                return true;
              }
              return false;
            }
            invokedIds.add(itemId);
            return true;
          } catch {
            return false;
          }
        };
        const explicitObjFns = ["selectItem", "addSelectedItem", "addItem", "onItemSelected", "onSelectItem"];
        const explicitIdFns = ["selectItemById", "addSelectedItemById"];
        for (const it of items) {
          if (it.id <= 0 || isAlreadySelected(it.id)) continue;
          const entityArgs = getCandidateArgs(it);
          let picked = false;
          for (const target of apiTargets) {
            for (const fn of explicitObjFns) {
              if (typeof target?.[fn] !== "function") continue;
              for (const ent of entityArgs) {
                if (callAndCheck(target, fn, it.id, [ent])) {
                  picked = true;
                  break;
                }
              }
              if (picked) break;
            }
            if (!picked && typeof target?.setItemSelected === "function") {
              for (const ent of entityArgs) {
                if (callAndCheck(target, "setItemSelected", it.id, [ent, true])) {
                  picked = true;
                  break;
                }
              }
            }
            if (!picked) {
              for (const fn of explicitIdFns) {
                if (typeof target?.[fn] !== "function") continue;
                if (callAndCheck(target, fn, it.id, [it.id])) {
                  picked = true;
                  break;
                }
              }
            }
            if (picked) break;
          }
        }
        const remainingAfterL1 = items.filter((it) => it.id > 0 && !isAlreadySelected(it.id));
        if (remainingAfterL1.length > 0) {
          const allEntities = items.map((it) => liveMap.get(it.id)?.raw ?? it.rawRef).filter(Boolean);
          const allIds = items.map((it) => it.id).filter((id) => id > 0);
          for (const target of apiTargets) {
            let batchCalled = false;
            for (const fn of ["setSelectedItems", "selectItems"]) {
              if (allEntities.length > 0 && typeof target?.[fn] === "function") {
                try {
                  const ret = target[fn](allEntities);
                  if (ret !== false) batchCalled = true;
                } catch {
                }
                if (batchCalled) break;
              }
            }
            if (!batchCalled && allIds.length > 0 && typeof target?.setSelectedItemIds === "function") {
              try {
                const ret = target.setSelectedItemIds(allIds);
                if (ret !== false) batchCalled = true;
              } catch {
              }
            }
            if (batchCalled) {
              const snap = readSelectionSnapshot();
              if (snap.hasReadableState) {
                for (const id of allIds) {
                  if (snap.selectedIds.has(id)) invokedIds.add(id);
                }
              } else {
                for (const id of allIds) invokedIds.add(id);
              }
              break;
            }
          }
        }
        const toggleObjFns = ["toggleItemSelection", "toggleItem", "toggleSelection"];
        for (const it of items) {
          if (it.id <= 0 || isAlreadySelected(it.id)) continue;
          const entityArgs = getCandidateArgs(it);
          let toggled = false;
          for (const target of apiTargets) {
            for (const fn of toggleObjFns) {
              if (typeof target?.[fn] !== "function") continue;
              for (const ent of entityArgs) {
                if (callAndCheck(target, fn, it.id, [ent])) {
                  toggled = true;
                  break;
                }
              }
              if (toggled) break;
            }
            if (!toggled && typeof target?.toggleItemById === "function") {
              if (callAndCheck(target, "toggleItemById", it.id, [it.id])) {
                toggled = true;
              }
            }
            if (toggled) break;
          }
        }
        for (const it of items) {
          if (it.id <= 0 || isAlreadySelected(it.id)) continue;
          const rvs = liveMap.get(it.id)?.rowViews ?? [];
          if (rvs.length === 0) continue;
          let tapped = false;
          for (const ctrl of ctrls) {
            for (const fn of ["_onRowSelected", "onRowSelected", "_onItemSelected", "handleRowClick"]) {
              if (typeof ctrl?.[fn] !== "function") continue;
              for (const rv of rvs) {
                if (callAndCheck(ctrl, fn, it.id, [rv])) {
                  tapped = true;
                  break;
                }
              }
              if (tapped) break;
            }
            if (tapped) break;
          }
        }
        for (const it of items) {
          if (it.id <= 0 || isAlreadySelected(it.id)) continue;
          const els = liveMap.get(it.id)?.rowEls ?? [];
          for (const el of els) {
            if (isRowElSelected(el)) {
              invokedIds.add(it.id);
              break;
            }
            const cb = el.querySelector?.('input[type="checkbox"]');
            if (cb && !cb.checked) cb.click();
            else el.click();
            if (isRowElSelected(el) || readSelectionSnapshot().selectedIds.has(it.id)) {
              invokedIds.add(it.id);
              break;
            }
          }
        }
        const postSelectSnap = readSelectionSnapshot();
        for (const it of items) {
          const isPicked = postSelectSnap.hasReadableState ? postSelectSnap.selectedIds.has(it.id) : invokedIds.has(it.id);
          if (!isPicked) continue;
          for (const rv of liveMap.get(it.id)?.rowViews ?? []) {
            if (typeof rv?.setSelected === "function" && safeCall(rv, "isSelected") !== true && rv.selected !== true) {
              safeCall(rv, "setSelected", true);
            }
          }
        }
        this.refreshStreamlinedViews(pw, ctrls, vms, views);
        const finalSnap = readSelectionSnapshot();
        const targetIds = items.map((p) => p.id).filter((id) => id > 0);
        const selectedIds = finalSnap.hasReadableState ? targetIds.filter((id) => finalSnap.selectedIds.has(id)) : targetIds.filter((id) => invokedIds.has(id) || finalSnap.selectedIds.has(id));
        if (selectedIds.length === 0) {
          return {
            success: false,
            selectedCount: 0,
            message: "\u5DF2\u8A08\u7B97\u65B9\u6848\uFF0C\u4F46\u672A\u80FD\u65BC EA Streamlined \u756B\u9762\u52FE\u9078\u7403\u54E1\uFF08\u8ACB\u78BA\u8A8D\u5DF2\u9032\u5165 Streamlined \u9078\u5361\u756B\u9762\u4E26\u8F09\u5165\u7403\u54E1\u5217\u8868\uFF0C\u6216\u6372\u52D5\u5217\u8868\u5F8C\u518D\u8A66\uFF09"
          };
        }
        recordSavedSBCSquad(pw, challenge.id, selectedIds);
        const unblockCount = items.filter(
          (p) => Boolean(
            p && selectedIds.includes(p.id) && !p.isStorage && !p.isUnassigned && !p.isTransferList && p.hasTransferListDuplicate
          )
        ).length;
        let message;
        if (selectedIds.length < items.length) {
          message = `\u5DF2\u55BA EA \u756B\u9762\u52FE\u9078 ${selectedIds.length}/${items.length} \u4F4D\u7403\u54E1\uFF08\u5176\u9918\u7403\u54E1\u53EF\u80FD\u672A\u8F09\u5165\u65BC\u76EE\u524D\u5206\u9801\uFF0C\u8ACB\u6372\u52D5\u5217\u8868\u6216\u5207\u63DB\u7BE9\u9078\u5F8C\u518D\u8A66\uFF09`;
        } else if (unblockCount > 0) {
          message = `\u5DF2\u55BA EA \u756B\u9762\u81EA\u52D5\u52FE\u9078 ${selectedIds.length} \u4F4D\u7403\u54E1\uFF08\u542B ${unblockCount} \u4F4D\u8F49\u6703\u540C\u5361\uFF0C\u63D0\u4EA4\u5F8C\u6703\u81EA\u52D5\u9001\u8FD4\u7403\u6703\uFF09`;
        } else {
          message = `\u5DF2\u55BA EA \u756B\u9762\u81EA\u52D5\u52FE\u9078 ${selectedIds.length} \u4F4D\u7403\u54E1\uFF0C\u78BA\u8A8D\u5F8C\u5373\u53EF\u6309 Submit \u63D0\u4EA4`;
        }
        return {
          success: true,
          selectedCount: selectedIds.length,
          message
        };
      } catch (err) {
        return {
          success: false,
          selectedCount: 0,
          message: `\u81EA\u52D5\u52FE\u9078\u932F\u8AA4\uFF1A${String(err)}`
        };
      }
    }
    async submitStreamlinedItems(challenge, items) {
      const pw = getPageWindow();
      const wrapped = challenge.rawChallenge;
      const raw = wrapped?.raw ?? wrapped;
      const workAreaCtrl = wrapped?.workAreaCtrl;
      try {
        if (items.some((p) => Boolean(p && p.isTransferList))) {
          return {
            success: false,
            newScore: challenge.currentScore,
            message: "\u4E0D\u53EF\u76F4\u63A5\u7528\u8F49\u6703\u540D\u55AE\uFF08Transfer List\uFF09\u7403\u54E1\u63D0\u4EA4 SBC\uFF1B\u8ACB\u53EA\u4F7F\u7528\u7403\u6703\uFF0FSBC \u5009\u5EAB\u7403\u54E1\uFF0C\u63D0\u4EA4\u5F8C\u518D\u5C07\u8F49\u6703\u540D\u55AE\u540C\u5361\u9001\u8FD4\u7403\u6703"
          };
        }
        const selRes = await this.selectStreamlinedItems(challenge, items);
        if (selRes.success && selRes.selectedCount > 0) {
          return {
            success: true,
            newScore: challenge.currentScore,
            message: selRes.message
          };
        }
        if (pw.services?.SBC?.submitStreamlinedChallenge && raw) {
          const itemIds = items.map((i) => i.id);
          const res = await observeAsPromise(
            pw.services.SBC.submitStreamlinedChallenge(raw, itemIds)
          );
          if (res?.success) {
            this.removeItemsFromCache(itemIds, true);
            safeCall(workAreaCtrl, "refresh");
            safeCall(workAreaCtrl, "updateView");
            await this.syncMainView({
              movedDestinations: ["storage", "club"],
              movedIds: itemIds,
              skipUnassignedFallback: true
            });
            const newScore = Number(res?.response?.currentScore ?? challenge.currentScore);
            return {
              success: true,
              newScore,
              message: "Streamlined SBC \u5DF2\u63D0\u4EA4\u9032\u5EA6\u4E26\u540C\u6B65\u4E3B\u4ECB\u9762"
            };
          }
        }
        return {
          success: false,
          newScore: challenge.currentScore,
          message: selRes.message || "\u8ACB\u55BA EA \u539F\u751F Streamlined \u756B\u9762\u78BA\u8A8D\u5DF2\u9078\u7403\u54E1\u5F8C\u624B\u52D5\u63D0\u4EA4"
        };
      } catch (err) {
        return {
          success: false,
          newScore: challenge.currentScore,
          message: `\u64CD\u4F5C\u932F\u8AA4\uFF1A${String(err)}`
        };
      }
    }
    async moveItem(item, destination) {
      const pw = getPageWindow();
      if (!pw.services?.Item?.move || !item.rawRef) {
        return { success: false, message: "\u627E\u4E0D\u5230 EA Item.move \u670D\u52D9" };
      }
      const ItemPile = pw.ItemPile ?? { CLUB: 7, TRANSFER: 5, STORAGE: 11 };
      const pile = destination === "storage" ? ItemPile.STORAGE ?? 11 : destination === "transfer" ? ItemPile.TRANSFER ?? 5 : ItemPile.CLUB ?? 7;
      try {
        pw.__FC27E_INTERNAL_MOVE_DEPTH__ = (Number(pw.__FC27E_INTERNAL_MOVE_DEPTH__) || 0) + 1;
        let moveObservable;
        try {
          moveObservable = pw.services.Item.move(item.rawRef, pile);
        } finally {
          pw.__FC27E_INTERNAL_MOVE_DEPTH__ = Math.max(
            0,
            (Number(pw.__FC27E_INTERNAL_MOVE_DEPTH__) || 1) - 1
          );
        }
        const res = await observeAsPromise(moveObservable);
        if (res?.success) {
          this.applyLocalMoveToCache([item], destination);
          const destPile = destination === "storage" ? "STORAGE" : destination === "transfer" ? "TRANSFER" : "CLUB";
          markEAItemPilesDirty(pw, ["PURCHASED", "INBOX", destPile], true);
        }
        const errDetail = res?.status !== void 0 ? `EA \u72C0\u614B\u78BC ${res.status}` : res?.error?.message ? String(res.error.message) : "EA \u62D2\u7D55\u79FB\u52D5";
        return {
          success: Boolean(res?.success),
          message: res?.success ? "\u5DF2\u79FB\u52D5" : `\u79FB\u52D5\u5931\u6557\uFF08${errDetail}\uFF09`
        };
      } catch (err) {
        return { success: false, message: String(err) };
      }
    }
    /**
     * Moves multiple items to the same destination in one native EA `services.Item.move(items[], pile)`
     * request (matching EA's own "Send All to Club / Storage" call), falling back per-item if EA
     * rejects the batch so partial progress still succeeds cleanly.
     */
    async moveItemsBatch(items, destination) {
      const valid = items.filter((it) => Boolean(it.rawRef));
      if (valid.length === 0) {
        return { success: false, movedIds: [], message: "\u627E\u4E0D\u5230\u53EF\u79FB\u52D5\u7684 EA \u5361\u7247\u53C3\u7167" };
      }
      if (valid.length === 1) {
        const single = await this.moveItem(valid[0], destination);
        return {
          success: single.success,
          movedIds: single.success ? [valid[0].id] : [],
          message: single.message
        };
      }
      const pw = getPageWindow();
      if (!pw.services?.Item?.move) {
        return { success: false, movedIds: [], message: "\u627E\u4E0D\u5230 EA Item.move \u670D\u52D9" };
      }
      const ItemPile = pw.ItemPile ?? { CLUB: 7, TRANSFER: 5, STORAGE: 11 };
      const pile = destination === "storage" ? ItemPile.STORAGE ?? 11 : destination === "transfer" ? ItemPile.TRANSFER ?? 5 : ItemPile.CLUB ?? 7;
      let batchError = "";
      try {
        pw.__FC27E_INTERNAL_MOVE_DEPTH__ = (Number(pw.__FC27E_INTERNAL_MOVE_DEPTH__) || 0) + 1;
        let moveObservable;
        try {
          moveObservable = pw.services.Item.move(
            valid.map((it) => it.rawRef),
            pile
          );
        } finally {
          pw.__FC27E_INTERNAL_MOVE_DEPTH__ = Math.max(
            0,
            (Number(pw.__FC27E_INTERNAL_MOVE_DEPTH__) || 1) - 1
          );
        }
        const res = await observeAsPromise(moveObservable);
        if (res?.success) {
          this.applyLocalMoveToCache(valid, destination);
          const destPile = destination === "storage" ? "STORAGE" : destination === "transfer" ? "TRANSFER" : "CLUB";
          markEAItemPilesDirty(pw, ["PURCHASED", "INBOX", destPile], true);
          return {
            success: true,
            movedIds: valid.map((it) => it.id),
            message: `\u5DF2\u6279\u6B21\u79FB\u52D5 ${valid.length} \u5F35\u5361`
          };
        }
        if (res?.status !== void 0) batchError = `EA \u72C0\u614B\u78BC ${res.status}`;
      } catch (err) {
        batchError = String(err);
      }
      const movedIds = [];
      let lastSingleErr = batchError;
      for (const it of valid) {
        const r = await this.moveItem(it, destination);
        if (r.success) movedIds.push(it.id);
        else if (r.message) lastSingleErr = r.message;
      }
      return {
        success: movedIds.length > 0,
        movedIds,
        message: movedIds.length > 0 ? `\u5DF2\u79FB\u52D5 ${movedIds.length}/${valid.length} \u5F35\u5361` : lastSingleErr || "\u6279\u6B21\u8207\u55AE\u5F35\u79FB\u52D5\u5747\u5931\u6557"
      };
    }
    /**
     * Moves non-duplicate non-player pack items (consumables, managers, badges, kits, chem styles)
     * safely to Club during Smart Organize (never quick-sells, never touches player picks or coins).
     */
    async moveUnassignedNonPlayersToClub() {
      const pw = getPageWindow();
      if (!pw.services?.Item?.move) {
        return { success: false, movedCount: 0, movedIds: [], message: "\u627E\u4E0D\u5230 EA Item.move \u670D\u52D9" };
      }
      const candidates = this.lastUnassignedNonPlayerRaws.length > 0 ? this.lastUnassignedNonPlayerRaws.slice() : collectLiveUnassignedRawItems(pw).filter(
        (r) => typeof r?.isPlayer === "function" && safeCall(r, "isPlayer") === false
      );
      const movable = candidates.filter((r) => {
        if (!r || typeof r !== "object") return false;
        const isDup = typeof r.isDuplicate === "function" ? Boolean(safeCall(r, "isDuplicate")) : Boolean((Number(r.duplicateId) || 0) > 0 || r.isDuplicate === true);
        if (isDup) return false;
        if (safeCall(r, "isPlayerPickItem") === true) return false;
        if (safeCall(r, "isRedeemable") === true) return false;
        const typeStr = String(r.type ?? "").toLowerCase();
        if (typeStr.includes("pack") || typeStr.includes("coin") || typeStr.includes("pick")) {
          return false;
        }
        return true;
      });
      if (movable.length === 0) {
        return { success: true, movedCount: 0, movedIds: [], message: "" };
      }
      const ItemPile = pw.ItemPile ?? { CLUB: 7, TRANSFER: 5, STORAGE: 11 };
      const clubPile = ItemPile.CLUB ?? 7;
      try {
        pw.__FC27E_INTERNAL_MOVE_DEPTH__ = (Number(pw.__FC27E_INTERNAL_MOVE_DEPTH__) || 0) + 1;
        let obs;
        try {
          obs = pw.services.Item.move(movable, clubPile);
        } finally {
          pw.__FC27E_INTERNAL_MOVE_DEPTH__ = Math.max(
            0,
            (Number(pw.__FC27E_INTERNAL_MOVE_DEPTH__) || 1) - 1
          );
        }
        const res = await observeAsPromise(obs);
        if (res?.success) {
          const movedIds2 = movable.map((r) => Number(r?.id ?? r?._metaData?.id ?? 0)).filter((n) => Number.isFinite(n) && n > 0);
          this.lastUnassignedNonPlayerRaws = [];
          markEAItemPilesDirty(pw, ["PURCHASED", "INBOX", "CLUB"], true);
          return {
            success: true,
            movedCount: movable.length,
            movedIds: movedIds2,
            message: `\u5DF2\u6536\u5165 ${movable.length} \u4EF6\u975E\u7403\u54E1\u7269\u54C1\u81F3\u7403\u6703`
          };
        }
      } catch {
      }
      const movedIds = [];
      for (const raw of movable) {
        try {
          pw.__FC27E_INTERNAL_MOVE_DEPTH__ = (Number(pw.__FC27E_INTERNAL_MOVE_DEPTH__) || 0) + 1;
          let obs;
          try {
            obs = pw.services.Item.move(raw, clubPile);
          } finally {
            pw.__FC27E_INTERNAL_MOVE_DEPTH__ = Math.max(
              0,
              (Number(pw.__FC27E_INTERNAL_MOVE_DEPTH__) || 1) - 1
            );
          }
          const res = await observeAsPromise(obs);
          if (res?.success) {
            const rid = Number(raw?.id ?? raw?._metaData?.id ?? 0);
            if (rid > 0) movedIds.push(rid);
          }
        } catch {
        }
      }
      this.lastUnassignedNonPlayerRaws = [];
      if (movedIds.length > 0) {
        markEAItemPilesDirty(pw, ["PURCHASED", "INBOX", "CLUB"], true);
      }
      return {
        success: movedIds.length > 0,
        movedCount: movedIds.length,
        movedIds,
        message: movedIds.length > 0 ? `\u5DF2\u6536\u5165 ${movedIds.length} \u4EF6\u975E\u7403\u54E1\u7269\u54C1\u81F3\u7403\u6703` : ""
      };
    }
    /**
     * Synchronizes EA Companion Web App's native main view (Unassigned / Pack Reveal,
     * Detail panel, Transfer List, SBC Storage / Club, Home Unassigned Tile) after plugin
     * item moves so moved cards disappear immediately from EA's UI without manually leaving
     * and re-entering the screen.
     */
    async syncMainView(options = {}) {
      const pw = getPageWindow();
      markEAItemPilesDirty(pw, ["PURCHASED", "INBOX", "STORAGE", "CLUB", "TRANSFER"], true);
      await sleep2(80);
      const controllers = collectMountedControllers(pw);
      const dests = new Set(options.movedDestinations ?? ["storage", "club", "transfer"]);
      const movedIdSet = new Set(options.movedIds ?? []);
      const refreshedCtrls = /* @__PURE__ */ new Set();
      let refreshedUnassigned = false;
      for (const ctrl of controllers) {
        if (refreshedCtrls.has(ctrl)) continue;
        const clsName = String(ctrl?.className ?? ctrl?.constructor?.name ?? "");
        const isDetailCtrl = pw.UTItemDetailsViewController && ctrl instanceof pw.UTItemDetailsViewController || /ItemDetails/i.test(clsName);
        if (isDetailCtrl && movedIdSet.size > 0) {
          try {
            const shownItem = safeCall(ctrl, "getItem") ?? ctrl._item ?? ctrl.item;
            const shownId = Number(shownItem?.id ?? 0);
            if (shownId > 0 && movedIdSet.has(shownId)) {
              if (typeof ctrl.clear === "function") ctrl.clear();
              else if (typeof ctrl.reset === "function") ctrl.reset();
              else if (typeof ctrl.setItem === "function") ctrl.setItem(null);
              refreshedCtrls.add(ctrl);
            }
          } catch {
          }
          continue;
        }
        const isUnassignedSplit = pw.UTUnassignedItemsSplitViewController && ctrl instanceof pw.UTUnassignedItemsSplitViewController || /Unassigned.*Split/i.test(clsName);
        const targetCtrl = isUnassignedSplit && (ctrl.listViewController || ctrl._listViewController) ? ctrl.listViewController || ctrl._listViewController : ctrl;
        if (refreshedCtrls.has(targetCtrl)) continue;
        const targetClsName = String(targetCtrl?.className ?? targetCtrl?.constructor?.name ?? "");
        const isUnassignedCtrl = pw.UTUnassignedItemsViewController && targetCtrl instanceof pw.UTUnassignedItemsViewController || typeof targetCtrl.getUnassignedItems === "function" || typeof targetCtrl._getUnassignedItems === "function" || /Unassigned|StoreReveal|PackReveal/i.test(targetClsName);
        if (isUnassignedCtrl && !/Split/i.test(targetClsName)) {
          refreshedUnassigned = true;
          refreshedCtrls.add(targetCtrl);
          try {
            if (typeof targetCtrl.getUnassignedItems === "function") {
              targetCtrl.getUnassignedItems();
            } else if (typeof targetCtrl._getUnassignedItems === "function") {
              targetCtrl._getUnassignedItems();
            } else if (typeof targetCtrl.viewmodel?.requestUnassignedItems === "function") {
              const res = await observeAsPromise(targetCtrl.viewmodel.requestUnassignedItems());
              const view = safeCall(targetCtrl, "getView") ?? targetCtrl._view;
              if (view) {
                safeCall(view, "setInteractionState", true);
                if (res?.success !== false) {
                  safeCall(targetCtrl, "renderView");
                  safeCall(targetCtrl.onDataChange, "notify");
                }
              }
            } else if (typeof targetCtrl.refreshList === "function") {
              targetCtrl.refreshList();
            }
          } catch {
          }
          continue;
        }
        const isTransferCtrl = pw.UTTransferListViewController && ctrl instanceof pw.UTTransferListViewController || /TransferList/i.test(clsName) && typeof ctrl.refreshList === "function";
        if (isTransferCtrl && dests.has("transfer")) {
          refreshedCtrls.add(ctrl);
          try {
            ctrl.refreshList?.();
          } catch {
          }
          continue;
        }
        const isStorageOrClubCtrl = pw.UTClubSearchResultsViewController && ctrl instanceof pw.UTClubSearchResultsViewController || /Storage|ClubSearch|ClubItems/i.test(clsName);
        if (isStorageOrClubCtrl && (dests.has("storage") || dests.has("club"))) {
          refreshedCtrls.add(ctrl);
          try {
            if (typeof ctrl.refreshList === "function") ctrl.refreshList();
            else if (typeof ctrl.reloadItems === "function") ctrl.reloadItems();
            else if (typeof ctrl._requestItems === "function") ctrl._requestItems();
          } catch {
          }
        }
      }
      if (movedIdSet.size > 0 && pw.__FC27E_LAST_REVEAL_VIEW__) {
        try {
          const modalView = pw.__FC27E_LAST_REVEAL_VIEW__;
          const modalRoot = safeCall(modalView, "getRealElement") || safeCall(modalView, "getRootElement") || modalView.__root || modalView.__actionContainer?.parentElement || modalView.__actionContainer;
          if (modalRoot && modalRoot.isConnected !== false && Array.isArray(modalView.listRows)) {
            const remainingRows = [];
            for (const row of modalView.listRows) {
              const rid = Number(row?.data?.id ?? row?._data?.id ?? 0);
              if (rid > 0 && movedIdSet.has(rid)) {
                const rowEl = safeCall(row, "getRealElement") || safeCall(row, "getRootElement") || row?.__root;
                rowEl?.remove?.();
              } else {
                remainingRows.push(row);
              }
            }
            modalView.listRows = remainingRows;
          }
        } catch {
        }
      }
      if (!options.skipUnassignedFallback && !refreshedUnassigned && pw.services?.Item?.requestUnassignedItems) {
        try {
          const res = await observeAsPromise(pw.services.Item.requestUnassignedItems());
          const remaining = Array.isArray(res?.response?.items) ? res.response.items.length : null;
          if (remaining !== null) {
            for (const ctrl of controllers) {
              const view = safeCall(ctrl, "getView") ?? ctrl._view;
              const tile = view?._unassignedTile ?? view?.unassignedTile ?? ctrl?._unassignedTile;
              if (tile && typeof tile.setNumberOfItems === "function") {
                safeCall(tile, "setNumberOfItems", remaining);
              }
            }
          }
        } catch {
        }
      }
    }
    notify(message, type = "info") {
      const pw = getPageWindow();
      try {
        if (pw.services?.Notification?.queue && pw.UINotificationType) {
          const map = {
            info: pw.UINotificationType.NEUTRAL,
            success: pw.UINotificationType.POSITIVE,
            warning: pw.UINotificationType.NEUTRAL,
            error: pw.UINotificationType.NEGATIVE
          };
          pw.services.Notification.queue([message, map[type]]);
        }
      } catch {
      }
    }
  };
  function createPlayerSearchCriteria(pw, offset, forStorage, preferDtoFallback = forStorage) {
    const tryMake = (fn) => {
      try {
        const c = fn();
        return c && typeof c === "object" ? c : null;
      } catch {
        return null;
      }
    };
    const candidates = preferDtoFallback ? [
      () => pw?.UTSearchCriteriaDTO ? new pw.UTSearchCriteriaDTO() : null,
      () => pw?.UTItemSearchViewModel ? new pw.UTItemSearchViewModel()?.searchCriteria : null,
      () => pw?.UTBucketedItemSearchViewModel ? new pw.UTBucketedItemSearchViewModel()?.searchCriteria : null
    ] : [
      () => pw?.UTItemSearchViewModel ? new pw.UTItemSearchViewModel()?.searchCriteria : null,
      () => pw?.UTBucketedItemSearchViewModel ? new pw.UTBucketedItemSearchViewModel()?.searchCriteria : null,
      () => pw?.UTSearchCriteriaDTO ? new pw.UTSearchCriteriaDTO() : null
    ];
    let criteria = null;
    for (const make of candidates) {
      criteria = tryMake(make);
      if (criteria) break;
    }
    if (!criteria) return null;
    criteria.count = BATCH_SIZE;
    criteria.offset = offset;
    if (!forStorage) {
      if (pw?.SearchType?.PLAYER !== void 0) {
        criteria.type = pw.SearchType.PLAYER;
      } else if (!criteria.type) {
        criteria.type = "player";
      }
      if (pw?.SearchSortType?.RATING !== void 0 && !criteria.sortBy) {
        criteria.sortBy = pw.SearchSortType.RATING;
      }
      if (pw?.SearchSortOrder?.ASCENDING !== void 0 && !criteria.sort) {
        criteria.sort = pw.SearchSortOrder.ASCENDING;
      }
    }
    return criteria;
  }
  function markEAItemPilesDirty(pw, piles, resetUnassignedRepo = false) {
    const fallbackCodes = {
      TRANSFER: 5,
      PURCHASED: 6,
      CLUB: 7,
      STORAGE: 11
    };
    const repo = pw?.repositories?.Item;
    if (repo && typeof repo.setDirty === "function") {
      for (const key of piles) {
        const code = pw?.ItemPile?.[key] ?? fallbackCodes[key];
        if (code !== void 0) {
          try {
            repo.setDirty(code);
          } catch {
          }
        }
      }
    }
    if (resetUnassignedRepo) {
      try {
        pw?.services?.Item?.itemDao?.itemRepo?.unassigned?.reset?.();
      } catch {
      }
    }
  }
  function isControllerViewDisconnected(ctrl) {
    try {
      const view = safeCall(ctrl, "getView") ?? ctrl?._view ?? ctrl?.view;
      if (!view) return false;
      const rootEl = safeCall(view, "getRootElement") ?? view.__root ?? view._root;
      return Boolean(rootEl && rootEl.isConnected === false);
    } catch {
      return false;
    }
  }
  function getControllerViewModel(ctrl) {
    if (!ctrl || typeof ctrl !== "object") return null;
    const direct = safeCall(ctrl, "getViewModel") ?? ctrl._viewModel ?? ctrl.viewModel ?? ctrl.viewmodel;
    if (direct && typeof direct === "object") return direct;
    const view = safeCall(ctrl, "getView") ?? ctrl._view ?? ctrl.view;
    if (view && typeof view === "object") {
      const fromView = safeCall(view, "getViewModel") ?? view._viewModel ?? view.viewModel ?? view.viewmodel;
      if (fromView && typeof fromView === "object") return fromView;
    }
    return null;
  }
  function hasAnyFunction(obj, names) {
    if (!obj || typeof obj !== "object") return false;
    return names.some((n) => typeof obj[n] === "function");
  }
  function isLikelyChallengeObject(ch) {
    if (!ch || typeof ch !== "object") return false;
    if (Array.isArray(ch.eligibilityRequirements)) return true;
    if (typeof ch.scoreRequirement === "number" || typeof ch.targetScore === "number" || typeof ch.requiredScore === "number" || typeof ch.scoreTarget === "number") {
      return true;
    }
    if (ch.isStreamlined === true || ch.isOneClick === true || String(ch.challengeType ?? "").toUpperCase() === "STREAMLINED") {
      return true;
    }
    if (ch.squad && typeof ch.squad === "object" && (typeof ch.squad.getPlayers === "function" || Array.isArray(ch.squad._players))) {
      return true;
    }
    return false;
  }
  function isLikelyStreamlinedChallengeObj(ch) {
    if (!ch || typeof ch !== "object") return false;
    const targetNum = Number(
      ch.scoreRequirement ?? ch.targetScore ?? ch.requiredScore ?? ch.scoreTarget
    );
    return Boolean(
      ch.isStreamlined === true || ch.isOneClick === true || String(ch.challengeType ?? "").toUpperCase() === "STREAMLINED" || Number.isFinite(targetNum) && targetNum > 0
    );
  }
  function scoreOneClickController(ctrl) {
    if (!ctrl || typeof ctrl !== "object") return 0;
    if (safeCall(ctrl, "isViewDisplayed") === false) return 0;
    if (isControllerViewDisconnected(ctrl)) return 0;
    const clsName = String(ctrl.className ?? ctrl.constructor?.name ?? "");
    const view = safeCall(ctrl, "getView") ?? ctrl._view ?? ctrl.view;
    const viewClsName = String(view?.className ?? view?.constructor?.name ?? "");
    const vm = getControllerViewModel(ctrl);
    const selectFns = [
      "selectItem",
      "selectItems",
      "setSelectedItems",
      "addSelectedItem",
      "addItem",
      "toggleItemSelection",
      "toggleItem",
      "toggleSelection",
      "setItemSelected",
      "selectItemById",
      "toggleItemById"
    ];
    const stateFns = ["getSelectionLimit", "getSelectedItems", "getSelectedItemIds"];
    let score = 0;
    if (/OneClickSBCWorkArea|StreamlinedSBCWorkArea/i.test(clsName)) score += 12;
    else if (/OneClickSBC|StreamlinedSBC/i.test(clsName)) score += 7;
    if (/OneClickSBCWorkArea|StreamlinedSBCWorkArea/i.test(viewClsName)) score += 10;
    else if (/OneClickSBC|StreamlinedSBC/i.test(viewClsName)) score += 5;
    const vmHasSelect = hasAnyFunction(vm, selectFns);
    const ctrlHasSelect = hasAnyFunction(ctrl, [...selectFns, "onItemSelected", "onSelectItem"]);
    const vmHasState = hasAnyFunction(vm, stateFns) || Boolean(vm && (vm.selectedItems || vm._selectedItems || vm.selectedItemIds || vm._selectedItemIds));
    const ctrlHasState = hasAnyFunction(ctrl, stateFns) || Boolean(ctrl.selectedItems || ctrl._selectedItems || ctrl.selectedItemIds || ctrl._selectedItemIds);
    if (vmHasSelect) score += 10;
    if (ctrlHasSelect) score += 7;
    if (vmHasState) score += 5;
    if (ctrlHasState) score += 4;
    if (score > 0 && !/OneClickSBC|StreamlinedSBC/i.test(`${clsName} ${viewClsName}`)) {
      const ch = ctrl._challenge ?? ctrl.challenge ?? ctrl._sbcChallenge ?? vm?.challenge ?? vm?._challenge ?? view?.challenge;
      const hasStreamlinedHint = isLikelyStreamlinedChallengeObj(ch) || hasAnyFunction(vm, ["getSelectionLimit"]) || hasAnyFunction(ctrl, ["getSelectionLimit"]);
      if (!hasStreamlinedHint) return 0;
    }
    return score;
  }
  function collectMountedControllers(pw, includeViewless = false) {
    const mounted = [];
    const seen = /* @__PURE__ */ new Set();
    const pushNext = (stack, ctrl) => {
      if (ctrl && typeof ctrl === "object" && !seen.has(ctrl)) {
        stack.push(ctrl);
      }
    };
    const traverse = (start) => {
      if (!start) return;
      const stack = [start];
      for (let steps = 0; stack.length && steps < 500; steps++) {
        const ctrl = stack.pop();
        if (!ctrl || seen.has(ctrl)) continue;
        seen.add(ctrl);
        const view = safeCall(ctrl, "getView") ?? ctrl._view ?? ctrl.view;
        if (view) {
          const rootEl = safeCall(view, "getRootElement") ?? view.__root ?? view._root;
          if (!rootEl || rootEl.isConnected !== false) {
            mounted.push(ctrl);
          }
        } else if (includeViewless && safeCall(ctrl, "isViewDisplayed") !== false) {
          mounted.push(ctrl);
        }
        pushNext(stack, safeCall(ctrl, "getPresentedViewController"));
        pushNext(stack, ctrl.presentedViewController);
        pushNext(stack, ctrl._presentedViewController);
        pushNext(stack, safeCall(ctrl, "getCurrentViewController"));
        pushNext(stack, ctrl.currentViewController);
        pushNext(stack, ctrl._currentViewController);
        pushNext(stack, safeCall(ctrl, "getCurrentController"));
        pushNext(stack, ctrl.currentController);
        pushNext(stack, ctrl._currentController);
        pushNext(stack, safeCall(ctrl, "getTopViewController"));
        pushNext(stack, ctrl.topViewController);
        pushNext(stack, ctrl._topViewController);
        pushNext(stack, safeCall(ctrl, "getWorkAreaController"));
        pushNext(stack, ctrl.workAreaController);
        pushNext(stack, ctrl._workAreaController);
        pushNext(stack, ctrl.workAreaViewController);
        pushNext(stack, ctrl._workAreaViewController);
        pushNext(stack, ctrl.listViewController);
        pushNext(stack, ctrl._listViewController);
        pushNext(stack, ctrl.leftController);
        pushNext(stack, ctrl._leftController);
        pushNext(stack, ctrl.rightController);
        pushNext(stack, ctrl._rightController);
        pushNext(stack, ctrl.detailViewController);
        pushNext(stack, ctrl._detailViewController);
        pushNext(stack, ctrl.contentViewController);
        pushNext(stack, ctrl._contentViewController);
        pushNext(stack, ctrl.sbcViewController);
        pushNext(stack, ctrl._sbcViewController);
        pushNext(stack, ctrl.searchViewController);
        pushNext(stack, ctrl._searchViewController);
        pushNext(stack, ctrl.clubViewController);
        pushNext(stack, ctrl._clubViewController);
        for (const list of [
          ctrl.childViewControllers,
          ctrl._childViewControllers,
          ctrl.viewControllers,
          ctrl._viewControllers,
          ctrl.subViewControllers,
          ctrl._subViewControllers
        ]) {
          if (Array.isArray(list)) {
            for (const ch of list) pushNext(stack, ch);
          }
        }
      }
    };
    try {
      const root = safeCall(pw?.getAppMain?.(), "getRootViewController") ?? pw?._appMain?._rootViewController;
      const presented = safeCall(root, "getPresentedViewController") ?? root?.presentedViewController;
      const currentView = safeCall(presented, "getCurrentViewController") ?? presented?.currentViewController;
      const active = safeCall(currentView, "getCurrentController") ?? currentView?.currentController;
      if (active) traverse(active);
      if (root) traverse(root);
      const lastOneClick = pw?.__FC27E_LAST_ONE_CLICK_CTRL__;
      if (lastOneClick && typeof lastOneClick === "object" && !isControllerViewDisconnected(lastOneClick) && safeCall(lastOneClick, "isViewDisplayed") !== false) {
        traverse(lastOneClick);
      }
    } catch {
    }
    return mounted;
  }
  function collectLiveUnassignedRawItems(pw) {
    const results = [];
    const seenObjs = /* @__PURE__ */ new Set();
    const seenIds = /* @__PURE__ */ new Set();
    const pushRaw = (entry) => {
      const it = entry?.data ?? entry?._data ?? entry?._item ?? entry?.item ?? entry;
      if (!it || typeof it !== "object") return;
      if (Array.isArray(it.listRows)) {
        for (const r of it.listRows) pushRaw(r);
        return;
      }
      if (seenObjs.has(it)) return;
      const id = Number(it.id ?? it._metaData?.id ?? 0);
      if (id > 0) {
        if (seenIds.has(id)) return;
        seenIds.add(id);
      }
      if (id <= 0 && Number(it.definitionId ?? it.resourceId ?? 0) <= 0 && typeof it.isPlayer !== "function") {
        return;
      }
      seenObjs.add(it);
      results.push(it);
    };
    const pushArray = (arr) => {
      if (!Array.isArray(arr)) return;
      for (const el of arr) pushRaw(el);
    };
    try {
      const revealView = pw?.__FC27E_LAST_REVEAL_VIEW__;
      if (revealView) {
        const root = safeCall(revealView, "getRealElement") || safeCall(revealView, "getRootElement") || revealView.__root || revealView.__actionContainer?.parentElement || revealView.__actionContainer;
        if (!root || root.isConnected !== false) {
          pushArray(revealView.listRows);
          const vm = revealView.viewmodel ?? revealView._viewmodel ?? safeCall(revealView, "getViewModel");
          if (vm) {
            pushArray(safeCall(vm, "getItems") ?? vm.items ?? vm._items ?? vm._collection);
          }
        }
      }
    } catch {
    }
    try {
      for (const ctrl of collectMountedControllers(pw)) {
        const clsName = String(ctrl?.className ?? ctrl?.constructor?.name ?? "");
        const isUnassigned = pw?.UTUnassignedItemsViewController && ctrl instanceof pw.UTUnassignedItemsViewController || /UnassignedItemsViewController|StoreReveal|PackReveal/i.test(clsName) && !/Split/i.test(clsName);
        if (!isUnassigned) continue;
        const vm = ctrl.viewmodel ?? ctrl._viewmodel ?? safeCall(ctrl, "getViewModel");
        if (vm) {
          pushArray(safeCall(vm, "getItems") ?? vm.items ?? vm._items ?? vm._collection);
          pushArray(safeCall(vm, "getRegularItemsSection"));
          pushArray(safeCall(vm, "getMovableItems"));
          pushArray(safeCall(vm, "getUntradeableDuplicates"));
          pushArray(safeCall(vm, "getTradeableDuplicates"));
          const disc = safeCall(vm, "getDiscardableInfo");
          pushArray(disc?.untradeableDuplicates?.entities);
          pushArray(disc?.tradeableDuplicates?.entities);
        }
        const view = safeCall(ctrl, "getView") ?? ctrl._view;
        if (view) {
          pushArray(view.listRows);
          const sections = view.sections ?? view._sections;
          if (Array.isArray(sections)) {
            for (const sec of sections) {
              pushArray(sec?.listRows ?? sec?._listRows ?? sec?.items ?? sec?._items ?? sec?.data ?? safeCall(sec, "getItems"));
            }
          }
        }
      }
    } catch {
    }
    return results;
  }
  function shouldSkipPackAnimation(rawItem, config) {
    if (!config?.skipPackAnimation) return false;
    const keepMinOvr = Number(config.skipPackAnimationKeepMinOvr ?? 0);
    if (keepMinOvr > 0 && rawItem && typeof rawItem === "object") {
      const rating = Number(rawItem.rating ?? rawItem._rating ?? 0);
      if (Number.isFinite(rating) && rating >= keepMinOvr) {
        return false;
      }
    }
    return true;
  }
  function findMethodOwner(rootObj, method) {
    let cur = rootObj;
    let depth = 0;
    while (cur && cur !== Object.prototype && depth < 6) {
      if (Object.prototype.hasOwnProperty.call(cur, method)) {
        try {
          const desc = Object.getOwnPropertyDescriptor(cur, method);
          if (desc && typeof desc.value === "function") return cur;
        } catch {
          return null;
        }
      }
      cur = Object.getPrototypeOf(cur);
      depth += 1;
    }
    return null;
  }
  function discoverMethodNames(rootObj, pattern) {
    const names = /* @__PURE__ */ new Set();
    let cur = rootObj;
    let depth = 0;
    while (cur && cur !== Object.prototype && depth < 6) {
      for (const key of Object.getOwnPropertyNames(cur)) {
        if (key === "constructor" || key.startsWith("__fc27eHooked_")) continue;
        if (!pattern.test(key)) continue;
        try {
          const desc = Object.getOwnPropertyDescriptor(cur, key);
          if (desc && typeof desc.value === "function") {
            names.add(key);
          }
        } catch {
        }
      }
      cur = Object.getPrototypeOf(cur);
      depth += 1;
    }
    return Array.from(names);
  }
  function extractItemIdsFromArg(arg) {
    const ids = /* @__PURE__ */ new Set();
    const addId = (val) => {
      const n = Number(val);
      if (Number.isFinite(n) && n > 0) ids.add(n);
    };
    const visit = (entry) => {
      if (entry == null) return;
      if (typeof entry === "number") {
        addId(entry);
        return;
      }
      if (Array.isArray(entry)) {
        for (const el of entry) visit(el);
        return;
      }
      if (typeof entry === "object") {
        addId(entry._item?.id ?? entry.item?.id ?? entry.id);
      }
    };
    visit(arg);
    return Array.from(ids);
  }
  function recordSavedSBCSquad(pw, challengeId, ids) {
    const cleanIds = Array.from(new Set(ids.filter((n) => Number.isFinite(n) && n > 0)));
    if (!pw.__FC27E_SAVED_SBC_SQUADS__) {
      pw.__FC27E_SAVED_SBC_SQUADS__ = /* @__PURE__ */ new Map();
    }
    const store = pw.__FC27E_SAVED_SBC_SQUADS__;
    const key = challengeId !== void 0 && challengeId !== null ? String(challengeId) : "";
    if (cleanIds.length === 0) {
      if (key) store.delete(key);
      return;
    }
    if (key) store.set(key, cleanIds);
    store.set("__last__", cleanIds);
  }
  function getSavedSBCSquadIds(pw, challengeId) {
    const store = pw?.__FC27E_SAVED_SBC_SQUADS__;
    if (!store) return [];
    const key = challengeId !== void 0 && challengeId !== null ? String(challengeId) : "";
    if (key && store.has(key)) return (store.get(key) ?? []).slice();
    return (store.get("__last__") ?? []).slice();
  }
  function clearSavedSBCSquad(pw, challengeId) {
    const store = pw?.__FC27E_SAVED_SBC_SQUADS__;
    if (!store) return;
    const key = challengeId !== void 0 && challengeId !== null ? String(challengeId) : "";
    if (key) store.delete(key);
    store.delete("__last__");
  }
  function recordPendingSBCSubmit(pw, challengeId, ids) {
    const cleanIds = Array.from(new Set(ids.filter((n) => Number.isFinite(n) && n > 0)));
    if (cleanIds.length === 0) return;
    const key = challengeId !== void 0 && challengeId !== null ? String(challengeId) : "";
    pw.__FC27E_PENDING_SBC_SUBMIT__ = {
      challengeId: key,
      ids: cleanIds,
      at: Date.now()
    };
  }
  function getPendingSBCSubmitIds(pw, challengeId) {
    const pending = pw?.__FC27E_PENDING_SBC_SUBMIT__;
    if (!pending || !Array.isArray(pending.ids)) return [];
    if (Date.now() - Number(pending.at || 0) > 15e3) return [];
    const key = challengeId !== void 0 && challengeId !== null ? String(challengeId) : "";
    if (key && pending.challengeId && pending.challengeId !== key) return [];
    return pending.ids.slice();
  }
  function clearPendingSBCSubmit(pw) {
    if (pw) pw.__FC27E_PENDING_SBC_SUBMIT__ = null;
  }
  function extractSquadSlotIds(squad) {
    if (!squad || typeof squad !== "object") return [];
    const ids = /* @__PURE__ */ new Set();
    const slotSources = [
      safeCall(squad, "getNonBrickSlots"),
      safeCall(squad, "getFieldPlayers"),
      safeCall(squad, "getPlayers"),
      squad._players,
      squad.players
    ];
    for (const slots of slotSources) {
      if (!Array.isArray(slots)) continue;
      for (const slot of slots) {
        if (!slot || typeof slot !== "object") continue;
        if (slot.isBrick === true || safeCall(slot, "isBrick") === true) continue;
        const slotItem = safeCall(slot, "getItem") ?? slot._item ?? slot.item ?? slot;
        if (!slotItem || typeof slotItem !== "object") continue;
        if (slotItem.concept === true || slotItem.isConceptPlayer === true) continue;
        if (typeof slotItem.isPlayer === "function" && safeCall(slotItem, "isPlayer") === false) {
          continue;
        }
        const n = Number(slotItem.id ?? slotItem._metaData?.id ?? 0);
        if (Number.isFinite(n) && n > 0) ids.add(n);
      }
    }
    return Array.from(ids);
  }
  function readMountedSBCSquadIds(pw, targetChallengeId) {
    if (!pw) return [];
    const targetKey = targetChallengeId !== void 0 && targetChallengeId !== null && String(targetChallengeId) !== "" ? String(targetChallengeId) : "";
    const exactIds = /* @__PURE__ */ new Set();
    const fallbackIds = /* @__PURE__ */ new Set();
    try {
      for (const ctrl of collectMountedControllers(pw)) {
        const vm = safeCall(ctrl, "getViewModel") ?? ctrl._viewModel ?? ctrl.viewModel;
        const ch = ctrl._challenge ?? ctrl.challenge ?? ctrl._sbcChallenge ?? vm?.challenge ?? vm?._challenge;
        const chId = ch && (ch.id !== void 0 || ch.challengeId !== void 0) ? String(ch.id ?? ch.challengeId) : "";
        const bucket = targetKey && chId === targetKey ? exactIds : fallbackIds;
        const squadCandidates = [
          ch?.squad,
          ch?._squad,
          safeCall(ch, "getSquad"),
          ctrl._squad,
          ctrl.squad,
          safeCall(ctrl, "getSquad")
        ];
        for (const sq of squadCandidates) {
          for (const id of extractSquadSlotIds(sq)) bucket.add(id);
        }
        if (vm) {
          const selectedSources = [
            safeCall(vm, "getSelectedItems"),
            vm.selectedItems,
            vm._selectedItems,
            safeCall(vm, "getSelectedItemIds"),
            vm.selectedItemIds,
            vm._selectedItemIds
          ];
          for (const src of selectedSources) {
            for (const id of extractItemIdsFromArg(src)) bucket.add(id);
          }
        }
      }
    } catch {
    }
    return exactIds.size > 0 ? Array.from(exactIds) : Array.from(fallbackIds);
  }
  function extractItemIdsFromPayload(payload) {
    const ids = /* @__PURE__ */ new Set();
    const addId = (val) => {
      const n = Number(val);
      if (Number.isFinite(n) && n > 0) ids.add(n);
    };
    let parsed = payload;
    if (typeof payload === "string") {
      const trimmed = payload.trim();
      if (!trimmed || trimmed[0] !== "{" && trimmed[0] !== "[") return [];
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        return [];
      }
    }
    const visit = (node, depth) => {
      if (!node || depth > 5) return;
      if (Array.isArray(node)) {
        for (const el of node) visit(el, depth + 1);
        return;
      }
      if (typeof node !== "object") return;
      if (node.itemData && typeof node.itemData === "object") {
        addId(node.itemData.id);
      }
      if (Array.isArray(node.itemIds)) {
        for (const id of node.itemIds) addId(id);
      }
      if (Array.isArray(node.players)) {
        for (const p of node.players) {
          if (typeof p === "number") addId(p);
          else visit(p, depth + 1);
        }
      }
      if (Array.isArray(node.squad)) {
        visit(node.squad, depth + 1);
      }
      if (Array.isArray(node.items)) {
        for (const it of node.items) {
          if (typeof it === "number") addId(it);
          else if (it && typeof it === "object") addId(it.id ?? it.itemData?.id);
        }
      }
      if (Array.isArray(node.removedItems)) {
        for (const it of node.removedItems) {
          if (typeof it === "number") addId(it);
          else if (it && typeof it === "object") addId(it.id ?? it.itemData?.id);
        }
      }
      if (Array.isArray(node.selectedItems)) {
        for (const it of node.selectedItems) {
          if (typeof it === "number") addId(it);
          else if (it && typeof it === "object") addId(it.id ?? it.itemData?.id);
        }
      }
    };
    visit(parsed, 0);
    return Array.from(ids);
  }
  function extractSubmittedPlayerIds(args, pw) {
    const ids = /* @__PURE__ */ new Set();
    let challengeId;
    const addId = (val) => {
      const n = Number(val);
      if (Number.isFinite(n) && n > 0) ids.add(n);
    };
    for (const arg of args) {
      if (arg == null) continue;
      if (Array.isArray(arg)) {
        for (const id of extractItemIdsFromArg(arg)) ids.add(id);
        continue;
      }
      if (typeof arg === "object") {
        if (challengeId === void 0 && (arg.id !== void 0 || arg.challengeId !== void 0)) {
          challengeId = String(arg.id ?? arg.challengeId);
        }
        for (const sq of [arg.squad, arg._squad, safeCall(arg, "getSquad")]) {
          for (const id of extractSquadSlotIds(sq)) ids.add(id);
        }
        if (Array.isArray(arg.selectedItems)) {
          for (const id of extractItemIdsFromArg(arg.selectedItems)) ids.add(id);
        }
        if (Array.isArray(arg._selectedItems)) {
          for (const id of extractItemIdsFromArg(arg._selectedItems)) ids.add(id);
        }
        if (Array.isArray(arg.itemIds)) {
          for (const id of arg.itemIds) addId(id);
        }
      }
    }
    if (pw) {
      if (ids.size === 0) {
        for (const id of readMountedSBCSquadIds(pw, challengeId)) ids.add(id);
      }
      if (ids.size === 0) {
        for (const id of getSavedSBCSquadIds(pw, challengeId)) ids.add(id);
      }
    }
    return Array.from(ids);
  }
  function matchSBCSubmitUrl(methodRaw, urlRaw) {
    const method = String(methodRaw || "GET").toUpperCase();
    const url = String(urlRaw || "");
    if (!url || method !== "PUT" && method !== "POST") return { matched: false };
    const isSquadPath = /\/squad(?:\/|$|\?)/i.test(url);
    if (isSquadPath) return { matched: false };
    const sbcChallengeMatch = url.match(/(?:^|\/)(?:sbs|sbc)\/challenge\/(\d+)(?:\/submit)?(?:$|\?)/i);
    if (sbcChallengeMatch) return { matched: true, challengeId: sbcChallengeMatch[1] };
    const isOtherSbcSubmit = /(?:^|\/)(?:sbs|sbc)\/(?:[^?#]*\/)?(?:submit|complete|oneclick|streamlined|exchange)(?:\/|$|\?)/i.test(
      url
    );
    return isOtherSbcSubmit ? { matched: true } : { matched: false };
  }
  function emitSBCSubmitOnce(pw, challengeId, candidateIds) {
    const cleanCandidates = Array.from(
      new Set(candidateIds.filter((n) => Number.isFinite(n) && n > 0))
    );
    const resolved = cleanCandidates.length > 0 ? cleanCandidates : getPendingSBCSubmitIds(pw, challengeId).length > 0 ? getPendingSBCSubmitIds(pw, challengeId) : getSavedSBCSquadIds(pw, challengeId);
    const removedIds = Array.from(new Set(resolved.filter((n) => Number.isFinite(n) && n > 0)));
    const lastProto = pw.__FC27E_LAST_PROTO_MUTATION__;
    if (lastProto?.reason === "sbc_submit" && Date.now() - Number(lastProto.at || 0) < 2e3) {
      const extraIds = removedIds.filter((id) => !lastProto.ids?.has?.(id));
      if (extraIds.length === 0) return;
      for (const id of extraIds) lastProto.ids?.add?.(id);
      lastProto.at = Date.now();
      clearSavedSBCSquad(pw, challengeId);
      clearPendingSBCSubmit(pw);
      pw.__FC27E_HOOK_HANDLERS__?.current?.onPoolMutated?.({
        reason: "sbc_submit",
        removedIds: extraIds,
        permanent: true,
        label: `SBC \u5DF2\u63D0\u4EA4\uFF08\u88DC\u540C\u6B65 ${extraIds.length} \u5F35\u6D88\u8017\u5361\uFF09...`
      });
      return;
    }
    markEAItemPilesDirty(pw, ["CLUB", "STORAGE", "PURCHASED", "INBOX"], true);
    try {
      pw.services?.Club?.clubDao?.resetStatsCache?.();
    } catch {
    }
    clearSavedSBCSquad(pw, challengeId);
    clearPendingSBCSubmit(pw);
    pw.__FC27E_LAST_PROTO_MUTATION__ = {
      reason: "sbc_submit",
      at: Date.now(),
      ids: new Set(removedIds)
    };
    pw.__FC27E_HOOK_HANDLERS__?.current?.onPoolMutated?.({
      reason: "sbc_submit",
      removedIds,
      permanent: true,
      label: removedIds.length > 0 ? `SBC \u5DF2\u63D0\u4EA4\uFF08\u5DF2\u8B80\u53D6 ${removedIds.length} \u5F35\u63D0\u4EA4\u5361\uFF09\uFF0C\u6B63\u5728\u66F4\u65B0\u672C\u5730\u5FEB\u53D6...` : "SBC \u5DF2\u63D0\u4EA4\uFF0C\u6B63\u5728\u81EA\u52D5\u5237\u65B0\u5361\u6C60..."
    });
  }
  function containsAnyPlayerOrUnknown(arg) {
    if (arg == null) return true;
    const list = Array.isArray(arg) ? arg : [arg];
    if (list.length === 0) return false;
    return list.some((entry) => {
      const item = entry?._item ?? entry?.item ?? entry;
      if (!item || typeof item !== "object") return true;
      if (typeof item.isPlayer === "function") {
        return Boolean(safeCall(item, "isPlayer"));
      }
      return true;
    });
  }
  function attachSuccessObserver(result, onSuccess) {
    if (!result) return;
    if (typeof result.observe === "function") {
      let fired = false;
      const token = {};
      try {
        result.observe(token, (_sender, response) => {
          try {
            result.unobserve?.(token);
          } catch {
          }
          if (fired) return;
          fired = true;
          if (response?.success === true) {
            onSuccess(response);
          }
        });
      } catch {
      }
      return;
    }
    if (typeof result.then === "function") {
      result.then(
        (response) => {
          if (!response || response.success !== false) {
            onSuccess(response);
          }
        },
        () => {
        }
      );
    }
  }
  function installEAPrototypeHooks(handlersRef) {
    const pw = getPageWindow();
    pw.__FC27E_HOOK_HANDLERS__ = handlersRef;
    const hookOnce = (target, method, factory) => {
      const owner = findMethodOwner(target, method);
      if (!owner) return;
      const guardKey = `__fc27eHooked_${method}`;
      if (Object.prototype.hasOwnProperty.call(owner, guardKey)) return;
      Object.defineProperty(owner, guardKey, {
        value: true,
        enumerable: false,
        configurable: true
      });
      const orig = owner[method];
      owner[method] = factory(orig);
    };
    if (pw.UTPlayerItemView?.prototype) {
      hookOnce(pw.UTPlayerItemView.prototype, "renderItem", (orig) => function(item, ...rest) {
        const res = orig.call(this, item, ...rest);
        try {
          const root = this.__mainViewDiv || this.__root || this.getRootElement?.();
          if (root && item && Number(item.definitionId ?? item.id ?? 0) > 0) {
            if (typeof root.setAttribute === "function" && Number(item.id ?? 0) > 0) {
              root.setAttribute("data-fc27e-item-id", String(item.id));
            }
            pw.__FC27E_HOOK_HANDLERS__?.current?.onRenderCard(root, normalizeEAItem(item));
          }
        } catch {
        }
        return res;
      });
    }
    if (pw.UTSquadPitchView?.prototype) {
      hookOnce(pw.UTSquadPitchView.prototype, "setSlots", (orig) => function(slots, ...rest) {
        const res = orig.call(this, slots, ...rest);
        try {
          const ratings = [];
          if (Array.isArray(slots)) {
            for (let i = 0; i < Math.min(11, slots.length); i++) {
              const slot = slots[i];
              const item = safeCall(slot, "getItem") ?? slot?._item ?? slot?.item ?? slot;
              const ovr = Number(item?.rating ?? 0);
              const isPlayerItem = item && typeof item === "object" && !item.isBrick && (typeof item.isPlayer !== "function" || safeCall(item, "isPlayer") !== false) && Number.isFinite(ovr) && ovr > 0;
              ratings.push(isPlayerItem ? ovr : 0);
            }
          }
          const views = this.getSlotViews?.() ?? [];
          views.forEach((sv, idx) => {
            const slot = slots?.[idx];
            const item = safeCall(slot, "getItem") ?? slot?._item ?? slot?.item ?? slot;
            const slotEl = sv?.getRootElement?.();
            const cardEl = sv?._itemView?.__mainViewDiv || sv?._itemView?.__root || slotEl?.querySelector?.(".ut-item-view, .item.player") || slotEl;
            if (cardEl && item && Number(item.id ?? 0) > 0 && Number(item.definitionId ?? 0) > 0) {
              if (cardEl instanceof HTMLElement) {
                cardEl.dataset.fc27ePitchCard = "1";
              }
              pw.__FC27E_HOOK_HANDLERS__?.current?.onRenderCard(cardEl, normalizeEAItem(item));
            }
          });
          if (ratings.length > 0) {
            pw.__FC27E_HOOK_HANDLERS__?.current?.onSBCSquadUpdated?.(ratings);
          }
        } catch {
        }
        return res;
      });
    }
    const extractRatingsFromSquadObj = (sq) => {
      if (!sq) return [];
      const players = safeCall(sq, "getFieldPlayers") ?? sq._players ?? sq.players;
      if (!Array.isArray(players)) return [];
      const ratings = [];
      for (let i = 0; i < Math.min(11, players.length); i++) {
        const slot = players[i];
        const item = safeCall(slot, "getItem") ?? slot?._item ?? slot?.item ?? slot;
        const ovr = Number(item?.rating ?? 0);
        ratings.push(
          item && Number(item.id ?? 0) > 0 && Number(item.definitionId ?? 0) > 0 && ovr > 0 ? ovr : 0
        );
      }
      return ratings;
    };
    if (pw.UTSBCSquadDetailPanelView?.prototype) {
      for (const method of ["init", "render"]) {
        hookOnce(pw.UTSBCSquadDetailPanelView.prototype, method, (orig) => function(...args) {
          const res = orig.apply(this, args);
          try {
            const root = this.getRootElement?.() || this.__root;
            if (root) {
              if (method === "init") {
                setTimeout(() => {
                  pw.__FC27E_HOOK_HANDLERS__?.current?.onSBCPanelReady(root);
                }, 50);
              } else {
                pw.__FC27E_HOOK_HANDLERS__?.current?.onSBCPanelReady(root);
              }
            }
            const sq = this._squad ?? this.squad ?? args[0]?.squad ?? args[0];
            const ratings = extractRatingsFromSquadObj(sq);
            if (ratings.length > 0) {
              pw.__FC27E_HOOK_HANDLERS__?.current?.onSBCSquadUpdated?.(ratings);
            }
          } catch {
          }
          return res;
        });
      }
    }
    for (const ViewCtor of [pw.UTOneClickSBCWorkAreaView, pw.UTStreamlinedSBCWorkAreaView]) {
      if (ViewCtor?.prototype) {
        for (const method of ["init", "render", "updateView", "setViewModel"]) {
          hookOnce(ViewCtor.prototype, method, (orig) => function(...args) {
            const res = orig.apply(this, args);
            try {
              pw.__FC27E_LAST_ONE_CLICK_VIEW__ = this;
              const delegateCtrl = this._delegate ?? this.delegate ?? this._controller ?? this.controller;
              if (delegateCtrl && typeof delegateCtrl === "object") {
                pw.__FC27E_LAST_ONE_CLICK_CTRL__ = delegateCtrl;
              }
              const root = this.getRootElement?.() || this.__root;
              if (root && (method === "init" || method === "render")) {
                pw.__FC27E_HOOK_HANDLERS__?.current?.onSBCPanelReady(root);
              }
            } catch {
            }
            return res;
          });
        }
      }
    }
    for (const CtrlCtor of [
      pw.UTOneClickSBCWorkAreaViewController,
      pw.UTOneClickSBCViewController,
      pw.UTOneClickSBCSplitViewController,
      pw.UTStreamlinedSBCWorkAreaViewController,
      pw.UTStreamlinedSBCViewController
    ]) {
      if (CtrlCtor?.prototype) {
        for (const method of ["init", "viewDidAppear", "viewWillAppear", "renderView", "updateView"]) {
          hookOnce(CtrlCtor.prototype, method, (orig) => function(...args) {
            try {
              pw.__FC27E_LAST_ONE_CLICK_CTRL__ = this;
            } catch {
            }
            return orig.apply(this, args);
          });
        }
      }
    }
    for (const CtrlCtor of [pw.UTSBCSquadSplitViewController, pw.UTSBCChallengesViewController]) {
      if (CtrlCtor?.prototype) {
        hookOnce(CtrlCtor.prototype, "initWithSBCSet", (orig) => function(...args) {
          try {
            if (args[0] && typeof args[0] === "object") {
              pw.__FC27E_CURRENT_SBC_SET__ = args[0];
            }
          } catch {
          }
          return orig.apply(this, args);
        });
      }
    }
    if (pw.UTSBCSetTileView?.prototype) {
      hookOnce(pw.UTSBCSetTileView.prototype, "render", (orig) => function(...args) {
        const res = orig.apply(this, args);
        try {
          const root = this.getRootElement?.() || this.__root;
          const rawSet = this.data ?? this._data ?? args[0];
          if (root && rawSet && typeof rawSet === "object") {
            const summary = normalizeEASBCSet(rawSet, pw);
            pw.__FC27E_HOOK_HANDLERS__?.current?.onRenderSBCTile?.(root, summary);
            const hubRoot = root.closest?.(".ut-sbc-challenges-view, .ut-sbc-hub-view, .ut-sbc-set-list-view, .sbc-set-list") || root.parentElement;
            if (hubRoot && (typeof document === "undefined" || hubRoot !== document.body)) {
              pw.__FC27E_HOOK_HANDLERS__?.current?.onSBCHubReady?.(hubRoot);
            }
          }
        } catch {
        }
        return res;
      });
    }
    const detailViewProtos = [
      pw.UTItemDetailsView?.prototype,
      pw.UTPlayerItemDetailsView?.prototype,
      pw.UTItemDetailsPanelView?.prototype
    ].filter(Boolean);
    for (const proto of detailViewProtos) {
      for (const method of ["render", "renderItem", "setItem", "showItemDetails"]) {
        hookOnce(proto, method, (orig) => function(...args) {
          const res = orig.apply(this, args);
          try {
            const root = this.getRootElement?.() || this.__root || this.__detailPanel;
            const rawItem = args[0]?.item ?? args[0]?._item ?? (args[0] && Number(args[0].definitionId ?? args[0].id ?? 0) > 0 ? args[0] : null) ?? this._item ?? this.item ?? this.data ?? this._data;
            if (root && rawItem && typeof rawItem === "object" && Number(rawItem.definitionId ?? rawItem.resourceId ?? 0) > 0 && (typeof rawItem.isPlayer !== "function" || safeCall(rawItem, "isPlayer") !== false)) {
              pw.__FC27E_HOOK_HANDLERS__?.current?.onPlayerDetailReady?.(
                root,
                normalizeEAItem(rawItem)
              );
            }
          } catch {
          }
          return res;
        });
      }
    }
    const inspectPackStats = (primary, root, secondary) => {
      const rawList = [];
      const seen = /* @__PURE__ */ new Set();
      const addItems = (arr) => {
        if (!Array.isArray(arr)) return;
        for (const entry of arr) {
          const it = entry?.data ?? entry?._data ?? entry?._item ?? entry?.item ?? entry;
          if (!it || typeof it !== "object" || seen.has(it)) continue;
          if (Array.isArray(it.listRows)) {
            addItems(it.listRows);
            continue;
          }
          seen.add(it);
          rawList.push(it);
        }
      };
      const sources = [primary, secondary].filter(Boolean);
      let vmLength = null;
      let sectionsLen = null;
      let listRowsLen = null;
      for (let idx = 0; idx < sources.length; idx++) {
        const src = sources[idx];
        const vm = src?.viewmodel ?? src?._viewmodel ?? safeCall(src, "getViewModel");
        if (vm) {
          if (typeof vm.length === "number") {
            vmLength = vmLength === null ? vm.length : Math.max(vmLength, vm.length);
          }
          addItems(safeCall(vm, "getItems") ?? vm.items ?? vm._items ?? vm._collection);
          addItems(safeCall(vm, "getRegularItemsSection"));
          addItems(safeCall(vm, "getMovableItems"));
          addItems(safeCall(vm, "getUntradeableDuplicates"));
          addItems(safeCall(vm, "getTradeableDuplicates"));
          const disc = safeCall(vm, "getDiscardableInfo");
          addItems(disc?.untradeableDuplicates?.entities);
          addItems(disc?.tradeableDuplicates?.entities);
        }
        if (Array.isArray(src.listRows)) {
          listRowsLen = listRowsLen === null ? src.listRows.length : Math.max(listRowsLen, src.listRows.length);
          addItems(src.listRows);
        }
        const sections = src.sections ?? src._sections;
        if (Array.isArray(sections)) {
          sectionsLen = sectionsLen === null ? sections.length : Math.max(sectionsLen, sections.length);
          for (const sec of sections) {
            addItems(
              sec?.listRows ?? sec?._listRows ?? sec?.items ?? sec?._items ?? sec?.data ?? sec?._data ?? safeCall(sec, "getItems")
            );
          }
        }
        if (idx === 0 && vm && typeof vm.length === "number" && vm.length === 0 && rawList.length === 0) {
          return {
            totalCount: 0,
            duplicateCount: 0,
            hasItems: false,
            knownEmpty: true
          };
        }
      }
      if (rawList.length > 0) {
        const players = rawList.filter(
          (it) => typeof it.isPlayer === "function" ? Boolean(safeCall(it, "isPlayer")) : true
        );
        const dupCount = players.filter(
          (it) => typeof it.isDuplicate === "function" ? Boolean(safeCall(it, "isDuplicate")) : Boolean((Number(it.duplicateId) || 0) > 0 || it.isDuplicate === true)
        ).length;
        return {
          totalCount: players.length > 0 ? players.length : rawList.length,
          duplicateCount: players.length > 0 ? dupCount : 0,
          hasItems: true,
          knownEmpty: false
        };
      }
      const domItems = typeof root?.querySelectorAll === "function" ? root.querySelectorAll(".listFUTItem").length : 0;
      const totalCount = domItems > 0 ? domItems : vmLength && vmLength > 0 ? vmLength : listRowsLen && listRowsLen > 0 ? listRowsLen : void 0;
      const hasItems = Boolean(
        totalCount && totalCount > 0 || sectionsLen !== null && sectionsLen > 0 || listRowsLen !== null && listRowsLen > 0
      );
      const knownEmpty = !hasItems && domItems === 0 && (vmLength === 0 || sectionsLen === 0 && listRowsLen === null || listRowsLen === 0);
      return {
        totalCount,
        hasItems,
        knownEmpty
      };
    };
    const getViewRootEl = (view) => {
      const el = safeCall(view, "getRealElement") || safeCall(view, "getRootElement") || view?.__root || view?.__actionContainer?.parentElement || view?.__actionContainer || null;
      return el && typeof el === "object" ? el : null;
    };
    const notifyPackContainer = (primary, rootEl, secondary, allowRemove = false) => {
      if (!rootEl) return;
      const stats = inspectPackStats(primary, rootEl, secondary);
      if (!stats.hasItems && (!allowRemove || !stats.knownEmpty)) {
        return;
      }
      pw.__FC27E_HOOK_HANDLERS__?.current?.onPackResultsReady?.(rootEl, {
        totalCount: stats.totalCount,
        duplicateCount: stats.duplicateCount,
        hasItems: stats.hasItems
      });
    };
    if (pw.UTUnassignedItemsView?.prototype) {
      hookOnce(
        pw.UTUnassignedItemsView.prototype,
        "renderSection",
        (orig) => function(...args) {
          const res = orig.apply(this, args);
          try {
            if (pw.UTUnassignedItemsView && !(this instanceof pw.UTUnassignedItemsView)) {
              return res;
            }
            const root = getViewRootEl(this);
            notifyPackContainer(this, root, res, false);
          } catch {
          }
          return res;
        }
      );
    }
    if (pw.UTUnassignedItemsViewController?.prototype) {
      hookOnce(
        pw.UTUnassignedItemsViewController.prototype,
        "renderView",
        (orig) => function(...args) {
          const res = orig.apply(this, args);
          try {
            if (pw.UTUnassignedItemsViewController && !(this instanceof pw.UTUnassignedItemsViewController)) {
              return res;
            }
            const view = safeCall(this, "getView") ?? this._view;
            const root = getViewRootEl(view);
            notifyPackContainer(this, root, view, true);
          } catch {
          }
          return res;
        }
      );
    }
    const isPreviewPackContext = (viewOrCtrl, root) => {
      try {
        if (root && (root.matches?.(".ut-unassigned-view, .ut-unassigned-items-view") || Boolean(root.closest?.(".ut-unassigned-view, .ut-unassigned-items-view")))) {
          return false;
        }
        const candidates = [
          viewOrCtrl,
          viewOrCtrl?.viewmodel,
          viewOrCtrl?._viewmodel,
          safeCall(viewOrCtrl, "getViewModel"),
          viewOrCtrl?.pack,
          viewOrCtrl?._pack,
          viewOrCtrl?.data,
          viewOrCtrl?._data
        ].filter(Boolean);
        for (const obj of candidates) {
          if (obj.isPreview === true || obj._isPreview === true || obj.isPreviewPack === true || obj._isPreviewPack === true || typeof obj.isPreview === "function" && safeCall(obj, "isPreview") === true || typeof obj.isPreviewPack === "function" && safeCall(obj, "isPreviewPack") === true) {
            return true;
          }
        }
        if (root && typeof root.querySelector === "function") {
          const rootCls = typeof root.className === "string" ? root.className : "";
          if (/pack-?preview|preview-?pack/i.test(rootCls)) {
            return true;
          }
          const modal = root.closest?.('.ea-dialog-view, .ut-store-reveal-modal, [role="dialog"]') ?? root;
          if (modal.querySelector(
            ".currency-points, .pack-preview-timer, .preview-timer, .ut-pack-preview-timer, .ut-store-pack-preview-view"
          )) {
            return true;
          }
          const headerEl = modal.querySelector(
            "header, .ut-navigation-bar-view, .ea-dialog-view-header, .dialog-header, .title, h1, h2"
          );
          const headerText = headerEl?.textContent ?? "";
          if (/preview\s*pack|pack\s*preview|預覽組合包|预览组合包|預覽包|预览包/i.test(headerText)) {
            return true;
          }
        }
      } catch {
      }
      return false;
    };
    if (pw.UTStoreRevealModalListView?.prototype) {
      for (const method of ["setupFooter", "addItems", "render"]) {
        hookOnce(
          pw.UTStoreRevealModalListView.prototype,
          method,
          (orig) => function(...args) {
            const res = orig.apply(this, args);
            try {
              if (pw.UTStoreRevealModalListView && !(this instanceof pw.UTStoreRevealModalListView)) {
                return res;
              }
              const root = getViewRootEl(this);
              if (root && isPreviewPackContext(this, root)) {
                pw.__FC27E_HOOK_HANDLERS__?.current?.onPackResultsReady?.(root, {
                  hasItems: false
                });
                return res;
              }
              pw.__FC27E_LAST_REVEAL_VIEW__ = this;
              if (root) {
                const secondary = method === "addItems" && Array.isArray(args[0]) ? { listRows: args[0] } : void 0;
                const stats = inspectPackStats(this, root, secondary);
                const showBar = method === "setupFooter" ? true : stats.hasItems || !stats.knownEmpty;
                pw.__FC27E_HOOK_HANDLERS__?.current?.onPackResultsReady?.(root, {
                  totalCount: stats.totalCount,
                  duplicateCount: stats.duplicateCount,
                  hasItems: showBar
                });
              }
            } catch {
            }
            return res;
          }
        );
      }
    }
    try {
      scanVisiblePackOverlay(pw.__FC27E_HOOK_HANDLERS__?.current);
    } catch {
    }
    const sbcTargets = [pw.UTSBCService?.prototype, pw.services?.SBC].filter(Boolean);
    for (const target of sbcTargets) {
      hookOnce(target, "saveChallenge", (orig) => function(...args) {
        try {
          const first = args[0];
          if (first && typeof first === "object") {
            const chId = first.id !== void 0 || first.challengeId !== void 0 ? String(first.id ?? first.challengeId) : void 0;
            const sq = first.squad ?? first._squad ?? safeCall(first, "getSquad");
            if (sq) {
              recordSavedSBCSquad(pw, chId, extractSquadSlotIds(sq));
            }
          }
        } catch {
        }
        return orig.apply(this, args);
      });
      const methods = /* @__PURE__ */ new Set([
        "submitChallenge",
        "submitStreamlinedChallenge",
        "submitOneClickChallenge",
        "submitOneClickSBC",
        "completeChallenge",
        ...discoverMethodNames(target, /^(submit|complete|exchange)/i)
      ]);
      for (const method of methods) {
        hookOnce(target, method, (orig) => function(...args) {
          let preSubmitIds = [];
          let challengeId;
          try {
            const first = args[0];
            if (first && typeof first === "object") {
              if (first.id !== void 0 || first.challengeId !== void 0) {
                challengeId = String(first.id ?? first.challengeId);
              }
            } else if (typeof first === "number" || typeof first === "string" && first.trim()) {
              challengeId = String(first).trim();
            }
            clearPendingSBCSubmit(pw);
            const directIds = extractSubmittedPlayerIds(args);
            const liveIds = directIds.length > 0 ? directIds : readMountedSBCSquadIds(pw, challengeId);
            preSubmitIds = liveIds.length > 0 ? liveIds : getSavedSBCSquadIds(pw, challengeId);
            if (preSubmitIds.length > 0) {
              recordPendingSBCSubmit(pw, challengeId, preSubmitIds);
              recordSavedSBCSquad(pw, challengeId, preSubmitIds);
            }
          } catch {
            preSubmitIds = [];
          }
          const res = orig.apply(this, args);
          attachSuccessObserver(res, () => {
            try {
              emitSBCSubmitOnce(pw, challengeId, preSubmitIds);
            } catch {
            }
          });
          return res;
        });
      }
    }
    const readPackAnimCfg = () => pw.__FC27E_HOOK_HANDLERS__?.current?.getPackAnimationConfig?.() ?? pw.__FC27_ENHANCER__?.settings;
    if (pw.UTPackAnimationView?.prototype) {
      hookOnce(
        pw.UTPackAnimationView.prototype,
        "runAnimation",
        (orig) => function(...args) {
          if (shouldSkipPackAnimation(args[0], readPackAnimCfg())) {
            return;
          }
          return orig.apply(this, args);
        }
      );
    }
    if (pw.UTPackAnimationViewController?.prototype) {
      hookOnce(
        pw.UTPackAnimationViewController.prototype,
        "runAnimation",
        (orig) => function(...args) {
          const item = this?.presentedItem ?? this?._presentedItem ?? args[0];
          if (shouldSkipPackAnimation(item, readPackAnimCfg()) && typeof this?.runCallback === "function") {
            try {
              return this.runCallback();
            } catch {
            }
          }
          return orig.apply(this, args);
        }
      );
    }
    const packEntityProtos = [pw.UTStorePackEntity?.prototype, pw.UTPackEntity?.prototype].filter(Boolean);
    for (const proto of packEntityProtos) {
      const methods = /* @__PURE__ */ new Set([
        "open",
        "openPack",
        "purchase",
        "purchasePack",
        ...discoverMethodNames(proto, /^(open|purchase)/i)
      ]);
      for (const method of methods) {
        hookOnce(proto, method, (orig) => function(...args) {
          const res = orig.apply(this, args);
          attachSuccessObserver(res, () => {
            try {
              pw.__FC27E_LAST_PROTO_MUTATION__ = {
                reason: "pack_open",
                at: Date.now(),
                ids: /* @__PURE__ */ new Set()
              };
              pw.__FC27E_HOOK_HANDLERS__?.current?.onPoolMutated?.({
                reason: "pack_open",
                label: "\u958B\u5305\u5B8C\u6210\uFF0C\u5DF2\u6A19\u8A18\u672A\u5206\u914D\u5340\u66F4\u65B0"
              });
            } catch {
            }
          });
          return res;
        });
      }
    }
    const storeTargets = [pw.UTStoreService?.prototype, pw.services?.Store].filter(Boolean);
    for (const target of storeTargets) {
      const methods = /* @__PURE__ */ new Set([
        "openPack",
        "openMyPack",
        "openPreviewPack",
        "purchasePack",
        "purchase",
        "buyPack",
        "redeemPack",
        "claimPack",
        ...discoverMethodNames(target, /^(open.*pack|purchase|buy.*pack|redeem.*pack|claim.*pack)/i)
      ]);
      for (const method of methods) {
        hookOnce(target, method, (orig) => function(...args) {
          const res = orig.apply(this, args);
          attachSuccessObserver(res, () => {
            try {
              pw.__FC27E_LAST_PROTO_MUTATION__ = {
                reason: "pack_open",
                at: Date.now(),
                ids: /* @__PURE__ */ new Set()
              };
              pw.__FC27E_HOOK_HANDLERS__?.current?.onPoolMutated?.({
                reason: "pack_open",
                label: "\u958B\u5305\u5B8C\u6210\uFF0C\u5DF2\u6A19\u8A18\u672A\u5206\u914D\u5340\u66F4\u65B0"
              });
            } catch {
            }
          });
          return res;
        });
      }
    }
    const objectiveTargets = [pw.UTObjectivesService?.prototype, pw.services?.Objectives].filter(Boolean);
    for (const target of objectiveTargets) {
      const methods = discoverMethodNames(target, /^(claim|redeem)/i);
      for (const method of methods) {
        hookOnce(target, method, (orig) => function(...args) {
          const res = orig.apply(this, args);
          attachSuccessObserver(res, () => {
            try {
              pw.__FC27E_LAST_PROTO_MUTATION__ = {
                reason: "pack_open",
                at: Date.now(),
                ids: /* @__PURE__ */ new Set()
              };
              pw.__FC27E_HOOK_HANDLERS__?.current?.onPoolMutated?.({
                reason: "pack_open",
                label: "\u734E\u52F5\u5DF2\u9818\u53D6\uFF0C\u5DF2\u6A19\u8A18\u672A\u5206\u914D\u5340\u66F4\u65B0"
              });
            } catch {
            }
          });
          return res;
        });
      }
    }
    const itemTargets = [pw.UTItemService?.prototype, pw.services?.Item].filter(Boolean);
    for (const target of itemTargets) {
      const packLikeItemMethods = discoverMethodNames(
        target,
        /^(open.*pack|select.*pick|claim.*pick)/i
      );
      for (const method of packLikeItemMethods) {
        hookOnce(target, method, (orig) => function(...args) {
          const res = orig.apply(this, args);
          attachSuccessObserver(res, () => {
            try {
              pw.__FC27E_LAST_PROTO_MUTATION__ = {
                reason: "pack_open",
                at: Date.now(),
                ids: /* @__PURE__ */ new Set()
              };
              pw.__FC27E_HOOK_HANDLERS__?.current?.onPoolMutated?.({
                reason: "pack_open",
                label: "\u958B\u5305\uFF0F\u9078\u5361\u5B8C\u6210\uFF0C\u5DF2\u6A19\u8A18\u672A\u5206\u914D\u5340\u66F4\u65B0"
              });
            } catch {
            }
          });
          return res;
        });
      }
      const resolvePileDest = (rawPile) => {
        const ItemPile = pw.ItemPile ?? pw.enums?.ItemPile ?? { CLUB: 7, TRANSFER: 5, STORAGE: 11 };
        const num = Number(rawPile);
        if (Number.isFinite(num)) {
          if (num === (ItemPile.STORAGE ?? 11)) return "storage";
          if (num === (ItemPile.CLUB ?? 7)) return "club";
          if (num === (ItemPile.TRANSFER ?? 5)) return "transfer";
        }
        if (typeof rawPile === "string") {
          const low = rawPile.toLowerCase();
          if (low.includes("storage")) return "storage";
          if (low.includes("club")) return "club";
          if (low.includes("transfer") || low.includes("trade")) return "transfer";
        }
        return void 0;
      };
      const extractMovedPlayers = (arg, dest) => {
        const list = Array.isArray(arg) ? arg : [arg];
        const moved = [];
        for (const entry of list) {
          const rawItem = entry?._item ?? entry?.item ?? entry;
          if (!rawItem || typeof rawItem !== "object") continue;
          if (typeof rawItem.isPlayer === "function" && safeCall(rawItem, "isPlayer") === false) {
            continue;
          }
          const id = Number(rawItem.id ?? rawItem._metaData?.id ?? 0);
          const defId = Number(rawItem.definitionId ?? rawItem.resourceId ?? 0);
          if (id > 0 && defId > 0) {
            moved.push(
              normalizeEAItem(rawItem, {
                isStorage: dest === "storage",
                isTransferList: dest === "transfer"
              })
            );
          }
        }
        return moved;
      };
      for (const method of ["move", "swapDuplicateWithClub"]) {
        hookOnce(target, method, (orig) => function(...args) {
          const isInternal = (Number(pw.__FC27E_INTERNAL_MOVE_DEPTH__) || 0) > 0;
          const hasPlayer = containsAnyPlayerOrUnknown(args[0]);
          const moveDestination = method === "swapDuplicateWithClub" ? "club" : resolvePileDest(args[1]);
          let movedItems = [];
          let removedIds = [];
          try {
            if (!isInternal && hasPlayer) {
              removedIds = extractItemIdsFromArg(args[0]);
              movedItems = extractMovedPlayers(args[0], moveDestination);
            }
          } catch {
            movedItems = [];
          }
          const res = orig.apply(this, args);
          if (!isInternal && hasPlayer) {
            attachSuccessObserver(res, () => {
              try {
                markEAItemPilesDirty(pw, ["PURCHASED", "INBOX", "STORAGE", "CLUB", "TRANSFER"]);
                pw.__FC27E_HOOK_HANDLERS__?.current?.onPoolMutated?.({
                  reason: "item_move",
                  removedIds: removedIds.length > 0 ? removedIds : void 0,
                  movedItems: movedItems.length > 0 ? movedItems : void 0,
                  moveDestination,
                  permanent: false,
                  label: "\u5361\u7247\u79FB\u52D5\u5B8C\u6210\uFF0C\u6B63\u5728\u540C\u6B65\u672C\u5730\u5FEB\u53D6..."
                });
              } catch {
              }
            });
          }
          return res;
        });
      }
      hookOnce(target, "redeem", (orig) => function(...args) {
        const res = orig.apply(this, args);
        attachSuccessObserver(res, () => {
          try {
            pw.__FC27E_LAST_PROTO_MUTATION__ = {
              reason: "pack_open",
              at: Date.now(),
              ids: /* @__PURE__ */ new Set()
            };
            pw.__FC27E_HOOK_HANDLERS__?.current?.onPoolMutated?.({
              reason: "pack_open",
              label: "\u9053\u5177\u5DF2\u514C\u63DB\uFF0C\u5DF2\u6A19\u8A18\u672A\u5206\u914D\u5340\u66F4\u65B0"
            });
          } catch {
          }
        });
        return res;
      });
      for (const method of ["discard", "list"]) {
        hookOnce(target, method, (orig) => function(...args) {
          const hasPlayer = containsAnyPlayerOrUnknown(args[0]);
          let removedIds = [];
          try {
            if (hasPlayer) removedIds = extractItemIdsFromArg(args[0]);
          } catch {
            removedIds = [];
          }
          const res = orig.apply(this, args);
          if (hasPlayer) {
            attachSuccessObserver(res, () => {
              try {
                pw.__FC27E_LAST_PROTO_MUTATION__ = {
                  reason: "item_discard",
                  at: Date.now(),
                  ids: new Set(removedIds)
                };
                pw.__FC27E_HOOK_HANDLERS__?.current?.onPoolMutated?.({
                  reason: "item_discard",
                  removedIds,
                  permanent: method === "discard",
                  label: method === "discard" ? "\u5361\u7247\u5DF2\u68C4\u7F6E\uFF0C\u6B63\u5728\u66F4\u65B0\u672C\u5730\u5FEB\u53D6..." : "\u5361\u7247\u5DF2\u4E0A\u67B6\u8F49\u6703\u5E02\u5834\uFF0C\u6B63\u5728\u66F4\u65B0\u672C\u5730\u5FEB\u53D6..."
                });
              } catch {
              }
            });
          }
          return res;
        });
      }
    }
    if (pw.UTUnassignedItemsViewController?.prototype) {
      hookOnce(
        pw.UTUnassignedItemsViewController.prototype,
        "_getUnassignedItems",
        (orig) => function(...args) {
          try {
            markEAItemPilesDirty(pw, ["PURCHASED", "INBOX"]);
          } catch {
          }
          return orig.apply(this, args);
        }
      );
    }
    const squadTargets = [pw.UTSquadService?.prototype, pw.services?.Squad].filter(Boolean);
    for (const target of squadTargets) {
      for (const method of ["requestSquads", "requestSquad", "requestActiveSquad"]) {
        hookOnce(target, method, (orig) => function(...args) {
          const obs = orig.apply(this, args);
          if (obs && typeof obs.observe === "function") {
            obs.observe(this, (_sender, response) => {
              try {
                const raw = response?.response ?? response?.data ?? response;
                const explicitId = method === "requestSquad" && Number(args[0]) > 0 ? String(args[0]) : method === "requestActiveSquad" ? "active" : void 0;
                captureSquadsFromPayload(pw, raw, {
                  explicitSquadId: explicitId,
                  pruneMissing: method === "requestSquads"
                });
              } catch {
              }
            });
          }
          return obs;
        });
      }
      for (const method of ["saveSquad", "setActiveSquad", "deleteSquad"]) {
        hookOnce(target, method, (orig) => function(...args) {
          try {
            if (method === "deleteSquad") {
              const delId = Number(args[0]?.id ?? args[0] ?? 0);
              if (delId > 0) {
                const store = getCapturedSquadStore(pw);
                store.bySquadId.delete(String(delId));
                store.knownIds.delete(delId);
              }
              pw.__FC27E_SQUADS_DIRTY_AT__ = Date.now();
            } else {
              captureSquadsFromPayload(pw, args[0], { markDirty: true });
            }
          } catch {
          }
          return orig.apply(this, args);
        });
      }
    }
    const capturePreSubmitIdsForHttp = (methodRaw, urlRaw, reqBody) => {
      try {
        const sbcMatch = matchSBCSubmitUrl(methodRaw, urlRaw);
        if (!sbcMatch.matched) return [];
        const fromBody = extractItemIdsFromPayload(reqBody);
        const fromMounted = readMountedSBCSquadIds(pw, sbcMatch.challengeId);
        const fromPending = getPendingSBCSubmitIds(pw, sbcMatch.challengeId);
        const captured = fromBody.length > 0 ? fromBody : fromMounted.length > 0 ? fromMounted : fromPending.length > 0 ? fromPending : getSavedSBCSquadIds(pw, sbcMatch.challengeId);
        if (captured.length > 0) {
          recordPendingSBCSubmit(pw, sbcMatch.challengeId, captured);
        }
        return captured;
      } catch {
        return [];
      }
    };
    const handleObservedHttpSuccess = (methodRaw, urlRaw, reqBody, resText, preSubmitIds = []) => {
      const method = String(methodRaw || "GET").toUpperCase();
      const url = String(urlRaw || "");
      if (!url || method === "HEAD" || method === "OPTIONS") return;
      const clubSquadMatch = isClubSquadUrl(url);
      if (clubSquadMatch.matched) {
        if (method === "DELETE" && clubSquadMatch.squadId) {
          const store = getCapturedSquadStore(pw);
          store.bySquadId.delete(clubSquadMatch.squadId);
          const numId = Number(clubSquadMatch.squadId);
          if (Number.isFinite(numId) && numId > 0) store.knownIds.delete(numId);
          pw.__FC27E_SQUADS_DIRTY_AT__ = Date.now();
          return;
        }
        const isMutation = method === "PUT" || method === "POST";
        if (resText) {
          captureSquadsFromPayload(pw, resText, {
            explicitSquadId: clubSquadMatch.squadId,
            pruneMissing: Boolean(clubSquadMatch.isList),
            markDirty: isMutation
          });
        }
        if (isMutation && reqBody) {
          captureSquadsFromPayload(pw, reqBody, {
            explicitSquadId: clubSquadMatch.squadId,
            markDirty: true
          });
        }
        return;
      }
      if (method === "GET") return;
      const squadSaveMatch = url.match(/(?:^|\/)(?:sbs|sbc)\/challenge\/(\d+)\/squad(?:$|\?)/i);
      if (squadSaveMatch && (method === "PUT" || method === "POST")) {
        const savedIds = extractItemIdsFromPayload(reqBody);
        recordSavedSBCSquad(pw, squadSaveMatch[1], savedIds);
        return;
      }
      const sbcMatch = matchSBCSubmitUrl(method, url);
      if (sbcMatch.matched) {
        const reqIds = [...preSubmitIds, ...extractItemIdsFromPayload(reqBody)];
        const candidateIds = reqIds.length > 0 ? reqIds : extractItemIdsFromPayload(resText);
        emitSBCSubmitOnce(pw, sbcMatch.challengeId, candidateIds);
        return;
      }
      if (method === "POST" && /(?:^|\/)(?:purchased\/items|store\/[^?#]*pack|packs?\/)/i.test(url)) {
        const lastProto = pw.__FC27E_LAST_PROTO_MUTATION__;
        if (lastProto?.reason === "pack_open" && Date.now() - Number(lastProto.at || 0) < 1500) {
          return;
        }
        markEAItemPilesDirty(pw, ["PURCHASED", "INBOX"], true);
        pw.__FC27E_LAST_PROTO_MUTATION__ = { reason: "pack_open", at: Date.now(), ids: /* @__PURE__ */ new Set() };
        pw.__FC27E_HOOK_HANDLERS__?.current?.onPoolMutated?.({
          reason: "pack_open",
          label: "\u958B\u5305\u5B8C\u6210\uFF0C\u5DF2\u6A19\u8A18\u672A\u5206\u914D\u5340\u66F4\u65B0"
        });
        return;
      }
      if (method === "DELETE" && /(?:^|\/)item(?:\/|\?|$)/i.test(url)) {
        const match = url.match(/(?:\/item\/|itemIds=)([\d,]+)/i);
        const removedIds = match ? match[1].split(",").map(Number).filter((n) => Number.isFinite(n) && n > 0) : [];
        const lastProto = pw.__FC27E_LAST_PROTO_MUTATION__;
        if (lastProto?.reason === "item_discard" && Date.now() - Number(lastProto.at || 0) < 1500) {
          return;
        }
        pw.__FC27E_LAST_PROTO_MUTATION__ = {
          reason: "item_discard",
          at: Date.now(),
          ids: new Set(removedIds)
        };
        pw.__FC27E_HOOK_HANDLERS__?.current?.onPoolMutated?.({
          reason: "item_discard",
          removedIds,
          label: "\u5361\u7247\u5DF2\u79FB\u9664\uFF0C\u6B63\u5728\u66F4\u65B0\u672C\u5730\u5FEB\u53D6..."
        });
      }
    };
    if (pw.XMLHttpRequest?.prototype && !Object.prototype.hasOwnProperty.call(pw.XMLHttpRequest.prototype, "__fc27eHooked_xhr")) {
      Object.defineProperty(pw.XMLHttpRequest.prototype, "__fc27eHooked_xhr", {
        value: true,
        enumerable: false,
        configurable: true
      });
      const origOpen = pw.XMLHttpRequest.prototype.open;
      const origSend = pw.XMLHttpRequest.prototype.send;
      pw.XMLHttpRequest.prototype.open = function(...args) {
        this.__fc27eMethod = args[0];
        this.__fc27eUrl = typeof args[1] === "string" ? args[1] : String(args[1] ?? "");
        return origOpen.apply(this, args);
      };
      pw.XMLHttpRequest.prototype.send = function(body) {
        const method = this.__fc27eMethod;
        const url = this.__fc27eUrl;
        const reqBody = body;
        const upperMethod = String(method || "GET").toUpperCase();
        const shouldObserve = upperMethod !== "GET" || isClubSquadUrl(url).matched;
        const preSubmitIds = capturePreSubmitIdsForHttp(method, url, reqBody);
        if (shouldObserve && typeof this.addEventListener === "function" && url) {
          this.addEventListener(
            "load",
            () => {
              try {
                if (this.status >= 200 && this.status < 300) {
                  const canReadText = !this.responseType || this.responseType === "text";
                  const resText = canReadText && typeof this.responseText === "string" ? this.responseText : void 0;
                  handleObservedHttpSuccess(method, url, reqBody, resText, preSubmitIds);
                }
              } catch {
              }
            },
            { once: true }
          );
        }
        return origSend.call(this, body);
      };
    }
    if (typeof pw.fetch === "function" && !Object.prototype.hasOwnProperty.call(pw, "__fc27eHooked_fetch")) {
      Object.defineProperty(pw, "__fc27eHooked_fetch", {
        value: true,
        enumerable: false,
        configurable: true
      });
      const origFetch = pw.fetch.bind(pw);
      pw.fetch = function(input, init) {
        const url = typeof input === "string" ? input : typeof input?.url === "string" ? input.url : String(input ?? "");
        const method = String(init?.method ?? input?.method ?? "GET").toUpperCase();
        const reqBody = init?.body;
        const shouldObserve = method !== "GET" || isClubSquadUrl(url).matched;
        const preSubmitIds = capturePreSubmitIdsForHttp(method, url, reqBody);
        const promise = origFetch(input, init);
        if (promise && typeof promise.then === "function" && shouldObserve) {
          promise.then(
            (resp) => {
              try {
                if (resp && resp.ok) {
                  const cloned = typeof resp.clone === "function" ? resp.clone() : null;
                  if (cloned && typeof cloned.text === "function") {
                    cloned.text().then(
                      (txt) => handleObservedHttpSuccess(method, url, reqBody, txt, preSubmitIds),
                      () => handleObservedHttpSuccess(method, url, reqBody, void 0, preSubmitIds)
                    );
                  } else {
                    handleObservedHttpSuccess(method, url, reqBody, void 0, preSubmitIds);
                  }
                }
              } catch {
              }
            },
            () => {
            }
          );
        }
        return promise;
      };
    }
  }
  function scanVisiblePackOverlay(handlers) {
    if (!handlers?.onPackResultsReady) return;
    const pw = getPageWindow();
    const extractStatsFromObj = (primary, root, secondary) => {
      const rawList = [];
      const seen = /* @__PURE__ */ new Set();
      const add = (arr) => {
        if (!Array.isArray(arr)) return;
        for (const entry of arr) {
          const it = entry?.data ?? entry?._data ?? entry?._item ?? entry?.item ?? entry;
          if (!it || typeof it !== "object" || seen.has(it)) continue;
          if (Array.isArray(it.listRows)) {
            add(it.listRows);
            continue;
          }
          seen.add(it);
          rawList.push(it);
        }
      };
      for (const src of [primary, secondary].filter(Boolean)) {
        const vm = src?.viewmodel ?? src?._viewmodel ?? safeCall(src, "getViewModel");
        if (vm) {
          add(safeCall(vm, "getItems") ?? vm.items ?? vm._items ?? vm._collection);
          add(safeCall(vm, "getRegularItemsSection"));
          add(safeCall(vm, "getMovableItems"));
          add(safeCall(vm, "getUntradeableDuplicates"));
          add(safeCall(vm, "getTradeableDuplicates"));
        }
        if (Array.isArray(src.listRows)) add(src.listRows);
        const sections = src.sections ?? src._sections;
        if (Array.isArray(sections)) {
          for (const sec of sections) {
            add(sec?.listRows ?? sec?.items ?? sec?.data ?? safeCall(sec, "getItems"));
          }
        }
      }
      if (rawList.length > 0) {
        const players = rawList.filter(
          (it) => typeof it.isPlayer === "function" ? Boolean(safeCall(it, "isPlayer")) : true
        );
        const dupCount = players.filter(
          (it) => typeof it.isDuplicate === "function" ? Boolean(safeCall(it, "isDuplicate")) : Boolean((Number(it.duplicateId) || 0) > 0 || it.isDuplicate === true)
        ).length;
        return {
          totalCount: players.length > 0 ? players.length : rawList.length,
          duplicateCount: players.length > 0 ? dupCount : 0,
          hasItems: true
        };
      }
      const domItems = typeof root?.querySelectorAll === "function" ? root.querySelectorAll(".listFUTItem").length : 0;
      return {
        totalCount: domItems > 0 ? domItems : void 0,
        hasItems: domItems > 0
      };
    };
    const handledRoots = /* @__PURE__ */ new Set();
    try {
      const revealView = pw.__FC27E_LAST_REVEAL_VIEW__;
      if (revealView) {
        const root = safeCall(revealView, "getRealElement") || safeCall(revealView, "getRootElement") || revealView.__root || revealView.__actionContainer?.parentElement || revealView.__actionContainer;
        if (root && root.isConnected !== false) {
          const stats = extractStatsFromObj(revealView, root);
          if (stats.hasItems) {
            handledRoots.add(root);
            handlers.onPackResultsReady(root, stats);
          }
        }
      }
    } catch {
    }
    try {
      for (const ctrl of collectMountedControllers(pw)) {
        const clsName = String(ctrl?.className ?? ctrl?.constructor?.name ?? "");
        const isUnassigned = pw.UTUnassignedItemsViewController && ctrl instanceof pw.UTUnassignedItemsViewController || /UnassignedItemsViewController|StoreReveal/i.test(clsName) && !/Split/i.test(clsName);
        if (!isUnassigned) continue;
        const view = safeCall(ctrl, "getView") ?? ctrl._view;
        if (ctrl?.isPreview === true || ctrl?._isPreview === true || ctrl?.isPreviewPack === true || view?.isPreview === true || view?._isPreview === true || view?.isPreviewPack === true) {
          continue;
        }
        const root = safeCall(view, "getRealElement") || safeCall(view, "getRootElement") || view?.__root;
        if (!root || root.isConnected === false || handledRoots.has(root)) continue;
        const stats = extractStatsFromObj(ctrl, root, view);
        if (stats.hasItems) {
          handledRoots.add(root);
          handlers.onPackResultsReady(root, stats);
        }
      }
    } catch {
    }
    if (typeof document === "undefined") return;
    try {
      const selectors = [
        ".ut-store-reveal-modal-list-view",
        ".ut-unassigned-items-view",
        ".ut-unassigned-view"
      ];
      for (const sel of selectors) {
        document.querySelectorAll(sel).forEach((el) => {
          if (!el || el.isConnected === false) return;
          const overlapsHandled = Array.from(handledRoots).some(
            (r) => r === el || r.contains?.(el) || el.contains?.(r)
          );
          if (overlapsHandled || el.querySelector(".fc27e-inline-pack-bar")) {
            handledRoots.add(el);
            return;
          }
          const domCount = el.querySelectorAll(".listFUTItem").length;
          if (domCount > 0) {
            handledRoots.add(el);
            handlers.onPackResultsReady?.(el, {
              totalCount: domCount,
              hasItems: true
            });
          }
        });
      }
    } catch {
    }
  }

  // src/bridge/mockBridge.ts
  function makePlayer(p) {
    const quality = p.quality ?? (p.rating >= 75 ? "gold" : p.rating >= 65 ? "silver" : "bronze");
    const isSpecial = quality === "special";
    const holographic = p.holographic ?? "none";
    const isTransferList = p.isTransferList ?? false;
    const isTradeable = isTransferList ? true : p.isTradeable ?? false;
    const isDuplicate = p.isDuplicate ?? false;
    const isStorage = p.isStorage ?? false;
    const isUnassigned = p.isUnassigned ?? false;
    const sourceTag = p.sourceTag ?? (isStorage ? "STO" : isTransferList ? "TL" : isDuplicate ? "DUP" : holographic !== "none" ? "HOLO" : isTradeable ? "TRD" : "UT");
    const rarityId = p.rarityId !== void 0 ? p.rarityId : p.isIcon ? 12 : p.isHero ? 72 : isSpecial ? 3 : p.rating >= 80 ? 1 : 0;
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
      possiblePositions: [p.pos, ...p.altPos ?? []],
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
      isTransferList: isTransferList || void 0,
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
        playStylesPlusCount: p.psPlus ?? (isSpecial ? 2 : p.rating >= 88 ? 1 : 0)
      }
    };
  }
  var MockEABridge = class {
    constructor() {
      __publicField(this, "isMock", true);
      __publicField(this, "clubPlayers", []);
      __publicField(this, "storagePlayers", []);
      __publicField(this, "unassignedPlayers", []);
      __publicField(this, "transferPlayers", []);
      __publicField(this, "activeSquadIds", /* @__PURE__ */ new Set());
      __publicField(this, "challenges", []);
      __publicField(this, "currentChallengeId", "trad-84-hybrid");
      __publicField(this, "maxStorage", 100);
      __publicField(this, "lastNotification", "");
      __publicField(this, "selectedStreamlinedItemIds", []);
      __publicField(this, "syncMainViewCount", 0);
      __publicField(this, "syncMainViewHistory", []);
      this.resetData();
    }
    resetData() {
      const active = [
        makePlayer({ id: 1001, defId: 5001, name: "K. Mbapp\xE9", rating: 91, pos: "ST", altPos: ["LW"], teamId: 243, leagueId: 53, nationId: 18, price: 145e4, pac: 97, sho: 90, pas: 80, dri: 92, def: 36, phy: 78, sm: 5, wf: 4, psPlus: 2 }),
        makePlayer({ id: 1002, defId: 5002, name: "A. Putellas", rating: 90, pos: "CM", altPos: ["CAM"], teamId: 116325, normClubId: 241, leagueId: 2222, nationId: 45, quality: "special", holographic: "pristine", price: 98e4, pac: 84, sho: 90, pas: 92, dri: 92, def: 72, phy: 78, sm: 5, wf: 5, psPlus: 3 }),
        makePlayer({ id: 1003, defId: 5003, name: "R. Gullit", rating: 90, pos: "CAM", altPos: ["CM", "ST"], teamId: 0, leagueId: 2118, nationId: 34, quality: "special", isIcon: true, price: 32e5, pac: 86, sho: 88, pas: 89, dri: 88, def: 82, phy: 89, sm: 4, wf: 5, psPlus: 2 }),
        makePlayer({ id: 1004, defId: 5004, name: "L. Yamal", rating: 88, pos: "RW", altPos: ["RM"], teamId: 241, leagueId: 53, nationId: 45, quality: "special", holographic: "regular", sourceTag: "EVO", price: 42e4, pac: 91, sho: 85, pas: 87, dri: 93, def: 42, phy: 66, sm: 5, wf: 4, psPlus: 2 })
      ];
      this.activeSquadIds = new Set(active.map((p) => p.id));
      const club = [
        ...active,
        makePlayer({ id: 1010, defId: 5010, name: "J. Maddison", rating: 86, pos: "CAM", altPos: ["CM"], teamId: 18, leagueId: 13, nationId: 14, sourceTag: "SBC", price: 18500, pac: 79, sho: 84, pas: 88, dri: 88, def: 58, phy: 65, sm: 4, wf: 4 }),
        makePlayer({ id: 1011, defId: 5011, name: "A. Mac Allister", rating: 86, pos: "CM", altPos: ["CDM"], teamId: 9, leagueId: 13, nationId: 52, sourceTag: "OBJ", price: 16200, pac: 72, sho: 82, pas: 86, dri: 85, def: 77, phy: 76, sm: 3, wf: 4 }),
        makePlayer({ id: 1012, defId: 5012, name: "M. Terrier", rating: 85, pos: "LW", altPos: ["LM"], teamId: 32, leagueId: 19, nationId: 18, sourceTag: "SP", price: 11e3, pac: 83, sho: 84, pas: 80, dri: 85, def: 48, phy: 74 }),
        // Premier League fodder
        makePlayer({ id: 1101, defId: 6101, name: "G. Vicario", rating: 84, pos: "GK", teamId: 18, leagueId: 13, nationId: 27, price: 1700 }),
        makePlayer({ id: 1102, defId: 6102, name: "N. Pope", rating: 83, pos: "GK", teamId: 13, leagueId: 13, nationId: 14, price: 950 }),
        makePlayer({ id: 1103, defId: 6103, name: "A. Robertson", rating: 85, pos: "LB", altPos: ["LWB"], teamId: 9, leagueId: 13, nationId: 42, price: 4300 }),
        makePlayer({ id: 1104, defId: 6104, name: "L. Shaw", rating: 82, pos: "LB", altPos: ["CB"], teamId: 11, leagueId: 13, nationId: 14, price: 750 }),
        makePlayer({ id: 1105, defId: 6105, name: "J. Stones", rating: 85, pos: "CB", altPos: ["CDM"], teamId: 10, leagueId: 13, nationId: 14, price: 4200 }),
        makePlayer({ id: 1106, defId: 6106, name: "L. Mart\xEDnez", rating: 84, pos: "CB", altPos: ["LB"], teamId: 11, leagueId: 13, nationId: 52, price: 1650 }),
        makePlayer({ id: 1107, defId: 6107, name: "K. Trippier", rating: 83, pos: "RB", altPos: ["RM"], teamId: 13, leagueId: 13, nationId: 14, price: 900 }),
        makePlayer({ id: 1108, defId: 6108, name: "B. White", rating: 84, pos: "RB", altPos: ["CB"], teamId: 1, leagueId: 13, nationId: 14, price: 1600 }),
        makePlayer({ id: 1109, defId: 6109, name: "J. Palhinha", rating: 85, pos: "CDM", altPos: ["CM"], teamId: 144, leagueId: 13, nationId: 38, price: 4400 }),
        makePlayer({ id: 1110, defId: 6110, name: "D. Rice", rating: 87, pos: "CDM", altPos: ["CM"], teamId: 1, leagueId: 13, nationId: 14, price: 11800, isTradeable: true }),
        makePlayer({ id: 1111, defId: 6111, name: "B. Guimar\xE3es", rating: 85, pos: "CM", altPos: ["CDM"], teamId: 13, leagueId: 13, nationId: 54, price: 4500 }),
        makePlayer({ id: 1112, defId: 6112, name: "M. Kova\u010Di\u0107", rating: 83, pos: "CM", altPos: ["CDM"], teamId: 10, leagueId: 13, nationId: 10, price: 950 }),
        makePlayer({ id: 1113, defId: 6113, name: "J. Grealish", rating: 84, pos: "LW", altPos: ["LM"], teamId: 10, leagueId: 13, nationId: 14, price: 1650 }),
        makePlayer({ id: 1114, defId: 6114, name: "J. Bowen", rating: 83, pos: "RW", altPos: ["RM", "ST"], teamId: 19, leagueId: 13, nationId: 14, price: 950 }),
        makePlayer({ id: 1115, defId: 6115, name: "O. Watkins", rating: 85, pos: "ST", teamId: 2, leagueId: 13, nationId: 14, price: 4300 }),
        makePlayer({ id: 1116, defId: 6116, name: "B. Silva", rating: 88, pos: "CM", altPos: ["RW", "CAM"], teamId: 10, leagueId: 13, nationId: 38, price: 16800 }),
        makePlayer({ id: 1117, defId: 6117, name: "Alisson", rating: 89, pos: "GK", teamId: 9, leagueId: 13, nationId: 54, price: 24500 }),
        makePlayer({ id: 1118, defId: 6118, name: "M. \xD8degaard", rating: 89, pos: "CAM", altPos: ["CM"], teamId: 1, leagueId: 13, nationId: 36, price: 24200 }),
        makePlayer({ id: 1119, defId: 6119, name: "Saka", rating: 87, pos: "RW", altPos: ["RM"], teamId: 1, leagueId: 13, nationId: 14, price: 12500 }),
        // LaLiga & Liga F (testing Men's/Women's normalized clubId)
        makePlayer({ id: 1201, defId: 6201, name: "U. Sim\xF3n", rating: 83, pos: "GK", teamId: 448, leagueId: 53, nationId: 45, price: 950 }),
        makePlayer({ id: 1202, defId: 6202, name: "I. Mart\xEDnez", rating: 83, pos: "CB", teamId: 241, leagueId: 53, nationId: 45, price: 950 }),
        makePlayer({ id: 1203, defId: 6203, name: "A. Christensen", rating: 83, pos: "CB", altPos: ["CDM"], teamId: 241, leagueId: 53, nationId: 13, price: 900 }),
        makePlayer({ id: 1204, defId: 6204, name: "M. Le\xF3n", rating: 88, pos: "CB", teamId: 116325, normClubId: 241, leagueId: 2222, nationId: 45, price: 16500 }),
        makePlayer({ id: 1205, defId: 6205, name: "D. Carvajal", rating: 86, pos: "RB", altPos: ["RWB"], teamId: 243, leagueId: 53, nationId: 45, price: 7600 }),
        makePlayer({ id: 1206, defId: 6206, name: "D. Parejo", rating: 85, pos: "CM", altPos: ["CDM"], teamId: 483, leagueId: 53, nationId: 45, price: 4200 }),
        makePlayer({ id: 1207, defId: 6207, name: "Koke", rating: 83, pos: "CM", altPos: ["CDM"], teamId: 240, leagueId: 53, nationId: 45, price: 900 }),
        makePlayer({ id: 1208, defId: 6208, name: "A. Morata", rating: 83, pos: "ST", teamId: 47, leagueId: 31, nationId: 45, price: 900 }),
        makePlayer({ id: 1209, defId: 6209, name: "F. Torres", rating: 82, pos: "LW", altPos: ["RW", "ST"], teamId: 241, leagueId: 53, nationId: 45, price: 700 }),
        makePlayer({ id: 1210, defId: 6210, name: "L. Modri\u0107", rating: 86, pos: "CM", teamId: 243, leagueId: 53, nationId: 10, price: 7500, isTradeable: true }),
        // Low-rated & bronze/silver fodder for Daily Upgrade
        makePlayer({ id: 1301, defId: 6301, name: "J. Ward", rating: 74, pos: "RB", teamId: 1799, leagueId: 13, nationId: 14, quality: "silver", price: 250 }),
        makePlayer({ id: 1302, defId: 6302, name: "T. Cairney", rating: 73, pos: "CM", teamId: 144, leagueId: 13, nationId: 42, quality: "silver", price: 250 }),
        makePlayer({ id: 1303, defId: 6303, name: "S. Longstaff", rating: 76, pos: "CM", teamId: 13, leagueId: 13, nationId: 14, quality: "gold", price: 400 }),
        makePlayer({ id: 1304, defId: 6304, name: "H. Reed", rating: 77, pos: "CDM", teamId: 144, leagueId: 13, nationId: 14, quality: "gold", price: 400 }),
        makePlayer({ id: 1305, defId: 6305, name: "A. Barnes", rating: 64, pos: "ST", teamId: 1792, leagueId: 14, nationId: 14, quality: "bronze", price: 200 }),
        makePlayer({ id: 1306, defId: 6306, name: "L. Evans", rating: 63, pos: "CB", teamId: 1939, leagueId: 60, nationId: 50, quality: "bronze", price: 200 }),
        makePlayer({ id: 1307, defId: 6307, name: "M. Kelly", rating: 62, pos: "GK", teamId: 1961, leagueId: 60, nationId: 14, quality: "bronze", price: 200 }),
        makePlayer({ id: 1308, defId: 6308, name: "C. Gallagher", rating: 81, pos: "CM", altPos: ["CAM", "CDM"], teamId: 240, leagueId: 53, nationId: 14, quality: "gold", price: 550 }),
        makePlayer({ id: 1309, defId: 6309, name: "D. Calvert-Lewin", rating: 81, pos: "ST", teamId: 7, leagueId: 13, nationId: 14, quality: "gold", price: 550 }),
        makePlayer({ id: 1310, defId: 6310, name: "E. Konsa", rating: 82, pos: "CB", altPos: ["RB"], teamId: 2, leagueId: 13, nationId: 14, quality: "gold", price: 700 }),
        makePlayer({ id: 1311, defId: 6311, name: "R. James", rating: 82, pos: "RB", teamId: 5, leagueId: 13, nationId: 14, quality: "gold", price: 750 }),
        // Extra Serie A / Bundesliga for hybrid / chem testing
        makePlayer({ id: 1401, defId: 6401, name: "A. Bastoni", rating: 87, pos: "CB", teamId: 44, leagueId: 31, nationId: 27, price: 11800 }),
        makePlayer({ id: 1402, defId: 6402, name: "N. Barella", rating: 87, pos: "CM", teamId: 44, leagueId: 31, nationId: 27, price: 11900 }),
        makePlayer({ id: 1403, defId: 6403, name: "L. Mart\xEDnez", rating: 89, pos: "ST", teamId: 44, leagueId: 31, nationId: 52, price: 24600 }),
        makePlayer({ id: 1404, defId: 6404, name: "J. Tah", rating: 86, pos: "CB", teamId: 32, leagueId: 19, nationId: 21, price: 7500 }),
        makePlayer({ id: 1405, defId: 6405, name: "M. Neuer", rating: 86, pos: "GK", teamId: 21, leagueId: 19, nationId: 21, price: 7600 })
      ];
      const storage = [
        makePlayer({ id: 2001, defId: 6101, name: "G. Vicario", rating: 84, pos: "GK", teamId: 18, leagueId: 13, nationId: 27, isStorage: true, isDuplicate: true, price: 1700 }),
        makePlayer({ id: 2002, defId: 6106, name: "L. Mart\xEDnez", rating: 84, pos: "CB", altPos: ["LB"], teamId: 11, leagueId: 13, nationId: 52, isStorage: true, isDuplicate: true, price: 1650 }),
        makePlayer({ id: 2003, defId: 6108, name: "B. White", rating: 84, pos: "RB", altPos: ["CB"], teamId: 1, leagueId: 13, nationId: 14, isStorage: true, isDuplicate: true, price: 1600 }),
        makePlayer({ id: 2004, defId: 6113, name: "J. Grealish", rating: 84, pos: "LW", altPos: ["LM"], teamId: 10, leagueId: 13, nationId: 14, isStorage: true, isDuplicate: true, price: 1650 }),
        makePlayer({ id: 2005, defId: 6206, name: "D. Parejo", rating: 85, pos: "CM", altPos: ["CDM"], teamId: 483, leagueId: 53, nationId: 45, isStorage: true, isDuplicate: true, price: 4200 }),
        makePlayer({ id: 2006, defId: 6206, name: "D. Parejo", rating: 85, pos: "CM", altPos: ["CDM"], teamId: 483, leagueId: 53, nationId: 45, isStorage: true, isDuplicate: true, price: 4200 })
      ];
      const unassigned = [
        makePlayer({ id: 3001, defId: 6109, name: "J. Palhinha", rating: 85, pos: "CDM", altPos: ["CM"], teamId: 144, leagueId: 13, nationId: 38, isUnassigned: true, isDuplicate: true, isTradeable: false, price: 4400 }),
        makePlayer({ id: 3002, defId: 6102, name: "N. Pope", rating: 83, pos: "GK", teamId: 13, leagueId: 13, nationId: 14, isUnassigned: true, isDuplicate: true, isTradeable: false, price: 950 }),
        makePlayer({ id: 3003, defId: 6114, name: "J. Bowen", rating: 83, pos: "RW", altPos: ["RM", "ST"], teamId: 19, leagueId: 13, nationId: 14, isUnassigned: true, isDuplicate: true, isTradeable: true, price: 950 }),
        makePlayer({ id: 3004, defId: 7999, name: "M. Merino", rating: 84, pos: "CM", teamId: 1, leagueId: 13, nationId: 45, isUnassigned: true, isDuplicate: false, isTradeable: false, price: 1800 })
      ];
      this.clubPlayers = club;
      this.storagePlayers = storage;
      this.unassignedPlayers = unassigned;
      this.transferPlayers = [
        // Duplicate of Club L. Modrić (id 1210) -> submitting Club Modrić unblocks this TL slot
        {
          ...makePlayer({ id: 4001, defId: 6210, name: "L. Modri\u0107", rating: 86, pos: "CM", teamId: 243, leagueId: 53, nationId: 10, isTradeable: true, isTransferList: true, price: 7500 }),
          relistCount: 3,
          boughtFor: 6800
        },
        // Unrelated idle Transfer List card (not in Club) -> MUST NEVER be picked directly by SBC or moved before/after submit
        {
          ...makePlayer({ id: 4002, defId: 6491, name: "J. Maddison", rating: 84, pos: "CAM", altPos: ["CM"], teamId: 18, leagueId: 13, nationId: 14, isTradeable: true, isTransferList: true, price: 1650 }),
          relistCount: 1,
          boughtFor: 1400
        }
      ];
      const trad84 = {
        kind: "traditional",
        id: "trad-84-hybrid",
        setId: "mock-84x5",
        name: "84+ \u82F1\u8D85\u6DF7\u5408\u5347\u7D1A\u6311\u6230",
        setName: "84+ x5 Upgrade",
        description: "\u63DB\u53D6 1 \u500B 84+ x5 \u7A00\u6709\u91D1\u5361\u7403\u54E1\u5305\uFF08\u4E0D\u53EF\u4EA4\u6613\uFF09",
        repeatable: true,
        timesCompleted: 0,
        challengesCount: 1,
        awards: [
          {
            kind: "pack",
            label: "84+ x5 Rare Gold Players Pack",
            isTradeable: false,
            isGroupReward: true,
            minRating: 84,
            playerCount: 5
          }
        ],
        formationName: "4-3-3",
        formation: ["GK", "LB", "CB", "CB", "RB", "CDM", "CM", "CM", "LW", "ST", "RW"],
        brickIndices: [],
        existingPlayers: new Array(11).fill(null),
        constraints: [
          { requirementKey: "TEAM_RATING", scope: "GREATER", count: 0, eligibilityValues: [84], label: "\u7403\u968A\u8A55\u5206" },
          { requirementKey: "CHEMISTRY_POINTS", scope: "GREATER", count: 0, eligibilityValues: [18], label: "\u7403\u968A\u5316\u5B78" },
          { requirementKey: "LEAGUE_ID", scope: "GREATER", count: 5, eligibilityValues: [13], label: "\u82F1\u8D85\u7403\u54E1" }
        ]
      };
      const tradPuzzle = {
        kind: "traditional",
        id: "trad-club-puzzle",
        setId: "mock-club-puzzle",
        name: "\u570B\u5BB6\u7403\u6703\u62FC\u5716\u6311\u6230",
        setName: "\u57FA\u790E\u9032\u968E\u6311\u6230",
        description: "\u5B8C\u6210\u62FC\u5716\u5373\u53EF\u7372\u5F97 Rare Players Pack (\u53EF\u4EA4\u6613)",
        repeatable: false,
        timesCompleted: 0,
        challengesCount: 1,
        awards: [
          {
            kind: "pack",
            label: "Rare Players Pack",
            isTradeable: true,
            isGroupReward: true
          }
        ],
        formationName: "4-4-2",
        formation: ["GK", "LB", "CB", "CB", "RB", "LM", "CM", "CM", "RM", "ST", "ST"],
        brickIndices: [],
        existingPlayers: new Array(11).fill(null),
        constraints: [
          { requirementKey: "TEAM_RATING", scope: "GREATER", count: 0, eligibilityValues: [83], label: "\u7403\u968A\u8A55\u5206" },
          { requirementKey: "LEAGUE_COUNT", scope: "GREATER", count: 0, eligibilityValues: [2], label: "\u4E0D\u540C\u806F\u8CFD\u6578" },
          { requirementKey: "SAME_CLUB_COUNT", scope: "LOWER", count: 0, eligibilityValues: [3], label: "\u540C\u7403\u6703\u6700\u591A" },
          { requirementKey: "PLAYER_MIN_OVR", scope: "GREATER", count: 3, eligibilityValues: [85], label: "85+ \u7403\u54E1\u6578" }
        ]
      };
      const potmReward = makePlayer({
        id: 99001,
        defId: 99001,
        name: "B. Saka POTM",
        rating: 90,
        pos: "RW",
        altPos: ["RM", "LW"],
        teamId: 1,
        leagueId: 13,
        nationId: 14,
        quality: "special",
        rarityId: 42,
        rarityName: "POTM",
        pac: 91,
        sho: 88,
        pas: 89,
        dri: 92,
        def: 62,
        phy: 79,
        sm: 4,
        wf: 4,
        psPlus: 2
      });
      const streamlined = {
        kind: "streamlined",
        id: "streamlined-potm",
        setId: "mock-potm-saka",
        name: "\u672C\u6708\u6700\u4F73\u7403\u54E1 (FC 27 Streamlined)",
        setName: "Premier League POTM Saka",
        description: "\u7D2F\u7A4D Streamlined \u5206\u6578\u63DB\u53D6 90 OVR POTM Saka",
        repeatable: false,
        timesCompleted: 0,
        challengesCount: 1,
        awards: [
          {
            kind: "player",
            label: "B. Saka POTM (90)",
            isTradeable: false,
            isGroupReward: true,
            rewardPlayer: potmReward,
            minRating: 90,
            playerCount: 1
          }
        ],
        targetScore: 1400,
        currentScore: 320,
        minRating: 75,
        maxSubmitBatch: 15
      };
      this.challenges = [trad84, tradPuzzle, streamlined];
      this.currentChallengeId = trad84.id;
    }
    async getClubPlayers(_forceRefresh = false, onProgress) {
      onProgress?.({
        phase: "club",
        page: 1,
        fetchedCount: this.clubPlayers.length,
        message: `\u6B63\u5728\u8B80\u53D6\u7403\u6703\u5361\u6C60\uFF08${this.clubPlayers.length} \u5F35\uFF09...`
      });
      return this.clubPlayers.slice();
    }
    async getStoragePlayers(_forceRefresh = false, onProgress) {
      onProgress?.({
        phase: "storage",
        page: 1,
        fetchedCount: this.storagePlayers.length,
        message: `\u6B63\u5728\u8B80\u53D6 SBC \u5009\u5EAB\uFF08${this.storagePlayers.length} \u5F35\uFF09...`
      });
      return this.storagePlayers.slice();
    }
    async getUnassignedPlayers(onProgress, _forceRefresh = false) {
      onProgress?.({
        phase: "unassigned",
        fetchedCount: this.unassignedPlayers.length,
        message: `\u6B63\u5728\u8B80\u53D6\u672A\u5206\u914D\u5340\uFF08${this.unassignedPlayers.length} \u5F35\uFF09...`
      });
      return this.unassignedPlayers.slice();
    }
    async getTransferPlayers(_forceRefresh = false, onProgress) {
      onProgress?.({
        phase: "transfer",
        fetchedCount: this.transferPlayers.length,
        message: `\u6B63\u5728\u8B80\u53D6\u8F49\u6703\u540D\u55AE\uFF08\u9592\u7F6E ${this.transferPlayers.length} \u5F35\uFF09...`
      });
      return this.transferPlayers.slice();
    }
    invalidateCache(_scopes) {
    }
    hasWarmInventoryCache() {
      return true;
    }
    hasAllInventoryScopesWarm() {
      return true;
    }
    getCachedInventorySnapshot() {
      return mergeInventoryWithTransferList(
        this.storagePlayers,
        this.unassignedPlayers,
        this.clubPlayers,
        this.transferPlayers
      );
    }
    getCachedScopeCounts() {
      return {
        club: this.clubPlayers.length,
        storage: this.storagePlayers.length,
        storageMax: this.maxStorage,
        unassigned: this.unassignedPlayers.length,
        unassignedDuplicates: this.unassignedPlayers.filter((i) => i.isDuplicate).length,
        transferIdle: this.transferPlayers.length,
        clubAgeMs: 0
      };
    }
    removeItemsFromCache(ids, _permanent = true) {
      if (!ids || ids.length === 0) return;
      const idSet = new Set(ids);
      this.clubPlayers = this.clubPlayers.filter((p) => !idSet.has(p.id));
      this.storagePlayers = this.storagePlayers.filter((p) => !idSet.has(p.id));
      this.unassignedPlayers = this.unassignedPlayers.filter((p) => !idSet.has(p.id));
      this.transferPlayers = this.transferPlayers.filter((p) => !idSet.has(p.id));
    }
    applyLocalMoveToCache(items, destination) {
      for (const item of items) {
        const removeFrom = (arr) => arr.filter((p) => p.id !== item.id);
        this.unassignedPlayers = removeFrom(this.unassignedPlayers);
        this.storagePlayers = removeFrom(this.storagePlayers);
        this.clubPlayers = removeFrom(this.clubPlayers);
        this.transferPlayers = removeFrom(this.transferPlayers);
        if (destination === "storage") {
          this.storagePlayers.push({
            ...item,
            isStorage: true,
            isUnassigned: false,
            isTransferList: false,
            isTradeable: false,
            sourceTag: "STO"
          });
        } else if (destination === "club") {
          this.clubPlayers.push({
            ...item,
            isStorage: false,
            isUnassigned: false,
            isTransferList: false,
            isDuplicate: false,
            sourceTag: item.isTradeable ? "TRD" : "UT"
          });
        } else {
          this.transferPlayers.push({
            ...item,
            isStorage: false,
            isUnassigned: false,
            isTransferList: true,
            isTradeable: true,
            sourceTag: "TL"
          });
        }
      }
    }
    async getAllInventory(onProgress, _forceRefresh = false) {
      const storage = await this.getStoragePlayers(false, onProgress);
      const unassigned = await this.getUnassignedPlayers(onProgress);
      const transfer = await this.getTransferPlayers(false, onProgress);
      const club = await this.getClubPlayers(false, onProgress);
      const all = mergeInventoryWithTransferList(storage, unassigned, club, transfer);
      onProgress?.({
        phase: "done",
        fetchedCount: all.length,
        message: `\u5361\u6C60\u8B80\u53D6\u5B8C\u6210\uFF1A\u5171 ${all.length} \u5F35\uFF08\u7403\u6703 ${club.length} \xB7 \u5009\u5EAB ${storage.length} \xB7 \u8F49\u6703\u540D\u55AE\u9592\u7F6E ${transfer.length} \xB7 \u672A\u5206\u914D ${unassigned.length}\uFF09`
      });
      return all;
    }
    async getActiveSquadPlayerIds() {
      return new Set(this.activeSquadIds);
    }
    async getStorageCapacity() {
      return { used: this.storagePlayers.length, max: this.maxStorage };
    }
    async listChallenges() {
      return this.challenges.slice();
    }
    async selectChallenge(id) {
      const found = this.challenges.find((c) => c.id === id);
      if (found) {
        this.currentChallengeId = found.id;
        this.selectedStreamlinedItemIds = [];
      }
      return found ?? null;
    }
    async getCurrentChallenge() {
      return this.challenges.find((c) => c.id === this.currentChallengeId) ?? this.challenges[0] ?? null;
    }
    async saveTraditionalSquad(challenge, squad) {
      if (squad.some((p) => Boolean(p && p.isTransferList))) {
        return {
          success: false,
          message: "\u4E0D\u53EF\u76F4\u63A5\u7528\u8F49\u6703\u540D\u55AE\uFF08Transfer List\uFF09\u7403\u54E1\u586B\u5165 SBC\uFF1B\u8ACB\u53EA\u4F7F\u7528\u7403\u6703\uFF0FSBC \u5009\u5EAB\u7403\u54E1\uFF0C\u63D0\u4EA4\u5F8C\u518D\u5C07\u8F49\u6703\u540D\u55AE\u540C\u5361\u9001\u8FD4\u7403\u6703"
        };
      }
      const idx = this.challenges.findIndex((c) => c.id === challenge.id);
      if (idx >= 0 && this.challenges[idx].kind === "traditional") {
        this.challenges[idx].existingPlayers = squad.slice(0, 11);
      }
      const unblockCount = squad.filter((p) => Boolean(p && p.hasTransferListDuplicate)).length;
      return {
        success: true,
        message: unblockCount > 0 ? `\u5DF2\u586B\u5165\u7403\u6703\uFF0F\u5009\u5EAB\u9663\u5BB9\uFF08\u542B ${unblockCount} \u4F4D\u8F49\u6703\u540C\u5361\uFF0C\u63D0\u4EA4\u5F8C\u5373\u53EF\u5C07\u8F49\u6703\u540C\u5361\u9001\u8FD4\u7403\u6703\uFF09` : `\u5DF2\u5C07 ${squad.filter(Boolean).length} \u4F4D\u7403\u54E1\u586B\u5165\u300C${challenge.name}\u300D`
      };
    }
    async selectStreamlinedItems(challenge, items) {
      if (items.some((p) => Boolean(p && p.isTransferList))) {
        return {
          success: false,
          selectedCount: 0,
          message: "\u4E0D\u53EF\u76F4\u63A5\u7528\u8F49\u6703\u540D\u55AE\uFF08Transfer List\uFF09\u7403\u54E1\u52FE\u9078 SBC\uFF1B\u8ACB\u53EA\u4F7F\u7528\u7403\u6703\uFF0FSBC \u5009\u5EAB\u7403\u54E1\uFF0C\u63D0\u4EA4\u5F8C\u518D\u5C07\u8F49\u6703\u540D\u55AE\u540C\u5361\u9001\u8FD4\u7403\u6703"
        };
      }
      this.selectedStreamlinedItemIds = items.filter((p) => Boolean(p && p.id > 0)).map((p) => p.id);
      if (this.selectedStreamlinedItemIds.length === 0) {
        return {
          success: true,
          selectedCount: 0,
          message: `\u5DF2\u6E05\u7A7A\u300C${challenge.name}\u300DStreamlined \u52FE\u9078`
        };
      }
      return {
        success: true,
        selectedCount: this.selectedStreamlinedItemIds.length,
        message: `\u5DF2\u81EA\u52D5\u52FE\u9078 ${this.selectedStreamlinedItemIds.length} \u4F4D\u7403\u54E1\u5230\u300C${challenge.name}\u300D`
      };
    }
    async submitStreamlinedItems(challenge, items) {
      if (items.some((p) => Boolean(p && p.isTransferList))) {
        return {
          success: false,
          newScore: challenge.currentScore,
          message: "\u4E0D\u53EF\u76F4\u63A5\u7528\u8F49\u6703\u540D\u55AE\uFF08Transfer List\uFF09\u7403\u54E1\u63D0\u4EA4 SBC\uFF1B\u8ACB\u53EA\u4F7F\u7528\u7403\u6703\uFF0FSBC \u5009\u5EAB\u7403\u54E1\uFF0C\u63D0\u4EA4\u5F8C\u518D\u5C07\u8F49\u6703\u540D\u55AE\u540C\u5361\u9001\u8FD4\u7403\u6703"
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
      if (idx >= 0 && this.challenges[idx].kind === "streamlined") {
        this.challenges[idx].currentScore = newScore;
      }
      return {
        success: true,
        newScore,
        message: `\u5DF2\u63D0\u4EA4 ${items.length} \u4F4D\u7403\u54E1 (+${added} \u5206\uFF0C\u7E3D\u9032\u5EA6 ${newScore}/${challenge.targetScore})`
      };
    }
    async moveItem(item, destination) {
      const removeFrom = (arr) => arr.filter((p) => p.id !== item.id);
      this.unassignedPlayers = removeFrom(this.unassignedPlayers);
      this.storagePlayers = removeFrom(this.storagePlayers);
      this.clubPlayers = removeFrom(this.clubPlayers);
      this.transferPlayers = removeFrom(this.transferPlayers);
      if (destination === "storage") {
        if (this.storagePlayers.length >= this.maxStorage) {
          return { success: false, message: "SBC \u5009\u5EAB\u5DF2\u6EFF" };
        }
        this.storagePlayers.push({
          ...item,
          isStorage: true,
          isUnassigned: false,
          isTransferList: false,
          sourceTag: "STO"
        });
        return { success: true, message: `${item.name} \u5DF2\u9001\u5165 SBC \u5009\u5EAB` };
      }
      if (destination === "transfer") {
        this.transferPlayers.push({
          ...item,
          isStorage: false,
          isUnassigned: false,
          isTransferList: true,
          isTradeable: true,
          sourceTag: "TL"
        });
        return { success: true, message: `${item.name} \u5DF2\u9001\u81F3\u8F49\u6703\u540D\u55AE` };
      }
      this.clubPlayers.push({
        ...item,
        isStorage: false,
        isUnassigned: false,
        isTransferList: false,
        isDuplicate: false,
        sourceTag: item.isTradeable ? "TRD" : "UT"
      });
      return { success: true, message: `${item.name} \u5DF2\u6536\u5165\u7403\u6703` };
    }
    async moveItemsBatch(items, destination) {
      const movedIds = [];
      for (const item of items) {
        const res = await this.moveItem(item, destination);
        if (res.success) movedIds.push(item.id);
      }
      return {
        success: movedIds.length > 0,
        movedIds,
        message: `\u5DF2\u6279\u6B21\u79FB\u52D5 ${movedIds.length}/${items.length} \u5F35\u5361`
      };
    }
    async syncMainView(options = {}) {
      this.syncMainViewCount += 1;
      this.syncMainViewHistory.push(options);
    }
    notify(message) {
      this.lastNotification = message;
    }
  };

  // src/core/cardEnhancer.ts
  function formatCompactPrice(price, isExtinct = false) {
    if (isExtinct) return "EXT";
    if (price === null || price === void 0 || !Number.isFinite(price) || price <= 0) {
      return "--";
    }
    if (price >= 1e6) {
      const m = price / 1e6;
      return `${m >= 10 ? m.toFixed(1) : m.toFixed(2).replace(/\.?0+$/, "")}M`;
    }
    if (price >= 1e3) {
      const k = price / 1e3;
      if (k >= 100) return `${Math.round(k)}K`;
      return `${k.toFixed(1).replace(/\.0$/, "")}K`;
    }
    return `${Math.round(price)}`;
  }
  function estimateFodderFloorPrice(rating, quality, isSpecial = false) {
    const ovr = Math.round(rating);
    let floor;
    if (ovr <= 74) {
      floor = quality === "silver" ? 250 : 200;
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
      floor = 24e3;
    } else if (ovr === 90) {
      floor = 36e3;
    } else {
      floor = 52e3 + (ovr - 91) * 18e3;
    }
    return isSpecial ? Math.max(floor, 1e4) : floor;
  }
  var ENHANCER_DB_NAME = "fc27EnhancerDB";
  var ENHANCER_DB_VERSION = 2;
  var PRICE_STORE_NAME = "prices";
  var R2_SNAPSHOT_STORE_NAME = "r2Snapshots";
  var META_RATING_STORE_NAME = "metaRatings";
  var sharedDbPromise = null;
  function openEnhancerDb() {
    if (sharedDbPromise) return sharedDbPromise;
    if (typeof indexedDB === "undefined") {
      sharedDbPromise = Promise.resolve(null);
      return sharedDbPromise;
    }
    sharedDbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(ENHANCER_DB_NAME, ENHANCER_DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(PRICE_STORE_NAME)) {
            db.createObjectStore(PRICE_STORE_NAME, { keyPath: "definitionId" });
          }
          if (!db.objectStoreNames.contains(R2_SNAPSHOT_STORE_NAME)) {
            db.createObjectStore(R2_SNAPSHOT_STORE_NAME, { keyPath: "key" });
          }
          if (!db.objectStoreNames.contains(META_RATING_STORE_NAME)) {
            db.createObjectStore(META_RATING_STORE_NAME, { keyPath: "definitionId" });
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
  var PRICE_LS_KEY = "fc27_enhancer_prices_v1";
  var PRICE_TTL_MS = 30 * 60 * 1e3;
  var R2_PRICE_TTL_MS = 5 * 60 * 1e3;
  var FUTGG_R2_BASE = "https://r2.fut.gg/27";
  function decodeFutggDeltaIds(encoded) {
    if (!encoded || !Number.isFinite(Number(encoded.id0)) || !Array.isArray(encoded.d)) {
      return [];
    }
    const ids = [Number(encoded.id0)];
    let cur = Number(encoded.id0);
    for (const delta of encoded.d) {
      cur += Number(delta) || 0;
      ids.push(cur);
    }
    return ids;
  }
  var PriceService = class {
    constructor(options = {}) {
      __publicField(this, "memoryCache", /* @__PURE__ */ new Map());
      __publicField(this, "r2PriceMap", /* @__PURE__ */ new Map());
      __publicField(this, "r2UpdatedAt", 0);
      __publicField(this, "r2Platform", null);
      __publicField(this, "inFlightR2Sync", null);
      __publicField(this, "platform", "console");
      __publicField(this, "initialized", false);
      __publicField(this, "updateListeners", /* @__PURE__ */ new Set());
      __publicField(this, "fetcher");
      this.platform = options.platform ?? "console";
      this.fetcher = options.fetcher ?? httpGetJson;
    }
    onUpdate(cb) {
      this.updateListeners.add(cb);
      return () => this.updateListeners.delete(cb);
    }
    emitUpdate() {
      for (const cb of Array.from(this.updateListeners)) {
        try {
          cb();
        } catch {
        }
      }
    }
    setPlatform(platform) {
      if (this.platform === platform) return;
      this.platform = platform;
      if (this.r2Platform && this.r2Platform !== platform) {
        this.r2PriceMap.clear();
        this.r2UpdatedAt = 0;
        this.r2Platform = null;
      }
    }
    getPlatform() {
      return this.platform;
    }
    getR2Stats() {
      return {
        loadedCount: this.r2PriceMap.size,
        platform: this.platform,
        updatedAt: this.r2UpdatedAt,
        syncing: Boolean(this.inFlightR2Sync)
      };
    }
    async init() {
      if (this.initialized) return;
      this.initialized = true;
      this.loadFromLocalStorage();
      const db = await openEnhancerDb();
      if (!db) return;
      await Promise.all([
        new Promise((resolve) => {
          try {
            const tx = db.transaction(PRICE_STORE_NAME, "readonly");
            const store = tx.objectStore(PRICE_STORE_NAME);
            const req = store.getAll();
            req.onsuccess = () => {
              const rows = Array.isArray(req.result) ? req.result : [];
              for (const row of rows) {
                if (row && typeof row.definitionId === "number" && typeof row.price === "number") {
                  this.memoryCache.set(row.definitionId, {
                    price: row.price,
                    isExtinct: Boolean(row.isExtinct),
                    isSbc: Boolean(row.isSbc),
                    isObjective: Boolean(row.isObjective),
                    sourceTag: row.sourceTag,
                    updatedAt: row.updatedAt || 0,
                    platform: row.platform === "pc" ? "pc" : "console"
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
        this.hydrateR2FromDb(db, this.platform)
      ]);
    }
    hydrateR2FromDb(db, platform) {
      return new Promise((resolve) => {
        try {
          if (!db.objectStoreNames.contains(R2_SNAPSHOT_STORE_NAME)) {
            resolve();
            return;
          }
          const tx = db.transaction(R2_SNAPSHOT_STORE_NAME, "readonly");
          const req = tx.objectStore(R2_SNAPSHOT_STORE_NAME).get(`27-${platform}`);
          req.onsuccess = () => {
            const snap = req.result;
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
    populateR2Map(id0, d, p, s, platform, updatedAt) {
      const ids = decodeFutggDeltaIds({ id0, d });
      if (ids.length === 0 || p.length !== ids.length || s.length !== ids.length) {
        return 0;
      }
      const next = /* @__PURE__ */ new Map();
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
          isObjective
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
    loadR2Data(id0, d, p, s, platform = this.platform, updatedAt = Date.now()) {
      const loaded = this.populateR2Map(id0, d, p, s, platform, updatedAt);
      if (loaded > 0) this.emitUpdate();
      return loaded;
    }
    persistR2Snapshot(snap) {
      openEnhancerDb().then((db) => {
        if (!db || !db.objectStoreNames.contains(R2_SNAPSHOT_STORE_NAME)) return;
        try {
          const tx = db.transaction(R2_SNAPSHOT_STORE_NAME, "readwrite");
          tx.objectStore(R2_SNAPSHOT_STORE_NAME).put(snap);
        } catch {
        }
      });
    }
    /**
     * Downloads the full FUT.GG public Cloudflare R2 price catalog (~20,800 FC 27 cards) in 3 small
     * static JSON requests (same public CDN used by PaleTools — zero Cloudflare challenge).
     */
    async syncFromFutggR2(forceRefresh = false) {
      const targetPlatform = this.platform;
      if (!forceRefresh && this.r2Platform === targetPlatform && this.r2PriceMap.size > 0 && Date.now() - this.r2UpdatedAt < R2_PRICE_TTL_MS) {
        return {
          loaded: this.r2PriceMap.size,
          platform: targetPlatform,
          fromCache: true,
          updatedAt: this.r2UpdatedAt
        };
      }
      if (this.inFlightR2Sync && !forceRefresh) {
        return this.inFlightR2Sync;
      }
      const run = (async () => {
        try {
          const manifest = await this.fetcher(`${FUTGG_R2_BASE}/manifest.json`, 8e3);
          if (!manifest || manifest._version === void 0) {
            return {
              loaded: this.r2PriceMap.size,
              platform: targetPlatform,
              fromCache: false,
              updatedAt: this.r2UpdatedAt,
              error: "\u7121\u6CD5\u8B80\u53D6 FUT.GG R2 manifest\uFF08\u8ACB\u78BA\u8A8D\u64F4\u5145\u5957\u4EF6\u5DF2\u5141\u8A31\u9023\u7DDA r2.fut.gg\uFF09"
            };
          }
          const version = String(manifest._version);
          const indexKey = "player-prices-index";
          const dynKey = targetPlatform === "pc" ? "player-prices-pc-dyn" : "player-prices-ps5-dyn";
          const indexHash = manifest[indexKey];
          const dynHash = manifest[dynKey];
          if (typeof indexHash !== "string" || typeof dynHash !== "string") {
            return {
              loaded: this.r2PriceMap.size,
              platform: targetPlatform,
              fromCache: false,
              updatedAt: this.r2UpdatedAt,
              error: `FUT.GG R2 manifest \u7F3A\u5C11 ${dynKey}`
            };
          }
          const [indexFile, dynFile] = await Promise.all([
            this.fetcher(
              `${FUTGG_R2_BASE}/${indexKey}.v${version}.${indexHash}.json`,
              12e3
            ),
            this.fetcher(
              `${FUTGG_R2_BASE}/${dynKey}.v${version}.${dynHash}.json`,
              12e3
            )
          ]);
          if (!indexFile || !dynFile || !Array.isArray(dynFile.p) || !Array.isArray(dynFile.s)) {
            return {
              loaded: this.r2PriceMap.size,
              platform: targetPlatform,
              fromCache: false,
              updatedAt: this.r2UpdatedAt,
              error: "FUT.GG R2 \u50F9\u683C\u6A94\u4E0B\u8F09\u5931\u6557"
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
              error: "FUT.GG R2 \u50F9\u683C\u7D22\u5F15\u9577\u5EA6\u4E0D\u4E00\u81F4"
            };
          }
          this.persistR2Snapshot({
            key: `27-${targetPlatform}`,
            platform: targetPlatform,
            updatedAt: now,
            id0: indexFile.id0,
            d: indexFile.d,
            p: dynFile.p,
            s: dynFile.s
          });
          this.emitUpdate();
          return {
            loaded,
            platform: targetPlatform,
            fromCache: false,
            updatedAt: now
          };
        } catch (err) {
          return {
            loaded: this.r2PriceMap.size,
            platform: targetPlatform,
            fromCache: false,
            updatedAt: this.r2UpdatedAt,
            error: String(err)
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
    applyPricesToItems(items) {
      let applied = 0;
      for (const item of items) {
        const r2 = this.r2PriceMap.get(item.definitionId);
        if (r2) {
          if (r2.price !== null && r2.price > 0) {
            item.marketPrice = r2.price;
            applied += 1;
          }
          item.isExtinct = r2.isExtinct;
          if (item.sourceTag === "UT") {
            if (r2.isSbc) item.sourceTag = "SBC";
            else if (r2.isObjective) item.sourceTag = "OBJ";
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
    loadFromLocalStorage() {
      const raw = safeLocalStorageGet(PRICE_LS_KEY);
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        for (const [defId, entry] of Object.entries(parsed)) {
          if (entry && typeof entry.price === "number") {
            this.memoryCache.set(Number(defId), entry);
          }
        }
      } catch {
      }
    }
    persistEntry(definitionId, entry) {
      this.memoryCache.set(definitionId, entry);
      try {
        const serialized = {};
        let count = 0;
        for (const [k, v] of this.memoryCache.entries()) {
          if (count++ >= 600) break;
          serialized[String(k)] = v;
        }
        safeLocalStorageSet(PRICE_LS_KEY, JSON.stringify(serialized));
      } catch {
      }
      openEnhancerDb().then((db) => {
        if (!db) return;
        try {
          const tx = db.transaction(PRICE_STORE_NAME, "readwrite");
          tx.objectStore(PRICE_STORE_NAME).put({ definitionId, ...entry });
        } catch {
        }
      });
    }
    getCachedPrice(definitionId) {
      const entry = this.memoryCache.get(definitionId);
      if (!entry) return null;
      if (Date.now() - entry.updatedAt > PRICE_TTL_MS) return null;
      return entry;
    }
    getDisplayPrice(item) {
      const r2 = this.r2PriceMap.get(item.definitionId);
      if (r2) {
        if (r2.price !== null && r2.price > 0) {
          return {
            price: r2.price,
            isExtinct: r2.isExtinct,
            isEstimated: false,
            isSbc: r2.isSbc,
            isObjective: r2.isObjective,
            source: "futgg_r2"
          };
        }
        if (r2.isExtinct) {
          return {
            price: estimateFodderFloorPrice(item.rating, item.quality, item.isSpecial),
            isExtinct: true,
            isEstimated: false,
            isSbc: r2.isSbc,
            isObjective: r2.isObjective,
            source: "futgg_r2"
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
          source: "cache"
        };
      }
      if (item.marketPrice !== null && item.marketPrice > 0) {
        return {
          price: item.marketPrice,
          isExtinct: Boolean(item.isExtinct),
          isEstimated: false,
          isSbc: r2?.isSbc,
          isObjective: r2?.isObjective,
          source: "item"
        };
      }
      return {
        price: estimateFodderFloorPrice(item.rating, item.quality, item.isSpecial),
        isExtinct: Boolean(item.isExtinct),
        isEstimated: true,
        isSbc: r2?.isSbc,
        isObjective: r2?.isObjective,
        source: "estimated"
      };
    }
    /**
     * Optional per-card price lookup fallback (uses R2 catalog first, then per-card FUT.GG API).
     */
    async fetchPriceIfNeeded(item, allowNetwork = true) {
      const r2 = this.r2PriceMap.get(item.definitionId);
      if (r2 && r2.price && r2.price > 0) {
        return {
          price: r2.price,
          isExtinct: r2.isExtinct,
          isSbc: r2.isSbc,
          isObjective: r2.isObjective,
          updatedAt: this.r2UpdatedAt || Date.now(),
          platform: this.platform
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
            platform: this.platform
          };
        }
      }
      const url = `https://www.fut.gg/api/fut/player-prices/27/?ids=${encodeURIComponent(
        String(item.definitionId)
      )}`;
      const payload = await this.fetcher(url, 4500);
      const row = payload?.data?.find((d) => Number(d.eaId) === item.definitionId);
      if (!row) return null;
      const rawPrice = this.platform === "pc" ? row.pcPrice ?? row.price : row.price;
      if (!rawPrice || rawPrice <= 0) return null;
      const entry = {
        price: Math.round(rawPrice),
        isExtinct: Boolean(row.isExtinct),
        updatedAt: Date.now(),
        platform: this.platform
      };
      this.persistEntry(item.definitionId, entry);
      return entry;
    }
  };
  var META_LS_KEY = "fc27_enhancer_meta_v1";
  var META_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1e3;
  var META_NEGATIVE_TTL_MS = 24 * 60 * 60 * 1e3;
  var EASYSBC_API_PRIMARY = "https://api-fc27.easysbc.io";
  var EASYSBC_API_FALLBACK = "https://api.easysbc.io";
  var EASYSBC_HEADERS = {
    Platform: "Playstation",
    Origin: "https://www.easysbc.io",
    Referer: "https://www.easysbc.io/"
  };
  var ES_CHEM_STYLE_NAMES = {
    250: "Basic",
    251: "Sniper",
    252: "Finisher",
    253: "Deadeye",
    254: "Marksman",
    255: "Hawk",
    256: "Artist",
    257: "Architect",
    258: "Powerhouse",
    259: "Maestro",
    260: "Engine",
    261: "Sentinel",
    262: "Guardian",
    263: "Gladiator",
    264: "Backbone",
    265: "Anchor",
    266: "Hunter",
    267: "Catalyst",
    268: "Shadow",
    269: "GK Wall",
    270: "GK Shield",
    271: "GK Cat",
    272: "GK Glove",
    273: "GK Basic"
  };
  var ES_ROLE_NAMES = {
    1: "GK Goalkeeper",
    2: "GK Sweeper Keeper",
    3: "RB Fullback",
    4: "RB Falseback",
    5: "RB Wingback",
    6: "RB Attacking Wingback",
    7: "LB Fullback",
    8: "LB Falseback",
    9: "LB Wingback",
    10: "LB Attacking Wingback",
    11: "CB Defender",
    12: "CB Stopper",
    13: "CB Ball-Playing Defender",
    14: "CDM Holding",
    15: "CDM Centre-Half",
    16: "CDM Deep-Lying Playmaker",
    17: "CDM Wide Half",
    18: "CM Box to Box",
    19: "CM Holding",
    20: "CM Deep-Lying Playmaker",
    21: "CM Playmaker",
    22: "CM Half-Winger",
    23: "RM Winger",
    24: "RM Wide Midfielder",
    25: "RM Wide Playmaker",
    26: "RM Inside Forward",
    27: "LM Winger",
    28: "LM Wide Midfielder",
    29: "LM Wide Playmaker",
    30: "LM Inside Forward",
    31: "CAM Playmaker",
    32: "CAM Shadow Striker",
    33: "CAM Half Winger",
    34: "CAM Classic 10",
    35: "RW Winger",
    36: "RW Inside Forward",
    37: "RW Wide Playmaker",
    38: "LW Winger",
    39: "LW Inside Forward",
    40: "LW Wide Playmaker",
    41: "ST Advanced Forward",
    42: "ST Poacher",
    43: "ST False 9",
    44: "ST Target Forward",
    45: "GK Ball Playing Keeper",
    46: "RB Inverted Wingback",
    47: "LB Inverted Wingback",
    48: "CB Wide Back",
    49: "CDM Box Crasher"
  };
  var DEFAULT_ES_ROLE_BY_POS = {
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
    CF: 41
  };
  function mapEasySBCScoreToTier(score) {
    if (score >= 90) return { tier: "S", displayTier: "S" };
    if (score >= 86) return { tier: "A", displayTier: "A+" };
    if (score >= 82) return { tier: "A", displayTier: "A" };
    if (score >= 78) return { tier: "B", displayTier: "B+" };
    if (score >= 74) return { tier: "B", displayTier: "B" };
    if (score >= 68) return { tier: "C", displayTier: "C" };
    if (score >= 62) return { tier: "D", displayTier: "D" };
    return { tier: "E", displayTier: "E" };
  }
  function parseEasySBCPlayerResponse(definitionId, payload) {
    if (!payload || typeof payload !== "object") return null;
    const root = payload;
    const data = root.data && typeof root.data === "object" ? root.data : root;
    const rawRows = Array.isArray(data.metaRatings) ? data.metaRatings : Array.isArray(root.metaRatings) ? root.metaRatings : [];
    const validRows = rawRows.filter(
      (r) => r && typeof r.metaRating === "number" && Number.isFinite(r.metaRating) && r.metaRating > 0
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
      let bestSub = null;
      for (const row of chem0Rows) {
        if (!bestSub || (row.metaRating ?? 0) > (bestSub.metaRating ?? 0)) {
          bestSub = row;
        }
      }
      const score = Math.round((best.metaRating ?? 0) * 10) / 10;
      const subScore = bestSub && typeof bestSub.metaRating === "number" ? Math.round(bestSub.metaRating * 10) / 10 : void 0;
      const roleId = Number(best.playerRoleId ?? data.bestPlayerRoleId ?? 0);
      const chemId = Number(best.chemstyleId ?? 0);
      const { tier, displayTier } = mapEasySBCScoreToTier(score);
      return {
        definitionId,
        score,
        subScore,
        tier,
        displayTier,
        bestRole: roleId > 0 ? ES_ROLE_NAMES[roleId] : void 0,
        bestChemStyle: chemId > 0 ? ES_CHEM_STYLE_NAMES[chemId] : void 0,
        source: "easysbc",
        updatedAt: Date.now()
      };
    }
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
        bestRole: roleId > 0 ? ES_ROLE_NAMES[roleId] : void 0,
        source: "easysbc",
        updatedAt: Date.now()
      };
    }
    return null;
  }
  var MetaRatingService = class {
    constructor(options = {}) {
      __publicField(this, "memoryCache", /* @__PURE__ */ new Map());
      __publicField(this, "queuedIds", /* @__PURE__ */ new Set());
      __publicField(this, "queue", []);
      __publicField(this, "draining", false);
      __publicField(this, "initialized", false);
      __publicField(this, "updateListeners", /* @__PURE__ */ new Set());
      __publicField(this, "fetcher");
      __publicField(this, "minIntervalMs");
      this.fetcher = options.fetcher ?? httpGetJson;
      this.minIntervalMs = options.minIntervalMs ?? 180;
    }
    onUpdate(cb) {
      this.updateListeners.add(cb);
      return () => this.updateListeners.delete(cb);
    }
    emitUpdate(definitionId, entry) {
      for (const cb of Array.from(this.updateListeners)) {
        try {
          cb(definitionId, entry);
        } catch {
        }
      }
    }
    async init() {
      if (this.initialized) return;
      this.initialized = true;
      this.loadFromLocalStorage();
      const db = await openEnhancerDb();
      if (!db || !db.objectStoreNames.contains(META_RATING_STORE_NAME)) return;
      await new Promise((resolve) => {
        try {
          const tx = db.transaction(META_RATING_STORE_NAME, "readonly");
          const req = tx.objectStore(META_RATING_STORE_NAME).getAll();
          req.onsuccess = () => {
            const rows = Array.isArray(req.result) ? req.result : [];
            const now = Date.now();
            for (const row of rows) {
              if (!row || typeof row.definitionId !== "number") continue;
              const ttl = row.notFound ? META_NEGATIVE_TTL_MS : META_CACHE_TTL_MS;
              if (now - (row.updatedAt || 0) <= ttl) {
                this.memoryCache.set(row.definitionId, row);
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
    loadFromLocalStorage() {
      const raw = safeLocalStorageGet(META_LS_KEY);
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        const now = Date.now();
        for (const [defId, entry] of Object.entries(parsed)) {
          if (!entry || typeof entry.updatedAt !== "number") continue;
          const ttl = entry.notFound ? META_NEGATIVE_TTL_MS : META_CACHE_TTL_MS;
          if (now - entry.updatedAt <= ttl) {
            this.memoryCache.set(Number(defId), entry);
          }
        }
      } catch {
      }
    }
    persistEntry(entry) {
      this.memoryCache.set(entry.definitionId, entry);
      try {
        const serialized = {};
        let count = 0;
        for (const [k, v] of this.memoryCache.entries()) {
          if (v.notFound) continue;
          if (count++ >= 1200) break;
          serialized[String(k)] = v;
        }
        safeLocalStorageSet(META_LS_KEY, JSON.stringify(serialized));
      } catch {
      }
      openEnhancerDb().then((db) => {
        if (!db || !db.objectStoreNames.contains(META_RATING_STORE_NAME)) return;
        try {
          const tx = db.transaction(META_RATING_STORE_NAME, "readwrite");
          tx.objectStore(META_RATING_STORE_NAME).put(entry);
        } catch {
        }
      });
    }
    getCachedRating(definitionId) {
      const entry = this.memoryCache.get(definitionId);
      if (!entry) return null;
      const ttl = entry.notFound ? META_NEGATIVE_TTL_MS : META_CACHE_TTL_MS;
      if (Date.now() - entry.updatedAt > ttl) {
        this.memoryCache.delete(definitionId);
        return null;
      }
      return entry;
    }
    getDisplayMeta(item) {
      const cached = this.getCachedRating(item.definitionId);
      if (cached && !cached.notFound && cached.score > 0) {
        return {
          tier: cached.tier,
          displayTier: cached.displayTier,
          score: cached.score,
          subScore: cached.subScore,
          bestRole: cached.bestRole,
          bestChemStyle: cached.bestChemStyle,
          source: "easysbc",
          isEstimated: false
        };
      }
      const local = computeMetaBadge(item);
      return {
        tier: local.tier,
        displayTier: local.tier,
        score: local.score,
        source: "local",
        isEstimated: true
      };
    }
    shouldAutoFetch(item) {
      if (!item || item.definitionId <= 0 || item.concept) return false;
      if (item.rating < 78 && !item.isSpecial && !item.isIcon && !item.isHero && item.rarityId === 0) {
        return false;
      }
      return true;
    }
    enqueueFetch(item, allowNetwork = true) {
      if (!allowNetwork || !this.shouldAutoFetch(item)) return;
      const defId = item.definitionId;
      if (this.getCachedRating(defId) !== null) return;
      if (this.queuedIds.has(defId)) return;
      this.queuedIds.add(defId);
      this.queue.push({
        definitionId: defId,
        preferredPosition: (item.preferredPosition || "CM").toUpperCase()
      });
      if (!this.draining) {
        void this.drainQueue();
      }
    }
    async fetchOne(definitionId, preferredPosition = "CM") {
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
        )}?player-role-id=${roleId}&expanded=false`
      ];
      for (const url of urls) {
        const payload = await this.fetcher(url, 7e3, EASYSBC_HEADERS);
        const parsed = parseEasySBCPlayerResponse(definitionId, payload);
        if (parsed) {
          this.persistEntry(parsed);
          this.emitUpdate(definitionId, parsed);
          return parsed;
        }
      }
      const miss = {
        definitionId,
        score: 0,
        tier: "E",
        displayTier: "E",
        source: "easysbc",
        updatedAt: Date.now(),
        notFound: true
      };
      this.persistEntry(miss);
      return null;
    }
    /**
     * Stores a pre-parsed EasySBC rating in the 7-day local cache and notifies card observers.
     */
    setCachedRating(entry) {
      this.persistEntry(entry);
      this.emitUpdate(entry.definitionId, entry);
    }
    async drainQueue() {
      if (this.draining) return;
      this.draining = true;
      try {
        while (this.queue.length > 0) {
          const next = this.queue.shift();
          try {
            await this.fetchOne(next.definitionId, next.preferredPosition);
          } catch {
          } finally {
            this.queuedIds.delete(next.definitionId);
          }
          if (this.queue.length > 0 && this.minIntervalMs > 0) {
            await new Promise((r) => setTimeout(r, this.minIntervalMs));
          }
        }
      } finally {
        this.draining = false;
      }
    }
    async clearCache() {
      this.memoryCache.clear();
      this.queue.length = 0;
      this.queuedIds.clear();
      safeLocalStorageSet(META_LS_KEY, "{}");
      const db = await openEnhancerDb();
      if (!db || !db.objectStoreNames.contains(META_RATING_STORE_NAME)) return;
      await new Promise((resolve) => {
        try {
          const tx = db.transaction(META_RATING_STORE_NAME, "readwrite");
          const req = tx.objectStore(META_RATING_STORE_NAME).clear();
          req.onsuccess = () => resolve();
          req.onerror = () => resolve();
        } catch {
          resolve();
        }
      });
    }
    getStats() {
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
        draining: this.draining
      };
    }
  };
  function computeMetaBadge(item) {
    const s = item.stats;
    const pos = (item.preferredPosition || "CM").toUpperCase();
    let weighted;
    if (pos === "GK") {
      weighted = s.pace * 0.1 + s.shooting * 0.05 + s.passing * 0.15 + s.dribbling * 0.1 + s.defending * 0.35 + s.physicality * 0.25;
      weighted = Math.max(weighted, item.rating - 1);
    } else if (pos === "ST" || pos === "CF" || pos === "LW" || pos === "RW") {
      weighted = s.pace * 0.3 + s.shooting * 0.28 + s.passing * 0.1 + s.dribbling * 0.24 + s.defending * 0.02 + s.physicality * 0.06;
    } else if (pos === "CAM" || pos === "LM" || pos === "RM") {
      weighted = s.pace * 0.25 + s.shooting * 0.18 + s.passing * 0.23 + s.dribbling * 0.27 + s.defending * 0.02 + s.physicality * 0.05;
    } else if (pos === "CM" || pos === "CDM") {
      weighted = s.pace * 0.18 + s.shooting * 0.1 + s.passing * 0.24 + s.dribbling * 0.2 + s.defending * 0.16 + s.physicality * 0.12;
    } else {
      weighted = s.pace * 0.26 + s.shooting * 0.02 + s.passing * 0.1 + s.dribbling * 0.12 + s.defending * 0.3 + s.physicality * 0.2;
    }
    const psBonus = Math.min(3, s.playStylesPlusCount || 0) * 1.8;
    const smWfBonus = (Math.max(0, (s.skillMoves || 3) - 3) + Math.max(0, (s.weakFoot || 3) - 3)) * (pos === "CB" || pos === "GK" ? 0.4 : 1);
    const holoBonus = item.holographic === "pristine" ? 0.5 : 0;
    const score = Math.min(99, Math.max(30, Math.round(weighted + psBonus + smWfBonus + holoBonus)));
    let tier;
    if (score >= 90) tier = "S";
    else if (score >= 84) tier = "A";
    else if (score >= 78) tier = "B";
    else if (score >= 71) tier = "C";
    else if (score >= 64) tier = "D";
    else tier = "E";
    return { tier, score };
  }
  function getPlayablePositions(item) {
    const all = [];
    const seen = /* @__PURE__ */ new Set();
    const addPos = (raw) => {
      if (raw === null || raw === void 0) return;
      const code = normalizePositionCode(String(raw));
      if (!code || code === "BRICK" || seen.has(code)) return;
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
      primary: all[0] ?? "",
      alternates: all.slice(1),
      all
    };
  }
  function formatPlayablePositions(item) {
    const { all } = getPlayablePositions(item);
    return all.length > 0 ? all.join(" / ") : item.preferredPosition || "";
  }
  var SOURCE_TAG_LABELS = {
    UT: "UT",
    TRD: "TRD",
    SBC: "SBC",
    OBJ: "OBJ",
    SP: "SP",
    EVO: "EVO",
    DUP: "DUP",
    STO: "STO",
    TL: "TL",
    HOLO: "HOLO"
  };
  var KNOWN_SPECIAL_RARITY_LABELS = {
    3: { label: "TOTW", title: "\u9031\u9ED1 (TOTW)", variant: "totw" },
    5: { label: "TOTY", title: "\u5E74\u5EA6\u6700\u4F73 (TOTY)", variant: "special" },
    11: { label: "TOTS", title: "\u8CFD\u5B63\u6700\u4F73 (TOTS)", variant: "special" },
    12: { label: "ICON", title: "Icon \u50B3\u5947", variant: "icon" },
    16: { label: "FUTTIES", title: "FUTTIES", variant: "special" },
    18: { label: "ICON", title: "Special Icon", variant: "icon" },
    31: { label: "RTTK", title: "UWCL RTTK", variant: "special" },
    32: { label: "RTTF", title: "UWCL RTTF", variant: "special" },
    45: { label: "POTM", title: "UEL POTM", variant: "special" },
    46: { label: "RTTK", title: "UEL RTTK", variant: "special" },
    47: { label: "UCL", title: "UCL Common", variant: "special" },
    48: { label: "UCL\u2605", title: "UCL Rare", variant: "special" },
    49: { label: "POTM", title: "UCL POTM", variant: "special" },
    57: { label: "SD", title: "Showdown", variant: "special" },
    58: { label: "SD+", title: "Showdown Upgrade", variant: "special" },
    62: { label: "SD", title: "Showdown", variant: "special" },
    63: { label: "SD+", title: "Showdown Upgrade", variant: "special" },
    72: { label: "HERO", title: "Hero \u82F1\u96C4", variant: "hero" },
    87: { label: "FND", title: "Squad Foundations", variant: "special" },
    90: { label: "MOM", title: "Moments", variant: "special" },
    116: { label: "ICON", title: "Captains Icon", variant: "icon" },
    124: { label: "RTTF", title: "UCL RTTF", variant: "special" },
    125: { label: "RTTF", title: "UEL RTTF", variant: "special" },
    126: { label: "RTTF", title: "UECL RTTF", variant: "special" },
    130: { label: "HERO", title: "Greats of the Game Hero", variant: "hero" },
    131: { label: "ICON", title: "Greats of the Game Icon", variant: "icon" },
    155: { label: "ICON", title: "TOTY Icon", variant: "icon" }
  };
  function isNonCommonCard(item) {
    if (item.rarityId !== 0) return true;
    if (item.isSpecial || item.isIcon || item.isHero) return true;
    if (item.holographic !== "none") return true;
    if (item.sourceTag === "EVO" || item.sourceTag === "SBC" || item.sourceTag === "OBJ" || item.sourceTag === "SP") {
      return true;
    }
    return false;
  }
  function getNonCommonRarityBadge(item) {
    if (!isNonCommonCard(item)) return null;
    if (item.isIcon) {
      return { label: "ICON", title: item.rarityName || "Icon \u50B3\u5947", variant: "icon" };
    }
    if (item.isHero) {
      return { label: "HERO", title: item.rarityName || "Hero \u82F1\u96C4", variant: "hero" };
    }
    const known = KNOWN_SPECIAL_RARITY_LABELS[item.rarityId];
    if (known) {
      return {
        label: known.label,
        title: item.rarityName || known.title,
        variant: known.variant
      };
    }
    if (item.rarityId === 1 && !item.isSpecial) {
      if (item.holographic !== "none") {
        return {
          label: item.holographic === "pristine" ? "HOLO\u2605" : "HOLO",
          title: `\u5168\u606F\u7A00\u6709\u5361 (${item.holographic})`,
          variant: "special"
        };
      }
      return { label: "\u2605RARE", title: item.rarityName || "\u7A00\u6709\u5361 (Rare)", variant: "rare" };
    }
    if (item.sourceTag === "EVO") {
      return { label: "EVO", title: item.rarityName || "Evolution \u9032\u5316\u5361", variant: "special" };
    }
    const cleanName = item.rarityName?.trim();
    if (cleanName && cleanName.length <= 7) {
      return {
        label: cleanName.toUpperCase(),
        title: cleanName,
        variant: "special"
      };
    }
    return {
      label: "\u2605SPEC",
      title: cleanName || (item.rarityId > 1 ? `\u7279\u6B8A\u5361 (Rarity #${item.rarityId})` : "\u7279\u6B8A\u5361 (Special)"),
      variant: "special"
    };
  }
  function calcAfterTaxPrice(price) {
    if (!Number.isFinite(price) || price <= 0) return 0;
    return Math.round(price * 0.95);
  }
  function getPlayerExternalLinks(item) {
    const defId = Number(item.definitionId) || 0;
    const baseId = Number(item.baseId) || defId;
    const cleanName = String(item.name || "").replace(/\s+/g, " ").trim();
    const q = encodeURIComponent(cleanName || String(defId || ""));
    return {
      easySbcUrl: defId > 0 ? `https://www.easysbc.io/players/${encodeURIComponent(String(defId))}` : `https://www.easysbc.io/players?search=${q}`,
      futGgUrl: baseId > 0 ? `https://www.fut.gg/players/${encodeURIComponent(String(baseId))}/` : `https://www.fut.gg/players/?search=${q}`,
      futbinUrl: `https://www.futbin.com/27/players?search=${q}`
    };
  }
  function buildMetaBadgeTooltip(item, meta) {
    const posText = formatPlayablePositions(item) || (item.preferredPosition || "CM").toUpperCase();
    const smWfPs = `SM ${item.stats.skillMoves}\u2605 / WF ${item.stats.weakFoot}\u2605 \xB7 PS+ ${item.stats.playStylesPlusCount}${item.stats.playStylesCount ? ` \xB7 PS ${item.stats.playStylesCount}` : ""}`;
    const relistLine = typeof item.relistCount === "number" && item.relistCount > 0 ? `\u8F49\u6703\u91CD\u639B\uFF1A${item.relistCount} \u6B21` : null;
    if (meta.source === "easysbc" && !meta.isEstimated) {
      const lines2 = [`EasySBC \u6B0A\u5A01 Meta \u8A55\u5206\uFF1A${meta.score.toFixed(1)} (${meta.displayTier})`];
      lines2.push(`\u53EF\u6253\u4F4D\u7F6E\uFF1A${posText}`);
      lines2.push(smWfPs);
      if (meta.bestRole) lines2.push(`\u6700\u4F73\u4F4D\u7F6E\u89D2\u8272\uFF1A${meta.bestRole}`);
      if (meta.bestChemStyle) lines2.push(`\u5EFA\u8B70\u5316\u5B78\u98A8\u683C\uFF1A${meta.bestChemStyle}`);
      if (typeof meta.subScore === "number") lines2.push(`\u5F8C\u5099\uFF080 Chem\uFF09\uFF1A${meta.subScore.toFixed(1)}`);
      if (relistLine) lines2.push(relistLine);
      lines2.push("\u4F86\u6E90\uFF1AEasySBC\uFF08\u5DF2\u672C\u5730\u5FEB\u53D6 7 \u65E5\uFF09");
      return lines2.join("\n");
    }
    const lines = [
      `\u672C\u5730\u4F30\u7B97 Meta\uFF1A${meta.score} \u5206 (${meta.tier})`,
      `\u53EF\u6253\u4F4D\u7F6E\uFF1A${posText} \xB7 ${smWfPs}`
    ];
    if (relistLine) lines.push(relistLine);
    lines.push("\u4F86\u6E90\uFF1A\u672C\u5730\u52A0\u6B0A\u4F30\u7B97\uFF08\u672A\u547D\u4E2D EasySBC \u5FEB\u53D6\uFF09");
    return lines.join("\n");
  }
  function renderPlayerDetailBar(containerEl, item, ctx) {
    if (!containerEl || !item) return;
    const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const meta = ctx.metaRatingService ? ctx.metaRatingService.getDisplayMeta(item) : (() => {
      const local = computeMetaBadge(item);
      return {
        tier: local.tier,
        displayTier: local.tier,
        score: local.score,
        source: "local",
        isEstimated: true
      };
    })();
    if (ctx.metaRatingService && ctx.allowExternalMetaFetch && meta.isEstimated) {
      ctx.metaRatingService.enqueueFetch(item, true);
    }
    const locked = ctx.lockManager.isLocked(item);
    const priceInfo = ctx.priceService.getDisplayPrice(item);
    const priceText = formatCompactPrice(priceInfo.price, priceInfo.isExtinct);
    const afterTaxText = item.isTradeable && !priceInfo.isExtinct && priceInfo.price > 0 ? formatCompactPrice(calcAfterTaxPrice(priceInfo.price)) : null;
    const posText = formatPlayablePositions(item) || item.preferredPosition || "\u2014";
    const links = getPlayerExternalLinks(item);
    const metaBadgeText = meta.source === "easysbc" && !meta.isEstimated ? `${meta.displayTier} ${meta.score.toFixed(1)}` : `~${meta.tier} ${meta.score}`;
    let bar = containerEl.querySelector(":scope > .fc27e-detail-bar");
    if (!bar) {
      bar = document.createElement("div");
      bar.className = "fc27e-detail-bar";
      containerEl.prepend(bar);
    }
    bar.dataset.playerDefId = String(item.definitionId);
    bar.dataset.playerItemId = String(item.id);
    const lockSvg = (isLocked) => isLocked ? `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.2" y="7.2" width="9.6" height="6.8" rx="1.6"/><path d="M5.4 7.2V5.2a2.6 2.6 0 0 1 5.2 0v2"/></svg>` : `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.2" y="7.2" width="9.6" height="6.8" rx="1.6"/><path d="M5.4 7.2V5.1a2.6 2.6 0 0 1 4.8-1.3"/></svg>`;
    const extSvg = `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 3H13v3.5"/><path d="M13 3 7.5 8.5"/><path d="M11 9.2V12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h2.8"/></svg>`;
    const chips = [
      `<span class="fc27e-detail-chip" data-detail="sm-wf" title="\u82B1\u5F0F\u6280\u5DE7 / \u9006\u8DB3">SM ${item.stats.skillMoves}\u2605 / WF ${item.stats.weakFoot}\u2605</span>`,
      `<span class="fc27e-detail-chip" data-detail="ps-plus" title="PlayStyle+ \u6578\u91CF${item.playStylePlusNames?.length ? `\uFF1A${esc(item.playStylePlusNames.join("\u3001"))}` : ""}">PS+ ${item.stats.playStylesPlusCount}${item.stats.playStylesCount ? ` \xB7 PS ${item.stats.playStylesCount}` : ""}</span>`,
      `<span class="fc27e-detail-chip" data-detail="price" title="FUT.GG \u53C3\u8003\u50F9${afterTaxText ? `\uFF08\u6263\u9664 EA 5% \u4EA4\u6613\u7A05\u5BE6\u888B\u7D04 ${afterTaxText}\uFF09` : ""}">${priceInfo.isEstimated ? "~" : ""}${esc(priceText)}${afterTaxText ? ` <small>(\u7A05\u5F8C ${esc(afterTaxText)})</small>` : ""}</span>`
    ];
    if (typeof item.relistCount === "number" && item.relistCount > 0) {
      chips.push(
        `<span class="fc27e-detail-chip is-warn" data-detail="relist">\u91CD\u639B ${item.relistCount} \u6B21</span>`
      );
    }
    if (typeof item.boughtFor === "number" && item.boughtFor > 0) {
      chips.push(
        `<span class="fc27e-detail-chip" data-detail="bought">\u8CB7\u5165 ${esc(formatCompactPrice(item.boughtFor))}</span>`
      );
    }
    if (item.isFirstOwner) {
      chips.push(`<span class="fc27e-detail-chip is-accent" data-detail="first-owner">\u9996\u4EFB</span>`);
    }
    const roleChemText = [meta.bestRole, meta.bestChemStyle].filter(Boolean).join(" \xB7 ");
    bar.innerHTML = `
    <div class="fc27e-detail-head">
      <div class="fc27e-detail-head-main">
        <span class="fc27e-detail-meta fc27e-meta-${meta.tier.toLowerCase()}${meta.source === "easysbc" && !meta.isEstimated ? " is-verified" : ""}" title="${esc(buildMetaBadgeTooltip(item, meta))}">${esc(metaBadgeText)}</span>
        <span class="fc27e-detail-pos" data-detail="positions" title="\u53EF\u6253\u4F4D\u7F6E">${esc(posText)}</span>
        ${roleChemText ? `<span class="fc27e-detail-role" title="EasySBC \u6700\u4F73\u89D2\u8272\u8207\u5316\u5B78">${esc(roleChemText)}</span>` : ""}
      </div>
      <button type="button" class="fc27e-detail-lock ${locked ? "is-locked" : ""}" data-detail-act="lock" title="\u9396\u5B9A/\u89E3\u9396\u6B64\u7403\u54E1\uFF08\u9632 SBC \u8AA4\u4EA4\uFF09">
        ${lockSvg(locked)}<span>${locked ? "\u5DF2\u9396\u5B9A" : "\u9396\u5B9A"}</span>
      </button>
    </div>
    <div class="fc27e-detail-chips">${chips.join("")}</div>
    <div class="fc27e-detail-links">
      <a class="fc27e-detail-link" href="${esc(links.easySbcUrl)}" target="_blank" rel="noopener noreferrer" data-player-link="easysbc">EasySBC ${extSvg}</a>
      <a class="fc27e-detail-link" href="${esc(links.futGgUrl)}" target="_blank" rel="noopener noreferrer" data-player-link="futgg">FUT.GG ${extSvg}</a>
      <a class="fc27e-detail-link" href="${esc(links.futbinUrl)}" target="_blank" rel="noopener noreferrer" data-player-link="futbin">FUTBIN ${extSvg}</a>
    </div>
  `;
    const lockBtn = bar.querySelector('[data-detail-act="lock"]');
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
  function decorateCardElement(rootEl, item, ctx) {
    if (!rootEl) return;
    const existingLayer = rootEl.querySelector(":scope > .fc27e-card-overlay");
    if (!ctx.showBadges) {
      existingLayer?.remove();
      rootEl.classList.remove("fc27e-card-host");
      return;
    }
    rootEl.classList.add("fc27e-card-host");
    const locked = ctx.lockManager.isLocked(item);
    const meta = ctx.metaRatingService ? ctx.metaRatingService.getDisplayMeta(item) : (() => {
      const local = computeMetaBadge(item);
      return {
        tier: local.tier,
        displayTier: local.tier,
        score: local.score,
        source: "local",
        isEstimated: true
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
    const effectiveSourceTag = item.sourceTag === "UT" && priceInfo.isSbc ? "SBC" : item.sourceTag === "UT" && priceInfo.isObjective ? "OBJ" : item.sourceTag;
    const tagText = SOURCE_TAG_LABELS[effectiveSourceTag] ?? effectiveSourceTag;
    const renderSig = `${item.id}|${item.definitionId}|${item.rating}|${locked ? 1 : 0}|${meta.displayTier}|${meta.tier}|${Math.round(meta.score)}|${meta.source}|${meta.isEstimated ? 1 : 0}|${meta.bestRole ?? ""}|${rarityBadge ? `${rarityBadge.label}:${rarityBadge.variant}` : ""}|${showPositions ? posInfo.all.join(",") : "-"}|${priceInfo.price}|${priceInfo.isExtinct ? 1 : 0}|${priceInfo.source}|${priceInfo.isEstimated ? 1 : 0}|${isPrecious ? 1 : 0}|${effectiveSourceTag}|${item.isTradeable ? 1 : 0}|${item.holographic}`;
    if (existingLayer && existingLayer.dataset.fc27eSig === renderSig) {
      return;
    }
    let overlay = existingLayer;
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.className = "fc27e-card-overlay";
      overlay.innerHTML = `
      <span class="fc27e-meta-badge"></span>
      <span class="fc27e-rarity-badge"></span>
      <button type="button" class="fc27e-lock-btn" title="\u9396\u5B9A/\u89E3\u9396\u6B64\u7403\u54E1\uFF08\u9632\u6B62 SBC \u8AA4\u4EA4\uFF09" aria-label="\u9396\u5B9A\u7403\u54E1"></button>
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
    rootEl.classList.toggle("fc27e-card-locked", locked);
    rootEl.classList.toggle("fc27e-card-holo", item.holographic !== "none");
    rootEl.classList.toggle("fc27e-card-ut", !item.isTradeable);
    rootEl.classList.toggle("fc27e-card-trd", item.isTradeable);
    rootEl.classList.toggle("fc27e-card-noncommon", Boolean(rarityBadge));
    rootEl.dataset.tradeable = item.isTradeable ? "true" : "false";
    rootEl.dataset.nonCommon = rarityBadge ? "true" : "false";
    rootEl.dataset.playablePositions = posInfo.all.join(",");
    const metaEl = overlay.querySelector(".fc27e-meta-badge");
    metaEl.textContent = meta.source === "easysbc" && !meta.isEstimated ? `${meta.displayTier} ${Math.round(meta.score)}` : `~${meta.tier}`;
    metaEl.title = buildMetaBadgeTooltip(item, meta);
    metaEl.dataset.metaSource = meta.source;
    metaEl.className = `fc27e-meta-badge fc27e-meta-${meta.tier.toLowerCase()}${meta.source === "easysbc" && !meta.isEstimated ? " is-verified" : ""}`;
    let rarityEl = overlay.querySelector(".fc27e-rarity-badge");
    if (!rarityEl) {
      rarityEl = document.createElement("span");
      rarityEl.className = "fc27e-rarity-badge";
      overlay.appendChild(rarityEl);
    }
    if (rarityBadge) {
      rarityEl.style.display = "";
      rarityEl.textContent = rarityBadge.label;
      rarityEl.title = rarityBadge.title;
      rarityEl.className = `fc27e-rarity-badge is-${rarityBadge.variant}`;
    } else {
      rarityEl.style.display = "none";
      rarityEl.textContent = "";
      rarityEl.title = "";
    }
    const lockBtn = overlay.querySelector(".fc27e-lock-btn");
    const lockFlag = locked ? "1" : "0";
    if (lockBtn.dataset.locked !== lockFlag) {
      lockBtn.dataset.locked = lockFlag;
      lockBtn.innerHTML = locked ? `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.2" y="7.2" width="9.6" height="6.8" rx="1.6"/><path d="M5.4 7.2V5.2a2.6 2.6 0 0 1 5.2 0v2"/></svg><span class="fc27e-sr-only">\u{1F512}</span>` : `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.2" y="7.2" width="9.6" height="6.8" rx="1.6"/><path d="M5.4 7.2V5.1a2.6 2.6 0 0 1 4.8-1.3"/></svg><span class="fc27e-sr-only">\u{1F513}</span>`;
    }
    lockBtn.classList.toggle("is-locked", locked);
    lockBtn.onclick = (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
      const nowLocked = ctx.lockManager.toggleLock(item);
      decorateCardElement(rootEl, item, ctx);
      ctx.onLockToggle?.(item, nowLocked);
    };
    let posStackEl = overlay.querySelector(".fc27e-pos-stack");
    if (!posStackEl) {
      posStackEl = document.createElement("div");
      posStackEl.className = "fc27e-pos-stack";
      overlay.appendChild(posStackEl);
    }
    if (showPositions && posInfo.all.length > 0) {
      posStackEl.style.display = "";
      const sig = posInfo.all.join(",");
      if (posStackEl.dataset.posSig !== sig) {
        posStackEl.dataset.posSig = sig;
        posStackEl.innerHTML = "";
        const visiblePositions = posInfo.all.length <= 4 ? posInfo.all : posInfo.all.slice(0, 3);
        visiblePositions.forEach((pos, idx) => {
          const chip = document.createElement("span");
          chip.className = `fc27e-pos-chip${idx === 0 ? " is-primary" : ""}`;
          chip.textContent = pos;
          posStackEl.appendChild(chip);
        });
        if (posInfo.all.length > 4) {
          const moreChip = document.createElement("span");
          moreChip.className = "fc27e-pos-chip is-more";
          moreChip.textContent = `+${posInfo.all.length - 3}`;
          posStackEl.appendChild(moreChip);
        }
      }
      const altLabel = posInfo.alternates.length > 0 ? posInfo.alternates.join(" / ") : "\u7121\u526F\u4F4D";
      const roleHint = meta.bestRole ? `
EasySBC \u6700\u4F73\u89D2\u8272\uFF1A${meta.bestRole}` : "";
      posStackEl.title = `\u53EF\u6253\u4F4D\u7F6E\uFF1A${posInfo.all.join(" / ")}
\u4E3B\u4F4D\uFF1A${posInfo.primary} \xB7 \u526F\u4F4D\uFF1A${altLabel}${roleHint}`;
    } else {
      posStackEl.style.display = "none";
      if (posStackEl.dataset.posSig) {
        posStackEl.innerHTML = "";
        delete posStackEl.dataset.posSig;
      }
    }
    const pillEl = overlay.querySelector(".fc27e-price-pill");
    pillEl.classList.toggle("is-precious", isPrecious);
    const utEl = overlay.querySelector(".fc27e-ut-badge");
    if (item.isTradeable) {
      utEl.textContent = "TRD";
      utEl.title = "\u53EF\u4EA4\u6613 (Tradeable)";
      utEl.className = "fc27e-ut-badge is-trd";
    } else {
      utEl.textContent = "\u2298UT";
      utEl.title = "\u4E0D\u53EF\u4EA4\u6613 (Untradeable)";
      utEl.className = "fc27e-ut-badge is-ut";
    }
    const tagEl = overlay.querySelector(".fc27e-source-tag");
    const showOriginTag = effectiveSourceTag !== "UT" && effectiveSourceTag !== "TRD";
    if (showOriginTag) {
      tagEl.style.display = "";
      tagEl.textContent = tagText;
      tagEl.className = `fc27e-source-tag fc27e-tag-${effectiveSourceTag.toLowerCase()}`;
    } else {
      tagEl.style.display = "none";
      tagEl.textContent = "";
    }
    const priceEl = overlay.querySelector(".fc27e-price-val");
    priceEl.textContent = priceInfo.isEstimated ? `~${priceText}` : priceText;
    priceEl.title = priceInfo.source === "futgg_r2" ? `FUT.GG \u5BE6\u6642\u5E02\u50F9 (${ctx.priceService.getPlatform() === "pc" ? "PC" : "PS5/Console"})\uFF1A${priceInfo.isExtinct ? "\u7D55\u7248 (EXT)" : `${priceInfo.price.toLocaleString()} \u91D1\u5E63`}` : priceInfo.isEstimated ? "\u672C\u5730\u80A5\u6599\u5E95\u50F9\u4F30\u7B97\uFF08\u53EF\u55BA\u300C\u958B\u5305 & \u8A2D\u5B9A\u300D\u8F09\u5165 FUT.GG \u5168\u5EAB\u5BE6\u6642\u5E02\u50F9\uFF09" : `\u53C3\u8003\u5E02\u50F9\uFF1A${priceInfo.price.toLocaleString()} \u91D1\u5E63`;
  }

  // src/core/protection.ts
  var LOCKS_STORAGE_KEY = "fc27_enhancer_locks_v1";
  var LockManager = class {
    constructor(persist = true) {
      this.persist = persist;
      __publicField(this, "lockedItemIds", /* @__PURE__ */ new Set());
      __publicField(this, "lockedDefIds", /* @__PURE__ */ new Set());
      __publicField(this, "listeners", /* @__PURE__ */ new Set());
      if (persist) this.load();
    }
    load() {
      const raw = safeLocalStorageGet(LOCKS_STORAGE_KEY);
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        this.lockedItemIds = new Set(
          Array.isArray(parsed.itemIds) ? parsed.itemIds.map(Number) : []
        );
        this.lockedDefIds = new Set(
          Array.isArray(parsed.definitionIds) ? parsed.definitionIds.map(Number) : []
        );
      } catch {
      }
    }
    save() {
      if (!this.persist) return;
      const payload = {
        itemIds: Array.from(this.lockedItemIds),
        definitionIds: Array.from(this.lockedDefIds)
      };
      safeLocalStorageSet(LOCKS_STORAGE_KEY, JSON.stringify(payload));
    }
    emit() {
      for (const cb of this.listeners) {
        try {
          cb();
        } catch {
        }
      }
    }
    onChange(cb) {
      this.listeners.add(cb);
      return () => this.listeners.delete(cb);
    }
    isLocked(item) {
      return this.lockedItemIds.has(item.id) || this.lockedDefIds.has(item.definitionId);
    }
    isItemIdLocked(itemId) {
      return this.lockedItemIds.has(itemId);
    }
    isDefinitionLocked(definitionId) {
      return this.lockedDefIds.has(definitionId);
    }
    lockItem(item, byDefinition = false) {
      if (byDefinition) {
        this.lockedDefIds.add(item.definitionId);
      } else {
        this.lockedItemIds.add(item.id);
      }
      this.save();
      this.emit();
    }
    unlockItem(item) {
      this.lockedItemIds.delete(item.id);
      this.lockedDefIds.delete(item.definitionId);
      this.save();
      this.emit();
    }
    toggleLock(item, byDefinition = false) {
      if (this.isLocked(item)) {
        this.unlockItem(item);
        return false;
      }
      this.lockItem(item, byDefinition);
      return true;
    }
    clearAll() {
      this.lockedItemIds.clear();
      this.lockedDefIds.clear();
      this.save();
      this.emit();
    }
    getStats() {
      return {
        itemCount: this.lockedItemIds.size,
        defCount: this.lockedDefIds.size,
        itemIds: Array.from(this.lockedItemIds),
        definitionIds: Array.from(this.lockedDefIds)
      };
    }
  };
  function getProtectionReason(item, settings, lockManager, activeSquadIds) {
    if (item.concept) return "\u6982\u5FF5\u7403\u54E1";
    if (item.loans >= 0) return "\u79DF\u501F\u7403\u54E1";
    if (item.isTimeLimited) return "\u9650\u6642\u7403\u54E1";
    if (item.isAcademy) return "\u9032\u5316\u4E2D\u7403\u54E1 (Academy)";
    if (item.isTransferList) return "\u8F49\u6703\u540D\u55AE\u7403\u54E1\uFF08\u4E0D\u53EF\u76F4\u63A5\u586B\u5165 SBC\uFF0C\u8ACB\u5148\u7528\u7403\u6703\u540C\u5361\u63D0\u4EA4\u5F8C\u518D\u9001\u8FD4\u7403\u6703\uFF09";
    if (lockManager.isLocked(item)) return "\u5DF2\u624B\u52D5\u9396\u5B9A";
    const isUntradeableDup = !item.isTradeable && (item.isDuplicate || item.isStorage || item.isUnassigned);
    if (settings.protectActiveSquad && !item.isStorage && !item.isUnassigned && (activeSquadIds.has(item.id) || item.inSquad === true)) {
      return "\u9663\u5BB9\u4E2D\u7403\u54E1 (Squad \u4FDD\u8B77)";
    }
    if (settings.protectHolographic && item.holographic !== "none") {
      if (!(isUntradeableDup && settings.allowDuplicateSpecial)) {
        return item.holographic === "pristine" ? "Pristine Holographic \u9583\u5361\u4FDD\u8B77" : "Holographic \u9583\u5361\u4FDD\u8B77";
      }
    }
    if (settings.protectEvo && item.sourceTag === "EVO") {
      return "Evolution \u9032\u5316\u5361\u4FDD\u8B77";
    }
    if (settings.protectRewardCards && (item.sourceTag === "SBC" || item.sourceTag === "OBJ" || item.sourceTag === "SP")) {
      if (!(isUntradeableDup && settings.allowDuplicateSpecial)) {
        return `${item.sourceTag} \u734E\u52F5\u5361\u4FDD\u8B77`;
      }
    }
    if (settings.untradeableOnly && item.isTradeable) {
      return "\u5DF2\u958B\u555F\u300C\u50C5\u7528\u4E0D\u53EF\u4EA4\u6613\u300D";
    }
    if (settings.maxCardPrice > 0 && item.marketPrice !== null && item.marketPrice > settings.maxCardPrice && !isUntradeableDup) {
      return `\u9AD8\u50F9\u4FDD\u8B77 (> ${settings.maxCardPrice.toLocaleString()})`;
    }
    return null;
  }

  // src/core/sbcTools.ts
  var SOFTBAN_LS_KEY = "fc27_enhancer_softban_v1";
  var SBC_HUB_PREFS_LS_KEY = "fc27_enhancer_sbc_hub_v1";
  var ONE_HOUR_MS = 60 * 60 * 1e3;
  var TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1e3;
  var SOFTBAN_HOURLY_LIMIT = 90;
  var SOFTBAN_DAILY_LIMIT = 300;
  var SOFTBAN_HOURLY_CAUTION = 65;
  var SOFTBAN_HOURLY_DANGER = 82;
  var SOFTBAN_DAILY_CAUTION = 220;
  var SOFTBAN_DAILY_DANGER = 275;
  var SoftbanTracker = class {
    constructor(persist = true) {
      this.persist = persist;
      __publicField(this, "records", []);
      __publicField(this, "listeners", /* @__PURE__ */ new Set());
      if (persist) this.load();
    }
    onChange(cb) {
      this.listeners.add(cb);
      return () => this.listeners.delete(cb);
    }
    emit() {
      for (const cb of Array.from(this.listeners)) {
        try {
          cb();
        } catch {
        }
      }
    }
    prune(now = Date.now()) {
      const cutoff = now - TWENTY_FOUR_HOURS_MS;
      if (this.records.length > 0 && this.records[0].at < cutoff) {
        this.records = this.records.filter((r) => r.at >= cutoff);
      }
    }
    load() {
      const raw = safeLocalStorageGet(SOFTBAN_LS_KEY);
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.records = parsed.filter((r) => r && typeof r.at === "number" && Number.isFinite(r.at)).map((r) => ({
            at: r.at,
            challengeId: typeof r.challengeId === "string" ? r.challengeId : void 0
          })).sort((a, b) => a.at - b.at);
          this.prune();
        }
      } catch {
      }
    }
    save() {
      if (!this.persist) return;
      safeLocalStorageSet(SOFTBAN_LS_KEY, JSON.stringify(this.records));
    }
    /**
     * Records a completed SBC submit with a 2-second dedupe window so overlapping EA hooks never double-count.
     */
    recordSubmit(challengeId, now = Date.now()) {
      this.prune(now);
      const last = this.records[this.records.length - 1];
      if (last && now - last.at < 2e3 && (!challengeId || !last.challengeId || last.challengeId === challengeId)) {
        return false;
      }
      this.records.push({ at: now, challengeId });
      this.save();
      this.emit();
      return true;
    }
    reset() {
      this.records = [];
      this.save();
      this.emit();
    }
    getStatus(now = Date.now()) {
      this.prune(now);
      const hourCutoff = now - ONE_HOUR_MS;
      const hourRecords = this.records.filter((r) => r.at >= hourCutoff);
      const lastHourCount = hourRecords.length;
      const last24hCount = this.records.length;
      let level = "safe";
      if (lastHourCount >= SOFTBAN_HOURLY_DANGER || last24hCount >= SOFTBAN_DAILY_DANGER) {
        level = "danger";
      } else if (lastHourCount >= SOFTBAN_HOURLY_CAUTION || last24hCount >= SOFTBAN_DAILY_CAUTION) {
        level = "caution";
      }
      const nextResetInMin = hourRecords.length > 0 ? Math.max(1, Math.ceil((hourRecords[0].at + ONE_HOUR_MS - now) / 6e4)) : 0;
      return {
        lastHourCount,
        last24hCount,
        hourlyLimit: SOFTBAN_HOURLY_LIMIT,
        dailyLimit: SOFTBAN_DAILY_LIMIT,
        level,
        nextResetInMin
      };
    }
  };
  var DEFAULT_SBC_HUB_FILTER = {
    searchQuery: "",
    onlyFavorites: false,
    onlyRepeatable: false,
    onlyHighCommunity: false,
    onlyWorthDoing: false,
    showHidden: false,
    sortBy: "default"
  };
  var SBCHubPreferencesStore = class {
    constructor(persist = true) {
      this.persist = persist;
      __publicField(this, "favorites", /* @__PURE__ */ new Set());
      __publicField(this, "hidden", /* @__PURE__ */ new Set());
      __publicField(this, "filter", { ...DEFAULT_SBC_HUB_FILTER });
      __publicField(this, "listeners", /* @__PURE__ */ new Set());
      if (persist) this.load();
    }
    onChange(cb) {
      this.listeners.add(cb);
      return () => this.listeners.delete(cb);
    }
    emit() {
      for (const cb of Array.from(this.listeners)) {
        try {
          cb();
        } catch {
        }
      }
    }
    load() {
      const raw = safeLocalStorageGet(SBC_HUB_PREFS_LS_KEY);
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.favorites)) {
          this.favorites = new Set(parsed.favorites.filter((s) => typeof s === "string" && s));
        }
        if (Array.isArray(parsed.hidden)) {
          this.hidden = new Set(parsed.hidden.filter((s) => typeof s === "string" && s));
        }
      } catch {
      }
    }
    save() {
      if (!this.persist) return;
      const payload = {
        favorites: Array.from(this.favorites),
        hidden: Array.from(this.hidden)
      };
      safeLocalStorageSet(SBC_HUB_PREFS_LS_KEY, JSON.stringify(payload));
    }
    isFavorite(setId) {
      return this.favorites.has(String(setId));
    }
    toggleFavorite(setId) {
      const key = String(setId);
      let nowFav = false;
      if (this.favorites.has(key)) {
        this.favorites.delete(key);
      } else {
        this.favorites.add(key);
        this.hidden.delete(key);
        nowFav = true;
      }
      this.save();
      this.emit();
      return nowFav;
    }
    isHidden(setId) {
      return this.hidden.has(String(setId));
    }
    toggleHidden(setId) {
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
    unhideAll() {
      const count = this.hidden.size;
      if (count === 0) return 0;
      this.hidden.clear();
      this.save();
      this.emit();
      return count;
    }
    getCounts() {
      return {
        favoriteCount: this.favorites.size,
        hiddenCount: this.hidden.size
      };
    }
    getFilter() {
      return { ...this.filter };
    }
    setFilter(partial) {
      this.filter = { ...this.filter, ...partial };
      this.emit();
      return this.getFilter();
    }
    resetFilter() {
      this.filter = { ...DEFAULT_SBC_HUB_FILTER };
      this.emit();
      return this.getFilter();
    }
  };

  // src/core/sbcSolverTraditional.ts
  function getItemRatingTier(item) {
    if (typeof item.ratingTier === "number" && item.ratingTier >= 1 && item.ratingTier <= 3) {
      return item.ratingTier;
    }
    if (item.rating <= 64) return 1;
    if (item.rating <= 74) return 2;
    return 3;
  }
  var TIER_LABELS = {
    1: "\u9285\u5361 (Bronze)",
    2: "\u9280\u5361 (Silver)",
    3: "\u91D1\u5361 (Gold)"
  };
  function satisfiesScope(actual, target, scope) {
    if (scope === "GREATER") return actual >= target;
    if (scope === "LOWER") return actual <= target;
    return actual === target;
  }
  function qualityRankFromVal(v) {
    if (typeof v === "string") {
      const low = v.toLowerCase();
      if (low === "bronze") return 1;
      if (low === "silver") return 2;
      if (low === "gold") return 3;
      return Number(v) || 0;
    }
    return v;
  }
  function scopeLabel(scope) {
    if (scope === "GREATER") return "\u2265";
    if (scope === "LOWER") return "\u2264";
    return "=";
  }
  function numericValueList(vals) {
    return vals.map((v) => Number(v)).filter((n) => Number.isFinite(n) && n !== -1);
  }
  function playerMatchesTerm(player, term, scopeForQuality = "EXACT", playerChem) {
    const nums = numericValueList(term.eligibilityValues);
    const first = nums[0] ?? 0;
    switch (term.requirementKey) {
      case "PLAYER_QUALITY": {
        const targetTier = qualityRankFromVal(term.eligibilityValues[0] ?? 0);
        return satisfiesScope(getItemRatingTier(player), targetTier, scopeForQuality);
      }
      case "PLAYER_LEVEL": {
        const targetRanks = term.eligibilityValues.map(qualityRankFromVal);
        return targetRanks.includes(getItemRatingTier(player));
      }
      case "PLAYER_MIN_OVR":
        return player.rating >= first;
      case "PLAYER_MAX_OVR":
        return player.rating <= first;
      case "PLAYER_EXACT_OVR":
        return player.rating === first;
      case "PLAYER_RARITY":
        return nums.includes(player.rarityId);
      case "PLAYER_RARITY_GROUP":
        return player.groups.some((g) => nums.includes(g));
      case "CLUB_ID":
        return nums.includes(player.teamId) || nums.includes(player.normalizedClubId);
      case "LEAGUE_ID":
        return nums.includes(player.leagueId);
      case "NATION_ID":
        return nums.includes(player.nationId);
      case "PLAYER_TRADABILITY":
        return first === 1 ? !player.isTradeable : player.isTradeable;
      case "FIRST_OWNER_PLAYERS_COUNT":
        return Boolean(player.isFirstOwner);
      case "LEGEND_COUNT":
        return player.isIcon;
      case "ALL_PLAYERS_CHEMISTRY_POINTS":
        return playerChem !== void 0 ? playerChem >= first : true;
      default:
        return true;
    }
  }
  function resolveRequiredCount(rawCount, requiredSlots) {
    if (typeof rawCount !== "number" || !Number.isFinite(rawCount) || rawCount < 0) {
      return { effectiveCount: requiredSlots, isAllSquad: true };
    }
    return { effectiveCount: rawCount, isAllSquad: rawCount >= requiredSlots && requiredSlots > 0 };
  }
  function evaluateConstraints(squad, formation, brickIndices, constraints, eligibilityOperation = "AND") {
    const brickSet = new Set(brickIndices);
    const requiredFreeSlots = [];
    const activePlayers = [];
    const activeSlotIndices = [];
    const ratingsForCalc = new Array(11).fill(0);
    for (let i = 0; i < 11; i++) {
      const pos = formation[i] ?? "ANY";
      if (brickSet.has(i) || pos === "BRICK") continue;
      requiredFreeSlots.push(i);
      const p = squad[i];
      if (p) {
        activePlayers.push(p);
        activeSlotIndices.push(i);
        ratingsForCalc[i] = p.rating;
      }
    }
    const requiredSlots = requiredFreeSlots.length;
    const ratingDetail = calcSquadRatingDecimal(ratingsForCalc);
    const squadRating = ratingDetail.integerRating;
    const { totalChem, playerChems } = calcChemistry(squad, formation);
    const details = [];
    const allFilled = activePlayers.length >= requiredSlots;
    let passedCount = 0;
    let feasibilityScore = allFilled ? 10 : activePlayers.length * 0.8;
    for (const req of constraints) {
      const key = req.requirementKey;
      const scope = req.scope;
      const rawCount = req.count;
      const nums = numericValueList(req.eligibilityValues);
      const firstNum = nums[0] ?? 0;
      let passed = true;
      let actual = 0;
      let target = "";
      let message = "";
      if (Array.isArray(req.terms) && req.terms.length > 1) {
        const { effectiveCount } = resolveRequiredCount(rawCount, requiredSlots);
        const cnt = activePlayers.filter((p, idx) => {
          const slotChem = playerChems[activeSlotIndices[idx]] ?? 0;
          return req.terms.every((t) => playerMatchesTerm(p, t, scope, slotChem));
        }).length;
        actual = cnt;
        target = `${scopeLabel(scope)} ${effectiveCount} \u4F4D`;
        passed = satisfiesScope(cnt, effectiveCount, scope);
        if (!passed) feasibilityScore -= Math.abs(cnt - effectiveCount) * 1.8;
        message = req.label ? `${req.label}\uFF08${cnt}/${effectiveCount}\uFF09` : `\u7D44\u5408\u689D\u4EF6 ${cnt} (${target})`;
      } else {
        switch (key) {
          case "PLAYER_COUNT":
          case "PLAYERS_IN_SQUAD": {
            const t = firstNum > 0 ? firstNum : rawCount > 0 ? rawCount : requiredSlots;
            actual = activePlayers.length;
            target = `${scopeLabel(scope)} ${t}`;
            passed = satisfiesScope(activePlayers.length, t, scope);
            if (!passed) feasibilityScore -= Math.abs(activePlayers.length - t) * 2.5;
            message = `\u9663\u5BB9\u4EBA\u6578 ${actual} (${target})`;
            break;
          }
          case "TEAM_RATING": {
            actual = squadRating;
            target = `${scopeLabel(scope)} ${firstNum}`;
            passed = satisfiesScope(squadRating, firstNum, scope);
            if (!passed) {
              const diff = scope === "GREATER" ? Math.max(0, firstNum - squadRating) : scope === "LOWER" ? Math.max(0, squadRating - firstNum) : Math.abs(squadRating - firstNum);
              feasibilityScore -= diff * 2.5;
            }
            message = `\u7403\u968A\u8A55\u5206 ${actual} (${target})`;
            break;
          }
          case "TEAM_STAR_RATING": {
            const stars = squadRating >= 85 ? 10 : squadRating >= 80 ? 9 : squadRating >= 75 ? 8 : squadRating >= 70 ? 7 : squadRating >= 65 ? 6 : 5;
            actual = stars / 2;
            target = `${scopeLabel(scope)} ${firstNum / 2}\u2605`;
            passed = satisfiesScope(stars, firstNum, scope);
            if (!passed) feasibilityScore -= Math.abs(stars - firstNum) * 1.5;
            message = `\u7403\u968A\u661F\u7D1A ${actual}\u2605 (${target})`;
            break;
          }
          case "CHEMISTRY_POINTS": {
            actual = totalChem;
            target = `${scopeLabel(scope)} ${firstNum}`;
            passed = satisfiesScope(totalChem, firstNum, scope);
            if (!passed) {
              const diff = scope === "GREATER" ? Math.max(0, firstNum - totalChem) : scope === "LOWER" ? Math.max(0, totalChem - firstNum) : Math.abs(totalChem - firstNum);
              feasibilityScore -= diff * 0.9;
            }
            message = `\u7403\u968A\u5316\u5B78 ${actual} (${target})`;
            break;
          }
          case "ALL_PLAYERS_CHEMISTRY_POINTS": {
            const minC = requiredFreeSlots.length > 0 ? Math.min(...requiredFreeSlots.map((idx) => squad[idx] ? playerChems[idx] : 0)) : 0;
            const maxC = requiredFreeSlots.length > 0 ? Math.max(...requiredFreeSlots.map((idx) => squad[idx] ? playerChems[idx] : 0)) : 0;
            actual = `${minC}\u2013${maxC}`;
            target = `\u6BCF\u4F4D ${scopeLabel(scope)} ${firstNum}`;
            passed = allFilled && requiredFreeSlots.every((idx) => satisfiesScope(playerChems[idx] ?? 0, firstNum, scope));
            if (!passed) {
              let deficit = 0;
              for (const idx of requiredFreeSlots) {
                const c = squad[idx] ? playerChems[idx] : 0;
                if (!satisfiesScope(c, firstNum, scope)) deficit += Math.abs(firstNum - c) + 0.5;
              }
              feasibilityScore -= deficit;
            }
            message = `\u55AE\u4EBA\u5316\u5B78 ${actual} (${target})`;
            break;
          }
          case "PLAYER_MIN_OVR": {
            const { effectiveCount } = resolveRequiredCount(rawCount, requiredSlots);
            const cnt = activePlayers.filter((p) => p.rating >= firstNum).length;
            actual = cnt;
            target = `${scopeLabel(scope)} ${effectiveCount} \u4F4D \u2265${firstNum}`;
            passed = satisfiesScope(cnt, effectiveCount, scope);
            if (!passed) feasibilityScore -= Math.abs(cnt - effectiveCount) * 1.6;
            message = `\u8A55\u5206\u2265${firstNum}: ${cnt}/${effectiveCount} \u4F4D`;
            break;
          }
          case "PLAYER_MAX_OVR": {
            const { effectiveCount } = resolveRequiredCount(rawCount, requiredSlots);
            const cnt = activePlayers.filter((p) => p.rating <= firstNum).length;
            actual = cnt;
            target = `${scopeLabel(scope)} ${effectiveCount} \u4F4D \u2264${firstNum}`;
            passed = satisfiesScope(cnt, effectiveCount, scope);
            if (!passed) feasibilityScore -= Math.abs(cnt - effectiveCount) * 1.6;
            message = `\u8A55\u5206\u2264${firstNum}: ${cnt}/${effectiveCount} \u4F4D`;
            break;
          }
          case "PLAYER_EXACT_OVR": {
            const { effectiveCount } = resolveRequiredCount(rawCount, requiredSlots);
            const cnt = activePlayers.filter((p) => p.rating === firstNum).length;
            actual = cnt;
            target = `${scopeLabel(scope)} ${effectiveCount} \u4F4D =${firstNum}`;
            passed = satisfiesScope(cnt, effectiveCount, scope);
            if (!passed) feasibilityScore -= Math.abs(cnt - effectiveCount) * 1.6;
            message = `\u8A55\u5206=${firstNum}: ${cnt}/${effectiveCount} \u4F4D`;
            break;
          }
          case "PLAYER_QUALITY": {
            const targetTier = qualityRankFromVal(req.eligibilityValues[0] ?? 0);
            const { effectiveCount, isAllSquad } = resolveRequiredCount(rawCount, requiredSlots);
            const cnt = activePlayers.filter(
              (p) => satisfiesScope(getItemRatingTier(p), targetTier, scope)
            ).length;
            actual = cnt;
            const tierStr = TIER_LABELS[targetTier] ?? `Tier ${targetTier}`;
            target = isAllSquad ? `\u5168\u54E1 ${scopeLabel(scope)} ${tierStr}` : `\u2265 ${effectiveCount} \u4F4D (${scopeLabel(scope)} ${tierStr})`;
            passed = isAllSquad ? allFilled && cnt === requiredSlots : cnt >= effectiveCount;
            if (!passed) {
              const need = isAllSquad ? requiredSlots : effectiveCount;
              feasibilityScore -= Math.max(1, need - cnt) * 3;
            }
            message = `\u54C1\u8CEA\u8981\u6C42 ${scopeLabel(scope)} ${tierStr}: ${cnt}/${isAllSquad ? requiredSlots : effectiveCount} \u4F4D`;
            break;
          }
          case "PLAYER_LEVEL": {
            const targetRanks = req.eligibilityValues.map(qualityRankFromVal);
            const { effectiveCount, isAllSquad } = resolveRequiredCount(rawCount, requiredSlots);
            const cnt = activePlayers.filter(
              (p) => targetRanks.includes(getItemRatingTier(p))
            ).length;
            actual = cnt;
            target = isAllSquad ? `\u5168\u54E1 (${requiredSlots} \u4F4D)` : `${scopeLabel(scope)} ${effectiveCount} \u4F4D`;
            passed = isAllSquad ? allFilled && cnt === requiredSlots : satisfiesScope(cnt, effectiveCount, scope);
            if (!passed) {
              feasibilityScore -= Math.max(1, Math.abs(cnt - effectiveCount)) * 2.2;
            }
            message = `\u5361\u968E\u7D1A\u8981\u6C42: ${cnt}/${effectiveCount} \u4F4D`;
            break;
          }
          case "PLAYER_RARITY": {
            const { effectiveCount, isAllSquad } = resolveRequiredCount(rawCount, requiredSlots);
            const cnt = activePlayers.filter((p) => nums.includes(p.rarityId)).length;
            actual = cnt;
            target = `${scopeLabel(scope)} ${effectiveCount} \u4F4D`;
            passed = isAllSquad ? allFilled && cnt === requiredSlots : satisfiesScope(cnt, effectiveCount, scope);
            if (!passed) feasibilityScore -= Math.abs(cnt - effectiveCount) * 1.8;
            message = `\u6307\u5B9A\u5361\u7A2E: ${cnt}/${effectiveCount} \u4F4D`;
            break;
          }
          case "PLAYER_RARITY_GROUP": {
            const { effectiveCount, isAllSquad } = resolveRequiredCount(rawCount, requiredSlots);
            const cnt = activePlayers.filter(
              (p) => p.groups.some((g) => nums.includes(g))
            ).length;
            actual = cnt;
            target = `${scopeLabel(scope)} ${effectiveCount} \u4F4D`;
            passed = isAllSquad ? allFilled && cnt === requiredSlots : satisfiesScope(cnt, effectiveCount, scope);
            if (!passed) feasibilityScore -= Math.abs(cnt - effectiveCount) * 1.8;
            message = `\u6307\u5B9A\u5361\u7D44: ${cnt}/${effectiveCount} \u4F4D`;
            break;
          }
          case "SAME_CLUB_COUNT": {
            const counts = /* @__PURE__ */ new Map();
            for (const p of activePlayers) {
              const k = p.normalizedClubId || p.teamId;
              counts.set(k, (counts.get(k) ?? 0) + 1);
            }
            const maxSame = counts.size > 0 ? Math.max(...counts.values()) : 0;
            actual = maxSame;
            target = `${scopeLabel(scope)} ${firstNum}`;
            passed = activePlayers.length > 0 && satisfiesScope(maxSame, firstNum, scope);
            if (!passed) feasibilityScore -= Math.abs(maxSame - firstNum) * 1.6;
            message = `\u540C\u7403\u6703\u6700\u591A ${maxSame} \u4EBA (${target})`;
            break;
          }
          case "SAME_LEAGUE_COUNT": {
            const counts = /* @__PURE__ */ new Map();
            for (const p of activePlayers) {
              counts.set(p.leagueId, (counts.get(p.leagueId) ?? 0) + 1);
            }
            const maxSame = counts.size > 0 ? Math.max(...counts.values()) : 0;
            actual = maxSame;
            target = `${scopeLabel(scope)} ${firstNum}`;
            passed = activePlayers.length > 0 && satisfiesScope(maxSame, firstNum, scope);
            if (!passed) feasibilityScore -= Math.abs(maxSame - firstNum) * 1.6;
            message = `\u540C\u806F\u8CFD\u6700\u591A ${maxSame} \u4EBA (${target})`;
            break;
          }
          case "SAME_NATION_COUNT": {
            const counts = /* @__PURE__ */ new Map();
            for (const p of activePlayers) {
              counts.set(p.nationId, (counts.get(p.nationId) ?? 0) + 1);
            }
            const maxSame = counts.size > 0 ? Math.max(...counts.values()) : 0;
            actual = maxSame;
            target = `${scopeLabel(scope)} ${firstNum}`;
            passed = activePlayers.length > 0 && satisfiesScope(maxSame, firstNum, scope);
            if (!passed) feasibilityScore -= Math.abs(maxSame - firstNum) * 1.6;
            message = `\u540C\u570B\u7C4D\u6700\u591A ${maxSame} \u4EBA (${target})`;
            break;
          }
          case "CLUB_COUNT": {
            const uniq = new Set(activePlayers.map((p) => p.normalizedClubId || p.teamId)).size;
            actual = uniq;
            target = `${scopeLabel(scope)} ${firstNum}`;
            passed = satisfiesScope(uniq, firstNum, scope);
            if (!passed) feasibilityScore -= Math.abs(uniq - firstNum) * 1.4;
            message = `\u4E0D\u540C\u7403\u6703\u6578 ${uniq} (${target})`;
            break;
          }
          case "LEAGUE_COUNT": {
            const uniq = new Set(activePlayers.map((p) => p.leagueId)).size;
            actual = uniq;
            target = `${scopeLabel(scope)} ${firstNum}`;
            passed = satisfiesScope(uniq, firstNum, scope);
            if (!passed) feasibilityScore -= Math.abs(uniq - firstNum) * 1.4;
            message = `\u4E0D\u540C\u806F\u8CFD\u6578 ${uniq} (${target})`;
            break;
          }
          case "NATION_COUNT": {
            const uniq = new Set(activePlayers.map((p) => p.nationId)).size;
            actual = uniq;
            target = `${scopeLabel(scope)} ${firstNum}`;
            passed = satisfiesScope(uniq, firstNum, scope);
            if (!passed) feasibilityScore -= Math.abs(uniq - firstNum) * 1.4;
            message = `\u4E0D\u540C\u570B\u7C4D\u6578 ${uniq} (${target})`;
            break;
          }
          case "CLUB_ID": {
            const { effectiveCount, isAllSquad } = resolveRequiredCount(rawCount, requiredSlots);
            const cnt = activePlayers.filter(
              (p) => nums.includes(p.teamId) || nums.includes(p.normalizedClubId)
            ).length;
            actual = cnt;
            target = `${scopeLabel(scope)} ${effectiveCount} \u4F4D`;
            passed = isAllSquad ? allFilled && cnt === requiredSlots : satisfiesScope(cnt, effectiveCount, scope);
            if (!passed) feasibilityScore -= Math.abs(cnt - effectiveCount) * 1.6;
            message = `\u6307\u5B9A\u7403\u6703\u7403\u54E1 ${cnt}/${effectiveCount} \u4F4D`;
            break;
          }
          case "LEAGUE_ID": {
            const { effectiveCount, isAllSquad } = resolveRequiredCount(rawCount, requiredSlots);
            const cnt = activePlayers.filter((p) => nums.includes(p.leagueId)).length;
            actual = cnt;
            target = `${scopeLabel(scope)} ${effectiveCount} \u4F4D`;
            passed = isAllSquad ? allFilled && cnt === requiredSlots : satisfiesScope(cnt, effectiveCount, scope);
            if (!passed) feasibilityScore -= Math.abs(cnt - effectiveCount) * 1.6;
            message = `\u6307\u5B9A\u806F\u8CFD\u7403\u54E1 ${cnt}/${effectiveCount} \u4F4D`;
            break;
          }
          case "NATION_ID": {
            const { effectiveCount, isAllSquad } = resolveRequiredCount(rawCount, requiredSlots);
            const cnt = activePlayers.filter((p) => nums.includes(p.nationId)).length;
            actual = cnt;
            target = `${scopeLabel(scope)} ${effectiveCount} \u4F4D`;
            passed = isAllSquad ? allFilled && cnt === requiredSlots : satisfiesScope(cnt, effectiveCount, scope);
            if (!passed) feasibilityScore -= Math.abs(cnt - effectiveCount) * 1.6;
            message = `\u6307\u5B9A\u570B\u7C4D\u7403\u54E1 ${cnt}/${effectiveCount} \u4F4D`;
            break;
          }
          case "FIRST_OWNER_PLAYERS_COUNT": {
            const t = firstNum > 0 ? firstNum : resolveRequiredCount(rawCount, requiredSlots).effectiveCount;
            const cnt = activePlayers.filter((p) => p.isFirstOwner).length;
            actual = cnt;
            target = `${scopeLabel(scope)} ${t} \u4F4D`;
            passed = satisfiesScope(cnt, t, scope);
            if (!passed) feasibilityScore -= Math.abs(cnt - t) * 1.6;
            message = `\u4E00\u624B\u7403\u54E1 ${cnt}/${t} \u4F4D`;
            break;
          }
          case "PLAYER_TRADABILITY": {
            const { effectiveCount } = resolveRequiredCount(rawCount, requiredSlots);
            const cnt = activePlayers.filter(
              (p) => firstNum === 1 ? !p.isTradeable : p.isTradeable
            ).length;
            actual = cnt;
            target = `${scopeLabel(scope)} ${effectiveCount} \u4F4D`;
            passed = satisfiesScope(cnt, effectiveCount, scope);
            if (!passed) feasibilityScore -= Math.abs(cnt - effectiveCount) * 1.6;
            message = `${firstNum === 1 ? "\u4E0D\u53EF\u4EA4\u6613" : "\u53EF\u4EA4\u6613"}\u7403\u54E1 ${cnt}/${effectiveCount} \u4F4D`;
            break;
          }
          case "LEGEND_COUNT": {
            const t = firstNum > 0 ? firstNum : resolveRequiredCount(rawCount, requiredSlots).effectiveCount;
            const cnt = activePlayers.filter((p) => p.isIcon).length;
            actual = cnt;
            target = `${scopeLabel(scope)} ${t} \u4F4D`;
            passed = satisfiesScope(cnt, t, scope);
            if (!passed) feasibilityScore -= Math.abs(cnt - t) * 1.6;
            message = `\u50B3\u5947\u7403\u54E1 ${cnt}/${t} \u4F4D`;
            break;
          }
          default: {
            message = req.label || key;
            actual = "N/A";
            target = "-";
            break;
          }
        }
      }
      if (passed) {
        passedCount += 1;
        feasibilityScore += 2;
      }
      details.push({
        requirement: req,
        passed,
        actual,
        target,
        message: req.label ? `${req.label}\uFF08${actual}\uFF09` : message
      });
    }
    const valid = allFilled && (constraints.length === 0 || (eligibilityOperation === "OR" ? passedCount > 0 : passedCount === constraints.length));
    if (valid) {
      feasibilityScore += 100;
    }
    return {
      valid,
      passedCount,
      totalCount: constraints.length,
      feasibilityScore,
      squadRating,
      decimalRating: ratingDetail.decimalRating,
      pointsToNextRating: ratingDetail.pointsToNext,
      totalChem,
      playerChems,
      details
    };
  }
  function preFilterSquadWideConstraints(pool, constraints, requiredSlots, eligibilityOperation) {
    if (eligibilityOperation === "OR") return pool;
    let filtered = pool;
    for (const req of constraints) {
      const isCombined = Array.isArray(req.terms) && req.terms.length > 1;
      const { isAllSquad } = resolveRequiredCount(req.count, requiredSlots);
      if (!isAllSquad) continue;
      if (isCombined) {
        if (req.scope === "GREATER" || req.scope === "EXACT") {
          filtered = filtered.filter(
            (p) => req.terms.every((t) => playerMatchesTerm(p, t, req.scope))
          );
        }
        continue;
      }
      if (req.requirementKey === "PLAYER_QUALITY") {
        const targetTier = qualityRankFromVal(req.eligibilityValues[0] ?? 0);
        filtered = filtered.filter(
          (p) => satisfiesScope(getItemRatingTier(p), targetTier, req.scope)
        );
      } else if ((req.scope === "GREATER" || req.scope === "EXACT") && [
        "PLAYER_LEVEL",
        "PLAYER_MIN_OVR",
        "PLAYER_MAX_OVR",
        "PLAYER_EXACT_OVR",
        "PLAYER_RARITY",
        "PLAYER_RARITY_GROUP",
        "CLUB_ID",
        "LEAGUE_ID",
        "NATION_ID",
        "PLAYER_TRADABILITY"
      ].includes(req.requirementKey)) {
        filtered = filtered.filter(
          (p) => playerMatchesTerm(
            p,
            { requirementKey: req.requirementKey, eligibilityValues: req.eligibilityValues },
            req.scope
          )
        );
      }
    }
    return filtered;
  }
  function getRawCoinPrice(item) {
    if (item.marketPrice !== null && item.marketPrice > 0) return item.marketPrice;
    return estimateFodderFloorPrice(item.rating, item.quality, item.isSpecial);
  }
  function countTransferListSlotsFreed(items) {
    let dupUnblock = 0;
    for (const p of items) {
      if (!p || p.isTransferList) continue;
      if (p.hasTransferListDuplicate) {
        dupUnblock += 1;
      }
    }
    return { direct: 0, dupUnblock, total: dupUnblock };
  }
  function computeEffectiveSolverCost(item, settings, costStrategy = "default") {
    const basePrice = getRawCoinPrice(item);
    const isTlDupUnblock = Boolean(!item.isTransferList && item.hasTransferListDuplicate);
    if (costStrategy === "min_streamlined_score") {
      const sbsScore = calcStreamlinedItemScore(item);
      const scopeTieBreak = settings.preferTransferList && isTlDupUnblock ? 0.986 : item.isStorage || item.isDuplicate ? 0.991 : !item.isTradeable ? 0.996 : 1.004;
      return Math.max(1, Math.round(sbsScore * 1e3 * scopeTieBreak + Math.min(basePrice, 5e4) * 5e-3));
    }
    if (costStrategy === "transfer_first") {
      let multiplier2 = 1;
      if (isTlDupUnblock && !item.isTradeable) multiplier2 = 0.08;
      else if (isTlDupUnblock) multiplier2 = 0.1;
      else if (!item.isTradeable && item.isDuplicate) multiplier2 = 0.25;
      else if (item.isStorage) multiplier2 = 0.55;
      else if (item.isUnassigned) multiplier2 = 0.6;
      else if (!item.isTradeable) multiplier2 = 0.9;
      else multiplier2 = 1.45;
      return Math.max(1, Math.round(basePrice * multiplier2 + item.rating * 5));
    }
    let multiplier = 1;
    if (settings.preferTransferList && isTlDupUnblock) {
      if (!item.isTradeable && item.isDuplicate) multiplier = 0.12;
      else if (!item.isTradeable) multiplier = 0.16;
      else multiplier = 0.22;
    } else if (settings.preferStorageAndDuplicates) {
      if (!item.isTradeable && item.isDuplicate) multiplier = 0.15;
      else if (item.isStorage) multiplier = 0.35;
      else if (item.isUnassigned) multiplier = 0.4;
      else if (!item.isTradeable) multiplier = 0.75;
      else multiplier = 1.35;
    } else {
      multiplier = item.isTradeable ? 1.1 : 0.9;
    }
    return Math.max(1, Math.round(basePrice * multiplier + item.rating * 5));
  }
  function getDedupKey(item) {
    return item.baseId || item.definitionId;
  }
  function computeSquadCost(squad, fixedIndices, costMap) {
    let sum = 0;
    for (let i = 0; i < 11; i++) {
      if (fixedIndices.has(i)) continue;
      const p = squad[i];
      if (p) sum += costMap.get(p.id) ?? 15e6;
    }
    return sum;
  }
  function buildSeedSquad(mode, formation, freeSlots, fixedSquad, pool, targetOvr, costMap, dominantLeague, dominantNation) {
    const squad = fixedSquad.slice(0, 11);
    while (squad.length < 11) squad.push(null);
    const usedBaseIds = /* @__PURE__ */ new Set();
    for (const p of squad) {
      if (p) usedBaseIds.add(getDedupKey(p));
    }
    for (const slotIdx of freeSlots) {
      const slotPos = formation[slotIdx] ?? "ANY";
      const candidates = pool.filter((p) => !usedBaseIds.has(getDedupKey(p)));
      if (candidates.length === 0) break;
      candidates.sort((a, b) => {
        const aInPos = isPlayerInPosition(a, slotPos) ? 1 : 0;
        const bInPos = isPlayerInPosition(b, slotPos) ? 1 : 0;
        if (mode === "chem_cluster") {
          const aLink = (dominantLeague && a.leagueId === dominantLeague ? 2 : 0) + (dominantNation && a.nationId === dominantNation ? 1 : 0) + aInPos * 3;
          const bLink = (dominantLeague && b.leagueId === dominantLeague ? 2 : 0) + (dominantNation && b.nationId === dominantNation ? 1 : 0) + bInPos * 3;
          if (bLink !== aLink) return bLink - aLink;
        } else if (mode === "target_ovr") {
          if (bInPos !== aInPos) return bInPos - aInPos;
          const da = Math.abs(a.rating - targetOvr);
          const db = Math.abs(b.rating - targetOvr);
          if (da !== db) return da - db;
        } else {
          if (bInPos !== aInPos) return bInPos - aInPos;
        }
        return (costMap.get(a.id) ?? 0) - (costMap.get(b.id) ?? 0);
      });
      const chosen = candidates[0];
      squad[slotIdx] = chosen;
      usedBaseIds.add(getDedupKey(chosen));
    }
    return squad;
  }
  function summarizeUsedScopes(squad, fixedIndices) {
    const summary = {
      club: 0,
      storage: 0,
      unassigned: 0,
      transfer: 0,
      duplicate: 0
    };
    for (let i = 0; i < 11; i++) {
      if (fixedIndices.has(i)) continue;
      const p = squad[i];
      if (!p) continue;
      if (p.isDuplicate) summary.duplicate += 1;
      if (p.isTransferList || p.freedFromTransferList) summary.transfer += 1;
      else if (p.isStorage) summary.storage += 1;
      else if (p.isUnassigned) summary.unassigned += 1;
      else summary.club += 1;
    }
    return summary;
  }
  var yieldToBrowser = () => new Promise((r) => setTimeout(r, 0));
  function createTraditionalSolverSession(challenge, candidatePool, lockManager, settings, activeSquadIds, costStrategy = "default") {
    const start = Date.now();
    const warnings = [];
    const eligibilityOp = challenge.eligibilityOperation ?? "AND";
    const formation = challenge.formation.slice(0, 11);
    while (formation.length < 11) formation.push("ANY");
    const brickSet = new Set(challenge.brickIndices);
    for (let i = 0; i < 11; i++) {
      if (formation[i] === "BRICK") brickSet.add(i);
    }
    const baseSquad = new Array(11).fill(null);
    const fixedIndices = new Set(brickSet);
    const fixedBaseIds = /* @__PURE__ */ new Set();
    for (let i = 0; i < 11; i++) {
      if (brickSet.has(i)) {
        const existing2 = challenge.existingPlayers[i];
        if (existing2) {
          baseSquad[i] = existing2;
          fixedBaseIds.add(getDedupKey(existing2));
        }
        continue;
      }
      const existing = challenge.existingPlayers[i];
      if (existing && lockManager.isLocked(existing)) {
        baseSquad[i] = existing;
        fixedIndices.add(i);
        fixedBaseIds.add(getDedupKey(existing));
      }
    }
    const freeSlots = [];
    for (let i = 0; i < 11; i++) {
      if (!fixedIndices.has(i)) freeSlots.push(i);
    }
    const requiredSlots = 11 - brickSet.size;
    const costMap = /* @__PURE__ */ new Map();
    const bestByBaseId = /* @__PURE__ */ new Map();
    for (const item of candidatePool) {
      if (item.isTransferList) continue;
      const baseKey = getDedupKey(item);
      if (fixedBaseIds.has(baseKey)) continue;
      const reason = getProtectionReason(item, settings.protection, lockManager, activeSquadIds);
      if (reason) continue;
      const effCost = computeEffectiveSolverCost(item, settings, costStrategy);
      costMap.set(item.id, effCost);
      const prev = bestByBaseId.get(baseKey);
      if (!prev || effCost < (costMap.get(prev.id) ?? Infinity)) {
        bestByBaseId.set(baseKey, item);
      }
    }
    const rawPool = Array.from(bestByBaseId.values());
    const pool = preFilterSquadWideConstraints(
      rawPool,
      challenge.constraints,
      requiredSlots,
      eligibilityOp
    );
    if (pool.length < freeSlots.length) {
      warnings.push(
        `\u7B26\u5408\u6B64 SBC \u689D\u4EF6\u5605\u53EF\u7528\u7403\u54E1\u5514\u5920\uFF08\u6709 ${pool.length} \u4F4D\uFF0C\u9700\u8981 ${freeSlots.length} \u4F4D\uFF09`
      );
    }
    const ratingReq = challenge.constraints.find((c) => c.requirementKey === "TEAM_RATING");
    const targetOvr = ratingReq ? Number(ratingReq.eligibilityValues[0]) || 82 : 76;
    const leagueFreq = /* @__PURE__ */ new Map();
    const nationFreq = /* @__PURE__ */ new Map();
    for (const p of pool) {
      leagueFreq.set(p.leagueId, (leagueFreq.get(p.leagueId) ?? 0) + 1);
      nationFreq.set(p.nationId, (nationFreq.get(p.nationId) ?? 0) + 1);
    }
    const dominantLeague = leagueFreq.size > 0 ? [...leagueFreq.entries()].sort((a, b) => b[1] - a[1])[0][0] : null;
    const dominantNation = nationFreq.size > 0 ? [...nationFreq.entries()].sort((a, b) => b[1] - a[1])[0][0] : null;
    let rngState = 133742;
    const rand = () => {
      rngState = rngState * 1664525 + 1013904223 >>> 0;
      return rngState / 4294967296;
    };
    let bestSquad = baseSquad.slice();
    let bestEval = evaluateConstraints(
      bestSquad,
      formation,
      [...brickSet],
      challenge.constraints,
      eligibilityOp
    );
    let bestCost = computeSquadCost(bestSquad, fixedIndices, costMap);
    const isBetter = (candEval, candCost, refEval, refCost) => {
      if (candEval.valid && !refEval.valid) return true;
      if (!candEval.valid && refEval.valid) return false;
      if (candEval.valid && refEval.valid) return candCost < refCost;
      if (Math.abs(candEval.feasibilityScore - refEval.feasibilityScore) > 1e-6) {
        return candEval.feasibilityScore > refEval.feasibilityScore;
      }
      return candCost < refCost;
    };
    const seeds = [
      "cheapest",
      "target_ovr",
      "chem_cluster"
    ];
    const restarts = Math.max(seeds.length, settings.solverRestarts || 4);
    const maxIterPerRestart = Math.max(400, Math.min(settings.solverMaxIterations || 5e3, 6e3));
    const slotCandidates = /* @__PURE__ */ new Map();
    for (const s of freeSlots) {
      const pos = formation[s] ?? "ANY";
      const inPos = pool.filter((p) => isPlayerInPosition(p, pos));
      const list = inPos.length > 0 ? [...inPos, ...pool.filter((p) => !isPlayerInPosition(p, pos))] : pool;
      slotCandidates.set(s, list);
    }
    const runSearchFrom = (initialSquad, iterations) => {
      let currSquad = initialSquad.slice();
      let currEval = evaluateConstraints(
        currSquad,
        formation,
        [...brickSet],
        challenge.constraints,
        eligibilityOp
      );
      let currCost = computeSquadCost(currSquad, fixedIndices, costMap);
      const usedBases = /* @__PURE__ */ new Set();
      for (const p of currSquad) {
        if (p) usedBases.add(getDedupKey(p));
      }
      if (isBetter(currEval, currCost, bestEval, bestCost)) {
        bestSquad = currSquad.slice();
        bestEval = currEval;
        bestCost = currCost;
      }
      if (freeSlots.length === 0 || pool.length === 0) return;
      let noImprove = 0;
      for (let it = 0; it < iterations; it++) {
        const slotIdx = freeSlots[Math.floor(rand() * freeSlots.length)];
        const oldPlayer = currSquad[slotIdx];
        const cands = slotCandidates.get(slotIdx) ?? pool;
        const pickPoolLen = rand() < 0.72 ? Math.min(cands.length, Math.max(8, Math.floor(cands.length * 0.6))) : cands.length;
        const newPlayer = cands[Math.floor(rand() * pickPoolLen)];
        if (!newPlayer) continue;
        const newBase = getDedupKey(newPlayer);
        const oldBase = oldPlayer ? getDedupKey(oldPlayer) : null;
        if (oldPlayer && newPlayer.id === oldPlayer.id) continue;
        let swapSlot = -1;
        let origSwapPlayer = null;
        if (usedBases.has(newBase) && newBase !== oldBase) {
          swapSlot = freeSlots.find(
            (idx) => idx !== slotIdx && currSquad[idx] && getDedupKey(currSquad[idx]) === newBase
          ) ?? -1;
          if (swapSlot === -1) continue;
        }
        if (swapSlot !== -1) {
          origSwapPlayer = currSquad[swapSlot];
          currSquad[swapSlot] = oldPlayer;
          currSquad[slotIdx] = origSwapPlayer;
        } else {
          currSquad[slotIdx] = newPlayer;
          if (oldBase !== null) usedBases.delete(oldBase);
          usedBases.add(newBase);
        }
        const nextEval = evaluateConstraints(
          currSquad,
          formation,
          [...brickSet],
          challenge.constraints,
          eligibilityOp
        );
        const nextCost = computeSquadCost(currSquad, fixedIndices, costMap);
        if (isBetter(nextEval, nextCost, currEval, currCost)) {
          currEval = nextEval;
          currCost = nextCost;
          noImprove = 0;
          if (isBetter(currEval, currCost, bestEval, bestCost)) {
            bestSquad = currSquad.slice();
            bestEval = currEval;
            bestCost = currCost;
          }
        } else {
          if (swapSlot !== -1) {
            currSquad[swapSlot] = origSwapPlayer;
            currSquad[slotIdx] = oldPlayer;
          } else {
            currSquad[slotIdx] = oldPlayer;
            usedBases.delete(newBase);
            if (oldBase !== null) usedBases.add(oldBase);
          }
          noImprove += 1;
          if (noImprove >= 260 && bestEval.valid === false) {
            noImprove = 0;
            const kicks = Math.min(3, freeSlots.length);
            for (let k = 0; k < kicks; k++) {
              const ks = freeSlots[Math.floor(rand() * freeSlots.length)];
              const kp = pool[Math.floor(rand() * pool.length)];
              if (!kp) continue;
              const kBase = getDedupKey(kp);
              if (usedBases.has(kBase)) continue;
              const prev = currSquad[ks];
              if (prev) usedBases.delete(getDedupKey(prev));
              currSquad[ks] = kp;
              usedBases.add(kBase);
            }
            currEval = evaluateConstraints(
              currSquad,
              formation,
              [...brickSet],
              challenge.constraints,
              eligibilityOp
            );
            currCost = computeSquadCost(currSquad, fixedIndices, costMap);
          }
        }
      }
    };
    const runRestart = (r) => {
      const mode = seeds[r % seeds.length];
      const seedSquad = r === 0 ? buildSeedSquad(
        mode,
        formation,
        freeSlots,
        baseSquad,
        pool,
        targetOvr,
        costMap,
        dominantLeague,
        dominantNation
      ) : buildSeedSquad(
        mode,
        formation,
        freeSlots,
        baseSquad,
        pool.slice().sort(() => rand() - 0.5),
        targetOvr,
        costMap,
        dominantLeague,
        dominantNation
      );
      runSearchFrom(seedSquad, Math.floor(maxIterPerRestart / 2));
    };
    const runPolish = () => {
      if (!bestEval.valid || pool.length <= freeSlots.length) return;
      const polishUsed = /* @__PURE__ */ new Set();
      for (const p of bestSquad) {
        if (p) polishUsed.add(getDedupKey(p));
      }
      const sortedSlots = [...freeSlots].sort(
        (a, b) => (costMap.get(bestSquad[b]?.id ?? -1) ?? 0) - (costMap.get(bestSquad[a]?.id ?? -1) ?? 0)
      );
      const poolByCost = [...pool].sort(
        (a, b) => (costMap.get(a.id) ?? 0) - (costMap.get(b.id) ?? 0)
      );
      let improved = true;
      let rounds = 0;
      while (improved && rounds++ < 8) {
        improved = false;
        for (const slotIdx of sortedSlots) {
          const currP = bestSquad[slotIdx];
          if (!currP) continue;
          const currSlotCost = costMap.get(currP.id) ?? Infinity;
          const currBase = getDedupKey(currP);
          for (const cand of poolByCost) {
            const candCost = costMap.get(cand.id) ?? Infinity;
            if (candCost >= currSlotCost) break;
            const candBase = getDedupKey(cand);
            if (polishUsed.has(candBase) && candBase !== currBase) continue;
            bestSquad[slotIdx] = cand;
            const ev = evaluateConstraints(
              bestSquad,
              formation,
              [...brickSet],
              challenge.constraints,
              eligibilityOp
            );
            if (ev.valid) {
              polishUsed.delete(currBase);
              polishUsed.add(candBase);
              bestEval = ev;
              bestCost = computeSquadCost(bestSquad, fixedIndices, costMap);
              improved = true;
              break;
            } else {
              bestSquad[slotIdx] = currP;
            }
          }
        }
        if (!improved && freeSlots.length >= 2) {
          const slotsByCostDesc = [...freeSlots].sort(
            (a, b) => (costMap.get(bestSquad[b]?.id ?? -1) ?? 0) - (costMap.get(bestSquad[a]?.id ?? -1) ?? 0)
          );
          const slotsByRatingAsc = [...freeSlots].sort(
            (a, b) => (bestSquad[a]?.rating ?? 99) - (bestSquad[b]?.rating ?? 99)
          );
          const topExpensive = slotsByCostDesc.slice(0, Math.min(4, slotsByCostDesc.length));
          const bottomLow = slotsByRatingAsc.slice(0, Math.min(4, slotsByRatingAsc.length));
          outerPair: for (const slotA of topExpensive) {
            const currA = bestSquad[slotA];
            if (!currA) continue;
            const costA = costMap.get(currA.id) ?? Infinity;
            const baseA = getDedupKey(currA);
            const downCands = poolByCost.filter(
              (c) => c.rating < currA.rating && (costMap.get(c.id) ?? Infinity) < costA && (!polishUsed.has(getDedupKey(c)) || getDedupKey(c) === baseA)
            ).slice(0, 14);
            if (downCands.length === 0) continue;
            for (const slotB of bottomLow) {
              if (slotB === slotA) continue;
              const currB = bestSquad[slotB];
              if (!currB || currB.rating >= currA.rating - 1) continue;
              const costB = costMap.get(currB.id) ?? Infinity;
              const baseB = getDedupKey(currB);
              const pairCost = costA + costB;
              const upCands = poolByCost.filter(
                (c) => c.rating > currB.rating && c.rating < currA.rating && (costMap.get(c.id) ?? Infinity) < costA && (!polishUsed.has(getDedupKey(c)) || getDedupKey(c) === baseB)
              ).slice(0, 14);
              if (upCands.length === 0) continue;
              for (const candA of downCands) {
                const candACost = costMap.get(candA.id) ?? Infinity;
                const candABase = getDedupKey(candA);
                for (const candB of upCands) {
                  const candBCost = costMap.get(candB.id) ?? Infinity;
                  if (candACost + candBCost >= pairCost) continue;
                  const candBBase = getDedupKey(candB);
                  if (candABase === candBBase) continue;
                  if (polishUsed.has(candABase) && candABase !== baseA && candABase !== baseB) continue;
                  if (polishUsed.has(candBBase) && candBBase !== baseA && candBBase !== baseB) continue;
                  bestSquad[slotA] = candA;
                  bestSquad[slotB] = candB;
                  const ev = evaluateConstraints(
                    bestSquad,
                    formation,
                    [...brickSet],
                    challenge.constraints,
                    eligibilityOp
                  );
                  if (ev.valid) {
                    polishUsed.delete(baseA);
                    polishUsed.delete(baseB);
                    polishUsed.add(candABase);
                    polishUsed.add(candBBase);
                    bestEval = ev;
                    bestCost = computeSquadCost(bestSquad, fixedIndices, costMap);
                    improved = true;
                    break outerPair;
                  } else {
                    bestSquad[slotA] = currA;
                    bestSquad[slotB] = currB;
                  }
                }
              }
            }
          }
        }
      }
    };
    const finalize = () => {
      const totalCoinValue = bestSquad.reduce((sum, p, idx) => {
        if (!p || fixedIndices.has(idx)) return sum;
        return sum + getRawCoinPrice(p);
      }, 0);
      const totalStreamlinedScore = bestSquad.reduce((sum, p, idx) => {
        if (!p || fixedIndices.has(idx)) return sum;
        return sum + calcStreamlinedItemScore(p);
      }, 0);
      if (!bestEval.valid) {
        const failed = bestEval.details.filter((d) => !d.passed).map((d) => d.message);
        if (failed.length > 0) {
          warnings.push(`\u672A\u5B8C\u5168\u7B26\u5408\u689D\u4EF6\uFF1A${failed.slice(0, 3).join("\u3001")}`);
        }
      }
      return {
        success: bestEval.valid,
        squad: bestSquad,
        evaluation: bestEval,
        totalEffectiveCost: bestCost,
        totalCoinValue,
        totalStreamlinedScore,
        usedScopesSummary: summarizeUsedScopes(bestSquad, fixedIndices),
        warnings,
        elapsedMs: Date.now() - start
      };
    };
    return {
      start,
      rawPoolSize: rawPool.length,
      filteredPoolSize: pool.length,
      restarts,
      getBestEval: () => bestEval,
      runRestart,
      runPolish,
      finalize
    };
  }
  async function solveTraditionalSBCAsync(challenge, candidatePool, lockManager, settings, activeSquadIds, onProgress, costStrategy = "default") {
    const session = createTraditionalSolverSession(
      challenge,
      candidatePool,
      lockManager,
      settings,
      activeSquadIds,
      costStrategy
    );
    onProgress?.({
      phase: "filtering",
      percent: 15,
      elapsedMs: Date.now() - session.start,
      message: `\u7BE9\u9078\u5361\u6C60\u5B8C\u6210\uFF08${session.rawPoolSize} \u5F35 \u2192 \u7B26\u5408\u8CC7\u683C ${session.filteredPoolSize} \u5F35\uFF09\uFF0C\u6E96\u5099\u6C42\u89E3...`
    });
    await yieldToBrowser();
    for (let r = 0; r < session.restarts; r++) {
      const pct = Math.round(20 + r / session.restarts * 60);
      onProgress?.({
        phase: "searching",
        restart: r + 1,
        totalRestarts: session.restarts,
        percent: pct,
        bestRating: session.getBestEval().squadRating,
        bestChem: session.getBestEval().totalChem,
        bestValid: session.getBestEval().valid,
        elapsedMs: Date.now() - session.start,
        message: `\u6B63\u5728\u6C42\u89E3\u9663\u5BB9\uFF08\u7B2C ${r + 1}/${session.restarts} \u8F2A${session.getBestEval().valid ? "\uFF0C\u5DF2\u9054\u6A19\uFF0C\u7E7C\u7E8C\u58D3\u4F4E\u6210\u672C" : ""}\uFF09...`
      });
      await yieldToBrowser();
      session.runRestart(r);
      if (session.getBestEval().valid && r >= 2) break;
    }
    onProgress?.({
      phase: "polishing",
      percent: 88,
      bestRating: session.getBestEval().squadRating,
      bestChem: session.getBestEval().totalChem,
      bestValid: session.getBestEval().valid,
      elapsedMs: Date.now() - session.start,
      message: "\u6B63\u5728\u7CBE\u7149\u964D\u8CBB\uFF08\u512A\u5148\u66FF\u63DB\u66F4\u5E73\uFF0F\u91CD\u8907\u80A5\u6599\uFF09..."
    });
    await yieldToBrowser();
    session.runPolish();
    const result = session.finalize();
    onProgress?.({
      phase: "done",
      percent: 100,
      bestRating: result.evaluation.squadRating,
      bestChem: result.evaluation.totalChem,
      bestValid: result.success,
      elapsedMs: result.elapsedMs,
      message: result.success ? `\u6C42\u89E3\u5B8C\u6210\uFF1AOVR ${result.evaluation.squadRating} / \u5316\u5B78 ${result.evaluation.totalChem}` : "\u6C42\u89E3\u5B8C\u6210\uFF08\u672A\u80FD\u6EFF\u8DB3\u5168\u90E8\u689D\u4EF6\uFF09"
    });
    return result;
  }
  async function solveTraditionalSBCPlansAsync(challenge, candidatePool, lockManager, settings, activeSquadIds, onProgress) {
    const start = Date.now();
    const isMobileViewport = typeof window !== "undefined" && (window.innerWidth <= 768 || Boolean(window.matchMedia?.("(pointer: coarse)")?.matches));
    const compactSettings = (base, overrides = {}) => ({
      ...base,
      solverRestarts: Math.min(base.solverRestarts || 4, isMobileViewport ? 2 : 3),
      solverMaxIterations: Math.min(base.solverMaxIterations || 5e3, isMobileViewport ? 1800 : 3e3),
      protection: {
        ...base.protection,
        ...overrides
      }
    });
    const defaultPlanId = settings.defaultSbcPlan ?? "min_streamlined_cost";
    const fullSettings = (base, overrides = {}) => ({
      ...base,
      protection: {
        ...base.protection,
        ...overrides
      }
    });
    const budgetFor = (planId, base, overrides = {}) => planId === defaultPlanId ? fullSettings(base, overrides) : compactSettings(base, overrides);
    const rawSpecs = [
      {
        id: "min_streamlined_cost",
        name: "\u6700\u5E73 Streamlined \u6210\u672C",
        badge: "MIN",
        description: "\u6700\u5C0F\u5316 FC 27 Streamlined SBC \u7E3D\u5206\u503C\u6D88\u8017\uFF0C\u512A\u5148\u4FDD\u7559\u9AD8\u5206\u503C\u80A5\u6599",
        filter: () => true,
        overrideSettings: (b) => budgetFor("min_streamlined_cost", b),
        costStrategy: "min_streamlined_score"
      },
      {
        id: "balanced",
        name: "\u7D9C\u5408\u6700\u512A",
        badge: "BAL",
        description: "\u5168\u5361\u6C60\u6DF7\u5408\uFF08\u53EA\u7528\u7403\u6703\uFF0F\u5009\u5EAB\u5361\uFF09\uFF0C\u512A\u5148\u6D88\u8017\u8F49\u6703\u540D\u55AE\u6709\u540C\u5361\u5605\u7403\u6703\u5361\u3001\u91CD\u8907\u5361\u8207 SBC \u5009\u5EAB",
        filter: () => true,
        overrideSettings: (b) => budgetFor("balanced", b),
        costStrategy: "default"
      },
      {
        id: "transfer_first",
        name: "\u512A\u5148\u6E05\u8F49\u6703",
        badge: "TL",
        description: "\u6700\u9AD8\u512A\u5148\u7D1A\u6D88\u8017\u7403\u6703\u5167\u300C\u8F49\u6703\u540D\u55AE\u6709\u540C\u5361\u300D\u5605\u7403\u54E1\uFF08\u7D55\u4E0D\u76F4\u63A5\u7528\u8F49\u6703\u540D\u55AE\uFF09\uFF0C\u63D0\u4EA4\u5F8C\u5C07\u8F49\u6703\u540C\u5361\u9001\u8FD4\u7403\u6703\u9A30\u51FA\u540D\u55AE\u4F4D",
        filter: () => true,
        overrideSettings: (b) => ({
          ...budgetFor("transfer_first", b, { untradeableOnly: false }),
          preferTransferList: true
        }),
        costStrategy: "transfer_first"
      },
      {
        id: "storage_only",
        name: "\u5168 SBC \u5009\u5EAB",
        badge: "STO",
        description: "\u53EA\u7528 SBC Storage \u5009\u5EAB\u5361\uFF0C\u5B8C\u5168\u5514\u52D5\u7403\u6703\u5361\u6C60",
        filter: (p) => p.isStorage,
        overrideSettings: (b) => budgetFor("storage_only", b),
        costStrategy: "default"
      },
      {
        id: "no_storage",
        name: "\u7121 SBC \u5009\u5EAB",
        badge: "CLUB",
        description: "\u5B8C\u5168\u5514\u7528 SBC \u5009\u5EAB\u5361\uFF0C\u4FDD\u7559\u5009\u5EAB\u9AD8\u5206\u91CD\u8907\u5361\u7559\u7D66\u5927 SBC",
        filter: (p) => !p.isStorage,
        overrideSettings: (b) => budgetFor("no_storage", b),
        costStrategy: "default"
      },
      {
        id: "untradeable_only",
        name: "\u5168\u4E0D\u53EF\u4EA4\u6613",
        badge: "UT",
        description: "\u53EA\u7528 Untradeable \u4E0D\u53EF\u4EA4\u6613\u5361\uFF08\u542B\u53EF\u91CB\u653E\u8F49\u6703\u540C\u5361\u5605\u4E0D\u53EF\u4EA4\u6613\u7403\u6703\u5361\uFF09\uFF0C\u96F6\u53EF\u4EA4\u6613\u91D1\u5E63\u6D88\u8017",
        filter: (p) => !p.isTradeable,
        overrideSettings: (b) => budgetFor("untradeable_only", b, { untradeableOnly: true }),
        costStrategy: "default"
      },
      {
        id: "tradeable_only",
        name: "\u5168\u53EF\u4EA4\u6613",
        badge: "TRD",
        description: "\u53EA\u7528\u7403\u6703\u5167 Tradeable \u53EF\u4EA4\u6613\u5361\uFF08\u512A\u5148\u91CB\u653E\u8F49\u6703\u540D\u55AE\u540C\u5361\uFF09\uFF0C\u4FDD\u7559\u6240\u6709\u4E0D\u53EF\u4EA4\u6613\u5361",
        filter: (p) => p.isTradeable,
        overrideSettings: (b) => budgetFor("tradeable_only", b, { untradeableOnly: false }),
        costStrategy: "default"
      }
    ];
    const defaultSpec = rawSpecs.find((s) => s.id === defaultPlanId);
    const specs = defaultSpec ? [defaultSpec, ...rawSpecs.filter((s) => s.id !== defaultPlanId)] : rawSpecs;
    const plans = [];
    for (let i = 0; i < specs.length; i++) {
      const spec = specs[i];
      const pct = Math.round(10 + i / specs.length * 82);
      onProgress?.({
        phase: "searching",
        restart: i + 1,
        totalRestarts: specs.length,
        percent: pct,
        elapsedMs: Date.now() - start,
        message: `\u6B63\u5728\u8A08\u7B97\u591A\u65B9\u6848 (${i + 1}/${specs.length})\uFF1A${spec.name}...`
      });
      await yieldToBrowser();
      const filteredPool = candidatePool.filter(spec.filter);
      const planSettings = spec.overrideSettings(settings);
      const session = createTraditionalSolverSession(
        challenge,
        filteredPool,
        lockManager,
        planSettings,
        activeSquadIds,
        spec.costStrategy
      );
      for (let r = 0; r < session.restarts; r++) {
        if (r > 0) await yieldToBrowser();
        session.runRestart(r);
        if (session.getBestEval().valid && r >= (spec.id === defaultPlanId ? 2 : 1)) break;
      }
      await yieldToBrowser();
      session.runPolish();
      const result = session.finalize();
      plans.push({
        id: spec.id,
        name: spec.name,
        badge: spec.badge,
        description: spec.description,
        result,
        totalStreamlinedScore: result.totalStreamlinedScore ?? 0
      });
    }
    const minPlan = plans.find((p) => p.id === "min_streamlined_cost");
    if (minPlan) {
      for (const other of plans) {
        if (other === minPlan || !other.result.success) continue;
        const otherBetter = !minPlan.result.success || other.totalStreamlinedScore < minPlan.totalStreamlinedScore || other.totalStreamlinedScore === minPlan.totalStreamlinedScore && other.result.totalCoinValue < minPlan.result.totalCoinValue;
        if (otherBetter) {
          const adopted = buildTraditionalResultFromSquad(
            challenge,
            other.result.squad,
            settings,
            "min_streamlined_cost",
            minPlan.result.elapsedMs
          );
          minPlan.result = adopted;
          minPlan.totalStreamlinedScore = adopted.totalStreamlinedScore ?? other.totalStreamlinedScore;
        }
      }
    }
    const validCount = plans.filter((p) => p.result.success).length;
    onProgress?.({
      phase: "done",
      percent: 100,
      bestValid: validCount > 0,
      elapsedMs: Date.now() - start,
      message: `\u591A\u65B9\u6848\u8A08\u7B97\u5B8C\u6210\uFF1A${validCount}/${plans.length} \u500B\u65B9\u6848\u9054\u6A19`
    });
    return plans;
  }
  function getTraditionalPlanPolicy(planId, baseSettings) {
    switch (planId) {
      case "transfer_first":
        return {
          filter: () => true,
          effectiveSettings: {
            ...baseSettings,
            preferTransferList: true,
            protection: { ...baseSettings.protection, untradeableOnly: false }
          },
          costStrategy: "transfer_first"
        };
      case "storage_only":
        return {
          filter: (p) => p.isStorage,
          effectiveSettings: baseSettings,
          costStrategy: "default"
        };
      case "no_storage":
        return {
          filter: (p) => !p.isStorage,
          effectiveSettings: baseSettings,
          costStrategy: "default"
        };
      case "untradeable_only":
        return {
          filter: (p) => !p.isTradeable,
          effectiveSettings: {
            ...baseSettings,
            protection: { ...baseSettings.protection, untradeableOnly: true }
          },
          costStrategy: "default"
        };
      case "tradeable_only":
        return {
          filter: (p) => p.isTradeable,
          effectiveSettings: {
            ...baseSettings,
            protection: { ...baseSettings.protection, untradeableOnly: false }
          },
          costStrategy: "default"
        };
      case "min_streamlined_cost":
        return {
          filter: () => true,
          effectiveSettings: baseSettings,
          costStrategy: "min_streamlined_score"
        };
      default:
        return {
          filter: () => true,
          effectiveSettings: baseSettings,
          costStrategy: "default"
        };
    }
  }
  function buildTraditionalResultFromSquad(challenge, squad, settings, planId = "balanced", elapsedMs = 0) {
    const { effectiveSettings, costStrategy } = getTraditionalPlanPolicy(planId, settings);
    const normalizedSquad = squad.slice(0, 11);
    while (normalizedSquad.length < 11) normalizedSquad.push(null);
    const evaluation = evaluateConstraints(
      normalizedSquad,
      challenge.formation,
      challenge.brickIndices,
      challenge.constraints,
      challenge.eligibilityOperation ?? "AND"
    );
    const usedScopesSummary = {
      club: 0,
      storage: 0,
      unassigned: 0,
      transfer: 0,
      duplicate: 0
    };
    let totalCoinValue = 0;
    let totalEffectiveCost = 0;
    let totalStreamlinedScore = 0;
    for (const p of normalizedSquad) {
      if (!p) continue;
      totalCoinValue += getRawCoinPrice(p);
      totalEffectiveCost += computeEffectiveSolverCost(p, effectiveSettings, costStrategy);
      totalStreamlinedScore += calcStreamlinedItemScore(p);
      if (p.isTransferList || p.freedFromTransferList) usedScopesSummary.transfer += 1;
      else if (p.isStorage) usedScopesSummary.storage += 1;
      else if (p.isUnassigned) usedScopesSummary.unassigned += 1;
      else usedScopesSummary.club += 1;
      if (p.isDuplicate) usedScopesSummary.duplicate += 1;
    }
    const warnings = evaluation.valid ? [] : evaluation.details.filter((d) => !d.passed).map((d) => `\u672A\u6EFF\u8DB3\uFF1A${d.message}`);
    return {
      success: evaluation.valid,
      squad: normalizedSquad,
      evaluation,
      totalEffectiveCost,
      totalCoinValue,
      totalStreamlinedScore,
      usedScopesSummary,
      warnings,
      elapsedMs
    };
  }
  function findTraditionalSlotReplacements(challenge, currentSquad, slotIndex, candidatePool, lockManager, settings, activeSquadIds, options = {}) {
    const planId = options.planId ?? "balanced";
    const excludedIds = options.excludedIds ?? /* @__PURE__ */ new Set();
    const limit = Math.max(1, options.limit ?? 12);
    if (slotIndex < 0 || slotIndex >= 11) return [];
    const brickSet = new Set(challenge.brickIndices);
    if (brickSet.has(slotIndex) || challenge.formation[slotIndex] === "BRICK") return [];
    const { filter, effectiveSettings, costStrategy } = getTraditionalPlanPolicy(planId, settings);
    const currentPlayer = currentSquad[slotIndex] ?? null;
    const currentEval = evaluateConstraints(
      currentSquad,
      challenge.formation,
      challenge.brickIndices,
      challenge.constraints,
      challenge.eligibilityOperation ?? "AND"
    );
    const otherBaseIds = /* @__PURE__ */ new Set();
    const otherItemIds = /* @__PURE__ */ new Set();
    for (let i = 0; i < 11; i++) {
      if (i === slotIndex) continue;
      const p = currentSquad[i];
      if (!p) continue;
      otherItemIds.add(p.id);
      otherBaseIds.add(getDedupKey(p));
    }
    const requiredSlots = challenge.formation.filter(
      (pos, idx) => idx < 11 && !brickSet.has(idx) && pos !== "BRICK"
    ).length;
    let eligible = candidatePool.filter((p) => {
      if (p.isTransferList) return false;
      if (!filter(p)) return false;
      if (currentPlayer && p.id === currentPlayer.id) return false;
      if (otherItemIds.has(p.id)) return false;
      if (otherBaseIds.has(getDedupKey(p))) return false;
      if (getProtectionReason(p, effectiveSettings.protection, lockManager, activeSquadIds)) {
        return false;
      }
      return true;
    });
    eligible = preFilterSquadWideConstraints(
      eligible,
      challenge.constraints,
      requiredSlots,
      challenge.eligibilityOperation ?? "AND"
    );
    const bestByBase = /* @__PURE__ */ new Map();
    for (const cand of eligible) {
      const key = getDedupKey(cand);
      const prev = bestByBase.get(key);
      if (!prev) {
        bestByBase.set(key, cand);
      } else {
        const prevSkipped = excludedIds.has(prev.id) ? 1 : 0;
        const candSkipped = excludedIds.has(cand.id) ? 1 : 0;
        const prevCost = computeEffectiveSolverCost(prev, effectiveSettings, costStrategy);
        const candCost = computeEffectiveSolverCost(cand, effectiveSettings, costStrategy);
        if (candSkipped < prevSkipped || candSkipped === prevSkipped && candCost < prevCost) {
          bestByBase.set(key, cand);
        }
      }
    }
    const slotPos = challenge.formation[slotIndex] ?? "ANY";
    const ranked = [];
    const trialSquad = currentSquad.slice(0, 11);
    while (trialSquad.length < 11) trialSquad.push(null);
    for (const cand of bestByBase.values()) {
      trialSquad[slotIndex] = cand;
      const ev = evaluateConstraints(
        trialSquad,
        challenge.formation,
        challenge.brickIndices,
        challenge.constraints,
        challenge.eligibilityOperation ?? "AND"
      );
      if (currentEval.valid && !ev.valid) continue;
      if (!currentEval.valid && ev.feasibilityScore + 0.01 < currentEval.feasibilityScore) {
        continue;
      }
      ranked.push({
        skipped: excludedIds.has(cand.id),
        candidate: {
          player: cand,
          evaluation: ev,
          squadRating: ev.squadRating,
          totalChem: ev.totalChem,
          effectiveCost: computeEffectiveSolverCost(cand, effectiveSettings, costStrategy),
          coinValue: getRawCoinPrice(cand),
          streamlinedScore: calcStreamlinedItemScore(cand),
          inPosition: isPlayerInPosition(cand, slotPos)
        }
      });
    }
    ranked.sort((a, b) => {
      if (a.skipped !== b.skipped) return a.skipped ? 1 : -1;
      if (a.candidate.evaluation.valid !== b.candidate.evaluation.valid) {
        return a.candidate.evaluation.valid ? -1 : 1;
      }
      if (!a.candidate.evaluation.valid) {
        const feasDiff = b.candidate.evaluation.feasibilityScore - a.candidate.evaluation.feasibilityScore;
        if (Math.abs(feasDiff) > 0.01) return feasDiff;
      }
      if (costStrategy === "min_streamlined_score") {
        const sDiff = a.candidate.streamlinedScore - b.candidate.streamlinedScore;
        if (sDiff !== 0) return sDiff;
      }
      const costDiff = a.candidate.effectiveCost - b.candidate.effectiveCost;
      if (costDiff !== 0) return costDiff;
      if (a.candidate.inPosition !== b.candidate.inPosition) {
        return a.candidate.inPosition ? -1 : 1;
      }
      return a.candidate.player.rating - b.candidate.player.rating;
    });
    return ranked.slice(0, limit).map((r) => r.candidate);
  }

  // src/core/sbcValueAnalyzer.ts
  var TOTW_RARITY_IDS = /* @__PURE__ */ new Set([3]);
  var SBC_COMMUNITY_LS_KEY = "fc27_enhancer_sbc_community_v1";
  var SBC_COMMUNITY_TTL_MS = 15 * 60 * 1e3;
  var SBC_COMMUNITY_STALE_MAX_MS = 24 * 60 * 60 * 1e3;
  var VERDICT_META = {
    must_do: { badgeText: "\u5FC5\u505A", verdictLabel: "\u9AD8\u6027\u50F9\u6BD4\u5FC5\u505A" },
    worth_it: { badgeText: "\u503C\u5F97", verdictLabel: "\u56DE\u5831\u5514\u932F\u503C\u5F97\u505A" },
    gamble: { badgeText: "\u8CED\u5305", verdictLabel: "\u9AD8\u6CE2\u52D5\u62BD\u734E\uFF08\u5B9C\u7528\u5009\u5EAB\u5361\uFF09" },
    situational: { badgeText: "\u7747\u9700\u8981", verdictLabel: "\u6027\u50F9\u6BD4\u4E00\u822C\u8996\u4E4E\u9663\u5BB9" },
    skip: { badgeText: "\u504F\u8CB4", verdictLabel: "\u6EA2\u50F9\u504F\u8CB4\u5514\u5EFA\u8B70\u786C\u505A" }
  };
  function getSBCExternalLinks(name) {
    const clean = String(name || "").replace(/\[.*?\]/g, " ").replace(/\s+/g, " ").trim();
    const q = encodeURIComponent(clean || "SBC");
    return {
      futGgUrl: `https://www.fut.gg/sbc/?search=${q}`,
      futbinUrl: `https://www.futbin.com/squad-building-challenges?search=${q}`
    };
  }
  function normalizeSbcMatchKey(text) {
    return String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff+]+/g, " ").replace(/\s+/g, " ").trim();
  }
  function extractRewardDefIds(awards) {
    if (!Array.isArray(awards)) return [];
    const ids = [];
    for (const aw of awards) {
      const defId = aw.rewardPlayer?.definitionId;
      if (typeof defId === "number" && Number.isFinite(defId) && defId > 0) {
        ids.push(defId);
      }
    }
    return ids;
  }
  function parseEasySBCSbcSetsResponse(payload) {
    if (!payload) return [];
    let rows = [];
    if (Array.isArray(payload)) {
      rows = payload;
    } else if (typeof payload === "object") {
      const root = payload;
      const nested = root.data && typeof root.data === "object" ? root.data : null;
      const candidate = root.sets ?? root.sbcSets ?? root.items ?? root.results ?? (Array.isArray(root.data) ? root.data : null) ?? nested?.sets ?? nested?.sbcSets ?? nested?.items ?? nested?.results;
      if (Array.isArray(candidate)) {
        rows = candidate;
      }
    }
    const now = Date.now();
    const parsed = [];
    for (const item of rows) {
      if (!item || typeof item !== "object") continue;
      const row = item;
      const rawId = row.id ?? row.setId;
      const setId = rawId !== void 0 && rawId !== null ? String(rawId).trim() : "";
      if (!setId) continue;
      const name = String(row.name ?? row.title ?? "").trim() || `SBC #${setId}`;
      const slug = typeof row.slug === "string" && row.slug.trim() ? row.slug.trim() : void 0;
      const rawImg = row.imageId ?? row.setImageId;
      const imageId = typeof rawImg === "string" && rawImg.trim() ? rawImg.trim() : void 0;
      const rewardDefIds = [];
      const seenDef = /* @__PURE__ */ new Set();
      let rewardMetaScore;
      const rawRewards = Array.isArray(row.rewards) ? row.rewards : [];
      for (const rw of rawRewards) {
        if (!rw || typeof rw !== "object") continue;
        const rObj = rw;
        const rid = Number(rObj.resourceId ?? rObj.definitionId ?? rObj.itemId ?? 0);
        if (Number.isFinite(rid) && rid > 0 && !seenDef.has(rid)) {
          seenDef.add(rid);
          rewardDefIds.push(rid);
        }
        const metaObj = rObj.metaRating && typeof rObj.metaRating === "object" ? rObj.metaRating : null;
        const mVal = Number(
          metaObj?.metarating ?? metaObj?.metaRating ?? (typeof rObj.metaRating === "number" ? rObj.metaRating : 0)
        );
        if (Number.isFinite(mVal) && mVal > 0 && (rewardMetaScore === void 0 || mVal > rewardMetaScore)) {
          rewardMetaScore = Math.round(mVal * 10) / 10;
        }
      }
      const upVotes = Math.max(0, Math.round(Number(row.upVotes ?? row.upvotes ?? 0) || 0));
      const downVotes = Math.max(0, Math.round(Number(row.downVotes ?? row.downvotes ?? 0) || 0));
      const totalVotes = upVotes + downVotes;
      const upvotePct = totalVotes > 0 ? Math.round(upVotes / totalVotes * 100) : 0;
      const rawPs = Number(row.psPrice ?? row.consolePrice ?? 0);
      const rawPc = Number(row.pcPrice ?? 0);
      const psPrice = Number.isFinite(rawPs) && rawPs > 0 ? Math.round(rawPs) : null;
      const pcPrice = Number.isFinite(rawPc) && rawPc > 0 ? Math.round(rawPc) : null;
      const easySbcUrl = slug ? `https://www.easysbc.io/sbc/${encodeURIComponent(slug)}/${encodeURIComponent(setId)}` : "https://www.easysbc.io/sbc";
      parsed.push({
        setId,
        name,
        slug,
        imageId,
        rewardDefIds,
        upVotes,
        downVotes,
        totalVotes,
        upvotePct,
        psPrice,
        pcPrice,
        rewardMetaScore,
        easySbcUrl,
        source: "easysbc",
        updatedAt: now
      });
    }
    return parsed;
  }
  var SBCCommunityService = class {
    constructor(options = {}) {
      __publicField(this, "ratings", []);
      __publicField(this, "bySetId", /* @__PURE__ */ new Map());
      __publicField(this, "byImageId", /* @__PURE__ */ new Map());
      __publicField(this, "byRewardDefId", /* @__PURE__ */ new Map());
      __publicField(this, "byNameKey", /* @__PURE__ */ new Map());
      __publicField(this, "updatedAt", 0);
      __publicField(this, "lastError");
      __publicField(this, "initialized", false);
      __publicField(this, "inFlightSync", null);
      __publicField(this, "updateListeners", /* @__PURE__ */ new Set());
      __publicField(this, "fetcher");
      this.fetcher = options.fetcher ?? httpGetJson;
    }
    onUpdate(cb) {
      this.updateListeners.add(cb);
      return () => this.updateListeners.delete(cb);
    }
    emitUpdate() {
      for (const cb of Array.from(this.updateListeners)) {
        try {
          cb();
        } catch {
        }
      }
    }
    init() {
      if (this.initialized) return;
      this.initialized = true;
      const raw = safeLocalStorageGet(SBC_COMMUNITY_LS_KEY);
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed.updatedAt === "number" && Array.isArray(parsed.ratings) && Date.now() - parsed.updatedAt <= SBC_COMMUNITY_STALE_MAX_MS) {
          this.rebuildIndexes(parsed.ratings, parsed.updatedAt);
        }
      } catch {
      }
    }
    rebuildIndexes(list, updatedAt) {
      this.ratings = list.slice();
      this.bySetId.clear();
      this.byImageId.clear();
      this.byRewardDefId.clear();
      this.byNameKey.clear();
      this.updatedAt = updatedAt;
      for (const r of this.ratings) {
        if (r.setId) this.bySetId.set(String(r.setId).trim(), r);
        if (r.imageId) this.byImageId.set(r.imageId.trim(), r);
        for (const defId of r.rewardDefIds || []) {
          if (defId > 0 && !this.byRewardDefId.has(defId)) {
            this.byRewardDefId.set(defId, r);
          }
        }
        const nameKey = normalizeSbcMatchKey(r.name);
        if (nameKey && !this.byNameKey.has(nameKey)) {
          this.byNameKey.set(nameKey, r);
        }
        if (r.slug) {
          const slugKey = normalizeSbcMatchKey(r.slug.replace(/-/g, " "));
          if (slugKey && !this.byNameKey.has(slugKey)) {
            this.byNameKey.set(slugKey, r);
          }
        }
      }
    }
    /**
     * Directly populates community ratings (used by unit tests, Sandbox preview, and sync).
     */
    setRatings(ratings, updatedAt = Date.now(), persist = false) {
      this.rebuildIndexes(ratings, updatedAt);
      this.lastError = void 0;
      if (persist) {
        const payload = {
          updatedAt,
          ratings: this.ratings
        };
        safeLocalStorageSet(SBC_COMMUNITY_LS_KEY, JSON.stringify(payload));
      }
      this.emitUpdate();
    }
    /**
     * Fetches all active FC 27 SBC community ratings from EasySBC in ONE unauthenticated GET
     * request (15-min localStorage + memory cache).
     */
    async syncFromEasySBC(forceRefresh = false) {
      this.init();
      if (!forceRefresh && this.ratings.length > 0 && Date.now() - this.updatedAt < SBC_COMMUNITY_TTL_MS) {
        return {
          loaded: this.ratings.length,
          fromCache: true,
          updatedAt: this.updatedAt
        };
      }
      if (this.inFlightSync && !forceRefresh) {
        return this.inFlightSync;
      }
      const run = (async () => {
        const urls = [
          `${EASYSBC_API_PRIMARY}/sbc-sets?page=1&limit=100`,
          `${EASYSBC_API_FALLBACK}/sbc-sets?page=1&limit=100`
        ];
        try {
          for (const url of urls) {
            const payload = await this.fetcher(url, 8e3, EASYSBC_HEADERS);
            const parsed = parseEasySBCSbcSetsResponse(payload);
            if (parsed.length > 0) {
              const now = Date.now();
              this.setRatings(parsed, now, true);
              return {
                loaded: parsed.length,
                fromCache: false,
                updatedAt: now
              };
            }
          }
          this.lastError = "\u672A\u80FD\u8B80\u53D6 EasySBC SBC \u793E\u7FA4\u8A55\u5206\uFF08\u8ACB\u78BA\u8A8D\u64F4\u5145\u5957\u4EF6\u5DF2\u5141\u8A31\u9023\u7DDA api-fc27.easysbc.io\uFF09";
          this.emitUpdate();
          return {
            loaded: this.ratings.length,
            fromCache: false,
            updatedAt: this.updatedAt,
            error: this.lastError
          };
        } catch (err) {
          this.lastError = String(err);
          this.emitUpdate();
          return {
            loaded: this.ratings.length,
            fromCache: false,
            updatedAt: this.updatedAt,
            error: this.lastError
          };
        }
      })();
      this.inFlightSync = run;
      try {
        return await run;
      } finally {
        if (this.inFlightSync === run) {
          this.inFlightSync = null;
        }
      }
    }
    /**
     * 4-tier language-independent lookup (works identically in zh-HK / zh-TW / EN Web App):
     * 1. Exact EA SBC Set ID
     * 2. Exact EA SBC Image ID
     * 3. Exact reward player definitionId / resourceId
     * 4. Normalized English/localized name or slug fallback
     */
    lookup(query) {
      if (this.ratings.length === 0) return null;
      if (query.setId) {
        const hit = this.bySetId.get(String(query.setId).trim());
        if (hit) return hit;
      }
      if (query.imageId) {
        const hit = this.byImageId.get(query.imageId.trim());
        if (hit) return hit;
      }
      if (Array.isArray(query.rewardDefIds)) {
        for (const defId of query.rewardDefIds) {
          if (defId > 0) {
            const hit = this.byRewardDefId.get(defId);
            if (hit) return hit;
          }
        }
      }
      const candidates = [query.setName, query.name].filter(
        (s) => typeof s === "string" && s.trim().length > 0
      );
      for (const text of candidates) {
        const key = normalizeSbcMatchKey(text);
        if (!key) continue;
        const exact = this.byNameKey.get(key);
        if (exact) return exact;
      }
      for (const text of candidates) {
        const key = normalizeSbcMatchKey(text);
        if (key.length < 6) continue;
        let best = null;
        let bestLen = 0;
        for (const r of this.ratings) {
          const rk = normalizeSbcMatchKey(r.name);
          if (rk.length < 6) continue;
          if (key.includes(rk) || rk.includes(key)) {
            const overlap = Math.min(key.length, rk.length);
            if (overlap > bestLen) {
              bestLen = overlap;
              best = r;
            }
          }
        }
        if (best) return best;
      }
      return null;
    }
    getStats() {
      return {
        count: this.ratings.length,
        updatedAt: this.updatedAt,
        syncing: Boolean(this.inFlightSync),
        lastError: this.lastError
      };
    }
  };
  function challengeRequiresTotw(constraints) {
    for (const req of constraints) {
      if (req.requirementKey === "PLAYER_RARITY" && req.eligibilityValues.some((v) => TOTW_RARITY_IDS.has(Number(v)))) {
        return true;
      }
      if (req.terms) {
        for (const t of req.terms) {
          if (t.requirementKey === "PLAYER_RARITY" && t.eligibilityValues.some((v) => TOTW_RARITY_IDS.has(Number(v)))) {
            return true;
          }
        }
      }
      if (req.label && /\b(totw|team of the week|in-?form)\b|週黑|每週最佳/i.test(req.label)) {
        return true;
      }
    }
    return false;
  }
  function expectedSingleGuaranteedCardValue(minRating, pickChoices = 1) {
    const r = Math.max(75, Math.min(94, Math.round(minRating)));
    const f0 = estimateFodderFloorPrice(r, "gold", false);
    const f1 = estimateFodderFloorPrice(Math.min(95, r + 1), "gold", false);
    const f2 = estimateFodderFloorPrice(Math.min(95, r + 2), "gold", false);
    const f3 = estimateFodderFloorPrice(Math.min(95, r + 3), "gold", false);
    const baseSingle = f0 * 0.6 + f1 * 0.25 + f2 * 0.11 + f3 * 0.04;
    if (pickChoices <= 1) return Math.round(baseSingle);
    const pickMultiplier = pickChoices >= 4 ? 1.48 : pickChoices === 3 ? 1.35 : 1.18;
    return Math.round(baseSingle * pickMultiplier);
  }
  function estimatePlayerRewardBenchmark(player) {
    const { tier, score } = computeMetaBadge(player);
    if (player.marketPrice && player.marketPrice > 0) {
      return { value: player.marketPrice, metaTier: tier, metaScore: score };
    }
    const floor = estimateFodderFloorPrice(player.rating, player.quality, player.isSpecial);
    const tierMult = {
      S: 10.5,
      A: 5.5,
      B: 2.6,
      C: 1.4,
      D: 1.05,
      E: 1
    };
    let mult = tierMult[tier];
    if (player.isIcon) mult *= 1.55;
    else if (player.isHero) mult *= 1.25;
    if ((player.stats.playStylesPlusCount ?? 0) >= 2) mult *= 1.2;
    if ((player.stats.skillMoves ?? 3) >= 5 || (player.stats.weakFoot ?? 3) >= 5) {
      mult *= 1.15;
    }
    return {
      value: Math.round(Math.max(floor, floor * mult)),
      metaTier: tier,
      metaScore: score
    };
  }
  function isLotteryText(text) {
    return /\b(icon|hero|campaign|encore|party\s*bag|year\s*in\s*review|promo|thunderstruck|winter\s*wildcards|toty|tots)\b.*(pack|pick|upgrade|player\s*pick)|傳奇包|英雄包|活動混合|抽獎|盲盒/i.test(
      text
    );
  }
  function estimateRewardFromText(text, isTradeable = false) {
    const raw = String(text || "").trim();
    const tradeFactor = isTradeable ? 1 : 0.78;
    const lottery = isLotteryText(raw);
    const pickOvrMatch = raw.match(/(?:1\s*(?:of|\/)\s*(\d+)\s*)?(\d{2})\+\s*(?:rare\s*)?(?:gold\s*)?(?:player\s*pick|pp|球員挑選|三選一|四選一)/i) ?? raw.match(/(?:player\s*pick|球員挑選)[^0-9]*(\d{2})\+/i);
    if (pickOvrMatch) {
      const choicesRaw = pickOvrMatch[1] && Number(pickOvrMatch[1]) <= 6 ? Number(pickOvrMatch[1]) : 0;
      const ovr = Number(pickOvrMatch[2] ?? pickOvrMatch[1]);
      const choices = choicesRaw > 1 ? choicesRaw : /1\s*(?:of|\/)\s*4|四選一/i.test(raw) ? 4 : /1\s*(?:of|\/)\s*5|五選一/i.test(raw) ? 5 : /1\s*(?:of|\/)\s*2|二選一/i.test(raw) ? 2 : 3;
      if (Number.isFinite(ovr) && ovr >= 75 && ovr <= 95) {
        const ev = Math.round(expectedSingleGuaranteedCardValue(ovr, choices) * tradeFactor);
        return {
          kind: "pick",
          label: `${ovr}+ \u7403\u54E1 ${choices} \u9078 1${isTradeable ? " (\u53EF\u4EA4\u6613)" : ""}`,
          value: ev,
          isLottery: lottery,
          minRating: ovr,
          playerCount: 1,
          pickChoices: choices
        };
      }
    }
    const multiOvrMatch = raw.match(/(\d{2})\+\s*(?:rare\s*)?(?:gold\s*)?(?:players?\s*)?[x×]\s*(\d{1,2})/i) ?? raw.match(/(\d{1,2})\s*[x×]\s*(\d{2})\+/i);
    if (multiOvrMatch) {
      const first = Number(multiOvrMatch[1]);
      const second = Number(multiOvrMatch[2]);
      const ovr = first >= 75 ? first : second;
      const count = first >= 75 ? second : first;
      if (ovr >= 75 && ovr <= 95 && count >= 1 && count <= 50) {
        const ev = Math.round(expectedSingleGuaranteedCardValue(ovr, 1) * count * tradeFactor);
        return {
          kind: "pack",
          label: `${ovr}+ \xD7${count} \u7403\u54E1\u5305${isTradeable ? " (\u53EF\u4EA4\u6613)" : ""}`,
          value: ev,
          isLottery: lottery,
          minRating: ovr,
          playerCount: count
        };
      }
    }
    const doubleTripleMatch = raw.match(/(\d{2})\+\s*(double|triple)\s*(?:upgrade|pack|players?)?/i);
    if (doubleTripleMatch) {
      const ovr = Number(doubleTripleMatch[1]);
      const count = doubleTripleMatch[2].toLowerCase() === "triple" ? 3 : 2;
      if (ovr >= 75 && ovr <= 95) {
        const ev = Math.round(expectedSingleGuaranteedCardValue(ovr, 1) * count * tradeFactor);
        return {
          kind: "pack",
          label: `${ovr}+ \xD7${count} \u7403\u54E1\u5305${isTradeable ? " (\u53EF\u4EA4\u6613)" : ""}`,
          value: ev,
          isLottery: lottery,
          minRating: ovr,
          playerCount: count
        };
      }
    }
    if (/\b(totw|team\s+of\s+the\s+week)\b.*(upgrade|pack|pick)|週黑升級|每週最佳升級/i.test(raw)) {
      const ovrMatch = raw.match(/(\d{2})\+/);
      const minR = ovrMatch ? Number(ovrMatch[1]) : 83;
      const ev = Math.round(Math.max(12e3, expectedSingleGuaranteedCardValue(minR, 1) * 1.6) * tradeFactor);
      return {
        kind: "pack",
        label: `${minR}+ TOTW \u9031\u9ED1\u5347\u7D1A`,
        value: ev,
        isLottery: false,
        minRating: minR,
        playerCount: 1
      };
    }
    if (/daily\s*gold\s*upgrade|每日金卡升級/i.test(raw)) {
      return {
        kind: "pack",
        label: "\u6BCF\u65E5\u91D1\u5361\u5347\u7D1A\uFF0811 \u91D1\u5361\u80A5\u6599\uFF09",
        value: Math.round(4800 * tradeFactor),
        isLottery: false,
        playerCount: 11
      };
    }
    if (/daily\s*(bronze|silver)\s*upgrade|每日(銅|銀)卡升級/i.test(raw)) {
      return {
        kind: "pack",
        label: "\u6BCF\u65E5\u4F4E\u6210\u672C\u5347\u7D1A\u5305\uFF08\u8D85\u9AD8\u56DE\u5831\uFF09",
        value: Math.round(3200 * tradeFactor),
        isLottery: false,
        playerCount: 12
      };
    }
    if (/crafting\s*upgrade|製作升級/i.test(raw)) {
      const ovrMatch = raw.match(/(\d{2})\+/);
      const minR = ovrMatch ? Number(ovrMatch[1]) : 77;
      return {
        kind: "pack",
        label: `${minR}+ \u88FD\u4F5C\u5347\u7D1A\uFF08\u517C\u5237\u91CC\u7A0B\u7891\u4EFB\u52D9\u5305\uFF09`,
        value: Math.round(expectedSingleGuaranteedCardValue(minR, 1) * 3 * tradeFactor + 2500),
        isLottery: false,
        minRating: minR,
        playerCount: 3
      };
    }
    if (lottery) {
      const isIcon = /\bicon\b|傳奇/i.test(raw);
      const isHero = /\bhero\b|英雄/i.test(raw);
      const ovrMatch = raw.match(/(\d{2})\+/);
      const minR = ovrMatch ? Number(ovrMatch[1]) : isIcon ? 87 : isHero ? 86 : 85;
      const medianEv = Math.round(
        (isIcon ? 95e3 : isHero ? 48e3 : 28e3) * tradeFactor
      );
      return {
        kind: /pick|選/i.test(raw) ? "pick" : "pack",
        label: isIcon ? "Icon \u50B3\u5947\u62BD\u734E\u5305" : isHero ? "Hero \u82F1\u96C4\u62BD\u734E\u5305" : "\u6D3B\u52D5\u5361\u62BD\u734E\u5305",
        value: medianEv,
        isLottery: true,
        minRating: minR,
        playerCount: 1
      };
    }
    const singleOvrMatch = raw.match(/(\d{2})\+\s*(?:rare\s*)?(?:gold\s*)?(?:upgrade|player|pack|升級|球員)/i);
    if (singleOvrMatch) {
      const ovr = Number(singleOvrMatch[1]);
      if (ovr >= 75 && ovr <= 95) {
        return {
          kind: "pack",
          label: `${ovr}+ \u7403\u54E1\u5347\u7D1A\u5305`,
          value: Math.round(expectedSingleGuaranteedCardValue(ovr, 1) * tradeFactor),
          isLottery: false,
          minRating: ovr,
          playerCount: 1
        };
      }
    }
    const namedPackTable = [
      [/ultimate\s*pack|終極包/i, "Ultimate Pack (30 Rare)", 26e3],
      [/jumbo\s*rare\s*players?\s*pack|巨型稀有球員包/i, "Jumbo Rare Players Pack (24 Rare)", 21e3],
      [/rare\s*players?\s*pack|稀有球員包/i, "Rare Players Pack (12 Rare)", 14500],
      [/rare\s*mega\s*pack|稀有超級包/i, "Rare Mega Pack", 13500],
      [/prime\s*gold\s*players?\s*pack|精選金球員包/i, "Prime Gold Players Pack", 11e3],
      [/mega\s*pack|超級包/i, "Mega Pack", 9500],
      [/prime\s*electrum|精選混金/i, "Prime Electrum Players Pack", 8500],
      [/rare\s*electrum|稀有混金/i, "Rare Electrum Players Pack", 9500],
      [/small\s*rare\s*gold|小型稀有金/i, "Small Rare Gold Players Pack", 7500],
      [/small\s*prime\s*gold|小型精選金/i, "Small Prime Gold Players Pack", 6e3],
      [/rare\s*gold\s*pack|稀有金包/i, "Rare Gold Pack", 6500],
      [/premium\s*gold\s*players?|高級金球員/i, "Premium Gold Players Pack", 6500],
      [/electrum\s*players?|混金球員/i, "Electrum Players Pack", 4500],
      [/two\s*rare\s*gold|雙稀有金/i, "Two Rare Gold Players Pack", 2400],
      [/gold\s*players?\s*pack|金球員包/i, "Gold Players Pack", 4800],
      [/gold\s*pack|金包/i, "Gold Pack", 2200],
      [/silver\s*players?\s*pack|銀球員包/i, "Silver Players Pack", 3e3],
      [/bronze\s*players?\s*pack|銅球員包/i, "Bronze Players Pack", 2e3]
    ];
    for (const [re, label, baseEv] of namedPackTable) {
      if (re.test(raw)) {
        return {
          kind: "pack",
          label: `${label}${isTradeable ? " (\u53EF\u4EA4\u6613)" : ""}`,
          value: Math.round(baseEv * tradeFactor),
          isLottery: false
        };
      }
    }
    return {
      kind: "unknown",
      label: raw || "\u672A\u77E5\u734E\u52F5",
      value: null,
      isLottery: false
    };
  }
  function estimateChallengeMarketCost(challenge) {
    if (challenge.kind === "streamlined") {
      const remaining = Math.max(1, challenge.targetScore - challenge.currentScore);
      return Math.round(remaining * 1.45);
    }
    const trad = challenge;
    const activeSlots = Math.max(1, 11 - trad.brickIndices.length);
    let targetOvr = 0;
    let requiredQuality = null;
    let requiredRareCount = 0;
    let requiredTotwCount = 0;
    for (const c of trad.constraints) {
      const key = c.requirementKey;
      if (key === "TEAM_RATING" && c.eligibilityValues[0]) {
        targetOvr = Math.max(targetOvr, Number(c.eligibilityValues[0]));
      } else if (key === "PLAYER_MIN_OVR" && c.eligibilityValues[0]) {
        targetOvr = Math.max(targetOvr, Number(c.eligibilityValues[0]));
      } else if (key === "PLAYER_QUALITY" && c.eligibilityValues[0]) {
        const qv = Number(c.eligibilityValues[0]);
        if (qv >= 3) requiredQuality = "gold";
        else if (qv === 2 && !requiredQuality) requiredQuality = "silver";
        else if (qv === 1 && !requiredQuality) requiredQuality = "bronze";
      } else if (key === "PLAYER_RARITY") {
        if (c.eligibilityValues.some((v) => TOTW_RARITY_IDS.has(Number(v)))) {
          requiredTotwCount = Math.max(requiredTotwCount, c.count > 0 ? c.count : 1);
        } else if (c.eligibilityValues.includes(1)) {
          requiredRareCount = Math.max(requiredRareCount, c.count > 0 ? c.count : activeSlots);
        }
      }
    }
    let baseCost;
    if (targetOvr >= 75) {
      const singleFloor = estimateFodderFloorPrice(targetOvr, "gold", false);
      baseCost = Math.round(singleFloor * activeSlots * 0.88);
    } else if (requiredQuality === "gold") {
      baseCost = activeSlots * 450 + requiredRareCount * 220;
    } else if (requiredQuality === "silver") {
      baseCost = activeSlots * 260;
    } else if (requiredQuality === "bronze") {
      baseCost = activeSlots * 200;
    } else {
      baseCost = activeSlots * 380;
    }
    if (requiredTotwCount > 0) {
      baseCost += requiredTotwCount * 11500;
    }
    return Math.max(500, baseCost);
  }
  function summarizeAwards(awards, fallbackText) {
    if (awards && awards.length > 0) {
      let sum = 0;
      let hasValue = false;
      let isLottery = false;
      let isTradeableReward = false;
      let hasGroupReward = false;
      let metaTier;
      let minRating;
      const labels = [];
      for (const aw of awards) {
        if (aw.isTradeable) isTradeableReward = true;
        if (aw.isGroupReward) hasGroupReward = true;
        if (aw.kind === "player" && aw.rewardPlayer) {
          const bench = estimatePlayerRewardBenchmark(aw.rewardPlayer);
          sum += aw.estimatedValue ?? bench.value;
          hasValue = true;
          metaTier = bench.metaTier;
          minRating = Math.max(minRating ?? 0, aw.rewardPlayer.rating);
          labels.push(
            `${aw.rewardPlayer.name} (${aw.rewardPlayer.rating} \xB7 Meta ${bench.metaTier})`
          );
          continue;
        }
        if (aw.kind === "coins" && aw.estimatedValue && aw.estimatedValue > 0) {
          sum += aw.estimatedValue;
          hasValue = true;
          labels.push(`${formatCompactPrice(aw.estimatedValue)} \u91D1\u5E63`);
          continue;
        }
        let parsed2 = estimateRewardFromText(aw.label || fallbackText, aw.isTradeable);
        if (parsed2.value === null && !parsed2.isLottery && fallbackText && aw.label && aw.label !== fallbackText) {
          const fbParsed = estimateRewardFromText(fallbackText, aw.isTradeable);
          if (fbParsed.value !== null || fbParsed.isLottery) {
            parsed2 = fbParsed;
          }
        }
        if (parsed2.isLottery) isLottery = true;
        const r = aw.minRating ?? parsed2.minRating;
        if (r && r > 0) minRating = Math.max(minRating ?? 0, r);
        const val = aw.estimatedValue ?? parsed2.value;
        if (val !== null && val > 0) {
          sum += val;
          hasValue = true;
        }
        labels.push(aw.label || parsed2.label);
      }
      return {
        totalValue: hasValue ? Math.round(sum) : null,
        summary: labels.filter(Boolean).slice(0, 2).join(" + ") || fallbackText,
        metaTier,
        minRating,
        hasGroupReward,
        isLottery,
        isTradeableReward
      };
    }
    const parsed = estimateRewardFromText(fallbackText, false);
    return {
      totalValue: parsed.value,
      summary: parsed.label,
      minRating: parsed.minRating,
      hasGroupReward: false,
      isLottery: parsed.isLottery,
      isTradeableReward: false
    };
  }
  function formatExpiryFlag(endTime) {
    if (!endTime || !Number.isFinite(endTime) || endTime <= 0) return null;
    const secLeft = endTime - Math.floor(Date.now() / 1e3);
    if (secLeft <= 0 || secLeft > 365 * 86400) return null;
    if (secLeft < 86400) {
      const hrs = Math.max(1, Math.round(secLeft / 3600));
      return `\u23F3 \u5269 ${hrs} \u5C0F\u6642`;
    }
    const days = Math.round(secLeft / 86400);
    if (days <= 3) return `\u23F3 \u5269 ${days} \u65E5`;
    return null;
  }
  function getCommunityMarketPrice(rating, platform = "console") {
    if (!rating) return null;
    const preferred = platform === "pc" ? rating.pcPrice : rating.psPrice;
    const fallback = platform === "pc" ? rating.psPrice : rating.pcPrice;
    if (preferred && preferred > 0) return preferred;
    if (fallback && fallback > 0) return fallback;
    return null;
  }
  function evaluateSBCChallengeValue(challenge, solved, options) {
    const combinedName = [challenge.setName, challenge.name, challenge.description].filter(Boolean).join(" ");
    const links = getSBCExternalLinks(challenge.setName || challenge.name);
    const communityRating = options?.communityRating ?? null;
    const platform = options?.platform ?? "console";
    const communityPrice = getCommunityMarketPrice(communityRating, platform);
    const requiresTotw = challenge.kind === "traditional" ? challengeRequiresTotw(challenge.constraints) : false;
    const baselineMarketCost = estimateChallengeMarketCost(challenge);
    const multiSegmentCount = Math.max(1, challenge.challengesCount ?? 1);
    let estimatedMarketCost = communityPrice && multiSegmentCount <= 1 ? communityPrice : baselineMarketCost;
    let personalCashCost = null;
    let untradeableCoveragePct = null;
    let storageOrDupUsed = 0;
    if (challenge.kind === "traditional" && solved?.traditional) {
      const squadPlayers = solved.traditional.squad.filter(
        (p) => p !== null
      );
      if (squadPlayers.length > 0) {
        estimatedMarketCost = solved.traditional.totalCoinValue;
        personalCashCost = squadPlayers.reduce(
          (s, p) => s + (p.isTradeable ? getRawCoinPrice(p) : 0),
          0
        );
        const utCount = squadPlayers.filter((p) => !p.isTradeable).length;
        untradeableCoveragePct = Math.round(utCount / squadPlayers.length * 100);
        storageOrDupUsed = squadPlayers.filter((p) => p.isStorage || p.isDuplicate).length;
      }
    } else if (challenge.kind === "streamlined" && solved?.streamlined) {
      const items = solved.streamlined.selectedItems;
      if (items.length > 0) {
        estimatedMarketCost = solved.streamlined.totalCoinValue;
        personalCashCost = items.reduce(
          (s, p) => s + (p.isTradeable ? getRawCoinPrice(p) : 0),
          0
        );
        const utCount = items.filter((p) => !p.isTradeable).length;
        untradeableCoveragePct = Math.round(utCount / items.length * 100);
        storageOrDupUsed = items.filter((p) => p.isStorage || p.isDuplicate).length;
      }
    }
    const rewardInfo = summarizeAwards(challenge.awards, combinedName);
    const effectiveComparisonCost = multiSegmentCount > 1 && (rewardInfo.metaTier || rewardInfo.hasGroupReward) ? communityPrice ?? estimatedMarketCost * multiSegmentCount : estimatedMarketCost;
    const roiRatio = rewardInfo.totalValue !== null && effectiveComparisonCost > 0 ? Number((rewardInfo.totalValue / effectiveComparisonCost).toFixed(2)) : null;
    const flags = [];
    const reasons = [];
    if (communityRating && communityRating.totalVotes > 0) {
      flags.push(
        `${communityRating.upvotePct >= 50 ? "\u{1F44D}" : "\u{1F44E}"} \u793E\u7FA4 ${communityRating.upvotePct}% (${communityRating.totalVotes}\u7968)`
      );
    }
    if (personalCashCost === 0 && untradeableCoveragePct === 100) {
      flags.push("\u{1F4B0} 0\u91D1\u5E63\u53EF\u505A");
    }
    if (storageOrDupUsed >= 2) {
      flags.push(`\u{1F4E6} \u6D88\u5316\u5009\u5EAB/\u91CD\u8907 ${storageOrDupUsed} \u5F35`);
    }
    if (requiresTotw) {
      flags.push("\u26A0\uFE0F \u9700 TOTW");
    }
    if (challenge.repeatable) {
      flags.push("\u267B\uFE0F \u53EF\u91CD\u8907");
    }
    if (rewardInfo.isTradeableReward) {
      flags.push("\u{1FA99} \u734E\u52F5\u53EF\u4EA4\u6613");
    }
    if (rewardInfo.metaTier) {
      flags.push(`\u2B50 Meta ${rewardInfo.metaTier}`);
    }
    const expiry = formatExpiryFlag(challenge.endTime);
    if (expiry) flags.push(expiry);
    let score = 55;
    let verdict = "situational";
    if (rewardInfo.isLottery) {
      verdict = "gamble";
      score = roiRatio !== null ? Math.min(74, Math.max(35, Math.round(45 + roiRatio * 20))) : 52;
      reasons.push("\u5C6C\u65BC\u62BD\u734E\uFF0F\u76F2\u76D2\u985E SBC\uFF0C\u4E0A\u9650\u9AD8\u4F46\u6CE2\u52D5\u5927\uFF0C\u5514\u5EFA\u8B70\u6D17\u73FE\u91D1\u8CB7\u5361\u505A");
      if (personalCashCost === 0 && storageOrDupUsed >= 3) {
        score = Math.min(78, score + 10);
        reasons.push(`\u4F60\u7528\u4E0D\u53EF\u4EA4\u6613\uFF0B${storageOrDupUsed} \u5F35\u5009\u5EAB/\u91CD\u8907\u5361\u5373\u53EF 0 \u91D1\u5E63\u640F\u4E00\u640F`);
      }
    } else if (roiRatio !== null) {
      if (roiRatio >= 1.25) {
        verdict = "must_do";
        score = Math.min(96, Math.round(78 + Math.min(18, (roiRatio - 1.25) * 20)));
        reasons.push(
          `\u4FDD\u5B88\u56DE\u5831\u4F30\u503C\u7D04 ${formatCompactPrice(rewardInfo.totalValue)}\uFF0C\u56DE\u5831\u7387 ~${roiRatio.toFixed(2)}\xD7\uFF08\u9AD8\u65BC\u6295\u5165\u6210\u672C\uFF09`
        );
      } else if (roiRatio >= 0.88) {
        verdict = "worth_it";
        score = Math.round(68 + (roiRatio - 0.88) * 30);
        reasons.push(
          `\u4FDD\u5B88\u56DE\u5831\u7D04 ${formatCompactPrice(rewardInfo.totalValue)} vs \u6210\u672C ${formatCompactPrice(effectiveComparisonCost)}\uFF08\u7D04 ${roiRatio.toFixed(2)}\xD7\uFF09\uFF0C\u6574\u9AD4\u62B5\u505A`
        );
      } else if (roiRatio >= 0.58) {
        verdict = "situational";
        score = Math.round(48 + (roiRatio - 0.58) * 60);
        reasons.push(
          `\u4EE5\u5E02\u50F9\u8A08\u56DE\u5831\u7D04 ${roiRatio.toFixed(2)}\xD7\uFF0C\u7D14\u8CB7\u5361\u505A\u504F\u8CB4\uFF0C\u8F03\u9069\u5408\u6E05\u591A\u9918\u4E0D\u53EF\u4EA4\u6613\u5361`
        );
      } else {
        verdict = "skip";
        score = Math.max(18, Math.round(25 + roiRatio * 35));
        reasons.push(
          `\u4FDD\u5B88\u56DE\u5831\u7D04 ${formatCompactPrice(rewardInfo.totalValue)} \u660E\u986F\u4F4E\u65BC\u6210\u672C ${formatCompactPrice(effectiveComparisonCost)}\uFF08\u50C5 ~${roiRatio.toFixed(2)}\xD7\uFF09`
        );
      }
    } else {
      if (estimatedMarketCost <= 5500) {
        verdict = "worth_it";
        score = 70;
        reasons.push(`\u9580\u6ABB\u6975\u4F4E\uFF08\u7D04 ${formatCompactPrice(estimatedMarketCost)}\uFF09\uFF0C\u7528\u4F4E\u5206\u80A5\u6599\u8F15\u9B06\u5B8C\u6210`);
      } else if (requiresTotw && estimatedMarketCost >= 18e3) {
        verdict = "situational";
        score = 48;
        reasons.push("\u9700\u8981\u4EA4 TOTW \u9031\u9ED1\u5361\uFF0C\u5EFA\u8B70\u5148\u55BA EasySBC / FUT.GG \u6838\u5C0D\u793E\u7FA4\u8A55\u50F9");
      } else {
        verdict = "situational";
        score = 55;
        reasons.push(
          communityRating && communityRating.totalVotes > 0 ? "EA \u734E\u52F5\u672A\u80FD\u76F4\u63A5\u6298\u7B97\u91D1\u5E63\uFF0C\u5DF2\u6574\u5408 EasySBC \u5BE6\u6642\u793E\u7FA4\u6295\u7968\u4F5C\u53C3\u8003" : "\u672A\u80FD\u7531 EA \u734E\u52F5\u6587\u5B57\u76F4\u63A5\u4F30\u7B97\u7CBE\u78BA\u56DE\u5831\uFF0C\u53EF\u4E00\u9375\u67E5 EasySBC / FUT.GG \u793E\u7FA4\u8B9A\u597D\u7387"
        );
      }
    }
    if (personalCashCost === 0 && untradeableCoveragePct === 100) {
      score = Math.min(98, score + 10);
      if (verdict === "situational" && (roiRatio === null || roiRatio >= 0.65)) {
        verdict = "worth_it";
      }
      reasons.push(
        storageOrDupUsed > 0 ? `\u4F60\u73FE\u6709\u5361\u6C60\u53EF 0 \u91D1\u5E63\u514D\u8CBB\u780C\u5B8C\uFF08\u542B ${storageOrDupUsed} \u5F35\u5009\u5EAB/\u91CD\u8907\u5361\uFF09` : "\u4F60\u73FE\u6709\u4E0D\u53EF\u4EA4\u6613\u5361\u5DF2\u53EF 0 \u91D1\u5E63\u514D\u8CBB\u5B8C\u6210\uFF0C\u7121\u9700\u6D88\u8017\u91D1\u5E63"
      );
    } else if (personalCashCost !== null && personalCashCost > 0) {
      reasons.push(
        `\u6B64\u65B9\u6848\u9700\u6D88\u8017\u7D04 ${formatCompactPrice(personalCashCost)} \u53EF\u4EA4\u6613\u5361\uFF08\u4E0D\u53EF\u4EA4\u6613\u8986\u84CB ${untradeableCoveragePct ?? 0}%\uFF09`
      );
    }
    if (requiresTotw) {
      if (verdict === "must_do" && roiRatio !== null && roiRatio < 1.4) {
        verdict = "worth_it";
      }
      reasons.push("\u9700\u6D88\u8017\u81F3\u5C11 1 \u5F35 TOTW \u9031\u9ED1\uFF08\u5E02\u50F9\u6EA2\u50F9\u7D04 11.5K\uFF09");
    }
    if (rewardInfo.metaTier === "S" || rewardInfo.metaTier === "A") {
      reasons.push(`\u734E\u52F5\u7403\u54E1\u8A55\u5B9A\u70BA Meta ${rewardInfo.metaTier} \u7D1A\uFF0C\u5BE6\u6230\u5F37\u5EA6\u9AD8`);
    } else if (rewardInfo.metaTier === "D" || rewardInfo.metaTier === "E") {
      reasons.push(`\u734E\u52F5\u7403\u54E1 Meta \u50C5 ${rewardInfo.metaTier} \u7D1A\uFF0C\u4E3B\u8981\u7576\u9AD8\u5206\u80A5\u6599\u6216\u60C5\u61F7\u6536\u85CF`);
    }
    if (communityRating && communityRating.totalVotes > 0) {
      reasons.unshift(
        `EasySBC \u793E\u7FA4\u8A55\u5206\uFF1A${communityRating.upvotePct >= 50 ? "\u{1F44D}" : "\u{1F44E}"} ${communityRating.upvotePct}% \u597D\u8A55\uFF08${communityRating.upVotes} \u8B9A / ${communityRating.downVotes} \u8E29${communityPrice ? ` \xB7 \u5E02\u50F9\u7D04 ${formatCompactPrice(communityPrice)}` : ""}\uFF09`
      );
      if (communityRating.totalVotes >= 20) {
        if (communityRating.upvotePct >= 82) {
          score = Math.min(98, score + 8);
          if (verdict === "situational") verdict = "worth_it";
        } else if (communityRating.upvotePct >= 68) {
          score = Math.min(96, score + 4);
        } else if (communityRating.upvotePct <= 30) {
          score = Math.max(15, score - 10);
          if (personalCashCost !== 0) {
            if (verdict === "worth_it") verdict = "situational";
            else if (verdict === "situational" && roiRatio === null) verdict = "skip";
          }
        } else if (communityRating.upvotePct <= 45) {
          score = Math.max(20, score - 5);
        }
      }
    }
    const meta = VERDICT_META[verdict];
    return {
      verdict,
      badgeText: meta.badgeText,
      verdictLabel: meta.verdictLabel,
      score,
      estimatedMarketCost,
      personalCashCost,
      untradeableCoveragePct,
      storageOrDupUsed,
      estimatedRewardValue: rewardInfo.totalValue,
      rewardSummary: rewardInfo.summary,
      rewardMetaTier: rewardInfo.metaTier,
      roiRatio,
      requiresTotw,
      isLottery: rewardInfo.isLottery,
      flags,
      reasons: reasons.slice(0, 5),
      communityRating,
      easySbcUrl: communityRating?.easySbcUrl ?? "https://www.easysbc.io/sbc",
      futGgUrl: links.futGgUrl,
      futbinUrl: links.futbinUrl
    };
  }
  function evaluateSBCSetTileValue(setSummary, options) {
    const combinedText = [setSummary.name, setSummary.description].filter(Boolean).join(" ");
    const links = getSBCExternalLinks(setSummary.name);
    const communityRating = options?.communityRating ?? null;
    const platform = options?.platform ?? "console";
    const communityPrice = getCommunityMarketPrice(communityRating, platform);
    const rewardInfo = summarizeAwards(setSummary.awards, combinedText);
    const requiresTotw = Boolean(setSummary.requiresTotw);
    let estimatedMarketCost = communityPrice ?? setSummary.estimatedTotalCost ?? null;
    if (estimatedMarketCost === null) {
      if (/daily\s*(bronze|silver)\s*upgrade|每日(銅|銀)卡升級/i.test(combinedText)) {
        estimatedMarketCost = 400;
      } else if (/daily\s*gold\s*upgrade|每日金卡升級/i.test(combinedText)) {
        estimatedMarketCost = 2400;
      } else if (/crafting\s*upgrade|製作升級/i.test(combinedText)) {
        estimatedMarketCost = 3200;
      } else if (setSummary.challengesCount === 1 && rewardInfo.minRating) {
        estimatedMarketCost = estimateFodderFloorPrice(Math.max(78, rewardInfo.minRating - 1), "gold", false) * 9 + (requiresTotw ? 11500 : 0);
      } else if (setSummary.challengesCount >= 2) {
        estimatedMarketCost = setSummary.challengesCount * 22e3;
      }
    }
    const roiRatio = rewardInfo.totalValue !== null && estimatedMarketCost && estimatedMarketCost > 0 ? Number((rewardInfo.totalValue / estimatedMarketCost).toFixed(2)) : null;
    let verdict = "situational";
    let score = 55;
    const reasons = [];
    const flags = [];
    if (communityRating && communityRating.totalVotes > 0) {
      flags.push(
        `${communityRating.upvotePct >= 50 ? "\u{1F44D}" : "\u{1F44E}"} \u793E\u7FA4 ${communityRating.upvotePct}% (${communityRating.totalVotes}\u7968)`
      );
    }
    if (requiresTotw) flags.push("\u26A0\uFE0F \u9700 TOTW");
    if (setSummary.repeatable) flags.push("\u267B\uFE0F \u53EF\u91CD\u8907");
    if (setSummary.challengesCount > 1) flags.push(`${setSummary.challengesCount} \u95DC`);
    if (rewardInfo.metaTier) flags.push(`\u2B50 Meta ${rewardInfo.metaTier}`);
    const expiry = formatExpiryFlag(setSummary.endTime);
    if (expiry) flags.push(expiry);
    if (rewardInfo.isLottery) {
      verdict = "gamble";
      score = 54;
      reasons.push("\u62BD\u734E\u985E SBC\uFF0C\u5EFA\u8B70\u53EA\u7528\u591A\u9918\u5009\u5EAB\uFF0F\u91CD\u8907\u5361\u535A\u4E00\u535A");
    } else if (/daily\s*(bronze|silver|gold)\s*upgrade|crafting\s*upgrade|每日(銅|銀|金)卡升級|製作升級/i.test(combinedText)) {
      verdict = "must_do";
      score = 90;
      reasons.push("\u4F4E\u6210\u672C\u9AD8\u80A5\u6599\u56DE\u5831\u5347\u7D1A SBC\uFF0C\u6BCF\u65E5\u5FC5\u5237");
    } else if (roiRatio !== null) {
      if (roiRatio >= 1.2) {
        verdict = "must_do";
        score = 86;
        reasons.push(`\u9810\u4F30\u734E\u52F5\u56DE\u5831\u7D04 ${roiRatio.toFixed(2)}\xD7\uFF0C\u9AD8\u6027\u50F9\u6BD4`);
      } else if (roiRatio >= 0.85) {
        verdict = "worth_it";
        score = 72;
        reasons.push(`\u9810\u4F30\u56DE\u5831\u7D04 ${roiRatio.toFixed(2)}\xD7\uFF0C\u6574\u9AD4\u503C\u5F97\u505A`);
      } else if (roiRatio >= 0.58) {
        verdict = "situational";
        score = 54;
        reasons.push("\u9EDE\u5165\u6311\u6230\u5F8C\u518D\u6309\u6C42\u89E3\u53EF\u7747\u4F60\u5605 0 \u91D1\u5E63\u5BE6\u4ED8\u6210\u672C");
      } else {
        verdict = "skip";
        score = 34;
        reasons.push("\u9810\u4F30\u9020\u50F9\u504F\u9AD8\uFF0C\u5EFA\u8B70\u5165\u53BB\u7747\u5BE6\u969B\u8981\u6C42\u6216\u67E5 EasySBC / FUT.GG");
      }
    } else if (rewardInfo.metaTier === "S" || rewardInfo.metaTier === "A") {
      verdict = "worth_it";
      score = 78;
      reasons.push(`\u734E\u52F5\u7403\u54E1\u8A55\u5B9A Meta ${rewardInfo.metaTier} \u7D1A\uFF0C\u5165\u5167\u53EF\u8A08\u7B97\u4F60\u5605\u500B\u4EBA\u5BE6\u4ED8\u6210\u672C`);
    } else if (rewardInfo.metaTier === "D" || rewardInfo.metaTier === "E") {
      verdict = "skip";
      score = 38;
      reasons.push(`\u734E\u52F5\u7403\u54E1 Meta \u50C5 ${rewardInfo.metaTier} \u7D1A\uFF0C\u5EFA\u8B70\u5165\u5167\u5C0D\u6BD4\u6210\u672C`);
    } else {
      reasons.push("\u9EDE\u5165\u6311\u6230\u9801\u53EF\u5373\u6642\u8A08\u7B97\u4F60\u7528\u5009\u5EAB\uFF0F\u4E0D\u53EF\u4EA4\u6613\u5361\u5605\u5BE6\u4ED8\u6210\u672C");
    }
    if (communityRating && communityRating.totalVotes > 0) {
      reasons.unshift(
        `EasySBC \u793E\u7FA4\u8A55\u5206\uFF1A${communityRating.upvotePct >= 50 ? "\u{1F44D}" : "\u{1F44E}"} ${communityRating.upvotePct}% \u597D\u8A55\uFF08${communityRating.upVotes} \u8B9A / ${communityRating.downVotes} \u8E29${communityPrice ? ` \xB7 \u5E02\u50F9\u7D04 ${formatCompactPrice(communityPrice)}` : ""}\uFF09`
      );
      if (communityRating.totalVotes >= 20) {
        if (communityRating.upvotePct >= 82) {
          score = Math.min(98, score + 8);
          if (verdict === "situational") verdict = "worth_it";
        } else if (communityRating.upvotePct >= 68) {
          score = Math.min(96, score + 4);
        } else if (communityRating.upvotePct <= 30) {
          score = Math.max(15, score - 10);
          if (verdict === "worth_it") verdict = "situational";
          else if (verdict === "situational" && roiRatio === null) verdict = "skip";
        } else if (communityRating.upvotePct <= 45) {
          score = Math.max(20, score - 5);
        }
      }
    }
    const meta = VERDICT_META[verdict];
    return {
      verdict,
      badgeText: meta.badgeText,
      verdictLabel: meta.verdictLabel,
      score,
      estimatedMarketCost,
      personalCashCost: null,
      untradeableCoveragePct: null,
      storageOrDupUsed: 0,
      estimatedRewardValue: rewardInfo.totalValue,
      rewardSummary: rewardInfo.summary,
      rewardMetaTier: rewardInfo.metaTier,
      roiRatio,
      requiresTotw,
      isLottery: rewardInfo.isLottery,
      flags,
      reasons: reasons.slice(0, 5),
      communityRating,
      easySbcUrl: communityRating?.easySbcUrl ?? "https://www.easysbc.io/sbc",
      futGgUrl: links.futGgUrl,
      futbinUrl: links.futbinUrl
    };
  }

  // src/core/templateEngine.ts
  var TEMPLATES_STORAGE_KEY = "fc27_enhancer_templates_v1";
  var TEMPLATE_BINDINGS_STORAGE_KEY = "fc27_enhancer_tpl_bindings_v1";
  function parseTemplateRecipe(recipeText) {
    const clean = String(recipeText || "").trim();
    if (!clean) return [];
    const parts = clean.split(/[+,;\n]+/).map((s) => s.trim()).filter(Boolean);
    const segments = [];
    for (const part of parts) {
      const m = part.match(/^(\d{1,2})\s*[x×*]\s*(\d{2})(?:\s*[-–~]\s*(\d{2}))?(?:\s+(.*))?$/i);
      if (!m) continue;
      const count = Math.max(1, Math.min(15, Number(m[1])));
      const r1 = Math.max(45, Math.min(99, Number(m[2])));
      const r2 = m[3] ? Math.max(45, Math.min(99, Number(m[3]))) : r1;
      const minRating = Math.min(r1, r2);
      const maxRating = Math.max(r1, r2);
      const tail = (m[4] || "").toLowerCase();
      let rarityFilter;
      if (/\b(totw|if|週黑)\b/i.test(tail)) rarityFilter = "totw";
      else if (/\b(special|spec|特殊)\b/i.test(tail)) rarityFilter = "special";
      else if (/\b(rare|稀有)\b/i.test(tail)) rarityFilter = "rare";
      else if (/\b(common|普|普通)\b/i.test(tail)) rarityFilter = "common";
      const allowedQualities = [];
      if (/\b(bronze|銅)\b/i.test(tail)) allowedQualities.push("bronze");
      if (/\b(silver|銀)\b/i.test(tail)) allowedQualities.push("silver");
      if (/\b(gold|金)\b/i.test(tail)) allowedQualities.push("gold");
      const untradeableOnly = /\b(ut|untradeable|不可交易)\b/i.test(tail) ? true : void 0;
      segments.push({
        count,
        minRating,
        maxRating,
        rarityFilter,
        allowedQualities: allowedQualities.length > 0 ? allowedQualities : void 0,
        untradeableOnly
      });
    }
    return segments;
  }
  function formatTemplateRecipe(segments) {
    if (!Array.isArray(segments) || segments.length === 0) return "";
    return segments.map((seg) => {
      const ovr = seg.minRating !== void 0 && seg.maxRating !== void 0 ? seg.minRating === seg.maxRating ? String(seg.minRating) : `${seg.minRating}-${seg.maxRating}` : seg.minRating !== void 0 ? `${seg.minRating}+` : seg.maxRating !== void 0 ? `\u2264${seg.maxRating}` : "Any";
      const tags = [];
      if (seg.rarityFilter && seg.rarityFilter !== "any") {
        tags.push(seg.rarityFilter.toUpperCase());
      }
      if (seg.untradeableOnly) tags.push("UT");
      return `${seg.count}\xD7${ovr}${tags.length ? ` ${tags.join(" ")}` : ""}`;
    }).join(" + ");
  }
  var PRESET_TEMPLATES = [
    {
      id: "preset-dups-storage",
      name: "\u91CD\u8907\u5361 + SBC \u5009\u5EAB\u6E05\u5009",
      description: "\u512A\u5148\u4F7F\u7528\u4E0D\u53EF\u4EA4\u6613\u91CD\u8907\u5361\u8207 SBC Storage \u5009\u5EAB\u5361\uFF0C\u4F4E\u5206\u512A\u5148\uFF0C\u7BC0\u7701\u7403\u6703\u4E3B\u529B\u80A5\u6599\u3002",
      targetMode: "traditional",
      isPreset: true,
      includeScopes: ["storage", "unassigned", "club"],
      untradeableOnly: true,
      duplicatesFirst: true,
      ignorePosition: false,
      sortOrder: "rating_asc",
      maxCards: 11
    },
    {
      id: "preset-recipe-84",
      name: "84 \u968A\u6A19\u6E96\u591A\u6BB5\u914D\u65B9",
      description: "PaleTools \u7D93\u5178\u5206\u6BB5\u914D\u65B9\uFF1A2\xD785 + 7\xD784 + 2\xD782\uFF08\u7CBE\u6E96\u9054\u6A19 84 OVR\uFF0C\u5009\u5EAB/\u91CD\u8907\u512A\u5148\uFF09\u3002",
      targetMode: "traditional",
      isPreset: true,
      includeScopes: ["storage", "unassigned", "club"],
      untradeableOnly: true,
      duplicatesFirst: true,
      ignorePosition: true,
      sortOrder: "price_asc",
      recipeText: "2x85 + 7x84 + 2x82",
      segments: [
        { count: 2, minRating: 85, maxRating: 85 },
        { count: 7, minRating: 84, maxRating: 84 },
        { count: 2, minRating: 82, maxRating: 82 }
      ],
      maxCards: 11
    },
    {
      id: "preset-recipe-83",
      name: "83 \u968A\u6A19\u6E96\u591A\u6BB5\u914D\u65B9",
      description: "PaleTools \u7D93\u5178\u5206\u6BB5\u914D\u65B9\uFF1A2\xD784 + 7\xD783 + 2\xD781\uFF08\u7CBE\u6E96\u9054\u6A19 83 OVR\uFF0C\u5009\u5EAB/\u91CD\u8907\u512A\u5148\uFF09\u3002",
      targetMode: "traditional",
      isPreset: true,
      includeScopes: ["storage", "unassigned", "club"],
      untradeableOnly: true,
      duplicatesFirst: true,
      ignorePosition: true,
      sortOrder: "price_asc",
      recipeText: "2x84 + 7x83 + 2x81",
      segments: [
        { count: 2, minRating: 84, maxRating: 84 },
        { count: 7, minRating: 83, maxRating: 83 },
        { count: 2, minRating: 81, maxRating: 81 }
      ],
      maxCards: 11
    },
    {
      id: "preset-ut-81-83",
      name: "81\u201383 \u4E0D\u53EF\u4EA4\u6613\u80A5\u6599",
      description: "\u5F9E\u7403\u6703\u53CA\u5009\u5EAB\u62BD\u53D6 81\u201383 \u5206\u4E0D\u53EF\u4EA4\u6613\u91D1\u5361\uFF0C\u5FEB\u901F\u586B\u6EFF\u65E5\u5E38 Upgrade SBC\u3002",
      targetMode: "traditional",
      isPreset: true,
      includeScopes: ["storage", "club"],
      minRating: 81,
      maxRating: 83,
      untradeableOnly: true,
      duplicatesFirst: true,
      ignorePosition: true,
      sortOrder: "price_asc",
      allowedQualities: ["gold"],
      maxCards: 11
    },
    {
      id: "preset-bronze-silver-daily",
      name: "\u65E5\u5E38\u9285\u9280\u5361\u5347\u7D1A",
      description: "\u512A\u5148\u6E05\u7A7A\u4F4E\u50F9\u4E0D\u53EF\u4EA4\u6613\u9285\u9280\u5361\uFF08\u5FFD\u7565\u4F4D\u7F6E\uFF09\uFF0C\u9069\u5408 Daily Upgrade SBC\u3002",
      targetMode: "traditional",
      isPreset: true,
      includeScopes: ["unassigned", "storage", "club"],
      maxRating: 74,
      untradeableOnly: false,
      duplicatesFirst: true,
      ignorePosition: true,
      sortOrder: "rating_asc",
      allowedQualities: ["bronze", "silver"],
      maxCards: 11
    },
    {
      id: "preset-streamlined-dup-dump",
      name: "Streamlined \u91CD\u8907\u5361\u4E00\u9375\u50BE\u5012",
      description: "\u5C07\u6240\u6709\u7B26\u5408\u8CC7\u683C\u7684\u4E0D\u53EF\u4EA4\u6613\u91CD\u8907\u5361\u53CA SBC \u5009\u5EAB\u5361\u6309\u5206\u6578\u6548\u7387\u6295\u5165 FC 27 \u5206\u6578\u5236 SBC\u3002",
      targetMode: "streamlined",
      isPreset: true,
      includeScopes: ["storage", "unassigned", "club"],
      untradeableOnly: true,
      duplicatesFirst: true,
      ignorePosition: true,
      sortOrder: "score_efficiency",
      maxCards: 15,
      stopAtTargetScore: true
    }
  ];
  function getChallengeBindingKey(challenge) {
    if (typeof challenge === "string") return challenge.trim();
    return String(challenge.setId || challenge.id || "").trim();
  }
  var TemplateStore = class {
    constructor(persist = true) {
      this.persist = persist;
      __publicField(this, "customTemplates", []);
      __publicField(this, "bindings", {});
      __publicField(this, "listeners", /* @__PURE__ */ new Set());
      if (persist) this.load();
    }
    onChange(cb) {
      this.listeners.add(cb);
      return () => this.listeners.delete(cb);
    }
    emit() {
      for (const cb of Array.from(this.listeners)) {
        try {
          cb();
        } catch {
        }
      }
    }
    load() {
      const raw = safeLocalStorageGet(TEMPLATES_STORAGE_KEY);
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            this.customTemplates = parsed.filter(
              (t) => t && typeof t.id === "string" && typeof t.name === "string"
            );
          }
        } catch {
        }
      }
      const rawBindings = safeLocalStorageGet(TEMPLATE_BINDINGS_STORAGE_KEY);
      if (rawBindings) {
        try {
          const parsed = JSON.parse(rawBindings);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            const clean = {};
            for (const [k, v] of Object.entries(parsed)) {
              if (typeof k === "string" && typeof v === "string" && k && v) {
                clean[k] = v;
              }
            }
            this.bindings = clean;
          }
        } catch {
        }
      }
    }
    save() {
      if (!this.persist) return;
      safeLocalStorageSet(TEMPLATES_STORAGE_KEY, JSON.stringify(this.customTemplates));
    }
    saveBindings() {
      if (!this.persist) return;
      safeLocalStorageSet(TEMPLATE_BINDINGS_STORAGE_KEY, JSON.stringify(this.bindings));
    }
    getAll() {
      return [...PRESET_TEMPLATES, ...this.customTemplates];
    }
    getById(id) {
      return this.getAll().find((t) => t.id === id) ?? null;
    }
    getCustom() {
      return [...this.customTemplates];
    }
    saveTemplate(template) {
      const idx = this.customTemplates.findIndex((t) => t.id === template.id);
      const clean = { ...template, isPreset: false };
      if (idx >= 0) this.customTemplates[idx] = clean;
      else this.customTemplates.push(clean);
      this.save();
      this.emit();
    }
    deleteTemplate(id) {
      const before = this.customTemplates.length;
      this.customTemplates = this.customTemplates.filter((t) => t.id !== id);
      let bindingsChanged = false;
      for (const [k, v] of Object.entries(this.bindings)) {
        if (v === id) {
          delete this.bindings[k];
          bindingsChanged = true;
        }
      }
      if (bindingsChanged) this.saveBindings();
      if (this.customTemplates.length !== before) {
        this.save();
        this.emit();
        return true;
      }
      return false;
    }
    bindToChallenge(challenge, templateId) {
      const key = getChallengeBindingKey(challenge);
      if (!key || !this.getById(templateId)) return false;
      this.bindings[key] = templateId;
      this.saveBindings();
      this.emit();
      return true;
    }
    unbindChallenge(challenge) {
      const key = getChallengeBindingKey(challenge);
      if (!key || !(key in this.bindings)) return false;
      delete this.bindings[key];
      this.saveBindings();
      this.emit();
      return true;
    }
    getBoundTemplate(challenge) {
      const key = getChallengeBindingKey(challenge);
      if (!key) return null;
      const tplId = this.bindings[key] ?? (typeof challenge !== "string" && challenge.id ? this.bindings[challenge.id] : void 0);
      if (!tplId) return null;
      return this.getById(tplId);
    }
    getAllBindings() {
      return { ...this.bindings };
    }
    exportJson() {
      return JSON.stringify(this.customTemplates, null, 2);
    }
    importJson(json) {
      try {
        const parsed = JSON.parse(json);
        if (!Array.isArray(parsed)) return { imported: 0, error: "JSON \u5FC5\u9808\u4FC2\u6A21\u677F\u9663\u5217" };
        let imported = 0;
        for (const item of parsed) {
          if (!item || typeof item.name !== "string") continue;
          const segments = Array.isArray(item.segments) ? item.segments.filter(
            (s) => s && typeof s.count === "number" && s.count > 0
          ) : typeof item.recipeText === "string" ? parseTemplateRecipe(item.recipeText) : void 0;
          const tpl = {
            id: typeof item.id === "string" ? item.id : `tpl-${Date.now()}-${imported}`,
            name: item.name,
            description: typeof item.description === "string" ? item.description : "\u81EA\u8A02\u6A21\u677F",
            targetMode: item.targetMode === "streamlined" ? "streamlined" : "traditional",
            isPreset: false,
            includeScopes: Array.isArray(item.includeScopes) ? item.includeScopes : ["storage", "club"],
            minRating: typeof item.minRating === "number" ? item.minRating : void 0,
            maxRating: typeof item.maxRating === "number" ? item.maxRating : void 0,
            untradeableOnly: Boolean(item.untradeableOnly),
            duplicatesFirst: item.duplicatesFirst !== false,
            ignorePosition: Boolean(item.ignorePosition),
            sortOrder: item.sortOrder || "rating_asc",
            allowedQualities: Array.isArray(item.allowedQualities) ? item.allowedQualities : void 0,
            rarityFilter: item.rarityFilter,
            segments: segments && segments.length > 0 ? segments : void 0,
            recipeText: typeof item.recipeText === "string" ? item.recipeText : segments && segments.length > 0 ? formatTemplateRecipe(segments) : void 0,
            maxCards: typeof item.maxCards === "number" ? item.maxCards : 11,
            stopAtTargetScore: item.stopAtTargetScore !== false
          };
          this.saveTemplate(tpl);
          imported += 1;
        }
        return { imported };
      } catch {
        return { imported: 0, error: "\u7121\u6548 JSON \u683C\u5F0F" };
      }
    }
  };
  function scopeMatches(item, scopes) {
    if (item.isTransferList) return false;
    if (scopes.length === 0) return true;
    if (item.isStorage && scopes.includes("storage")) return true;
    if (item.isUnassigned && scopes.includes("unassigned")) return true;
    if (!item.isStorage && !item.isUnassigned && scopes.includes("club")) {
      return true;
    }
    return false;
  }
  function rarityMatches(item, filter) {
    if (!filter || filter === "any") return true;
    if (filter === "common") return item.rarityId === 0 && !item.isSpecial && !item.isIcon && !item.isHero;
    if (filter === "rare") return item.rarityId === 1 && !item.isSpecial;
    if (filter === "totw") return item.rarityId === 3;
    if (filter === "special") return item.isSpecial || item.isIcon || item.isHero || item.rarityId > 1;
    return true;
  }
  function compareByTemplate(a, b, sortOrder, duplicatesFirst) {
    if (duplicatesFirst) {
      const aDup = a.isDuplicate || a.isStorage || a.isUnassigned || a.hasTransferListDuplicate ? 1 : 0;
      const bDup = b.isDuplicate || b.isStorage || b.isUnassigned || b.hasTransferListDuplicate ? 1 : 0;
      if (bDup !== aDup) return bDup - aDup;
    }
    switch (sortOrder) {
      case "rating_desc":
        return b.rating - a.rating || getRawCoinPrice(a) - getRawCoinPrice(b);
      case "price_asc":
        return getRawCoinPrice(a) - getRawCoinPrice(b) || a.rating - b.rating;
      case "score_efficiency": {
        const aRatio = getRawCoinPrice(a) / Math.max(1, calcStreamlinedItemScore(a));
        const bRatio = getRawCoinPrice(b) / Math.max(1, calcStreamlinedItemScore(b));
        return aRatio - bRatio;
      }
      case "rating_asc":
      default:
        return a.rating - b.rating || getRawCoinPrice(a) - getRawCoinPrice(b);
    }
  }
  function applyTemplate(template, challenge, candidatePool, lockManager, settings, activeSquadIds) {
    const start = Date.now();
    const warnings = [];
    const duplicatesFirst = template.duplicatesFirst !== false;
    const matchesRule = (item, seg) => {
      if (item.isTransferList) return false;
      const scopes = seg?.includeScopes ?? template.includeScopes;
      if (!scopeMatches(item, scopes)) return false;
      const minR = seg?.minRating ?? template.minRating;
      const maxR = seg?.maxRating ?? template.maxRating;
      if (minR !== void 0 && item.rating < minR) return false;
      if (maxR !== void 0 && item.rating > maxR) return false;
      const utOnly = seg?.untradeableOnly ?? template.untradeableOnly;
      if (utOnly && item.isTradeable) return false;
      const qualities = seg?.allowedQualities ?? template.allowedQualities;
      if (qualities && qualities.length > 0 && !qualities.includes(item.quality)) {
        return false;
      }
      const rFilter = seg?.rarityFilter ?? template.rarityFilter;
      if (!rarityMatches(item, rFilter)) return false;
      const leagues = seg?.leagueIds ?? template.leagueIds;
      if (leagues?.length && !leagues.includes(item.leagueId)) return false;
      const nations = seg?.nationIds ?? template.nationIds;
      if (nations?.length && !nations.includes(item.nationId)) return false;
      if (getProtectionReason(item, settings.protection, lockManager, activeSquadIds)) {
        return false;
      }
      return true;
    };
    if (challenge.kind === "streamlined") {
      const remaining = Math.max(0, challenge.targetScore - challenge.currentScore);
      const maxCards2 = Math.min(template.maxCards ?? 15, challenge.maxSubmitBatch || 15);
      const selected = [];
      const usedIds = /* @__PURE__ */ new Set();
      let addedScore = 0;
      const segments = template.segments && template.segments.length > 0 ? template.segments : [{ count: maxCards2 }];
      for (const seg of segments) {
        const segPool = candidatePool.filter((item) => !usedIds.has(item.id) && matchesRule(item, seg)).sort(
          (a, b) => compareByTemplate(a, b, seg.sortOrder ?? template.sortOrder, duplicatesFirst)
        );
        let segPicked = 0;
        for (const item of segPool) {
          if (selected.length >= maxCards2 || segPicked >= seg.count) break;
          if (challenge.minRating !== void 0 && item.rating < challenge.minRating) continue;
          if (challenge.maxRating !== void 0 && item.rating > challenge.maxRating) continue;
          if (template.stopAtTargetScore !== false && addedScore >= remaining && remaining > 0) break;
          selected.push(item);
          usedIds.add(item.id);
          addedScore += calcStreamlinedItemScore(item);
          segPicked += 1;
        }
      }
      const newTotalScore = challenge.currentScore + addedScore;
      const hitTarget = newTotalScore >= challenge.targetScore;
      const totalCoinValue2 = selected.reduce((s, p) => s + getRawCoinPrice(p), 0);
      if (selected.length === 0) {
        warnings.push(`\u6A21\u677F\u300C${template.name}\u300D\u5187\u6435\u5230\u7B26\u5408\u689D\u4EF6\u5605\u7403\u54E1`);
      }
      return {
        success: hitTarget,
        partial: !hitTarget && selected.length > 0,
        selectedItems: selected,
        addedScore,
        newTotalScore,
        targetScore: challenge.targetScore,
        totalCoinValue: totalCoinValue2,
        totalEffectiveCost: totalCoinValue2,
        overshoot: hitTarget ? newTotalScore - challenge.targetScore : 0,
        warnings,
        elapsedMs: Date.now() - start
      };
    }
    const formation = challenge.formation.slice(0, 11);
    while (formation.length < 11) formation.push("ANY");
    const brickSet = new Set(challenge.brickIndices);
    const squad = new Array(11).fill(null);
    const fixedIndices = new Set(brickSet);
    const usedBaseIds = /* @__PURE__ */ new Set();
    for (let i = 0; i < 11; i++) {
      const existing = challenge.existingPlayers[i];
      if (existing && (brickSet.has(i) || lockManager.isLocked(existing))) {
        squad[i] = existing;
        fixedIndices.add(i);
        usedBaseIds.add(existing.baseId || existing.definitionId);
      }
    }
    const freeSlots = [];
    for (let i = 0; i < 11; i++) {
      if (!fixedIndices.has(i) && formation[i] !== "BRICK") {
        freeSlots.push(i);
      }
    }
    const maxCards = Math.min(template.maxCards ?? 11, freeSlots.length);
    let placed = 0;
    const placeIntoFreeSlot = (chosen) => {
      let targetSlot = -1;
      if (!template.ignorePosition) {
        targetSlot = freeSlots.find(
          (idx) => squad[idx] === null && isPlayerInPosition(chosen, formation[idx])
        ) ?? -1;
      }
      if (targetSlot === -1) {
        targetSlot = freeSlots.find((idx) => squad[idx] === null) ?? -1;
      }
      if (targetSlot === -1) return false;
      squad[targetSlot] = chosen;
      usedBaseIds.add(chosen.baseId || chosen.definitionId);
      placed += 1;
      return true;
    };
    if (template.segments && template.segments.length > 0) {
      for (const seg of template.segments) {
        const segPool = candidatePool.filter((item) => matchesRule(item, seg)).sort(
          (a, b) => compareByTemplate(a, b, seg.sortOrder ?? template.sortOrder, duplicatesFirst)
        );
        let segFilled = 0;
        for (const candidate of segPool) {
          if (placed >= maxCards || segFilled >= seg.count) break;
          const baseKey = candidate.baseId || candidate.definitionId;
          if (usedBaseIds.has(baseKey)) continue;
          if (placeIntoFreeSlot(candidate)) {
            segFilled += 1;
          }
        }
        if (segFilled < seg.count) {
          warnings.push(
            `\u5206\u6BB5 ${formatTemplateRecipe([seg])} \u53EA\u6435\u5230 ${segFilled}/${seg.count} \u5F35\u53EF\u7528\u5361`
          );
        }
      }
    } else {
      const filtered = candidatePool.filter((item) => matchesRule(item)).sort((a, b) => compareByTemplate(a, b, template.sortOrder, duplicatesFirst));
      for (const slotIdx of freeSlots) {
        if (placed >= maxCards) break;
        const pos = formation[slotIdx];
        let candidateIdx = -1;
        if (!template.ignorePosition) {
          candidateIdx = filtered.findIndex(
            (p) => !usedBaseIds.has(p.baseId || p.definitionId) && isPlayerInPosition(p, pos)
          );
        }
        if (candidateIdx === -1) {
          candidateIdx = filtered.findIndex((p) => !usedBaseIds.has(p.baseId || p.definitionId));
        }
        if (candidateIdx === -1) break;
        const chosen = filtered[candidateIdx];
        squad[slotIdx] = chosen;
        usedBaseIds.add(chosen.baseId || chosen.definitionId);
        placed += 1;
      }
    }
    const evaluation = evaluateConstraints(squad, formation, [...brickSet], challenge.constraints);
    const totalCoinValue = squad.reduce(
      (sum, p, idx) => !p || fixedIndices.has(idx) ? sum : sum + getRawCoinPrice(p),
      0
    );
    const usedScopesSummary = {
      club: 0,
      storage: 0,
      unassigned: 0,
      transfer: 0,
      duplicate: 0
    };
    for (let i = 0; i < 11; i++) {
      if (fixedIndices.has(i)) continue;
      const p = squad[i];
      if (!p) continue;
      if (p.isDuplicate) usedScopesSummary.duplicate += 1;
      if (p.isTransferList || p.freedFromTransferList) usedScopesSummary.transfer += 1;
      else if (p.isStorage) usedScopesSummary.storage += 1;
      else if (p.isUnassigned) usedScopesSummary.unassigned += 1;
      else usedScopesSummary.club += 1;
    }
    if (placed < 11 - fixedIndices.size && warnings.length === 0) {
      warnings.push(`\u6A21\u677F\u53EA\u586B\u5165 ${placed} \u4F4D\u7403\u54E1\uFF08\u53EF\u7528\u7403\u54E1\u4E0D\u8DB3\uFF09`);
    }
    return {
      success: evaluation.valid,
      squad,
      evaluation,
      totalEffectiveCost: totalCoinValue,
      totalCoinValue,
      usedScopesSummary,
      warnings,
      elapsedMs: Date.now() - start
    };
  }

  // src/types.ts
  var PLUGIN_VERSION = "2.2.4";
  var REPO_HOMEPAGE_URL = "https://github.com/xsonwong/fc27-companion-enhancer";
  var USERSCRIPT_DOWNLOAD_URL = "https://raw.githubusercontent.com/xsonwong/fc27-companion-enhancer/main/dist/fc27-companion-enhancer.user.js";
  var DEFAULT_SETTINGS = {
    protection: {
      protectActiveSquad: true,
      protectHolographic: true,
      protectEvo: true,
      protectRewardCards: true,
      allowDuplicateSpecial: true,
      untradeableOnly: false,
      maxCardPrice: 5e4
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
    pricePlatform: "console",
    autoRefreshPool: true,
    defaultSbcPlan: "min_streamlined_cost",
    preferStorageAndDuplicates: true,
    preferTransferList: true,
    autoReturnTransferDuplicatesAfterSubmit: true,
    skipPackAnimation: true,
    skipPackAnimationKeepMinOvr: 0,
    solverMaxIterations: 5e3,
    solverRestarts: 4,
    rateLimitMinDelayMs: 380,
    rateLimitMaxDelayMs: 760,
    rateLimitMaxPerMinute: 45
  };

  // src/core/fodderAnalyzer.ts
  var FODDER_BUCKET_ORDER = [
    "<=74",
    "75-80",
    "81",
    "82",
    "83",
    "84",
    "85",
    "86",
    "87",
    "88",
    "89",
    "90",
    "91+"
  ];
  function isLoanPlayer(item) {
    return item.loans >= 0 || item.isTimeLimited;
  }
  function isStandardGoldSilverBronze(item) {
    if (item.quality === "special") return false;
    if (item.isSpecial || item.isIcon || item.isHero) return false;
    if (item.rarityId !== 0 && item.rarityId !== 1) return false;
    if (item.holographic !== "none") return false;
    if (item.sourceTag === "EVO" || item.sourceTag === "SBC" || item.sourceTag === "OBJ" || item.sourceTag === "SP") {
      return false;
    }
    return true;
  }
  function isCommonGoldSilverBronze(item) {
    return item.rarityId === 0 && isStandardGoldSilverBronze(item);
  }
  function getFodderBucket(rating) {
    if (rating <= 74) return "<=74";
    if (rating <= 80) return "75-80";
    if (rating <= 90) return String(rating);
    return "91+";
  }
  function estimateBuildableSquads(unlockedRatings, targetRating) {
    const pool = [...unlockedRatings].sort((a, b) => a - b);
    let built = 0;
    while (pool.length >= 11) {
      const chosenIndices = [];
      const chosenRatings = [];
      for (let i = 0; i < pool.length && chosenRatings.length < 11; i++) {
        if (pool[i] >= targetRating - 2) {
          chosenIndices.push(i);
          chosenRatings.push(pool[i]);
        }
      }
      for (let i = pool.length - 1; i >= 0 && chosenRatings.length < 11; i--) {
        if (!chosenIndices.includes(i)) {
          chosenIndices.push(i);
          chosenRatings.push(pool[i]);
        }
      }
      if (chosenRatings.length < 11 || calcSquadRating(chosenRatings) < targetRating) {
        if (pool.length < 11) break;
        const topRatings = pool.slice(pool.length - 11);
        if (calcSquadRating(topRatings) < targetRating) break;
        pool.splice(pool.length - 11, 11);
        built += 1;
        continue;
      }
      chosenIndices.sort((a, b) => b - a);
      for (const idx of chosenIndices) pool.splice(idx, 1);
      built += 1;
    }
    return built;
  }
  function analyzeFodderInventory(allItems, lockManager, settings, activeSquadIds, options = {}) {
    const rarityFilter = options.rarityFilter ?? "standard_gsb";
    const bucketMap = /* @__PURE__ */ new Map();
    for (const key of FODDER_BUCKET_ORDER) {
      bucketMap.set(key, {
        bucket: key,
        total: 0,
        unlocked: 0,
        lockedOrProtected: 0,
        club: 0,
        storage: 0,
        unassigned: 0,
        transfer: 0,
        duplicates: 0,
        estimatedValue: 0
      });
    }
    let totalCards = 0;
    let totalUnlocked = 0;
    let totalProtected = 0;
    let totalDuplicates = 0;
    let totalStorage = 0;
    let totalUnassigned = 0;
    let totalTransfer = 0;
    let excludedLoans = 0;
    let excludedNonMatchingRarity = 0;
    let totalEstimatedValue = 0;
    const unlockedRatings = [];
    for (const item of allItems) {
      if (item.concept) continue;
      if (isLoanPlayer(item)) {
        excludedLoans += 1;
        continue;
      }
      const matchesRarity = rarityFilter === "common_only" ? isCommonGoldSilverBronze(item) : isStandardGoldSilverBronze(item);
      if (!matchesRarity) {
        excludedNonMatchingRarity += 1;
        continue;
      }
      const key = getFodderBucket(item.rating);
      const stat = bucketMap.get(key);
      const isProtected = Boolean(
        getProtectionReason(item, settings.protection, lockManager, activeSquadIds)
      );
      const val = getRawCoinPrice(item);
      totalCards += 1;
      stat.total += 1;
      stat.estimatedValue += val;
      totalEstimatedValue += val;
      if (isProtected) {
        stat.lockedOrProtected += 1;
        totalProtected += 1;
      } else {
        stat.unlocked += 1;
        totalUnlocked += 1;
        unlockedRatings.push(item.rating);
      }
      if (item.isDuplicate) {
        stat.duplicates += 1;
        totalDuplicates += 1;
      }
      if (item.isTransferList) {
        stat.transfer += 1;
        totalTransfer += 1;
      } else if (item.isStorage) {
        stat.storage += 1;
        totalStorage += 1;
      } else if (item.isUnassigned) {
        stat.unassigned += 1;
        totalUnassigned += 1;
      } else {
        stat.club += 1;
      }
    }
    const squadReadiness = [84, 85, 86, 87, 88].map((targetRating) => ({
      targetRating,
      possibleSquads: estimateBuildableSquads(unlockedRatings, targetRating)
    }));
    return {
      rarityFilter,
      totalCards,
      totalUnlocked,
      totalProtected,
      totalDuplicates,
      totalStorage,
      totalUnassigned,
      totalTransfer,
      excludedLoans,
      excludedNonMatchingRarity,
      totalEstimatedValue,
      buckets: FODDER_BUCKET_ORDER.map((k) => bucketMap.get(k)),
      squadReadiness
    };
  }

  // src/core/packDuplicateTools.ts
  function planUnassignedActions(unassignedItems, currentStorageCount, maxStorageCapacity, lockManager, mode = "smart_organize") {
    let remaining = Math.max(0, maxStorageCapacity - currentStorageCount);
    const items = [];
    let toStorageCount = 0;
    let toClubCount = 0;
    let toTransferCount = 0;
    let skippedCount = 0;
    for (const item of unassignedItems) {
      if (lockManager.isLocked(item) && mode === "duplicates_to_storage") {
        items.push({ item, action: "skip", reason: "\u5DF2\u9396\u5B9A\u4FDD\u8B77" });
        skippedCount += 1;
        continue;
      }
      if (item.isDuplicate) {
        if (!item.isTradeable) {
          if (remaining > 0) {
            items.push({ item, action: "storage", reason: "\u4E0D\u53EF\u4EA4\u6613\u91CD\u8907\u5361 \u2192 \u9001\u5165 SBC \u5009\u5EAB" });
            remaining -= 1;
            toStorageCount += 1;
          } else {
            items.push({ item, action: "skip", reason: "SBC \u5009\u5EAB\u5DF2\u6EFF" });
            skippedCount += 1;
          }
        } else if (mode === "smart_organize") {
          items.push({ item, action: "transfer", reason: "\u53EF\u4EA4\u6613\u91CD\u8907\u5361 \u2192 \u8F49\u6703\u540D\u55AE" });
          toTransferCount += 1;
        } else if (remaining > 0) {
          items.push({ item, action: "storage", reason: "\u91CD\u8907\u5361 \u2192 \u9001\u5165 SBC \u5009\u5EAB" });
          remaining -= 1;
          toStorageCount += 1;
        } else {
          items.push({ item, action: "skip", reason: "SBC \u5009\u5EAB\u5DF2\u6EFF" });
          skippedCount += 1;
        }
        continue;
      }
      if (mode === "duplicates_to_storage") {
        items.push({ item, action: "skip", reason: "\u975E\u91CD\u8907\u5361\uFF0C\u4FDD\u6301\u4E0D\u52D5" });
        skippedCount += 1;
      } else {
        items.push({ item, action: "club", reason: "\u65B0\u5361 \u2192 \u6536\u5165\u7403\u6703" });
        toClubCount += 1;
      }
    }
    return {
      items,
      toStorageCount,
      toClubCount,
      toTransferCount,
      skippedCount,
      storageSlotsRemaining: remaining
    };
  }
  var BATCH_MOVE_CHUNK_SIZE = 15;
  async function executeUnassignedPlan(plan, bridge, queue, onProgress, onBatchMoved) {
    const actionable = plan.items.filter((entry) => entry.action !== "skip");
    let movedToStorage = 0;
    let movedToClub = 0;
    let movedToTransfer = 0;
    const movedIds = [];
    let failed = 0;
    let lastError;
    const destLabel = (dest) => dest === "storage" ? "SBC \u5009\u5EAB" : dest === "club" ? "\u7403\u6703" : "\u8F49\u6703\u540D\u55AE";
    const recordMoved = (dest, ids) => {
      for (const id of ids) movedIds.push(id);
      if (dest === "storage") movedToStorage += ids.length;
      else if (dest === "club") movedToClub += ids.length;
      else movedToTransfer += ids.length;
    };
    const tasks = [];
    if (typeof bridge.moveItemsBatch === "function") {
      const order = ["storage", "club", "transfer"];
      for (const dest of order) {
        const group = actionable.filter((e) => e.action === dest).map((e) => e.item);
        for (let i = 0; i < group.length; i += BATCH_MOVE_CHUNK_SIZE) {
          const chunk = group.slice(i, i + BATCH_MOVE_CHUNK_SIZE);
          const label = chunk.length === 1 ? `${chunk[0].name} (${chunk[0].rating}) \u2192 ${destLabel(dest)}` : `${chunk.length} \u5F35\u5361 \u2192 ${destLabel(dest)}`;
          tasks.push({
            label,
            run: async () => {
              const res = await bridge.moveItemsBatch(chunk, dest);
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
            }
          });
        }
      }
    } else {
      for (const entry of actionable) {
        const dest = entry.action;
        tasks.push({
          label: `${entry.item.name} (${entry.item.rating}) \u2192 ${destLabel(dest)}`,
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
          }
        });
      }
    }
    const { aborted } = await queue.runBatch(tasks, onProgress);
    return { movedToStorage, movedToClub, movedToTransfer, movedIds, failed, aborted, lastError };
  }

  // src/core/sbcSolverStreamlined.ts
  function isEligibleForStreamlined(item, challenge) {
    if (challenge.minRating !== void 0 && item.rating < challenge.minRating) return false;
    if (challenge.maxRating !== void 0 && item.rating > challenge.maxRating) return false;
    if (challenge.allowedQualities && challenge.allowedQualities.length > 0 && !challenge.allowedQualities.includes(item.quality)) {
      return false;
    }
    if (challenge.leagueIds && challenge.leagueIds.length > 0 && !challenge.leagueIds.includes(item.leagueId)) {
      return false;
    }
    if (challenge.nationIds && challenge.nationIds.length > 0 && !challenge.nationIds.includes(item.nationId)) {
      return false;
    }
    return true;
  }
  function solveStreamlinedSBC(challenge, candidatePool, lockManager, settings, activeSquadIds, mode = "complete", objective = "min_cost") {
    const start = Date.now();
    const warnings = [];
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
        warnings: ["\u6B64 Streamlined SBC \u5DF2\u7D93\u9054\u6A19\uFF01"],
        elapsedMs: Date.now() - start
      };
    }
    const seenItemIds = /* @__PURE__ */ new Set();
    const scoredPool = [];
    for (const item of candidatePool) {
      if (item.isTransferList) continue;
      if (seenItemIds.has(item.id)) continue;
      seenItemIds.add(item.id);
      if (!isEligibleForStreamlined(item, challenge)) continue;
      if (getProtectionReason(item, settings.protection, lockManager, activeSquadIds)) {
        continue;
      }
      if (mode === "duplicates_only") {
        const isDupCandidate = !item.isTradeable && (item.isDuplicate || item.isStorage);
        if (!isDupCandidate) continue;
      }
      const score = calcStreamlinedItemScore(item);
      const coinPrice = getRawCoinPrice(item);
      const effCost = objective === "transfer_first" ? computeEffectiveSolverCost(item, settings, "transfer_first") : objective === "min_overshoot" ? computeEffectiveSolverCost(item, settings, "min_streamlined_score") : computeEffectiveSolverCost(item, settings);
      scoredPool.push({
        item,
        score,
        effCost,
        coinPrice,
        ratio: effCost / Math.max(1, score)
      });
    }
    if (scoredPool.length === 0) {
      warnings.push(
        mode === "duplicates_only" ? "\u66AB\u7121\u7B26\u5408\u689D\u4EF6\u5605\u4E0D\u53EF\u4EA4\u6613\u91CD\u8907\u5361\uFF0FSBC \u5009\u5EAB\u5361" : "\u66AB\u7121\u7B26\u5408\u689D\u4EF6\u5605\u975E\u4FDD\u8B77\u7403\u54E1"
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
        elapsedMs: Date.now() - start
      };
    }
    let chosen = [];
    if (mode === "duplicates_only") {
      scoredPool.sort((a, b) => a.ratio - b.ratio || a.score - b.score);
      let acc = 0;
      for (const entry of scoredPool) {
        if (chosen.length >= maxBatch) break;
        if (acc >= remainingScore) break;
        chosen.push(entry);
        acc += entry.score;
      }
    } else {
      const bucketSize = Math.max(1, Math.ceil(remainingScore / 350));
      const targetBuckets = Math.ceil(remainingScore / bucketSize);
      const maxScoreLimit = targetBuckets + Math.max(20, Math.ceil(targetBuckets * 0.2));
      if (targetBuckets <= 400 && scoredPool.length <= 220) {
        const INF = 1e15;
        const dp = new Array(maxScoreLimit + 1).fill(INF);
        const countUsed = new Array(maxScoreLimit + 1).fill(0);
        const parent = new Array(
          maxScoreLimit + 1
        ).fill(null);
        dp[0] = 0;
        scoredPool.sort((a, b) => a.ratio - b.ratio);
        for (let i = 0; i < scoredPool.length; i++) {
          const entry = scoredPool[i];
          const w = Math.max(1, Math.round(entry.score / bucketSize));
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
        let bestBucket = -1;
        let bestObj = INF;
        const overshootWeight = objective === "min_overshoot" ? 400 : 0.8;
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
          const pickedIndices = /* @__PURE__ */ new Set();
          let cur = bestBucket;
          let safety = 0;
          while (cur > 0 && parent[cur] && safety++ < maxBatch + 5) {
            const step = parent[cur];
            if (!pickedIndices.has(step.itemIdx)) {
              pickedIndices.add(step.itemIdx);
              chosen.push(scoredPool[step.itemIdx]);
            }
            cur = step.prev;
          }
        }
      }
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
      let actualSum = chosen.reduce((s, e) => s + e.score, 0);
      if (actualSum < remainingScore && chosen.length < maxBatch) {
        const pickedIds = new Set(chosen.map((e) => e.item.id));
        const extras = scoredPool.filter((e) => !pickedIds.has(e.item.id)).sort((a, b) => a.ratio - b.ratio);
        for (const extra of extras) {
          if (actualSum >= remainingScore || chosen.length >= maxBatch) break;
          chosen.push(extra);
          actualSum += extra.score;
        }
      }
      chosen.sort((a, b) => b.effCost - a.effCost || a.score - b.score);
      actualSum = chosen.reduce((s, e) => s + e.score, 0);
      const trimmed = [];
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
        mode === "duplicates_only" ? `\u91CD\u8907\u5361\u53EF\u5148\u884C\u90E8\u5206\u63D0\u4EA4 +${addedScore} \u5206\uFF08\u9032\u5EA6 ${newTotalScore}/${challenge.targetScore}\uFF09` : `\u76EE\u524D\u53EF\u7528\u7403\u54E1\u6700\u9AD8\u53EF\u88DC +${addedScore} \u5206\uFF0C\u8DDD\u96E2\u76EE\u6A19\u4EF2\u5DEE ${challenge.targetScore - newTotalScore} \u5206\uFF08\u652F\u63F4\u90E8\u5206\u63D0\u4EA4\uFF09`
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
      elapsedMs: Date.now() - start
    };
  }
  var yieldTick = () => new Promise((r) => setTimeout(r, 0));
  async function solveStreamlinedSBCPlansAsync(challenge, candidatePool, lockManager, settings, activeSquadIds, onProgress) {
    const start = Date.now();
    const defaultPlanId = settings.defaultSbcPlan ?? "min_streamlined_cost";
    const rawSpecs = [
      {
        id: "min_streamlined_cost",
        name: "\u6700\u5E73 Streamlined \u6210\u672C",
        badge: "MIN",
        description: "\u56B4\u683C\u58D3\u4F4E\u5206\u6578\u6EA2\u51FA\u8207\u5BE6\u969B Streamlined \u5206\u503C\u6D88\u8017\uFF0C\u76E1\u91CF\u5514\u6D6A\u8CBB\u6BCF\u4E00\u5206",
        filter: () => true,
        overrideSettings: (b) => ({ ...b, protection: { ...b.protection } }),
        objective: "min_overshoot"
      },
      {
        id: "balanced",
        name: "\u7D9C\u5408\u6700\u512A",
        badge: "BAL",
        description: "\u512A\u5148\u6D88\u8017\u300C\u8F49\u6703\u540D\u55AE\u6709\u540C\u5361\u300D\u5605\u7403\u6703\u5361\u3001\u91CD\u8907\u5361\u8207 SBC \u5009\u5EAB\uFF08\u4E0D\u52D5\u8F49\u6703\u540D\u55AE\uFF09\uFF0C\u6700\u4F4E\u7D9C\u5408\u6210\u672C\u9054\u6A19",
        filter: () => true,
        overrideSettings: (b) => ({ ...b, protection: { ...b.protection } }),
        objective: "min_cost"
      },
      {
        id: "transfer_first",
        name: "\u512A\u5148\u6E05\u8F49\u6703",
        badge: "TL",
        description: "\u6700\u9AD8\u512A\u5148\u7D1A\u6D88\u8017\u7403\u6703\u5167\u300C\u8F49\u6703\u540D\u55AE\u6709\u540C\u5361\u300D\u5605\u7403\u54E1\uFF0C\u63D0\u4EA4\u5F8C\u518D\u5C07\u8F49\u6703\u540C\u5361\u9001\u8FD4\u7403\u6703\u9A30\u51FA\u540D\u55AE\u4F4D",
        filter: () => true,
        overrideSettings: (b) => ({
          ...b,
          preferTransferList: true,
          protection: { ...b.protection, untradeableOnly: false }
        }),
        objective: "transfer_first"
      },
      {
        id: "storage_only",
        name: "\u5168 SBC \u5009\u5EAB",
        badge: "STO",
        description: "\u53EA\u7528 SBC Storage \u5009\u5EAB\u5361\uFF08\u9054\u6A19\u6216\u5148\u884C\u90E8\u5206\u9032\u5EA6\uFF09",
        filter: (p) => p.isStorage,
        overrideSettings: (b) => ({ ...b, protection: { ...b.protection } }),
        objective: "min_cost"
      },
      {
        id: "no_storage",
        name: "\u7121 SBC \u5009\u5EAB",
        badge: "CLUB",
        description: "\u5B8C\u5168\u5514\u52D5 SBC \u5009\u5EAB\uFF0C\u53EA\u7528\u7403\u6703\uFF0F\u672A\u5206\u914D\u5361",
        filter: (p) => !p.isStorage,
        overrideSettings: (b) => ({ ...b, protection: { ...b.protection } }),
        objective: "min_cost"
      },
      {
        id: "untradeable_only",
        name: "\u5168\u4E0D\u53EF\u4EA4\u6613",
        badge: "UT",
        description: "\u53EA\u7528 Untradeable \u4E0D\u53EF\u4EA4\u6613\u5361\uFF0C\u96F6\u53EF\u4EA4\u6613\u91D1\u5E63\u6D88\u8017",
        filter: (p) => !p.isTradeable,
        overrideSettings: (b) => ({
          ...b,
          protection: { ...b.protection, untradeableOnly: true }
        }),
        objective: "min_cost"
      },
      {
        id: "tradeable_only",
        name: "\u5168\u53EF\u4EA4\u6613",
        badge: "TRD",
        description: "\u53EA\u7528\u7403\u6703\u5167 Tradeable \u53EF\u4EA4\u6613\u5361\uFF08\u512A\u5148\u91CB\u653E\u8F49\u6703\u540D\u55AE\u540C\u5361\uFF09\uFF0C\u4FDD\u7559\u6240\u6709\u4E0D\u53EF\u4EA4\u6613\u5361",
        filter: (p) => p.isTradeable,
        overrideSettings: (b) => ({
          ...b,
          protection: { ...b.protection, untradeableOnly: false }
        }),
        objective: "min_cost"
      }
    ];
    const defaultSpec = rawSpecs.find((s) => s.id === defaultPlanId);
    const specs = defaultSpec ? [defaultSpec, ...rawSpecs.filter((s) => s.id !== defaultPlanId)] : rawSpecs;
    const plans = [];
    for (let i = 0; i < specs.length; i++) {
      const spec = specs[i];
      onProgress?.({
        phase: "searching",
        restart: i + 1,
        totalRestarts: specs.length,
        percent: Math.round(15 + i / specs.length * 80),
        elapsedMs: Date.now() - start,
        message: `\u6B63\u5728\u8A08\u7B97 Streamlined \u65B9\u6848 (${i + 1}/${specs.length})\uFF1A${spec.name}...`
      });
      await yieldTick();
      const filteredPool = candidatePool.filter(spec.filter);
      const result = solveStreamlinedSBC(
        challenge,
        filteredPool,
        lockManager,
        spec.overrideSettings(settings),
        activeSquadIds,
        "complete",
        spec.objective
      );
      plans.push({
        id: spec.id,
        name: spec.name,
        badge: spec.badge,
        description: spec.description,
        result
      });
    }
    const minPlan = plans.find((p) => p.id === "min_streamlined_cost");
    if (minPlan) {
      for (const other of plans) {
        if (other === minPlan || !other.result.success) continue;
        const otherBetter = !minPlan.result.success || other.result.overshoot < minPlan.result.overshoot || other.result.overshoot === minPlan.result.overshoot && other.result.totalCoinValue < minPlan.result.totalCoinValue;
        if (otherBetter) {
          minPlan.result = buildStreamlinedResultFromItems(
            challenge,
            other.result.selectedItems,
            settings,
            "min_streamlined_cost",
            minPlan.result.elapsedMs
          );
        }
      }
    }
    const validCount = plans.filter((p) => p.result.success).length;
    onProgress?.({
      phase: "done",
      percent: 100,
      bestValid: validCount > 0,
      elapsedMs: Date.now() - start,
      message: `Streamlined \u591A\u65B9\u6848\u5B8C\u6210\uFF1A${validCount}/${plans.length} \u500B\u65B9\u6848\u9054\u6A19`
    });
    return plans;
  }
  function getStreamlinedPlanPolicy(planId, baseSettings) {
    switch (planId) {
      case "transfer_first":
        return {
          filter: () => true,
          effectiveSettings: {
            ...baseSettings,
            preferTransferList: true,
            protection: { ...baseSettings.protection, untradeableOnly: false }
          },
          objective: "transfer_first"
        };
      case "storage_only":
        return { filter: (p) => p.isStorage, effectiveSettings: baseSettings, objective: "min_cost" };
      case "no_storage":
        return { filter: (p) => !p.isStorage, effectiveSettings: baseSettings, objective: "min_cost" };
      case "untradeable_only":
        return {
          filter: (p) => !p.isTradeable,
          effectiveSettings: {
            ...baseSettings,
            protection: { ...baseSettings.protection, untradeableOnly: true }
          },
          objective: "min_cost"
        };
      case "tradeable_only":
        return {
          filter: (p) => p.isTradeable,
          effectiveSettings: {
            ...baseSettings,
            protection: { ...baseSettings.protection, untradeableOnly: false }
          },
          objective: "min_cost"
        };
      case "min_streamlined_cost":
        return { filter: () => true, effectiveSettings: baseSettings, objective: "min_overshoot" };
      default:
        return { filter: () => true, effectiveSettings: baseSettings, objective: "min_cost" };
    }
  }
  function buildStreamlinedResultFromItems(challenge, selectedItems, settings, planId = "balanced", elapsedMs = 0) {
    const { effectiveSettings, objective } = getStreamlinedPlanPolicy(planId, settings);
    const addedScore = selectedItems.reduce((s, p) => s + calcStreamlinedItemScore(p), 0);
    const newTotalScore = challenge.currentScore + addedScore;
    const hitTarget = newTotalScore >= challenge.targetScore;
    const overshoot = hitTarget ? newTotalScore - challenge.targetScore : 0;
    const totalCoinValue = selectedItems.reduce((s, p) => s + getRawCoinPrice(p), 0);
    const totalEffectiveCost = selectedItems.reduce((s, p) => {
      const score = calcStreamlinedItemScore(p);
      const coinPrice = getRawCoinPrice(p);
      return s + (objective === "min_overshoot" ? Math.max(1, Math.round(coinPrice * 0.9 + score * 2)) : computeEffectiveSolverCost(p, effectiveSettings));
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
      warnings: hitTarget ? [] : [`\u8DDD\u96E2\u76EE\u6A19\u4EF2\u5DEE ${challenge.targetScore - newTotalScore} \u5206\uFF08\u652F\u63F4\u90E8\u5206\u63D0\u4EA4\uFF09`],
      elapsedMs
    };
  }
  function findStreamlinedItemReplacements(challenge, selectedItems, itemIndex, candidatePool, lockManager, settings, activeSquadIds, options = {}) {
    const planId = options.planId ?? "balanced";
    const excludedIds = options.excludedIds ?? /* @__PURE__ */ new Set();
    const limit = Math.max(1, options.limit ?? 12);
    if (itemIndex < 0 || itemIndex >= selectedItems.length) return [];
    const { filter, effectiveSettings, objective } = getStreamlinedPlanPolicy(planId, settings);
    const currentItem = selectedItems[itemIndex];
    const baseAddedWithoutTarget = selectedItems.reduce(
      (s, p, idx) => idx === itemIndex ? s : s + calcStreamlinedItemScore(p),
      0
    );
    const currentTotal = challenge.currentScore + baseAddedWithoutTarget + calcStreamlinedItemScore(currentItem);
    const currentlyMeetsTarget = currentTotal >= challenge.targetScore;
    const usedItemIds = new Set(selectedItems.map((p) => p.id));
    const seenCandidateIds = /* @__PURE__ */ new Set();
    const ranked = [];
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
      const effectiveCost = objective === "min_overshoot" ? Math.max(1, Math.round(coinValue * 0.9 + candScore * 2)) : computeEffectiveSolverCost(cand, effectiveSettings);
      ranked.push({
        skipped: excludedIds.has(cand.id),
        candidate: {
          player: cand,
          addedScore,
          newTotalScore,
          overshoot,
          coinValue,
          effectiveCost,
          meetsTarget
        }
      });
    }
    ranked.sort((a, b) => {
      if (a.skipped !== b.skipped) return a.skipped ? 1 : -1;
      if (a.candidate.meetsTarget !== b.candidate.meetsTarget) {
        return a.candidate.meetsTarget ? -1 : 1;
      }
      if (objective === "min_overshoot" && a.candidate.overshoot !== b.candidate.overshoot) {
        return a.candidate.overshoot - b.candidate.overshoot;
      }
      if (a.candidate.effectiveCost !== b.candidate.effectiveCost) {
        return a.candidate.effectiveCost - b.candidate.effectiveCost;
      }
      return a.candidate.overshoot - b.candidate.overshoot;
    });
    return ranked.slice(0, limit).map((r) => r.candidate);
  }

  // src/ui/appUI.ts
  var STAGE_LABELS = {
    pool: "\u8B80\u5361\u6C60",
    solve: "\u6C42\u89E3\u4E2D",
    save: "\u5BEB\u5165 EA",
    pack: "\u6574\u7406\u4E2D",
    done: "\u5B8C\u6210",
    warning: "\u63D0\u793A",
    error: "\u932F\u8AA4"
  };
  var UI_ICONS = {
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
    monitor: `<svg class="fc27e-ico fc27e-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="2.8" width="12" height="8.2" rx="1.2"/><path d="M5.5 13.4h5M8 11v2.4"/></svg>`
  };
  var SBC_PLAN_CHOICES = [
    { id: "min_streamlined_cost", label: "\u6700\u5E73 Streamlined \u6210\u672C\uFF08\u63A8\u85A6\uFF09" },
    { id: "balanced", label: "\u7D9C\u5408\u6700\u512A" },
    { id: "transfer_first", label: "\u512A\u5148\u6E05\u8F49\u6703" },
    { id: "storage_only", label: "\u5168 SBC \u5009\u5EAB" },
    { id: "no_storage", label: "\u7121 SBC \u5009\u5EAB" },
    { id: "untradeable_only", label: "\u5168\u4E0D\u53EF\u4EA4\u6613" },
    { id: "tradeable_only", label: "\u5168\u53EF\u4EA4\u6613" }
  ];
  function renderPlanIcon(planId) {
    switch (planId) {
      case "min_streamlined_cost":
        return UI_ICONS.diamond;
      case "balanced":
        return UI_ICONS.trophy;
      case "transfer_first":
        return UI_ICONS.upload;
      case "storage_only":
        return UI_ICONS.archive;
      case "no_storage":
        return UI_ICONS.home;
      case "untradeable_only":
        return UI_ICONS.ban;
      case "tradeable_only":
        return UI_ICONS.coin;
      default:
        return UI_ICONS.bolt;
    }
  }
  var SETTINGS_LS_KEY = "fc27_enhancer_settings_v1";
  var DEFAULT_AUTO_REFRESH_TIMINGS = {
    sbcSubmitMs: 1200,
    packOpenMs: 1400,
    itemMoveMs: 1400,
    minGapMs: 4500
  };
  var AppUI = class {
    constructor(deps) {
      this.deps = deps;
      __publicField(this, "fab", null);
      __publicField(this, "drawer", null);
      __publicField(this, "nativeNavBtn", null);
      __publicField(this, "nativeNavClickHandler", null);
      __publicField(this, "isNativeWorkspaceMode", false);
      __publicField(this, "softbanTracker");
      __publicField(this, "sbcHubPrefs");
      __publicField(this, "liveDecimalRating", null);
      __publicField(this, "inlineBindOpen", false);
      __publicField(this, "pendingReturnTlDefIds", /* @__PURE__ */ new Set());
      __publicField(this, "postSubmitTlTimer", null);
      __publicField(this, "toastTimer", null);
      __publicField(this, "elapsedTimer", null);
      __publicField(this, "liveFadeTimer", null);
      __publicField(this, "autoRefreshTimer", null);
      __publicField(this, "cardsByDefId", /* @__PURE__ */ new Map());
      __publicField(this, "detailsByDefId", /* @__PURE__ */ new Map());
      __publicField(this, "lastNavTabBar", null);
      __publicField(this, "lastNavViewportKey", "");
      __publicField(this, "autoRefreshTimings");
      __publicField(this, "connectionStatus");
      __publicField(this, "mounted", false);
      __publicField(this, "activeTab", "sbc");
      __publicField(this, "isOpen", false);
      __publicField(this, "busy", false);
      __publicField(this, "autoRefreshInFlight", false);
      __publicField(this, "lastPoolRefreshAt", 0);
      __publicField(this, "lastPoolCount", null);
      __publicField(this, "poolStale", false);
      __publicField(this, "solvedChallengeId", null);
      __publicField(this, "lastTradResult", null);
      __publicField(this, "lastStreamResult", null);
      __publicField(this, "tradPlans", []);
      __publicField(this, "streamPlans", []);
      __publicField(this, "selectedPlanId", "min_streamlined_cost");
      __publicField(this, "lastSolvePool", []);
      __publicField(this, "lastSolveActiveIds", /* @__PURE__ */ new Set());
      __publicField(this, "slotSwapHistory", /* @__PURE__ */ new Map());
      __publicField(this, "excludedSwapIds", /* @__PURE__ */ new Set());
      __publicField(this, "openSwapPickerSlot", null);
      __publicField(this, "statusText", "");
      __publicField(this, "keyHandler", null);
      __publicField(this, "resizeHandler", null);
      __publicField(this, "packBarCaptureHandler", null);
      __publicField(this, "lastPackBarAct", "");
      __publicField(this, "lastPackBarEventType", "");
      __publicField(this, "lastPackBarActAt", 0);
      __publicField(this, "lastNavToggleAt", 0);
      __publicField(this, "lastNavToggleEventType", "");
      __publicField(this, "unsubscribeLock", null);
      __publicField(this, "unsubscribePrices", null);
      __publicField(this, "unsubscribeMeta", null);
      __publicField(this, "unsubscribeSbcCommunity", null);
      __publicField(this, "unsubscribeSoftban", null);
      __publicField(this, "unsubscribeSbcHub", null);
      __publicField(this, "unsubscribeTemplates", null);
      __publicField(this, "decoratedCards", /* @__PURE__ */ new WeakMap());
      __publicField(this, "decoratedSbcTiles", /* @__PURE__ */ new WeakMap());
      __publicField(this, "decoratedSbcTileMeta", /* @__PURE__ */ new WeakMap());
      __publicField(this, "decoratedDetailPanels", /* @__PURE__ */ new WeakMap());
      __publicField(this, "fodderRarityFilter", "standard_gsb");
      __publicField(this, "lockSearch", "");
      __publicField(this, "liveStatus", {
        visible: false,
        active: false,
        stage: "done",
        message: "",
        percent: null,
        startedAt: 0
      });
      __publicField(this, "handleInventoryProgress", (p) => {
        if (p.fromCache) return;
        const percentMap = {
          storage: 15,
          unassigned: 28,
          transfer: 40,
          club: null,
          // indeterminate while paginating club pages
          done: 100,
          stopped: 100
        };
        this.setLiveStatus({
          active: p.phase !== "done" && p.phase !== "stopped",
          stage: p.phase === "stopped" ? "warning" : "pool",
          message: p.message,
          percent: percentMap[p.phase]
        });
      });
      this.autoRefreshTimings = {
        ...DEFAULT_AUTO_REFRESH_TIMINGS,
        ...deps.autoRefreshTimings ?? {}
      };
      this.connectionStatus = deps.initialConnectionStatus ?? (deps.bridge.isMock ? "sandbox" : "live");
      this.softbanTracker = deps.softbanTracker ?? new SoftbanTracker(false);
      this.sbcHubPrefs = deps.sbcHubPrefs ?? new SBCHubPreferencesStore(false);
    }
    getConnectionStatus() {
      return this.connectionStatus;
    }
    setConnectionStatus(status) {
      if (this.connectionStatus === status && this.fab?.dataset.connectionStatus === status) {
        return;
      }
      this.connectionStatus = status;
      this.applyConnectionStatusDom();
    }
    isDrawerOpen() {
      return this.isOpen;
    }
    isNativeWorkspaceOpen() {
      return this.isOpen && this.isNativeWorkspaceMode;
    }
    applyConnectionStatusDom() {
      const status = this.connectionStatus;
      if (this.fab) {
        this.fab.classList.remove("is-live", "is-sandbox", "is-disconnected");
        this.fab.classList.add(`is-${status}`);
        this.fab.dataset.connectionStatus = status;
        this.fab.title = status === "live" ? "FC 27 Companion Enhancer \xB7 \u{1F7E2} \u5DF2\u9023\u7DDA\u81F3 FC 27 Web App\uFF08LIVE EA\uFF09" : status === "sandbox" ? "FC 27 Companion Enhancer \xB7 \u{1F7E0} Sandbox \u6A21\u64EC\u6A21\u5F0F\uFF08\u672A\u9023\u7DDA\u81F3 FC 27\uFF09" : "FC 27 Companion Enhancer \xB7 \u{1F7E0} \u672A\u9023\u7DDA\u81F3 FC 27\uFF08\u7B49\u5F85\u767B\u5165\u6216\u91CD\u9023\uFF09";
      }
      if (this.nativeNavBtn) {
        this.nativeNavBtn.classList.toggle("is-live", status === "live");
        this.nativeNavBtn.dataset.connectionStatus = status;
      }
      if (this.drawer) {
        const modeBadge = this.drawer.querySelector(".fc27e-mode-badge");
        if (modeBadge) {
          modeBadge.classList.toggle("is-mock", status !== "live");
          modeBadge.textContent = status === "live" ? "LIVE EA" : status === "sandbox" ? "SANDBOX" : "\u672A\u9023\u7DDA";
        }
      }
    }
    toggleNativeNav(eventType) {
      const now = Date.now();
      if (now - this.lastNavToggleAt < 350 && this.lastNavToggleEventType !== "" && this.lastNavToggleEventType !== eventType) {
        return;
      }
      this.lastNavToggleAt = now;
      this.lastNavToggleEventType = eventType;
      if (this.isOpen) {
        this.closeDrawer();
      } else {
        this.openDrawer(void 0, true);
      }
    }
    /**
     * Idempotently mounts or removes the EA-native left navigation item inside `.ut-tab-bar`.
     * When mounted, the floating FAB shrinks to backup mode and automatically hides when
     * `hideFabWhenNativeNav` is enabled so no floating corner widget clutters the screen.
     */
    syncNativeNav() {
      if (typeof document === "undefined" || !this.mounted) return;
      const tabBar = document.querySelector("nav.ut-tab-bar, .ut-tab-bar");
      if (!this.deps.settings.enableNativeNav || !tabBar) {
        document.querySelectorAll(".fc27e-nav-btn").forEach((el) => el.remove());
        this.nativeNavBtn = null;
        this.lastNavTabBar = null;
        this.lastNavViewportKey = "";
        this.fab?.classList.remove("is-backup", "is-hidden-native");
        if (this.isNativeWorkspaceMode) {
          this.isNativeWorkspaceMode = false;
          this.drawer?.classList.remove("is-native-workspace");
        }
        return;
      }
      let navBtn = tabBar.querySelector(".fc27e-nav-btn");
      if (!navBtn) {
        navBtn = document.createElement("button");
        navBtn.type = "button";
        navBtn.className = "ut-tab-bar-item fc27e-nav-btn";
        navBtn.dataset.el = "fc27e-native-nav";
        navBtn.title = "FC 27 Companion Enhancer\uFF08\u9EDE\u64CA\u5C55\u958B\uFF0F\u6536\u5408\u9762\u677F\uFF09";
        navBtn.innerHTML = `<span class="fc27e-nav-icon">${UI_ICONS.navLogo}<span class="fc27e-nav-dot"></span></span><span>FC27</span>`;
        for (const evName of ["pointerdown", "mousedown", "touchstart"]) {
          navBtn.addEventListener(evName, (e) => {
            e.stopPropagation();
          });
        }
        navBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.toggleNativeNav("click");
        });
        tabBar.appendChild(navBtn);
      }
      this.nativeNavBtn = navBtn;
      navBtn.classList.toggle("is-active", this.isOpen);
      this.fab?.classList.add("is-backup");
      this.fab?.classList.toggle("is-hidden-native", Boolean(this.deps.settings.hideFabWhenNativeNav));
      if (this.drawer) {
        const vpKey = typeof window !== "undefined" ? `${window.innerWidth}x${window.innerHeight}` : "0x0";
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
            this.drawer.style.setProperty("--fc27e-nav-offset", "0px");
            this.drawer.style.setProperty("--fc27e-nav-bottom", `${Math.round(rect.height)}px`);
          } else {
            const offset = rect && rect.width >= 48 && rect.width <= 160 ? Math.round(rect.width) : 76;
            this.drawer.style.setProperty("--fc27e-nav-offset", `${offset}px`);
            this.drawer.style.setProperty("--fc27e-nav-bottom", "0px");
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
    async syncNativeHeaderSbcActions(opts) {
      if (typeof document === "undefined" || !this.mounted) return;
      if (!this.deps.settings.enableHeaderSbcActions) {
        document.querySelectorAll(".fc27e-header-sbc-actions").forEach((el) => el.remove());
        return;
      }
      const isOnSbcScreen = Boolean(
        document.querySelector(
          '.ut-sbc-squad-split-view, .ut-sbc-challenge-requirements-view, .ut-one-click-sbc-work-area-view, .ut-one-click-sbc-view, .ut-streamlined-sbc-view, .fc27e-inline-sbc-bar, [data-fc27e-sbc-screen="1"]'
        )
      );
      if (!isOnSbcScreen) {
        if (document.querySelector(".fc27e-header-sbc-actions")) {
          document.querySelectorAll(".fc27e-header-sbc-actions").forEach((el) => el.remove());
        }
        return;
      }
      const navBars = Array.from(
        document.querySelectorAll(".ut-navigation-bar-view")
      ).filter((el) => !el.closest?.("#fc27e-drawer"));
      if (navBars.length === 0) return;
      const targetNavBar = navBars.length === 1 ? navBars[0] : navBars.find((el) => {
        const st = typeof getComputedStyle === "function" ? getComputedStyle(el) : null;
        return !st || st.display !== "none" && st.visibility !== "hidden";
      }) ?? navBars[0];
      if (!targetNavBar) return;
      document.querySelectorAll(".fc27e-header-sbc-actions").forEach((el) => {
        if (el.parentElement !== targetNavBar) el.remove();
      });
      let strip = targetNavBar.querySelector(":scope > .fc27e-header-sbc-actions");
      const freshlyCreated = !strip;
      if (!strip) {
        strip = document.createElement("div");
        strip.className = "fc27e-header-sbc-actions";
        strip.innerHTML = `
        <button type="button" class="fc27e-hdr-btn is-primary" data-hdr-act="solve" title="\u667A\u80FD\u4E00\u9375\u6C42\u89E3\u4E26\u586B\u5165\u9663\u5BB9 (Alt+S)">${UI_ICONS.bolt}<span>\u4E00\u9375\u586B\u9663</span></button>
        <button type="button" class="fc27e-hdr-btn" data-hdr-act="dups" title="\u53EA\u4F7F\u7528\u91CD\u8907\u5361\uFF0FSBC \u5009\u5EAB\u586B\u5165">${UI_ICONS.layers}<span>\u91CD\u8907\u5361</span></button>
        <button type="button" class="fc27e-hdr-btn" data-hdr-act="tpl" title="\u5957\u7528\u5DF2\u7D81\u5B9A\u6216\u5E38\u7528\u6A21\u677F (Alt+T)">${UI_ICONS.doc}<span data-hdr-el="tpl-label">\u6A21\u677F</span></button>
        <button type="button" class="fc27e-hdr-btn is-success" data-hdr-act="return-tl" style="display:none;" title="\u5C07\u525B\u63D0\u4EA4 SBC \u91CB\u653E\u5605\u8F49\u6703\u540D\u55AE\u540C\u5361\u9001\u8FD4\u7403\u6703">${UI_ICONS.inbox}<span data-hdr-el="return-tl-label">\u9001\u8FD4TL</span></button>
        <span class="fc27e-hdr-divider" aria-hidden="true"></span>
        <button type="button" class="fc27e-hdr-btn is-icon-only" data-hdr-act="clear" title="\u6E05\u7A7A\u76EE\u524D SBC \u9663\u5BB9" aria-label="\u6E05\u7A7A\u9663\u5BB9">${UI_ICONS.trash}</button>
        <button type="button" class="fc27e-hdr-btn is-icon-only" data-hdr-act="open" title="\u6253\u958B FC 27 \u5DE5\u5177\u9762\u677F (Alt+P)" aria-label="\u6253\u958B\u5DE5\u5177\u9762\u677F">${UI_ICONS.sliders}</button>
      `;
        for (const evName of ["mousedown", "pointerdown", "click"]) {
          strip.addEventListener(evName, (e) => e.stopPropagation());
        }
        strip.querySelector('[data-hdr-act="solve"]')?.addEventListener("click", () => {
          void this.handleSolveCurrent("complete");
        });
        strip.querySelector('[data-hdr-act="dups"]')?.addEventListener("click", () => {
          void this.handleSolveCurrent("duplicates_only");
        });
        strip.querySelector('[data-hdr-act="tpl"]')?.addEventListener("click", async () => {
          const challenge = await this.deps.bridge.getCurrentChallenge();
          const bound = challenge ? this.deps.templateStore.getBoundTemplate(challenge) : null;
          if (bound) {
            await this.handleApplyTemplate(bound);
          } else {
            this.openDrawer("templates");
          }
        });
        strip.querySelector('[data-hdr-act="return-tl"]')?.addEventListener("click", () => {
          void this.handleReturnUnblockedTransferToClub();
        });
        strip.querySelector('[data-hdr-act="clear"]')?.addEventListener("click", () => {
          void this.handleClearCurrent();
        });
        strip.querySelector('[data-hdr-act="open"]')?.addEventListener("click", () => {
          this.openDrawer("sbc");
        });
        targetNavBar.appendChild(strip);
      }
      if (!opts?.lightweight || freshlyCreated) {
        const challenge = await this.deps.bridge.getCurrentChallenge();
        if (!this.mounted || typeof document === "undefined") return;
        const boundTpl = challenge ? this.deps.templateStore.getBoundTemplate(challenge) : null;
        const tplBtn = strip.querySelector('[data-hdr-act="tpl"]');
        const tplLabel = strip.querySelector('[data-hdr-el="tpl-label"]');
        if (tplBtn && tplLabel) {
          if (boundTpl) {
            const shortName = boundTpl.name.length > 9 ? `${boundTpl.name.slice(0, 9)}\u2026` : boundTpl.name;
            tplLabel.textContent = shortName;
            tplBtn.title = `\u5DF2\u7D81\u5B9A\u6A21\u677F\u300C${boundTpl.name}\u300D\u2014 \u9EDE\u64CA\u6216 Alt+T \u7ACB\u5373\u5957\u7528`;
            tplBtn.dataset.boundTplId = boundTpl.id;
          } else {
            tplLabel.textContent = "\u6A21\u677F";
            tplBtn.title = "\u6253\u958B\u689D\u4EF6\u6A21\u677F\uFF08\u6216 Alt+T \u5957\u7528\uFF09";
            delete tplBtn.dataset.boundTplId;
          }
        }
      }
      const returnTlBtn = strip.querySelector('[data-hdr-act="return-tl"]');
      const returnTlLabel = strip.querySelector('[data-hdr-el="return-tl-label"]');
      if (returnTlBtn && returnTlLabel) {
        const pendingCount = this.pendingReturnTlDefIds.size;
        if (pendingCount > 0) {
          returnTlBtn.style.display = "";
          returnTlLabel.textContent = `\u9001\u8FD4TL (${pendingCount})`;
          returnTlBtn.disabled = this.busy;
        } else {
          returnTlBtn.style.display = "none";
        }
      }
      const solveBtn = strip.querySelector('[data-hdr-act="solve"]');
      const dupsBtn = strip.querySelector('[data-hdr-act="dups"]');
      if (solveBtn) solveBtn.disabled = this.busy;
      if (dupsBtn) dupsBtn.disabled = this.busy;
    }
    /**
     * Appends a subtle native inline decimal rating suffix directly beside EA's SBC pitch Rating value.
     */
    syncNativePitchDecimal(dec) {
      if (typeof document === "undefined") return;
      const ratingHosts = Array.from(
        document.querySelectorAll(
          ".ut-sbc-challenge-requirements-view .rating, .ut-sbc-challenge-requirements-view .squad-rating, .ut-squad-pitch-view .rating-value, [data-fc27e-pitch-rating]"
        )
      );
      if (ratingHosts.length === 0) return;
      for (const host of ratingHosts) {
        if (host.closest?.("#fc27e-drawer") || host.closest?.(".fc27e-inline-sbc-bar")) continue;
        let pill = host.querySelector(":scope > .fc27e-pitch-decimal");
        if (!dec || dec.filledCount === 0) {
          pill?.remove();
          continue;
        }
        if (!pill) {
          pill = document.createElement("span");
          pill.className = "fc27e-pitch-decimal";
          pill.dataset.el = "pitch-decimal";
          host.appendChild(pill);
        }
        const decStr = dec.decimalRating.toFixed(2);
        const gapHtml = dec.pointsToNext > 0 && dec.nextRating <= 99 ? `<small>+${dec.pointsToNext}\u2192${dec.nextRating}</small>` : "";
        pill.innerHTML = `${decStr}${gapHtml ? ` ${gapHtml}` : ""}`;
        pill.title = `EA \u5B98\u65B9\u7CBE\u78BA\u9663\u5BB9\u8A55\u5206\uFF1A${dec.integerRating}\uFF08\u5C0F\u6578 ${decStr} \xB7 \u5DF2\u653E ${dec.filledCount}/11 \u4EBA${dec.pointsToNext > 0 && dec.nextRating <= 99 ? ` \xB7 \u518D\u52A0 ${dec.pointsToNext} \u8A55\u5206\u9EDE\u5347\u81F3 ${dec.nextRating}` : ""}\uFF09`;
        pill.dataset.decimalRating = decStr;
      }
    }
    setAutoRefreshTimings(timings) {
      this.autoRefreshTimings = { ...this.autoRefreshTimings, ...timings };
    }
    dispatchPackBarAction(act, eventType) {
      const now = Date.now();
      if (act !== "abort" && this.lastPackBarAct === act && this.lastPackBarEventType !== eventType && now - this.lastPackBarActAt < 450) {
        return;
      }
      this.lastPackBarAct = act;
      this.lastPackBarEventType = eventType;
      this.lastPackBarActAt = now;
      if (act === "smart-org") {
        void this.handleOrganizeUnassigned("smart_organize");
      } else if (act === "dup-storage") {
        void this.handleOrganizeUnassigned("duplicates_to_storage");
      } else if (act === "abort") {
        this.deps.actionQueue.abort();
      } else if (act === "open-pack") {
        this.openDrawer("pack");
      }
    }
    mount() {
      this.unmount();
      this.mounted = true;
      const fab = document.createElement("button");
      fab.id = "fc27e-fab";
      fab.type = "button";
      fab.innerHTML = `<span class="fc27e-fab-dot"></span>${UI_ICONS.brandMark}<span class="fc27e-fab-label">FC27</span>`;
      this.attachDragAndClick(fab);
      document.body.appendChild(fab);
      this.fab = fab;
      this.applyConnectionStatusDom();
      const drawer = document.createElement("div");
      drawer.id = "fc27e-drawer";
      drawer.setAttribute("role", "dialog");
      drawer.setAttribute("aria-label", "FC 27 Companion Enhancer");
      document.body.appendChild(drawer);
      this.drawer = drawer;
      this.syncNativeNav();
      void this.syncNativeHeaderSbcActions();
      this.nativeNavClickHandler = (e) => {
        if (!this.isOpen) return;
        const target = e.target;
        const navItem = target?.closest?.(".ut-tab-bar-item");
        if (navItem && !navItem.classList.contains("fc27e-nav-btn")) {
          this.closeDrawer();
        }
      };
      document.addEventListener("click", this.nativeNavClickHandler, true);
      this.resizeHandler = () => {
        this.syncNativeNav();
      };
      window.addEventListener("resize", this.resizeHandler, { passive: true });
      window.addEventListener("orientationchange", this.resizeHandler, { passive: true });
      this.unsubscribeLock = this.deps.lockManager.onChange(() => {
        this.redecorateVisibleCards();
        if (this.isOpen && (this.activeTab === "locks" || this.activeTab === "sbc")) {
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
      this.unsubscribeMeta = this.deps.metaRatingService?.onUpdate((definitionId) => {
        this.redecorateCardsByDefId(definitionId);
        this.updateExternalDataStatsDom();
      }) ?? null;
      this.unsubscribeSbcCommunity = this.deps.sbcCommunityService?.onUpdate(() => {
        this.redecorateVisibleCards();
        this.applySBCHubFilters();
        this.updateExternalDataStatsDom();
        void this.syncInlineSBCBarDom();
        if (this.isOpen && this.activeTab === "sbc") {
          const activeEl = document.activeElement;
          const editingInput = activeEl && (activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA");
          if (!editingInput) {
            void this.renderDrawer();
          }
        }
      }) ?? null;
      this.unsubscribeSoftban = this.softbanTracker.onChange(() => {
        this.syncSoftbanDom();
        const st = this.softbanTracker.getStatus();
        if (st.level === "danger") {
          this.showToast(
            `\u26A0\uFE0F Softban \u98A8\u96AA\u8B66\u544A\uFF1A\u904E\u53BB 1 \u5C0F\u6642\u5DF2\u63D0\u4EA4 ${st.lastHourCount} \u6B21 SBC\uFF0824h: ${st.last24hCount}\uFF09\uFF0C\u5EFA\u8B70\u66AB\u505C\u5E7E\u5206\u9418\uFF01`,
            "warning"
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
      this.keyHandler = (e) => {
        if (!this.deps.settings.enableKeyboardShortcuts) return;
        if (!e.altKey) return;
        const target = e.target;
        if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) {
          return;
        }
        const key = e.key.toLowerCase();
        if (key === "p") {
          e.preventDefault();
          this.toggleDrawer();
        } else if (key === "s") {
          e.preventDefault();
          void this.handleSolveCurrent("complete");
        } else if (key === "t") {
          e.preventDefault();
          void this.handleApplyBoundOrDefaultTemplate();
        } else if (key === "d") {
          e.preventDefault();
          void this.handleOrganizeUnassigned("duplicates_to_storage");
        }
      };
      window.addEventListener("keydown", this.keyHandler);
      this.packBarCaptureHandler = (e) => {
        const rawTarget = e.target;
        if (e.type === "pointerup" && typeof e.button === "number" && e.button !== 0) {
          return;
        }
        const navBtn = rawTarget?.closest?.(".fc27e-nav-btn");
        if (navBtn) {
          e.preventDefault();
          e.stopPropagation();
          this.toggleNativeNav(e.type);
          return;
        }
        const btn = rawTarget?.closest?.(".fc27e-inline-pack-bar [data-act]");
        if (!btn) return;
        const act = btn.dataset.act;
        if (!act) return;
        e.preventDefault();
        e.stopPropagation();
        this.dispatchPackBarAction(act, e.type);
      };
      document.addEventListener("pointerup", this.packBarCaptureHandler, true);
      document.addEventListener("touchend", this.packBarCaptureHandler, true);
      document.addEventListener("click", this.packBarCaptureHandler, true);
    }
    unmount() {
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
      this.lastNavViewportKey = "";
      document.getElementById("fc27e-fab")?.remove();
      document.getElementById("fc27e-drawer")?.remove();
      document.querySelectorAll(".fc27e-nav-btn").forEach((el) => el.remove());
      document.querySelectorAll(".fc27e-header-sbc-actions").forEach((el) => el.remove());
      document.querySelectorAll(".fc27e-pitch-decimal").forEach((el) => el.remove());
      document.querySelectorAll(".fc27e-toast").forEach((el) => el.remove());
      document.querySelectorAll(".fc27e-inline-sbc-bar").forEach((el) => el.remove());
      document.querySelectorAll(".fc27e-inline-pack-bar").forEach((el) => el.remove());
      document.querySelectorAll(".fc27e-sbc-tile-badge").forEach((el) => el.remove());
      document.querySelectorAll(".fc27e-sbc-hub-toolbar").forEach((el) => el.remove());
      document.querySelectorAll(".fc27e-detail-bar").forEach((el) => el.remove());
      document.querySelectorAll(".fc27e-sbc-tile-host").forEach((el) => {
        el.classList.remove("fc27e-tile-hidden", "fc27e-tile-fav", "fc27e-tile-is-hidden-marked");
        el.style.order = "";
      });
      if (this.keyHandler) {
        window.removeEventListener("keydown", this.keyHandler);
        this.keyHandler = null;
      }
      if (this.resizeHandler) {
        window.removeEventListener("resize", this.resizeHandler);
        window.removeEventListener("orientationchange", this.resizeHandler);
        this.resizeHandler = null;
      }
      if (this.nativeNavClickHandler) {
        document.removeEventListener("click", this.nativeNavClickHandler, true);
        this.nativeNavClickHandler = null;
      }
      if (this.packBarCaptureHandler) {
        document.removeEventListener("pointerup", this.packBarCaptureHandler, true);
        document.removeEventListener("touchend", this.packBarCaptureHandler, true);
        document.removeEventListener("click", this.packBarCaptureHandler, true);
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
    openDrawer(tab, nativeWorkspace = false) {
      if (tab) this.activeTab = tab;
      if (!this.lastNavViewportKey) {
        this.syncNativeNav();
      }
      this.isOpen = true;
      this.isNativeWorkspaceMode = Boolean(nativeWorkspace && this.nativeNavBtn);
      this.drawer?.classList.add("is-open");
      this.drawer?.classList.toggle("is-native-workspace", this.isNativeWorkspaceMode);
      this.nativeNavBtn?.classList.toggle("is-active", true);
      void this.renderDrawer();
    }
    closeDrawer() {
      this.isOpen = false;
      this.isNativeWorkspaceMode = false;
      this.drawer?.classList.remove("is-open", "is-native-workspace");
      this.nativeNavBtn?.classList.remove("is-active");
    }
    toggleDrawer() {
      if (this.isOpen) this.closeDrawer();
      else this.openDrawer();
    }
    showToast(message, type = "info") {
      document.querySelectorAll(".fc27e-toast").forEach((el) => el.remove());
      const toast = document.createElement("div");
      toast.className = `fc27e-toast is-${type}`;
      toast.textContent = message;
      document.body.appendChild(toast);
      this.deps.bridge.notify(message, type);
      if (this.toastTimer) clearTimeout(this.toastTimer);
      this.toastTimer = setTimeout(() => toast.remove(), 3200);
    }
    setLiveStatus(update) {
      if (this.liveFadeTimer) {
        clearTimeout(this.liveFadeTimer);
        this.liveFadeTimer = null;
      }
      const now = Date.now();
      const startedAt = update.resetTimer || !this.liveStatus.startedAt || !this.liveStatus.active && update.active ? now : this.liveStatus.startedAt;
      this.liveStatus = {
        visible: true,
        active: update.active,
        stage: update.stage,
        message: update.message,
        percent: update.percent === void 0 ? null : update.percent,
        startedAt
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
        this.liveFadeTimer = setTimeout(() => {
          if (!this.liveStatus.active) {
            this.liveStatus.visible = false;
            this.syncLiveStatusDom();
          }
        }, 6e3);
      }
      this.syncLiveStatusDom();
    }
    syncLiveStatusDom() {
      const st = this.liveStatus;
      const elapsedSec = st.startedAt ? ((Date.now() - st.startedAt) / 1e3).toFixed(1) : "0.0";
      const stageText = STAGE_LABELS[st.stage] ?? "";
      const banner = this.drawer?.querySelector("#fc27e-live-status");
      if (banner) {
        banner.className = [
          st.visible ? "is-visible" : "",
          !st.active && st.stage === "done" ? "is-done" : "",
          !st.active && st.stage === "warning" ? "is-warning" : "",
          !st.active && st.stage === "error" ? "is-error" : ""
        ].filter(Boolean).join(" ");
        if (st.visible) {
          const showIndeterminate = st.active && st.percent === null;
          const pct = st.percent !== null ? Math.min(100, Math.max(0, st.percent)) : 100;
          banner.innerHTML = `
          <div class="fc27e-live-status-row">
            <div class="fc27e-live-status-main">
              ${st.active ? '<span class="fc27e-spinner"></span>' : ""}
              <span class="fc27e-live-stage">${stageText}</span>
              <span class="fc27e-live-status-text" title="${st.message}">${st.message}</span>
            </div>
            <span class="fc27e-live-status-time">${elapsedSec}s</span>
          </div>
          ${st.active ? `<div class="fc27e-bar-track" style="height:5px;"><div class="fc27e-bar-fill ${showIndeterminate ? "is-indeterminate" : ""}" style="${showIndeterminate ? "" : `width:${pct}%`}"></div></div>` : ""}
        `;
        }
      }
      if (this.fab) {
        this.fab.classList.toggle("is-busy", st.active);
        const labelEl = this.fab.querySelector(".fc27e-fab-label");
        if (labelEl) {
          labelEl.textContent = st.active ? `\u26A1 ${stageText}...` : "\u26A1 FC27";
        }
      }
      document.querySelectorAll(".fc27e-inline-sbc-bar, .fc27e-inline-pack-bar").forEach((bar) => {
        const pill = bar.querySelector(".fc27e-inline-status");
        if (pill) {
          pill.classList.toggle("is-visible", st.active);
          if (st.active) {
            pill.innerHTML = `<span class="fc27e-spinner"></span><span>${st.message} (${elapsedSec}s)</span>`;
          }
        }
        bar.querySelectorAll(
          'button[data-act="solve"], button[data-act="dups"], button[data-act="smart-org"], button[data-act="dup-storage"]'
        ).forEach((b) => {
          b.disabled = this.busy;
        });
        const abortBtn = bar.querySelector('button[data-act="abort"]');
        if (abortBtn) {
          abortBtn.classList.toggle("is-visible", this.deps.actionQueue.isRunning());
        }
      });
      this.drawer?.querySelectorAll(
        '[data-el="btn-solve"], [data-el="btn-solve-dups"], [data-tpl-apply], [data-swap-slot], [data-swap-stream], [data-pick-slot], [data-pick-stream], [data-exclude-slot]'
      ).forEach((b) => {
        b.disabled = this.busy;
      });
      if (st.active && !this.isOpen) {
        if (this.toastTimer) {
          clearTimeout(this.toastTimer);
          this.toastTimer = null;
        }
        let loadingToast = document.querySelector(".fc27e-toast.is-loading");
        if (!loadingToast) {
          document.querySelectorAll(".fc27e-toast").forEach((el) => el.remove());
          loadingToast = document.createElement("div");
          loadingToast.className = "fc27e-toast is-loading";
          document.body.appendChild(loadingToast);
        }
        loadingToast.innerHTML = `<span class="fc27e-spinner"></span><span>[${stageText}] ${st.message} (${elapsedSec}s)</span>`;
      } else if (!st.active) {
        document.querySelectorAll(".fc27e-toast.is-loading").forEach((el) => el.remove());
      }
    }
    cancelPendingAutoRefresh() {
      if (this.autoRefreshTimer) {
        clearTimeout(this.autoRefreshTimer);
        this.autoRefreshTimer = null;
      }
    }
    collectUnblockedTransferDefIds(event) {
      const unblocked = /* @__PURE__ */ new Set();
      if (event.reason !== "sbc_submit") return unblocked;
      const clubById = /* @__PURE__ */ new Map();
      const knownTlDefIds = /* @__PURE__ */ new Set();
      const inspectItem = (p) => {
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
        for (const p of [
          ...this.lastTradResult?.squad ?? [],
          ...this.lastStreamResult?.selectedItems ?? []
        ]) {
          if (p && !p.isStorage && !p.isUnassigned && !p.isTransferList && p.hasTransferListDuplicate) {
            const defId = p.definitionId || p.id;
            if (defId > 0) unblocked.add(defId);
          }
        }
      }
      return unblocked;
    }
    onPostSubmitUnblockedTransferDuplicates(unblockedDefIds) {
      if (unblockedDefIds.size === 0) return;
      for (const defId of unblockedDefIds) {
        this.pendingReturnTlDefIds.add(defId);
      }
      void this.syncInlineSBCBarDom();
      if (this.deps.settings.autoReturnTransferDuplicatesAfterSubmit) {
        this.schedulePostSubmitTransferReturn();
      } else {
        this.showToast(
          `\u{1F4E5} SBC \u63D0\u4EA4\u5B8C\u6210\uFF1A\u525B\u91CB\u653E ${unblockedDefIds.size} \u4F4D\u8F49\u6703\u540D\u55AE\u540C\u5361\uFF0C\u53EF\u6309\u300C\u8F49\u6703\u540C\u5361\u9001\u8FD4\u7403\u6703\u300D\u4E00\u9375\u6536\u56DE`,
          "info"
        );
      }
    }
    schedulePostSubmitTransferReturn() {
      if (this.postSubmitTlTimer) {
        clearTimeout(this.postSubmitTlTimer);
        this.postSubmitTlTimer = null;
      }
      if (!this.mounted || this.pendingReturnTlDefIds.size === 0) return;
      const delayMs = this.deps.bridge.isMock ? 25 : 900;
      this.postSubmitTlTimer = setTimeout(() => {
        this.postSubmitTlTimer = null;
        if (!this.mounted || this.pendingReturnTlDefIds.size === 0) return;
        if (this.busy) {
          this.postSubmitTlTimer = setTimeout(() => {
            this.postSubmitTlTimer = null;
            if (this.mounted && !this.busy && this.pendingReturnTlDefIds.size > 0) {
              void this.handleReturnUnblockedTransferToClub(void 0, true);
            }
          }, 700);
          return;
        }
        void this.handleReturnUnblockedTransferToClub(void 0, true);
      }, delayMs);
    }
    /**
     * Moves newly-unblocked idle Transfer List duplicate copies back into Club AFTER an SBC is submitted.
     * Only touches idle Transfer List items whose definitionId matches a just-submitted Club card (max 1 per defId)
     * and is verified to no longer exist in Club. Unrelated Transfer List investments stay untouched!
     */
    async handleReturnUnblockedTransferToClub(specificDefIds, isAuto = false) {
      if (this.busy) {
        if (!isAuto) this.showToast("\u6B63\u5728\u8655\u7406\u5176\u4ED6\u64CD\u4F5C\uFF0C\u8ACB\u7A0D\u5019...", "info");
        return { movedCount: 0, message: "busy" };
      }
      const targetDefIds = specificDefIds && specificDefIds.size > 0 ? new Set(specificDefIds) : new Set(this.pendingReturnTlDefIds);
      if (targetDefIds.size === 0) {
        return { movedCount: 0, message: "\u76EE\u524D\u7121\u5F85\u9001\u8FD4\u7403\u6703\u5605\u8F49\u6703\u540C\u5361" };
      }
      this.busy = true;
      this.setLiveStatus({
        active: true,
        stage: "pack",
        message: `\u6B63\u5728\u5C07 SBC \u63D0\u4EA4\u5F8C\u91CB\u653E\u5605\u8F49\u6703\u540D\u55AE\u540C\u5361\u9001\u8FD4\u7403\u6703 (${targetDefIds.size})...`,
        percent: 25,
        resetTimer: true
      });
      try {
        const [transferItems, clubItems] = await Promise.all([
          this.deps.bridge.getTransferPlayers(true),
          this.deps.bridge.getClubPlayers(false)
        ]);
        const clubDefIds = new Set(clubItems.map((c) => c.definitionId || c.id));
        const seenDefIds = /* @__PURE__ */ new Set();
        const toReturn = [];
        for (const item of transferItems) {
          const defId = item.definitionId || item.id;
          if (!targetDefIds.has(defId)) continue;
          if (clubDefIds.has(defId) || seenDefIds.has(defId)) continue;
          seenDefIds.add(defId);
          toReturn.push(item);
        }
        if (toReturn.length === 0) {
          for (const d of targetDefIds) this.pendingReturnTlDefIds.delete(d);
          const msg2 = "\u8F49\u6703\u540D\u55AE\u4E2D\u672A\u6435\u5230\u53EF\u9001\u8FD4\u7403\u6703\u5605\u540C\u5361\uFF08\u53EF\u80FD\u5DF2\u9001\u8FD4\u6216\u5DF2\u639B\u724C\uFF09";
          this.setLiveStatus({ active: false, stage: "done", message: msg2, percent: 100 });
          if (!isAuto) this.showToast(msg2, "info");
          void this.syncInlineSBCBarDom();
          return { movedCount: 0, message: msg2 };
        }
        const movedIds = [];
        const tasks = [
          {
            label: `\u8F49\u6703\u540D\u55AE\u540C\u5361 \u2192 \u7403\u6703 (${toReturn.length} \u4F4D)`,
            run: async () => {
              if (this.deps.bridge.moveItemsBatch) {
                const res = await this.deps.bridge.moveItemsBatch(toReturn, "club");
                if (res.movedIds.length > 0) movedIds.push(...res.movedIds);
              } else {
                for (const it of toReturn) {
                  const res = await this.deps.bridge.moveItem(it, "club");
                  if (res.success && it.id > 0) movedIds.push(it.id);
                }
              }
            }
          }
        ];
        await this.deps.actionQueue.runBatch(tasks);
        const movedIdSet = new Set(movedIds);
        for (const it of toReturn) {
          if (movedIdSet.has(it.id)) {
            this.pendingReturnTlDefIds.delete(it.definitionId || it.id);
          }
        }
        for (const d of targetDefIds) {
          if (!toReturn.some((it) => (it.definitionId || it.id) === d)) {
            this.pendingReturnTlDefIds.delete(d);
          }
        }
        if (movedIds.length > 0) {
          await this.deps.bridge.syncMainView?.({
            movedDestinations: ["transfer", "club"],
            movedIds,
            skipUnassignedFallback: true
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
        const msg = movedIds.length > 0 ? `\u{1F4E5} SBC \u63D0\u4EA4\u5F8C\u5DF2\u81EA\u52D5\u5C07 ${movedIds.length} \u4F4D\u8F49\u6703\u540D\u55AE\u540C\u5361\u9001\u8FD4\u7403\u6703\uFF08\u9A30\u51FA ${movedIds.length} \u500B\u8F49\u6703\u540D\u55AE\u4F4D\uFF09` : "\u672A\u80FD\u5C07\u8F49\u6703\u540C\u5361\u9001\u8FD4\u7403\u6703\uFF08EA \u53EF\u80FD\u4ECD\u5728\u540C\u6B65\u525B\u63D0\u4EA4\u5605 SBC\uFF0C\u8ACB\u7A0D\u5F8C\u6309\u6309\u9215\u91CD\u8A66\uFF09";
        this.setLiveStatus({
          active: false,
          stage: movedIds.length > 0 ? "done" : "warning",
          message: msg,
          percent: 100
        });
        this.showToast(msg, movedIds.length > 0 ? "success" : "warning");
        void this.syncInlineSBCBarDom();
        this.deps.onStateChange?.();
        if (this.isOpen) await this.renderDrawer();
        return { movedCount: movedIds.length, message: msg };
      } catch (err) {
        const msg = `\u8F49\u6703\u540C\u5361\u9001\u8FD4\u7403\u6703\u5931\u6557\uFF1A${String(err)}`;
        this.setLiveStatus({ active: false, stage: "warning", message: msg, percent: 100 });
        this.showToast(msg, "warning");
        void this.syncInlineSBCBarDom();
        return { movedCount: 0, message: msg };
      } finally {
        this.busy = false;
        this.syncLiveStatusDom();
      }
    }
    handlePoolMutated(event) {
      this.slotSwapHistory.clear();
      this.excludedSwapIds.clear();
      this.openSwapPickerSlot = null;
      const unblockedTlDefIds = this.collectUnblockedTransferDefIds(event);
      if (event.reason === "sbc_submit") {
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
      const syncLocalPoolFromSnapshot = () => {
        const snap = this.deps.bridge.getCachedInventorySnapshot?.();
        if (!snap) return false;
        this.deps.priceService.applyPricesToItems(snap);
        this.lastSolvePool = snap.slice();
        this.lastPoolCount = snap.length;
        return true;
      };
      if ((event.reason === "sbc_submit" || event.reason === "item_discard") && event.removedIds && event.removedIds.length > 0 && isWarm) {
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
          const countSuffix = this.lastPoolCount !== null ? ` \xB7 \u5269\u9918 ${this.lastPoolCount} \u5F35` : "";
          const tlReturnHint = event.reason === "sbc_submit" && unblockedTlDefIds.size > 0 ? this.deps.settings.autoReturnTransferDuplicatesAfterSubmit ? ` \xB7 \u5373\u5C07\u81EA\u52D5\u9001\u56DE ${unblockedTlDefIds.size} \u4F4D\u8F49\u6703\u540C\u5361` : ` \xB7 \u53EF\u9001\u56DE ${unblockedTlDefIds.size} \u4F4D\u8F49\u6703\u540C\u5361` : "";
          const msg = event.reason === "sbc_submit" ? `\u2705 SBC \u5DF2\u63D0\u4EA4\uFF1A\u5DF2\u5F9E\u5FEB\u53D6\u6263\u9664 ${idSet.size} \u5F35\u5361${countSuffix}${tlReturnHint}\uFF08\u514D\u91CD\u8B80\u7403\u6703\uFF09` : `\u2705 \u5DF2\u5F9E\u5FEB\u53D6\u6263\u9664 ${idSet.size} \u5F35\u5361${countSuffix}\uFF08\u514D\u91CD\u8B80\u7403\u6703\uFF09`;
          this.setLiveStatus({
            active: false,
            stage: "done",
            message: msg,
            percent: 100,
            resetTimer: true
          });
          if (event.reason === "sbc_submit") {
            this.showToast(msg, "success");
          }
          this.deps.onStateChange?.();
        }
        if (event.reason === "sbc_submit") {
          this.onPostSubmitUnblockedTransferDuplicates(unblockedTlDefIds);
        }
        if (this.isOpen && this.activeTab !== "templates") {
          const activeEl = document.activeElement;
          const editingInput = activeEl && (activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA");
          if (!editingInput) {
            void this.renderDrawer();
          }
        }
        return;
      }
      if (event.reason === "item_move" && event.movedItems && event.movedItems.length > 0 && event.moveDestination && isWarm) {
        this.deps.bridge.applyLocalMoveToCache?.(event.movedItems, event.moveDestination);
        if (!syncLocalPoolFromSnapshot() && this.lastSolvePool.length > 0) {
          const movedIds = new Set(event.movedItems.map((it) => it.id));
          const kept = this.lastSolvePool.filter((p) => !movedIds.has(p.id));
          if (event.moveDestination === "club") {
            this.lastSolvePool = [
              ...kept,
              ...event.movedItems.map((it) => ({
                ...it,
                isStorage: false,
                isUnassigned: false,
                isTransferList: false,
                isDuplicate: false
              }))
            ];
          } else if (event.moveDestination === "storage") {
            this.lastSolvePool = [
              ...kept,
              ...event.movedItems.map((it) => ({
                ...it,
                isStorage: true,
                isUnassigned: false,
                isTransferList: false,
                isTradeable: false,
                sourceTag: "STO"
              }))
            ];
          } else {
            this.lastSolvePool = kept;
          }
          this.lastPoolCount = this.lastSolvePool.length;
        }
        this.lastPoolRefreshAt = Date.now();
        this.poolStale = false;
        if (!this.busy) {
          const msg = `\u2705 \u5DF2\u5373\u6642\u540C\u6B65\u79FB\u52D5 ${event.movedItems.length} \u5F35\u5361\uFF08\u514D\u91CD\u8B80\u7403\u6703\uFF09`;
          this.setLiveStatus({
            active: false,
            stage: "done",
            message: msg,
            percent: 100,
            resetTimer: true
          });
          this.deps.onStateChange?.();
        }
        if (this.isOpen && this.activeTab !== "templates") {
          const activeEl = document.activeElement;
          const editingInput = activeEl && (activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA");
          if (!editingInput) {
            void this.renderDrawer();
          }
        }
        return;
      }
      if (event.reason === "pack_open") {
        this.deps.bridge.invalidateCache?.(["unassigned"]);
        if (this.isOpen && this.activeTab === "pack") {
          const activeEl = document.activeElement;
          const editingInput = activeEl && (activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA");
          if (!editingInput) {
            void this.renderDrawer();
          }
        }
        return;
      }
      if (event.removedIds && event.removedIds.length > 0) {
        this.deps.bridge.removeItemsFromCache?.(event.removedIds, event.permanent !== false);
      }
      let scopesToInvalidate;
      if (event.reason === "sbc_submit") {
        scopesToInvalidate = ["club", "storage"];
      } else if (event.reason === "item_move" && event.moveDestination === "storage") {
        scopesToInvalidate = ["unassigned", "storage"];
      } else if (event.reason === "item_move" || event.reason === "item_discard") {
        scopesToInvalidate = ["unassigned", "transfer"];
      } else {
        scopesToInvalidate = ["unassigned"];
      }
      this.deps.bridge.invalidateCache?.(scopesToInvalidate);
      if (scopesToInvalidate.includes("club") || scopesToInvalidate.includes("storage")) {
        this.poolStale = true;
        this.lastSolvePool = [];
      } else {
        syncLocalPoolFromSnapshot();
      }
      if (event.reason === "sbc_submit") {
        if (!this.busy) {
          const removedCount = event.removedIds?.length ?? 0;
          const msg = removedCount > 0 ? `\u2705 SBC \u5DF2\u63D0\u4EA4\uFF08\u5DF2\u8A18\u9304\u6D88\u8017 ${removedCount} \u5F35\u5361\uFF0C\u5F85\u4E0B\u6B21\u6C42\u89E3\u6642\u540C\u6B65\uFF09` : "\u2705 SBC \u5DF2\u63D0\u4EA4\uFF08\u5DF2\u6A19\u8A18\u5361\u6C60\u5F85\u540C\u6B65\uFF0C\u4E0B\u6B21\u6C42\u89E3\u6642\u81EA\u52D5\u66F4\u65B0\uFF09";
          this.setLiveStatus({
            active: false,
            stage: "done",
            message: msg,
            percent: 100,
            resetTimer: true
          });
        }
        this.onPostSubmitUnblockedTransferDuplicates(unblockedTlDefIds);
        if (this.isOpen && this.activeTab === "sbc") {
          void this.renderDrawer();
        }
      }
    }
    scheduleAutoRefresh(event) {
      this.cancelPendingAutoRefresh();
      if (!this.mounted) return;
      const baseDelay = event.reason === "sbc_submit" ? this.autoRefreshTimings.sbcSubmitMs : event.reason === "pack_open" ? this.autoRefreshTimings.packOpenMs : this.autoRefreshTimings.itemMoveMs;
      const elapsedSinceLast = this.lastPoolRefreshAt > 0 ? Date.now() - this.lastPoolRefreshAt : Infinity;
      const gapWait = event.reason === "sbc_submit" || !Number.isFinite(elapsedSinceLast) ? 0 : Math.max(0, this.autoRefreshTimings.minGapMs - elapsedSinceLast);
      const delay = Math.max(baseDelay, gapWait);
      this.autoRefreshTimer = setTimeout(() => {
        this.autoRefreshTimer = null;
        if (!this.mounted) return;
        if (this.busy) {
          this.autoRefreshTimer = setTimeout(() => {
            this.autoRefreshTimer = null;
            if (this.mounted && !this.busy && (this.poolStale || event.reason === "pack_open")) {
              void this.runBackgroundPoolRefresh(event, false);
            }
          }, 800);
          return;
        }
        void this.runBackgroundPoolRefresh(event, false);
      }, delay);
    }
    async runBackgroundPoolRefresh(event, forceFull = false) {
      if (!this.mounted) return null;
      this.autoRefreshInFlight = true;
      try {
        if (!forceFull && event?.reason === "pack_open" && !this.deps.bridge.hasWarmInventoryCache?.()) {
          const unassigned = await this.deps.bridge.getUnassignedPlayers((p) => {
            if (!this.busy && this.mounted) {
              this.handleInventoryProgress(p);
            }
          }, true);
          this.lastPoolRefreshAt = Date.now();
          if (!this.mounted) return unassigned;
          if (!this.busy) {
            const msg = `\u2705 \u958B\u5305\u5B8C\u6210\uFF0C\u5DF2\u66F4\u65B0\u672A\u5206\u914D\u5340\uFF08${unassigned.length} \u5F35\uFF0C\u514D\u91CD\u6383\u7403\u6703\uFF09`;
            this.setLiveStatus({ active: false, stage: "done", message: msg, percent: 100 });
            this.deps.onStateChange?.();
            if (this.isOpen && this.activeTab === "pack") {
              await this.renderDrawer();
            }
          }
          return unassigned;
        }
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
          let msg = `\u2705 \u5361\u6C60\u5DF2\u91CD\u65B0\u6574\u7406\uFF08\u5171 ${inventory.length} \u5F35\uFF09`;
          if (event?.reason === "sbc_submit") {
            msg = `\u2705 SBC \u63D0\u4EA4\u5F8C\u5361\u6C60\u5DF2\u81EA\u52D5\u66F4\u65B0\uFF08\u5171 ${inventory.length} \u5F35\uFF09`;
          } else if (event?.reason === "pack_open") {
            msg = unassignedCount > 0 ? `\u2705 \u958B\u5305\u5F8C\u5DF2\u66F4\u65B0\u672A\u5206\u914D\u5340\uFF08\u672A\u5206\u914D ${unassignedCount} \u5F35 \xB7 \u7E3D\u8A08 ${inventory.length} \u5F35\uFF09` : `\u2705 \u958B\u5305\u5F8C\u5361\u6C60\u5DF2\u540C\u6B65\uFF08\u5171 ${inventory.length} \u5F35\uFF09`;
          } else if (event?.reason === "item_move" || event?.reason === "item_discard") {
            msg = `\u2705 \u5361\u6C60\u5DF2\u5C40\u90E8\u540C\u6B65\uFF08\u5171 ${inventory.length} \u5F35\uFF09`;
          }
          this.setLiveStatus({ active: false, stage: "done", message: msg, percent: 100 });
          this.showToast(msg, "success");
          this.deps.onStateChange?.();
          if (this.isOpen && this.activeTab !== "templates") {
            const activeEl = document.activeElement;
            const editingInput = activeEl && (activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA");
            if (!editingInput) {
              await this.renderDrawer();
            }
          }
        }
        return inventory;
      } catch (err) {
        if (this.mounted && !this.busy) {
          const msg = `\u81EA\u52D5\u5237\u65B0\u5361\u6C60\u5931\u6557\uFF1A${String(err)}`;
          this.setLiveStatus({ active: false, stage: "warning", message: msg, percent: 100 });
        }
        return null;
      } finally {
        this.autoRefreshInFlight = false;
      }
    }
    async handleManualRefreshPool() {
      if (this.busy) {
        this.showToast("\u6B63\u5728\u8B80\u53D6\u6216\u6C42\u89E3\u4E2D\uFF0C\u8ACB\u7A0D\u5019...", "info");
        return;
      }
      this.cancelPendingAutoRefresh();
      this.deps.bridge.invalidateCache?.();
      this.poolStale = true;
      this.setLiveStatus({
        active: true,
        stage: "pool",
        message: "\u6B63\u5728\u624B\u52D5\u5B8C\u6574\u91CD\u65B0\u8B80\u53D6\u7403\u6703\u3001SBC \u5009\u5EAB\u53CA\u672A\u5206\u914D\u5361\u6C60...",
        percent: 5,
        resetTimer: true
      });
      await this.runBackgroundPoolRefresh(void 0, true);
    }
    getPoolSyncState() {
      return {
        lastPoolCount: this.lastPoolCount,
        lastPoolRefreshAt: this.lastPoolRefreshAt,
        poolStale: this.poolStale,
        autoRefreshInFlight: this.autoRefreshInFlight
      };
    }
    async fetchEnrichedInventory(onProgress, forceRefresh) {
      const items = await this.deps.bridge.getAllInventory(onProgress, forceRefresh);
      this.deps.priceService.applyPricesToItems(items);
      return items;
    }
    countClubCards(items) {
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
    async fetchSolveReadyInventory(onProgress) {
      let inventory = await this.fetchEnrichedInventory(onProgress, false);
      let retriedColdEmpty = false;
      if (!this.deps.bridge.isMock && this.countClubCards(inventory) === 0) {
        retriedColdEmpty = true;
        this.deps.bridge.invalidateCache?.();
        this.setLiveStatus({
          active: true,
          stage: "pool",
          message: "\u9996\u6B21\u8B80\u53D6\u7403\u6703\u672A\u5C31\u7DD2\uFF0C\u6B63\u5728\u81EA\u52D5\u91CD\u65B0\u8B80\u53D6\u5361\u6C60...",
          percent: 12
        });
        const fastRetry = typeof window !== "undefined" && Boolean(window.__FC27_FAST_RETRY__);
        await new Promise((r) => setTimeout(r, fastRetry ? 10 : 450));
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
    async getWarmOrFetchInventory(onProgress) {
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
    formatExternalDataStatsHtml() {
      const r2Stats = this.deps.priceService.getR2Stats();
      const metaStats = this.deps.metaRatingService?.getStats() ?? {
        cachedCount: 0,
        negativeCount: 0,
        pendingCount: 0,
        draining: false
      };
      const commStats = this.deps.sbcCommunityService?.getStats() ?? {
        count: 0,
        updatedAt: 0,
        syncing: false
      };
      const r2AgeMin = r2Stats.updatedAt > 0 ? Math.max(0, Math.round((Date.now() - r2Stats.updatedAt) / 6e4)) : null;
      const r2StatusText = r2Stats.syncing ? "\u540C\u6B65\u4E2D..." : r2Stats.loadedCount > 0 ? `\u5DF2\u8F09\u5165 ${r2Stats.loadedCount.toLocaleString()} \u5F35\uFF08${r2Stats.platform === "pc" ? "PC" : "PS5/Console"}${r2AgeMin !== null ? ` \xB7 ${r2AgeMin === 0 ? "\u525B\u525B" : `${r2AgeMin} \u5206\u9418\u524D`}` : ""}\uFF09` : "\u5C1A\u672A\u540C\u6B65\uFF08\u4F7F\u7528\u672C\u5730\u80A5\u6599\u4F30\u503C\uFF09";
      const metaStatusText = `\u5DF2\u5FEB\u53D6 ${metaStats.cachedCount.toLocaleString()} \u5F35\uFF087 \u65E5\u6709\u6548${metaStats.pendingCount > 0 ? ` \xB7 \u6293\u53D6\u4E2D ${metaStats.pendingCount}` : ""}\uFF09`;
      const commAgeMin = commStats.updatedAt > 0 ? Math.max(0, Math.round((Date.now() - commStats.updatedAt) / 6e4)) : null;
      const commStatusText = commStats.syncing ? "\u540C\u6B65\u4E2D..." : commStats.count > 0 ? `\u5DF2\u8F09\u5165 ${commStats.count} \u500B\u6D3B\u8E8D SBC\uFF0815 \u5206\u9418\u5FEB\u53D6${commAgeMin !== null ? ` \xB7 ${commAgeMin === 0 ? "\u525B\u525B" : `${commAgeMin} \u5206\u9418\u524D`}` : ""}\uFF09` : commStats.lastError ? "\u540C\u6B65\u5931\u6557\uFF08\u53EF\u624B\u52D5\u91CD\u8A66\uFF09" : "\u5C1A\u672A\u540C\u6B65";
      return `<div>FUT.GG \u5E02\u50F9\uFF1A<strong>${r2StatusText}</strong></div><div>EasySBC \u7403\u54E1 Meta\uFF1A<strong>${metaStatusText}</strong></div><div>EasySBC SBC \u793E\u7FA4\u8A55\u5206\uFF1A<strong>${commStatusText}</strong></div>`;
    }
    updateExternalDataStatsDom() {
      if (!this.isOpen || this.activeTab !== "pack" || !this.drawer) return;
      const el = this.drawer.querySelector('[data-el="ext-data-stats"]');
      if (el) {
        el.innerHTML = this.formatExternalDataStatsHtml();
      }
    }
    escapeHtml(s) {
      return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }
    indexElementByDefId(map, el, prevDefId, nextDefId) {
      if (prevDefId !== void 0 && prevDefId !== nextDefId) {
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
        set = /* @__PURE__ */ new Set();
        map.set(nextDefId, set);
      }
      set.add(el);
    }
    decorateCard(rootEl, item) {
      if (!rootEl) return;
      const prev = this.decoratedCards.get(rootEl);
      this.decoratedCards.set(rootEl, item);
      this.indexElementByDefId(this.cardsByDefId, rootEl, prev?.definitionId, item.definitionId);
      rootEl.dataset.fc27eCard = "1";
      decorateCardElement(rootEl, item, {
        priceService: this.deps.priceService,
        metaRatingService: this.deps.metaRatingService,
        lockManager: this.deps.lockManager,
        preciousThreshold: this.deps.settings.protection.maxCardPrice,
        showBadges: this.deps.settings.showCardBadges,
        showPositions: this.deps.settings.showCardPositions,
        allowExternalMetaFetch: !this.deps.bridge.isMock && this.deps.settings.autoFetchMetaRatings,
        onLockToggle: (it, locked) => {
          this.showToast(
            locked ? `\u5DF2\u9396\u5B9A ${it.name} (${it.rating})` : `\u5DF2\u89E3\u9396 ${it.name}`,
            locked ? "warning" : "info"
          );
          this.deps.onStateChange?.();
        }
      });
    }
    decoratePlayerDetail(containerEl, item) {
      if (!containerEl || !item) return;
      const prev = this.decoratedDetailPanels.get(containerEl);
      this.decoratedDetailPanels.set(containerEl, item);
      this.indexElementByDefId(this.detailsByDefId, containerEl, prev?.definitionId, item.definitionId);
      containerEl.dataset.fc27eDetail = "1";
      if (!this.deps.settings.enablePlayerDetailBar) {
        containerEl.querySelector(":scope > .fc27e-detail-bar")?.remove();
        return;
      }
      renderPlayerDetailBar(containerEl, item, {
        priceService: this.deps.priceService,
        metaRatingService: this.deps.metaRatingService,
        lockManager: this.deps.lockManager,
        preciousThreshold: this.deps.settings.protection.maxCardPrice,
        showBadges: this.deps.settings.showCardBadges,
        showPositions: this.deps.settings.showCardPositions,
        allowExternalMetaFetch: !this.deps.bridge.isMock && this.deps.settings.autoFetchMetaRatings,
        onLockToggle: (it, locked) => {
          this.showToast(
            locked ? `\u5DF2\u9396\u5B9A ${it.name} (${it.rating})` : `\u5DF2\u89E3\u9396 ${it.name}`,
            locked ? "warning" : "info"
          );
          this.deps.onStateChange?.();
        }
      });
    }
    redecorateCardsByDefId(definitionId) {
      if (typeof document === "undefined") return;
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
    decorateSBCTile(rootEl, setSummary) {
      if (!rootEl) return;
      this.decoratedSbcTiles.set(rootEl, setSummary);
      rootEl.dataset.fc27eSbcTile = "1";
      rootEl.dataset.sbcSetId = String(setSummary.id);
      const communityRating = this.deps.sbcCommunityService?.lookup({
        setId: setSummary.id,
        imageId: setSummary.imageId,
        rewardDefIds: extractRewardDefIds(setSummary.awards),
        name: setSummary.name
      }) ?? null;
      const assessment = evaluateSBCSetTileValue(setSummary, {
        communityRating,
        platform: this.deps.settings.pricePlatform
      });
      this.decoratedSbcTileMeta.set(rootEl, { summary: setSummary, assessment });
      rootEl.classList.add("fc27e-sbc-tile-host");
      rootEl.querySelectorAll(".fc27e-sbc-tile-badge").forEach((el) => el.remove());
      if (!this.deps.settings.showCardBadges) {
        this.applySBCHubFilterToTile(rootEl);
        return;
      }
      const isFav = this.sbcHubPrefs.isFavorite(setSummary.id);
      const isHidden = this.sbcHubPrefs.isHidden(setSummary.id);
      const badge = document.createElement("div");
      badge.className = `fc27e-sbc-tile-badge is-${assessment.verdict}`;
      badge.dataset.sbcVerdict = assessment.verdict;
      badge.dataset.sbcScore = String(assessment.score);
      if (communityRating && communityRating.totalVotes > 0) {
        badge.dataset.sbcCommunityPct = String(communityRating.upvotePct);
        badge.dataset.sbcCommunityVotes = String(communityRating.totalVotes);
      }
      const subText = assessment.requiresTotw ? "TOTW" : assessment.rewardMetaTier ? `Meta ${assessment.rewardMetaTier}` : assessment.estimatedMarketCost ? `~${formatCompactPrice(assessment.estimatedMarketCost)}` : "";
      const labelSpan = document.createElement("span");
      labelSpan.textContent = assessment.badgeText;
      badge.appendChild(labelSpan);
      if (communityRating && communityRating.totalVotes > 0) {
        const tierCls = communityRating.upvotePct >= 75 ? "is-high" : communityRating.upvotePct >= 50 ? "is-mid" : "is-low";
        const commSpan = document.createElement("span");
        commSpan.className = `fc27e-sbc-comm-pill ${tierCls}`;
        commSpan.dataset.commPct = String(communityRating.upvotePct);
        const isUp = communityRating.upvotePct >= 50;
        commSpan.innerHTML = `${isUp ? UI_ICONS.thumbUp : UI_ICONS.thumbDown}<span class="fc27e-sr-only">${isUp ? "\u{1F44D}" : "\u{1F44E}"}</span>${communityRating.upvotePct}%`;
        badge.appendChild(commSpan);
      }
      if (subText) {
        const subSpan = document.createElement("span");
        subSpan.className = "fc27e-sbc-tile-sub";
        subSpan.textContent = subText;
        badge.appendChild(subSpan);
      }
      const favBtn = document.createElement("button");
      favBtn.type = "button";
      favBtn.className = `fc27e-tile-act${isFav ? " is-fav" : ""}`;
      favBtn.dataset.tileAct = "fav";
      favBtn.title = isFav ? "\u53D6\u6D88\u6536\u85CF\u6B64 SBC" : "\u6536\u85CF\u6B64 SBC\uFF08\u7F6E\u9802\uFF0F\u5FEB\u901F\u7BE9\u9078\uFF09";
      favBtn.innerHTML = `${isFav ? UI_ICONS.starFilled : UI_ICONS.star}<span class="fc27e-sr-only">${isFav ? "\u2605" : "\u2606"}</span>`;
      favBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const nowFav = this.sbcHubPrefs.toggleFavorite(setSummary.id);
        this.decorateSBCTile(rootEl, setSummary);
        this.showToast(
          nowFav ? `\u5DF2\u6536\u85CF SBC\u300C${setSummary.name}\u300D` : `\u5DF2\u53D6\u6D88\u6536\u85CF\u300C${setSummary.name}\u300D`,
          "info"
        );
      });
      badge.appendChild(favBtn);
      const hideBtn = document.createElement("button");
      hideBtn.type = "button";
      hideBtn.className = "fc27e-tile-act";
      hideBtn.dataset.tileAct = "hide";
      hideBtn.title = isHidden ? "\u9084\u539F\u986F\u793A\u6B64 SBC" : "\u96B1\u85CF\u6B64 SBC\uFF08\u53EF\u5728\u9802\u90E8\u5DE5\u5177\u5217\u9084\u539F\uFF09";
      hideBtn.innerHTML = isHidden ? UI_ICONS.eye : UI_ICONS.eyeOff;
      hideBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const nowHidden = this.sbcHubPrefs.toggleHidden(setSummary.id);
        this.decorateSBCTile(rootEl, setSummary);
        this.showToast(
          nowHidden ? `\u5DF2\u96B1\u85CF SBC\u300C${setSummary.name}\u300D` : `\u5DF2\u9084\u539F\u300C${setSummary.name}\u300D`,
          "info"
        );
      });
      badge.appendChild(hideBtn);
      const tipLines = [
        `${setSummary.name} \xB7 ${assessment.badgeText} (${assessment.score}/100)`,
        `\u734E\u52F5\uFF1A${assessment.rewardSummary}${assessment.estimatedRewardValue ? ` (\u4FDD\u5B88\u4F30\u503C ~${formatCompactPrice(assessment.estimatedRewardValue)})` : ""}`
      ];
      if (communityRating && communityRating.totalVotes > 0) {
        tipLines.push(
          `EasySBC \u793E\u7FA4\u8A55\u5206\uFF1A${communityRating.upvotePct}% \u597D\u8A55\uFF08${communityRating.upVotes} \u8B9A / ${communityRating.downVotes} \u8E29 \xB7 \u5171 ${communityRating.totalVotes} \u7968\uFF09`
        );
      }
      if (assessment.estimatedMarketCost) {
        tipLines.push(
          `\u9810\u4F30\u6210\u672C\uFF1A~${formatCompactPrice(assessment.estimatedMarketCost)}${communityRating && (communityRating.psPrice || communityRating.pcPrice) ? `\uFF08EasySBC ${this.deps.settings.pricePlatform === "pc" ? "PC" : "PS5"} \u5BE6\u6642\uFF09` : ""}`
        );
      }
      if (assessment.flags.length > 0) {
        tipLines.push(`\u6A19\u7C64\uFF1A${assessment.flags.join(" \xB7 ")}`);
      }
      if (assessment.reasons.length > 0) {
        tipLines.push(assessment.reasons.join("\uFF1B"));
      }
      badge.title = tipLines.join("\n");
      rootEl.appendChild(badge);
      this.applySBCHubFilterToTile(rootEl);
    }
    redecorateVisibleCards() {
      if (typeof document === "undefined") return;
      document.querySelectorAll('[data-fc27e-card="1"]').forEach((el) => {
        const item = this.decoratedCards.get(el);
        if (item) {
          this.decorateCard(el, item);
        }
      });
      document.querySelectorAll('[data-fc27e-detail="1"]').forEach((el) => {
        const item = this.decoratedDetailPanels.get(el);
        if (item) {
          this.decoratePlayerDetail(el, item);
        }
      });
      document.querySelectorAll('[data-fc27e-sbc-tile="1"]').forEach((el) => {
        const summary = this.decoratedSbcTiles.get(el);
        if (summary) {
          this.decorateSBCTile(el, summary);
        }
      });
      this.applySBCHubFilters();
    }
    getSoftbanPillInfo() {
      const st = this.softbanTracker.getStatus();
      const text = `SBC ${st.lastHourCount}/${st.hourlyLimit}h \xB7 ${st.last24hCount}/24h`;
      const html = `${UI_ICONS.shield}<span>${text}</span>`;
      const resetHint = st.nextResetInMin > 0 ? `
\u6700\u5FEB ${st.nextResetInMin} \u5206\u9418\u5F8C\u91CB\u653E\u6700\u65E9 1 \u6B21 1h \u984D\u5EA6` : "";
      const levelLabel = st.level === "danger" ? "\u9AD8\u98A8\u96AA\uFF08\u63A5\u8FD1 EA Softban \u4E0A\u9650\uFF0C\u5EFA\u8B70\u66AB\u505C\u5E7E\u5206\u9418\uFF09" : st.level === "caution" ? "\u6CE8\u610F\uFF08\u63A5\u8FD1 1 \u5C0F\u6642\u9AD8\u983B\u5340\uFF09" : "\u5B89\u5168";
      const title = `PaleTools \u9632 Softban \u8A08\u6578\u5668\uFF08\u672C\u5730\u8A18\u9304\uFF09
\u904E\u53BB 1 \u5C0F\u6642\uFF1A${st.lastHourCount} / ${st.hourlyLimit} \u6B21
\u904E\u53BB 24 \u5C0F\u6642\uFF1A${st.last24hCount} / ${st.dailyLimit} \u6B21
\u72C0\u614B\uFF1A${levelLabel}${resetHint}`;
      return {
        text,
        html,
        className: `fc27e-softban-pill is-${st.level}`,
        title,
        level: st.level
      };
    }
    renderSoftbanPillHtml() {
      const info = this.getSoftbanPillInfo();
      return `<span class="${info.className}" data-el="softban-pill" data-softban-level="${info.level}" title="${this.escapeHtml(info.title)}">${info.html}</span>`;
    }
    syncSoftbanDom() {
      if (typeof document === "undefined") return;
      const info = this.getSoftbanPillInfo();
      document.querySelectorAll('[data-el="softban-pill"]').forEach((el) => {
        el.className = info.className;
        el.dataset.softbanLevel = info.level;
        el.title = info.title;
        el.innerHTML = info.html;
      });
    }
    injectSBCHubToolbar(containerEl) {
      if (!containerEl) return;
      if (!this.deps.settings.enableSbcHubToolbar) {
        containerEl.querySelectorAll(".fc27e-sbc-hub-toolbar").forEach((el) => el.remove());
        return;
      }
      const existing = containerEl.querySelector(".fc27e-sbc-hub-toolbar");
      if (existing) {
        this.syncSBCHubToolbarDom();
        this.applySBCHubFilters();
        return;
      }
      const bar = document.createElement("div");
      bar.className = "fc27e-sbc-hub-toolbar";
      bar.style.order = "-9999";
      bar.innerHTML = `
      <input type="search" class="fc27e-hub-search" data-hub="search" placeholder="\u641C\u5C0B SBC \u540D\u7A31 / \u734E\u52F5..." />
      <button type="button" class="fc27e-hub-chip" data-hub-toggle="onlyFavorites">${UI_ICONS.star}<span>\u6536\u85CF</span></button>
      <button type="button" class="fc27e-hub-chip" data-hub-toggle="onlyRepeatable">${UI_ICONS.repeat}<span>\u53EF\u91CD\u8907</span></button>
      <button type="button" class="fc27e-hub-chip" data-hub-toggle="onlyHighCommunity"><span>\u597D\u8A55 \u226575%</span></button>
      <button type="button" class="fc27e-hub-chip" data-hub-toggle="onlyWorthDoing"><span>\u5FC5\u505A / \u503C\u5F97</span></button>
      <button type="button" class="fc27e-hub-chip" data-hub-toggle="showHidden">${UI_ICONS.eyeOff}<span>\u5DF2\u96B1\u85CF</span></button>
      <select class="fc27e-hub-sort" data-hub="sort" aria-label="SBC \u6392\u5E8F">
        <option value="default">\u6392\u5E8F\uFF1A\u9810\u8A2D\uFF08\u6536\u85CF\u7F6E\u9802\uFF09</option>
        <option value="community_desc">\u6392\u5E8F\uFF1A\u793E\u7FA4\u597D\u8A55\u9AD8\u2192\u4F4E</option>
        <option value="score_desc">\u6392\u5E8F\uFF1A\u6027\u50F9\u6BD4\u8A55\u5206\u9AD8\u2192\u4F4E</option>
        <option value="cost_asc">\u6392\u5E8F\uFF1A\u9810\u4F30\u6210\u672C\u4F4E\u2192\u9AD8</option>
        <option value="name_asc">\u6392\u5E8F\uFF1A\u540D\u7A31 A\u2192Z</option>
      </select>
      <button type="button" class="fc27e-btn fc27e-btn-sm" data-hub="unhide-all" style="display:none;">${UI_ICONS.eye}<span>\u5168\u90E8\u9084\u539F</span></button>
      ${this.renderSoftbanPillHtml()}
      <span style="margin-left:auto;color:var(--fc-text-2);font-size:10px;" data-hub="count"></span>
    `;
      for (const evName of ["mousedown", "pointerdown", "click", "keydown"]) {
        bar.addEventListener(evName, (e) => e.stopPropagation());
      }
      const searchInput = bar.querySelector('[data-hub="search"]');
      searchInput?.addEventListener("input", () => {
        this.sbcHubPrefs.setFilter({ searchQuery: searchInput.value });
      });
      bar.querySelectorAll("[data-hub-toggle]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const key = btn.dataset.hubToggle;
          const cur = this.sbcHubPrefs.getFilter();
          this.sbcHubPrefs.setFilter({ [key]: !cur[key] });
        });
      });
      const sortSel = bar.querySelector('[data-hub="sort"]');
      sortSel?.addEventListener("change", () => {
        this.sbcHubPrefs.setFilter({ sortBy: sortSel.value });
      });
      bar.querySelector('[data-hub="unhide-all"]')?.addEventListener("click", () => {
        const restored = this.sbcHubPrefs.unhideAll();
        if (restored > 0) {
          this.redecorateVisibleCards();
          this.showToast(`\u5DF2\u9084\u539F ${restored} \u500B\u5DF2\u96B1\u85CF SBC`, "info");
        }
      });
      containerEl.prepend(bar);
      this.syncSBCHubToolbarDom();
      this.applySBCHubFilters();
    }
    syncSBCHubToolbarDom() {
      if (typeof document === "undefined") return;
      const f = this.sbcHubPrefs.getFilter();
      const counts = this.sbcHubPrefs.getCounts();
      document.querySelectorAll(".fc27e-sbc-hub-toolbar").forEach((bar) => {
        const searchEl = bar.querySelector('[data-hub="search"]');
        if (searchEl && document.activeElement !== searchEl && searchEl.value !== f.searchQuery) {
          searchEl.value = f.searchQuery;
        }
        const toggleLabels = {
          onlyFavorites: {
            active: f.onlyFavorites,
            html: `${UI_ICONS.star}<span>${counts.favoriteCount > 0 ? `\u6536\u85CF (${counts.favoriteCount})` : "\u6536\u85CF"}</span>`
          },
          onlyRepeatable: { active: f.onlyRepeatable, html: `${UI_ICONS.repeat}<span>\u53EF\u91CD\u8907</span>` },
          onlyHighCommunity: { active: f.onlyHighCommunity, html: "<span>\u597D\u8A55 \u226575%</span>" },
          onlyWorthDoing: { active: f.onlyWorthDoing, html: "<span>\u5FC5\u505A / \u503C\u5F97</span>" },
          showHidden: {
            active: f.showHidden,
            html: `${UI_ICONS.eyeOff}<span>${counts.hiddenCount > 0 ? `\u5DF2\u96B1\u85CF (${counts.hiddenCount})` : "\u5DF2\u96B1\u85CF"}</span>`
          }
        };
        bar.querySelectorAll("[data-hub-toggle]").forEach((btn) => {
          const key = btn.dataset.hubToggle ?? "";
          const info = toggleLabels[key];
          if (!info) return;
          btn.classList.toggle("is-active", info.active);
          btn.innerHTML = info.html;
        });
        const sortEl = bar.querySelector('[data-hub="sort"]');
        if (sortEl && sortEl.value !== f.sortBy) {
          sortEl.value = f.sortBy;
        }
        const unhideBtn = bar.querySelector('[data-hub="unhide-all"]');
        if (unhideBtn) {
          unhideBtn.style.display = counts.hiddenCount > 0 ? "" : "none";
        }
      });
      this.syncSoftbanDom();
    }
    applySBCHubFilterToTile(tileEl) {
      const meta = this.decoratedSbcTileMeta.get(tileEl);
      if (!meta) return true;
      const { summary, assessment } = meta;
      const f = this.sbcHubPrefs.getFilter();
      const isFav = this.sbcHubPrefs.isFavorite(summary.id);
      const isHidden = this.sbcHubPrefs.isHidden(summary.id);
      let visible = true;
      if (!this.deps.settings.enableSbcHubToolbar) {
        tileEl.classList.remove("fc27e-tile-hidden", "fc27e-tile-fav", "fc27e-tile-is-hidden-marked");
        tileEl.style.order = "";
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
        if (assessment.verdict !== "must_do" && assessment.verdict !== "worth_it") visible = false;
      }
      if (visible && f.searchQuery.trim()) {
        const q = f.searchQuery.trim().toLowerCase();
        const hay = `${summary.name} ${summary.description ?? ""} ${assessment.rewardSummary}`.toLowerCase();
        if (!hay.includes(q)) visible = false;
      }
      tileEl.classList.toggle("fc27e-tile-hidden", !visible);
      tileEl.classList.toggle("fc27e-tile-fav", isFav);
      tileEl.classList.toggle("fc27e-tile-is-hidden-marked", isHidden && f.showHidden);
      return visible;
    }
    applySBCHubFilters() {
      if (typeof document === "undefined") return;
      const tiles = Array.from(document.querySelectorAll('[data-fc27e-sbc-tile="1"]'));
      const f = this.sbcHubPrefs.getFilter();
      let visibleCount = 0;
      const byParent = /* @__PURE__ */ new Map();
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
          if (f.sortBy === "default") {
            for (const el of group) {
              const setId = el.dataset.sbcSetId ?? "";
              el.style.order = this.sbcHubPrefs.isFavorite(setId) ? "-1" : "";
            }
            continue;
          }
          const sorted = group.slice().sort((a, b) => {
            const ma = this.decoratedSbcTileMeta.get(a);
            const mb = this.decoratedSbcTileMeta.get(b);
            if (!ma || !mb) return 0;
            if (f.sortBy === "community_desc") {
              const pa = ma.assessment.communityRating?.totalVotes ? ma.assessment.communityRating.upvotePct : -1;
              const pb = mb.assessment.communityRating?.totalVotes ? mb.assessment.communityRating.upvotePct : -1;
              if (pb !== pa) return pb - pa;
            } else if (f.sortBy === "score_desc") {
              if (mb.assessment.score !== ma.assessment.score) {
                return mb.assessment.score - ma.assessment.score;
              }
            } else if (f.sortBy === "cost_asc") {
              const ca = ma.assessment.estimatedMarketCost ?? Number.MAX_SAFE_INTEGER;
              const cb = mb.assessment.estimatedMarketCost ?? Number.MAX_SAFE_INTEGER;
              if (ca !== cb) return ca - cb;
            } else if (f.sortBy === "name_asc") {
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
      document.querySelectorAll('.fc27e-sbc-hub-toolbar [data-hub="count"]').forEach((el) => {
        el.textContent = tiles.length > 0 ? `\u986F\u793A ${visibleCount}/${tiles.length}` : "";
      });
    }
    formatDecimalPillContent(dec) {
      if (!dec || dec.filledCount === 0) {
        return {
          html: "OVR \u2014",
          title: "\u7CBE\u78BA\u5C0F\u6578\u9663\u5BB9\u8A55\u5206\uFF08\u586B\u5165\u7403\u54E1\u5F8C\u5373\u6642\u8A08\u7B97\uFF09"
        };
      }
      const decStr = dec.decimalRating.toFixed(2);
      const gapHtml = dec.pointsToNext > 0 && dec.nextRating <= 99 ? ` <small>\xB7 \u5DEE ${dec.pointsToNext} \u5206\u5347 ${dec.nextRating}</small>` : "";
      return {
        html: `OVR ${decStr}${gapHtml}`,
        title: `EA \u5B98\u65B9\u7CBE\u78BA\u9663\u5BB9\u8A55\u5206\uFF1A${dec.integerRating}\uFF08\u5C0F\u6578 ${decStr} \xB7 \u5DF2\u653E ${dec.filledCount}/11 \u4EBA${dec.pointsToNext > 0 && dec.nextRating <= 99 ? ` \xB7 \u518D\u52A0 ${dec.pointsToNext} \u8A55\u5206\u9EDE\u5347\u81F3 ${dec.nextRating}` : ""}\uFF09`
      };
    }
    updateLiveSquadRatings(ratings) {
      this.liveDecimalRating = calcSquadRatingDecimal(ratings);
      if (typeof document === "undefined") return;
      const fmt = this.formatDecimalPillContent(this.liveDecimalRating);
      document.querySelectorAll('[data-el="decimal-pill"]').forEach((el) => {
        el.style.display = "";
        el.innerHTML = fmt.html;
        el.title = fmt.title;
        el.dataset.decimalRating = this.liveDecimalRating ? this.liveDecimalRating.decimalRating.toFixed(2) : "";
        el.dataset.pointsToNext = this.liveDecimalRating ? String(this.liveDecimalRating.pointsToNext) : "";
      });
      this.syncNativePitchDecimal(this.liveDecimalRating);
    }
    async handleApplyBoundOrDefaultTemplate() {
      const challenge = await this.deps.bridge.getCurrentChallenge();
      if (!challenge) {
        this.showToast("\u8ACB\u5148\u9032\u5165\u4EFB\u4F55 SBC \u6311\u6230\u9801\u9762", "warning");
        return;
      }
      const bound = this.deps.templateStore.getBoundTemplate(challenge);
      if (bound) {
        await this.handleApplyTemplate(bound);
        return;
      }
      const all = this.deps.templateStore.getAll();
      const fallback = challenge.kind === "streamlined" ? all.find((t) => t.targetMode === "streamlined") ?? all[0] : all.find((t) => t.id === "preset-dups-storage") ?? all[0];
      if (fallback) {
        await this.handleApplyTemplate(fallback);
      }
    }
    async syncInlineSBCBarDom() {
      if (typeof document === "undefined") return;
      const bars = Array.from(document.querySelectorAll(".fc27e-inline-sbc-bar"));
      void this.syncNativeHeaderSbcActions();
      if (bars.length === 0) return;
      const challenge = await this.deps.bridge.getCurrentChallenge();
      if (!this.mounted || typeof document === "undefined") return;
      const boundTpl = challenge ? this.deps.templateStore.getBoundTemplate(challenge) : null;
      const allTemplates = this.deps.templateStore.getAll();
      const effectiveDec = challenge?.kind === "streamlined" ? null : this.liveDecimalRating ?? (this.lastTradResult && this.solvedChallengeId === challenge?.id ? calcSquadRatingDecimal(this.lastTradResult.squad.map((p) => p?.rating ?? 0)) : null);
      const decFmt = this.formatDecimalPillContent(effectiveDec);
      this.syncNativePitchDecimal(effectiveDec);
      let verdictBadgeHtml = "";
      let verdictClass = "fc27e-verdict-pill";
      let verdictTitle = "";
      if (challenge) {
        const comm = this.deps.sbcCommunityService?.lookup({
          setId: challenge.setId,
          imageId: challenge.setImageId,
          rewardDefIds: extractRewardDefIds(challenge.awards),
          setName: challenge.setName,
          name: challenge.name
        }) ?? null;
        const assessment = evaluateSBCChallengeValue(
          challenge,
          {
            traditional: challenge.kind === "traditional" && this.solvedChallengeId === challenge.id ? this.lastTradResult : null,
            streamlined: challenge.kind === "streamlined" && this.solvedChallengeId === challenge.id ? this.lastStreamResult : null
          },
          { communityRating: comm, platform: this.deps.settings.pricePlatform }
        );
        verdictClass = `fc27e-verdict-pill is-${assessment.verdict}`;
        const commSuffix = comm && comm.totalVotes > 0 ? ` \xB7 ${comm.upvotePct >= 50 ? UI_ICONS.thumbUp : UI_ICONS.thumbDown}${comm.upvotePct}%` : "";
        verdictBadgeHtml = `${this.escapeHtml(assessment.badgeText)}${commSuffix}`;
        verdictTitle = `${assessment.verdictLabel} (${assessment.score}/100)${assessment.estimatedMarketCost ? ` \xB7 \u9810\u4F30\u5E02\u50F9 ~${formatCompactPrice(assessment.estimatedMarketCost)}` : ""}`;
      }
      const plans = challenge && this.solvedChallengeId === challenge.id ? challenge.kind === "traditional" ? this.tradPlans.map((p) => ({
        id: p.id,
        label: p.name,
        ok: p.result.success,
        meta: `OVR ${p.result.evaluation.squadRating} \xB7 ${p.totalStreamlinedScore}\u5206`
      })) : this.streamPlans.map((p) => ({
        id: p.id,
        label: p.name,
        ok: p.result.success,
        meta: `+${p.result.addedScore}`
      })) : [];
      for (const bar of bars) {
        const decEl = bar.querySelector('[data-el="decimal-pill"]');
        if (decEl) {
          if (challenge?.kind === "streamlined") {
            decEl.style.display = "none";
          } else {
            decEl.style.display = "";
            decEl.innerHTML = decFmt.html;
            decEl.title = decFmt.title;
            decEl.dataset.decimalRating = effectiveDec ? effectiveDec.decimalRating.toFixed(2) : "";
            decEl.dataset.pointsToNext = effectiveDec ? String(effectiveDec.pointsToNext) : "";
          }
        }
        const verdictEl = bar.querySelector('[data-el="inline-verdict"]');
        if (verdictEl) {
          if (verdictBadgeHtml) {
            verdictEl.style.display = "";
            verdictEl.className = verdictClass;
            verdictEl.innerHTML = verdictBadgeHtml;
            verdictEl.title = verdictTitle;
          } else {
            verdictEl.style.display = "none";
          }
        }
        const tplBtn = bar.querySelector('[data-act="tpl"]');
        if (tplBtn) {
          if (boundTpl) {
            const shortName = boundTpl.name.length > 12 ? `${boundTpl.name.slice(0, 12)}\u2026` : boundTpl.name;
            tplBtn.innerHTML = `${UI_ICONS.doc}<span>${this.escapeHtml(shortName)}</span>`;
            tplBtn.title = `\u5DF2\u7D81\u5B9A\u6A21\u677F\u300C${boundTpl.name}\u300D${boundTpl.recipeText ? ` (${boundTpl.recipeText})` : ""} \u2014 \u9EDE\u64CA\u6216 Alt+T \u7ACB\u5373\u5957\u7528`;
            tplBtn.dataset.boundTplId = boundTpl.id;
          } else {
            tplBtn.innerHTML = `${UI_ICONS.doc}<span>\u5957\u7528\u6A21\u677F</span>`;
            tplBtn.title = "\u6253\u958B\u6A21\u677F\u9801\uFF08\u6309\u7D81\u5B9A\u5716\u793A\u53EF\u70BA\u5462\u500B SBC \u7D81\u5B9A\u5C08\u5C6C\u6A21\u677F\uFF0CAlt+T \u4E00\u9375\u5957\u7528\uFF09";
            delete tplBtn.dataset.boundTplId;
          }
        }
        const bindRow = bar.querySelector('[data-el="inline-bind-row"]');
        if (bindRow) {
          if (this.inlineBindOpen && challenge) {
            bindRow.style.display = "";
            bindRow.innerHTML = `
            <span>\u7D81\u5B9A\u6A21\u677F\u5230\u6B64 SBC\uFF1A</span>
            <select class="fc27e-hub-sort" data-act="bind-select" style="flex:1;min-width:140px;">
              <option value="">\uFF08\u672A\u7D81\u5B9A\uFF09</option>
              ${allTemplates.map(
              (t) => `<option value="${this.escapeHtml(t.id)}" ${boundTpl?.id === t.id ? "selected" : ""}>${this.escapeHtml(t.name)}${t.recipeText ? ` [${this.escapeHtml(t.recipeText)}]` : ""}</option>`
            ).join("")}
            </select>
          `;
          } else {
            bindRow.style.display = "none";
          }
        }
        const returnTlBtn = bar.querySelector('[data-act="return-tl"]');
        if (returnTlBtn) {
          const pendingCount = this.pendingReturnTlDefIds.size;
          if (pendingCount > 0) {
            returnTlBtn.style.display = "";
            returnTlBtn.innerHTML = `${UI_ICONS.inbox}<span>\u8F49\u6703\u540C\u5361\u9001\u8FD4\u7403\u6703 (${pendingCount})</span>`;
            returnTlBtn.disabled = this.busy;
          } else {
            returnTlBtn.style.display = "none";
          }
        }
        const plansRow = bar.querySelector('[data-el="inline-plans"]');
        if (plansRow) {
          if (plans.length > 0) {
            plansRow.style.display = "";
            plansRow.innerHTML = plans.map(
              (p) => `<button type="button" class="fc27e-inline-plan-chip ${p.id === this.selectedPlanId ? "is-selected" : ""}" data-inline-plan="${p.id}" style="${p.ok ? "" : "opacity:0.5;"}">${renderPlanIcon(
                p.id
              )}<span>${this.escapeHtml(p.label)} \xB7 ${this.escapeHtml(p.meta)}</span></button>`
            ).join("");
          } else {
            plansRow.style.display = "none";
            plansRow.innerHTML = "";
          }
        }
      }
      this.syncSoftbanDom();
    }
    injectInlineSBCBar(containerEl) {
      if (!containerEl) return;
      if (containerEl.querySelector(".fc27e-inline-sbc-bar")) {
        void this.syncInlineSBCBarDom();
        return;
      }
      const bar = document.createElement("div");
      bar.className = "fc27e-inline-sbc-bar";
      bar.innerHTML = `
      <div class="fc27e-inline-sbc-top">
        <div class="fc27e-inline-sbc-meta">
          <span class="fc27e-decimal-pill" data-el="decimal-pill">OVR \u2014</span>
          <span class="fc27e-verdict-pill" data-el="inline-verdict" style="display:none;"></span>
        </div>
        <div class="fc27e-inline-sbc-meta">
          ${this.renderSoftbanPillHtml()}
          <span class="fc27e-inline-status"></span>
        </div>
      </div>
      <div class="fc27e-inline-sbc-actions">
        <button type="button" class="fc27e-btn fc27e-btn-primary fc27e-btn-sm" data-act="solve">${UI_ICONS.bolt}<span>\u667A\u80FD\u4E00\u9375\u586B\u9663</span></button>
        <button type="button" class="fc27e-btn fc27e-btn-sm" data-act="dups">${UI_ICONS.layers}<span>\u53EA\u4EA4\u91CD\u8907\u5361</span></button>
        <button type="button" class="fc27e-btn fc27e-btn-sm" data-act="tpl">${UI_ICONS.doc}<span>\u5957\u7528\u6A21\u677F</span></button>
        <button type="button" class="fc27e-btn fc27e-btn-sm" data-act="bind-toggle" title="\u7D81\u5B9A\u5E38\u7528\u6A21\u677F\u5230\u5462\u500B SBC\uFF08\u4E4B\u5F8C\u4E00\u6309\u6216 Alt+T \u5373\u7528\uFF09" aria-label="\u7D81\u5B9A\u6A21\u677F">${UI_ICONS.pin}</button>
        <button type="button" class="fc27e-btn fc27e-btn-success fc27e-btn-sm" data-act="return-tl" style="display:none;" title="\u5C07\u525B\u624D\u63D0\u4EA4 SBC \u6240\u91CB\u653E\u5605\u8F49\u6703\u540D\u55AE\u540C\u5361\u9001\u8FD4\u7403\u6703">${UI_ICONS.inbox}<span>\u8F49\u6703\u540C\u5361\u9001\u8FD4\u7403\u6703</span></button>
        <button type="button" class="fc27e-btn fc27e-btn-sm" data-act="clear" title="\u6E05\u7A7A\u76EE\u524D\u9663\u5BB9" aria-label="\u6E05\u7A7A\u9663\u5BB9">${UI_ICONS.trash}</button>
        <button type="button" class="fc27e-btn fc27e-btn-sm" data-act="open">${UI_ICONS.sliders}<span>\u9762\u677F</span></button>
      </div>
      <div class="fc27e-inline-bind-row" data-el="inline-bind-row" style="display:none;"></div>
      <div class="fc27e-inline-plans" data-el="inline-plans" style="display:none;"></div>
    `;
      bar.querySelector('[data-act="solve"]')?.addEventListener("click", () => {
        void this.handleSolveCurrent("complete");
      });
      bar.querySelector('[data-act="dups"]')?.addEventListener("click", () => {
        void this.handleSolveCurrent("duplicates_only");
      });
      bar.querySelector('[data-act="tpl"]')?.addEventListener("click", async () => {
        const challenge = await this.deps.bridge.getCurrentChallenge();
        const bound = challenge ? this.deps.templateStore.getBoundTemplate(challenge) : null;
        if (bound) {
          await this.handleApplyTemplate(bound);
        } else {
          this.openDrawer("templates");
        }
      });
      bar.querySelector('[data-act="bind-toggle"]')?.addEventListener("click", () => {
        this.inlineBindOpen = !this.inlineBindOpen;
        void this.syncInlineSBCBarDom();
      });
      bar.querySelector('[data-act="return-tl"]')?.addEventListener("click", () => {
        void this.handleReturnUnblockedTransferToClub();
      });
      bar.querySelector('[data-act="clear"]')?.addEventListener("click", () => {
        void this.handleClearCurrent();
      });
      bar.querySelector('[data-act="open"]')?.addEventListener("click", () => {
        this.openDrawer("sbc");
      });
      bar.addEventListener("click", (e) => {
        const target = e.target;
        const planBtn = target?.closest?.("[data-inline-plan]");
        if (planBtn) {
          const pid = planBtn.dataset.inlinePlan;
          if (pid) void this.handleSelectPlan(pid);
        }
      });
      bar.addEventListener("change", async (e) => {
        const target = e.target;
        if (target?.dataset.act !== "bind-select") return;
        const challenge = await this.deps.bridge.getCurrentChallenge();
        if (!challenge) return;
        const tplId = target.value;
        if (!tplId) {
          this.deps.templateStore.unbindChallenge(challenge);
          this.showToast(`\u5DF2\u53D6\u6D88\u300C${challenge.name}\u300D\u5605\u6A21\u677F\u7D81\u5B9A`, "info");
        } else if (this.deps.templateStore.bindToChallenge(challenge, tplId)) {
          const tpl = this.deps.templateStore.getById(tplId);
          this.showToast(`\u5DF2\u5C07\u6A21\u677F\u300C${tpl?.name ?? tplId}\u300D\u7D81\u5B9A\u81F3\u300C${challenge.name}\u300D`, "success");
        }
        this.inlineBindOpen = false;
        void this.syncInlineSBCBarDom();
      });
      containerEl.prepend(bar);
      this.syncLiveStatusDom();
      void this.syncInlineSBCBarDom();
    }
    isPreviewPackContainer(containerEl) {
      try {
        if (containerEl.matches?.(".ut-unassigned-view, .ut-unassigned-items-view") || Boolean(containerEl.closest?.(".ut-unassigned-view, .ut-unassigned-items-view"))) {
          return false;
        }
        const cls = typeof containerEl.className === "string" ? containerEl.className : "";
        if (/pack-?preview|preview-?pack/i.test(cls)) {
          return true;
        }
        const modal = containerEl.closest?.(
          '.ea-dialog-view, .ut-store-reveal-modal, [role="dialog"]'
        ) ?? containerEl;
        if (modal.querySelector(
          ".currency-points, .pack-preview-timer, .preview-timer, .ut-pack-preview-timer, .ut-store-pack-preview-view"
        )) {
          return true;
        }
        const headerEl = modal.querySelector(
          "header, .ut-navigation-bar-view, .ea-dialog-view-header, .dialog-header, .title, h1, h2"
        );
        const headerText = headerEl?.textContent ?? "";
        if (/preview\s*pack|pack\s*preview|預覽組合包|预览组合包|預覽包|预览包/i.test(headerText)) {
          return true;
        }
      } catch {
      }
      return false;
    }
    injectInlinePackBar(containerEl, stats) {
      if (!containerEl) return;
      if (containerEl.closest?.(".fc27e-inline-pack-bar")) return;
      const existing = containerEl.querySelector(".fc27e-inline-pack-bar");
      if (stats && stats.hasItems === false || this.isPreviewPackContainer(containerEl)) {
        existing?.remove();
        return;
      }
      const isInModal = Boolean(
        containerEl.matches?.('.ut-store-reveal-modal-list-view, .ea-dialog-view, .view-modal-container, [role="dialog"]') || containerEl.closest?.('.ut-store-reveal-modal-list-view, .ea-dialog-view, .view-modal-container, [role="dialog"]')
      );
      let bar = existing;
      if (!bar) {
        bar = document.createElement("div");
        bar.className = `fc27e-inline-pack-bar${isInModal ? " is-in-modal" : ""}`;
        bar.innerHTML = `
        <span class="fc27e-inline-pack-meta" data-el="pack-bar-meta">${UI_ICONS.pack}<span>\u958B\u5305\uFF0F\u672A\u5206\u914D</span></span>
        <button type="button" class="fc27e-btn fc27e-btn-success fc27e-btn-sm" data-act="smart-org" title="\u65B0\u5361\u5165\u7403\u6703\u3001\u4E0D\u53EF\u4EA4\u6613\u91CD\u8907\u5165 SBC \u5009\u5EAB\u3001\u53EF\u4EA4\u6613\u91CD\u8907\u5165\u8F49\u6703\u540D\u55AE\uFF08\u7D55\u4E0D Quick Sell\uFF09">${UI_ICONS.check}<span>\u4E00\u9375\u5168\u6574\u7406</span></button>
        <button type="button" class="fc27e-btn fc27e-btn-primary fc27e-btn-sm" data-act="dup-storage" title="\u53EA\u5C07\u4E0D\u53EF\u4EA4\u6613\u91CD\u8907\u5361\u6279\u91CF\u9001\u5165 SBC \u5009\u5EAB">${UI_ICONS.inbox}<span>\u91CD\u8907\u5361\u5165\u5009\u5EAB</span></button>
        <button type="button" class="fc27e-btn fc27e-btn-danger fc27e-btn-sm" data-act="abort">${UI_ICONS.stop}<span>\u505C\u6B62</span></button>
        <button type="button" class="fc27e-btn fc27e-btn-sm" data-act="open-pack" title="\u6253\u958B\u958B\u5305\u8207\u8A2D\u5B9A\u5206\u9801">${UI_ICONS.sliders}<span>\u9762\u677F</span></button>
        <span class="fc27e-inline-status"></span>
      `;
        const blockParentGestures = (e) => {
          e.stopPropagation();
        };
        for (const evName of ["pointerdown", "mousedown", "touchstart", "mouseup", "touchend", "click"]) {
          bar.addEventListener(evName, blockParentGestures);
        }
        bar.querySelectorAll("[data-act]").forEach((btn) => {
          btn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            const act = btn.dataset.act;
            if (act) this.dispatchPackBarAction(act, "click");
          });
        });
        const directList = Array.from(containerEl.children).find(
          (ch) => ch.matches?.(
            "ul.itemList, .itemList, .ut-list-view, .ut-item-list-view, .paginated-item-list, .list-container, .ut-store-reveal-modal-list-view-list"
          )
        );
        if (directList) {
          containerEl.insertBefore(bar, directList);
        } else {
          let insertAfter = null;
          for (const ch of Array.from(containerEl.children)) {
            if (ch.matches?.(
              'header, .ut-navigation-bar-view, [class*="header" i], [class*="close" i], button'
            )) {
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
        bar.classList.toggle("is-in-modal", isInModal);
      }
      const metaEl = bar.querySelector('[data-el="pack-bar-meta"]');
      if (metaEl) {
        if (typeof stats?.totalCount === "number" && stats.totalCount > 0) {
          metaEl.innerHTML = typeof stats.duplicateCount === "number" ? `${UI_ICONS.pack}<span>\u958B\u5305\u7D50\u679C\uFF1A${stats.totalCount} \u5F35\uFF08\u91CD\u8907 ${stats.duplicateCount}\uFF09</span>` : `${UI_ICONS.pack}<span>\u958B\u5305\u7D50\u679C\uFF1A${stats.totalCount} \u5F35</span>`;
        } else {
          metaEl.innerHTML = `${UI_ICONS.pack}<span>\u958B\u5305\uFF0F\u672A\u5206\u914D\u4E00\u9375\u8655\u7406</span>`;
        }
      }
      const dupBtn = bar.querySelector('[data-act="dup-storage"]');
      if (dupBtn) {
        dupBtn.innerHTML = typeof stats?.duplicateCount === "number" && stats.duplicateCount > 0 ? `${UI_ICONS.inbox}<span>\u91CD\u8907\u5361\u5165\u5009\u5EAB (${stats.duplicateCount})</span>` : `${UI_ICONS.inbox}<span>\u91CD\u8907\u5361\u5165\u5009\u5EAB</span>`;
      }
      this.syncLiveStatusDom();
    }
    persistSettings() {
      safeLocalStorageSet(SETTINGS_LS_KEY, JSON.stringify(this.deps.settings));
      this.deps.actionQueue.updateOptions({
        minDelayMs: this.deps.settings.rateLimitMinDelayMs,
        maxDelayMs: this.deps.settings.rateLimitMaxDelayMs,
        maxPerMinute: this.deps.settings.rateLimitMaxPerMinute
      });
      this.deps.onStateChange?.();
    }
    attachDragAndClick(el) {
      let dragging = false;
      let moved = false;
      let startX = 0;
      let startY = 0;
      let initRight = 16;
      let initBottom = 18;
      let lastToggleAt = 0;
      let lastToggleEvent = "";
      const fireFabToggle = (evType) => {
        const now = Date.now();
        if (now - lastToggleAt < 350 && lastToggleEvent !== "" && lastToggleEvent !== evType) {
          return;
        }
        lastToggleAt = now;
        lastToggleEvent = evType;
        this.toggleDrawer();
      };
      el.addEventListener("pointerdown", (e) => {
        dragging = true;
        moved = false;
        startX = e.clientX;
        startY = e.clientY;
        initRight = parseFloat(el.style.right) || 16;
        initBottom = parseFloat(el.style.bottom) || 18;
        el.setPointerCapture?.(e.pointerId);
      });
      el.addEventListener("pointermove", (e) => {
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
      el.addEventListener("pointerup", () => {
        if (!dragging) return;
        dragging = false;
        if (!moved) fireFabToggle("pointerup");
      });
      el.addEventListener("pointercancel", () => {
        dragging = false;
      });
      el.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!moved) fireFabToggle("click");
        moved = false;
      });
    }
    mergeInSquadFlags(target, items) {
      if (!items) return;
      for (const it of items) {
        if (it.inSquad && !it.isStorage && !it.isUnassigned) {
          target.add(it.id);
        }
      }
    }
    async handleSolveCurrent(streamMode = "complete") {
      if (this.busy) {
        this.showToast("\u6B63\u5728\u8B80\u53D6\u6216\u6C42\u89E3\u4E2D\uFF0C\u8ACB\u7A0D\u5019...", "info");
        return null;
      }
      const challenge = await this.deps.bridge.getCurrentChallenge();
      if (!challenge) {
        this.showToast("\u8ACB\u5148\u9032\u5165\u4EFB\u4F55 SBC \u6311\u6230\u9801\u9762", "warning");
        return null;
      }
      const isCoreWarm = Boolean(this.deps.bridge.hasWarmInventoryCache?.()) && !this.poolStale;
      const isAllWarm = Boolean(this.deps.bridge.hasAllInventoryScopesWarm?.()) && !this.poolStale;
      this.cancelPendingAutoRefresh();
      this.busy = true;
      this.setLiveStatus({
        active: true,
        stage: isAllWarm ? "solve" : "pool",
        message: isAllWarm ? "\u26A1 \u4F7F\u7528\u672C\u5730\u5FEB\u53D6\uFF08\u514D\u91CD\u8B80\u5361\u6C60\uFF09\uFF0C\u6E96\u5099\u8A08\u7B97 SBC \u65B9\u6848..." : isCoreWarm ? "\u26A1 \u6CBF\u7528\u7403\u6703\u8207\u5009\u5EAB\u5FEB\u53D6\uFF0C\u50C5\u5FEB\u901F\u540C\u6B65\u672A\u5206\u914D\uFF0F\u8F49\u6703\u5340..." : "\u6B63\u5728\u8B80\u53D6\u7403\u6703\u3001SBC \u5009\u5EAB\u53CA\u8F49\u6703\u540D\u55AE...",
        percent: isAllWarm ? 10 : 5,
        resetTimer: true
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
          const msg = "\u672A\u80FD\u8B80\u53D6\u7403\u6703\u5361\u6C60\uFF08EA \u525B\u767B\u5165\u5C1A\u672A\u5C31\u7DD2\uFF09\uFF0C\u8ACB\u7A0D\u7B49\u6578\u79D2\u5F8C\u518D\u6309\u4E00\u9375\u586B\u9663";
          this.setLiveStatus({ active: false, stage: "warning", message: msg, percent: 100 });
          this.showToast(msg, "warning");
          void this.syncInlineSBCBarDom();
          if (this.isOpen) await this.renderDrawer();
          return null;
        }
        if (challenge.kind === "traditional") {
          const runTradPlans = async (pool, warm) => {
            this.setLiveStatus({
              active: true,
              stage: "solve",
              message: warm ? `\u26A1 \u672C\u5730\u5FEB\u53D6 ${pool.length} \u5F35\uFF08\u514D\u91CD\u8B80\uFF09\uFF0C\u6B63\u5728\u8A08\u7B97 7 \u500B SBC \u65B9\u6848...` : `\u5DF2\u53D6\u5F97 ${pool.length} \u5F35\u5361\uFF0C\u958B\u59CB\u8A08\u7B97 7 \u500B SBC \u65B9\u6848...`,
              percent: 10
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
                  stage: "solve",
                  message: sp.message,
                  percent: sp.percent
                });
              }
            );
          };
          const pickPreferredTrad = (list) => {
            const prefId = this.deps.settings.defaultSbcPlan ?? "min_streamlined_cost";
            return list.find((p) => p.id === prefId && p.result.success) ?? list.find((p) => p.id === "min_streamlined_cost" && p.result.success) ?? list.find((p) => p.id === "balanced" && p.result.success) ?? list.find((p) => p.result.success) ?? list.find((p) => p.id === prefId) ?? list[0];
          };
          let plans2 = await runTradPlans(inventory, usedWarmCache);
          let preferred2 = pickPreferredTrad(plans2);
          if (!this.deps.bridge.isMock && !preferred2.result.success && !retriedColdEmpty && !this.deps.bridge.hasWarmInventoryCache?.()) {
            this.setLiveStatus({
              active: true,
              stage: "pool",
              message: "\u5075\u6E2C\u5230\u9996\u6B21\u5361\u6C60\u8B80\u53D6\u672A\u5B8C\u6574\uFF0C\u6B63\u5728\u81EA\u52D5\u5237\u65B0\u5361\u6C60\u4E26\u91CD\u65B0\u6C42\u89E3...",
              percent: 15
            });
            this.deps.bridge.invalidateCache?.();
            const retryPool = await this.fetchEnrichedInventory(this.handleInventoryProgress, true);
            if (this.countClubCards(retryPool) > 0) {
              inventory = retryPool;
              this.lastPoolCount = inventory.length;
              this.lastPoolRefreshAt = Date.now();
              this.poolStale = false;
              this.lastSolvePool = inventory.slice();
              plans2 = await runTradPlans(inventory, false);
              preferred2 = pickPreferredTrad(plans2);
            }
          }
          this.tradPlans = plans2;
          this.streamPlans = [];
          this.selectedPlanId = preferred2.id;
          const res2 = preferred2.result;
          this.lastTradResult = res2;
          this.lastStreamResult = null;
          this.liveDecimalRating = calcSquadRatingDecimal(res2.squad.map((p) => p?.rating ?? 0));
          this.setLiveStatus({
            active: true,
            stage: "save",
            message: `\u6B63\u5728\u5C07\u300C${preferred2.name}\u300D\u5BEB\u5165 EA \u4F3A\u670D\u5668...`,
            percent: 95
          });
          const saveRes = await this.deps.bridge.saveTraditionalSquad(challenge, res2.squad);
          const validCount2 = plans2.filter((p) => p.result.success).length;
          const tlFreed2 = countTransferListSlotsFreed(res2.squad);
          if (res2.success && saveRes.success) {
            const tlHint = tlFreed2.dupUnblock > 0 ? ` \xB7 \u63D0\u4EA4\u5F8C\u53EF\u9001\u56DE\u8F49\u6703\u540C\u5361 ${tlFreed2.dupUnblock} \u4F4D` : "";
            const msg = `\u5DF2\u51FA ${validCount2}/${plans2.length} \u500B\u9054\u6A19\u65B9\u6848\uFF0C\u5DF2\u5957\u7528\u300C${preferred2.name}\u300DOVR ${res2.evaluation.squadRating} / \u5316\u5B78 ${res2.evaluation.totalChem} / ${preferred2.totalStreamlinedScore} \u5206${tlHint}`;
            this.setLiveStatus({ active: false, stage: "done", message: msg, percent: 100 });
            this.showToast(msg, "success");
          } else {
            const msg = res2.warnings[0] || saveRes.message || "\u672A\u80FD\u5B8C\u5168\u6EFF\u8DB3\u6240\u6709 SBC \u689D\u4EF6";
            this.setLiveStatus({ active: false, stage: "warning", message: msg, percent: 100 });
            this.showToast(msg, "warning");
          }
          void this.syncInlineSBCBarDom();
          this.deps.onStateChange?.();
          if (this.isOpen) await this.renderDrawer();
          return res2;
        }
        if (streamMode === "duplicates_only") {
          this.setLiveStatus({
            active: true,
            stage: "solve",
            message: `\u6B63\u5728\u7BE9\u9078\u91CD\u8907\u5361\uFF0F\u5009\u5EAB\u5361\uFF08\u5361\u6C60 ${inventory.length} \u5F35\uFF09...`,
            percent: 60
          });
          await new Promise((r) => setTimeout(r, 0));
          const res2 = solveStreamlinedSBC(
            challenge,
            inventory,
            this.deps.lockManager,
            this.deps.settings,
            activeIds,
            "duplicates_only"
          );
          this.streamPlans = [];
          this.tradPlans = [];
          this.lastStreamResult = res2;
          this.lastTradResult = null;
          this.liveDecimalRating = null;
          if (res2.selectedItems.length > 0) {
            this.setLiveStatus({
              active: true,
              stage: "save",
              message: `\u6B63\u5728\u65BC EA Streamlined \u756B\u9762\u81EA\u52D5\u52FE\u9078 ${res2.selectedItems.length} \u4F4D\u91CD\u8907\u5361...`,
              percent: 92
            });
            const selRes = await this.applyStreamlinedSelection(challenge, res2.selectedItems);
            const msg = selRes.success ? `\u91CD\u8907\u5361\u65B9\u6848\uFF1A\u5DF2\u81EA\u52D5\u52FE\u9078 ${selRes.selectedCount} \u5F35 (+${res2.addedScore} \u5206)` : `\u5DF2\u7BE9\u9078\u91CD\u8907\u5361 ${res2.selectedItems.length} \u5F35 (+${res2.addedScore} \u5206)\uFF0C\u4F46\u672A\u80FD\u81EA\u52D5\u52FE\u9078\uFF1A${selRes.message}`;
            this.setLiveStatus({
              active: false,
              stage: selRes.success ? "done" : "warning",
              message: msg,
              percent: 100
            });
            this.showToast(msg, selRes.success ? "success" : "warning");
          } else {
            const msg = res2.warnings[0] || "\u6435\u5514\u5230\u53EF\u7528\u91CD\u8907\u5361";
            this.setLiveStatus({
              active: false,
              stage: "warning",
              message: msg,
              percent: 100
            });
            this.showToast(msg, "warning");
          }
          void this.syncInlineSBCBarDom();
          this.deps.onStateChange?.();
          if (this.isOpen) await this.renderDrawer();
          return res2;
        }
        this.setLiveStatus({
          active: true,
          stage: "solve",
          message: `\u5DF2\u53D6\u5F97 ${inventory.length} \u5F35\u5361\uFF0C\u8A08\u7B97 7 \u500B FC 27 Streamlined \u65B9\u6848...`,
          percent: 15
        });
        const runStreamPlans = async (pool) => solveStreamlinedSBCPlansAsync(
          challenge,
          pool,
          this.deps.lockManager,
          this.deps.settings,
          activeIds,
          (sp) => {
            this.setLiveStatus({
              active: true,
              stage: "solve",
              message: sp.message,
              percent: sp.percent
            });
          }
        );
        const pickPreferredStream = (list) => {
          const prefId = this.deps.settings.defaultSbcPlan ?? "min_streamlined_cost";
          return list.find((p) => p.id === prefId && p.result.success) ?? list.find((p) => p.id === "min_streamlined_cost" && p.result.success) ?? list.find((p) => p.id === "balanced" && p.result.success) ?? list.find((p) => p.result.success) ?? list.find((p) => p.id === prefId && p.result.selectedItems.length > 0) ?? list.find((p) => p.result.selectedItems.length > 0) ?? list[0];
        };
        let plans = await runStreamPlans(inventory);
        let preferred = pickPreferredStream(plans);
        if (!this.deps.bridge.isMock && preferred.result.selectedItems.length === 0 && !retriedColdEmpty && !this.deps.bridge.hasWarmInventoryCache?.()) {
          this.setLiveStatus({
            active: true,
            stage: "pool",
            message: "\u5075\u6E2C\u5230\u9996\u6B21\u5361\u6C60\u8B80\u53D6\u672A\u5B8C\u6574\uFF0C\u6B63\u5728\u81EA\u52D5\u5237\u65B0\u5361\u6C60\u4E26\u91CD\u65B0\u8A08\u7B97 Streamlined \u65B9\u6848...",
            percent: 15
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
            stage: "save",
            message: `\u6B63\u5728\u65BC EA Streamlined \u756B\u9762\u81EA\u52D5\u52FE\u9078\u300C${preferred.name}\u300D(${res.selectedItems.length} \u5F35)...`,
            percent: 92
          });
          const selRes = await this.applyStreamlinedSelection(challenge, res.selectedItems);
          const tlHint = tlFreed.dupUnblock > 0 ? ` \xB7 \u63D0\u4EA4\u5F8C\u53EF\u9001\u56DE\u8F49\u6703\u540C\u5361 ${tlFreed.dupUnblock} \u4F4D` : "";
          if (selRes.success) {
            const partialSelNote = selRes.selectedCount < res.selectedItems.length ? `\uFF08\u756B\u9762\u52FE\u9078 ${selRes.selectedCount}/${res.selectedItems.length} \u5F35\uFF09` : "";
            const msg = res.success ? `Streamlined \u5DF2\u51FA ${validCount}/${plans.length} \u500B\u9054\u6A19\u65B9\u6848\uFF0C\u5DF2\u81EA\u52D5\u52FE\u9078\u300C${preferred.name}\u300D${selRes.selectedCount} \u5F35 (+${res.addedScore} \u5206${tlHint})${partialSelNote}` : `\u90E8\u5206\u9032\u5EA6\u300C${preferred.name}\u300D\uFF1A\u5DF2\u81EA\u52D5\u52FE\u9078 ${selRes.selectedCount} \u5F35 (+${res.addedScore} \u5206${tlHint})${partialSelNote}`;
            this.setLiveStatus({
              active: false,
              stage: selRes.selectedCount < res.selectedItems.length ? "warning" : "done",
              message: msg,
              percent: 100
            });
            this.showToast(
              msg,
              res.success && selRes.selectedCount === res.selectedItems.length ? "success" : "info"
            );
          } else {
            const msg = `\u5DF2\u51FA ${validCount}/${plans.length} \u500B\u65B9\u6848\uFF08${preferred.name} +${res.addedScore} \u5206\uFF09\uFF0C\u4F46\u672A\u80FD\u81EA\u52D5\u52FE\u9078\uFF1A${selRes.message}`;
            this.setLiveStatus({ active: false, stage: "warning", message: msg, percent: 100 });
            this.showToast(msg, "warning");
          }
        } else {
          const msg = res.warnings[0] || "\u6435\u5514\u5230\u5408\u9069\u7403\u54E1";
          this.setLiveStatus({ active: false, stage: "warning", message: msg, percent: 100 });
          this.showToast(msg, "warning");
        }
        void this.syncInlineSBCBarDom();
        this.deps.onStateChange?.();
        if (this.isOpen) await this.renderDrawer();
        return res;
      } catch (err) {
        const msg = `\u6C42\u89E3\u767C\u751F\u932F\u8AA4\uFF1A${String(err)}`;
        this.setLiveStatus({ active: false, stage: "error", message: msg, percent: 100 });
        this.showToast(msg, "error");
        return null;
      } finally {
        this.busy = false;
        this.syncLiveStatusDom();
      }
    }
    async applyStreamlinedSelection(challenge, items) {
      if (typeof this.deps.bridge.selectStreamlinedItems === "function") {
        return this.deps.bridge.selectStreamlinedItems(challenge, items);
      }
      return {
        success: true,
        selectedCount: items.length,
        message: items.length > 0 ? `\u5DF2\u9810\u9078 ${items.length} \u4F4D\u7403\u54E1` : "\u5DF2\u6E05\u7A7A\u9810\u9078\u7403\u54E1"
      };
    }
    async handleSelectPlan(planId) {
      if (this.busy) return;
      const challenge = await this.deps.bridge.getCurrentChallenge();
      if (!challenge) return;
      if (this.solvedChallengeId && this.solvedChallengeId !== challenge.id) {
        this.solvedChallengeId = null;
        this.lastTradResult = null;
        this.lastStreamResult = null;
        this.tradPlans = [];
        this.streamPlans = [];
        await this.handleSolveCurrent("complete");
        return;
      }
      if (challenge.kind === "traditional") {
        const plan2 = this.tradPlans.find((p) => p.id === planId);
        if (!plan2) return;
        this.selectedPlanId = plan2.id;
        this.lastTradResult = plan2.result;
        this.lastStreamResult = null;
        this.liveDecimalRating = calcSquadRatingDecimal(plan2.result.squad.map((p) => p?.rating ?? 0));
        this.slotSwapHistory.clear();
        this.excludedSwapIds.clear();
        this.openSwapPickerSlot = null;
        if (plan2.result.squad.filter(Boolean).length > 0) {
          this.busy = true;
          this.setLiveStatus({
            active: true,
            stage: "save",
            message: `\u6B63\u5728\u5207\u63DB\u4E26\u5132\u5B58\u300C${plan2.name}\u300D\u81F3 EA...`,
            percent: 80,
            resetTimer: true
          });
          try {
            const saveRes = await this.deps.bridge.saveTraditionalSquad(challenge, plan2.result.squad);
            const tlFreed = countTransferListSlotsFreed(plan2.result.squad);
            const tlHint = tlFreed.dupUnblock > 0 ? ` \xB7 \u63D0\u4EA4\u5F8C\u53EF\u9001\u56DE\u8F49\u6703\u540C\u5361 ${tlFreed.dupUnblock} \u4F4D` : "";
            const msg = saveRes.success ? `\u5DF2\u5207\u63DB\u81F3\u300C${plan2.name}\u300DOVR ${plan2.result.evaluation.squadRating} / \u5316\u5B78 ${plan2.result.evaluation.totalChem} / ${plan2.totalStreamlinedScore} \u5206${tlHint}` : saveRes.message;
            this.setLiveStatus({
              active: false,
              stage: saveRes.success ? "done" : "warning",
              message: msg,
              percent: 100
            });
            this.showToast(msg, saveRes.success ? "success" : "warning");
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
        stage: "save",
        message: `\u6B63\u5728\u5207\u63DB\u4E26\u52FE\u9078\u300C${plan.name}\u300D\u5230 EA \u756B\u9762...`,
        percent: 85,
        resetTimer: true
      });
      try {
        const selRes = await this.applyStreamlinedSelection(challenge, plan.result.selectedItems);
        const msg = selRes.success ? plan.result.selectedItems.length > 0 ? `\u5DF2\u5207\u63DB\u4E26\u81EA\u52D5\u52FE\u9078\u300C${plan.name}\u300D\uFF08${selRes.selectedCount} \u5F35 \xB7 +${plan.result.addedScore} \u5206\uFF09` : `\u5DF2\u5207\u63DB\u81F3\u300C${plan.name}\u300D\uFF08\u7121\u53EF\u7528\u7403\u54E1\uFF0C\u5DF2\u6E05\u7A7A\u52FE\u9078\uFF09` : `\u5DF2\u5207\u63DB\u81F3\u300C${plan.name}\u300D\uFF0C\u4F46\u672A\u80FD\u81EA\u52D5\u52FE\u9078\uFF1A${selRes.message}`;
        this.setLiveStatus({
          active: false,
          stage: selRes.success ? "done" : "warning",
          message: msg,
          percent: 100
        });
        this.showToast(
          msg,
          selRes.success ? plan.result.selectedItems.length > 0 ? "success" : "info" : "warning"
        );
      } finally {
        this.busy = false;
        this.syncLiveStatusDom();
      }
      void this.syncInlineSBCBarDom();
      this.deps.onStateChange?.();
      if (this.isOpen) await this.renderDrawer();
    }
    async handleMoveIdleTransferToClub() {
      if (this.busy) {
        this.showToast("\u6B63\u5728\u8655\u7406\u5176\u4ED6\u64CD\u4F5C\uFF0C\u8ACB\u7A0D\u5019...", "info");
        return { movedCount: 0, message: "busy" };
      }
      this.busy = true;
      this.setLiveStatus({
        active: true,
        stage: "pack",
        message: "\u6B63\u5728\u6AA2\u67E5\u8F49\u6703\u540D\u55AE\u672A\u639B\u724C\u4E14\u7403\u6703\u7121\u91CD\u8907\u5605\u7403\u54E1...",
        percent: 15,
        resetTimer: true
      });
      try {
        const [transferItems, clubItems] = await Promise.all([
          this.deps.bridge.getTransferPlayers(true),
          this.deps.bridge.getClubPlayers(false)
        ]);
        const clubDefIds = new Set(clubItems.map((c) => c.definitionId || c.id));
        const seenDefIds = /* @__PURE__ */ new Set();
        const movable = [];
        for (const item of transferItems) {
          const defId = item.definitionId || item.id;
          if (clubDefIds.has(defId) || seenDefIds.has(defId)) continue;
          seenDefIds.add(defId);
          movable.push(item);
        }
        if (movable.length === 0) {
          const msg2 = transferItems.length === 0 ? "\u8F49\u6703\u540D\u55AE\u76EE\u524D\u7121\u672A\u639B\u724C\u5605\u9592\u7F6E\u7403\u54E1" : `\u8F49\u6703\u540D\u55AE\u6709 ${transferItems.length} \u4F4D\u9592\u7F6E\u7403\u54E1\uFF0C\u4F46\u7403\u6703\u5DF2\u6709\u540C\u5361\uFF08\u53EF\u5148\u63D0\u4EA4 SBC \u6D88\u5316\u7403\u6703\u540C\u5361\u518D\u79FB\u5165\uFF09`;
          this.setLiveStatus({ active: false, stage: "done", message: msg2, percent: 100 });
          this.showToast(msg2, "info");
          return { movedCount: 0, message: msg2 };
        }
        const movedIds = [];
        const chunkSize = 10;
        const chunks = [];
        for (let i = 0; i < movable.length; i += chunkSize) {
          chunks.push(movable.slice(i, i + chunkSize));
        }
        const tasks = chunks.map((chunk, idx) => ({
          label: `\u8F49\u6703\u540D\u55AE \u2192 \u7403\u6703 (${Math.min((idx + 1) * chunkSize, movable.length)}/${movable.length})`,
          run: async () => {
            if (this.deps.bridge.moveItemsBatch) {
              const res = await this.deps.bridge.moveItemsBatch(chunk, "club");
              if (res.movedIds.length > 0) movedIds.push(...res.movedIds);
            } else {
              for (const it of chunk) {
                const res = await this.deps.bridge.moveItem(it, "club");
                if (res.success && it.id > 0) movedIds.push(it.id);
              }
            }
          }
        }));
        await this.deps.actionQueue.runBatch(tasks, (qp) => {
          const pct = Math.max(20, Math.min(92, Math.round(qp.done / Math.max(1, qp.total) * 90)));
          this.setLiveStatus({
            active: true,
            stage: "pack",
            message: `\u6B63\u5728\u5C07\u8F49\u6703\u540D\u55AE\u79FB\u5165\u7403\u6703 (${qp.done}/${qp.total})...`,
            percent: pct
          });
        });
        if (movedIds.length > 0) {
          await this.deps.bridge.syncMainView?.({
            movedDestinations: ["transfer", "club"],
            movedIds,
            skipUnassignedFallback: true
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
        const msg = movedIds.length > 0 ? `\u2705 \u5DF2\u5C07 ${movedIds.length} \u4F4D\u8F49\u6703\u540D\u55AE\u7403\u54E1\u79FB\u5165\u7403\u6703\uFF0C\u9A30\u51FA ${movedIds.length} \u500B\u8F49\u6703\u540D\u55AE\u4F4D` : "\u672A\u6709\u7403\u54E1\u6210\u529F\u79FB\u5165\u7403\u6703\uFF08\u8ACB\u5237\u65B0\u8F49\u6703\u540D\u55AE\u78BA\u8A8D\u72C0\u614B\uFF09";
        this.setLiveStatus({
          active: false,
          stage: movedIds.length > 0 ? "done" : "warning",
          message: msg,
          percent: 100
        });
        this.showToast(msg, movedIds.length > 0 ? "success" : "warning");
        this.deps.onStateChange?.();
        if (this.isOpen) await this.renderDrawer();
        return { movedCount: movedIds.length, message: msg };
      } catch (err) {
        const msg = `\u79FB\u5165\u7403\u6703\u5931\u6557\uFF1A${String(err)}`;
        this.setLiveStatus({ active: false, stage: "error", message: msg, percent: 100 });
        this.showToast(msg, "error");
        return { movedCount: 0, message: msg };
      } finally {
        this.busy = false;
        this.syncLiveStatusDom();
      }
    }
    async handleSwapTraditionalSlot(slotIndex, specificPlayerId) {
      if (this.busy) {
        this.showToast("\u6B63\u5728\u8655\u7406\u4E2D\uFF0C\u8ACB\u7A0D\u5019...", "info");
        return false;
      }
      const challenge = await this.deps.bridge.getCurrentChallenge();
      if (!challenge || challenge.kind !== "traditional" || !this.lastTradResult) return false;
      const oldPlayer = this.lastTradResult.squad[slotIndex];
      if (!oldPlayer) return false;
      if (this.lastSolvePool.length === 0) {
        const inv = await this.fetchEnrichedInventory(this.handleInventoryProgress);
        this.lastSolvePool = inv.slice();
      }
      const activeIds = await this.deps.bridge.getActiveSquadPlayerIds();
      this.mergeInSquadFlags(activeIds, this.lastSolvePool);
      this.lastSolveActiveIds = new Set(activeIds);
      const history = this.slotSwapHistory.get(slotIndex) ?? /* @__PURE__ */ new Set();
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
          excludedIds: specificPlayerId !== void 0 ? /* @__PURE__ */ new Set() : history,
          limit: specificPlayerId !== void 0 ? 200 : 20
        }
      );
      const chosen = specificPlayerId !== void 0 ? candidates.find((c) => c.player.id === specificPlayerId) : candidates[0];
      if (!chosen) {
        this.openSwapPickerSlot = slotIndex;
        const activePlan = this.tradPlans.find((p) => p.id === this.selectedPlanId);
        const planLabel = activePlan ? `\u300C${activePlan.name}\u300D` : "\u76EE\u524D\u65B9\u6848";
        this.showToast(
          `${planLabel} \u7121\u55AE\u63DB\u66FF\u4EE3\uFF08\u9700\u9023\u52D5\u8ABF\u6574\u8A55\u5206/\u5316\u5B78\uFF09\uFF0C\u5DF2\u5C55\u958B\u9078\u55AE\u53EF\u6309\u300C\u6392\u9664\u6B64\u5361\u91CD\u7B97\u300D`,
          "warning"
        );
        if (this.isOpen) await this.renderDrawer();
        return false;
      }
      if (specificPlayerId === void 0) {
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
        stage: "save",
        message: `\u6B63\u5728\u55AE\u9EDE\u63DB\u4EBA\uFF1A${oldPlayer.name} \u2192 ${chosen.player.name} (${chosen.player.rating})...`,
        percent: 85,
        resetTimer: true
      });
      try {
        const saveRes = await this.deps.bridge.saveTraditionalSquad(challenge, newSquad);
        const msg = saveRes.success ? `\u{1F504} \u5DF2\u63DB\u4EBA\uFF1A${oldPlayer.name} (${oldPlayer.rating}) \u2192 ${chosen.player.name} (${chosen.player.rating}) \xB7 OVR ${updatedResult.evaluation.squadRating}` : saveRes.message;
        this.setLiveStatus({
          active: false,
          stage: saveRes.success ? "done" : "warning",
          message: msg,
          percent: 100
        });
        this.showToast(msg, saveRes.success ? "success" : "warning");
        void this.syncInlineSBCBarDom();
        this.deps.onStateChange?.();
        if (this.isOpen) await this.renderDrawer();
        return saveRes.success;
      } finally {
        this.busy = false;
        this.syncLiveStatusDom();
      }
    }
    async handleExcludeAndResolveTraditional(slotIndex) {
      if (this.busy) {
        this.showToast("\u6B63\u5728\u8655\u7406\u4E2D\uFF0C\u8ACB\u7A0D\u5019...", "info");
        return false;
      }
      const challenge = await this.deps.bridge.getCurrentChallenge();
      if (!challenge || challenge.kind !== "traditional" || !this.lastTradResult) return false;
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
        stage: "solve",
        message: `\u6B63\u5728\u6392\u9664 ${oldPlayer.name} (${oldPlayer.rating}) \u4E26\u5FAE\u8ABF\u91CD\u7B97\u9663\u5BB9...`,
        percent: 55,
        resetTimer: true
      });
      try {
        const res = await solveTraditionalSBCAsync(
          challenge,
          filteredPool,
          this.deps.lockManager,
          effectiveSettings,
          this.lastSolveActiveIds,
          void 0,
          costStrategy
        );
        if (!res.success) {
          this.excludedSwapIds.delete(oldPlayer.id);
          const msg2 = `\u6392\u9664 ${oldPlayer.name} \u5F8C\u76EE\u524D\u65B9\u6848\u5269\u9918\u5361\u6C60\u7121\u6CD5\u9054\u6A19\uFF08\u53EF\u5207\u63DB\u300C\u7D9C\u5408\u6700\u512A\u300D\u518D\u8A66\uFF09`;
          this.setLiveStatus({ active: false, stage: "warning", message: msg2, percent: 100 });
          this.showToast(msg2, "warning");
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
        const msg = saveRes.success ? `\u{1F6AB} \u5DF2\u6392\u9664 ${oldPlayer.name} \u4E26\u91CD\u7B97\u9054\u6A19\uFF08OVR ${res.evaluation.squadRating} / \u5316\u5B78 ${res.evaluation.totalChem}\uFF09` : saveRes.message;
        this.setLiveStatus({
          active: false,
          stage: saveRes.success ? "done" : "warning",
          message: msg,
          percent: 100
        });
        this.showToast(msg, saveRes.success ? "success" : "warning");
        void this.syncInlineSBCBarDom();
        this.deps.onStateChange?.();
        if (this.isOpen) await this.renderDrawer();
        return saveRes.success;
      } finally {
        this.busy = false;
        this.syncLiveStatusDom();
      }
    }
    async handleSwapStreamlinedItem(itemIndex, specificPlayerId) {
      if (this.busy) {
        this.showToast("\u6B63\u5728\u8655\u7406\u4E2D\uFF0C\u8ACB\u7A0D\u5019...", "info");
        return false;
      }
      const challenge = await this.deps.bridge.getCurrentChallenge();
      if (!challenge || challenge.kind !== "streamlined" || !this.lastStreamResult) return false;
      const oldItem = this.lastStreamResult.selectedItems[itemIndex];
      if (!oldItem) return false;
      if (this.lastSolvePool.length === 0) {
        const inv = await this.fetchEnrichedInventory(this.handleInventoryProgress);
        this.lastSolvePool = inv.slice();
      }
      const activeIds = await this.deps.bridge.getActiveSquadPlayerIds();
      this.mergeInSquadFlags(activeIds, this.lastSolvePool);
      this.lastSolveActiveIds = new Set(activeIds);
      const history = this.slotSwapHistory.get(itemIndex) ?? /* @__PURE__ */ new Set();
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
          excludedIds: specificPlayerId !== void 0 ? /* @__PURE__ */ new Set() : history,
          limit: specificPlayerId !== void 0 ? 200 : 20
        }
      );
      const chosen = specificPlayerId !== void 0 ? candidates.find((c) => c.player.id === specificPlayerId) : candidates[0];
      if (!chosen) {
        this.showToast("\u76EE\u524D\u65B9\u6848\u6C60\u5167\u6435\u5514\u5230\u5176\u4ED6\u9054\u6A19\u66FF\u4EE3\u7403\u54E1", "warning");
        return false;
      }
      if (specificPlayerId === void 0) {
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
          selRes.success ? `\u{1F504} \u5DF2\u63DB\u4EBA\u4E26\u540C\u6B65\u52FE\u9078\uFF1A${oldItem.name} (${oldItem.rating}) \u2192 ${chosen.player.name} (${chosen.player.rating}) \xB7 +${updatedResult.addedScore} \u5206` : `\u{1F504} \u5DF2\u63DB\u4EBA\uFF08${oldItem.name} \u2192 ${chosen.player.name}\uFF09\uFF0C\u4F46\u540C\u6B65\u52FE\u9078\u5931\u6557\uFF1A${selRes.message}`,
          selRes.success ? "success" : "warning"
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
    async handleClearCurrent() {
      const challenge = await this.deps.bridge.getCurrentChallenge();
      if (!challenge) return;
      if (challenge.kind === "traditional") {
        const empty = new Array(11).fill(null);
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
      this.showToast("\u5DF2\u6E05\u7A7A\u76EE\u524D SBC \u9810\u9078\u9663\u5BB9", "info");
      void this.syncInlineSBCBarDom();
      this.deps.onStateChange?.();
      if (this.isOpen) await this.renderDrawer();
    }
    async handleSubmitStreamlined() {
      const challenge = await this.deps.bridge.getCurrentChallenge();
      if (!challenge || challenge.kind !== "streamlined" || !this.lastStreamResult) return;
      if (this.lastStreamResult.selectedItems.length === 0) return;
      const selectedItems = this.lastStreamResult.selectedItems.slice();
      const prevScore = challenge.currentScore;
      this.setLiveStatus({
        active: true,
        stage: "save",
        message: `\u6B63\u5728\u5957\u7528 ${selectedItems.length} \u4F4D\u7403\u54E1\u5230 Streamlined SBC...`,
        percent: 85,
        resetTimer: true
      });
      const submitRes = await this.deps.bridge.submitStreamlinedItems(
        challenge,
        selectedItems
      );
      this.setLiveStatus({
        active: false,
        stage: submitRes.success ? "done" : "warning",
        message: submitRes.message,
        percent: 100
      });
      this.showToast(submitRes.message, submitRes.success ? "success" : "warning");
      if (submitRes.success) {
        if (this.deps.bridge.isMock || submitRes.newScore > prevScore) {
          this.lastStreamResult = null;
          this.streamPlans = [];
          this.handlePoolMutated({
            reason: "sbc_submit",
            challengeId: challenge.id,
            removedIds: selectedItems.map((p) => p.id),
            label: `Streamlined SBC \u5DF2\u63D0\u4EA4\uFF08\u6D88\u8017 ${selectedItems.length} \u5F35\u5361\uFF09\uFF0C\u6B63\u5728\u81EA\u52D5\u5237\u65B0\u5361\u6C60...`
          });
        }
      }
      this.deps.onStateChange?.();
      if (this.isOpen) await this.renderDrawer();
    }
    async handleApplyTemplate(template) {
      if (this.busy) {
        this.showToast("\u6B63\u5728\u8B80\u53D6\u6216\u6C42\u89E3\u4E2D\uFF0C\u8ACB\u7A0D\u5019...", "info");
        return;
      }
      const challenge = await this.deps.bridge.getCurrentChallenge();
      if (!challenge) {
        this.showToast("\u8ACB\u5148\u9032\u5165\u4EFB\u4F55 SBC \u6311\u6230\u9801\u9762", "warning");
        return;
      }
      this.cancelPendingAutoRefresh();
      this.busy = true;
      this.setLiveStatus({
        active: true,
        stage: "pool",
        message: `\u6B63\u5728\u8B80\u53D6\u5361\u6C60\u4EE5\u5957\u7528\u6A21\u677F\u300C${template.name}\u300D...`,
        percent: 10,
        resetTimer: true
      });
      try {
        const activeIds = await this.deps.bridge.getActiveSquadPlayerIds();
        const { inventory } = await this.fetchSolveReadyInventory(this.handleInventoryProgress);
        this.mergeInSquadFlags(activeIds, inventory);
        this.solvedChallengeId = challenge.id;
        this.lastSolveActiveIds = new Set(activeIds);
        this.selectedPlanId = this.deps.settings.defaultSbcPlan ?? "min_streamlined_cost";
        this.slotSwapHistory.clear();
        this.excludedSwapIds.clear();
        this.openSwapPickerSlot = null;
        if (!this.deps.bridge.isMock && this.countClubCards(inventory) === 0) {
          const msg = "\u672A\u80FD\u8B80\u53D6\u7403\u6703\u5361\u6C60\uFF08EA \u525B\u767B\u5165\u5C1A\u672A\u5C31\u7DD2\uFF09\uFF0C\u8ACB\u7A0D\u7B49\u6578\u79D2\u5F8C\u518D\u8A66";
          this.setLiveStatus({ active: false, stage: "warning", message: msg, percent: 100 });
          this.showToast(msg, "warning");
          if (this.isOpen) await this.renderDrawer();
          return;
        }
        this.setLiveStatus({
          active: true,
          stage: "solve",
          message: `\u6B63\u5728\u5957\u7528\u6A21\u677F\u300C${template.name}\u300D\u7BE9\u9078 ${inventory.length} \u5F35\u5361...`,
          percent: 65
        });
        await new Promise((r) => setTimeout(r, 0));
        const res = applyTemplate(
          template,
          challenge,
          inventory,
          this.deps.lockManager,
          this.deps.settings,
          activeIds
        );
        if (challenge.kind === "traditional") {
          this.lastTradResult = res;
          this.lastStreamResult = null;
          this.liveDecimalRating = calcSquadRatingDecimal(
            this.lastTradResult.squad.map((p) => p?.rating ?? 0)
          );
          this.setLiveStatus({
            active: true,
            stage: "save",
            message: "\u6B63\u5728\u5132\u5B58\u6A21\u677F\u9663\u5BB9\u5230 EA...",
            percent: 90
          });
          await this.deps.bridge.saveTraditionalSquad(challenge, this.lastTradResult.squad);
          const msg = `\u{1F4CB} \u5DF2\u5957\u7528\u6A21\u677F\u300C${template.name}\u300D\xB7 OVR ${this.lastTradResult.evaluation.squadRating} (${this.liveDecimalRating.decimalRating.toFixed(2)})`;
          this.setLiveStatus({ active: false, stage: "done", message: msg, percent: 100 });
          this.showToast(msg, "success");
        } else {
          this.lastStreamResult = res;
          this.lastTradResult = null;
          this.liveDecimalRating = null;
          if (this.lastStreamResult.selectedItems.length > 0) {
            this.setLiveStatus({
              active: true,
              stage: "save",
              message: `\u6B63\u5728\u65BC EA Streamlined \u756B\u9762\u81EA\u52D5\u52FE\u9078\u6A21\u677F\u300C${template.name}\u300D\u7403\u54E1...`,
              percent: 90
            });
            const selRes = await this.applyStreamlinedSelection(
              challenge,
              this.lastStreamResult.selectedItems
            );
            const msg = selRes.success ? `\u{1F4CB} \u5DF2\u5957\u7528\u6A21\u677F\u300C${template.name}\u300D\u4E26\u81EA\u52D5\u52FE\u9078 ${selRes.selectedCount} \u5F35 (+${this.lastStreamResult.addedScore} \u5206)` : `\u{1F4CB} \u5DF2\u5957\u7528\u6A21\u677F\u300C${template.name}\u300D(+${this.lastStreamResult.addedScore} \u5206)\uFF0C\u4F46\u672A\u80FD\u81EA\u52D5\u52FE\u9078\uFF1A${selRes.message}`;
            this.setLiveStatus({
              active: false,
              stage: selRes.success ? "done" : "warning",
              message: msg,
              percent: 100
            });
            this.showToast(msg, selRes.success ? "success" : "warning");
          } else {
            const msg = `\u6A21\u677F\u300C${template.name}\u300D\u672A\u6435\u5230\u5408\u9069\u7403\u54E1`;
            this.setLiveStatus({ active: false, stage: "warning", message: msg, percent: 100 });
            this.showToast(msg, "warning");
          }
        }
        this.activeTab = "sbc";
        void this.syncInlineSBCBarDom();
        this.deps.onStateChange?.();
        if (this.isOpen) await this.renderDrawer();
      } catch (err) {
        const msg = `\u5957\u7528\u6A21\u677F\u932F\u8AA4\uFF1A${String(err)}`;
        this.setLiveStatus({ active: false, stage: "error", message: msg, percent: 100 });
        this.showToast(msg, "error");
      } finally {
        this.busy = false;
        this.syncLiveStatusDom();
      }
    }
    async handleOrganizeUnassigned(mode) {
      if (this.busy) {
        this.showToast("\u6B63\u5728\u8655\u7406\u4E2D\uFF0C\u8ACB\u7A0D\u5019...", "info");
        return;
      }
      this.cancelPendingAutoRefresh();
      this.busy = true;
      const initMsg = mode === "smart_organize" ? "\u23F3 \u6B63\u5728\u8B80\u53D6\u958B\u5305\uFF0F\u672A\u5206\u914D\u5361\u7247\u4E26\u6E96\u5099\u4E00\u9375\u6574\u7406..." : "\u23F3 \u6B63\u5728\u8B80\u53D6\u672A\u5206\u914D\u91CD\u8907\u5361...";
      this.setLiveStatus({
        active: true,
        stage: "pool",
        message: initMsg,
        percent: 15,
        resetTimer: true
      });
      this.showToast(initMsg, "info");
      try {
        const unassigned = await this.deps.bridge.getUnassignedPlayers(
          this.handleInventoryProgress,
          true
        );
        const needsStorageCap = unassigned.some(
          (it) => it.isDuplicate && (!it.isTradeable || mode === "duplicates_to_storage")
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
        let summary = {
          movedToStorage: 0,
          movedToClub: 0,
          movedToTransfer: 0,
          movedIds: [],
          failed: 0,
          aborted: false
        };
        let liveSyncedBatches = 0;
        if (totalMoves > 0) {
          this.statusText = `\u6B63\u5728\u6574\u7406 ${totalMoves} \u5F35\u672A\u5206\u914D\u7403\u54E1\u5361...`;
          this.setLiveStatus({
            active: true,
            stage: "pack",
            message: this.statusText,
            percent: 25
          });
          if (this.isOpen) await this.renderDrawer();
          summary = await executeUnassignedPlan(
            plan,
            this.deps.bridge,
            this.deps.actionQueue,
            (p) => {
              this.statusText = `\u8655\u7406\u4E2D ${p.done}/${p.total}\uFF1A${p.currentLabel}`;
              const pct = p.total > 0 ? Math.round(p.done / p.total * 100) : 100;
              this.setLiveStatus({
                active: true,
                stage: "pack",
                message: this.statusText,
                percent: pct
              });
              const statusEl = this.drawer?.querySelector(".fc27e-queue-status");
              if (statusEl) statusEl.textContent = this.statusText;
            },
            async (batch) => {
              liveSyncedBatches += 1;
              await this.deps.bridge.syncMainView?.({
                movedDestinations: [batch.destination],
                movedIds: batch.movedIds,
                skipUnassignedFallback: true
              });
            }
          );
        }
        let nonPlayerMoved = 0;
        let nonPlayerIds = [];
        if (mode === "smart_organize" && !summary.aborted && typeof this.deps.bridge.moveUnassignedNonPlayersToClub === "function") {
          try {
            const nonRes = await this.deps.bridge.moveUnassignedNonPlayersToClub();
            nonPlayerMoved = nonRes.movedCount ?? 0;
            nonPlayerIds = nonRes.movedIds ?? [];
            if (nonPlayerMoved > 0) {
              liveSyncedBatches += 1;
              await this.deps.bridge.syncMainView?.({
                movedDestinations: ["club"],
                movedIds: nonPlayerIds,
                skipUnassignedFallback: true
              });
            }
          } catch {
          }
        }
        const movedTotal = summary.movedToStorage + summary.movedToClub + summary.movedToTransfer;
        const grandMoved = movedTotal + nonPlayerMoved;
        if (unassigned.length === 0 && nonPlayerMoved === 0) {
          const msg = "\u76EE\u524D\u672A\u5206\u914D\u5340\u5187\u5F85\u6574\u7406\u5605\u5361\u7247\uFF08\u5982\u6709\u5F85\u514C\u63DB\u91D1\u5E63\uFF0F\u9078\u5361\u5305\uFF0C\u8ACB\u5148\u55BA EA \u756B\u9762\u9818\u53D6\uFF09";
          this.setLiveStatus({ active: false, stage: "done", message: msg, percent: 100 });
          this.showToast(msg, "info");
          return;
        }
        if (totalMoves === 0 && nonPlayerMoved === 0) {
          const msg = "\u5187\u9700\u8981\u79FB\u52D5\u5605\u5361\u724C\uFF08\u53EF\u80FD\u5168\u90E8\u5DF2\u9396\u5B9A\u3001\u975E\u91CD\u8907\u5361\u6216 SBC \u5009\u5EAB\u5DF2\u6EFF\uFF09";
          this.setLiveStatus({ active: false, stage: "warning", message: msg, percent: 100 });
          this.showToast(msg, "warning");
          return;
        }
        if (grandMoved > 0) {
          if (liveSyncedBatches === 0) {
            const movedDestinations = [];
            if (summary.movedToStorage > 0) movedDestinations.push("storage");
            if (summary.movedToClub > 0 || nonPlayerMoved > 0) movedDestinations.push("club");
            if (summary.movedToTransfer > 0) movedDestinations.push("transfer");
            this.setLiveStatus({
              active: true,
              stage: "pack",
              message: "\u79FB\u52D5\u5B8C\u6210\uFF0C\u6B63\u5728\u540C\u6B65\u66F4\u65B0 EA \u4E3B\u4ECB\u9762...",
              percent: 95
            });
            await this.deps.bridge.syncMainView?.({
              movedDestinations,
              movedIds: [...summary.movedIds, ...nonPlayerIds],
              skipUnassignedFallback: true
            });
          }
          const snap = this.deps.bridge.getCachedInventorySnapshot?.();
          if (snap) {
            this.deps.priceService.applyPricesToItems(snap);
            this.lastPoolCount = snap.length;
            this.lastPoolRefreshAt = Date.now();
            this.lastSolvePool = snap.slice();
            this.poolStale = false;
          }
          const remainingCount = Math.max(0, unassigned.length - movedTotal);
          document.querySelectorAll(".fc27e-inline-pack-bar").forEach((bar) => {
            if (remainingCount === 0) {
              bar.remove();
            } else {
              const meta = bar.querySelector('[data-el="pack-bar-meta"]');
              if (meta) meta.textContent = `\u{1F381} \u5269\u9918\u672A\u5206\u914D\uFF1A${remainingCount} \u5F35`;
            }
          });
        }
        if (summary.aborted) {
          this.statusText = "\u5DF2\u53D6\u6D88\u57F7\u884C";
          this.setLiveStatus({ active: false, stage: "warning", message: this.statusText, percent: 100 });
          this.showToast(this.statusText, "warning");
        } else if (grandMoved === 0 && summary.failed > 0) {
          this.statusText = `\u26A0\uFE0F \u6574\u7406\u5931\u6557\uFF08${summary.failed} \u5F35\u672A\u80FD\u79FB\u52D5${summary.lastError ? `\uFF1A${summary.lastError}` : ""}\uFF09`;
          this.setLiveStatus({ active: false, stage: "error", message: this.statusText, percent: 100 });
          this.showToast(this.statusText, "error");
        } else {
          const nonPlayerText = nonPlayerMoved > 0 ? `\u3001\u6D88\u8017\u54C1 ${nonPlayerMoved}` : "";
          const failText = summary.failed > 0 ? `\uFF08\u5931\u6557 ${summary.failed} \u5F35\uFF09` : "";
          this.statusText = `\u5B8C\u6210\uFF1A\u5009\u5EAB ${summary.movedToStorage}\u3001\u7403\u6703 ${summary.movedToClub}\u3001\u8F49\u6703 ${summary.movedToTransfer}${nonPlayerText}${failText}${grandMoved > 0 && summary.failed === 0 ? "\uFF08\u5DF2\u5373\u6642\u540C\u6B65\uFF0C\u514D\u91CD\u8B80\u7403\u6703\uFF09" : ""}`;
          this.setLiveStatus({
            active: false,
            stage: summary.failed > 0 ? "warning" : "done",
            message: this.statusText,
            percent: 100
          });
          this.showToast(this.statusText, summary.failed > 0 ? "warning" : "success");
        }
        this.deps.onStateChange?.();
        if (this.isOpen) await this.renderDrawer();
      } catch (err) {
        const msg = `\u274C \u4E00\u9375\u6574\u7406\u767C\u751F\u932F\u8AA4\uFF1A${String(err)}`;
        this.statusText = msg;
        this.setLiveStatus({ active: false, stage: "error", message: msg, percent: 100 });
        this.showToast(msg, "error");
      } finally {
        this.busy = false;
        this.syncLiveStatusDom();
      }
    }
    async renderDrawer() {
      if (!this.drawer) return;
      const status = this.connectionStatus;
      const modeLabel = status === "live" ? "LIVE EA" : status === "sandbox" ? "SANDBOX" : "\u672A\u9023\u7DDA";
      const tabs = [
        { id: "sbc", label: "\u4E00\u9375 SBC" },
        { id: "templates", label: "\u689D\u4EF6\u6A21\u677F" },
        { id: "locks", label: "\u9396\u5B9A\u9632\u5446" },
        { id: "fodder", label: "Fodder \u5206\u6790" },
        { id: "pack", label: "\u958B\u5305 & \u8A2D\u5B9A" }
      ];
      this.drawer.innerHTML = `
      <div class="fc27e-drawer-header">
        <div class="fc27e-brand">
          <button type="button" class="fc27e-ws-back" data-action="close" title="\u8FD4\u56DE EA \u4E3B\u756B\u9762" aria-label="\u8FD4\u56DE">${UI_ICONS.backChevron}</button>
          ${UI_ICONS.brandMark}
          <span>FC27 Enhancer</span>
          <span class="fc27e-version-tag" data-el="plugin-version">v${PLUGIN_VERSION}</span>
          <span class="fc27e-mode-badge ${status !== "live" ? "is-mock" : ""}">${modeLabel}</span>
        </div>
        <div class="fc27e-row">
          <button type="button" class="fc27e-btn fc27e-btn-sm" data-action="reload" title="\u71B1\u91CD\u8F09\u63D2\u4EF6">${UI_ICONS.refresh}<span>\u91CD\u8F09</span></button>
          <button type="button" class="fc27e-btn fc27e-btn-sm" data-action="close" aria-label="\u95DC\u9589">${UI_ICONS.close}</button>
        </div>
      </div>
      <div class="fc27e-tabs">
        ${tabs.map(
        (t) => `<button type="button" class="fc27e-tab-btn ${this.activeTab === t.id ? "is-active" : ""}" data-tab="${t.id}">${t.label}</button>`
      ).join("")}
      </div>
      <div id="fc27e-live-status" aria-live="polite"></div>
      <div class="fc27e-drawer-body"></div>
    `;
      this.syncLiveStatusDom();
      this.drawer.querySelectorAll('[data-action="close"]').forEach((btn) => {
        btn.addEventListener("click", () => {
          this.closeDrawer();
        });
      });
      this.drawer.querySelector('[data-action="reload"]')?.addEventListener("click", () => {
        this.deps.onHotReload?.();
      });
      this.drawer.querySelectorAll("[data-tab]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.activeTab = btn.dataset.tab;
          void this.renderDrawer();
        });
      });
      const body = this.drawer.querySelector(".fc27e-drawer-body");
      switch (this.activeTab) {
        case "sbc":
          await this.renderSbcTab(body);
          break;
        case "templates":
          await this.renderTemplatesTab(body);
          break;
        case "locks":
          await this.renderLocksTab(body);
          break;
        case "fodder":
          await this.renderFodderTab(body);
          break;
        case "pack":
          await this.renderPackAndSettingsTab(body);
          break;
      }
    }
    async renderSbcTab(body) {
      const challenges = await this.deps.bridge.listChallenges?.() ?? [];
      const current = await this.deps.bridge.getCurrentChallenge();
      const selectorHtml = challenges.length > 0 ? `
      <div class="fc27e-card">
        <div class="fc27e-card-title"><span>\u5207\u63DB SBC \u6311\u6230\uFF08\u6A21\u64EC/\u5FEB\u6377\uFF09</span></div>
        <select class="fc27e-select" data-el="challenge-select">
          ${challenges.map(
        (c) => `<option value="${c.id}" ${current?.id === c.id ? "selected" : ""}>[${c.kind === "streamlined" ? "\u5206\u6578\u5236" : "\u50B3\u7D71 11 \u4EBA"}] ${c.name}</option>`
      ).join("")}
        </select>
      </div>` : "";
      if (!current) {
        body.innerHTML = `${selectorHtml}
        <div class="fc27e-card">
          <div class="fc27e-card-title">\u5C1A\u672A\u5075\u6E2C\u5230 SBC \u6311\u6230</div>
          <p style="margin:0;color:var(--fc-text-2);">\u8ACB\u5148\u55BA FC 27 Web App \u6253\u958B\u4EFB\u4F55\u50B3\u7D71\u6216 Streamlined SBC \u756B\u9762\uFF0C\u518D\u6309\u300C\u667A\u80FD\u4E00\u9375\u586B\u9663\u300D\u3002</p>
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
      const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
      const renderBadges = (p) => {
        const rb = getNonCommonRarityBadge(p);
        const rarityHtml = rb ? `<span class="fc27e-rarity-badge is-inline is-${rb.variant}" title="${esc(rb.title)}">${esc(rb.label)}</span>` : "";
        const utBadge = p.isTradeable ? '<span class="fc27e-ut-badge is-trd" title="\u53EF\u4EA4\u6613">TRD</span>' : '<span class="fc27e-ut-badge is-ut" title="\u4E0D\u53EF\u4EA4\u6613">\u2298UT</span>';
        const tlBadge = p.hasTransferListDuplicate ? `<span class="fc27e-ut-badge is-tl-dup" title="\u8F49\u6703\u540D\u55AE\u6709 ${p.transferListDupCount ?? 1} \u5F35\u540C\u5361\u7B49\u5165\u6703\uFF1B\u5148\u7528\u7403\u6703\u5462\u5F35\u63D0\u4EA4 SBC\uFF0C\u63D0\u4EA4\u5F8C\u518D\u5C07\u8F49\u6703\u540C\u5361\u9001\u8FD4\u7403\u6703">\u91CB\u653ETL</span>` : "";
        const origin = p.sourceTag !== "UT" && p.sourceTag !== "TRD" && p.sourceTag !== "TL" ? `<span class="fc27e-source-tag fc27e-tag-${p.sourceTag.toLowerCase()}">${p.sourceTag}</span>` : "";
        return `<span class="fc27e-row" style="gap:3px;">${rarityHtml}${utBadge}${tlBadge}${origin}</span>`;
      };
      const lookupChallengeCommunity = (ch) => this.deps.sbcCommunityService?.lookup({
        setId: ch.setId,
        imageId: ch.setImageId,
        rewardDefIds: extractRewardDefIds(ch.awards),
        setName: ch.setName,
        name: ch.name
      }) ?? null;
      const renderVerdictCardHtml = (assessment) => {
        const marketStr = assessment.estimatedMarketCost !== null ? formatCompactPrice(assessment.estimatedMarketCost) : "\u2014";
        let cashValHtml;
        let cashLblHtml;
        if (assessment.personalCashCost === 0) {
          cashValHtml = `<div class="fc27e-stat-val is-free" data-el="verdict-cash">0 \u91D1\u5E63</div>`;
          cashLblHtml = `<div class="fc27e-stat-lbl">\u4F60\u5BE6\u4ED8 (${assessment.untradeableCoveragePct ?? 100}% UT)</div>`;
        } else if (assessment.personalCashCost !== null && assessment.personalCashCost > 0) {
          cashValHtml = `<div class="fc27e-stat-val" data-el="verdict-cash">${formatCompactPrice(
            assessment.personalCashCost
          )}</div>`;
          cashLblHtml = `<div class="fc27e-stat-lbl">\u4F60\u5BE6\u4ED8 (${assessment.untradeableCoveragePct ?? 0}% UT)</div>`;
        } else {
          cashValHtml = `<div class="fc27e-stat-val" data-el="verdict-cash" style="font-size:12px;color:var(--fc-text-2);">\u5F85\u6C42\u89E3</div>`;
          cashLblHtml = `<div class="fc27e-stat-lbl">\u6309\u6C42\u89E3\u8A08\u5BE6\u4ED8</div>`;
        }
        const rewardValText = assessment.estimatedRewardValue !== null ? formatCompactPrice(assessment.estimatedRewardValue) : assessment.rewardMetaTier ? `Meta ${assessment.rewardMetaTier}` : "\u67E5\u793E\u7FA4";
        const rewardLblText = assessment.estimatedRewardValue !== null && assessment.roiRatio !== null ? `\u734E\u52F5\u4F30\u503C (${assessment.roiRatio.toFixed(2)}\xD7)` : assessment.rewardMetaTier ? "\u7403\u54E1\u5F37\u5EA6" : "\u734E\u52F5\u4F30\u503C";
        const comm = assessment.communityRating;
        let communityBoxHtml = "";
        if (comm && comm.totalVotes > 0) {
          const tierCls = comm.upvotePct >= 75 ? "is-high" : comm.upvotePct >= 50 ? "is-mid" : "is-low";
          const isUp = comm.upvotePct >= 50;
          communityBoxHtml = `
          <div class="fc27e-comm-box" data-el="sbc-community-box" data-comm-pct="${comm.upvotePct}" data-comm-votes="${comm.totalVotes}">
            <div class="fc27e-comm-head">
              <span>\u793E\u7FA4\u8A55\u5206 <span class="fc27e-comm-pct ${tierCls}">${isUp ? UI_ICONS.thumbUp : UI_ICONS.thumbDown}${comm.upvotePct}% \u597D\u8A55</span></span>
              <span class="fc27e-comm-votes">${comm.upVotes}${UI_ICONS.thumbUp}<span class="fc27e-sr-only">\u{1F44D}</span> / ${comm.downVotes}${UI_ICONS.thumbDown}<span class="fc27e-sr-only">\u{1F44E}</span> \xB7 \u5171 ${comm.totalVotes} \u7968</span>
            </div>
            <div class="fc27e-comm-bar-track" title="EasySBC \u5BE6\u6642\u793E\u7FA4\u6295\u7968\uFF1A${comm.upVotes} \u8B9A / ${comm.downVotes} \u8E29">
              <div class="fc27e-comm-bar-up" style="width:${Math.max(0, Math.min(100, comm.upvotePct))}%"></div>
            </div>
          </div>`;
        }
        const flagsHtml = assessment.flags.length > 0 ? `<div class="fc27e-verdict-flags">${assessment.flags.map((f) => `<span class="fc27e-chip">${esc(f)}</span>`).join("")}</div>` : "";
        const reasonsHtml = assessment.reasons.length > 0 ? `<ul class="fc27e-verdict-reasons">${assessment.reasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>` : "";
        const easySbcUrl = assessment.easySbcUrl || "https://www.easysbc.io/sbc";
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
            <div class="fc27e-stat"><div class="fc27e-stat-val">${marketStr}</div><div class="fc27e-stat-lbl">\u9810\u4F30\u5E02\u50F9</div></div>
            <div class="fc27e-stat">${cashValHtml}${cashLblHtml}</div>
            <div class="fc27e-stat"><div class="fc27e-stat-val">${esc(rewardValText)}</div><div class="fc27e-stat-lbl">${esc(rewardLblText)}</div></div>
          </div>
          <div class="fc27e-verdict-reward"><strong>\u734E\u52F5\uFF1A</strong>${esc(assessment.rewardSummary)}</div>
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
      const defaultPlanId = this.deps.settings.defaultSbcPlan ?? "min_streamlined_cost";
      const defaultPlanBarHtml = `
      <div class="fc27e-inline-bind-row" style="margin-top:8px;">
        <span style="display:inline-flex;align-items:center;gap:4px;white-space:nowrap;">${UI_ICONS.diamond}<span>\u9810\u8A2D\u65B9\u6848</span></span>
        <select class="fc27e-hub-sort" data-el="sbc-default-plan" style="flex:1;min-width:120px;">
          ${SBC_PLAN_CHOICES.map(
        (opt) => `<option value="${opt.id}" ${defaultPlanId === opt.id ? "selected" : ""}>${esc(
          opt.label
        )}</option>`
      ).join("")}
        </select>
      </div>`;
      const boundTplBarHtml = `
      ${defaultPlanBarHtml}
      <div class="fc27e-inline-bind-row" style="margin-top:6px;">
        <span style="display:inline-flex;align-items:center;gap:4px;white-space:nowrap;">${UI_ICONS.pin}<span>\u7D81\u5B9A\u6A21\u677F</span></span>
        <select class="fc27e-hub-sort" data-el="sbc-bind-select" style="flex:1;min-width:120px;">
          <option value="">\uFF08\u672A\u7D81\u5B9A \xB7 Alt+T \u7528\u9810\u8A2D\uFF09</option>
          ${allTemplates.map(
        (t) => `<option value="${esc(t.id)}" ${boundTpl?.id === t.id ? "selected" : ""}>${esc(
          t.name
        )}${t.recipeText ? ` [${esc(t.recipeText)}]` : ""}</option>`
      ).join("")}
        </select>
        <button type="button" class="fc27e-btn fc27e-btn-sm" data-el="btn-apply-bound" ${boundTpl ? "" : "disabled"}>${UI_ICONS.doc}<span>\u5957\u7528</span></button>
      </div>`;
      if (current.kind === "traditional") {
        const trad = current;
        const ev = this.lastTradResult?.evaluation;
        const activePlan = this.tradPlans.find((p) => p.id === this.selectedPlanId);
        const tradVerdictHtml = renderVerdictCardHtml(
          evaluateSBCChallengeValue(
            trad,
            { traditional: this.lastTradResult },
            {
              communityRating: lookupChallengeCommunity(trad),
              platform: this.deps.settings.pricePlatform
            }
          )
        );
        const sbsCost = this.lastTradResult?.totalStreamlinedScore ?? activePlan?.totalStreamlinedScore ?? this.lastTradResult?.squad.reduce((s, p) => s + (p ? calcStreamlinedItemScore(p) : 0), 0) ?? 0;
        const plansHtml = this.tradPlans.length > 0 ? `
        <div class="fc27e-card">
          <div class="fc27e-card-title">
            <span>\u591A\u65B9\u6848\u5C0D\u6BD4\uFF08\u9EDE\u64CA\u5373\u6642\u5207\u63DB\u586B\u5165\uFF09</span>
            <span class="fc27e-chip is-pass">${this.tradPlans.filter((p) => p.result.success).length}/${this.tradPlans.length} \u9054\u6A19</span>
          </div>
          <div class="fc27e-plan-grid">
            ${this.tradPlans.map((plan) => {
          const ok = plan.result.success;
          const sel = plan.id === this.selectedPlanId;
          const isDef = plan.id === defaultPlanId;
          const featured = isDef ? "is-featured" : "";
          const tlFreed = countTransferListSlotsFreed(plan.result.squad);
          return `<button type="button" class="fc27e-plan-card ${featured} ${sel ? "is-selected" : ""} ${ok ? "" : "is-failed"}" data-plan-id="${plan.id}" title="${esc(plan.description)}">
                  <div class="fc27e-plan-head">
                    <span class="fc27e-plan-title">${renderPlanIcon(plan.id)}<span>${plan.name}</span>${isDef ? '<span class="fc27e-chip is-default-tag">\u9810\u8A2D</span>' : ""}</span>
                    <span class="fc27e-chip ${ok ? "is-pass" : "is-fail"}">${ok ? "\u9054\u6A19" : "\u4E0D\u8DB3"}</span>
                  </div>
                  <div class="fc27e-plan-metrics">
                    <span>OVR <strong>${plan.result.evaluation.squadRating}</strong></span>
                    <span>\u5E02\u50F9 <strong>${formatCompactPrice(plan.result.totalCoinValue)}</strong></span>
                    <span>\u5206\u503C <strong>${plan.totalStreamlinedScore}</strong></span>
                    ${tlFreed.total > 0 ? `<span style="color:var(--fc-amber);">\u91CB\u653ETL <strong>${tlFreed.total}</strong></span>` : ""}
                  </div>
                </button>`;
        }).join("")}
          </div>
        </div>` : "";
        const poolBadgeHtml = this.lastPoolCount !== null ? `<span class="fc27e-chip ${this.poolStale ? "is-fail" : "is-pass"}">${this.poolStale ? "\u5361\u6C60\u5F85\u66F4\u65B0" : `\u5361\u6C60 ${this.lastPoolCount} \u5F35 \xB7 \u5DF2\u540C\u6B65`}</span>` : "";
        const tradRowsHtml = this.lastTradResult ? this.lastTradResult.squad.map((p, i) => {
          if (!p) return "";
          const pPosText = formatPlayablePositions(p);
          const pickerOpen = this.openSwapPickerSlot === i;
          let pickerHtml = "";
          if (pickerOpen) {
            const cands = findTraditionalSlotReplacements(
              trad,
              this.lastTradResult.squad,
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
                      <span>\u66FF\u63DB <strong>${trad.formation[i]} ${esc(p.name)}</strong>\uFF08\u5408\u898F\u5019\u9078 ${cands.length} \u4F4D\uFF09</span>
                      <button type="button" class="fc27e-swap-btn" data-close-picker="1">${UI_ICONS.close}</button>
                    </div>
                    ${cands.length === 0 ? '<div style="font-size:11px;color:var(--fc-amber);padding:4px 2px;">\u6B64\u4F4D\u5C6C\u8A55\u5206\uFF0F\u5316\u5B78\u95DC\u9375\u4F4D\uFF0C\u7121\u6CD5\u55AE\u63DB\u800C\u4E0D\u5F71\u97FF\u5176\u4ED6\u4F4D\u7F6E\uFF1B\u53EF\u6309\u4E0B\u65B9\u6392\u9664\u6B64\u5361\u4E26\u5FAE\u8ABF\u91CD\u7B97\uFF1A</div>' : cands.map(
              (c) => `
                          <button type="button" class="fc27e-swap-option" data-pick-trad-slot="${i}" data-pick-trad-id="${c.player.id}">
                            <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                              <strong>${c.player.rating}</strong> ${esc(c.player.name)}
                              <span class="fc27e-pos-inline">${esc(formatPlayablePositions(c.player))}${c.inPosition ? "\xB7\u5C0D\u4F4D" : ""}</span>
                            </span>
                            <span class="fc27e-row" style="gap:3px;flex-shrink:0;">
                              ${renderBadges(c.player)}
                              <span style="color:var(--fc-text-2);font-size:10px;">OVR ${c.squadRating} \xB7 ${formatCompactPrice(
                c.coinValue
              )}</span>
                            </span>
                          </button>`
            ).join("")}
                    <button type="button" class="fc27e-btn fc27e-btn-sm" style="margin-top:2px;width:100%;" data-exclude-slot="${i}">
                      ${UI_ICONS.ban}<span>\u6392\u9664 ${esc(p.name)} \u4E26\u5FAE\u8ABF\u91CD\u7B97\uFF08\u53EF\u9023\u52D5\u8ABF\u6574\u5176\u4ED6\u4F4D\u7F6E\uFF09</span>
                    </button>
                  </div>`;
          }
          return `<div class="fc27e-player-row" data-squad-slot="${i}">
                <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="\u53EF\u6253\u4F4D\u7F6E\uFF1A${esc(pPosText)}">
                  <strong>${trad.formation[i]}</strong> ${esc(p.name)} (${p.rating})<span class="fc27e-pos-inline">${esc(pPosText)}</span>
                </span>
                <span class="fc27e-row" style="gap:3px;flex-shrink:0;">
                  ${renderBadges(p)}
                  <button type="button" class="fc27e-swap-btn" data-swap-slot="${i}" title="\u55AE\u9EDE\u5373\u6642\u63DB\u8D70\u5462\u4F4D\u7403\u54E1\uFF08\u4FDD\u6301\u76EE\u524D\u65B9\u6848\u898F\u5247\u53CA\u9054\u6A19\uFF09">${UI_ICONS.swap}<span>\u63DB</span></button>
                  <button type="button" class="fc27e-swap-btn ${pickerOpen ? "is-active" : ""}" data-pick-slot="${i}" title="\u5C55\u958B\u5019\u9078\u66FF\u4EE3\u7403\u54E1\u6E05\u55AE">\u25BE</button>
                </span>
              </div>${pickerHtml}`;
        }).join("") : "";
        const tradDecimal = this.lastTradResult ? calcSquadRatingDecimal(this.lastTradResult.squad.map((p) => p?.rating ?? 0)) : null;
        body.innerHTML = `
        ${selectorHtml}
        <div class="fc27e-card">
          <div class="fc27e-card-title">
            <span>${esc(trad.name)}</span>
            <span class="fc27e-row" style="gap:4px;">${softbanPillHtml}${poolBadgeHtml}<span class="fc27e-chip">${trad.formationName}</span></span>
          </div>
          <div class="fc27e-row" style="margin-bottom:8px;">
            <button type="button" class="fc27e-btn fc27e-btn-primary" data-el="btn-solve">${UI_ICONS.bolt}<span>\u591A\u65B9\u6848\u4E00\u9375\u6C42\u89E3</span></button>
            <button type="button" class="fc27e-btn" data-el="btn-clear">${UI_ICONS.trash}<span>\u6E05\u7A7A</span></button>
            <button type="button" class="fc27e-btn fc27e-btn-sm" data-el="btn-refresh-pool" title="\u7ACB\u5373\u91CD\u65B0\u8B80\u53D6\u7403\u6703\u3001\u5009\u5EAB\u8207\u672A\u5206\u914D\u5361\u6C60">${UI_ICONS.refresh}<span>\u5237\u65B0\u5361\u6C60</span></button>
            ${this.pendingReturnTlDefIds.size > 0 ? `<button type="button" class="fc27e-btn fc27e-btn-success fc27e-btn-sm" data-el="btn-return-tl" title="\u5C07\u525B\u624D\u63D0\u4EA4 SBC \u6240\u91CB\u653E\u5605\u8F49\u6703\u540D\u55AE\u540C\u5361\u9001\u8FD4\u7403\u6703">${UI_ICONS.inbox}<span>\u8F49\u6703\u540C\u5361\u9001\u8FD4\u7403\u6703 (${this.pendingReturnTlDefIds.size})</span></button>` : ""}
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:5px;">
            ${ev ? ev.details.map(
          (d) => `<span class="fc27e-chip ${d.passed ? "is-pass" : "is-fail"}">${d.passed ? "\u2713" : "\u2717"} ${esc(d.message)}</span>`
        ).join("") : trad.constraints.map((c) => {
          if (c.label) return `<span class="fc27e-chip">${esc(c.label)}</span>`;
          const val = c.count > 0 ? c.count : c.eligibilityValues[0] ?? "\u5168\u54E1";
          return `<span class="fc27e-chip">${c.requirementKey} ${c.scope === "GREATER" ? "\u2265" : c.scope === "LOWER" ? "\u2264" : "="} ${val}</span>`;
        }).join("")}
          </div>
          ${boundTplBarHtml}
        </div>
        ${tradVerdictHtml}
        ${plansHtml}
        ${this.lastTradResult ? `
        <div class="fc27e-card">
          <div class="fc27e-card-title">
            <span class="fc27e-card-title-main">${activePlan ? `${renderPlanIcon(activePlan.id)}<span>${activePlan.name}</span>` : "<span>\u6C42\u89E3\u7D50\u679C</span>"}<span class="fc27e-chip ${this.lastTradResult.success ? "is-pass" : "is-fail"}">${this.lastTradResult.success ? "\u9054\u6A19" : "\u90E8\u5206\u7B26\u5408"}</span></span>
            <span style="font-size:11px;color:var(--fc-text-2);">${this.lastTradResult.elapsedMs}ms</span>
          </div>
          <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px;margin-bottom:8px;">
            <div class="fc27e-stat" title="EA \u5B98\u65B9 11 \u4EBA\u7CBE\u78BA\u516C\u5F0F\uFF08\u5C0F\u6578 ${tradDecimal ? tradDecimal.decimalRating.toFixed(2) : "\u2014"}${tradDecimal && tradDecimal.pointsToNext > 0 && tradDecimal.nextRating <= 99 ? ` \xB7 \u518D\u52A0 ${tradDecimal.pointsToNext} \u5206\u5347 ${tradDecimal.nextRating}` : ""}\uFF09"><div class="fc27e-stat-val">${this.lastTradResult.evaluation.squadRating}</div><div class="fc27e-stat-lbl" data-el="drawer-decimal-rating">${tradDecimal ? `${tradDecimal.decimalRating.toFixed(2)}${tradDecimal.pointsToNext > 0 && tradDecimal.nextRating <= 99 ? ` \xB7 \u5DEE${tradDecimal.pointsToNext}\u5347${tradDecimal.nextRating}` : ""}` : trad.brickIndices.length > 0 ? `\u8A55\u5206(\u542B${trad.brickIndices.length}\u78DA)` : "\u8A55\u5206"}</div></div>
            <div class="fc27e-stat"><div class="fc27e-stat-val">${this.lastTradResult.evaluation.totalChem}</div><div class="fc27e-stat-lbl">\u5316\u5B78</div></div>
            <div class="fc27e-stat"><div class="fc27e-stat-val">${formatCompactPrice(this.lastTradResult.totalCoinValue)}</div><div class="fc27e-stat-lbl">\u9810\u4F30\u91D1\u5E63</div></div>
            <div class="fc27e-stat"><div class="fc27e-stat-val">${sbsCost}</div><div class="fc27e-stat-lbl">Streamline\u5206</div></div>
          </div>
          <div style="font-size:11px;color:var(--fc-text-2);margin-bottom:4px;">
            \u4F86\u6E90\uFF1A\u5009\u5EAB ${this.lastTradResult.usedScopesSummary.storage} \xB7 \u91CD\u8907\u5361 ${this.lastTradResult.usedScopesSummary.duplicate} \xB7 \u7403\u6703 ${this.lastTradResult.usedScopesSummary.club} \xB7 \u672A\u5206\u914D ${this.lastTradResult.usedScopesSummary.unassigned}${(() => {
          const dupUnblock = countTransferListSlotsFreed(this.lastTradResult.squad).dupUnblock;
          return dupUnblock > 0 ? ` \xB7 <strong style="color:var(--fc-green);">\u63D0\u4EA4\u5F8C\u53EF\u9001\u56DE\u8F49\u6703\u540C\u5361 ${dupUnblock} \u4F4D</strong>` : "";
        })()}
          </div>
          <div style="font-size:10px;color:var(--fc-text-3);margin-bottom:6px;">
            \u6309\u300C\u63DB\u300D\u55AE\u9EDE\u5373\u6642\u63DB\u8D70\u8A72\u7403\u54E1\uFF08\u4FDD\u6301\u5176\u9918\u4F4D\u7F6E\u4E0D\u8B8A\uFF09\uFF0C\u6309\u300C\u25BE\u300D\u81EA\u9078\u66FF\u4EE3\u5361
          </div>
          ${tradRowsHtml}
        </div>` : ""}
      `;
      } else {
        const st = current;
        const pct = Math.min(100, Math.round(st.currentScore / Math.max(1, st.targetScore) * 100));
        const preview = this.lastStreamResult;
        const activePlan = this.streamPlans.find((p) => p.id === this.selectedPlanId);
        const streamVerdictHtml = renderVerdictCardHtml(
          evaluateSBCChallengeValue(
            st,
            { streamlined: preview },
            {
              communityRating: lookupChallengeCommunity(st),
              platform: this.deps.settings.pricePlatform
            }
          )
        );
        const poolBadgeHtml = this.lastPoolCount !== null ? `<span class="fc27e-chip ${this.poolStale ? "is-fail" : "is-pass"}">${this.poolStale ? "\u5361\u6C60\u5F85\u66F4\u65B0" : `\u5361\u6C60 ${this.lastPoolCount} \u5F35 \xB7 \u5DF2\u540C\u6B65`}</span>` : "";
        const streamPlansHtml = this.streamPlans.length > 0 ? `
        <div class="fc27e-card">
          <div class="fc27e-card-title">
            <span>Streamlined \u591A\u65B9\u6848\uFF08\u9EDE\u64CA\u5207\u63DB\uFF09</span>
            <span class="fc27e-chip is-pass">${this.streamPlans.filter((p) => p.result.success).length}/${this.streamPlans.length} \u9054\u6A19</span>
          </div>
          <div class="fc27e-plan-grid">
            ${this.streamPlans.map((plan) => {
          const ok = plan.result.success;
          const partial = plan.result.partial;
          const sel = plan.id === this.selectedPlanId;
          const isDef = plan.id === defaultPlanId;
          const featured = isDef ? "is-featured" : "";
          const tlFreed = countTransferListSlotsFreed(plan.result.selectedItems);
          return `<button type="button" class="fc27e-plan-card ${featured} ${sel ? "is-selected" : ""} ${ok || partial ? "" : "is-failed"}" data-plan-id="${plan.id}" title="${esc(plan.description)}">
                  <div class="fc27e-plan-head">
                    <span class="fc27e-plan-title">${renderPlanIcon(plan.id)}<span>${plan.name}</span>${isDef ? '<span class="fc27e-chip is-default-tag">\u9810\u8A2D</span>' : ""}</span>
                    <span class="fc27e-chip ${ok ? "is-pass" : "is-fail"}">${ok ? "\u9054\u6A19" : partial ? "\u90E8\u5206" : "\u7121\u5361"}</span>
                  </div>
                  <div class="fc27e-plan-metrics">
                    <span>+<strong>${plan.result.addedScore}</strong>\u5206</span>
                    <span>\u6EA2\u51FA <strong>${plan.result.overshoot}</strong></span>
                    <span>\u5E02\u50F9 <strong>${formatCompactPrice(plan.result.totalCoinValue)}</strong></span>
                    ${tlFreed.total > 0 ? `<span style="color:var(--fc-amber);">\u91CB\u653ETL <strong>${tlFreed.total}</strong></span>` : ""}
                  </div>
                </button>`;
        }).join("")}
          </div>
        </div>` : "";
        const streamRowsHtml = preview ? preview.selectedItems.map((p, idx) => {
          const pPosText = formatPlayablePositions(p);
          const pickerOpen = this.openSwapPickerSlot === idx;
          let pickerHtml = "";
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
                      <span>\u66FF\u63DB <strong>${esc(p.name)} (${p.rating})</strong>\uFF08\u5408\u898F\u5019\u9078 ${cands.length} \u4F4D\uFF09</span>
                      <button type="button" class="fc27e-swap-btn" data-close-picker="1">${UI_ICONS.close}</button>
                    </div>
                    ${cands.length === 0 ? '<div style="font-size:11px;color:var(--fc-amber);padding:4px 2px;">\u6B64\u65B9\u6848\u6C60\u5167\u7121\u5176\u4ED6\u9054\u6A19\u66FF\u4EE3\u7403\u54E1</div>' : cands.map(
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
            ).join("")}
                  </div>`;
          }
          return `<div class="fc27e-player-row" data-stream-slot="${idx}">
                <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="\u53EF\u6253\u4F4D\u7F6E\uFF1A${esc(pPosText)}">
                  ${esc(p.name)} (${p.rating})<span class="fc27e-pos-inline">${esc(pPosText)}</span>
                </span>
                <span class="fc27e-row" style="gap:3px;flex-shrink:0;">
                  ${renderBadges(p)}
                  <strong style="color:var(--fc-text-1);font-size:11px;">+${calcStreamlinedItemScore(p)}</strong>
                  <button type="button" class="fc27e-swap-btn" data-swap-stream="${idx}" title="\u55AE\u9EDE\u5373\u6642\u66F4\u63DB\u6B64\u5F35\u5361">${UI_ICONS.swap}<span>\u63DB</span></button>
                  <button type="button" class="fc27e-swap-btn ${pickerOpen ? "is-active" : ""}" data-pick-stream="${idx}" title="\u5C55\u958B\u5019\u9078\u66FF\u4EE3\u7403\u54E1\u6E05\u55AE">\u25BE</button>
                </span>
              </div>${pickerHtml}`;
        }).join("") : "";
        body.innerHTML = `
        ${selectorHtml}
        <div class="fc27e-card">
          <div class="fc27e-card-title">
            <span>${esc(st.name)}</span>
            <span class="fc27e-row" style="gap:4px;">${softbanPillHtml}${poolBadgeHtml}<span class="fc27e-chip is-pass">FC 27 \u5206\u6578\u5236</span></span>
          </div>
          <div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:4px;color:var(--fc-text-2);">
            <span>\u76EE\u524D\u9032\u5EA6\uFF1A<strong>${st.currentScore}</strong> / ${st.targetScore}</span>
            <span>${pct}%</span>
          </div>
          <div class="fc27e-bar-track" style="margin-bottom:10px;">
            <div class="fc27e-bar-fill" style="width:${pct}%"></div>
          </div>
          <div class="fc27e-row">
            <button type="button" class="fc27e-btn fc27e-btn-primary" data-el="btn-solve">${UI_ICONS.bolt}<span>\u591A\u65B9\u6848\u4E00\u9375\u8A08\u7B97</span></button>
            <button type="button" class="fc27e-btn" data-el="btn-solve-dups">${UI_ICONS.layers}<span>\u53EA\u4EA4\u91CD\u8907\u5361</span></button>
            <button type="button" class="fc27e-btn" data-el="btn-clear">${UI_ICONS.trash}<span>\u91CD\u7F6E</span></button>
            <button type="button" class="fc27e-btn fc27e-btn-sm" data-el="btn-refresh-pool" title="\u7ACB\u5373\u91CD\u65B0\u8B80\u53D6\u7403\u6703\u3001\u5009\u5EAB\u8207\u672A\u5206\u914D\u5361\u6C60">${UI_ICONS.refresh}<span>\u5237\u65B0\u5361\u6C60</span></button>
            ${this.pendingReturnTlDefIds.size > 0 ? `<button type="button" class="fc27e-btn fc27e-btn-success fc27e-btn-sm" data-el="btn-return-tl" title="\u5C07\u525B\u624D\u63D0\u4EA4 SBC \u6240\u91CB\u653E\u5605\u8F49\u6703\u540D\u55AE\u540C\u5361\u9001\u8FD4\u7403\u6703">${UI_ICONS.inbox}<span>\u8F49\u6703\u540C\u5361\u9001\u8FD4\u7403\u6703 (${this.pendingReturnTlDefIds.size})</span></button>` : ""}
          </div>
          ${boundTplBarHtml}
        </div>
        ${streamVerdictHtml}
        ${streamPlansHtml}
        ${preview ? `
        <div class="fc27e-card">
          <div class="fc27e-card-title">
            <span class="fc27e-card-title-main">${activePlan ? `${renderPlanIcon(activePlan.id)}<span>${activePlan.name}\uFF1A</span>` : ""}<span>\u9810\u9078 ${preview.selectedItems.length} \u5F35 (+${preview.addedScore} \u5206)</span></span>
            <span class="fc27e-chip ${preview.success ? "is-pass" : "is-fail"}">${preview.success ? `\u9054\u6A19 (\u8D85\u51FA ${preview.overshoot})` : "\u90E8\u5206\u9032\u5EA6"}</span>
          </div>
          <div style="font-size:10px;color:var(--fc-text-3);margin-bottom:6px;">
            \u6309\u300C\u63DB\u300D\u55AE\u9EDE\u66F4\u63DB\u55AE\u5F35\u5361\uFF0C\u6216\u6309\u300C\u25BE\u300D\u81EA\u9078\u66FF\u4EE3\u5361
          </div>
          <div style="margin-bottom:8px;">
            ${streamRowsHtml}
          </div>
          <button type="button" class="fc27e-btn fc27e-btn-success" style="width:100%;" data-el="btn-submit-stream">
            ${UI_ICONS.check}<span>${this.deps.bridge.isMock ? `\u63D0\u4EA4\u5462 ${preview.selectedItems.length} \u5F35\u7403\u54E1\u9032\u5EA6` : `\u91CD\u65B0\u540C\u6B65\u52FE\u9078\u5462 ${preview.selectedItems.length} \u5F35\u5230 EA \u756B\u9762`}</span>
          </button>
        </div>` : ""}
      `;
      }
      body.querySelector('[data-el="challenge-select"]')?.addEventListener("change", async (e) => {
        const id = e.target.value;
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
      body.querySelector('[data-el="sbc-default-plan"]')?.addEventListener("change", (e) => {
        const nextPlan = e.target.value;
        if (!nextPlan) return;
        this.deps.settings.defaultSbcPlan = nextPlan;
        this.persistSettings();
        const label = SBC_PLAN_CHOICES.find((c) => c.id === nextPlan)?.label ?? nextPlan;
        this.showToast(`\u9810\u8A2D SBC \u6C42\u89E3\u65B9\u6848\u5DF2\u8A2D\u70BA\u300C${label}\u300D`, "info");
        if (this.tradPlans.some((p) => p.id === nextPlan) || this.streamPlans.some((p) => p.id === nextPlan)) {
          void this.handleSelectPlan(nextPlan);
        } else {
          void this.renderDrawer();
        }
      });
      body.querySelector('[data-el="sbc-bind-select"]')?.addEventListener("change", (e) => {
        const tplId = e.target.value;
        if (!tplId) {
          this.deps.templateStore.unbindChallenge(current);
          this.showToast(`\u5DF2\u53D6\u6D88\u300C${current.name}\u300D\u5605\u6A21\u677F\u7D81\u5B9A`, "info");
        } else if (this.deps.templateStore.bindToChallenge(current, tplId)) {
          const tpl = this.deps.templateStore.getById(tplId);
          this.showToast(`\u5DF2\u5C07\u6A21\u677F\u300C${tpl?.name ?? tplId}\u300D\u7D81\u5B9A\u81F3\u300C${current.name}\u300D`, "success");
        }
        void this.renderDrawer();
      });
      body.querySelector('[data-el="btn-apply-bound"]')?.addEventListener("click", () => {
        const bound = this.deps.templateStore.getBoundTemplate(current);
        if (bound) void this.handleApplyTemplate(bound);
      });
      body.querySelectorAll("[data-plan-id]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const pid = btn.dataset.planId;
          if (pid) void this.handleSelectPlan(pid);
        });
      });
      body.querySelectorAll("[data-swap-slot]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = Number(btn.dataset.swapSlot);
          if (Number.isInteger(idx)) void this.handleSwapTraditionalSlot(idx);
        });
      });
      body.querySelectorAll("[data-exclude-slot]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = Number(btn.dataset.excludeSlot);
          if (Number.isInteger(idx)) void this.handleExcludeAndResolveTraditional(idx);
        });
      });
      body.querySelectorAll("[data-pick-slot]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const idx = Number(btn.dataset.pickSlot);
          if (!Number.isInteger(idx)) return;
          if (this.openSwapPickerSlot === idx) {
            this.openSwapPickerSlot = null;
            void this.renderDrawer();
            return;
          }
          if (this.lastSolvePool.length === 0) {
            const [inv, activeIds] = await Promise.all([
              this.fetchEnrichedInventory(this.handleInventoryProgress),
              this.deps.bridge.getActiveSquadPlayerIds()
            ]);
            this.lastSolvePool = inv.slice();
            this.lastSolveActiveIds = new Set(activeIds);
          }
          this.openSwapPickerSlot = idx;
          void this.renderDrawer();
        });
      });
      body.querySelectorAll("[data-pick-trad-id]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const el = btn;
          const slotIdx = Number(el.dataset.pickTradSlot);
          const playerId = Number(el.dataset.pickTradId);
          if (Number.isInteger(slotIdx) && Number.isFinite(playerId)) {
            void this.handleSwapTraditionalSlot(slotIdx, playerId);
          }
        });
      });
      body.querySelectorAll("[data-swap-stream]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = Number(btn.dataset.swapStream);
          if (Number.isInteger(idx)) void this.handleSwapStreamlinedItem(idx);
        });
      });
      body.querySelectorAll("[data-pick-stream]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const idx = Number(btn.dataset.pickStream);
          if (!Number.isInteger(idx)) return;
          if (this.openSwapPickerSlot === idx) {
            this.openSwapPickerSlot = null;
            void this.renderDrawer();
            return;
          }
          if (this.lastSolvePool.length === 0) {
            const [inv, activeIds] = await Promise.all([
              this.fetchEnrichedInventory(this.handleInventoryProgress),
              this.deps.bridge.getActiveSquadPlayerIds()
            ]);
            this.lastSolvePool = inv.slice();
            this.lastSolveActiveIds = new Set(activeIds);
          }
          this.openSwapPickerSlot = idx;
          void this.renderDrawer();
        });
      });
      body.querySelectorAll("[data-pick-stream-id]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const el = btn;
          const itemIdx = Number(el.dataset.pickStreamIdx);
          const playerId = Number(el.dataset.pickStreamId);
          if (Number.isInteger(itemIdx) && Number.isFinite(playerId)) {
            void this.handleSwapStreamlinedItem(itemIdx, playerId);
          }
        });
      });
      body.querySelectorAll("[data-close-picker]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.openSwapPickerSlot = null;
          void this.renderDrawer();
        });
      });
      body.querySelector('[data-el="btn-solve"]')?.addEventListener("click", () => {
        void this.handleSolveCurrent("complete");
      });
      body.querySelector('[data-el="btn-solve-dups"]')?.addEventListener("click", () => {
        void this.handleSolveCurrent("duplicates_only");
      });
      body.querySelector('[data-el="btn-clear"]')?.addEventListener("click", () => {
        void this.handleClearCurrent();
      });
      body.querySelector('[data-el="btn-refresh-pool"]')?.addEventListener("click", () => {
        void this.handleManualRefreshPool();
      });
      body.querySelector('[data-el="btn-return-tl"]')?.addEventListener("click", () => {
        void this.handleReturnUnblockedTransferToClub();
      });
      body.querySelector('[data-el="btn-submit-stream"]')?.addEventListener("click", () => {
        void this.handleSubmitStreamlined();
      });
    }
    async renderTemplatesTab(body) {
      const templates = this.deps.templateStore.getAll();
      const currentChallenge = await this.deps.bridge.getCurrentChallenge();
      const boundTpl = currentChallenge ? this.deps.templateStore.getBoundTemplate(currentChallenge) : null;
      const esc = (s) => this.escapeHtml(s);
      body.innerHTML = `
      <div class="fc27e-card">
        <div class="fc27e-card-title">
          <span>\u9810\u8A2D\u8207\u81EA\u8A02 SBC \u6A21\u677F</span>
          ${currentChallenge ? `<span class="fc27e-chip">${boundTpl ? `${UI_ICONS.pin}<span>\u5DF2\u7D81\u5B9A\uFF1A${esc(boundTpl.name)}</span>` : "\u672A\u7D81\u5B9A\u6A21\u677F"}</span>` : ""}
        </div>
        ${templates.map((t) => {
        const recipeLabel = t.recipeText || (t.segments && t.segments.length > 0 ? formatTemplateRecipe(t.segments) : "");
        const isBound = Boolean(boundTpl && boundTpl.id === t.id);
        return `
          <div class="fc27e-player-row" style="align-items:flex-start;flex-direction:column;gap:5px;margin-bottom:6px;">
            <div style="display:flex;width:100%;justify-content:space-between;align-items:center;gap:6px;">
              <strong>${esc(t.name)}</strong>
              <span class="fc27e-row" style="gap:4px;">
                ${recipeLabel ? `<span class="fc27e-recipe-badge">${esc(recipeLabel)}</span>` : ""}
                <span class="fc27e-chip">${t.targetMode === "streamlined" ? "\u5206\u6578\u5236" : "11 \u4EBA"}</span>
              </span>
            </div>
            <div style="font-size:11px;color:var(--fc-text-2);">${esc(t.description)}</div>
            <div class="fc27e-row">
              <button type="button" class="fc27e-btn fc27e-btn-primary fc27e-btn-sm" data-tpl-apply="${esc(t.id)}">\u5957\u7528\u6A21\u677F</button>
              ${currentChallenge ? `<button type="button" class="fc27e-btn fc27e-btn-sm ${isBound ? "fc27e-btn-success" : ""}" data-tpl-bind="${esc(t.id)}">${isBound ? `${UI_ICONS.check}<span>\u5DF2\u7D81\u5B9A\uFF08\u53D6\u6D88\uFF09</span>` : `${UI_ICONS.pin}<span>\u7D81\u5B9A\u5230\u6B64 SBC</span>`}</button>` : ""}
              ${!t.isPreset ? `<button type="button" class="fc27e-btn fc27e-btn-danger fc27e-btn-sm" data-tpl-del="${esc(t.id)}">\u522A\u9664</button>` : ""}
            </div>
          </div>`;
      }).join("")}
      </div>
      <div class="fc27e-card">
        <div class="fc27e-card-title"><span>\u65B0\u589E\u81EA\u8A02\u6A21\u677F\uFF08\u652F\u63F4 PaleTools \u591A\u6BB5\u914D\u65B9\uFF09</span></div>
        <div style="display:flex;flex-direction:column;gap:6px;">
          <input class="fc27e-input" data-el="tpl-name" placeholder="\u6A21\u677F\u540D\u7A31\uFF0C\u4F8B\u5982\uFF1A84 \u968A\u7CBE\u6E96\u914D\u6BD4 / 82-84 \u5009\u5132\u6E05\u5009" />
          <input class="fc27e-input" data-el="tpl-recipe" placeholder="\u591A\u6BB5\u914D\u65B9\uFF08\u9078\u586B\uFF09\uFF0C\u4F8B\uFF1A2x85 + 7x84 + 2x82 \u6216 1x84 TOTW + 10x82 Rare" />
          <div style="font-size:10px;color:var(--fc-text-2);">\u7559\u7A7A\u5247\u6309\u4E0B\u65B9 OVR \u5340\u9593\u586B\u9663\uFF1B\u586B\u5BEB\u914D\u65B9\u6642\u6703\u56B4\u683C\u6309\u5206\u6BB5\u6578\u91CF\u62BD\u53D6\u3002</div>
          <div class="fc27e-grid-2">
            <input class="fc27e-input" data-el="tpl-min" type="number" min="45" max="99" placeholder="\u6700\u4F4E OVR" value="81" />
            <input class="fc27e-input" data-el="tpl-max" type="number" min="45" max="99" placeholder="\u6700\u9AD8 OVR" value="84" />
          </div>
          <select class="fc27e-select" data-el="tpl-rarity" aria-label="\u7A00\u6709\u5EA6\u7BE9\u9078">
            <option value="any">\u7A00\u6709\u5EA6\uFF1A\u4E0D\u9650</option>
            <option value="common">\u7A00\u6709\u5EA6\uFF1A\u666E\u901A Common</option>
            <option value="rare">\u7A00\u6709\u5EA6\uFF1A\u7A00\u6709 Rare</option>
            <option value="totw">\u7A00\u6709\u5EA6\uFF1A\u9031\u9ED1 TOTW</option>
            <option value="special">\u7A00\u6709\u5EA6\uFF1A\u7279\u6B8A\u5361 Special</option>
          </select>
          <label class="fc27e-toggle-row">
            <span>\u53EA\u7528\u4E0D\u53EF\u4EA4\u6613\u5361</span>
            <input type="checkbox" data-el="tpl-ut" checked />
          </label>
          <button type="button" class="fc27e-btn fc27e-btn-success" data-el="tpl-create">\uFF0B \u5132\u5B58\u6A21\u677F</button>
        </div>
      </div>
      <div class="fc27e-card">
        <div class="fc27e-card-title"><span>\u532F\u5165 / \u532F\u51FA JSON</span></div>
        <textarea class="fc27e-textarea" rows="3" data-el="tpl-json" placeholder="\u8CBC\u4E0A\u6A21\u677F JSON \u9663\u5217..."></textarea>
        <div class="fc27e-row" style="margin-top:6px;">
          <button type="button" class="fc27e-btn fc27e-btn-sm" data-el="tpl-export">\u532F\u51FA\u5230\u6587\u5B57\u6846</button>
          <button type="button" class="fc27e-btn fc27e-btn-sm" data-el="tpl-import">\u532F\u5165 JSON</button>
        </div>
      </div>
    `;
      body.querySelectorAll("[data-tpl-apply]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.dataset.tplApply;
          const tpl = templates.find((t) => t.id === id);
          if (tpl) void this.handleApplyTemplate(tpl);
        });
      });
      body.querySelectorAll("[data-tpl-bind]").forEach((btn) => {
        btn.addEventListener("click", () => {
          if (!currentChallenge) return;
          const id = btn.dataset.tplBind;
          if (!id) return;
          if (boundTpl?.id === id) {
            this.deps.templateStore.unbindChallenge(currentChallenge);
            this.showToast(`\u5DF2\u53D6\u6D88\u300C${currentChallenge.name}\u300D\u5605\u6A21\u677F\u7D81\u5B9A`, "info");
          } else if (this.deps.templateStore.bindToChallenge(currentChallenge, id)) {
            const tpl = this.deps.templateStore.getById(id);
            this.showToast(`\u{1F4CC} \u5DF2\u7D81\u5B9A\u300C${tpl?.name ?? id}\u300D\u5230\u300C${currentChallenge.name}\u300D\uFF08Alt+T \u5373\u7528\uFF09`, "success");
          }
          void this.renderDrawer();
        });
      });
      body.querySelectorAll("[data-tpl-del]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.dataset.tplDel;
          if (id) {
            this.deps.templateStore.deleteTemplate(id);
            void this.renderDrawer();
          }
        });
      });
      body.querySelector('[data-el="tpl-create"]')?.addEventListener("click", () => {
        const name = body.querySelector('[data-el="tpl-name"]').value.trim();
        const recipeInput = body.querySelector('[data-el="tpl-recipe"]').value.trim();
        const minR = Number(body.querySelector('[data-el="tpl-min"]').value) || void 0;
        const maxR = Number(body.querySelector('[data-el="tpl-max"]').value) || void 0;
        const rarity = body.querySelector('[data-el="tpl-rarity"]')?.value || "any";
        const ut = body.querySelector('[data-el="tpl-ut"]').checked;
        if (!name) {
          this.showToast("\u8ACB\u8F38\u5165\u6A21\u677F\u540D\u7A31", "warning");
          return;
        }
        const segments = recipeInput ? parseTemplateRecipe(recipeInput) : [];
        if (recipeInput && segments.length === 0) {
          this.showToast("\u914D\u65B9\u683C\u5F0F\u7121\u6CD5\u89E3\u6790\uFF0C\u7BC4\u4F8B\uFF1A2x85 + 7x84 + 2x82 \u6216 1x84 TOTW + 10x82", "warning");
          return;
        }
        const formattedRecipe = segments.length > 0 ? formatTemplateRecipe(segments) : void 0;
        const rarityNote = rarity !== "any" ? ` \xB7 ${rarity.toUpperCase()}` : "";
        this.deps.templateStore.saveTemplate({
          id: `custom-${Date.now()}`,
          name,
          description: formattedRecipe ? `\u591A\u6BB5\u914D\u65B9\uFF1A${formattedRecipe}\uFF08${ut ? "\u4E0D\u53EF\u4EA4\u6613" : "\u5168\u90E8"}${rarityNote}\uFF09` : `\u81EA\u8A02 ${minR ?? 45}\u2013${maxR ?? 99} OVR ${ut ? "\u4E0D\u53EF\u4EA4\u6613" : "\u5168\u90E8"}${rarityNote} \u6A21\u677F`,
          targetMode: "traditional",
          includeScopes: ["storage", "unassigned", "club"],
          minRating: segments.length > 0 ? void 0 : minR,
          maxRating: segments.length > 0 ? void 0 : maxR,
          rarityFilter: rarity !== "any" ? rarity : void 0,
          segments: segments.length > 0 ? segments : void 0,
          recipeText: formattedRecipe,
          untradeableOnly: ut,
          duplicatesFirst: true,
          ignorePosition: true,
          sortOrder: "price_asc",
          maxCards: segments.length > 0 ? segments.reduce((s, seg) => s + seg.count, 0) : 11
        });
        this.showToast(`\u5DF2\u65B0\u589E\u6A21\u677F\u300C${name}\u300D`, "success");
        void this.renderDrawer();
      });
      body.querySelector('[data-el="tpl-export"]')?.addEventListener("click", () => {
        body.querySelector('[data-el="tpl-json"]').value = this.deps.templateStore.exportJson();
        this.showToast("\u5DF2\u532F\u51FA\u81EA\u8A02\u6A21\u677F JSON", "info");
      });
      body.querySelector('[data-el="tpl-import"]')?.addEventListener("click", () => {
        const txt = body.querySelector('[data-el="tpl-json"]').value;
        const res = this.deps.templateStore.importJson(txt);
        if (res.error) this.showToast(res.error, "error");
        else {
          this.showToast(`\u5DF2\u6210\u529F\u532F\u5165 ${res.imported} \u500B\u6A21\u677F`, "success");
          void this.renderDrawer();
        }
      });
    }
    async renderLocksTab(body) {
      if (!body.querySelector('[data-el="lock-search"]') && !this.deps.bridge.hasWarmInventoryCache?.() && this.lastSolvePool.length === 0) {
        body.innerHTML = `<div class="fc27e-card"><div class="fc27e-live-status-main"><span class="fc27e-spinner"></span><span>\u6B63\u5728\u8B80\u53D6\u7403\u6703\u8207\u5009\u5EAB\u5361\u6C60...</span></div></div>`;
      }
      const [inventory, activeIds] = await Promise.all([
        this.getWarmOrFetchInventory(this.handleInventoryProgress),
        this.deps.bridge.getActiveSquadPlayerIds()
      ]);
      this.mergeInSquadFlags(activeIds, inventory);
      const p = this.deps.settings.protection;
      body.innerHTML = `
      <div class="fc27e-card">
        <div class="fc27e-card-title"><span>\u9632\u5446\u4FDD\u8B77\u898F\u5247</span></div>
        <label class="fc27e-toggle-row"><span>\u4FDD\u8B77\u6240\u6709\u9663\u5BB9 (Squad) \u7403\u54E1\uFF08\u4E3B\u529B\uFF0F\u5F8C\u5099\uFF0F\u9810\u5099 \xB7 \u5DF2\u5075\u6E2C ${activeIds.size} \u4EBA\uFF09</span><input type="checkbox" data-p="protectActiveSquad" ${p.protectActiveSquad ? "checked" : ""} /></label>
        <label class="fc27e-toggle-row"><span>\u4FDD\u8B77 FC 27 Holographic \u9583\u5361</span><input type="checkbox" data-p="protectHolographic" ${p.protectHolographic ? "checked" : ""} /></label>
        <label class="fc27e-toggle-row"><span>\u4FDD\u8B77 Evolution \u9032\u5316\u5361</span><input type="checkbox" data-p="protectEvo" ${p.protectEvo ? "checked" : ""} /></label>
        <label class="fc27e-toggle-row"><span>\u4FDD\u8B77 SBC / OBJ / SP \u734E\u52F5\u5361</span><input type="checkbox" data-p="protectRewardCards" ${p.protectRewardCards ? "checked" : ""} /></label>
        <label class="fc27e-toggle-row"><span>\u5141\u8A31\u4F7F\u7528\u4E0D\u53EF\u4EA4\u6613\u91CD\u8907\u7279\u6B8A\u5361</span><input type="checkbox" data-p="allowDuplicateSpecial" ${p.allowDuplicateSpecial ? "checked" : ""} /></label>
        <label class="fc27e-toggle-row"><span>\u50C5\u7528\u4E0D\u53EF\u4EA4\u6613\u5361\uFF08\u4FDD\u8B77\u91D1\u5E63\u5361\uFF09</span><input type="checkbox" data-p="untradeableOnly" ${p.untradeableOnly ? "checked" : ""} /></label>
        <div class="fc27e-toggle-row">
          <span>\u9AD8\u50F9\u4FDD\u8B77\u4E0A\u9650\uFF08Coins\uFF09</span>
          <input type="number" class="fc27e-input" style="width:120px;" data-p="maxCardPrice" value="${p.maxCardPrice}" min="0" step="1000" />
        </div>
      </div>
      <div class="fc27e-card">
        <div class="fc27e-card-title">
          <span data-el="lock-count-title">\u624B\u52D5\u9396\u5B9A\u540D\u55AE (${this.deps.lockManager.getStats().itemCount})</span>
          <button type="button" class="fc27e-btn fc27e-btn-sm" data-el="clear-locks">\u6E05\u7A7A\u9396\u5B9A</button>
        </div>
        <input class="fc27e-input" data-el="lock-search" placeholder="\u641C\u5C0B\u7403\u54E1\u540D\u7A31\u3001OVR \u6216\u4F4D\u7F6E\uFF08\u5982 RW / CAM\uFF09..." value="${this.lockSearch.replace(/"/g, "&quot;")}" style="margin-bottom:8px;" />
        <div data-el="lock-list"></div>
      </div>
    `;
      const listEl = body.querySelector('[data-el="lock-list"]');
      const renderLockList = () => {
        const titleEl = body.querySelector('[data-el="lock-count-title"]');
        if (titleEl) {
          titleEl.textContent = `\u624B\u52D5\u9396\u5B9A\u540D\u55AE (${this.deps.lockManager.getStats().itemCount})`;
        }
        const query = this.lockSearch.trim().toLowerCase();
        const filtered = inventory.filter(
          (it) => !query || it.name.toLowerCase().includes(query) || String(it.rating).includes(query) || formatPlayablePositions(it).toLowerCase().includes(query)
        ).sort((a, b) => b.rating - a.rating).slice(0, 35);
        listEl.innerHTML = filtered.map((item) => {
          const locked = this.deps.lockManager.isLocked(item);
          const reason = getProtectionReason(item, p, this.deps.lockManager, activeIds);
          const posText = formatPlayablePositions(item);
          const meta = this.deps.metaRatingService ? this.deps.metaRatingService.getDisplayMeta(item) : (() => {
            const local = computeMetaBadge(item);
            return {
              tier: local.tier,
              displayTier: local.tier,
              score: local.score,
              source: "local",
              isEstimated: true
            };
          })();
          const metaLabel = meta.source === "easysbc" && !meta.isEstimated ? `${meta.displayTier} ${Math.round(meta.score)}` : `~${meta.tier}`;
          const rb = getNonCommonRarityBadge(item);
          const rarityHtml = rb ? `<span class="fc27e-rarity-badge is-inline is-${rb.variant}" title="${rb.title.replace(/"/g, "&quot;")}">${rb.label}</span>` : "";
          const price = this.deps.priceService.getDisplayPrice(item);
          const priceLabel = `${price.isEstimated ? "~" : ""}${formatCompactPrice(price.price, price.isExtinct)}`;
          return `<div class="fc27e-player-row">
            <div style="min-width:0;">
              <div style="font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="\u53EF\u6253\u4F4D\u7F6E\uFF1A${posText}">
                [${metaLabel}] ${item.name} (${item.rating})<span class="fc27e-pos-inline">${posText}</span>
              </div>
              <div style="font-size:10px;color:${reason ? "#fca5a5" : "#34d399"};display:flex;align-items:center;gap:4px;flex-wrap:wrap;">
                ${rarityHtml}
                <span class="fc27e-ut-badge ${item.isTradeable ? "is-trd" : "is-ut"}">${item.isTradeable ? "TRD" : "\u2298UT"}</span>
                <span>${item.sourceTag} \xB7 ${priceLabel} \xB7 ${reason ?? "\u53EF\u7528\u4F5C SBC"}</span>
              </div>
            </div>
            <button type="button" class="fc27e-btn fc27e-btn-sm ${locked ? "fc27e-btn-danger" : ""}" data-lock-id="${item.id}">
              ${locked ? `${UI_ICONS.lock}<span>\u5DF2\u9396</span>` : `${UI_ICONS.unlock}<span>\u9396\u5B9A</span>`}
            </button>
          </div>`;
        }).join("");
        listEl.querySelectorAll("[data-lock-id]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const id = Number(btn.dataset.lockId);
            const item = inventory.find((it) => it.id === id);
            if (item) {
              this.deps.lockManager.toggleLock(item);
              this.deps.onStateChange?.();
            }
          });
        });
      };
      renderLockList();
      body.querySelectorAll("[data-p]").forEach((input) => {
        input.addEventListener("change", () => {
          const key = input.dataset.p;
          if (key === "maxCardPrice") {
            this.deps.settings.protection.maxCardPrice = Math.max(0, Number(input.value) || 0);
            this.redecorateVisibleCards();
          } else {
            this.deps.settings.protection[key] = input.checked;
          }
          this.persistSettings();
          renderLockList();
        });
      });
      body.querySelector('[data-el="clear-locks"]')?.addEventListener("click", () => {
        this.deps.lockManager.clearAll();
        this.showToast("\u5DF2\u6E05\u7A7A\u624B\u52D5\u9396\u5B9A\u540D\u55AE", "info");
      });
      const searchInput = body.querySelector('[data-el="lock-search"]');
      searchInput?.addEventListener("input", () => {
        this.lockSearch = searchInput.value;
        renderLockList();
      });
    }
    async renderFodderTab(body) {
      if (!this.deps.bridge.hasWarmInventoryCache?.() && this.lastSolvePool.length === 0) {
        body.innerHTML = `<div class="fc27e-card"><div class="fc27e-live-status-main"><span class="fc27e-spinner"></span><span>\u6B63\u5728\u8B80\u53D6\u5361\u6C60\u4E26\u7D71\u8A08\u5404 OVR \u80A5\u6599\u5EAB\u5B58...</span></div></div>`;
      }
      const [inventory, activeIds] = await Promise.all([
        this.getWarmOrFetchInventory(this.handleInventoryProgress),
        this.deps.bridge.getActiveSquadPlayerIds()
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
        const excludedParts = [];
        if (report.excludedNonMatchingRarity > 0) {
          excludedParts.push(
            mode === "common_only" ? `\u975ECommon ${report.excludedNonMatchingRarity}` : `\u7279\u6B8A\u5361 ${report.excludedNonMatchingRarity}`
          );
        }
        if (report.excludedLoans > 0) {
          excludedParts.push(`\u79DF\u501F ${report.excludedLoans}`);
        }
        const excludedChipText = excludedParts.length > 0 ? `\u5DF2\u5254\u9664 ${excludedParts.join(" \xB7 ")}` : mode === "common_only" ? "\u53EA\u8A08\u7D14 Common \u666E\u91D1\u9280\u9285" : "\u5DF2\u5254\u9664\u7279\u6B8A\u5361\uFF0F\u79DF\u501F";
        const nonEmptyBuckets = report.buckets.filter((b) => b.total > 0);
        body.innerHTML = `
        <div class="fc27e-card">
          <div class="fc27e-card-title">
            <span>\u7403\u6703\u80A5\u6599\u7E3D\u89BD</span>
            <span class="fc27e-chip">${excludedChipText}</span>
          </div>
          <div class="fc27e-seg-toggle" role="tablist" aria-label="Fodder \u7A00\u6709\u5EA6\u7BE9\u9078">
            <button type="button" class="fc27e-seg-btn ${mode === "standard_gsb" ? "is-active" : ""}" data-fodder-mode="standard_gsb" title="\u6A19\u6E96\u91D1\u9280\u9285\uFF08Common + Rare \u9583\u5361\uFF09\uFF0C\u5254\u9664 TOTW / Icon / Hero / \u6D3B\u52D5\u5361 / EVO / \u9583\u5149\u5361">
              \u6A19\u6E96\u91D1\u9280\u9285 (\u542BRare)
            </button>
            <button type="button" class="fc27e-seg-btn ${mode === "common_only" ? "is-active" : ""}" data-fodder-mode="common_only" title="\u56B4\u683C\u53EA\u8A08\u7D14 Common \u666E\u91D1\uFF0F\u666E\u9280\uFF0F\u666E\u9285\uFF08rarityId = 0\uFF09\uFF0C\u5254\u9664 Rare \u8207\u6240\u6709\u7279\u6B8A\u5361">
              \u7D14 Common \u666E\u91D1\u9280\u9285
            </button>
          </div>
          <div class="fc27e-grid-3">
            <div class="fc27e-stat"><div class="fc27e-stat-val">${report.totalUnlocked}</div><div class="fc27e-stat-lbl">\u53EF\u7528\u80A5\u6599</div></div>
            <div class="fc27e-stat"><div class="fc27e-stat-val">${report.totalStorage}</div><div class="fc27e-stat-lbl">SBC \u5009\u5EAB</div></div>
            <div class="fc27e-stat"><div class="fc27e-stat-val">${report.totalDuplicates}</div><div class="fc27e-stat-lbl">\u91CD\u8907\u5361</div></div>
          </div>
          <div style="font-size:11px;color:var(--fc-text-2);margin-top:8px;">
            \u7B26\u5408\u7E3D\u5361\u6578\uFF1A${report.totalCards}\uFF08\u4FDD\u8B77\u9396\u5B9A ${report.totalProtected}\u3001\u672A\u5206\u914D ${report.totalUnassigned}${report.totalTransfer > 0 ? `\u3001\u8F49\u6703\u540D\u55AE\u9592\u7F6E ${report.totalTransfer}` : ""}${excludedParts.length > 0 ? `\uFF1B\u5DF2\u5254\u9664 ${excludedParts.join("\u3001")}` : ""}\uFF09\xB7 \u4F30\u7B97\u7E3D\u503C\uFF1A${formatCompactPrice(report.totalEstimatedValue)}
          </div>
        </div>
        <div class="fc27e-card">
          <div class="fc27e-card-title"><span>\u53EF\u7D44 SBC \u9663\u5BB9\u4F30\u7B97\uFF08\u89E3\u9396\u80A5\u6599\uFF09</span></div>
          <div style="display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:5px;">
            ${report.squadReadiness.map(
          (r) => `<div class="fc27e-stat">
                  <div class="fc27e-stat-val">${r.possibleSquads}</div>
                  <div class="fc27e-stat-lbl">${r.targetRating} \u968A</div>
                </div>`
        ).join("")}
          </div>
        </div>
        <div class="fc27e-card">
          <div class="fc27e-card-title"><span>\u8A55\u5206\u6BB5\u660E\u7D30</span></div>
          <table class="fc27e-table">
            <thead><tr><th>OVR</th><th>\u53EF\u7528</th><th>\u9396\u5B9A</th><th>\u5009\u5EAB</th><th>\u91CD\u8907</th><th>\u4F30\u503C</th></tr></thead>
            <tbody>
              ${nonEmptyBuckets.length > 0 ? nonEmptyBuckets.map(
          (b) => `<tr>
                          <td><strong>${b.bucket}</strong></td>
                          <td style="color:var(--fc-green);">${b.unlocked}</td>
                          <td style="color:#fca5a5;">${b.lockedOrProtected}</td>
                          <td>${b.storage}</td>
                          <td>${b.duplicates}</td>
                          <td>${formatCompactPrice(b.estimatedValue)}</td>
                        </tr>`
        ).join("") : '<tr><td colspan="6" style="text-align:center;color:var(--fc-text-2);padding:10px;">\u76EE\u524D\u7BE9\u9078\u7BC4\u570D\u4E0B\u7121\u7B26\u5408\u5605\u80A5\u6599\u5361</td></tr>'}
            </tbody>
          </table>
        </div>
      `;
        body.querySelectorAll("[data-fodder-mode]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const next = btn.dataset.fodderMode;
            if (next && next !== this.fodderRarityFilter) {
              this.fodderRarityFilter = next;
              renderReport();
            }
          });
        });
      };
      renderReport();
    }
    async renderPackAndSettingsTab(body) {
      const counts = this.deps.bridge.getCachedScopeCounts?.() ?? {
        club: null,
        storage: null,
        storageMax: 100,
        unassigned: null,
        unassignedDuplicates: null,
        transferIdle: null,
        clubAgeMs: null
      };
      const s = this.deps.settings;
      const defaultPlanId = s.defaultSbcPlan ?? "min_streamlined_cost";
      const storageChip = counts.storage !== null ? `\u5009\u5EAB ${counts.storage}/${counts.storageMax}` : "\u5009\u5EAB \u5F85\u8B80\u53D6";
      const unassignedText = counts.unassigned !== null ? `\u672A\u5206\u914D\u7403\u54E1\uFF1A<strong>${counts.unassigned}</strong> \u5F35\uFF08\u91CD\u8907\u5361 ${counts.unassignedDuplicates ?? 0} \u5F35\uFF09` : "\u672A\u5206\u914D\u7403\u54E1\uFF1A<strong>\u5F85\u8B80\u53D6</strong>\uFF08\u6309\u6574\u7406\u6642\u81EA\u52D5\u8B80\u53D6\uFF09";
      const transferText = counts.transferIdle !== null ? `\u8F49\u6703\u540D\u55AE\u672A\u639B\u724C\uFF1A<strong>${counts.transferIdle}</strong> \u5F35` : "\u8F49\u6703\u540D\u55AE\uFF1A\u5F85\u8B80\u53D6";
      const clubAgeMin = counts.clubAgeMs !== null ? Math.max(0, Math.round(counts.clubAgeMs / 6e4)) : null;
      const clubCacheText = counts.club !== null ? `\u7403\u6703\u5FEB\u53D6\uFF1A<strong>${counts.club}</strong> \u5F35\uFF08${clubAgeMin === 0 ? "\u525B\u525B" : `${clubAgeMin} \u5206\u9418\u524D`}\uFF0C3 \u5C0F\u6642\u5167\u514D\u91CD\u8B80\uFF09` : "\u7403\u6703\u5FEB\u53D6\uFF1A\u5C1A\u672A\u6383\u63CF\uFF08\u9996\u6B21\u6C42\u89E3 SBC \u6642\u81EA\u52D5\u8B80\u53D6\uFF09";
      body.innerHTML = `
      <div class="fc27e-card">
        <div class="fc27e-card-title">
          <span>\u958B\u5305\u91CD\u8907\u5361 & \u8F49\u6703\u540D\u55AE\u6574\u7406</span>
          <span class="fc27e-chip">${storageChip}</span>
        </div>
        <div style="font-size:12px;color:var(--fc-text-2);margin-bottom:4px;">
          ${unassignedText} \xB7 ${transferText}
        </div>
        <div style="font-size:11px;color:var(--fc-text-2);margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;gap:6px;">
          <span>${clubCacheText}</span>
          <button type="button" class="fc27e-btn fc27e-btn-sm" data-el="btn-refresh-pool-pack" title="\u624B\u52D5\u5B8C\u6574\u91CD\u65B0\u8B80\u53D6\u7403\u6703\u3001SBC \u5009\u5EAB\u3001\u8F49\u6703\u540D\u55AE\u8207\u672A\u5206\u914D">${UI_ICONS.refresh}<span>\u5237\u65B0\u5361\u6C60</span></button>
        </div>
        <div class="fc27e-row" style="margin-bottom:6px;">
          <button type="button" class="fc27e-btn fc27e-btn-primary" data-el="btn-dup-storage">${UI_ICONS.archive}<span>\u91CD\u8907\u5361\u9001\u5165 SBC \u5009\u5EAB</span></button>
          <button type="button" class="fc27e-btn" data-el="btn-smart-org">${UI_ICONS.check}<span>\u4E00\u9375\u6574\u7406\u672A\u5206\u914D</span></button>
          <button type="button" class="fc27e-btn fc27e-btn-sm" data-el="btn-tl-to-club" title="\u5C07\u8F49\u6703\u540D\u55AE\u4E2D\u672A\u639B\u724C\u4E14\u7403\u6703\u672A\u6709\u540C\u5361\u5605\u7403\u54E1\u79FB\u5165\u7403\u6703\uFF0C\u7ACB\u5373\u91CB\u653E\u8F49\u6703\u540D\u55AE\u4F4D">${UI_ICONS.inbox}<span>\u8F49\u6703\u7121\u91CD\u8907\u5165\u7403\u6703</span></button>
          ${this.deps.actionQueue.isRunning() ? `<button type="button" class="fc27e-btn fc27e-btn-danger fc27e-btn-sm" data-el="btn-abort">${UI_ICONS.stop}<span>\u505C\u6B62</span></button>` : ""}
        </div>
        <div style="border-top:1px solid var(--fc-border);margin-top:8px;padding-top:6px;">
          <label class="fc27e-toggle-row"><span>\u8DF3\u904E\u958B\u5305\u52D5\u756B\uFF08\u5373\u6642\u76F4\u5165\u958B\u5305\u7D50\u679C\uFF0C\u907F\u514D\u5361\u9813\uFF09</span><input type="checkbox" data-s="skipPackAnimation" ${s.skipPackAnimation ? "checked" : ""} /></label>
          <div class="fc27e-toggle-row">
            <span style="font-size:11px;color:var(--fc-text-2);">\u4FDD\u7559\u9AD8\u5206 Walkout \u52D5\u756B\u9580\u6ABB\uFF08OVR\uFF0C0 = \u5168\u90E8\u8DF3\u904E\uFF09</span>
            <input type="number" class="fc27e-input" style="width:74px;" data-s="skipPackAnimationKeepMinOvr" value="${s.skipPackAnimationKeepMinOvr}" min="0" max="99" />
          </div>
        </div>
        <div class="fc27e-queue-status" style="font-size:11px;color:var(--fc-text-2);">${this.statusText}</div>
      </div>
      <div class="fc27e-card">
        <div class="fc27e-card-title">
          <span>\u6B0A\u5A01\u8A55\u5206 & \u5BE6\u6642\u5E02\u50F9</span>
          <span class="fc27e-chip">EasySBC + FUT.GG</span>
        </div>
        <label class="fc27e-toggle-row"><span>\u81EA\u52D5\u6293\u53D6 EasySBC \u6B0A\u5A01 Meta \u8A55\u5206\uFF087 \u65E5\u672C\u5730\u5FEB\u53D6\uFF09</span><input type="checkbox" data-s="autoFetchMetaRatings" ${s.autoFetchMetaRatings ? "checked" : ""} /></label>
        <label class="fc27e-toggle-row"><span>\u81EA\u52D5\u540C\u6B65 EasySBC SBC \u793E\u7FA4\u8A55\u5206\uFF0815 \u5206\u9418\u5FEB\u53D6\uFF09</span><input type="checkbox" data-s="autoFetchSbcCommunity" ${s.autoFetchSbcCommunity ? "checked" : ""} /></label>
        <label class="fc27e-toggle-row"><span>\u81EA\u52D5\u540C\u6B65 FUT.GG \u5168\u5EAB\u5BE6\u6642\u5E02\u50F9\uFF08R2 \u516C\u958B\u6E90\uFF09</span><input type="checkbox" data-s="autoFetchPrices" ${s.autoFetchPrices ? "checked" : ""} /></label>
        <div style="font-size:10px;color:var(--fc-text-2);margin:6px 0 4px;">\u5E02\u50F9\u5E73\u53F0\uFF08\u5957\u7528\u65BC\u5361\u9762\u3001SBC \u6C42\u89E3\u3001\u80A5\u6599\u4F30\u503C\u8207\u9AD8\u50F9\u9396\uFF09</div>
        <div class="fc27e-seg-toggle" role="tablist" aria-label="\u5E02\u50F9\u5E73\u53F0\u9078\u64C7" style="margin-bottom:8px;">
          <button type="button" class="fc27e-seg-btn ${s.pricePlatform === "console" ? "is-active" : ""}" data-price-platform="console">${UI_ICONS.gamepad}<span>Console (PS5/Xbox)</span></button>
          <button type="button" class="fc27e-seg-btn ${s.pricePlatform === "pc" ? "is-active" : ""}" data-price-platform="pc">${UI_ICONS.monitor}<span>PC</span></button>
        </div>
        <div style="font-size:11px;color:var(--fc-text-2);line-height:1.5;margin-bottom:8px;" data-el="ext-data-stats">
          ${this.formatExternalDataStatsHtml()}
        </div>
        <div class="fc27e-row">
          <button type="button" class="fc27e-btn fc27e-btn-primary fc27e-btn-sm" data-el="btn-sync-r2">${UI_ICONS.refresh}<span>\u5237\u65B0 FUT.GG \u5E02\u50F9</span></button>
          <button type="button" class="fc27e-btn fc27e-btn-sm" data-el="btn-sync-sbc-comm">${UI_ICONS.refresh}<span>\u5237\u65B0 SBC \u793E\u7FA4\u8A55\u5206</span></button>
          <button type="button" class="fc27e-btn fc27e-btn-sm" data-el="btn-clear-meta">${UI_ICONS.trash}<span>\u6E05\u9664 Meta \u5FEB\u53D6</span></button>
        </div>
      </div>
      <div class="fc27e-card">
        <div class="fc27e-card-title">
          <span>\u986F\u793A\u8207\u5B89\u5168\u8A2D\u5B9A\uFF08\u539F\u751F\u878D\u5408 & \u9632 Softban\uFF09</span>
          ${this.renderSoftbanPillHtml()}
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11px;color:var(--fc-text-2);margin-bottom:8px;padding-bottom:6px;border-bottom:1px solid var(--fc-border);">
          <span style="display:inline-flex;align-items:center;gap:4px;">${UI_ICONS.shield}<span>SBC \u63D0\u4EA4\u76E3\u6E2C\uFF08\u9632 Softban\uFF09\uFF1A\u904E\u53BB 1h / 24h \u81EA\u52D5\u8A08\u6578</span></span>
          <button type="button" class="fc27e-btn fc27e-btn-sm" data-el="btn-reset-softban">${UI_ICONS.refresh}<span>\u91CD\u7F6E\u8A08\u6578</span></button>
        </div>
        <div class="fc27e-toggle-row">
          <span>\u9810\u8A2D SBC \u4E00\u9375\u6C42\u89E3\u65B9\u6848</span>
          <select class="fc27e-select" style="width:190px;" data-s="defaultSbcPlan">
            ${SBC_PLAN_CHOICES.map(
        (opt) => `<option value="${opt.id}" ${defaultPlanId === opt.id ? "selected" : ""}>${this.escapeHtml(
          opt.label
        )}</option>`
      ).join("")}
          </select>
        </div>
        <label class="fc27e-toggle-row"><span>\u5DE6\u5074 EA \u539F\u751F\u5C0E\u89BD\u6B04\u6574\u5408\uFF08\u5168\u9801\u5DE5\u4F5C\u53F0\u6A21\u5F0F\uFF09</span><input type="checkbox" data-s="enableNativeNav" ${s.enableNativeNav ? "checked" : ""} /></label>
        <label class="fc27e-toggle-row"><span>\u5DF2\u6574\u5408\u5DE6\u5074\u5C0E\u89BD\u6B04\u6642\uFF0C\u81EA\u52D5\u96B1\u85CF\u53F3\u4E0B\u6D6E\u52D5\u6309\u9215</span><input type="checkbox" data-s="hideFabWhenNativeNav" ${s.hideFabWhenNativeNav ? "checked" : ""} /></label>
        <label class="fc27e-toggle-row"><span>\u65BC SBC \u9802\u90E8\u539F\u751F\u6A19\u984C\u6B04\u6574\u5408\u5FEB\u6377\u6309\u9215\uFF08\u4E00\u9375\u586B\u9663\uFF0F\u6A21\u677F\uFF0F\u6E05\u7A7A\uFF09</span><input type="checkbox" data-s="enableHeaderSbcActions" ${s.enableHeaderSbcActions ? "checked" : ""} /></label>
        <label class="fc27e-toggle-row"><span>SBC \u5217\u8868\u539F\u751F\u7BE9\u9078\uFF0F\u6392\u5E8F\uFF0F\u6536\u85CF\uFF0F\u96B1\u85CF\u5DE5\u5177\u5217</span><input type="checkbox" data-s="enableSbcHubToolbar" ${s.enableSbcHubToolbar ? "checked" : ""} /></label>
        <label class="fc27e-toggle-row"><span>\u7403\u54E1\u8A73\u60C5\u9762\u677F\u6578\u64DA\u5217\uFF08SM/WF\u3001PS+\u3001\u7A05\u5F8C\u50F9\u3001\u91CD\u639B\u6B21\u6578\u3001\u5916\u93C8\uFF09</span><input type="checkbox" data-s="enablePlayerDetailBar" ${s.enablePlayerDetailBar ? "checked" : ""} /></label>
        <label class="fc27e-toggle-row"><span>SBC \u512A\u5148\u6D88\u8017\u300C\u8F49\u6703\u540D\u55AE\u6709\u540C\u5361\u300D\u5605\u7403\u6703\u7403\u54E1\uFF08\u4E0D\u76F4\u63A5\u52D5\u8F49\u6703\u540D\u55AE\uFF09</span><input type="checkbox" data-s="preferTransferList" ${s.preferTransferList ? "checked" : ""} /></label>
        <label class="fc27e-toggle-row"><span>SBC \u63D0\u4EA4\u5B8C\u6210\u5F8C\uFF0C\u81EA\u52D5\u5C07\u525B\u91CB\u653E\u5605\u8F49\u6703\u540D\u55AE\u540C\u5361\u9001\u8FD4\u7403\u6703</span><input type="checkbox" data-s="autoReturnTransferDuplicatesAfterSubmit" ${s.autoReturnTransferDuplicatesAfterSubmit ? "checked" : ""} /></label>
        <label class="fc27e-toggle-row"><span>\u512A\u5148\u6D88\u8017\u91CD\u8907\u5361\u8207 SBC \u5009\u5EAB</span><input type="checkbox" data-s="preferStorageAndDuplicates" ${s.preferStorageAndDuplicates ? "checked" : ""} /></label>
        <label class="fc27e-toggle-row"><span>SBC\uFF0F\u642C\u5361\uFF0F\u68C4\u7F6E\u6642\u5373\u6642\u540C\u6B65\u672C\u5730\u5FEB\u53D6\uFF08\u514D\u80CC\u666F\u91CD\u6383\u7403\u6703\uFF09</span><input type="checkbox" data-s="autoRefreshPool" ${s.autoRefreshPool ? "checked" : ""} /></label>
        <label class="fc27e-toggle-row"><span>\u986F\u793A\u5361\u9762\u5FBD\u7AE0 / \u50F9\u683C\u53CA SBC \u8A55\u7D1A\u6A19\u7C64</span><input type="checkbox" data-s="showCardBadges" ${s.showCardBadges ? "checked" : ""} /></label>
        <label class="fc27e-toggle-row"><span>\u5361\u9762\u986F\u793A\u7403\u54E1\u53EF\u6253\u4F4D\u7F6E\uFF08\u4E3B\u4F4D + \u526F\u4F4D\uFF09</span><input type="checkbox" data-s="showCardPositions" ${s.showCardPositions ? "checked" : ""} /></label>
        <label class="fc27e-toggle-row"><span>\u555F\u7528\u9375\u76E4\u5FEB\u6377\u9375\uFF08Alt+S / T / D / P\uFF09</span><input type="checkbox" data-s="enableKeyboardShortcuts" ${s.enableKeyboardShortcuts ? "checked" : ""} /></label>
        <div class="fc27e-toggle-row">
          <span>\u6BCF\u5206\u9418\u64CD\u4F5C\u4E0A\u9650\uFF08\u9632 Softban\uFF09</span>
          <input type="number" class="fc27e-input" style="width:90px;" data-s="rateLimitMaxPerMinute" value="${s.rateLimitMaxPerMinute}" min="10" max="60" />
        </div>
        <div class="fc27e-grid-2" style="margin-top:6px;">
          <div>
            <div style="font-size:10px;color:var(--fc-text-2);margin-bottom:2px;">\u6700\u5C0F\u5EF6\u9072 (ms)</div>
            <input type="number" class="fc27e-input" data-s="rateLimitMinDelayMs" value="${s.rateLimitMinDelayMs}" min="100" max="3000" />
          </div>
          <div>
            <div style="font-size:10px;color:var(--fc-text-2);margin-bottom:2px;">\u6700\u5927\u5EF6\u9072 (ms)</div>
            <input type="number" class="fc27e-input" data-s="rateLimitMaxDelayMs" value="${s.rateLimitMaxDelayMs}" min="100" max="5000" />
          </div>
        </div>
      </div>
      <div class="fc27e-card">
        <div class="fc27e-card-title">
          <span>\u7248\u672C\u8207\u81EA\u52D5\u66F4\u65B0</span>
          <span class="fc27e-version-tag">v${PLUGIN_VERSION}</span>
        </div>
        <div style="font-size:11px;color:var(--fc-text-2);line-height:1.45;margin-bottom:8px;">
          Tampermonkey / Violentmonkey \u6703\u81EA\u52D5\u7D93 GitHub \u6AA2\u67E5\u65B0\u7248\u672C\uFF1B\u5982\u679C\u60F3\u5373\u6642\u624B\u52D5\u62C9\u53D6\u6700\u65B0\u66F4\u65B0\uFF0C\u76F4\u63A5\u6309\u4E0B\u65B9\u6309\u9215\uFF08\u6703\u5F48\u51FA\u64F4\u5145\u5957\u4EF6\u66F4\u65B0\u8996\u7A97\uFF09\uFF1A
        </div>
        <div class="fc27e-row">
          <a class="fc27e-btn fc27e-btn-primary fc27e-btn-sm" style="text-decoration:none;" href="${USERSCRIPT_DOWNLOAD_URL}" target="_blank" rel="noopener noreferrer" data-el="btn-check-update">${UI_ICONS.refresh}<span>\u4E00\u9375\u6AA2\u67E5\uFF0F\u66F4\u65B0\u81F3\u6700\u65B0\u7248</span></a>
          <a class="fc27e-btn fc27e-btn-sm" style="text-decoration:none;" href="${REPO_HOMEPAGE_URL}" target="_blank" rel="noopener noreferrer" data-el="btn-github-repo">GitHub ${UI_ICONS.ext}</a>
        </div>
      </div>
      <div class="fc27e-card">
        <div style="font-size:11px;color:var(--fc-text-2);line-height:1.5;">
          <strong>\u5B89\u5168\u8072\u660E</strong>\uFF1A\u672C\u63D2\u4EF6\u53EA\u8F14\u52A9\u4F60\u5DF2\u767B\u5165\u5605 Companion / Web App \u64CD\u4F5C\uFF0C\u4E0D\u542B\u4EFB\u4F55\u81EA\u52D5\u6436\u5361\uFF08Sniping\uFF09\u6216\u9A57\u8B49\u78BC\u7E5E\u904E\u529F\u80FD\u3002\u6240\u6709\u6279\u91CF\u79FB\u52D5\u6703\u7D93\u7531\u901F\u7387\u9650\u5236\u4F47\u5217\u57F7\u884C\u3002
        </div>
      </div>
    `;
      body.querySelector('[data-el="btn-refresh-pool-pack"]')?.addEventListener("click", () => {
        void this.handleManualRefreshPool();
      });
      body.querySelector('[data-el="btn-dup-storage"]')?.addEventListener("click", () => {
        void this.handleOrganizeUnassigned("duplicates_to_storage");
      });
      body.querySelector('[data-el="btn-smart-org"]')?.addEventListener("click", () => {
        void this.handleOrganizeUnassigned("smart_organize");
      });
      body.querySelector('[data-el="btn-tl-to-club"]')?.addEventListener("click", () => {
        void this.handleMoveIdleTransferToClub();
      });
      body.querySelector('[data-el="btn-abort"]')?.addEventListener("click", () => {
        this.deps.actionQueue.abort();
      });
      body.querySelector('[data-el="btn-reset-softban"]')?.addEventListener("click", () => {
        this.softbanTracker.reset();
        this.showToast("\u5DF2\u91CD\u7F6E SBC Softban \u8A08\u6578\u5668", "info");
        void this.renderDrawer();
      });
      body.querySelectorAll("[data-price-platform]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const next = btn.dataset.pricePlatform;
          if (!next || next === this.deps.settings.pricePlatform) return;
          this.deps.settings.pricePlatform = next;
          this.persistSettings();
          this.deps.priceService.setPlatform(next);
          if (!this.deps.bridge.isMock) {
            this.showToast(
              `\u6B63\u5728\u5207\u63DB\u4E26\u540C\u6B65 FUT.GG ${next === "pc" ? "PC" : "PS5/Console"} \u5E02\u50F9...`,
              "info"
            );
            const res = await this.deps.priceService.syncFromFutggR2(true);
            if (res.error) {
              this.showToast(`FUT.GG \u5E02\u50F9\u540C\u6B65\u5931\u6557\uFF1A${res.error}`, "warning");
            } else {
              this.deps.priceService.applyPricesToItems(this.lastSolvePool);
              this.showToast(
                `\u5DF2\u8F09\u5165 FUT.GG ${next === "pc" ? "PC" : "PS5"} \u5E02\u50F9\uFF08${res.loaded.toLocaleString()} \u5F35\uFF09`,
                "success"
              );
            }
          } else {
            this.showToast(
              `\u5DF2\u5207\u63DB\u5E02\u50F9\u5E73\u53F0\u70BA ${next === "pc" ? "PC" : "Console (PS5/Xbox)"}`,
              "info"
            );
          }
          this.redecorateVisibleCards();
          void this.renderDrawer();
        });
      });
      body.querySelector('[data-el="btn-sync-r2"]')?.addEventListener("click", async () => {
        if (this.deps.bridge.isMock) {
          this.showToast("\u6A21\u64EC\u6A21\u5F0F\u4E0B\u4E0D\u6703\u9023\u7DDA\u5916\u90E8 FUT.GG \u4F3A\u670D\u5668", "info");
          return;
        }
        this.showToast("\u6B63\u5728\u540C\u6B65 FUT.GG R2 \u5168\u5EAB\u5BE6\u6642\u5E02\u50F9...", "info");
        const res = await this.deps.priceService.syncFromFutggR2(true);
        if (res.error) {
          this.showToast(`FUT.GG \u5E02\u50F9\u540C\u6B65\u5931\u6557\uFF1A${res.error}`, "warning");
        } else {
          this.deps.priceService.applyPricesToItems(this.lastSolvePool);
          this.redecorateVisibleCards();
          this.showToast(
            `\u5DF2\u66F4\u65B0 FUT.GG ${res.platform === "pc" ? "PC" : "PS5"} \u5BE6\u6642\u5E02\u50F9\uFF08${res.loaded.toLocaleString()} \u5F35\uFF09`,
            "success"
          );
        }
        void this.renderDrawer();
      });
      body.querySelector('[data-el="btn-sync-sbc-comm"]')?.addEventListener("click", async () => {
        if (!this.deps.sbcCommunityService) return;
        if (this.deps.bridge.isMock) {
          this.showToast("\u6A21\u64EC\u6A21\u5F0F\u4E0B\u5DF2\u9810\u8F09\u793A\u7BC4 SBC \u793E\u7FA4\u8A55\u5206", "info");
          return;
        }
        this.showToast("\u6B63\u5728\u540C\u6B65 EasySBC \u6D3B\u8E8D SBC \u793E\u7FA4\u8A55\u5206...", "info");
        const res = await this.deps.sbcCommunityService.syncFromEasySBC(true);
        if (res.error) {
          this.showToast(`EasySBC SBC \u793E\u7FA4\u8A55\u5206\u540C\u6B65\u5931\u6557\uFF1A${res.error}`, "warning");
        } else {
          this.redecorateVisibleCards();
          this.showToast(`\u5DF2\u540C\u6B65 ${res.loaded} \u500B\u6D3B\u8E8D SBC \u793E\u7FA4\u8A55\u5206`, "success");
        }
        void this.renderDrawer();
      });
      body.querySelector('[data-el="btn-clear-meta"]')?.addEventListener("click", async () => {
        if (!this.deps.metaRatingService) return;
        await this.deps.metaRatingService.clearCache();
        this.redecorateVisibleCards();
        this.showToast("\u5DF2\u6E05\u9664 EasySBC \u672C\u5730\u8A55\u5206\u5FEB\u53D6", "info");
        void this.renderDrawer();
      });
      body.querySelectorAll("[data-s]").forEach((input) => {
        input.addEventListener("change", () => {
          const key = input.dataset.s;
          if (key === "defaultSbcPlan") {
            const val = input.value;
            if (val) {
              this.deps.settings.defaultSbcPlan = val;
              const label = SBC_PLAN_CHOICES.find((c) => c.id === val)?.label ?? val;
              this.showToast(`\u9810\u8A2D SBC \u6C42\u89E3\u65B9\u6848\u5DF2\u8A2D\u70BA\u300C${label}\u300D`, "info");
            }
          } else if (key === "skipPackAnimationKeepMinOvr") {
            const val = Math.max(0, Math.min(99, Math.round(Number(input.value) || 0)));
            this.deps.settings.skipPackAnimationKeepMinOvr = val;
            input.value = String(val);
          } else if (key === "rateLimitMaxPerMinute" || key === "rateLimitMinDelayMs" || key === "rateLimitMaxDelayMs") {
            this.deps.settings[key] = Math.max(0, Number(input.value) || 0);
          } else {
            const checked = input.checked;
            this.deps.settings[key] = checked;
            if (key === "enableNativeNav" || key === "hideFabWhenNativeNav") {
              this.syncNativeNav();
            }
            if (key === "enableHeaderSbcActions") {
              void this.syncNativeHeaderSbcActions();
            }
            if (key === "enableSbcHubToolbar") {
              if (!checked) {
                document.querySelectorAll(".fc27e-sbc-hub-toolbar").forEach((el) => el.remove());
              }
              this.applySBCHubFilters();
            }
            if (key === "showCardBadges" || key === "showCardPositions" || key === "autoFetchMetaRatings" || key === "enablePlayerDetailBar") {
              this.redecorateVisibleCards();
            }
            if (key === "autoFetchPrices" && checked && !this.deps.bridge.isMock) {
              void this.deps.priceService.syncFromFutggR2(false);
            }
            if (key === "autoFetchSbcCommunity" && checked && !this.deps.bridge.isMock) {
              void this.deps.sbcCommunityService?.syncFromEasySBC(false);
            }
          }
          this.persistSettings();
        });
      });
    }
  };

  // src/ui/styles.ts
  var PLUGIN_CSS = `
/* \u2500\u2500\u2500 FC 27 Companion Enhancer \u2014 Unified Native EA FC 27 Design System (v2.2.4) \u2500\u2500\u2500 */
:root {
  --fc-bg-0: #13161c;
  --fc-bg-1: #1c2028;
  --fc-bg-2: #222731;
  --fc-bg-3: #2a303c;
  --fc-bg-4: #333a49;
  --fc-glass: rgba(15, 18, 24, 0.86);
  --fc-glass-card: rgba(15, 18, 24, 0.92);
  --fc-glass-strong: rgba(15, 18, 24, 0.95);
  --fc-border: rgba(255, 255, 255, 0.08);
  --fc-border-strong: rgba(255, 255, 255, 0.14);
  --fc-border-hover: rgba(255, 255, 255, 0.24);
  --fc-text-1: #f2f4f8;
  --fc-text-2: #9ba3b2;
  --fc-text-3: #6c7484;
  --fc-cta-bg: #eef2f7;
  --fc-cta-hover: #ffffff;
  --fc-cta-fg: #12151b;
  --fc-accent: #6392ff;
  --fc-accent-hover: #7aa3ff;
  --fc-accent-soft: rgba(99, 146, 255, 0.14);
  --fc-green: #3ddc84;
  --fc-green-soft: rgba(61, 220, 132, 0.13);
  --fc-gold: #e4c56a;
  --fc-amber: #ebb352;
  --fc-danger: #e85858;
  --fc-danger-soft: rgba(232, 88, 88, 0.14);
  --fc-font: "UltimateTeam-Sans", "EA Text", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang HK", "Noto Sans TC", sans-serif;
}

.fc27e-sr-only {
  position: absolute !important;
  width: 1px !important;
  height: 1px !important;
  padding: 0 !important;
  margin: -1px !important;
  overflow: hidden !important;
  clip: rect(0, 0, 0, 0) !important;
  white-space: nowrap !important;
  border: 0 !important;
}

.fc27e-ico {
  display: inline-block;
  width: 13px;
  height: 13px;
  flex-shrink: 0;
  vertical-align: -2px;
}
.fc27e-ico-sm {
  width: 11px;
  height: 11px;
}

/* \u2500\u2500\u2500 Card Overlay (Crisp Smoked-Charcoal EA Native, Zero GPU Blur, Contained) \u2500 */
.fc27e-card-host {
  position: relative !important;
}

.fc27e-card-overlay {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 2;
  font-family: var(--fc-font);
  contain: layout style;
}

.fc27e-meta-badge {
  position: absolute;
  top: 2px;
  left: 2px;
  min-width: 17px;
  height: 15px;
  padding: 0 4px;
  border-radius: 3px;
  font-size: 9px;
  font-weight: 800;
  line-height: 15px;
  text-align: center;
  letter-spacing: 0.02em;
  white-space: nowrap;
  pointer-events: auto;
  cursor: help;
  background: var(--fc-glass-card);
  color: var(--fc-text-1);
  border: 1px solid rgba(255, 255, 255, 0.14);
}
.fc27e-meta-badge.is-verified {
  border-color: rgba(255, 255, 255, 0.32);
}
.fc27e-meta-s { color: #f4d36c; border-color: rgba(244, 211, 108, 0.42); }
.fc27e-meta-a { color: #c7b8ff; border-color: rgba(199, 184, 255, 0.36); }
.fc27e-meta-b { color: #9bc0ff; border-color: rgba(155, 192, 255, 0.34); }
.fc27e-meta-c { color: #7ce3ad; border-color: rgba(124, 227, 173, 0.3); }
.fc27e-meta-d { color: #c2cad8; border-color: rgba(255, 255, 255, 0.14); }
.fc27e-meta-e { color: #8c95a6; border-color: rgba(255, 255, 255, 0.1); }

.fc27e-lock-btn {
  position: absolute;
  top: 2px;
  right: 2px;
  width: 19px;
  height: 19px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 3px;
  background: var(--fc-glass-card);
  color: #d0d6e2;
  font-size: 10px;
  line-height: 1;
  cursor: pointer;
  pointer-events: auto;
  opacity: 0.65;
  transition: opacity 0.14s ease, background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}
@media (hover: hover) {
  .fc27e-lock-btn {
    opacity: 0;
  }
}
.fc27e-card-host:hover .fc27e-lock-btn,
.fc27e-lock-btn:focus-visible,
.fc27e-lock-btn.is-locked {
  opacity: 1;
}
.fc27e-lock-btn:hover {
  background: rgba(34, 39, 49, 0.96);
  border-color: rgba(255, 255, 255, 0.3);
  color: #ffffff;
}
.fc27e-lock-btn.is-locked {
  background: rgba(26, 17, 19, 0.94);
  border-color: rgba(232, 88, 88, 0.65);
  color: #fca5a5;
}

.fc27e-price-pill {
  position: absolute;
  bottom: 3px;
  left: 50%;
  transform: translateX(-50%);
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 5px;
  border-radius: 3px;
  background: var(--fc-glass-strong);
  border: 1px solid rgba(255, 255, 255, 0.11);
  font-size: 9.5px;
  font-weight: 700;
  line-height: 14px;
  white-space: nowrap;
  pointer-events: auto;
  cursor: help;
  color: var(--fc-gold);
  font-variant-numeric: tabular-nums;
}
.fc27e-price-pill.is-precious {
  background: rgba(30, 16, 18, 0.94);
  border-color: rgba(232, 88, 88, 0.55);
  color: #fecaca;
}

/* Pitch slot cards: lift price pill above EA's ST/LM/CDM label & chem diamond so nothing clips */
[data-fc27e-pitch-card="1"] > .fc27e-card-overlay .fc27e-price-pill,
.ut-squad-slot-view .fc27e-card-overlay .fc27e-price-pill {
  bottom: 16px;
  padding: 0 4px;
  font-size: 8.5px;
  line-height: 13px;
  gap: 2px;
}
[data-fc27e-pitch-card="1"] > .fc27e-card-overlay .fc27e-pos-stack,
.ut-squad-slot-view .fc27e-card-overlay .fc27e-pos-stack {
  top: 23px;
  right: 2px;
}

.fc27e-ut-badge {
  font-size: 8px;
  font-weight: 700;
  padding: 0 3px;
  border-radius: 2px;
  letter-spacing: 0.02em;
  line-height: 13px;
}
.fc27e-ut-badge.is-ut {
  background: rgba(235, 179, 82, 0.14);
  color: #e9c074;
  border: 1px solid rgba(235, 179, 82, 0.28);
}
.fc27e-ut-badge.is-trd {
  background: rgba(147, 197, 253, 0.14);
  color: #b8d4ff;
  border: 1px solid rgba(147, 197, 253, 0.26);
}
.fc27e-ut-badge.is-tl {
  background: rgba(235, 179, 82, 0.18);
  color: #f4d36c;
  border: 1px solid rgba(235, 179, 82, 0.36);
}
.fc27e-ut-badge.is-tl-dup {
  background: rgba(61, 220, 132, 0.14);
  color: #82eab0;
  border: 1px solid rgba(61, 220, 132, 0.3);
}

.fc27e-source-tag {
  font-size: 8px;
  font-weight: 700;
  padding: 0 3px;
  border-radius: 2px;
  line-height: 13px;
  color: #d0d7e3;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.12);
}
.fc27e-tag-ut { color: #b7c0d0; }
.fc27e-tag-trd { color: #a9cbff; }
.fc27e-tag-sbc { color: #e9b977; border-color: rgba(233, 185, 119, 0.28); }
.fc27e-tag-obj { color: #a9cbff; border-color: rgba(169, 203, 255, 0.28); }
.fc27e-tag-sp { color: #cbb9ff; border-color: rgba(203, 185, 255, 0.28); }
.fc27e-tag-evo { color: #7ce3ad; border-color: rgba(124, 227, 173, 0.28); }
.fc27e-tag-dup { color: #f8a4a4; border-color: rgba(248, 164, 164, 0.32); }
.fc27e-tag-sto { color: #7ee2d8; border-color: rgba(126, 226, 216, 0.28); }
.fc27e-tag-tl { color: #f4d36c; border-color: rgba(244, 211, 108, 0.3); }
.fc27e-tag-holo { color: #e0c8ff; border-color: rgba(196, 164, 255, 0.42); }

.fc27e-card-locked {
  box-shadow: 0 0 0 1px rgba(232, 88, 88, 0.72) !important;
}
.fc27e-card-holo {
  box-shadow: 0 0 0 1px rgba(196, 164, 255, 0.42);
}

/* \u2500\u2500\u2500 Native EA Top Navigation Bar SBC Action Strip (Matches EA Header 1:1) \u2500\u2500 */
.fc27e-header-sbc-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
  padding: 0 10px 0 8px;
  height: 100%;
  flex-shrink: 0;
  z-index: 5;
  font-family: var(--fc-font);
}
.fc27e-hdr-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 28px;
  padding: 0 9px;
  border-radius: 4px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.045);
  color: #dce2ec;
  font-family: var(--fc-font);
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  letter-spacing: 0.01em;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}
.fc27e-hdr-btn:hover {
  background: rgba(255, 255, 255, 0.1);
  border-color: rgba(255, 255, 255, 0.2);
  color: #ffffff;
}
.fc27e-hdr-btn:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}
.fc27e-hdr-btn.is-primary {
  background: var(--fc-cta-bg);
  border-color: transparent;
  color: var(--fc-cta-fg);
  font-weight: 700;
}
.fc27e-hdr-btn.is-primary:hover {
  background: var(--fc-cta-hover);
  color: var(--fc-cta-fg);
}
.fc27e-hdr-btn.is-success {
  background: rgba(61, 220, 132, 0.14);
  border-color: rgba(61, 220, 132, 0.36);
  color: #82eab0;
}
.fc27e-hdr-btn.is-success:hover {
  background: rgba(61, 220, 132, 0.22);
  color: #d8f8e5;
}
.fc27e-hdr-btn.is-icon-only {
  width: 28px;
  padding: 0;
  background: transparent;
  border-color: transparent;
  color: var(--fc-text-2);
}
.fc27e-hdr-btn.is-icon-only:hover {
  background: rgba(255, 255, 255, 0.07);
  border-color: rgba(255, 255, 255, 0.12);
  color: #ffffff;
}
.fc27e-hdr-divider {
  width: 1px;
  height: 15px;
  background: rgba(255, 255, 255, 0.1);
  margin: 0 2px;
}

/* Native inline decimal rating suffix beside EA's pitch Rating meter */
.fc27e-pitch-decimal {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 3px;
  background: var(--fc-glass);
  border: 1px solid rgba(255, 255, 255, 0.12);
  color: var(--fc-text-1);
  font-family: var(--fc-font);
  font-size: 10.5px;
  font-weight: 700;
  line-height: 15px;
  font-variant-numeric: tabular-nums;
  vertical-align: middle;
  white-space: nowrap;
}
.fc27e-pitch-decimal small {
  color: var(--fc-text-2);
  font-size: 9.5px;
  font-weight: 600;
}

/* \u2500\u2500\u2500 In-page Pack Results Quick Action Bar (Flat Native EA Dock) \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
.fc27e-inline-pack-bar {
  position: sticky;
  top: 0;
  z-index: 4;
  flex: 0 0 auto;
  width: 100%;
  box-sizing: border-box;
  pointer-events: auto !important;
  touch-action: manipulation;
  user-select: none;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  margin: 0 0 6px 0;
  border-radius: 0;
  background: rgba(22, 26, 33, 0.96);
  border: none;
  border-bottom: 1px solid var(--fc-border-strong);
  color: var(--fc-text-1);
  font-family: var(--fc-font);
  font-size: 11.5px;
}
.fc27e-inline-pack-bar.is-in-modal,
.ut-store-reveal-modal-list-view .fc27e-inline-pack-bar {
  position: relative;
  top: auto;
  z-index: 2;
  width: calc(100% - 60px);
  max-width: calc(100% - 60px);
  align-self: flex-start;
  margin: 4px 52px 6px 8px;
  padding: 6px 10px;
  border-radius: 4px;
  border: 1px solid var(--fc-border-strong);
}
.fc27e-inline-pack-bar button {
  pointer-events: auto !important;
  touch-action: manipulation;
  cursor: pointer;
}
.fc27e-inline-pack-meta {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 600;
  color: var(--fc-text-1);
  padding: 3px 8px;
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid var(--fc-border);
  white-space: nowrap;
}
.fc27e-inline-pack-bar [data-act="abort"] {
  display: none;
}
.fc27e-inline-pack-bar [data-act="abort"].is-visible {
  display: inline-flex;
}

/* \u2500\u2500\u2500 Floating Pill Dock (Fallback when EA Left-Nav absent) \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
#fc27e-fab {
  position: fixed;
  right: 16px;
  bottom: 18px;
  z-index: 99992;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 12px;
  border: 1px solid var(--fc-border-strong);
  border-radius: 4px;
  background: var(--fc-bg-1);
  color: var(--fc-text-1);
  font-family: var(--fc-font);
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: 0.02em;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.42);
  cursor: pointer;
  user-select: none;
  touch-action: none;
  transition: transform 0.14s ease, background 0.14s ease, opacity 0.16s ease, border-color 0.14s ease;
}
#fc27e-fab:hover {
  transform: translateY(-1px);
  background: var(--fc-bg-2);
  border-color: var(--fc-border-hover);
}
#fc27e-fab .fc27e-fab-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #f59e0b;
  transition: background 0.18s ease;
}
#fc27e-fab.is-live .fc27e-fab-dot {
  background: #10b981;
}
#fc27e-fab.is-sandbox,
#fc27e-fab.is-disconnected {
  border-color: rgba(245, 158, 11, 0.36);
}
#fc27e-fab.is-sandbox .fc27e-fab-dot,
#fc27e-fab.is-disconnected .fc27e-fab-dot {
  background: #f59e0b;
}
#fc27e-fab.is-backup {
  padding: 5px 9px;
  font-size: 11px;
  opacity: 0.65;
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.3);
}
#fc27e-fab.is-backup:hover {
  opacity: 1;
}
#fc27e-fab.is-hidden-native {
  opacity: 0 !important;
  pointer-events: none !important;
  transform: translateY(10px) scale(0.92);
}

/* \u2500\u2500\u2500 Slide-over Drawer & Native Full-Page Workspace \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
#fc27e-drawer {
  position: fixed;
  top: 0;
  right: 0;
  bottom: var(--fc27e-nav-bottom, 0px);
  z-index: 99990;
  width: min(432px, 100vw);
  background: var(--fc-bg-0);
  color: var(--fc-text-1);
  border-left: 1px solid var(--fc-border-strong);
  box-shadow: -8px 0 28px rgba(0, 0, 0, 0.5);
  display: flex;
  flex-direction: column;
  font-family: var(--fc-font);
  font-size: 12.5px;
  transform: translateX(102%);
  transition: transform 0.18s ease;
}
#fc27e-drawer.is-open {
  transform: translateX(0);
}

.fc27e-drawer-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 52px;
  padding: 0 14px;
  border-bottom: 1px solid var(--fc-border);
  background: #161920;
  box-sizing: border-box;
}
.fc27e-brand {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 700;
  font-size: 14px;
  letter-spacing: 0.015em;
  color: var(--fc-text-1);
}
.fc27e-ws-back {
  display: none;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  margin-left: -4px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--fc-text-1);
  cursor: pointer;
  transition: background 0.12s ease;
}
.fc27e-ws-back:hover {
  background: rgba(255, 255, 255, 0.08);
}
#fc27e-drawer.is-native-workspace .fc27e-ws-back {
  display: inline-flex;
}

.fc27e-mode-badge {
  font-size: 9.5px;
  font-weight: 700;
  padding: 2px 6px;
  border-radius: 3px;
  background: var(--fc-green-soft);
  color: var(--fc-green);
  border: 1px solid rgba(61, 220, 132, 0.25);
  letter-spacing: 0.04em;
}
.fc27e-mode-badge.is-mock {
  background: rgba(235, 179, 82, 0.12);
  color: var(--fc-amber);
  border-color: rgba(235, 179, 82, 0.26);
}
.fc27e-version-tag {
  font-size: 9.5px;
  font-weight: 600;
  padding: 2px 6px;
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.05);
  color: var(--fc-text-2);
  border: 1px solid var(--fc-border);
  font-variant-numeric: tabular-nums;
}

/* Sub-nav Tabs \u2014 matches EA FC 27 left-nav white active bar */
.fc27e-tabs {
  display: flex;
  overflow-x: auto;
  padding: 0 10px;
  gap: 2px;
  border-bottom: 1px solid var(--fc-border);
  background: var(--fc-bg-1);
  scrollbar-width: none;
}
.fc27e-tabs::-webkit-scrollbar { display: none; }
.fc27e-tab-btn {
  flex: 0 0 auto;
  padding: 11px 12px;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--fc-text-2);
  font-family: var(--fc-font);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: color 0.12s ease, border-color 0.12s ease;
}
.fc27e-tab-btn:hover {
  color: var(--fc-text-1);
}
.fc27e-tab-btn.is-active {
  color: #ffffff;
  font-weight: 700;
  border-bottom-color: #ffffff;
}

.fc27e-drawer-body {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.fc27e-card {
  background: var(--fc-bg-1);
  border: 1px solid var(--fc-border);
  border-radius: 4px;
  padding: 12px;
}
.fc27e-card-title {
  font-size: 12px;
  font-weight: 700;
  color: var(--fc-text-1);
  margin-bottom: 9px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  letter-spacing: 0.01em;
}
.fc27e-card-title-main {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.fc27e-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 6px 11px;
  border-radius: 4px;
  border: 1px solid var(--fc-border-strong);
  background: rgba(255, 255, 255, 0.045);
  color: var(--fc-text-1);
  font-family: var(--fc-font);
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  transition: opacity 0.12s ease, background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}
.fc27e-btn:hover {
  background: rgba(255, 255, 255, 0.095);
  border-color: var(--fc-border-hover);
  color: #ffffff;
}
.fc27e-btn:disabled { opacity: 0.44; cursor: not-allowed; }
.fc27e-btn-primary {
  background: var(--fc-cta-bg);
  border-color: transparent;
  color: var(--fc-cta-fg);
  font-weight: 700;
}
.fc27e-btn-primary:hover {
  background: var(--fc-cta-hover);
  border-color: transparent;
  color: var(--fc-cta-fg);
}
.fc27e-btn-success {
  background: rgba(61, 220, 132, 0.14);
  border-color: rgba(61, 220, 132, 0.38);
  color: #82eab0;
  font-weight: 700;
}
.fc27e-btn-success:hover {
  background: rgba(61, 220, 132, 0.22);
  border-color: rgba(61, 220, 132, 0.52);
  color: #d8f8e5;
}
.fc27e-btn-danger {
  background: rgba(232, 88, 88, 0.14);
  border-color: rgba(232, 88, 88, 0.42);
  color: #fca5a5;
  font-weight: 700;
}
.fc27e-btn-danger:hover {
  background: rgba(232, 88, 88, 0.24);
  color: #fee2e2;
}
.fc27e-btn-sm { padding: 4px 8px; font-size: 11px; border-radius: 4px; }

.fc27e-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.fc27e-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.fc27e-grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }

.fc27e-stat {
  background: var(--fc-bg-0);
  border: 1px solid var(--fc-border);
  border-radius: 4px;
  padding: 7px 8px;
  text-align: center;
}
.fc27e-stat-val { font-size: 14px; font-weight: 700; color: var(--fc-text-1); font-variant-numeric: tabular-nums; }
.fc27e-stat-lbl { font-size: 10px; color: var(--fc-text-2); margin-top: 2px; }

.fc27e-input, .fc27e-select, .fc27e-textarea {
  width: 100%;
  background: var(--fc-bg-0);
  color: var(--fc-text-1);
  border: 1px solid var(--fc-border-strong);
  border-radius: 4px;
  padding: 6px 8px;
  font-family: var(--fc-font);
  font-size: 11.5px;
  box-sizing: border-box;
}
.fc27e-input:focus, .fc27e-select:focus, .fc27e-textarea:focus {
  outline: none;
  border-color: rgba(255, 255, 255, 0.36);
}

.fc27e-toggle-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 0;
  border-bottom: 1px solid var(--fc-border);
  font-size: 11.5px;
  color: var(--fc-text-1);
}
.fc27e-toggle-row:last-child { border-bottom: none; }
.fc27e-toggle-row input[type="checkbox"] {
  accent-color: var(--fc-cta-bg);
}

.fc27e-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px;
  border-radius: 3px;
  font-size: 10px;
  font-weight: 600;
  background: rgba(255, 255, 255, 0.05);
  color: var(--fc-text-2);
  border: 1px solid var(--fc-border);
}
.fc27e-chip.is-pass { background: var(--fc-green-soft); color: var(--fc-green); border-color: rgba(61, 220, 132, 0.24); }
.fc27e-chip.is-fail { background: var(--fc-danger-soft); color: #fca5a5; border-color: rgba(232, 88, 88, 0.26); }
.fc27e-chip.is-default-tag {
  background: rgba(255, 255, 255, 0.12);
  color: #ffffff;
  border-color: rgba(255, 255, 255, 0.24);
  font-size: 9px;
  padding: 1px 5px;
}

.fc27e-player-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 4px;
  background: var(--fc-bg-0);
  border: 1px solid var(--fc-border);
  font-size: 11.5px;
}
.fc27e-player-row + .fc27e-player-row { margin-top: 4px; }

.fc27e-toast {
  position: fixed;
  left: 50%;
  bottom: 24px;
  transform: translateX(-50%);
  z-index: 99999;
  padding: 8px 14px;
  border-radius: 4px;
  background: var(--fc-glass-strong);
  border: 1px solid var(--fc-border-strong);
  border-left: 2px solid #ffffff;
  color: var(--fc-text-1);
  font-family: var(--fc-font);
  font-size: 11.5px;
  font-weight: 600;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
  pointer-events: none;
  max-width: 90vw;
  text-align: center;
}
.fc27e-toast.is-success { border-left-color: var(--fc-green); color: #d8f8e5; }
.fc27e-toast.is-error { border-left-color: var(--fc-danger); color: #fecaca; }
.fc27e-toast.is-warning { border-left-color: var(--fc-amber); color: #fde68a; }

.fc27e-bar-track {
  height: 5px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.08);
  overflow: hidden;
}
.fc27e-bar-fill {
  height: 100%;
  border-radius: 2px;
  background: var(--fc-cta-bg);
  transition: width 0.25s ease;
}

.fc27e-table { width: 100%; border-collapse: collapse; font-size: 11px; }
.fc27e-table th {
  color: var(--fc-text-2);
  font-weight: 600;
}
.fc27e-table th, .fc27e-table td {
  padding: 5px 5px;
  text-align: right;
  border-bottom: 1px solid var(--fc-border);
  font-variant-numeric: tabular-nums;
}
.fc27e-table th:first-child, .fc27e-table td:first-child { text-align: left; }

/* \u2500\u2500\u2500 Live Status Banner, Spinner & Indeterminate Progress \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
@keyframes fc27e-spin {
  to { transform: rotate(360deg); }
}
@keyframes fc27e-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.4; }
}
@keyframes fc27e-indeterminate {
  0% { transform: translateX(-100%); width: 42%; }
  50% { transform: translateX(70%); width: 55%; }
  100% { transform: translateX(250%); width: 42%; }
}

.fc27e-spinner {
  display: inline-block;
  width: 11px;
  height: 11px;
  border: 1.8px solid rgba(255, 255, 255, 0.22);
  border-top-color: #ffffff;
  border-radius: 50%;
  animation: fc27e-spin 0.7s linear infinite;
  flex-shrink: 0;
}

#fc27e-live-status {
  display: none;
  flex-direction: column;
  gap: 5px;
  padding: 8px 14px;
  background: rgba(255, 255, 255, 0.04);
  border-bottom: 1px solid var(--fc-border-strong);
  color: var(--fc-text-1);
  font-size: 11.5px;
}
#fc27e-live-status.is-visible { display: flex; }
#fc27e-live-status.is-done {
  background: var(--fc-green-soft);
  border-bottom-color: rgba(61, 220, 132, 0.24);
  color: #d8f8e5;
}
#fc27e-live-status.is-warning {
  background: rgba(235, 179, 82, 0.11);
  border-bottom-color: rgba(235, 179, 82, 0.26);
  color: #fde68a;
}
#fc27e-live-status.is-error {
  background: var(--fc-danger-soft);
  border-bottom-color: rgba(232, 88, 88, 0.28);
  color: #fee2e2;
}

.fc27e-live-status-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.fc27e-live-status-main {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  font-weight: 600;
}
.fc27e-live-status-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.fc27e-live-status-time {
  font-size: 10.5px;
  color: var(--fc-text-2);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}
.fc27e-live-stage {
  font-size: 9.5px;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.08);
  color: var(--fc-text-1);
  flex-shrink: 0;
}
.fc27e-bar-fill.is-indeterminate {
  width: 45%;
  animation: fc27e-indeterminate 1.25s ease-in-out infinite;
}

.fc27e-inline-status {
  display: none;
  align-items: center;
  gap: 6px;
  margin-left: auto;
  padding: 2px 7px;
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid var(--fc-border-strong);
  color: var(--fc-text-1);
  font-size: 10.5px;
  font-weight: 600;
}
.fc27e-inline-status.is-visible { display: inline-flex; }

#fc27e-fab.is-busy {
  border-color: rgba(255, 255, 255, 0.35);
}
#fc27e-fab.is-busy .fc27e-fab-dot {
  background: #ffffff;
  animation: fc27e-pulse 0.8s ease-in-out infinite;
}

.fc27e-toast.is-loading {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border-left-color: #ffffff;
  color: var(--fc-text-1);
}

/* \u2500\u2500\u2500 Multi-Plan Selector Cards (Restrained EA Monochrome Style) \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
.fc27e-plan-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}
.fc27e-plan-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 9px;
  border-radius: 4px;
  border: 1px solid var(--fc-border);
  background: var(--fc-bg-0);
  color: var(--fc-text-1);
  text-align: left;
  cursor: pointer;
  transition: border-color 0.12s ease, background 0.12s ease;
}
.fc27e-plan-card:hover {
  border-color: var(--fc-border-hover);
  background: rgba(255, 255, 255, 0.04);
}
.fc27e-plan-card.is-selected {
  border-color: rgba(255, 255, 255, 0.55);
  background: rgba(255, 255, 255, 0.075);
  box-shadow: inset 2px 0 0 #ffffff;
}
.fc27e-plan-card.is-featured {
  grid-column: 1 / -1;
}
.fc27e-plan-card.is-failed {
  opacity: 0.52;
}
.fc27e-plan-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  font-size: 11px;
  font-weight: 700;
}
.fc27e-plan-title {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}
.fc27e-plan-metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  font-size: 10px;
  color: var(--fc-text-2);
  font-variant-numeric: tabular-nums;
}
.fc27e-plan-metrics strong { color: var(--fc-text-1); }

/* \u2500\u2500\u2500 Non-Common Rarity Badges (Smoked Glass Micro-Pill) \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
.fc27e-rarity-badge {
  position: absolute;
  top: 2px;
  left: 50%;
  transform: translateX(-50%);
  padding: 0 4px;
  height: 14px;
  line-height: 14px;
  border-radius: 3px;
  font-size: 8px;
  font-weight: 700;
  letter-spacing: 0.03em;
  white-space: nowrap;
  background: var(--fc-glass-card);
  border: 1px solid rgba(255, 255, 255, 0.14);
  color: var(--fc-text-1);
}
.fc27e-rarity-badge.is-inline {
  position: static;
  transform: none;
  height: auto;
  line-height: 13px;
  padding: 0 4px;
  background: rgba(255, 255, 255, 0.05);
}
.fc27e-rarity-badge.is-rare {
  color: #e9c96d;
  border-color: rgba(233, 201, 109, 0.34);
}
.fc27e-rarity-badge.is-totw {
  color: #f4d36c;
  border-color: rgba(244, 211, 108, 0.48);
}
.fc27e-rarity-badge.is-icon {
  color: #f3e4bc;
  border-color: rgba(243, 228, 188, 0.45);
}
.fc27e-rarity-badge.is-hero {
  color: #a6c4ff;
  border-color: rgba(166, 196, 255, 0.38);
}
.fc27e-rarity-badge.is-special {
  color: #d2baff;
  border-color: rgba(210, 186, 255, 0.36);
}

/* \u2500\u2500\u2500 Single-Player Swap Controls & Candidate Picker \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
.fc27e-swap-btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 6px;
  border-radius: 3px;
  border: 1px solid var(--fc-border-strong);
  background: rgba(255, 255, 255, 0.05);
  color: var(--fc-text-1);
  font-size: 10px;
  font-weight: 600;
  line-height: 14px;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.12s ease, border-color 0.12s ease;
}
.fc27e-swap-btn:hover {
  background: rgba(255, 255, 255, 0.11);
  border-color: var(--fc-border-hover);
  color: #fff;
}
.fc27e-swap-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.fc27e-swap-btn.is-active {
  background: var(--fc-cta-bg);
  color: var(--fc-cta-fg);
  border-color: transparent;
}

.fc27e-swap-picker {
  margin: 4px 0 8px 0;
  padding: 6px;
  border-radius: 4px;
  background: var(--fc-bg-0);
  border: 1px solid var(--fc-border-strong);
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.fc27e-swap-picker-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 10px;
  color: var(--fc-text-2);
  padding: 0 2px 2px;
}
.fc27e-swap-option {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 5px 7px;
  border-radius: 4px;
  border: 1px solid var(--fc-border);
  background: var(--fc-bg-1);
  color: var(--fc-text-1);
  font-size: 11px;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.12s ease, background 0.12s ease;
}
.fc27e-swap-option:hover {
  border-color: var(--fc-border-hover);
  background: var(--fc-bg-2);
}

/* \u2500\u2500\u2500 Segmented Filter Toggle \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
.fc27e-seg-toggle {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 3px;
  padding: 3px;
  border-radius: 4px;
  background: var(--fc-bg-0);
  border: 1px solid var(--fc-border);
  margin-bottom: 8px;
}
.fc27e-seg-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 5px 6px;
  border: 1px solid transparent;
  border-radius: 3px;
  background: transparent;
  color: var(--fc-text-2);
  font-family: var(--fc-font);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease, border-color 0.12s ease;
}
.fc27e-seg-btn:hover {
  color: var(--fc-text-1);
  background: rgba(255, 255, 255, 0.04);
}
.fc27e-seg-btn.is-active {
  background: rgba(255, 255, 255, 0.1);
  border-color: rgba(255, 255, 255, 0.18);
  color: #ffffff;
  font-weight: 700;
}

/* \u2500\u2500\u2500 SBC Hub Tile Verdict Badges (Smoked Glass + Subtle Semantic Accent) \u2500\u2500\u2500\u2500 */
.fc27e-sbc-tile-host {
  position: relative !important;
}
.fc27e-sbc-tile-badge {
  position: absolute;
  top: 6px;
  right: 6px;
  z-index: 4;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px;
  border-radius: 3px;
  font-family: var(--fc-font);
  font-size: 10px;
  font-weight: 700;
  line-height: 15px;
  letter-spacing: 0.01em;
  white-space: nowrap;
  cursor: help;
  background: var(--fc-glass-strong);
  color: var(--fc-text-1);
  border: 1px solid rgba(255, 255, 255, 0.13);
  border-left-width: 2.5px;
  contain: layout style;
}
.fc27e-sbc-tile-sub {
  font-size: 9px;
  font-weight: 600;
  padding: 0 4px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.07);
  color: var(--fc-text-2);
}

/* Shared 5-tier verdict themes: restrained dark glass + crisp semantic accent edge */
.fc27e-sbc-tile-badge.is-must_do,
.fc27e-verdict-pill.is-must_do {
  background: var(--fc-glass-strong);
  color: #82eab0;
  border-color: rgba(255, 255, 255, 0.12);
  border-left-color: var(--fc-green);
}
.fc27e-sbc-tile-badge.is-worth_it,
.fc27e-verdict-pill.is-worth_it {
  background: var(--fc-glass-strong);
  color: #b4ceff;
  border-color: rgba(255, 255, 255, 0.12);
  border-left-color: var(--fc-accent);
}
.fc27e-sbc-tile-badge.is-gamble,
.fc27e-verdict-pill.is-gamble {
  background: var(--fc-glass-strong);
  color: #d7c0ff;
  border-color: rgba(255, 255, 255, 0.12);
  border-left-color: #a875f5;
}
.fc27e-sbc-tile-badge.is-situational,
.fc27e-verdict-pill.is-situational {
  background: var(--fc-glass-strong);
  color: #f0c975;
  border-color: rgba(255, 255, 255, 0.12);
  border-left-color: var(--fc-amber);
}
.fc27e-sbc-tile-badge.is-skip,
.fc27e-verdict-pill.is-skip {
  background: var(--fc-glass-strong);
  color: #fca5a5;
  border-color: rgba(255, 255, 255, 0.12);
  border-left-color: var(--fc-danger);
}

/* \u2500\u2500\u2500 Drawer SBC Value Verdict Card \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
.fc27e-verdict-card {
  border-left-width: 2.5px;
}
.fc27e-verdict-card.is-must_do { border-left-color: var(--fc-green); }
.fc27e-verdict-card.is-worth_it { border-left-color: var(--fc-accent); }
.fc27e-verdict-card.is-gamble { border-left-color: #a875f5; }
.fc27e-verdict-card.is-situational { border-left-color: var(--fc-amber); }
.fc27e-verdict-card.is-skip { border-left-color: var(--fc-danger); }

.fc27e-verdict-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}
.fc27e-verdict-head-main {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  font-size: 12px;
  font-weight: 700;
  color: var(--fc-text-1);
}
.fc27e-verdict-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: 3px;
  border: 1px solid var(--fc-border-strong);
  border-left-width: 2.5px;
  font-size: 10px;
  font-weight: 700;
  white-space: nowrap;
  flex-shrink: 0;
}
.fc27e-verdict-score {
  font-size: 11.5px;
  font-weight: 700;
  color: var(--fc-text-2);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}
.fc27e-verdict-metrics {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
  margin-bottom: 8px;
}
.fc27e-stat-val.is-free {
  color: var(--fc-green);
}
.fc27e-verdict-reward {
  font-size: 11px;
  color: var(--fc-text-2);
  margin-bottom: 6px;
  line-height: 1.45;
}
.fc27e-verdict-flags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-bottom: 6px;
}
.fc27e-verdict-reasons {
  margin: 4px 0 8px 0;
  padding-left: 16px;
  font-size: 11px;
  color: var(--fc-text-2);
  line-height: 1.45;
}
.fc27e-verdict-reasons li + li {
  margin-top: 2px;
}
.fc27e-ext-links {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}
.fc27e-ext-links.has-3 {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.fc27e-ext-link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 5px 8px;
  border-radius: 4px;
  border: 1px solid var(--fc-border);
  background: var(--fc-bg-0);
  color: var(--fc-text-2);
  font-size: 10.5px;
  font-weight: 600;
  text-decoration: none;
  transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}
.fc27e-ext-link:hover {
  background: rgba(255, 255, 255, 0.06);
  border-color: var(--fc-border-hover);
  color: #ffffff;
}

/* \u2500\u2500\u2500 Card Overlay Playable Positions Stack (Minimal Smoked Glass) \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
.fc27e-pos-stack {
  position: absolute;
  top: 23px;
  right: 2px;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 1.5px;
  pointer-events: auto;
  cursor: help;
}
.fc27e-pos-chip {
  display: inline-block;
  padding: 0 3.5px;
  border-radius: 2px;
  font-family: var(--fc-font);
  font-size: 7.5px;
  font-weight: 700;
  line-height: 12px;
  letter-spacing: 0.02em;
  background: var(--fc-glass-card);
  color: #b7c0cf;
  border: 1px solid rgba(255, 255, 255, 0.12);
  white-space: nowrap;
}
.fc27e-pos-chip.is-primary {
  background: var(--fc-glass-strong);
  color: #ffffff;
  border-color: rgba(255, 255, 255, 0.28);
}
.fc27e-pos-chip.is-more {
  color: var(--fc-gold);
  border-color: rgba(228, 197, 106, 0.28);
}
.fc27e-pos-inline {
  font-size: 10px;
  font-weight: 600;
  color: var(--fc-text-2);
  margin-left: 4px;
}

/* \u2500\u2500\u2500 SBC Community Rating Pill & Verdict Bar \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
.fc27e-sbc-comm-pill {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 0 4px;
  border-radius: 2px;
  font-size: 9.5px;
  font-weight: 700;
  line-height: 14px;
  font-variant-numeric: tabular-nums;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.1);
}
.fc27e-sbc-comm-pill.is-high {
  color: #82eab0;
  border-color: rgba(61, 220, 132, 0.3);
}
.fc27e-sbc-comm-pill.is-mid {
  color: #f0c975;
  border-color: rgba(235, 179, 82, 0.3);
}
.fc27e-sbc-comm-pill.is-low {
  color: #fca5a5;
  border-color: rgba(232, 88, 88, 0.3);
}

.fc27e-comm-box {
  margin-bottom: 8px;
  padding: 7px 9px;
  border-radius: 4px;
  background: var(--fc-bg-0);
  border: 1px solid var(--fc-border);
}
.fc27e-comm-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 11px;
  margin-bottom: 5px;
}
.fc27e-comm-pct {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.fc27e-comm-pct.is-high { color: var(--fc-green); }
.fc27e-comm-pct.is-mid { color: var(--fc-amber); }
.fc27e-comm-pct.is-low { color: #fca5a5; }
.fc27e-comm-votes {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 10px;
  color: var(--fc-text-2);
  font-variant-numeric: tabular-nums;
}
.fc27e-comm-bar-track {
  height: 4px;
  border-radius: 2px;
  background: rgba(232, 88, 88, 0.3);
  overflow: hidden;
}
.fc27e-comm-bar-up {
  height: 100%;
  border-radius: 2px 0 0 2px;
  background: var(--fc-green);
  transition: width 0.25s ease;
}

/* \u2500\u2500\u2500 EA Left Navigation Native Tab (Matches FC 27 Sidebar 1:1) \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
.fc27e-nav-btn {
  position: relative;
  display: flex !important;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  width: 100%;
  min-height: 58px;
  padding: 9px 4px 11px;
  border: none;
  background: transparent;
  color: var(--fc-text-2);
  font-family: var(--fc-font);
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.01em;
  cursor: pointer;
  transition: background 0.14s ease, color 0.14s ease;
}
.fc27e-nav-btn::after {
  content: "";
  position: absolute;
  bottom: 4px;
  left: 50%;
  transform: translateX(-50%) scaleX(0);
  width: 28px;
  height: 2.5px;
  border-radius: 2px;
  background: #ffffff;
  transition: transform 0.15s ease;
}
.fc27e-nav-btn:hover {
  background: rgba(255, 255, 255, 0.04);
  color: #ffffff;
}
.fc27e-nav-btn.is-active {
  background: rgba(255, 255, 255, 0.06);
  color: #ffffff;
  font-weight: 700;
}
.fc27e-nav-btn.is-active::after {
  transform: translateX(-50%) scaleX(1);
}
.fc27e-nav-icon {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  line-height: 1;
}
.fc27e-nav-dot {
  position: absolute;
  top: -1px;
  right: -4px;
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: #f59e0b;
  border: 1.5px solid #1c2028;
}
.fc27e-nav-btn.is-live .fc27e-nav-dot {
  background: #10b981;
}

#fc27e-drawer.is-native-workspace {
  left: var(--fc27e-nav-offset, 76px);
  right: 0;
  bottom: var(--fc27e-nav-bottom, 0px);
  width: auto;
  max-width: none;
  border-left: 1px solid var(--fc-border);
  background: var(--fc-bg-0);
  box-shadow: none;
}
#fc27e-drawer.is-native-workspace .fc27e-drawer-header {
  padding: 0 20px;
}
#fc27e-drawer.is-native-workspace .fc27e-tabs {
  padding: 0 18px;
}
#fc27e-drawer.is-native-workspace .fc27e-drawer-body {
  max-width: 1180px;
  width: 100%;
  margin: 0 auto;
  padding: 16px 20px 28px;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
}
@media (min-width: 960px) {
  #fc27e-drawer.is-native-workspace .fc27e-drawer-body {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: start;
    gap: 12px;
  }
  #fc27e-drawer.is-native-workspace .fc27e-drawer-body > .fc27e-card {
    margin-bottom: 0;
  }
}

/* \u2500\u2500\u2500 Decimal Rating & Softban Guard Pills \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
.fc27e-decimal-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid var(--fc-border);
  color: var(--fc-text-1);
  font-size: 10.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.fc27e-decimal-pill small {
  font-size: 9.5px;
  font-weight: 600;
  color: var(--fc-text-2);
}
.fc27e-softban-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: 3px;
  font-size: 10px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  cursor: help;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid var(--fc-border);
  color: var(--fc-text-2);
}
.fc27e-softban-pill.is-safe {
  color: #82eab0;
  border-color: rgba(61, 220, 132, 0.24);
}
.fc27e-softban-pill.is-caution {
  color: var(--fc-amber);
  border-color: rgba(235, 179, 82, 0.32);
}
.fc27e-softban-pill.is-danger {
  color: #fca5a5;
  border-color: rgba(232, 88, 88, 0.4);
  background: var(--fc-danger-soft);
}

/* \u2500\u2500\u2500 Native Inline SBC Workbench (Flush-Docked EA Panel Header) \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
.fc27e-inline-sbc-bar {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  margin: 0 0 8px 0;
  border-radius: 0;
  background: rgba(22, 26, 33, 0.94);
  border: none;
  border-bottom: 1px solid var(--fc-border-strong);
  color: var(--fc-text-1);
  font-family: var(--fc-font);
  font-size: 11.5px;
}
.fc27e-inline-sbc-top,
.fc27e-inline-sbc-actions,
.fc27e-inline-plans {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}
.fc27e-inline-sbc-top {
  justify-content: space-between;
}
.fc27e-inline-sbc-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
}
.fc27e-inline-plan-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 7px;
  border-radius: 3px;
  border: 1px solid var(--fc-border);
  background: rgba(255, 255, 255, 0.035);
  color: var(--fc-text-2);
  font-family: var(--fc-font);
  font-size: 10px;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.12s ease, background 0.12s ease, color 0.12s ease;
}
.fc27e-inline-plan-chip:hover {
  border-color: var(--fc-border-hover);
  color: var(--fc-text-1);
}
.fc27e-inline-plan-chip.is-selected {
  background: rgba(255, 255, 255, 0.11);
  border-color: rgba(255, 255, 255, 0.45);
  color: #ffffff;
  font-weight: 700;
}
.fc27e-inline-bind-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-top: 6px;
  border-top: 1px solid var(--fc-border);
  font-size: 11px;
  color: var(--fc-text-2);
}

/* \u2500\u2500\u2500 SBC Hub Native Filter & Sort Toolbar + Tile Actions \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
.fc27e-sbc-hub-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  padding: 8px 10px;
  margin: 0 0 10px 0;
  border-radius: 4px;
  background: rgba(22, 26, 33, 0.94);
  border: 1px solid var(--fc-border);
  color: var(--fc-text-1);
  font-family: var(--fc-font);
  font-size: 11px;
  z-index: 6;
  grid-column: 1 / -1;
  width: 100%;
  box-sizing: border-box;
}
.fc27e-hub-search {
  flex: 1 1 150px;
  min-width: 120px;
  max-width: 240px;
  padding: 5px 8px;
  border-radius: 4px;
  border: 1px solid var(--fc-border-strong);
  background: var(--fc-bg-0);
  color: var(--fc-text-1);
  font-family: var(--fc-font);
  font-size: 11px;
}
.fc27e-hub-search:focus {
  outline: none;
  border-color: rgba(255, 255, 255, 0.35);
}
.fc27e-hub-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border-radius: 4px;
  border: 1px solid var(--fc-border);
  background: rgba(255, 255, 255, 0.035);
  color: var(--fc-text-2);
  font-family: var(--fc-font);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}
.fc27e-hub-chip:hover {
  border-color: var(--fc-border-hover);
  background: rgba(255, 255, 255, 0.08);
  color: var(--fc-text-1);
}
.fc27e-hub-chip.is-active {
  background: rgba(255, 255, 255, 0.12);
  border-color: rgba(255, 255, 255, 0.42);
  color: #ffffff;
  font-weight: 700;
}
.fc27e-hub-sort {
  padding: 4px 8px;
  border-radius: 4px;
  border: 1px solid var(--fc-border-strong);
  background: var(--fc-bg-0);
  color: var(--fc-text-1);
  font-family: var(--fc-font);
  font-size: 11px;
  font-weight: 600;
}
.fc27e-tile-act {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 17px;
  height: 17px;
  border: none;
  background: rgba(255, 255, 255, 0.07);
  color: var(--fc-text-2);
  border-radius: 2px;
  padding: 0;
  font-size: 10px;
  line-height: 1;
  cursor: pointer;
  pointer-events: auto;
  transition: background 0.12s ease, color 0.12s ease;
}
.fc27e-tile-act:hover {
  background: rgba(255, 255, 255, 0.18);
  color: #ffffff;
}
.fc27e-tile-act.is-fav {
  background: rgba(228, 197, 106, 0.22);
  color: var(--fc-gold);
}
.fc27e-sbc-tile-host.fc27e-tile-fav {
  box-shadow: 0 0 0 1px rgba(228, 197, 106, 0.58) !important;
}
.fc27e-sbc-tile-host.fc27e-tile-hidden {
  display: none !important;
}
.fc27e-sbc-tile-host.fc27e-tile-is-hidden-marked {
  opacity: 0.45;
}

/* \u2500\u2500\u2500 Native Player Detail Action Bar (Flush-Docked EA Panel Section) \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
.fc27e-detail-bar {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 9px 10px;
  margin-bottom: 8px;
  border-radius: 0;
  background: rgba(22, 26, 33, 0.92);
  border: none;
  border-bottom: 1px solid var(--fc-border-strong);
  color: var(--fc-text-1);
  font-family: var(--fc-font);
  font-size: 11px;
}
.fc27e-detail-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.fc27e-detail-head-main {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  min-width: 0;
}
.fc27e-detail-meta {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 3px;
  font-size: 10px;
  font-weight: 700;
  background: var(--fc-bg-0);
  border: 1px solid var(--fc-border-strong);
  color: var(--fc-text-1);
}
.fc27e-detail-pos {
  font-size: 11px;
  font-weight: 700;
  color: var(--fc-text-1);
}
.fc27e-detail-role {
  font-size: 10px;
  color: var(--fc-text-2);
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid var(--fc-border);
  padding: 1px 6px;
  border-radius: 3px;
}
.fc27e-detail-lock {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border-radius: 4px;
  border: 1px solid var(--fc-border-strong);
  background: rgba(255, 255, 255, 0.05);
  color: var(--fc-text-1);
  font-family: var(--fc-font);
  font-size: 10.5px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.12s ease, border-color 0.12s ease;
}
.fc27e-detail-lock:hover {
  background: rgba(255, 255, 255, 0.1);
}
.fc27e-detail-lock.is-locked {
  background: var(--fc-danger-soft);
  border-color: rgba(232, 88, 88, 0.5);
  color: #fca5a5;
}
.fc27e-detail-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.fc27e-detail-chip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 6px;
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid var(--fc-border);
  color: var(--fc-text-1);
  font-size: 10px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.fc27e-detail-chip small {
  color: var(--fc-text-2);
  font-weight: 500;
}
.fc27e-detail-chip.is-warn {
  border-color: rgba(235, 179, 82, 0.36);
  color: var(--fc-amber);
}
.fc27e-detail-chip.is-accent {
  border-color: rgba(255, 255, 255, 0.24);
  color: #ffffff;
}
.fc27e-detail-links {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 5px;
}
.fc27e-detail-link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 5px 6px;
  border-radius: 4px;
  border: 1px solid var(--fc-border);
  background: var(--fc-bg-0);
  color: var(--fc-text-2);
  font-size: 10px;
  font-weight: 600;
  text-decoration: none;
  transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}
.fc27e-detail-link:hover {
  background: rgba(255, 255, 255, 0.06);
  border-color: var(--fc-border-hover);
  color: #ffffff;
}

.fc27e-recipe-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.07);
  border: 1px solid var(--fc-border-strong);
  color: var(--fc-text-1);
  font-size: 10px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
`;

  // src/index.ts
  var SETTINGS_LS_KEY2 = "fc27_enhancer_settings_v1";
  var STYLE_ID = "fc27e-styles";
  function loadSettings() {
    const merged = {
      ...DEFAULT_SETTINGS,
      protection: { ...DEFAULT_SETTINGS.protection }
    };
    const raw = safeLocalStorageGet(SETTINGS_LS_KEY2);
    if (!raw) return merged;
    try {
      const parsed = JSON.parse(raw);
      if (parsed.protection && typeof parsed.protection === "object") {
        merged.protection = { ...merged.protection, ...parsed.protection };
      }
      if (typeof parsed.showCardBadges === "boolean") merged.showCardBadges = parsed.showCardBadges;
      if (typeof parsed.showCardPositions === "boolean") {
        merged.showCardPositions = parsed.showCardPositions;
      }
      if (typeof parsed.enableNativeNav === "boolean") {
        merged.enableNativeNav = parsed.enableNativeNav;
      }
      if (typeof parsed.hideFabWhenNativeNav === "boolean") {
        merged.hideFabWhenNativeNav = parsed.hideFabWhenNativeNav;
      }
      if (typeof parsed.enableHeaderSbcActions === "boolean") {
        merged.enableHeaderSbcActions = parsed.enableHeaderSbcActions;
      }
      if (typeof parsed.enableSbcHubToolbar === "boolean") {
        merged.enableSbcHubToolbar = parsed.enableSbcHubToolbar;
      }
      if (typeof parsed.enablePlayerDetailBar === "boolean") {
        merged.enablePlayerDetailBar = parsed.enablePlayerDetailBar;
      }
      if (typeof parsed.enableKeyboardShortcuts === "boolean") {
        merged.enableKeyboardShortcuts = parsed.enableKeyboardShortcuts;
      }
      if (typeof parsed.autoFetchPrices === "boolean") {
        merged.autoFetchPrices = parsed.autoFetchPrices;
      }
      if (typeof parsed.autoFetchMetaRatings === "boolean") {
        merged.autoFetchMetaRatings = parsed.autoFetchMetaRatings;
      }
      if (typeof parsed.autoFetchSbcCommunity === "boolean") {
        merged.autoFetchSbcCommunity = parsed.autoFetchSbcCommunity;
      }
      if (parsed.pricePlatform === "pc" || parsed.pricePlatform === "console") {
        merged.pricePlatform = parsed.pricePlatform;
      }
      if (typeof parsed.autoRefreshPool === "boolean") {
        merged.autoRefreshPool = parsed.autoRefreshPool;
      }
      if (parsed.defaultSbcPlan === "min_streamlined_cost" || parsed.defaultSbcPlan === "balanced" || parsed.defaultSbcPlan === "transfer_first" || parsed.defaultSbcPlan === "storage_only" || parsed.defaultSbcPlan === "no_storage" || parsed.defaultSbcPlan === "untradeable_only" || parsed.defaultSbcPlan === "tradeable_only") {
        merged.defaultSbcPlan = parsed.defaultSbcPlan;
      }
      if (typeof parsed.preferStorageAndDuplicates === "boolean") {
        merged.preferStorageAndDuplicates = parsed.preferStorageAndDuplicates;
      }
      if (typeof parsed.preferTransferList === "boolean") {
        merged.preferTransferList = parsed.preferTransferList;
      }
      if (typeof parsed.autoReturnTransferDuplicatesAfterSubmit === "boolean") {
        merged.autoReturnTransferDuplicatesAfterSubmit = parsed.autoReturnTransferDuplicatesAfterSubmit;
      }
      if (typeof parsed.skipPackAnimation === "boolean") {
        merged.skipPackAnimation = parsed.skipPackAnimation;
      }
      if (typeof parsed.skipPackAnimationKeepMinOvr === "number" && Number.isFinite(parsed.skipPackAnimationKeepMinOvr)) {
        merged.skipPackAnimationKeepMinOvr = Math.max(0, Math.min(99, Math.round(parsed.skipPackAnimationKeepMinOvr)));
      }
      if (typeof parsed.rateLimitMinDelayMs === "number") {
        merged.rateLimitMinDelayMs = parsed.rateLimitMinDelayMs;
      }
      if (typeof parsed.rateLimitMaxDelayMs === "number") {
        merged.rateLimitMaxDelayMs = parsed.rateLimitMaxDelayMs;
      }
      if (typeof parsed.rateLimitMaxPerMinute === "number") {
        merged.rateLimitMaxPerMinute = parsed.rateLimitMaxPerMinute;
      }
    } catch {
    }
    return merged;
  }
  function bootstrapEnhancer(options = {}) {
    const pw = getPageWindow();
    if (pw.__FC27_ENHANCER__?.unmount) {
      try {
        pw.__FC27_ENHANCER__.unmount();
      } catch {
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
      maxPerMinute: settings.rateLimitMaxPerMinute
    });
    const explicitMock = Boolean(options.forceMock || pw.__FC27_FORCE_MOCK__);
    const eaReadyAtBoot = isEAWebAppReady(pw);
    const useMock = Boolean(explicitMock || !options.customBridge && !eaReadyAtBoot);
    const bridge = options.customBridge ?? (useMock ? new MockEABridge() : new RealEABridge());
    const initialConnectionStatus = bridge.isMock ? "sandbox" : options.customBridge || eaReadyAtBoot ? "live" : "disconnected";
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
            setId: "mock-84x5",
            name: "84+ x5 Upgrade",
            slug: "84-x5-upgrade",
            rewardDefIds: [],
            upVotes: 412,
            downVotes: 56,
            totalVotes: 468,
            upvotePct: 88,
            psPrice: 28500,
            pcPrice: 29800,
            easySbcUrl: "https://www.easysbc.io/sbc",
            source: "easysbc",
            updatedAt: now
          },
          {
            setId: "mock-club-puzzle",
            name: "\u57FA\u790E\u9032\u968E\u6311\u6230",
            slug: "club-puzzle",
            rewardDefIds: [],
            upVotes: 128,
            downVotes: 72,
            totalVotes: 200,
            upvotePct: 64,
            psPrice: 14500,
            pcPrice: 15200,
            easySbcUrl: "https://www.easysbc.io/sbc",
            source: "easysbc",
            updatedAt: now
          },
          {
            setId: "mock-potm-saka",
            name: "Premier League POTM Saka",
            slug: "potm-saka",
            rewardDefIds: [99001],
            upVotes: 684,
            downVotes: 68,
            totalVotes: 752,
            upvotePct: 91,
            psPrice: 185e3,
            pcPrice: 192e3,
            rewardMetaScore: 91.2,
            easySbcUrl: "https://www.easysbc.io/sbc",
            source: "easysbc",
            updatedAt: now
          }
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
        }
      }
    });
    ui.mount();
    let hookRetryTimer = null;
    let eaWaitTimer = null;
    let liveHealthTimer = null;
    let domScanTimer = null;
    let domObserver = null;
    if (bridge.isMock && !explicitMock && !options.customBridge) {
      eaWaitTimer = setInterval(() => {
        if (isEAWebAppReady(pw)) {
          if (eaWaitTimer) {
            clearInterval(eaWaitTimer);
            eaWaitTimer = null;
          }
          const wasOpen = ui.isDrawerOpen();
          const upgraded = bootstrapEnhancer(options);
          if (wasOpen) upgraded.ui.openDrawer();
          upgraded.ui.showToast("\u{1F7E2} \u5DF2\u9023\u7DDA\u81F3 FC 27 Web App\uFF08\u5DF2\u81EA\u52D5\u5207\u63DB\u70BA LIVE \u6A21\u5F0F\uFF09", "success");
        }
      }, 1500);
    }
    if (!bridge.isMock) {
      const handlersRef = {
        current: {
          onRenderCard: (rootEl, item) => ui.decorateCard(rootEl, item),
          onSBCPanelReady: (containerEl) => ui.injectInlineSBCBar(containerEl),
          onSBCSquadUpdated: (ratings) => ui.updateLiveSquadRatings(ratings),
          onSBCHubReady: (containerEl) => ui.injectSBCHubToolbar(containerEl),
          onPlayerDetailReady: (containerEl, item) => ui.decoratePlayerDetail(containerEl, item),
          onPackResultsReady: (containerEl, stats) => ui.injectInlinePackBar(containerEl, stats),
          onRenderSBCTile: (rootEl, setSummary) => ui.decorateSBCTile(rootEl, setSummary),
          onPoolMutated: (ev) => ui.handlePoolMutated(ev),
          getPackAnimationConfig: () => ({
            skipPackAnimation: settings.skipPackAnimation,
            skipPackAnimationKeepMinOvr: settings.skipPackAnimationKeepMinOvr
          })
        }
      };
      installEAPrototypeHooks(handlersRef);
      let allHooksInstalled = false;
      const checkAllHooksReady = () => Boolean(
        pw.services?.SBC && pw.services?.Item && pw.UTSBCSetTileView?.prototype && pw.UTUnassignedItemsView?.prototype && pw.UTStoreRevealModalListView?.prototype && pw.UTPackAnimationView?.prototype && pw.UTPackAnimationViewController?.prototype && (pw.services?.Store || pw.UTStorePackEntity?.prototype)
      );
      allHooksInstalled = checkAllHooksReady();
      if (!options.customBridge) {
        liveHealthTimer = setInterval(() => {
          if (typeof document !== "undefined" && document.hidden) return;
          ui.setConnectionStatus(isEAWebAppReady(pw) ? "live" : "disconnected");
          ui.syncNativeNav();
          void ui.syncNativeHeaderSbcActions({ lightweight: true });
        }, 1e4);
      }
      let attempts = 0;
      hookRetryTimer = setInterval(() => {
        attempts += 1;
        installEAPrototypeHooks(handlersRef);
        ui.syncNativeNav();
        void ui.syncNativeHeaderSbcActions({ lightweight: true });
        if (!options.customBridge) {
          ui.setConnectionStatus(isEAWebAppReady(pw) ? "live" : "disconnected");
        }
        allHooksInstalled = checkAllHooksReady();
        if (allHooksInstalled || attempts >= 10) {
          if (hookRetryTimer) clearInterval(hookRetryTimer);
          hookRetryTimer = null;
        }
      }, 2500);
      if (typeof MutationObserver !== "undefined" && document.body) {
        let pendingPackScan = false;
        const STRUCTURAL_CLS_RE = /(?:ut-navigation-container|ut-navigation-bar|ut-tab-bar|ut-store-reveal|ut-unassigned|ut-sbc-|ut-one-click-sbc|ut-streamlined-sbc|pack-reveal|ea-dialog-view|view-modal-container)/i;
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
              if (runPackScan || pw.__FC27E_LAST_REVEAL_VIEW__ || document.querySelector(
                ".ut-store-reveal-modal-list-view, .ut-unassigned-items-view, .ut-unassigned-view"
              )) {
                scanVisiblePackOverlay(handlersRef.current);
              }
            } catch {
            }
          }, 500);
        };
        domObserver = new MutationObserver((mutations) => {
          if (domScanTimer && pendingPackScan) return;
          for (const m of mutations) {
            if (m.addedNodes.length === 0) continue;
            const targetEl = m.target;
            const targetCls = typeof targetEl?.className === "string" ? targetEl.className : "";
            if (targetCls && (targetCls.includes("fc27e-") || targetCls.includes("ut-item-view") || targetCls.includes("listFUTItem"))) {
              continue;
            }
            for (let i = 0; i < m.addedNodes.length; i++) {
              const node = m.addedNodes[i];
              if (node.nodeType !== 1) continue;
              const el = node;
              const cls = typeof el.className === "string" ? el.className : "";
              if (el.id === "fc27e-drawer" || el.id === "fc27e-fab" || CARD_LEAF_CLS_RE.test(cls)) {
                continue;
              }
              if (STRUCTURAL_CLS_RE.test(cls)) {
                scheduleScan(PACK_CLS_RE.test(cls));
                if (pendingPackScan) return;
                continue;
              }
              if (el.childElementCount === 0) continue;
              const matched = el.querySelector?.(
                ".ut-tab-bar, .ut-navigation-bar-view, .ut-store-reveal-modal-list-view, .ut-unassigned-view, .ut-unassigned-items-view"
              );
              if (matched) {
                const mCls = typeof matched.className === "string" ? matched.className : "";
                scheduleScan(PACK_CLS_RE.test(mCls));
                if (pendingPackScan) return;
              }
            }
          }
        });
        domObserver.observe(document.body, { childList: true, subtree: true });
      }
    }
    const instance = {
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
      reload: () => bootstrapEnhancer(options)
    };
    pw.__FC27_ENHANCER__ = instance;
    return instance;
  }
  if (typeof window !== "undefined" && typeof document !== "undefined") {
    const start = () => {
      const pw = getPageWindow();
      if (!pw.__FC27_DISABLE_AUTO_MOUNT__) {
        bootstrapEnhancer();
      }
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", start, { once: true });
    } else {
      start();
    }
  }
})();
