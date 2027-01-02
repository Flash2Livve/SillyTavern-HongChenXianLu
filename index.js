import { realmCorrections } from './core/realm_sync.js';
/**
 * 《问仙玉牒》v2.0.0 · 完整独立扩展入口
 *
 * - 配套精简卡（companion_v2）：启用玉佩 + 完整六页终端 + 九州 2.5D 舆图 + 楼层原位按需挂载（开局卷与七套正文面板）+ 串行写保护。
 * - 旧版 1.2.1 独立卡 / 手动绑定普通卡：保持只读保护，绝不与旧卡双结算，不放开写权限。
 * - 其他卡 / 群聊 / 未选卡：彻底休眠并卸载全部 DOM、观察器、定时器、对象 URL 与目标卡专属监听，零干扰 BLG 终端。
 */

import { createHostBridge, EXTENSION_ID } from './bridge.js';
import { createAssetManager } from './core/assets.js';
import { createFloorMounter } from './core/floor_mounter.js';
import {
  RUNTIME_VERSION,
  detectRuntimeEnv,
  normalizeModuleSwitches,
  createDiagnosticsCenter,
  recordBootTrace,
  readBootTrace,
  clearBootTrace,
} from './core/runtime_guard.js';
import { WenxianYudieUI } from './ui.js';

const RUNTIME_KEY = '__HCX_YUDIE_RUNTIME__';
const MENU_ITEM_ID = 'hcx-yudie-ext-menu-item';
const MENU_UNBIND_ID = 'hcx-yudie-ext-unbind-item';

export class WenxianYudieController {
  constructor({ bridge = null, assets = null, mountRoot = document.body } = {}) {
    this.bridge = bridge || createHostBridge();
    this.diagnostics = createDiagnosticsCenter();
    const prefs = this.bridge.readPrefs();
    this.moduleSwitches = normalizeModuleSwitches(prefs.modules);
    this.mobileSafeBootOverride =
      typeof prefs.mobileSafeBoot === 'boolean' ? prefs.mobileSafeBoot : null;
    this.textOnlyNoImages = Boolean(prefs.textOnlyNoImages);

    this.assets = assets || createAssetManager({ textOnlyNoImages: this.textOnlyNoImages });
    this.assets.setTextOnlyMode?.(this.textOnlyNoImages);
    this.mountRoot = mountRoot;
    this.ui = null;
    this.floorMounter = null;

    this.started = false;
    this.starting = false;
    this.disposed = false;
    this.isTargetActive = false;
    this.currentCardInfo = null;
    this.currentChatKey = '';
    this.lastContextEvalAt = 0;

    // P0 防递归重入与部分注册回滚状态机
    this.globalEventsRegistered = false;
    this.registeringGlobalEvents = false;
    this.pendingGlobalSyncSwitch = false;
    this.registeringTargetEvents = false;
    this.pendingTargetSyncEvents = [];
    this.evaluatingContext = false;
    this.pendingEvalReason = null;
    this.reentrantEvalDepth = 0;

    this.globalEventCleanups = [];
    this.menuCleanups = [];
    this.targetCleanups = [];

    this.retryTimers = new Set();
    this.openingProbeTimers = new Set();
    this.contextProbeTimers = new Set();
    this.msgDebounceTimer = null;
    this.bootWaitTimer = null;
    this.bootWaitAttempts = 0;
    this.windowLoadCleanup = null;

    this.menuItemEl = null;
    this.unbindItemEl = null;

    this.metrics = {
      globalListeners: 0,
      targetListeners: 0,
      activations: 0,
      deactivations: 0,
    };
  }

  getSafeBootFlags() {
    const env = detectRuntimeEnv();
    if (this.mobileSafeBootOverride === true) {
      return { openingManual: true, sceneManual: true, zeroTouchBoot: env.isIOS, source: 'manual_on', env };
    }
    if (this.mobileSafeBootOverride === false) {
      return { openingManual: false, sceneManual: false, zeroTouchBoot: false, source: 'manual_off', env };
    }
    return {
      openingManual: env.defaultOpeningSafeBoot,
      sceneManual: env.defaultSceneSafeBoot,
      zeroTouchBoot: env.defaultZeroTouchBoot,
      source: 'auto_env',
      env,
    };
  }

  manualScanFloorsOnce() {
    if (!this.isTargetActive || !this.currentCardInfo?.writable) return 0;
    recordBootTrace('manual_scan_once', 'user_triggered');
    if (!this.floorMounter) {
      this.startFloorMounter({ observeMutations: false });
    } else {
      this.floorMounter.scanNow();
    }
    return this.floorMounter?.getStats?.().totalTracked || 0;
  }

  setModuleSwitch(moduleKey, enabled) {
    if (!Object.prototype.hasOwnProperty.call(this.moduleSwitches, moduleKey)) return;
    this.moduleSwitches = { ...this.moduleSwitches, [moduleKey]: Boolean(enabled) };
    this.bridge.writePrefs({ modules: this.moduleSwitches });
    this.diagnostics.pushEvent('module_switch', `${moduleKey}=${Boolean(enabled)}`);
    this.floorMounter?.syncModuleSwitches?.();
    this.ui?.syncModuleSwitches?.(this.moduleSwitches);
  }

  setMobileSafeBoot(mode) {
    // mode: true | false | null(auto)
    this.mobileSafeBootOverride = typeof mode === 'boolean' ? mode : null;
    this.bridge.writePrefs({ mobileSafeBoot: this.mobileSafeBootOverride });
    this.diagnostics.pushEvent('safe_boot_toggle', String(this.mobileSafeBootOverride ?? 'auto'));
    this.floorMounter?.syncModuleSwitches?.();
  }

