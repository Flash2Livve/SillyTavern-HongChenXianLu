/**
 * 《问仙玉牒》v2.0.10 · iOS 安全启动楼层原位按需挂载与长聊天滑窗回收器
 *
 * v2.0.10 稳定性核心升级：
 * 1. 手机端安全启动：进入聊天默认 0 自动开局 iframe（仅静态「展开开局」入口），iOS/触屏手机正文面板默认点击展开。
 * 2. MutationObserver 自修改重入屏蔽 + 节点过滤 + 120ms 防抖合并，彻底杜绝扫描自激循环。
 * 3. 首楼未初始化幂等状态机：绝不无限重试、绝不重复销毁重建开局面板。
 * 4. 四大模块独立开关与故障隔离：关闭或加载失败时立即恢复 .hcx-fallback-box 原始纯文本，不影响聊天操作。
 */

import { storyNames, plateNames } from './realm_sync.js';
import { mountPanelHost } from './panel_host.js';

const INLINE_KINDS = new Set(['opening', 'status', 'map', 'msg', 'mirror', 'forum', 'quest', 'dual', 'break', 'trib']);
const SCENE_HIDEABLE = new Set(['map', 'msg', 'mirror', 'forum', 'quest', 'dual', 'break', 'trib']);

const KIND_LABELS = {
  opening: '开局问仙卷',
  status: '问仙玉牒 · 天机终端',
  map: '九州 2.5D 舆图',
  msg: '天机传音玉简',
  mirror: '窥天镜 · 心魔破妄',
  forum: '九州天机密报',
  quest: '九州悬赏碑',
  dual: '道心双面镜',
  break: '天道破境录',
  trib: '合欢渡劫灵台窗',
};

