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
    this.disposed = false;
    this.isTargetActive = false;
    this.currentCardInfo = null;
    this.currentChatKey = '';
    this.lastContextEvalAt = 0;

    this.globalEventsRegistered = false;
    this.globalEventCleanups = [];
    this.menuCleanups = [];
    this.targetCleanups = [];

    this.retryTimers = new Set();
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
    if (this.started || this.disposed) return this;
    this.started = true;
    const env = detectRuntimeEnv();
    recordBootTrace('boot_start', `iOS=${env.isIOS} Tauri=${env.isTauri} vw=${typeof window !== 'undefined' ? window.innerWidth : 0}`);
    this.diagnostics.setStage(
      'boot_start',
      `iOS=${env.isIOS} Tauri=${env.isTauri} mobile=${env.isTouchMobile} narrow=${env.isNarrowViewport} zeroTouch=${env.defaultZeroTouchBoot} textOnly=${this.textOnlyNoImages}`
    );
    this.mountExtensionMenuEntry();
    this.registerGlobalListeners();
    this.evaluateContext('init');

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

    return this;
  }

  clearRetryTimers() {
    for (const id of this.retryTimers) clearTimeout(id);
    this.retryTimers.clear();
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
    if (this.globalEventsRegistered || this.disposed) return;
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

    const onContextSwitch = () => {
      if (this.disposed) return;
      this.evaluateContext('context_switch');
    };

    const switchEvents = Array.from(
      new Set([
        et.CHAT_CHANGED || 'chat_id_changed',
        et.CHAT_LOADED || 'chatLoaded',
        et.CHARACTER_PAGE_LOADED || 'character_page_loaded',
        et.GROUP_UPDATED || 'group_updated',
        et.APP_READY || 'app_ready',
      ])
    );

    let boundCount = 0;
    for (const ev of switchEvents) {
      if (this.bindEventSource(es, ev, onContextSwitch, this.globalEventCleanups, 'globalListeners')) {
        boundCount += 1;
      }
    }
    if (boundCount > 0) {
      this.globalEventsRegistered = true;
      this.diagnostics.setStage('listeners_bound', `global=${boundCount}`);
    }
  }

  registerTargetListeners() {
    this.releaseTargetListeners();
    const ctx = this.bridge.getStContext();
    const es = ctx?.eventSource;
    const et = ctx?.eventTypes || ctx?.event_types || {};

    const scheduleBgRefresh = (evName, { scanFloors = false, retry = false } = {}) => {
      if (!this.isTargetActive || this.disposed) return;
      const safeBoot = this.getSafeBootFlags();
      // iOS 零侵入模式：玉佩未打开时后台彻底静默，绝不随宿主高频消息事件反复读档或扫 DOM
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

    const onGenStart = () => {
      if (!this.isTargetActive || this.disposed) return;
      this.clearRetryTimers();
      this.bridge.setGenerating(true);
      const safeBoot = this.getSafeBootFlags();
      if (!safeBoot.zeroTouchBoot || this.ui?.isOpen?.()) {
        this.refreshState('generation_started');
      }
    };

    const onGenEnd = () => {
      if (!this.isTargetActive || this.disposed) return;
      this.bridge.setGenerating(false);
      scheduleBgRefresh('generation_ended', { scanFloors: true, retry: true });
    };

    const onMessageChanged = (evName) => () => {
      if (!this.isTargetActive || this.disposed) return;
      this.bridge.setGenerating(false);
      if (
        evName === 'message_deleted' ||
        evName === (et.MESSAGE_DELETED || 'message_deleted') ||
        evName === 'message_swipe_deleted' ||
        evName === (et.MESSAGE_SWIPE_DELETED || 'message_swipe_deleted')
      ) {
        this.bridge.purgeDeletedFloorGachaDrafts?.();
      }
      // 跳过高噪声的纯重绘事件在零侵入后台触发；桌面端同样合并防抖避免流式风暴
      const isRecv = evName === 'message_received' || evName === (et.MESSAGE_RECEIVED || 'message_received');
      if (evName === 'message_updated' || evName === (et.MESSAGE_UPDATED || 'message_updated')) {
        scheduleBgRefresh(evName, { scanFloors: false, retry: false });
        return;
      }
      const safeBoot = this.getSafeBootFlags();
      if (safeBoot.zeroTouchBoot && !this.ui?.isOpen?.()) return;
      this.refreshState(evName);
      this.floorMounter?.scheduleScan?.(120);
      if (isRecv) this.scheduleLimitedRetry(evName);
    };

    this.bindEventSource(es, et.GENERATION_STARTED || 'generation_started', onGenStart, this.targetCleanups, 'targetListeners');
    this.bindEventSource(es, et.GENERATION_ENDED || 'generation_ended', onGenEnd, this.targetCleanups, 'targetListeners');
    this.bindEventSource(es, et.GENERATION_STOPPED || 'generation_stopped', onGenEnd, this.targetCleanups, 'targetListeners');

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
      this.bindEventSource(es, ev, onMessageChanged(ev), this.targetCleanups, 'targetListeners');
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

      const onVarUpdated = () => {
        if (!this.isTargetActive || this.disposed) return;
        this.clearRetryTimers();
        this.bridge.setGenerating(false);
        const safeBoot = this.getSafeBootFlags();
        if (safeBoot.zeroTouchBoot && !this.ui?.isOpen?.()) return;
        this.refreshState('mvu_variable_updated');
      };

      for (const nm of varEvents) {
        try {
          const handle = evOn(nm, onVarUpdated);
          this.metrics.targetListeners += 1;
          this.targetCleanups.push(() => {
            try {
              if (handle && typeof handle.stop === 'function') handle.stop();
              else if (typeof evRemove === 'function') evRemove(nm, onVarUpdated);
            } catch {}
            this.metrics.targetListeners = Math.max(0, this.metrics.targetListeners - 1);
          });
        } catch {}
      }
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
    if (!this.globalEventsRegistered) this.registerGlobalListeners();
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
      this.bridge.resetChatCache();
      this.bridge.revokeAssetUrls();
      this.assets.releaseAll();
      this.stopFloorMounter();
      this.ui?.clearChatTransientState();
      this.ui?.setActive(true, info);
      if (info.writable && !safeBoot.zeroTouchBoot) this.startFloorMounter();
      if (!safeBoot.zeroTouchBoot) this.refreshState(`chat_changed:${reason}`);
    } else {
      const safeBoot = this.getSafeBootFlags();
      this.currentCardInfo = info;
      this.ui?.setActive(true, info);
      if (!safeBoot.zeroTouchBoot || this.ui?.isOpen?.()) this.refreshState(reason);
    }
    this.updateMenuLabel();
  }

  startFloorMounter({ observeMutations = true } = {}) {
    this.stopFloorMounter();
    if (!this.currentCardInfo?.writable) return;
    recordBootTrace('floor_mounter_start', `obs=${observeMutations}`);
    this.floorMounter = createFloorMounter({
      bridge: this.bridge,
      assets: this.assets,
      diagnostics: this.diagnostics,
      getTheme: () => this.ui?.theme || 'jade',
      getLite: () => Boolean(this.ui?.lite),
      getTextOnly: () => Boolean(this.textOnlyNoImages),
      getQuickHideScenes: () => Boolean(this.ui?.quickHideScenes),
      getModuleSwitches: () => this.moduleSwitches,
      getSafeBootFlags: () => this.getSafeBootFlags(),
      onOpenDrawer: (tab) => this.ui?.open(tab),
      onStateMutated: (res) => {
        if (res?.latest) this.ui?.setReadResult(res.latest);
      },
    });
    this.floorMounter.start({ observeMutations });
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
      });
      this.ui.mount();
      recordBootTrace('ui_mounted', 'pendant_ready');
    }

    this.bridge.resetChatCache();
    this.registerTargetListeners();
    recordBootTrace('listeners_ready', `target=${this.metrics.targetListeners}`);
    this.ui.setActive(true, cardInfo);

    // iOS 零侵入极简启动：进入聊天绝对不自动启动 MutationObserver、不改聊天 DOM、不自动调用读档接口
    // 用户点击玉佩后再按需读档、打开四步开局页、状态栏、舆图或手动单次扫描正文面板
    if (safeBoot.zeroTouchBoot) {
      recordBootTrace('ios_zero_touch_idle', '0_observer 0_read 0_iframe');
      return;
    }

    if (cardInfo.writable) this.startFloorMounter({ observeMutations: true });
    this.refreshState('activate');
    recordBootTrace('activate_done', 'desktop_or_standard');
  }

  deactivate() {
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

  async refreshState(reason = 'manual') {
    if (!this.isTargetActive || this.disposed) return null;
    const res = await this.bridge.readLatestState();
    if (this.disposed || !this.isTargetActive) return null;
    if (!res || res.stale || res.status === 'discarded') return res;
    if (res.status === 'uninitialized') {
      this.clearRetryTimers();
      this.diagnostics.bump('uninitializedHits');
    }
    this.ui?.setReadResult(res);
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