  setTextOnlyNoImages(enabled) {
    this.textOnlyNoImages = Boolean(enabled);
    this.assets?.setTextOnlyMode?.(this.textOnlyNoImages);
    this.bridge.writePrefs({ textOnlyNoImages: this.textOnlyNoImages });
    this.diagnostics.pushEvent('text_only_mode', `textOnlyNoImages=${this.textOnlyNoImages}`);
    this.floorMounter?.applyTheme?.(this.ui?.theme || 'jade', Boolean(this.ui?.lite), this.textOnlyNoImages);
    this.ui?.setTextOnlyMode?.(this.textOnlyNoImages);
  }

  getDiagnostics() {
    const safeBoot = this.getSafeBootFlags();
    return this.diagnostics.getSnapshot({
      assets: this.assets,
      env: safeBoot.env,
      switches: this.moduleSwitches,
      safeBoot: {
        openingManual: safeBoot.openingManual,
        sceneManual: safeBoot.sceneManual,
        zeroTouchBoot: safeBoot.zeroTouchBoot,
        source: safeBoot.source,
      },
      lite: this.ui ? this.ui.lite : safeBoot.env.defaultLite,
      textOnly: this.textOnlyNoImages,
    });
  }

  start() {
    if (this.started || this.starting || this.disposed) return this;
    this.starting = true;
    this.started = true;
    try {
      const env = detectRuntimeEnv();
      recordBootTrace('boot_start', `iOS=${env.isIOS} Tauri=${env.isTauri} vw=${typeof window !== 'undefined' ? window.innerWidth : 0}`);
      this.diagnostics.setStage(
        'boot_start',
        `iOS=${env.isIOS} Tauri=${env.isTauri} mobile=${env.isTouchMobile} narrow=${env.isNarrowViewport} zeroTouch=${env.defaultZeroTouchBoot} textOnly=${this.textOnlyNoImages}`
      );
      this.mountExtensionMenuEntry();
      this.registerGlobalListeners();
      this.evaluateContext('init');

      // TauriTavern 路由/角色数据有时在启动后短延迟才挂载，仅做 2 次有界复核，绝不轮询死循环
      this.scheduleBoundedContextProbe('boot_probe');

      if (typeof window !== 'undefined' && !this.globalEventsRegistered) {
        const onWinLoad = () => {
          if (this.disposed) return;
          this.mountExtensionMenuEntry();
          this.registerGlobalListeners();
          if (this.globalEventsRegistered) this.evaluateContext('window_load');
        };
        window.addEventListener('load', onWinLoad, { once: true });
        this.windowLoadCleanup = () => {
          try {
            window.removeEventListener('load', onWinLoad);
          } catch {}
        };
      }
    } finally {
      this.starting = false;
    }

    return this;
  }

  clearRetryTimers() {
    for (const id of this.retryTimers) clearTimeout(id);
    this.retryTimers.clear();
  }

  clearOpeningProbeTimers() {
    for (const id of this.openingProbeTimers) clearTimeout(id);
    this.openingProbeTimers.clear();
  }

  clearContextProbeTimers() {
    for (const id of this.contextProbeTimers) clearTimeout(id);
    this.contextProbeTimers.clear();
  }

  scheduleBoundedContextProbe(reason = 'probe') {
    this.clearContextProbeTimers();
    for (const delay of [260, 900]) {
      const id = setTimeout(() => {
        this.contextProbeTimers.delete(id);
        if (this.disposed) return;
        if (!this.globalEventsRegistered) this.registerGlobalListeners();
        const info = this.bridge.identifyCurrentCard();
        const tk = this.bridge.captureToken();
        const key = `${tk.charKey}::${tk.chatId}::${info.mode || ''}`;
        if ((info.matched && (!this.isTargetActive || key !== this.currentChatKey)) || (!info.matched && this.isTargetActive)) {
          this.evaluateContext(`${reason}:${delay}`);
        } else if (this.isTargetActive && this.currentCardInfo?.writable && !this.floorMounter) {
          this.ensureOpeningFloorEntryOnce();
        }
      }, delay);
      this.contextProbeTimers.add(id);
    }
  }

  ensureOpeningFloorEntryOnce() {
    if (!this.isTargetActive || !this.currentCardInfo?.writable || this.disposed) return false;
    if (!this.floorMounter) {
      this.startFloorMounter({ observeMutations: false, openingOnly: true });
    } else if (typeof this.floorMounter.scanOpeningOnly === 'function') {
      this.floorMounter.scanOpeningOnly();
    }
    const mounted = Boolean(
      typeof document !== 'undefined' &&
      document.querySelector(
        '.hcx-floor-host[data-hcx-kind="opening"]:not([data-hcx-duplicate-opening]) [data-hcx-opening-static], .hcx-floor-host[data-hcx-kind="opening"]:not([data-hcx-duplicate-opening]) iframe[data-hcx-panel="opening"]'
      )
    );
    return mounted;
  }

  scheduleOpeningFloorEntry() {
    this.clearOpeningProbeTimers();
    if (!this.isTargetActive || !this.currentCardInfo?.writable || this.disposed) return;
    if (this.ensureOpeningFloorEntryOnce()) return;
    for (const delay of [120, 500, 1200]) {
      const id = setTimeout(() => {
        this.openingProbeTimers.delete(id);
        if (!this.isTargetActive || this.disposed) return;
        if (this.ensureOpeningFloorEntryOnce()) {
          this.clearOpeningProbeTimers();
        }
      }, delay);
      this.openingProbeTimers.add(id);
    }
  }

