import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const minBundlePath = path.resolve(__dirname, '../dist/fc27-companion-enhancer.min.js');

test('Built min bundle mounts idempotently in jsdom and runs SBC solve, Streamlined solve, Lock toggle, and duplicate move', async () => {
  const bundleCode = await readFile(minBundlePath, 'utf8');
  const dom = new JSDOM(`<!DOCTYPE html><html><head></head><body><div id="card-host"></div></body></html>`, {
    runScripts: 'dangerously',
    url: 'https://www.ea.com/ea-sports-fc/ultimate-team/web-app/',
  });

  const win = dom.window as unknown as Window & typeof globalThis & Record<string, any>;
  win.__FC27_FORCE_MOCK__ = true;
  if (win.document.readyState === 'loading') {
    await new Promise<void>((r) => win.document.addEventListener('DOMContentLoaded', () => r(), { once: true }));
  }

  // Execute twice to verify Bookmarklet idempotency (must not duplicate FAB or Drawer)
  win.eval(bundleCode);
  win.eval(bundleCode);

  assert.equal(win.document.querySelectorAll('#fc27e-fab').length, 1);
  assert.equal(win.document.querySelectorAll('#fc27e-drawer').length, 1);

  const api = win.__FC27_ENHANCER__;
  assert.ok(api);
  assert.equal(api.bridge.isMock, true);
  const fabEl = win.document.getElementById('fc27e-fab') as HTMLButtonElement;
  assert.equal(fabEl.dataset.connectionStatus, 'sandbox', 'Sandbox mode FAB must report sandbox status');
  assert.equal(fabEl.classList.contains('is-sandbox'), true, 'Sandbox mode FAB must use orange .is-sandbox style');
  assert.equal(fabEl.classList.contains('is-live'), false, 'Sandbox mode FAB must NEVER show green .is-live');
  const styleText = win.document.getElementById('fc27e-styles')?.textContent ?? '';
  assert.ok(styleText.includes('#fc27e-fab.is-live .fc27e-fab-dot') && styleText.includes('#10b981'));
  assert.ok(styleText.includes('#fc27e-fab.is-sandbox .fc27e-fab-dot') && styleText.includes('#f59e0b'));

  // Card decoration + explicit UT/TRD badge check + lock toggle
  const cardHost = win.document.getElementById('card-host')!;
  const inv = await api.bridge.getAllInventory();
  const storageCard = inv.find((p: any) => p.isStorage)!;
  api.ui.decorateCard(cardHost, storageCard);
  api.ui.decorateCard(cardHost, storageCard); // idempotent re-render
  assert.equal(cardHost.querySelectorAll('.fc27e-card-overlay').length, 1);
  // Even for STO cards, explicit UT badge must be rendered
  const utBadge = cardHost.querySelector('.fc27e-ut-badge') as HTMLElement;
  assert.ok(utBadge && utBadge.classList.contains('is-ut') && utBadge.textContent?.includes('UT'));
  assert.equal(cardHost.dataset.tradeable, 'false');

  const tradeableCard = inv.find((p: any) => p.isTradeable)!;
  const trdHost = win.document.createElement('div');
  win.document.body.appendChild(trdHost);
  api.ui.decorateCard(trdHost, tradeableCard);
  const trdBadge = trdHost.querySelector('.fc27e-ut-badge') as HTMLElement;
  assert.ok(trdBadge && trdBadge.classList.contains('is-trd') && trdBadge.textContent?.includes('TRD'));
  assert.equal(trdHost.dataset.tradeable, 'true');

  // Verify non-Common card overlay badges: Common hidden, Rare/Icon/Special visible
  const commonCard = inv.find(
    (p: any) =>
      p.rarityId === 0 &&
      !p.isSpecial &&
      !p.isIcon &&
      !p.isHero &&
      p.holographic === 'none' &&
      !['EVO', 'SBC', 'OBJ', 'SP'].includes(p.sourceTag)
  )!;
  const rareCard = inv.find((p: any) => p.rarityId === 1 && !p.isSpecial && !p.isIcon && !p.isHero)!;
  const specialCard = inv.find((p: any) => p.isSpecial || p.isIcon || p.isHero)!;
  assert.ok(commonCard && rareCard && specialCard, 'Mock inventory should include Common, Rare, and Special cards');

  const commonHost = win.document.createElement('div');
  win.document.body.appendChild(commonHost);
  api.ui.decorateCard(commonHost, commonCard);
  assert.equal(commonHost.dataset.nonCommon, 'false');
  assert.equal((commonHost.querySelector('.fc27e-rarity-badge') as HTMLElement).style.display, 'none');

  const rareHost = win.document.createElement('div');
  win.document.body.appendChild(rareHost);
  api.ui.decorateCard(rareHost, rareCard);
  assert.equal(rareHost.dataset.nonCommon, 'true');
  const rareEl = rareHost.querySelector('.fc27e-rarity-badge') as HTMLElement;
  assert.equal(rareEl.style.display, '');
  assert.equal(rareEl.textContent, '★RARE');

  const specHost = win.document.createElement('div');
  win.document.body.appendChild(specHost);
  api.ui.decorateCard(specHost, specialCard);
  assert.equal(specHost.dataset.nonCommon, 'true');
  const specEl = specHost.querySelector('.fc27e-rarity-badge') as HTMLElement;
  assert.equal(specEl.style.display, '');
  assert.ok(specEl.textContent && specEl.textContent.length > 0);

  const sampleCard = inv.find((p: any) => p.id === 1105)!;
  api.ui.decorateCard(cardHost, sampleCard);
  const lockBtn = cardHost.querySelector('.fc27e-lock-btn') as HTMLButtonElement;
  lockBtn.click();
  assert.equal(api.lockManager.isLocked(sampleCard), true);

  // Traditional SBC multi-plan one-click solve
  const tradRes = await api.ui.handleSolveCurrent('complete');
  assert.ok(tradRes && tradRes.success === true);
  assert.ok(!tradRes.squad.some((p: any) => p?.id === sampleCard.id));

  // Verify Drawer shows 7 plan cards with min_streamlined_cost auto-selected & featured by default
  api.ui.openDrawer('sbc');
  await new Promise((r) => setTimeout(r, 20));
  const planCards = win.document.querySelectorAll('.fc27e-plan-card');
  assert.equal(planCards.length, 7);
  assert.equal(api.settings.defaultSbcPlan, 'min_streamlined_cost');
  assert.ok(
    win.document.querySelector('[data-plan-id="min_streamlined_cost"]')?.classList.contains('is-featured'),
    'min_streamlined_cost must be featured by default'
  );
  assert.ok(
    win.document.querySelector('[data-plan-id="min_streamlined_cost"]')?.classList.contains('is-selected'),
    'min_streamlined_cost must be auto-selected on 1-click solve by default'
  );
  const tlPlanBtn = win.document.querySelector('[data-plan-id="transfer_first"]') as HTMLButtonElement;
  assert.ok(tlPlanBtn, 'Expected transfer_first plan card');
  assert.equal(
    win.document.querySelector('#fc27e-drawer .fc27e-ut-badge.is-tl'),
    null,
    'SBC solve must NEVER directly place a Transfer List (.is-tl) card'
  );
  tlPlanBtn.click();
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(
    win.document.querySelector('#fc27e-drawer .fc27e-ut-badge.is-tl-dup'),
    'transfer_first plan should highlight Club card with Transfer List duplicate (.is-tl-dup) in Drawer'
  );
  const noStorageBtn = win.document.querySelector('[data-plan-id="no_storage"]') as HTMLButtonElement;
  assert.ok(noStorageBtn);
  noStorageBtn.click();
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(win.document.querySelector('[data-plan-id="no_storage"]')?.classList.contains('is-selected'));

  // Verify Drawer renders inline non-Common rarity badges on solved squad rows
  assert.ok(
    win.document.querySelectorAll('#fc27e-drawer .fc27e-rarity-badge.is-inline').length > 0,
    'Drawer SBC squad rows should display inline non-Common rarity badges'
  );

  // Verify 1-click single-player swap ([data-swap-slot="1"]) swaps ONLY slot 1 and preserves compliance
  const beforeSwapChallenge = await api.bridge.getCurrentChallenge();
  const beforeSquadIds = beforeSwapChallenge.existingPlayers.map((p: any) => p?.id ?? null);
  const swapSlotBtn = win.document.querySelector('[data-swap-slot="1"]') as HTMLButtonElement;
  assert.ok(swapSlotBtn, 'Expected 1-click swap button on slot 1');
  swapSlotBtn.click();
  await new Promise((r) => setTimeout(r, 40));
  const afterSwapChallenge = await api.bridge.getCurrentChallenge();
  const afterSquadIds = afterSwapChallenge.existingPlayers.map((p: any) => p?.id ?? null);
  assert.notEqual(afterSquadIds[1], beforeSquadIds[1], 'Slot 1 should swap to a different player');
  for (let i = 0; i < 11; i++) {
    if (i === 1) continue;
    assert.equal(afterSquadIds[i], beforeSquadIds[i], `Slot ${i} must stay untouched on single-slot swap`);
  }
  // Because active plan is no_storage, swapped player must also NOT be from storage
  assert.equal(afterSwapChallenge.existingPlayers[1].isStorage, false);

  // Verify candidate picker dropdown ([data-pick-slot="4"]) opens and selects an exact player
  const pickSlotBtn = win.document.querySelector('[data-pick-slot="4"]') as HTMLButtonElement;
  assert.ok(pickSlotBtn, 'Expected candidate picker button on slot 4');
  pickSlotBtn.click();
  await new Promise((r) => setTimeout(r, 30));
  const pickerOption = win.document.querySelector('[data-pick-trad-slot="4"]') as HTMLButtonElement;
  assert.ok(pickerOption, 'Expected inline swap candidate options for slot 4');
  const expectedPickedId = Number(pickerOption.dataset.pickTradId);
  pickerOption.click();
  await new Promise((r) => setTimeout(r, 40));
  const afterPickChallenge = await api.bridge.getCurrentChallenge();
  assert.equal(afterPickChallenge.existingPlayers[4]?.id, expectedPickedId);
  assert.equal(win.document.querySelector('.fc27e-swap-picker'), null, 'Picker should close after selection');

  // Verify load-bearing slot fallback: clicking swap on slot 0 auto-opens picker with exclude-and-rebalance button
  const slot0BeforeExclude = afterPickChallenge.existingPlayers[0]?.id;
  const swapSlot0Btn = win.document.querySelector('[data-swap-slot="0"]') as HTMLButtonElement;
  assert.ok(swapSlot0Btn);
  swapSlot0Btn.click();
  await new Promise((r) => setTimeout(r, 30));
  const excludeBtn = win.document.querySelector('[data-exclude-slot="0"]') as HTMLButtonElement;
  if (excludeBtn) {
    excludeBtn.click();
    await new Promise((r) => setTimeout(r, 250));
    const afterExcludeChallenge = await api.bridge.getCurrentChallenge();
    assert.ok(
      !afterExcludeChallenge.existingPlayers.some((p: any) => p?.id === slot0BeforeExclude),
      'Excluded player should no longer appear in the rebalanced squad'
    );
  }

  // Switch to FC 27 Streamlined SBC, solve multi-plan, verify auto-selection on solve/plan-switch/swap/clear, then submit
  await api.bridge.selectChallenge('streamlined-potm');
  const streamRes = await api.ui.handleSolveCurrent('complete');
  assert.ok(streamRes && streamRes.success === true);
  assert.ok(streamRes.selectedItems.length > 0);
  assert.deepEqual(
    Array.from(api.bridge.selectedStreamlinedItemIds),
    Array.from(streamRes.selectedItems, (p: any) => p.id),
    'v2.1.2: Streamlined auto-solve must immediately select solved players via bridge.selectStreamlinedItems without clicking Submit'
  );
  await new Promise((r) => setTimeout(r, 20));

  // Switching Streamlined plan must immediately sync native selection to the new plan
  await api.ui.handleSelectPlan('no_storage');
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(
    api.bridge.selectedStreamlinedItemIds.length > 0,
    'Switching Streamlined plan must auto-select the newly chosen plan items'
  );
  await api.ui.handleSelectPlan('balanced');
  await new Promise((r) => setTimeout(r, 20));
  const selectedIdsBeforeSwap = Array.from(api.bridge.selectedStreamlinedItemIds);

  const streamSlot0LabelBefore = win.document
    .querySelector('[data-stream-slot="0"] > span')
    ?.textContent?.trim();
  const swapStreamBtn = win.document.querySelector('[data-swap-stream="0"]') as HTMLButtonElement;
  assert.ok(swapStreamBtn, 'Expected 1-click swap button on streamlined item 0');
  swapStreamBtn.click();
  await new Promise((r) => setTimeout(r, 40));
  const streamSlot0LabelAfter = win.document
    .querySelector('[data-stream-slot="0"] > span')
    ?.textContent?.trim();
  assert.ok(streamSlot0LabelBefore && streamSlot0LabelAfter);
  assert.notEqual(streamSlot0LabelAfter, streamSlot0LabelBefore, 'Streamlined item 0 should swap to a new card');
  assert.notEqual(
    api.bridge.selectedStreamlinedItemIds[0],
    selectedIdsBeforeSwap[0],
    '1-click swap on Streamlined SBC must immediately update native selection'
  );

  // Clearing Streamlined SBC must unselect everything on EA screen, then re-solve and submit
  await api.ui.handleClearCurrent();
  assert.deepEqual(
    Array.from(api.bridge.selectedStreamlinedItemIds),
    [],
    'Clearing Streamlined SBC must clear native selection'
  );
  const reSolvedStream = await api.ui.handleSolveCurrent('complete');
  assert.ok(reSolvedStream && reSolvedStream.success === true);
  assert.equal(api.bridge.selectedStreamlinedItemIds.length, reSolvedStream.selectedItems.length);

  await api.ui.handleSubmitStreamlined();
  const updatedChallenge = await api.bridge.getCurrentChallenge();
  assert.ok(updatedChallenge.currentScore >= updatedChallenge.targetScore);
  // Let any post-submit Transfer List duplicate auto-return (25ms in mock mode) settle before measuring pack syncMainViewCount
  await new Promise((r) => setTimeout(r, 60));

  // Main-screen Pack Results / Unassigned sticky overlay bar + click-through organize
  api.settings.rateLimitMinDelayMs = 0;
  api.settings.rateLimitMaxDelayMs = 0;
  api.actionQueue.updateOptions({ minDelayMs: 0, maxDelayMs: 0 });
  const beforeUnassignedList = await api.bridge.getUnassignedPlayers();
  const beforeUnassigned = beforeUnassignedList.length;
  const beforeDupCount = beforeUnassignedList.filter((p: any) => p.isDuplicate).length;
  assert.ok(beforeUnassigned > 0);

  const packResultsHost = win.document.createElement('div');
  packResultsHost.className = 'ut-unassigned-view';
  win.document.body.appendChild(packResultsHost);
  api.ui.injectInlinePackBar(packResultsHost, {
    totalCount: beforeUnassigned,
    duplicateCount: beforeDupCount,
    hasItems: true,
  });
  api.ui.injectInlinePackBar(packResultsHost, {
    totalCount: beforeUnassigned,
    duplicateCount: beforeDupCount,
    hasItems: true,
  });
  assert.equal(packResultsHost.querySelectorAll('.fc27e-inline-pack-bar').length, 1, 'Pack overlay bar must be strictly idempotent');
  const existingBar = packResultsHost.querySelector('.fc27e-inline-pack-bar') as HTMLElement;
  api.ui.injectInlinePackBar(existingBar, { totalCount: 1, hasItems: true });
  assert.equal(packResultsHost.querySelectorAll('.fc27e-inline-pack-bar').length, 1, 'Nested injectInlinePackBar must never create duplicate bars');
  assert.ok(packResultsHost.querySelector('[data-el="pack-bar-meta"]')?.textContent?.includes(`重複 ${beforeDupCount}`));
  assert.ok(packResultsHost.querySelector('[data-act="dup-storage"]')?.textContent?.includes(`(${beforeDupCount})`));

  // Spy on getUnassignedPlayers to confirm clicking organize ALWAYS passes forceRefresh=true (never stale empty cache)
  const unassignedForceFlags: Array<boolean | undefined> = [];
  const origGetUnassigned = api.bridge.getUnassignedPlayers.bind(api.bridge);
  api.bridge.getUnassignedPlayers = async (onProgress?: any, forceRefresh?: boolean) => {
    unassignedForceFlags.push(forceRefresh);
    return origGetUnassigned(onProgress, forceRefresh);
  };

  // Click main-screen "📦 重複卡入倉庫" directly (without opening Drawer)
  const beforeSyncCount = api.bridge.syncMainViewCount;
  (packResultsHost.querySelector('[data-act="dup-storage"]') as HTMLButtonElement).click();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(unassignedForceFlags[0], true, 'Pack overlay organize must force fresh unassigned fetch');
  api.bridge.getUnassignedPlayers = origGetUnassigned;
  const afterDupMove = (await api.bridge.getUnassignedPlayers()).length;
  assert.ok(afterDupMove < beforeUnassigned);
  assert.equal(api.bridge.syncMainViewCount, beforeSyncCount + 1);
  assert.deepEqual(
    Array.from(api.bridge.syncMainViewHistory.at(-1)?.movedDestinations ?? []),
    ['storage']
  );
  assert.ok(
    packResultsHost.querySelector('[data-el="pack-bar-meta"]')?.textContent?.includes(`剩餘未分配：${afterDupMove}`),
    'Main-screen pack overlay bar must update remaining count live'
  );

  // Simulate EA scroll container swallowing bubble clicks -> document capture-phase pointerup MUST still trigger smart-org!
  let hostSawClick = false;
  packResultsHost.addEventListener('click', (e) => {
    hostSawClick = true;
    e.stopImmediatePropagation();
  });
  const smartBtn = packResultsHost.querySelector('[data-act="smart-org"]') as HTMLButtonElement;
  smartBtn.dispatchEvent(new win.Event('pointerup', { bubbles: true, cancelable: true }));
  smartBtn.dispatchEvent(new win.Event('click', { bubbles: true, cancelable: true })); // must dedup cleanly
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(hostSawClick, false, 'Pack overlay tap must stop propagation before EA host');
  assert.equal((await api.bridge.getUnassignedPlayers()).length, 0);
  assert.equal(
    packResultsHost.querySelector('.fc27e-inline-pack-bar'),
    null,
    'Main-screen pack overlay bar must auto-remove once 0 unassigned items remain'
  );
  assert.ok(
    api.bridge.syncMainViewHistory.some(
      (h: any) => Array.isArray(h.movedDestinations) && h.movedDestinations.includes('club')
    ),
    'Moving cards to Club must trigger live syncMainView for club destination'
  );

  // Verify handleOrganizeUnassigned catches bridge exceptions and shows visible error toast (never silent!)
  const origGetUnassignedForErr = api.bridge.getUnassignedPlayers.bind(api.bridge);
  api.bridge.getUnassignedPlayers = async () => {
    throw new Error('simulated EA 503');
  };
  await api.ui.handleOrganizeUnassigned('smart_organize');
  const errToast = win.document.querySelector('.fc27e-toast.is-error') as HTMLElement | null;
  assert.ok(errToast?.textContent?.includes('simulated EA 503'), 'Errors in pack organize must display visible error toast');
  api.bridge.getUnassignedPlayers = origGetUnassignedForErr;

  // Verify live status banner + Fodder tab render
  const liveBanner = win.document.getElementById('fc27e-live-status');
  assert.ok(liveBanner);
  assert.ok(liveBanner.classList.contains('is-visible'));
  assert.ok(liveBanner.textContent && liveBanner.textContent.length > 0);

  // Verify locking/unlocking from Drawer immediately updates visible card overlays on main page
  assert.equal(cardHost.classList.contains('fc27e-card-locked'), true);
  api.lockManager.toggleLock(sampleCard);
  assert.equal(cardHost.classList.contains('fc27e-card-locked'), false);
  assert.equal(cardHost.querySelector('.fc27e-lock-btn')?.textContent, '🔓');

  api.ui.openDrawer('fodder');
  await new Promise((r) => setTimeout(r, 30));
  const drawerEl = win.document.getElementById('fc27e-drawer')!;
  assert.ok(drawerEl.innerHTML.includes('評分段明細'));
  const stdBtn = drawerEl.querySelector('[data-fodder-mode="standard_gsb"]') as HTMLButtonElement;
  const commonBtn = drawerEl.querySelector('[data-fodder-mode="common_only"]') as HTMLButtonElement;
  assert.ok(stdBtn && stdBtn.classList.contains('is-active'));
  assert.ok(commonBtn && !commonBtn.classList.contains('is-active'));
  const stdUnlocked = Number(drawerEl.querySelector('.fc27e-stat-val')?.textContent ?? 0);
  assert.ok(drawerEl.textContent?.includes('特殊卡'));

  commonBtn.click();
  const commonBtnAfter = drawerEl.querySelector('[data-fodder-mode="common_only"]') as HTMLButtonElement;
  assert.ok(commonBtnAfter && commonBtnAfter.classList.contains('is-active'));
  const commonUnlocked = Number(drawerEl.querySelector('.fc27e-stat-val')?.textContent ?? 0);
  assert.ok(commonUnlocked < stdUnlocked, 'Common-only mode must exclude Rare gold fodder cards');
  assert.ok(drawerEl.textContent?.includes('非Common'));

  // Switch back to standard_gsb
  (drawerEl.querySelector('[data-fodder-mode="standard_gsb"]') as HTMLButtonElement).click();
  assert.equal(Number(drawerEl.querySelector('.fc27e-stat-val')?.textContent ?? 0), stdUnlocked);

  // Verify SBC Hub Tile verdict badge decoration (idempotent + reacts to showCardBadges toggle)
  const sbcTileEl = win.document.createElement('div');
  sbcTileEl.className = 'ut-sbc-set-tile-view';
  win.document.body.appendChild(sbcTileEl);
  const dailyGoldTile = {
    id: 'set-daily-gold',
    name: 'Daily Gold Upgrade',
    description: '每日金卡升級',
    challengesCount: 1,
    challengesCompletedCount: 0,
    repeatable: true,
    timesCompleted: 0,
    awards: [{ kind: 'pack', label: 'Daily Gold Upgrade Pack', isTradeable: false, isGroupReward: true }],
  };
  api.ui.decorateSBCTile(sbcTileEl, dailyGoldTile);
  api.ui.decorateSBCTile(sbcTileEl, dailyGoldTile); // idempotent re-render
  assert.equal(sbcTileEl.querySelectorAll('.fc27e-sbc-tile-badge').length, 1);
  const tileBadge = sbcTileEl.querySelector('.fc27e-sbc-tile-badge') as HTMLElement;
  assert.equal(tileBadge.dataset.sbcVerdict, 'must_do');
  assert.ok(tileBadge.textContent?.includes('必做'));
  assert.ok(tileBadge.title.includes('Daily Gold Upgrade'));

  // Verify autoRefreshPool, showCardBadges, EasySBC Meta + FUT.GG R2 settings, version badge & GitHub auto-update metadata
  assert.equal(api.settings.autoRefreshPool, true);
  assert.equal(api.settings.autoFetchMetaRatings, true);
  assert.equal(api.settings.pricePlatform, 'console');
  assert.ok(api.metaRatingService, 'Enhancer instance must expose metaRatingService');

  // Verify live EasySBC Meta badge + rich hover tooltip + live FUT.GG R2 price update on visible cardHost
  const metaBadgeBefore = cardHost.querySelector('.fc27e-meta-badge') as HTMLElement;
  assert.equal(metaBadgeBefore.dataset.metaSource, 'local');
  assert.ok(metaBadgeBefore.textContent?.startsWith('~'), 'Local fallback meta badge must use ~ prefix');

  api.metaRatingService.setCachedRating({
    definitionId: sampleCard.definitionId,
    score: 87.4,
    subScore: 81.2,
    tier: 'A',
    displayTier: 'A+',
    bestRole: 'RW Inside Forward',
    bestChemStyle: 'Hunter',
    source: 'easysbc',
    updatedAt: Date.now(),
  });
  const metaBadgeVerified = cardHost.querySelector('.fc27e-meta-badge') as HTMLElement;
  assert.equal(metaBadgeVerified.dataset.metaSource, 'easysbc');
  assert.equal(metaBadgeVerified.textContent, 'A+ 87');
  assert.ok(metaBadgeVerified.classList.contains('is-verified'));
  assert.ok(metaBadgeVerified.title.includes('EasySBC 權威 Meta 評分'));
  assert.ok(metaBadgeVerified.title.includes('RW Inside Forward'));
  assert.ok(metaBadgeVerified.title.includes('Hunter'));
  assert.ok(metaBadgeVerified.title.includes('81.2'));

  api.priceService.loadR2Data(sampleCard.definitionId, [], [38500], [0], 'console');
  const priceValVerified = cardHost.querySelector('.fc27e-price-val') as HTMLElement;
  assert.equal(priceValVerified.textContent, '38.5K', 'Live FUT.GG R2 price must render without ~ estimate prefix');
  assert.ok(priceValVerified.title.includes('FUT.GG 實時市價'));

  api.ui.openDrawer('pack');
  await new Promise((r) => setTimeout(r, 30));
  const versionPill = win.document.querySelector('[data-el="plugin-version"]') as HTMLElement;
  assert.equal(versionPill?.textContent?.trim(), `v${api.version}`);
  const updateLink = win.document.querySelector('[data-el="btn-check-update"]') as HTMLAnchorElement;
  assert.ok(updateLink?.href.includes('raw.githubusercontent.com/xsonwong/fc27-companion-enhancer/main/dist/fc27-companion-enhancer.user.js'));
  assert.equal(updateLink?.target, '_blank');
  const metaCode = await readFile(path.resolve('dist/fc27-companion-enhancer.meta.js'), 'utf8');
  const userCode = await readFile(path.resolve('dist/fc27-companion-enhancer.user.js'), 'utf8');
  assert.ok(metaCode.includes(`@version      ${api.version}`));
  assert.ok(metaCode.includes('@connect      r2.fut.gg'));
  assert.ok(metaCode.includes('@connect      api-fc27.easysbc.io'));
  assert.ok(metaCode.includes('@connect      api.easysbc.io'));
  assert.ok(metaCode.includes('@updateURL    https://raw.githubusercontent.com/xsonwong/fc27-companion-enhancer/main/dist/fc27-companion-enhancer.meta.js'));
  assert.ok(metaCode.includes('@downloadURL  https://raw.githubusercontent.com/xsonwong/fc27-companion-enhancer/main/dist/fc27-companion-enhancer.user.js'));
  assert.ok(userCode.startsWith(metaCode));

  // Verify EasySBC + FUT.GG controls in Pack & Settings tab
  const autoMetaCheckbox = win.document.querySelector('[data-s="autoFetchMetaRatings"]') as HTMLInputElement;
  assert.ok(autoMetaCheckbox && autoMetaCheckbox.checked === true);
  const autoPriceCheckbox = win.document.querySelector('[data-s="autoFetchPrices"]') as HTMLInputElement;
  assert.ok(autoPriceCheckbox && autoPriceCheckbox.checked === true);
  const extStatsEl = win.document.querySelector('[data-el="ext-data-stats"]') as HTMLElement;
  assert.ok(extStatsEl?.textContent?.includes('已載入 1 張'));
  assert.ok(extStatsEl?.textContent?.includes('已快取 1 張'));

  // Switch platform Console -> PC and back to Console
  const pcPlatformBtn = win.document.querySelector('[data-price-platform="pc"]') as HTMLButtonElement;
  assert.ok(pcPlatformBtn);
  pcPlatformBtn.click();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(api.settings.pricePlatform, 'pc');
  assert.equal(api.priceService.getPlatform(), 'pc');

  // Clear EasySBC cache button reverts visible card overlay back to local fallback
  const clearMetaBtn = win.document.querySelector('[data-el="btn-clear-meta"]') as HTMLButtonElement;
  assert.ok(clearMetaBtn);
  clearMetaBtn.click();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(api.metaRatingService.getStats().cachedCount, 0);
  assert.equal((cardHost.querySelector('.fc27e-meta-badge') as HTMLElement).dataset.metaSource, 'local');

  const autoRefreshCheckbox = win.document.querySelector('[data-s="autoRefreshPool"]') as HTMLInputElement;
  assert.ok(autoRefreshCheckbox && autoRefreshCheckbox.checked === true);
  const preferTlCheckbox = win.document.querySelector('[data-s="preferTransferList"]') as HTMLInputElement;
  assert.ok(preferTlCheckbox && preferTlCheckbox.checked === true, 'preferTransferList must default to checked');
  const skipAnimCheckbox = win.document.querySelector('[data-s="skipPackAnimation"]') as HTMLInputElement;
  assert.ok(skipAnimCheckbox && skipAnimCheckbox.checked === true, 'skipPackAnimation must default to checked');
  const keepOvrInput = win.document.querySelector('[data-s="skipPackAnimationKeepMinOvr"]') as HTMLInputElement;
  assert.ok(keepOvrInput && keepOvrInput.value === '0');
  keepOvrInput.value = '88';
  keepOvrInput.dispatchEvent(new win.Event('change'));
  assert.equal(api.settings.skipPackAnimationKeepMinOvr, 88);
  keepOvrInput.value = '0';
  keepOvrInput.dispatchEvent(new win.Event('change'));
  assert.equal(api.settings.skipPackAnimationKeepMinOvr, 0);
  assert.ok(win.document.querySelector('[data-el="btn-tl-to-club"]'), 'Expected 1-click Transfer List to Club button');
  const showBadgesCheckbox = win.document.querySelector('[data-s="showCardBadges"]') as HTMLInputElement;
  assert.ok(showBadgesCheckbox && showBadgesCheckbox.checked === true);
  showBadgesCheckbox.checked = false;
  showBadgesCheckbox.dispatchEvent(new win.Event('change'));
  assert.equal(cardHost.querySelector('.fc27e-card-overlay'), null, 'Turning off badges hides visible overlays immediately');
  assert.equal(sbcTileEl.querySelector('.fc27e-sbc-tile-badge'), null, 'Turning off badges hides SBC Hub tile badges immediately');
  showBadgesCheckbox.checked = true;
  showBadgesCheckbox.dispatchEvent(new win.Event('change'));
  assert.ok(cardHost.querySelector('.fc27e-card-overlay'), 'Turning on badges restores visible overlays immediately');
  assert.ok(sbcTileEl.querySelector('.fc27e-sbc-tile-badge'), 'Turning on badges restores SBC Hub tile badges immediately');

  // Verify SBC Verdict Card renders pre-solve & updates live personal cash cost post-solve + external links
  await api.bridge.selectChallenge('trad-84-hybrid');
  api.ui.openDrawer('sbc');
  await new Promise((r) => setTimeout(r, 20));
  const verdictPre = win.document.querySelector('[data-el="sbc-verdict-card"]') as HTMLElement;
  assert.ok(verdictPre, 'Drawer SBC tab must display verdict card before solving');
  assert.ok(verdictPre.querySelector('[data-el="verdict-pill"]')?.textContent);
  assert.ok(verdictPre.querySelector('[data-el="verdict-cash"]')?.textContent?.includes('待求解'));
  const futggLink = verdictPre.querySelector('[data-ext-link="futgg"]') as HTMLAnchorElement;
  const futbinLink = verdictPre.querySelector('[data-ext-link="futbin"]') as HTMLAnchorElement;
  assert.ok(futggLink?.href.includes('fut.gg/sbc/'));
  assert.equal(futggLink?.target, '_blank');
  assert.ok(futbinLink?.href.includes('futbin.com/squad-building-challenges'));
  assert.equal(futbinLink?.target, '_blank');

  await api.ui.handleSolveCurrent('complete');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(win.document.querySelectorAll('.fc27e-plan-card').length, 7);
  // Switch to untradeable_only plan and confirm personal cash outlay becomes 0 金幣 (.is-free)
  await api.ui.handleSelectPlan('untradeable_only');
  await new Promise((r) => setTimeout(r, 20));
  const cashAfterUt = win.document.querySelector('[data-el="verdict-cash"]') as HTMLElement;
  assert.ok(cashAfterUt?.classList.contains('is-free'), '100% untradeable solution must highlight 0 金幣');
  assert.ok(cashAfterUt?.textContent?.includes('0 金幣'));

  api.ui.setAutoRefreshTimings({ sbcSubmitMs: 20, packOpenMs: 30, itemMoveMs: 30, minGapMs: 0 });
  let inventoryFetchCount = 0;
  let lastForceRefreshArg: boolean | undefined;
  const origGetAll = api.bridge.getAllInventory.bind(api.bridge);
  api.bridge.getAllInventory = async (onProgress?: any, forceRefresh?: boolean) => {
    inventoryFetchCount += 1;
    lastForceRefreshArg = forceRefresh;
    return origGetAll(onProgress, forceRefresh);
  };

  let invalidateScopesLog: Array<string[] | undefined> = [];
  const origInvalidate = api.bridge.invalidateCache.bind(api.bridge);
  api.bridge.invalidateCache = (scopes?: any) => {
    invalidateScopesLog.push(scopes ? [...scopes] : undefined);
    return origInvalidate(scopes);
  };

  const countBeforeSubmit = (await origGetAll()).length;
  api.ui.handlePoolMutated({
    reason: 'sbc_submit',
    removedIds: [1101, 1102],
    label: 'SBC 已提交（消耗 2 張卡），正在自動刷新卡池...',
  });
  // Old plans cleared immediately upon SBC submit & warm cache patched locally in 0ms (NO scope invalidation!)
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(win.document.querySelectorAll('.fc27e-plan-card').length, 0);
  assert.equal(inventoryFetchCount, 0, 'SBC submit with known removedIds must patch locally without re-scanning Club');
  assert.equal(invalidateScopesLog.length, 0, 'Known-ID SBC submit must keep Club, Storage & Unassigned warm');
  const syncAfterSbc = api.ui.getPoolSyncState();
  assert.equal(syncAfterSbc.poolStale, false);
  assert.equal(syncAfterSbc.lastPoolCount, countBeforeSubmit - 2);
  assert.ok(win.document.getElementById('fc27e-live-status')!.textContent!.includes('免重讀球會'));
  api.bridge.invalidateCache = origInvalidate;

  // Fallback: SBC submit with unknown IDs lazily marks poolStale=true with ZERO unsolicited background scan
  inventoryFetchCount = 0;
  api.ui.handlePoolMutated({
    reason: 'sbc_submit',
    label: 'SBC 已提交，正在自動刷新卡池...',
  });
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(inventoryFetchCount, 0, 'Unknown-ID SBC submit must defer refresh lazily instead of background scanning');
  assert.equal(api.ui.getPoolSyncState().poolStale, true);

  // Next explicit Solve refreshes once on demand (forceRefresh=false) and clears poolStale
  await api.ui.handleSolveCurrent('complete');
  assert.equal(inventoryFetchCount, 1);
  assert.equal(lastForceRefreshArg, false);
  assert.equal(api.ui.getPoolSyncState().poolStale, false);

  // Pack open & unknown item_move must trigger ZERO background scans and NEVER mark Club stale!
  inventoryFetchCount = 0;
  invalidateScopesLog = [];
  api.bridge.invalidateCache = (scopes?: any) => {
    invalidateScopesLog.push(scopes ? [...scopes] : undefined);
    return origInvalidate(scopes);
  };
  api.ui.handlePoolMutated({
    reason: 'pack_open',
    label: '開包完成，已標記未分配區更新',
  });
  api.ui.handlePoolMutated({
    reason: 'item_move',
    label: '卡片移動完成，正在同步本地快取...',
  });
  await new Promise((r) => setTimeout(r, 70));
  assert.equal(inventoryFetchCount, 0, 'pack_open & unknown item_move must never fire background pool scans');
  assert.equal(api.ui.getPoolSyncState().poolStale, false, 'pack_open & unknown item_move must keep Club warm');
  assert.ok(
    invalidateScopesLog.every((s) => Array.isArray(s) && !s.includes('club')),
    'Neither pack_open nor unknown item_move may ever invalidate club cache'
  );
  api.bridge.invalidateCache = origInvalidate;

  // Opening Pack/Settings tab + streaming Meta rating updates must trigger ZERO EA network calls!
  let packUnassignedCalls = 0;
  let packStorageCapCalls = 0;
  const origGetUnassignedPack = api.bridge.getUnassignedPlayers.bind(api.bridge);
  const origGetStorageCap = api.bridge.getStorageCapacity.bind(api.bridge);
  api.bridge.getUnassignedPlayers = async (onP?: any, force?: boolean) => {
    packUnassignedCalls += 1;
    return origGetUnassignedPack(onP, force);
  };
  api.bridge.getStorageCapacity = async () => {
    packStorageCapCalls += 1;
    return origGetStorageCap();
  };
  inventoryFetchCount = 0;
  api.ui.openDrawer('pack');
  await new Promise((r) => setTimeout(r, 30));
  api.metaRatingService.setCachedRating({
    definitionId: sampleCard.definitionId,
    score: 88.2,
    subScore: 82.0,
    tier: 'A',
    displayTier: 'A+',
    bestRole: 'RW Inside Forward',
    bestChemStyle: 'Hunter',
    source: 'easysbc',
    updatedAt: Date.now(),
  });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(packUnassignedCalls, 0, 'Opening Settings tab & receiving Meta updates must not force-fetch Unassigned');
  assert.equal(packStorageCapCalls, 0, 'Opening Settings tab must not trigger 10-page Storage scan');
  assert.equal(inventoryFetchCount, 0);
  api.bridge.getUnassignedPlayers = origGetUnassignedPack;
  api.bridge.getStorageCapacity = origGetStorageCap;

  // Switching to Locks / Fodder tabs & toggling protection checkboxes uses warm snapshot (0 getAllInventory calls!)
  inventoryFetchCount = 0;
  api.ui.openDrawer('fodder');
  await new Promise((r) => setTimeout(r, 25));
  api.ui.openDrawer('locks');
  await new Promise((r) => setTimeout(r, 25));
  const evoChk = win.document.querySelector('[data-p="protectEvo"]') as HTMLInputElement;
  assert.ok(evoChk);
  evoChk.checked = !evoChk.checked;
  evoChk.dispatchEvent(new win.Event('change'));
  const lockSearchEl = win.document.querySelector('[data-el="lock-search"]') as HTMLInputElement;
  assert.ok(lockSearchEl);
  lockSearchEl.value = 'Mbap';
  lockSearchEl.dispatchEvent(new win.Event('input'));
  lockSearchEl.value = '88';
  lockSearchEl.dispatchEvent(new win.Event('input'));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(inventoryFetchCount, 0, 'Fodder/Locks tabs, protection toggles, and search must use warm cache with 0 fetches');

  // v1.5.0: Verify playable positions chip stack on card overlay + toggle off/on
  const multiPosPlayer = (await api.bridge.getClubPlayers()).find(
    (p: any) => p.possiblePositions.length >= 2
  )!;
  assert.ok(multiPosPlayer, 'Expected a multi-position mock player');
  const posCardHost = win.document.createElement('div');
  win.document.body.appendChild(posCardHost);
  api.ui.decorateCard(posCardHost, multiPosPlayer);
  const posChips = Array.from(posCardHost.querySelectorAll('.fc27e-pos-chip')).map((el) =>
    el.textContent?.trim()
  );
  assert.equal(posChips[0], multiPosPlayer.preferredPosition);
  assert.ok(posChips.length >= 2, `Expected >=2 playable position chips, got ${posChips.join(',')}`);
  assert.equal(
    posCardHost.querySelector('.fc27e-pos-chip.is-primary')?.textContent?.trim(),
    multiPosPlayer.preferredPosition
  );

  // Toggle showCardPositions off via Settings tab -> hides .fc27e-pos-stack immediately
  api.ui.openDrawer('pack');
  await new Promise((r) => setTimeout(r, 25));
  const showPosChk = win.document.querySelector('[data-s="showCardPositions"]') as HTMLInputElement;
  assert.ok(showPosChk && showPosChk.checked === true);
  showPosChk.checked = false;
  showPosChk.dispatchEvent(new win.Event('change'));
  const posStackHidden = posCardHost.querySelector('.fc27e-pos-stack') as HTMLElement;
  assert.equal(posStackHidden.style.display, 'none', 'Turning off showCardPositions must hide position stack');
  showPosChk.checked = true;
  showPosChk.dispatchEvent(new win.Event('change'));
  assert.equal(posStackHidden.style.display, '', 'Turning on showCardPositions must restore position stack');

  // Verify Settings tab renders SBC community rating toggle, button & status
  const commToggle = win.document.querySelector('[data-s="autoFetchSbcCommunity"]') as HTMLInputElement;
  assert.ok(commToggle && commToggle.checked === true);
  assert.ok(win.document.querySelector('[data-el="btn-sync-sbc-comm"]'));
  assert.ok(
    win.document.querySelector('[data-el="ext-data-stats"]')?.textContent?.includes('EasySBC SBC 社群評分')
  );

  // v1.5.0: Verify live SBC community ratings on SBC Hub tile & Drawer SBC Verdict Card
  api.sbcCommunityService.setRatings(
    [
      {
        setId: 'set-daily-gold',
        name: 'Daily Gold Upgrade',
        slug: 'daily-gold-upgrade',
        rewardDefIds: [],
        upVotes: 279,
        downVotes: 21,
        totalVotes: 300,
        upvotePct: 93,
        psPrice: 2400,
        pcPrice: 2600,
        easySbcUrl: 'https://www.easysbc.io/sbc/daily-gold-upgrade/set-daily-gold',
        source: 'easysbc',
        updatedAt: Date.now(),
      },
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
        easySbcUrl: 'https://www.easysbc.io/sbc/84-x5-upgrade/mock-84x5',
        source: 'easysbc',
        updatedAt: Date.now(),
      },
    ],
    Date.now(),
    false
  );
  await new Promise((r) => setTimeout(r, 25));

  const tileCommPill = sbcTileEl.querySelector('.fc27e-sbc-comm-pill') as HTMLElement | null;
  assert.ok(tileCommPill, 'SBC Hub tile must render community rating pill once ratings load');
  assert.equal(tileCommPill.textContent?.trim(), '👍93%');
  assert.equal(tileCommPill.classList.contains('is-high'), true);

  await api.bridge.selectChallenge?.('trad-84-hybrid');
  api.ui.openDrawer('sbc');
  await new Promise((r) => setTimeout(r, 30));
  const verdictCommBox = win.document.querySelector('[data-el="sbc-community-box"]') as HTMLElement | null;
  assert.ok(verdictCommBox, 'Drawer SBC Verdict Card must render community rating bar');
  assert.equal(verdictCommBox.dataset.commPct, '88');
  assert.ok(verdictCommBox.textContent?.includes('412👍 / 56👎'));
  const easySbcLink = win.document.querySelector('[data-ext-link="easysbc"]') as HTMLAnchorElement | null;
  assert.ok(easySbcLink && easySbcLink.href.includes('easysbc.io/sbc/84-x5-upgrade'));

  api.unmount();
  assert.equal(sbcTileEl.querySelector('.fc27e-sbc-tile-badge'), null, 'unmount must remove SBC Hub tile badges');
  dom.window.close();
});

