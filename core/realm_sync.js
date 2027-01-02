// Same canonical roster as opening/status. Only an exact, unique identity may be repaired.
const roster = [
  ["star_liuyifei","刘亦菲","柳亦霏"],
  ["star_liushishi","刘诗诗","刘诗漪"],
  ["star_gaoyuanyuan","高圆圆","高沅芷"],
  ["star_chenduling","陈都灵","沈都灵"],
  ["star_zhangjingyi","张婧仪","张静漪"],
  ["star_wangchuran","王楚然","王楚岚"],
  ["star_liyitong","李一桐","李弈桐"],
  ["star_maoxiaotong","毛晓彤","花晓彤"],
  ["star_yoona","林允儿","林允汐"],
  ["star_irene","裴珠泫","裴珠玄"],
  ["star_jisoo","金智秀","金知岫"],
  ["star_yangmi","杨幂","涂山幂"],
  ["star_dilireba","迪丽热巴","焰罗·狄璃"],
  ["star_gulinazha","古力娜扎","古月·璃"],
  ["star_tongliya","佟丽娅","佟霓雅"],
  ["star_tianxiwei","田曦薇","玄曦薇"],
  ["star_jujingyi","鞠婧祎","鞠静漪"],
  ["star_yangchaoyue","杨超越","杨昭悦"],
  ["star_bailu","白鹿","白露华"],
  ["star_zhaoqing","赵晴","赵晴烟"],
  ["star_nayeon","林娜琏","林月琏"],
  ["star_yuqi","宋雨琦","宋羽琦"],
  ["star_shuhua","叶舒华","叶疏华"],
  ["star_fanbingbing","范冰冰","范凝冰"],
  ["star_zhaoliying","赵丽颖","赵凛颖"],
  ["star_zhangyuqi","张雨绮","张语绮"],
  ["star_liuyan","柳岩","柳烟"],
  ["star_nini","倪妮","倪裳"],
  ["star_zhongchuxi","钟楚曦","钟赤曦"],
  ["star_zhouye","周也","周夜"],
  ["star_karina","柳智敏","柳知溟"],
  ["star_jennie","金珍妮","金甄霓"],
  ["star_hyuna","金泫雅","金玄雅"],
  ["star_tangyan","唐嫣","唐紫萱"],
  ["star_wonyoung","张元英","张元缨"],
  ["star_yujin","安宥真","安宥臻"],
  ["star_winter","金旼炡","金明筝"],
  ["star_ningyizhuo","宁艺卓","宁意灼"],
  ["star_iu","李知恩","李知音"],
  ["star_tzuyu","周子瑜","周紫瑜"],
  ["star_sullyoon","薛仑娥","薛月娥"],
  ["star_yangying","杨颖","杨盈袖"],
  ["star_kongxueer","孔雪儿","孔雪霓"],
  ["star_liutao","刘涛","刘韬月"],
  ["star_qinlan","秦岚","秦清岚"],
  ["star_jiangshuying","江疏影","姜疏影"],
  ["star_guanxiaotong","关晓彤","关晓桐"],
  ["star_sunqian","孙千","孙千刃"],
  ["star_jinchen","金晨","金辰汐"],
  ["star_wangyuwen","王玉雯","王妤炆"],
  ["star_liuhaocun","刘浩存","刘皓岑"],
  ["star_sana","凑崎纱夏","樱崎纱夏"],
  ["star_mina","名井南","明井南"],
  ["star_momo","平井桃","绯井桃"]
];
export const plateNames = Object.fromEntries(roster.map(([,n,x])=>[n,x]));
const aliases = new Map();
for (const [id,n,x] of roster) {
  for (const key of [id,n,x,x+' · '+n,x+'（'+n+'）']) aliases.set(key,id);
}
const steps = ["炼气一层","炼气二层","炼气三层","炼气四层","炼气五层","炼气六层","炼气七层","炼气八层","炼气九层","筑基初期","筑基中期","筑基后期","筑基圆满","金丹初期","金丹中期","金丹后期","金丹圆满","元婴初期","元婴中期","元婴后期","元婴圆满","化神初期","化神中期","化神后期","化神圆满","炼虚初期","炼虚中期","炼虚后期","炼虚圆满","合体初期","合体中期","合体后期","合体圆满","大乘初期","大乘中期","大乘后期","大乘圆满","渡劫初期","渡劫中期","渡劫后期","渡劫圆满"];

