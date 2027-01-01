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
    `if(!H)return;` +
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
      `if(H.isTextOnly&&H.isTextOnly())document.documentElement.setAttribute('data-hcx-text-only','1');` +
      `localStorage.setItem('wx4.light',${theme === 'paper' ? "'1'" : "'0'"});` +
      `localStorage.setItem('wx4.perfLite',${lite ? "'1'" : "'0'"});` +
    `}catch(e){}` +
    `window.addEventListener('error',function(ev){try{H.reportError&&H.reportError((ev&&ev.message)||'script error');}catch(e){}});` +
    `window.addEventListener('unhandledrejection',function(ev){try{var r=ev&&ev.reason;H.reportError&&H.reportError((r&&r.message)||String(r||'promise rejection'));}catch(e){}});` +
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
        `var url=H.resolvePortraitUrl?H.resolvePortraitUrl(pid,sect,sz):'';` +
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
  if (mode === 'inline') {
    iframe.style.height = panelKey === 'opening' ? '680px' : '220px';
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
  let lastAppliedHeight = panelKey === 'opening' ? 680 : 220;
  let heightBurstStart = 0;
  let heightBurstCount = 0;
  let heightLoopGuarded = false;

  const syncInlineHeightNow = () => {
    if (destroyed || mode !== 'inline' || heightLoopGuarded) return;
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
      doc.documentElement.classList.toggle('light', nextTheme === 'paper');
      doc.documentElement.classList.toggle('lite', Boolean(nextLite));
      if (textOnly) doc.documentElement.setAttribute('data-hcx-text-only', '1');
      else doc.documentElement.removeAttribute('data-hcx-text-only');
      try {
        win?.localStorage?.setItem('wx4.light', nextTheme === 'paper' ? '1' : '0');
        win?.localStorage?.setItem('wx4.perfLite', nextLite ? '1' : '0');
      } catch {}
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

  const onIframeLoad = () => {
    if (loadTimeout) {
      clearTimeout(loadTimeout);
      loadTimeout = null;
    }
    if (destroyed) return;
    applyThemeInside(theme, lite, textOnly);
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
    getBoundContext: () => ({ ...boundCtx }),
    applyTheme: applyThemeInside,
    refresh,
    syncInlineHeight,
    destroy,
  };
}
