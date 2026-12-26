# ⚡ FC 27 Companion Enhancer (`fc27-companion-enhancer`)

專為 **EA SPORTS FC 27 Ultimate Team Web App / Companion** 設計嘅開源 JS 插件，參考 **fut.to** 同 **PaleTools** 體驗，支援 **Tampermonkey / Violentmonkey 自動更新**（Userscript）與 **Bookmarklet 書籤腳本**。

## 🚀 一鍵安裝 & 自動更新（電腦瀏覽器推薦）

1. 先喺 Chrome / Edge / Firefox 安裝 **[Tampermonkey](https://www.tampermonkey.net/)** 或 **[Violentmonkey](https://violentmonkey.github.io/)**。
2. 點擊下方連結直接安裝（瀏覽器擴充套件會自動彈出安裝畫面，按「安裝 / Install」即可）：
   - 👉 **[一鍵安裝 / 更新 `fc27-companion-enhancer.user.js`](https://raw.githubusercontent.com/xsonwong/fc27-companion-enhancer/main/dist/fc27-companion-enhancer.user.js)**
3. 打開 EA SPORTS FC 27 Web App（`https://www.ea.com/ea-sports-fc/ultimate-team/web-app/`），右下角會出現可拖曳嘅 **`⚡ FC27`** 工具按鈕。

### 🔄 日後點樣更新？
- **全自動背景更新**：腳本已內建 `@updateURL`（輕量 `.meta.js`）與 `@downloadURL`，每次有新版本推送上 `main`，Tampermonkey / Violentmonkey 會自動偵測並更新。
- **即時 1 秒手動更新**（唔想等背景輪詢）：
  - 方法 A：喺插件側邊欄進入 **「開包 & 設定」** 分頁 → 按 **「🔄 一鍵檢查／更新至最新版」** → 彈出更新視窗按確認再刷新網頁。
  - 方法 B：撳瀏覽器右上角 Tampermonkey 圖示 → **「檢查腳本更新」**。
- 所有個人設定、自訂模板、球員鎖定名單都儲存在你瀏覽器本地 `localStorage`，更新版本**唔會洗走**任何設定。

### 📱 備用：免擴充功能 Bookmarklet（手機 Safari / PC 通用）
1. 打開 [`dist/fc27-companion-enhancer.bookmarklet.txt`](./dist/fc27-companion-enhancer.bookmarklet.txt) 複製完整 `javascript:...` 內容。
2. 新增瀏覽器書籤貼入網址列；登入 FC 27 Web App 後點擊該書籤即可注入（重複點擊不會重複掛載 UI 或 Hook）。

---

## ✨ 核心功能

1. **雙模式一鍵 SBC 多方案填陣容 + 單點換人**
   - **6 大方案即時對比切換**：綜合最優、全 SBC 倉庫、無倉庫、全不可交易（0 金幣）、全可交易、最低 Streamline 分數成本。
   - **單點換人（`🔄 換` / `▾` 候選清單 / `🚫 排除此卡並微調重算`）**：保持原方案規則及達標狀態下即時替換單一位置球員。
   - **傳統 11 人約束求解**：完整支援 EA 官方 11 人評分公式（含磚塊）、0–33 化學（男女足球會正規化＋Icon/Hero）、複合約束、精確 OVR / Quality / Rarity。
   - **FC 27 Streamlined 分數制 SBC**：支援重複卡與分數累積、0-1 DP 背包最低成本達標與「只交重複卡」部分進度提交。
   - **提交／開包自動刷新卡池**：內建消耗卡墓碑防回彈與被動 XHR/fetch 監聽，提交 SBC 後舊卡絕不重複塞入下一關。

2. **SBC「值唔值得做」性價比評估（`v1.3.0`）**
   - **SBC 大廳磚塊評級徽章**：直接顯示 `🔥 必做` / `👍 值得` / `🎲 賭包` / `⚖️ 睇需要` / `💸 偏貴` 及 `TOTW` / `Meta` / 預估成本。
   - **側邊欄個人化詳細評估卡**：求解前後即時計算 **預估市價 vs 你實付金幣（0 金幣可做標綠）vs 保守獎勵估值**。
   - **一鍵社群查評**：直接跳轉 **FUT.GG** 與 **FUTBIN** 核對全網玩家讚好率（零驗證碼繞過）。

3. **卡面資訊增強（fut.to 風格）**
   - 球員卡上直接顯示 **E–S Meta 等級**、**非 Common 稀有度標籤**（`★RARE` / `TOTW` / `ICON` / `HERO` / `EVO` / `TOTS` / `★SPEC`）、`⊘UT` / `TRD` 交易狀態、來源標籤與參考價。

4. **球員鎖定與防呆保護**
   - 卡面直接點擊 `🔒` 一鍵鎖定；自動保護現役主力陣容、FC 27 Holographic 閃卡、Evolution 進化卡、SBC/OBJ/SP 獎勵卡、高價卡及租借／限時卡。

5. **球會 Fodder 庫存分析**
   - 自動剔除所有租借卡及特殊卡，提供 **「標準金銀銅 (含 Rare)」** 與 **「純 Common 普金銀銅」** 0ms 即時切換，估算可組 84–88 隊數。

6. **開包重複卡整理 + EA 主介面同步 + 防 Softban 佇列**
   - 原生批次移動未分配／重複卡至 SBC 倉庫、球會或轉會名單並即時刷新 EA 主介面（**絕不自動 Quick Sell**）。

---

## ⌨️ 桌面快捷鍵

| 快捷鍵 | 功能 |
|---|---|
| `Alt + P` | 打開 / 收起 `FC27 Enhancer` 側邊工具箱 |
| `Alt + S` | 一鍵求解並填入目前 SBC |
| `Alt + T` | 套用第一個條件模板 |
| `Alt + D` | 一鍵將未分配重複卡送入 SBC 倉庫 |

## 🛠️ 開發與測試

```bash
npm install
npm run typecheck   # TypeScript 嚴格型別檢查
npm run build       # 產出 .meta.js、.user.js、.min.js、.bookmarklet.txt、installer-sandbox.html
npm test            # 執行單元測試與 jsdom 整合測試
```

## ⚠️ 免責與安全聲明

- 本工具為非官方社區專案，與 Electronic Arts Inc. 無關。
- 本插件 **不包含** 任何自動搶卡（Sniping Bot）、自動 Quick Sell、驗證碼（CAPTCHA）繞過或帳號登入自動化功能；所有操作僅在你已登入嘅會話中經由你明確點擊觸發。
- EA Web App 內部 API 可能會隨遊戲更新調整，如遇變動可於 `src/bridge/eaBridge.ts` 集中維護適配。
