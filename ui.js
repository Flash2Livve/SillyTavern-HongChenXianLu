/**
 * 《问仙玉牒》v2.0.0 · 独立扩展主界面
 *
 * 双模式自适应：
 * - 配套精简卡（writable === true）：完整承载「天机玉牒（6大页全功能）」+「九州 2.5D 舆图（桌面宽屏）」+
 *   「写入成功发送失败仅补发」全局兜底条。关闭即销毁面板释放全部动画与监听。
 * - 旧版 1.2.1 独立卡 / 手动绑定普通卡（writable === false）：自动保持优雅只读保护（「修士命卷」+「红尘名册」），
 *   绝不与旧卡双结算，同时完整继承 0.1.1 全部边界修复与回归保障。
 */
const HCX_EXT_VERSION = '2.0.23';
const HCX_GITHUB_REPO = 'https://github.com/Flash2Livve/SillyTavern-HongChenXianLu';
const HCX_REMOTE_MANIFEST = 'https://raw.githubusercontent.com/Flash2Livve/SillyTavern-HongChenXianLu/main/manifest.json';
const HCX_REMOTE_COMMIT = 'https://api.github.com/repos/Flash2Livve/SillyTavern-HongChenXianLu/commits/main';

function compareSemver(a, b) {
  const pa = String(a || '0').replace(/^v/i, '').split('.').map(x => parseInt(x, 10) || 0);
  const pb = String(b || '0').replace(/^v/i, '').split('.').map(x => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d;
  }
  return 0;
}


import { mountPanelHost } from './core/panel_host.js';
import { detectRuntimeEnv, recordBootTrace } from './core/runtime_guard.js';

