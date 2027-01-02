/**
 * 《问仙玉牒》v2.0.0 · 权威只读/串行写入桥接器
 *
 * 第二阶段核心加固：
 * 1. 排除系统消息（is_system === true）。
 * 2. 残缺存档片段（如仅有主角.位置）绝不标 ready，返回 incomplete 并锁定只读，绝不用默认值覆盖。
 * 3. TavernHelper.getVariables 抛错时，独立逐一尝试同聊天/同楼层/同分支的 Mvu.getMvuData 与 chat.variables[swipe_id]，并标出真实来源。
 * 4. 严格权限隔离：仅配套精简卡（companion_v2）允许写入；旧版 1.2.1 独立卡与手动绑定普通卡强制只读。
 * 5. 按聊天+分支串行写队列 + 写前状态复核 + 保留无关字段 + 写失败不发消息 + 写成功发失败提供「仅补发」。
 */

export const EXTENSION_ID = 'hongchen_wenxian_yudie';
export const PREF_STORAGE_KEY = 'hcx.yudie.prefs.v1';
export const BINDING_STORAGE_KEY = 'hcx.yudie.manualBindings.v1';
export const PENDING_OPENING_STORAGE_KEY = 'hcx.yudie.pendingOpening.v1';

export const SECTS = [
  '太虚仙门',
  '青丘万妖',
  '九幽魔域',
  '蓬莱天音',
  '大周仙朝',
  '东瀛蓬莱',
];

export const MOBILE_ART_INDEX = Object.freeze({
  p0: [2159190, 37440],
  p1: [2196630, 41696],
  p2: [2238326, 47552],
  p3: [2285878, 40048],
  p4: [2325926, 46232],
  p5: [2372158, 44816],
  shanshui: [2416974, 17144],
});

// 与基准卡 1.2.1 `TALENT_POOL` 30 条逐字、逐序完全一致
export const TALENT_POOL = Object.freeze([
  { n: '天机破妄眼', r: 'SSR', d: '一眼看穿女修表象之下的暗面心魔与真实情绪' },
  { n: '纯阳渡劫体', r: 'SSR', d: '双修渡劫时灵力反哺加倍，且极大缓解精力消耗' },
  { n: '红尘聚运诀', r: 'SSR', d: '每次结缘或结案额外聚拢天道气运，点将更具福缘' },
  { n: '太初灵泉脉', r: 'SSR', d: '洞府灵脉产出提升，日常调息恢复精力更快' },
  { n: '万法通明心', r: 'SSR', d: '面对九幽魔尊与高阶剑仙仍能稳守道心不乱' },
  { n: '摄魂留影术', r: 'SR', d: '渡劫留影成卷时更容易引发九州天机榜轰动' },
  { n: '护短剑心', r: 'SR', d: '在红颜受委屈时出手相护，好感与顺从大幅跃升' },
  { n: '灵泉双修脉', r: 'SR', d: '在后山灵泉与红颜共浴双修时心魔化解速度翻倍' },
  { n: '道心镇压印', r: 'SR', d: '面对傲娇嘴硬或高冷师姐时自带威压与反差压制' },
  { n: '青丘媚骨鉴', r: 'SR', d: '对青丘万妖一脉天生亲和，更容易触发妖族隐秘剧情' },
  { n: '九幽破防手', r: 'SR', d: '擅长精准戳破魔域女修死鸭子嘴硬的防线' },
  { n: '蓬莱知音耳', r: 'SR', d: '深谙音律琴瑟之道，蓬莱天音众仙子初见即生好感' },
  { n: '仙朝权谋眼', r: 'SR', d: '洞悉大周仙朝世家礼法与权谋，易得贵女刮目相看' },
  { n: '扶桑樱雪缘', r: 'SR', d: '与东瀛蓬莱诸姝格外投契，易触发温泉秘闻' },
  { n: '九转丹道手', r: 'SR', d: '洞府灵丹坊炼丹收益更高，自制丹药事半功倍' },
  { n: '百宝鉴灵眸', r: 'SR', d: '逛百宝灵市常能以低价淘得稀有灵材与法宝' },
  { n: '清风御剑行', r: 'R', d: '跨州奔波消耗更少精力，赶路途中易遇奇缘' },
  { n: '春风化雨辞', r: 'R', d: '传音玉简言辞温和动人，邀约红颜成功率更高' },
  { n: '古琴雅韵心', r: 'R', d: '于清幽竹舍抚琴品茗可稳步提升道心定力' },
  { n: '赤焰霸道诀', r: 'R', d: '强势掌控节奏时令慕强型女修更易倾心服软' },
  { n: '温润如玉骨', r: 'R', d: '自带书卷清雅气韵，正道仙门女修防备心降低' },
  { n: '偷香窃玉步', r: 'R', d: '身法轻盈隐蔽，夜探偏殿或旧缘修罗场游刃有余' },
  { n: '聚宝灵算盘', r: 'R', d: '洞府各灵殿经营有方，灵石周转更加宽裕' },
  { n: '药庐固本经', r: 'R', d: '服用汤药与丹药时额外恢复体魄与定力' },
  { n: '灵犀传音脉', r: 'R', d: '即使远隔九州也能敏锐感知红颜心绪波动' },
  { n: '百花酿酒艺', r: 'R', d: '善酿灵花仙酒，红纱暖阁对饮极易吐露真言' },
  { n: '剑意藏锋诀', r: 'R', d: '平日敛息如凡人，关键时刻一剑惊艳全场' },
  { n: '星宿占卜术', r: 'R', d: '观星测算气运吉凶，外出历练收获更稳妥' },
  { n: '灵兽亲和体', r: 'R', d: '极得灵狐、仙鹤与灵宠欢心，间接拉近妖族距离' },
  { n: '红尘不染尘', r: 'R', d: '在多方修罗场间左右逢源，不易因误会跌落好感' },
]);

const TALENT_MAP = new Map(TALENT_POOL.map((t) => [t.n, t]));
const SECT_COLORS = [
  ['#16444b', '#8ae6da', '太虚'],
  ['#582135', '#f6acc0', '青丘'],
  ['#2f1a45', '#cba9f8', '九幽'],
  ['#193a59', '#99cef8', '蓬莱'],
  ['#543b16', '#f2cf81', '仙朝'],
  ['#4e2433', '#f4b8cb', '东瀛'],
];
const SECT_FALLBACK_CACHE = new Map();

