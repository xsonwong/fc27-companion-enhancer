export const PLUGIN_CSS = `
/* ─── FC 27 Companion Enhancer Styles ──────────────────────────────────────── */
.fc27e-card-host {
  position: relative !important;
  isolation: isolate;
}

.fc27e-card-overlay {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 10;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang HK", "Noto Sans TC", sans-serif;
}

.fc27e-meta-badge {
  position: absolute;
  top: 2px;
  left: 2px;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 5px;
  font-size: 10px;
  font-weight: 800;
  line-height: 18px;
  text-align: center;
  letter-spacing: 0.02em;
  white-space: nowrap;
  pointer-events: auto;
  cursor: help;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.45);
  color: #fff;
}
.fc27e-meta-badge.is-verified {
  border: 1px solid rgba(255, 255, 255, 0.55);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.55);
}
.fc27e-meta-s { background: linear-gradient(135deg, #f59e0b, #d97706); color: #111; }
.fc27e-meta-a { background: linear-gradient(135deg, #ec4899, #9333ea); }
.fc27e-meta-b { background: linear-gradient(135deg, #3b82f6, #0284c7); }
.fc27e-meta-c { background: linear-gradient(135deg, #10b981, #059669); }
.fc27e-meta-d { background: rgba(71, 85, 105, 0.9); }
.fc27e-meta-e { background: rgba(51, 65, 85, 0.85); color: #cbd5e1; }

.fc27e-lock-btn {
  position: absolute;
  top: 4px;
  right: 4px;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 6px;
  background: rgba(15, 23, 42, 0.68);
  color: #f8fafc;
  font-size: 11px;
  line-height: 20px;
  text-align: center;
  cursor: pointer;
  pointer-events: auto;
  transition: transform 0.12s ease, background 0.12s ease;
}
.fc27e-lock-btn:hover { transform: scale(1.08); background: rgba(15, 23, 42, 0.9); }
.fc27e-lock-btn.is-locked {
  background: rgba(239, 68, 68, 0.9);
  border-color: rgba(254, 202, 202, 0.8);
}

.fc27e-price-pill {
  position: absolute;
  bottom: 4px;
  left: 50%;
  transform: translateX(-50%);
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 5px;
  border-radius: 5px;
  background: rgba(10, 15, 28, 0.88);
  border: 1px solid rgba(255, 255, 255, 0.14);
  font-size: 10px;
  font-weight: 700;
  line-height: 14px;
  white-space: nowrap;
  pointer-events: auto;
  cursor: help;
  color: #fde047;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.45);
}
.fc27e-price-pill.is-precious {
  background: rgba(185, 28, 28, 0.94);
  border-color: rgba(252, 165, 165, 0.7);
  color: #fff;
}

.fc27e-ut-badge {
  font-size: 9px;
  font-weight: 800;
  padding: 0 4px;
  border-radius: 3px;
  letter-spacing: 0.01em;
}
.fc27e-ut-badge.is-ut {
  background: rgba(234, 88, 12, 0.92);
  color: #fff7ed;
  border: 1px solid rgba(253, 186, 116, 0.55);
}
.fc27e-ut-badge.is-trd {
  background: rgba(2, 132, 199, 0.92);
  color: #f0f9ff;
  border: 1px solid rgba(125, 211, 252, 0.55);
}
.fc27e-ut-badge.is-tl {
  background: rgba(217, 119, 6, 0.95);
  color: #fffbeb;
  border: 1px solid rgba(252, 211, 77, 0.7);
}
.fc27e-ut-badge.is-tl-dup {
  background: rgba(16, 185, 129, 0.92);
  color: #ecfdf5;
  border: 1px solid rgba(110, 231, 183, 0.7);
}

.fc27e-source-tag {
  font-size: 9px;
  font-weight: 800;
  padding: 0 3px;
  border-radius: 3px;
  color: #fff;
  background: #475569;
}
.fc27e-tag-ut { background: #334155; }
.fc27e-tag-trd { background: #0284c7; }
.fc27e-tag-sbc { background: #b45309; }
.fc27e-tag-obj { background: #2563eb; }
.fc27e-tag-sp { background: #7c3aed; }
.fc27e-tag-evo { background: #059669; }
.fc27e-tag-dup { background: #dc2626; }
.fc27e-tag-sto { background: #0d9488; }
.fc27e-tag-tl { background: #d97706; }
.fc27e-tag-holo { background: linear-gradient(90deg, #ec4899, #8b5cf6, #06b6d4); }

.fc27e-card-locked {
  box-shadow: 0 0 0 2px rgba(239, 68, 68, 0.85) !important;
}
.fc27e-card-holo {
  box-shadow: 0 0 0 1px rgba(168, 85, 247, 0.7), 0 0 10px rgba(56, 189, 248, 0.35);
}

/* ─── In-page SBC & Pack Results Quick Action Bars ─────────────────────────── */
.fc27e-inline-sbc-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 8px;
  margin: 6px 0;
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.92);
  border: 1px solid rgba(56, 189, 248, 0.32);
  color: #f8fafc;
  font-size: 12px;
}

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
  padding: 8px 10px;
  margin: 0 0 8px 0;
  border-radius: 10px;
  background: rgba(11, 17, 32, 0.96);
  backdrop-filter: blur(8px);
  border: 1px solid rgba(16, 185, 129, 0.48);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.5);
  color: #f8fafc;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang HK", "Noto Sans TC", sans-serif;
  font-size: 12px;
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
  font-weight: 800;
  color: #a7f3d0;
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(16, 185, 129, 0.16);
  border: 1px solid rgba(16, 185, 129, 0.35);
  white-space: nowrap;
}
.fc27e-inline-pack-bar [data-act="abort"] {
  display: none;
}
.fc27e-inline-pack-bar [data-act="abort"].is-visible {
  display: inline-flex;
}

/* ─── Floating Pill Dock ───────────────────────────────────────────────────── */
#fc27e-fab {
  position: fixed;
  right: 16px;
  bottom: 18px;
  z-index: 99980;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 10px 14px;
  border: 1px solid rgba(56, 189, 248, 0.55);
  border-radius: 999px;
  background: linear-gradient(135deg, #0f172a, #1e293b);
  color: #f8fafc;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang HK", "Noto Sans TC", sans-serif;
  font-size: 13px;
  font-weight: 700;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.42);
  cursor: pointer;
  user-select: none;
  touch-action: none;
  transition: transform 0.14s ease, box-shadow 0.14s ease;
}
#fc27e-fab:hover {
  transform: translateY(-2px);
  box-shadow: 0 12px 28px rgba(14, 165, 233, 0.35);
}
#fc27e-fab .fc27e-fab-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #f59e0b;
  box-shadow: 0 0 7px rgba(245, 158, 11, 0.75);
  transition: background 0.18s ease, box-shadow 0.18s ease;
}
#fc27e-fab.is-live .fc27e-fab-dot {
  background: #10b981;
  box-shadow: 0 0 7px rgba(16, 185, 129, 0.75);
}
#fc27e-fab.is-sandbox,
#fc27e-fab.is-disconnected {
  border-color: rgba(245, 158, 11, 0.65);
}
#fc27e-fab.is-sandbox .fc27e-fab-dot,
#fc27e-fab.is-disconnected .fc27e-fab-dot {
  background: #f59e0b;
  box-shadow: 0 0 7px rgba(245, 158, 11, 0.75);
}

/* ─── Slide-over Drawer ────────────────────────────────────────────────────── */
#fc27e-drawer {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: 99990;
  width: min(440px, 100vw);
  background: #0b1120;
  color: #e2e8f0;
  border-left: 1px solid rgba(148, 163, 184, 0.25);
  box-shadow: -12px 0 40px rgba(0, 0, 0, 0.55);
  display: flex;
  flex-direction: column;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang HK", "Noto Sans TC", sans-serif;
  font-size: 13px;
  transform: translateX(102%);
  transition: transform 0.2s ease;
}
#fc27e-drawer.is-open {
  transform: translateX(0);
}

.fc27e-drawer-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 14px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.2);
  background: #0f172a;
}
.fc27e-brand {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 800;
  font-size: 14px;
  color: #f8fafc;
}
.fc27e-mode-badge {
  font-size: 10px;
  font-weight: 700;
  padding: 2px 6px;
  border-radius: 999px;
  background: rgba(16, 185, 129, 0.18);
  color: #34d399;
  border: 1px solid rgba(16, 185, 129, 0.35);
}
.fc27e-mode-badge.is-mock {
  background: rgba(245, 158, 11, 0.18);
  color: #fbbf24;
  border-color: rgba(245, 158, 11, 0.35);
}
.fc27e-version-tag {
  font-size: 10px;
  font-weight: 700;
  padding: 1px 5px;
  border-radius: 999px;
  background: rgba(56, 189, 248, 0.14);
  color: #7dd3fc;
  border: 1px solid rgba(56, 189, 248, 0.32);
  font-variant-numeric: tabular-nums;
}

.fc27e-tabs {
  display: flex;
  overflow-x: auto;
  border-bottom: 1px solid rgba(148, 163, 184, 0.2);
  background: #0f172a;
  scrollbar-width: none;
}
.fc27e-tabs::-webkit-scrollbar { display: none; }
.fc27e-tab-btn {
  flex: 0 0 auto;
  padding: 10px 12px;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: #94a3b8;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}
.fc27e-tab-btn.is-active {
  color: #38bdf8;
  border-bottom-color: #38bdf8;
}

.fc27e-drawer-body {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.fc27e-card {
  background: #111a2e;
  border: 1px solid rgba(148, 163, 184, 0.18);
  border-radius: 10px;
  padding: 10px 12px;
}
.fc27e-card-title {
  font-size: 12px;
  font-weight: 800;
  color: #f8fafc;
  margin-bottom: 6px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.fc27e-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 7px 11px;
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.28);
  background: #1e293b;
  color: #f8fafc;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  transition: opacity 0.12s ease, background 0.12s ease;
}
.fc27e-btn:hover { background: #334155; }
.fc27e-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.fc27e-btn-primary {
  background: linear-gradient(135deg, #0284c7, #0ea5e9);
  border-color: rgba(125, 211, 252, 0.5);
  color: #fff;
}
.fc27e-btn-primary:hover { background: linear-gradient(135deg, #0369a1, #0284c7); }
.fc27e-btn-success {
  background: linear-gradient(135deg, #059669, #10b981);
  border-color: rgba(110, 231, 183, 0.5);
  color: #fff;
}
.fc27e-btn-danger {
  background: rgba(185, 28, 28, 0.85);
  border-color: rgba(252, 165, 165, 0.4);
  color: #fff;
}
.fc27e-btn-sm { padding: 4px 8px; font-size: 11px; border-radius: 6px; }

.fc27e-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.fc27e-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.fc27e-grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }

.fc27e-stat {
  background: #0b1120;
  border: 1px solid rgba(148, 163, 184, 0.16);
  border-radius: 8px;
  padding: 6px 8px;
  text-align: center;
}
.fc27e-stat-val { font-size: 15px; font-weight: 800; color: #f8fafc; font-variant-numeric: tabular-nums; }
.fc27e-stat-lbl { font-size: 10px; color: #94a3b8; margin-top: 2px; }

.fc27e-input, .fc27e-select, .fc27e-textarea {
  width: 100%;
  background: #0b1120;
  color: #f8fafc;
  border: 1px solid rgba(148, 163, 184, 0.3);
  border-radius: 7px;
  padding: 6px 8px;
  font-size: 12px;
  box-sizing: border-box;
}

.fc27e-toggle-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 0;
  border-bottom: 1px solid rgba(148, 163, 184, 0.1);
  font-size: 12px;
}
.fc27e-toggle-row:last-child { border-bottom: none; }

.fc27e-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 700;
  background: rgba(148, 163, 184, 0.16);
  color: #cbd5e1;
}
.fc27e-chip.is-pass { background: rgba(16, 185, 129, 0.18); color: #34d399; }
.fc27e-chip.is-fail { background: rgba(239, 68, 68, 0.18); color: #f87171; }

.fc27e-player-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 8px;
  background: #0b1120;
  border: 1px solid rgba(148, 163, 184, 0.14);
  font-size: 12px;
}
.fc27e-player-row + .fc27e-player-row { margin-top: 5px; }

.fc27e-toast {
  position: fixed;
  left: 50%;
  bottom: 72px;
  transform: translateX(-50%);
  z-index: 99999;
  padding: 8px 14px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.96);
  border: 1px solid rgba(56, 189, 248, 0.45);
  color: #f8fafc;
  font-size: 12px;
  font-weight: 700;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
  pointer-events: none;
  max-width: 90vw;
  text-align: center;
}
.fc27e-toast.is-success { border-color: rgba(16, 185, 129, 0.7); color: #6ee7b7; }
.fc27e-toast.is-error { border-color: rgba(239, 68, 68, 0.7); color: #fca5a5; }
.fc27e-toast.is-warning { border-color: rgba(245, 158, 11, 0.7); color: #fde68a; }

.fc27e-bar-track {
  height: 8px;
  border-radius: 999px;
  background: #1e293b;
  overflow: hidden;
}
.fc27e-bar-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #0ea5e9, #10b981);
  transition: width 0.25s ease;
}

.fc27e-table { width: 100%; border-collapse: collapse; font-size: 11px; }
.fc27e-table th, .fc27e-table td {
  padding: 4px 5px;
  text-align: right;
  border-bottom: 1px solid rgba(148, 163, 184, 0.14);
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
  width: 13px;
  height: 13px;
  border: 2px solid rgba(56, 189, 248, 0.25);
  border-top-color: #38bdf8;
  border-radius: 50%;
  animation: fc27e-spin 0.7s linear infinite;
  flex-shrink: 0;
}

#fc27e-live-status {
  display: none;
  flex-direction: column;
  gap: 6px;
  padding: 9px 14px;
  background: rgba(14, 165, 233, 0.12);
  border-bottom: 1px solid rgba(56, 189, 248, 0.3);
  color: #e0f2fe;
  font-size: 12px;
}
#fc27e-live-status.is-visible { display: flex; }
#fc27e-live-status.is-done {
  background: rgba(16, 185, 129, 0.12);
  border-bottom-color: rgba(16, 185, 129, 0.35);
  color: #d1fae5;
}
#fc27e-live-status.is-warning {
  background: rgba(245, 158, 11, 0.14);
  border-bottom-color: rgba(245, 158, 11, 0.4);
  color: #fef3c7;
}
#fc27e-live-status.is-error {
  background: rgba(239, 68, 68, 0.15);
  border-bottom-color: rgba(239, 68, 68, 0.4);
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
  font-weight: 700;
}
.fc27e-live-status-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.fc27e-live-status-time {
  font-size: 11px;
  color: #94a3b8;
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}
.fc27e-live-stage {
  font-size: 10px;
  font-weight: 800;
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(56, 189, 248, 0.22);
  color: #7dd3fc;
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
  padding: 3px 9px;
  border-radius: 999px;
  background: rgba(14, 165, 233, 0.18);
  border: 1px solid rgba(56, 189, 248, 0.4);
  color: #bae6fd;
  font-size: 11px;
  font-weight: 700;
}
.fc27e-inline-status.is-visible { display: inline-flex; }

#fc27e-fab.is-busy {
  border-color: rgba(250, 204, 21, 0.75);
  box-shadow: 0 8px 24px rgba(14, 165, 233, 0.45);
}
#fc27e-fab.is-busy .fc27e-fab-dot {
  background: #38bdf8;
  animation: fc27e-pulse 0.8s ease-in-out infinite;
}

.fc27e-toast.is-loading {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border-color: rgba(56, 189, 248, 0.7);
  color: #e0f2fe;
}

/* ─── Multi-Plan Selector Cards ────────────────────────────────────────────── */
.fc27e-plan-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 7px;
}
.fc27e-plan-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 9px;
  border-radius: 9px;
  border: 1px solid rgba(148, 163, 184, 0.22);
  background: #0b1120;
  color: #e2e8f0;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.14s ease, background 0.14s ease, transform 0.1s ease;
}
.fc27e-plan-card:hover {
  border-color: rgba(56, 189, 248, 0.65);
  background: #132038;
}
.fc27e-plan-card.is-selected {
  border-color: #38bdf8;
  background: rgba(14, 165, 233, 0.16);
  box-shadow: 0 0 0 1px rgba(56, 189, 248, 0.45);
}
.fc27e-plan-card.is-featured {
  grid-column: 1 / -1;
}
.fc27e-plan-card.is-failed {
  opacity: 0.62;
}
.fc27e-plan-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  font-size: 11px;
  font-weight: 800;
}
.fc27e-plan-metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  font-size: 10px;
  color: #94a3b8;
  font-variant-numeric: tabular-nums;
}
.fc27e-plan-metrics strong { color: #f8fafc; }

/* ─── Non-Common Rarity Badges (Card Overlay & Drawer Rows) ────────────────── */
.fc27e-rarity-badge {
  position: absolute;
  top: 2px;
  left: 50%;
  transform: translateX(-50%);
  padding: 0 4px;
  height: 15px;
  line-height: 15px;
  border-radius: 4px;
  font-size: 9px;
  font-weight: 900;
  letter-spacing: 0.02em;
  white-space: nowrap;
  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.55);
  border: 1px solid rgba(255, 255, 255, 0.25);
}
.fc27e-rarity-badge.is-inline {
  position: static;
  transform: none;
  height: auto;
  line-height: 13px;
  padding: 1px 4px;
  box-shadow: none;
}
.fc27e-rarity-badge.is-rare {
  background: linear-gradient(135deg, #ca8a04, #eab308);
  color: #111827;
  border-color: rgba(254, 240, 138, 0.8);
}
.fc27e-rarity-badge.is-totw {
  background: linear-gradient(135deg, #09090b, #27272a);
  color: #fde047;
  border-color: rgba(250, 204, 21, 0.85);
}
.fc27e-rarity-badge.is-icon {
  background: linear-gradient(135deg, #fef3c7, #f5d08a);
  color: #451a03;
  border-color: rgba(217, 119, 6, 0.85);
}
.fc27e-rarity-badge.is-hero {
  background: linear-gradient(135deg, #06b6d4, #6366f1);
  color: #fff;
  border-color: rgba(165, 243, 252, 0.75);
}
.fc27e-rarity-badge.is-special {
  background: linear-gradient(135deg, #a855f7, #ec4899);
  color: #fff;
  border-color: rgba(244, 114, 182, 0.75);
}

/* ─── Single-Player Swap Controls & Candidate Picker ───────────────────────── */
.fc27e-swap-btn {
  padding: 2px 6px;
  border-radius: 5px;
  border: 1px solid rgba(56, 189, 248, 0.45);
  background: rgba(14, 165, 233, 0.16);
  color: #bae6fd;
  font-size: 10px;
  font-weight: 700;
  line-height: 14px;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.12s ease, border-color 0.12s ease;
}
.fc27e-swap-btn:hover {
  background: rgba(14, 165, 233, 0.32);
  border-color: rgba(56, 189, 248, 0.85);
  color: #fff;
}
.fc27e-swap-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.fc27e-swap-btn.is-active {
  background: #0284c7;
  color: #fff;
  border-color: #38bdf8;
}

.fc27e-swap-picker {
  margin: 4px 0 8px 0;
  padding: 6px;
  border-radius: 8px;
  background: #080e1c;
  border: 1px solid rgba(56, 189, 248, 0.35);
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.fc27e-swap-picker-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 10px;
  color: #94a3b8;
  padding: 0 2px 2px;
}
.fc27e-swap-option {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 5px 7px;
  border-radius: 6px;
  border: 1px solid rgba(148, 163, 184, 0.18);
  background: #0f172a;
  color: #e2e8f0;
  font-size: 11px;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.12s ease, background 0.12s ease;
}
.fc27e-swap-option:hover {
  border-color: #38bdf8;
  background: #172554;
}

/* ─── Segmented Filter Toggle (Fodder Rarity Mode) ─────────────────────────── */
.fc27e-seg-toggle {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
  padding: 3px;
  border-radius: 8px;
  background: #080e1c;
  border: 1px solid rgba(148, 163, 184, 0.2);
  margin-bottom: 8px;
}
.fc27e-seg-btn {
  padding: 5px 6px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: #94a3b8;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease;
}
.fc27e-seg-btn:hover {
  color: #e2e8f0;
  background: rgba(56, 189, 248, 0.08);
}
.fc27e-seg-btn.is-active {
  background: rgba(14, 165, 233, 0.22);
  border-color: rgba(56, 189, 248, 0.55);
  color: #e0f2fe;
}

/* ─── SBC Hub Tile Verdict Badges (UTSBCSetTileView) ───────────────────────── */
.fc27e-sbc-tile-host {
  position: relative !important;
}
.fc27e-sbc-tile-badge {
  position: absolute;
  top: 6px;
  right: 6px;
  z-index: 12;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: 999px;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang HK", "Noto Sans TC", sans-serif;
  font-size: 11px;
  font-weight: 800;
  line-height: 16px;
  letter-spacing: 0.01em;
  white-space: nowrap;
  cursor: help;
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.55);
  border: 1px solid rgba(255, 255, 255, 0.24);
  backdrop-filter: blur(4px);
}
.fc27e-sbc-tile-sub {
  font-size: 9px;
  font-weight: 800;
  padding: 0 4px;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.34);
  color: inherit;
}

/* Shared 5-tier verdict color themes */
.fc27e-sbc-tile-badge.is-must_do,
.fc27e-verdict-pill.is-must_do {
  background: linear-gradient(135deg, #059669, #10b981);
  color: #ecfdf5;
  border-color: rgba(110, 231, 183, 0.75);
}
.fc27e-sbc-tile-badge.is-worth_it,
.fc27e-verdict-pill.is-worth_it {
  background: linear-gradient(135deg, #0284c7, #0ea5e9);
  color: #f0f9ff;
  border-color: rgba(125, 211, 252, 0.72);
}
.fc27e-sbc-tile-badge.is-gamble,
.fc27e-verdict-pill.is-gamble {
  background: linear-gradient(135deg, #7c3aed, #db2777);
  color: #fdf4ff;
  border-color: rgba(244, 114, 182, 0.72);
}
.fc27e-sbc-tile-badge.is-situational,
.fc27e-verdict-pill.is-situational {
  background: rgba(51, 65, 85, 0.95);
  color: #fde68a;
  border-color: rgba(251, 191, 36, 0.55);
}
.fc27e-sbc-tile-badge.is-skip,
.fc27e-verdict-pill.is-skip {
  background: rgba(153, 27, 27, 0.95);
  color: #fee2e2;
  border-color: rgba(252, 165, 165, 0.65);
}

/* ─── Drawer SBC Value Verdict Card ────────────────────────────────────────── */
.fc27e-verdict-card {
  border-left-width: 3px;
}
.fc27e-verdict-card.is-must_do { border-left-color: #10b981; }
.fc27e-verdict-card.is-worth_it { border-left-color: #0ea5e9; }
.fc27e-verdict-card.is-gamble { border-left-color: #c026d3; }
.fc27e-verdict-card.is-situational { border-left-color: #f59e0b; }
.fc27e-verdict-card.is-skip { border-left-color: #ef4444; }

.fc27e-verdict-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 7px;
}
.fc27e-verdict-head-main {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  font-size: 12px;
  font-weight: 700;
  color: #f8fafc;
}
.fc27e-verdict-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  font-size: 11px;
  font-weight: 800;
  white-space: nowrap;
  flex-shrink: 0;
}
.fc27e-verdict-score {
  font-size: 12px;
  font-weight: 800;
  color: #38bdf8;
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}
.fc27e-verdict-metrics {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
  margin-bottom: 7px;
}
.fc27e-stat-val.is-free {
  color: #34d399;
}
.fc27e-verdict-reward {
  font-size: 11px;
  color: #cbd5e1;
  margin-bottom: 6px;
  line-height: 1.4;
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
  color: #cbd5e1;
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
  padding: 6px 8px;
  border-radius: 7px;
  border: 1px solid rgba(56, 189, 248, 0.35);
  background: rgba(15, 23, 42, 0.9);
  color: #bae6fd;
  font-size: 11px;
  font-weight: 700;
  text-decoration: none;
  transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}
.fc27e-ext-link:hover {
  background: rgba(14, 165, 233, 0.22);
  border-color: rgba(56, 189, 248, 0.75);
  color: #fff;
}

/* ─── Card Overlay Playable Positions Stack (v1.5.0) ───────────────────────── */
.fc27e-pos-stack {
  position: absolute;
  top: 28px;
  right: 3px;
  z-index: 5;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  pointer-events: auto;
  cursor: help;
}
.fc27e-pos-chip {
  display: inline-block;
  padding: 0 3.5px;
  border-radius: 3px;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  font-size: 8.5px;
  font-weight: 800;
  line-height: 12px;
  letter-spacing: 0.02em;
  background: rgba(15, 23, 42, 0.9);
  color: #e2e8f0;
  border: 1px solid rgba(148, 163, 184, 0.5);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.55);
  white-space: nowrap;
}
.fc27e-pos-chip.is-primary {
  background: rgba(2, 132, 199, 0.94);
  color: #f0f9ff;
  border-color: rgba(125, 211, 252, 0.85);
}
.fc27e-pos-chip.is-more {
  background: rgba(51, 65, 85, 0.94);
  color: #fde68a;
  border-color: rgba(251, 191, 36, 0.65);
}
.fc27e-pos-inline {
  font-size: 10px;
  font-weight: 700;
  color: #7dd3fc;
  margin-left: 3px;
}

/* ─── SBC Community Rating Pill & Verdict Bar (v1.5.0) ─────────────────────── */
.fc27e-sbc-comm-pill {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 0 5px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 800;
  line-height: 15px;
  font-variant-numeric: tabular-nums;
  border: 1px solid rgba(255, 255, 255, 0.25);
}
.fc27e-sbc-comm-pill.is-high {
  background: rgba(6, 78, 59, 0.95);
  color: #6ee7b7;
  border-color: rgba(52, 211, 153, 0.72);
}
.fc27e-sbc-comm-pill.is-mid {
  background: rgba(120, 53, 15, 0.95);
  color: #fde68a;
  border-color: rgba(251, 191, 36, 0.68);
}
.fc27e-sbc-comm-pill.is-low {
  background: rgba(127, 29, 29, 0.95);
  color: #fecaca;
  border-color: rgba(248, 113, 113, 0.72);
}

.fc27e-comm-box {
  margin-bottom: 7px;
  padding: 7px 9px;
  border-radius: 8px;
  background: #0b1120;
  border: 1px solid rgba(148, 163, 184, 0.2);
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
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.fc27e-comm-pct.is-high { color: #34d399; }
.fc27e-comm-pct.is-mid { color: #fbbf24; }
.fc27e-comm-pct.is-low { color: #f87171; }
.fc27e-comm-votes {
  font-size: 10px;
  color: #94a3b8;
  font-variant-numeric: tabular-nums;
}
.fc27e-comm-bar-track {
  height: 6px;
  border-radius: 999px;
  background: rgba(239, 68, 68, 0.45);
  overflow: hidden;
}
.fc27e-comm-bar-up {
  height: 100%;
  border-radius: 999px 0 0 999px;
  background: linear-gradient(90deg, #059669, #34d399);
  transition: width 0.25s ease;
}

/* ─── v2.0.0 FUT.to Minimalist Card Polish ─────────────────────────────────── */
.fc27e-meta-badge,
.fc27e-price-pill,
.fc27e-pos-chip {
  backdrop-filter: blur(4px);
}
.fc27e-lock-btn {
  opacity: 0.72;
}
.fc27e-card-host:hover .fc27e-lock-btn,
.fc27e-lock-btn.is-locked {
  opacity: 1;
}

/* ─── v2.0.0 EA Left Navigation Native Tab (FUT.to Full-Workspace Mode) ────── */
.fc27e-nav-btn {
  position: relative;
  display: flex !important;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  width: 100%;
  min-height: 58px;
  padding: 8px 4px;
  border: none;
  border-left: 3px solid transparent;
  background: transparent;
  color: #cbd5e1;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang HK", "Noto Sans TC", sans-serif;
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.03em;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}
.fc27e-nav-btn:hover {
  background: rgba(56, 189, 248, 0.12);
  color: #f8fafc;
}
.fc27e-nav-btn.is-active {
  background: rgba(14, 165, 233, 0.2);
  color: #38bdf8;
  border-left-color: #38bdf8;
}
.fc27e-nav-icon {
  position: relative;
  font-size: 17px;
  line-height: 1;
}
.fc27e-nav-dot {
  position: absolute;
  top: -2px;
  right: -7px;
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: #f59e0b;
  box-shadow: 0 0 6px rgba(245, 158, 11, 0.75);
}
.fc27e-nav-btn.is-live .fc27e-nav-dot {
  background: #22c55e;
  box-shadow: 0 0 6px rgba(34, 197, 94, 0.85);
}

#fc27e-fab.is-backup {
  padding: 5px 10px;
  font-size: 11px;
  opacity: 0.72;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.35);
}
#fc27e-fab.is-backup:hover {
  opacity: 1;
}

#fc27e-drawer.is-native-workspace {
  left: var(--fc27e-nav-offset, 76px);
  right: 0;
  width: auto;
  max-width: none;
  border-left: 1px solid rgba(56, 189, 248, 0.28);
  background: rgba(11, 17, 32, 0.98);
  backdrop-filter: blur(8px);
}
#fc27e-drawer.is-native-workspace .fc27e-drawer-body {
  max-width: 1140px;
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

/* ─── v2.0.0 Decimal Rating & Softban Guard Pills ──────────────────────────── */
.fc27e-decimal-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(14, 165, 233, 0.16);
  border: 1px solid rgba(56, 189, 248, 0.45);
  color: #e0f2fe;
  font-size: 11px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.fc27e-decimal-pill small {
  font-size: 10px;
  font-weight: 700;
  color: #7dd3fc;
}
.fc27e-softban-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  cursor: help;
}
.fc27e-softban-pill.is-safe {
  background: rgba(16, 185, 129, 0.16);
  border: 1px solid rgba(52, 211, 153, 0.45);
  color: #6ee7b7;
}
.fc27e-softban-pill.is-caution {
  background: rgba(245, 158, 11, 0.18);
  border: 1px solid rgba(251, 191, 36, 0.55);
  color: #fde68a;
}
.fc27e-softban-pill.is-danger {
  background: rgba(239, 68, 68, 0.22);
  border: 1px solid rgba(248, 113, 113, 0.72);
  color: #fecaca;
}

/* ─── v2.0.0 Upgraded Inline SBC Workbench ─────────────────────────────────── */
.fc27e-inline-sbc-bar {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  margin-bottom: 8px;
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.92);
  border: 1px solid rgba(56, 189, 248, 0.32);
  backdrop-filter: blur(6px);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang HK", "Noto Sans TC", sans-serif;
}
.fc27e-inline-sbc-top,
.fc27e-inline-sbc-actions,
.fc27e-inline-plans {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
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
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid rgba(148, 163, 184, 0.3);
  background: #0b1120;
  color: #cbd5e1;
  font-size: 10px;
  font-weight: 700;
  cursor: pointer;
  transition: border-color 0.12s ease, background 0.12s ease;
}
.fc27e-inline-plan-chip:hover {
  border-color: rgba(56, 189, 248, 0.65);
  color: #f8fafc;
}
.fc27e-inline-plan-chip.is-selected {
  background: rgba(14, 165, 233, 0.24);
  border-color: #38bdf8;
  color: #e0f2fe;
}
.fc27e-inline-bind-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-top: 4px;
  border-top: 1px solid rgba(148, 163, 184, 0.16);
  font-size: 11px;
  color: #cbd5e1;
}

/* ─── v2.0.0 SBC Hub Native Filter & Sort Toolbar + Tile Actions ───────────── */
.fc27e-sbc-hub-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 8px 10px;
  margin: 0 0 10px 0;
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.92);
  border: 1px solid rgba(56, 189, 248, 0.3);
  backdrop-filter: blur(6px);
  color: #e2e8f0;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang HK", "Noto Sans TC", sans-serif;
  font-size: 11px;
  z-index: 20;
  grid-column: 1 / -1;
  width: 100%;
  box-sizing: border-box;
}
.fc27e-hub-search {
  flex: 1 1 150px;
  min-width: 120px;
  max-width: 240px;
  padding: 5px 8px;
  border-radius: 7px;
  border: 1px solid rgba(148, 163, 184, 0.35);
  background: #0b1120;
  color: #f8fafc;
  font-size: 11px;
}
.fc27e-hub-chip {
  padding: 4px 8px;
  border-radius: 999px;
  border: 1px solid rgba(148, 163, 184, 0.32);
  background: #0b1120;
  color: #cbd5e1;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}
.fc27e-hub-chip:hover {
  border-color: rgba(56, 189, 248, 0.65);
  color: #fff;
}
.fc27e-hub-chip.is-active {
  background: rgba(14, 165, 233, 0.25);
  border-color: #38bdf8;
  color: #e0f2fe;
}
.fc27e-hub-sort {
  padding: 4px 8px;
  border-radius: 7px;
  border: 1px solid rgba(148, 163, 184, 0.35);
  background: #0b1120;
  color: #f8fafc;
  font-size: 11px;
  font-weight: 600;
}
.fc27e-tile-act {
  border: none;
  background: rgba(0, 0, 0, 0.32);
  color: inherit;
  border-radius: 4px;
  padding: 0 4px;
  font-size: 10px;
  line-height: 15px;
  cursor: pointer;
  pointer-events: auto;
  transition: transform 0.1s ease, background 0.12s ease;
}
.fc27e-tile-act:hover {
  background: rgba(0, 0, 0, 0.6);
  transform: scale(1.08);
}
.fc27e-tile-act.is-fav {
  background: rgba(245, 158, 11, 0.9);
  color: #111827;
}
.fc27e-sbc-tile-host.fc27e-tile-fav {
  box-shadow: 0 0 0 2px rgba(251, 191, 36, 0.72) !important;
}
.fc27e-sbc-tile-host.fc27e-tile-hidden {
  display: none !important;
}
.fc27e-sbc-tile-host.fc27e-tile-is-hidden-marked {
  opacity: 0.48;
}

/* ─── v2.0.0 FUT.to Native Player Detail Bar ───────────────────────────────── */
.fc27e-detail-bar {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 9px 10px;
  margin-bottom: 8px;
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.94);
  border: 1px solid rgba(56, 189, 248, 0.34);
  color: #f8fafc;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang HK", "Noto Sans TC", sans-serif;
  font-size: 11px;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35);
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
  border-radius: 5px;
  font-size: 10px;
  font-weight: 800;
  color: #fff;
}
.fc27e-detail-pos {
  font-size: 11px;
  font-weight: 800;
  color: #7dd3fc;
}
.fc27e-detail-role {
  font-size: 10px;
  color: #cbd5e1;
  background: rgba(148, 163, 184, 0.16);
  padding: 1px 6px;
  border-radius: 4px;
}
.fc27e-detail-lock {
  padding: 2px 7px;
  border-radius: 6px;
  border: 1px solid rgba(148, 163, 184, 0.38);
  background: rgba(30, 41, 59, 0.9);
  color: #e2e8f0;
  font-size: 10px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}
.fc27e-detail-lock.is-locked {
  background: rgba(220, 38, 38, 0.9);
  border-color: rgba(254, 202, 202, 0.75);
  color: #fff;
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
  border-radius: 6px;
  background: #0b1120;
  border: 1px solid rgba(148, 163, 184, 0.22);
  color: #e2e8f0;
  font-size: 10px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.fc27e-detail-chip small {
  color: #94a3b8;
  font-weight: 600;
}
.fc27e-detail-chip.is-warn {
  border-color: rgba(251, 191, 36, 0.55);
  color: #fde68a;
}
.fc27e-detail-chip.is-accent {
  border-color: rgba(56, 189, 248, 0.55);
  color: #7dd3fc;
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
  gap: 3px;
  padding: 4px 6px;
  border-radius: 6px;
  border: 1px solid rgba(56, 189, 248, 0.35);
  background: rgba(11, 17, 32, 0.9);
  color: #bae6fd;
  font-size: 10px;
  font-weight: 700;
  text-decoration: none;
}
.fc27e-detail-link:hover {
  background: rgba(14, 165, 233, 0.22);
  border-color: rgba(56, 189, 248, 0.8);
  color: #fff;
}

.fc27e-recipe-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 5px;
  background: rgba(14, 165, 233, 0.16);
  border: 1px solid rgba(56, 189, 248, 0.4);
  color: #7dd3fc;
  font-size: 10px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
`;