  scheduleLimitedRetry(reason) {
    this.clearRetryTimers();
    // 首楼未初始化时绝不发起盲目重试循环
    if (this.ui?.state?.status === 'uninitialized') {
      this.diagnostics.bump('retryStoppedUninitialized');
      return;
    }
    this.diagnostics.bump('retryScheduled');
    for (const delay of [450, 1300]) {
      const id = setTimeout(() => {
        this.retryTimers.delete(id);
        if (!this.isTargetActive || this.disposed) return;
        if (this.ui?.state?.status === 'uninitialized') {
          this.clearRetryTimers();
          this.diagnostics.bump('retryStoppedUninitialized');
          return;
        }
        this.refreshState(`${reason}:retry-${delay}`);
      }, delay);
      this.retryTimers.add(id);
    }
  }

  rollbackCleanups(cleanups) {
    for (let i = cleanups.length - 1; i >= 0; i--) {
      try {
        cleanups[i]();
      } catch {}
    }
    cleanups.length = 0;
  }

  bindEventSource(source, eventName, handler, bucket, metricKey) {
    if (!source || !eventName) return false;
    if (typeof source.on === 'function') {
      source.on(eventName, handler);
      this.metrics[metricKey] += 1;
      bucket.push(() => {
        try {
          if (typeof source.removeListener === 'function') source.removeListener(eventName, handler);
          else if (typeof source.off === 'function') source.off(eventName, handler);
        } catch {}
        this.metrics[metricKey] = Math.max(0, this.metrics[metricKey] - 1);
      });
      return true;
    }
    return false;
  }

  registerGlobalListeners() {
    // P0 根治：独立注册中保护，防止 TauriTavern EventEmitter.on 同步回放回调引发无限递归 (Maximum call stack size exceeded)
    if (this.globalEventsRegistered || this.registeringGlobalEvents || this.disposed) return;
    const ctx = this.bridge.getStContext();
    const es = ctx?.eventSource;
    const et = ctx?.eventTypes || ctx?.event_types || {};

    if (!es || typeof es.on !== 'function') {
      if (this.bootWaitAttempts < 24 && !this.bootWaitTimer) {
        this.bootWaitAttempts += 1;
        this.bootWaitTimer = setTimeout(() => {
          this.bootWaitTimer = null;
          if (this.disposed) return;
          this.mountExtensionMenuEntry();
          this.registerGlobalListeners();
          if (this.globalEventsRegistered) this.evaluateContext('host_ready');
        }, 250);
      }
      return;
    }

    if (this.bootWaitTimer) {
      clearTimeout(this.bootWaitTimer);
      this.bootWaitTimer = null;
    }

    this.registeringGlobalEvents = true;
    this.pendingGlobalSyncSwitch = false;
    const stagedCleanups = [];
    let registeredOk = false;

    const onContextSwitch = () => {
      if (this.disposed) return;
      if (this.registeringGlobalEvents) {
        // 注册过程中收到宿主同步回放回调：先登记，等整组注册完成后再统一延迟处理，绝不递归重入！
        this.pendingGlobalSyncSwitch = true;
        return;
      }
      this.evaluateContext('context_switch');
      this.scheduleBoundedContextProbe('switch_probe');
    };

    const onMessageRendered = () => {
      if (this.disposed) return;
      if (this.registeringGlobalEvents) {
        this.pendingGlobalSyncSwitch = true;
        return;
      }
      // 仅在尚未激活、上下文变化或首楼开局入口尚未挂出时轻量检查，绝不随普通消息渲染刷屏
      if (!this.isTargetActive) {
        const info = this.bridge.identifyCurrentCard();
        if (info.matched) this.evaluateContext('message_rendered_activate');
      } else if (this.currentCardInfo?.writable) {
        const hasOpenHost =
          typeof document !== 'undefined' &&
          Boolean(document.querySelector('.hcx-floor-host[data-hcx-kind="opening"]:not([data-hcx-duplicate-opening]):not([data-hcx-mounted])'));
        if (hasOpenHost) this.ensureOpeningFloorEntryOnce();
        this.floorMounter?.scheduleScan(90);
      }
    };

    const switchEvents = Array.from(
      new Set([
        et.CHAT_CHANGED || 'chat_id_changed',
        'chat_changed',
        et.CHAT_LOADED || 'chatLoaded',
        et.CHARACTER_SELECTED || 'character_selected',
        et.CHARACTER_PAGE_LOADED || 'character_page_loaded',
        et.GROUP_UPDATED || 'group_updated',
        et.APP_READY || 'app_ready',
      ])
    );

    try {
      let boundCount = 0;
      for (const ev of switchEvents) {
        if (this.bindEventSource(es, ev, onContextSwitch, stagedCleanups, 'globalListeners')) {
          boundCount += 1;
        }
      }
      for (const ev of new Set([et.MESSAGE_RENDERED || 'message_rendered', et.CHARACTER_MESSAGE_RENDERED || 'character_message_rendered'])) {
        if (this.bindEventSource(es, ev, onMessageRendered, stagedCleanups, 'globalListeners')) boundCount += 1;
      }
      if (typeof window !== 'undefined') {
        const onRouteChange = () => {
          if (this.disposed || this.registeringGlobalEvents) return;
          this.scheduleBoundedContextProbe('route_change');
        };
        window.addEventListener('hashchange', onRouteChange);
        window.addEventListener('popstate', onRouteChange);
        stagedCleanups.push(() => {
          try {
            window.removeEventListener('hashchange', onRouteChange);
            window.removeEventListener('popstate', onRouteChange);
          } catch {}
        });
      }

      if (boundCount > 0) {
        this.globalEventCleanups.push(...stagedCleanups);
        stagedCleanups.length = 0;
        this.globalEventsRegistered = true;
        registeredOk = true;
        this.diagnostics.setStage('listeners_bound', `global=${boundCount}`);
      } else {
        this.rollbackCleanups(stagedCleanups);
      }
    } catch (err) {
      // 部分注册失败必须全部回滚清理，防止重复监听和事件泄漏
      this.rollbackCleanups(stagedCleanups);
      this.globalEventsRegistered = false;
      this.diagnostics.recordFailure('global_listeners', 'boot', String(err?.message || err));
      recordBootTrace('global_listeners_error', String(err?.message || err));
    } finally {
      this.registeringGlobalEvents = false;
    }

    // 注册过程中若捕获到同步回放事件，延迟到本轮注册完成且释放锁后统一处理一次（start() 内部已紧跟 evaluateContext('init')，无需重复跑）
    if (registeredOk && this.pendingGlobalSyncSwitch) {
      this.pendingGlobalSyncSwitch = false;
      if (!this.starting) {
        Promise.resolve().then(() => {
          if (!this.disposed) this.evaluateContext('deferred_sync_switch');
        });
      }
    }
  }

