import { storyNames, plateNames } from './realm_sync.js';
/**
 * 《问仙玉牒》v2.0.0 · 统一模块化面板沙箱宿主（按需加载 10 套界面 + 串行桥接代理 + 美化覆层）
 *
 * 职责：
 * - 按需拉取 panels/<key>.json（启动酒馆时 0 加载）。
 * - 注入 core/beauty_skin.css 第二阶段美化覆层与青玉/宣纸/省电实时同步。
 * - 将面板内的 getVariables / updateVariablesWith / triggerSlash / getCurrentMessageId / ART
 *   全部统一代理至加固版 bridge.js 与按需 assets.js。
 * - 销毁时物理移除 iframe 与主机句柄，所有定时器/粒子动画/事件监听 100% 归零。
 */

import { LAZY_PLACEHOLDER_SVG } from './assets.js';

const panelCache = new Map();

// 每项为脸部中心 x、y 和脸宽，标尺是 120 × 160 的完整立绘。仅用于内建立绘。
const PORTRAIT_FRAMES = {
  npc_dazhou_1: [63,53,17],
  npc_dazhou_2: [67,50,21],
  npc_dazhou_3: [58,45,21],
  npc_dazhou_4: [65,48,20],
  npc_dongying_1: [57,44,20],
  npc_dongying_2: [63,44,18],
  npc_dongying_3: [63,50,18],
  npc_dongying_4: [62,50,21],
  npc_jiuyou_1: [59,52,18],
  npc_jiuyou_2: [63,49,23],
  npc_jiuyou_3: [57,46,17],
  npc_jiuyou_4: [62,46,20],
  npc_penglai_1: [59,41,15],
  npc_penglai_2: [68,46,16],
  npc_penglai_3: [57,61,17],
  npc_penglai_4: [59,50,18],
  npc_qingqiu_1: [59,52,19],
  npc_qingqiu_2: [49,64,16],
  npc_qingqiu_3: [65,50,17],
  npc_qingqiu_4: [67,56,20],
  npc_sanxiu_1: [69,51,21],
  npc_sanxiu_2: [60,53,17],
  npc_sanxiu_3: [63,44,17],
  npc_sanxiu_4: [63,49,20],
  npc_taixu_1: [69,46,18],
  npc_taixu_2: [58,57,17],
  npc_taixu_3: [60,56,24],
  npc_taixu_4: [62,50,20],
  star_bailu: [63,46,21],
  star_chenduling: [61,45,24],
  star_dilireba: [69,51,21],
  star_fanbingbing: [45,53,17],
  star_gaoyuanyuan: [62,49,27],
  star_guanxiaotong: [63,49,17],
  star_gulinazha: [58,49,20],
  star_hyuna: [62,62,20],
  star_irene: [59,50,22],
  star_iu: [55,55,29],
  star_jennie: [66,52,21],
  star_jiangshuying: [60,48,24],
  star_jinchen: [60,51,17],
  star_jisoo: [66,51,23],
  star_jujingyi: [58,50,24],
  star_karina: [60,43,20],
  star_kongxueer: [62,46,20],
  star_liuhaocun: [59,45,19],
  star_liushishi: [59,38,19],
  star_liutao: [60,45,21],
  star_liuyan: [59,55,23],
  star_liuyifei: [73,46,24],
  star_liyitong: [69,44,17],
  star_maoxiaotong: [71,43,19],
  star_mina: [58,48,19],
  star_momo: [57,49,19],
  star_nayeon: [64,49,19],
  star_ningyizhuo: [62,51,21],
  star_nini: [58,43,23],
  star_qinlan: [71,52,20],
  star_sana: [56,45,21],
  star_shuhua: [66,42,21],
  star_sullyoon: [55,62,23],
  star_sunqian: [61,48,18],
  star_tangyan: [58,45,19],
  star_tianxiwei: [59,47,18],
  star_tongliya: [61,50,18],
  star_tzuyu: [65,44,20],
  star_wangchuran: [56,40,17],
  star_wangyuwen: [66,58,23],
  star_winter: [59,41,17],
  star_wonyoung: [66,47,18],
  star_yangchaoyue: [54,48,19],
  star_yangmi: [59,47,17],
  star_yangying: [60,58,25],
  star_yoona: [64,46,19],
  star_yujin: [58,40,18],
  star_yuqi: [57,42,17],
  star_zhangjingyi: [64,41,19],
  star_zhangyuqi: [59,58,28],
  star_zhaoliying: [57,46,24],
  star_zhaoqing: [64,54,18],
  star_zhongchuxi: [68,39,17],
  star_zhouye: [63,43,24],
};

