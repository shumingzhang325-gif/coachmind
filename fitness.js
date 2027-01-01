/* 知练 CoachMind 健身增肌闭环：建档、停训适应、器械、引导式视频动作扫描、四面体态备用、骨节比例、增肌课表、碳循环饮食、
   镜头抓组、一键打卡、异常触发与解剖代偿档案。
   纯计算，不碰界面，Node 里可直接测试（dev/test_fitness.js）。
   日期一律用 COACH.ymd / COACH.parseYmd。
   体态角度与骨节比例是 2D 照片投影，只作训练参考，不作医疗诊断。阈值、组次数、热量分配是经验模板，需教练审核。
   蛋白质底线参考 Jäger 2017（ISSN：多数训练者 1.4–2.0 g/kg；本模块按用户要求取 1.6–2.2 g/kg）。
   Mifflin-St Jeor 公式按教材共识处理，本库未单独核对其原始文献。
   VBT 的 RIR 用 2D 相对速度损失估算，机位固定时更准，不能代替杠铃速度仪。 */
(function (root) {
  "use strict";
  const C = typeof module !== "undefined" && module.exports ? require("./coach.js") : root.COACH;
  const M = typeof module !== "undefined" && module.exports ? (() => { try { return require("./method.js"); } catch (e) { return null; } })() : root.METHOD;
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
    // 骨节比例经验分界（无量纲，2D 投影）。需用真实站姿照片校准。
    femurTorsoLong: 0.98, femurTorsoShort: 0.78,
    femurTibiaLong: 1.12, femurTibiaShort: 0.92,
    armTorsoLong: 1.28, armTorsoShort: 1.08,
    squatLeanDefault: 45, squatLeanLongFemur: 58,
    scanErrDeg: 6,
    ohsDepthOk: 105, ohsDepthLimit: 118,
    shinLeanOk: 18, shinLeanLimit: 12,
    earlyTrunk: 32, ohsTrunkLimit: 48,
    armDrop: 0.04,
    shoulderFlexOk: 155, shoulderFlexLimit: 145,
    lumbarComp: 10,
    hingeOk: 55, hingeLimit: 42,
    hingeKneeBend: 150,
  };

  const K = { nose: 0, lear: 7, rear: 8, ls: 11, rs: 12, le: 13, re: 14, lw: 15, rw: 16, lh: 23, rh: 24, lk: 25, rk: 26, la: 27, ra: 28 };
  const PARTS = ["下背", "上斜方", "小臂", "膝前", "肩前", "手腕"];
  const FEELS = { green: "发力很准", yellow: "一般", red: "没感觉或关节不适" };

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
      scan: { steps: {}, limits: {}, metrics: {}, notes: [], manual: {}, date: null },
      anthro: null,
      calorieAdjust: 0, proteinPerKg: null, activity: null,
      planStart: null, swaps: {},
      logs: [], lastLoads: {}, videoSets: [], experiments: [], restPref: {},
      calorieMode: "fireAim", pains: [], acromionType2: false, anteriorShoulder: false,
      showCycle: false, cycleStart: null, cycleDay: null,
      tierCheck: { framework: false, recover: false, progress: false },
      readiness: { train: null, sleep: null, appetite: null, mood: null, neat: null },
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
    p.anthro = sanitizeAnthro(p.anthro) || sanitizeAnthro(p.posture && p.posture.anthro);
    p.scan = sanitizeScan(p.scan);
    p.logs = sanitizeLogs(p.logs);
    p.lastLoads = sanitizeLoads(p.lastLoads);
    p.videoSets = Array.isArray(p.videoSets) ? p.videoSets.slice(-40) : [];
    p.experiments = Array.isArray(p.experiments) ? p.experiments.slice(-30).map(x => ({
      date: /^\d{4}-\d{2}-\d{2}$/.test(x && x.date || "") ? x.date : todayOf(),
      text: String(x && x.text || "").slice(0, 400),
    })).filter(x => x.text) : [];
    p.restPref = p.restPref && typeof p.restPref === "object" ? p.restPref : {};
    p.calorieMode = p.calorieMode === "formula" ? "formula" : "fireAim";
    p.pains = [...new Set((p.pains || []).filter(k => M && M.PAINS ? M.PAINS[k] : /^(lumbar|knee|asym|neck|shoulder|anterior)$/.test(k)))];
    p.acromionType2 = !!p.acromionType2;
    p.anteriorShoulder = !!p.anteriorShoulder;
    p.showCycle = !!p.showCycle;
    p.cycleStart = /^\d{4}-\d{2}-\d{2}$/.test(p.cycleStart || "") ? p.cycleStart : null;
    p.cycleDay = num(p.cycleDay, 1, 28);
    const tc = p.tierCheck && typeof p.tierCheck === "object" ? p.tierCheck : {};
    p.tierCheck = { framework: !!tc.framework, recover: !!tc.recover, progress: !!tc.progress };
    const rd = p.readiness && typeof p.readiness === "object" ? p.readiness : {};
    p.readiness = {};
    ["train", "sleep", "appetite", "mood", "neat"].forEach(k => { p.readiness[k] = num(rd[k], 1, 5); });
    return p;
  }

  function sanitizeAnthro(raw) {
    if (!raw || typeof raw !== "object") return null;
    const ratios = raw.ratios && typeof raw.ratios === "object" ? raw.ratios : {};
    const clean = {};
    ["femurTorso", "femurTibia", "armTorso"].forEach(k => {
      const n = num(ratios[k], 0.2, 3);
      if (n != null) clean[k] = r1(n * 100) / 100;
    });
    if (!Object.keys(clean).length) return null;
    return {
      ratios: clean,
      views: raw.views && typeof raw.views === "object" ? raw.views : {},
      profile: raw.profile && typeof raw.profile === "object" ? raw.profile : mechProfile(clean),
      notes: Array.isArray(raw.notes) ? raw.notes.slice(0, 8).map(s => String(s).slice(0, 200)) : [],
    };
  }
  const LIMITS = {
    ankle: "踝关节背屈受限",
    shoulder: "肩过顶与胸椎受限",
    hinge: "髋铰链与腘绳肌受限",
    knee: "膝稳定不足",
  };
  const SCAN_STEPS = [
    { k: "stand", name: "慢转站姿扫描", view: "正面转侧面", hint: "全身入镜，原地缓慢转一圈。镜头平视腰腹，距离约 2–3 米。系统会从视频里抽样正面和侧面站姿，继续算静态体态和骨节比例。" },
    { k: "ohs", name: "过顶深蹲测试", view: "正面或斜前方", hint: "双手举过头顶，缓慢下蹲再站起。看下蹲深度、踝背屈、躯干是否过早前倾、膝是否内扣、手臂是否前掉。" },
    { k: "shoulder", name: "直立双臂上举肩屈测试", view: "侧面", hint: "侧对镜头站直，双臂从体侧举过头顶。看肩能否充分上举，以及是否靠塌腰、肋骨外翻来代偿。" },
    { k: "hinge", name: "髋铰链前屈测试", view: "侧面", hint: "侧对镜头，膝微屈，髋向后推、上身前倾。看髋屈幅度，以及是否弯腰或过度屈膝来代偿腘绳肌紧张。" },
  ];
  function sanitizeScan(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    const steps = {};
    SCAN_STEPS.forEach(s => {
      const x = src.steps && src.steps[s.k];
      if (!x || typeof x !== "object") return;
      steps[s.k] = {
        ok: !!x.ok,
        metrics: x.metrics && typeof x.metrics === "object" ? x.metrics : {},
        notes: Array.isArray(x.notes) ? x.notes.slice(0, 8).map(t => String(t).slice(0, 200)) : [],
        limits: x.limits && typeof x.limits === "object" ? x.limits : {},
      };
    });
    const limits = {};
    Object.keys(LIMITS).forEach(k => {
      if (src.limits && (src.limits[k] === "notable" || src.limits[k] === "mild")) limits[k] = src.limits[k];
    });
    const manual = {};
    Object.keys(src.manual || {}).forEach(k => {
      if (!LIMITS[k]) return;
      if (src.manual[k] === false || src.manual[k] === "ok" || src.manual[k] === "") manual[k] = "ok";
      else manual[k] = src.manual[k] === true ? "notable" : src.manual[k];
    });
    return {
      steps, limits, manual,
      metrics: src.metrics && typeof src.metrics === "object" ? src.metrics : {},
      notes: Array.isArray(src.notes) ? src.notes.slice(0, 12).map(t => String(t).slice(0, 220)) : [],
      date: /^\d{4}-\d{2}-\d{2}$/.test(src.date || "") ? src.date : null,
    };
  }
  function sanitizeLoads(raw) {
    const out = {};
    if (!raw || typeof raw !== "object") return out;
    Object.keys(raw).forEach(id => {
      const x = raw[id]; if (!x || typeof x !== "object") return;
      const kg = num(x.kg, 0, 500), reps = num(x.reps, 0, 100);
      if (kg == null && reps == null) return;
      out[String(id).slice(0, 40)] = { kg: kg == null ? 0 : kg, reps: reps == null ? 0 : Math.round(reps) };
    });
    return out;
  }
  function sanitizeLogs(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.slice(-240).map(x => {
      if (!x || typeof x !== "object") return null;
      const date = /^\d{4}-\d{2}-\d{2}$/.test(x.date || "") ? x.date : null;
      if (!date) return null;
      const feel = FEELS[x.feel] ? x.feel : "";
      const parts = [...new Set((x.parts || []).filter(p => PARTS.includes(p)))];
      return {
        date, exId: String(x.exId || "").slice(0, 40), name: String(x.name || "").slice(0, 40),
        set: Math.max(1, Math.round(num(x.set, 1, 20) || 1)),
        kg: (() => { const n = Number(x.kg); return isF(n) ? clamp(n, 0, 500) : 0; })(),
        reps: (() => { const n = Number(x.reps); return isF(n) ? Math.round(clamp(n, 0, 100)) : 0; })(),
        feel, parts, note: String(x.note || "").slice(0, 200),
        video: x.video && typeof x.video === "object" ? x.video : null,
      };
    }).filter(Boolean);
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
      overload: "渐进超负荷：框架不散、次数走到上限时，下次一边加 1.25 kg（合计 2.5 kg）。每周最多动一个变量。做不到就先加 1 次或维持，不加重量。",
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
      alts: ["goblet", "legpress", "smithSquat", "bwSquat", "frontSquat", "heelSquat", "hackSquat"] },
    { id: "goblet", name: "高脚杯深蹲", pattern: "squat", muscles: "股四头肌、臀大肌", equip: ["dumbbell"], risk: ["knee"],
      cue: "哑铃贴胸，肘在膝内侧，蹲到大腿接近平行。", alts: ["bwSquat", "legpress"] },
    { id: "smithSquat", name: "史密斯深蹲", pattern: "squat", muscles: "股四头肌、臀大肌", equip: ["smith"], risk: ["knee"],
      cue: "轨迹固定，仍要膝对脚尖，不要把腰靠死在杠上。", alts: ["goblet", "legpress", "bwSquat"] },
    { id: "legpress", name: "腿举", pattern: "squat", muscles: "股四头肌、臀大肌", equip: ["legs"], risk: ["knee"],
      cue: "腰背贴垫，膝盖顺着脚尖方向，不要锁死膝关节。", alts: ["goblet", "bwSquat"] },
    { id: "bwSquat", name: "徒手深蹲", pattern: "squat", muscles: "股四头肌、臀大肌", equip: ["band"], risk: [],
      cue: "扶稳节奏，膝对脚尖，深度以腰不圆为准。", alts: ["goblet"] },
    { id: "frontSquat", name: "前蹲", pattern: "squat", muscles: "股四头肌、核心", equip: ["rack"], risk: ["knee", "wrist"],
      cue: "杠铃在肩前，肘抬起，躯干更容易保持较直立。长股骨者可优先尝试。", alts: ["goblet", "squat", "legpress"] },
    { id: "heelSquat", name: "垫脚跟深蹲", pattern: "squat", muscles: "股四头肌、臀大肌", equip: ["band"], risk: ["knee"],
      cue: "脚跟垫高 1–2 cm 或穿举重鞋，宽站距，膝对脚尖。适合长股骨或踝背屈不足。", alts: ["hackSquat", "legpress", "goblet", "bwSquat"] },
    { id: "hackSquat", name: "哈克深蹲", pattern: "squat", muscles: "股四头肌、臀大肌", equip: ["legs"], risk: ["knee"],
      cue: "背贴垫，膝对脚尖，下放以腰不离开垫为准。踝背屈不足时可优先。", alts: ["legpress", "heelSquat", "goblet"] },
    { id: "rdl", name: "罗马尼亚硬拉", pattern: "hinge", muscles: "腘绳肌、臀大肌、竖脊肌", equip: ["rack"], risk: ["lumbar"],
      cue: "髋向后推，脊柱中立，杠铃贴腿下行，腘绳肌拉长后伸髋站起。",
      alts: ["dbRdl", "hipThrust", "cablePull"] },
    { id: "dbRdl", name: "哑铃罗马尼亚硬拉", pattern: "hinge", muscles: "腘绳肌、臀大肌", equip: ["dumbbell"], risk: ["lumbar"],
      cue: "膝微屈固定，髋铰链，哑铃贴近小腿。", alts: ["hipThrust", "cablePull", "bwHinge"] },
    { id: "deadlift", name: "传统硬拉", pattern: "hinge", muscles: "臀、腘绳、竖脊、背阔", equip: ["rack"], risk: ["lumbar"],
      cue: "杠铃贴胫骨，背阔收紧，先伸膝再伸髋。", alts: ["rdl", "hipThrust", "dbRdl", "sumo", "trapBar", "rackPull"] },
    { id: "sumo", name: "相扑硬拉", pattern: "hinge", muscles: "臀、内收肌、竖脊", equip: ["rack"], risk: ["lumbar"],
      cue: "宽站距、脚尖外展，髋更靠近杠铃，躯干通常更直立。长腿短臂者可优先。", alts: ["trapBar", "rackPull", "rdl"] },
    { id: "trapBar", name: "六角杠硬拉", pattern: "hinge", muscles: "臀、股四头、竖脊", equip: ["rack"], risk: ["lumbar"],
      cue: "站在杠中央，双手握两侧把手，躯干更容易保持中立。", alts: ["sumo", "rackPull", "rdl"] },
    { id: "rackPull", name: "架上拉", pattern: "hinge", muscles: "臀、竖脊、上背", equip: ["rack"], risk: ["lumbar"],
      cue: "杠铃放在膝上下的架上，缩短行程，避免被迫低髋。", alts: ["sumo", "trapBar", "rdl"] },
    { id: "hipThrust", name: "臀推", pattern: "hinge", muscles: "臀大肌", equip: ["bench"], risk: [],
      cue: "上背靠凳，下巴微收，顶端伸髋不挺腰。", alts: ["dbRdl", "bwHinge"] },
    { id: "cablePull", name: "绳索直腿硬拉", pattern: "hinge", muscles: "腘绳肌、臀大肌", equip: ["cable"], risk: [],
      cue: "绳索从低位拉，髋铰链，腰不跟着甩。", alts: ["dbRdl", "bwHinge"] },
    { id: "bwHinge", name: "徒手髋铰链", pattern: "hinge", muscles: "腘绳肌、臀大肌", equip: ["band"], risk: [],
      cue: "双手沿大腿下滑，感受腘绳肌拉长。", alts: ["dbRdl"] },
    { id: "bench", name: "杠铃卧推", pattern: "hpress", muscles: "胸大肌、三角肌前束、肱三头肌", equip: ["rack", "bench"], risk: ["shoulder"],
      cue: "肩胛后缩下沉，握距约 1.5 倍肩宽，杠铃落到胸中下部，前臂接近垂直。",
      alts: ["dbBench", "machineChest", "pushup", "closeBench"] },
    { id: "closeBench", name: "窄握卧推", pattern: "hpress", muscles: "胸大肌、肱三头肌", equip: ["rack", "bench"], risk: ["shoulder", "wrist"],
      cue: "握距略窄于常规，肘更靠近躯干，缩短底端行程。长臂者可用来减轻肩前囊压力。", alts: ["dbBench", "machineChest"] },
    { id: "dbBench", name: "哑铃卧推", pattern: "hpress", muscles: "胸大肌、肱三头肌", equip: ["dumbbell", "bench"], risk: ["shoulder"],
      cue: "对握或半对握，肘约 45–70°，不要沉肩外展过大。", alts: ["machineChest", "pushup"] },
    { id: "machineChest", name: "固定推胸", pattern: "hpress", muscles: "胸大肌、肱三头肌", equip: ["machinePress"], risk: [],
      cue: "肩胛贴垫，推到肘接近伸直但不锁死。", alts: ["dbBench", "pushup"] },
    { id: "pushup", name: "俯卧撑", pattern: "hpress", muscles: "胸大肌、肱三头肌、核心", equip: ["band"], risk: ["wrist"],
      cue: "身体一条线，肘约 45°，胸部接近地面。", alts: ["dbBench", "machineChest"] },
    { id: "ohp", name: "杠铃推举", pattern: "vpress", muscles: "三角肌、肱三头肌", equip: ["rack"], risk: ["shoulder"],
      cue: "核心收紧，杠铃从锁骨前推过头顶，不要过度后仰。", alts: ["inclineDbPress", "dbPress", "machineShoulder", "landmine"] },
    { id: "dbPress", name: "哑铃推肩", pattern: "vpress", muscles: "三角肌、肱三头肌", equip: ["dumbbell"], risk: ["shoulder"],
      cue: "对握或半对握，肘在身体前侧，不要耸肩。", alts: ["inclineDbPress", "machineShoulder", "pikePush"] },
    { id: "inclineDbPress", name: "微上斜哑铃推举", pattern: "vpress", muscles: "三角肌、上胸", equip: ["dumbbell", "bench"], risk: ["shoulder"],
      cue: "凳面微上斜，推到接近头顶但不强迫锁死。肩过顶或胸椎受限时可优先。", alts: ["machineShoulder", "landmine", "dbPress"] },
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
    { id: "widePulldown", name: "宽距下拉", pattern: "vpull", muscles: "背阔肌", equip: ["pulldown"], risk: ["shoulder"],
      cue: "宽握，肘向下向后，不要过度后仰。", alts: ["pulldown", "pullup"] },
    { id: "closePulldown", name: "窄距下拉", pattern: "vpull", muscles: "背阔肌、肱二头肌", equip: ["pulldown"], risk: [],
      cue: "对握或窄握，肘贴身下拉。", alts: ["pulldown"] },
    { id: "oneArmPulldown", name: "单臂下拉", pattern: "vpull", muscles: "背阔肌", equip: ["cable"], risk: [],
      cue: "躯干稳定，单侧肘向下拉。", alts: ["pulldown"] },
    { id: "straightArm", name: "直臂下压", pattern: "vpull", muscles: "背阔肌", equip: ["cable"], risk: ["shoulder"],
      cue: "手臂微屈固定，把杆压向大腿。", alts: ["pulldown"] },
    { id: "tBarRow", name: "T 杆划船", pattern: "hpull", muscles: "背阔、菱形肌", equip: ["rack"], risk: ["lumbar"],
      cue: "髋铰链稳住，把重量拉向下腹。", alts: ["row", "dbRow"] },
    { id: "machineRow", name: "固定器械划船", pattern: "hpull", muscles: "背阔、菱形肌", equip: ["pulldown"], risk: [],
      cue: "胸贴垫，肘向后拉，肩不耸。", alts: ["seatRow", "cableRow"] },
    { id: "inclineBench", name: "杠铃上斜卧推", pattern: "hpress", muscles: "上胸、三角肌前束", equip: ["rack", "bench"], risk: ["shoulder"],
      cue: "凳面约 30°，肩胛贴凳，杠铃落到上胸。", alts: ["dbBench", "machineChest"] },
    { id: "cableFly", name: "龙门架夹胸", pattern: "hpress", muscles: "胸大肌", equip: ["cable"], risk: ["shoulder"],
      cue: "肘微屈固定，双手在胸前合拢。", alts: ["pecDeck", "dbBench"] },
    { id: "pecDeck", name: "蝴蝶机夹胸", pattern: "hpress", muscles: "胸大肌", equip: ["machinePress"], risk: ["shoulder"],
      cue: "背贴垫，肘微屈向中间合。", alts: ["cableFly", "machineChest"] },
    { id: "dip", name: "双杠臂屈伸", pattern: "hpress", muscles: "胸大肌、肱三头肌", equip: ["pullup"], risk: ["shoulder"],
      cue: "肩下沉，身体略前倾，下降到上臂接近平行。", alts: ["benchDip", "pushdown"] },
    { id: "arnoldPress", name: "阿诺德推举", pattern: "vpress", muscles: "三角肌", equip: ["dumbbell"], risk: ["shoulder"],
      cue: "从胸前旋转推起，核心收紧，不要后仰。", alts: ["dbPress", "machineShoulder"] },
    { id: "bulgarian", name: "保加利亚分腿蹲", pattern: "lunge", muscles: "股四头肌、臀大肌", equip: ["dumbbell", "bench"], risk: ["knee"],
      cue: "后脚搭凳，前膝对脚尖，躯干直立。", alts: ["splitSquat", "lunge"] },
    { id: "gluteBridge", name: "臀桥", pattern: "hinge", muscles: "臀大肌", equip: ["band"], risk: [],
      cue: "脚跟踩地，顶端伸髋不挺腰。", alts: ["hipThrust"] },
    { id: "bbCurl", name: "杠铃弯举", pattern: "arm", muscles: "肱二头肌", equip: ["rack"], risk: ["wrist"],
      cue: "肘固定在体侧，不要甩腰。", alts: ["curl", "cableCurl"] },
    { id: "ohExt", name: "颈后臂屈伸", pattern: "arm", muscles: "肱三头肌", equip: ["dumbbell"], risk: ["shoulder"],
      cue: "上臂靠近耳侧，只动前臂。", alts: ["dbExt", "pushdown"] },
    { id: "seatCurl", name: "坐姿腿弯举", pattern: "hinge", muscles: "腘绳肌", equip: ["legs"], risk: [],
      cue: "髋贴垫，用腘绳肌把脚跟拉向臀部。", alts: ["legCurl", "lyingCurl"] },
    { id: "lyingCurl", name: "俯卧腿弯举", pattern: "hinge", muscles: "腘绳肌", equip: ["legs"], risk: [],
      cue: "髋贴垫，脚跟拉向臀部，不要抬腰。", alts: ["legCurl", "seatCurl"] },
    { id: "calfRaise", name: "提踵", pattern: "iso", muscles: "小腿三头肌", equip: ["band"], risk: [],
      cue: "脚跟尽量抬高，顶端停一下再放下。", alts: [] },
    { id: "crunch", name: "卷腹", pattern: "iso", muscles: "腹直肌", equip: ["band"], risk: [],
      cue: "下背贴地，用腹部把肩胛卷离地面。", alts: ["hangLeg"] },
    { id: "hangLeg", name: "悬垂举腿", pattern: "iso", muscles: "腹直肌、髋屈肌", equip: ["pullup"], risk: ["shoulder"],
      cue: "肩胛下沉，骨盆后倾把腿举起，不要甩。", alts: ["crunch"] },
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
      if (k === "lumbar" && (ex.id === "deadlift" || ex.id === "row" || ex.id === "sumo" || ex.id === "trapBar" || ex.id === "rackPull")) return true;
      if (k === "shoulder" && (ex.id === "ohp" || ex.id === "bench" || ex.id === "pikePush")) return true;
      if (k === "knee" && (ex.risk || []).includes("knee") && /弓步|腿屈伸/.test(ex.name)) return true;
      if (k === "wrist" && (ex.id === "pushup" || ex.id === "curl" || ex.id === "bbCurl")) return true;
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
    const an = anthroFromLm(lm, view);
    if (an.ok) {
      m.femurTorso = an.ratios.femurTorso;
      m.femurTibia = an.ratios.femurTibia;
      m.armTorso = an.ratios.armTorso;
    }
    notes.push(`2D 拍照误差大约 ±${TH.photoErrDeg}°。请穿贴身衣物，镜头平视腰腹高度，距离约 2–3 米。结果只作训练参考，不作医疗诊断。`);
    if (an.ok) notes.push("骨节比例来自同一张 2D 照片的投影长度，镜头不正或关节被挡时会偏差，不能当成尺子量出来的真实骨长。");
    return { ok: true, view, metrics: m, notes, anthro: an.ok ? an : null };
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
    const anthro = mergeAnthro(views);
    if (anthro) notes.push(...(anthro.notes || []));
    return { labels, metrics, notes: [...new Set(notes)], anthro };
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

  function correctionsOf(labels, profile) {
    const keys = Object.keys(labels || {}).filter(k => labels[k] && labels[k] !== "ok" && CORRECT[k]);
    const drills = [], anatomy = [];
    keys.forEach(k => {
      anatomy.push(`${LABELS[k]}：${CORRECT[k].tight}；${CORRECT[k].weak}`);
      CORRECT[k].drills.forEach(d => { if (!drills.includes(d)) drills.push(d); });
    });
    const causal = M ? M.causalMap(profile || {}, labels) : { items: [], notes: [], drills: [] };
    causal.notes.forEach(n => { if (!anatomy.includes(n)) anatomy.push(n); });
    const sequenced = M ? M.sequenceDrills(drills.concat(causal.drills || []), labels, profile || {}) : drills;
    return { keys, anatomy, drills: sequenced, causal };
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
    if (M && M.schemeFor) return M.schemeFor(p, adapt, compound);
    const rir = adapt.rir;
    let sets = compound ? 3 : 2;
    if (p.goal === "hypertrophy") sets = compound ? 4 : 3;
    if (p.goal === "fatloss") sets = compound ? 3 : 2;
    sets = Math.max(2, Math.round(sets * adapt.setFactor));
    const reps = compound ? (adapt.active ? "8–10" : "6–10") : "10–15";
    const rest = compound ? (adapt.active ? 120 : 90) : 60;
    return { sets, reps, rir: `${rir[0]}–${rir[1]}`, rest, text: `${sets} × ${reps}　RIR ${rir[0]}–${rir[1]}　组间 ${rest} 秒` };
  }

  function postureWeekIndex(p, today) {
    const start = (p && p.planStart) || todayOf(today);
    const days = Math.max(0, Math.round((parseYmd(todayOf(today)) - parseYmd(start)) / 864e5));
    return Math.min(5, Math.floor(days / 7));
  }
  const POSTURE_PHASES = [
    { id: 0, weeks: "第 1–2 周", title: "呼吸与松解重建", focus: ["侧后方肋骨扩张呼吸 6 次", "按紧张侧做胸肌或髋屈肌轻拉伸 2×30 秒"] },
    { id: 1, weeks: "第 3–4 周", title: "肩胛贴合 / 骨盆稳定与弱侧激活", focus: ["肩胛下角贴合：墙滑或俯卧撑顶端 2×8", "弱侧臀桥或蚌式开合 2×8"] },
    { id: 2, weeks: "第 5–6 周", title: "动作整合与防代偿加载", focus: ["面拉或 YTWL 2×8，先贴合再加载", "单腿站立保持骨盆中立 3×20 秒"] },
  ];
  function topPostureKeys(labels, limits) {
    const rank = { notable: 2, mild: 1 };
    const keys = Object.keys(labels || {}).filter(k => labels[k] && labels[k] !== "ok");
    keys.sort((a, b) => (rank[labels[b]] || 0) - (rank[labels[a]] || 0));
    Object.keys(limits || {}).forEach(k => { if (limits[k] && limits[k] !== "ok" && !keys.includes(k)) keys.push(k); });
    return keys;
  }
  function postureCycle(raw, labels, today = new Date()) {
    const p = raw && raw.weight_kg != null ? raw : sanitizeProfile(raw || {});
    const labs = labels || applyManualLabels((p.posture && p.posture.labels) || {}, (p.posture && p.posture.manual) || {});
    const limits = limitsOf(p);
    const week = postureWeekIndex(p, today) + 1;
    const phase = week <= 2 ? POSTURE_PHASES[0] : week <= 4 ? POSTURE_PHASES[1] : POSTURE_PHASES[2];
    const keys = topPostureKeys(labs, limits);
    const thisWeekFocus = phase.focus.slice(0, 2);
    if (keys[0] === "apt" || keys[0] === "pelvicLateral" || keys[0] === "hinge") thisWeekFocus[1] = phase.id === 0 ? "半跪姿髋屈肌拉伸 2×30 秒/侧" : "骨盆中立呼吸 6 次";
    if (keys[0] === "roundedShoulder" || keys[0] === "forwardHead" || keys[0] === "shoulder") thisWeekFocus[0] = phase.id === 0 ? "侧后方肋骨扩张呼吸 6 次" : "肩胛下角贴合：墙滑 2×8";
    const later = POSTURE_PHASES.filter(x => x.id > phase.id).map(x => `${x.weeks}：${x.title}`);
    const sessionDrills = phase.id === 0
      ? ["侧后方肋骨扩张呼吸 6 次", "门框胸肌拉伸 2×30 秒", "半跪姿髋屈肌拉伸 2×30 秒/侧", "靠墙站立，呼气时肋骨回落 6 次"]
      : phase.id === 1
        ? ["肩胛下角贴合墙滑 2×8", "弱侧臀桥 2×8", "蚌式开合 2×12/侧", "死虫保持腰椎中立 2×6/侧"]
        : ["面拉 2×12，先沉肩再拉", "YTWL 各 8 次", "单腿站立 3×20 秒", "臀桥顶端不挺腰 2×10"];
    return {
      week, weeks: 6, phase: phase.id, phaseName: phase.title, phaseWeeks: phase.weeks,
      thisWeekFocus: thisWeekFocus.slice(0, 2), later, keys: keys.slice(0, 2),
      session: { minutes: 12, title: "体态纠正专项（约 10–12 分钟）", drills: sessionDrills },
      note: "训练前热身只做 2–3 个对应当天动作的练习，约 5–8 分钟。完整纠正放在专项里按周推进。",
    };
  }
  function warmupForDay(slot, corr, limits, cycle) {
    const pat = (slot && slot.pattern) || "";
    const upper = /upper|push|chest|shoulder|arms|pull|back|full/.test(pat);
    const lower = /lower|legs|full/.test(pat);
    const keys = (corr && corr.keys) || [];
    const L = limits || {};
    const phase = cycle ? cycle.phase : 0;
    const drills = [];
    if (lower && !upper) {
      if (L.ankle && L.ankle !== "ok") drills.push("踝关节松解：跪姿踝背屈 2×8/侧");
      else drills.push(phase === 0 ? "骨盆中立呼吸 6 次" : "臀桥 2×12，保持腰椎中立");
      if (L.hinge && L.hinge !== "ok") drills.push("臀桥 2×12，保持腰椎中立");
      else if (keys.includes("apt") || keys.includes("pelvicLateral")) drills.push("半跪姿髋屈肌拉伸 2×30 秒/侧");
      else drills.push("髋绕环 8 次/侧");
    } else if (upper && !lower) {
      drills.push(phase === 0 ? "侧后方肋骨扩张呼吸 6 次" : "肩胛下角贴合：墙滑或俯卧撑顶端 2×8");
      if (L.shoulder && L.shoulder !== "ok") drills.push("胸椎伸展 2×6");
      else if (keys.includes("roundedShoulder") || keys.includes("forwardHead") || keys.includes("unevenShoulder")) drills.push("面拉或弹力带面拉 2×12");
      else drills.push("绕肩 8 次");
    } else {
      drills.push("侧后方肋骨扩张呼吸 6 次");
      if (L.ankle && L.ankle !== "ok") drills.push("踝关节松解：跪姿踝背屈 2×8/侧");
      else if (keys.includes("roundedShoulder")) drills.push("面拉或弹力带面拉 2×12");
      else drills.push("肩胛下角贴合：墙滑 2×8");
    }
    if (drills.length < 3 && keys.includes("kneeValgus")) drills.push("蚌式开合 2×12/侧");
    const uniq = [];
    drills.forEach(d => { if (d && !uniq.includes(d)) uniq.push(d); });
    return { drills: uniq.slice(0, 3), minutes: 6 };
  }

  function buildDay(slot, p, adapt, corr, cycle) {
    const ids = PATTERN_EX[slot.pattern] || [];
    const main = [];
    const mech = (p.anthro && p.anthro.profile) || (p.anthro && p.anthro.ratios ? mechProfile(p.anthro.ratios) : null);
    const limits = limitsOf(p);
    ids.forEach(id => {
      const userSwap = p.swaps && p.swaps[slot.pattern + ":" + id];
      let want = userSwap || id;
      const advice = mech ? variantAdvice(mech, want) : null;
      if (advice && advice.prefer && !userSwap) want = advice.prefer;
      const restAdv = restrictionAdvice(limits, userSwap ? want : id);
      if (restAdv && restAdv.prefer && !userSwap) want = restAdv.prefer;
      const acr = M ? M.acromionAdapt(p, byEx(want) || { id: want }) : null;
      if (acr && acr.prefer && !userSwap) want = acr.prefer;
      const picked = pickExercise(want, p);
      if (!picked) return;
      const compound = ["squat", "hinge", "hpress", "vpress", "hpull", "vpull", "lunge"].includes(picked.ex.pattern);
      const sch = schemeOf(p, adapt, compound);
      const restExec = restSeconds(picked.ex);
      main.push({
        id: picked.ex.id, from: id, name: picked.ex.name, muscles: picked.ex.muscles,
        cue: [advice && advice.cue, restAdv && restAdv.cue, acr && acr.cue, picked.ex.cue].filter(Boolean).join(" "),
        swapped: picked.swapped || want !== id, reason: [picked.reason, advice && advice.reason, restAdv && restAdv.reason, acr && acr.reason, want !== id && !userSwap ? (acr && acr.prefer ? "已按肩峰结构换成更友好的推类变式" : restAdv ? "已按动作扫描的结构受限换成更合适的变式" : "已按骨节比例建议换成更合适的变式") : (want !== id ? "已按你的替换选择" : "")].filter(Boolean).join(" "),
        sets: sch.sets, reps: sch.reps, rir: sch.rir, rest: restExec, scheme: sch.kind ? `${sch.sets} × ${sch.reps}　${sch.kind}　RIR ${sch.rir}　组间 ${restExec} 秒` : `${sch.sets} × ${sch.reps}　RIR ${sch.rir}　组间 ${restExec} 秒`,
        compound, anthro: advice, limits: restAdv, freeWeight: M ? M.isFreeWeight(picked.ex) : compound,
        alts: alternatives(picked.ex.id, p).map(a => ({ id: a.id, name: a.name })),
      });
    });
    const ordered = M ? M.orderMain(main, byEx) : main;
    const picked = warmupForDay(slot, corr, limits, cycle);
    return {
      dow: slot.dow, day: WEEKDAY[slot.dow], parts: slot.parts, carb: slot.carb, size: slot.size,
      warm: picked.drills, warmMin: picked.minutes, main: ordered, notes: [],
    };
  }

  function weekPlan(raw, today = new Date()) {
    const p = sanitizeProfile(raw);
    const err = profileErrors(p);
    const adapt = adaptOf(p, today);
    const labels = applyManualLabels((p.posture && p.posture.labels) || {}, (p.posture && p.posture.manual) || {});
    const corr = correctionsOf(labels, p);
    const cycle = postureCycle(p, labels, today);
    const anthro = p.anthro || (p.posture && p.posture.anthro) || null;
    const limits = limitsOf(p);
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
        const d = buildDay(slot, p, adapt, corr, cycle);
        d.date = ymd(date); d.rest = false;
        days.push(d);
      }
    }
    const notes = [adapt.note, adapt.overload];
    p.injuries.forEach(k => notes.push(INJURIES[k].note));
    if (corr.drills.length) notes.push("纠正顺序：先呼吸扩张与肩胛下角贴合，再恢复弱侧发力，然后才加载。贴合不是夹紧肩胛。");
    notes.push(`体态周期第 ${cycle.week} 周（${cycle.phaseWeeks}）：本周重点 ${cycle.thisWeekFocus.join("；")}。训练前热身不超过 3 个动作、约 ${cycle.session.minutes > 8 ? "5–8" : cycle.session.minutes} 分钟。`);
    if (corr.causal && corr.causal.notes.length) notes.push("疼痛部位不是问题部位。" + corr.causal.notes[0]);
    const tier = M ? M.liftTier(p) : null;
    if (tier) notes.push(`当前按「${tier.name}」安排：${tier.reason}`);
    const ready = M ? M.readinessOf(p) : null;
    if (ready && ready.known) notes.push(ready.text);
    if (p.acromionType2 || p.anteriorShoulder) notes.push("已开启肩峰适配：推类动作收肘、调握距，必要时改哑铃或器械，不套别人的开肘角度。");
    notes.push("每次训练先放 1–2 个自由重量复合动作建立刚性，后面再用器械或绳索做精准孤立。");
    if (anthro && anthro.profile && anthro.profile.summary) notes.push("身材力学画像：" + anthro.profile.summary + " 2D 比例只作训练参考。");
    const limitNames = Object.keys(LIMITS).filter(k => limits[k] && limits[k] !== "ok").map(k => LIMITS[k]);
    if (limitNames.length) notes.push("动作扫描提示：" + limitNames.join("、") + "。课表已按可用器械改动作，并写入对应热身。2D 视频筛查有误差，需教练现场确认。");
    notes.push("组次数、RIR 与休息是经验模板，需教练审核。疼痛、麻木或动作变形时停止该动作。");
    return { ok: !err.length, errors: err, profile: p, adapt, labels, corrections: corr, anthro, limits, start, monday, days, notes, postureCycle: cycle };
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
  function proteinTargetOf(p, target, fire) {
    let g = fire && M && M.fireAimMacros
      ? M.fireAimMacros(target, p.sex).protein
      : Math.round((p.weight_kg || 0) * proteinPerKg(p));
    const byKcal = Math.round(Math.max(1200, target) * 0.35 / 4);
    const hi = Math.min(220, byKcal);
    if (g > hi) g = hi;
    if (p.weight_kg && !fire) {
      const lo = Math.min(hi, Math.round(p.weight_kg * 1.6));
      if (g < lo) g = lo;
    }
    return Math.max(80, Math.round(g));
  }
  function macrosLocked(kcal, proteinG, carbType, sex, fire) {
    const pK = proteinG * 4;
    let fatG;
    if (fire && M && M.fireAimMacros) fatG = M.fireAimMacros(kcal, sex).fat;
    else {
      const fatPct = carbType === "high" ? 0.20 : carbType === "low" ? 0.35 : 0.28;
      fatG = Math.round(kcal * fatPct / 9);
    }
    let carbG = Math.round((kcal - pK - fatG * 9) / 4);
    if (carbG < 40) {
      fatG = Math.max(20, Math.round((kcal - pK - 40 * 4) / 9));
      carbG = Math.round((kcal - pK - fatG * 9) / 4);
    }
    const used = proteinG * 4 + Math.max(0, carbG) * 4 + Math.max(0, fatG) * 9;
    return { kcal: Math.round(used), protein: proteinG, carb: Math.max(0, carbG), fat: Math.max(0, fatG) };
  }
  function rebalanceWeekKcal(days, target) {
    for (let pass = 0; pass < 6; pass++) {
      const avg = days.reduce((s, d) => s + d.kcal, 0) / 7;
      const diff = target - avg;
      if (Math.abs(diff) < 6) break;
      const dC = diff > 0 ? Math.max(1, Math.round(diff / 4)) : Math.min(-1, Math.round(diff / 4));
      days.forEach(d => {
        d.carbG = Math.max(40, d.carbG + dC);
        d.kcal = Math.round(d.protein * 4 + d.carbG * 4 + d.fat * 9);
      });
    }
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

  function dietPlan(raw, week, today = new Date(), opts = {}) {
    const p = sanitizeProfile(raw);
    const err = profileErrors(p);
    const W = week && week.days ? week : weekPlan(p, today);
    const bmr = bmrOf(p);
    if (!bmr) return { ok: false, errors: err.length ? err : ["建档数据不足，无法计算热量"], days: [] };
    const act = activityOf(p);
    const tdee = Math.round(bmr * act);
    const extraKcal = clamp(Math.round(Number(opts && opts.extraKcal) || 0), -600, 600);
    const fire = p.calorieMode !== "formula" && M && M.fireAimBase;
    const base = fire ? M.fireAimBase(p) : null;
    // 公式模式的 calorieAdjust 已计入 targetKcal，这里不能再加一次
    const target = (fire ? (base.kcal + (p.calorieAdjust || 0)) : targetKcal(p, tdee)) + extraKcal;
    const rawProtein = fire && M.fireAimMacros ? M.fireAimMacros(target, p.sex).protein : Math.round(p.weight_kg * proteinPerKg(p));
    const proteinG = proteinTargetOf(p, target, fire);
    const proteinCapped = rawProtein !== proteinG;
    const types = W.days.map(d => d.carb || (d.rest ? "low" : "mid"));
    const nH = types.filter(t => t === "high").length, nL = types.filter(t => t === "low").length, nM = 7 - nH - nL;
    // 让周均热量等于目标：高碳日上调、低碳日下调。蛋白质全周锁定，不随当天热量重算。
    const swing = 0.12;
    let highK = Math.round(target * (1 + swing)), lowK = Math.round(target * (1 - swing)), midK = target;
    const sum0 = nH * highK + nM * midK + nL * lowK;
    const drift = Math.round((sum0 - target * 7) / 7);
    highK -= drift; midK -= drift; lowK -= drift;
    const days = W.days.map((d, i) => {
      const carb = types[i];
      const kcal0 = carb === "high" ? highK : carb === "low" ? lowK : midK;
      const mac = macrosLocked(kcal0, proteinG, carb, p.sex, fire);
      const train = !d.rest;
      const peri = !train ? "休息日把蛋白质均匀分到三餐，碳水放在白天，晚上不必刻意加餐。"
        : carb === "high" ? "练前 1–2 小时安排一餐含碳水；练后 1 小时内补充碳水和蛋白质，帮助糖原恢复。"
        : carb === "mid" ? "练前适量碳水和蛋白质；练后正常进餐即可，不必额外堆大量脂肪。"
        : "小肌群或恢复日：碳水减少，用鸡蛋、鱼、坚果等补足脂肪和蛋白质。";
      return {
        date: d.date, day: d.day, parts: d.parts, rest: !!d.rest, carb, carbName: carb === "high" ? "高碳日" : carb === "low" ? "低碳日" : "中碳日",
        kcal: mac.kcal, protein: proteinG, carbG: mac.carb, fat: mac.fat, peri,
      };
    });
    rebalanceWeekKcal(days, target);
    const avg = days.reduce((s, d) => s + d.kcal, 0) / 7;
    const carbH = days.filter(d => d.carb === "high").map(d => d.carbG);
    const carbM = days.filter(d => d.carb === "mid").map(d => d.carbG);
    const carbL = days.filter(d => d.carb === "low").map(d => d.carbG);
    const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;
    const observe = M ? M.observeDays(p.planStart, today) : 0;
    const notes = fire ? [
      `先开枪，再瞄准：${p.sex === "女" ? "女" : "男"}初始 ${base.kcal} kcal，前两周碳蛋脂热量比约 5:3:2。`,
      M.whyNotMultiplier(),
      `脂肪按全天热量约 15%–25%，也可按每天 50–70 g 的懒人法核对。当前目标 ${target} kcal，蛋白质 ${proteinG} g（按目标热量约 30% ÷ 4，全周同一克数）。`,
      observe < 14 ? `观察期第 ${observe + 1} 天：先记下晨重和状态，满两周再按周调整碳水。` : "已满两周观察期，可按晨重和状态做周校准。",
      "碳循环仍按当天训练部位微调碳水。数字是起点，需结合体重趋势和教练意见调整。本模块不作医疗营养处方。",
    ] : [
      `基础代谢按 Mifflin-St Jeor 估算 ${Math.round(bmr)} kcal，活动系数 ${act}（经验值），维持热量约 ${tdee} kcal。`,
      `蛋白质底线 ${proteinG} g/天（${proteinPerKg(p)} g/kg，范围 1.6–2.2；Jäger 2017）。${proteinCapped ? "体重较大时蛋白质按热量上限封顶，避免出现一天 300 g 以上的离谱目标。" : ""}`,
      p.goal === "hypertrophy" ? "增肌按适度盈余约 +200–350 kcal，可在下方微调。" : p.goal === "fatloss" ? "减脂按适度缺口约 −300–500 kcal，可在下方微调。" : "维持塑形按接近维持热量安排。",
      "碳循环按当天训练部位划分：大肌群高碳、常规训练中碳、手臂或休息低碳。数字是起点，需结合体重趋势和教练意见调整。本模块不作医疗营养处方。",
    ];
    return {
      ok: !err.length, errors: err, bmr: Math.round(bmr), tdee, activity: act, target, proteinG,
      proteinPerKg: p.weight_kg ? Math.round(proteinG / p.weight_kg * 10) / 10 : proteinPerKg(p),
      goal: p.goal, adjust: p.calorieAdjust || 0, extraKcal, calorieMode: fire ? "fireAim" : "formula",
      days, weekAvg: Math.round(avg), observeDays: observe, proteinCapped,
      carbOrder: { high: mean(carbH), mid: mean(carbM), low: mean(carbL) },
      notes,
    };
  }

  function videoFeedback(techId, summary, anthro) {
    const t = techId || "";
    const notes = [];
    const knee = summary && (summary.knee_min_deg ?? summary.landing_knee_min_deg);
    const hip = summary && summary.hip_min_deg;
    const trunk = summary && summary.trunk_lean_max_deg;
    const ranges = dynamicAngles(anthro, t);
    if (/squat/.test(t) && isF(knee) && knee > 110) notes.push("最低点膝角偏大，下蹲深度可能不够。先确认髋膝一起屈、腰不圆，再考虑加深。");
    const shin = summary && (summary.shin_lean_deg ?? summary.shinLean);
    if (/squat/.test(t) && isF(shin) && shin < 12 && isF(trunk) && trunk > 42) {
      notes.push("小腿几乎垂直，躯干却折得很低：小心假屈髋和腰椎代偿。真正的屈髋是骨盆绕股骨头转，脊柱保持中立。");
    }
    if (M && M.REDLINE) notes.push(M.REDLINE + "。重量可以降，框架不能散。");
    if (/squat/.test(t) && isF(trunk) && trunk > ranges.trunkLeanMax) {
      notes.push(`躯干前倾 ${r1(trunk)}°，超过当前个体化上限 ${ranges.trunkLeanMax}°。检查踝背屈和核心是否能让胸部保持较直立。`);
    } else if (/squat/.test(t) && isF(trunk) && ranges.longFemur && trunk > TH.squatLeanDefault) {
      notes.push(`躯干前倾 ${r1(trunk)}°。你的股骨相对较长，这个前倾仍在放宽后的容忍区间内（上限 ${ranges.trunkLeanMax}°），先看腰是否保持中立。`);
    }
    if (/rdl|hinge|dead/.test(t) && isF(hip) && hip > 80) notes.push("髋铰链幅度可能不足。先把髋向后推、脊柱保持中立，再增加下放深度。");
    if (/bench|press/.test(t) && isF(summary && summary.elbow_min_deg) && summary.elbow_min_deg > 100) notes.push("肘关节下降不够，推的行程偏短。在肩不痛的前提下让上臂下降到接近躯干两侧。");
    if (/bench/.test(t) && ranges.longArms) notes.push("臂长相对较长：底端注意肩前囊压力，控制行程，必要时改哑铃或适当收握距。");
    if (/row|pull|lat/.test(t)) notes.push("拉类动作看肩胛是否先下沉后收，避免只用手臂把重量拽起来。");
    if (anthro && anthro.profile && anthro.profile.advice) notes.push(...anthro.profile.advice.slice(0, 3));
    if (!notes.length) notes.push("已对照技术库要点。请逐帧看力线、关节是否对线和有没有代偿，再决定要不要改动作。");
    notes.push("视频角度受拍摄平面影响，只作训练参考。");
    return notes;
  }

  // ---------------- 骨节比例（Anthropometry） ----------------
  const dist = (a, b) => (a && b && isF(a[0]) && isF(b[0]) ? Math.hypot(a[0] - b[0], a[1] - b[1]) : NaN);
  function sideLens(lm, side) {
    const sh = side === "l" ? K.ls : K.rs, hp = side === "l" ? K.lh : K.rh;
    const kn = side === "l" ? K.lk : K.rk, an = side === "l" ? K.la : K.ra, wr = side === "l" ? K.lw : K.rw;
    const torso = ok(lm, sh) && ok(lm, hp) ? dist(lm[sh], lm[hp]) : NaN;
    const femur = ok(lm, hp) && ok(lm, kn) ? dist(lm[hp], lm[kn]) : NaN;
    const tibia = ok(lm, kn) && ok(lm, an) ? dist(lm[kn], lm[an]) : NaN;
    const arm = ok(lm, sh) && ok(lm, wr) ? dist(lm[sh], lm[wr]) : NaN;
    return { torso, femur, tibia, arm };
  }
  function ratioOf(a, b) { return isF(a) && isF(b) && b > 4 ? a / b : NaN; }
  function anthroFromLm(lm, view) {
    if (!lm || lm.length < 29) return { ok: false, notes: ["没有识别到人体关键点"] };
    const L = sideLens(lm, "l"), R = sideLens(lm, "r");
    const pick = key => {
      const a = L[key], b = R[key];
      if (isF(a) && isF(b)) return (a + b) / 2;
      return isF(a) ? a : b;
    };
    const torso = pick("torso"), femur = pick("femur"), tibia = pick("tibia"), arm = pick("arm");
    const ratios = {
      femurTorso: ratioOf(femur, torso),
      femurTibia: ratioOf(femur, tibia),
      armTorso: ratioOf(arm, torso),
    };
    const got = Object.values(ratios).filter(isF);
    if (!got.length) return { ok: false, notes: ["肩、髋、膝或踝看不清，无法计算骨节比例"] };
    Object.keys(ratios).forEach(k => { if (isF(ratios[k])) ratios[k] = r1(ratios[k] * 100) / 100; else delete ratios[k]; });
    return {
      ok: true, view: view || "", ratios,
      notes: ["2D 拍照只能得到投影长度，镜头不正、衣物宽松、关节遮挡都会让比例偏差。结果只作训练参考，不作医疗诊断。"],
    };
  }
  function mergeAnthro(views) {
    const bag = { femurTorso: [], femurTibia: [], armTorso: [] };
    const used = {};
    const order = ["left", "right", "front", "back"];
    order.forEach(v => {
      const A = views && views[v];
      const src = A && (A.anthro && A.anthro.ratios || A.metrics);
      if (!src) return;
      ["femurTorso", "femurTibia", "armTorso"].forEach(k => {
        if (isF(src[k])) { bag[k].push(src[k]); used[v] = true; }
      });
    });
    const ratios = {};
    Object.keys(bag).forEach(k => {
      if (!bag[k].length) return;
      const xs = bag[k].slice().sort((a, b) => a - b);
      ratios[k] = r1(xs[Math.floor(xs.length / 2)] * 100) / 100;
    });
    if (!Object.keys(ratios).length) return null;
    const profile = mechProfile(ratios);
    return {
      ratios, views: used, profile,
      notes: [
        "骨节比例取已拍视角的中位数。侧面通常比正面更接近真实骨长比例。",
        "2D 拍照误差边界：投影缩短、站姿旋转、宽松衣物都会改变比值，大约可能偏差 5–10%。只作动作变式参考。",
      ],
    };
  }
  function mechProfile(ratios) {
    const r = ratios || {};
    const longFemur = isF(r.femurTorso) && r.femurTorso >= TH.femurTorsoLong;
    const shortTorso = longFemur;
    const longLegs = (isF(r.femurTorso) && r.femurTorso >= TH.femurTorsoLong) || (isF(r.femurTibia) && r.femurTibia >= TH.femurTibiaLong);
    const shortArms = isF(r.armTorso) && r.armTorso <= TH.armTorsoShort;
    const longArms = isF(r.armTorso) && r.armTorso >= TH.armTorsoLong;
    const flags = [];
    if (longFemur) flags.push("长股骨 / 短躯干");
    if (longLegs && shortArms) flags.push("长腿 + 短臂");
    if (longArms) flags.push("长臂");
    if (!flags.length) flags.push("比例接近常见范围");
    const advice = [];
    if (longFemur) advice.push("长股骨或短躯干：深蹲时躯干会更前倾，这是力学需要。可垫高脚跟、略加宽站距，或改低杠/前蹲。");
    if (longLegs && shortArms) advice.push("腿相对长、臂相对短：传统硬拉起拉髋位容易过低。优先相扑硬拉、六角杠或架上拉。");
    if (longArms) advice.push("臂相对长：卧推底端肩前囊压力更大。控制行程，可改哑铃或适当收握距。");
    return {
      longFemur, shortTorso, longLegs, shortArms, longArms, flags,
      summary: flags.join("；"),
      advice,
    };
  }
  function variantAdvice(profile, exId) {
    const P = profile || {};
    const id = exId || "";
    if (P.longFemur && /^(squat|smithSquat|bwSquat)$/.test(id)) {
      return { prefer: id === "squat" ? "frontSquat" : "heelSquat", reason: "长股骨：建议前蹲、垫脚跟或宽站距，减少被迫过度前倾。", cue: "可垫高脚跟或略加宽站距，躯干前倾容忍放宽。" };
    }
    if (P.longLegs && P.shortArms && /^(deadlift|rdl)$/.test(id)) {
      return { prefer: "sumo", reason: "长腿短臂：避免强迫低髋传统硬拉，优先相扑、六角杠或架上拉。", cue: "起拉时不要为了够杠把髋压得过低。" };
    }
    if (P.longArms && /^(bench)$/.test(id)) {
      return { prefer: "dbBench", reason: "长臂：卧推底端肩前囊压力更大，优先哑铃或适当收握距。", cue: "底端控制行程，肩胛保持后缩下沉，必要时收窄握距。" };
    }
    return null;
  }
  function dynamicAngles(anthro, techId) {
    const profile = anthro && (anthro.profile || (anthro.ratios ? mechProfile(anthro.ratios) : anthro));
    const longFemur = !!(profile && profile.longFemur);
    const longArms = !!(profile && profile.longArms);
    return {
      trunkLeanMax: /squat/.test(techId || "") && longFemur ? TH.squatLeanLongFemur : TH.squatLeanDefault,
      longFemur, longArms,
    };
  }
  function restSeconds(ex) {
    const compound = ex && ["squat", "hinge", "hpress", "vpress", "vpull", "lunge"].includes(ex.pattern);
    return compound ? 150 : 75;
  }

  // ---------------- 镜头抓组：计数 / Tempo / VBT / 疲劳漂移 ----------------
  function familyOf(techId) {
    const t = String(techId || "");
    if (/squat|lunge|legpress|goblet|hack|bulgarian|split|calf/.test(t)) return "squat";
    if (/rdl|hinge|dead|sumo|trap|rack|thrust|bridge/.test(t)) return "hinge";
    if (/bench|press|ohp|push|fly|dip|pec/.test(t)) return "press";
    if (/row|pull|lat|face|straight/.test(t)) return "pull";
    if (/curl|ext|crunch|hang/.test(t)) return "press";
    return "squat";
  }
  function pickSideLm(f) {
    if (!f) return "l";
    const sc = s => [s === "l" ? K.lh : K.rh, s === "l" ? K.lk : K.rk, s === "l" ? K.ls : K.rs]
      .reduce((t, i) => t + (f[i] && f[i][2] != null ? f[i][2] : 0), 0);
    return sc("l") >= sc("r") ? "l" : "r";
  }
  function frameFeat(f) {
    if (!f || f.length < 29) return null;
    const s = pickSideLm(f);
    const sh = f[s === "l" ? K.ls : K.rs], hp = f[s === "l" ? K.lh : K.rh];
    const kn = f[s === "l" ? K.lk : K.rk], an = f[s === "l" ? K.la : K.ra];
    const el = f[s === "l" ? K.le : K.re], wr = f[s === "l" ? K.lw : K.rw];
    const hipX = ok(f, K.lh) && ok(f, K.rh) ? (f[K.lh][0] + f[K.rh][0]) / 2 : (hp && isF(hp[0]) ? hp[0] : NaN);
    const hipY = ok(f, K.lh) && ok(f, K.rh) ? (f[K.lh][1] + f[K.rh][1]) / 2 : (hp && isF(hp[1]) ? hp[1] : NaN);
    const visOk = p => p && isF(p[0]) && isF(p[1]) && (p[2] == null || p[2] >= TH.minVis);
    return {
      hipY, hipX,
      knee: visOk(hp) && visOk(kn) && visOk(an) ? ang(hp, kn, an) : NaN,
      elbow: visOk(sh) && visOk(el) && visOk(wr) ? ang(sh, el, wr) : NaN,
      trunk: visOk(sh) && visOk(hp) ? Math.abs(fromVertical(hp, sh)) : NaN,
      wristY: visOk(wr) ? wr[1] : NaN,
      torso: visOk(sh) && visOk(hp) ? dist(sh, hp) : NaN,
    };
  }
  function median3(xs) {
    return xs.map((v, i) => {
      const w = [xs[i - 1], v, xs[i + 1]].filter(isF).sort((a, b) => a - b);
      if (!w.length) return v;
      const m = w.length >> 1;
      return w.length % 2 ? w[m] : (w[m - 1] + w[m]) / 2;
    });
  }
  function fillShort(xs) {
    const out = xs.slice();
    for (let i = 0; i < out.length; i++) {
      if (isF(out[i])) continue;
      let a = i - 1, b = i + 1;
      while (a >= 0 && !isF(out[a])) a--;
      while (b < out.length && !isF(out[b])) b++;
      if (a >= 0 && b < out.length && b - a <= 4) out[i] = out[a] + (out[b] - out[a]) * (i - a) / (b - a);
    }
    return out;
  }
  function spanOf(xs) {
    const v = (xs || []).filter(isF);
    return v.length >= 4 ? Math.max(...v) - Math.min(...v) : 0;
  }
  function signalOf(feats, family) {
    const cands = [];
    if (family === "press" || family === "pull") {
      cands.push({ raw: feats.map(f => f && f.elbow), kind: "elbow", downIsLow: true, minSpan: 12 });
      cands.push({ raw: feats.map(f => f && f.wristY), kind: "wristY", downIsLow: false, minSpan: 8 });
    } else {
      cands.push({ raw: feats.map(f => f && f.knee), kind: "knee", downIsLow: true, minSpan: 12 });
      cands.push({ raw: feats.map(f => f && f.hipY), kind: "hipY", downIsLow: false, minSpan: 8 });
    }
    for (const c of cands) {
      if (c.raw.filter(isF).length > feats.length * 0.45 && spanOf(c.raw) >= c.minSpan) return c;
    }
    return cands[cands.length - 1];
  }
  function findReps(sig, fps, downIsLow) {
    const n = sig.length;
    const xs = fillShort(median3(sig));
    const vals = xs.filter(isF);
    if (vals.length < Math.max(8, fps)) return [];
    const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo;
    if (!(span > (downIsLow ? 12 : 8))) return [];
    const minGap = Math.max(2, Math.round(0.35 * fps));
    const bottoms = [];
    for (let i = 0; i < n; i++) {
      if (!isF(xs[i])) continue;
      const prev = isF(xs[i - 1]) ? xs[i - 1] : xs[i];
      const next = isF(xs[i + 1]) ? xs[i + 1] : xs[i];
      const isBot = downIsLow ? (xs[i] <= prev && xs[i] <= next) : (xs[i] >= prev && xs[i] >= next);
      if (!isBot) continue;
      const prom = downIsLow ? (hi - xs[i]) : (xs[i] - lo);
      if (prom < span * 0.35) continue;
      if (bottoms.length && i - bottoms[bottoms.length - 1] < minGap) {
        const prev = bottoms[bottoms.length - 1];
        if (downIsLow ? xs[i] < xs[prev] : xs[i] > xs[prev]) bottoms[bottoms.length - 1] = i;
        continue;
      }
      bottoms.push(i);
    }
    const reps = [];
    bottoms.forEach((b, k) => {
      const left0 = k === 0 ? 0 : bottoms[k - 1];
      const right1 = k === bottoms.length - 1 ? n - 1 : bottoms[k + 1];
      let start = b, end = b;
      for (let i = b; i >= left0; i--) if (isF(xs[i]) && (downIsLow ? xs[i] >= hi - span * 0.38 : xs[i] <= lo + span * 0.38)) { start = i; break; }
      for (let i = b; i <= right1; i++) if (isF(xs[i]) && (downIsLow ? xs[i] >= hi - span * 0.38 : xs[i] <= lo + span * 0.38)) { end = i; break; }
      if (end - start < Math.max(3, Math.round(0.4 * fps))) return;
      reps.push({ start, bottom: b, end, low: xs[b] });
    });
    return reps;
  }
  function tempoOf(rep, sig, fps, downIsLow) {
    const xs = sig;
    let pause = 0;
    const band = 0.08 * Math.abs((xs[rep.start] || 0) - (xs[rep.bottom] || 0) || 1);
    for (let i = rep.start; i <= rep.end; i++) {
      if (!isF(xs[i]) || !isF(xs[rep.bottom])) continue;
      if (Math.abs(xs[i] - xs[rep.bottom]) <= Math.max(band, downIsLow ? 4 : 3)) pause++;
    }
    const ecc = Math.max(0, (rep.bottom - rep.start) / fps);
    const con = Math.max(0, (rep.end - rep.bottom) / fps);
    const pauseS = pause / fps;
    return { ecc_s: r1(ecc), pause_s: r1(Math.min(pauseS, ecc + con)), con_s: r1(con), text: `${r1(ecc)} / ${r1(Math.min(pauseS, 2))} / ${r1(con)}` };
  }
  function concSpeed(rep, feats, fps, family) {
    const ys = [];
    for (let i = rep.bottom; i <= rep.end; i++) {
      const f = feats[i];
      const y = f && ((family === "press" || family === "pull") ? f.wristY : f.hipY);
      if (isF(y)) ys.push({ i, y });
    }
    if (ys.length < 2) return NaN;
    let peak = 0;
    for (let k = 1; k < ys.length; k++) {
      const dt = (ys[k].i - ys[k - 1].i) / fps;
      if (dt <= 0) continue;
      peak = Math.max(peak, Math.abs(ys[k].y - ys[k - 1].y) / dt);
    }
    const torso = feats.map(f => f && f.torso).filter(isF);
    const scale = torso.length ? torso.sort((a, b) => a - b)[Math.floor(torso.length / 2)] : 1;
    return scale > 1 ? peak / scale : peak;
  }
  function rirFromLoss(lossPct) {
    if (!isF(lossPct)) return { rir: null, label: "次数不足，无法估 RIR" };
    if (lossPct < 15) return { rir: "4+", label: "相对速度下降 <15%，估计 RIR 4+" };
    if (lossPct < 25) return { rir: "3", label: "相对速度下降 15–25%，估计 RIR 3" };
    if (lossPct < 35) return { rir: "1–2", label: "相对速度下降 25–35%，估计 RIR 1–2" };
    return { rir: "0–1", label: "相对速度下降 >35%，估计 RIR 0–1" };
  }
  function swayOf(feats, a, b) {
    const xs = [];
    for (let i = a; i <= b; i++) if (feats[i] && isF(feats[i].hipX)) xs.push(feats[i].hipX);
    if (xs.length < 2) return NaN;
    return Math.max(...xs) - Math.min(...xs);
  }
  function trunkOf(feats, i) { return feats[i] && isF(feats[i].trunk) ? feats[i].trunk : NaN; }

  function analyzeSet(pose, fps, opts = {}) {
    const fs = isF(fps) && fps > 0 ? fps : 30;
    const notes = ["2D 相对速度估算，机位固定时更准。不能代替杠铃速度仪，也不作医疗判断。"];
    if (!Array.isArray(pose) || pose.length < 6) return { ok: false, reps: 0, notes: ["视频帧太少，无法计数"], fps: fs };
    const family = familyOf(opts.techId || opts.exId);
    const feats = pose.map(frameFeat);
    const seen = feats.filter(Boolean).length;
    if (seen < pose.length * 0.4) return { ok: false, reps: 0, notes: ["多数帧没有可靠关键点，请全身入镜、光线均匀"], fps: fs };
    const S = signalOf(feats, family);
    const sig = fillShort(median3(S.raw));
    const found = findReps(sig, fs, S.downIsLow);
    const roms = found.map(rep => {
      const a = sig[rep.start], b = sig[rep.bottom];
      return isF(a) && isF(b) ? Math.abs(a - b) : NaN;
    });
    const rom0 = roms.find(isF) || NaN;
    const reps = found.map((rep, i) => {
      const tempo = tempoOf(rep, sig, fs, S.downIsLow);
      const speed = concSpeed(rep, feats, fs, family);
      const rom = roms[i];
      return {
        i: i + 1, start: rep.start, bottom: rep.bottom, end: rep.end,
        tempo, rom: isF(rom) ? r1(rom) : null,
        romRel: isF(rom) && isF(rom0) && rom0 ? r1(rom / rom0 * 100) / 100 : null,
        concSpeed: isF(speed) ? r1(speed * 100) / 100 : null,
        trunk: isF(trunkOf(feats, rep.bottom)) ? r1(trunkOf(feats, rep.bottom)) : null,
        sway: isF(swayOf(feats, rep.start, rep.end)) ? r1(swayOf(feats, rep.start, rep.end)) : null,
      };
    });
    let lossPct = null, rir = { rir: null, label: "次数不足，无法估 RIR" };
    if (reps.length >= 4) {
      const first = [reps[0].concSpeed, reps[1].concSpeed].filter(isF);
      const last = [reps[reps.length - 2].concSpeed, reps[reps.length - 1].concSpeed].filter(isF);
      if (first.length && last.length) {
        const a = first.reduce((s, v) => s + v, 0) / first.length;
        const b = last.reduce((s, v) => s + v, 0) / last.length;
        if (a > 0) { lossPct = r1((1 - b / a) * 100); rir = rirFromLoss(lossPct); }
      }
    } else if (reps.length >= 2) {
      notes.push("本组不足 4 次，速度衰减估 RIR 只作参考，建议至少拍满 4 次。");
      const a = reps[0].concSpeed, b = reps[reps.length - 1].concSpeed;
      if (isF(a) && isF(b) && a > 0) { lossPct = r1((1 - b / a) * 100); rir = rirFromLoss(lossPct); }
    }
    let fatigue = null;
    if (reps.length >= 2) {
      const f0 = reps[0], f1 = reps[reps.length - 1];
      const dTrunk = isF(f0.trunk) && isF(f1.trunk) ? r1(f1.trunk - f0.trunk) : null;
      const dSway = isF(f0.sway) && isF(f1.sway) && f0.sway > 0 ? r1((f1.sway / f0.sway - 1) * 100) : (isF(f1.sway) && isF(f0.sway) ? r1(f1.sway - f0.sway) : null);
      const flagged = (isF(dTrunk) && dTrunk >= 5) || (isF(dSway) && dSway >= 30);
      fatigue = {
        firstTrunk: f0.trunk, lastTrunk: f1.trunk, dTrunk,
        firstSway: f0.sway, lastSway: f1.sway, dSway,
        flagged,
        text: flagged
          ? `疲劳代偿：第 1 次到最后 1 次，躯干倾角变化 ${dTrunk ?? "–"}°，髋部晃动变化 ${dSway ?? "–"}${isF(dSway) && f0.sway > 0 ? "%" : ""}。`
          : `第 1 次与最后 1 次对比：躯干倾角变化 ${dTrunk ?? "–"}°，髋部晃动变化 ${dSway ?? "–"}。未见明显代偿。`,
      };
    }
    if (!reps.length) notes.push("没有数出完整次数。请侧面或正面固定机位，动作幅度做完整。");
    return {
      ok: reps.length > 0, family, fps: fs, reps: reps.length, items: reps,
      tempoMean: reps.length ? {
        ecc_s: r1(reps.reduce((s, r) => s + r.tempo.ecc_s, 0) / reps.length),
        pause_s: r1(reps.reduce((s, r) => s + r.tempo.pause_s, 0) / reps.length),
        con_s: r1(reps.reduce((s, r) => s + r.tempo.con_s, 0) / reps.length),
      } : null,
      lossPct, rir, fatigue, notes,
      vbtNote: "2D 相对速度估算，机位固定时更准",
    };
  }

  // ---------------- 语音文本 / 打卡 / 进步 ----------------
  const CN_NUM = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  function cnToNum(s) {
    if (!s) return null;
    if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
    if (s === "十") return 10;
    if (s.startsWith("十")) return 10 + (CN_NUM[s[1]] || 0);
    if (s.endsWith("十") && s.length === 2) return (CN_NUM[s[0]] || 0) * 10;
    if (s.length === 3 && s[1] === "十") return (CN_NUM[s[0]] || 0) * 10 + (CN_NUM[s[2]] || 0);
    if (s.length === 1 && CN_NUM[s] != null) return CN_NUM[s];
    return null;
  }
  function parseVoice(text) {
    const raw = String(text || "").trim();
    const out = { text: raw, kg: null, reps: null, parts: [], discomfort: false, feel: "", keywords: [] };
    if (!raw) return out;
    const kg = /(\d+(?:\.\d+)?)\s*(?:kg|KG|公斤|千克)/.exec(raw) || /([零〇一二两三四五六七八九十]+)\s*(?:公斤|千克)/.exec(raw);
    if (kg) out.kg = cnToNum(kg[1]);
    const rp = /(\d+)\s*(?:次|下)/.exec(raw) || /([零〇一二两三四五六七八九十]+)\s*(?:次|下)/.exec(raw);
    if (rp) out.reps = cnToNum(rp[1]);
    PARTS.forEach(p => { if (raw.includes(p)) out.parts.push(p); });
    const bad = ["疼", "痛", "不适", "没感觉", "没泵感", "代偿", "错位"];
    bad.forEach(k => { if (raw.includes(k)) { out.keywords.push(k); out.discomfort = true; } });
    if (/很准|到位|有感觉|泵感/.test(raw) && !out.discomfort) out.feel = "green";
    else if (out.discomfort) out.feel = "red";
    else if (/一般|还行/.test(raw)) out.feel = "yellow";
    return out;
  }
  function lastLoadOf(profile, exId) {
    const p = profile || {};
    if (p.lastLoads && p.lastLoads[exId]) return p.lastLoads[exId];
    const logs = (p.logs || []).filter(x => x.exId === exId);
    const last = logs[logs.length - 1];
    return last ? { kg: last.kg, reps: last.reps } : { kg: 0, reps: 0 };
  }
  function volumeOf(entry) {
    if (!entry) return 0;
    return (Number(entry.kg) || 0) * (Number(entry.reps) || 0);
  }
  function progressFeedback(prev, curr) {
    const notes = [];
    if (!curr) return { notes: ["还没有可对比的记录"], improved: false };
    if (prev && prev.video && curr.video) {
      const a = prev.video.items && prev.video.items[0] && prev.video.items[0].concSpeed;
      const b = curr.video.items && curr.video.items[0] && curr.video.items[0].concSpeed;
      if (isF(a) && isF(b) && a > 0) {
        const pct = r1((b / a - 1) * 100);
        if (pct >= 3) notes.push(`向心速度提升 ${pct}%`);
      }
      const sa = prev.video.fatigue && prev.video.fatigue.lastSway;
      const sb = curr.video.fatigue && curr.video.fatigue.lastSway;
      if (isF(sa) && isF(sb) && sa > 0) {
        const pct = r1((1 - sb / sa) * 100);
        if (pct >= 5) notes.push(`动作稳定性提升 ${pct}%`);
      }
    }
    if (prev && curr.kg === prev.kg && curr.reps > prev.reps) notes.push(`同重量次数从 ${prev.reps} 提到 ${curr.reps}`);
    if (prev && curr.kg > prev.kg) notes.push(`重量从 ${prev.kg} kg 加到 ${curr.kg} kg`);
    if (M && M.microProgress) {
      const micro = M.microProgress(prev, curr, { frameworkOk: curr.frameworkOk !== false, readiness: M.readinessOf({ readiness: curr.readiness }) });
      if (micro && micro.text && !notes.includes(micro.text)) notes.push(micro.text);
    }
    const vol = volumeOf(curr), prevVol = volumeOf(prev);
    if (vol > 0 && vol > prevVol) notes.push("本动作有效容量新高");
    if (!notes.length) notes.push(prev ? "已记下这一组。继续保持动作质量。" : "已记下第一组，下次可以对比进步。");
    return { notes, improved: notes.some(n => /提升|新高|加到|提到/.test(n)), volume: vol };
  }
  function applyCheckin(profile, entry, today = new Date()) {
    const p = sanitizeProfile(profile);
    const date = entry && /^\d{4}-\d{2}-\d{2}$/.test(entry.date || "") ? entry.date : todayOf(today);
    const rec = sanitizeLogs([Object.assign({ date }, entry)])[0];
    if (!rec || !rec.exId) return { ok: false, profile: p, error: "缺少动作" };
    const prevSame = [...p.logs].reverse().find(x => x.exId === rec.exId && x.kg === rec.kg);
    const prevAny = [...p.logs].reverse().find(x => x.exId === rec.exId);
    p.logs = p.logs.concat([rec]).slice(-240);
    p.lastLoads = Object.assign({}, p.lastLoads, { [rec.exId]: { kg: rec.kg, reps: rec.reps } });
    const progress = progressFeedback(prevSame || prevAny, rec);
    return { ok: true, profile: p, rec, progress, triggers: scanTriggers(p) };
  }

  // ---------------- 异常触发器与证据包 ----------------
  function sessionsOf(logs, exId) {
    const map = {};
    (logs || []).filter(x => !exId || x.exId === exId).forEach(x => {
      const k = x.date + "|" + x.exId;
      if (!map[k]) map[k] = { date: x.date, exId: x.exId, name: x.name, kg: x.kg, reps: x.reps, feels: [], parts: [], notes: [] };
      map[k].kg = x.kg; map[k].reps = Math.max(map[k].reps, x.reps);
      if (x.feel) map[k].feels.push(x.feel);
      (x.parts || []).forEach(p => map[k].parts.push(p));
      if (x.note) map[k].notes.push(x.note);
    });
    return Object.values(map).sort((a, b) => a.date < b.date ? -1 : 1);
  }
  function scanTriggers(profile) {
    const p = profile && profile.logs ? profile : sanitizeProfile(profile || {});
    const hits = [];
    const byEx = {};
    sessionsOf(p.logs).forEach(s => { (byEx[s.exId] || (byEx[s.exId] = [])).push(s); });
    Object.keys(byEx).forEach(id => {
      const ss = byEx[id];
      if (ss.length >= 2) {
        const last = ss.slice(-3);
        const same = last.length >= 2 && last.every(s => s.kg === last[0].kg && s.reps === last[0].reps);
        if (same && last.length >= 2) hits.push({ type: "plateau", exId: id, name: last[0].name || id, text: `连续 ${last.length} 次训练「${last[0].name || id}」重量 ${last[0].kg} kg、次数 ${last[0].reps} 没有进步。` });
      }
      const reds = ss.filter(s => s.feels.includes("red"));
      let streak = 0, maxStreak = 0;
      ss.forEach(s => { if (s.feels.includes("red")) { streak++; maxStreak = Math.max(maxStreak, streak); } else streak = 0; });
      if (maxStreak >= 2) hits.push({ type: "red", exId: id, name: ss[ss.length - 1].name || id, text: `「${ss[ss.length - 1].name || id}」连续 ${maxStreak} 次标红：发力错位或目标肌群没泵感。` });
    });
    const joint = {};
    (p.logs || []).forEach(x => (x.parts || []).forEach(part => {
      const k = part;
      joint[k] = joint[k] || new Set();
      joint[k].add(x.date);
    }));
    Object.keys(joint).forEach(part => {
      if (joint[part].size >= 2) hits.push({ type: "joint", part, text: `「${part}」在 ${joint[part].size} 个训练日反复出现不适告警。` });
    });
    return { triggered: hits.length > 0, hits };
  }
  function recentHr(athlete) {
    const w = (athlete && athlete.wellness) || [];
    return w.filter(x => x && x.hr && (x.hr.trimp != null || x.hr.hrAvg != null)).slice(-5).map(x => ({
      date: x.date, trimp: x.hr.trimp ?? null, hrAvg: x.hr.hrAvg ?? null, notes: x.hr.notes || [],
    }));
  }
  function evidencePack(profile, athlete, today = new Date()) {
    const p = sanitizeProfile(profile);
    const trig = scanTriggers(p);
    const labels = applyManualLabels((p.posture && p.posture.labels) || {}, (p.posture && p.posture.manual) || {});
    const causal = M ? M.causalMap(p, labels) : { notes: [] };
    const lines = [
      "【知练 · 结构化会诊证据包】",
      `日期 ${todayOf(today)}`,
      "说明：以下为训练参考，2D 测量有误差，需真人教练结合现场观察。不作医疗诊断。",
      "",
      "一、体态底档",
      Object.keys(labels).length ? Object.keys(labels).map(k => `- ${LABELS[k] || k}：${labels[k]}`).join("\n") : "- 尚未形成体态标签",
      causal.notes.length ? causal.notes.map(n => `- ${n}`).join("\n") : "- 尚未记录疼痛或体态因果筛查",
      "",
      "二、骨节比例",
      p.anthro && p.anthro.ratios
        ? `- 股骨/躯干 ${p.anthro.ratios.femurTorso ?? "–"}　股骨/胫骨 ${p.anthro.ratios.femurTibia ?? "–"}　臂长/躯干 ${p.anthro.ratios.armTorso ?? "–"}\n- 画像：${(p.anthro.profile && p.anthro.profile.summary) || mechProfile(p.anthro.ratios).summary}`
        : "- 尚未测算骨节比例",
      "",
      "二点五、动作扫描结构受限",
      (() => {
        const lim = limitsOf(p);
        const names = Object.keys(LIMITS).filter(k => lim[k] && lim[k] !== "ok").map(k => `- ${LIMITS[k]}：${lim[k]}`);
        return names.length ? names.join("\n") : "- 尚未形成结构受限清单";
      })(),
      "",
      "三、动作晃动与视频组数据",
    ];
    const vids = (p.videoSets || []).slice(-5);
    if (!vids.length) lines.push("- 尚无视频组数据");
    vids.forEach(v => lines.push(`- ${v.date || ""} ${v.name || v.exId || ""}　次数 ${v.reps ?? "–"}　RIR ${v.rir && v.rir.rir || "–"}　${v.fatigue && v.fatigue.text || ""}`));
    lines.push("", "四、练后三色与代偿部位");
    const recent = (p.logs || []).slice(-12);
    if (!recent.length) lines.push("- 尚无打卡");
    recent.forEach(x => lines.push(`- ${x.date} ${x.name || x.exId} ${x.kg}kg×${x.reps}　${FEELS[x.feel] || "未标体感"}${x.parts && x.parts.length ? "　部位 " + x.parts.join("、") : ""}${x.note ? "　" + x.note : ""}`));
    lines.push("", "五、近期心率负荷");
    const hr = recentHr(athlete);
    if (!hr.length) lines.push("- 近期待无心率记录（力量课心率参考价值有限，仍以动作与体感为主）");
    hr.forEach(x => lines.push(`- ${x.date} TRIMP ${x.trimp ?? "–"}　平均心率 ${x.hrAvg ?? "–"}`));
    lines.push("", "六、异常触发");
    if (!trig.hits.length) lines.push("- 当前未触发停滞 / 连续标红 / 关节反复不适");
    trig.hits.forEach(h => lines.push("- " + h.text));
    lines.push("", "七、验证实验结论");
    if (!(p.experiments || []).length) lines.push("- 尚未记录");
    (p.experiments || []).forEach(x => lines.push(`- ${x.date} ${x.text}`));
    return { text: lines.join("\n"), triggers: trig, date: todayOf(today) };
  }
  function addExperiment(profile, text, today = new Date()) {
    const p = sanitizeProfile(profile);
    const t = String(text || "").trim().slice(0, 400);
    if (!t) return p;
    p.experiments = (p.experiments || []).concat([{ date: todayOf(today), text: t }]).slice(-30);
    return p;
  }

  // ---------------- 引导式视频动作扫描 ----------------
  function midPt(f, a, b) {
    if (ok(f, a) && ok(f, b)) return mid(f[a], f[b]);
    if (ok(f, a)) return f[a];
    if (ok(f, b)) return f[b];
    return null;
  }
  function viewGuess(lm) {
    if (!lm || lm.length < 29) return "";
    const sh = midPt(lm, K.ls, K.rs), hp = midPt(lm, K.lh, K.rh);
    if (!sh || !hp) return "";
    const torso = dist(sh, hp) || 1;
    const shW = ok(lm, K.ls) && ok(lm, K.rs) ? Math.abs(lm[K.ls][0] - lm[K.rs][0]) : 0;
    if (shW / torso > 0.42) return "front";
    const nose = ok(lm, K.nose) ? lm[K.nose][0] : sh[0];
    return nose < sh[0] ? "left" : "right";
  }
  function stillFrames(frames) {
    const fs = (frames || []).filter(f => f && f.length >= 29);
    if (fs.length < 3) return fs;
    const hips = fs.map(f => midPt(f, K.lh, K.rh));
    return fs.filter((f, i) => {
      const h = hips[i], p = hips[i - 1] || h, n = hips[i + 1] || h;
      if (!h || !p || !n) return false;
      return Math.hypot(h[0] - p[0], h[1] - p[1]) < 10 && Math.hypot(n[0] - h[0], n[1] - h[1]) < 10;
    });
  }
  function featScan(f) {
    if (!f || f.length < 29) return null;
    const sh = midPt(f, K.ls, K.rs), hp = midPt(f, K.lh, K.rh);
    const kn = midPt(f, K.lk, K.rk), an = midPt(f, K.la, K.ra);
    const wr = midPt(f, K.lw, K.rw);
    const kneeL = ok(f, K.lh) && ok(f, K.lk) && ok(f, K.la) ? ang(f[K.lh], f[K.lk], f[K.la]) : NaN;
    const kneeR = ok(f, K.rh) && ok(f, K.rk) && ok(f, K.ra) ? ang(f[K.rh], f[K.rk], f[K.ra]) : NaN;
    const knees = [kneeL, kneeR].filter(isF);
    const shinL = ok(f, K.lk) && ok(f, K.la) ? Math.abs(fromVertical(f[K.la], f[K.lk])) : NaN;
    const shinR = ok(f, K.rk) && ok(f, K.ra) ? Math.abs(fromVertical(f[K.ra], f[K.rk])) : NaN;
    const shFlexL = ok(f, K.lh) && ok(f, K.ls) && ok(f, K.lw) ? ang(f[K.lh], f[K.ls], f[K.lw]) : NaN;
    const shFlexR = ok(f, K.rh) && ok(f, K.rs) && ok(f, K.rw) ? ang(f[K.rh], f[K.rs], f[K.rw]) : NaN;
    const flex = [shFlexL, shFlexR].filter(isF);
    return {
      view: viewGuess(f),
      hipY: hp ? hp[1] : NaN,
      knee: knees.length ? knees.reduce((a, b) => a + b, 0) / knees.length : NaN,
      shin: [shinL, shinR].filter(isF).length ? ([shinL, shinR].filter(isF).reduce((a, b) => a + b, 0) / [shinL, shinR].filter(isF).length) : NaN,
      trunk: sh && hp ? fromVertical(hp, sh) : NaN,
      trunkAbs: sh && hp ? Math.abs(fromVertical(hp, sh)) : NaN,
      shoulderFlex: flex.length ? Math.max(...flex) : NaN,
      wristY: wr ? wr[1] : NaN,
      shoulderY: sh ? sh[1] : NaN,
      valgus: Math.max(valgusOf(f, "l") || -9, valgusOf(f, "r") || -9),
      torso: sh && hp ? dist(sh, hp) : NaN,
    };
  }
  function scanNote() {
    return `2D 视频筛查误差大约 ±${TH.scanErrDeg}°。机位不正、衣物宽松、关节被挡都会影响判断。结果只作训练参考，不作医疗诊断。`;
  }
  function analyzeStandScan(frames) {
    const notes = [scanNote()];
    const fs = (frames || []).filter(f => f && f.length >= 29);
    if (fs.length < 4) return { ok: false, step: "stand", notes: ["站姿扫描帧数不够，请放慢转身并保证全身入镜"], limits: {}, metrics: {} };
    const still = stillFrames(fs);
    const pool = still.length >= 3 ? still : fs;
    const views = {};
    pool.forEach(lm => {
      const view = viewGuess(lm);
      if (!view || views[view]) return;
      const A = analyzeView(view, lm);
      if (A.ok) views[view] = A;
    });
    if (!views.front && pool[0]) {
      const A = analyzeView("front", pool[0]);
      if (A.ok) views.front = A;
    }
    const merged = mergePosture(views);
    const sampled = Object.keys(views);
    if (!sampled.length) return { ok: false, step: "stand", notes: notes.concat(["没有采到可用的站姿帧"]), limits: {}, metrics: {} };
    notes.push(`已从视频抽样 ${sampled.join("、")} 站姿，并计算静态体态与骨节比例。`);
    return {
      ok: true, step: "stand", views, labels: merged.labels, metrics: merged.metrics,
      anthro: merged.anthro, notes: notes.concat(merged.notes || []).slice(0, 10), limits: {},
    };
  }
  function analyzeOhs(frames) {
    const notes = [scanNote()];
    const feats = (frames || []).map(featScan).filter(Boolean);
    if (feats.length < 6) return { ok: false, step: "ohs", notes: ["过顶深蹲帧数不够，请完整做 1–2 次慢速下蹲"], limits: {}, metrics: {} };
    const knees = feats.map(f => f.knee).filter(isF);
    if (knees.length < 4) return { ok: false, step: "ohs", notes: ["膝或踝看不清，请正面或斜前方全身入镜"], limits: {}, metrics: {} };
    const minKnee = Math.min(...knees);
    const bottom = feats.filter(f => isF(f.knee) && f.knee <= minKnee + 8);
    const shin = bottom.map(f => f.shin).filter(isF);
    const shinMed = shin.length ? shin.slice().sort((a, b) => a - b)[Math.floor(shin.length / 2)] : NaN;
    const trunkMax = Math.max(...bottom.map(f => f.trunkAbs).filter(isF), 0);
    const early = feats.find(f => isF(f.knee) && f.knee > 140 && isF(f.trunkAbs) && f.trunkAbs > TH.earlyTrunk);
    const valgusMax = Math.max(...bottom.map(f => f.valgus).filter(isF), -9);
    const armDrop = bottom.some(f => isF(f.wristY) && isF(f.shoulderY) && f.wristY > f.shoulderY + (f.torso || 80) * TH.armDrop);
    const limits = {};
    const metrics = {
      minKnee: r1(minKnee), shinLean: isF(shinMed) ? r1(shinMed) : null,
      trunkMax: r1(trunkMax), valgus: r1(valgusMax * 100) / 100, armDrop, earlyLean: !!early,
    };
    if (minKnee > TH.ohsDepthLimit) notes.push(`最低点膝角约 ${r1(minKnee)}°，下蹲深度可能不够。`);
    if ((isF(shinMed) && shinMed < TH.shinLeanLimit && minKnee > TH.ohsDepthOk) || (minKnee > TH.ohsDepthLimit && isF(shinMed) && shinMed < TH.shinLeanOk)) {
      limits.ankle = "notable";
      notes.push("下蹲时小腿几乎竖直或深度不够，提示踝背屈可能受限。");
    } else if (isF(shinMed) && shinMed < TH.shinLeanOk && minKnee > TH.ohsDepthOk) {
      limits.ankle = "mild";
      notes.push("踝背屈可能略紧，先观察脚跟是否抬起。");
    }
    if (early || trunkMax > TH.ohsTrunkLimit) notes.push("躯干过早或过度前倾，可能与踝背屈或核心控制有关。");
    if (valgusMax > TH.valgus) { limits.knee = "notable"; notes.push("下蹲时膝有内扣趋势。"); }
    if (armDrop) {
      limits.shoulder = limits.shoulder || "mild";
      notes.push("过顶时手臂前掉，提示肩过顶或胸椎伸展可能不足。");
    }
    if (!Object.keys(limits).length) notes.push("这次过顶深蹲未见明显结构受限信号。");
    return { ok: true, step: "ohs", metrics, limits, notes };
  }
  function analyzeShoulderFlex(frames) {
    const notes = [scanNote()];
    const feats = (frames || []).map(featScan).filter(Boolean);
    if (feats.length < 5) return { ok: false, step: "shoulder", notes: ["肩屈测试帧数不够，请侧对镜头缓慢上举"], limits: {}, metrics: {} };
    const flex = feats.map(f => f.shoulderFlex).filter(isF);
    if (flex.length < 4) return { ok: false, step: "shoulder", notes: ["肩、髋或手腕看不清，请侧身全身入镜"], limits: {}, metrics: {} };
    const maxFlex = Math.max(...flex);
    const startTrunk = feats.slice(0, 3).map(f => f.trunk).filter(isF);
    const base = startTrunk.length ? startTrunk.reduce((a, b) => a + b, 0) / startTrunk.length : 0;
    const top = feats.filter(f => isF(f.shoulderFlex) && f.shoulderFlex >= maxFlex - 8);
    const trunkTop = top.map(f => f.trunk).filter(isF);
    const trunkNow = trunkTop.length ? trunkTop.reduce((a, b) => a + b, 0) / trunkTop.length : base;
    const lumbar = Math.abs(trunkNow - base);
    const rib = lumbar > TH.lumbarComp;
    const limits = {};
    const metrics = { maxFlex: r1(maxFlex), lumbarDelta: r1(lumbar), ribFlare: rib };
    if (maxFlex < TH.shoulderFlexLimit) {
      limits.shoulder = "notable";
      notes.push(`肩屈最高约 ${r1(maxFlex)}°，过顶可能受限。`);
    } else if (maxFlex < TH.shoulderFlexOk) {
      limits.shoulder = "mild";
      notes.push(`肩屈最高约 ${r1(maxFlex)}°，接近受限边界。`);
    }
    if (rib) {
      limits.shoulder = limits.shoulder || "mild";
      notes.push(`上举时躯干倾角变化约 ${r1(lumbar)}°，可能靠腰椎反弓或肋骨外翻代偿。`);
    }
    if (!limits.shoulder) notes.push("这次肩屈上举未见明显受限信号。");
    return { ok: true, step: "shoulder", metrics, limits, notes };
  }
  function analyzeHinge(frames) {
    const notes = [scanNote()];
    const feats = (frames || []).map(featScan).filter(Boolean);
    if (feats.length < 5) return { ok: false, step: "hinge", notes: ["髋铰链帧数不够，请侧对镜头缓慢前屈"], limits: {}, metrics: {} };
    const trunks = feats.map(f => f.trunkAbs).filter(isF);
    const knees = feats.map(f => f.knee).filter(isF);
    if (trunks.length < 4) return { ok: false, step: "hinge", notes: ["肩或髋看不清，请侧身全身入镜"], limits: {}, metrics: {} };
    const maxTrunk = Math.max(...trunks);
    const minKnee = knees.length ? Math.min(...knees) : NaN;
    const limits = {};
    const metrics = { maxTrunk: r1(maxTrunk), minKnee: isF(minKnee) ? r1(minKnee) : null };
    if (maxTrunk < TH.hingeLimit) {
      limits.hinge = "notable";
      notes.push(`髋铰链前倾最高约 ${r1(maxTrunk)}°，幅度可能不足。`);
    } else if (maxTrunk < TH.hingeOk) {
      limits.hinge = "mild";
      notes.push(`髋铰链前倾约 ${r1(maxTrunk)}°，幅度偏小。`);
    }
    if (isF(minKnee) && minKnee < TH.hingeKneeBend && maxTrunk < TH.hingeOk) {
      limits.hinge = limits.hinge || "mild";
      notes.push("前屈时膝弯得较多，可能在代偿腘绳肌紧张。");
    }
    if (maxTrunk > 20 && isF(minKnee) && minKnee > 165 && maxTrunk < TH.hingeLimit) {
      notes.push("上身下去了但髋屈不够，注意是否变成弯腰。");
      limits.hinge = limits.hinge || "mild";
    }
    if (!limits.hinge) notes.push("这次髋铰链未见明显受限信号。");
    return { ok: true, step: "hinge", metrics, limits, notes };
  }
  function analyzeScanStep(step, frames) {
    if (step === "stand") return analyzeStandScan(frames);
    if (step === "ohs") return analyzeOhs(frames);
    if (step === "shoulder") return analyzeShoulderFlex(frames);
    if (step === "hinge") return analyzeHinge(frames);
    return { ok: false, step: step || "", notes: ["未知扫描步骤"], limits: {}, metrics: {} };
  }
  function mergeScan(scan) {
    const src = sanitizeScan(scan);
    const limits = {};
    const notes = [scanNote()];
    const metrics = {};
    SCAN_STEPS.forEach(s => {
      const x = src.steps[s.k];
      if (!x || !x.ok) return;
      Object.assign(metrics, x.metrics || {});
      Object.keys(x.limits || {}).forEach(k => {
        if (!LIMITS[k]) return;
        if (x.limits[k] === "notable" || limits[k] !== "notable") limits[k] = x.limits[k] === "notable" ? "notable" : (limits[k] || x.limits[k]);
      });
      notes.push(...(x.notes || []).filter(n => n !== scanNote()));
    });
    return { limits, metrics, notes: [...new Set(notes)].slice(0, 12), steps: src.steps };
  }
  function applyManualLimits(auto, manual) {
    const limits = Object.assign({}, auto || {});
    Object.keys(manual || {}).forEach(k => {
      if (!LIMITS[k]) return;
      if (manual[k] === false || manual[k] === "ok" || manual[k] === "") delete limits[k];
      else limits[k] = manual[k] === true ? "notable" : manual[k];
    });
    return limits;
  }
  function limitsOf(p) {
    const scan = p && p.scan ? p.scan : {};
    return applyManualLimits(scan.limits || {}, scan.manual || {});
  }
  function limitWarmup(limits) {
    const L = limits || {};
    const drills = [];
    if (L.ankle && L.ankle !== "ok") drills.push("踝关节松解：跪姿踝背屈 2×8/侧", "脚跟垫高徒手深蹲 8 次");
    if (L.shoulder && L.shoulder !== "ok") drills.push("胸椎伸展 2×6", "面拉或弹力带面拉 2×12");
    if (L.hinge && L.hinge !== "ok") drills.push("臀桥 2×12，保持腰椎中立", "腘绳肌轻拉伸 2×20 秒");
    if (L.knee && L.knee !== "ok") drills.push("蚌式开合 2×12/侧", "弹力带侧走 2×10 步");
    return drills;
  }
  function restrictionAdvice(limits, exId) {
    const L = limits || {};
    const id = exId || "";
    const ex = byEx(id);
    const pattern = ex ? ex.pattern : "";
    if (L.ankle && L.ankle !== "ok" && (pattern === "squat" || /squat|legpress/.test(id))) {
      return { prefer: "heelSquat", reason: "踝背屈受限：深蹲类优先垫高脚跟深蹲、哈克深蹲或腿举。", cue: "可垫高脚跟，膝对脚尖，先做踝关节松解。" };
    }
    if (L.shoulder && L.shoulder !== "ok" && (id === "ohp" || pattern === "vpress" && /ohp|dbPress/.test(id))) {
      return { prefer: "inclineDbPress", reason: "肩过顶或胸椎受限：避开严格直立杠铃过顶推，优先微上斜哑铃推举或固定推肩机。", cue: "不要强迫推到完全过顶；热身做面拉和胸椎伸展。" };
    }
    if (L.hinge && L.hinge !== "ok" && (pattern === "hinge" || /rdl|dead|hinge/.test(id)) && id !== "legCurl" && id !== "hipThrust" && id !== "gluteBridge" && id !== "seatCurl" && id !== "lyingCurl") {
      return { prefer: "rackPull", reason: "髋铰链或腘绳肌受限：拉类下肢优先高位架上拉、六角杠，并配合腿弯举与臀桥，保护腰椎中立。", cue: "缩短行程，脊柱保持中立，不要为了摸到更低而弯腰。" };
    }
    return null;
  }

  const API = {
    GOALS, LAYOFFS, INJURIES, EQUIP, EQUIP_KEYS, VIEWS, LABELS, TH, EX, CORRECT, SPLIT, WEEKDAY, PARTS, FEELS,
    LIMITS, SCAN_STEPS,
    defaultProfile, sanitizeProfile, profileErrors, adaptOf, activityOf, todayOf,
    pickExercise, alternatives, hasEquip, blocked, byEx,
    analyzeView, mergePosture, correctionsOf, applyManualLabels,
    weekPlan, swapMove, bmrOf, dietPlan, videoFeedback, ymd, parseYmd, schemeOf,
    postureCycle, warmupForDay, proteinTargetOf,
    anthroFromLm, mergeAnthro, mechProfile, variantAdvice, dynamicAngles, restSeconds,
    analyzeSet, parseVoice, lastLoadOf, progressFeedback, applyCheckin,
    scanTriggers, evidencePack, addExperiment, familyOf,
    analyzeScanStep, mergeScan, applyManualLimits, limitsOf, restrictionAdvice, limitWarmup, viewGuess,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = API; else root.FITNESS = API;
})(typeof self !== "undefined" ? self : this);