export function getSectPlaceholderDataUrl(sectName) {
  const idx = Math.max(0, SECTS.indexOf(sectName));
  const key = SECTS.includes(sectName) ? `s_${idx}` : `u_${String(sectName || '仙').slice(0, 2)}`;
  if (SECT_FALLBACK_CACHE.has(key)) return SECT_FALLBACK_CACHE.get(key);
  const [bg, fg, label] = SECTS.includes(sectName)
    ? SECT_COLORS[idx]
    : ['#1f3337', '#e8bc66', String(sectName || '问仙').slice(0, 2)];
  const safeLabel = String(label).replace(/[<>&"']/g, '');
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 156">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0%" stop-color="${bg}"/><stop offset="100%" stop-color="#090d14"/>` +
    `</linearGradient></defs>` +
    `<rect width="120" height="156" rx="10" fill="url(#g)"/>` +
    `<path d="M0 124 Q34 102 64 116 T120 108 L120 156 L0 156 Z" fill="${fg}" fill-opacity="0.1"/>` +
    `<rect x="6" y="6" width="108" height="144" rx="7" fill="none" stroke="${fg}" stroke-opacity="0.45" stroke-width="1.1"/>` +
    `<circle cx="60" cy="60" r="25" fill="${fg}" fill-opacity="0.12" stroke="${fg}" stroke-opacity="0.58" stroke-width="1.2"/>` +
    `<text x="60" y="68" text-anchor="middle" fill="${fg}" font-family="'Songti SC','Noto Serif SC',serif" font-size="22" font-weight="700">${safeLabel}</text>` +
    `<text x="60" y="120" text-anchor="middle" fill="${fg}" fill-opacity="0.72" font-family="'Songti SC',serif" font-size="11" letter-spacing="2">红尘玉照</text>` +
    `</svg>`;
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  SECT_FALLBACK_CACHE.set(key, url);
  return url;
}

export function safeClone(obj) {
  if (obj == null) return obj;
  try {
    if (typeof structuredClone === 'function') return structuredClone(obj);
  } catch {}
  try {
    return JSON.parse(JSON.stringify(obj));
  } catch {
    return null;
  }
}

export function sanitizeSlashText(t) {
  return String(t ?? '').replace(/[|\r\n\\{}<>]/g, (c) => ({ '|': '｜', '\\': '＼', '{': '｛', '}': '｝', '<': '＜', '>': '＞' }[c] || ' '));
}

export function getTalentInfo(name) {
  const hit = TALENT_MAP.get(String(name || ''));
  return hit || { n: String(name || '未知禀赋'), r: 'SR', d: '先天气运禀赋，潜移默化护佑修真道途。' };
}

export function resolveTalentsReadOnly(sd) {
  const raw = sd?.主角?.先天禀赋;
  if (Array.isArray(raw) && raw.length > 0) {
    return {
      list: raw.slice(0, 3).map((x) => String(x)),
      derived: false,
    };
  }
  const seedStr =
    String(sd?.主角?.道号 || '道友') +
    '#' +
    String(sd?.日程?.纪年 || 1) +
    '#' +
    String(sd?.洞府?.名称 || '问仙');
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    h = Math.imul(h ^ seedStr.charCodeAt(i), 16777619);
  }
  const pool = TALENT_POOL.map((t) => t.n);
  const out = [];
  for (let k = 0; k < 3; k++) {
    h = Math.imul(h ^ 0x9e3779b9, 16777619);
    out.push(pool.splice(Math.abs(h) % pool.length, 1)[0]);
  }
  return { list: out, derived: true };
}

export function readNumberOrNull(v) {
  if (v === 0 || v === '0') return 0;
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function readTextOrMissing(v, fallback = '未记录') {
  if (v === 0) return '0';
  if (v === null || v === undefined) return fallback;
  const s = String(v).trim();
  return s ? s : fallback;
}

export function isValidPortraitUrl(url) {
  if (typeof url !== 'string' || !url) return false;
  return /^(data:image\/(webp|png|jpeg);base64,[a-z0-9+/=]+$|https:\/\/[^\s"<>]+$)/i.test(url.trim());
}

export function getCharacterKey(ctx) {
  if (!ctx || ctx.groupId) return '';
  const chId = ctx.characterId !== undefined && ctx.characterId !== null && ctx.characterId !== ''
    ? ctx.characterId
    : ctx.this_chid;
  if (chId === undefined || chId === null || chId === '') return '';
  const ch = ctx.characters?.[chId];
  if (!ch) return '';
  if (ch.avatar) return `avatar:${String(ch.avatar)}`;
  const tid = ch.data?.character_book?.extensions?.tavernweave_id || '';
  return `char:${String(chId)}:${String(ch.name || '')}:${tid}`;
}

/**
 * 精准识别当前角色卡：
 * - companion_v2（配套精简卡）：writable = true
 * - auto_regex_ids / auto_signature（旧版 1.2.1 独立卡）：writable = false（默认只读，防双结算）
 * - manual_binding（手动绑定普通卡）：writable = false（绝不放开写权限）
 * - 非目标卡 / 群聊 / 未选卡：matched = false
 */
export function identifyTargetCard(ctx, manualBindings = []) {
  if (!ctx) return { matched: false, writable: false, reason: 'no_context', charKey: '' };
  if (ctx.groupId) return { matched: false, writable: false, reason: 'group_chat', charKey: '' };

  const chId = ctx.characterId !== undefined && ctx.characterId !== null && ctx.characterId !== ''
    ? ctx.characterId
    : ctx.this_chid;
  if (chId === undefined || chId === null || chId === '') {
    return { matched: false, writable: false, reason: 'no_character', charKey: '' };
  }
  const ch = ctx.characters?.[chId];
  if (!ch || typeof ch !== 'object') {
    return { matched: false, writable: false, reason: 'missing_character_obj', charKey: '' };
  }

  const charKey = getCharacterKey(ctx);
  const data = ch.data || ch;
  const regexScripts = Array.isArray(data?.extensions?.regex_scripts)
    ? data.extensions.regex_scripts
    : Array.isArray(ch?.extensions?.regex_scripts)
      ? ch.extensions.regex_scripts
      : [];
  const yudieMeta = data?.extensions?.hc_yudie || ch?.extensions?.hc_yudie;

  const hasCompanionMeta =
    Boolean(yudieMeta && typeof yudieMeta === 'object' && yudieMeta.card_id === 'hc-yudie-companion-v2' && Number(yudieMeta.protocol_version) >= 2);
  const hasCompanionRegex = regexScripts.some((r) => {
    const rep = r?.replaceString || r?.replace_string || '';
    return typeof rep === 'string' && rep.startsWith('HCYUDIE_PROTOCOL_V2:');
  });
  const hasFloorHostMarkers =
    regexScripts.filter((r) => {
      const rep = r?.replaceString || r?.replace_string || '';
      return typeof rep === 'string' && rep.includes('data-hcx-protocol="2"');
    }).length >= 3;

  const version = String(data?.character_version || '');
  const hasOpeningMarker = typeof data?.first_mes === 'string' && data.first_mes.includes('【红尘问仙开局】');

  if (hasCompanionMeta || hasCompanionRegex || (hasOpeningMarker && hasFloorHostMarkers)) {
    return {
      matched: true,
      writable: true,
      mode: 'companion_v2',
      protocolVersion: Number(yudieMeta?.protocol_version || 2),
      variant: 'companion-v2',
      version: version || '2.0.0',
      charKey,
      characterName: String(ch.name || data?.name || '红尘问仙录·玉牒配套版'),
      hasMobileBank: false,
    };
  }

  const idSet = new Set(regexScripts.map((r) => String(r?.id || '').trim()).filter(Boolean));
  const hasOpeningId = idSet.has('hc-opening-ui');
  const hasStatusId = idSet.has('hc-status-gacha-ui');
  const hasMapId = idSet.has('hc-map');
  const hasMobileAssetsId = idSet.has('hc-mobile-assets');

  const hasMobileBank = regexScripts.some((r) => {
    const rep = r?.replaceString || r?.replace_string || '';
    return typeof rep === 'string' && rep.startsWith('HCWEBP121:');
  });
  const wenxianTagCount = regexScripts.filter((r) => {
    const fr = String(r?.findRegex || '');
    return /<wenxian_(map|msg|mirror|forum|quest|dual|break|trib)\b/i.test(fr) || /【红尘问仙开局】/.test(fr);
  }).length;

  if (hasOpeningId && hasStatusId && hasMapId) {
    return {
      matched: true,
      writable: false,
      mode: 'auto_regex_ids',
      protocolVersion: 1,
      variant: hasMobileAssetsId || hasMobileBank ? 'mobile-1.2.1' : 'standard',
      version,
      charKey,
      characterName: String(ch.name || data?.name || '红尘问仙录'),
      hasMobileBank,
    };
  }

  if (hasOpeningMarker && (hasMobileBank || wenxianTagCount >= 3)) {
    return {
      matched: true,
      writable: false,
      mode: 'auto_signature',
      protocolVersion: 1,
      variant: hasMobileBank ? 'mobile-1.2.1' : 'rewritten-id',
      version,
      charKey,
      characterName: String(ch.name || data?.name || '红尘问仙录'),
      hasMobileBank,
    };
  }

  if (charKey && Array.isArray(manualBindings) && manualBindings.includes(charKey)) {
    return {
      matched: true,
      writable: false, // 手动绑定普通卡绝不获得写权限
      mode: 'manual_binding',
      protocolVersion: 0,
      variant: 'manual',
      version,
      charKey,
      characterName: String(ch.name || data?.name || ''),
      hasMobileBank,
    };
  }

  return {
    matched: false,
    writable: false,
    reason: 'not_target_card',
    charKey,
    characterName: String(ch.name || data?.name || ''),
  };
}

/**
 * 严格区分完整存档、残缺片段、非问仙数据：
 * - 仅有 主角.位置 等片段时返回 'incomplete'，绝不标 ready 或用默认值覆盖！
 */
export function classifyWenxianStatData(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return 'invalid';
  if (!obj.主角 || typeof obj.主角 !== 'object' || Array.isArray(obj.主角)) return 'invalid';

  const p = obj.主角;
  const hasAnyPlayerField = ['道号', '境界', '位置', '灵石', '气运点', '精力', '灵力'].some((k) => k in p);
  if (!hasAnyPlayerField) return 'invalid';

  const hasPeople = Boolean(obj.人脉 && typeof obj.人脉 === 'object' && !Array.isArray(obj.人脉));
  const hasCalendar = Boolean(obj.日程 && typeof obj.日程 === 'object' && ('纪年' in obj.日程 || '节气' in obj.日程));
  const hasCave = Boolean(obj.洞府 && typeof obj.洞府 === 'object' && '名称' in obj.洞府);
  const isUninitBlankDao =
    typeof p.道号 === 'string' &&
    p.道号.trim().length === 0 &&
    (p.开局已完成 === false ||
      (hasPeople && Object.keys(obj.人脉).length === 0 && !String(obj.洞府?.主殿留宿 || '').trim()));
  const hasCoreIdentity =
    typeof p.道号 === 'string' &&
    (p.道号.trim().length > 0 || isUninitBlankDao) &&
    typeof p.境界 === 'string' &&
    p.境界.trim().length > 0;

  if (hasCoreIdentity && hasCalendar && hasCave && hasPeople) {
    return 'complete';
  }
  return 'incomplete';
}

export function isValidWenxianStatData(obj) {
  return classifyWenxianStatData(obj) === 'complete';
}

export function normalizeStatDataForView(rawStatData, meta = {}) {
  const sd = safeClone(rawStatData);
  if (!sd || typeof sd !== 'object' || !sd.主角 || typeof sd.主角 !== 'object') {
    return null;
  }

  const p = sd.主角;
  const cal = sd.日程 && typeof sd.日程 === 'object' ? sd.日程 : {};
  const cave = sd.洞府 && typeof sd.洞府 === 'object' ? sd.洞府 : {};
  const countObj = sd.计数 && typeof sd.计数 === 'object' ? sd.计数 : {};
  const rawPeople = sd.人脉 && typeof sd.人脉 === 'object' && !Array.isArray(sd.人脉) ? sd.人脉 : {};

  const talents = resolveTalentsReadOnly(sd);

  const nameCounts = new Map();
  const rawEntries = Object.entries(rawPeople).filter(([, v]) => v && typeof v === 'object');
  for (const [, v] of rawEntries) {
    const nm = readTextOrMissing(v.姓名, '未命名');
    nameCounts.set(nm, (nameCounts.get(nm) || 0) + 1);
  }

  const companions = [];
  const acquaintances = [];

  for (const [id, x] of rawEntries) {
    const name = readTextOrMissing(x.姓名, '未命名');
    const faction = readTextOrMissing(x.势力, '未记录');
    const title = readTextOrMissing(x.尊号, '未记录');
    const realm = readTextOrMissing(x.境界, '未记录');
    const badge = readTextOrMissing(x.铭牌, '未记录');
    const residence = readTextOrMissing(x.住处, '未记录');
    const presenceRaw =
      x.在场 === null || x.在场 === undefined || String(x.在场).trim() === ''
        ? '未记录'
        : String(x.在场).trim();
    const isPresent = presenceRaw === '在场';
    const favor = readNumberOrNull(x.好感);
    const obey = readNumberOrNull(x.顺从);
    const demonState = readTextOrMissing(x.心魔状态, '未记录');
    const bondRaw = x.羁绊 === null || x.羁绊 === undefined ? '' : String(x.羁绊).trim();
    const camp = x.阵营 === '道侣' ? '道侣' : '熟人';
    const abilities = x.能力 && typeof x.能力 === 'object' ? { ...x.能力 } : null;

    const record = {
      id: String(id),
      duplicateName: (nameCounts.get(name) || 0) > 1,
      name,
      faction,
      title,
      realm,
      badge,
      residence,
      presenceRaw,
      isPresent,
      favor,
      obey,
      demonState,
      bond: bondRaw,
      camp,
      abilities,
    };

    if (camp === '道侣') companions.push(record);
    else acquaintances.push(record);
  }

  const presentCount =
    companions.filter((x) => x.isPresent).length +
    acquaintances.filter((x) => x.isPresent).length;

  const ledger = Array.isArray(sd.近期流水)
    ? sd.近期流水.map((item) => String(item ?? '')).filter(Boolean)
    : [];

  return {
    meta: {
      floorIndex: meta.floorIndex ?? null,
      swipeId: meta.swipeId ?? null,
      targetFloor: meta.targetFloor ?? meta.floorIndex ?? null,
      targetSwipe: meta.targetSwipe ?? meta.swipeId ?? null,
      isFallbackFloor: Boolean(meta.isFallbackFloor),
      isIncomplete: Boolean(meta.isIncomplete),
      source: meta.source || 'unknown',
      fallbackNotice: meta.fallbackNotice || '',
      isStaleGeneratingSnapshot: Boolean(meta.isStaleGeneratingSnapshot),
      updatedAt: meta.updatedAt || Date.now(),
    },
    player: {
      daoName:
        p.开局已完成 === false || String(p.道号 ?? '').trim() === '{{user}}'
          ? '尚未启程'
          : readTextOrMissing(p.道号, '尚未启程'),
      openingCompleted: p.开局已完成 === true ? true : p.开局已完成 === false ? false : null,
      origin: readTextOrMissing(p.出身, '未记录'),
      originCategory: readTextOrMissing(p.出身类别, '未记录'),
      realm: readTextOrMissing(p.境界, '未记录'),
      location: readTextOrMissing(p.位置, '未记录'),
      spiritStones: readNumberOrNull(p.灵石),
      luckPoints: readNumberOrNull(p.气运点),
      stamina: readNumberOrNull(p.精力),
      staminaMax: readNumberOrNull(p.精力上限),
      spiritPower: readNumberOrNull(p.灵力),
      mindControl: readNumberOrNull(p.道心定力),
      physique: readNumberOrNull(p.体魄),
      flavorMode: readTextOrMissing(p.风味模式, '未记录'),
      emotionMode: readTextOrMissing(p.情感拟真, '未记录'),
      difficulty: readTextOrMissing(p.难度, '未记录'),
      oldFateEnabled: typeof p.旧缘开关 === 'boolean' ? p.旧缘开关 : null,
      talents: talents.list.map((name) => getTalentInfo(name)),
      talentsDerived: talents.derived,
    },
    calendar: {
      year: readNumberOrNull(cal.纪年),
      season: readTextOrMissing(cal.节气, '未记录'),
      day: readNumberOrNull(cal.日),
      period: readTextOrMissing(cal.时段, '未记录'),
    },
    cave: {
      name: readTextOrMissing(cave.名称, '未记录'),
      level: readNumberOrNull(cave.等级),
      capacity: readNumberOrNull(cave.容量上限),
      veinGrade: readTextOrMissing(cave.灵脉品阶, '未记录'),
      masterStay: cave.主殿留宿 ? String(cave.主殿留宿).trim() : '',
    },
    counts: {
      companions: companions.length,
      acquaintances: acquaintances.length,
      presentCount,
      dualCultivation: readNumberOrNull(countObj.双修渡劫),
      recordedCompanions: readNumberOrNull(countObj.结契道侣),
    },
    companions,
    acquaintances,
    ledger,
  };
}

/**
 * 排除系统消息（is_system === true），定位当前聊天最新一条非用户有效楼层
 */
export function findLatestValidAiFloor(chat) {
  if (!Array.isArray(chat) || chat.length === 0) return -1;
  for (let i = chat.length - 1; i >= 0; i--) {
    const m = chat[i];
    if (!m || m.is_system) continue;
    if (!m.is_user || i === 0) return i;
  }
  return -1;
}

export function findLastNonSystemMessageIndex(chat) {
  if (!Array.isArray(chat) || chat.length === 0) return -1;
  for (let i = chat.length - 1; i >= 0; i--) {
    const m = chat[i];
    if (m && !m.is_system) return i;
  }
  return -1;
}

export function normalizeCompareText(str) {
  return String(str ?? '')
    .replace(/\s+/g, '')
    .replace(/[｜|]/g, '|')
    .trim();
}

export function findMatchingUserMessage(chat, expectedText = '', fromIndex = 0) {
  if (!Array.isArray(chat) || chat.length === 0) return null;
  const normExpected = normalizeCompareText(expectedText);
  const start = Math.max(0, Number(fromIndex) || 0);
  for (let i = chat.length - 1; i >= start; i--) {
    const m = chat[i];
    if (!m || m.is_system || !m.is_user) continue;
    const raw = typeof m.mes === 'string' ? m.mes : '';
    const normMes = normalizeCompareText(raw);
    if (!normExpected) {
      return { index: i, mes: raw };
    }
    if (
      normMes === normExpected ||
      (normExpected.length >= 12 && normMes.includes(normExpected.slice(0, Math.min(normExpected.length, 48)))) ||
      (normMes.length >= 12 && normExpected.includes(normMes.slice(0, Math.min(normMes.length, 48))))
    ) {
      return { index: i, mes: raw };
    }
  }
  return null;
}

/**
 * 兼容已建档但没有发送首条玩家消息的旧存档：
 * 只读合成一份标准开局叙述文字，绝不改写存档或重抽先天禀赋。
 */
export function buildOpeningTextFromStatData(sd) {
  if (!sd || typeof sd !== 'object' || !sd.主角) return '';
  const p = sd.主角 || {};
  const cave = sd.洞府 || {};
  const people = sd.人脉 && typeof sd.人脉 === 'object' ? Object.values(sd.人脉).filter((x) => x && typeof x === 'object') : [];
  const lead =
    people.find((x) => x.姓名 && cave.主殿留宿 && x.姓名 === cave.主殿留宿) ||
    people.find((x) => x.阵营 === '道侣') ||
    people[0] ||
    null;

  const daoName = String(p.道号 || '道友').trim();
  const origin = String(p.出身 || '红尘散修').trim();
  const home = String(cave.名称 || '问仙小筑').trim();
  const loc = String(p.位置 || '问仙灵山·问仙小筑·问仙主殿·1F 迎客议事殿').trim();
  const talents = Array.isArray(p.先天禀赋) && p.先天禀赋.length ? p.先天禀赋.join('、') : '';
  const partnerName = lead?.姓名 ? String(lead.姓名).trim() : String(cave.主殿留宿 || '').trim();
  const bond = lead?.羁绊 ? String(lead.羁绊).trim() : '';

  const parts = [
    `道号「${daoName}」，${origin}，执掌洞府「${home}」`,
    talents ? `身负先天禀赋【${talents}】` : '',
    `此刻身在${loc}`,
    partnerName ? `与${partnerName}${bond ? `（${bond}）` : ''}开启红尘问仙首幕` : '正式开启红尘问仙首幕',
  ].filter(Boolean);
  return `${parts.join('，')}。请基于当前第 0 楼已完成建档的初始设定直接续写开局首幕剧情（无需重复建档或修改初始变量）。`;
}

export function createHostBridge(customHost = null) {
  const getHost = () => {
    if (customHost) return customHost;
    return typeof window !== 'undefined' ? window : {};
  };

  let requestSeq = 0;
  let inFlightRead = null; // { key, promise } 同上下文并发读档复用，避免多面板同时挂载互掐 stale
  let lastConfirmed = null; // { chatId, charKey, floorIndex, swipeId, view, rawStatData }
  let generating = false;
  let pendingResend = null; // { id, text, label, summary, token, createdAt }
  let resendingInFlight = false;
  let sendingTextInFlight = null;
  const writeQueues = new Map(); // branchKey -> Promise
  const inFlightWriteSigs = new Set(); // 正在执行中的操作签名，防双击/并发重复扣费
  const recentWriteHistory = new Map(); // sig -> { at, floorIndex, swipeId } 防短窗重复点击
  const floorUiCacheMap = new Map(); // charKey::chatId::floor::swipe -> __hcx_ui_cache

  function rememberUiCache(charKey, chatId, floorIdx, swipeId, uiCache) {
    if (!charKey || !chatId || !Number.isInteger(Number(floorIdx))) return;
    const k = `${charKey}::${chatId}::${Number(floorIdx)}::${Number(swipeId ?? 0)}`;
    if (uiCache && typeof uiCache === 'object') {
      floorUiCacheMap.set(k, safeClone(uiCache));
    } else {
      floorUiCacheMap.delete(k);
    }
  }

  function readFloorUiCache(floorIdx) {
    const ctx = getStContext();
    const tk = captureToken(ctx);
    const f = Number(floorIdx);
    if (!ctx || !tk.charKey || !tk.chatId || !Number.isInteger(f) || f < 0) return null;
    const mes = Array.isArray(ctx.chat) ? ctx.chat[f] : null;
    if (!mes || mes.is_system) return null;
    const sw = Number(mes.swipe_id ?? 0);
    if (Array.isArray(mes.variables)) {
      const slot = mes.variables[sw];
      if (slot && typeof slot === 'object' && slot.__hcx_ui_cache && typeof slot.__hcx_ui_cache === 'object') {
        rememberUiCache(tk.charKey, tk.chatId, f, sw, slot.__hcx_ui_cache);
        return safeClone(slot.__hcx_ui_cache);
      }
    }
    const k = `${tk.charKey}::${tk.chatId}::${f}::${sw}`;
    return floorUiCacheMap.has(k) ? safeClone(floorUiCacheMap.get(k)) : null;
  }

  async function prewarmAncestorUiCache(token, fromFloor, th, mvu, chat) {
    if (!token?.charKey || !token?.chatId || !Number.isInteger(fromFloor) || fromFloor <= 0) return;
    // 优先同步扫描内存 chat[f].variables[sw].__hcx_ui_cache（零 IPC / 零阻塞），仅在内存完全缺失时最多异步探测 3 个最近 AI 楼层
    const minSyncF = Math.max(0, fromFloor - 10);
    for (let f = fromFloor - 1; f >= minSyncF; f--) {
      const mes = chat[f];
      if (!mes || mes.is_system || (mes.is_user && f !== 0)) continue;
      const sw = Number(mes.swipe_id ?? 0);
      const memCache = Array.isArray(mes.variables) ? mes.variables[sw]?.__hcx_ui_cache : null;
      if (memCache && typeof memCache === 'object') {
        rememberUiCache(token.charKey, token.chatId, f, sw, memCache);
        return;
      }
    }
    let asyncProbed = 0;
    for (let f = fromFloor - 1; f >= 0 && asyncProbed < 3; f--) {
      const mes = chat[f];
      if (!mes || mes.is_system || (mes.is_user && f !== 0)) continue;
      asyncProbed += 1;
      const sw = Number(mes.swipe_id ?? 0);
      try {
        const probed = await probeMessageStatData(f, mes, th, mvu);
        const cache = probed?.rootVars?.__hcx_ui_cache;
        if (cache && typeof cache === 'object') {
          rememberUiCache(token.charKey, token.chatId, f, sw, cache);
          break;
        } else {
          rememberUiCache(token.charKey, token.chatId, f, sw, null);
        }
      } catch {}
    }
  }

  const blobUrls = new Map();
  let cachedBankCharKey = '';
  let cachedBankStr = null;
  let bankAttempted = false;
  let assetDegraded = false;
  const resendListeners = new Set();

  function emitPendingResend() {
    for (const fn of resendListeners) {
      try {
        fn(pendingResend);
      } catch {}
    }
  }

  // TT can expose a status getter as a method. A method or a retained
  // processor object is not itself a signal that a generation is in progress.
  function readBusyFlag(owner, key) {
    try {
      const field = owner?.[key];
      if (typeof field === 'function' && field.constructor?.name === 'AsyncFunction') return;
      const value = typeof field === 'function' ? field.call(owner) : field;
      if (value === true || value === 1) return true;
      if (value === false || value === 0) return false;
      if (typeof value?.catch === 'function') value.catch(() => {});
    } catch { /* incompatible getter: keep the event-based guard */ }
  }

  function isHostGenerating() {
    const ctx = getStContext();
    const live = readBusyFlag(ctx, 'isGenerating');
    const sending = readBusyFlag(ctx, 'is_send_press');
    const helper = readBusyFlag(getTavernHelper()?.builtin, 'duringGenerating');
    if (live || sending || helper || readBusyFlag(ctx, 'isStreaming')) return true;
    try {
      const stream = ctx?.streamingProcessor;
      if (stream && typeof stream === 'object' && !stream.abortController?.signal?.aborted &&
          !readBusyFlag(stream, 'isFinished') && !readBusyFlag(stream, 'isStopped') &&
          !readBusyFlag(stream, 'isAborted') &&
          (readBusyFlag(stream, 'isStreaming') || readBusyFlag(stream, 'isProcessing') ||
           (readBusyFlag(stream, 'isStarted') && readBusyFlag(stream, 'isFinished') === false))) return true;
    } catch { /* the host may be disposing the old stream */ }
    // Preserve the event lock during startup. Only an explicit full idle
    // signal can clear an orphaned START, never isStreaming() === false alone.
    if (generating && Date.now() - generationStartedAt > 2000 &&
        (live === false || (live === undefined && (sending === false || helper === false)))) {
      generating = false;
    }
    return generating;
  }

  function hashOpString(str) {
    const s = String(str || '');
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h.toString(16);
  }

  function getStContext() {
    try {
      const h = getHost();
      const fn = h.SillyTavern?.getContext || h.parent?.SillyTavern?.getContext;
      return typeof fn === 'function' ? fn() : null;
    } catch {
      return null;
    }
  }

  function getTavernHelper() {
    try {
      const h = getHost();
      return h.TavernHelper || h.parent?.TavernHelper || null;
    } catch {
      return null;
    }
  }

  function getMvuApi() {
    try {
      const h = getHost();
      return h.Mvu || h.parent?.Mvu || null;
    } catch {
      return null;
    }
  }

  function getStorage() {
    try {
      const h = getHost();
      return h.localStorage || (typeof localStorage !== 'undefined' ? localStorage : null);
    } catch {
      return null;
    }
  }

  function readManualBindings() {
    try {
      const raw = getStorage()?.getItem(BINDING_STORAGE_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr.map(String) : [];
    } catch {
      return [];
    }
  }

  function saveManualBindings(list) {
    try {
      const uniq = Array.from(new Set((list || []).map(String).filter(Boolean)));
      getStorage()?.setItem(BINDING_STORAGE_KEY, JSON.stringify(uniq));
      return uniq;
    } catch {
      return [];
    }
  }

  function toggleManualBindingForCurrent() {
    const ctx = getStContext();
    const charKey = getCharacterKey(ctx);
    if (!charKey) return { ok: false, reason: 'no_character' };
    const cur = readManualBindings();
    const exists = cur.includes(charKey);
    const next = exists ? cur.filter((k) => k !== charKey) : [...cur, charKey];
    saveManualBindings(next);
    return { ok: true, bound: !exists, charKey };
  }

  function readPrefs() {
    try {
      const raw = getStorage()?.getItem(PREF_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  function writePrefs(patch) {
    try {
      const cur = readPrefs();
      const next = { ...cur, ...(patch || {}) };
      getStorage()?.setItem(PREF_STORAGE_KEY, JSON.stringify(next));
      return next;
    } catch {
      return readPrefs();
    }
  }

  function getChatId(ctx) {
    if (!ctx) return '';
    if (ctx.chatId && String(ctx.chatId).trim()) return String(ctx.chatId).trim();
    if (typeof ctx.getCurrentChatId === 'function') {
      try {
        const cid = ctx.getCurrentChatId();
        if (cid && String(cid).trim()) return String(cid).trim();
      } catch {}
    }
    if (ctx.chatMetadata?.chat_id) return String(ctx.chatMetadata.chat_id);
    if (ctx.chatMetadata?.integrity) return String(ctx.chatMetadata.integrity);
    return '';
  }

  function captureToken(ctx) {
    const c = ctx || getStContext();
    const chat = Array.isArray(c?.chat) ? c.chat : [];
    const lastNonSys = findLastNonSystemMessageIndex(chat);
    const lastIdx = lastNonSys >= 0 ? lastNonSys : chat.length - 1;
    const latestAiIdx = findLatestValidAiFloor(chat);
    const aiMes = latestAiIdx >= 0 ? chat[latestAiIdx] : null;
    const lastMes = lastIdx >= 0 ? chat[lastIdx] : null;
    const swipeId = aiMes ? Number(aiMes.swipe_id ?? 0) : lastMes ? Number(lastMes.swipe_id ?? 0) : -1;
    let userMsgCount = 0;
    let aiMsgCount = 0;
    for (let i = 0; i < chat.length; i++) {
      const m = chat[i];
      if (!m || m.is_system) continue;
      if (m.is_user) userMsgCount += 1;
      else aiMsgCount += 1;
    }
    return {
      charKey: getCharacterKey(c),
      groupId: c?.groupId ? String(c.groupId) : '',
      chatId: getChatId(c),
      msgCount: chat.length,
      lastMsgId: lastIdx,
      latestAiIdx,
      swipeId,
      userMsgCount,
      aiMsgCount,
    };
  }

  function readPendingOpeningMap() {
    try {
      const raw = getStorage()?.getItem(PENDING_OPENING_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  function writePendingOpeningMap(mapObj) {
    try {
      getStorage()?.setItem(PENDING_OPENING_STORAGE_KEY, JSON.stringify(mapObj || {}));
    } catch {}
  }

  function getOpeningKey(tk = null) {
    const t = tk || captureToken();
    if (!t.charKey || !t.chatId) return '';
    return `${t.charKey}::${t.chatId}`;
  }

  function savePendingOpening(record = {}) {
    const tk = captureToken();
    const key = getOpeningKey(tk);
    if (!key) return null;
    const text = sanitizeSlashText(record.text || '').trim();
    if (!text) return null;
    const map = readPendingOpeningMap();
    const entry = {
      id: record.id || `open_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      key,
      charKey: tk.charKey,
      chatId: tk.chatId,
      floorIndex: 0,
      swipeId: Number(tk.swipeId ?? 0),
      text,
      daoName: String(record.daoName || '').trim(),
      partnerName: String(record.partnerName || '').trim(),
      routeName: String(record.routeName || '').trim(),
      summary: String(record.summary || '第 0 楼开局建档已完成，尚待确认或补发首条开局消息。'),
      status: String(record.status || 'pending_confirm'),
      error: String(record.error || ''),
      written: true,
      userMessageAdded: false,
      aiStarted: false,
      isOpening: true,
      reconstructedFromLegacySave: Boolean(record.reconstructedFromLegacySave),
      createdAt: Number(record.createdAt || Date.now()),
      updatedAt: Date.now(),
    };
    map[key] = entry;
    // 最多保留最近 16 个聊天的待发送开局草稿，避免占用 localStorage
    const entries = Object.entries(map);
    if (entries.length > 16) {
      entries.sort((a, b) => (a[1]?.updatedAt || 0) - (b[1]?.updatedAt || 0));
      while (entries.length > 16) {
        const [oldKey] = entries.shift();
        delete map[oldKey];
      }
    }
    writePendingOpeningMap(map);
    return entry;
  }

  function clearPendingOpening(targetKey = null) {
    const key = targetKey || getOpeningKey();
    if (!key) return;
    const map = readPendingOpeningMap();
    if (key in map) {
      delete map[key];
      writePendingOpeningMap(map);
    }
    if (pendingResend && pendingResend.isOpening && (!targetKey || pendingResend.openingKey === key)) {
      pendingResend = null;
      emitPendingResend();
    }
  }

  function isOpeningStatDataCompleted(sd) {
    if (!sd || typeof sd !== 'object' || !sd.主角) return false;
    if (sd.主角.开局已完成 === true) return true;
    if (sd.主角.开局已完成 === false) return false;
    const people = sd.人脉 && typeof sd.人脉 === 'object' ? Object.values(sd.人脉).filter((x) => x && typeof x === 'object') : [];
    const hasStay = Boolean(String(sd.洞府?.主殿留宿 || '').trim());
    const hasLedger = Array.isArray(sd.近期流水) && sd.近期流水.length > 0;
    return people.length > 0 || hasStay || hasLedger;
  }

  function readFloor0StatDataSync(ctx) {
    const c = ctx || getStContext();
    const chat = Array.isArray(c?.chat) ? c.chat : [];
    const m0 = chat[0];
    if (m0 && !m0.is_system && Array.isArray(m0.variables)) {
      const slot = m0.variables[Number(m0.swipe_id ?? 0)];
      if (slot?.stat_data && classifyWenxianStatData(slot.stat_data) === 'complete') {
        return slot.stat_data;
      }
    }
    if (lastConfirmed && lastConfirmed.floorIndex === 0 && lastConfirmed.chatId === getChatId(c) && lastConfirmed.charKey === getCharacterKey(c)) {
      return lastConfirmed.rawStatData || null;
    }
    return null;
  }

  function getPendingOpening(statDataOverride = null) {
    const ctx = getStContext();
    const tk = captureToken(ctx);
    const key = getOpeningKey(tk);
    if (!key) return null;
    const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
    const map = readPendingOpeningMap();
    const saved = map[key] || null;

    if (saved) {
      // 如果聊天里已经有匹配的玩家消息或任意开局后玩家消息，自动确认并清理待补发，防重复发送
      const matched = findMatchingUserMessage(chat, saved.text, 0);
      if (matched || tk.userMsgCount > 0) {
        delete map[key];
        writePendingOpeningMap(map);
        return null;
      }
      return { ...saved };
    }

    // 兼容「已经建档但没有发送首条玩家消息的旧存档」：0 条玩家消息 + 第 0 楼已完成建档
    if (tk.userMsgCount === 0) {
      const sd = statDataOverride || readFloor0StatDataSync(ctx);
      if (sd && isOpeningStatDataCompleted(sd)) {
        const rebuiltText = buildOpeningTextFromStatData(sd);
        if (rebuiltText) {
          const leadName = String(sd.洞府?.主殿留宿 || '').trim();
          return {
            id: `legacy_open_${tk.chatId}`,
            key,
            charKey: tk.charKey,
            chatId: tk.chatId,
            floorIndex: 0,
            swipeId: Number(tk.swipeId ?? 0),
            text: rebuiltText,
            daoName: String(sd.主角?.道号 || '').trim(),
            partnerName: leadName,
            routeName: '',
            summary: '检测到第 0 楼已完成开局建档，但聊天中还没有首条玩家消息。可直接「仅补发开局消息」或复制文字发送（不会重复建档或重抽禀赋）。',
            status: 'legacy_unsent',
            error: '',
            written: true,
            userMessageAdded: false,
            aiStarted: false,
            isOpening: true,
            reconstructedFromLegacySave: true,
            createdAt: Date.now(),
          };
        }
      }
    }
    return null;
  }

  function getOpeningSendStatus(statDataOverride = null) {
    const ctx = getStContext();
    const tk = captureToken(ctx);
    const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
    const sd = statDataOverride || readFloor0StatDataSync(ctx);
    const written = Boolean(sd && isOpeningStatDataCompleted(sd));
    const pendingOpening = getPendingOpening(sd);
    const userMessageAdded = tk.userMsgCount > 0;
    const firstUserIdx = chat.findIndex((m) => m && !m.is_system && m.is_user);
    const hasAiAfterUser =
      firstUserIdx >= 0 &&
      chat.slice(firstUserIdx + 1).some((m) => m && !m.is_system && !m.is_user);
    const aiStarted = Boolean(userMessageAdded && (isHostGenerating() || hasAiAfterUser));
    return {
      written,
      userMessageAdded,
      aiStarted,
      pendingOpening,
      userMsgCount: tk.userMsgCount,
      lastMsgId: tk.lastMsgId,
    };
  }

  function tokensMatch(a, b) {
    if (!a || !b) return false;
    return (
      a.charKey === b.charKey &&
      a.groupId === b.groupId &&
      a.chatId === b.chatId &&
      a.msgCount === b.msgCount &&
      a.lastMsgId === b.lastMsgId &&
      a.latestAiIdx === b.latestAiIdx &&
      a.swipeId === b.swipeId
    );
  }

  function resetChatCache() {
    requestSeq += 1;
    inFlightRead = null;
    lastConfirmed = null;
    generating = false;
    pendingResend = null;
    resendingInFlight = false;
    sendingTextInFlight = null;
    recentWriteHistory.clear();
    floorUiCacheMap.clear();
    emitPendingResend();
  }

  let generationStartedAt = 0;
  function setGenerating(flag) {
    generationStartedAt = flag ? Date.now() : 0;
    generating = Boolean(flag);
  }

  function revokeAssetUrls() {
    for (const url of blobUrls.values()) {
      if (typeof url === 'string' && url.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(url);
        } catch {}
      }
    }
    blobUrls.clear();
    cachedBankStr = null;
    cachedBankCharKey = '';
    bankAttempted = false;
    assetDegraded = false;
  }

  function lookupMobileArtBank(ctx) {
    const charKey = getCharacterKey(ctx);
    if (bankAttempted && cachedBankCharKey === charKey) return cachedBankStr;
    bankAttempted = true;
    cachedBankCharKey = charKey;
    cachedBankStr = null;
    try {
      const ch = ctx?.characters?.[ctx?.characterId];
      const rows = ch?.data?.extensions?.regex_scripts;
      if (Array.isArray(rows)) {
        for (const r of rows) {
          const rep = r?.replaceString || r?.replace_string;
          if (typeof rep === 'string' && rep.startsWith('HCWEBP121:')) {
            cachedBankStr = rep;
            break;
          }
        }
      }
    } catch {}
    if (!cachedBankStr) assetDegraded = true;
    return cachedBankStr;
  }

  function getMobileArtUrl(key) {
    const pair = MOBILE_ART_INDEX[key];
    if (!pair) return null;
    const [start, len] = pair;
    const cacheKey = `${start}:${len}`;
    if (blobUrls.has(cacheKey)) return blobUrls.get(cacheKey);

    const ctx = getStContext();
    const bank = lookupMobileArtBank(ctx);
    if (!bank) return null;

    try {
      const b64 = bank.slice(start, start + len);
      if (b64 && b64.startsWith('UklGR') && /^[A-Za-z0-9+/]+=*$/.test(b64)) {
        if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof atob === 'function') {
          const bin = atob(b64);
          const buf = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
          const url = URL.createObjectURL(new Blob([buf], { type: 'image/webp' }));
          blobUrls.set(cacheKey, url);
          return url;
        }
        const dataUrl = `data:image/webp;base64,${b64}`;
        blobUrls.set(cacheKey, dataUrl);
        return dataUrl;
      }
    } catch {}
    assetDegraded = true;
    return null;
  }

  function resolvePortrait(personId, sectName) {
    const fallback = getSectPlaceholderDataUrl(sectName);
    const sectIdx = Math.max(0, SECTS.indexOf(sectName));
    const sectKey = `p${sectIdx}`;

    try {
      const custom = getStorage()?.getItem(`wx4.portrait.${personId}`);
      if (isValidPortraitUrl(custom)) {
        return {
          src: custom.trim(),
          fallback: getMobileArtUrl(sectKey) || fallback,
          placeholder: fallback,
          source: 'custom_local',
        };
      }
    } catch {}

    const bankUrl = getMobileArtUrl(sectKey);
    if (bankUrl) {
      return {
        src: bankUrl,
        fallback,
        placeholder: fallback,
        source: 'card_bank',
      };
    }

    return {
      src: fallback,
      fallback,
      placeholder: fallback,
      source: 'placeholder',
    };
  }

  function isAssetDegraded() {
    return assetDegraded;
  }

  /**
   * 针对同一聊天、同一楼层、同一激活分支逐源容错探测：
   * TavernHelper.getVariables 抛错时独立尝试 Mvu.getMvuData 与 mesObj.variables[swipe_id]，
   * 并严格校验完整度（complete / incomplete / invalid）。
   */
  async function probeMessageStatData(msgIndex, mesObj, th, mvu) {
    const errors = [];
    let incompleteCandidate = null;

    // 来源 1：TavernHelper.getVariables
    if (th && typeof th.getVariables === 'function') {
      try {
        const res = await th.getVariables({ type: 'message', message_id: msgIndex });
        const cls = classifyWenxianStatData(res?.stat_data);
        if (cls === 'complete') {
          return {
            kind: 'complete',
            statData: res.stat_data,
            rootVars: res,
            source: 'TavernHelper.getVariables',
            errors,
          };
        }
        if (cls === 'incomplete' && !incompleteCandidate) {
          incompleteCandidate = {
            kind: 'incomplete',
            statData: res.stat_data,
            source: 'TavernHelper.getVariables',
          };
        }
      } catch (e) {
        errors.push(`TavernHelper.getVariables: ${e?.message || String(e)}`);
      }
    }

    // 来源 2：Mvu.getMvuData（独立容错尝试）
    if (mvu && typeof mvu.getMvuData === 'function') {
      try {
        const res = await mvu.getMvuData({ type: 'message', message_id: msgIndex });
        const cls = classifyWenxianStatData(res?.stat_data);
        if (cls === 'complete') {
          return {
            kind: 'complete',
            statData: res.stat_data,
            rootVars: res,
            source: errors.length ? 'Mvu.getMvuData (助手异常后回退)' : 'Mvu.getMvuData',
            errors,
          };
        }
        if (cls === 'incomplete' && !incompleteCandidate) {
          incompleteCandidate = {
            kind: 'incomplete',
            statData: res.stat_data,
            source: errors.length ? 'Mvu.getMvuData (助手异常后回退)' : 'Mvu.getMvuData',
          };
        }
      } catch (e) {
        errors.push(`Mvu.getMvuData: ${e?.message || String(e)}`);
      }
    }

    // 来源 3：当前消息当前激活分支 chat[idx].variables[swipe_id]
    if (mesObj && Array.isArray(mesObj.variables)) {
      try {
        const sw = Number(mesObj.swipe_id ?? 0);
        const slot = mesObj.variables[sw];
        const cls = classifyWenxianStatData(slot?.stat_data);
        if (cls === 'complete') {
          return {
            kind: 'complete',
            statData: slot.stat_data,
            rootVars: slot,
            source: errors.length ? 'chat.variables[swipe_id] (助手异常后回退)' : 'chat.variables[swipe_id]',
            errors,
          };
        }
        if (cls === 'incomplete' && !incompleteCandidate) {
          incompleteCandidate = {
            kind: 'incomplete',
            statData: slot.stat_data,
            source: errors.length ? 'chat.variables[swipe_id] (助手异常后回退)' : 'chat.variables[swipe_id]',
          };
        }
      } catch (e) {
        errors.push(`chat.variables: ${e?.message || String(e)}`);
      }
    }

    if (incompleteCandidate) {
      return { ...incompleteCandidate, errors };
    }

    if (errors.length > 0) {
      return { kind: 'error', errors };
    }

    return null;
  }

  /**
   * 权威只读探测（支持系统消息过滤、残缺数据拦截、多源回退、同上下文并发合并与跨分支竞态丢弃）
   */
  async function readLatestState(opts = {}) {
    const ctxBefore = getStContext();
    const tokenBefore = captureToken(ctxBefore);
    const readKey = `${tokenBefore.charKey}|${tokenBefore.groupId}|${tokenBefore.chatId}|${tokenBefore.msgCount}|${tokenBefore.lastMsgId}|${tokenBefore.latestAiIdx}|${tokenBefore.swipeId}|${isHostGenerating() ? 1 : 0}`;
    if (!opts?.force && inFlightRead && inFlightRead.key === readKey) {
      return inFlightRead.promise;
    }

    const seq = ++requestSeq;
    const promise = _doReadLatestState(seq, ctxBefore, tokenBefore);
    inFlightRead = { key: readKey, promise };
    promise.finally(() => {
      if (inFlightRead && inFlightRead.promise === promise) {
        inFlightRead = null;
      }
    });
    return promise;
  }

  async function _doReadLatestState(seq, ctxBefore, tokenBefore) {

    if (!ctxBefore || !tokenBefore.charKey || tokenBefore.groupId) {
      if (pendingResend) {
        pendingResend = null;
        emitPendingResend();
      }
      return { status: 'inactive', stale: false, seq, token: tokenBefore };
    }

    // 上下文（含角色/聊天/楼层数/回复分支）变化时，立即作废旧分支遗留的待补发任务
    if (pendingResend && !tokensMatch(pendingResend.token, tokenBefore)) {
      pendingResend = null;
      emitPendingResend();
    }

    if (
      lastConfirmed &&
      (lastConfirmed.charKey !== tokenBefore.charKey ||
        lastConfirmed.chatId !== tokenBefore.chatId ||
        lastConfirmed.floorIndex >= tokenBefore.msgCount ||
        (lastConfirmed.floorIndex === tokenBefore.latestAiIdx &&
          lastConfirmed.swipeId !== tokenBefore.swipeId))
    ) {
      lastConfirmed = null;
    }

    const th = getTavernHelper();
    const mvu = getMvuApi();
    const chat = Array.isArray(ctxBefore.chat) ? ctxBefore.chat : [];

    if (isHostGenerating()) {
      const sameBranchSnapshot =
        lastConfirmed &&
        lastConfirmed.chatId === tokenBefore.chatId &&
        lastConfirmed.charKey === tokenBefore.charKey &&
        lastConfirmed.floorIndex < tokenBefore.msgCount
          ? {
              ...lastConfirmed.view,
              meta: {
                ...lastConfirmed.view.meta,
                isStaleGeneratingSnapshot: true,
              },
            }
          : null;
      return {
        status: 'generating',
        stale: false,
        seq,
        token: tokenBefore,
        view: sameBranchSnapshot,
        message: sameBranchSnapshot
          ? `等待本轮更新（暂示上一已确认楼层 #${sameBranchSnapshot.meta.floorIndex}，非本轮最终结果）`
          : '等待本轮更新…',
      };
    }

    const hasMessageVars = chat.some((m) => !m?.is_system && Array.isArray(m?.variables) && m.variables.length > 0);
    const hasReader =
      Boolean(th && typeof th.getVariables === 'function') ||
      Boolean(mvu && typeof mvu.getMvuData === 'function') ||
      hasMessageVars;

    if (!hasReader) {
      return {
        status: 'missing_helper',
        stale: false,
        seq,
        token: tokenBefore,
        message:
          '未检测到酒馆助手或 MVU 变量接口，无法读取当前聊天存档。请确认已启用「酒馆助手」扩展后点刷新重试。',
      };
    }

    try {
      const latestAiFloor = tokenBefore.latestAiIdx;
      const latestAiSwipe = latestAiFloor >= 0 ? Number(chat[latestAiFloor]?.swipe_id ?? 0) : 0;

      let found = null;
      let foundFloor = -1;
      let foundSwipe = 0;
      let incompleteHit = null;
      const allProbeErrors = [];

      let checkedAiFloors = 0;
      for (let idx = chat.length - 1; idx >= 0; idx--) {
        const mes = chat[idx];
        if (!mes || mes.is_system) continue; // 严格排除系统消息
        if (mes.is_user && idx !== 0) continue;
        // 长聊天保护：最多向上异步探测最近 5 个有效 AI 楼层 + 首楼 #0，避免几十上百楼逐层 IPC 卡死移动端
        if (checkedAiFloors >= 5 && idx !== 0) {
          idx = 1; // 下一轮 idx-- 直接检查首楼 #0
          continue;
        }
        checkedAiFloors += 1;

        const probed = await probeMessageStatData(idx, mes, th, mvu);

        const ctxNow = getStContext();
        const tokenNow = captureToken(ctxNow);
        if (seq !== requestSeq || !tokensMatch(tokenBefore, tokenNow)) {
          return { status: 'discarded', stale: true, seq, token: tokenNow };
        }

        if (!probed) continue;
        if (probed.errors?.length) allProbeErrors.push(...probed.errors);

        if (probed.kind === 'complete') {
          found = probed;
          foundFloor = idx;
          foundSwipe = Number(mes.swipe_id ?? 0);
          break;
        }
        if (probed.kind === 'incomplete' && !incompleteHit) {
          incompleteHit = { ...probed, floorIndex: idx, swipeId: Number(mes.swipe_id ?? 0) };
          // 如果最新有效 AI 楼层本身是残缺片段，直接停步报 incomplete，绝不误标 ready 或静默覆盖
          if (idx === latestAiFloor) break;
        }
      }

      if (!found && incompleteHit) {
        lastConfirmed = null;
        const partialView = normalizeStatDataForView(incompleteHit.statData, {
          floorIndex: incompleteHit.floorIndex,
          swipeId: incompleteHit.swipeId,
          targetFloor: latestAiFloor >= 0 ? latestAiFloor : incompleteHit.floorIndex,
          targetSwipe: latestAiFloor >= 0 ? latestAiSwipe : incompleteHit.swipeId,
          isIncomplete: true,
          source: incompleteHit.source,
          updatedAt: Date.now(),
        });
        return {
          status: 'incomplete',
          stale: false,
          seq,
          token: tokenBefore,
          view: partialView,
          rawStatData: safeClone(incompleteHit.statData),
          message: `楼层 #${incompleteHit.floorIndex}（来源：${incompleteHit.source}）仅检测到残缺存档片段，缺少核心字段，已自动锁定只读，绝不会用默认值覆盖原存档。`,
        };
      }

      if (!found) {
        lastConfirmed = null;
        if (allProbeErrors.length > 0) {
          return {
            status: 'read_error',
            stale: false,
            seq,
            token: tokenBefore,
            message: `读取存档失败（所有来源均不可用）：${allProbeErrors.join(' | ')}`,
          };
        }
        return {
          status: 'uninitialized',
          stale: false,
          seq,
          token: tokenBefore,
          message:
            '当前聊天尚未生成《红尘问仙录》有效存档（可能尚未完成开局设定或本楼变量尚未写入）。完成开局或等待本轮更新后点击刷新即可。',
        };
      }

      const isFallbackFloor = latestAiFloor >= 0 && foundFloor < latestAiFloor;
      const fallbackNotice = found.errors?.length ? `已自动回退至 ${found.source}` : '';

      const view = normalizeStatDataForView(found.statData, {
        floorIndex: foundFloor,
        swipeId: foundSwipe,
        targetFloor: latestAiFloor >= 0 ? latestAiFloor : foundFloor,
        targetSwipe: latestAiFloor >= 0 ? latestAiSwipe : foundSwipe,
        isFallbackFloor,
        source: found.source,
        fallbackNotice,
        isStaleGeneratingSnapshot: isFallbackFloor,
        updatedAt: Date.now(),
      });

      if (!view) {
        lastConfirmed = null;
        return {
          status: 'read_error',
          stale: false,
          seq,
          token: tokenBefore,
          message: '读到的存档结构不完整，已中止渲染以避免误显示。',
        };
      }

      const foundUiCache =
        found.rootVars && typeof found.rootVars.__hcx_ui_cache === 'object' && found.rootVars.__hcx_ui_cache
          ? safeClone(found.rootVars.__hcx_ui_cache)
          : null;
      rememberUiCache(tokenBefore.charKey, tokenBefore.chatId, foundFloor, foundSwipe, foundUiCache);
      if (!foundUiCache && foundFloor > 0 && !isFallbackFloor) {
        // 若 MVU 延续到新楼层只拷贝了 stat_data 未复制根级 __hcx_ui_cache，自动预热最近祖先楼层的前端缓存
        await prewarmAncestorUiCache(tokenBefore, foundFloor, th, mvu, chat);
      }

      if (isFallbackFloor) {
        lastConfirmed = null;
        return {
          status: 'awaiting_update',
          stale: false,
          seq,
          token: tokenBefore,
          view,
          rawStatData: safeClone(found.statData),
          rawUiCache: foundUiCache,
          message: `等待本轮更新：当前楼层 #${latestAiFloor}（分支 #${latestAiSwipe}）尚未写入变量，下方暂示更早楼层 #${foundFloor} 的历史数据以供对照，并非当前回复的最终结果。`,
        };
      }

      const nonSystemCount = chat.filter((m) => m && !m.is_system).length;
      const explicitInitFlag = found.statData?.主角?.开局已完成;
      const hostUserName = String(ctxBefore?.name1 ?? '').trim();
      const rawDaoName = String(found.statData?.主角?.道号 ?? '').trim();
      const hasTalentArr = Array.isArray(found.statData?.主角?.先天禀赋) && found.statData.主角.先天禀赋.length > 0;
      const hasStayPartner = Boolean(String(found.statData?.洞府?.主殿留宿 ?? '').trim());
      const hasLedger = Array.isArray(found.statData?.近期流水) && found.statData.近期流水.length > 0;
      const noPeopleAtAll = view.counts.companions === 0 && view.counts.acquaintances === 0;

      const isPlaceholderZero =
        foundFloor === 0 &&
        (explicitInitFlag === true
          ? false
          : explicitInitFlag === false
            ? noPeopleAtAll && !hasStayPartner && !hasLedger
            : nonSystemCount <= 1 &&
              noPeopleAtAll &&
              !hasStayPartner &&
              !hasLedger &&
              (rawDaoName === '{{user}}' ||
                rawDaoName === '' ||
                (Boolean(hostUserName) && rawDaoName === hostUserName) ||
                !hasTalentArr));

      if (isPlaceholderZero) {
        lastConfirmed = null;
        return {
          status: 'uninitialized',
          stale: false,
          seq,
          token: tokenBefore,
          view: null,
          rawStatData: safeClone(found.statData),
          rawUiCache: foundUiCache,
          floorIndex: 0,
          message:
            '尚未启程：当前新聊天还未完成「开局问仙卷」建档。请在首楼开局入口选择道号与同行红颜后启程，状态栏将自动同步你的真实命卷。',
        };
      }

      lastConfirmed = {
        charKey: tokenBefore.charKey,
        chatId: tokenBefore.chatId,
        floorIndex: foundFloor,
        swipeId: foundSwipe,
        view,
        rawStatData: safeClone(found.statData),
        rawUiCache: foundUiCache,
      };

      return {
        status: 'ready',
        stale: false,
        seq,
        token: tokenBefore,
        view,
        rawStatData: safeClone(found.statData),
        rawUiCache: foundUiCache,
        floorIndex: foundFloor,
        source: found.source,
      };
    } catch (err) {
      const ctxNow = getStContext();
      const tokenNow = captureToken(ctxNow);
      if (seq !== requestSeq || !tokensMatch(tokenBefore, tokenNow)) {
        return { status: 'discarded', stale: true, seq, token: tokenNow };
      }
      lastConfirmed = null;
      return {
        status: 'read_error',
        stale: false,
        seq,
        token: tokenNow,
        message: `读取存档失败：${err?.message || String(err)}`,
      };
    }
  }

  /**
   * 历史楼层定点只读探测（供内嵌历史正文面板读取所属楼层及当前激活分支的历史存档，绝不越界读取未来楼层）
   */
  async function readFloorState(targetFloor) {
    const ctx = getStContext();
    const token = captureToken(ctx);
    const f = Number(targetFloor);
    if (!ctx || !Array.isArray(ctx.chat) || !Number.isInteger(f) || f < 0 || f >= ctx.chat.length) {
      return { status: 'missing', floorIndex: f, swipeId: 0, rawStatData: null, rawUiCache: null };
    }
    const th = getTavernHelper();
    const mvu = getMvuApi();
    for (let idx = f; idx >= 0; idx--) {
      const mes = ctx.chat[idx];
      if (!mes || mes.is_system) continue;
      if (mes.is_user && idx !== 0) continue;
      const probed = await probeMessageStatData(idx, mes, th, mvu);
      if (probed && probed.kind === 'complete') {
        const sw = Number(mes.swipe_id ?? 0);
        const uiCache =
          probed.rootVars && typeof probed.rootVars.__hcx_ui_cache === 'object' && probed.rootVars.__hcx_ui_cache
            ? safeClone(probed.rootVars.__hcx_ui_cache)
            : null;
        if (uiCache) rememberUiCache(token.charKey, token.chatId, idx, sw, uiCache);
        return {
          status: 'ready',
          floorIndex: idx,
          requestedFloor: f,
          swipeId: sw,
          rawStatData: safeClone(probed.statData),
          rawUiCache: uiCache,
          source: probed.source,
          token,
        };
      }
      if (idx === f && probed && probed.kind === 'incomplete') {
        return {
          status: 'incomplete',
          floorIndex: idx,
          requestedFloor: f,
          swipeId: Number(mes.swipe_id ?? 0),
          rawStatData: safeClone(probed.statData),
          rawUiCache: null,
          source: probed.source,
          token,
        };
      }
    }
    return { status: 'missing', floorIndex: f, swipeId: Number(ctx.chat[f]?.swipe_id ?? 0), rawStatData: null, rawUiCache: null, token };
  }

  /**
   * 按聊天+分支串行化执行写操作：
   * - 仅允许配套精简卡（companion_v2）写入，旧卡和手动绑定普通卡直接拦截
   * - 同一操作签名（opKey 或 label+mutator）在途并发或短窗双击直接拦截，杜绝重复扣费/重抽
   * - 写前重读最新楼层并校验角色/聊天/楼层/分支/非生成中/非残缺/非旧楼
   * - 保留变量根对象中的无关字段，禁止旧快照回填
   */
  async function executeSerializedWrite(
    mutator,
    {
      floorIndex = null,
      expectedSwipeId = null,
      expectedCharKey = null,
      expectedChatId = null,
      allowOpeningFloor0 = false,
      label = '更新存档',
      opKey = '',
      dedupeMs = 400,
    } = {}
  ) {
    const cardInfo = identifyTargetCard(getStContext(), readManualBindings());
    if (!cardInfo.matched || !cardInfo.writable) {
      throw new Error('当前角色卡处于只读保护模式（仅配套精简卡支持扩展写档，旧独立卡与手动绑定卡禁止双端写入）。');
    }
    if (isHostGenerating()) {
      throw new Error('回复正在生成中，已暂停写档以避免覆盖。');
    }

    const tokenStart = captureToken();
    if (expectedCharKey && expectedCharKey !== tokenStart.charKey) {
      throw new Error('角色已切换，已拦截过期写入。');
    }
    if (expectedChatId && expectedChatId !== tokenStart.chatId) {
      throw new Error('聊天会话已切换，已拦截过期写入。');
    }
    if (floorIndex !== null && floorIndex !== undefined && Number(floorIndex) !== tokenStart.latestAiIdx) {
      throw new Error(`历史楼层 #${floorIndex} 仅作当时记录查看，不能改写当前楼层 #${tokenStart.latestAiIdx} 的进度。`);
    }
    if (expectedSwipeId !== null && expectedSwipeId !== undefined && Number(expectedSwipeId) !== Number(tokenStart.swipeId)) {
      throw new Error(`回复分支已切换（绑定分支 #${expectedSwipeId} ≠ 当前分支 #${tokenStart.swipeId}），已拦截过期写入。`);
    }
    const queueKey = `${tokenStart.charKey}::${tokenStart.chatId}::${tokenStart.latestAiIdx}:${tokenStart.swipeId}`;
    const derivedKey = opKey
      ? `op:${hashOpString(opKey)}`
      : `fn:${hashOpString(`${label}::${String(mutator || '').replace(/\s+/g, ' ')}`)}`;
    const dedupeSig = `${queueKey}::${derivedKey}`;

    // 防线 1：同签名操作正在执行中 -> 直接拦截并发重复提交（不再排队重复执行）
    if (inFlightWriteSigs.has(dedupeSig)) {
      throw new Error(`操作「${label}」正在处理中，已拦截重复提交，避免重复扣费。`);
    }

    // 防线 2：刚完成后的防双击短窗 -> 同一楼层同一分支短时间内重复提交同签名操作直接拦截
    if (dedupeMs > 0) {
      const prevRec = recentWriteHistory.get(dedupeSig);
      if (
        prevRec &&
        Date.now() - prevRec.at < dedupeMs &&
        prevRec.floorIndex === tokenStart.latestAiIdx &&
        prevRec.swipeId === tokenStart.swipeId
      ) {
        throw new Error(`操作「${label}」刚刚已完成，已拦截重复点击。`);
      }
    }

    inFlightWriteSigs.add(dedupeSig);
    const prev = writeQueues.get(queueKey) || Promise.resolve();

    let result;
    const task = prev
      .catch(() => {})
      .then(async () => {
        const tokenNow = captureToken();
        if (!tokensMatch(tokenStart, tokenNow)) {
          throw new Error('聊天或回复分支已切换，本次写入已中止。');
        }
        if (isHostGenerating()) {
          throw new Error('回复正在生成中，本次写入已中止。');
        }

        const targetFloor = tokenNow.latestAiIdx;
        if (targetFloor < 0) {
          throw new Error('未找到可写入的有效楼层。');
        }
        if (floorIndex !== null && floorIndex !== undefined && Number(floorIndex) !== targetFloor) {
          throw new Error(`历史楼层 #${floorIndex} 仅作当时记录查看，不能改写当前楼层 #${targetFloor} 的进度。`);
        }
        if (expectedSwipeId !== null && expectedSwipeId !== undefined && Number(expectedSwipeId) !== Number(tokenNow.swipeId)) {
          throw new Error(`回复分支已切换（绑定分支 #${expectedSwipeId} ≠ 当前分支 #${tokenNow.swipeId}），本次写入已中止。`);
        }

        const latest = await readLatestState({ force: true });
        if (latest.stale || latest.status === 'discarded') {
          throw new Error('上下文已变化，已放弃过期写入。');
        }
        if (isHostGenerating()) {
          throw new Error('写档前检测到回复开始生成，本次写入已中止。');
        }
        const okToWrite =
          latest.status === 'ready' ||
          (allowOpeningFloor0 && latest.status === 'uninitialized' && targetFloor === 0 && latest.rawStatData);
        if (!okToWrite) {
          throw new Error(latest.message || `当前状态（${latest.status}）不允许写档。`);
        }

        const th = getTavernHelper();
        if (!th || typeof th.updateVariablesWith !== 'function') {
          throw new Error('未检测到酒馆助手 updateVariablesWith 接口，无法写入存档。');
        }

        const scope = { type: 'message', message_id: targetFloor };
        let writtenStatData = null;
        let writtenUiCache = undefined;

        await th.updateVariablesWith((rootVars) => {
          const recheck = captureToken();
          if (!tokensMatch(tokenStart, recheck)) {
            throw new Error('提交瞬间检测到聊天/分支切换，已取消写入。');
          }
          if (isHostGenerating()) {
            throw new Error('提交瞬间检测到回复开始生成，已中止本次写档与扣费，避免与 AI 更新冲突。');
          }
          const baseRoot = rootVars && typeof rootVars === 'object' ? safeClone(rootVars) : {};
          const curStat = baseRoot.stat_data;
          const cls = classifyWenxianStatData(curStat);
          if (cls !== 'complete') {
            throw new Error('当前楼层存档不完整，已拒绝写入以防覆盖原数据。');
          }
          const draft = safeClone(curStat);
          const ret = mutator(draft, baseRoot);
          if (ret && typeof ret === 'object' && ret.__hcx_root_patch === true) {
            writtenStatData = ret.stat_data && typeof ret.stat_data === 'object' ? ret.stat_data : draft;
            writtenUiCache = ret.__hcx_ui_cache;
            const nextRoot = {
              ...baseRoot,
              stat_data: writtenStatData,
            };
            if (writtenUiCache !== undefined) {
              nextRoot.__hcx_ui_cache = writtenUiCache;
            }
            return nextRoot;
          }
          writtenStatData = ret && typeof ret === 'object' ? ret : draft;
          return {
            ...baseRoot,
            stat_data: writtenStatData,
          };
        }, scope);

        if (writtenUiCache !== undefined) {
          rememberUiCache(tokenNow.charKey, tokenNow.chatId, targetFloor, tokenNow.swipeId, writtenUiCache);
        }

        if (dedupeMs > 0) {
          recentWriteHistory.set(dedupeSig, {
            at: Date.now(),
            floorIndex: targetFloor,
            swipeId: tokenNow.swipeId,
          });
        }

        const verify = await readLatestState({ force: true });
        result = {
          ok: true,
          label,
          floorIndex: targetFloor,
          statData: writtenStatData,
          latest: verify,
        };
      });

    writeQueues.set(queueKey, task);
    try {
      await task;
      return result;
    } finally {
      inFlightWriteSigs.delete(dedupeSig);
      if (writeQueues.get(queueKey) === task) {
        writeQueues.delete(queueKey);
      }
    }
  }

  /**
   * 发送剧情消息（v2.0.12 三态确认版）：
   * 1. 严禁使用 latestAiIdx 判断玩家消息是否发送成功。
   * 2. 分别确认：变量写入(由调用方或前序事务完成)、玩家消息实际新增(chat 新增 is_user 消息)、AI 开始生成(事件/生成态/新增 AI 楼层)。
   * 3. 发送接口正常返回但聊天中未新增对应玩家消息（静默失败）时，必须进入待确认/待补发状态，并持久化保存开局原文。
   * 4. 补发前强制检查是否已存在对应玩家消息，杜绝重复发送、重复建档或重新抽取。
   */
  async function executeSend(
    rawText,
    {
      label = '发送行动',
      afterWriteSummary = '',
      floorIndex = null,
      expectedSwipeId = null,
      expectedCharKey = null,
      expectedChatId = null,
      isOpening = false,
      checkDuplicateUserMsg = false,
      confirmWaitMs = 420,
    } = {}
  ) {
    const cardInfo = identifyTargetCard(getStContext(), readManualBindings());
    if (!cardInfo.matched || !cardInfo.writable) {
      throw new Error('当前角色卡处于只读保护模式，扩展不发送消息。');
    }
    if (isHostGenerating()) {
      throw new Error('回复正在生成中，暂不发送新行动。');
    }

    const ctxBefore = getStContext();
    const tokenNow = captureToken(ctxBefore);
    if (expectedCharKey && expectedCharKey !== tokenNow.charKey) {
      throw new Error('角色已切换，已取消过期发送。');
    }
    if (expectedChatId && expectedChatId !== tokenNow.chatId) {
      throw new Error('聊天会话已切换，已取消过期发送。');
    }
    if (floorIndex !== null && floorIndex !== undefined && Number(floorIndex) !== tokenNow.latestAiIdx) {
      throw new Error(`历史楼层 #${floorIndex} 不可触发改写当前进度的行动发送。`);
    }
    if (expectedSwipeId !== null && expectedSwipeId !== undefined && Number(expectedSwipeId) !== Number(tokenNow.swipeId)) {
      throw new Error(`回复分支已切换（绑定分支 #${expectedSwipeId} ≠ 当前分支 #${tokenNow.swipeId}），已取消过期发送。`);
    }

    // 等待本轮变量更新（新分支未写档 / 生成中 / 残缺 / 读档异常）时，统一锁定所有推进剧情的发送行动
    const latest = await readLatestState({ force: true });
    if (latest.stale || latest.status === 'discarded') {
      throw new Error('聊天或回复分支已变化，已取消本次发送。');
    }
    if (isHostGenerating() || latest.status === 'generating' || latest.status === 'awaiting_update') {
      throw new Error('当前正在等待本轮变量更新，已暂停发送会推进剧情的行动，请待更新完成或刷新后再试。');
    }
    if (latest.status !== 'ready') {
      throw new Error(latest.message || `当前状态（${latest.status}）尚未就绪，暂不发送推进剧情的行动。`);
    }
    if (!tokensMatch(tokenNow, captureToken())) {
      throw new Error('发送前检测到聊天或回复分支已切换，已取消本次发送。');
    }

    const text = sanitizeSlashText(rawText).trim();
    if (!text) throw new Error('行动内容为空，未发送。');

    // 发送前防重检测：开局或显式防重场景下，如果聊天中已经存在对应玩家消息，禁止重复发送
    const chatBefore = Array.isArray(ctxBefore?.chat) ? ctxBefore.chat : [];
    if (isOpening || checkDuplicateUserMsg) {
      const existingUserMsg = findMatchingUserMessage(chatBefore, text, 0);
      if (existingUserMsg || (isOpening && tokenNow.userMsgCount > 0)) {
        const userIdx = existingUserMsg ? existingUserMsg.index : chatBefore.findIndex((m) => m && !m.is_system && m.is_user);
        const hasAiAfter =
          userIdx >= 0 && chatBefore.slice(userIdx + 1).some((m) => m && !m.is_system && !m.is_user);
        const aiStarted = Boolean(isHostGenerating() || hasAiAfter);
        if (isOpening) clearPendingOpening();
        if (pendingResend && pendingResend.text === text) {
          pendingResend = null;
          emitPendingResend();
        }
        return {
          ok: true,
          alreadySent: true,
          status: aiStarted ? 'sent_and_generating' : 'user_sent_ai_idle',
          written: true,
          userMessageAdded: true,
          aiStarted,
          text,
          message: aiStarted
            ? '检测到聊天中已存在对应玩家消息且 AI 已响应，已自动跳过重复发送。'
            : '检测到聊天中已存在对应玩家消息，无需重复发送；若 AI 未回复，请直接点击重新生成。',
        };
      }
    }

    if (sendingTextInFlight === text) {
      throw new Error('相同消息正在发送中，已拦截重复发送。');
    }

    const th = getTavernHelper();
    const hostWin = getHost();
    const slash = th?.triggerSlash || hostWin?.triggerSlash;

    const beforeLen = chatBefore.length;
    const beforeUserCount = tokenNow.userMsgCount;
    const beforeAiCount = tokenNow.aiMsgCount;
    const openingKey = isOpening ? getOpeningKey(tokenNow) : '';

    // 监听短窗内的 AI 生成开始 / 回复收到信号（严禁仅凭 latestAiIdx 判断玩家消息；屏蔽注册瞬间同步回放事件）
    let aiEventObserved = false;
    let aiListenerArmed = false;
    const tempUnsubs = [];
    const cleanupTempListeners = () => {
      aiListenerArmed = false;
      while (tempUnsubs.length) {
        const fn = tempUnsubs.pop();
        try { fn(); } catch {}
      }
    };
    try {
      const es = ctxBefore?.eventSource;
      const et = ctxBefore?.eventTypes || ctxBefore?.event_types || {};
      if (es && typeof es.on === 'function') {
        const onAi = () => {
          if (!aiListenerArmed) return;
          aiEventObserved = true;
        };
        for (const ev of [
          et.GENERATION_STARTED || 'generation_started',
          et.GENERATION_ENDED || 'generation_ended',
          et.MESSAGE_RECEIVED || 'message_received',
        ]) {
          es.on(ev, onAi);
          tempUnsubs.push(() => {
            try {
              if (typeof es.removeListener === 'function') es.removeListener(ev, onAi);
              else if (typeof es.off === 'function') es.off(ev, onAi);
            } catch {}
          });
        }
        aiListenerArmed = true;
      }
    } catch {
      cleanupTempListeners();
    }

    const inspectAfterSend = () => {
      const ctxNow = getStContext();
      const chatNow = Array.isArray(ctxNow?.chat) ? ctxNow.chat : [];
      const tkNow = captureToken(ctxNow);
      const matchedNew = findMatchingUserMessage(chatNow, text, beforeLen);
      const matchedAny = matchedNew || (tkNow.userMsgCount > beforeUserCount ? findMatchingUserMessage(chatNow, text, 0) : null);
      const userMessageAdded = Boolean(matchedAny || tkNow.userMsgCount > beforeUserCount);

      let hasAiAfterUser = tkNow.aiMsgCount > beforeAiCount;
      if (!hasAiAfterUser && matchedAny) {
        hasAiAfterUser = chatNow
          .slice(matchedAny.index + 1)
          .some((m) => m && !m.is_system && !m.is_user);
      }
      const aiStarted = Boolean(userMessageAdded && (aiEventObserved || isHostGenerating() || hasAiAfterUser));
      return { userMessageAdded, aiStarted, userMsgIndex: matchedAny?.index ?? -1, lastMsgId: tkNow.lastMsgId };
    };

    const persistPendingFailure = (statusCode, errMsg) => {
      const summary =
        afterWriteSummary ||
        (isOpening
          ? '第 0 楼开局建档已完成，但开局消息尚未确认进入聊天。请点「仅补发开局消息」或复制开局文字手动发送，切勿重复建档或重抽。'
          : '变量变更已完成，仅消息发送未确认。请使用「仅补发消息」，切勿重复执行扣费或抽取。');

      if (isOpening) {
        const existingOpen = readPendingOpeningMap()[openingKey] || {};
        savePendingOpening({
          ...existingOpen,
          text,
          summary,
          status: statusCode,
          error: errMsg,
        });
      }

      pendingResend = {
        id: `resend_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        text,
        label,
        summary,
        token: tokenNow,
        error: errMsg,
        status: statusCode,
        isOpening: Boolean(isOpening),
        openingKey,
        createdAt: Date.now(),
      };
      emitPendingResend();
      return pendingResend;
    };

    sendingTextInFlight = text;
    try {
      if (isHostGenerating()) {
        throw new Error('发送瞬间检测到回复开始生成，已中止本次发送。');
      }
      if (typeof slash !== 'function') {
        throw new Error('未检测到酒馆助手 triggerSlash 接口');
      }
      await slash('/send ' + text + '|/trigger');

      // 短窗口轮询确认（不依赖 latestAiIdx）：等待最多 confirmWaitMs 核实玩家消息是否真的进入 chat，以及 AI 是否开始生成
      let obs = inspectAfterSend();
      const maxSteps = Math.max(1, Math.min(6, Math.ceil((Number(confirmWaitMs) || 0) / 80)));
      for (let step = 0; step < maxSteps && (!obs.userMessageAdded || !obs.aiStarted); step++) {
        await new Promise((r) => setTimeout(r, 75));
        obs = inspectAfterSend();
      }

      if (!obs.userMessageAdded) {
        // 关键修复：发送接口正常返回但聊天中没有新增玩家消息（静默失败）-> 必须进入待确认/待补发状态！
        const errMsg = '发送接口已返回，但聊天中未检测到新增玩家消息（可能静默失败）。请核对聊天记录，如确实未出现玩家消息，可点「仅补发开局消息」或复制文字手动发送。';
        const pend = persistPendingFailure('pending_confirm', errMsg);
        return {
          ok: false,
          status: 'pending_confirm',
          sendSilentFailed: true,
          written: true,
          userMessageAdded: false,
          aiStarted: false,
          pendingResend: pend,
          text,
          error: errMsg,
        };
      }

      // 玩家消息已真实写入聊天 -> 立即清除待补发状态，严禁玩家误点重复发送
      if (isOpening) clearPendingOpening(openingKey);
      if (pendingResend && pendingResend.text === text) {
        pendingResend = null;
        emitPendingResend();
      }

      if (!obs.aiStarted) {
        return {
          ok: true,
          status: 'user_sent_ai_idle',
          written: true,
          userMessageAdded: true,
          aiStarted: false,
          userMsgIndex: obs.userMsgIndex,
          text,
          message: '已建档且玩家消息已进入聊天，但尚未检测到 AI 开始回复。请勿重复发送开局文字，可直接点击酒馆的重新生成/触发回复。',
        };
      }

      return {
        ok: true,
        status: 'sent_and_generating',
        written: true,
        userMessageAdded: true,
        aiStarted: true,
        userMsgIndex: obs.userMsgIndex,
        text,
        message: '已建档、玩家消息已发送且 AI 已开始生成首幕。',
      };
    } catch (err) {
      // 即使报错，也先复查一次是否其实已经写入了玩家消息，避免误导重复发送
      const afterErr = inspectAfterSend();
      if (afterErr.userMessageAdded) {
        if (isOpening) clearPendingOpening(openingKey);
        if (pendingResend && pendingResend.text === text) {
          pendingResend = null;
          emitPendingResend();
        }
        return {
          ok: true,
          status: afterErr.aiStarted ? 'sent_and_generating' : 'user_sent_ai_idle',
          written: true,
          userMessageAdded: true,
          aiStarted: afterErr.aiStarted,
          userMsgIndex: afterErr.userMsgIndex,
          text,
          message: afterErr.aiStarted
            ? '玩家消息已写入聊天且 AI 已开始响应。'
            : '玩家消息已写入聊天，仅触发回复时报错。请勿重复发送，直接点击重新生成回复即可。',
        };
      }

      const errMsg = err?.message || String(err);
      const pend = persistPendingFailure('send_error', errMsg);
      return {
        ok: false,
        status: 'send_error',
        sendFailed: true,
        written: true,
        userMessageAdded: false,
        aiStarted: false,
        pendingResend: pend,
        text,
        error: errMsg,
      };
    } finally {
      cleanupTempListeners();
      if (sendingTextInFlight === text) sendingTextInFlight = null;
    }
  }

  /**
   * 仅补发上一次失败的消息：
   * - 补发前先检查聊天是否已有对应玩家消息，有则直接拦停防重复发送
   * - 完整校验角色、聊天、楼层数与回复分支（tokensMatch），切换分支后直接拒绝并作废旧待补发
   * - 生成中直接拒绝
   * - 带独占并发锁 resendingInFlight，连续并发调用两次绝不会发两条重复消息
   * - 绝不重跑任何变量写入或扣费逻辑
   */
  async function resendPending() {
    if (resendingInFlight) {
      throw new Error('补发请求正在执行中，已拦截重复发送。');
    }
    if (isHostGenerating()) {
      throw new Error('回复正在生成中，暂不补发消息。');
    }
    if (!pendingResend) {
      const po = getPendingOpening();
      if (po) return resendPendingOpening();
      return { ok: false, reason: 'no_pending' };
    }

    const snap = pendingResend;
    const tokenNow = captureToken();
    if (!tokensMatch(snap.token, tokenNow)) {
      if (snap.isOpening && snap.charKey === tokenNow.charKey && snap.chatId === tokenNow.chatId) {
        return resendPendingOpening();
      }
      pendingResend = null;
      emitPendingResend();
      throw new Error('检测到角色、聊天、楼层或回复分支已切换，已作废旧分支待补发消息，防止错发到新分支。');
    }

    resendingInFlight = true;
    try {
      const res = await executeSend(snap.text, {
        label: `${snap.label}（仅补发）`,
        afterWriteSummary: snap.summary,
        isOpening: Boolean(snap.isOpening),
        checkDuplicateUserMsg: true,
      });
      if (res.ok) {
        pendingResend = null;
        emitPendingResend();
      }
      return res;
    } finally {
      resendingInFlight = false;
    }
  }

  /**
   * 仅补发开局消息（支持关闭重进后从 localStorage 或旧存档恢复）：
   * - 严禁重跑第 0 楼建档写入或重新抽取先天禀赋
   * - 补发前先检查聊天是否已有对应玩家消息
   * - 独占并发锁防连点重复发
   */
  async function resendPendingOpening() {
    if (resendingInFlight) {
      throw new Error('开局补发正在执行中，已拦截重复点击。');
    }
    if (isHostGenerating()) {
      throw new Error('回复正在生成中，暂不补发开局消息。');
    }
    resendingInFlight = true;
    try {
      const latest = await readLatestState({ force: true });
      const po = getPendingOpening(latest?.rawStatData || null);
      if (!po || !po.text) {
        const st = getOpeningSendStatus(latest?.rawStatData || null);
        if (st.userMessageAdded) {
          return {
            ok: true,
            alreadySent: true,
            status: st.aiStarted ? 'sent_and_generating' : 'user_sent_ai_idle',
            written: st.written,
            userMessageAdded: true,
            aiStarted: st.aiStarted,
            message: '检测到聊天中已存在开局玩家消息，已跳过重复发送。',
          };
        }
        return { ok: false, reason: 'no_pending_opening', error: '当前聊天没有待补发的开局消息。' };
      }

      const res = await executeSend(po.text, {
        label: '开局问仙卷（仅补发开局消息）',
        afterWriteSummary: po.summary,
        floorIndex: 0,
        isOpening: true,
        checkDuplicateUserMsg: true,
      });
      return res;
    } finally {
      resendingInFlight = false;
    }
  }

  function clearPendingResend() {
    pendingResend = null;
    emitPendingResend();
  }

  function onPendingResendChange(fn) {
    resendListeners.add(fn);
    return () => resendListeners.delete(fn);
  }

  /**
   * 删楼/截断楼层后的抽卡草稿即时清理：
   * 清除当前角色+聊天中所有楼层号 >= 当前聊天长度（已被删除）的 wx4.gachaDraft.* 孤儿草稿，
   * 防止删楼回档重推到相同楼层号时旧草稿复活。
   */
  function purgeDeletedFloorGachaDrafts() {
    let removed = 0;
    try {
      const h = getHost();
      const ls = h?.localStorage;
      if (!ls || typeof ls.length !== 'number') return 0;
      const ctx = getStContext();
      const tk = captureToken(ctx);
      if (!tk.charKey || !tk.chatId) return 0;
      const chatLen = Array.isArray(ctx?.chat) ? ctx.chat.length : 0;
      const prefix = `wx4.gachaDraft.${tk.charKey}::${tk.chatId}::`;
      const toRemove = [];
      for (let i = 0; i < ls.length; i++) {
        const k = ls.key(i);
        if (!k || !k.startsWith(prefix)) continue;
        const rest = k.slice(prefix.length);
        const parts = rest.split('::');
        const fl = Number(parts[0]);
        if (!Number.isInteger(fl) || fl < 0 || fl >= chatLen) {
          toRemove.push(k);
        }
      }
      for (const k of toRemove) {
        try {
          ls.removeItem(k);
          removed += 1;
        } catch {}
      }
    } catch {}
    return removed;
  }

  return {
    getStContext,
    getTavernHelper,
    getMvuApi,
    getCharacterKey: () => getCharacterKey(getStContext()),
    identifyCurrentCard: () => identifyTargetCard(getStContext(), readManualBindings()),
    readManualBindings,
    toggleManualBindingForCurrent,
    readPrefs,
    writePrefs,
    captureToken,
    sameRealmReply(token,text) {
      const ctx = getStContext(), current = captureToken(ctx);
      const msg = ctx?.chat?.[current.latestAiIdx];
      return !isHostGenerating() && tokensMatch(token,current) && current.lastMsgId===current.latestAiIdx &&
        !!msg && !msg.is_user && !msg.is_system && msg.mes===text;
    },
    storyMode() {
      const ctx=getStContext();
      if (!ctx?.chat?.length) return null;
      const confirmed=lastConfirmed && lastConfirmed.chatId===getChatId(ctx) && lastConfirmed.charKey===getCharacterKey(ctx)
        ? lastConfirmed.rawStatData?.主角?.姓名模式 : null;
      const mode=confirmed || readFloor0StatDataSync(ctx)?.主角?.姓名模式;
      return ['原名','仙侠名'].includes(mode) ? mode : '双名';
    },
    resetChatCache,
    setGenerating,
    readLatestState,
    readFloorState,
    readFloorUiCache,
    executeSerializedWrite,
    executeSend,
    resendPending,
    savePendingOpening,
    getPendingOpening,
    clearPendingOpening,
    resendPendingOpening,
    getOpeningSendStatus,
    getPendingResend: () => pendingResend,
    clearPendingResend,
    onPendingResendChange,
    purgeDeletedFloorGachaDrafts,
    resolvePortrait,
    getMobileArtUrl,
    isAssetDegraded,
    revokeAssetUrls,
  };
}