  registerTargetListeners() {
    if (this.registeringTargetEvents || this.disposed) return;
    this.releaseTargetListeners();
    const ctx = this.bridge.getStContext();
    const es = ctx?.eventSource;
    const et = ctx?.eventTypes || ctx?.event_types || {};

    this.registeringTargetEvents = true;
    this.pendingTargetSyncEvents = [];
    const stagedCleanups = [];

    const scheduleBgRefresh = (evName, { scanFloors = false, retry = false } = {}) => {
      if (!this.isTargetActive || this.disposed) return;
      const safeBoot = this.getSafeBootFlags();
      if (safeBoot.zeroTouchBoot && !this.ui?.isOpen?.()) {
        return;
      }
      if (this.msgDebounceTimer) clearTimeout(this.msgDebounceTimer);
      this.msgDebounceTimer = setTimeout(() => {
        this.msgDebounceTimer = null;
        if (!this.isTargetActive || this.disposed) return;
        this.refreshState(evName);
        if (scanFloors && this.floorMounter) this.floorMounter.scheduleScan(120);
        if (retry) this.scheduleLimitedRetry(evName);
      }, 220);
    };

    const runTargetAction = (kind, evName = '') => {
      if (!this.isTargetActive || this.disposed) return;
      if (kind === 'gen_start') {
        clearTimeout(this.realmTimer);
        this.clearRetryTimers();
        this.bridge.setGenerating(true);
        const safeBoot = this.getSafeBootFlags();
        if (!safeBoot.zeroTouchBoot || this.ui?.isOpen?.()) {
          this.refreshState('generation_started');
        }
        return;
      }
      if (kind === 'gen_end') {
        this.scheduleRealmSync();
        this.bridge.setGenerating(false);
        this.floorMounter?.scheduleScan(160);
        scheduleBgRefresh('generation_ended', { scanFloors: true, retry: true });
        return;
      }
      if (kind === 'var_updated') {
        this.clearRetryTimers();
        this.bridge.setGenerating(false);
        const safeBoot = this.getSafeBootFlags();
        if (safeBoot.zeroTouchBoot && !this.ui?.isOpen?.()) return;
        this.refreshState('mvu_variable_updated');
        return;
      }
      if (kind === 'msg_changed') {
        if (this.getSafeBootFlags().zeroTouchBoot) this.floorMounter?.scheduleScan(180);
        this.bridge.setGenerating(false);
        if (
          evName === 'message_deleted' ||
          evName === (et.MESSAGE_DELETED || 'message_deleted') ||
          evName === 'message_swipe_deleted' ||
          evName === (et.MESSAGE_SWIPE_DELETED || 'message_swipe_deleted')
        ) {
          this.bridge.purgeDeletedFloorGachaDrafts?.();
        }
        const isRecv = evName === 'message_received' || evName === (et.MESSAGE_RECEIVED || 'message_received');
        if (isRecv) this.scheduleRealmSync();
        if (evName === 'message_updated' || evName === (et.MESSAGE_UPDATED || 'message_updated')) {
          scheduleBgRefresh(evName, { scanFloors: false, retry: false });
          return;
        }
        const safeBoot = this.getSafeBootFlags();
        if (safeBoot.zeroTouchBoot && !this.ui?.isOpen?.()) return;
        this.refreshState(evName);
        this.floorMounter?.scheduleScan?.(120);
        if (isRecv) this.scheduleLimitedRetry(evName);
      }
    };

    const guardTarget = (kind, evName = '') => (_type, options, dryRun) => {
      // Prompt previews do not start a reply and may never emit ENDED.
      if (kind === 'gen_start' && (dryRun === true || options?.dryRun === true)) return;
      if (!this.isTargetActive || this.disposed) return;
      if (this.registeringTargetEvents) {
        // 屏蔽注册瞬间同步回放回调，延迟到注册完成释放锁后再统一处理
        this.pendingTargetSyncEvents.push([kind, evName]);
        return;
      }
      runTargetAction(kind, evName);
    };

    try {
      this.bindEventSource(es, et.GENERATION_STARTED || 'generation_started', guardTarget('gen_start'), stagedCleanups, 'targetListeners');
      this.bindEventSource(es, et.GENERATION_ENDED || 'generation_ended', guardTarget('gen_end'), stagedCleanups, 'targetListeners');
      this.bindEventSource(es, et.GENERATION_STOPPED || 'generation_stopped', guardTarget('gen_end'), stagedCleanups, 'targetListeners');

      const msgEvents = Array.from(
        new Set([
          et.MESSAGE_RECEIVED || 'message_received',
          et.MESSAGE_SWIPED || 'message_swiped',
          et.MESSAGE_DELETED || 'message_deleted',
          et.MESSAGE_EDITED || 'message_edited',
          et.MESSAGE_UPDATED || 'message_updated',
          et.MESSAGE_SWIPE_DELETED || 'message_swipe_deleted',
        ])
      );

      for (const ev of msgEvents) {
        this.bindEventSource(es, ev, guardTarget('msg_changed', ev), stagedCleanups, 'targetListeners');
      }

      const th = this.bridge.getTavernHelper();
      const mvu = this.bridge.getMvuApi();
      const hostWin = typeof window !== 'undefined' ? window : {};
      const evOn = hostWin.eventOn || th?.eventOn;
      const evRemove = hostWin.eventRemoveListener || th?.eventRemoveListener;

      if (typeof evOn === 'function') {
        const varEvents = ['mag_variable_update_ended', 'variable_update_ended'];
        const mvuEv = mvu?.events?.VARIABLE_UPDATE_ENDED;
        if (mvuEv && !varEvents.includes(mvuEv)) varEvents.push(mvuEv);

        const onVarUpdated = guardTarget('var_updated');
        for (const nm of varEvents) {
          const handle = evOn(nm, onVarUpdated);
          this.metrics.targetListeners += 1;
          stagedCleanups.push(() => {
            try {
              if (handle && typeof handle.stop === 'function') handle.stop();
              else if (typeof evRemove === 'function') evRemove(nm, onVarUpdated);
            } catch {}
            this.metrics.targetListeners = Math.max(0, this.metrics.targetListeners - 1);
          });
        }
      }

      this.targetCleanups.push(...stagedCleanups);
      stagedCleanups.length = 0;
      if (typeof document !== 'undefined') {
        const onCardOpenBtn = (e) => {
          if (!this.isTargetActive || this.disposed) return;
          const btn = e.target?.closest?.('[data-hcx-card-open-btn]');
          if (!btn) return;
          e.preventDefault();
          this.ensureOpeningFloorEntryOnce();
          const expandBtn = document.querySelector('.hcx-floor-host[data-hcx-kind="opening"]:not([data-hcx-duplicate-opening]) [data-hcx-expand-opening="1"]');
          if (expandBtn) expandBtn.click();
        };
        document.addEventListener('click', onCardOpenBtn);
        this.targetCleanups.push(() => {
          try {
            document.removeEventListener('click', onCardOpenBtn);
          } catch {}
        });
      }
    } catch (err) {
      // 目标卡监听部分注册失败时立即全回滚，防重复监听与事件泄漏
      this.rollbackCleanups(stagedCleanups);
      this.diagnostics.recordFailure('target_listeners', 'activate', String(err?.message || err));
      recordBootTrace('target_listeners_error', String(err?.message || err));
    } finally {
      this.registeringTargetEvents = false;
    }

    if (this.pendingTargetSyncEvents.length > 0) {
      const queued = this.pendingTargetSyncEvents.splice(0, this.pendingTargetSyncEvents.length);
      const last = queued[queued.length - 1];
      Promise.resolve().then(() => {
        if (!this.disposed && this.isTargetActive && last) {
          runTargetAction(last[0], last[1]);
        }
      });
    }
  }