test('FAB indicator dot stays orange on EA login screen and turns green ONLY when truly connected to live FC 27 UT', async () => {
  const bundleCode = await readFile(minBundlePath, 'utf8');
  const dom = new JSDOM(
    `<!DOCTYPE html><html><head></head><body><div class="ut-login">Login Screen</div></body></html>`,
    {
      runScripts: 'dangerously',
      url: 'https://www.ea.com/ea-sports-fc/ultimate-team/web-app/',
    }
  );
  const win = dom.window as unknown as Window & typeof globalThis & Record<string, any>;
  try {
    if (win.document.readyState === 'loading') {
      await new Promise<void>((r) =>
        win.document.addEventListener('DOMContentLoaded', () => r(), { once: true })
      );
    }
    // Disable external R2/EasySBC auto-fetch in test localStorage so live boot stays 100% offline
    win.localStorage.setItem(
      'fc27_enhancer_settings_v1',
      JSON.stringify({
        autoFetchPrices: false,
        autoFetchMetaRatings: false,
        autoFetchSbcCommunity: false,
      })
    );

    // 1. Login screen visible + empty utasSession -> MUST stay orange Sandbox standby (NOT green!)
    win.services = {
      Club: {},
      Item: {},
      Authentication: { utasSession: { url: null } },
    };
    win.eval(bundleCode);

    const standbyApi = win.__FC27_ENHANCER__;
    assert.ok(standbyApi);
    assert.equal(standbyApi.bridge.isMock, true, 'Must stay in Sandbox standby while .ut-login is mounted');
    const standbyFab = win.document.getElementById('fc27e-fab') as HTMLButtonElement;
    assert.equal(standbyFab.dataset.connectionStatus, 'sandbox');
    assert.equal(standbyFab.classList.contains('is-sandbox'), true);
    assert.equal(standbyFab.classList.contains('is-live'), false);

    // 2. Simulate user finishing FC 27 UT login (.ut-login gone, utasSession.url populated, .ut-tab-bar mounted)
    win.document.querySelector('.ut-login')?.remove();
    const tabBar = win.document.createElement('div');
    tabBar.className = 'ut-tab-bar';
    win.document.body.appendChild(tabBar);
    win.services.Authentication.utasSession.url = 'https://utas.mob.v4.fut.ea.com';

    const liveApi = standbyApi.reload();
    assert.equal(liveApi.bridge.isMock, false, 'Must switch to RealEABridge once FC 27 UT session is live');
    const liveFab = win.document.getElementById('fc27e-fab') as HTMLButtonElement;
    assert.equal(liveFab.dataset.connectionStatus, 'live');
    assert.equal(liveFab.classList.contains('is-live'), true, 'Live FC 27 connection must show green .is-live dot');
    assert.equal(liveFab.classList.contains('is-sandbox'), false);

    liveApi.ui.openDrawer('sbc');
    await new Promise((r) => setTimeout(r, 20));
    const liveBadge = win.document.querySelector('.fc27e-mode-badge') as HTMLElement;
    assert.equal(liveBadge?.textContent?.trim(), 'LIVE EA');
    assert.equal(liveBadge?.classList.contains('is-mock'), false);

    // 3. Simulate session disconnect -> dot drops off green back to orange (.is-disconnected)
    liveApi.ui.setConnectionStatus('disconnected');
    assert.equal(liveFab.dataset.connectionStatus, 'disconnected');
    assert.equal(liveFab.classList.contains('is-disconnected'), true);
    assert.equal(liveFab.classList.contains('is-live'), false);
    assert.equal(liveBadge?.textContent?.trim(), '未連線');
    assert.equal(liveBadge?.classList.contains('is-mock'), true);
  } finally {
    win.__FC27_ENHANCER__?.unmount();
    dom.window.close();
  }
});

