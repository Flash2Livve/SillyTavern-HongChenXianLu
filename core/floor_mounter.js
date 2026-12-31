/**
 * 《问仙玉牒》v2.0.1 · 楼层原位按需挂载与长聊天滑窗回收器
 *
 * v2.0.1 关键升级：
 * - 持续观察楼层宿主进入/离开视口（绝不挂载后 unobserve），离开视口自动延迟休眠并销毁 iframe，保留最后高度防滚动条跳动。
 * - 维护活跃内联面板上限（默认 maxAlivePanels = 4，LRU 优先淘汰屏幕外最久未访问面板），百楼长聊天内存不再线性累积。
 * - 滚回已休眠楼层进入视口时自动无感重新挂载，亦支持手动点击占位条唤醒。
 * - 严防流式重绘重复挂载；历史楼层按原 payload 与 floorIndex 呈现，绝不改写当前进度。
 */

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

export function createFloorMounter({
  bridge,
  assets,
  getTheme,
  getLite,
  getQuickHideScenes,
  onOpenDrawer,
  onStateMutated,
  maxAlivePanels = 4,
  recycleDelayMs = 360,
}) {
  let active = false;
  let mo = null;
  let io = null;
  let accessClock = 0;
  const mountedMap = new WeakMap();
  const activeRecords = new Set();

  function getScanRoot() {
    return document.querySelector('#chat, #sim-chat-wrap') || document.body;
  }

  function extractPayload(hostEl) {
    const rawPre = hostEl.querySelector('.hcx-fallback-raw');
    if (rawPre) return rawPre.textContent || '';
    return hostEl.getAttribute('data-hcx-payload') || '';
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

  /**
   * 休眠并物理销毁屏幕外内联 iframe，保留占位高度防止长聊天滚动跳动
   */
  function hibernateRecord(rec) {
    clearRecycleTimer(rec);
    if (!rec.handle) return;
    try {
      const h = rec.handle.iframe?.getBoundingClientRect?.().height || rec.lastHeight || 160;
      if (h > 40) rec.lastHeight = Math.round(h);
    } catch {}
    rec.handle.destroy();
    rec.handle = null;
    rec.hostEl.removeAttribute('data-hcx-mounted');

    if (shouldHideKind(rec.kind, rec)) {
      renderHiddenBar(rec);
      return;
    }

    const minH = Math.max(72, Math.min(rec.lastHeight || 120, 420));
    rec.mountBox.innerHTML =
      `<div class="hcx-floor-hibernated" style="min-height:${minH}px" data-hcx-hibernated="1">` +
        `<div><strong>✦ ${KIND_LABELS[rec.kind] || rec.kind}</strong><span>离屏已自动休眠释放内存，滑回视口自动恢复</span></div>` +
        `<button type="button" class="hcx-btn" data-hcx-wake="1">立即展开</button>` +
      `</div>`;
    rec.mountBox.onclick = (e) => {
      if (e.target.closest('[data-hcx-wake]')) {
        rec.inView = true;
        mountInteractive(rec.hostEl, rec);
      }
    };
  }

  /**
   * 强制执行活跃上限（LRU 淘汰离屏最久未访问的面板）
   */
  function enforceAliveCap(exceptRec = null) {
    const alive = getAliveSceneRecords().filter((r) => r !== exceptRec);
    if (alive.length < maxAlivePanels) return;

    // 优先淘汰当前不在视口内的面板，按 lastAccess 从旧到新排
    alive.sort((a, b) => {
      if (a.inView !== b.inView) return a.inView ? 1 : -1;
      return (a.lastAccess || 0) - (b.lastAccess || 0);
    });

    const needDrop = alive.length - (maxAlivePanels - 1);
    let dropped = 0;
    for (const r of alive) {
      if (dropped >= needDrop) break;
      // 尽量不卸载当前正处于视口中的面板，除非极端情况全屏同时堆满
      if (!r.inView || alive.length > maxAlivePanels + 2) {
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
    rec.mountBox.innerHTML =
      `<div class="hcx-floor-hidden-bar">` +
        `<span>已快关正文面板：${KIND_LABELS[rec.kind] || rec.kind}</span>` +
        `<button type="button" class="hcx-btn" data-hcx-temp-show="1">临时查看</button>` +
      `</div>`;
    rec.mountBox.onclick = (e) => {
      if (e.target.closest('[data-hcx-temp-show]')) {
        rec.tempShown = true;
        mountInteractive(rec.hostEl, rec);
      }
    };
  }

  function renderStatusShortcut(rec) {
    const box = rec.mountBox;
    box.innerHTML =
      `<div class="hcx-floor-shortcut">` +
        `<div class="hcx-floor-shortcut-info">` +
          `<strong>✦ 问仙玉牒已接管本楼状态</strong>` +
          `<span>六大分页与九州 2.5D 舆图已迁入独立扩展，正文零负重</span>` +
        `</div>` +
        `<div class="hcx-floor-shortcut-acts">` +
          `<button type="button" class="hcx-btn" data-hcx-open="terminal">打开问仙玉牒</button>` +
          `<button type="button" class="hcx-btn" data-hcx-open="map">九州 2.5D 舆图</button>` +
        `</div>` +
      `</div>`;
    box.onclick = (e) => {
      const b = e.target.closest('[data-hcx-open]');
      if (!b) return;
      onOpenDrawer?.(b.getAttribute('data-hcx-open'));
    };
  }

  async function mountInteractive(hostEl, rec) {
    if (!active || rec.mounting || rec.handle) return;
    clearRecycleTimer(rec);
    rec.lastAccess = ++accessClock;

    if (rec.kind === 'opening' && !rec.forceExpandOpening) {
      const latest = await bridge.readLatestState();
      if (latest?.status === 'ready' && latest.view && latest.view.player.daoName !== '{{user}}') {
        rec.mountBox.innerHTML =
          `<div class="hcx-floor-shortcut">` +
            `<div class="hcx-floor-shortcut-info">` +
              `<strong>✦ 开局问仙卷已完成启程</strong>` +
              `<span>当前道号：${latest.view.player.daoName}（为避免误重建档，首楼开局卷已自动收起）</span>` +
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
    }

    if (rec.kind === 'status') {
      renderStatusShortcut(rec);
      return;
    }

    if (shouldHideKind(rec.kind, rec)) {
      renderHiddenBar(rec);
      return;
    }

    if (SCENE_HIDEABLE.has(rec.kind)) {
      enforceAliveCap(rec);
    }

    rec.mounting = true;
    try {
      const handle = await mountPanelHost({
        container: rec.mountBox,
        panelKey: rec.kind,
        bridge,
        assets,
        floorIndex: rec.floorIndex,
        payloadText: rec.payload,
        mode: 'inline',
        theme: getTheme(),
        lite: getLite(),
        onStateMutated,
        isStale: () => !active || !hostEl.isConnected || !rec.mounting,
      });
      if (!handle) return;
      if (!active || !hostEl.isConnected) {
        handle.destroy();
        return;
      }
      rec.handle = handle;
      rec.lastAccess = ++accessClock;
      hostEl.setAttribute('data-hcx-mounted', '1');
      // 挂载异步返回后若已经滑离视口，按正常规则进入离屏休眠
      if (SCENE_HIDEABLE.has(rec.kind) && !rec.inView && io) {
        scheduleHibernate(rec);
      }
    } catch (err) {
      if (rec.fallbackEl) rec.fallbackEl.style.display = '';
      rec.mountBox.innerHTML = `<div class="hcx-floor-err">面板加载失败（原纯文本已保留）：${String(err?.message || err)}</div>`;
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
      if (existing.sig === sig) return;
      clearRecycleTimer(existing);
      if (existing.handle) {
        existing.handle.destroy();
        existing.handle = null;
      }
      io?.unobserve(hostEl);
      activeRecords.delete(existing);
    }

    const fallbackEl = hostEl.querySelector('.hcx-fallback-box');
    if (fallbackEl) fallbackEl.style.display = 'none';

    let mountBox = hostEl.querySelector(':scope > .hcx-inline-mount');
    if (!mountBox) {
      mountBox = document.createElement('div');
      mountBox.className = 'hcx-inline-mount';
      hostEl.appendChild(mountBox);
    }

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
      tempShown: false,
      inView: false,
      lastAccess: 0,
      lastHeight: 150,
      recycleTimer: null,
    };
    mountedMap.set(hostEl, rec);
    activeRecords.add(rec);

    if (kind === 'opening' || kind === 'status' || !io) {
      rec.inView = true;
      mountInteractive(hostEl, rec);
    } else {
      // 持续观察进入与离开视口，绝不在首次挂载后 unobserve
      io.observe(hostEl);
    }
  }

  function scanNow() {
    if (!active) return;
    for (const rec of Array.from(activeRecords)) {
      if (!rec.hostEl.isConnected) {
        clearRecycleTimer(rec);
        rec.handle?.destroy();
        io?.unobserve(rec.hostEl);
        activeRecords.delete(rec);
      }
    }
    const root = getScanRoot();
    const nodes = root.querySelectorAll('.hcx-floor-host[data-hcx-kind]');
    for (const el of nodes) {
      prepareHostElement(el);
    }
  }

  function start() {
    if (active) return;
    active = true;
    const root = getScanRoot();

    if (typeof IntersectionObserver === 'function') {
      io = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            const rec = mountedMap.get(entry.target);
            if (!rec) continue;
            rec.inView = entry.isIntersecting;
            if (entry.isIntersecting) {
              clearRecycleTimer(rec);
              rec.lastAccess = ++accessClock;
              if (!rec.handle && !rec.mounting) {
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

    mo = new MutationObserver(() => {
      if (active) scanNow();
    });
    mo.observe(root, { childList: true, subtree: true });

    scanNow();
  }

  function applyTheme(theme, lite) {
    for (const rec of activeRecords) {
      rec.handle?.applyTheme(theme, lite);
    }
  }

  function syncQuickHide() {
    for (const rec of activeRecords) {
      if (!SCENE_HIDEABLE.has(rec.kind)) continue;
      if (shouldHideKind(rec.kind, rec)) {
        clearRecycleTimer(rec);
        if (rec.handle) {
          rec.handle.destroy();
          rec.handle = null;
        }
        renderHiddenBar(rec);
      } else if (rec.inView && !rec.handle && !rec.mounting) {
        mountInteractive(rec.hostEl, rec);
      }
    }
  }

  function stop() {
    active = false;
    if (mo) {
      try { mo.disconnect(); } catch {}
      mo = null;
    }
    if (io) {
      try { io.disconnect(); } catch {}
      io = null;
    }
    for (const rec of Array.from(activeRecords)) {
      clearRecycleTimer(rec);
      rec.handle?.destroy();
      rec.mountBox?.remove();
      if (rec.fallbackEl) rec.fallbackEl.style.display = '';
      rec.hostEl?.removeAttribute('data-hcx-mounted');
      mountedMap.delete(rec.hostEl);
    }
    activeRecords.clear();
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
    applyTheme,
    syncQuickHide,
    getMountedCount,
    getStats: () => ({
      totalTracked: activeRecords.size,
      aliveIframes: getMountedCount(),
      maxAlivePanels,
    }),
  };
}