function installPortraitFrames(frames) {
  function frame(img) {
    if (img.tagName !== 'IMG') return;
    const src = img.currentSrc || img.src || '';
    const match = !src.startsWith('data:') && src.match(/\/portraits(?:_thumb|_medium)?\/([\w-]+)\.webp(?:[?#].*)?$/i);
    const id = match ? match[1] : (src.startsWith('blob:') || src.startsWith('data:image/webp')) ? img.dataset.hcxLazyId || img.dataset.hcxFaceId : null;
    const info = frames[id];
    if (!info || img.closest('.lb-box,.large,.view-art') || img.matches('.large')) {
      img.removeAttribute('data-wx-frame');
      return;
    }
    const avatar = !!img.closest('.hcx-face-crop,.lt-person,.jade-ava,.jm-top-ava,.hcx-cast-ava,.up-mini,.avatar,.namesGrid,.film-item');
    const smallCard = !!img.closest('.chosen,.wk-card-top,.av-box');
    const [cx, cy, width] = info;
    const x = cx / 120, y = cy / 160;
    const focusY = avatar ? .51 : smallCard ? .42 : img.closest('.wm-photo') ? .40 : .32;
    const ratio = img.clientWidth && img.clientHeight ? img.clientWidth / img.clientHeight : avatar ? 1 : .75;
    const faceShare = avatar ? .49 : smallCard ? .41 : .30;
    const zoom = Math.max(1, faceShare * 120 / width * Math.min(1, ratio / .75),
      .5 / Math.min(x, 1 - x), focusY / y, (1 - focusY) / (1 - y));
    const pct = n => (100 * n).toFixed(3) + '%';
    const center = pct(x) + ' ' + pct(y);
    const inset = [y - focusY / zoom, 1 - x - .5 / zoom, 1 - y - (1 - focusY) / zoom, x - .5 / zoom];
    img.style.setProperty('--wx-face', center);
    img.style.setProperty('--wx-crop', 'translate(' + pct(.5 - x) + ',' + pct(focusY - y) + ') scale(' + zoom.toFixed(4) + ')');
    img.style.setProperty('--wx-mask', 'inset(' + inset.map(pct).join(' ') + (avatar ? ' round 50%' : smallCard ? ' round 4%' : '') + ')');
    img.dataset.wxFrame = avatar ? 'avatar' : 'card';
  }
  document.addEventListener('load', e => frame(e.target), true);
}

let beautyCssCache = null;
let hostSeq = 0;

function getHostRegistry() {
  if (typeof window === 'undefined') return {};
  if (!window.__HCX_PANEL_HOSTS__) window.__HCX_PANEL_HOSTS__ = {};
  return window.__HCX_PANEL_HOSTS__;
}

async function loadBeautyCss() {
  if (beautyCssCache !== null) return beautyCssCache;
  try {
    const url = new URL('./beauty_skin.css', import.meta.url);
    const res = await fetch(url);
    beautyCssCache = res.ok ? await res.text() : '';
  } catch {
    beautyCssCache = '';
  }
  return beautyCssCache;
}

export async function loadPanelBundle(panelKey) {
  if (panelCache.has(panelKey)) return panelCache.get(panelKey);
  const url = new URL(`../panels/${panelKey}.json`, import.meta.url);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`加载面板模块 ${panelKey} 失败: HTTP ${res.status}`);
  const data = await res.json();
  panelCache.set(panelKey, data);
  return data;
}

/**
 * 对模型输出文本做纯文本安全转义，防止 </textarea> 或 </script> 逃逸执行代码
 */
export function escapePayloadForTextarea(rawText) {
  return String(rawText ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export async function mountPanelHost({
  container,
  panelKey,
  bridge,
  assets,
  diagnostics = null,
  floorIndex = null,
  payloadText = '',
  mode = 'drawer', // 'drawer' | 'inline'
  theme = 'jade',
  lite = false,
  textOnly = false,
  initialTab = null,
  onTabChanged = null,
  onSyncPrefs = null,
  onStateMutated = null,
  onJumpToTab = null,
  onFatalError = null,
  isStale = null,
}) {
  const staleNow = () => typeof isStale === 'function' && Boolean(isStale());
  if (staleNow()) return null;

  const [bundle, beautyCss] = await Promise.all([loadPanelBundle(panelKey), loadBeautyCss()]);
  if (staleNow()) return null;

  // 区分实时终端（读取最新有效存档）与历史正文面板（读取所属楼层及分支的历史存档）
  const isInlineFixedFloor = mode === 'inline' && floorIndex !== null && floorIndex !== undefined;
  let cachedRead = isInlineFixedFloor && typeof bridge.readFloorState === 'function'
    ? await bridge.readFloorState(Number(floorIndex))
    : await bridge.readLatestState();
  if (staleNow()) return null;

  const snapshotBinding = (readRes = cachedRead) => {
    const tk = bridge.captureToken();
    const ctx = bridge.getStContext();
    const fixedInline = mode === 'inline' && floorIndex !== null && floorIndex !== undefined;
    const fIdx = fixedInline ? Number(floorIndex) : tk.latestAiIdx >= 0 ? tk.latestAiIdx : 0;
    const msgObj = Array.isArray(ctx?.chat) ? ctx.chat[fIdx] : null;
    const sId = fixedInline ? Number(msgObj?.swipe_id ?? 0) : Number(tk.swipeId ?? 0);
    const charKey = String(tk.charKey || '');
    const chatId = String(tk.chatId || '');
    return {
      charKey,
      chatId,
      floorIndex: fIdx,
      swipeId: sId,
      status: String(readRes?.status || ''),
      key: `${charKey}::${chatId}::${fIdx}::${sId}`,
    };
  };

  let boundCtx = snapshotBinding(cachedRead);
  const resolveFloor = () => boundCtx.floorIndex;

  const hostId = `hcx_host_${++hostSeq}`;
  const registry = getHostRegistry();
  const panelListeners = [];
  const varUpdateCallbacks = new Set();
  const contextRebindCallbacks = new Set();
  let destroyed = false;
  let lastWrittenSummary = '';

  // 在同源父窗口注册本面板专属桥接句柄（销毁时立即 delete）
  const hostBridgeObj = {
    panelKey,
    mode,
    createArtProxy: (artMap) => assets.createArtProxy(artMap),
    isTextOnly: () => Boolean(textOnly || assets?.isTextOnlyMode?.()),
    getLazyPlaceholder: () => LAZY_PLACEHOLDER_SVG,
    resolvePortraitUrl: (personId, sectIdx = 0, size = 'thumb') => {
      if (textOnly || assets?.isTextOnlyMode?.()) {
        return assets?.getSectFallback ? assets.getSectFallback(Number(sectIdx) || 0) : LAZY_PLACEHOLDER_SVG;
      }
      const id = String(personId || '').trim();
      if (id) {
        const hit =
          size === 'full'
            ? assets?.resolveStarPortrait?.(id)
            : assets?.resolveStarThumb?.(id, size) || assets?.resolveStarPortrait?.(id);
        if (hit) return hit;
      }
      return assets?.getSectFallback ? assets.getSectFallback(Number(sectIdx) || 0) : LAZY_PLACEHOLDER_SVG;
    },
    reportError: (errMsg) => {
      diagnostics?.recordFailure?.(panelKey, mode, String(errMsg || '面板脚本异常'));
    },
    getStContext: () => bridge.getStContext(),
    getContextBinding: () => ({ ...boundCtx }),
    getFloorSwipe: (idx) => {
      const ctx = bridge.getStContext();
      const n = Number(idx);
      if (!Number.isInteger(n) || n < 0 || !Array.isArray(ctx?.chat)) return null;
      const m = ctx.chat[n];
      if (!m || m.is_system) return null;
      return Number(m.swipe_id ?? 0);
    },
    getFloorAnchor: (idx) => {
      const ctx = bridge.getStContext();
      const n = Number(idx);
      if (!Number.isInteger(n) || n < 0 || !Array.isArray(ctx?.chat)) return null;
      const m = ctx.chat[n];
      if (!m || m.is_system) return null;
      const sw = Number(m.swipe_id ?? 0);
      const stable = m.send_date ?? m.gen_started ?? m.id;
      if (stable !== undefined && stable !== null && String(stable).trim() !== '') {
        return `${sw}:t:${String(stable).slice(0, 48)}`;
      }
      const txt =
        Array.isArray(m.swipes) && typeof m.swipes[sw] === 'string'
          ? m.swipes[sw]
          : String(m.mes ?? '');
      let h = 2166136261 >>> 0;
      const sample = txt.slice(0, 96);
      for (let i = 0; i < sample.length; i++) {
        h ^= sample.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
      }
      return `${sw}:h:${h.toString(36)}:${txt.length}`;
    },
    getFloorUiCache: (idx) => (typeof bridge.readFloorUiCache === 'function' ? bridge.readFloorUiCache(idx) : null),
    getInitialTab: () => (Number.isInteger(initialTab) && initialTab >= 0 ? initialTab : null),
    notifyTabChanged: (tabIdx) => {
      if (typeof onTabChanged === 'function') onTabChanged(tabIdx);
    },
    getCurrentMessageId: () => resolveFloor(),
    getLastMessageId: () => {
      // v2.0.12 修复：禁止使用 latestAiIdx 充当最后消息索引，必须返回聊天中真实的最后一条非系统消息索引（含玩家消息）
      const tk = bridge.captureToken();
      return tk.lastMsgId >= 0 ? tk.lastMsgId : 0;
    },
    savePendingOpening: (rec) => (typeof bridge.savePendingOpening === 'function' ? bridge.savePendingOpening(rec) : null),
    getPendingOpening: () => (typeof bridge.getPendingOpening === 'function' ? bridge.getPendingOpening() : null),
    getOpeningSendStatus: () => (typeof bridge.getOpeningSendStatus === 'function' ? bridge.getOpeningSendStatus() : null),
    resendPendingOpening: () => (typeof bridge.resendPendingOpening === 'function' ? bridge.resendPendingOpening() : Promise.resolve({ ok: false })),
    sendOpeningMessage: async (text) => {
      const sendRes = await bridge.executeSend(text, {
        floorIndex: 0,
        expectedSwipeId: boundCtx.swipeId,
        expectedCharKey: boundCtx.charKey,
        expectedChatId: boundCtx.chatId,
        label: bundle.title || '开局问仙卷',
        afterWriteSummary: lastWrittenSummary || '第 0 楼开局建档已完成，尚待补发首条开局消息。',
        isOpening: true,
        checkDuplicateUserMsg: true,
      });
      lastWrittenSummary = '';
      if (typeof onStateMutated === 'function') {
        try {
          const latest = await bridge.readLatestState({ force: true });
          onStateMutated({ ok: true, latest });
        } catch {}
      }
      return sendRes;
    },
    copyText: async (text) => {
      const val = String(text ?? '');
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(val);
          return true;
        }
      } catch {}
      try {
        const ta = document.createElement('textarea');
        ta.value = val;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand && document.execCommand('copy');
        ta.remove();
        return Boolean(ok);
      } catch {
        return false;
      }
    },
    async refreshMapSnapshot() {
      if (panelKey !== 'map' || destroyed) return false;
      const binding = boundCtx;
      const fresh = await bridge.readFloorState(binding.floorIndex);
      if (destroyed || binding !== boundCtx || !fresh?.rawStatData ||
          fresh.floorIndex !== binding.floorIndex || fresh.swipeId !== binding.swipeId ||
          fresh.token?.chatId !== binding.chatId || fresh.token?.charKey !== binding.charKey) return false;
      cachedRead = fresh;
      return true;
    },
    storyMode: () => bridge.storyMode?.() || cachedRead?.rawStatData?.主角?.姓名模式 || "双名",
    getDisplayMode: () => cachedRead?.rawStatData?.主角?.姓名模式,
    getFloorContextText: () => {
      try {
        const ctx = bridge.getStContext();
        const chat = ctx?.chat;
        const idx = resolveFloor();
        if (!Array.isArray(chat) || !Number.isInteger(idx) || idx < 0 || idx >= chat.length) {
          return { floorText: '', prevUserText: '' };
        }
        const readMsg = (m) => {
          if (!m || typeof m !== 'object') return '';
          const sw = Number(m.swipe_id ?? 0);
          if (Array.isArray(m.swipes) && typeof m.swipes[sw] === 'string') return m.swipes[sw];
          return typeof m.mes === 'string' ? m.mes : '';
        };
        const curRaw = readMsg(chat[idx]);
        const floorText = curRaw
          .replace(/<wenxian_mirror>[\s\S]*?<\/wenxian_mirror>/gi, '')
          .replace(/<UpdateVariable>[\s\S]*?<\/UpdateVariable>/gi, '')
          .trim();
        let prevUserText = '';
        for (let i = idx - 1; i >= Math.max(0, idx - 2); i--) {
          const m = chat[i];
          if (m && m.is_user && !m.is_system) {
            prevUserText = readMsg(m).trim();
            break;
          }
        }
        return { floorText, prevUserText };
      } catch {
        return { floorText: '', prevUserText: '' };
      }
    },
    getSyncVariables: () => {
      let sdObj = null;
      let uiCacheObj = null;
      if (cachedRead?.rawStatData) {
        sdObj = JSON.parse(JSON.stringify(cachedRead.rawStatData));
        if (cachedRead.rawUiCache && typeof cachedRead.rawUiCache === 'object') {
          uiCacheObj = JSON.parse(JSON.stringify(cachedRead.rawUiCache));
        }
      } else {
        const ctx = bridge.getStContext();
        const idx = resolveFloor();
        const mes = ctx?.chat?.[idx];
        if (mes && !mes.is_system && Array.isArray(mes.variables)) {
          const slot = mes.variables[Number(mes.swipe_id ?? 0)];
          if (slot?.stat_data && typeof slot.stat_data === 'object') {
            sdObj = JSON.parse(JSON.stringify(slot.stat_data));
          }
          if (slot?.__hcx_ui_cache && typeof slot.__hcx_ui_cache === 'object') {
            uiCacheObj = JSON.parse(JSON.stringify(slot.__hcx_ui_cache));
          }
        }
      }
      if (!uiCacheObj && typeof bridge.readFloorUiCache === 'function') {
        const hit = bridge.readFloorUiCache(resolveFloor());
        if (hit && typeof hit === 'object') uiCacheObj = hit;
      }
      if (sdObj) {
        if (!sdObj.点将台) sdObj.点将台 = { 当前卡池: 'xianmen', 已抽次数: 0, 保底计数: 0 };
        if (!sdObj.计数) sdObj.计数 = { 结契道侣: 0, 双修渡劫: 0, 洞府奇遇: 0 };
        const res = { stat_data: sdObj };
        if (uiCacheObj) res.__hcx_ui_cache = uiCacheObj;
        return res;
      }
      return {};
    },
    updateVariablesWith: async (fn, scope, opMeta = null) => {
      const targetIdx =
        scope?.message_id !== undefined && scope?.message_id !== null
          ? Number(scope.message_id)
          : boundCtx.floorIndex;
      const targetSwipe =
        scope?.swipe_id !== undefined && scope?.swipe_id !== null
          ? Number(scope.swipe_id)
          : boundCtx.swipeId;
      const opHint = opMeta && typeof opMeta === 'object' ? opMeta : {};
      const actTag = String(opHint.actKey || '').trim();
      const actLabel = String(opHint.actLabel || '').trim();
      const fnSig = typeof fn === 'function' ? fn.toString().replace(/\s+/g, ' ').slice(0, 120) : '';
      const computedOpKey = actTag
        ? `${panelKey}::${actTag}`
        : `${panelKey}::fn::${fnSig}`;
      const displayLabel = actLabel || bundle.title || panelKey;
      const res = await bridge.executeSerializedWrite(
        (draft, rootVars) => {
          const out = fn({ ...rootVars, stat_data: draft });
          if (out && typeof out === 'object' && Object.prototype.hasOwnProperty.call(out, '__hcx_ui_cache')) {
            return {
              __hcx_root_patch: true,
              stat_data: out.stat_data || draft,
              __hcx_ui_cache: out.__hcx_ui_cache,
            };
          }
          return out?.stat_data || draft;
        },
        {
          floorIndex: targetIdx,
          expectedSwipeId: targetSwipe,
          expectedCharKey: boundCtx.charKey,
          expectedChatId: boundCtx.chatId,
          allowOpeningFloor0: panelKey === 'opening',
          label: displayLabel,
          opKey: computedOpKey,
          dedupeMs: 400,
        }
      );
      if (res?.latest) {
        cachedRead = res.latest;
        if (mode === 'drawer') boundCtx = snapshotBinding(cachedRead);
      }
      lastWrittenSummary = `${displayLabel} 存档变更已完成`;
      if (typeof onStateMutated === 'function') onStateMutated(res);
      return res;
    },
    triggerSlash: async (cmd, scope = null) => {
      const raw = String(cmd || '');
      let text = raw;
      const m = raw.match(/^\/send\s+([\s\S]*?)(?:\|\/trigger)?$/i);
      if (m) text = m[1];
      const targetFloor =
        scope?.message_id !== undefined && scope?.message_id !== null
          ? Number(scope.message_id)
          : boundCtx.floorIndex;
      const targetSwipe =
        scope?.swipe_id !== undefined && scope?.swipe_id !== null
          ? Number(scope.swipe_id)
          : boundCtx.swipeId;
      const sendRes = await bridge.executeSend(text, {
        floorIndex: targetFloor,
        expectedSwipeId: targetSwipe,
        expectedCharKey: boundCtx.charKey,
        expectedChatId: boundCtx.chatId,
        label: bundle.title || panelKey,
        afterWriteSummary: lastWrittenSummary,
        isOpening: panelKey === 'opening',
        checkDuplicateUserMsg: panelKey === 'opening',
      });
      lastWrittenSummary = '';
      if (!sendRes.ok) {
        const err = new Error(sendRes.error || '发送未确认，请使用顶部「仅补发消息」按钮重试，切勿重复操作');
        err.sendResult = sendRes;
        throw err;
      }
      return sendRes;
    },
    onContextRebind: (fn) => {
      if (typeof fn !== 'function') return { stop() {} };
      contextRebindCallbacks.add(fn);
      const stop = () => {
        contextRebindCallbacks.delete(fn);
      };
      panelListeners.push(stop);
      return { stop };
    },
    eventOn: (name, fn) => {
      if (typeof fn !== 'function') return { stop() {} };
      const isVarEv =
        name === 'mag_variable_update_ended' ||
        name === 'variable_update_ended' ||
        /variable_update_ended/i.test(String(name || ''));
      if (isVarEv) {
        varUpdateCallbacks.add(fn);
      }
      const th = bridge.getTavernHelper();
      const evOn = (typeof window !== 'undefined' && window.eventOn) || th?.eventOn;
      let stopExternal = null;
      if (typeof evOn === 'function') {
        let registering = true;
        let pendingSyncArgs = null;
        const dispatchWrapped = async (...args) => {
          if (destroyed) return;
          if (isVarEv) {
            await refresh();
            return;
          }
          cachedRead = await bridge.readLatestState();
          if (!destroyed) fn(...args);
        };
        const wrapped = (...args) => {
          if (destroyed) return;
          if (registering) {
            // 若宿主 eventOn 在注册瞬间同步回放回调，延迟到注册完成后统一执行，杜绝递归重入
            pendingSyncArgs = args;
            return;
          }
          void dispatchWrapped(...args);
        };
        try {
          const h = evOn(name, wrapped);
          stopExternal = () => {
            try {
              if (h && typeof h.stop === 'function') h.stop();
            } catch {}
          };
        } catch {
          stopExternal = null;
        } finally {
          registering = false;
        }
        if (pendingSyncArgs && !destroyed) {
          const deferredArgs = pendingSyncArgs;
          pendingSyncArgs = null;
          Promise.resolve().then(() => {
            if (!destroyed) void dispatchWrapped(...deferredArgs);
          });
        }
      }
      const stop = () => {
        if (isVarEv) varUpdateCallbacks.delete(fn);
        stopExternal?.();
      };
      panelListeners.push(stop);
      return { stop };
    },
    notifyPrefsChanged: (patch) => {
      if (typeof onSyncPrefs === 'function') onSyncPrefs(patch);
    },
    notifyJump: (target) => {
      if (typeof onJumpToTab === 'function') onJumpToTab(target);
    },
  };

  registry[hostId] = hostBridgeObj;

  // 预注入桥接启动垫片：确保 iframe 内部原脚本读到的是我们加固版的串行桥接器与本地按需 WebP
  const preludeScript =
    `<script>(function(){` +
    `var H=(window.parent&&window.parent.__HCX_PANEL_HOSTS__&&window.parent.__HCX_PANEL_HOSTS__[${JSON.stringify(hostId)}])||null;` +
    `window.__HCX_HOST__=H;` +
    `(${installNameplates.toString()})(${JSON.stringify(plateNames)});` +
    `if(!H)return;` +
    (mode==='inline' && !['opening','status'].includes(panelKey) ? `(${installStoryNames.toString()})(H,(${storyNames.toString()})(${JSON.stringify(plateNames)}));` : '') +
    `var lastAct='',prevNonConfirmAct='',lastLabel='',lastTab='';` +
    `window.__HCX_CLEAR_OP__=function(){lastAct='';prevNonConfirmAct='';lastLabel='';};` +
    `function captureOp(ev){` +
      `try{` +
        `var el=ev&&ev.target&&ev.target.closest?ev.target.closest('[data-act],[data-a],button,[role="button"]'):null;` +
        `if(!el)return;` +
        `var tabEl=document.querySelector('.hs-tab.on, .hs-tab.active');` +
        `var tabTxt=tabEl?(tabEl.getAttribute('data-act')||tabEl.textContent||'').trim().slice(0,24):'';` +
        `var act=(el.getAttribute('data-act')||el.getAttribute('data-a')||el.id||'').trim().slice(0,64);` +
        `var txt=(el.textContent||'').replace(/\\s+/g,' ').trim().slice(0,24);` +
        `if(/^tab:/.test(act)){lastTab=act;prevNonConfirmAct='';lastAct=act;lastLabel=txt;return;}` +
        `lastTab=tabTxt||lastTab;` +
        `var dlg=el.closest&&el.closest('dialog[open]');` +
        `var dlgTitle=dlg?((dlg.querySelector('h2,h3,.dlg-t,.md-t')||{}).textContent||'').replace(/\\s+/g,' ').trim().slice(0,24):'';` +
        `var dlgBody=dlg?(dlg.textContent||'').replace(/\\s+/g,' ').trim().slice(0,120):'';` +
        `if(act==='confirm'||act==='ok'||act==='submit'){` +
          `lastAct=[lastTab,dlgTitle||prevNonConfirmAct,act,txt,dlgBody].filter(Boolean).join('>');` +
          `lastLabel=(dlgTitle||txt||'确认操作');` +
        `}else{` +
          `if(act)prevNonConfirmAct=act;` +
          `lastAct=[lastTab,act||txt,txt].filter(Boolean).join('>');` +
          `lastLabel=txt||act;` +
        `}` +
      `}catch(e){}` +
    `}` +
    `document.addEventListener('click',captureOp,true);` +
    `document.addEventListener('keydown',function(ev){if(ev&&(ev.key==='Enter'||ev.key===' '))captureOp(ev);},true);` +
    `window.getCurrentMessageId=function(){return H.getCurrentMessageId();};` +
    `window.getLastMessageId=function(){return H.getLastMessageId();};` +
    `window.SillyTavern={getContext:function(){return H.getStContext();}};` +
    `window.TavernHelper={` +
      `getVariables:function(){return H.getSyncVariables();},` +
      `updateVariablesWith:function(fn,scope){return H.updateVariablesWith(fn,scope,{actKey:lastAct,actLabel:lastLabel});},` +
      `triggerSlash:function(cmd,scope){return H.triggerSlash(cmd,scope);},` +
      `getCurrentMessageId:function(){return H.getCurrentMessageId();},` +
      `getLastMessageId:function(){return H.getLastMessageId();},` +
      `eventOn:function(n,f){return H.eventOn(n,f);}` +
    `};` +
    `window.getVariables=window.TavernHelper.getVariables;` +
    `window.triggerSlash=window.TavernHelper.triggerSlash;` +
    `window.eventOn=window.TavernHelper.eventOn;` +
    `try{` +
      `document.documentElement.setAttribute('data-hcx-mode',${JSON.stringify(mode)});` +
      `document.documentElement.setAttribute('data-hcx-panel',${JSON.stringify(panelKey)});` +
      `document.documentElement.classList.toggle('light',${theme === 'paper' ? 'true' : 'false'});` +
      `${panelKey === 'opening' ? `document.documentElement.classList.toggle('dark',${theme !== 'paper' ? 'true' : 'false'});` : ''}` +
      `if(H.isTextOnly&&H.isTextOnly())document.documentElement.setAttribute('data-hcx-text-only','1');` +
      `localStorage.setItem('wx4.light',${theme === 'paper' ? "'1'" : "'0'"});` +
      `localStorage.setItem('wx4.perfLite',${lite ? "'1'" : "'0'"});` +
    `}catch(e){}` +
    `window.addEventListener('error',function(ev){try{H.reportError&&H.reportError((ev&&ev.message)||'script error');}catch(e){}});` +
    `window.addEventListener('unhandledrejection',function(ev){try{var r=ev&&ev.reason;H.reportError&&H.reportError((r&&r.message)||String(r||'promise rejection'));}catch(e){}});` +
    `(${installPortraitFrames.toString()})(${JSON.stringify(PORTRAIT_FRAMES)});` +
    `(function initLazyImages(){` +
      `var lazyIo=null,lazyMo=null,scanTimer=null;` +
      `function loadLazyImg(img){` +
        `if(!img||img.getAttribute('data-hcx-loaded')==='1')return;` +
        `img.setAttribute('data-hcx-loaded','1');` +
        `if(lazyIo)try{lazyIo.unobserve(img);}catch(e){}` +
        `if(H.isTextOnly&&H.isTextOnly())return;` +
        `var pid=img.getAttribute('data-hcx-lazy-id')||'';` +
        `var sect=Number(img.getAttribute('data-hcx-lazy-sect')||0);` +
        `var sz=img.getAttribute('data-hcx-lazy-size')||'thumb';` +
        `if(sz==='thumb'&&img.closest('.hcx-face-crop,.lt-person,.jade-ava,.avatar,.up-mini,.namesGrid,.av-box,.wm-tile,.wk-card-top,.reveal,.fanCard'))sz='medium';var url=H.resolvePortraitUrl?H.resolvePortraitUrl(pid,sect,sz):'';` +
        `if(url)img.src=url;` +
      `}` +
      `function scanLazy(){` +
        `if(!document.body)return;` +
        `var imgs=document.querySelectorAll('img[data-hcx-lazy-id]:not([data-hcx-observed])');` +
        `if(!imgs.length)return;` +
        `for(var i=0;i<imgs.length;i++){` +
          `var img=imgs[i];` +
          `img.setAttribute('data-hcx-observed','1');` +
          `if(H.isTextOnly&&H.isTextOnly()){img.setAttribute('data-hcx-loaded','1');continue;}` +
          `if(lazyIo)lazyIo.observe(img);` +
          `else loadLazyImg(img);` +
        `}` +
      `}` +
      `function scheduleScan(){if(scanTimer)return;scanTimer=setTimeout(function(){scanTimer=null;scanLazy();},32);}` +
      `window.__HCX_SCAN_LAZY__=scanLazy;` +
      `function bootLazy(){` +
        `if(typeof IntersectionObserver==='function'){` +
          `lazyIo=new IntersectionObserver(function(entries){` +
            `for(var i=0;i<entries.length;i++){` +
              `if(entries[i].isIntersecting)loadLazyImg(entries[i].target);` +
            `}` +
          `},{rootMargin:'140px 0px',threshold:0.01});` +
        `}` +
        `if(typeof MutationObserver==='function'&&document.body){` +
          `lazyMo=new MutationObserver(function(muts){` +
            `for(var i=0;i<muts.length;i++){if(muts[i].addedNodes&&muts[i].addedNodes.length){scheduleScan();break;}}` +
          `});` +
          `lazyMo.observe(document.body,{childList:true,subtree:true});` +
        `}` +
        `scanLazy();` +
      `}` +
      `if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',bootLazy,{once:true});` +
      `else bootLazy();` +
      `window.addEventListener('pagehide',function(){try{lazyIo&&lazyIo.disconnect();lazyMo&&lazyMo.disconnect();if(scanTimer)clearTimeout(scanTimer);}catch(e){}});` +
    `})();` +
    `})();</script>`;

  // 组装最终 HTML：替换 $1 payload + 注入美化样式 + 注入垫片
  let finalHtml = bundle.html;
  if (finalHtml.includes('$1')) {
    finalHtml = finalHtml.replaceAll('$1', escapePayloadForTextarea(payloadText));
  }
  const styleInject = `<style id="hcx-stage2-beauty">${beautyCss}</style>`;
  if (finalHtml.includes('</head>')) {
    finalHtml = finalHtml.replace('</head>', `${styleInject}${preludeScript}</head>`);
  } else {
    finalHtml = `${styleInject}${preludeScript}${finalHtml}`;
  }

  const iframe = document.createElement('iframe');
  iframe.className = mode === 'drawer' ? 'hcx-panel-frame is-drawer' : 'hcx-panel-frame is-inline';
  iframe.setAttribute('data-hcx-panel', panelKey);
  iframe.setAttribute('title', bundle.title || panelKey);
  iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-modals');
  const computeOpeningInlineHeight = () => {
    const vh = typeof window !== 'undefined' ? (window.innerHeight || 800) : 800;
    const vw = typeof window !== 'undefined' ? (window.innerWidth || 1024) : 1024;
    if (vw <= 767) return Math.max(520, Math.min(Math.round(vh * 0.72), 680));
    return Math.max(640, Math.min(Math.round(vh * 0.78), 780));
  };
  const initialInlineH = panelKey === 'opening' ? computeOpeningInlineHeight() : 220;
  if (mode === 'inline') {
    iframe.style.height = `${initialInlineH}px`;
  }
  iframe.srcdoc = finalHtml;

  if (staleNow()) {
    delete registry[hostId];
    return null;
  }

  container.innerHTML = '';
  container.appendChild(iframe);
  diagnostics?.registerPanel?.(hostId, { panelKey, mode, floorIndex });
  diagnostics?.clearFailure?.(panelKey, mode);

  let ro = null;
  let mo = null;
  let heightTimer = null;
  let loadTimeout = null;
  let expandTimer = null;
  let lastAppliedHeight = initialInlineH;
  let heightBurstStart = 0;
  let heightBurstCount = 0;
  let heightLoopGuarded = false;

  const syncInlineHeightNow = () => {
    if (destroyed || mode !== 'inline' || heightLoopGuarded) return;
    if (panelKey === 'opening') {
      const targetH = computeOpeningInlineHeight();
      if (Math.abs(targetH - lastAppliedHeight) >= 6) {
        lastAppliedHeight = targetH;
        iframe.style.height = `${targetH}px`;
      }
      return;
    }
    try {
      const doc = iframe.contentDocument;
      if (!doc || !doc.body) return;
      const dlgOpen = Boolean(doc.querySelector('dialog[open]'));
      const rootEl = doc.querySelector('#root') || doc.querySelector('#app') || doc.body;
      // 使用内容自身高度，避免受 iframe viewport (100vh) 正反馈撑大
      const rectH = Math.ceil(rootEl.getBoundingClientRect?.().height || 0);
      const scrollH = Math.ceil(rootEl.scrollHeight || 0);
      const h = Math.max(rectH, scrollH);
      const minH = dlgOpen ? 540 : panelKey === 'opening' ? 560 : 96;
      const maxH = panelKey === 'opening' ? 860 : 1200;
      const targetH = Math.min(maxH, Math.max(minH, h + 8));

      // 高度差 < 6px 时跳过写入，彻底阻止亚像素/边框抖动回环
      if (Math.abs(targetH - lastAppliedHeight) < 6) {
        diagnostics?.bump?.('heightSyncSkipped');
        return;
      }

      const now = Date.now();
      if (now - heightBurstStart > 1000) {
        heightBurstStart = now;
        heightBurstCount = 0;
      }
      heightBurstCount += 1;
      if (heightBurstCount > 8) {
        heightLoopGuarded = true;
        diagnostics?.bump?.('heightSyncLoopGuards');
        diagnostics?.pushEvent?.('height_sync_loop_guarded', `${panelKey}: 1秒内高度变动超过8次，已熔断锁定于 ${lastAppliedHeight}px`, 'warn');
        if (ro) {
          try { ro.disconnect(); } catch {}
          ro = null;
        }
        return;
      }

      lastAppliedHeight = targetH;
      iframe.style.height = `${targetH}px`;
      diagnostics?.bump?.('heightSyncRuns');
    } catch {}
  };

  const syncInlineHeight = () => {
    if (destroyed || mode !== 'inline' || heightLoopGuarded) return;
    if (heightTimer) return;
    heightTimer = setTimeout(() => {
      heightTimer = null;
      syncInlineHeightNow();
    }, 120);
  };

  const applyThemeInside = (nextTheme, nextLite, nextTextOnly = textOnly) => {
    if (destroyed) return;
    textOnly = Boolean(nextTextOnly);
    try {
      const doc = iframe.contentDocument;
      const win = iframe.contentWindow;
      if (!doc) return;
      doc.documentElement.setAttribute('data-hcx-mode', mode);
      doc.documentElement.setAttribute('data-hcx-panel', panelKey);
      doc.documentElement.classList.toggle('light', nextTheme === 'paper');
      if (panelKey === 'opening') {
        doc.documentElement.classList.toggle('dark', nextTheme !== 'paper');
      }
      doc.documentElement.classList.toggle('lite', Boolean(nextLite));
      if (textOnly) doc.documentElement.setAttribute('data-hcx-text-only', '1');
      else doc.documentElement.removeAttribute('data-hcx-text-only');
      try {
        win?.localStorage?.setItem('wx4.light', nextTheme === 'paper' ? '1' : '0');
        win?.localStorage?.setItem('wx4.perfLite', nextLite ? '1' : '0');
      } catch {}
      if (typeof win?.__HCX_SET_LIGHT__ === 'function') {
        win.__HCX_SET_LIGHT__(nextTheme === 'paper');
      }
      if (typeof win?.__HCX_SET_LITE__ === 'function') {
        win.__HCX_SET_LITE__(Boolean(nextLite));
      }
      if (!textOnly && typeof win?.__HCX_SCAN_LAZY__ === 'function') {
        win.__HCX_SCAN_LAZY__();
      }
    } catch {}
  };

  const ensureDrawerExpanded = () => {
    if (destroyed || mode !== 'drawer') return;
    try {
      const doc = iframe.contentDocument;
      if (!doc) return;
      if (panelKey === 'status' && !doc.querySelector('.hs-body')) {
        doc.querySelector('[data-act="fold"]')?.click();
      } else if (panelKey === 'map' && !doc.querySelector('img.land')) {
        doc.querySelector('[data-act="fold"]')?.click();
      }
    } catch {}
  };

  loadTimeout = setTimeout(() => {
    loadTimeout = null;
    if (destroyed) return;
    const msg = `面板 ${panelKey} 加载超时（>12s），已安全隔离`;
    diagnostics?.recordFailure?.(panelKey, mode, msg);
    if (typeof onFatalError === 'function') onFatalError(new Error(msg));
  }, 12000);

  // 只在玉牒窗口内转换固定字号，保留原有布局和各级标题的比例。
  let fontSize = bridge.readPrefs().fontSize;
  function setFontSize(value) {
    fontSize = value;
    if (destroyed || mode !== 'drawer') return;
    const doc = iframe.contentDocument;
    if (!doc?.body) return;
    const root = doc.documentElement;
    if (!root.hasAttribute('data-wx-font')) {
      for (const sheet of doc.querySelectorAll('style')) {
        const css = sheet.textContent;
        const scaled = css.replace(/([;{]\s*font(?:-size)?\s*:\s*(?:(?:italic|normal|bold|[1-9]00)\s+)*)(\d+(?:\.\d+)?)px/gi,
          (all, prefix, size) => Number(size) < 9 ? all : prefix + 'calc(' + size + 'px * var(--wx-font-scale,1))');
        if (css !== scaled) sheet.textContent = scaled;
      }
    }
    const scale = value === 'small' ? .92 : value === 'large' ? 1.12 : value === 'xl' ? 1.24 : 1;
    root.setAttribute('data-wx-font', String(scale));
    root.style.setProperty('--wx-font-scale', String(scale));
  }

  const onIframeLoad = () => {
    if (loadTimeout) {
      clearTimeout(loadTimeout);
      loadTimeout = null;
    }
    if (destroyed) return;
    applyThemeInside(theme, lite, textOnly);
    setFontSize(fontSize);
    ensureDrawerExpanded();
    expandTimer = setTimeout(ensureDrawerExpanded, 60);
    try {
      const doc = iframe.contentDocument;
      if (mode === 'inline' && doc?.body) {
        syncInlineHeightNow();
        const observeTarget = doc.querySelector('#root') || doc.querySelector('#app') || doc.body;
        if (typeof ResizeObserver === 'function' && observeTarget) {
          ro = new ResizeObserver(syncInlineHeight);
          ro.observe(observeTarget);
        }
        mo = new MutationObserver((muts) => {
          for (const m of muts) {
            if (m.type === 'childList' && (m.addedNodes.length || m.removedNodes.length)) {
              syncInlineHeight();
              return;
            }
            if (m.type === 'attributes' && m.attributeName === 'open') {
              syncInlineHeight();
              return;
            }
          }
        });
        mo.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
      }
    } catch {}
  };

  iframe.addEventListener('load', onIframeLoad);

  async function refresh(prefetchedRead = null) {
    if (destroyed) return;
    if (isInlineFixedFloor && typeof bridge.readFloorState === 'function') {
      const floorRead = await bridge.readFloorState(Number(floorIndex));
      if (destroyed) return;
      if (floorRead && floorRead.rawStatData) cachedRead = floorRead;
    } else if (prefetchedRead && !prefetchedRead.stale && prefetchedRead.status !== 'discarded') {
      cachedRead = prefetchedRead;
    } else {
      const fresh = await bridge.readLatestState();
      if (destroyed) return;
      if (fresh && !fresh.stale && fresh.status !== 'discarded') {
        cachedRead = fresh;
      }
    }
    if (destroyed) return;
    const nextCtx = snapshotBinding(cachedRead);
    const contextChanged = mode === 'drawer' && nextCtx.key !== boundCtx.key;
    const prevCtx = boundCtx;
    if (contextChanged) {
      boundCtx = nextCtx;
      lastWrittenSummary = '';
    }
    try {
      const doc = iframe.contentDocument;
      const win = iframe.contentWindow;
      if (!doc) return;

      if (contextChanged) {
        // 跨楼层或切换回复分支：强制关闭旧确认弹窗、清空过期操作标记，再重绑读写目标并重绘（尽量保留当前功能页）
        try {
          if (typeof win?.__HCX_CLEAR_OP__ === 'function') win.__HCX_CLEAR_OP__();
        } catch {}
        try {
          const openDlgs = doc.querySelectorAll('dialog[open]');
          for (const d of openDlgs) {
            try {
              if (typeof d.close === 'function') d.close();
              else d.removeAttribute('open');
            } catch {}
          }
        } catch {}

        let rebound = false;
        for (const cb of Array.from(contextRebindCallbacks)) {
          try {
            cb({ ...boundCtx }, { ...prevCtx });
            rebound = true;
          } catch {}
        }
        if (rebound) return;
      }

      // 同楼层同分支刷新：若用户正在弹窗内或正在打字输入，暂不暴力重绘以免丢焦点
      if (!contextChanged && (doc.querySelector('dialog[open]') || doc.activeElement?.matches?.('input,textarea'))) {
        return;
      }
      let notified = false;
      for (const cb of Array.from(varUpdateCallbacks)) {
        try {
          cb();
          notified = true;
        } catch {}
      }
      if (!notified) {
        const btn = doc.querySelector('[data-act="refresh"], [data-act="locate"], [data-act="retry"]');
        if (btn) btn.click();
      }
    } catch {}
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (heightTimer) {
      clearTimeout(heightTimer);
      heightTimer = null;
    }
    if (loadTimeout) {
      clearTimeout(loadTimeout);
      loadTimeout = null;
    }
    if (expandTimer) {
      clearTimeout(expandTimer);
      expandTimer = null;
    }
    iframe.removeEventListener('load', onIframeLoad);
    if (ro) {
      try { ro.disconnect(); } catch {}
      ro = null;
    }
    if (mo) {
      try { mo.disconnect(); } catch {}
      mo = null;
    }
    for (const stop of panelListeners) {
      try { stop(); } catch {}
    }
    panelListeners.length = 0;
    contextRebindCallbacks.clear();
    varUpdateCallbacks.clear();
    delete registry[hostId];
    diagnostics?.unregisterPanel?.(hostId);
    try {
      iframe.contentWindow?.__HCX_SET_LITE__?.(true);
    } catch {}
    iframe.srcdoc = '<!doctype html><html><body></body></html>';
    iframe.remove();
  }

  return {
    hostId,
    panelKey,
    iframe,
    syncStoryNames() { iframe.contentWindow?.__hcxPaintStory?.(); },
    getBoundContext: () => ({ ...boundCtx }),
    setFontSize,
    applyTheme: applyThemeInside,
    refresh,
    syncInlineHeight,
    destroy,
  };
}

// Display aliases only. Keep action payloads and save keys unchanged.
function installNameplates(names) {
  const reverse = new Map(Object.entries(names).map(([o,x])=>[x,o]));
  // Only matched roster names receive markup. Unknown NPCs stay escaped text.
  const parts = (name,mode) => {
    const orig = reverse.get(name) || name;
    const x = Object.hasOwn(names,orig) && names[orig];
    if (!x || x===orig) return [name];
    if (mode==='双名') return [x,orig];
    return [mode==='仙侠名' ? x : orig];
  };
  window.hcxMain = (name, mode) => parts(name, mode)[0];
  window.hcxPlate = (name, mode, esc, kind='') => {
    const [main,alias] = parts(name,mode);
    const label=esc(main);
    if(kind==='card') return '<strong>'+label+'</strong>'+(alias?'<span class="hcx-alias">'+esc(alias)+'</span>':'');
    if(!alias) return label;
    return '<span class="hcx-pair"><span class="hcx-primary">'+label+'</span><span class="hcx-alias">'+esc(alias)+'</span></span>';
  };
}

function installStoryNames(host,story) {
  window.hcxLookupName = text=>story.format(text,'原名');
  const paint=()=>{
    story.paint(document.body,host.storyMode());
    for (const seal of document.querySelectorAll('.jm-row .jade-ava.is-seal')) {
      const name=seal.closest('.jm-row').querySelector('.jm-meta b')?.textContent;
      if (name && seal.textContent!==Array.from(name)[0]) seal.textContent=Array.from(name)[0];
    }
  };
  window.__hcxPaintStory=paint;
  document.addEventListener('DOMContentLoaded',()=>{
    paint();
    const observer=new MutationObserver(paint);
    observer.observe(document.body,{childList:true,subtree:true});
    window.addEventListener('pagehide',()=>observer.disconnect(),{once:true});
  },{once:true});
}