test('v2.0.0 FUT.to Native UI × PaleTools SBC Suite: native left-nav workspace, inline SBC workbench, SBC Hub toolbar, Player Detail Bar & multi-segment templates', async () => {
  const bundleCode = await readFile(minBundlePath, 'utf8');
  const dom = new JSDOM(
    `<!DOCTYPE html><html><head></head><body>
      <nav class="ut-tab-bar">
        <button class="ut-tab-bar-item ut-tab-home">Home</button>
        <button class="ut-tab-bar-item ut-tab-sbc">SBC</button>
      </nav>
      <div id="sbc-panel"></div>
      <div id="sbc-hub"></div>
      <div id="player-detail"></div>
    </body></html>`,
    {
      runScripts: 'dangerously',
      url: 'https://www.ea.com/ea-sports-fc/ultimate-team/web-app/',
    }
  );

  const win = dom.window as unknown as Window & typeof globalThis & Record<string, any>;
  win.__FC27_FORCE_MOCK__ = true;
  try {
    if (win.document.readyState === 'loading') {
      await new Promise<void>((r) =>
        win.document.addEventListener('DOMContentLoaded', () => r(), { once: true })
      );
    }

    win.eval(bundleCode);
    const api = win.__FC27_ENHANCER__;
    assert.ok(api);
    assert.equal(api.version, '2.2.3');

    // 1. Native Left-Nav (.ut-tab-bar) + FUT.to full-workspace mode + backup FAB pill
    api.ui.syncNativeNav();
    api.ui.syncNativeNav(); // idempotent
    const navBtns = win.document.querySelectorAll('.ut-tab-bar .fc27e-nav-btn');
    assert.equal(navBtns.length, 1, 'Native left-nav button must mount idempotently inside .ut-tab-bar');
    const fab = win.document.getElementById('fc27e-fab') as HTMLButtonElement;
    assert.equal(fab.classList.contains('is-backup'), true, 'FAB must shrink to backup pill when native nav is mounted');

    (navBtns[0] as HTMLButtonElement).click();
    await new Promise((r) => setTimeout(r, 20));
    const drawer = win.document.getElementById('fc27e-drawer') as HTMLDivElement;
    assert.equal(drawer.classList.contains('is-open'), true);
    assert.equal(drawer.classList.contains('is-native-workspace'), true, 'Clicking native nav must open FUT.to full-workspace mode');
    assert.equal(api.ui.isNativeWorkspaceOpen(), true);

    // Clicking another EA left-nav tab auto-exits full-workspace mode
    (win.document.querySelector('.ut-tab-home') as HTMLButtonElement).click();
    assert.equal(api.ui.isDrawerOpen(), false, 'Clicking EA nav tab must auto-close FUT.to workspace');
    assert.equal(api.ui.isNativeWorkspaceOpen(), false);

    // 2. Upgraded Inline SBC Workbench (Decimal Rating + Softban + Bound Template + Inline Plan Chips)
    await api.bridge.selectChallenge?.('trad-84-hybrid');
    const sbcPanel = win.document.getElementById('sbc-panel')!;
    api.ui.injectInlineSBCBar(sbcPanel);
    api.ui.injectInlineSBCBar(sbcPanel); // idempotent
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(sbcPanel.querySelectorAll('.fc27e-inline-sbc-bar').length, 1);

    // Live decimal rating update (9x84 + 2x82 -> 83.93 · 差 1 分升 84)
    api.ui.updateLiveSquadRatings([84, 84, 84, 84, 84, 84, 84, 84, 84, 82, 82]);
    const decPill = sbcPanel.querySelector('[data-el="decimal-pill"]') as HTMLElement;
    assert.ok(decPill && decPill.textContent?.includes('83.9') && decPill.textContent?.includes('差 1 分升 84'), `Unexpected decimal pill: ${decPill?.textContent}`);

    // Per-SBC template binding updates inline button label & Alt+T runs bound template
    const curChallenge = await api.bridge.getCurrentChallenge();
    api.templateStore.bindToChallenge(curChallenge, 'preset-recipe-84');
    await new Promise((r) => setTimeout(r, 25));
    const inlineTplBtn = sbcPanel.querySelector('[data-act="tpl"]') as HTMLButtonElement;
    assert.equal(inlineTplBtn.dataset.boundTplId, 'preset-recipe-84');
    assert.ok(inlineTplBtn.textContent?.includes('84 隊標準多段配方'));

    // Solve SBC -> inline plan switcher chips appear + drawer shows exact decimal rating
    await api.ui.handleSolveCurrent('complete');
    await new Promise((r) => setTimeout(r, 25));
    const inlinePlans = sbcPanel.querySelectorAll('[data-inline-plan]');
    assert.ok(inlinePlans.length >= 5, `Expected inline plan switcher chips, got ${inlinePlans.length}`);

    api.ui.openDrawer('sbc');
    await new Promise((r) => setTimeout(r, 25));
    const drawerDecEl = win.document.querySelector('[data-el="drawer-decimal-rating"]') as HTMLElement;
    assert.ok(drawerDecEl && /\d{2}\.\d{2}/.test(drawerDecEl.textContent || ''), `Expected decimal rating in drawer, got ${drawerDecEl?.textContent}`);

    // Softban tracker increments on sbc_submit and updates pill across inline bar & drawer
    const softbanBefore = sbcPanel.querySelector('[data-el="softban-pill"]')?.textContent ?? '';
    assert.ok(softbanBefore.includes('0/90h'), `Expected 0/90h before submit, got ${softbanBefore}`);
    api.ui.handlePoolMutated({
      reason: 'sbc_submit',
      challengeId: 'trad-84-hybrid',
      removedIds: [],
      label: 'Test SBC submit',
    });
    const softbanAfter = sbcPanel.querySelector('[data-el="softban-pill"]')?.textContent ?? '';
    assert.ok(softbanAfter.includes('1/90h'), `Expected 1/90h after submit, got ${softbanAfter}`);

    // 3. SBC Hub Native Filter / Sort / Favorite / Hide Toolbar + Tile ⭐/🙈 buttons
    const sbcHub = win.document.getElementById('sbc-hub')!;
    const now = Date.now();
    api.sbcCommunityService.setRatings(
      [
        {
          setId: 'hub-daily',
          name: 'Daily Gold Upgrade',
          slug: 'daily-gold',
          rewardDefIds: [],
          upVotes: 930,
          downVotes: 70,
          totalVotes: 1000,
          upvotePct: 93,
          psPrice: 2500,
          pcPrice: 2600,
          source: 'easysbc',
          updatedAt: now,
        },
        {
          setId: 'hub-saka',
          name: 'POTM Bukayo Saka',
          slug: 'potm-saka',
          rewardDefIds: [],
          upVotes: 880,
          downVotes: 120,
          totalVotes: 1000,
          upvotePct: 88,
          psPrice: 185000,
          pcPrice: 192000,
          source: 'easysbc',
          updatedAt: now,
        },
        {
          setId: 'hub-trap',
          name: 'Expensive Trap Pack',
          slug: 'trap-pack',
          rewardDefIds: [],
          upVotes: 25,
          downVotes: 75,
          totalVotes: 100,
          upvotePct: 25,
          psPrice: 95000,
          pcPrice: 98000,
          source: 'easysbc',
          updatedAt: now,
        },
      ],
      now,
      false
    );

    const mkTile = (id: string, name: string, repeatable: boolean) => {
      const el = win.document.createElement('div');
      el.className = 'ut-sbc-set-tile-view';
      sbcHub.appendChild(el);
      api.ui.decorateSBCTile(el, {
        id,
        name,
        challengesCount: 1,
        challengesCompletedCount: 0,
        repeatable,
        timesCompleted: 0,
        awards: [{ kind: 'pack', label: name, isTradeable: false, isGroupReward: true }],
      });
      return el;
    };

    const tDaily = mkTile('hub-daily', 'Daily Gold Upgrade', true);
    const tSaka = mkTile('hub-saka', 'POTM Bukayo Saka', false);
    const tTrap = mkTile('hub-trap', 'Expensive Trap Pack', false);
    api.ui.injectSBCHubToolbar(sbcHub);
    assert.equal(sbcHub.querySelectorAll('.fc27e-sbc-hub-toolbar').length, 1);

    // Click ⭐ on Saka -> favorited, filter onlyFavorites hides the other two
    (tSaka.querySelector('[data-tile-act="fav"]') as HTMLButtonElement).click();
    assert.equal(tSaka.classList.contains('fc27e-tile-fav'), true);
    const favToggle = sbcHub.querySelector('[data-hub-toggle="onlyFavorites"]') as HTMLButtonElement;
    favToggle.click();
    assert.equal(tSaka.classList.contains('fc27e-tile-hidden'), false);
    assert.equal(tDaily.classList.contains('fc27e-tile-hidden'), true);
    assert.equal(tTrap.classList.contains('fc27e-tile-hidden'), true);
    favToggle.click(); // reset

    // Click 🙈 on Trap -> immediately hidden; clicking unhide-all restores it
    (tTrap.querySelector('[data-tile-act="hide"]') as HTMLButtonElement).click();
    assert.equal(tTrap.classList.contains('fc27e-tile-hidden'), true);
    const unhideAllBtn = sbcHub.querySelector('[data-hub="unhide-all"]') as HTMLButtonElement;
    assert.equal(unhideAllBtn.style.display, '');
    unhideAllBtn.click();
    assert.equal(tTrap.classList.contains('fc27e-tile-hidden'), false);

    // Sort by community_desc -> 93% (order 1), 88% (order 2), 25% (order 3)
    const sortSel = sbcHub.querySelector('[data-hub="sort"]') as HTMLSelectElement;
    sortSel.value = 'community_desc';
    sortSel.dispatchEvent(new win.Event('change'));
    assert.equal(tDaily.style.order, '1');
    assert.equal(tSaka.style.order, '2');
    assert.equal(tTrap.style.order, '3');

    // Repeatable filter leaves only Daily Gold Upgrade
    const repToggle = sbcHub.querySelector('[data-hub-toggle="onlyRepeatable"]') as HTMLButtonElement;
    repToggle.click();
    assert.equal(tDaily.classList.contains('fc27e-tile-hidden'), false);
    assert.equal(tSaka.classList.contains('fc27e-tile-hidden'), true);
    assert.equal(tTrap.classList.contains('fc27e-tile-hidden'), true);
    repToggle.click();

    // 4. FUT.to Native Player Detail Bar (SM/WF, PS+, price + 5% tax net, relist count, lock button, 3 external links)
    const detailEl = win.document.getElementById('player-detail')!;
    const inv = await api.bridge.getAllInventory();
    const tlPlayer = inv.find((p: any) => typeof p.relistCount === 'number' && p.relistCount > 0)!;
    assert.ok(tlPlayer, 'Mock bridge must expose a player with relistCount');
    api.ui.decoratePlayerDetail(detailEl, tlPlayer);
    const detailBar = detailEl.querySelector('.fc27e-detail-bar') as HTMLElement;
    assert.ok(detailBar, 'Player Detail Bar must render inside player detail container');
    assert.ok(detailBar.querySelector('[data-detail="sm-wf"]')?.textContent?.includes('SM'));
    assert.ok(detailBar.querySelector('[data-detail="ps-plus"]')?.textContent?.includes('PS+'));
    assert.ok(detailBar.querySelector('[data-detail="price"]')?.textContent?.includes('稅後'));
    assert.ok(detailBar.querySelector('[data-detail="relist"]')?.textContent?.includes('重掛'));
    assert.ok(detailBar.querySelector('[data-player-link="easysbc"]'));
    assert.ok(detailBar.querySelector('[data-player-link="futgg"]'));
    assert.ok(detailBar.querySelector('[data-player-link="futbin"]'));

    const detailLockBtn = detailBar.querySelector('[data-detail-act="lock"]') as HTMLButtonElement;
    detailLockBtn.click();
    assert.equal(api.lockManager.isLocked(tlPlayer), true, 'Detail Bar quick lock button must lock player');

    // 5. Templates Tab: create custom PaleTools multi-segment recipe template
    api.ui.openDrawer('templates');
    await new Promise((r) => setTimeout(r, 25));
    (win.document.querySelector('[data-el="tpl-name"]') as HTMLInputElement).value = '自訂 84 精準配方';
    (win.document.querySelector('[data-el="tpl-recipe"]') as HTMLInputElement).value = '2x85 + 7x84 + 2x82';
    (win.document.querySelector('[data-el="tpl-create"]') as HTMLButtonElement).click();
    await new Promise((r) => setTimeout(r, 25));
    const savedCustom = api.templateStore.getCustom().find((t: any) => t.name === '自訂 84 精準配方');
    assert.ok(savedCustom && savedCustom.segments?.length === 3, 'Custom multi-segment template must be saved with 3 segments');
    assert.ok(
      win.document.querySelectorAll('.fc27e-recipe-badge').length >= 3,
      'Templates tab must render recipe badges for preset & custom multi-segment templates'
    );

    // 6. Clean unmount removes all v2.0.0 DOM injections
    api.unmount();
    assert.equal(win.document.querySelector('.fc27e-nav-btn'), null);
    assert.equal(win.document.querySelector('.fc27e-sbc-hub-toolbar'), null);
    assert.equal(win.document.querySelector('.fc27e-inline-sbc-bar'), null);
    assert.equal(win.document.querySelector('.fc27e-detail-bar'), null);
  } finally {
    win.__FC27_ENHANCER__?.unmount();
    dom.window.close();
  }
});