export function realmCorrections(text, stat) {
  if (!stat?.主角?.开局已完成 || !stat.人脉 || typeof text !== 'string') return [];
  const visible = text.replace(/<(think|thinking|details|UpdateVariable|JSONPatch|pre|code)\b[^>]*>[\s\S]*?<\/\1\s*>|\x60{3}[\s\S]*?\x60{3}|<!--[\s\S]*?-->/gi,'');
  const people = Object.entries(stat.人脉);
  const changes = new Map();
  for (const match of visible.matchAll(/<wenxian_break\s*>([^<>]{1,4000})<\/wenxian_break\s*>/gi)) {
    const fields = match[1].split('｜').map(v=>v.trim());
    if (fields.length !== 5 || fields.some(v=>!v)) continue;
    const [who,from,to] = fields;
    if (['主角','宿主','本人','我','道友',stat.主角.道号].includes(who)) continue;
    const canonical = aliases.get(who);
    const hits = people.filter(([id,p]) => p?.姓名 && (p.姓名===who ||
      (canonical && (id===canonical || aliases.get(p.姓名)===canonical))));
    if (hits.length !== 1) continue;
    const [id,p] = hits[0];
    if (canonical && (aliases.get(p.姓名)!==canonical || (id.startsWith('star_') && id!==canonical))) continue;
    if (changes.has(id) || steps.indexOf(from)<0 || steps.indexOf(to)<=steps.indexOf(from) || p.境界!==from) {
      changes.set(id,null);
      continue;
    }
    changes.set(id,{id,from,to});
  }
  return [...changes.values()].filter(Boolean);
}

// Standalone for srcdoc too. Never feed rendered text back into chat or action payloads.
export function storyNames(names) {
  const original = new Map(), fantasy = new Map(), edits = new WeakMap();
  for (const [n,x] of Object.entries(names)) {
    const keys = [n,x,x+'（'+n+'）',x+' · '+n,n+'（'+x+'）'];
    if (x.includes('·')) for (const sep of ['','•','・']) keys.push(x.replace('·',sep));
    for (const key of keys) { original.set(key,n); fantasy.set(key,x); }
  }
  // Match existing aliases first (赵晴烟, 孙千刃) so repeated scans cannot append suffixes.
  const pattern = new RegExp([...original.keys()].sort((a,b)=>b.length-a.length)
    .map(k=>k.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&')).join('|'),'g');
  function format(s,mode) {
    const table = mode==='原名' ? original : fantasy;
    return String(s).replace(pattern,k=>table.get(k));
  }
  function paint(root,mode) {
    if (!root) return;
    const walker=root.ownerDocument.createTreeWalker(root,4);
    for (let node=walker.nextNode();node;node=walker.nextNode()) {
      const prev=edits.get(node);
      if (!prev && !mode) continue;
      const raw=prev && prev.shown===node.data ? prev.raw : node.data;
      pattern.lastIndex=0; if (!prev && !pattern.test(raw)) continue;
      if (node.parentElement?.closest('script,style,textarea,select,code,pre,[contenteditable=true],[data-hcx-kind="opening"],[data-hcx-kind="status"],.mes_edit_textarea')) continue;
      const shown=mode ? format(raw,mode) : raw;
      if (shown!==node.data) node.data=shown;
      if (shown===raw) edits.delete(node);
      else edits.set(node,{raw,shown});
    }
  }
  return {format,paint};
}
