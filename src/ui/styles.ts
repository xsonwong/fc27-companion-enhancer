export const PLUGIN_CSS = `
/* ─── FC 27 Companion Enhancer — Unified Native EA FC 27 Design System (v2.2.0) ─── */
:root {
  --fc-bg-0: #13161c;
  --fc-bg-1: #1c2028;
  --fc-bg-2: #222731;
  --fc-bg-3: #2a303c;
  --fc-bg-4: #333a49;
  --fc-glass: rgba(15, 18, 24, 0.86);
  --fc-glass-strong: rgba(15, 18, 24, 0.94);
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

/* ─── Card Overlay (Sleek Smoked-Glass EA Native, Low-Z Non-Bleeding) ──────── */
.fc27e-card-host {
  position: relative !important;
}

.fc27e-card-overlay {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 2;
  font-family: var(--fc-font);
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
  background: var(--fc-glass);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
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
  background: var(--fc-glass);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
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
  background: rgba(26, 17, 19, 0.92);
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
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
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

/* ─── Native EA Top Navigation Bar SBC Action Strip (Matches EA Header 1:1) ── */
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

/* ─── In-page Pack Results Quick Action Bar (Flat Native EA Dock) ──────────── */
.fc27e-inline-pack-bar {
  position: sticky;
  top: 0;
  z-index: 9990;
  isolation: isolate;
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
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  border: none;
  border-bottom: 1px solid var(--fc-border-strong);
  color: var(--fc-text-1);
  font-family: var(--fc-font);
  font-size: 11.5px;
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

/* ─── Floating Pill Dock (Fallback when EA Left-Nav absent) ────────────────── */
#fc27e-fab {
  position: fixed;
  right: 16px;
  bottom: 18px;
  z-index: 99980;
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

/* ─── Slide-over Drawer & Native Full-Page Workspace ───────────────────────── */
#fc27e-drawer {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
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

/* Sub-nav Tabs — matches EA FC 27 left-nav white active bar */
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
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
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

/* ─── Live Status Banner, Spinner & Indeterminate Progress ─────────────────── */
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

/* ─── Multi-Plan Selector Cards (Restrained EA Monochrome Style) ───────────── */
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

/* ─── Non-Common Rarity Badges (Smoked Glass Micro-Pill) ───────────────────── */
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
  background: var(--fc-glass);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
  border: 1px solid rgba(255, 255, 255, 0.14);
  color: var(--fc-text-1);
}
.fc27e-rarity-badge.is-inline {
  position: static;
  transform: none;
  height: auto;
  line-height: 13px;
  padding: 0 4px;
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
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

/* ─── Single-Player Swap Controls & Candidate Picker ───────────────────────── */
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

/* ─── Segmented Filter Toggle ──────────────────────────────────────────────── */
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

/* ─── SBC Hub Tile Verdict Badges (Smoked Glass + Subtle Semantic Accent) ──── */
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
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  color: var(--fc-text-1);
  border: 1px solid rgba(255, 255, 255, 0.13);
  border-left-width: 2.5px;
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

/* ─── Drawer SBC Value Verdict Card ────────────────────────────────────────── */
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

/* ─── Card Overlay Playable Positions Stack (Minimal Smoked Glass) ─────────── */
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
  background: var(--fc-glass);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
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

/* ─── SBC Community Rating Pill & Verdict Bar ──────────────────────────────── */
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

/* ─── EA Left Navigation Native Tab (Matches FC 27 Sidebar 1:1) ────────────── */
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

/* ─── Decimal Rating & Softban Guard Pills ─────────────────────────────────── */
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

/* ─── Native Inline SBC Workbench (Flush-Docked EA Panel Header) ───────────── */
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

/* ─── SBC Hub Native Filter & Sort Toolbar + Tile Actions ──────────────────── */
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

/* ─── Native Player Detail Action Bar (Flush-Docked EA Panel Section) ──────── */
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