  releaseTargetListeners() {
    this.clearRetryTimers();
    if (this.msgDebounceTimer) {
      clearTimeout(this.msgDebounceTimer);
      this.msgDebounceTimer = null;
    }
    for (const fn of this.targetCleanups) {
      try {
        fn();
      } catch {}
    }
    this.targetCleanups = [];
    this.metrics.targetListeners = 0;
  }

  mountExtensionMenuEntry() {
    if (typeof document === 'undefined' || this.menuItemEl) return;
    const menu = document.querySelector('#extensionsMenu');
    if (!menu) return;
    document.getElementById(MENU_ITEM_ID)?.remove();
    document.getElementById(MENU_UNBIND_ID)?.remove();

    const item = document.createElement('div');
    item.id = MENU_ITEM_ID;
    item.className = 'list-group-item flex-container flexGap5 interactable';
    item.setAttribute('role', 'button');
    item.setAttribute('tabindex', '0');
    item.innerHTML = `<i class="fa-solid fa-scroll"></i><span class="hcx-menu-label">问仙玉牒</span>`;

    const onTrigger = () => this.handleMenuClick();
    const onKey = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onTrigger();
      }
    };
    item.addEventListener('click', onTrigger);
    item.addEventListener('keydown', onKey);
    menu.appendChild(item);
    this.menuItemEl = item;

    const unbindItem = document.createElement('div');
    unbindItem.id = MENU_UNBIND_ID;
    unbindItem.className = 'list-group-item flex-container flexGap5 interactable';
    unbindItem.setAttribute('role', 'button');
    unbindItem.setAttribute('tabindex', '0');
    unbindItem.style.display = 'none';
    unbindItem.innerHTML = `<i class="fa-solid fa-link-slash"></i><span class="hcx-menu-unbind-label">解绑当前角色的问仙玉牒</span>`;

    const onUnbind = () => this.handleUnbindManual();
    const onUnbindKey = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onUnbind();
      }
    };
    unbindItem.addEventListener('click', onUnbind);
    unbindItem.addEventListener('keydown', onUnbindKey);
    menu.appendChild(unbindItem);
    this.unbindItemEl = unbindItem;

    this.menuCleanups.push(() => {
      try {
        item.removeEventListener('click', onTrigger);
        item.removeEventListener('keydown', onKey);
        item.remove();
      } catch {}
      try {
        unbindItem.removeEventListener('click', onUnbind);
        unbindItem.removeEventListener('keydown', onUnbindKey);
        unbindItem.remove();
      } catch {}
      this.menuItemEl = null;
      this.unbindItemEl = null;
    });

    this.updateMenuLabel();
  }

  updateMenuLabel() {
    if (!this.menuItemEl) return;
    const label = this.menuItemEl.querySelector('.hcx-menu-label');
    const isManual = this.isTargetActive && this.currentCardInfo?.mode === 'manual_binding';

    if (label) {
      if (this.isTargetActive) {
        if (this.currentCardInfo?.writable) label.textContent = '打开问仙玉牒（配套完整版）';
        else label.textContent = isManual ? '打开问仙玉牒（已手动绑定 · 只读）' : '打开问仙玉牒（旧卡只读）';
      } else {
        label.textContent = '问仙玉牒（当前卡未激活 · 点此可绑定）';
      }
    }
    if (this.unbindItemEl) this.unbindItemEl.style.display = isManual ? '' : 'none';
  }

  handleUnbindManual() {
    const info = this.bridge.identifyCurrentCard();
    if (info.mode !== 'manual_binding') return false;
    const res = this.bridge.toggleManualBindingForCurrent();
    if (res.ok && !res.bound) {
      this.evaluateContext('manual_unbind');
      return true;
    }
    return false;
  }

  handleMenuClick() {
    if (!this.globalEventsRegistered) this.registerGlobalListeners();

    const info = this.bridge.identifyCurrentCard();
    if (info.matched) {
      if (!this.isTargetActive) this.activate(info);
      this.ui?.open();
      return;
    }

    if (info.reason === 'group_chat' || info.reason === 'no_character' || !info.charKey) {
      if (typeof window !== 'undefined' && typeof window.toastr?.info === 'function') {
        const recent = readBootTrace().slice(-4).map((x) => `${x.v}:${x.s}`).join(' -> ');
        const tail = recent ? `｜最近启动轨迹：${recent}` : '';
        window.toastr.info(`问仙玉牒 v${RUNTIME_VERSION} 仅在《红尘问仙录》单人聊天中启用。${tail}`);
      }
      return;
    }

    const ok =
      typeof window !== 'undefined' && typeof window.confirm === 'function'
        ? window.confirm(
            `当前角色「${info.characterName || '当前角色'}」未自动识别为《红尘问仙录》。\n是否将其手动绑定到「问仙玉牒」（严格只读模式，不授予写权限，随时可一键解绑）？`
          )
        : false;
    if (!ok) return;

    this.bridge.toggleManualBindingForCurrent();
    this.evaluateContext('manual_bind');
    if (this.isTargetActive) this.ui?.open();
  }

  evaluateContext(reason = 'check') {
    if (this.disposed) return;
    if (this.evaluatingContext) {
      // 防上下文切换重入递归：合并延迟至本次评估结束后再执行一次
      this.pendingEvalReason = reason;
      return;
    }
    this.evaluatingContext = true;
    try {
      if (!this.globalEventsRegistered && !this.registeringGlobalEvents) {
        this.registerGlobalListeners();
      }
      this.diagnostics.bump('contextEvaluations');

      const info = this.bridge.identifyCurrentCard();
      const token = this.bridge.captureToken();
      const nextChatKey = `${token.charKey}::${token.chatId}::${info.mode || ''}`;

      if (!info.matched) {
        this.deactivate();
        this.currentChatKey = '';
        this.updateMenuLabel();
        return;
      }

      const now = Date.now();
      const chatChanged = nextChatKey !== this.currentChatKey;
      // 同一聊天刚评估过时，跳过宿主连续触发的重复 context_switch（如 chatLoaded + character_page_loaded）
      if (!chatChanged && this.isTargetActive && reason === 'context_switch' && now - this.lastContextEvalAt < 240) {
        return;
      }
      this.lastContextEvalAt = now;
      this.currentChatKey = nextChatKey;

      if (!this.isTargetActive) {
        this.activate(info);
      } else if (chatChanged) {
        const safeBoot = this.getSafeBootFlags();
        recordBootTrace('chat_changed', `${info.mode} zeroTouch=${safeBoot.zeroTouchBoot}`);
        this.clearRetryTimers();
        this.clearOpeningProbeTimers();
        this.bridge.resetChatCache();
        this.bridge.revokeAssetUrls();
        this.assets.releaseAll();
        this.stopFloorMounter();
        this.ui?.clearChatTransientState();
        this.ui?.setActive(true, info);
        if (info.writable) {
          if (safeBoot.zeroTouchBoot) {
            // iOS 安全启动：仅在第 0 楼按有界一次性探测放静态「展开开局」按钮，不挂全聊天 MutationObserver
            this.scheduleOpeningFloorEntry();
          } else {
            this.startFloorMounter({ observeMutations: true });
            this.scheduleOpeningFloorEntry();
          }
        }
        if (!safeBoot.zeroTouchBoot) this.refreshState(`chat_changed:${reason}`);
      } else {
        const safeBoot = this.getSafeBootFlags();
        this.currentCardInfo = info;
        this.ui?.setActive(true, info);
        if (info.writable && safeBoot.zeroTouchBoot) {
          this.scheduleOpeningFloorEntry();
        }
        if (!safeBoot.zeroTouchBoot || this.ui?.isOpen?.()) this.refreshState(reason);
      }
      this.updateMenuLabel();
    } finally {
      this.evaluatingContext = false;
      if (this.pendingEvalReason && !this.disposed && this.reentrantEvalDepth < 4) {
        const nextReason = this.pendingEvalReason;
        this.pendingEvalReason = null;
        this.reentrantEvalDepth += 1;
        Promise.resolve().then(() => {
          try {
            if (!this.disposed) this.evaluateContext(`deferred:${nextReason}`);
          } finally {
            this.reentrantEvalDepth = Math.max(0, this.reentrantEvalDepth - 1);
          }
        });
      } else {
        this.pendingEvalReason = null;
      }
    }
  }

  startFloorMounter({ observeMutations = true, openingOnly = false } = {}) {
    this.stopFloorMounter();
    if (!this.currentCardInfo?.writable) return;
    recordBootTrace('floor_mounter_start', `obs=${observeMutations} openingOnly=${openingOnly}`);
    this.floorMounter = createFloorMounter({
      bridge: this.bridge,
      assets: this.assets,
      diagnostics: this.diagnostics,
      getTheme: () => this.ui?.theme || 'jade',
      getLite: () => Boolean(this.ui?.lite),
      getTextOnly: () => Boolean(this.textOnlyNoImages),
      getQuickHideScenes: () => Boolean(this.ui?.quickHideScenes),
      getModuleSwitches: () => this.moduleSwitches,
      getSafeBootFlags: () => ({ ...this.getSafeBootFlags(), sceneManual: true }),
      onOpenDrawer: (tab) => this.ui?.open(tab),
      onStateMutated: (res) => {
        if (res?.latest) this.ui?.setReadResult(res.latest);
      },
    });
    this.floorMounter.start({ observeMutations, openingOnly });
    if (openingOnly) this.floorMounter.scheduleScan(350);
  }

  stopFloorMounter() {
    if (this.floorMounter) {
      this.floorMounter.stop();
      this.floorMounter = null;
    }
  }

  activate(cardInfo) {
    this.currentCardInfo = cardInfo;
    this.isTargetActive = true;
    this.metrics.activations += 1;
    const safeBoot = this.getSafeBootFlags();
    recordBootTrace('activate_begin', `mode=${cardInfo.mode} writable=${Boolean(cardInfo.writable)} zeroTouch=${safeBoot.zeroTouchBoot}`);
    this.diagnostics.setStage(
      safeBoot.zeroTouchBoot ? 'ios_zero_touch_ready' : safeBoot.openingManual ? 'safe_boot_active' : 'desktop_active',
      `mode=${cardInfo.mode} writable=${Boolean(cardInfo.writable)} zeroTouch=${safeBoot.zeroTouchBoot} openingSafe=${safeBoot.openingManual}`
    );

    if (!this.ui) {
      this.ui = new WenxianYudieUI({
        bridge: this.bridge,
        assets: this.assets,
        diagnostics: this.diagnostics,
        mountRoot: this.mountRoot,
        getModuleSwitches: () => this.moduleSwitches,
        getSafeBootFlags: () => this.getSafeBootFlags(),
        getTextOnlyMode: () => this.textOnlyNoImages,
        getDiagnosticsSnapshot: () => this.getDiagnostics(),
        onToggleModule: (k, v) => this.setModuleSwitch(k, v),
        onToggleSafeBoot: (v) => this.setMobileSafeBoot(v),
        onToggleTextOnly: (v) => this.setTextOnlyNoImages(v),
        onManualScanFloors: () => this.manualScanFloorsOnce(),
        onClearBootTrace: () => clearBootTrace(),
        onRequestRefresh: (why) => this.refreshState(why),
        onUnbindManual: () => this.handleUnbindManual(),
        onThemeOrLiteChange: (theme, lite) => this.floorMounter?.applyTheme(theme, lite, this.textOnlyNoImages),
        onQuickHideChange: () => this.floorMounter?.syncQuickHide(),
        onStateMutated: () => this.floorMounter?.scheduleScan?.(120),
        onJumpToOpening: () => {
          this.ui?.close();
          this.ensureOpeningFloorEntryOnce();
          const host = document.querySelector('.hcx-floor-host[data-hcx-kind="opening"]:not([data-hcx-duplicate-opening])');
          if (host) {
            try { host.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch {}
            const expandBtn = host.querySelector('[data-hcx-expand-opening="1"]');
            if (expandBtn) expandBtn.click();
          }
        },
      });
      this.ui.mount();
      recordBootTrace('ui_mounted', 'pendant_ready');
    }

    this.bridge.resetChatCache();
    this.registerTargetListeners();
    recordBootTrace('listeners_ready', `target=${this.metrics.targetListeners}`);
    this.ui.setActive(true, cardInfo);

    // iOS 安全启动：进入聊天绝对不挂全聊天 MutationObserver、不自动加载完整 iframe、不批量加载图片；
    // 但会在第 0 楼按有界一次性探测放好静态「展开开局」/「仅补发开局消息」入口，与状态栏和诊断菜单彻底分离
    if (safeBoot.zeroTouchBoot) {
      if (cardInfo.writable) this.scheduleOpeningFloorEntry();
      recordBootTrace('ios_zero_touch_idle', '0_observer 0_auto_iframe opening_static_only');
      return;
    }

    if (cardInfo.writable) {
      this.startFloorMounter({ observeMutations: true });
      this.scheduleOpeningFloorEntry();
    }
    this.refreshState('activate');
    recordBootTrace('activate_done', 'desktop_or_standard');
  }

  deactivate() {
    clearTimeout(this.realmTimer);
    this.clearOpeningProbeTimers();
    if (!this.isTargetActive && !this.ui && !this.floorMounter) return;
    const wasActive = this.isTargetActive;
    this.isTargetActive = false;
    this.currentCardInfo = null;
    if (wasActive) this.metrics.deactivations += 1;

    this.stopFloorMounter();
    this.releaseTargetListeners();
    this.bridge.resetChatCache();
    this.bridge.revokeAssetUrls();
    this.assets.releaseAll();
    if (this.ui) {
      this.ui.dispose();
      this.ui = null;
    }
  }


  // Wait for the card's own variable handler. Never replay a historical floor.
  scheduleRealmSync() {
    clearTimeout(this.realmTimer);
    const ctx = this.bridge.getStContext();
    const index = ctx?.chat?.length - 1;
    const msg = ctx?.chat?.[index];
    if (!(index > 0) || !msg || msg.is_user || msg.is_system || !/<wenxian_break\s*>/i.test(msg.mes)) return;
    const token = this.bridge.captureToken(ctx);
    const text = msg.mes;
    this.realmTimer = setTimeout(() => {
      if (this.isTargetActive && !this.disposed && this.bridge.sameRealmReply(token,text)) {
        this.refreshState('realm_sync');
      }
    }, 800);
  }

  async syncNpcRealms(res) {
    const {token, floorIndex, rawStatData} = res;
    if (res.status!=='ready' || !token || floorIndex!==token.latestAiIdx || floorIndex<=0 ||
        !this.bridge.identifyCurrentCard().writable) return res;
    const text = this.bridge.getStContext()?.chat?.[floorIndex]?.mes;
    if (!text || !/<wenxian_break\s*>/i.test(text) || !this.bridge.sameRealmReply(token,text)) return res;
    const fixes = realmCorrections(text,rawStatData);
    if (!fixes.length) return res;
    try {
      const result = await this.bridge.executeSerializedWrite(draft=>{
        if (this.disposed || !this.isTargetActive || !this.bridge.sameRealmReply(token,text) ||
            JSON.stringify(realmCorrections(text,draft))!==JSON.stringify(fixes)) {
          throw new Error('破境记录或当前存档已变化');
        }
        for (const {id,to} of fixes) draft.人脉[id].境界=to;
      },{floorIndex, expectedSwipeId:token.swipeId, expectedCharKey:token.charKey,
          expectedChatId:token.chatId, label:'同步道侣破境', opKey:'npc-realm:'+JSON.stringify(fixes)});
      return result.latest;
    } catch (err) {
      console.warn('[问仙玉牒] 未补写破境记录',err.message);
      return this.bridge.readLatestState();
    }
  }

  async refreshState(reason = 'manual') {
    if (!this.isTargetActive || this.disposed) return null;
    let res = await this.bridge.readLatestState();
    if (this.disposed || !this.isTargetActive) return null;
    if (!res || res.stale || res.status === 'discarded') return res;
    if (reason === 'realm_sync' || reason === 'manual') {
      res = await this.syncNpcRealms(res);
      if (this.disposed || !this.isTargetActive || !res || res.stale || res.status === 'discarded') return res;
    }
    if (res.status === 'uninitialized') {
      this.clearRetryTimers();
      this.diagnostics.bump('uninitializedHits');
    }
    this.ui?.setReadResult(res);
    this.floorMounter?.syncMode?.();
    return res;
  }

  open(tab = null) {
    if (!this.isTargetActive) this.evaluateContext('open_call');
    if (this.isTargetActive) this.ui?.open(tab);
  }

  close() {
    this.ui?.close();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.clearOpeningProbeTimers();
    this.clearContextProbeTimers();
    if (this.bootWaitTimer) {
      clearTimeout(this.bootWaitTimer);
      this.bootWaitTimer = null;
    }
    if (this.windowLoadCleanup) {
      this.windowLoadCleanup();
      this.windowLoadCleanup = null;
    }
    this.deactivate();

    for (const fn of this.globalEventCleanups) {
      try {
        fn();
      } catch {}
    }
    this.globalEventCleanups = [];
    this.globalEventsRegistered = false;
    this.metrics.globalListeners = 0;

    for (const fn of this.menuCleanups) {
      try {
        fn();
      } catch {}
    }
    this.menuCleanups = [];
    this.started = false;
  }
}