test('v2.0.1 Club-only Transfer List SBC rule: never uses Transfer List players directly, returns unblocked TL duplicates to Club ONLY AFTER sbc_submit (auto + manual)', async () => {
  const bundleCode = await readFile(minBundlePath, 'utf8');
  const dom = new JSDOM(
    `<!DOCTYPE html><html><head></head><body><div id="sbc-panel"></div></body></html>`,
    {
      runScripts: 'dangerously',
      url: 'https://www.ea.com/ea-sports-fc/ultimate-team/web-app/',
    }
  );
  const win = dom.window as unknown as Window & typeof globalThis & Record<string, any>;
  win.__FC27_FORCE_MOCK__ = true;
  try {
    if (win.document.readyState === 'loading') {
      await new Promise<void>((r) =>
        win.document.addEventListener('DOMContentLoaded', () => r(), { once: true })
      );
    }
    win.eval(bundleCode);
    const api = win.__FC27_ENHANCER__;
    assert.ok(api);

    // Ensure actionQueue runs quickly in test
    api.actionQueue.updateOptions({ minDelayMs: 0, maxDelayMs: 0 });
    const sbcPanel = win.document.getElementById('sbc-panel')!;
    api.ui.injectInlineSBCBar(sbcPanel);
    await api.bridge.selectChallenge?.('trad-84-hybrid');

    // 1. Solve & switch to transfer_first plan -> must use ONLY Club/Storage cards (incl. Club Modric id 1210),
    //    NEVER Transfer List cards (id 4001 Modric or id 4002 Maddison)!
    await api.ui.handleSolveCurrent('complete');
    await api.ui.handleSelectPlan('transfer_first');

    const curChallenge = await api.bridge.getCurrentChallenge();
    const savedSquad: any[] = curChallenge.existingPlayers.filter(Boolean);
    assert.equal(savedSquad.length, 11);
    assert.equal(
      savedSquad.some((p: any) => p.isTransferList || p.id === 4001 || p.id === 4002),
      false,
      'SBC squad must NEVER directly include Transfer List cards (4001/4002)'
    );
    assert.equal(
      savedSquad.some((p: any) => p.id === 1210 && p.hasTransferListDuplicate === true),
      true,
      'transfer_first must prioritize Club Modric (1210) whose duplicate is waiting on Transfer List'
    );

    // Before SBC submit, BOTH Transfer List cards (4001 & 4002) must still remain untouched on Transfer List!
    const tlBeforeSubmit = await api.bridge.getTransferPlayers(true);
    assert.deepEqual(
      Array.from(tlBeforeSubmit, (p: any) => p.id).sort((a: number, b: number) => a - b),
      [4001, 4002],
      'Transfer List must NOT be touched before SBC is actually submitted'
    );

    // 2. Simulate user submitting the SBC (autoReturnTransferDuplicatesAfterSubmit = true by default)
    api.ui.handlePoolMutated({
      reason: 'sbc_submit',
      challengeId: 'trad-84-hybrid',
      removedIds: savedSquad.map((p: any) => p.id),
      label: 'Submitted trad-84-hybrid',
    });

    // Wait for polite post-submit return task (25ms in mock mode)
    await new Promise((r) => setTimeout(r, 120));

    const tlAfterAutoReturn = await api.bridge.getTransferPlayers(true);
    const clubAfterAutoReturn = await api.bridge.getClubPlayers(false);
    assert.equal(
      tlAfterAutoReturn.some((p: any) => p.id === 4001),
      false,
      'Unblocked Transfer List Modric (4001) must be automatically returned to Club AFTER submit'
    );
    assert.equal(
      clubAfterAutoReturn.some((p: any) => p.id === 4001),
      true,
      'Modric (4001) must now reside in Club'
    );
    assert.equal(
      tlAfterAutoReturn.some((p: any) => p.id === 4002),
      true,
      'Unrelated Transfer List Maddison (4002) must stay safely untouched on Transfer List'
    );

    // 3. Manual mode: turn OFF autoReturnTransferDuplicatesAfterSubmit, move Maddison (4002) not yet in Club?
    //    Instead put a new duplicate of Club Modric (4001, defId 6210) on Transfer List, submit 4001, and verify manual button!
    api.settings.autoReturnTransferDuplicatesAfterSubmit = false;
    api.bridge.applyLocalMoveToCache?.(
      [
        {
          ...clubAfterAutoReturn.find((p: any) => p.id === 4001),
          id: 4099,
          isTransferList: true,
          sourceTag: 'TL',
        },
      ],
      'transfer'
    );
    // Refresh warm pool so Club Modric (4001) is tagged with hasTransferListDuplicate = true for copy 4099
    await api.ui.handleManualRefreshPool();
    api.ui.handlePoolMutated({
      reason: 'sbc_submit',
      challengeId: 'trad-84-hybrid-2',
      removedIds: [4001],
      label: 'Submitted 2nd SBC with Club Modric 4001',
    });
    await new Promise((r) => setTimeout(r, 60));

    // Copy 4099 must STILL wait on Transfer List because auto-return is OFF, and inline return-tl button must appear!
    assert.equal(
      (await api.bridge.getTransferPlayers(true)).some((p: any) => p.id === 4099),
      true,
      'With auto-return OFF, unblocked TL duplicate 4099 must wait for user click'
    );
    const returnBtn = sbcPanel.querySelector('[data-act="return-tl"]') as HTMLButtonElement;
    assert.ok(returnBtn && returnBtn.style.display === '', 'Inline return-tl button must become visible');
    assert.ok(returnBtn.textContent?.includes('(1)'));

    // Click manual return button -> moves 4099 to Club while leaving 4002 untouched
    returnBtn.click();
    await new Promise((r) => setTimeout(r, 80));
    assert.equal((await api.bridge.getClubPlayers(false)).some((p: any) => p.id === 4099), true);
    assert.equal((await api.bridge.getTransferPlayers(true)).some((p: any) => p.id === 4002), true);
    assert.equal(returnBtn.style.display, 'none', 'Inline return-tl button must hide once all pending TL duplicates returned');
  } finally {
    win.__FC27_ENHANCER__?.unmount();
    dom.window.close();
  }
});

