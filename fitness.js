/* 知练 CoachMind 健身增肌闭环：建档、停训适应、器械、四面体态、增肌课表、碳循环饮食
   纯计算，不碰界面，Node 里可直接测试（dev/test_fitness.js）。
   日期一律用 COACH.ymd / COACH.parseYmd。
   体态角度是 2D 照片投影，只作训练参考，不作医疗诊断。阈值、组次数、热量分配是经验模板，需教练审核。
   蛋白质底线参考 Jäger 2017（ISSN：多数训练者 1.4–2.0 g/kg；本模块按用户要求取 1.6–2.2 g/kg）。
   Mifflin-St Jeor 公式按教材共识处理，本库未单独核对其原始文献。 */
(function (root) {
  "use strict";
  const C = typeof module !== "undefined" && module.exports ? require("./coach.js") : root.COACH;
  const isF = Number.isFinite;
  const r1 = v => Math.round(v * 10) / 10, r0 = v => Math.round(v);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const DEG = 180 / Math.PI;
  const ymd = d => (C && C.ymd ? C.ymd(d) : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
  const parseYmd = s => (C && C.parseYmd ? C.parseYmd(s) : (() => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || "")); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(s); })());

  const GOALS = { hypertrophy: "增肌", fatloss: "减脂", recomp: "维持塑形" };
  const LAYOFFS = { none: "持续训练", "1-3": "停训 1–3 个月", "3-6": "停训 3–6 个月", "6+": "停训半年以上" };
  const INJURIES = {
    lumbar: { name: "腰椎不适", avoid: /传统硬拉|杠铃早安|早安式|大重量硬拉/, note: "腰椎不适：避开大重量传统硬拉和杠铃早安，改髋主导且脊柱更稳的变式。恢复训练须教练或康复师确认。" },
    knee: { name: "膝前痛 / 半月板", avoid: /跳深|跳跃弓步|深蹲跳|保加利亚.*跳/, note: "膝前痛或半月板：减少冲击跳跃，深蹲控制深度，膝与脚尖同向。有肿痛先停相关动作。" },
    shoulder: { name: "肩峰撞击 / 肩痛", avoid: /颈后推举|颈后|宽握卧推|大外展/, note: "肩痛：避开颈后推举和大外展宽握卧推，改中立握或对握、减小外展。疼痛加重即停。" },
    wrist: { name: "手腕不适", avoid: /杠铃弯举|腕屈伸大重量|倒立撑/, note: "手腕不适：优先中立握哑铃或器械，减少腕关节过度伸展负重。" },
    cardio: { name: "高血压 / 心血管注意", avoid: /力竭|憋气极限|最大重量/, note: "心血管注意：不做力竭和长时间憋气，组间充分恢复。训练前请医生评估，本模块不作医疗建议。" },
  };
  const EQUIP = [
    { k: "rack", name: "深蹲架与杠铃" },
    { k: "dumbbell", name: "哑铃" },
    { k: "bench", name: "可调卧推凳" },
    { k: "smith", name: "史密斯机" },
    { k: "cable", name: "龙门架 / 绳索" },
    { k: "pulldown", name: "高位下拉 / 坐姿划船" },
    { k: "machinePress", name: "固定推胸 / 推肩机" },
    { k: "legs", name: "腿举 / 哈克 / 腿屈伸腿弯举" },
    { k: "pullup", name: "引体双杠架" },
    { k: "band", name: "弹力带 / 徒手" },
  ];
  const EQUIP_KEYS = EQUIP.map(e => e.k);
  const VIEWS = [
    { k: "front", name: "正面" }, { k: "back", name: "背面" },
    { k: "left", name: "左侧面" }, { k: "right", name: "右侧面" },
  ];
  const LABELS = {
    unevenShoulder: "高低肩", pelvicLateral: "骨盆侧倾", kneeValgus: "膝内扣倾向", kneeVarus: "膝外翻倾向",
    forwardHead: "头前引", roundedShoulder: "圆肩 / 胸椎屈曲倾向", apt: "骨盆前倾倾向", ppt: "骨盆后倾倾向",
    kneeHyper: "膝超伸倾向",
  };
  // 2D 照片经验阈值（度或比值），需教练用真实照片校准
  const TH = {
    minVis: 0.45,
    shoulderTilt: 2.5, pelvisTilt: 2.5, shoulderMild: 1.5, pelvisMild: 1.5,
    valgus: 0.08, varus: -0.08,
    forwardHead: 12, forwardHeadMild: 8,
    roundShoulder: 18, apt: 8, ppt: -6,
    kneeHyper: 8,
    stanceMild: 0.18, stanceNotable: 0.32,
    photoErrDeg: 3,
  };

  const K = { nose: 0, lear: 7, rear: 8, ls: 11, rs: 12, lh: 23, rh: 24, lk: 25, rk: 26, la: 27, ra: 28 };

  function num(v, lo, hi) {
    const n = Number(v);
    if (!isF(n)) return null;
    if (lo != null && n < lo) return null;
    if (hi != null && n > hi) return null;
    return n;
  }
  function todayOf(d) { return ymd(d instanceof Date ? d : new Date()); }

  function defaultProfile() {
    return {
      height_cm: null, weight_kg: null, bodyFat: null, age: null, sex: "男",
      goal: "hypertrophy", layoff: "6+", days: 4, split3: "full", injuries: [],
      equipment: EQUIP_KEYS.slice(), photos: [],
      posture: { views: {}, labels: {}, metrics: {}, notes: [], manual: {} },
      calorieAdjust: 0, proteinPerKg: null, activity: null,
      planStart: null, swaps: {},
    };
  }

  function sanitizeProfile(raw) {
    const p = Object.assign(defaultProfile(), raw || {});
    p.height_cm = num(p.height_cm, 120, 230);
    p.weight_kg = num(p.weight_kg, 30, 250);
    p.bodyFat = p.bodyFat === "" || p.bodyFat == null ? null : num(p.bodyFat, 3, 60);
    p.age = num(p.age, 14, 80);
    p.sex = p.sex === "女" ? "女" : "男";
    p.goal = GOALS[p.goal] ? p.goal : "hypertrophy";
    p.layoff = LAYOFFS[p.layoff] ? p.layoff : "none";
    p.days = [3, 4, 5].includes(Number(p.days)) ? Number(p.days) : 4;
    p.injuries = [...new Set((p.injuries || []).filter(k => INJURIES[k]))];
    p.equipment = [...new Set((p.equipment || []).filter(k => EQUIP_KEYS.includes(k)))];
    if (!p.equipment.length) p.equipment = ["band"];
    p.photos = Array.isArray(p.photos) ? p.photos.slice(0, 10).map(x => ({
      id: String(x.id || ""), name: String(x.name || "器械").slice(0, 40),
      thumb: typeof x.thumb === "string" && x.thumb.length < 80000 ? x.thumb : "",
    })).filter(x => x.thumb) : [];
    p.calorieAdjust = num(p.calorieAdjust, -400, 400) || 0;
    p.proteinPerKg = p.proteinPerKg == null || p.proteinPerKg === "" ? null : num(p.proteinPerKg, 1.6, 2.2);
    p.activity = p.activity == null || p.activity === "" ? null : num(p.activity, 1.2, 1.9);
    p.planStart = /^\d{4}-\d{2}-\d{2}$/.test(p.planStart || "") ? p.planStart : null;
    p.swaps = p.swaps && typeof p.swaps === "object" ? p.swaps : {};
    p.posture = p.posture && typeof p.posture === "object" ? p.posture : { views: {}, labels: {}, metrics: {}, notes: [] };
    p.posture.views = p.posture.views || {};
    p.posture.labels = p.posture.labels || {};
    p.posture.metrics = p.posture.metrics || {};
    p.posture.manual = p.posture.manual && typeof p.posture.manual === "object" ? p.posture.manual : {};
    p.split3 = p.split3 === "ppl" ? "ppl" : "full";
    return p;
  }

  function profileErrors(p) {
    const e = [];
    if (!p.height_cm) e.push("请填写身高（120–230 cm）");
    if (!p.weight_kg) e.push("请填写体重（30–250 kg）");
    if (!p.age) e.push("请填写年龄（14–80 岁）");
    return e;
  }

  // 停训 ≥3 个月：前 2–4 周神经与肌腱恢复期
  function adaptOf(p, today = new Date()) {
    const layoff = p.layoff;
    const need = layoff === "3-6" || layoff === "6+";
    const weeks = layoff === "6+" ? 4 : layoff === "3-6" ? 3 : 0;
    const start = p.planStart || todayOf(today);
    const elapsed = Math.max(0, Math.floor((parseYmd(todayOf(today)) - parseYmd(start)) / 864e5));
    const weekIndex = Math.floor(elapsed / 7);
    const active = need && weekIndex < weeks;
    return {
      need, weeks, weekIndex, active, start,
      rir: active ? [3, 4] : [1, 2],
      setFactor: active ? (weekIndex < 2 ? 0.6 : 0.8) : 1,
      note: active
        ? `停训适应：第 ${weekIndex + 1}/${weeks} 周神经与肌腱恢复期。有效组数下调，RIR 保持 3–4，不盲目力竭。动作标准后再按渐进超负荷小幅加重量或次数。`
        : need ? "停训适应期已过：可以按目标组次数训练，仍以动作质量优先，每周小幅渐进。"
        : "当前按持续训练安排。仍建议每组留 1–2 次余力，动作变形就停。",
      overload: "渐进超负荷：同一动作连续两次课都能在目标次数上限完成、且 RIR 仍达标时，下次加重约 2.5–5%（上肢）或 5%（下肢）。做不到就先加 1 次，不加重量。",
    };
  }

  function activityOf(p) {
    if (p.activity) return p.activity;
    return p.days >= 5 ? 1.65 : p.days === 4 ? 1.55 : 1.45;
  }

  // ---------------- 动作库：只从已勾选器械里挑 ----------------
  const EX = [
    { id: "squat", name: "杠铃深蹲", pattern: "squat", muscles: "股四头肌、臀大肌、核心", equip: ["rack"], risk: ["knee"],
      cue: "杠铃在上背，足距约肩宽，膝与脚尖同向，髋膝同时屈，躯干保持稳定。",
      alts: ["goblet", "legpress", "smithSquat", "bwSquat"] },
    { id: "goblet", name: "高脚杯深蹲", pattern: "squat", muscles: "股四头肌、臀大肌", equip: ["dumbbell"], risk: ["knee"],
      cue: "哑铃贴胸，肘在膝内侧，蹲到大腿接近平行。", alts: ["bwSquat", "legpress"] },
    { id: "smithSquat", name: "史密斯深蹲", pattern: "squat", muscles: "股四头肌、臀大肌", equip: ["smith"], risk: ["knee"],
      cue: "轨迹固定，仍要膝对脚尖，不要把腰靠死在杠上。", alts: ["goblet", "legpress", "bwSquat"] },
    { id: "legpress", name: "腿举", pattern: "squat", muscles: "股四头肌、臀大肌", equip: ["legs"], risk: ["knee"],
      cue: "腰背贴垫，膝盖顺着脚尖方向，不要锁死膝关节。", alts: ["goblet", "bwSquat"] },
    { id: "bwSquat", name: "徒手深蹲", pattern: "squat", muscles: "股四头肌、臀大肌", equip: ["band"], risk: [],
      cue: "扶稳节奏，膝对脚尖，深度以腰不圆为准。", alts: ["goblet"] },
    { id: "rdl", name: "罗马尼亚硬拉", pattern: "hinge", muscles: "腘绳肌、臀大肌、竖脊肌", equip: ["rack"], risk: ["lumbar"],
      cue: "髋向后推，脊柱中立，杠铃贴腿下行，腘绳肌拉长后伸髋站起。",
      alts: ["dbRdl", "hipThrust", "cablePull"] },
    { id: "dbRdl", name: "哑铃罗马尼亚硬拉", pattern: "hinge", muscles: "腘绳肌、臀大肌", equip: ["dumbbell"], risk: ["lumbar"],
      cue: "膝微屈固定，髋铰链，哑铃贴近小腿。", alts: ["hipThrust", "cablePull", "bwHinge"] },
    { id: "deadlift", name: "传统硬拉", pattern: "hinge", muscles: "臀、腘绳、竖脊、背阔", equip: ["rack"], risk: ["lumbar"],
      cue: "杠铃贴胫骨，背阔收紧，先伸膝再伸髋。", alts: ["rdl", "hipThrust", "dbRdl"] },
    { id: "hipThrust", name: "臀推", pattern: "hinge", muscles: "臀大肌", equip: ["bench"], risk: [],
      cue: "上背靠凳，下巴微收，顶端伸髋不挺腰。", alts: ["dbRdl", "bwHinge"] },
    { id: "cablePull", name: "绳索直腿硬拉", pattern: "hinge", muscles: "腘绳肌、臀大肌", equip: ["cable"], risk: [],
      cue: "绳索从低位拉，髋铰链，腰不跟着甩。", alts: ["dbRdl", "bwHinge"] },
    { id: "bwHinge", name: "徒手髋铰链", pattern: "hinge", muscles: "腘绳肌、臀大肌", equip: ["band"], risk: [],
      cue: "双手沿大腿下滑，感受腘绳肌拉长。", alts: ["dbRdl"] },
    { id: "bench", name: "杠铃卧推", pattern: "hpress", muscles: "胸大肌、三角肌前束、肱三头肌", equip: ["rack", "bench"], risk: ["shoulder"],
      cue: "肩胛后缩下沉，握距约 1.5 倍肩宽，杠铃落到胸中下部，前臂接近垂直。",
      alts: ["dbBench", "machineChest", "pushup"] },
    { id: "dbBench", name: "哑铃卧推", pattern: "hpress", muscles: "胸大肌、肱三头肌", equip: ["dumbbell", "bench"], risk: ["shoulder"],
      cue: "对握或半对握，肘约 45–70°，不要沉肩外展过大。", alts: ["machineChest", "pushup"] },
    { id: "machineChest", name: "固定推胸", pattern: "hpress", muscles: "胸大肌、肱三头肌", equip: ["machinePress"], risk: [],
      cue: "肩胛贴垫，推到肘接近伸直但不锁死。", alts: ["dbBench", "pushup"] },
    { id: "pushup", name: "俯卧撑", pattern: "hpress", muscles: "胸大肌、肱三头肌、核心", equip: ["band"], risk: ["wrist"],
      cue: "身体一条线，肘约 45°，胸部接近地面。", alts: ["dbBench", "machineChest"] },
    { id: "ohp", name: "杠铃推举", pattern: "vpress", muscles: "三角肌、肱三头肌", equip: ["rack"], risk: ["shoulder"],
      cue: "核心收紧，杠铃从锁骨前推过头顶，不要过度后仰。", alts: ["dbPress", "machineShoulder", "landmine"] },
    { id: "dbPress", name: "哑铃推肩", pattern: "vpress", muscles: "三角肌、肱三头肌", equip: ["dumbbell"], risk: ["shoulder"],
      cue: "对握或半对握，肘在身体前侧，不要耸肩。", alts: ["machineShoulder", "pikePush"] },
    { id: "machineShoulder", name: "固定推肩", pattern: "vpress", muscles: "三角肌", equip: ["machinePress"], risk: [],
      cue: "背贴垫，推起时肩不向前顶。", alts: ["dbPress", "pikePush"] },
    { id: "landmine", name: "地雷管推举", pattern: "vpress", muscles: "三角肌、上胸", equip: ["rack"], risk: [],
      cue: "斜向上推，肩峰压力通常小于过头推举。", alts: ["dbPress", "machineShoulder"] },
    { id: "pikePush", name: "派克俯卧撑", pattern: "vpress", muscles: "三角肌、肱三头肌", equip: ["band"], risk: ["wrist", "shoulder"],
      cue: "髋抬高，头向地面方向下降。", alts: ["dbPress"] },
    { id: "pullup", name: "引体向上", pattern: "vpull", muscles: "背阔肌、肱二头肌", equip: ["pullup"], risk: ["shoulder"],
      cue: "肩胛先下沉，胸口靠近杠，避免甩腿借力。", alts: ["pulldown", "bandPulldown"] },
    { id: "pulldown", name: "高位下拉", pattern: "vpull", muscles: "背阔肌、肱二头肌", equip: ["pulldown"], risk: [],
      cue: "挺胸，肘向下向后，拉到锁骨附近，不要过度后仰。", alts: ["pullup", "bandPulldown"] },
    { id: "bandPulldown", name: "弹力带下拉", pattern: "vpull", muscles: "背阔肌", equip: ["band"], risk: [],
      cue: "带子固定在高处，肘向下拉。", alts: ["pulldown"] },
    { id: "row", name: "杠铃划船", pattern: "hpull", muscles: "背阔、菱形肌、三角肌后束", equip: ["rack"], risk: ["lumbar"],
      cue: "髋铰链稳住，杠铃拉向下腹，肩胛后收。", alts: ["dbRow", "cableRow", "seatRow"] },
    { id: "dbRow", name: "单臂哑铃划船", pattern: "hpull", muscles: "背阔肌、菱形肌", equip: ["dumbbell", "bench"], risk: [],
      cue: "一手一膝撑凳，肘贴身拉向髋。", alts: ["cableRow", "seatRow", "bandRow"] },
    { id: "seatRow", name: "坐姿划船", pattern: "hpull", muscles: "背阔、菱形肌", equip: ["pulldown"], risk: [],
      cue: "躯干稳定，肘向后拉，肩不耸。", alts: ["cableRow", "dbRow"] },
    { id: "cableRow", name: "绳索划船", pattern: "hpull", muscles: "背阔、菱形肌", equip: ["cable"], risk: [],
      cue: "先沉肩再拉，还原时肩胛前伸但不圆背塌腰。", alts: ["dbRow", "bandRow"] },
    { id: "bandRow", name: "弹力带划船", pattern: "hpull", muscles: "上背", equip: ["band"], risk: [],
      cue: "带子固定，肘向后拉。", alts: ["dbRow"] },
    { id: "lunge", name: "哑铃弓步", pattern: "lunge", muscles: "股四头肌、臀大肌", equip: ["dumbbell"], risk: ["knee"],
      cue: "前膝对脚尖，后膝接近地面，躯干直立。", alts: ["splitSquat", "legpress"] },
    { id: "splitSquat", name: "分腿蹲", pattern: "lunge", muscles: "股四头肌、臀大肌", equip: ["band"], risk: ["knee"],
      cue: "步距稳定，前膝不内扣。", alts: ["lunge", "bwSquat"] },
    { id: "legCurl", name: "腿弯举", pattern: "hinge", muscles: "腘绳肌", equip: ["legs"], risk: [],
      cue: "髋贴垫，用腘绳肌把脚跟拉向臀部。", alts: ["dbRdl", "bwHinge"] },
    { id: "legExt", name: "腿屈伸", pattern: "squat", muscles: "股四头肌", equip: ["legs"], risk: ["knee"],
      cue: "膝与器械轴对齐，顶端不甩。", alts: ["goblet", "bwSquat"] },
    { id: "facePull", name: "面拉", pattern: "hpull", muscles: "三角肌后束、肩袖、中下斜方", equip: ["cable"], risk: [],
      cue: "绳索拉向面部，外旋，肩胛后收下沉。", alts: ["bandFace", "dbRear"] },
    { id: "bandFace", name: "弹力带面拉", pattern: "hpull", muscles: "三角肌后束、肩袖", equip: ["band"], risk: [],
      cue: "拉向面部并外旋。", alts: ["dbRear"] },
    { id: "dbRear", name: "俯身飞鸟", pattern: "hpull", muscles: "三角肌后束", equip: ["dumbbell"], risk: ["lumbar"],
      cue: "髋铰链，肘微屈向两侧打开。", alts: ["bandFace"] },
    { id: "curl", name: "哑铃弯举", pattern: "arm", muscles: "肱二头肌", equip: ["dumbbell"], risk: ["wrist"],
      cue: "肘固定在体侧，不要甩腰。", alts: ["cableCurl", "bandCurl"] },
    { id: "cableCurl", name: "绳索弯举", pattern: "arm", muscles: "肱二头肌", equip: ["cable"], risk: [],
      cue: "肘不前后晃。", alts: ["bandCurl"] },
    { id: "bandCurl", name: "弹力带弯举", pattern: "arm", muscles: "肱二头肌", equip: ["band"], risk: [],
      cue: "踩住带子，肘固定。", alts: ["cableCurl"] },
    { id: "pushdown", name: "绳索下压", pattern: "arm", muscles: "肱三头肌", equip: ["cable"], risk: [],
      cue: "肘贴身，前臂下压到伸直。", alts: ["dbExt", "benchDip"] },
    { id: "dbExt", name: "哑铃臂屈伸", pattern: "arm", muscles: "肱三头肌", equip: ["dumbbell"], risk: ["shoulder"],
      cue: "上臂稳定，只动前臂。", alts: ["benchDip"] },
    { id: "benchDip", name: "凳上臂屈伸", pattern: "arm", muscles: "肱三头肌", equip: ["bench"], risk: ["shoulder"],
      cue: "肩下沉，下降到上臂接近平行。", alts: ["pushdown"] },
    { id: "lateral", name: "哑铃侧平举", pattern: "vpress", muscles: "三角肌中束", equip: ["dumbbell"], risk: ["shoulder"],
      cue: "肘微屈，抬到约肩高，不要借摆。", alts: ["cableLateral"] },
    { id: "cableLateral", name: "绳索侧平举", pattern: "vpress", muscles: "三角肌中束", equip: ["cable"], risk: ["shoulder"],
      cue: "身体稳定，抬到肩高。", alts: ["lateral"] },
  ];
  const byEx = id => EX.find(e => e.id === id);

  function hasEquip(need, have) {
    return (need || []).every(k => have.includes(k));
  }
  function blocked(ex, injuries) {
    if (!ex) return true;
    for (const k of injuries || []) {
      const R = INJURIES[k];
      if (R && R.avoid.test(ex.name)) return true;
      if (k === "lumbar" && (ex.id === "deadlift" || ex.id === "row")) return true;
      if (k === "shoulder" && (ex.id === "ohp" || ex.id === "bench" || ex.id === "pikePush")) return true;
      if (k === "knee" && (ex.risk || []).includes("knee") && /弓步|腿屈伸/.test(ex.name)) return true;
      if (k === "wrist" && (ex.id === "pushup" || ex.id === "curl")) return true;
      if (k === "cardio" && /力竭/.test(ex.name)) return true;
    }
    return false;
  }
  function pickExercise(id, p) {
    const have = p.equipment, inj = p.injuries;
    const tryOne = eid => {
      const e = byEx(eid);
      if (!e) return null;
      if (!hasEquip(e.equip, have)) return null;
      if (blocked(e, inj)) return null;
      return e;
    };
    const first = tryOne(id);
    if (first) return { ex: first, swapped: false, from: id };
    const src = byEx(id);
    for (const alt of (src && src.alts) || []) {
      const e = tryOne(alt);
      if (e) return { ex: e, swapped: true, from: id, reason: inj.length ? "伤病或器械限制，已换成安全变式" : "当前器械没有原动作，已换成可做变式" };
    }
    for (const e of EX) {
      if (src && e.pattern === src.pattern && tryOne(e.id)) return { ex: e, swapped: true, from: id, reason: "已换成同模式可做动作" };
    }
    const bw = tryOne("bwSquat") || EX.find(e => hasEquip(e.equip, have) && !blocked(e, inj));
    return bw ? { ex: bw, swapped: true, from: id, reason: "器械很少，已换成徒手或弹力带动作" } : null;
  }
  function alternatives(id, p) {
    const src = byEx(id); if (!src) return [];
    return EX.filter(e => e.pattern === src.pattern && e.id !== id && hasEquip(e.equip, p.equipment) && !blocked(e, p.injuries));
  }

  // ---------------- 体态几何 ----------------
  const ok = (f, i) => f && f[i] && isF(f[i][0]) && isF(f[i][1]) && (f[i][2] == null || f[i][2] >= TH.minVis);
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  function lineTilt(a, b) {
    // 画面 y 向下：左低右高为正。返回相对水平的倾角（°）
    return Math.atan2(b[1] - a[1], b[0] - a[0]) * DEG;
  }
  function fromVertical(lower, upper) {
    return Math.atan2(upper[0] - lower[0], lower[1] - upper[1]) * DEG;
  }
  function ang(a, b, c) {
    const v1 = [a[0] - b[0], a[1] - b[1]], v2 = [c[0] - b[0], c[1] - b[1]];
    const n = Math.hypot(...v1) * Math.hypot(...v2);
    if (!n) return NaN;
    return Math.acos(clamp((v1[0] * v2[0] + v1[1] * v2[1]) / n, -1, 1)) * DEG;
  }
  function valgusOf(f, s) {
    const h = f[s === "l" ? K.lh : K.rh], k = f[s === "l" ? K.lk : K.rk], a = f[s === "l" ? K.la : K.ra];
    const oh = f[s === "l" ? K.rh : K.lh];
    if (![h, k, a, oh].every(p => p && isF(p[0]))) return NaN;
    const hipW = Math.abs(h[0] - oh[0]); if (hipW < 1) return NaN;
    const t = (k[1] - h[1]) / ((a[1] - h[1]) || 1e-9), lineX = h[0] + t * (a[0] - h[0]);
    const inward = Math.sign(oh[0] - h[0]);
    return ((k[0] - lineX) * inward) / hipW;
  }
  function gradeAbs(v, mild, notable) {
    if (!isF(v)) return "unknown";
    const a = Math.abs(v);
    if (a < mild) return "ok";
    if (a < notable) return "mild";
    return "notable";
  }

  function analyzeView(view, lm) {
    const notes = [];
    if (!lm || lm.length < 29) return { ok: false, view, notes: ["没有识别到人体关键点"] };
    const m = { view };
    if (view === "front" || view === "back") {
      if (!(ok(lm, K.ls) && ok(lm, K.rs) && ok(lm, K.lh) && ok(lm, K.rh))) return { ok: false, view, notes: ["肩或髋看不清，请全身入镜、光线均匀"] };
      m.shoulderTilt = r1(lineTilt(lm[K.ls], lm[K.rs]));
      m.pelvisTilt = r1(lineTilt(lm[K.lh], lm[K.rh]));
      m.shoulderGrade = gradeAbs(m.shoulderTilt, TH.shoulderMild, TH.shoulderTilt);
      m.pelvisGrade = gradeAbs(m.pelvisTilt, TH.pelvisMild, TH.pelvisTilt);
      if (view === "front" && ok(lm, K.lk) && ok(lm, K.rk) && ok(lm, K.la) && ok(lm, K.ra)) {
        m.valgusL = r1(valgusOf(lm, "l") * 100) / 100;
        m.valgusR = r1(valgusOf(lm, "r") * 100) / 100;
        const vmax = Math.max(m.valgusL, m.valgusR), vmin = Math.min(m.valgusL, m.valgusR);
        m.kneeTrend = vmax > TH.valgus ? "valgus" : vmin < TH.varus ? "varus" : "ok";
      }
      if (view === "back") {
        const hipW = Math.abs(lm[K.lh][0] - lm[K.rh][0]) || 1;
        const stanceL = ok(lm, K.la) && ok(lm, K.lh) ? Math.abs(lm[K.la][0] - lm[K.lh][0]) : NaN;
        const stanceR = ok(lm, K.ra) && ok(lm, K.rh) ? Math.abs(lm[K.ra][0] - lm[K.rh][0]) : NaN;
        m.stanceAsym = isF(stanceL) && isF(stanceR) ? r1(Math.abs(stanceL - stanceR) / hipW * 100) / 100 : null;
        m.stanceGrade = !isF(m.stanceAsym) ? "unknown" : m.stanceAsym < TH.stanceMild ? "ok" : m.stanceAsym < TH.stanceNotable ? "mild" : "notable";
      }
    } else {
      const left = view === "left";
      const ear = left ? K.lear : K.rear, sh = left ? K.ls : K.rs, hp = left ? K.lh : K.rh, kn = left ? K.lk : K.rk, an = left ? K.la : K.ra;
      const ear2 = left ? K.rear : K.lear, sh2 = left ? K.rs : K.ls;
      const useEar = ok(lm, ear) ? ear : (ok(lm, ear2) ? ear2 : null);
      const useSh = ok(lm, sh) ? sh : (ok(lm, sh2) ? sh2 : null);
      if (useEar == null || useSh == null || !ok(lm, hp)) return { ok: false, view, notes: ["侧面请露出耳、肩、髋，镜头平视腰腹"] };
      const facing = ok(lm, K.nose) ? Math.sign(lm[K.nose][0] - lm[useSh][0]) || 1 : (left ? -1 : 1);
      const earFwd = (lm[useEar][0] - lm[useSh][0]) * facing;
      const neck = Math.hypot(lm[useEar][0] - lm[useSh][0], lm[useEar][1] - lm[useSh][1]) || 1;
      m.forwardHeadDeg = r1(Math.atan2(earFwd, Math.max(neck * 0.35, lm[useSh][1] - lm[useEar][1])) * DEG);
      m.forwardHeadGrade = m.forwardHeadDeg < TH.forwardHeadMild ? "ok" : m.forwardHeadDeg < TH.forwardHead ? "mild" : "notable";
      m.roundShoulderDeg = r1(Math.abs(fromVertical(lm[hp], lm[useSh])));
      m.roundShoulderGrade = m.roundShoulderDeg < 10 ? "ok" : m.roundShoulderDeg < TH.roundShoulder ? "mild" : "notable";
      const hipFwd = (lm[hp][0] - lm[useSh][0]) * facing;
      m.pelvisHint = hipFwd > neck * 0.12 ? "apt" : hipFwd < -neck * 0.12 ? "ppt" : "neutral";
      if (ok(lm, kn) && ok(lm, an)) {
        m.kneeAngle = r1(ang(lm[hp], lm[kn], lm[an]));
        const kneeBehind = (lm[kn][0] - (lm[hp][0] + lm[an][0]) / 2) * facing < 0;
        m.kneeHyper = m.kneeAngle > 180 - TH.kneeHyper && kneeBehind ? "notable" : m.kneeAngle > 175 ? "mild" : "ok";
      }
    }
    notes.push(`2D 拍照误差大约 ±${TH.photoErrDeg}°。请穿贴身衣物，镜头平视腰腹高度，距离约 2–3 米。结果只作训练参考，不作医疗诊断。`);
    return { ok: true, view, metrics: m, notes };
  }

  function mergePosture(views) {
    const labels = {}, metrics = {}, notes = [];
    const take = (view, key, label, grade) => {
      const g = grade || "unknown";
      metrics[view + "." + key] = views[view] && views[view].metrics ? views[view].metrics[key] : null;
      if (g === "notable" || g === "mild") labels[label] = labels[label] === "notable" ? "notable" : g;
    };
    for (const v of ["front", "back"]) {
      const A = views[v]; if (!A || !A.ok) continue;
      take(v, "shoulderTilt", "unevenShoulder", A.metrics.shoulderGrade);
      take(v, "pelvisTilt", "pelvicLateral", A.metrics.pelvisGrade);
      if (v === "front" && A.metrics.kneeTrend === "valgus") labels.kneeValgus = "notable";
      if (v === "front" && A.metrics.kneeTrend === "varus") labels.kneeVarus = "mild";
      notes.push(...(A.notes || []));
    }
    for (const v of ["left", "right"]) {
      const A = views[v]; if (!A || !A.ok) continue;
      take(v, "forwardHeadDeg", "forwardHead", A.metrics.forwardHeadGrade);
      take(v, "roundShoulderDeg", "roundedShoulder", A.metrics.roundShoulderGrade);
      if (A.metrics.pelvisHint === "apt") labels.apt = labels.apt || "mild";
      if (A.metrics.pelvisHint === "ppt") labels.ppt = labels.ppt || "mild";
      if (A.metrics.kneeHyper === "notable" || A.metrics.kneeHyper === "mild") labels.kneeHyper = A.metrics.kneeHyper;
      notes.push(...(A.notes || []));
    }
    return { labels, metrics, notes: [...new Set(notes)] };
  }

  const CORRECT = {
    forwardHead: { tight: "胸锁乳突肌、枕下肌群可能偏紧", weak: "颈深屈肌可能偏弱", drills: ["收下巴点头 2×8", "靠墙站立收下颌 3×20 秒"] },
    roundedShoulder: { tight: "胸小肌、胸大肌可能偏紧", weak: "中下斜方肌、菱形肌可能偏弱", drills: ["门框胸肌拉伸 2×30 秒", "YTWL 各 8 次", "面拉或弹力带面拉 2×12"] },
    apt: { tight: "髂腰肌、竖脊肌可能偏紧", weak: "腹横肌、臀大肌可能偏弱", drills: ["半跪姿髋屈肌拉伸 2×30 秒/侧", "死虫 2×8/侧", "臀桥 2×12"] },
    ppt: { tight: "腘绳肌可能偏紧", weak: "髋屈肌控制可能不足", drills: ["腘绳肌轻拉伸 2×30 秒", "死虫保持腰椎中立"] },
    unevenShoulder: { tight: "一侧上斜方或肩胛提肌可能偏紧", weak: "对侧中下斜方、前锯肌可能偏弱", drills: ["侧桥 2×20 秒/侧", "单臂农夫行走或提箱行走"] },
    pelvicLateral: { tight: "一侧腰方肌可能偏紧", weak: "臀中肌可能偏弱", drills: ["侧卧抬腿 2×12/侧", "蚌式开合 2×12/侧", "单腿臀桥 2×8/侧"] },
    kneeValgus: { tight: "内收肌可能偏紧", weak: "臀中肌、髋外旋肌可能偏弱", drills: ["蚌式开合 2×12/侧", "弹力带侧走 2×10 步"] },
    kneeVarus: { tight: "髋外旋肌可能偏紧", weak: "内收与膝控制需观察", drills: ["靠墙静蹲，膝对脚尖 2×20 秒"] },
    kneeHyper: { tight: "小腿后侧可能偏紧", weak: "腘绳肌与股四头肌的末端控制可能不足", drills: ["靠墙微屈膝站立 3×20 秒", "臀桥末端不锁膝"] },
  };

  function correctionsOf(labels) {
    const keys = Object.keys(labels || {}).filter(k => labels[k] && labels[k] !== "ok" && CORRECT[k]);
    const drills = [], anatomy = [];
    keys.forEach(k => {
      anatomy.push(`${LABELS[k]}：${CORRECT[k].tight}；${CORRECT[k].weak}`);
      CORRECT[k].drills.forEach(d => { if (!drills.includes(d)) drills.push(d); });
    });
    return { keys, anatomy, drills };
  }

  function applyManualLabels(auto, manual) {
    const labels = Object.assign({}, auto || {});
    Object.keys(manual || {}).forEach(k => {
      if (!LABELS[k]) return;
      if (manual[k] === false || manual[k] === "ok" || manual[k] === "") delete labels[k];
      else labels[k] = manual[k] === true ? "notable" : manual[k];
    });
    return labels;
  }

  // ---------------- 周课表 ----------------
  const SPLIT = {
    3: [
      { dow: 0, parts: "全身 A", pattern: "fullA", carb: "high", size: "large" },
      { dow: 2, parts: "全身 B", pattern: "fullB", carb: "mid", size: "mid" },
      { dow: 4, parts: "全身 C", pattern: "fullC", carb: "high", size: "large" },
    ],
    "3ppl": [
      { dow: 0, parts: "推", pattern: "push", carb: "mid", size: "mid" },
      { dow: 2, parts: "拉", pattern: "pull", carb: "high", size: "large" },
      { dow: 4, parts: "腿", pattern: "legs", carb: "high", size: "large" },
    ],
    4: [
      { dow: 0, parts: "上肢", pattern: "upper", carb: "mid", size: "mid" },
      { dow: 1, parts: "下肢", pattern: "lower", carb: "high", size: "large" },
      { dow: 3, parts: "上肢", pattern: "upper", carb: "mid", size: "mid" },
      { dow: 4, parts: "下肢", pattern: "lower", carb: "high", size: "large" },
    ],
    5: [
      { dow: 0, parts: "胸", pattern: "chest", carb: "mid", size: "mid" },
      { dow: 1, parts: "背", pattern: "back", carb: "high", size: "large" },
      { dow: 2, parts: "腿", pattern: "legs", carb: "high", size: "large" },
      { dow: 4, parts: "肩", pattern: "shoulder", carb: "mid", size: "mid" },
      { dow: 5, parts: "手臂", pattern: "arms", carb: "low", size: "small" },
    ],
  };
  const PATTERN_EX = {
    fullA: ["squat", "bench", "row", "rdl", "facePull"],
    fullB: ["rdl", "ohp", "pulldown", "lunge", "curl"],
    fullC: ["legpress", "dbBench", "seatRow", "hipThrust", "pushdown"],
    upper: ["bench", "row", "ohp", "pulldown", "lateral", "curl"],
    lower: ["squat", "rdl", "lunge", "legCurl", "hipThrust"],
    chest: ["bench", "dbBench", "pushup", "pushdown"],
    back: ["pulldown", "row", "seatRow", "facePull", "curl"],
    legs: ["squat", "rdl", "legpress", "lunge", "legCurl"],
    shoulder: ["ohp", "lateral", "facePull", "dbRear"],
    arms: ["curl", "pushdown", "cableCurl", "dbExt"],
    push: ["bench", "ohp", "dbBench", "lateral", "pushdown"],
    pull: ["pulldown", "row", "seatRow", "facePull", "curl"],
  };
  const WEEKDAY = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

  function schemeOf(p, adapt, compound) {
    const rir = adapt.rir;
    let sets = compound ? 3 : 2;
    if (p.goal === "hypertrophy") sets = compound ? 4 : 3;
    if (p.goal === "fatloss") sets = compound ? 3 : 2;
    sets = Math.max(2, Math.round(sets * adapt.setFactor));
    const reps = compound ? (adapt.active ? "8–10" : "6–10") : "10–15";
    const rest = compound ? (adapt.active ? 120 : 90) : 60;
    return { sets, reps, rir: `${rir[0]}–${rir[1]}`, rest, text: `${sets} × ${reps}　RIR ${rir[0]}–${rir[1]}　组间 ${rest} 秒` };
  }

  function buildDay(slot, p, adapt, corr) {
    const ids = PATTERN_EX[slot.pattern] || [];
    const main = [];
    ids.forEach(id => {
      const want = (p.swaps && p.swaps[slot.pattern + ":" + id]) || id;
      const picked = pickExercise(want, p);
      if (!picked) return;
      const compound = !["arm", "hpull"].includes(picked.ex.pattern) || ["row", "pulldown", "pullup", "facePull"].includes(picked.ex.id);
      const sch = schemeOf(p, adapt, ["squat", "hinge", "hpress", "vpress", "vpull", "lunge"].includes(picked.ex.pattern));
      main.push({
        id: picked.ex.id, from: id, name: picked.ex.name, muscles: picked.ex.muscles, cue: picked.ex.cue,
        swapped: picked.swapped || want !== id, reason: picked.reason || (want !== id ? "已按你的替换选择" : ""),
        sets: sch.sets, reps: sch.reps, rir: sch.rir, rest: sch.rest, scheme: sch.text,
        alts: alternatives(picked.ex.id, p).map(a => ({ id: a.id, name: a.name })),
      });
    });
    const warm = ["5 分钟轻松骑车或快走，身体微微出汗", "动态活动：绕肩、髋绕环、徒手深蹲 8 次"].concat(corr.drills.slice(0, 6));
    return {
      dow: slot.dow, day: WEEKDAY[slot.dow], parts: slot.parts, carb: slot.carb, size: slot.size,
      warm, main, notes: [],
    };
  }

  function weekPlan(raw, today = new Date()) {
    const p = sanitizeProfile(raw);
    const err = profileErrors(p);
    const adapt = adaptOf(p, today);
    const labels = applyManualLabels((p.posture && p.posture.labels) || {}, (p.posture && p.posture.manual) || {});
    const corr = correctionsOf(labels);
    const start = p.planStart || todayOf(today);
    const monday = (() => { const d = parseYmd(todayOf(today)); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return ymd(d); })();
    const slots = p.days === 3 && p.split3 === "ppl" ? SPLIT["3ppl"] : SPLIT[p.days];
    const days = [];
    for (let dow = 0; dow < 7; dow++) {
      const slot = slots.find(s => s.dow === dow);
      const date = parseYmd(monday); date.setDate(date.getDate() + dow);
      if (!slot) {
        days.push({ dow, day: WEEKDAY[dow], date: ymd(date), rest: true, parts: "休息", carb: "low", size: "rest", warm: ["轻松散步或拉伸 10–20 分钟"], main: [] });
      } else {
        const d = buildDay(slot, p, adapt, corr);
        d.date = ymd(date); d.rest = false;
        days.push(d);
      }
    }
    const notes = [adapt.note, adapt.overload];
    p.injuries.forEach(k => notes.push(INJURIES[k].note));
    if (corr.drills.length) notes.push("体态筛查的纠正练习已写入每天热身激活块，需教练结合现场观察确认。");
    notes.push("组次数、RIR 与休息是经验模板，需教练审核。疼痛、麻木或动作变形时停止该动作。");
    return { ok: !err.length, errors: err, profile: p, adapt, labels, corrections: corr, start, monday, days, notes };
  }

  function swapMove(plan, date, fromId, toId) {
    const p = plan.profile;
    const day = plan.days.find(d => d.date === date);
    if (!day || day.rest) return plan;
    const slots = p.days === 3 && p.split3 === "ppl" ? SPLIT["3ppl"] : SPLIT[p.days];
    const slot = slots.find(s => s.dow === day.dow);
    p.swaps = Object.assign({}, p.swaps, { [slot.pattern + ":" + fromId]: toId });
    return weekPlan(p, plan.monday ? parseYmd(plan.monday) : new Date());
  }

  // ---------------- 碳循环 ----------------
  function bmrOf(p) {
    const w = p.weight_kg, h = p.height_cm, a = p.age;
    if (!(w && h && a)) return null;
    const base = 10 * w + 6.25 * h - 5 * a;
    return p.sex === "女" ? base - 161 : base + 5;
  }
  function proteinPerKg(p) {
    if (p.proteinPerKg) return p.proteinPerKg;
    return p.goal === "fatloss" ? 2.2 : p.goal === "recomp" ? 2.0 : 1.8;
  }
  function targetKcal(p, tdee) {
    let adj = 0;
    if (p.goal === "hypertrophy") adj = 275;
    else if (p.goal === "fatloss") adj = -400;
    adj += p.calorieAdjust || 0;
    if (p.goal === "hypertrophy") adj = clamp(adj, 150, 450);
    if (p.goal === "fatloss") adj = clamp(adj, -600, -200);
    if (p.goal === "recomp") adj = clamp(p.calorieAdjust || 0, -200, 200);
    return Math.round(tdee + adj);
  }

  function macrosFor(kcal, proteinG, carbType) {
    const pK = proteinG * 4;
    let fatPct = carbType === "high" ? 0.20 : carbType === "low" ? 0.35 : 0.28;
    let fatG = Math.round(kcal * fatPct / 9);
    let carbG = Math.round((kcal - pK - fatG * 9) / 4);
    if (carbG < 40) {
      fatG = Math.max(20, Math.round((kcal - pK - 40 * 4) / 9));
      carbG = Math.round((kcal - pK - fatG * 9) / 4);
    }
    const used = proteinG * 4 + carbG * 4 + fatG * 9;
    return { kcal: Math.round(used), protein: proteinG, carb: Math.max(0, carbG), fat: Math.max(0, fatG) };
  }

  function dietPlan(raw, week, today = new Date()) {
    const p = sanitizeProfile(raw);
    const err = profileErrors(p);
    const W = week && week.days ? week : weekPlan(p, today);
    const bmr = bmrOf(p);
    if (!bmr) return { ok: false, errors: err.length ? err : ["建档数据不足，无法计算热量"], days: [] };
    const act = activityOf(p);
    const tdee = Math.round(bmr * act);
    const target = targetKcal(p, tdee);
    const proteinG = Math.round(p.weight_kg * proteinPerKg(p));
    const types = W.days.map(d => d.carb || (d.rest ? "low" : "mid"));
    const nH = types.filter(t => t === "high").length, nL = types.filter(t => t === "low").length, nM = 7 - nH - nL;
    // 让周均热量等于目标：高碳日上调、低碳日下调
    const swing = 0.12;
    let highK = Math.round(target * (1 + swing)), lowK = Math.round(target * (1 - swing)), midK = target;
    const sum0 = nH * highK + nM * midK + nL * lowK;
    const drift = Math.round((sum0 - target * 7) / 7);
    highK -= drift; midK -= drift; lowK -= drift;
    const days = W.days.map((d, i) => {
      const carb = types[i];
      const kcal0 = carb === "high" ? highK : carb === "low" ? lowK : midK;
      const mac = macrosFor(kcal0, proteinG, carb);
      const train = !d.rest;
      const peri = !train ? "休息日把蛋白质均匀分到三餐，碳水放在白天，晚上不必刻意加餐。"
        : carb === "high" ? "练前 1–2 小时安排一餐含碳水；练后 1 小时内补充碳水和蛋白质，帮助糖原恢复。"
        : carb === "mid" ? "练前适量碳水和蛋白质；练后正常进餐即可，不必额外堆大量脂肪。"
        : "小肌群或恢复日：碳水减少，用鸡蛋、鱼、坚果等补足脂肪和蛋白质。";
      return {
        date: d.date, day: d.day, parts: d.parts, rest: !!d.rest, carb, carbName: carb === "high" ? "高碳日" : carb === "low" ? "低碳日" : "中碳日",
        kcal: mac.kcal, protein: mac.protein, carbG: mac.carb, fat: mac.fat, peri,
      };
    });
    const avg = days.reduce((s, d) => s + d.kcal, 0) / 7;
    const carbH = days.filter(d => d.carb === "high").map(d => d.carbG);
    const carbM = days.filter(d => d.carb === "mid").map(d => d.carbG);
    const carbL = days.filter(d => d.carb === "low").map(d => d.carbG);
    const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;
    return {
      ok: !err.length, errors: err, bmr: Math.round(bmr), tdee, activity: act, target, proteinG,
      proteinPerKg: proteinPerKg(p), goal: p.goal, adjust: p.calorieAdjust || 0,
      days, weekAvg: Math.round(avg),
      carbOrder: { high: mean(carbH), mid: mean(carbM), low: mean(carbL) },
      notes: [
        `基础代谢按 Mifflin-St Jeor 估算 ${Math.round(bmr)} kcal，活动系数 ${act}（经验值），维持热量约 ${tdee} kcal。`,
        `蛋白质底线 ${proteinG} g/天（${proteinPerKg(p)} g/kg，范围 1.6–2.2；Jäger 2017）。`,
        p.goal === "hypertrophy" ? "增肌按适度盈余约 +200–350 kcal，可在下方微调。" : p.goal === "fatloss" ? "减脂按适度缺口约 −300–500 kcal，可在下方微调。" : "维持塑形按接近维持热量安排。",
        "碳循环按当天训练部位划分：大肌群高碳、常规训练中碳、手臂或休息低碳。数字是起点，需结合体重趋势和教练意见调整。本模块不作医疗营养处方。",
      ],
    };
  }

  function videoFeedback(techId, summary) {
    const t = techId || "";
    const notes = [];
    const knee = summary && (summary.knee_min_deg ?? summary.landing_knee_min_deg);
    const hip = summary && summary.hip_min_deg;
    const trunk = summary && summary.trunk_lean_max_deg;
    if (/squat/.test(t) && isF(knee) && knee > 110) notes.push("最低点膝角偏大，下蹲深度可能不够。先确认髋膝一起屈、腰不圆，再考虑加深。");
    if (/squat/.test(t) && isF(trunk) && trunk > 45) notes.push("躯干前倾偏多。检查踝背屈和核心是否能让胸部保持较直立。");
    if (/rdl|hinge|dead/.test(t) && isF(hip) && hip > 80) notes.push("髋铰链幅度可能不足。先把髋向后推、脊柱保持中立，再增加下放深度。");
    if (/bench|press/.test(t) && isF(summary && summary.elbow_min_deg) && summary.elbow_min_deg > 100) notes.push("肘关节下降不够，推的行程偏短。在肩不痛的前提下让上臂下降到接近躯干两侧。");
    if (/row|pull|lat/.test(t)) notes.push("拉类动作看肩胛是否先下沉后收，避免只用手臂把重量拽起来。");
    if (!notes.length) notes.push("已对照技术库要点。请逐帧看力线、关节是否对线和有没有代偿，再决定要不要改动作。");
    notes.push("视频角度受拍摄平面影响，只作训练参考。");
    return notes;
  }

  const API = {
    GOALS, LAYOFFS, INJURIES, EQUIP, EQUIP_KEYS, VIEWS, LABELS, TH, EX, CORRECT, SPLIT, WEEKDAY,
    defaultProfile, sanitizeProfile, profileErrors, adaptOf, activityOf, todayOf,
    pickExercise, alternatives, hasEquip, blocked, byEx,
    analyzeView, mergePosture, correctionsOf, applyManualLabels,
    weekPlan, swapMove, bmrOf, dietPlan, videoFeedback, ymd, parseYmd,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = API; else root.FITNESS = API;
})(typeof self !== "undefined" ? self : this);