function resolveMessageFloorIndex(el) {
  const mesEl = el.closest('[mesid], .mes[data-mesid], [data-floor-index]');
  if (!mesEl) return null;
  const raw = mesEl.getAttribute('mesid') ?? mesEl.getAttribute('data-mesid') ?? mesEl.getAttribute('data-floor-index');
  if (raw === null || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function isInsideOwnMount(node) {
  if (!node) return false;
  const el = node.nodeType === 1 ? node : node.parentElement;
  return Boolean(el && el.closest && el.closest('.hcx-inline-mount'));
}

function nodeMayAffectFloorHost(node) {
  if (!node || node.nodeType !== 1) return false;
  if (node.classList?.contains('hcx-inline-mount')) return false;
  if (node.matches?.('.hcx-floor-host,.custom-hcx-floor-host,[data-hcx-kind],.mes_text,.custom-hcx-fallback-box,.hcx-fallback-box')) return true;
  if (node.classList?.contains('mes') || node.hasAttribute?.('mesid')) return true;
  return Boolean(node.querySelector && node.querySelector('[data-hcx-kind],.custom-hcx-floor-host,.hcx-floor-host'));
}

export function createFloorMounter({
  bridge,
  assets,
  diagnostics = null,
  getTheme,
  getLite,
  getTextOnly = () => false,
  getQuickHideScenes,
  getModuleSwitches = () => ({ opening: true, status: true, map: true, scene: true }),
  getSafeBootFlags = () => ({ openingManual: false, sceneManual: false }),
  onOpenDrawer,
  onStateMutated,
  maxAlivePanels = 4,
  recycleDelayMs = 360,
}) {
  let active = false;
  let mo = null;
  let io = null;
  let scanDebounceTimer = null;
  let selfMutatingDepth = 0;
  let accessClock = 0;
  const mountedMap = new WeakMap();
  const activeRecords = new Set();

  function withSelfDomMutation(fn) {
    selfMutatingDepth += 1;
    try {
      return fn();
    } finally {
      selfMutatingDepth = Math.max(0, selfMutatingDepth - 1);
    }
  }

  function getChatContainer() {
    return document.querySelector('#chat, #sim-chat-wrap') || null;
  }

  function getScanRoot() {
    // 严格只扫明确聊天容器，绝不在找不到 #chat 时对整个 document.body 挂 MutationObserver
    return getChatContainer();
  }

  function extractPayload(hostEl) {
    const rawPre = hostEl.querySelector('.hcx-fallback-raw');
    if (rawPre) return rawPre.textContent || '';
    return hostEl.getAttribute('data-hcx-payload') || '';
  }

  function isModuleEnabled(kind) {
    const sw = getModuleSwitches?.() || {};
    if (kind === 'opening') return sw.opening !== false;
    if (kind === 'status') return sw.status !== false;
    if (kind === 'map') return sw.map !== false;
    return sw.scene !== false;
  }

  function getEffectiveMaxAlive() {
    const flags = getSafeBootFlags?.() || {};
    return flags.sceneManual || flags.openingManual ? Math.min(maxAlivePanels, 2) : maxAlivePanels;
  }

  function shouldHideKind(kind, rec) {
    return SCENE_HIDEABLE.has(kind) && Boolean(getQuickHideScenes?.()) && !rec.tempShown;
  }

  function clearRecycleTimer(rec) {
    if (rec.recycleTimer) {
      clearTimeout(rec.recycleTimer);
      rec.recycleTimer = null;
    }
  }

  function getAliveSceneRecords() {
    return Array.from(activeRecords).filter((r) => r.handle && SCENE_HIDEABLE.has(r.kind));
  }

  function destroyRecordHandle(rec) {
    clearRecycleTimer(rec);
    if (rec.handle) {
      try {
        rec.handle.destroy();
      } catch {}
      rec.handle = null;
    }
    withSelfDomMutation(() => {
      rec.hostEl?.removeAttribute('data-hcx-mounted');
    });
  }

  function restoreRawFallback(rec, reasonText = '') {
    destroyRecordHandle(rec);
    withSelfDomMutation(() => {
      if (rec.fallbackEl) rec.fallbackEl.style.display = '';
      if (reasonText) {
        rec.mountBox.innerHTML =
          `<div class="hcx-floor-err">` +
            `<span>${reasonText}</span>` +
            `<button type="button" class="hcx-btn" data-hcx-retry="1">重试加载</button>` +
          `</div>`;
        rec.mountBox.onclick = (e) => {
          if (e.target.closest('[data-hcx-retry]')) {
            rec.failed = false;
            rec.userExpanded = true;
            if (rec.fallbackEl) rec.fallbackEl.style.display = 'none';
            mountInteractive(rec.hostEl, rec);
          }
        };
      } else {
        rec.mountBox.innerHTML = '';
        rec.mountBox.onclick = null;
      }
    });
  }

  function renderDisabledBar(rec) {
    destroyRecordHandle(rec);
    withSelfDomMutation(() => {
      if (rec.fallbackEl) rec.fallbackEl.style.display = '';
      rec.mountBox.innerHTML =
        `<div class="hcx-floor-hidden-bar" data-hcx-disabled="1">` +
          `<span>模块已关闭：${KIND_LABELS[rec.kind] || rec.kind}（已保留原始纯文本，可在玉牒「诊断/开关」中重新启用）</span>` +
        `</div>`;
      rec.mountBox.onclick = null;
    });
  }

  function copyTextSafe(txt) {
    const val = String(txt ?? '');
    if (!val) return Promise.resolve(false);
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(val).then(() => true).catch(() => fallbackCopy(val));
    }
    return Promise.resolve(fallbackCopy(val));
  }

  function fallbackCopy(val) {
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
  }

  function renderPendingOpeningBar(rec, pendingOpen) {
    destroyRecordHandle(rec);
    const daoLabel = pendingOpen.daoName ? `（道号：${pendingOpen.daoName}${pendingOpen.partnerName ? ` · ${pendingOpen.partnerName}` : ''}）` : '';
    const descText = pendingOpen.error
      ? `${pendingOpen.summary}（上次原因：${pendingOpen.error}）`
      : pendingOpen.summary || '第 0 楼已完成开局建档，但聊天中尚未检测到首条开局玩家消息。';
    withSelfDomMutation(() => {
      if (rec.fallbackEl) rec.fallbackEl.style.display = 'none';
      rec.mountBox.innerHTML =
        `<div class="hcx-floor-shortcut hcx-opening-pending-card" data-hcx-opening-static="pending_resend">` +
          `<div class="hcx-floor-shortcut-info">` +
            `<strong>✦ 已完成开局建档 · 待补发开局消息${daoLabel}</strong>` +
            `<span>${descText}</span>` +
          `</div>` +
          `<div class="hcx-floor-shortcut-acts">` +
            `<button type="button" class="hcx-btn hcx-btn-gold" data-hcx-resend-opening="1">✦ 仅补发开局消息</button>` +
            `<button type="button" class="hcx-btn" data-hcx-copy-opening="1">复制开局文字</button>` +
            `<button type="button" class="hcx-btn" data-hcx-expand-opening="1">查看开局书信</button>` +
          `</div>` +
        `</div>`;
      rec.mountBox.onclick = async (e) => {
        const resendBtn = e.target.closest('[data-hcx-resend-opening]');
        if (resendBtn) {
          if (rec.resendingOpening) return;
          rec.resendingOpening = true;
          resendBtn.disabled = true;
          resendBtn.textContent = '正在补发…';
          try {
            const res = await bridge.resendPendingOpening?.();
            if (res?.userMessageAdded) {
              const latestAfter = await bridge.readLatestState({ force: true });
              const daoName = latestAfter?.view?.player?.daoName || pendingOpen.daoName || '道友';
              renderStaticOpeningEntry(rec, {
                completed: true,
                daoName,
                completedNote: res.aiStarted
                  ? '已补发开局消息且 AI 已开始生成首幕'
                  : '开局玩家消息已写入聊天；若 AI 尚未回复请直接点重新生成，切勿重复发送',
              });
              onStateMutated?.({ ok: true, latest: latestAfter });
            } else {
              const nextPend = bridge.getPendingOpening?.() || {
                ...pendingOpen,
                error: res?.error || '未确认玩家消息新增',
              };
              renderPendingOpeningBar(rec, nextPend);
            }
          } catch (err) {
            const nextPend = bridge.getPendingOpening?.() || {
              ...pendingOpen,
              error: err?.message || String(err),
            };
            renderPendingOpeningBar(rec, nextPend);
          } finally {
            rec.resendingOpening = false;
          }
          return;
        }
        if (e.target.closest('[data-hcx-copy-opening]')) {
          const ok = await copyTextSafe(pendingOpen.text);
          if (typeof window !== 'undefined' && window.toastr?.info) {
            window.toastr.info(ok ? '已复制开局文字，可直接粘贴发送' : '请点击「查看开局书信」长按复制');
          }
          return;
        }
        if (e.target.closest('[data-hcx-expand-opening]')) {
          rec.userExpanded = true;
          rec.forceExpandOpening = true;
          mountInteractive(rec.hostEl, rec);
        }
      };
    });
  }

  function renderStaticOpeningEntry(rec, { completed = false, daoName = '', statusHint = '', completedNote = '' } = {}) {
    destroyRecordHandle(rec);
    withSelfDomMutation(() => {
      if (rec.fallbackEl) rec.fallbackEl.style.display = 'none';
      if (completed) {
        const sub = completedNote || `当前道号：${daoName || '道友'}（为避免误重建档，首楼开局卷已自动收起）`;
        rec.mountBox.innerHTML =
          `<div class="hcx-floor-shortcut" data-hcx-opening-static="completed">` +
            `<div class="hcx-floor-shortcut-info">` +
              `<strong>✦ 开局问仙卷已完成启程</strong>` +
              `<span>${sub}</span>` +
            `</div>` +
            `<div class="hcx-floor-shortcut-acts">` +
              `<button type="button" class="hcx-btn" data-hcx-open="terminal">打开问仙玉牒</button>` +
            `</div>` +
          `</div>`;
        rec.mountBox.onclick = (e) => {
          if (e.target.closest('[data-hcx-open]')) onOpenDrawer?.('terminal');
        };
        return;
      }

      const subText = statusHint || '安全启动：未自动创建大面板与图库，点击下方按钮后再载入四步开局页';
      rec.mountBox.innerHTML =
        `<div class="hcx-floor-shortcut hcx-opening-safe-card" data-hcx-opening-static="ready">` +
          `<div class="hcx-floor-shortcut-info">` +
            `<strong>✦ 开局问仙卷 · 红尘启程入口</strong>` +
            `<span>${subText}</span>` +
          `</div>` +
          `<div class="hcx-floor-shortcut-acts">` +
            `<button type="button" class="hcx-btn hcx-btn-gold" data-hcx-expand-opening="1">✦ 展开开局</button>` +
            `<button type="button" class="hcx-btn" data-hcx-open="terminal">打开问仙玉牒</button>` +
          `</div>` +
        `</div>`;
      rec.mountBox.onclick = (e) => {
        if (e.target.closest('[data-hcx-expand-opening]')) {
          rec.userExpanded = true;
          rec.forceExpandOpening = true;
          mountInteractive(rec.hostEl, rec);
        } else if (e.target.closest('[data-hcx-open]')) {
          onOpenDrawer?.('terminal');
        }
      };
    });
  }

  function storyCard(rec) {
    const kind = rec.kind;
    const card = document.createElement('div');
    card.className = 'hcx-story';
    card.dataset.kind = kind;
    const icon = kind === 'map'
      ? '<circle cx="31" cy="11" r="4"/><path d="M3 31 16 10l13 21M22 20l5-5 12 16H3m8-13 5 2 4-3M8 36h24"/>'
      : kind === 'mirror'
      ? '<circle cx="21" cy="21" r="15"/><circle cx="21" cy="21" r="18" stroke-dasharray="1 4"/><path d="M23 10a11 11 0 1 0 9 16A12 12 0 0 1 23 10ZM30 11v8m-4-4h8"/>'
      : '<path d="M21 2 39 21 21 40 3 21ZM21 10l10 11-10 11-10-11Z"/><circle cx="21" cy="21" r="3"/>';
    const status = kind === 'status';
    const title = status ? '问仙玉牒' : KIND_LABELS[kind].replace('2.5D ', '· ');
    const label = ({map:'展卷',mirror:'照见',msg:'阅信',forum:'阅报',quest:'揭榜',status:'查阅'})[kind] || '展开';
    card.innerHTML = `<button type="button" class="hcx-story-head" ${status?'data-hcx-open="terminal"':'data-hcx-expand-scene="1"'}><svg viewBox="0 0 42 42" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon}</svg><span>${title}</span><i></i><b>${label} 〉</b></button>`;
    if (status) {
      card.insertAdjacentHTML('beforeend','<button type="button" data-hcx-open="map">九州舆图 〉</button>');
      return card;
    }
    card.dataset.hcxSceneStatic = '1';
    const body = document.createElement('div');
    body.className = 'hcx-story-copy';
    const text = rec.payload.trim();
    const pairs = kind === 'mirror' ? text.split(/[｜|]/).map(s=>s.trim()) : [];
    if (pairs.length === 4 && pairs[0].length <= 8 && pairs[2].length <= 8) {
      for (const i of [0,2]) {
        const row = document.createElement('div');
        const name = document.createElement('span');
        name.textContent = pairs[i];
        row.append(name,document.createTextNode(pairs[i+1]));
        body.append(row);
      }
    } else body.textContent = text;
    if (text) card.append(body);
    if (text.length > 180 || text.split('\n').length > 4) {
      body.classList.add('is-short');
      const more = document.createElement('button');
      more.type = 'button';
      more.textContent = '查看全文';
      more.onclick = () => {more.textContent = body.classList.toggle('is-short') ? '查看全文' : '收起全文';};
      card.append(more);
    }
    return card;
  }

  function renderStaticSceneEntry(rec) {
    destroyRecordHandle(rec);
    withSelfDomMutation(() => {
      if (rec.fallbackEl) rec.fallbackEl.style.display = 'none';
      rec.mountBox.replaceChildren(storyCard(rec));
      rec.mountBox.onclick = (e) => {
        if (rec.mounting || !e.target.closest('.hcx-story') || (e.target.closest('button') && !e.target.closest('[data-hcx-expand-scene]')) || (!e.target.closest('button') && window.getSelection()?.toString())) return;
        rec.userExpanded = true;
        rec.inView = true;
        mountInteractive(rec.hostEl, rec);
      };
    });
  }

  function hibernateRecord(rec) {
    clearRecycleTimer(rec);
    if (!rec.handle) return;
    try {
      const h = rec.handle.iframe?.getBoundingClientRect?.().height || rec.lastHeight || 160;
      if (h > 40) rec.lastHeight = Math.round(h);
    } catch {}
    destroyRecordHandle(rec);

    if (!isModuleEnabled(rec.kind)) {
      renderDisabledBar(rec);
      return;
    }

    if (shouldHideKind(rec.kind, rec)) {
      renderHiddenBar(rec);
      return;
    }

    const flags = getSafeBootFlags?.() || {};
    if (flags.sceneManual && SCENE_HIDEABLE.has(rec.kind)) {
      rec.userExpanded = false;
      renderStaticSceneEntry(rec);
      return;
    }

    const minH = Math.max(72, Math.min(rec.lastHeight || 120, 420));
    withSelfDomMutation(() => {
      rec.mountBox.innerHTML =
        `<div class="hcx-floor-hibernated" style="min-height:${minH}px" data-hcx-hibernated="1">` +
          `<div><strong>✦ ${KIND_LABELS[rec.kind] || rec.kind}</strong><span>离屏已自动休眠释放内存，滑回视口自动恢复</span></div>` +
          `<button type="button" class="hcx-btn" data-hcx-wake="1">立即展开</button>` +
        `</div>`;
      rec.mountBox.onclick = (e) => {
        if (e.target.closest('[data-hcx-wake]')) {
          rec.inView = true;
          rec.userExpanded = true;
          mountInteractive(rec.hostEl, rec);
        }
      };
    });
  }

  /**
   * 强制执行活跃上限（LRU 淘汰离屏最久未访问的面板）
   */
  function enforceAliveCap(exceptRec = null) {
    const cap = getEffectiveMaxAlive();
    const alive = getAliveSceneRecords().filter((r) => r !== exceptRec);
    if (alive.length < cap) return;

    alive.sort((a, b) => {
      if (a.inView !== b.inView) return a.inView ? 1 : -1;
      return (a.lastAccess || 0) - (b.lastAccess || 0);
    });

    const needDrop = alive.length - (cap - 1);
    let dropped = 0;
    for (const r of alive) {
      if (dropped >= needDrop) break;
      if (!r.inView || alive.length > cap + 1) {
        hibernateRecord(r);
        dropped += 1;
      }
    }
  }

  function scheduleHibernate(rec) {
    clearRecycleTimer(rec);
    if (!rec.handle || !SCENE_HIDEABLE.has(rec.kind)) return;
    rec.recycleTimer = setTimeout(() => {
      rec.recycleTimer = null;
      if (!active || rec.inView || !rec.handle) return;
      hibernateRecord(rec);
    }, recycleDelayMs);
  }

  function renderHiddenBar(rec) {
    destroyRecordHandle(rec);
    withSelfDomMutation(() => {
      if (rec.fallbackEl) rec.fallbackEl.style.display = 'none';
      rec.mountBox.innerHTML =
        `<div class="hcx-floor-hidden-bar">` +
          `<span>已快关正文面板：${KIND_LABELS[rec.kind] || rec.kind}</span>` +
          `<button type="button" class="hcx-btn" data-hcx-temp-show="1">临时查看</button>` +
        `</div>`;
      rec.mountBox.onclick = (e) => {
        if (e.target.closest('[data-hcx-temp-show]')) {
          rec.tempShown = true;
          rec.userExpanded = true;
          mountInteractive(rec.hostEl, rec);
        }
      };
    });
  }

  function renderStatusShortcut(rec) {
    destroyRecordHandle(rec);
    withSelfDomMutation(() => {
      if (rec.fallbackEl) rec.fallbackEl.style.display = 'none';
      const box = rec.mountBox;
      box.replaceChildren(storyCard(rec));
      box.onclick = (e) => {
        const b = e.target.closest('[data-hcx-open]');
        if (!b) return;
        onOpenDrawer?.(b.getAttribute('data-hcx-open'));
      };
    });
  }

  function isOpeningCompletedRead(latest) {
    if (!latest || latest.status !== 'ready' || !latest.view) return false;
    const explicit = latest.rawStatData?.主角?.开局已完成;
    if (explicit === true) return true;
    if (explicit === false) return false;
    return Boolean(latest.view.player?.daoName && latest.view.player.daoName !== '{{user}}');
  }

  async function mountInteractive(hostEl, rec) {
    if (!active || rec.mounting || rec.handle) return;
    clearRecycleTimer(rec);
    rec.lastAccess = ++accessClock;

    if (!isModuleEnabled(rec.kind)) {
      renderDisabledBar(rec);
      return;
    }

    if (rec.kind === 'status') {
      renderStatusShortcut(rec);
      return;
    }

    const safeFlags = getSafeBootFlags?.() || {};

    if (rec.kind === 'opening') {
      // 首楼未初始化 / 已建档未发消息 / 安全启动：幂等判断，绝不重复创建开局 iframe
      if (!rec.forceExpandOpening) {
        // Lock the record before the first await, including the manual/mobile path.
        rec.mounting = true;
        let latest;
        try {
          latest = await bridge.readLatestState();
        } catch (err) {
          if (active && mountedMap.get(hostEl) === rec) {
            restoreRawFallback(rec, '读取开局状态失败，请刷新楼层重试。');
          }
          return;
        } finally {
          rec.mounting = false;
        }
        if (!active || !hostEl.isConnected || mountedMap.get(hostEl) !== rec || !isModuleEnabled('opening')) return;
        const pendingOpen = bridge.getPendingOpening?.(latest?.rawStatData || null) || null;
        if (pendingOpen && pendingOpen.text) {
          rec.openingState = 'pending_resend';
          renderPendingOpeningBar(rec, pendingOpen);
          return;
        }
        if (isOpeningCompletedRead(latest)) {
          rec.openingState = 'completed_collapsed';
          renderStaticOpeningEntry(rec, { completed: true, daoName: latest.view.player.daoName });
          return;
        }
        if (latest?.status === 'uninitialized') {
          diagnostics?.bump?.('uninitializedHits');
        }
        if (safeFlags.openingManual && !rec.userExpanded) {
          rec.openingState = 'static_prompt';
          const hint =
            latest?.status === 'missing_helper'
              ? '未检测到酒馆助手接口，请先检查扩展启用状态，或点击下方尝试展开开局'
              : latest?.status === 'uninitialized'
                ? '首楼尚未完成开局设定（安全启动未自动挂载 iframe），点击「展开开局」后加载四步开局页'
                : '手机安全启动：点击「展开开局」后再载入四步开局页，避免进聊内存暴涨';
          renderStaticOpeningEntry(rec, { completed: false, statusHint: hint });
          return;
        }
      }
    }

    if (shouldHideKind(rec.kind, rec)) {
      renderHiddenBar(rec);
      return;
    }

    if (SCENE_HIDEABLE.has(rec.kind) && safeFlags.sceneManual && !rec.userExpanded) {
      renderStaticSceneEntry(rec);
      return;
    }

    if (SCENE_HIDEABLE.has(rec.kind)) {
      enforceAliveCap(rec);
    }

    rec.mounting = true;
    if (rec.kind === 'opening') rec.openingState = 'mounting';
    try {
      withSelfDomMutation(() => {
        if (rec.fallbackEl) rec.fallbackEl.style.display = 'none';
      });

      const handle = await mountPanelHost({
        container: rec.mountBox,
        panelKey: rec.kind,
        bridge,
        assets,
        diagnostics,
        floorIndex: rec.floorIndex,
        payloadText: rec.payload,
        mode: 'inline',
        theme: getTheme(),
        lite: getLite(),
        textOnly: Boolean(getTextOnly?.()),
        onStateMutated: (res) => {
          onStateMutated?.(res);
        },
        onFatalError: (err) => {
          rec.failed = true;
          if (rec.kind === 'opening') rec.openingState = 'failed';
          restoreRawFallback(rec, `面板「${KIND_LABELS[rec.kind] || rec.kind}」加载异常（已保留原始纯文本，不影响继续聊天）：${String(err?.message || err)}`);
        },
        isStale: () => !active || !hostEl.isConnected || !rec.mounting || mountedMap.get(hostEl) !== rec,
      });
      if (!handle) return;
      if (!active || !hostEl.isConnected || mountedMap.get(hostEl) !== rec) {
        handle.destroy();
        return;
      }
      rec.handle = handle;
      rec.failed = false;
      rec.lastAccess = ++accessClock;
      if (rec.kind === 'opening') rec.openingState = 'mounted';
      withSelfDomMutation(() => {
        hostEl.setAttribute('data-hcx-mounted', '1');
        // 手机安全启动下给展开的开局或正文面板挂一个极轻的「收起释放」顶部控制条
        if ((rec.kind === 'opening' && safeFlags.openingManual) || (SCENE_HIDEABLE.has(rec.kind) && safeFlags.sceneManual)) {
          const bar = document.createElement('div');
          bar.className = 'hcx-inline-collapse-bar';
          bar.innerHTML =
            `<span>✦ ${KIND_LABELS[rec.kind] || rec.kind}</span>` +
            `<button type="button" class="hcx-btn" data-hcx-collapse-inline="1">收起释放内存</button>`;
          bar.addEventListener('click', (e) => {
            if (!e.target.closest('[data-hcx-collapse-inline]')) return;
            rec.userExpanded = false;
            rec.forceExpandOpening = false;
            if (rec.kind === 'opening') {
              const po = bridge.getPendingOpening?.() || null;
              if (po && po.text) {
                rec.openingState = 'pending_resend';
                renderPendingOpeningBar(rec, po);
              } else {
                rec.openingState = 'static_prompt';
                renderStaticOpeningEntry(rec, { completed: false });
              }
            } else {
              renderStaticSceneEntry(rec);
            }
          });
          rec.mountBox.insertBefore(bar, rec.mountBox.firstChild);
        }
      });

      if (SCENE_HIDEABLE.has(rec.kind) && !rec.inView && io) {
        scheduleHibernate(rec);
      }
    } catch (err) {
      rec.failed = true;
      if (rec.kind === 'opening') rec.openingState = 'failed';
      diagnostics?.recordFailure?.(rec.kind, 'inline', String(err?.message || err));
      restoreRawFallback(rec, `面板加载失败（原纯文本已保留）：${String(err?.message || err)}`);
    } finally {
      rec.mounting = false;
    }
  }

  function prepareHostElement(hostEl) {
    if (!active || !hostEl || !hostEl.isConnected) return;
    const kind = (hostEl.getAttribute('data-hcx-kind') || '').trim();
    if (!INLINE_KINDS.has(kind)) return;

    const payload = extractPayload(hostEl);
    const floorIndex = resolveMessageFloorIndex(hostEl);
    const sig = `${kind}|${floorIndex ?? ''}|${payload}`;

    const existing = mountedMap.get(hostEl);
    if (existing) {
      if (existing.sig === sig && existing.mountBox.parentElement === hostEl && existing.fallbackEl === hostEl.querySelector(".hcx-fallback-box") && (existing.mounting || existing.mountBox.hasChildNodes())) {
        // 幂等保护：已存在同签名节点，绝不重复销毁重建
        return;
      }
      destroyRecordHandle(existing);
      io?.unobserve(hostEl);
      activeRecords.delete(existing);
    }

    const fallbackEl = hostEl.querySelector('.hcx-fallback-box');

    let mountBox = hostEl.querySelector(':scope > .hcx-inline-mount');
    withSelfDomMutation(() => {
      if (!mountBox) {
        mountBox = document.createElement('div');
        mountBox.className = 'hcx-inline-mount';
        hostEl.appendChild(mountBox);
      }
    });

    const rec = {
      hostEl,
      kind,
      floorIndex,
      payload,
      sig,
      fallbackEl,
      mountBox,
      handle: null,
      mounting: false,
      failed: false,
      openingState: 'idle',
      userExpanded: false,
      forceExpandOpening: false,
      tempShown: false,
      inView: false,
      lastAccess: 0,
      lastHeight: 150,
      recycleTimer: null,
    };
    mountedMap.set(hostEl, rec);
    activeRecords.add(rec);

    if (!isModuleEnabled(kind)) {
      renderDisabledBar(rec);
      return;
    }

    if (kind === 'status') {
      renderStatusShortcut(rec);
      return;
    }

    const safeFlags = getSafeBootFlags?.() || {};

    if (kind === 'opening') {
      rec.inView = true;
      mountInteractive(hostEl, rec);
      return;
    }

    if (shouldHideKind(kind,rec)) { renderHiddenBar(rec); return; }
    if (safeFlags.sceneManual) {
      renderStaticSceneEntry(rec);
      if (io) io.observe(hostEl);
      return;
    }

    if (!io) {
      rec.inView = true;
      mountInteractive(hostEl, rec);
    } else {
      io.observe(hostEl);
    }
  }

  function findFloor0Container() {
    const selectors = [
      '.mes[mesid="0"] .mes_text',
      '.mes[mesid="0"]',
      '[data-mesid="0"] .mes_text',
      '[data-mesid="0"]',
      '[data-floor-index="0"] .mes_text',
      '[data-floor-index="0"]',
      '[data-message-id="0"] .mes_text',
      '[data-message-id="0"]',
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el) return el;
    }
    return null;
  }

  /**
   * 电脑端与手机端统一的首楼开局检测（含 TT 占位标签丢失时的首楼文字标记兜底）：
   * 1. 优先匹配 .hcx-floor-host[data-hcx-kind="opening"]；
   * 2. 若 TauriTavern / 宿主清洗剥离了 .hcx-floor-host 占位标签，自动按首楼文字标记
   *    （「【红尘问仙开局】」/「红尘问仙录 · 开局问仙卷」/ 卡内开局按钮 / 待补发开局记录）兜底挂载独立开局宿主。
   */
  function ensureOpeningHostInFloor0() {
    const root = getScanRoot() || document;
    // Full scans and opening-only scans must elect the same host. Never move a live
    // iframe: reparenting it resets the current step, form fields and selected rolls.
    const selector = '[data-hcx-kind="opening"]:is(.hcx-floor-host,.custom-hcx-floor-host,[data-hcx-protocol="2"])';
    const hosts = Array.from(root.querySelectorAll(selector)).filter(el =>
      !el.closest('.hcx-inline-mount,[is_user="true"],[is_system="true"],pre,code') &&
      !el.parentElement?.closest(selector) && (resolveMessageFloorIndex(el) ?? 0) === 0);
    if (hosts.length) {
      const current = hosts.find(el => mountedMap.get(el)?.handle) ||
        hosts.find(el => mountedMap.get(el)?.mounting) ||
        hosts.find(el => !el.classList.contains('hcx-floor-host-synth')) || hosts[0];
      for (const el of hosts) {
        if (el === current) {
          if (el.hasAttribute('data-hcx-duplicate-opening')) {
            el.removeAttribute('data-hcx-duplicate-opening');
            el.hidden = false;
          }
          continue;
        }
        const rec = mountedMap.get(el);
        if (rec) {
          mountedMap.delete(el);
          activeRecords.delete(rec);
          destroyRecordHandle(rec);
          rec.mountBox.remove();
          if (rec.fallbackEl) rec.fallbackEl.style.display = '';
        }
        if (!el.hidden) {
          el.setAttribute('data-hcx-duplicate-opening', '1');
          el.hidden = true;
        }
      }
      current.classList.add('hcx-floor-host');
      current.querySelector(':scope > .custom-hcx-fallback-box')?.classList.add('hcx-fallback-box');
      prepareHostElement(current);
      return 1;
    }

    const floor0El = findFloor0Container();
    const ctx = bridge.getStContext?.();
    const chatArr = Array.isArray(ctx?.chat) ? ctx.chat : [];
    const m0 = chatArr[0] || null;
    const hasUserProgress = chatArr.some((m) => m && !m.is_system && m.is_user);
    const hasPendingOpening = Boolean(bridge.getPendingOpening?.());
    // 已经正式开局并推进到后续楼层（已有玩家消息且无待补发开局）时，不向历史第 0 楼重复合成兜底开局宿主
    if (hasUserProgress && !hasPendingOpening) return 0;
    const rawMes = typeof m0?.mes === 'string' ? m0.mes : '';
    const domTxt = floor0El ? String(floor0El.textContent || '') : '';
    const hasCardBtn = Boolean(floor0El && floor0El.querySelector('[data-hcx-card-open-btn], .hcx-card-opening-frame'));
    const hasOpeningMark =
      rawMes.includes('【红尘问仙开局】') ||
      rawMes.includes('data-hcx-kind="opening"') ||
      rawMes.includes('开局问仙卷') ||
      domTxt.includes('【红尘问仙开局】') ||
      domTxt.includes('红尘问仙录 · 开局问仙卷') ||
      hasCardBtn ||
      hasPendingOpening;
    if (!hasOpeningMark || !floor0El) return 0;

    let synth = floor0El.querySelector(':scope > .hcx-floor-host[data-hcx-kind="opening"]');
    if (!synth) {
      withSelfDomMutation(() => {
        synth = document.createElement('div');
        synth.className = 'hcx-floor-host hcx-floor-host-synth';
        synth.setAttribute('data-hcx-kind', 'opening');
        synth.setAttribute('data-hcx-protocol', '2');
        // 若宿主保留了卡内轻量外框但剥离了外层 .hcx-floor-host 属性，将其收编为 fallbackBox 避免出现重复按钮
        const orphanFrame = floor0El.querySelector('.hcx-card-opening-frame, .hcx-fallback-box');
        if (orphanFrame && !orphanFrame.closest('.hcx-floor-host')) {
          orphanFrame.classList.add('hcx-fallback-box');
          synth.appendChild(orphanFrame);
        }
        floor0El.appendChild(synth);
      });
    }
    prepareHostElement(synth);
    return 1;
  }

  // Some renderers rename classes or drop data attributes. Match only the
  // protocol wrappers or an exact fallback title and its expected sibling.
  function findStoryHosts(root) {
    const hosts = new Set();
    const select = '[data-hcx-kind],.hcx-floor-host,.custom-hcx-floor-host';
    const titles = new Map([...SCENE_HIDEABLE].map(k=>['【'+KIND_LABELS[k]+'】',k]));
    titles.set('《问仙玉牒 · 天机终端》','status');
    for (const el of root.querySelectorAll(select)) {
      if (el.closest('.hcx-inline-mount, [is_user="true"], [is_system="true"]')) continue;
      const kind = el.dataset.hcxKind;
      if (!INLINE_KINDS.has(kind)) continue;
      if (!el.matches('.hcx-floor-host,.custom-hcx-floor-host,[data-hcx-protocol="2"]')) continue;
      el.classList.add('hcx-floor-host');
      hosts.add(el);
    }
    for (const title of root.querySelectorAll('.mes_text strong,.custom-hcx-fallback-box strong,.hcx-fallback-box strong')) {
      const kind = titles.get(title.textContent.trim());
      if (!kind || title.closest('.hcx-inline-mount, [is_user="true"], [is_system="true"],pre,code')) continue;
      const box=title.parentElement;
      if (!box || !box.matches('div') || box.children.length!==2 || box.firstElementChild!==title) continue;
      const raw=title.nextElementSibling;
      if (kind==='status' ? !raw.matches('p') || !raw.textContent.includes('问仙玉牒') : !raw.matches('pre')) continue;
      let host=box.parentElement;
      if (!host || host.dataset.hcxKind && host.dataset.hcxKind!==kind) continue;
      if (!hosts.has(host)) {
        if (!box.closest('.mes,[mesid],[data-mesid],[data-floor-index]')) continue;
        if (!host.matches('div') || host.children.length!==1 || host.matches('.mes_text,.mes,[mesid]')) {
          host=document.createElement('div');
          box.before(host);
          host.append(box);
        }
        host.dataset.hcxKind=kind;
        host.classList.add('hcx-floor-host');
        hosts.add(host);
      }
      box.classList.add('hcx-fallback-box');
      if (kind!=='status') raw.classList.add('hcx-fallback-raw');
    }
    for(const host of hosts) {
      const box = host.querySelector(':scope > .custom-hcx-fallback-box');
      if(box) box.classList.add('hcx-fallback-box');
      const raw = host.querySelector('.custom-hcx-fallback-raw');
      if(raw) raw.classList.add('hcx-fallback-raw');
    }
    return hosts;
  }

  const story = storyNames(plateNames);
  let lastMode;
  function syncNames(mode=bridge.storyMode?.()) {
    const root=getScanRoot();
    if (!root) return;
    const chat=bridge.getStContext?.()?.chat;
    for (const el of root.querySelectorAll('.mes_text')) {
      const i=resolveMessageFloorIndex(el);
      if (!(i>0) || chat?.[i]?.is_user || chat?.[i]?.is_system || el.closest('[is_user="true"],[is_system="true"]')) continue;
      story.paint(el,mode);
    }
    if (lastMode!==mode) {
      lastMode=mode;
      for (const rec of activeRecords) rec.handle?.syncStoryNames?.();
    }
  }

  function scanNow() {
    if (!active) return;
    if (scanDebounceTimer) {
      clearTimeout(scanDebounceTimer);
      scanDebounceTimer = null;
    }
    diagnostics?.bump?.('floorScans');
    for (const rec of Array.from(activeRecords)) {
      if (!rec.hostEl.isConnected) {
        destroyRecordHandle(rec);
        io?.unobserve(rec.hostEl);
        activeRecords.delete(rec);
      }
    }
    const root = getScanRoot() || document;
    const nodes = findStoryHosts(root);
    for (const el of nodes) {
      if (el.getAttribute('data-hcx-kind') !== 'opening') prepareHostElement(el);
    }
    ensureOpeningHostInFloor0();
    syncNames();
  }

  function scheduleScan(delayMs = 120) {
    if (!active) return;
    if (scanDebounceTimer) {
      diagnostics?.bump?.('floorScanDebounced');
      return;
    }
    scanDebounceTimer = setTimeout(() => {
      scanDebounceTimer = null;
      if (active) scanNow();
    }, delayMs);
  }

  /**
   * 仅针对第 0 楼开局入口执行一次性轻量扫描（不挂 MutationObserver、不触碰正文楼层）：
   * 与 scanNow() 共用同一套首楼文字标记兜底检测，确保电脑端与手机端行为完全一致。
   */
  function scanOpeningOnly() {
    if (!active) return 0;
    return ensureOpeningHostInFloor0();
  }

  function start({ observeMutations = true, openingOnly = false } = {}) {
    if (active) return;
    active = true;
    if (openingOnly) {
      scanNow();
      return;
    }
    const chatRoot = getChatContainer();

    if (typeof IntersectionObserver === 'function') {
      io = new IntersectionObserver(
        (entries) => {
          const safeFlags = getSafeBootFlags?.() || {};
          for (const entry of entries) {
            const rec = mountedMap.get(entry.target);
            if (!rec) continue;
            rec.inView = entry.isIntersecting;
            if (entry.isIntersecting) {
              clearRecycleTimer(rec);
              rec.lastAccess = ++accessClock;
              if (!isModuleEnabled(rec.kind)) continue;
              if (safeFlags.sceneManual && SCENE_HIDEABLE.has(rec.kind) && !rec.userExpanded) {
                continue;
              }
              if (!rec.handle && !rec.mounting && !rec.failed) {
                mountInteractive(entry.target, rec);
              }
            } else if (rec.handle && SCENE_HIDEABLE.has(rec.kind)) {
              scheduleHibernate(rec);
            }
          }
        },
        { rootMargin: '220px 0px' }
      );
    }

    // 硬红线：仅在明确存在 #chat / #sim-chat-wrap 聊天容器且允许监听时才挂 MutationObserver，绝不回退挂到 document.body！
    if (observeMutations && chatRoot) {
      mo = new MutationObserver((mutations) => {
        if (!active) return;
        if (selfMutatingDepth > 0) {
          diagnostics?.bump?.('floorScanSkippedSelf');
          return;
        }
        let relevant = false;
        for (const m of mutations) {
          if (isInsideOwnMount(m.target)) continue;
          for (const n of m.addedNodes) {
            if (nodeMayAffectFloorHost(n)) {
              relevant = true;
              break;
            }
          }
          if (relevant) break;
          for (const n of m.removedNodes) {
            if (nodeMayAffectFloorHost(n)) {
              relevant = true;
              break;
            }
          }
          if (relevant) break;
        }
        if (!relevant) {
          diagnostics?.bump?.('floorScanSkippedSelf');
          return;
        }
        scheduleScan(120);
      });
      mo.observe(chatRoot, { childList: true, subtree: true });
    } else if (observeMutations && !chatRoot) {
      diagnostics?.pushEvent?.('skip_mo_no_chat_container', '未找到 #chat 容器，已拒绝回退监听 document.body 以防循环重绘', 'warn');
    }

    scanNow();
  }

  function applyTheme(theme, lite, textOnly = getTextOnly?.()) {
    for (const rec of activeRecords) {
      rec.handle?.applyTheme(theme, lite, textOnly);
    }
  }

  function syncQuickHide() {
    for (const rec of activeRecords) {
      if (!SCENE_HIDEABLE.has(rec.kind)) continue;
      if (!isModuleEnabled(rec.kind)) {
        renderDisabledBar(rec);
        continue;
      }
      if (shouldHideKind(rec.kind, rec)) {
        renderHiddenBar(rec);
      } else {
        const safeFlags = getSafeBootFlags?.() || {};
        if (safeFlags.sceneManual && !rec.userExpanded) {
          renderStaticSceneEntry(rec);
        } else if (rec.inView && !rec.handle && !rec.mounting) {
          mountInteractive(rec.hostEl, rec);
        }
      }
    }
  }

  function syncModuleSwitches() {
    const safeFlags = getSafeBootFlags?.() || {};
    for (const rec of activeRecords) {
      if (!isModuleEnabled(rec.kind)) {
        renderDisabledBar(rec);
        continue;
      }
      if (rec.kind === 'status') {
        renderStatusShortcut(rec);
        continue;
      }
      if (rec.kind === 'opening') {
        if (!rec.handle && !rec.mounting) {
          mountInteractive(rec.hostEl, rec);
        }
        continue;
      }
      if (shouldHideKind(rec.kind, rec)) {
        renderHiddenBar(rec);
      } else if (safeFlags.sceneManual && !rec.userExpanded) {
        if (!rec.handle) renderStaticSceneEntry(rec);
      } else if (rec.inView && !rec.handle && !rec.mounting) {
        mountInteractive(rec.hostEl, rec);
      }
    }
  }

  function stop() {
    active = false;
    if (scanDebounceTimer) {
      clearTimeout(scanDebounceTimer);
      scanDebounceTimer = null;
    }
    if (mo) {
      try { mo.disconnect(); } catch {}
      mo = null;
    }
    if (io) {
      try { io.disconnect(); } catch {}
      io = null;
    }
    withSelfDomMutation(() => {
      for (const rec of Array.from(activeRecords)) {
        destroyRecordHandle(rec);
        rec.mountBox?.remove();
        if (rec.fallbackEl) rec.fallbackEl.style.display = '';
        rec.hostEl?.removeAttribute('data-hcx-mounted');
        mountedMap.delete(rec.hostEl);
      }
    });
    syncNames(null);
    activeRecords.clear();
    for (const el of getScanRoot()?.querySelectorAll('[data-hcx-duplicate-opening]') || []) {
      el.removeAttribute('data-hcx-duplicate-opening');
      el.hidden = false;
    }
  }

  function getMountedCount() {
    let n = 0;
    for (const r of activeRecords) {
      if (r.handle) n += 1;
    }
    return n;
  }

  return {
    start,
    stop,
    scanNow,
    scanOpeningOnly,
    scheduleScan,
    syncMode() { if (active && lastMode!==bridge.storyMode?.()) syncNames(); },
    applyTheme,
    syncQuickHide,
    syncModuleSwitches,
    getMountedCount,
    getStats: () => ({
      totalTracked: activeRecords.size,
      aliveIframes: getMountedCount(),
      maxAlivePanels: getEffectiveMaxAlive(),
    }),
  };
}