test('v2.1.0 Native EA FC 27 UI blending: charcoal tokens, low-z non-bleeding card overlay, auto-hidden FAB with native SVG nav, top header SBC strip & inline pitch decimal rating', async () => {
  const bundleCode = await readFile(minBundlePath, 'utf8');
  const dom = new JSDOM(
    `<!DOCTYPE html><html><head></head><body>
      <nav class="ut-tab-bar">
        <button class="ut-tab-bar-item ut-tab-home">Home</button>
        <button class="ut-tab-bar-item ut-tab-sbc">SBC</button>
      </nav>
      <div class="ut-navigation-bar-view">
        <h1 class="title">Winter Wildcards Crafting Upgrade</h1>
      </div>
      <div class="ut-sbc-squad-split-view">
        <div class="ut-sbc-challenge-requirements-view">
          <div class="rating"><span>Rating</span> <span class="value">71</span></div>
        </div>
        <div id="sbc-detail-host"></div>
      </div>
    </body></html>`,
    {
      runScripts: 'dangerously',
      url: 'https://www.ea.com/ea-sports-fc/ultimate-team/web-app/',
    }
  );

  const win = dom.window as unknown as Window & typeof globalThis & Record<string, any>;
  win.__FC27_FORCE_MOCK__ = true;
  try {
    if (win.document.readyState === 'loading') {
      await new Promise<void>((r) =>
        win.document.addEventListener('DOMContentLoaded', () => r(), { once: true })
      );
    }
    win.eval(bundleCode);
    const api = win.__FC27_ENHANCER__;
    assert.ok(api);

    // 1. EA FC 27 Charcoal & Smoked-Glass CSS design tokens & card overlay z-index bleed fix
    const styleText = win.document.getElementById('fc27e-styles')?.textContent ?? '';
    assert.ok(styleText.includes('--fc-bg-1: #1c2028'), 'Expected EA charcoal left-nav surface token');
    assert.ok(styleText.includes('--fc-bg-2: #222731'), 'Expected EA charcoal panel surface token');
    assert.ok(styleText.includes('--fc-accent: #6392ff'), 'Expected EA periwinkle accent token');
    assert.ok(styleText.includes('--fc-cta-bg: #eef2f7'), 'Expected v2.2.0 EA high-contrast white CTA token');
    assert.ok(styleText.includes('--fc-glass: rgba(15, 18, 24, 0.86)'), 'Expected v2.2.0 smoked-glass overlay token');
    assert.equal(
      /\.fc27e-card-host\s*\{[^}]*isolation\s*:\s*isolate/i.test(styleText),
      false,
      '.fc27e-card-host must NOT set isolation: isolate so card overlays never bleed above EA popups'
    );
    assert.ok(
      styleText.includes('[data-fc27e-pitch-card="1"] > .fc27e-card-overlay .fc27e-price-pill'),
      'Pitch cards must lift price pills above EA slot labels'
    );

    // 1b. v2.2.0 Default SBC plan defaults to min_streamlined_cost and can be switched via SBC tab / Settings
    assert.equal(api.settings.defaultSbcPlan, 'min_streamlined_cost');
    api.ui.openDrawer('sbc');
    await new Promise((r) => setTimeout(r, 25));
    const defaultPlanSel = win.document.querySelector('[data-el="sbc-default-plan"]') as HTMLSelectElement;
    assert.ok(defaultPlanSel && defaultPlanSel.value === 'min_streamlined_cost');
    const sbcSolveBtn = win.document.querySelector('[data-el="btn-solve"]') as HTMLButtonElement;
    assert.ok(sbcSolveBtn && sbcSolveBtn.querySelector('svg'), 'Drawer primary solve button must use monochrome SVG');
    defaultPlanSel.value = 'balanced';
    defaultPlanSel.dispatchEvent(new win.Event('change'));
    assert.equal(api.settings.defaultSbcPlan, 'balanced');
    await api.ui.handleSolveCurrent('complete');
    await new Promise((r) => setTimeout(r, 25));
    assert.ok(
      win.document.querySelector('[data-plan-id="balanced"]')?.classList.contains('is-selected'),
      'Changing defaultSbcPlan to balanced must auto-select balanced on next solve'
    );
    // Reset back to min_streamlined_cost via Settings select
    api.ui.openDrawer('pack');
    await new Promise((r) => setTimeout(r, 25));
    const settingsDefaultSel = win.document.querySelector('[data-s="defaultSbcPlan"]') as HTMLSelectElement;
    assert.ok(settingsDefaultSel && settingsDefaultSel.value === 'balanced');
    settingsDefaultSel.value = 'min_streamlined_cost';
    settingsDefaultSel.dispatchEvent(new win.Event('change'));
    assert.equal(api.settings.defaultSbcPlan, 'min_streamlined_cost');
    api.ui.closeDrawer();

    // 2. Native left-nav uses crisp monochrome SVG icon & auto-hides bottom-right FAB by default
    const navBtn = win.document.querySelector('.ut-tab-bar .fc27e-nav-btn') as HTMLButtonElement;
    assert.ok(navBtn, 'Native left-nav button must be mounted');
    assert.ok(navBtn.querySelector('svg'), 'Native left-nav must use monochrome SVG icon instead of emoji');
    const fab = win.document.getElementById('fc27e-fab') as HTMLButtonElement;
    assert.equal(fab.classList.contains('is-backup'), true);
    assert.equal(
      fab.classList.contains('is-hidden-native'),
      true,
      'FAB must auto-hide (.is-hidden-native) when native left-nav is active and hideFabWhenNativeNav=true'
    );

    // Toggling hideFabWhenNativeNav in Settings immediately reveals/hides the backup FAB
    api.ui.openDrawer('pack', true);
    await new Promise((r) => setTimeout(r, 25));
    const backBtn = win.document.querySelector('#fc27e-drawer .fc27e-ws-back') as HTMLButtonElement;
    assert.ok(backBtn && backBtn.querySelector('svg'), 'Native workspace header must render EA-style < back button');
    const hideFabToggle = win.document.querySelector('[data-s="hideFabWhenNativeNav"]') as HTMLInputElement;
    assert.ok(hideFabToggle && hideFabToggle.checked === true);
    hideFabToggle.checked = false;
    hideFabToggle.dispatchEvent(new win.Event('change'));
    assert.equal(fab.classList.contains('is-hidden-native'), false);
    hideFabToggle.checked = true;
    hideFabToggle.dispatchEvent(new win.Event('change'));
    assert.equal(fab.classList.contains('is-hidden-native'), true);
    backBtn.click();
    assert.equal(api.ui.isDrawerOpen(), false, 'Workspace < back button must exit workspace back to EA view');

    // 3. Native EA Top Header Bar SBC Action Strip mounts idempotently inside .ut-navigation-bar-view
    await api.bridge.selectChallenge?.('trad-84-hybrid');
    await api.ui.syncNativeHeaderSbcActions();
    await api.ui.syncNativeHeaderSbcActions();
    const headerStrips = win.document.querySelectorAll('.ut-navigation-bar-view > .fc27e-header-sbc-actions');
    assert.equal(headerStrips.length, 1, 'Native header SBC strip must mount idempotently inside .ut-navigation-bar-view');
    const hdrSolveBtn = headerStrips[0].querySelector('[data-hdr-act="solve"]') as HTMLButtonElement;
    assert.ok(hdrSolveBtn && hdrSolveBtn.querySelector('svg'));
    hdrSolveBtn.click();
    let solvedChallenge = await api.bridge.getCurrentChallenge();
    for (let i = 0; i < 40 && solvedChallenge.existingPlayers.filter(Boolean).length < 11; i++) {
      await new Promise((r) => setTimeout(r, 35));
      solvedChallenge = await api.bridge.getCurrentChallenge();
    }
    assert.equal(
      solvedChallenge.existingPlayers.filter(Boolean).length,
      11,
      'Clicking native header [一鍵填陣] button must solve and fill SBC squad directly'
    );

    // 4. Native inline pitch decimal rating mounts beside EA's pitch Rating meter
    api.ui.updateLiveSquadRatings([84, 84, 84, 84, 84, 84, 84, 84, 84, 82, 82]);
    const pitchDec = win.document.querySelector('.ut-sbc-challenge-requirements-view .rating .fc27e-pitch-decimal') as HTMLElement;
    assert.ok(pitchDec, 'Inline pitch decimal pill must mount beside EA pitch rating meter');
    assert.ok(pitchDec.textContent?.includes('83.93') && pitchDec.textContent?.includes('+1→84'));

    // 5. Navigating away from SBC screen cleanly removes header SBC strip
    win.document.querySelector('.ut-sbc-squad-split-view')?.remove();
    await api.ui.syncNativeHeaderSbcActions();
    assert.equal(
      win.document.querySelector('.fc27e-header-sbc-actions'),
      null,
      'Header SBC strip must auto-remove on non-SBC views so other EA screens remain untouched'
    );

    // 6. Clean unmount removes all v2.1.0/v2.2.0 native injections
    await new Promise((r) => setTimeout(r, 30));
    api.unmount();
    assert.equal(win.document.querySelector('.fc27e-header-sbc-actions'), null);
    assert.equal(win.document.querySelector('.fc27e-pitch-decimal'), null);
  } finally {
    win.__FC27_ENHANCER__?.unmount();
    dom.window.close();
  }
});