export function bootWenxianYudie(options = {}) {
  const hostWin = typeof window !== 'undefined' ? window : null;
  if (hostWin && hostWin[RUNTIME_KEY]?.controller && !hostWin[RUNTIME_KEY].controller.disposed) {
    return hostWin[RUNTIME_KEY].controller;
  }
  const controller = new WenxianYudieController(options);
  controller.start();
  if (hostWin) {
    hostWin[RUNTIME_KEY] = {
      id: EXTENSION_ID,
      version: RUNTIME_VERSION,
      controller,
      getDiagnostics: () => controller.getDiagnostics(),
      dispose: () => disposeWenxianYudie(),
    };
  }
  return controller;
}

export function disposeWenxianYudie() {
  const hostWin = typeof window !== 'undefined' ? window : null;
  const rt = hostWin?.[RUNTIME_KEY];
  if (rt?.controller) rt.controller.dispose();
  if (hostWin && RUNTIME_KEY in hostWin) delete hostWin[RUNTIME_KEY];
}

export function onEnable() {
  return bootWenxianYudie();
}
export function onDisable() {
  disposeWenxianYudie();
}
export function onClean() {
  disposeWenxianYudie();
}

if (typeof window !== 'undefined' && !window.__HCX_YUDIE_SKIP_AUTOBOOT) {
  const autoStart = () => {
    try {
      bootWenxianYudie();
    } catch (err) {
      console.error('[问仙玉牒] 初始化失败（不影响原卡与聊天）:', err);
    }
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', autoStart, { once: true });
  } else {
    autoStart();
  }
}
