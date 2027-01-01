/* 知练 CoachMind v3.0 全动作库：10 大动作模式、搜索筛选、自定义动作、
   One-Euro 滤波、3D/2D 关节角、遮挡过滤、杠铃轨迹、四层评判、AI 证据包。
   纯计算，不碰界面。日期一律用 COACH.ymd / COACH.parseYmd。
   阈值是经验值，需教练审核。2D/3D 角度只作训练参考，不作医疗诊断。 */
(function (root) {
  "use strict";
  const C = typeof module !== "undefined" && module.exports ? require("./coach.js") : root.COACH;
  const F = typeof module !== "undefined" && module.exports ? (() => { try { return require("./fitness.js"); } catch (e) { return null; } })() : root.FITNESS;
  const M = typeof module !== "undefined" && module.exports ? (() => { try { return require("./method.js"); } catch (e) { return null; } })() : root.METHOD;
  const isF = Number.isFinite;
  const r1 = v => Math.round(v * 10) / 10, r0 = v => Math.round(v);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const DEG = 180 / Math.PI;
  const ymd = d => (C && C.ymd ? C.ymd(d) : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
  const parseYmd = s => (C && C.parseYmd ? C.parseYmd(s) : (() => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || "")); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(s); })());

  const K = { nose: 0, lear: 7, rear: 8, ls: 11, rs: 12, le: 13, re: 14, lw: 15, rw: 16, lh: 23, rh: 24, lk: 25, rk: 26, la: 27, ra: 28, lheel: 29, rheel: 30, lt: 31, rt: 32 };
  const STORE_CUSTOM = "cm_moves_v30";
  const STORE_AI = "cm_deepseek_v30";
  const STORE_AI_CACHE = "cm_ai_cache_v30";
  const MIN_VIS = 0.6;

  const PATTERNS = {
    squat: { id: "squat", name: "深蹲", view: "side", view2: "front", viewName: "正侧面", view2Name: "正面",
      guide: "正侧面全身入镜，手机约在髋高，距离 2–3 米。蹲到最低后再补正面看膝内扣。",
      relay: "侧面看完后，建议补拍正面，检查膝内扣与左右对称。" },
    hinge: { id: "hinge", name: "髋铰链", view: "side", view2: "back", viewName: "正侧面", view2Name: "正背面",
      guide: "正侧面看髋向后折与脊柱是否一条线。杠铃或哑铃尽量贴腿。",
      relay: "侧面看完后，建议补拍背面，检查骨盆是否左右晃、重心是否偏一侧。" },
    hpush: { id: "hpush", name: "水平推", view: "side45", view2: "front", viewName: "侧后 45°", view2Name: "正面",
      guide: "侧后 45° 看肘轨与下放深度，正面复查左右是否一起推。",
      relay: "主视角看完后，建议补拍正面，检查左右对称与肩是否前顶。" },
    vpush: { id: "vpush", name: "垂直推", view: "side", view2: "front", viewName: "正侧面", view2Name: "正面",
      guide: "正侧面看躯干是否后仰、杠铃是否从锁骨前推过头顶。",
      relay: "侧面看完后，建议补拍正面，检查左右高度是否一致、有没有耸肩。" },
    hpull: { id: "hpull", name: "水平拉", view: "side45", view2: "back", viewName: "侧后 45°", view2Name: "正背面",
      guide: "侧后 45° 看肘是否贴身、躯干是否借摆。",
      relay: "主视角看完后，建议补拍背面，检查肩胛后收是否对称。" },
    vpull: { id: "vpull", name: "垂直拉", view: "back", view2: "side45", viewName: "正背面", view2Name: "侧后 45°",
      guide: "背面看沉肩与肘向下走，侧面 45° 复查躯干后仰。",
      relay: "背面看完后，建议补拍侧面 45°，检查核心收紧与后仰借力。" },
    unilateral: { id: "unilateral", name: "单腿", view: "side", view2: "front", viewName: "正侧面", view2Name: "正面",
      guide: "正侧面看前膝轨迹与躯干，正面复查前膝是否内扣。",
      relay: "侧面看完后，建议补拍正面，检查前膝内扣与左右差异。" },
    core: { id: "core", name: "核心抗旋", view: "side", view2: "front", viewName: "正侧面", view2Name: "正面",
      guide: "侧面看躯干是否借摆，正面复查左右是否对称。",
      relay: "侧面看完后，建议补拍正面，检查有没有借摆或左右不对称。" },
    olympic: { id: "olympic", name: "奥林匹克举重", view: "side", view2: "front", viewName: "正侧面", view2Name: "正面",
      guide: "正侧面，距离 3–4 米，高度约在杠铃片中心，全身和杠铃都在画面内。重点看二拉与接杠。",
      relay: "侧面看完后，建议补拍正面，检查接杠时膝是否内扣、左右是否对称。" },
    sprint_jump: { id: "sprint_jump", name: "跑跳", view: "side", view2: "front", viewName: "正侧面", view2Name: "正面",
      guide: "短跑用固定机位正侧面；跳跃侧面看蹬伸，正面看落地膝轨。",
      relay: "侧面看完后，建议补拍正面或背面，检查落地膝内扣与骨盆。" },
  };

  const FIT_TO_MODE = {
    squat: "squat", lunge: "unilateral", hinge: "hinge", hpress: "hpush", vpress: "vpush",
    hpull: "hpull", vpull: "vpull", arm: "core", iso: "core", olympic: "olympic",
  };
  const LIFT_ALIAS = { hpush: "hpress", vpush: "vpress", core: "iso", sprint_jump: "jump", unilateral: "squat" };

  const PY = {
    杠: "gang", 铃: "ling", 深: "shen", 蹲: "dun", 罗: "luo", 马: "ma", 尼: "ni", 亚: "ya", 硬: "ying", 拉: "la",
    膝: "xi", 上: "shang", 高: "gao", 翻: "fan", 悬: "xuan", 垂: "chui", 下: "xia", 抓: "zhua", 举: "ju",
    借: "jie", 力: "li", 推: "tui", 挺: "ting", 架: "jia", 传: "chuan", 统: "tong", 相: "xiang", 扑: "pu",
    六: "liu", 角: "jiao", 臀: "tun", 桥: "qiao", 哑: "ya", 铃: "ling", 卧: "wo", 划: "hua", 船: "chuan",
    引: "yin", 体: "ti", 向: "xiang", 弓: "gong", 步: "bu", 分: "fen", 腿: "tui", 保: "bao", 加: "jia",
    利: "li", 短: "duan", 跑: "pao", 立: "li", 定: "ding", 远: "yuan", 跳: "tiao", 纵: "zong", 抬: "tai",
    单: "dan", 站: "zhan", 前: "qian", 杯: "bei", 史: "shi", 密: "mi", 斯: "si", 哈: "ha", 克: "ke",
    俯: "fu", 卧: "wo", 撑: "cheng", 面: "mian", 弯: "wan", 侧: "ce", 平: "ping", 卷: "juan", 腹: "fu",
    提: "ti", 踵: "zhong", 飞: "fei", 鸟: "niao", 夹: "jia", 胸: "xiong", 肩: "jian", 臂: "bi", 屈: "qu",
    伸: "shen", 绳: "sheng", 索: "suo", 弹: "tan", 性: "xing", 带: "dai", 固: "gu", 定: "ding", 器: "qi",
    械: "xie", 徒: "tu", 手: "shou", 垫: "dian", 脚: "jiao", 跟: "gen", 直: "zhi", 腿: "tui", 硬: "ying",
    拉: "la", 颈: "jing", 后: "hou", 坐: "zuo", 姿: "zi", 俯: "fu", 窄: "zhai", 握: "wo", 宽: "kuan",
    距: "ju", 阿: "a", 诺: "nuo", 德: "de", 地: "di", 雷: "lei", 管: "guan", 派: "pai", 克: "ke",
    蝴: "hu", 蝶: "die", 机: "ji", 龙: "long", 门: "men", 双: "shuang", 凳: "deng", 动: "dong", 作: "zuo",
    分: "fen", 析: "xi", 抓: "zhua", 举: "ju", 高: "gao", 翻: "fan",
    斜: "xie", 托: "tuo", 曲: "qu", 锤: "chui", 牧: "mu", 师: "shi", 麻: "ma",
    轮: "lun", 帕: "pa", 洛: "luo", 夫: "fu", 抗: "kang", 旋: "xuan", 转: "zhuan",
    内: "nei", 收: "shou", 外: "wai", 展: "zhan", 蹬: "deng", 倒: "dao", 箭: "jian",
    潘: "pan", 德: "de", 勒: "le", 反: "fan", 辅: "fu", 助: "zhu", 羊: "yang",
    山: "shan", 挺: "ting", 身: "shen", 碎: "sui", 颅: "lu", 者: "zhe", 比: "bi",
    目: "mu", 鱼: "yu", 肌: "ji", 桡: "rao",
  };
  function pinyinOf(name) {
    return String(name || "").split("").map(ch => PY[ch] || "").join("");
  }
  function initialsOf(name) {
    return String(name || "").split("").map(ch => (PY[ch] || ch)[0] || "").join("");
  }

  const OLYMPIC = [
    { id: "kneeClean", name: "膝上高翻", pattern: "olympic", muscles: "臀、股四头、斜方、核心", equip: "杠铃",
      keys: ["膝上高翻", "膝上翻", "xishanggaofan", "clean", "power clean"], engine: "clean", bar: true,
      cue: "从膝上启动，二拉时髋膝踝一起爆发伸展，杠铃贴身，接杠时快速钻肘。",
      phases: ["膝上启动", "二拉三关节伸展", "钻肘接杠", "站起"] },
    { id: "hangClean", name: "悬垂高翻", pattern: "olympic", muscles: "臀、腘绳、斜方、核心", equip: "杠铃",
      keys: ["悬垂高翻", "悬垂翻", "xuanchuigofan", "hang clean"], engine: "clean", bar: true,
      cue: "从大腿中部悬垂位启动，保持直臂，髋部爆发后再钻肘接杠。",
      phases: ["悬垂启动", "二拉", "接杠", "站起"] },
    { id: "squatClean", name: "下蹲翻", pattern: "olympic", muscles: "全身爆发、前架稳定", equip: "杠铃",
      keys: ["下蹲翻", "翻站", "xiaodunfan", "squat clean"], engine: "clean", bar: true,
      cue: "接杠后顺势下蹲，前架肘抬起，胸椎稳定，再站起。",
      phases: ["一拉", "二拉", "钻杠下蹲接杠", "站起"] },
    { id: "powerSnatch", name: "高抓", pattern: "olympic", muscles: "全身爆发、过顶稳定", equip: "杠铃",
      keys: ["高抓", "力量抓", "gaozhua", "power snatch"], engine: "clean", bar: true,
      cue: "宽握，二拉贴身，接杠时在高位锁住过头，不要向前追杠。",
      phases: ["启动", "二拉", "高位接杠", "站稳"] },
    { id: "squatSnatch", name: "下蹲抓", pattern: "olympic", muscles: "全身爆发、过顶深蹲", equip: "杠铃",
      keys: ["下蹲抓", "抓举", "xiaodunzhua", "squat snatch", "snatch"], engine: "clean", bar: true,
      cue: "宽握拉起后钻到杠下深蹲接住，过头手臂锁住，再站起。",
      phases: ["一拉", "二拉", "钻杠过头深蹲", "站起"] },
    { id: "pushPress", name: "借力推", pattern: "olympic", muscles: "三角肌、肱三头、下肢借力", equip: "杠铃",
      keys: ["借力推", "借力推举", "jielitui", "push press"], engine: "general", bar: true,
      cue: "先微屈膝再蹬伸把杠铃送过头顶，核心收紧，不要过度后仰。",
      phases: ["前架", "屈膝借力", "蹬伸上推", "过头锁定"] },
    { id: "jerk", name: "挺举", pattern: "olympic", muscles: "下肢蹬伸、过头支撑", equip: "杠铃",
      keys: ["挺举", "上挺", "tingju", "jerk"], engine: "clean", bar: true,
      cue: "预蹲后爆发蹬伸，分腿或半蹲接杠，过头锁住后再收腿站稳。",
      phases: ["前架预蹲", "蹬伸送杠", "分腿接杠", "收腿站稳"] },
    { id: "clean", name: "高翻 / 抓举", pattern: "olympic", muscles: "全身爆发", equip: "杠铃",
      keys: ["高翻", "抓举", "gaofan", "clean"], engine: "clean", bar: true,
      cue: "侧面拍摄，杠铃片完整入镜。直臂拉起，二拉贴身，再钻肘接杠。",
      phases: ["离地", "一拉", "二拉", "接杠"] },
  ];

  const SPORT = [
    { id: "sprint", name: "短跑", pattern: "sprint_jump", muscles: "髋伸、腘绳、小腿", equip: "徒手",
      keys: ["短跑", "冲刺", "duanpao", "sprint"], engine: "sprint", bar: false,
      cue: "固定机位正侧面，覆盖至少 3 步。", phases: ["加速", "途中跑"] },
    { id: "standJump", name: "立定跳远", pattern: "sprint_jump", muscles: "髋膝踝蹬伸", equip: "徒手",
      keys: ["立定跳远", "跳远", "lidingtiaoyuan"], engine: "general", bar: false,
      cue: "侧面看蹬伸顺序，正面看落地膝轨。", phases: ["预蹲", "蹬伸", "腾空", "落地"] },
    { id: "cmj", name: "反向纵跳", pattern: "sprint_jump", muscles: "下肢反应力量", equip: "徒手",
      keys: ["反向纵跳", "纵跳", "cmj", "zongtiao"], engine: "general", bar: false,
      cue: "双手叉腰，下蹲后尽力向上跳。", phases: ["下蹲", "蹬伸", "腾空", "落地"] },
    { id: "highknee", name: "原地高抬腿", pattern: "sprint_jump", muscles: "髋屈、核心", equip: "徒手",
      keys: ["高抬腿", "gaotaitui"], engine: "general", bar: false,
      cue: "正侧面，大腿抬到接近水平。", phases: ["支撑", "摆腿"] },
    { id: "balance", name: "单腿站立", pattern: "unilateral", muscles: "髋稳定、足踝", equip: "徒手",
      keys: ["单腿站立", "平衡", "dantui"], engine: "general", bar: false,
      cue: "正面拍摄，先双脚站好再抬起一只脚。", phases: ["双脚基线", "单腿保持"] },
    { id: "general", name: "动作分析", pattern: "sprint_jump", muscles: "全身", equip: "徒手",
      keys: ["动作分析", "通用", "general"], engine: "general", bar: false,
      cue: "全身入镜，按动作选择侧面或正面。", phases: ["准备", "完成"] },
    { id: "squatFront", name: "深蹲·正面", pattern: "squat", muscles: "股四头、臀、膝稳定", equip: "徒手",
      keys: ["深蹲正面", "膝内扣"], engine: "general", bar: false,
      cue: "正对运动员，看膝盖是否内扣。", phases: ["站立", "下蹲", "站起"] },
    { id: "inclineDbBench", name: "上斜哑铃卧推", pattern: "hpush", muscles: "上胸、三角肌前束、肱三头肌", equip: "哑铃、卧推凳",
      keys: ["上斜哑铃卧推", "上斜哑铃", "incline dumbbell bench", "shangxie"], engine: "general", bar: false,
      cue: "凳面约 30°，正侧面拍摄。肩胛贴凳，肘约 45–70°。二型肩峰不要把肘外展成一条直线。脚被凳挡住也可以。",
      phases: ["下放", "推起", "接近锁定"],
      view: "side", view2: "front", viewName: "正侧面", view2Name: "正面",
      guide: "正侧面，手机约在肩高。肩、肘、腕和髋入镜即可，小腿被凳挡住不影响计数。",
      relay: "侧面看完后，建议补拍正面，检查左右是否一起推、肘是否外展过大。" },
  ];
  const KEY_EXTRA = {
    dbBench: ["平板哑铃卧推", "哑铃卧推", "平板卧推", "卧推"],
    inclineBench: ["上斜卧推", "上斜杠铃卧推", "杠铃上斜卧推"],
    bench: ["平板卧推", "杠铃卧推", "卧推", "杠铃平板卧推"],
    inclineDbPress: ["微上斜", "上斜推举"],
    pulldown: ["高位下拉", "下拉"],
    row: ["杠铃划船", "划船", "俯身划船"],
    seatRow: ["坐姿划船", "划船"],
    dbRow: ["哑铃划船", "划船"],
    deadlift: ["硬拉", "传统硬拉"],
    lateral: ["侧平举", "哑铃侧平举"],
    curl: ["二头弯举", "哑铃弯举", "弯举"],
    bbCurl: ["二头弯举", "杠铃弯举"],
    pushdown: ["臂屈伸", "绳索下压"],
    dbExt: ["臂屈伸", "哑铃臂屈伸"],
    squat: ["深蹲", "杠铃深蹲"],
  };

  const BAR_IDS = new Set(["squat", "frontSquat", "rdl", "deadlift", "sumo", "trapBar", "rackPull", "ohp", "bench", "closeBench", "inclineBench", "row", "hipThrust"]);

  function viewOf(pattern) {
    const p = PATTERNS[pattern] || PATTERNS.squat;
    return { view: p.view, view2: p.view2, viewName: p.viewName, view2Name: p.view2Name, guide: p.guide, relay: p.relay };
  }
  function fromFit(ex) {
    const pattern = FIT_TO_MODE[ex.pattern] || "core";
    const v = viewOf(pattern);
    return {
      id: ex.id, name: ex.name, pattern, patternName: PATTERNS[pattern].name,
      muscles: ex.muscles || "", equip: Array.isArray(ex.equip) ? ex.equip.join("、") : (ex.equip || ""),
      keys: [ex.name, ex.id, pinyinOf(ex.name), initialsOf(ex.name)].concat(ex.muscles ? ex.muscles.split(/[、，,]/) : []).concat(KEY_EXTRA[ex.id] || []),
      engine: BAR_IDS.has(ex.id) && (ex.id === "rdl" || /dead|rack|squat|ohp/.test(ex.id)) ? "general" : "general",
      bar: BAR_IDS.has(ex.id) || pattern === "olympic" || pattern === "hinge" || pattern === "squat",
      cue: ex.cue || "", phases: pattern === "hinge" ? ["站立", "髋后折", "还原"] : pattern === "squat" ? ["站立", "下蹲", "站起"] : ["准备", "完成"],
      custom: false, ...v,
    };
  }
  function decorate(row) {
    const v = viewOf(row.pattern);
    return Object.assign({
      custom: false, bar: !!row.bar, engine: row.engine || "general",
      keys: (row.keys || [row.name, row.id]).concat([row.name, row.id, pinyinOf(row.name), initialsOf(row.name)]), phases: row.phases || ["准备", "完成"],
      patternName: (PATTERNS[row.pattern] || {}).name || row.pattern,
    }, v, row);
  }

  const GYM = [
    { id: "bbDeclineBench", name: "杠铃下斜卧推", pattern: "hpush", muscles: "下胸、肱三头肌", equip: "杠铃、卧推凳", keys: ["下斜卧推", "杠铃下斜"], cue: "凳面下斜，杠铃落到下胸，肩胛贴凳。" },
    { id: "smithInclineBench", name: "史密斯上斜卧推", pattern: "hpush", muscles: "上胸、三角肌前束", equip: "史密斯机、卧推凳", keys: ["史密斯上斜", "史密斯上斜卧推"], cue: "轨迹固定，仍要把肩胛贴凳，杠铃落到上胸。" },
    { id: "dbInclineBench", name: "哑铃上斜卧推", pattern: "hpush", muscles: "上胸、三角肌前束、肱三头肌", equip: "哑铃、卧推凳", keys: ["哑铃上斜卧推", "上斜哑铃"], cue: "凳面约 30°，肘约 45–70°，不要沉肩外展过大。" },
    { id: "dbDeclineBench", name: "哑铃下斜卧推", pattern: "hpush", muscles: "下胸、肱三头肌", equip: "哑铃、卧推凳", keys: ["哑铃下斜卧推"], cue: "下斜凳，哑铃落到下胸两侧，推起时不要撞铃。" },
    { id: "dbFly", name: "哑铃飞鸟", pattern: "hpush", muscles: "胸大肌", equip: "哑铃、卧推凳", keys: ["哑铃飞鸟", "飞鸟"], cue: "肘微屈固定，像抱树一样打开再合拢，肩不要向前顶。" },
    { id: "cableFlyHigh", name: "龙门架高位绳索夹胸", pattern: "hpush", muscles: "下胸、胸大肌", equip: "龙门架绳索", keys: ["高位夹胸", "龙门架高位"], cue: "滑轮高位，双手向下向前合到下胸前。" },
    { id: "cableFlyMid", name: "龙门架中位绳索夹胸", pattern: "hpush", muscles: "胸大肌", equip: "龙门架绳索", keys: ["中位夹胸", "龙门架中位"], cue: "滑轮与胸同高，肘微屈向中间合。" },
    { id: "cableFlyLow", name: "龙门架低位绳索夹胸", pattern: "hpush", muscles: "上胸、胸大肌", equip: "龙门架绳索", keys: ["低位夹胸", "龙门架低位"], cue: "滑轮低位，双手向上向前合到上胸前。" },
    { id: "machineChestPress", name: "固定器械坐姿推胸", pattern: "hpush", muscles: "胸大肌、肱三头肌", equip: "固定器械", keys: ["坐姿推胸", "器械推胸"], cue: "背贴垫，推到肘接近伸直但不锁死。" },
    { id: "chestDip", name: "双杠臂屈伸（胸主导）", pattern: "hpush", muscles: "胸大肌、肱三头肌", equip: "自重、双杠", keys: ["双杠臂屈伸胸", "双杠撑体"], cue: "身体略前倾，下降到上臂接近平行，肩下沉。" },
    { id: "reversePulldown", name: "反手高位下拉", pattern: "vpull", muscles: "背阔肌、肱二头肌", equip: "固定器械、高位下拉", keys: ["反手下拉", "反手高位下拉"], cue: "反握，肘向下向后，拉到锁骨附近。" },
    { id: "cableStraightArm", name: "龙门架绳索直臂下压", pattern: "vpull", muscles: "背阔肌", equip: "龙门架绳索", keys: ["直臂下压", "绳索直臂下压"], cue: "手臂微屈固定，把杆压向大腿，肩不要耸。" },
    { id: "cableOneArmPulldown", name: "龙门架单臂高位下拉", pattern: "vpull", muscles: "背阔肌", equip: "龙门架绳索", keys: ["单臂高位下拉", "龙门架单臂下拉"], cue: "躯干稳定，单侧肘向下拉，不要转体借力。" },
    { id: "cableRowWide", name: "坐姿绳索划船（宽握）", pattern: "hpull", muscles: "上背、三角肌后束", equip: "龙门架绳索", keys: ["宽握绳索划船"], cue: "宽握，肘向外打开拉向上腹，肩胛后收。" },
    { id: "cableRowClose", name: "坐姿绳索划船（窄握）", pattern: "hpull", muscles: "背阔、菱形肌", equip: "龙门架绳索", keys: ["窄握绳索划船", "坐姿绳索划船"], cue: "窄握，肘贴身拉向髋，还原时不要圆背。" },
    { id: "cableRowOne", name: "坐姿绳索划船（单臂）", pattern: "hpull", muscles: "背阔肌、菱形肌", equip: "龙门架绳索", keys: ["单臂绳索划船"], cue: "单臂拉向髋，躯干不要跟着转。" },
    { id: "pendlayRow", name: "潘德勒划船", pattern: "hpull", muscles: "背阔、上背、竖脊", equip: "杠铃", keys: ["潘德勒", "pendlay"], cue: "每次从地面拉起，躯干接近平行地面，拉向下腹后放回。" },
    { id: "dbBentRow", name: "俯身哑铃双臂划船", pattern: "hpull", muscles: "背阔、菱形肌", equip: "哑铃", keys: ["俯身哑铃划船", "双臂哑铃划船"], cue: "髋铰链稳住，双肘向后拉，腰不跟着甩。" },
    { id: "chestSupportedRow", name: "胸托器械划船", pattern: "hpull", muscles: "背阔、菱形肌", equip: "固定器械", keys: ["胸托划船", "胸支撑划船"], cue: "胸贴垫，肘向后拉，腰椎不用自己撑。" },
    { id: "chinup", name: "反手引体向上", pattern: "vpull", muscles: "背阔肌、肱二头肌", equip: "自重、单杠", keys: ["反手引体", "反手引体向上"], cue: "反握，肩胛先下沉，胸口靠近杠。" },
    { id: "assistedPullup", name: "辅助引体向上", pattern: "vpull", muscles: "背阔肌、肱二头肌", equip: "固定器械、弹力", keys: ["辅助引体", "助力引体"], cue: "用辅助器械或弹力带完成全程，不要甩腿。" },
    { id: "backRaise", name: "山羊挺身", pattern: "hinge", muscles: "竖脊肌、臀大肌、腘绳肌", equip: "固定器械", keys: ["山羊挺身", "罗马椅挺身"], cue: "髋 hinge，起来到身体一条线，不要过度挺腰。" },
    { id: "bbPressStand", name: "站姿杠铃推举", pattern: "vpush", muscles: "三角肌、肱三头肌", equip: "杠铃", keys: ["站姿推举", "站姿杠铃推举"], cue: "核心收紧，杠铃从锁骨前推过头顶。" },
    { id: "bbPressSit", name: "坐姿杠铃推举", pattern: "vpush", muscles: "三角肌、肱三头肌", equip: "杠铃、训练凳", keys: ["坐姿杠铃推举", "坐姿推举"], cue: "背有支撑，推过头顶，不要过度后仰。" },
    { id: "smithPress", name: "史密斯推举", pattern: "vpush", muscles: "三角肌、肱三头肌", equip: "史密斯机", keys: ["史密斯推举", "史密斯推肩"], cue: "轨迹固定，仍要沉肩，不要把腰靠死。" },
    { id: "dbPressSit", name: "哑铃坐姿推举", pattern: "vpush", muscles: "三角肌、肱三头肌", equip: "哑铃、训练凳", keys: ["哑铃坐姿推举", "坐姿哑铃推肩"], cue: "对握或半对握，肘在身体前侧，不要耸肩。" },
    { id: "machineLateral", name: "固定器械侧平举", pattern: "vpush", muscles: "三角肌中束", equip: "固定器械", keys: ["器械侧平举"], cue: "抬到约肩高，不要借摆。" },
    { id: "cableYRaise", name: "龙门架绳索Y举", pattern: "vpush", muscles: "三角肌、下斜方、前锯肌", equip: "龙门架绳索", keys: ["Y举", "绳索Y举", "龙门架Y举", "龙门架绳索Y举"], cue: "双手从低位拉成 Y 字，拇指向上，肩胛下角贴住肋骨，不要耸肩。" },
    { id: "cableFacePull", name: "龙门架绳索面拉", pattern: "hpull", muscles: "三角肌后束、肩袖、中下斜方", equip: "龙门架绳索", keys: ["绳索面拉", "龙门架面拉", "龙门架绳索面拉"], cue: "绳索拉向面部并外旋，肩胛后收下沉。" },
    { id: "reversePecDeck", name: "反向蝴蝶机", pattern: "hpull", muscles: "三角肌后束、菱形肌", equip: "固定器械", keys: ["反向蝴蝶机", "反向飞鸟机"], cue: "胸贴垫，手臂向两侧打开，不要耸肩。" },
    { id: "bbFrontRaise", name: "杠铃前平举", pattern: "vpush", muscles: "三角肌前束", equip: "杠铃", keys: ["杠铃前平举"], cue: "抬到肩高即可，不要借摆甩腰。" },
    { id: "dbFrontRaise", name: "哑铃前平举", pattern: "vpush", muscles: "三角肌前束", equip: "哑铃", keys: ["哑铃前平举", "前平举"], cue: "肘微屈，抬到肩高，躯干稳住。" },
    { id: "bbShrug", name: "杠铃耸肩", pattern: "hpull", muscles: "斜方肌", equip: "杠铃", keys: ["杠铃耸肩", "耸肩"], cue: "手臂伸直，肩向上耸再放下，不要转肩画圈负重。" },
    { id: "dbShrug", name: "哑铃耸肩", pattern: "hpull", muscles: "斜方肌", equip: "哑铃", keys: ["哑铃耸肩"], cue: "双手持铃，肩向上耸，顶端停一下。" },
    { id: "highBarSquat", name: "高杠深蹲", pattern: "squat", muscles: "股四头肌、臀大肌、核心", equip: "杠铃", keys: ["高杠", "高杠深蹲"], cue: "杠铃在斜方肌上，躯干较直立，膝对脚尖。" },
    { id: "lowBarSquat", name: "低杠深蹲", pattern: "squat", muscles: "臀大肌、腘绳肌、股四头肌", equip: "杠铃", keys: ["低杠", "低杠深蹲"], cue: "杠铃在三角肌后束，髋向后坐，腰保持中立。" },
    { id: "hackPress", name: "倒蹬 / 腿举", pattern: "squat", muscles: "股四头肌、臀大肌", equip: "固定器械", keys: ["倒蹬", "倒蹬机"], cue: "腰背贴垫，膝盖顺着脚尖，不要锁死膝关节。" },
    { id: "bbLunge", name: "杠铃弓箭步", pattern: "unilateral", muscles: "股四头肌、臀大肌", equip: "杠铃", keys: ["杠铃弓步", "杠铃弓箭步"], cue: "前膝对脚尖，后膝接近地面，躯干直立。" },
    { id: "stiffDeadlift", name: "直腿硬拉", pattern: "hinge", muscles: "腘绳肌、臀大肌", equip: "杠铃", keys: ["直腿硬拉"], cue: "膝微屈几乎伸直，髋向后推，杠铃贴腿。" },
    { id: "bbHipThrust", name: "杠铃臀推", pattern: "hinge", muscles: "臀大肌", equip: "杠铃、训练凳", keys: ["杠铃臀推"], cue: "上背靠凳，顶端伸髋不挺腰。" },
    { id: "machineHipThrust", name: "器械臀推", pattern: "hinge", muscles: "臀大肌", equip: "固定器械", keys: ["器械臀推"], cue: "按器械轨迹伸髋，顶端收紧臀部，不要挺腰。" },
    { id: "cableKickback", name: "龙门架绳索后踢", pattern: "hinge", muscles: "臀大肌", equip: "龙门架绳索", keys: ["绳索后踢", "臀腿后踢"], cue: "支撑腿站稳，髋向后伸，不要塌腰借摆。" },
    { id: "hipAbduct", name: "坐姿髋外展", pattern: "unilateral", muscles: "臀中肌", equip: "固定器械", keys: ["髋外展", "坐姿髋外展"], cue: "背贴垫，膝盖向外打开，还原要控制。" },
    { id: "hipAdduct", name: "坐姿髋内收", pattern: "unilateral", muscles: "内收肌", equip: "固定器械", keys: ["髋内收", "坐姿髋内收"], cue: "膝盖向中间合，不要借惯性甩。" },
    { id: "standCalf", name: "站姿提踵", pattern: "core", muscles: "小腿三头肌", equip: "固定器械、自重", keys: ["站姿提踵"], cue: "脚跟尽量抬高，顶端停一下再放下。" },
    { id: "seatCalf", name: "坐姿提踵", pattern: "core", muscles: "比目鱼肌", equip: "固定器械", keys: ["坐姿提踵"], cue: "膝弯曲坐姿，脚跟抬起，感受小腿深层。" },
    { id: "ezCurl", name: "EZ曲杆弯举", pattern: "core", muscles: "肱二头肌", equip: "杠铃、EZ曲杆", keys: ["EZ弯举", "曲杆弯举"], cue: "肘固定在体侧，不要甩腰。" },
    { id: "dbAltCurl", name: "哑铃交替弯举", pattern: "core", muscles: "肱二头肌", equip: "哑铃", keys: ["交替弯举", "哑铃交替弯举"], cue: "一侧弯起时另一侧伸直，肘不前后晃。" },
    { id: "hammerCurl", name: "锤式弯举", pattern: "core", muscles: "肱肌、肱桡肌、肱二头肌", equip: "哑铃", keys: ["锤式弯举", "锤式"], cue: "对握，肘固定，不要借摆。" },
    { id: "inclineDbCurl", name: "上斜哑铃弯举", pattern: "core", muscles: "肱二头肌", equip: "哑铃、训练凳", keys: ["上斜弯举", "上斜哑铃弯举"], cue: "上斜凳上臂自然下垂，弯起时肩不要前顶。" },
    { id: "preacherCurl", name: "牧师凳弯举", pattern: "core", muscles: "肱二头肌", equip: "杠铃、牧师凳", keys: ["牧师凳弯举", "牧师凳"], cue: "上臂贴垫，不要在底端弹震。" },
    { id: "cablePushdownBar", name: "龙门架绳索下压（直杆）", pattern: "core", muscles: "肱三头肌", equip: "龙门架绳索", keys: ["直杆下压", "绳索直杆下压"], cue: "肘贴身，前臂下压到伸直。" },
    { id: "cablePushdownV", name: "龙门架绳索下压（V杆）", pattern: "core", muscles: "肱三头肌", equip: "龙门架绳索", keys: ["V杆下压"], cue: "V 杆下压，肘不要向前跑。" },
    { id: "cablePushdownRope", name: "龙门架绳索下压（麻绳）", pattern: "core", muscles: "肱三头肌", equip: "龙门架绳索", keys: ["麻绳下压", "绳索麻绳下压"], cue: "底端把绳子向两侧分开，肘仍贴身。" },
    { id: "skullCrusher", name: "仰卧杠铃臂屈伸", pattern: "core", muscles: "肱三头肌", equip: "杠铃、卧推凳", keys: ["仰卧臂屈伸", "碎颅者"], cue: "上臂稳定，杠铃落到额前或头后，肘不要外展过大。" },
    { id: "dbSkull", name: "仰卧哑铃臂屈伸", pattern: "core", muscles: "肱三头肌", equip: "哑铃、卧推凳", keys: ["仰卧哑铃臂屈伸"], cue: "上臂稳定，只动前臂。" },
    { id: "cableOhExt", name: "过顶绳索臂屈伸", pattern: "core", muscles: "肱三头肌", equip: "龙门架绳索", keys: ["过顶绳索臂屈伸", "过顶臂屈伸"], cue: "上臂靠近耳侧，向前伸直，核心收紧。" },
    { id: "closeGripBench", name: "窄距卧推", pattern: "hpush", muscles: "肱三头肌、胸大肌", equip: "杠铃、卧推凳", keys: ["窄距卧推", "窄握卧推"], cue: "握距略窄，肘靠近躯干，杠铃落到胸中下部。" },
    { id: "triDip", name: "双杠臂屈伸（三头）", pattern: "core", muscles: "肱三头肌", equip: "自重、双杠", keys: ["双杠臂屈伸三头"], cue: "身体较直立，下降到上臂接近平行。" },
    { id: "cableCrunch", name: "龙门架绳索卷腹", pattern: "core", muscles: "腹直肌", equip: "龙门架绳索", keys: ["绳索卷腹", "龙门架卷腹"], cue: "跪姿或站姿，用腹部把肋骨拉向骨盆，不要用髋折下去。" },
    { id: "abWheel", name: "健腹轮", pattern: "core", muscles: "腹直肌、核心", equip: "自重、健腹轮", keys: ["健腹轮", "腹轮"], cue: "骨盆后倾，滚出时腰不塌，再收回来。" },
    { id: "pallofPress", name: "帕洛夫抗旋转推举", pattern: "core", muscles: "腹斜肌、核心抗旋", equip: "龙门架绳索、弹力", keys: ["帕洛夫", "抗旋转推举"], cue: "侧对拉力，双手向前推出，躯干不要被拉转。" },
  ];

  function builtin() {
    const fit = (F && F.EX ? F.EX : []).map(fromFit);
    const extra = OLYMPIC.concat(SPORT).concat(GYM).map(decorate);
    const seen = new Set();
    const out = [];
    extra.concat(fit).forEach(m => { if (!seen.has(m.id)) { seen.add(m.id); out.push(m); } });
    return out;
  }

  function memStore() {
    const mem = memStore._d || (memStore._d = {});
    return {
      getItem: k => (Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null),
      setItem: (k, v) => { mem[k] = String(v); },
      removeItem: k => { delete mem[k]; },
    };
  }
  function store() {
    try { if (typeof localStorage !== "undefined" && localStorage) return localStorage; } catch (e) { /* 忽略 */ }
    return memStore();
  }
  function loadCustom() {
    try {
      const raw = store().getItem(STORE_CUSTOM);
      const x = raw ? JSON.parse(raw) : [];
      return Array.isArray(x) ? x : [];
    } catch (e) { return []; }
  }
  function saveCustom(list) {
    store().setItem(STORE_CUSTOM, JSON.stringify(list.slice(0, 80)));
    return list;
  }
  const VIEW_FIX = {
    lateral: { view: "front", view2: "side", viewName: "正面", view2Name: "侧面",
      guide: "正对镜头，上半身入镜。看左右高度是否一致、有没有耸肩。",
      relay: "正面可直接看左右对称与耸肩。如需看肩胛平面前倾轨迹，下次可补拍侧面。" },
    cableLateral: { view: "front", view2: "side", viewName: "正面", view2Name: "侧面",
      guide: "正对镜头，上半身入镜。看左右高度是否一致、有没有耸肩。",
      relay: "正面可直接看左右对称与耸肩。如需看肩胛平面前倾轨迹，下次可补拍侧面。" },
  };
  function applyViewFix(m) {
    if (!m || !VIEW_FIX[m.id]) return m;
    return Object.assign(m, VIEW_FIX[m.id]);
  }
  function catalog() {
    const custom = loadCustom().map(c => decorate(Object.assign({ custom: true, engine: "general", bar: c.pattern === "olympic" || c.pattern === "hinge" || c.pattern === "squat" }, c)));
    return builtin().concat(custom).map(applyViewFix);
  }
  function byId(id) {
    return catalog().find(m => m.id === id) || null;
  }
  function addCustom(input) {
    const name = String(input && input.name || "").trim();
    const pattern = String(input && input.pattern || "");
    if (!name) return { ok: false, error: "请填写动作名称" };
    if (!PATTERNS[pattern]) return { ok: false, error: "请选择底层动作模式" };
    const list = loadCustom();
    const id = input.id && String(input.id).startsWith("custom_") ? String(input.id) : ("custom_" + Date.now());
    const row = {
      id, name, pattern, muscles: String(input.muscles || "").trim(), equip: String(input.equip || "").trim(),
      keys: [name, id, pinyinOf(name), initialsOf(name)], cue: String(input.cue || "按所选动作模式的安全底线完成。"),
      custom: true, created: ymd(new Date()),
    };
    const i = list.findIndex(x => x.id === id);
    if (i >= 0) list[i] = row; else list.push(row);
    saveCustom(list);
    return { ok: true, move: decorate(row) };
  }
  function updateCustom(id, patch) {
    const list = loadCustom();
    const i = list.findIndex(x => x.id === id);
    if (i < 0) return { ok: false, error: "没有这个自定义动作" };
    return addCustom(Object.assign({}, list[i], patch || {}, { id }));
  }
  function removeCustom(id) {
    const list = loadCustom().filter(x => x.id !== id);
    saveCustom(list);
    return { ok: true, n: list.length };
  }
  function search(q, filters) {
    const query = String(q || "").trim().toLowerCase();
    const f = filters || {};
    return catalog().filter(m => {
      if (f.pattern && m.pattern !== f.pattern) return false;
      if (f.equip && !(String(m.equip || "").includes(f.equip) || (m.keys || []).some(k => String(k).includes(f.equip)))) return false;
      if (f.muscle && !String(m.muscles || "").includes(f.muscle) && !(m.keys || []).some(k => String(k).includes(f.muscle))) return false;
      if (f.custom === true && !m.custom) return false;
      if (!query) return true;
      const blob = [m.name, m.id, m.pattern, m.patternName, m.muscles, m.equip, pinyinOf(m.name), initialsOf(m.name)].concat(m.keys || []).join(" ").toLowerCase();
      return blob.includes(query) || query.split(/\s+/).every(part => blob.includes(part));
    });
  }
  function engineOf(id) {
    const m = byId(id);
    if (!m) return "general";
    return m.engine || "general";
  }
  function needsPlate(id) {
    const m = byId(id);
    return !!(m && (m.engine === "clean" || m.pattern === "olympic"));
  }
  function needsSprintCalib(id) {
    return id === "sprint" || engineOf(id) === "sprint";
  }

  // ---------------- One-Euro ----------------
  function OneEuro(minCutoff = 1.5, beta = 0.03, dCutoff = 1) {
    let x = null, dx = 0, t0 = null;
    const alpha = (cut, dt) => 1 / (1 + 1 / (2 * Math.PI * cut * dt));
    return {
      filter(v, t) {
        if (x == null || !isF(v)) { x = v; t0 = t; dx = 0; return v; }
        const dt = Math.max(1e-3, t - t0); t0 = t;
        const d = (v - x) / dt; dx = dx + alpha(dCutoff, dt) * (d - dx);
        x = x + alpha(minCutoff + beta * Math.abs(dx), dt) * (v - x);
        return x;
      },
      reset() { x = null; },
    };
  }
  function Smoother(opts = {}) {
    const fs = [];
    let lastT = -Infinity;
    const explosive = !!opts.explosive;
    const minCutoff = opts.minCutoff != null ? opts.minCutoff : (explosive ? 1.7 : 1.2);
    const beta = opts.beta != null ? opts.beta : (explosive ? 0.08 : 0.03);
    return {
      push(f, t) {
        if (!f) return null;
        if (t - lastT > 0.5) fs.length = 0;
        lastT = t;
        return f.map((p, i) => {
          if (!p) return p;
          if (!fs[i]) fs[i] = [OneEuro(minCutoff, beta), OneEuro(minCutoff, beta), OneEuro(minCutoff, beta)];
          const vis = p[2];
          const x = fs[i][0].filter(p[0], t), y = fs[i][1].filter(p[1], t);
          const z = p.length > 3 && isF(p[3]) ? fs[i][2].filter(p[3], t) : p[3];
          return p.length > 3 ? [x, y, vis, z] : [x, y, vis];
        });
      },
    };
  }
  function filterVisibility(frame, minVis) {
    const cut = minVis == null ? MIN_VIS : minVis;
    let dropped = 0;
    if (!frame) return { frame: null, dropped: 0, occluded: false };
    const out = frame.map(p => {
      if (!p) return p;
      const vis = p[2];
      if (vis != null && vis < cut) { dropped++; return [p[0], p[1], 0].concat(p.length > 3 ? [p[3]] : []); }
      return p;
    });
    return { frame: out, dropped, occluded: dropped > 0 };
  }
  function smoothSequence(frames, fps, opts) {
    const sm = Smoother(opts || {});
    const dt = 1 / Math.max(1, fps || 30);
    let occluded = false;
    const out = (frames || []).map((f, i) => {
      const vis = filterVisibility(f);
      if (vis.occluded) occluded = true;
      return sm.push(vis.frame, i * dt);
    });
    return { frames: out, occluded };
  }

  // ---------------- 角度：优先 3D 世界坐标 ----------------
  function pt(frame, i, minVis) {
    const cut = minVis == null ? MIN_VIS : minVis;
    if (!frame || !frame[i]) return null;
    const p = frame[i];
    if (!isF(p[0]) || !isF(p[1])) return null;
    if (p[2] != null && p[2] < cut) return null;
    return p;
  }
  function ang2(a, b, c) {
    if (!a || !b || !c) return NaN;
    const v1 = [a[0] - b[0], a[1] - b[1]], v2 = [c[0] - b[0], c[1] - b[1]];
    const n = Math.hypot(...v1) * Math.hypot(...v2);
    if (!n) return NaN;
    return Math.acos(clamp((v1[0] * v2[0] + v1[1] * v2[1]) / n, -1, 1)) * DEG;
  }
  function ang3(a, b, c) {
    if (!a || !b || !c) return NaN;
    const az = a[3] != null ? a[3] : a[2], bz = b[3] != null ? b[3] : b[2], cz = c[3] != null ? c[3] : c[2];
    if (![az, bz, cz].every(isF)) return ang2(a, b, c);
    const v1 = [a[0] - b[0], a[1] - b[1], az - bz], v2 = [c[0] - b[0], c[1] - b[1], cz - bz];
    const n = Math.hypot(...v1) * Math.hypot(...v2);
    if (!n) return NaN;
    return Math.acos(clamp((v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]) / n, -1, 1)) * DEG;
  }
  function worldOk(world) {
    return !!(world && world[K.lh] && isF(world[K.lh][0]) && (world[K.lh][3] != null || world[K.lh][2] != null));
  }
  function jointAngle(pose, world, ia, ib, ic) {
    if (worldOk(world) && pt(world, ia) && pt(world, ib) && pt(world, ic)) {
      const a = world[ia], b = world[ib], c = world[ic];
      const A = [a[0], a[1], a[3] != null ? a[3] : a[2]];
      const B = [b[0], b[1], b[3] != null ? b[3] : b[2]];
      const C3 = [c[0], c[1], c[3] != null ? c[3] : c[2]];
      const v = ang3(A, B, C3);
      if (isF(v)) return { deg: v, space: "3d" };
    }
    const a = pt(pose, ia), b = pt(pose, ib), c = pt(pose, ic);
    const v = ang2(a, b, c);
    return { deg: v, space: isF(v) ? "2d" : "none" };
  }
  function pickSide(pose) {
    const sc = s => [s === "l" ? K.lh : K.rh, s === "l" ? K.lk : K.rk, s === "l" ? K.ls : K.rs]
      .reduce((t, i) => t + (pose && pose[i] && pose[i][2] != null ? pose[i][2] : 0), 0);
    return sc("l") >= sc("r") ? "l" : "r";
  }
  function midWrist(pose) {
    const l = pt(pose, K.lw), r = pt(pose, K.rw);
    if (l && r) return [(l[0] + r[0]) / 2, (l[1] + r[1]) / 2];
    return l || r || null;
  }

  function frameMetrics(pose, world) {
    if (!pose) return null;
    const s = pickSide(pose);
    const hip = s === "l" ? K.lh : K.rh, knee = s === "l" ? K.lk : K.rk, ank = s === "l" ? K.la : K.ra;
    const sh = s === "l" ? K.ls : K.rs, el = s === "l" ? K.le : K.re, wr = s === "l" ? K.lw : K.rw;
    const heel = s === "l" ? K.lheel : K.rheel, toe = s === "l" ? K.lt : K.rt;
    const kneeA = jointAngle(pose, world, hip, knee, ank);
    const hipA = jointAngle(pose, world, sh, hip, knee);
    const elbA = jointAngle(pose, world, sh, el, wr);
    const ankA = jointAngle(pose, world, knee, ank, toe);
    const shP = pt(pose, sh), hpP = pt(pose, hip);
    const trunk = shP && hpP ? Math.abs(Math.atan2(shP[0] - hpP[0], hpP[1] - shP[1]) * DEG) : NaN;
    const kneeL = jointAngle(pose, world, K.lh, K.lk, K.la).deg;
    const kneeR = jointAngle(pose, world, K.rh, K.rk, K.ra).deg;
    let valgus = NaN;
    if (pt(pose, K.lk) && pt(pose, K.rk) && pt(pose, K.la) && pt(pose, K.ra)) {
      const kw = Math.abs(pose[K.lk][0] - pose[K.rk][0]), aw = Math.abs(pose[K.la][0] - pose[K.ra][0]);
      if (aw > 4) valgus = kw / aw;
    }
    const wrM = midWrist(pose);
    const shL = pt(pose, K.ls), shR = pt(pose, K.rs), hpL = pt(pose, K.lh), hpR = pt(pose, K.rh);
    const ear = pt(pose, s === "l" ? K.lear : K.rear) || pt(pose, K.nose);
    const shMid = shL && shR ? [(shL[0] + shR[0]) / 2, (shL[1] + shR[1]) / 2] : (shP || null);
    const hpMid = hpL && hpR ? [(hpL[0] + hpR[0]) / 2, (hpL[1] + hpR[1]) / 2] : (hpP || null);
    const torsoLen = shMid && hpMid ? Math.hypot(shMid[0] - hpMid[0], shMid[1] - hpMid[1]) : NaN;
    const shin = pt(pose, ank) && pt(pose, knee) ? Math.abs(Math.atan2(pt(pose, knee)[0] - pt(pose, ank)[0], pt(pose, ank)[1] - pt(pose, knee)[1]) * DEG) : NaN;
    const shrug = ear && shMid ? (ear[1] - shMid[1]) : NaN;
    const elP = pt(pose, el);
    const elbowOut = elP && shMid && isF(torsoLen) && torsoLen > 8 ? Math.abs(elP[0] - shMid[0]) / torsoLen : NaN;
    const forwardDrift = wrM && shMid && isF(torsoLen) && torsoLen > 8 ? Math.abs(wrM[0] - shMid[0]) / torsoLen : NaN;
    const barHigh = wrM && shMid && hpMid && Math.abs(hpMid[1] - shMid[1]) > 8 ? (hpMid[1] - wrM[1]) / (hpMid[1] - shMid[1]) : NaN;
    return {
      side: s, space: kneeA.space === "3d" || hipA.space === "3d" ? "3d" : "2d",
      knee: kneeA.deg, hip: hipA.deg, elbow: elbA.deg, ankle: ankA.deg, trunk,
      kneeL, kneeR, valgus, wrist: wrM, elbowBend: isF(elbA.deg) ? 180 - elbA.deg : NaN,
      shin, shrug, elbowOut, forwardDrift, barHigh, torso: torsoLen,
      hipY: hpMid ? hpMid[1] : NaN, shY: shMid ? shMid[1] : NaN,
    };
  }

  function seriesOf(pose, world, fps) {
    const n = (pose || []).length;
    const rows = [];
    let used3d = 0, used2d = 0, occluded = false;
    for (let i = 0; i < n; i++) {
      const vis = filterVisibility(pose[i]);
      if (vis.occluded) occluded = true;
      const m = frameMetrics(vis.frame, world && world[i]);
      if (m && m.space === "3d") used3d++; else if (m) used2d++;
      rows.push(m);
    }
    return { rows, used3d, used2d, occluded, fps: fps || 30 };
  }

  function barPath(pose, fps, scale) {
    const pts = (pose || []).map(f => midWrist(filterVisibility(f).frame));
    const xs = [], ys = [], ts = [];
    pts.forEach((p, i) => { if (p) { xs.push(p[0]); ys.push(p[1]); ts.push(i / Math.max(1, fps || 30)); } });
    if (xs.length < 3) return { ok: false, path: pts, horizontal_m: null, peak_vy: null, notes: ["手腕关节点不足，杠铃轨迹不完整"] };
    const x0 = xs[0];
    const horizPx = Math.max(...xs.map(x => Math.abs(x - x0)));
    const sc = isF(scale) && scale > 0 ? scale : null;
    let peakVy = 0, peakI = 0;
    for (let i = 1; i < ys.length; i++) {
      const dt = Math.max(1e-3, ts[i] - ts[i - 1]);
      const vy = (ys[i - 1] - ys[i]) / dt; // 画面 y 向下，上升为正
      const v = sc ? vy * sc : vy;
      if (v > peakVy) { peakVy = v; peakI = i; }
    }
    let maxH = -Infinity, maxI = 0;
    ys.forEach((y, i) => { const h = -y; if (h > maxH) { maxH = h; maxI = i; } });
    let catchY = ys[ys.length - 1], catchI = ys.length - 1;
    for (let i = maxI; i < ys.length; i++) { if (ys[i] > catchY) { catchY = ys[i]; catchI = i; } }
    const dropPx = catchY - ys[maxI];
    return {
      ok: true, path: pts, peakIndex: peakI, catchIndex: catchI, maxIndex: maxI,
      horizontal_px: r1(horizPx),
      horizontal_m: sc ? Math.round(horizPx * sc * 1000) / 1000 : null,
      peak_vy: sc ? Math.round(peakVy * 100) / 100 : r1(peakVy),
      peak_vy_unit: sc ? "m/s" : "px/s",
      drop_px: r1(dropPx),
      drop_m: sc ? Math.round(dropPx * sc * 1000) / 1000 : null,
    };
  }

  function tripleExtension(rows, fps) {
    const hipT = [], kneeT = [], ankT = [];
    rows.forEach((m, i) => {
      if (!m) return;
      hipT.push({ i, v: m.hip }); kneeT.push({ i, v: m.knee }); ankT.push({ i, v: m.ankle });
    });
    const peak = arr => {
      let best = null;
      arr.forEach(x => { if (isF(x.v) && (!best || x.v > best.v)) best = x; });
      return best;
    };
    const hp = peak(hipT), kn = peak(kneeT), an = peak(ankT);
    const dt = 1 / Math.max(1, fps || 30);
    return {
      hip_s: hp ? Math.round(hp.i * dt * 1000) / 1000 : null,
      knee_s: kn ? Math.round(kn.i * dt * 1000) / 1000 : null,
      ankle_s: an ? Math.round(an.i * dt * 1000) / 1000 : null,
      hip_deg: hp ? r1(hp.v) : null, knee_deg: kn ? r1(kn.v) : null, ankle_deg: an ? r1(an.v) : null,
      order_ok: !!(hp && kn && an && hp.i <= kn.i + 2 && kn.i <= an.i + 3),
    };
  }

  function extrema(rows, key, fn) {
    const vs = rows.map(m => m && m[key]).filter(isF);
    if (!vs.length) return null;
    return fn(vs);
  }

  // ---------------- 个体基线修正 ----------------
  function baselineOf(profile) {
    const p = profile || {};
    const anthro = p.anthro || (p.fitness && p.fitness.anthro) || null;
    const ratios = anthro && (anthro.ratios || anthro);
    const longFemur = !!(ratios && (ratios.femurTorso > 0.56 || (anthro.profile && anthro.profile.longFemur)));
    const longArms = !!(ratios && (ratios.armTorso > 0.72 || (anthro.profile && anthro.profile.longArms)));
    const limits = (p.limits || (p.fitness && p.fitness.scan && p.fitness.scan.limits) || {});
    const injuries = p.injuries || [];
    return { longFemur, longArms, limits, injuries, ratios: ratios || null, hasProfile: !!(ratios || Object.keys(limits).length) };
  }
  function adjustThresholds(base, profile) {
    const b = Object.assign({
      trunkMax: 45, kneeDepth: 110, rdlKneeMin: 145, rdlKneeMax: 170, valgus: 0.78,
      elbowEarly: 150, hipExtend: 165, catchDrop: 0.12, barHoriz: 0.12,
    }, base || {});
    const bl = baselineOf(profile);
    const notes = [];
    if (bl.longFemur) { b.trunkMax += 8; b.kneeDepth += 6; notes.push("股骨偏长：躯干前倾与下蹲深度的合理区间已放宽"); }
    if (bl.longArms) { b.barHoriz += 0.03; notes.push("臂展偏长：杠铃水平偏移容忍略放宽"); }
    if (bl.limits.ankle && bl.limits.ankle !== "ok") { b.kneeDepth += 8; b.trunkMax += 4; notes.push("踝背屈受限：下蹲深度标准已按体测放宽"); }
    if (bl.limits.shoulder && bl.limits.shoulder !== "ok") { b.elbowEarly -= 5; notes.push("肩过顶受限：过头锁定标准已按体测调整"); }
    if (bl.limits.hinge && bl.limits.hinge !== "ok") { b.rdlKneeMin -= 6; notes.push("髋铰链受限：膝微屈允许范围已放宽，仍要求脊柱中立"); }
    if (bl.limits.knee && bl.limits.knee !== "ok") { b.valgus += 0.04; notes.push("膝稳定不足：膝内扣警戒线已收紧前提示"); }
    if ((bl.injuries || []).some(x => (x && (x.part === "lowback" || x === "lumbar" || x.part === "lumbar")))) {
      b.trunkMax -= 4; notes.push("有腰背伤病史：脊柱中立标准已收紧");
    }
    return { th: b, notes, baseline: bl, adjusted: notes.length > 0 };
  }

  function firstLast(rows, key) {
    const idx = rows.map((m, i) => m && isF(m[key]) ? i : -1).filter(i => i >= 0);
    if (idx.length < 4) return null;
    const a = idx.slice(0, Math.max(2, Math.floor(idx.length * 0.25)));
    const b = idx.slice(-Math.max(2, Math.floor(idx.length * 0.25)));
    const avg = ids => ids.reduce((s, i) => s + rows[i][key], 0) / ids.length;
    return { first: r1(avg(a)), last: r1(avg(b)), delta: r1(avg(b) - avg(a)) };
  }

  function evaluateLayers(move, series, bar, profile, history) {
    const adj = adjustThresholds({}, profile);
    const th = adj.th;
    const rows = series.rows || [];
    const minKnee = extrema(rows, "knee", vs => Math.min(...vs));
    const maxHip = extrema(rows, "hip", vs => Math.max(...vs));
    const maxTrunk = extrema(rows, "trunk", vs => Math.max(...vs));
    const minElbow = extrema(rows, "elbow", vs => Math.min(...vs));
    const minValgus = extrema(rows, "valgus", vs => Math.min(...vs));
    const layers = [];

    const safety = [];
    if (isF(maxTrunk) && maxTrunk > th.trunkMax + 12) safety.push({ key: "spine", text: `躯干倾角最大约 ${r1(maxTrunk)}°，脊柱中立可能丢失，注意防塌腰或弓背。` });
    if (isF(minValgus) && minValgus < th.valgus) safety.push({ key: "valgus", text: "正面或斜向画面里膝间距相对踝间距偏小，注意膝内扣。" });
    if (move && move.pattern === "olympic" && isF(minElbow) && minElbow < th.elbowEarly) {
      const early = rows.findIndex(m => m && isF(m.elbow) && m.elbow < th.elbowEarly && isF(m.hip) && m.hip < 150);
      if (early >= 0) safety.push({ key: "earlyArm", text: "杠铃尚未充分伸髋时肘角已经明显变小，高翻/抓举有提前弯臂的迹象。" });
    }
    if (isF(minValgus) === false && series.occluded) safety.push({ key: "occ", text: "部分关节点被遮挡，已自动过滤，安全判断改用仍可见的关节。" });
    const frame = M && M.frameworkCheck ? M.frameworkCheck(move, series, profile) : { ok: true, hits: [], broken: false, text: "" };
    (frame.hits || []).forEach(h => safety.push({ key: h.key, text: h.text }));
    if (frame.broken) safety.push({ key: "redline", text: frame.redline || M.REDLINE });
    else if (frame.text) safety.push({ key: "frameOk", text: frame.text });
    layers.push({ id: 1, name: "安全与刚性底线", hits: safety, ok: safety.filter(h => h.key !== "occ" && h.key !== "frameOk").length === 0, framework: frame });

    const goal = [];
    const pat = move && move.pattern;
    if (pat === "hinge" || (move && /rdl|RDL|罗马尼亚/.test(move.name || ""))) {
      const kneeHold = extrema(rows, "knee", vs => vs.reduce((s, v) => s + v, 0) / vs.length);
      if (isF(kneeHold) && (kneeHold < th.rdlKneeMin || kneeHold > th.rdlKneeMax + 8)) goal.push({ key: "rdlKnee", text: `膝关节平均约 ${r1(kneeHold)}°，罗马尼亚硬拉要求膝微屈后相对固定，髋向后折。` });
      if (isF(maxHip) && maxHip < 150) goal.push({ key: "rdlHip", text: "还原时髋伸展不够，顶端可夹臀但不要挺腰。" });
      if (!goal.length) goal.push({ key: "rdlOk", text: "髋铰链节奏清楚：膝相对固定，髋向后折再伸髋站起。" });
    } else if (pat === "olympic") {
      const tri = tripleExtension(rows, series.fps);
      if (!tri.order_ok) goal.push({ key: "triple", text: "二拉时髋、膝、踝伸展时机不够连贯，理想顺序是先伸髋再伸膝伸踝。" });
      if (bar && bar.ok && bar.horizontal_m != null && bar.horizontal_m > th.barHoriz) goal.push({ key: "barFar", text: `杠铃水平偏移约 ${bar.horizontal_m} m，二拉应更贴身。` });
      if (bar && bar.ok && bar.horizontal_m == null && bar.horizontal_px > 40) goal.push({ key: "barFarPx", text: `杠铃水平偏移约 ${bar.horizontal_px} px，二拉应更贴身。` });
      if (/下蹲翻|下蹲抓/.test(move.name || "") && bar && bar.drop_m != null && bar.drop_m < 0.08) goal.push({ key: "catchDepth", text: "接杠下落偏少，下蹲类举重需要主动钻到杠下。" });
      if (!goal.length) goal.push({ key: "olyOk", text: "二拉与接杠特征完整，继续保持贴身轨迹和快速钻肘/钻杠。" });
    } else if (pat === "squat") {
      if (isF(minKnee) && minKnee > th.kneeDepth) goal.push({ key: "depth", text: `最低膝角约 ${r1(minKnee)}°，深度可能不够（需结合髋是否低于膝、腰是否还中立）。` });
      else goal.push({ key: "squatOk", text: "下蹲深度与起立节奏可作为训练参考。" });
    } else if (pat === "sprint_jump") {
      goal.push({ key: "jump", text: "跑跳类重点看蹬伸顺序、腾空与落地缓冲。" });
    } else {
      goal.push({ key: "gen", text: `${move && move.patternName || "该模式"}按行程完整、躯干稳定、左右对称来检查。` });
    }
    layers.push({ id: 2, name: "动作目标与力学阶段", hits: goal, ok: !goal.some(h => /不够|偏|可能|不/.test(h.text) && !/参考|清楚|完整|继续/.test(h.text)) });

    const anat = [];
    if (adj.adjusted) anat.push({ key: "adj", text: "已按你的体测结构修正标准。" + adj.notes.join("；") });
    else anat.push({ key: "noadj", text: "尚未读取到骨节比例或动作扫描受限，当前使用通用经验区间。" });
    layers.push({ id: 3, name: "个体解剖基线修正", hits: anat, ok: true, adjusted: adj.adjusted, notes: adj.notes });

    const longi = [];
    const kneeFL = firstLast(rows, "knee");
    const spd = history && history.prevPeak != null && bar && bar.peak_vy != null ? r1(bar.peak_vy - history.prevPeak) : null;
    if (kneeFL) longi.push({ key: "set", text: `组内前段膝角约 ${kneeFL.first}°，后段约 ${kneeFL.last}°，变化 ${kneeFL.delta}°。` });
    if (history && history.prevStab != null && history.currStab != null) {
      const d = r1(history.currStab - history.prevStab);
      longi.push({ key: "hist", text: d >= 0 ? `与上次同动作相比稳定度提高 ${d}` : `与上次同动作相比稳定度下降 ${Math.abs(d)}` });
    } else longi.push({ key: "nohist", text: "还没有同动作历史记录，本次结果会作为后续纵向对比的基线。" });
    if (spd != null) longi.push({ key: "spd", text: `峰值上升速度相对上次变化 ${spd}。` });
    layers.push({ id: 4, name: "自身纵向对比", hits: longi, ok: true });

    return {
      layers, thresholds: th, adjusted: adj.adjusted, adjustNotes: adj.notes,
      metrics: {
        knee_min_deg: isF(minKnee) ? r1(minKnee) : null,
        hip_max_deg: isF(maxHip) ? r1(maxHip) : null,
        trunk_max_deg: isF(maxTrunk) ? r1(maxTrunk) : null,
        elbow_min_deg: isF(minElbow) ? r1(minElbow) : null,
        valgus_min: isF(minValgus) ? Math.round(minValgus * 100) / 100 : null,
        space: series.used3d > series.used2d ? "3d" : "2d",
      },
    };
  }

  function symmetryOf(rows) {
    const ds = rows.map(m => m && isF(m.kneeL) && isF(m.kneeR) ? Math.abs(m.kneeL - m.kneeR) : NaN).filter(isF);
    if (!ds.length) return null;
    const mean = ds.reduce((s, v) => s + v, 0) / ds.length;
    return clamp(r0(100 - mean * 2.2), 0, 100);
  }
  function speedDrop(rows, fps) {
    const ys = rows.map(m => m && m.wrist ? m.wrist[1] : NaN);
    const speeds = [];
    for (let i = 1; i < ys.length; i++) if (isF(ys[i]) && isF(ys[i - 1])) speeds.push(Math.abs(ys[i] - ys[i - 1]) * (fps || 30));
    if (speeds.length < 6) return null;
    const mid = Math.floor(speeds.length / 2);
    const a = speeds.slice(0, mid), b = speeds.slice(mid);
    const avg = arr => arr.reduce((s, v) => s + v, 0) / arr.length;
    const pa = Math.max(...a), pb = Math.max(...b);
    if (!(pa > 0)) return null;
    return r0((pa - pb) / pa * 100);
  }

  function analyzeMove(pose, world, fps, moveId, opts) {
    const o = opts || {};
    const move = byId(moveId) || decorate({ id: moveId || "general", name: moveId || "动作分析", pattern: "core" });
    const explosive = move.pattern === "olympic" || move.pattern === "sprint_jump";
    const sm = smoothSequence(pose, fps, { explosive });
    const series = seriesOf(sm.frames, world, fps);
    series.occluded = series.occluded || sm.occluded;
    const bar = move.bar ? barPath(sm.frames, fps, o.scale) : { ok: false, path: [] };
    const tri = move.pattern === "olympic" || move.bar ? tripleExtension(series.rows, fps) : null;
    const evaled = evaluateLayers(move, series, bar, o.profile, o.history);
    const notes = [];
    if (series.occluded) notes.push("部分关节点被遮挡，已自动过滤");
    if (series.used3d) notes.push("关节角度优先使用 3D 世界坐标");
    else notes.push("本次未拿到可用的 3D 世界坐标，关节角度已降级为 2D 画面角");
    if (evaled.adjusted) notes.push("已按你的体测结构修正标准");
    notes.push(move.relay);
    const metrics = Object.assign({}, evaled.metrics, {
      bar_horizontal_m: bar.horizontal_m, bar_horizontal_px: bar.horizontal_px,
      peak_bar_velocity: bar.peak_vy, catch_drop_m: bar.drop_m, catch_drop_px: bar.drop_px,
      triple_hip_s: tri && tri.hip_s, triple_knee_s: tri && tri.knee_s, triple_ankle_s: tri && tri.ankle_s,
      symmetry: symmetryOf(series.rows), speed_drop_pct: speedDrop(series.rows, fps),
    });
    const framework = (evaled.layers[0] && evaled.layers[0].framework) || (M && M.frameworkCheck ? M.frameworkCheck(move, series, o.profile) : null);
    if (framework && framework.broken) notes.push(framework.text);
    return {
      ok: sm.frames.some(Boolean), move, series, bar, triple: tri, layers: evaled.layers,
      metrics, notes, frames: sm.frames, occluded: series.occluded, space: metrics.space, framework,
      camera: { view: move.view, primary: move.view, secondary: move.view2, guide: move.guide, relay: move.relay },
    };
  }

  function evidencePack(pack) {
    const p = pack || {};
    const move = p.move || {};
    const m = p.metrics || {};
    const profile = p.profile || {};
    const bl = baselineOf(profile);
    const feel = p.feel || "";
    const lines = [
      "【知练 · 视频分析结构化证据包】",
      `日期 ${p.date || ymd(new Date())}`,
      "说明：以下为训练参考，测量有误差，需真人教练结合现场观察。不作医疗诊断。API Key 不在本证据包内。",
      "",
      "一、动作与机位",
      `- 动作：${move.name || p.moveId || "未指定"}　模式：${move.patternName || move.pattern || "–"}`,
      `- 机位：${p.view || move.viewName || "未标注"}　建议复查：${move.view2Name || "–"}`,
      `- 角度空间：${m.space === "3d" ? "3D 世界坐标" : "2D 画面角"}`,
      "",
      "二、关键阶段指标",
      `- 最小膝角 ${m.knee_min_deg ?? "–"}°　最大髋角 ${m.hip_max_deg ?? "–"}°　最大躯干倾角 ${m.trunk_max_deg ?? "–"}°`,
      `- 最小肘角 ${m.elbow_min_deg ?? "–"}°　对称性 ${m.symmetry ?? "–"}　速度衰减 ${m.speed_drop_pct ?? "–"}%`,
      `- 杠铃水平偏移 ${m.bar_horizontal_m ?? m.bar_horizontal_px ?? "–"}　峰值上升速度 ${m.peak_bar_velocity ?? "–"}`,
      `- 三关节伸展时机 髋 ${m.triple_hip_s ?? "–"} s / 膝 ${m.triple_knee_s ?? "–"} s / 踝 ${m.triple_ankle_s ?? "–"} s`,
      `- 接杠落差 ${m.catch_drop_m ?? m.catch_drop_px ?? "–"}`,
      "",
      "三、四层规则触发",
    ];
    (p.layers || []).forEach(L => {
      lines.push(`${L.id}) ${L.name}`);
      (L.hits || []).forEach(h => lines.push(`- ${h.text}`));
    });
    if (p.framework && p.framework.broken) lines.push(`- ${p.framework.text}`);
    else lines.push("- 框架检查：腔体对位、肩胛贴合、下肢力线、脊柱中立。框架散了就停组或降重。");
    lines.push("", "四、受试者结构与伤病");
    if (bl.ratios) lines.push(`- 骨节比例 股骨/躯干 ${bl.ratios.femurTorso ?? "–"}　股骨/胫骨 ${bl.ratios.femurTibia ?? "–"}　臂/躯干 ${bl.ratios.armTorso ?? "–"}`);
    else lines.push("- 尚未测算骨节比例");
    const limNames = Object.keys(bl.limits || {}).filter(k => bl.limits[k] && bl.limits[k] !== "ok");
    lines.push(limNames.length ? `- 体态受限：${limNames.map(k => k + "=" + bl.limits[k]).join("，")}` : "- 尚未形成结构受限清单");
    const inj = (profile.injuries || []).map(x => typeof x === "string" ? x : `${x.part || ""}${x.status ? "(" + x.status + ")" : ""}`).filter(Boolean);
    lines.push(inj.length ? `- 伤病史：${inj.join("、")}` : "- 伤病史：未填写");
    lines.push("", "五、组后体感", feel ? `- ${feel}` : "- 未填写");
    if (p.occluded) lines.push("", "部分关节点被遮挡，已自动过滤。");
    return lines.join("\n");
  }

  const SYSTEM_PROMPT = [
    "你是一名严谨的运动解剖与力量训练私教，工作框架参考 NSCA 动作分析、运动生物力学和代偿链排查。",
    "只根据用户提供的结构化证据包推理，不要编造未出现的测量值，不要给出医疗诊断。",
    "硬纪律：框架不能动。框架指腔体对位、肩胛贴合（下角贴住肋骨，不是把肩胛夹紧）、下肢力线、呼吸刚性、骨盆与脊柱中立。重量可以降、组数可以减，框架不能散。",
    "一旦框架散了，必须明确写出「停损红线：框架散了就停组或降重」，并点名正在代偿的部位。",
    "重点排查：深蹲为了小腿垂直而过度屈髋、骨盆后倾或腰椎代偿；划船腰借力、肘外飞、轨迹过高练成上背；侧平举耸肩、甩惯性、沉肩锁死、轨迹离开肩胛平面。",
    "标准按受试者体态和骨节结构适配，不要用一条僵硬的教科书角度去套所有人。疼痛部位往往不是问题部位。",
    "必须按下面四段输出，每段用对应标题：",
    "① 核心现象确认",
    "② 跨维度根因假设（串联体态/骨节/体感）",
    "③ 下一组立刻执行的 1–2 条动作提示",
    "④ 单变量排查实验与器械/热身微调",
    "语气具体、可执行。阈值与处方需提醒“需教练审核”。",
  ].join("\n");

  const DEFAULT_AI_BASE = "https://coachmind-deepseek-proxy.vercel.app";
  const OFFICIAL_AI_BASE = "https://api.deepseek.com";
  function normalizeAiBase(url) {
    return String(url || "").trim().replace(/\/$/, "");
  }
  function aiHostname(baseUrl) {
    const raw = normalizeAiBase(baseUrl);
    if (!raw) return "";
    try {
      const href = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : "https://" + raw;
      return new URL(href).hostname.toLowerCase();
    } catch (e) { return ""; }
  }
  function isOfficialDeepSeek(baseUrl) {
    return aiHostname(baseUrl) === "api.deepseek.com";
  }
  // 代理（vercel.app / workers.dev / 其它非官方源）可由服务端持有 Key，本机可以不填
  function isKeylessProxy(baseUrl) {
    const host = aiHostname(baseUrl);
    if (!host) return false;
    return host !== "api.deepseek.com";
  }
  function defaultAiSettings() {
    return { baseUrl: DEFAULT_AI_BASE, model: "deepseek-chat", apiKey: "" };
  }
  function loadAiSettings() {
    try {
      const raw = store().getItem(STORE_AI);
      const d = defaultAiSettings();
      if (!raw) return d;
      const x = JSON.parse(raw) || {};
      const apiKey = String(x.apiKey || "");
      let baseUrl = normalizeAiBase(x.baseUrl || d.baseUrl);
      // 从未改过旧默认官方地址、且本机没有 Key：自动改走 Vercel 代理
      const legacyDefault = !x.baseUrl || normalizeAiBase(x.baseUrl) === OFFICIAL_AI_BASE;
      if (!apiKey && legacyDefault && x.keepOfficial !== true) baseUrl = d.baseUrl;
      return {
        baseUrl,
        model: x.model === "deepseek-reasoner" ? "deepseek-reasoner" : "deepseek-chat",
        apiKey,
      };
    } catch (e) { return defaultAiSettings(); }
  }
  function saveAiSettings(s) {
    const d = defaultAiSettings();
    const baseUrl = normalizeAiBase(s && s.baseUrl || d.baseUrl);
    const clean = {
      baseUrl,
      model: s && s.model === "deepseek-reasoner" ? "deepseek-reasoner" : "deepseek-chat",
      apiKey: String(s && s.apiKey || ""),
      keepOfficial: isOfficialDeepSeek(baseUrl),
    };
    store().setItem(STORE_AI, JSON.stringify(clean));
    return { baseUrl: clean.baseUrl, model: clean.model, apiKey: clean.apiKey };
  }
  function canUseAi(settings) {
    const s = settings || loadAiSettings();
    return !!(s && (s.apiKey || isKeylessProxy(s.baseUrl)));
  }
  function hasAiKey() { return canUseAi(); }
  function aiHttpError(status, data, baseUrl) {
    const raw = data && data.error;
    const msg = String((raw && (raw.message || raw)) || (typeof data === "string" ? data : "") || "");
    if (Number(status) === 401 && /未配置 DeepSeek Key/.test(msg)) {
      if (/vercel\.app/i.test(String(baseUrl || ""))) {
        return "代理返回「未配置 DeepSeek Key」。请在 Vercel 项目的 Environment Variables 中添加 DEEPSEEK_API_KEY，或在「DeepSeek 设置」里粘贴个人 Key。";
      }
      return "接口返回「未配置 DeepSeek Key」。请在「DeepSeek 设置」里粘贴个人 Key，或改用已配置密钥的代理。";
    }
    return msg || ("接口返回 " + status);
  }
  function buildChatBody(evidence, settings) {
    const s = settings || loadAiSettings();
    return {
      model: s.model || "deepseek-chat",
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: String(evidence || "") },
      ],
      temperature: 0.3,
    };
  }
  function parseDeepSeek(resp) {
    let text = "";
    if (typeof resp === "string") {
      try { resp = JSON.parse(resp); } catch (e) { text = resp; }
    }
    if (!text && resp && typeof resp === "object") {
      text = (((resp.choices || [])[0] || {}).message || {}).content
        || resp.output_text || resp.content || "";
    }
    text = String(text || "").trim();
    const grab = (start, end) => {
      const i = text.indexOf(start);
      if (i < 0) return "";
      const from = i + start.length;
      const j = end ? text.indexOf(end, from) : -1;
      return text.slice(from, j < 0 ? text.length : j).trim();
    };
    const sections = {
      confirm: grab("①", "②") || grab("1.", "2.") || grab("核心现象", "根因"),
      cause: grab("②", "③") || grab("2.", "3.") || grab("根因", "下一组"),
      cue: grab("③", "④") || grab("3.", "4.") || grab("动作提示", "排查"),
      experiment: grab("④", null) || grab("4.", null) || grab("排查", null),
    };
    const ok = !!(text && (sections.confirm || sections.cause || /①|核心现象/.test(text)));
    return { ok, text, sections, raw: resp };
  }
  function cacheAi(id, payload) {
    try {
      const raw = store().getItem(STORE_AI_CACHE);
      const map = raw ? JSON.parse(raw) : {};
      map[String(id)] = Object.assign({ date: ymd(new Date()) }, payload);
      const keys = Object.keys(map);
      if (keys.length > 40) keys.slice(0, keys.length - 40).forEach(k => delete map[k]);
      store().setItem(STORE_AI_CACHE, JSON.stringify(map));
    } catch (e) { /* 忽略 */ }
  }
  function loadAiCache(id) {
    try {
      const raw = store().getItem(STORE_AI_CACHE);
      const map = raw ? JSON.parse(raw) : {};
      return map[String(id)] || null;
    } catch (e) { return null; }
  }

  function cameraGuide(moveId) {
    const m = byId(moveId) || decorate({ id: "general", name: "动作分析", pattern: "squat" });
    return { id: m.id, name: m.name, view: m.view, viewName: m.viewName, view2: m.view2, view2Name: m.view2Name, guide: m.guide, relay: m.relay, pattern: m.pattern };
  }

  const API = {
    PATTERNS, OLYMPIC, SPORT, K, MIN_VIS, STORE_CUSTOM, STORE_AI, SYSTEM_PROMPT, LIFT_ALIAS, FIT_TO_MODE,
    catalog, builtin, byId, search, addCustom, updateCustom, removeCustom, loadCustom,
    engineOf, needsPlate, needsSprintCalib, cameraGuide, viewOf, frameworkCheck: (move, series, profile) => (M && M.frameworkCheck ? M.frameworkCheck(move, series, profile) : null),
    OneEuro, Smoother, filterVisibility, smoothSequence,
    jointAngle, ang2, ang3, frameMetrics, seriesOf, barPath, tripleExtension,
    baselineOf, adjustThresholds, evaluateLayers, analyzeMove,
    evidencePack, defaultAiSettings, loadAiSettings, saveAiSettings, hasAiKey, canUseAi,
    isKeylessProxy, isOfficialDeepSeek, aiHttpError, DEFAULT_AI_BASE, OFFICIAL_AI_BASE,
    buildChatBody, parseDeepSeek, cacheAi, loadAiCache,
    pinyinOf, initialsOf, ymd, parseYmd,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = API; else root.MOVES = API;
})(typeof self !== "undefined" ? self : this);
