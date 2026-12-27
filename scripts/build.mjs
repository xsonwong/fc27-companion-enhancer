import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');

const pkg = JSON.parse(await readFile(path.join(rootDir, 'package.json'), 'utf8'));
const VERSION = pkg.version;
const REPO_URL = 'https://github.com/xsonwong/fc27-companion-enhancer';
const RAW_DIST_BASE = 'https://raw.githubusercontent.com/xsonwong/fc27-companion-enhancer/main/dist';
const UPDATE_URL = `${RAW_DIST_BASE}/fc27-companion-enhancer.meta.js`;
const DOWNLOAD_URL = `${RAW_DIST_BASE}/fc27-companion-enhancer.user.js`;

const USERSCRIPT_HEADER = `// ==UserScript==
// @name         FC 27 Companion Enhancer (SBC 一鍵填陣 / fut.to 卡面增強)
// @namespace    ${REPO_URL}
// @version      ${VERSION}
// @description  EA SPORTS FC 27 Web App / Companion 插件：支援傳統 11 人及 FC 27 Streamlined 分數制一鍵 SBC、SBC 性價比「值唔值得做」評級與 FUT.GG/FUTBIN 快速查評、條件模板、卡面價格/Meta 徽章、Holographic/主力防呆鎖定、Fodder 庫存分析及重複卡整理。
// @author       FC 27 Community
// @license      MIT
// @homepageURL  ${REPO_URL}
// @supportURL   ${REPO_URL}/issues
// @updateURL    ${UPDATE_URL}
// @downloadURL  ${DOWNLOAD_URL}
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
`;

async function build() {
  await mkdir(distDir, { recursive: true });

  // 0. Lightweight Tampermonkey/Violentmonkey metadata file (.meta.js) for fast auto-update polling
  await writeFile(path.join(distDir, 'fc27-companion-enhancer.meta.js'), USERSCRIPT_HEADER, 'utf8');

  // 1. Readable Userscript (.user.js)
  const devResult = await esbuild.build({
    entryPoints: [path.join(rootDir, 'src/index.ts')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['es2020'],
    minify: false,
    write: false,
    banner: { js: USERSCRIPT_HEADER },
  });
  const userScriptCode = devResult.outputFiles[0].text;
  await writeFile(path.join(distDir, 'fc27-companion-enhancer.user.js'), userScriptCode, 'utf8');

  // 2. Minified Browser Bundle (.min.js)
  const minResult = await esbuild.build({
    entryPoints: [path.join(rootDir, 'src/index.ts')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['es2020'],
    minify: true,
    charset: 'utf8',
    legalComments: 'none',
    write: false,
  });
  const minCode = minResult.outputFiles[0].text.trim();
  await writeFile(path.join(distDir, 'fc27-companion-enhancer.min.js'), minCode, 'utf8');

  // 3. One-click Bookmarklet (.bookmarklet.txt)
  // Percent-encode only characters unsafe inside a bookmark URL (keeps UTF-8 Chinese compact and safe).
  const bookmarklet = `javascript:${minCode
    .replace(/%/g, '%25')
    .replace(/\r?\n/g, '')
    .replace(/#/g, '%23')
    .replace(/ /g, '%20')}`;
  await writeFile(path.join(distDir, 'fc27-companion-enhancer.bookmarklet.txt'), bookmarklet, 'utf8');

  // 4. Local standalone installer & sandbox HTML
  const escapeForScriptTag = (code) => code.replace(/<\/script/gi, '<\\/script');
  const html = `<!DOCTYPE html>
<html lang="zh-HK">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>FC 27 Companion Enhancer — 安裝與測試沙盒</title>
  <style>
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang HK", sans-serif; background: #020617; color: #e2e8f0; }
    .wrap { max-width: 980px; margin: 0 auto; padding: 20px; }
    .panel { background: #0f172a; border: 1px solid #1e293b; border-radius: 12px; padding: 16px; margin-bottom: 16px; }
    .btn { background: #0284c7; color: #fff; border: none; border-radius: 8px; padding: 8px 14px; font-weight: 700; cursor: pointer; margin-right: 8px; }
    .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 10px; }
    .sim-card { position: relative; background: linear-gradient(155deg,#1e293b,#0f172a); border: 1px solid #334155; border-radius: 10px; padding: 28px 8px 26px; text-align: center; }
  </style>
</head>
<body>
  <div class="wrap">
    <h1>⚡ FC 27 Companion Enhancer（安裝與本地測試沙盒）</h1>
    <div class="panel">
      <button class="btn" id="copy-us">複製 Tampermonkey .user.js</button>
      <button class="btn" id="copy-bm">複製 Bookmarklet 書籤碼</button>
      <span id="msg" style="color:#34d399;font-size:13px;"></span>
    </div>
    <div class="panel">
      <h3>模擬卡池（點擊右側「⚡ FC27」打開工具箱測試一鍵 SBC）</h3>
      <div class="cards" id="sim-cards"></div>
    </div>
  </div>
  <script>window.__FC27_FORCE_MOCK__ = true;</script>
  <script>${escapeForScriptTag(minCode)}</script>
  <script>
    const usCode = ${JSON.stringify(userScriptCode)};
    const bmCode = ${JSON.stringify(bookmarklet)};
    document.getElementById('copy-us').onclick = () => navigator.clipboard.writeText(usCode).then(() => document.getElementById('msg').textContent = '已複製 Userscript!');
    document.getElementById('copy-bm').onclick = () => navigator.clipboard.writeText(bmCode).then(() => document.getElementById('msg').textContent = '已複製 Bookmarklet!');
    async function renderSim() {
      const api = window.__FC27_ENHANCER__;
      const list = await api.bridge.getAllInventory();
      const box = document.getElementById('sim-cards');
      box.innerHTML = '';
      list.slice(0, 18).forEach(item => {
        const el = document.createElement('div');
        el.className = 'sim-card';
        el.innerHTML = '<div style="font-size:20px;font-weight:900">' + item.rating + '</div><div style="font-size:11px;color:#94a3b8">' + item.preferredPosition + '</div><div style="font-size:12px;font-weight:700;margin-top:4px">' + item.name + '</div>';
        api.ui.decorateCard(el, item);
        box.appendChild(el);
      });
    }
    window.__FC27_ENHANCER_ON_CHANGE__ = renderSim;
    renderSim();
  </script>
</body>
</html>`;
  await writeFile(path.join(distDir, 'installer-sandbox.html'), html, 'utf8');

  const userKb = (Buffer.byteLength(userScriptCode, 'utf8') / 1024).toFixed(1);
  const minKb = (Buffer.byteLength(minCode, 'utf8') / 1024).toFixed(1);
  const bmKb = (Buffer.byteLength(bookmarklet, 'utf8') / 1024).toFixed(1);
  console.log(`Built v${VERSION} successfully:
  - dist/fc27-companion-enhancer.meta.js       (${(Buffer.byteLength(USERSCRIPT_HEADER, 'utf8') / 1024).toFixed(1)} KB)
  - dist/fc27-companion-enhancer.user.js       (${userKb} KB)
  - dist/fc27-companion-enhancer.min.js        (${minKb} KB)
  - dist/fc27-companion-enhancer.bookmarklet.txt (${bmKb} KB)
  - dist/installer-sandbox.html`);
}

build().catch((err) => {
  console.error(err);
  process.exit(1);
});
