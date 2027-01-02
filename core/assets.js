/**
 * 《问仙玉牒》v2.0.0 · 按需本地 WebP 资源加载器
 *
 * - 58 张去重原图以相对路径存放于 assets/webp/，启动酒馆时不预解码、不阻塞首屏。
 * - 按具体页面/舆图节点访问属性时才返回对应相对 URL，并统计本次会话加载图片数供量化验收。
 * - 缺图或离线损坏时自动回退轻量 SVG 势力/场景占位图，不报错、不阻断操作。
 */

const SECT_NAMES = ['太虚仙门', '青丘万妖', '九幽魔域', '蓬莱天音', '大周仙朝', '东瀛蓬莱'];
const SECT_COLORS = [
  ['#164850', '#8ae6da', '太虚'],
  ['#5b2338', '#f6acc0', '青丘'],
  ['#311c48', '#cba9f8', '九幽'],
  ['#193c5d', '#99cef8', '蓬莱'],
  ['#563c16', '#f2cf81', '仙朝'],
  ['#4f2534', '#f4b8cb', '东瀛'],
];

const FALLBACK_CACHE = new Map();

// 全 54 位红颜专属本地 WebP 立绘清单（存放于 assets/portraits/<id>.webp，按需加载；缺图时自动回退宗门立绘）
export const STAR_PORTRAIT_IDS = [
  // 太虚仙门 (11)
  'star_liuyifei',
  'star_liushishi',
  'star_gaoyuanyuan',
  'star_chenduling',
  'star_zhangjingyi',
  'star_wangchuran',
  'star_liyitong',
  'star_maoxiaotong',
  'star_yoona',
  'star_irene',
  'star_jisoo',
  // 青丘万妖 (12)
  'star_yangmi',
  'star_dilireba',
  'star_gulinazha',
  'star_tongliya',
  'star_tianxiwei',
  'star_jujingyi',
  'star_yangchaoyue',
  'star_bailu',
  'star_zhaoqing',
  'star_yuqi',
  'star_shuhua',
  'star_nayeon',
  // 九幽魔域 (10)
  'star_fanbingbing',
  'star_zhaoliying',
  'star_zhangyuqi',
  'star_liuyan',
  'star_nini',
  'star_zhongchuxi',
  'star_zhouye',
  'star_karina',
  'star_jennie',
  'star_hyuna',
  // 蓬莱天音 (10)
  'star_tangyan',
  'star_wonyoung',
  'star_yujin',
  'star_winter',
  'star_ningyizhuo',
  'star_iu',
  'star_tzuyu',
  'star_sullyoon',
  'star_yangying',
  'star_kongxueer',
  // 大周仙朝 (8)
  'star_liutao',
  'star_qinlan',
  'star_jiangshuying',
  'star_guanxiaotong',
  'star_sunqian',
  'star_jinchen',
  'star_wangyuwen',
  'star_liuhaocun',
  // 东瀛蓬莱 (3)
  'star_sana',
  'star_mina',
  'star_momo',
  // 七大势力通用 SR/R 路人女修立绘 (21)
  'npc_taixu_1',
  'npc_taixu_2',
  'npc_taixu_3',
  'npc_taixu_4',
  'npc_qingqiu_1',
  'npc_qingqiu_2',
  'npc_qingqiu_3',
  'npc_qingqiu_4',
  'npc_jiuyou_1',
  'npc_jiuyou_2',
  'npc_jiuyou_3',
  'npc_jiuyou_4',
  'npc_penglai_1',
  'npc_penglai_2',
  'npc_penglai_3',
  'npc_penglai_4',
  'npc_dazhou_1',
  'npc_dazhou_2',
  'npc_dazhou_3',
  'npc_dazhou_4',
  'npc_dongying_1',
  'npc_dongying_2',
  'npc_dongying_3',
  'npc_dongying_4',
  'npc_sanxiu_1',
  'npc_sanxiu_2',
  'npc_sanxiu_3',
  'npc_sanxiu_4',
];
const STAR_PORTRAIT_SET = new Set(STAR_PORTRAIT_IDS);

