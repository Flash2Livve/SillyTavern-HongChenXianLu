/**
 * 《问仙玉牒》v2.0.10 · 运行环境判定、模块独立开关与启动诊断中心
 *
 * 设计目标（遵循极简可维护原则）：
 * 1. 统一识别 iOS / iPadOS / TauriTavern / 触屏手机 / 窄屏视口，驱动手机端安全启动与 iOS 默认省电模式。
 * 2. 集中管理四大模块独立开关（opening / status / map / scene）与安全启动偏好，支持实时切换与持久化。
 * 3. 记录启动阶段、活跃 iframe 实例、资源加载数、Observer 扫描/高度同步频次及异常原因，供原生诊断抽屉零开销查看。
 */

export const RUNTIME_VERSION = '2.0.14';
export const BOOT_TRACE_KEY = 'hcx.yudie.bootTrace.v1';
export const DEFAULT_MODULE_SWITCHES = Object.freeze({
  opening: true,
  status: true,
  map: true,
  scene: true,
});

export function recordBootTrace(step, detail = '') {
  try {
    if (typeof localStorage === 'undefined') return;
    const raw = localStorage.getItem(BOOT_TRACE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    const arr = Array.isArray(list) ? list : [];
    arr.push({
      t: Date.now(),
      v: RUNTIME_VERSION,
      s: String(step || ''),
      d: String(detail || '').slice(0, 140),
    });
    while (arr.length > 24) arr.shift();
    localStorage.setItem(BOOT_TRACE_KEY, JSON.stringify(arr));
  } catch {}
}

export function readBootTrace() {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(BOOT_TRACE_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function clearBootTrace() {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(BOOT_TRACE_KEY);
  } catch {}
}

export function detectRuntimeEnv() {
  const nav = typeof navigator !== 'undefined' ? navigator : {};
  const win = typeof window !== 'undefined' ? window : {};
  const ua = String(nav.userAgent || '');
  const platform = String(nav.platform || '');
  const maxTouch = Number(nav.maxTouchPoints || 0);

  const forcedIOS = Boolean(win.__HCX_FORCE_IOS__);
  const forcedMobile = Boolean(win.__HCX_FORCE_MOBILE__);
  const forcedTauri = Boolean(win.__HCX_FORCE_TAURI__);

  const isIOS =
    forcedIOS ||
    /iPad|iPhone|iPod/i.test(ua) ||
    (platform === 'MacIntel' && maxTouch > 1);

  const isTauri =
    forcedTauri ||
    Boolean(win.__TAURI__ || win.__TAURI_INTERNALS__ || /tauri/i.test(ua));

  const coarsePointer =
    typeof win.matchMedia === 'function'
      ? Boolean(win.matchMedia('(pointer: coarse)').matches)
      : false;

  const isTouchMobile =
    isIOS ||
    forcedMobile ||
    /Android|webOS|Mobile|BlackBerry|IEMobile|Opera Mini/i.test(ua) ||
    coarsePointer;

  const vw = Number(win.visualViewport?.width || win.innerWidth || 1024);
  const isNarrowViewport = vw <= 767;

  const prefersReducedMotion =
    typeof win.matchMedia === 'function'
      ? Boolean(win.matchMedia('(prefers-reduced-motion: reduce)').matches)
      : false;

  return {
    ua,
    isIOS,
    isTauri,
    isTouchMobile,
    isNarrowViewport,
    prefersReducedMotion,
    // 手机端默认直接自动展开首楼四步开局页（需要时仍可在诊断页手动开启安全启动）；
    // 正文场景面板与 iOS 零全聊天监听保持轻量防崩策略
    defaultOpeningSafeBoot: false,
    defaultSceneSafeBoot: isIOS || isTouchMobile,
    // iOS 零侵入极简启动：进入聊天时不自动读档、不挂 MutationObserver、不改聊天 DOM，只亮轻量玉佩
    defaultZeroTouchBoot: isIOS,
    defaultLite: isIOS || prefersReducedMotion,
  };
}

export function normalizeModuleSwitches(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    opening: src.opening !== false,
    status: src.status !== false,
    map: src.map !== false,
    scene: src.scene !== false,
  };
}

export function createDiagnosticsCenter({ maxEvents = 80 } = {}) {
  const bootedAt = Date.now();
  let stage = 'created';
  const events = [];
  const activePanels = new Map(); // hostId -> { panelKey, mode, floorIndex, mountedAt }
  const failedPanels = new Map(); // key -> { panelKey, mode, reason, at }
  const counters = {
    contextEvaluations: 0,
    floorScans: 0,
    floorScanSkippedSelf: 0,
    floorScanDebounced: 0,
    heightSyncRuns: 0,
    heightSyncSkipped: 0,
    heightSyncLoopGuards: 0,
    panelMounts: 0,
    panelDestroys: 0,
    panelFailures: 0,
    uninitializedHits: 0,
    retryScheduled: 0,
    retryStoppedUninitialized: 0,
  };

  function pushEvent(type, detail = '', level = 'info') {
    const entry = {
      seq: events.length + 1,
      ts: Date.now(),
      relMs: Date.now() - bootedAt,
      level,
      type: String(type || 'event'),
      detail: String(detail || '').slice(0, 260),
    };
    events.push(entry);
    if (events.length > maxEvents) events.shift();
    return entry;
  }

  function setStage(nextStage, detail = '') {
    stage = String(nextStage || stage);
    pushEvent(`stage:${stage}`, detail || stage, 'info');
  }

  function bump(key, delta = 1) {
    if (Object.prototype.hasOwnProperty.call(counters, key)) {
      counters[key] += delta;
    }
  }

  function registerPanel(hostId, info = {}) {
    activePanels.set(hostId, {
      hostId,
      panelKey: String(info.panelKey || 'unknown'),
      mode: String(info.mode || 'unknown'),
      floorIndex: info.floorIndex ?? null,
      mountedAt: Date.now(),
    });
    counters.panelMounts += 1;
    pushEvent('panel_mount', `${info.mode || '?'}:${info.panelKey || '?'} (活跃=${activePanels.size})`);
  }

  function unregisterPanel(hostId) {
    const prev = activePanels.get(hostId);
    if (prev) {
      activePanels.delete(hostId);
      counters.panelDestroys += 1;
      pushEvent('panel_destroy', `${prev.mode}:${prev.panelKey} (活跃=${activePanels.size})`);
    }
  }

  function recordFailure(panelKey, mode, reason) {
    const msg = String(reason || '未知异常');
    counters.panelFailures += 1;
    failedPanels.set(`${mode}:${panelKey}`, {
      panelKey: String(panelKey || 'unknown'),
      mode: String(mode || 'unknown'),
      reason: msg,
      at: Date.now(),
    });
    pushEvent('panel_error', `${mode}:${panelKey} — ${msg}`, 'error');
  }

  function clearFailure(panelKey, mode) {
    failedPanels.delete(`${mode}:${panelKey}`);
  }

  function getSnapshot({ assets = null, env = null, switches = null, safeBoot = null, lite = null, textOnly = null } = {}) {
    const assetStats = assets && typeof assets.getStats === 'function'
      ? assets.getStats()
      : { requestedCount: 0, portraitRequestedCount: 0, thumbRequestedCount: 0, webpRequestedCount: 0, activeBlobUrls: 0, textOnly: false };
    return {
      version: RUNTIME_VERSION,
      bootedAt,
      uptimeMs: Date.now() - bootedAt,
      stage,
      env: env || detectRuntimeEnv(),
      safeBoot: safeBoot || null,
      lite: lite === null || lite === undefined ? null : Boolean(lite),
      textOnly: textOnly === null || textOnly === undefined ? Boolean(assetStats.textOnly) : Boolean(textOnly),
      switches: switches ? { ...switches } : { ...DEFAULT_MODULE_SWITCHES },
      activePanelCount: activePanels.size,
      activePanels: Array.from(activePanels.values()),
      failedPanels: Array.from(failedPanels.values()),
      assets: {
        requestedCount: assetStats.requestedCount || 0,
        portraitRequestedCount: assetStats.portraitRequestedCount || 0,
        thumbRequestedCount: assetStats.thumbRequestedCount || 0,
        webpRequestedCount: assetStats.webpRequestedCount || 0,
        activeBlobUrls: assetStats.activeBlobUrls || 0,
      },
      counters: { ...counters },
      bootTrace: readBootTrace(),
      recentEvents: events.slice(-30),
    };
  }

  return {
    pushEvent,
    setStage,
    bump,
    registerPanel,
    unregisterPanel,
    recordFailure,
    clearFailure,
    getSnapshot,
  };
}