function esc(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtNum(val) {
  if (val === 0) return '0';
  if (val === null || val === undefined) return '未记录';
  return String(val);
}

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

function rectsOverlap(a, b, pad = 8) {
  return !(
    a.left + a.width + pad <= b.left ||
    a.left >= b.left + b.width + pad ||
    a.top + a.height + pad <= b.top ||
    a.top >= b.top + b.height + pad
  );
}

const OTHER_FLOATER_SELECTOR = [
  '.em-launcher',
  '.em-phone-fab',
  '#fate-phone-container',
  '[id*="em-launcher"]',
  '[id*="esports-launcher"]',
  '.drawer-toggle-floating',
].join(', ');

export class WenxianYudieUI {
  constructor({
    bridge,
    assets = null,
    diagnostics = null,
    mountRoot = document.body,
    getModuleSwitches = null,
    getSafeBootFlags = null,
    getTextOnlyMode = null,
    getDiagnosticsSnapshot = null,
    onToggleModule = null,
    onToggleSafeBoot = null,
    onToggleTextOnly = null,
    onManualScanFloors = null,
    onClearBootTrace = null,
    onRequestRefresh,
    onUnbindManual,
    onThemeOrLiteChange,
    onStateMutated,
    onJumpToOpening = null,
  }) {
    this.bridge = bridge;
    this.assets = assets;
    this.diagnostics = diagnostics;
    this.mountRoot = mountRoot;
    this.getModuleSwitches = getModuleSwitches;
    this.getSafeBootFlags = getSafeBootFlags;
    this.getTextOnlyMode = getTextOnlyMode;
    this.getDiagnosticsSnapshot = getDiagnosticsSnapshot;
    this.onToggleModule = onToggleModule;
    this.onToggleSafeBoot = onToggleSafeBoot;
    this.onToggleTextOnly = onToggleTextOnly;
    this.onManualScanFloors = onManualScanFloors;
    this.onClearBootTrace = onClearBootTrace;
    this.onRequestRefresh = onRequestRefresh;
    this.onUnbindManual = onUnbindManual;
    this.onThemeOrLiteChange = onThemeOrLiteChange;
    this.onStateMutated = onStateMutated;
    this.onJumpToOpening = onJumpToOpening;

    const prefs = this.bridge.readPrefs();
    this.fontSize = ['small','large','xl'].includes(prefs.fontSize) ? prefs.fontSize : 'normal';
    this.pendantStyle = prefs.pendantStyle === 'full' ? 'full' : 'mini';
    const env = detectRuntimeEnv();

    this.theme = prefs.theme === 'paper' ? 'paper' : 'jade';
    this.lite = prefs.lite === undefined ? env.defaultLite : Boolean(prefs.lite);
    this.textOnlyMode = Boolean(getTextOnlyMode ? getTextOnlyMode() : prefs.textOnlyNoImages);
    this.diagOpen = false;
    this.wideDesktop = Boolean(prefs.wideDesktop);
    this.pendantSide = prefs.side === 'left' ? 'left' : 'right';
    this.pendantTopRatio =
      typeof prefs.topRatio === 'number' && Number.isFinite(prefs.topRatio)
        ? clamp(prefs.topRatio, 0.12, 0.78)
        : 0.56;
    this.winPos =
      typeof prefs.winX === 'number' &&
      Number.isFinite(prefs.winX) &&
      typeof prefs.winY === 'number' &&
      Number.isFinite(prefs.winY)
        ? { x: prefs.winX, y: prefs.winY }
        : null;
    this.winSize =
      typeof prefs.winW === 'number' &&
      Number.isFinite(prefs.winW) &&
      typeof prefs.winH === 'number' &&
      Number.isFinite(prefs.winH)
        ? { w: prefs.winW, h: prefs.winH }
        : null;
    this.pendantPos =
      typeof prefs.pendantX === 'number' &&
      Number.isFinite(prefs.pendantX) &&
      typeof prefs.pendantY === 'number' &&
      Number.isFinite(prefs.pendantY)
        ? { x: prefs.pendantX, y: prefs.pendantY }
        : null;
    this.pendantAnchor = null;

    this.mounted = false;
    this.active = false;
    this.openState = false;

    // 配套卡模式视图：'terminal' | 'map'；旧卡只读模式视图：'profile' | 'roster'
    this.companionTab = 'terminal';
    this.lastStatusPage =
      Number.isInteger(prefs.lastStatusPage) && prefs.lastStatusPage >= 0 && prefs.lastStatusPage <= 5
        ? prefs.lastStatusPage
        : 0;
    this.tab = 'profile';
    this.rosterGroup = 'companions';
    this.presenceFilter = 'all';
    this.searchQuery = '';
    this.selectedPersonId = null;
    this.savedRosterScrollTop = 0;
    this.expandedTalentName = null;
    this.headArtApplied = false;

    this.drawerHostHandle = null;
    this.drawerMountToken = 0;
    this.mountingCompanionKey = null;
    this.pendingDrawerRefresh = false;

    this.state = {
      status: 'idle',
      message: '',
      view: null,
      cardInfo: null,
    };

    this.rootEl = null;
    this.pendantEl = null;
    this.pendantDotEl = null;
    this.backdropEl = null;
    this.panelEl = null;
    this.tabsEl = null;
    this.resendBarEl = null;
    this.scrollEl = null;
    this.subEl = null;
    this.themeBtnEl = null;
    this.liteBtnEl = null;
    this.wideBtnEl = null;
    this.footStatusEl = null;

    this.dragState = null;
    this.panelDragState = null;
    this.panelResizeState = null;
    this.resizeHandleEl = null;
    this.headEl = null;
    this.suppressClickUntil = 0;
    this.repositionTimer = null;
    this.viewportTimer = null;
    this.lastVvHeight = '';
    this.lastVvTop = '';
    this.cleanups = [];
  }

  isCompanionWritable() {
    return Boolean(this.state.cardInfo?.writable && this.state.cardInfo?.mode === 'companion_v2');
  }

  mount() {
    if (this.mounted) return;
    const existing = document.getElementById('hcx-jade-root');
    if (existing) existing.remove();

    const root = document.createElement('div');
    root.id = 'hcx-jade-root';
    root.className = 'hcx-fine';
    root.dataset.fontSize = this.fontSize;
    root.dataset.pendantStyle = this.pendantStyle;
    root.setAttribute('data-theme', this.theme);
    root.setAttribute('data-lite', this.lite ? '1' : '0');
    if (this.textOnlyMode) root.setAttribute('data-text-only', '1');

    root.innerHTML =
      `<button type="button" class="hcx-pendant is-hidden" aria-label="展开问仙玉牒" title="点击从当前位置展开问仙玉牒 v2.0.14，拖动可调整停靠位置">` +
        `<span class="hcx-pendant-seal" aria-hidden="true">玉</span>` +
        `<span class="hcx-pendant-text">问仙玉牒</span>` +
        `<span class="hcx-pendant-dot" aria-hidden="true"></span>` +
      `</button>` +
      `<div class="hcx-backdrop" aria-hidden="true"></div>` +
      `<aside class="hcx-panel" role="dialog" aria-modal="false" aria-label="问仙玉牒" aria-hidden="true">` +
        `<header class="hcx-head" title="按住顶栏可拖动玉牒窗口，双击居中复位">` +
          `<div class="hcx-drag-bar" aria-hidden="true"><span class="hcx-drag-pill"></span></div>` +
          `<div class="hcx-head-top">` +
            `<div class="hcx-brand">` +
              `<span class="hcx-seal-mini" aria-hidden="true">问仙</span>` +
              `<div class="hcx-title-wrap">` +
                `<div class="hcx-title-line"><h2 class="hcx-title">问仙玉牒</h2><button type="button" class="hcx-ver-pill" data-hcx-act="check-update" title="点击检查最新版本并一键更新">v2.0.23</button></div>` +
                `<span class="hcx-sub">天字第壹号 · 红尘道侣命卷</span>` +
              `</div>` +
            `</div>` +
            `<div class="hcx-tools">` +
              `<button type="button" class="hcx-btn" data-hcx-act="toggle-map" aria-label="切换九州 2.5D 舆图" title="切换天机玉牒与九州 2.5D 舆图" style="display:none">舆图</button>` +
              `<button type="button" class="hcx-btn" data-hcx-act="wide" aria-label="切换宽屏与竖屏浮窗" title="切换宽屏/竖屏浮窗" style="display:none">宽屏</button>` +
              `<button type="button" class="hcx-btn" data-hcx-act="refresh" aria-label="手动刷新存档" title="重新读取当前楼层存档">刷新</button>` +
              `<button type="button" class="hcx-btn" data-hcx-act="theme" aria-label="切换青玉与宣纸配色" title="切换青玉/宣纸配色"></button>` +
              `<button type="button" class="hcx-btn" data-hcx-act="lite" aria-label="切换省电模式" title="切换省电/全效"></button>` +
              `<button type="button" class="hcx-btn" id="menuButton" data-hcx-act="more-menu" aria-expanded="false" aria-controls="moreTools" aria-label="设置">设置</button><button type="button" class="hcx-btn hcx-btn-close" data-hcx-act="close" aria-label="最小化回玉佩" title="最小化缩回玉佩原位置">—</button>` +
            `</div>` +
          `</div>` +
        `</header>` +
        `<div class="hcx-gold-rule" aria-hidden="true"></div>` +
        `<nav class="hcx-tabs" aria-label="玉牒分页"></nav>` +
        `<div class="hcx-resend-bar is-hidden" role="alert"></div><div class="hcx-update-bar is-hidden" role="status"></div>` +
        `<div class="hcx-scroll" tabindex="0"></div>` +
        `<footer class="hcx-foot">` +
          `<span class="hcx-foot-status">只读查看 · 改档请用原卡状态栏</span>` +
          `<span>v2.0.14</span>` +
        `</footer>` +
        `<div id="toolsLayer" hidden><div id="moreTools" role="group" aria-label="设置"></div></div><div class="hcx-resize-handle" data-hcx-resize="se" aria-hidden="true" title="拖拽调整窗口大小"></div>` +
      `</aside>`;

    this.mountRoot.appendChild(root);
    this.rootEl = root;
    this.pendantEl = root.querySelector('.hcx-pendant');
    this.pendantDotEl = root.querySelector('.hcx-pendant-dot');
    this.backdropEl = root.querySelector('.hcx-backdrop');
    this.panelEl = root.querySelector('.hcx-panel');
    this.headEl = root.querySelector('.hcx-head');
    this.tabsEl = root.querySelector('.hcx-tabs');
    this.resendBarEl = root.querySelector('.hcx-resend-bar');
    this.scrollEl = root.querySelector('.hcx-scroll');
    this.subEl = root.querySelector('.hcx-sub');
    this.themeBtnEl = root.querySelector('[data-hcx-act="theme"]');
    this.liteBtnEl = root.querySelector('[data-hcx-act="lite"]');
    this.mapToggleBtnEl = root.querySelector('[data-hcx-act="toggle-map"]');
    this.wideBtnEl = root.querySelector('[data-hcx-act="wide"]');
    this.footEl = root.querySelector('.hcx-foot');
    this.footStatusEl = root.querySelector('.hcx-foot-status');
    this.resizeHandleEl = root.querySelector('.hcx-resize-handle');

    this.renderTabsBar();
    this.updateToolbarLabels();
    this.bindEvents();
    this.syncViewportMetrics();
    this.positionPendant();

    if (typeof this.bridge.onPendingResendChange === 'function') {
      const unsub = this.bridge.onPendingResendChange((pending) => this.renderPendingResendBar(pending));
      this.cleanups.push(unsub);
    }

    this.mounted = true;
  }

  addCleanup(target, type, fn, opts) {
    if (!target || typeof target.addEventListener !== 'function') return;
    target.addEventListener(type, fn, opts);
    this.cleanups.push(() => {
      try {
        target.removeEventListener(type, fn, opts);
      } catch {}
    });
  }

  bindEvents() {
    const onPointerDown = (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      const rect = this.pendantEl.getBoundingClientRect();
      this.dragState = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        origLeft: rect.left,
        origTop: rect.top,
        width: rect.width,
        height: rect.height,
        moved: false,
      };
      try {
        this.pendantEl.setPointerCapture?.(e.pointerId);
      } catch {}
    };

    const onPointerMove = (e) => {
      if (!this.dragState || e.pointerId !== this.dragState.pointerId) return;
      const dx = e.clientX - this.dragState.startX;
      const dy = e.clientY - this.dragState.startY;
      if (!this.dragState.moved && Math.hypot(dx, dy) > 6) {
        this.dragState.moved = true;
        this.pendantEl.classList.add('is-dragging');
      }
      if (!this.dragState.moved) return;
      const bounds = this.computeSafeBounds(this.dragState.width, this.dragState.height);
      const nextLeft = clamp(this.dragState.origLeft + dx, bounds.minLeft, bounds.maxLeft);
      const nextTop = clamp(this.dragState.origTop + dy, bounds.minTop, bounds.maxTop);
      this.pendantEl.style.left = `${Math.round(nextLeft)}px`;
      this.pendantEl.style.top = `${Math.round(nextTop)}px`;
      this.pendantEl.style.right = 'auto';
    };

    const finishDrag = (e) => {
      if (!this.dragState || e.pointerId !== this.dragState.pointerId) return;
      const ds = this.dragState;
      this.dragState = null;
      this.pendantEl.classList.remove('is-dragging');
      try {
        this.pendantEl.releasePointerCapture?.(e.pointerId);
      } catch {}

      if (ds.moved) {
        this.suppressClickUntil = Date.now() + 300;
        const rect = this.pendantEl.getBoundingClientRect();
        const vw = this.getViewportWidth();
        const vh = this.getViewportHeight();
        const bounds = this.computeSafeBounds(rect.width || 48, rect.height || 48);
        const dropX = clamp(Math.round(rect.left), bounds.minLeft, bounds.maxLeft);
        const dropY = clamp(Math.round(rect.top), bounds.minTop, bounds.maxTop);
        this.pendantPos = { x: dropX, y: dropY };
        const centerX = dropX + (rect.width || 48) / 2;
        this.pendantSide = centerX < vw / 2 ? 'left' : 'right';
        this.pendantTopRatio = clamp(dropY / Math.max(1, vh), 0.05, 0.9);
        this.bridge.writePrefs({
          side: this.pendantSide,
          topRatio: this.pendantTopRatio,
          pendantX: dropX,
          pendantY: dropY,
        });
        this.positionPendant();
      }
    };

    this.addCleanup(this.pendantEl, 'pointerdown', onPointerDown);
    this.addCleanup(this.pendantEl, 'pointermove', onPointerMove);
    this.addCleanup(this.pendantEl, 'pointerup', finishDrag);
    this.addCleanup(this.pendantEl, 'pointercancel', finishDrag);

    this.addCleanup(this.pendantEl, 'click', (e) => {
      if (Date.now() < this.suppressClickUntil) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      this.open();
    });

    this.addCleanup(this.backdropEl, 'click', () => this.close());

    // 桌面浮窗：按住顶栏空白区（避开按钮）即可像手机窗口一样满屏自由拖动，双击顶栏居中复位
    const onPanelPointerDown = (e) => {
      if (!this.isFloatingWindowMode()) return;
      if (e.button !== undefined && e.button !== 0) return;
      if (e.target.closest('button, input, select, textarea, a')) return;
      const rect = this.panelEl.getBoundingClientRect();
      this.panelDragState = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        origLeft: rect.left,
        origTop: rect.top,
        width: rect.width,
        height: rect.height,
        moved: false,
      };
      this.rootEl.classList.add('is-panel-dragging');
      try {
        this.headEl.setPointerCapture?.(e.pointerId);
      } catch {}
    };

    const onPanelPointerMove = (e) => {
      if (!this.panelDragState || e.pointerId !== this.panelDragState.pointerId) return;
      const dx = e.clientX - this.panelDragState.startX;
      const dy = e.clientY - this.panelDragState.startY;
      if (!this.panelDragState.moved && Math.hypot(dx, dy) > 3) {
        this.panelDragState.moved = true;
      }
      if (!this.panelDragState.moved) return;
      const vw = this.getViewportWidth();
      const vh = this.getViewportHeight();
      const margin = 8;
      const minLeft = Math.min(margin, Math.round(vw - this.panelDragState.width - margin));
      const maxLeft = Math.max(margin, Math.round(vw - this.panelDragState.width - margin));
      const minTop = margin;
      const maxTop = Math.max(margin, Math.round(vh - this.panelDragState.height - margin));
      const nextLeft = clamp(Math.round(this.panelDragState.origLeft + dx), minLeft, maxLeft);
      const nextTop = clamp(Math.round(this.panelDragState.origTop + dy), minTop, maxTop);
      this.panelEl.style.left = `${nextLeft}px`;
      this.panelEl.style.top = `${nextTop}px`;
      this.panelEl.style.right = 'auto';
      this.winPos = { x: nextLeft, y: nextTop };
    };

    const finishPanelDrag = (e) => {
      if (!this.panelDragState || e.pointerId !== this.panelDragState.pointerId) return;
      const moved = this.panelDragState.moved;
      this.panelDragState = null;
      this.rootEl?.classList.remove('is-panel-dragging');
      try {
        this.headEl?.releasePointerCapture?.(e.pointerId);
      } catch {}
      if (moved && this.winPos) {
        this.bridge.writePrefs({ winX: this.winPos.x, winY: this.winPos.y });
      }
    };

    this.addCleanup(this.headEl, 'pointerdown', onPanelPointerDown);
    this.addCleanup(this.headEl, 'pointermove', onPanelPointerMove);
    this.addCleanup(this.headEl, 'pointerup', finishPanelDrag);
    this.addCleanup(this.headEl, 'pointercancel', finishPanelDrag);
    this.addCleanup(this.headEl, 'dblclick', (e) => {
      if (!this.isFloatingWindowMode()) return;
      if (e.target.closest('button, input, select, textarea, a')) return;
      this.positionPanel({ recenter: true, save: true });
    });

    // 电脑端右下角缩放手柄：自由调整悬浮窗尺寸并记忆（带最小/最大安全边界钳制）
    if (this.resizeHandleEl) {
      const onResizeDown = (e) => {
        if (!this.isFloatingWindowMode()) return;
        if (e.button !== undefined && e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const rect = this.panelEl.getBoundingClientRect();
        this.panelResizeState = {
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          origW: rect.width,
          origH: rect.height,
          origLeft: rect.left,
          origTop: rect.top,
          moved: false,
        };
        this.rootEl.classList.add('is-panel-dragging');
        try {
          this.resizeHandleEl.setPointerCapture?.(e.pointerId);
        } catch {}
      };
      const onResizeMove = (e) => {
        if (!this.panelResizeState || e.pointerId !== this.panelResizeState.pointerId) return;
        const st = this.panelResizeState;
        const dx = e.clientX - st.startX;
        const dy = e.clientY - st.startY;
        if (!st.moved && Math.hypot(dx, dy) > 2) st.moved = true;
        if (!st.moved) return;
        const vw = this.getViewportWidth();
        const vh = this.getViewportHeight();
        const margin = 8;
        const maxW = Math.max(360, Math.round(vw - st.origLeft - margin));
        const maxH = Math.max(420, Math.round(vh - st.origTop - margin));
        const nextW = clamp(Math.round(st.origW + dx), 360, Math.min(1120, maxW));
        const nextH = clamp(Math.round(st.origH + dy), 420, Math.min(960, maxH));
        this.panelEl.style.width = `${nextW}px`;
        this.panelEl.style.height = `${nextH}px`;
        this.winSize = { w: nextW, h: nextH };
      };
      const finishResize = (e) => {
        if (!this.panelResizeState || e.pointerId !== this.panelResizeState.pointerId) return;
        const moved = this.panelResizeState.moved;
        this.panelResizeState = null;
        this.rootEl?.classList.remove('is-panel-dragging');
        try {
          this.resizeHandleEl?.releasePointerCapture?.(e.pointerId);
        } catch {}
        if (moved && this.winSize) {
          this.bridge.writePrefs({ winW: this.winSize.w, winH: this.winSize.h });
        }
      };
      this.addCleanup(this.resizeHandleEl, 'pointerdown', onResizeDown);
      this.addCleanup(this.resizeHandleEl, 'pointermove', onResizeMove);
      this.addCleanup(this.resizeHandleEl, 'pointerup', finishResize);
      this.addCleanup(this.resizeHandleEl, 'pointercancel', finishResize);
    }

    this.addCleanup(this.panelEl, 'click', (e) => {
      const tabBtn = e.target.closest('[data-hcx-tab]');
      if (tabBtn) {
        const nextTab = tabBtn.getAttribute('data-hcx-tab');
        if (this.isCompanionWritable()) {
          if (nextTab === 'terminal' || nextTab === 'map') {
            this.switchCompanionTab(nextTab);
          }
        } else if (nextTab === 'profile' || nextTab === 'roster') {
          this.switchTab(nextTab);
        }
        return;
      }

      const actBtn = e.target.closest('[data-hcx-act]');
      if (!actBtn) return;
      this.handleAction(actBtn.getAttribute('data-hcx-act'), actBtn);
    });

    this.addCleanup(this.panelEl, 'input', (e) => {
      const inp = e.target.closest('#hcx-roster-search');
      if (!inp) return;
      this.searchQuery = inp.value;
      this.renderRosterListOnly();
    });

    this.addCleanup(
      this.panelEl,
      'error',
      (e) => {
        const img = e.target;
        if (!img || img.tagName !== 'IMG') return;
        const fb1 = img.getAttribute('data-fb1');
        const fb2 = img.getAttribute('data-fb2');
        if (fb1 && img.src !== fb1) {
          img.removeAttribute('data-fb1');
          img.src = fb1;
        } else if (fb2 && img.src !== fb2) {
          img.removeAttribute('data-fb2');
          img.src = fb2;
        }
      },
      true
    );

    this.addCleanup(document, 'keydown', (e) => {
      if (e.key !== 'Escape' || !this.openState) return;
      if (this.rootEl?.querySelector('#toolsLayer:not([hidden])')) {
        this.dismissMoreMenu();
        this.rootEl.querySelector('#menuButton')?.focus({ preventScroll: true });
        return;
      }
      this.close();
    });

    const onViewportResize = () => {
      if (this.viewportTimer) return;
      this.viewportTimer = setTimeout(() => {
        this.viewportTimer = null;
        this.syncViewportMetrics();
        if (this.active) {
          this.positionPendant();
          if (this.openState) this.positionPanel();
        }
      }, 120);
    };
    const onViewportScroll = () => {
      // 未打开抽屉时不响应滚动，打开时仅同步 --hcx-vv-top，彻底杜绝滑屏回流风暴
      if (!this.openState) return;
      this.syncViewportMetrics();
    };
    this.addCleanup(window, 'resize', onViewportResize);
    this.addCleanup(window, 'orientationchange', onViewportResize);
    if (window.visualViewport) {
      this.addCleanup(window.visualViewport, 'resize', onViewportResize);
      this.addCleanup(window.visualViewport, 'scroll', onViewportScroll);
    }
  }

  getViewportWidth() {
    return window.visualViewport?.width || window.innerWidth || 390;
  }

  getViewportHeight() {
    return window.visualViewport?.height || window.innerHeight || 844;
  }

  syncViewportMetrics() {
    if (!this.rootEl) return;
    const vv = window.visualViewport;
    const nextH = vv ? `${Math.round(vv.height)}px` : '100dvh';
    const nextTop = vv ? `${Math.round(vv.offsetTop)}px` : '0px';
    if (nextH !== this.lastVvHeight) {
      this.lastVvHeight = nextH;
      this.rootEl.style.setProperty('--hcx-vvh', nextH);
    }
    if (nextTop !== this.lastVvTop) {
      this.lastVvTop = nextTop;
      this.rootEl.style.setProperty('--hcx-vv-top', nextTop);
    }
  }

  computeSafeBounds(width = 52, height = 52) {
    const vw = this.getViewportWidth();
    const vh = this.getViewportHeight();
    const margin = 10;

    let topLimit = 56;
    const topBar = document.querySelector('#top-bar, #top-settings-holder, header[class*="top"], [class*="topbar"]');
    if (topBar && !this.rootEl?.contains(topBar)) {
      const r = topBar.getBoundingClientRect();
      if (r.height > 0 && r.bottom > 0 && r.bottom < vh * 0.35) {
        topLimit = Math.max(topLimit, Math.ceil(r.bottom) + 8);
      }
    }

    let bottomLimit = vh - height - 92;
    const sendForm = document.querySelector('#send_form, #form_sheld, #nonQRFormItems, [class*="composer"], [class*="input-bar"], [class*="workbench"]');
    if (sendForm && !this.rootEl?.contains(sendForm)) {
      const r = sendForm.getBoundingClientRect();
      if (r.height > 0 && r.top > vh * 0.45 && r.top < vh) {
        bottomLimit = Math.min(bottomLimit, Math.floor(r.top) - height - 10);
      }
    }
    if (bottomLimit < topLimit) bottomLimit = topLimit;

    return {
      minLeft: margin,
      maxLeft: Math.max(margin, vw - width - margin),
      minTop: topLimit,
      maxTop: bottomLimit,
    };
  }

  collectObstacleRects() {
    const rects = [];
    const nodes = document.querySelectorAll(OTHER_FLOATER_SELECTOR);
    for (const el of nodes) {
      if (!el || this.rootEl?.contains(el)) continue;
      const st = window.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      rects.push({ left: r.left, top: r.top, width: r.width, height: r.height });
    }
    return rects;
  }

  positionPendant() {
    if (!this.pendantEl) return;
    const rect = this.pendantEl.getBoundingClientRect();
    const w = rect.width || (this.getViewportWidth() <= 440 ? 48 : 116);
    const h = rect.height || 48;
    const bounds = this.computeSafeBounds(w, h);
    const obstacles = this.collectObstacleRects();

    const prefLeft = this.pendantPos
      ? clamp(Math.round(this.pendantPos.x), bounds.minLeft, bounds.maxLeft)
      : this.pendantSide === 'left'
        ? bounds.minLeft
        : bounds.maxLeft;
    const altLeft = this.pendantSide === 'left' ? bounds.maxLeft : bounds.minLeft;
    const prefTop = this.pendantPos
      ? clamp(Math.round(this.pendantPos.y), bounds.minTop, bounds.maxTop)
      : clamp(Math.round(this.getViewportHeight() * this.pendantTopRatio), bounds.minTop, bounds.maxTop);

    const isFree = (left, top) => {
      if (top < bounds.minTop || top > bounds.maxTop) return false;
      const cand = { left, top, width: w, height: h };
      return !obstacles.some((ob) => rectsOverlap(cand, ob, 10));
    };

    let chosenLeft = prefLeft;
    let chosenTop = prefTop;

    if (!isFree(chosenLeft, chosenTop)) {
      const candidates = [];
      for (const ob of obstacles) {
        candidates.push([prefLeft, Math.floor(ob.top - h - 12)]);
        candidates.push([prefLeft, Math.ceil(ob.top + ob.height + 12)]);
      }
      for (let t = bounds.minTop; t <= bounds.maxTop; t += 24) candidates.push([prefLeft, t]);
      candidates.push([altLeft, prefTop]);
      for (let t = bounds.minTop; t <= bounds.maxTop; t += 24) candidates.push([altLeft, t]);
      const hit = candidates.find(([l, t]) => isFree(l, t));
      if (hit) {
        chosenLeft = hit[0];
        chosenTop = hit[1];
      }
    }

    this.pendantEl.style.left = `${Math.round(chosenLeft)}px`;
    this.pendantEl.style.top = `${Math.round(chosenTop)}px`;
    this.pendantEl.style.right = 'auto';
  }

  scheduleDeferredReposition() {
    if (this.repositionTimer) clearTimeout(this.repositionTimer);
    this.repositionTimer = setTimeout(() => {
      this.repositionTimer = null;
      if (this.active && !this.dragState) this.positionPendant();
    }, 600);
  }

  renderTabsBar() {
    if (!this.tabsEl) return;
    if (this.isCompanionWritable()) {
      // v2.0.1：配套卡模式下取消冗余双层大标签与页脚，六大分页直放玉牒内部，顶栏「舆图」键一键切九州 2.5D 舆图
      this.tabsEl.classList.add('is-hidden');
      this.tabsEl.innerHTML = '';
      if (this.footEl) this.footEl.classList.add('is-hidden');
      if (this.mapToggleBtnEl) this.mapToggleBtnEl.style.display = '';
      if (this.wideBtnEl) this.wideBtnEl.style.display = '';
    } else {
      const totalPeople = this.state.view
        ? this.state.view.counts.companions + this.state.view.counts.acquaintances
        : 0;
      this.tabsEl.classList.remove('is-hidden');
      this.tabsEl.innerHTML =
        `<button type="button" class="hcx-tab${this.tab === 'profile' ? ' is-active' : ''}" data-hcx-tab="profile" aria-pressed="${this.tab === 'profile'}">修士命卷</button>` +
        `<button type="button" class="hcx-tab${this.tab === 'roster' ? ' is-active' : ''}" data-hcx-tab="roster" aria-pressed="${this.tab === 'roster'}">红尘名册 <span class="hcx-badge">${totalPeople}</span></button>`;
      if (this.footEl) this.footEl.classList.remove('is-hidden');
      if (this.mapToggleBtnEl) this.mapToggleBtnEl.style.display = 'none';
      if (this.wideBtnEl) this.wideBtnEl.style.display = 'none';
      if (this.footStatusEl) this.footStatusEl.textContent = '旧卡只读保护 · 改档请用原卡状态栏';
    }
    this.updateToolbarLabels();
    this.syncWideClass();
  }

  isFloatingWindowMode() {
    return this.getViewportWidth() >= 768 && this.getViewportHeight() >= 521;
  }

  getExpectedPanelSize() {
    const vw = this.getViewportWidth();
    const vh = this.getViewportHeight();
    const isWide = Boolean(this.rootEl?.classList.contains('is-wide')) && vw >= 900;
    const defaultW = isWide ? Math.min(980, Math.round(vw * 0.94)) : Math.min(440, Math.round(vw * 0.92));
    const defaultH = isWide ? Math.min(860, Math.max(360, vh - 40)) : Math.min(840, Math.max(360, vh - 44));
    const width =
      !isWide && this.winSize?.w
        ? clamp(Math.round(this.winSize.w), 360, Math.max(360, Math.round(vw - 16)))
        : defaultW;
    const height =
      !isWide && this.winSize?.h
        ? clamp(Math.round(this.winSize.h), 420, Math.max(420, Math.round(vh - 16)))
        : defaultH;
    return { width, height };
  }

  positionPanel({ recenter = false, save = false } = {}) {
    if (!this.panelEl) return;
    if (!this.isFloatingWindowMode()) {
      this.panelEl.style.left = '';
      this.panelEl.style.top = '';
      this.panelEl.style.right = '';
      this.panelEl.style.width = '';
      this.panelEl.style.height = '';
      this.panelEl.style.transformOrigin = '50% 50%';
      return;
    }
    const vw = this.getViewportWidth();
    const vh = this.getViewportHeight();
    const isWide = Boolean(this.rootEl?.classList.contains('is-wide')) && vw >= 900;
    const { width, height } = this.getExpectedPanelSize();
    const margin = 8;
    const maxLeft = Math.max(margin, Math.round(vw - width - margin));
    const maxTop = Math.max(margin, Math.round(vh - height - margin));
    const centerX = Math.max(margin, Math.round((vw - width) / 2));
    const centerY = Math.max(margin, Math.round((vh - height) / 2));

    let nextLeft = centerX;
    let nextTop = centerY;
    if (!recenter && this.winPos) {
      nextLeft = clamp(Math.round(this.winPos.x), margin, maxLeft);
      nextTop = clamp(Math.round(this.winPos.y), margin, maxTop);
    }

    this.panelEl.style.left = `${nextLeft}px`;
    this.panelEl.style.top = `${nextTop}px`;
    this.panelEl.style.right = 'auto';
    if (!isWide && this.winSize) {
      this.panelEl.style.width = `${width}px`;
      this.panelEl.style.height = `${height}px`;
    } else {
      this.panelEl.style.width = '';
      this.panelEl.style.height = '';
    }

    // 计算相对玉佩锚点的 transform-origin，让展开/最小化动画从玉佩当前位置自然收放
    if (this.pendantAnchor) {
      const ox = clamp(Math.round(this.pendantAnchor.cx - nextLeft), 0, width);
      const oy = clamp(Math.round(this.pendantAnchor.cy - nextTop), 0, height);
      this.panelEl.style.transformOrigin = `${ox}px ${oy}px`;
    } else {
      this.panelEl.style.transformOrigin = '50% 50%';
    }

    if (recenter) {
      this.winPos = { x: nextLeft, y: nextTop };
      if (save) this.bridge.writePrefs({ winX: nextLeft, winY: nextTop });
    }
  }

  syncWideClass() {
    if (!this.rootEl) return;
    const shouldWide = this.isCompanionWritable() && (this.companionTab === 'map' || this.wideDesktop);
    this.rootEl.classList.toggle('is-wide', shouldWide);
    this.positionPanel();
  }

  renderPendingResendBar(pending) {
    if (!this.resendBarEl) return;
    const effective = pending || this.bridge.getPendingOpening?.() || null;
    if (!effective) {
      this.resendBarEl.classList.add('is-hidden');
      this.resendBarEl.innerHTML = '';
      return;
    }
    const isOpening = Boolean(effective.isOpening);
    this.resendBarEl.classList.remove('is-hidden');
    this.resendBarEl.innerHTML =
      `<strong>⚠ ${isOpening ? '第 0 楼开局已建档，开局消息尚未确认进入聊天（切勿重复建档或重抽）' : '存档变更已完成，但消息发送失败（切勿重复点击原操作）'}</strong>` +
      `<div>${esc(effective.summary || '')}${effective.error ? `（原因：${esc(effective.error)}）` : ''}</div>` +
      `<div class="hcx-resend-acts">` +
        `<button type="button" class="hcx-btn hcx-btn-gold" data-hcx-act="${isOpening ? 'resend-opening-only' : 'resend-only'}">✦ ${isOpening ? '仅补发开局消息' : '仅补发消息（不重扣/不重抽）'}</button>` +
        (effective.text ? `<button type="button" class="hcx-btn" data-hcx-act="copy-pending-text">复制开局文字</button>` : '') +
        `<button type="button" class="hcx-btn" data-hcx-act="dismiss-resend">暂时隐藏</button>` +
      `</div>`;
  }

  destroyDrawerHost() {
    this.drawerMountToken += 1;
    this.mountingCompanionKey = null;
    this.pendingDrawerRefresh = false;
    if (this.drawerHostHandle) {
      this.drawerHostHandle.destroy();
      this.drawerHostHandle = null;
    }
    if (this.scrollEl) {
      this.scrollEl.classList.remove('is-host-mode');
    }
  }

  async mountCompanionPanel(panelKey, { forceRemount = false } = {}) {
    if (!this.scrollEl || !this.openState) return;
    if (this.diagOpen) {
      this.destroyDrawerHost();
      this.renderDiagnosticsView();
      return;
    }
    const targetKey = panelKey === 'map' ? 'map' : panelKey === 'opening' ? 'opening' : 'status';
    const switches = this.getModuleSwitches?.() || { opening: true, status: true, map: true, scene: true };
    if (
      (targetKey === 'status' && switches.status === false) ||
      (targetKey === 'map' && switches.map === false) ||
      (targetKey === 'opening' && switches.opening === false)
    ) {
      this.destroyDrawerHost();
      this.scrollEl.classList.remove('is-host-mode');
      const label = targetKey === 'map' ? '九州 2.5D 舆图' : targetKey === 'opening' ? '开局问仙卷' : '天机状态栏（六页）';
      this.scrollEl.innerHTML =
        `<div class="hcx-banner is-warn" role="status" data-hcx-module-disabled="${targetKey}">` +
          `<strong>模块「${label}」当前已关闭</strong>` +
          `<div>聊天正文与存档均不受影响。你可以点下方按钮重新开启此模块。</div>` +
          `<div class="hcx-banner-row">` +
            `<button type="button" class="hcx-btn hcx-btn-gold" data-hcx-act="enable-mod-${targetKey}">重新开启${label}</button>` +
          `</div>` +
        `</div>` +
        (this.state.view ? this.renderProfileHtml(this.state.view) : '');
      return;
    }

    // 同一个面板正在异步加载中时，绝不重复发起第二次加载，避免慢请求回来把新界面清成空白
    if (!forceRemount && this.mountingCompanionKey === targetKey) {
      this.pendingDrawerRefresh = true;
      return;
    }

    const myToken = ++this.drawerMountToken;
    this.mountingCompanionKey = targetKey;
    this.pendingDrawerRefresh = false;

    if (this.drawerHostHandle) {
      this.drawerHostHandle.destroy();
      this.drawerHostHandle = null;
    }

    // 未开局建档时（uninitialized），状态栏/舆图绝不展示虚假初始人物档案，仅展示「尚未启程」与首楼开局引导
    if (targetKey !== 'opening' && this.state.status === 'uninitialized') {
      this.mountingCompanionKey = null;
      this.scrollEl.classList.remove('is-host-mode');
      this.renderUninitGuideView();
      return;
    }

    // 残缺/缺助手/读档失败时先在只读视图里给出真实提示，不直接挂空面板
    if (['missing_helper', 'read_error', 'incomplete'].includes(this.state.status)) {
      this.mountingCompanionKey = null;
      this.scrollEl.classList.remove('is-host-mode');
      this.renderReadOnlyView();
      return;
    }

    this.scrollEl.classList.add('is-host-mode');
    const loadingTitle =
      targetKey === 'map' ? '九州 2.5D 舆图' : targetKey === 'opening' ? '四步开局问仙卷' : '天机玉牒六大页';
    this.scrollEl.innerHTML = `<div class="hcx-empty">正在按需载入「${loadingTitle}」…</div>`;

    try {
      const mapPayload =
        targetKey === 'map'
          ? (this.state.view?.player?.location || '问仙灵山·问仙小筑·问仙主殿·1F 迎客议事殿')
          : '';
      const handle = await mountPanelHost({
        container: this.scrollEl,
        panelKey: targetKey,
        bridge: this.bridge,
        assets: this.assets,
        diagnostics: this.diagnostics,
        payloadText: mapPayload,
        mode: 'drawer',
        theme: this.theme,
        lite: this.lite,
        textOnly: this.textOnlyMode,
        initialTab: targetKey === 'status' ? this.lastStatusPage : null,
        onTabChanged: (p) => {
          if (Number.isInteger(p) && p >= 0) {
            this.lastStatusPage = p;
            this.bridge.writePrefs({ lastStatusPage: p });
          }
        },
        isStale: () => myToken !== this.drawerMountToken || !this.openState || this.diagOpen,
        onStateMutated: (res) => {
          if (res?.latest) this.setReadResult(res.latest);
          if (typeof this.onStateMutated === 'function') this.onStateMutated(res);
        },
        onFatalError: (err) => {
          if (myToken !== this.drawerMountToken || !this.openState) return;
          this.destroyDrawerHost();
          this.scrollEl.classList.remove('is-host-mode');
          this.scrollEl.innerHTML = this.renderEmptyState(
            'err',
            '面板加载异常（已隔离保护）',
            `${String(err?.message || err)}。聊天与存档未受影响，请刷新楼层后重试。`
          );
        },
      });
      if (!handle) return;
      if (myToken !== this.drawerMountToken || !this.openState || this.diagOpen) {
        handle.destroy();
        return;
      }
      this.mountingCompanionKey = null;
      this.drawerHostHandle = handle;
      if (this.pendingDrawerRefresh) {
        this.pendingDrawerRefresh = false;
        handle.refresh();
      }
    } catch (err) {
      if (myToken !== this.drawerMountToken) return;
      this.mountingCompanionKey = null;
      this.diagnostics?.recordFailure?.(targetKey, 'drawer', String(err?.message || err));
      this.scrollEl.classList.remove('is-host-mode');
      this.scrollEl.innerHTML = this.renderEmptyState('err', '面板加载失败', String(err?.message || err));
    }
  }

  maybeApplyHeadArt() {
    if (!this.rootEl || this.lite || this.textOnlyMode || this.headArtApplied) return;
    let url = null;
    if (this.isCompanionWritable() && this.assets) {
      url = this.assets.resolveFileUrl('a08_shanshui.webp', 'shanshui');
    } else if (typeof this.bridge.getMobileArtUrl === 'function') {
      url = this.bridge.getMobileArtUrl('shanshui');
    }
    if (url) {
      this.rootEl.style.setProperty('--hcx-head-art', `url("${url}")`);
      this.headArtApplied = true;
    }
  }

  setTextOnlyMode(enabled) {
    this.textOnlyMode = Boolean(enabled);
    if (this.rootEl) {
      if (this.textOnlyMode) {
        this.rootEl.setAttribute('data-text-only', '1');
        this.rootEl.style.setProperty('--hcx-head-art', 'none');
        this.headArtApplied = false;
      } else {
        this.rootEl.removeAttribute('data-text-only');
        if (this.openState && !this.lite) this.maybeApplyHeadArt();
      }
    }
    if (this.drawerHostHandle) {
      this.drawerHostHandle.applyTheme(this.theme, this.lite, this.textOnlyMode);
      if (this.openState && this.isCompanionWritable() && !this.diagOpen) {
        this.mountCompanionPanel(this.companionTab, { forceRemount: true });
      }
    } else if (this.openState && this.diagOpen) {
      this.renderDiagnosticsView();
    } else if (this.openState && !this.isCompanionWritable()) {
      this.renderReadOnlyView();
    }
  }

  syncModuleSwitches() {
    if (!this.openState) return;
    if (this.diagOpen) {
      this.renderDiagnosticsView();
      return;
    }
    if (this.isCompanionWritable()) {
      this.mountCompanionPanel(this.companionTab, { forceRemount: true });
    }
  }

  setActive(active, cardInfo = null) {
    const prevWritable = this.isCompanionWritable();
    this.active = Boolean(active);
    this.state.cardInfo = cardInfo;
    if (!this.mounted) return;

    if (!this.active) {
      this.close();
      this.clearChatTransientState();
      this.pendantEl.classList.add('is-hidden');
      return;
    }

    if (prevWritable !== this.isCompanionWritable()) {
      this.destroyDrawerHost();
      this.renderTabsBar();
    }

    this.pendantEl.classList.remove('is-hidden');
    this.positionPendant();
    this.scheduleDeferredReposition();
    this.updateHeaderSubtitle();
    this.renderPendingResendBar(this.bridge.getPendingResend?.() || null);
  }

  clearChatTransientState() {
    if (this.openState) this.close();
    else this.destroyDrawerHost();
    this.lastStatusPage = 0;
    this.selectedPersonId = null;
    this.savedRosterScrollTop = 0;
    this.searchQuery = '';
    this.presenceFilter = 'all';
    this.rosterGroup = 'companions';
    this.expandedTalentName = null;
    this.headArtApplied = false;
    if (this.rootEl) this.rootEl.style.setProperty('--hcx-head-art', 'none');
    this.state.status = 'idle';
    this.state.message = '';
    this.state.view = null;
    if (this.scrollEl) this.scrollEl.innerHTML = '';
    this.renderTabsBar();
    this.renderPendingResendBar(null);
  }

  renderUninitGuideView() {
    if (!this.scrollEl) return;
    this.scrollEl.innerHTML =
      `<div class="hcx-banner is-warn" role="status" data-hcx-uninit-guide="1">` +
        `<div class="hcx-banner-row"><strong>✦ 尚未启程 · 待完成开局建档</strong>` +
        `<button type="button" class="hcx-btn" data-hcx-act="refresh">刷新状态</button></div>` +
        `<div>${esc(this.state.message || '当前新聊天尚未完成「开局问仙卷」建档。为避免展示虚假的初始人物档案，状态栏将在你填写道号并确认启程后自动解锁。')}</div>` +
        `<div class="hcx-banner-row" style="margin-top:8px">` +
          `<button type="button" class="hcx-btn hcx-btn-gold" data-hcx-act="jump-to-opening">✦ 前往首楼展开开局</button>` +
          `<button type="button" class="hcx-btn" data-hcx-act="open-opening-drawer">在此直接打开开局卷</button>` +
        `</div>` +
      `</div>`;
  }

  open(preferredCompanionTab = null) {
    if (!this.mounted || !this.active) return;
    recordBootTrace('drawer_open', String(preferredCompanionTab || this.companionTab));
    // 展开前记录玉佩当前屏幕中心坐标，用于轻量 CSS 从玉佩当前位置展开与最小化缩回原位置
    if (this.pendantEl && !this.openState) {
      const pr = this.pendantEl.getBoundingClientRect();
      if (pr.width > 0 && pr.height > 0) {
        this.pendantAnchor = {
          left: pr.left,
          top: pr.top,
          cx: pr.left + pr.width / 2,
          cy: pr.top + pr.height / 2,
        };
      }
    }
    if (preferredCompanionTab && this.isCompanionWritable()) {
      this.companionTab =
        preferredCompanionTab === 'map'
          ? 'map'
          : preferredCompanionTab === 'opening'
            ? 'opening'
            : 'terminal';
    }
    this.openState = true;
    this.rootEl.classList.add('is-open');
    this.panelEl.setAttribute('aria-hidden', 'false');
    this.syncViewportMetrics();
    this.maybeApplyHeadArt();
    this.renderTabsBar();
    if (this.pendantAnchor && this.isFloatingWindowMode()) {
      const vw = this.getViewportWidth();
      const vh = this.getViewportHeight();
      const { width, height } = this.getExpectedPanelSize();
      const margin = 8;
      const maxLeft = Math.max(margin, Math.round(vw - width - margin));
      const maxTop = Math.max(margin, Math.round(vh - height - margin));
      const a = this.pendantAnchor;
      const rawLeft = a.cx > vw / 2 ? Math.round(a.left + 48 - width) : Math.round(a.left);
      const rawTop = Math.round(a.top);
      this.winPos = {
        x: clamp(rawLeft, margin, maxLeft),
        y: clamp(rawTop, margin, maxTop),
      };
      this.bridge.writePrefs({ winX: this.winPos.x, winY: this.winPos.y });
    }
    this.positionPanel();
    this.renderPendingResendBar(this.bridge.getPendingResend?.() || null);

    if (this.isCompanionWritable()) {
      this.mountCompanionPanel(this.companionTab);
    } else {
      this.renderReadOnlyView();
    }

    if (typeof this.onRequestRefresh === 'function') {
      this.onRequestRefresh('open');
    }
  }

  renderUpdateBanner({ text = '', actions = [] } = {}) {
    const bar = this.rootEl?.querySelector('.hcx-update-bar');
    if (!bar) return;
    if (!text) {
      bar.classList.add('is-hidden');
      bar.replaceChildren();
      return;
    }
    bar.classList.remove('is-hidden');
    bar.replaceChildren();
    const msg = document.createElement('div');
    msg.className = 'hcx-update-msg';
    msg.textContent = text;
    const acts = document.createElement('div');
    acts.className = 'hcx-update-acts';
    for (const item of actions) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'hcx-btn' + (item.gold ? ' is-gold' : '');
      b.textContent = item.label;
      b.onclick = item.onClick;
      acts.append(b);
    }
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'hcx-btn';
    closeBtn.textContent = '关闭';
    closeBtn.onclick = () => this.renderUpdateBanner({});
    acts.append(closeBtn);
    bar.append(msg, acts);
  }

  async checkExtensionUpdate() {
    this.renderUpdateBanner({ text: '正在连接 GitHub 检查最新版本（当前 v' + HCX_EXT_VERSION + '）…' });
    try {
      let commitFull = '';
      let commitShort = '';
      let commitMsg = '';
      try {
        const cres = await fetch(HCX_REMOTE_COMMIT, { cache: 'no-store' });
        if (cres.ok) {
          const cj = await cres.json();
          commitFull = String(cj?.sha || '').trim();
          commitShort = commitFull.slice(0, 7);
          commitMsg = String(cj?.commit?.message || '').split('\n')[0].slice(0, 42);
        }
      } catch {}
      // 优先按具体 commit sha 拉取 manifest.json，彻底绕过 raw.githubusercontent.com 5 分钟 CDN 缓存
      const manifestUrl = commitFull
        ? ('https://raw.githubusercontent.com/Flash2Livve/SillyTavern-HongChenXianLu/' + commitFull + '/manifest.json')
        : (HCX_REMOTE_MANIFEST + '?t=' + Date.now());
      const res = await fetch(manifestUrl, { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const remoteManifest = await res.json();
      const remoteVer = String(remoteManifest?.version || '').trim() || HCX_EXT_VERSION;
      const diff = compareSemver(remoteVer, HCX_EXT_VERSION);
      const pill = this.rootEl?.querySelector('.hcx-ver-pill');
      if (pill) pill.classList.toggle('has-update', diff > 0);
      const extra = commitShort ? ('（最新提交 ' + commitShort + (commitMsg ? ' · ' + commitMsg : '') + '）') : '';
      if (diff > 0) {
        this.renderUpdateBanner({
          text: '✦ 发现新版本 v' + remoteVer + '（当前 v' + HCX_EXT_VERSION + '）' + extra,
          actions: [{ label: '✦ 一键更新', gold: true, onClick: () => this.runExtensionUpdate(remoteVer) }],
        });
      } else {
        this.renderUpdateBanner({
          text: '✦ 当前已是最新版 v' + HCX_EXT_VERSION + extra,
          actions: [{ label: '强制拉取最新', onClick: () => this.runExtensionUpdate(remoteVer) }],
        });
      }
    } catch (err) {
      this.renderUpdateBanner({
        text: '检查更新失败（' + (err?.message || '网络不可达') + '），可检查网络或前往酒馆扩展页手动更新。',
        actions: [{
          label: '复制仓库地址',
          onClick: () => {
            navigator.clipboard?.writeText?.(HCX_GITHUB_REPO).catch(() => {});
            this.renderUpdateBanner({ text: '已复制 GitHub 仓库地址：' + HCX_GITHUB_REPO });
          },
        }],
      });
    }
  }

  async runExtensionUpdate(targetVer = '') {
    this.renderUpdateBanner({ text: '正在定位扩展安装目录并请求酒馆拉取更新，请稍候…' });
    const getHeaders = () => {
      try {
        if (typeof window.SillyTavern?.getContext === 'function') {
          const ctx = window.SillyTavern.getContext();
          if (typeof ctx?.getRequestHeaders === 'function') return ctx.getRequestHeaders();
        }
        if (typeof window.getRequestHeaders === 'function') return window.getRequestHeaders();
      } catch {}
      return { 'Content-Type': 'application/json' };
    };
    const headers = getHeaders();
    const tries = [];
    const seen = new Set();
    const pushTry = (extensionName, global) => {
      const name = String(extensionName || '').trim();
      if (!name) return;
      const key = `${name}|${global ? 1 : 0}`;
      if (seen.has(key)) return;
      seen.add(key);
      tries.push({ extensionName: name, global: Boolean(global) });
    };

    // 1. 优先调用酒馆 /api/extensions/discover 精准获取当前插件的真实目录名与作用域（local/global）
    try {
      const dres = await fetch('/api/extensions/discover', { headers });
      if (dres.ok) {
        const list = await dres.json();
        if (Array.isArray(list)) {
          const hit = list.find((it) => {
            const n = String(it?.name || '');
            const dn = String(it?.display_name || '');
            return dn.includes('问仙玉牒') || /HongChenXianLu/i.test(n);
          });
          if (hit && hit.name) {
            const isGlobal = hit.type === 'global';
            const rawName = String(hit.name);
            const shortName = rawName.replace(/^third-party\//i, '');
            pushTry(rawName, isGlobal);
            pushTry(shortName, isGlobal);
            pushTry(rawName, !isGlobal);
            pushTry(shortName, !isGlobal);
          }
        }
      }
    } catch {}

    // 2. 兜底从 import.meta.url 解析目录名（兼容 /scripts/extensions/ 与 /extensions/）
    try {
      const m = String(import.meta.url || '').match(/\/(?:scripts\/)?extensions\/(.+?)\/ui\.js(?:[?#]|$)/i);
      if (m && m[1]) {
        const guessed = decodeURIComponent(m[1]);
        const shortGuess = guessed.replace(/^third-party\//i, '');
        pushTry(guessed, false);
        pushTry(shortGuess, false);
        pushTry(guessed, true);
        pushTry(shortGuess, true);
      }
    } catch {}

    // 3. 常见默认名兜底
    for (const n of ['third-party/SillyTavern-HongChenXianLu', 'SillyTavern-HongChenXianLu']) {
      pushTry(n, false);
      pushTry(n, true);
    }

    let lastErr = '';
    for (const payload of tries) {
      try {
        const res = await fetch('/api/extensions/update', {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
        });
        if (res.ok) {
          const data = await res.json().catch(() => ({}));
          const tip = data?.isUpToDate
            ? '✦ 酒馆反馈本地扩展已是最新提交，无需重复拉取。'
            : '✦ 扩展已成功更新' + (targetVer ? '至 v' + targetVer : '') + '！请刷新页面使新版生效。';
          this.renderUpdateBanner({
            text: tip,
            actions: [{ label: '✦ 立即刷新页面', gold: true, onClick: () => window.location.reload() }],
          });
          return;
        }
        lastErr = 'HTTP ' + res.status;
      } catch (e) {
        lastErr = e?.message || '请求异常';
      }
    }
    this.renderUpdateBanner({
      text: '自动拉取失败（' + (lastErr || '接口不可用') + '），请到酒馆「扩展 → 管理扩展」中点击「问仙玉牒」的更新按钮。',
      actions: [{
        label: '复制仓库地址',
        onClick: () => {
          navigator.clipboard?.writeText?.(HCX_GITHUB_REPO).catch(() => {});
          this.renderUpdateBanner({ text: '已复制 GitHub 仓库地址：' + HCX_GITHUB_REPO });
        },
      }],
    });
  }

  dismissMoreMenu() {
    const layer = this.rootEl?.querySelector('#toolsLayer');
    const btn = this.rootEl?.querySelector('#menuButton');
    if (layer && !layer.hidden) layer.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  toggleMoreMenu() {
    const panel = this.panelEl;
    const layer = this.rootEl?.querySelector('#toolsLayer');
    const menu = this.rootEl?.querySelector('#moreTools');
    const more = this.rootEl?.querySelector('#menuButton');
    const bar = panel?.querySelector('.hcx-tools');
    if (!panel || !layer || !menu || !more || !bar) return;
    if (!layer.hidden) {
      this.dismissMoreMenu();
      return;
    }
    menu.replaceChildren();
    const isMobile = typeof window !== 'undefined' && window.matchMedia?.('(max-width:767px)')?.matches;
    const addChoices = (title, key, options) => {
      const group = document.createElement('div');
      group.className = 'hcx-preference';
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', title);
      const caption = document.createElement('div');
      caption.textContent = title;
      group.append(caption);
      const choices = document.createElement('div');
      for (const [value, label] of options) {
        const choice = document.createElement('button');
        choice.type = 'button';
        choice.dataset[key] = value;
        choice.textContent = label;
        choice.setAttribute('aria-pressed', String(this[key] === value));
        choice.onclick = () => {
          this[key] = value;
          this.bridge.writePrefs({ [key]: value });
          this.rootEl.dataset[key] = value;
          if (key === 'fontSize') this.drawerHostHandle?.setFontSize?.(value);
          for (const item of choices.children) item.setAttribute('aria-pressed', String(item === choice));
        };
        choices.append(choice);
      }
      group.append(choices);
      menu.append(group);
    };
    if (this.textOnlyMode) {
      const restore = document.createElement('button');
      restore.type = 'button';
      restore.dataset.option = 'restore-images';
      restore.textContent = '恢复立绘与场景图片';
      restore.onclick = () => {
        this.dismissMoreMenu();
        this.onToggleTextOnly?.(false);
      };
      menu.append(restore);
    }
    addChoices('字体大小', 'fontSize', [['small','小'],['normal','标准'],['large','大'],['xl','特大']]);
    addChoices('玉佩样式', 'pendantStyle', [['mini','迷你玉佩'],['full','完整玉佩']]);
    const items = [
      ['wide', '切换窗口'],
      ['theme', '主题'],
      ['lite', '特效'],
      ['refresh', '刷新楼层'],
    ];
    for (const [key, name] of items) {
      const source = bar.querySelector('[data-hcx-act="' + key + '"]');
      if (!source || source.style.display === 'none' || (key === 'wide' && isMobile)) continue;
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.option = key;
      const value = (source.textContent || '').trim();
      const label = key === 'wide' ? '切换至' + value : name;
      const extra = key === 'theme' || key === 'lite' ? value : '›';
      b.textContent = label;
      const tag = document.createElement('span');
      tag.textContent = extra;
      b.append(tag);
      b.onclick = () => {
        this.dismissMoreMenu();
        source.click();
      };
      menu.append(b);
    }
    const verBtn = document.createElement('button');
    verBtn.type = 'button';
    verBtn.dataset.option = 'check-update';
    verBtn.textContent = '检查更新';
    const verTag = document.createElement('span');
    verTag.textContent = 'v' + HCX_EXT_VERSION;
    verBtn.append(verTag);
    verBtn.onclick = () => {
      this.dismissMoreMenu();
      this.checkExtensionUpdate();
    };
    menu.append(verBtn);
        const headEl = panel.querySelector('.hcx-head');
    if (headEl) layer.style.top = headEl.offsetHeight + 'px';
    layer.hidden = false;
    more.setAttribute('aria-expanded', 'true');
    if (!layer._hcxBound) {
      layer._hcxBound = true;
      layer.addEventListener('click', (e) => {
        if (e.target === layer) this.dismissMoreMenu();
      });
    }
  }

  close() {
    if (!this.mounted) return;
    if (this.openState && this.panelEl && this.isFloatingWindowMode()) {
      const pr = this.panelEl.getBoundingClientRect();
      if (pr.width > 0 && pr.height > 0) {
        const bounds = this.computeSafeBounds(48, 48);
        const vw = this.getViewportWidth();
        const vh = this.getViewportHeight();
        const nextX = clamp(Math.round(pr.right - 48), bounds.minLeft, bounds.maxLeft);
        const nextY = clamp(Math.round(pr.top), bounds.minTop, bounds.maxTop);
        this.pendantPos = { x: nextX, y: nextY };
        this.pendantSide = nextX + 24 < vw / 2 ? 'left' : 'right';
        this.pendantTopRatio = clamp(nextY / Math.max(1, vh), 0.05, 0.9);
        this.bridge.writePrefs({
          side: this.pendantSide,
          topRatio: this.pendantTopRatio,
          pendantX: nextX,
          pendantY: nextY,
        });
      }
    }
    this.dismissMoreMenu();
    this.openState = false;
    this.diagOpen = false;
    this.rootEl.classList.remove('is-open');
    this.panelEl.setAttribute('aria-hidden', 'true');
    this.updateToolbarLabels();
    // 最小化回玉佩原位置，并彻底销毁 iframe 面板释放内存且杜绝多实例残留
    this.destroyDrawerHost();
    if (this.active) {
      this.positionPendant();
    }
  }

  isOpen() {
    return this.openState;
  }

  updateToolbarLabels() {
    if (this.mapToggleBtnEl) {
      const isMap = this.companionTab === 'map';
      this.mapToggleBtnEl.textContent = isMap ? '返卷' : '舆图';
      this.mapToggleBtnEl.classList.toggle('is-active', isMap && !this.diagOpen);
    }
    if (this.themeBtnEl) this.themeBtnEl.textContent = this.theme === 'paper' ? '宣纸' : '青玉';
    if (this.liteBtnEl) {
      this.liteBtnEl.textContent = this.lite ? '省电' : '全效';
      this.liteBtnEl.classList.toggle('is-active', this.lite);
    }
    if (this.wideBtnEl) {
      this.wideBtnEl.textContent = this.wideDesktop ? '竖屏' : '宽屏';
      this.wideBtnEl.classList.toggle('is-active', this.wideDesktop);
    }
  }

  updateHeaderSubtitle() {
    if (!this.subEl) return;
    const v = this.state.view;
    if (this.state.status === 'generating') {
      this.subEl.textContent = '等待本轮更新…';
    } else if (this.state.status === 'awaiting_update') {
      const f = v?.meta?.floorIndex;
      this.subEl.textContent = f != null ? `等待本轮更新 · 暂示旧楼 #${f}` : '等待本轮更新（新分支未写变量）';
    } else if (this.state.status === 'uninitialized') {
      this.subEl.textContent = '尚未启程 · 请先完成首楼开局';
    } else if (this.state.status === 'incomplete') {
      this.subEl.textContent = '检测到残缺数据 · 已锁定只读保护';
    } else if (v?.meta?.floorIndex != null) {
      const tag = this.isCompanionWritable() ? '完整交互' : '旧卡只读';
      this.subEl.textContent = `楼层 #${v.meta.floorIndex} · ${tag}`;
    } else if (this.isCompanionWritable()) {
      this.subEl.textContent = '配套精简卡 v2 · 六页全功能与 2.5D 舆图';
    } else {
      this.subEl.textContent = '红尘问仙录 · 只读命卷模式';
    }

    if (this.pendantDotEl) {
      this.pendantDotEl.className = 'hcx-pendant-dot';
      if (['generating', 'awaiting_update', 'uninitialized', 'incomplete'].includes(this.state.status)) {
        this.pendantDotEl.classList.add('is-warn');
      } else if (['missing_helper', 'read_error'].includes(this.state.status)) {
        this.pendantDotEl.classList.add('is-err');
      }
    }
  }

  setReadResult(res) {
    if (!res || res.stale || res.status === 'discarded') return;
    this.state.status = res.status;
    this.state.message = res.message || '';
    this.state.view = res.view || null;

    if (this.selectedPersonId && this.state.view) {
      const exists =
        this.state.view.companions.some((p) => p.id === this.selectedPersonId) ||
        this.state.view.acquaintances.some((p) => p.id === this.selectedPersonId);
      if (!exists) this.selectedPersonId = null;
    } else if (!this.state.view) {
      this.selectedPersonId = null;
    }

    if (!this.isCompanionWritable()) {
      const badge = this.tabsEl?.querySelector('.hcx-badge');
      const totalPeople = this.state.view
        ? this.state.view.counts.companions + this.state.view.counts.acquaintances
        : 0;
      if (badge) badge.textContent = String(totalPeople);
    }

    this.updateHeaderSubtitle();
    this.renderPendingResendBar(this.bridge.getPendingResend?.() || null);

    if (this.openState) {
      if (this.diagOpen) {
        this.renderDiagnosticsView();
      } else if (this.isCompanionWritable()) {
        if (this.state.status === 'uninitialized' && this.companionTab !== 'opening') {
          this.destroyDrawerHost();
          this.scrollEl.classList.remove('is-host-mode');
          this.renderUninitGuideView();
        } else if (['missing_helper', 'read_error', 'incomplete'].includes(this.state.status)) {
          this.destroyDrawerHost();
          this.renderReadOnlyView();
        } else if (this.drawerHostHandle) {
          this.drawerHostHandle.refresh(res);
        } else {
          const targetKey = this.companionTab === 'map' ? 'map' : this.companionTab === 'opening' ? 'opening' : 'status';
          if (this.mountingCompanionKey === targetKey) {
            this.pendingDrawerRefresh = true;
          } else {
            this.mountCompanionPanel(this.companionTab);
          }
        }
      } else {
        this.renderReadOnlyView();
      }
    }
  }

  switchCompanionTab(nextTab) {
    this.diagOpen = false;
    this.updateToolbarLabels();
    const targetKey = nextTab === 'map' ? 'map' : 'status';
    if (this.companionTab === nextTab && (this.drawerHostHandle || this.mountingCompanionKey === targetKey)) return;
    this.companionTab = nextTab;
    this.renderTabsBar();
    this.mountCompanionPanel(nextTab);
  }

  switchTab(nextTab) {
    if (this.tab === nextTab) return;
    this.tab = nextTab;
    this.renderTabsBar();
    this.renderReadOnlyView();
  }

  async handleAction(act, btnEl) {
    if (act === 'check-update') {
      this.checkExtensionUpdate();
      return;
    }
    if (act === 'more-menu') {
      this.toggleMoreMenu();
      return;
    }
    if (act === 'close') {
      this.dismissMoreMenu();
      this.close();
      return;
    }
    if (act === 'toggle-diag') {
      this.diagOpen = !this.diagOpen;
      this.updateToolbarLabels();
      if (this.diagOpen) {
        this.destroyDrawerHost();
        this.renderDiagnosticsView();
      } else if (this.isCompanionWritable()) {
        this.mountCompanionPanel(this.companionTab, { forceRemount: true });
      } else {
        this.renderReadOnlyView();
      }
      return;
    }
    if (act && act.startsWith('toggle-mod-')) {
      const modKey = act.slice('toggle-mod-'.length);
      const sw = this.getModuleSwitches?.() || {};
      this.onToggleModule?.(modKey, sw[modKey] === false);
      if (this.diagOpen) this.renderDiagnosticsView();
      return;
    }
    if (act && act.startsWith('enable-mod-')) {
      const modKey = act.slice('enable-mod-'.length);
      this.onToggleModule?.(modKey, true);
      return;
    }
    if (act === 'toggle-safeboot') {
      const flags = this.getSafeBootFlags?.() || {};
      const next = !(flags.openingManual && flags.sceneManual);
      this.onToggleSafeBoot?.(next);
      if (this.diagOpen) this.renderDiagnosticsView();
      return;
    }
    if (act === 'toggle-textonly') {
      this.onToggleTextOnly?.(!this.textOnlyMode);
      if (this.diagOpen) this.renderDiagnosticsView();
      return;
    }
    if (act === 'copy-diag') {
      const snap = this.getDiagnosticsSnapshot?.() || {};
      const txt = JSON.stringify(snap, null, 2);
      try {
        await navigator.clipboard?.writeText?.(txt);
        window.toastr?.success?.('已复制问仙玉牒启动诊断报告');
      } catch {
        window.toastr?.info?.('请从下方诊断记录中查看详情');
      }
      return;
    }
    if (act === 'jump-to-opening') {
      if (typeof this.onJumpToOpening === 'function') {
        this.onJumpToOpening();
      } else {
        this.diagOpen = false;
        this.companionTab = 'opening';
        this.mountCompanionPanel('opening', { forceRemount: true });
      }
      return;
    }
    if (act === 'open-opening-drawer') {
      this.diagOpen = false;
      this.companionTab = 'opening';
      this.updateToolbarLabels();
      recordBootTrace('drawer_open_opening', 'user_click');
      this.mountCompanionPanel('opening', { forceRemount: true });
      return;
    }
    if (act === 'manual-scan-floors') {
      const n = this.onManualScanFloors?.() || 0;
      if (this.diagOpen) this.renderDiagnosticsView();
      window.toastr?.info?.(`已完成一次安全楼层扫描（发现 ${n} 处面板入口，未挂常驻监听）`);
      return;
    }
    if (act === 'clear-boot-trace') {
      this.onClearBootTrace?.();
      if (this.diagOpen) this.renderDiagnosticsView();
      return;
    }
    if (act === 'toggle-map') {
      this.switchCompanionTab(this.companionTab === 'map' ? 'terminal' : 'map');
      return;
    }
    if (act === 'refresh') {
      if (typeof this.onRequestRefresh === 'function') this.onRequestRefresh('manual');
      return;
    }
    if (act === 'resend-opening-only') {
      try {
        const res = await this.bridge.resendPendingOpening?.();
        this.renderPendingResendBar(this.bridge.getPendingResend?.() || null);
        if (res?.userMessageAdded) {
          window.toastr?.success?.(res.message || '开局消息已补发确认');
        } else {
          window.toastr?.warning?.(res?.error || '未确认玩家消息新增，请稍后重试或复制文字手动发送');
        }
      } catch (err) {
        window.toastr?.error?.(err?.message || '补发开局消息失败');
      }
      return;
    }
    if (act === 'copy-pending-text') {
      const target = this.bridge.getPendingResend?.() || this.bridge.getPendingOpening?.();
      const txt = target?.text || '';
      if (txt) {
        try {
          await navigator.clipboard?.writeText?.(txt);
          window.toastr?.success?.('已复制待发送文字');
        } catch {
          window.toastr?.info?.('请打开开局书信手动复制文字');
        }
      }
      return;
    }
    if (act === 'resend-only') {
      try {
        await this.bridge.resendPending();
      } catch (err) {
        if (typeof window !== 'undefined' && window.toastr?.error) {
          window.toastr.error(err?.message || '补发失败');
        }
      }
      return;
    }
    if (act === 'dismiss-resend') {
      this.bridge.clearPendingResend?.();
      return;
    }
    if (act === 'unbind-manual') {
      this.onUnbindManual?.();
      return;
    }
    if (act === 'theme') {
      this.theme = this.theme === 'paper' ? 'jade' : 'paper';
      this.rootEl.setAttribute('data-theme', this.theme);
      this.bridge.writePrefs({ theme: this.theme });
      this.updateToolbarLabels();
      this.drawerHostHandle?.applyTheme(this.theme, this.lite, this.textOnlyMode);
      this.onThemeOrLiteChange?.(this.theme, this.lite);
      return;
    }
    if (act === 'lite') {
      this.lite = !this.lite;
      this.rootEl.setAttribute('data-lite', this.lite ? '1' : '0');
      this.bridge.writePrefs({ lite: this.lite });
      this.updateToolbarLabels();
      if (!this.lite) this.maybeApplyHeadArt();
      this.drawerHostHandle?.applyTheme(this.theme, this.lite, this.textOnlyMode);
      this.onThemeOrLiteChange?.(this.theme, this.lite);
      return;
    }
    if (act === 'wide') {
      this.wideDesktop = !this.wideDesktop;
      this.bridge.writePrefs({ wideDesktop: this.wideDesktop });
      this.updateToolbarLabels();
      this.syncWideClass();
      return;
    }
    if (act === 'talent') {
      const name = btnEl.getAttribute('data-talent') || '';
      this.expandedTalentName = this.expandedTalentName === name ? null : name;
      this.renderReadOnlyView();
      return;
    }
    if (act === 'group-companions') {
      this.rosterGroup = 'companions';
      this.selectedPersonId = null;
      this.updateRosterGroupButtons();
      this.renderRosterListOnly();
      return;
    }
    if (act === 'group-acquaintances') {
      this.rosterGroup = 'acquaintances';
      this.selectedPersonId = null;
      this.updateRosterGroupButtons();
      this.renderRosterListOnly();
      return;
    }
    if (act === 'presence-all' || act === 'presence-present' || act === 'presence-absent') {
      this.presenceFilter = act.replace('presence-', '');
      this.renderRosterListOnly();
      this.updatePresenceButtons();
      return;
    }
    if (act === 'clear-search') {
      this.searchQuery = '';
      const inp = this.panelEl.querySelector('#hcx-roster-search');
      if (inp) inp.value = '';
      this.renderRosterListOnly();
      return;
    }
    if (act === 'open-person') {
      const pid = btnEl.getAttribute('data-person-id');
      if (pid) {
        this.savedRosterScrollTop = this.scrollEl ? this.scrollEl.scrollTop : 0;
        this.selectedPersonId = pid;
        this.renderReadOnlyView();
        if (this.scrollEl) this.scrollEl.scrollTop = 0;
      }
      return;
    }
    if (act === 'back-roster') {
      this.selectedPersonId = null;
      this.renderReadOnlyView();
      const targetTop = this.savedRosterScrollTop;
      requestAnimationFrame(() => {
        if (this.scrollEl) this.scrollEl.scrollTop = targetTop;
      });
    }
  }

  renderStatusBanner() {
    const parts = [];
    if (this.state.status === 'generating') {
      parts.push(
        `<div class="hcx-banner is-warn" role="status">` +
          `<div class="hcx-banner-row"><strong>正在生成回复 · 等待本轮更新</strong>` +
          `<button type="button" class="hcx-btn" data-hcx-act="refresh">手动刷新</button></div>` +
          `<div>${esc(this.state.message || '等待本轮变量更新完成后将自动同步。')}</div>` +
        `</div>`
      );
    } else if (this.state.status === 'awaiting_update') {
      const m = this.state.view?.meta;
      parts.push(
        `<div class="hcx-banner is-warn" role="status" data-hcx-awaiting="1">` +
          `<div class="hcx-banner-row"><strong>等待本轮更新（非当前分支结果）</strong>` +
          `<button type="button" class="hcx-btn" data-hcx-act="refresh">重新读取</button></div>` +
          `<div>${esc(this.state.message)}</div>` +
          (m
            ? `<div class="hcx-meta-line">目标楼层：#${fmtNum(m.targetFloor)}（分支 #${fmtNum(m.targetSwipe)}）｜下方历史对照来源：楼层 #${fmtNum(m.floorIndex)}</div>`
            : '') +
        `</div>`
      );
    } else if (this.state.status === 'uninitialized') {
      this.subEl.textContent = '尚未启程 · 请先完成首楼开局';
    } else if (this.state.status === 'incomplete') {
      parts.push(
        `<div class="hcx-banner is-err" role="status" data-hcx-incomplete="1">` +
          `<div class="hcx-banner-row"><strong>检测到不完整存档片段 · 已锁定只读保护</strong>` +
          `<button type="button" class="hcx-btn" data-hcx-act="refresh">重新读取</button></div>` +
          `<div>${esc(this.state.message)}</div>` +
        `</div>`
      );
    }
    if (this.state.view?.meta?.fallbackNotice) {
      parts.push(
        `<div class="hcx-banner is-warn" role="status">` +
          `<div>读取容错提示：${esc(this.state.view.meta.fallbackNotice)}</div>` +
        `</div>`
      );
    }
    if (this.bridge.isAssetDegraded() && this.tab === 'roster' && !this.isCompanionWritable()) {
      parts.push(
        `<div class="hcx-banner is-warn" role="status">` +
          `<div>未读取到本卡内置图库，已自动切换为轻量化势力纹章占位图，文字与存档不受影响。</div>` +
        `</div>`
      );
    }
    return parts.join('');
  }

  renderEmptyState(kind, title, desc) {
    const cls = kind === 'err' ? 'hcx-banner is-err' : 'hcx-banner is-warn';
    const unbindBtn =
      this.state.cardInfo?.mode === 'manual_binding'
        ? `<button type="button" class="hcx-btn hcx-btn-danger" data-hcx-act="unbind-manual">解除当前角色绑定</button>`
        : '';
    return (
      `<div class="${cls}" role="status">` +
        `<strong>${esc(title)}</strong>` +
        `<div>${esc(desc)}</div>` +
        `<div class="hcx-banner-row">` +
          `<button type="button" class="hcx-btn" data-hcx-act="refresh">重新读取当前楼层</button>` +
          unbindBtn +
        `</div>` +
      `</div>`
    );
  }

  renderReadOnlyView() {
    if (!this.scrollEl) return;
    this.scrollEl.classList.remove('is-host-mode');
    const { status, view, message } = this.state;

    if (!view) {
      if (status === 'generating') {
        this.scrollEl.innerHTML = this.renderEmptyState('warn', '等待本轮更新', message || '当前回复正在生成中。');
        return;
      }
      if (status === 'missing_helper') {
        this.scrollEl.innerHTML = this.renderEmptyState('err', '未检测到酒馆助手 / MVU 读取接口', message || '请确认已启用酒馆助手。');
        return;
      }
      if (status === 'read_error') {
        this.scrollEl.innerHTML = this.renderEmptyState('err', '读档失败', message || '读取当前楼层变量时发生异常。');
        return;
      }
      if (status === 'incomplete') {
        this.scrollEl.innerHTML = this.renderEmptyState('err', '存档片段不完整（已锁定只读）', message);
        return;
      }
      this.scrollEl.innerHTML = this.renderEmptyState('warn', '当前聊天尚未初始化存档', message || '请完成开局设定后刷新。');
      return;
    }

    if (this.tab === 'profile' || this.isCompanionWritable()) {
      this.scrollEl.innerHTML = this.renderStatusBanner() + this.renderProfileHtml(view);
      return;
    }

    if (this.selectedPersonId) {
      const person =
        view.companions.find((p) => p.id === this.selectedPersonId) ||
        view.acquaintances.find((p) => p.id === this.selectedPersonId);
      if (person) {
        this.scrollEl.innerHTML = this.renderStatusBanner() + this.renderPersonDetailHtml(person);
        return;
      }
      this.selectedPersonId = null;
    }

    const existingSearch = this.scrollEl.querySelector('#hcx-roster-search');
    const existingList = this.scrollEl.querySelector('#hcx-roster-list');
    const existingStatusSlot = this.scrollEl.querySelector('#hcx-status-slot');
    if (existingSearch && existingList && existingStatusSlot) {
      existingStatusSlot.innerHTML = this.renderStatusBanner();
      this.updateRosterGroupButtons();
      this.updatePresenceButtons();
      this.renderRosterListOnly();
      return;
    }

    this.scrollEl.innerHTML =
      `<div id="hcx-status-slot">${this.renderStatusBanner()}</div>` +
      this.renderRosterShellHtml(view);
    this.renderRosterListOnly();
  }

  renderProfileHtml(view) {
    const p = view.player;
    const cal = view.calendar;
    const cave = view.cave;
    const c = view.counts;
    const isFallback = Boolean(view.meta?.isFallbackFloor);

    const dateText = `第 ${fmtNum(cal.year)} 纪 · ${esc(cal.season)} ${fmtNum(cal.day)} 日 · ${esc(cal.period)}`;
    const spiritPct = p.spiritPower === null ? 0 : clamp(p.spiritPower, 0, 100);
    const staminaPct = p.stamina === null || !p.staminaMax ? 0 : clamp(Math.round((p.stamina / p.staminaMax) * 100), 0, 100);
    const ctrlPct = p.mindControl === null ? 0 : clamp(p.mindControl, 0, 100);
    const bodyPct = p.physique === null ? 0 : clamp(p.physique, 0, 100);

    const expandedTalent = this.expandedTalentName ? p.talents.find((t) => t.n === this.expandedTalentName) : null;
    const talentButtons = p.talents
      .map((t) => {
        const rankCls = t.r === 'SSR' ? 'is-ssr' : t.r === 'SR' ? 'is-sr' : 'is-r';
        return (
          `<button type="button" class="hcx-talent-btn ${rankCls}${this.expandedTalentName === t.n ? ' is-active' : ''}" data-hcx-act="talent" data-talent="${esc(t.n)}">` +
            `<span>✦ ${esc(t.n)}</span><span class="hcx-talent-rank">${esc(t.r)}</span>` +
          `</button>`
        );
      })
      .join('');

    const talentDetailHtml = expandedTalent
      ? `<div class="hcx-inline-note"><strong>✦ ${esc(expandedTalent.n)}（${esc(expandedTalent.r)}）</strong><div>${esc(expandedTalent.d)}</div></div>`
      : '';
    const oldFateLabel = p.oldFateEnabled === null ? '未记录' : p.oldFateEnabled ? '旧缘：开' : '旧缘：关';
    const ledgerHtml = view.ledger.length
      ? view.ledger.slice().reverse().map((line) => `<div>• ${esc(line)}</div>`).join('')
      : '<div>暂无近期收支流水</div>';
    const manualUnbindRow =
      this.state.cardInfo?.mode === 'manual_binding'
        ? `<div style="margin-top:6px"><button type="button" class="hcx-btn hcx-btn-danger" data-hcx-act="unbind-manual">解除当前角色的手动绑定</button></div>`
        : '';

    return (
      `<section class="hcx-card${isFallback ? ' is-fallback' : ''}" aria-label="修士概览">` +
        `<div class="hcx-hero">` +
          `<div class="hcx-avatar-glyph" aria-hidden="true">${esc((p.daoName || '道').slice(0, 1))}</div>` +
          `<div class="hcx-hero-main">` +
            `<div class="hcx-name-row">` +
              `<span class="hcx-hero-name">${esc(p.daoName)}</span>` +
              `<span class="hcx-pill is-gold">${esc(p.realm)}</span>` +
              `<span class="hcx-pill">${esc(p.origin)}</span>` +
              (isFallback ? `<span class="hcx-pill is-warn">旧楼 #${fmtNum(view.meta.floorIndex)} 历史对照</span>` : '') +
            `</div>` +
            `<div class="hcx-jade-slips">` +
              `<span class="hcx-slip"><span class="hcx-slip-k">地</span>${esc(p.location)}</span>` +
              `<span class="hcx-slip"><span class="hcx-slip-k">时</span>${dateText}</span>` +
            `</div>` +
          `</div>` +
        `</div>` +
        `<div class="hcx-name-row">` +
          `<span class="hcx-pill">${esc(p.difficulty)}</span>` +
          `<span class="hcx-pill">${esc(p.flavorMode)}</span>` +
          `<span class="hcx-pill">${esc(p.emotionMode)}</span>` +
          `<span class="hcx-pill">${esc(oldFateLabel)}</span>` +
        `</div>` +
      `</section>` +
      `<section class="hcx-card${isFallback ? ' is-fallback' : ''}" aria-label="核心资源与洞府">` +
        `<div class="hcx-kpi-grid">` +
          `<div class="hcx-kpi"><div class="hcx-kpi-top"><span>境界与灵力</span><span>${fmtNum(p.spiritPower)}/100</span></div><div class="hcx-kpi-val">${esc(p.realm)}</div><div class="hcx-bar"><i style="width:${spiritPct}%"></i></div></div>` +
          `<div class="hcx-kpi"><div class="hcx-kpi-top"><span>名下道侣</span><span>在场 ${c.presentCount}</span></div><div class="hcx-kpi-val">${c.companions} / ${fmtNum(cave.capacity)}</div><div class="hcx-kpi-sub">城中熟人 ${c.acquaintances} 位</div></div>` +
          `<div class="hcx-kpi"><div class="hcx-kpi-top"><span>灵石</span><span>流通货币</span></div><div class="hcx-kpi-val">${fmtNum(p.spiritStones)}</div><div class="hcx-kpi-sub">只读查看</div></div>` +
          `<div class="hcx-kpi"><div class="hcx-kpi-top"><span>气运点</span><span>合欢天道</span></div><div class="hcx-kpi-val">${fmtNum(p.luckPoints)}</div><div class="hcx-kpi-sub">寻芳与破妄消耗项</div></div>` +
        `</div>` +
      `</section>` +
      `<section class="hcx-card" aria-label="先天禀赋">` +
        `<h3 class="hcx-section-title"><span>✦ 先天禀赋</span><span class="hcx-pill">${p.talentsDerived ? '旧档稳定推导 · 只读' : '存档记录'}</span></h3>` +
        `<div class="hcx-talents">${talentButtons}</div>${talentDetailHtml}` +
      `</section>` +
      `<section class="hcx-card" aria-label="修士体能与道心">` +
        `<h3 class="hcx-section-title"><span>✦ 体能与道心</span></h3>` +
        `<div class="hcx-stat-list">` +
          `<div class="hcx-stat-row"><div class="hcx-stat-head"><span>精力</span><strong>${fmtNum(p.stamina)} / ${fmtNum(p.staminaMax)}</strong></div><div class="hcx-bar"><i class="is-jade" style="width:${staminaPct}%"></i></div></div>` +
          `<div class="hcx-stat-row"><div class="hcx-stat-head"><span>道心定力</span><strong>${fmtNum(p.mindControl)} / 100</strong></div><div class="hcx-bar"><i style="width:${ctrlPct}%"></i></div></div>` +
          (p.physique !== null ? `<div class="hcx-stat-row"><div class="hcx-stat-head"><span>体魄</span><strong>${fmtNum(p.physique)} / 100</strong></div><div class="hcx-bar"><i class="is-red" style="width:${bodyPct}%"></i></div></div>` : '') +
        `</div>` +
      `</section>` +
      `<section class="hcx-card" aria-label="洞府概况">` +
        `<h3 class="hcx-section-title"><span>✦ 洞府概况</span><span class="hcx-pill is-gold">Lv.${fmtNum(cave.level)}</span></h3>` +
        `<div class="hcx-kv-grid">` +
          `<div class="hcx-kv"><span>洞府名称</span><strong>${esc(cave.name)}</strong></div>` +
          `<div class="hcx-kv"><span>灵脉品阶</span><strong>${esc(cave.veinGrade)}</strong></div>` +
          `<div class="hcx-kv"><span>主殿留宿</span><strong>${esc(cave.masterStay || '暂无指定')}</strong></div>` +
          `<div class="hcx-kv"><span>双修渡劫次数</span><strong>${fmtNum(c.dualCultivation)}</strong></div>` +
        `</div>` +
      `</section>` +
      `<details class="hcx-details"><summary><span>✦ 近期收支流水（${view.ledger.length} 笔）</span><span>展开 ▾</span></summary><div class="hcx-details-body">${ledgerHtml}</div></details>` +
      `<details class="hcx-details"><summary><span>✦ 存档来源与权限说明</span><span>展开 ▾</span></summary><div class="hcx-details-body">` +
        `<div>当前数据楼层：#${fmtNum(view.meta.floorIndex)}（分支 #${fmtNum(view.meta.swipeId)}）</div>` +
        `<div>读取通道：${esc(view.meta.source)}</div>` +
        `<div>旧版 1.2.1 独立卡与手动绑定卡默认处于只读保护模式；如需使用扩展内完整六页写档与瘦身正文，请导入《红尘问仙录·玉牒配套版》。</div>` +
        manualUnbindRow +
      `</div></details>`
    );
  }

  renderRosterShellHtml(view) {
    return (
      `<div class="hcx-roster-controls">` +
        `<div class="hcx-seg-row" role="tablist" aria-label="人脉分组">` +
          `<button type="button" class="hcx-btn${this.rosterGroup === 'companions' ? ' is-active' : ''}" data-hcx-act="group-companions">名下道侣 (${view.counts.companions})</button>` +
          `<button type="button" class="hcx-btn${this.rosterGroup === 'acquaintances' ? ' is-active' : ''}" data-hcx-act="group-acquaintances">城中熟人 (${view.counts.acquaintances})</button>` +
        `</div>` +
        `<div class="hcx-search-wrap">` +
          `<input id="hcx-roster-search" class="hcx-input" type="search" placeholder="按姓名、势力、尊号或住处搜索…" value="${esc(this.searchQuery)}" aria-label="搜索人脉" />` +
          `<button type="button" class="hcx-btn" data-hcx-act="clear-search" aria-label="清空搜索">清空</button>` +
        `</div>` +
        `<div class="hcx-seg-row" aria-label="在场筛选">` +
          `<button type="button" class="hcx-btn${this.presenceFilter === 'all' ? ' is-active' : ''}" data-hcx-act="presence-all">全部</button>` +
          `<button type="button" class="hcx-btn${this.presenceFilter === 'present' ? ' is-active' : ''}" data-hcx-act="presence-present">仅在场</button>` +
          `<button type="button" class="hcx-btn${this.presenceFilter === 'absent' ? ' is-active' : ''}" data-hcx-act="presence-absent">仅离场</button>` +
        `</div>` +
      `</div>` +
      `<div id="hcx-roster-list" class="hcx-person-list"></div>`
    );
  }

  updateRosterGroupButtons() {
    if (!this.panelEl || !this.state.view) return;
    const cBtn = this.panelEl.querySelector('[data-hcx-act="group-companions"]');
    const aBtn = this.panelEl.querySelector('[data-hcx-act="group-acquaintances"]');
    if (cBtn) {
      cBtn.textContent = `名下道侣 (${this.state.view.counts.companions})`;
      cBtn.classList.toggle('is-active', this.rosterGroup === 'companions');
    }
    if (aBtn) {
      aBtn.textContent = `城中熟人 (${this.state.view.counts.acquaintances})`;
      aBtn.classList.toggle('is-active', this.rosterGroup === 'acquaintances');
    }
  }

  updatePresenceButtons() {
    if (!this.panelEl) return;
    for (const key of ['all', 'present', 'absent']) {
      const btn = this.panelEl.querySelector(`[data-hcx-act="presence-${key}"]`);
      if (btn) btn.classList.toggle('is-active', this.presenceFilter === key);
    }
  }

  renderRosterListOnly() {
    const listEl = this.panelEl?.querySelector('#hcx-roster-list');
    const view = this.state.view;
    if (!listEl || !view) return;

    const source = this.rosterGroup === 'companions' ? view.companions : view.acquaintances;
    const q = this.searchQuery.trim().toLowerCase();
    const filtered = source.filter((item) => {
      if (this.presenceFilter === 'present' && !item.isPresent) return false;
      if (this.presenceFilter === 'absent' && item.isPresent) return false;
      if (!q) return true;
      return `${item.name} ${item.faction} ${item.title} ${item.residence} ${item.id}`.toLowerCase().includes(q);
    });

    if (!source.length) {
      const emptyTip =
        this.rosterGroup === 'companions'
          ? '当前存档暂无名下道侣（54 位预设人物仅在结缘后计入人脉）。'
          : '当前存档暂无其他城中熟人或客卿记录。';
      listEl.innerHTML = `<div class="hcx-empty"><div>${esc(emptyTip)}</div></div>`;
      return;
    }

    if (!filtered.length) {
      listEl.innerHTML = `<div class="hcx-empty"><div>没有符合当前筛选条件的人物。</div><button type="button" class="hcx-btn" data-hcx-act="clear-search">清空搜索词</button></div>`;
      return;
    }

    listEl.innerHTML = filtered
      .map((item) => {
        const basePort = this.bridge.resolvePortrait(item.id, item.faction);
        const thumbUrl = this.textOnlyMode
          ? null
          : this.assets?.resolveStarThumb?.(item.id) || this.assets?.resolveStarPortrait?.(item.id);
        const port = this.textOnlyMode
          ? { src: basePort.placeholder, fallback: basePort.placeholder, placeholder: basePort.placeholder }
          : thumbUrl
            ? { ...basePort, src: thumbUrl, fallback: basePort.src }
            : basePort;
        const presenceCls = item.isPresent ? 'is-jade' : '';
        const bondPreview = item.bond ? item.bond : '暂无前尘羁绊';
        const favorPct = item.favor === null ? 0 : clamp(item.favor, 0, 100);
        return (
          `<button type="button" class="hcx-person-card" data-hcx-act="open-person" data-person-id="${esc(item.id)}">` +
            `<div class="hcx-portrait-frame"><img class="hcx-portrait-thumb" src="${esc(port.src)}" data-fb1="${esc(port.fallback)}" data-fb2="${esc(port.placeholder)}" alt="${esc(item.name)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" /></div>` +
            `<div class="hcx-person-body">` +
              `<div class="hcx-person-top"><span class="hcx-person-name">${esc(item.name)}</span><span class="hcx-pill ${presenceCls}">${esc(item.presenceRaw)}</span></div>` +
              `<div class="hcx-person-title">${esc(item.faction)} · ${esc(item.realm)}</div>` +
              `<div class="hcx-person-meta">住处：${esc(item.residence)}${item.duplicateName ? ` · ID:${esc(item.id)}` : ''}</div>` +
              `<div class="hcx-favor-mini"><span>好感 ${fmtNum(item.favor)}</span><div class="hcx-bar"><i style="width:${favorPct}%"></i></div></div>` +
              `<div class="hcx-person-bond">${esc(bondPreview)}</div>` +
            `</div>` +
          `</button>`
        );
      })
      .join('');
  }

  renderPersonDetailHtml(person) {
    const basePort = this.bridge.resolvePortrait(person.id, person.faction);
    const starUrl = this.textOnlyMode ? null : this.assets?.resolveStarPortrait?.(person.id);
    const port = this.textOnlyMode
      ? { src: basePort.placeholder, fallback: basePort.placeholder, placeholder: basePort.placeholder }
      : starUrl
        ? { ...basePort, src: starUrl, fallback: basePort.src }
        : basePort;
    const presenceCls = person.isPresent ? 'is-jade' : '';
    const favorPct = person.favor === null ? 0 : clamp(person.favor, 0, 100);
    const obeyPct = person.obey === null ? 0 : clamp(person.obey, 0, 100);
    const abilityEntries = person.abilities
      ? Object.entries(person.abilities).filter(([, v]) => v !== null && v !== undefined)
      : [];
    const abilityHtml = abilityEntries.length
      ? `<section class="hcx-card" aria-label="十维能力"><h3 class="hcx-section-title"><span>✦ 仙姿十维图谱（只读）</span></h3><div class="hcx-ab-grid">${abilityEntries
          .map(([k, v]) => {
            const n = Number(v);
            const pct = Number.isFinite(n) ? clamp(n, 0, 100) : 0;
            return `<div class="hcx-ab-item"><div class="hcx-ab-head"><span>${esc(k)}</span><strong>${esc(fmtNum(v))}</strong></div><div class="hcx-bar"><i style="width:${pct}%"></i></div></div>`;
          })
          .join('')}</div></section>`
      : '';

    return (
      `<div class="hcx-detail-bar"><button type="button" class="hcx-btn" data-hcx-act="back-roster">← 返回名册</button><span class="hcx-pill ${presenceCls}">${esc(person.presenceRaw)}</span></div>` +
      `<section class="hcx-card" aria-label="人物详情">` +
        `<div class="hcx-detail-hero">` +
          `<div class="hcx-portrait-lg-frame"><img class="hcx-portrait-lg" src="${esc(port.src)}" data-fb1="${esc(port.fallback)}" data-fb2="${esc(port.placeholder)}" alt="${esc(person.name)}" referrerpolicy="no-referrer" /></div>` +
          `<div class="hcx-hero-main">` +
            `<div class="hcx-name-row"><span class="hcx-hero-name">${esc(person.name)}</span><span class="hcx-pill is-gold">${esc(person.camp)}</span></div>` +
            `<div class="hcx-person-title">${esc(person.title)}</div>` +
            `<div class="hcx-meta-line">势力：<strong>${esc(person.faction)}</strong> · 境界：<strong>${esc(person.realm)}</strong></div>` +
            `<div class="hcx-meta-line">铭牌：<strong>${esc(person.badge)}</strong></div>` +
            `<div class="hcx-detail-id">人物键：${esc(person.id)}</div>` +
          `</div>` +
        `</div>` +
        `<div class="hcx-stat-list">` +
          `<div class="hcx-stat-row"><div class="hcx-stat-head"><span>好感度</span><strong>${fmtNum(person.favor)} / 100</strong></div><div class="hcx-bar"><i style="width:${favorPct}%"></i></div></div>` +
          `<div class="hcx-stat-row"><div class="hcx-stat-head"><span>顺从度</span><strong>${fmtNum(person.obey)} / 100</strong></div><div class="hcx-bar"><i class="is-jade" style="width:${obeyPct}%"></i></div></div>` +
        `</div>` +
        `<div class="hcx-kv-grid">` +
          `<div class="hcx-kv"><span>当前在场</span><strong>${esc(person.presenceRaw)}</strong></div>` +
          `<div class="hcx-kv"><span>心魔状态</span><strong>${esc(person.demonState)}</strong></div>` +
          `<div class="hcx-kv"><span>当前住处</span><strong>${esc(person.residence)}</strong></div>` +
          `<div class="hcx-kv"><span>所属宗门</span><strong>${esc(person.faction)}</strong></div>` +
        `</div>` +
      `</section>` +
      `<section class="hcx-card" aria-label="前尘与羁绊"><h3 class="hcx-section-title"><span>✦ 前尘与羁绊</span></h3><div class="hcx-letter-box">${esc(person.bond || '暂无前尘羁绊')}</div></section>` +
      abilityHtml
    );
  }

  renderDiagnosticsView() {
    if (!this.scrollEl) return;
    this.scrollEl.classList.remove('is-host-mode');
    const snap = this.getDiagnosticsSnapshot?.() || {};
    const env = snap.env || detectRuntimeEnv();
    const sw = snap.switches || { opening: true, status: true, map: true, scene: true };
    const safeBoot = snap.safeBoot || { openingManual: false, sceneManual: false, source: 'auto' };
    const assets = snap.assets || {};
    const counters = snap.counters || {};
    const activePanels = Array.isArray(snap.activePanels) ? snap.activePanels : [];
    const failedPanels = Array.isArray(snap.failedPanels) ? snap.failedPanels : [];
    const events = Array.isArray(snap.recentEvents) ? snap.recentEvents : [];

    const modRows = [
      ['opening', '开局问仙卷（首楼）', '关闭后保留首楼原文，不挂载开局面板'],
      ['status', '天机状态栏（六大页）', '关闭后玉牒仅显示原生文字摘要，不创建状态栏 iframe'],
      ['map', '九州 2.5D 舆图', '关闭后暂停地图面板加载，节省大图显存'],
      ['scene', '正文剧情面板（传音/悬赏等）', '关闭后全部正文面板直接展示原始纯文本'],
    ]
      .map(([k, title, desc]) => {
        const on = sw[k] !== false;
        return (
          `<div class="hcx-diag-switch-row">` +
            `<div class="hcx-diag-switch-info"><strong>${esc(title)}</strong><span>${esc(desc)}</span></div>` +
            `<button type="button" class="hcx-btn${on ? ' is-active' : ''}" data-hcx-act="toggle-mod-${k}">${on ? '已开启' : '已关闭'}</button>` +
          `</div>`
        );
      })
      .join('');

    const safeOn = Boolean(safeBoot.openingManual || safeBoot.sceneManual);
    const failedHtml = failedPanels.length
      ? failedPanels
          .map((f) => `<div class="hcx-diag-err-line">• [${esc(f.mode)}:${esc(f.panelKey)}] ${esc(f.reason)}</div>`)
          .join('')
      : '<div class="hcx-meta-line">暂无面板加载异常记录。</div>';

    const activeHtml = activePanels.length
      ? activePanels
          .map((p) => `<span class="hcx-pill is-jade">${esc(p.mode)}:${esc(p.panelKey)}${p.floorIndex != null ? `#${p.floorIndex}` : ''}</span>`)
          .join('')
      : '<span class="hcx-pill">当前 0 个活跃 iframe 实例</span>';

    const timelineHtml = events.length
      ? events
          .slice()
          .reverse()
          .map(
            (ev) =>
              `<div class="hcx-diag-log is-${esc(ev.level || 'info')}">` +
                `<span>+${fmtNum(ev.relMs)}ms</span> <b>${esc(ev.type)}</b> ${esc(ev.detail)}` +
              `</div>`
          )
          .join('')
      : '<div class="hcx-meta-line">暂无启动日志</div>';

    const bootTrace = Array.isArray(snap.bootTrace) ? snap.bootTrace : [];
    const bootTraceHtml = bootTrace.length
      ? bootTrace
          .slice()
          .reverse()
          .map(
            (tr) =>
              `<div class="hcx-diag-log">` +
                `<span>${esc(tr.v || '')}</span> <b>${esc(tr.s || '')}</b> ${esc(tr.d || '')}` +
              `</div>`
          )
          .join('')
      : '<div class="hcx-meta-line">暂无持久化启动轨迹</div>';

    this.scrollEl.innerHTML =
      `<section class="hcx-card" data-hcx-diag-panel="1" aria-label="iOS 安全启动与诊断概览">` +
        `<div class="hcx-banner-row">` +
          `<h3 class="hcx-section-title"><span>✦ 启动诊断与稳定性开关</span></h3>` +
          `<div style="display:flex;gap:6px">` +
            `<button type="button" class="hcx-btn" data-hcx-act="copy-diag">复制诊断</button>` +
            `<button type="button" class="hcx-btn hcx-btn-gold" data-hcx-act="toggle-diag">返回面板</button>` +
          `</div>` +
        `</div>` +
        `<div class="hcx-kv-grid">` +
          `<div class="hcx-kv"><span>当前版本 / 阶段</span><strong>${esc(snap.version || '2.0.11')} · ${esc(snap.stage || 'ready')}</strong></div>` +
          `<div class="hcx-kv"><span>运行环境</span><strong>${env.isIOS ? 'iOS/iPadOS' : env.isTouchMobile ? '触屏移动' : '桌面'}${env.isTauri ? ' · Tauri' : ''}${safeBoot.zeroTouchBoot ? ' · 零侵入' : ''}</strong></div>` +
          `<div class="hcx-kv"><span>活跃 iframe 实例</span><strong>${fmtNum(snap.activePanelCount ?? 0)} 个</strong></div>` +
          `<div class="hcx-kv"><span>已请求图片资源</span><strong>总 ${fmtNum(assets.requestedCount ?? 0)}（缩略 ${fmtNum(assets.thumbRequestedCount ?? 0)} / 高清 ${fmtNum(assets.portraitRequestedCount ?? 0)} / 场景 ${fmtNum(assets.webpRequestedCount ?? 0)}）</strong></div>` +
          `<div class="hcx-kv"><span>楼层扫描 / 跳过自触发</span><strong>${fmtNum(counters.floorScans ?? 0)} 次 / 拦截 ${fmtNum(counters.floorScanSkippedSelf ?? 0)} 次</strong></div>` +
          `<div class="hcx-kv"><span>高度同步 / 回环熔断</span><strong>${fmtNum(counters.heightSyncRuns ?? 0)} 次 / 熔断 ${fmtNum(counters.heightSyncLoopGuards ?? 0)} 次</strong></div>` +
        `</div>` +
        `<div class="hcx-name-row">${activeHtml}</div>` +
        (this.isCompanionWritable()
          ? `<div class="hcx-banner-row" style="margin-top:4px">` +
              `<button type="button" class="hcx-btn hcx-btn-gold" data-hcx-act="open-opening-drawer">✦ 玉牒内打开四步开局</button>` +
              `<button type="button" class="hcx-btn" data-hcx-act="manual-scan-floors">单次扫描正文面板</button>` +
            `</div>`
          : '') +
      `</section>` +
      `<section class="hcx-card" aria-label="iOS 专项排查开关">` +
        `<h3 class="hcx-section-title"><span>✦ iPhone / iOS 稳定性专项开关</span></h3>` +
        `<div class="hcx-diag-switch-row">` +
          `<div class="hcx-diag-switch-info"><strong>纯文字无图片诊断模式</strong><span>开启后彻底禁止加载任何立绘与场景 WebP（0 图片请求），用于定位白屏是否由图片解码引发</span></div>` +
          `<button type="button" class="hcx-btn${this.textOnlyMode ? ' is-active hcx-btn-gold' : ''}" data-hcx-act="toggle-textonly">${this.textOnlyMode ? '已开启（0图）' : '未开启'}</button>` +
        `</div>` +
        `<div class="hcx-diag-switch-row">` +
          `<div class="hcx-diag-switch-info"><strong>手机端安全启动（手动展开开局与正文）</strong><span>进入聊天 0 自动 iframe，点击后再加载（来源：${esc(safeBoot.source)}）</span></div>` +
          `<button type="button" class="hcx-btn${safeOn ? ' is-active' : ''}" data-hcx-act="toggle-safeboot">${safeOn ? '已开启' : '未开启'}</button>` +
        `</div>` +
        `<div class="hcx-diag-switch-row">` +
          `<div class="hcx-diag-switch-info"><strong>省电低耗模式（iOS 默认开启）</strong><span>关闭首页自动轮播、粒子画布、光效动画与高开销 backdrop-filter 模糊</span></div>` +
          `<button type="button" class="hcx-btn${this.lite ? ' is-active' : ''}" data-hcx-act="lite">${this.lite ? '省电中' : '全效中'}</button>` +
        `</div>` +
      `</section>` +
      `<section class="hcx-card" aria-label="四大模块独立开关">` +
        `<h3 class="hcx-section-title"><span>✦ 面板独立开关与故障隔离</span></h3>` +
        modRows +
      `</section>` +
      `<section class="hcx-card" aria-label="异常记录">` +
        `<h3 class="hcx-section-title"><span>✦ 面板异常隔离记录（${failedPanels.length}）</span></h3>` +
        failedHtml +
      `</section>` +
      `<details class="hcx-details" open><summary><span>✦ 持久化启动轨迹（防白屏重启丢失，${bootTrace.length} 条）</span><span>收起 ▾</span></summary><div class="hcx-details-body"><div style="margin-bottom:4px"><button type="button" class="hcx-btn" data-hcx-act="clear-boot-trace">清空轨迹</button></div>${bootTraceHtml}</div></details>` +
      `<details class="hcx-details"><summary><span>✦ 本次会话诊断记录（${events.length} 条）</span><span>展开 ▾</span></summary><div class="hcx-details-body">${timelineHtml}</div></details>`;
  }

  dispose() {
    this.close();
    if (this.repositionTimer) {
      clearTimeout(this.repositionTimer);
      this.repositionTimer = null;
    }
    if (this.viewportTimer) {
      clearTimeout(this.viewportTimer);
      this.viewportTimer = null;
    }
    for (const fn of this.cleanups) {
      try {
        fn();
      } catch {}
    }
    this.cleanups = [];
    this.dragState = null;
    if (this.rootEl) {
      this.rootEl.remove();
      this.rootEl = null;
    }
    this.mounted = false;
    this.active = false;
  }
}