export function makeSvgPlaceholder(label = '问仙', bg = '#15343b', fg = '#e6bd6b') {
  const key = `${label}|${bg}|${fg}`;
  if (FALLBACK_CACHE.has(key)) return FALLBACK_CACHE.get(key);
  const safe = String(label || '问仙').slice(0, 4).replace(/[<>&"']/g, '');
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 120">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0%" stop-color="${bg}"/><stop offset="100%" stop-color="#091117"/>` +
    `</linearGradient></defs>` +
    `<rect width="160" height="120" rx="8" fill="url(#g)"/>` +
    `<path d="M0 95 Q45 72 90 86 T160 76 L160 120 L0 120 Z" fill="${fg}" fill-opacity="0.12"/>` +
    `<rect x="6" y="6" width="148" height="108" rx="6" fill="none" stroke="${fg}" stroke-opacity="0.42" stroke-width="1"/>` +
    `<text x="80" y="66" text-anchor="middle" fill="${fg}" font-family="'Songti SC','Noto Serif SC',serif" font-size="22" font-weight="700">${safe}</text>` +
    `</svg>`;
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  FALLBACK_CACHE.set(key, url);
  return url;
}

export function getSectFallback(sectNameOrIdx) {
  let idx = 0;
  if (typeof sectNameOrIdx === 'number') {
    idx = Math.max(0, Math.min(SECT_COLORS.length - 1, sectNameOrIdx));
  } else {
    const found = SECT_NAMES.indexOf(String(sectNameOrIdx || ''));
    if (found >= 0) idx = found;
    else {
      return makeSvgPlaceholder(String(sectNameOrIdx || '问仙').slice(0, 2));
    }
  }
  const [bg, fg, label] = SECT_COLORS[idx];
  return makeSvgPlaceholder(label, bg, fg);
}

export const LAZY_PLACEHOLDER_SVG =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 192"><rect width="144" height="192" fill="#0d2027"/><rect x="6" y="6" width="132" height="180" rx="6" fill="none" stroke="#e6be6c" stroke-opacity=".28" stroke-width="1"/></svg>'
  );

export function createAssetManager({ baseUrl = null, disableAssets = false, textOnlyNoImages = false } = {}) {
  const webpBase =
    baseUrl ||
    (() => {
      try {
        return new URL('../assets/webp/', import.meta.url).href;
      } catch {
        return './assets/webp/';
      }
    })();

  const portraitsBase = (() => {
    try {
      return new URL('../assets/portraits/', import.meta.url).href;
    } catch {
      return './assets/portraits/';
    }
  })();

  const portraitsThumbBase = (() => {
    try {
      return new URL('../assets/portraits_thumb/', import.meta.url).href;
    } catch {
      return './assets/portraits_thumb/';
    }
  })();

  const portraitsMediumBase = new URL('../assets/portraits_medium/', import.meta.url).href;
  const requestedUrls = new Set();
  const webpRequestedUrls = new Set();
  const portraitRequestedUrls = new Set();
  const thumbRequestedUrls = new Set();
  const tempObjectUrls = new Set();
  let forceMissing = Boolean(disableAssets);
  let textOnly = Boolean(textOnlyNoImages);

  function resolveFileUrl(fileName, artKey = '') {
    if (textOnly) {
      if (/^p([0-5])$/.test(artKey)) return getSectFallback(Number(artKey[1]));
      return makeSvgPlaceholder(artKey || '纯文');
    }
    if (forceMissing || !fileName) {
      if (/^p([0-5])$/.test(artKey)) return getSectFallback(Number(artKey[1]));
      return makeSvgPlaceholder(artKey || '山海');
    }
    const url = `${webpBase}${fileName}?v=2.0.16`;
    requestedUrls.add(url);
    webpRequestedUrls.add(url);
    return url;
  }

  function resolveStarPortrait(personId) {
    const id = String(personId || '').trim();
    if (textOnly || forceMissing || !id || !STAR_PORTRAIT_SET.has(id)) return null;
    const url = `${portraitsBase}${id}.webp`;
    requestedUrls.add(url);
    portraitRequestedUrls.add(url);
    return url;
  }

  function resolveStarThumb(personId, size = 'thumb') {
    const id = String(personId || '').trim();
    if (textOnly || forceMissing || !id || !STAR_PORTRAIT_SET.has(id)) return null;
    const url = `${size === 'medium' ? portraitsMediumBase : portraitsThumbBase}${id}.webp`;
    requestedUrls.add(url);
    thumbRequestedUrls.add(url);
    return url;
  }

  /**
   * 为面板构造惰性 ART 代理对象：只有真正访问某个 key 时才生成相对路径 URL，绝不启动预加载全部图库
   */
  function createArtProxy(artMap = {}) {
    const proxy = {};
    for (const [key, fileName] of Object.entries(artMap || {})) {
      Object.defineProperty(proxy, key, {
        enumerable: true,
        configurable: true,
        get: () => resolveFileUrl(fileName, key),
      });
    }
    for (const starId of STAR_PORTRAIT_IDS) {
      if (!(starId in proxy)) {
        Object.defineProperty(proxy, starId, {
          enumerable: true,
          configurable: true,
          get: () => resolveStarPortrait(starId),
        });
      }
      const thumbKey = `thumb_${starId}`;
      if (!(thumbKey in proxy)) {
        Object.defineProperty(proxy, thumbKey, {
          enumerable: true,
          configurable: true,
          get: () => resolveStarThumb(starId),
        });
      }
    }
    return proxy;
  }

  function registerObjectUrl(url) {
    if (typeof url === 'string' && url.startsWith('blob:')) {
      tempObjectUrls.add(url);
    }
    return url;
  }

  function releaseAll() {
    for (const u of tempObjectUrls) {
      try {
        URL.revokeObjectURL(u);
      } catch {}
    }
    tempObjectUrls.clear();
  }

  function setForceMissing(flag) {
    forceMissing = Boolean(flag);
  }

  function setTextOnlyMode(flag) {
    textOnly = Boolean(flag);
  }

  function isTextOnlyMode() {
    return textOnly;
  }

  function resetStats() {
    requestedUrls.clear();
    webpRequestedUrls.clear();
    portraitRequestedUrls.clear();
    thumbRequestedUrls.clear();
  }

  function getStats() {
    return {
      requestedCount: requestedUrls.size,
      webpRequestedCount: webpRequestedUrls.size,
      portraitRequestedCount: portraitRequestedUrls.size,
      thumbRequestedCount: thumbRequestedUrls.size,
      requestedUrls: Array.from(requestedUrls),
      portraitRequestedUrls: Array.from(portraitRequestedUrls),
      thumbRequestedUrls: Array.from(thumbRequestedUrls),
      activeBlobUrls: tempObjectUrls.size,
      textOnly,
    };
  }

  return {
    webpBase,
    portraitsBase,
    portraitsThumbBase,
    resolveFileUrl,
    resolveStarPortrait,
    resolveStarThumb,
    createArtProxy,
    getSectFallback,
    makeSvgPlaceholder,
    registerObjectUrl,
    releaseAll,
    setForceMissing,
    setTextOnlyMode,
    isTextOnlyMode,
    resetStats,
    getStats,
  };
}