test('v2.2.1 Mobile performance: zero backdrop-filter blur, zero card getComputedStyle reflows, O(1) defId updates, mobile bottom-nav caching, and lightweight header ticks', async () => {
  const bundleCode = await readFile(minBundlePath, 'utf8');
  const dom = new JSDOM(
    `<!DOCTYPE html>
    <html>
      <body>
        <nav class="ut-tab-bar">
          <button class="ut-tab-bar-item"><span>Home</span></button>
        </nav>
        <div class="ut-navigation-bar-view">
          <h1 class="title">SBC</h1>
        </div>
        <div class="ut-sbc-squad-split-view"></div>
        <div id="card-host"></div>
      </body>
    </html>`,
    { url: 'https://www.ea.com/ea-sports-fc/ultimate-team/web-app/', runScripts: 'dangerously' }
  );

  const win = dom.window as unknown as Window & typeof globalThis & Record<string, any>;
  win.__FC27_FORCE_MOCK__ = true;
  try {
    if (win.document.readyState === 'loading') {
      await new Promise<void>((r) =>
        win.document.addEventListener('DOMContentLoaded', () => r(), { once: true })
      );
    }

    // Mock a mobile bottom tab-bar (wide horizontal strip: 390x56) and track getBoundingClientRect calls
    const tabBar = win.document.querySelector('.ut-tab-bar') as HTMLElement;
    let navRectReads = 0;
    tabBar.getBoundingClientRect = () => {
      navRectReads += 1;
      return {
        x: 0,
        y: 788,
        width: 390,
        height: 56,
        top: 788,
        left: 0,
        right: 390,
        bottom: 844,
        toJSON: () => ({}),
      } as DOMRect;
    };

    win.eval(bundleCode);
    const api = win.__FC27_ENHANCER__;
    assert.ok(api);
    assert.equal(api.version, '2.2.3');

    // 1. Zero GPU backdrop-filter rules anywhere in PLUGIN_CSS, and CSS containment enabled on overlays
    const styleText = win.document.getElementById('fc27e-styles')?.textContent ?? '';
    assert.equal(
      /backdrop-filter\s*:/i.test(styleText),
      false,
      'PLUGIN_CSS must have zero backdrop-filter rules so mobile GPU scrolling stays smooth'
    );
    assert.ok(
      styleText.includes('contain: layout style;'),
      'Card overlays & SBC tile badges must set contain: layout style'
    );

    // 2. Mobile bottom tab-bar sets --fc27e-nav-offset: 0px & --fc27e-nav-bottom: 56px, and caches geometry
    const drawer = win.document.getElementById('fc27e-drawer') as HTMLElement;
    assert.equal(drawer.style.getPropertyValue('--fc27e-nav-offset'), '0px');
    assert.equal(drawer.style.getPropertyValue('--fc27e-nav-bottom'), '56px');
    const readsAfterMount = navRectReads;
    api.ui.syncNativeNav();
    api.ui.syncNativeNav();
    assert.equal(
      navRectReads,
      readsAfterMount,
      'Repeated syncNativeNav() calls with unchanged tabBar & viewport must NOT trigger getBoundingClientRect reflows'
    );

    // 3. Card decoration triggers ZERO getComputedStyle reflows and skips redundant DOM mutations on identical re-renders
    const cardHost = win.document.getElementById('card-host') as HTMLElement;
    const sampleItem = {
      id: 991001,
      definitionId: 50583254,
      baseId: 239085,
      name: 'Mobile Perf Striker',
      rating: 86,
      position: 'ST',
      preferredPosition: 'ST',
      possiblePositions: ['ST', 'RW', 'CAM'],
      leagueId: 13,
      nationId: 18,
      clubId: 10,
      quality: 'gold',
      rarity: 'rare',
      rarityId: 1,
      isTradeable: false,
      isDuplicate: false,
      isStorage: false,
      isLoan: false,
      location: 'club',
      sourceTag: 'UT',
      holographic: 'none',
      estimatedPrice: 8500,
      stats: { pace: 88, shooting: 85, passing: 79, dribbling: 86, defending: 42, physical: 78 },
      playStyles: [],
      playStylePlus: [],
    };

    let computedStyleCalls = 0;
    const origGetComputedStyle = win.getComputedStyle;
    win.getComputedStyle = (...args: any[]) => {
      computedStyleCalls += 1;
      return origGetComputedStyle.apply(win, args as any);
    };

    api.ui.decorateCard(cardHost, sampleItem);
    assert.equal(
      computedStyleCalls,
      0,
      'decorateCard must NOT call getComputedStyle (avoiding per-card forced layout reflows while scrolling)'
    );
    const overlay = cardHost.querySelector(':scope > .fc27e-card-overlay') as HTMLElement;
    assert.ok(overlay && overlay.dataset.fc27eSig, 'Overlay must record render signature');
    const lockBtn = overlay.querySelector('.fc27e-lock-btn') as HTMLElement;
    const firstSvgNode = lockBtn.querySelector('svg');
    // Re-decorate with identical item -> fast-path no-op must preserve exact DOM nodes
    api.ui.decorateCard(cardHost, sampleItem);
    assert.equal(
      lockBtn.querySelector('svg'),
      firstSvgNode,
      'Unchanged re-decoration must short-circuit without rewriting lockBtn SVG innerHTML'
    );
    win.getComputedStyle = origGetComputedStyle;

    // 4. EasySBC live meta update uses O(1) defId index without scanning document.querySelectorAll('[data-fc27e-card="1"]')
    let fullCardSweeps = 0;
    const origQsa = win.document.querySelectorAll.bind(win.document);
    win.document.querySelectorAll = ((sel: string) => {
      if (sel.includes('data-fc27e-card')) fullCardSweeps += 1;
      return origQsa(sel);
    }) as any;

    api.metaRatingService.setCachedRating({
      definitionId: 50583254,
      score: 91.2,
      subScore: 84.5,
      tier: 'S',
      displayTier: 'S',
      bestRole: 'Advanced Forward++',
      bestChemStyle: 'Hunter',
      source: 'easysbc',
      updatedAt: Date.now(),
    });
    assert.equal(fullCardSweeps, 0, 'redecorateCardsByDefId must use O(1) Map index with zero full-DOM sweeps');
    assert.equal(
      overlay.querySelector('.fc27e-meta-badge')?.textContent,
      'S 91',
      'Visible card must still update immediately when EasySBC meta arrives'
    );
    win.document.querySelectorAll = origQsa;

    // 5. Lightweight header sync skips bridge.getCurrentChallenge() once strip is mounted
    await api.ui.syncNativeHeaderSbcActions();
    let challengeCalls = 0;
    const origGetChallenge = api.bridge.getCurrentChallenge.bind(api.bridge);
    api.bridge.getCurrentChallenge = async () => {
      challengeCalls += 1;
      return origGetChallenge();
    };
    await api.ui.syncNativeHeaderSbcActions({ lightweight: true });
    assert.equal(
      challengeCalls,
      0,
      'Lightweight periodic header tick must skip walking EA controller tree when strip is already mounted'
    );

    await new Promise((r) => setTimeout(r, 20));
    api.unmount();
  } finally {
    win.__FC27_ENHANCER__?.unmount();
    dom.window.close();
  }
});

test('v2.2.2/v2.2.3 FC27 nav button reliably collapses from any drawer mode/touch sequence, regular packs & Unassigned with Quick Sell .currency-coins always mount bar, Preview Pack skips overlay, and modal X button stays uncovered', async () => {
  const bundleCode = await readFile(minBundlePath, 'utf8');
  const dom = new JSDOM(
    `<!DOCTYPE html>
    <html>
      <body>
        <nav class="ut-tab-bar">
          <button class="ut-tab-bar-item ut-tab-home"><span>Home</span></button>
        </nav>
        <div class="ea-dialog-view" id="preview-pack-dialog">
          <div class="ut-store-reveal-modal-list-view" id="preview-pack-modal">
            <header class="ea-dialog-view-header">
              <h1>Preview Pack</h1>
              <button class="btn-close" id="preview-close-x">X</button>
            </header>
            <ul class="itemList"><li class="listFUTItem"></li></ul>
            <div class="footer">
              <button class="currency-coins">7,500</button>
              <button class="currency-points">150</button>
            </div>
          </div>
        </div>
        <div class="ea-dialog-view" id="opened-pack-dialog">
          <div class="ut-store-reveal-modal-list-view" id="opened-pack-modal">
            <header class="ea-dialog-view-header">
              <h1>Pack Contents</h1>
              <button class="btn-close" id="opened-close-x">X</button>
            </header>
            <ul class="itemList">
              <li class="listFUTItem"><span class="card-preview"></span><span class="currency-coins">640</span></li>
            </ul>
            <div class="footer">
              <button class="currency-call-to-action"><span class="currency-coins">Quick Sell All 1,450</span></button>
            </div>
          </div>
        </div>
        <div class="ut-unassigned-items-view" id="unassigned-pack-view">
          <ul class="itemList"><li class="listFUTItem"><span class="currency-coins">350</span></li></ul>
          <button class="currency-call-to-action"><span class="currency-coins">Quick Sell All</span></button>
        </div>
      </body>
    </html>`,
    { url: 'https://www.ea.com/ea-sports-fc/ultimate-team/web-app/', runScripts: 'dangerously' }
  );

  const win = dom.window as unknown as Window & typeof globalThis & Record<string, any>;
  win.__FC27_FORCE_MOCK__ = true;
  try {
    if (win.document.readyState === 'loading') {
      await new Promise<void>((r) =>
        win.document.addEventListener('DOMContentLoaded', () => r(), { once: true })
      );
    }
    win.eval(bundleCode);
    const api = win.__FC27_ENHANCER__;
    assert.ok(api);

    const navBtn = win.document.querySelector('.fc27e-nav-btn') as HTMLButtonElement;
    assert.ok(navBtn, 'FC27 nav button must mount');

    // 1. Open in side-drawer mode (e.g. from top header / inline bar / FAB) -> clicking FC27 button MUST collapse!
    api.ui.openDrawer('sbc', false);
    assert.equal(api.ui.isDrawerOpen(), true);
    assert.equal(api.ui.isNativeWorkspaceOpen(), false);
    navBtn.click();
    assert.equal(
      api.ui.isDrawerOpen(),
      false,
      'Clicking FC27 nav button while drawer is open in non-workspace mode MUST collapse the panel'
    );

    // 2. Mobile touch sequence (touchend + synthetic click) toggles cleanly ONCE without bouncing back open
    navBtn.dispatchEvent(new win.Event('touchend', { bubbles: true, cancelable: true }));
    navBtn.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(api.ui.isDrawerOpen(), true, 'touchend + synthetic click must open once (not bounce closed)');
    navBtn.click();
    assert.equal(api.ui.isDrawerOpen(), false, 'Second click on FC27 nav button must collapse immediately');

    // 3. Clicking another EA nav tab collapses even from side-drawer mode
    api.ui.openDrawer('pack', false);
    assert.equal(api.ui.isDrawerOpen(), true);
    (win.document.querySelector('.ut-tab-home') as HTMLButtonElement).click();
    assert.equal(api.ui.isDrawerOpen(), false, 'Clicking another EA nav tab must collapse side-drawer too');

    // 4. Preview Pack modal must NOT receive .fc27e-inline-pack-bar so its X close button is completely untouched
    const previewModal = win.document.getElementById('preview-pack-modal') as HTMLElement;
    api.ui.injectInlinePackBar(previewModal, { totalCount: 12, duplicateCount: 0, hasItems: true });
    assert.equal(
      previewModal.querySelector('.fc27e-inline-pack-bar'),
      null,
      'Preview Pack modal must NOT mount pack organize overlay bar'
    );

    // 5. Real opened Pack Reveal modal WITH Quick Sell .currency-coins + .currency-call-to-action + .card-preview
    // MUST mount .fc27e-inline-pack-bar.is-in-modal AFTER header/X and BEFORE ul.itemList
    const openedModal = win.document.getElementById('opened-pack-modal') as HTMLElement;
    api.ui.injectInlinePackBar(openedModal, { totalCount: 12, duplicateCount: 3, hasItems: true });
    const modalBar = openedModal.querySelector('.fc27e-inline-pack-bar') as HTMLElement;
    assert.ok(
      modalBar,
      'Regular opened pack reveal modal containing Quick Sell .currency-coins MUST mount pack organize bar'
    );
    assert.equal(modalBar.classList.contains('is-in-modal'), true, 'Modal pack bar must carry .is-in-modal');
    const children = Array.from(openedModal.children);
    const headerIdx = children.findIndex((c) => c.classList.contains('ea-dialog-view-header'));
    const barIdx = children.indexOf(modalBar);
    const listIdx = children.findIndex((c) => c.classList.contains('itemList'));
    assert.ok(
      headerIdx >= 0 && barIdx > headerIdx && barIdx < listIdx,
      `Pack bar must sit AFTER header/X button and BEFORE itemList (header=${headerIdx}, bar=${barIdx}, list=${listIdx})`
    );

    // 6. Unassigned screen WITH Quick Sell .currency-coins MUST mount pack organize bar
    const unassignedView = win.document.getElementById('unassigned-pack-view') as HTMLElement;
    api.ui.injectInlinePackBar(unassignedView, { totalCount: 6, duplicateCount: 2, hasItems: true });
    assert.ok(
      unassignedView.querySelector('.fc27e-inline-pack-bar'),
      'Unassigned screen with Quick Sell .currency-coins MUST mount pack organize bar'
    );

    await new Promise((r) => setTimeout(r, 20));
    api.unmount();
  } finally {
    win.__FC27_ENHANCER__?.unmount();
    dom.window.close();
  }
});




