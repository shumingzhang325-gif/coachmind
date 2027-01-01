/* 知练 CoachMind 举铁动作模式底座（v2.9，v3.0 扩到 10 大模式）：
   深蹲 / 髋铰链 / 水平推 / 垂直推 / 水平拉 / 垂直拉 / 单腿 / 核心抗旋 / 奥林匹克举重 / 跑跳。
   跑步 / 立定跳远共用同一套多视角配置、状态机、限频语音、接力排查与组间对比。
   纯计算，不碰界面，Node 里可直接测试（dev/test_fitness.js）。
   输入关键点格式与 live.js / app.js 相同：一帧 33 个 [[x, y, 可见度], ...]，x/y 为像素，y 向下。
   阈值是经验值，需教练校准。2D 投影角只作训练参考，不作医疗诊断。
   日期一律用 COACH.ymd / COACH.parseYmd。检测记录存在 localStorage。 */
(function (root) {
  "use strict";
  const C = typeof module !== "undefined" && module.exports ? require("./coach.js") : root.COACH;
  const F = typeof module !== "undefined" && module.exports ? (() => { try { return require("./fitness.js"); } catch (e) { return null; } })() : root.FITNESS;
  const isF = Number.isFinite;
  const r1 = v => Math.round(v * 10) / 10, r0 = v => Math.round(v);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const DEG = 180 / Math.PI;
  const ymd = d => (C && C.ymd ? C.ymd(d) : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
  const parseYmd = s => (C && C.parseYmd ? C.parseYmd(s) : (() => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || "")); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(s); })());

  const K = { nose: 0, lear: 7, rear: 8, ls: 11, rs: 12, le: 13, re: 14, lw: 15, rw: 16, lh: 23, rh: 24, lk: 25, rk: 26, la: 27, ra: 28 };
  const STORE_KEY = "cm_lift_v29";
  const VIEW_NAME = { front: "正面", back: "背面", side: "侧面", side45: "侧面 45°", left: "左侧面", right: "右侧面" };
  const TH = {
    minVis: 0.45,
    holdS: 1.5,          // 入框后准备姿态稳定多久自动开始
    pauseS: 4,           // 动作结束后停顿多久进入本组结算
    goneS: 0.8,          // 离开取景框多久视为结束
    maxCues: 2,          // 每组最多播报的纠正短句
    speedDrop: 0.25,     // 向心速度相对本组最快一次下降超过此值视为骤降
    shrug: 0.08,         // 肩耳距相对躯干缩短
    trunkLean: 18,       // 躯干倾角（相对准备姿态）
    asym: 0.12,          // 左右行程差
    kneeValgus: 0.10,
    elbowFlare: 0.22,
  };

  const ok = (f, i) => f && f[i] && isF(f[i][0]) && isF(f[i][1]) && (f[i][2] == null || f[i][2] >= TH.minVis);
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const dist = (a, b) => (a && b && isF(a[0]) && isF(b[0]) ? Math.hypot(a[0] - b[0], a[1] - b[1]) : NaN);
  function ang(a, b, c) {
    if (!a || !b || !c) return NaN;
    const v1 = [a[0] - b[0], a[1] - b[1]], v2 = [c[0] - b[0], c[1] - b[1]];
    const n = Math.hypot(...v1) * Math.hypot(...v2);
    if (!n) return NaN;
    return Math.acos(clamp((v1[0] * v2[0] + v1[1] * v2[1]) / n, -1, 1)) * DEG;
  }
  function fromVertical(lower, upper) {
    if (!lower || !upper) return NaN;
    return Math.atan2(upper[0] - lower[0], lower[1] - upper[1]) * DEG;
  }
  function viewName(v) { return VIEW_NAME[v] || v || ""; }

  // ---------------- 7 大举铁模式基类 + 跑步 / 立定跳远 ----------------
  const PATTERNS = {
    vpull: {
      id: "vpull", name: "垂直拉",
      primaryView: "back", secondaryView: "side45",
      metrics: ["肩耳距", "肘轨", "对称性", "躯干倾角"],
      voice: { shrug: "沉肩往下拉", lean: "收紧腹部，别后仰", asym: "两边一起拉" },
      restCue: "30 秒：靠墙站立，先沉肩再把肘往裤袋方向带，感受背阔发力，不要耸肩。",
      relayFocus: "核心收紧度与躯干后仰借力",
      hiddenOnPrimary: true,
      need: ["ls", "rs", "le", "re", "lw", "rw"],
      signal: "wristY", downIsLow: false,
    },
    hpull: {
      id: "hpull", name: "水平拉",
      primaryView: "side45", secondaryView: "back",
      metrics: ["肘轨", "肩耳距", "躯干倾角", "对称性"],
      voice: { shrug: "沉肩再拉", lean: "胸口稳住，别晃腰", asym: "两边一起拉" },
      restCue: "30 秒：坐直或俯身站稳，先沉肩，再把肩胛轻轻后收，肘贴身，不要甩腰。",
      relayFocus: "肩胛后收是否对称、有没有耸肩",
      hiddenOnPrimary: true,
      need: ["ls", "rs", "le", "re"],
      signal: "elbow", downIsLow: true,
    },
    hpush: {
      id: "hpush", name: "水平推",
      primaryView: "side45", secondaryView: "front",
      metrics: ["肘轨", "对称性", "肩耳距", "躯干倾角"],
      voice: { flare: "肘收到身体两侧", shrug: "肩胛贴稳再推", asym: "两边一起推" },
      restCue: "30 秒：仰卧或坐姿，肩胛后缩下沉，空手做推的轨迹，肘不要外展成一条直线。",
      relayFocus: "左右是否对称、肩是否向前顶",
      hiddenOnPrimary: true,
      need: ["ls", "rs", "le", "re", "lw", "rw"],
      signal: "elbow", downIsLow: true,
    },
    vpush: {
      id: "vpush", name: "垂直推",
      primaryView: "side", secondaryView: "front",
      metrics: ["躯干倾角", "肩耳距", "肘轨", "对称性"],
      voice: { lean: "收紧腹部，别后仰", shrug: "先沉肩再推", asym: "两边一起推" },
      restCue: "30 秒：站直收腹，空手从锁骨前推过头顶，肋骨不要外翻，肩不要耸起。",
      relayFocus: "左右高度是否一致、有没有耸肩",
      hiddenOnPrimary: true,
      need: ["ls", "rs", "le", "re", "lw", "rw", "lh", "rh"],
      signal: "wristY", downIsLow: false,
    },
    squat: {
      id: "squat", name: "下肢蹲类",
      primaryView: "side", secondaryView: "front",
      metrics: ["膝角", "膝轨", "躯干倾角", "对称性"],
      voice: { depth: "蹲到大腿接近平行", valgus: "膝盖对脚尖", lean: "胸口稳住，髋膝一起屈" },
      restCue: "30 秒：扶墙慢蹲 5 次，膝对脚尖，脚跟踩实，起来时膝盖不要内扣。",
      relayFocus: "落地或蹲起时膝是否内扣",
      hiddenOnPrimary: true,
      need: ["lh", "rh", "lk", "rk", "la", "ra"],
      signal: "knee", downIsLow: true,
    },
    hinge: {
      id: "hinge", name: "下肢髋铰链",
      primaryView: "side", secondaryView: "back",
      metrics: ["躯干倾角", "髋角", "膝轨", "对称性"],
      voice: { round: "髋往后推，腰背挺住", knee: "膝微屈固定，不要变成蹲", asym: "两边一起起" },
      restCue: "30 秒：空手髋铰链 6 次，髋向后推，脊柱保持一条线，起来时夹臀不要挺腰。",
      relayFocus: "骨盆是否左右晃、重心是否偏一侧",
      hiddenOnPrimary: true,
      need: ["ls", "rs", "lh", "rh", "lk", "rk"],
      signal: "hipY", downIsLow: false,
    },
    unilateral: {
      id: "unilateral", name: "单腿",
      primaryView: "side", secondaryView: "front",
      metrics: ["膝角", "膝轨", "躯干倾角", "对称性"],
      voice: { depth: "前膝对脚尖", valgus: "膝盖对脚尖", lean: "躯干稳住" },
      restCue: "30 秒：扶墙分腿站，前膝对脚尖，慢蹲 5 次。",
      relayFocus: "前膝内扣与左右差异",
      hiddenOnPrimary: true,
      need: ["lh", "rh", "lk", "rk", "la", "ra"],
      signal: "knee", downIsLow: true,
    },
    core: {
      id: "core", name: "核心抗旋",
      primaryView: "side", secondaryView: "front",
      metrics: ["肘轨", "躯干倾角", "对称性", "关节角"],
      voice: { swing: "身体稳住，不要借摆", lean: "收紧腹部，别晃", asym: "两边一起做" },
      restCue: "30 秒：靠墙站直，目标关节单独活动 8 次，躯干不要跟着晃。",
      relayFocus: "左右是否对称、有没有借摆",
      hiddenOnPrimary: false,
      need: ["ls", "rs", "le", "re"],
      signal: "elbow", downIsLow: true,
    },
    olympic: {
      id: "olympic", name: "奥林匹克举重",
      primaryView: "side", secondaryView: "front",
      metrics: ["杠铃轨迹", "三关节伸展", "接杠深度", "对称性"],
      voice: { lean: "杠铃贴身，别提前弯臂", valgus: "接杠膝盖对脚尖", lean2: "核心收紧" },
      restCue: "30 秒：空手做二拉耸肩提踵，再快速钻肘，感受贴身轨迹。",
      relayFocus: "接杠时膝内扣与左右对称",
      hiddenOnPrimary: true,
      need: ["ls", "rs", "lw", "rw", "lh", "rh", "lk", "rk", "la", "ra"],
      signal: "wristY", downIsLow: false,
    },
    sprint_jump: {
      id: "sprint_jump", name: "跑跳",
      primaryView: "side", secondaryView: "front",
      metrics: ["蹬伸顺序", "髋膝踝", "落地膝轨", "对称性"],
      voice: { order: "先伸髋再伸膝", valgus: "落地膝盖对脚尖", stiff: "落地屈膝缓冲" },
      restCue: "30 秒：原地摆臂预蹲两次，感受髋膝踝一起蹬出去。",
      relayFocus: "落地膝内扣",
      hiddenOnPrimary: true,
      need: ["lh", "rh", "lk", "rk", "la", "ra"],
      signal: "hipY", downIsLow: false,
    },
    run: {
      id: "run", name: "跑步",
      primaryView: "side", secondaryView: "back",
      metrics: ["步频", "着地", "骨盆", "足内翻"],
      voice: { cadence: "步频再快一点", pelvis: "骨盆放平，别塌腰", pronate: "脚掌踩稳，膝对脚尖" },
      restCue: "30 秒：原地小步跑，步频轻快，落地靠近身体下方。",
      relayFocus: "骨盆下坠与足内翻",
      hiddenOnPrimary: true,
      need: ["lh", "rh", "lk", "rk", "la", "ra"],
      signal: "ankleY", downIsLow: false,
    },
    jump: {
      id: "jump", name: "立定跳远",
      primaryView: "side", secondaryView: "front",
      metrics: ["蹬伸顺序", "髋膝踝", "落地膝轨", "对称性"],
      voice: { order: "先伸髋再伸膝", valgus: "落地膝盖对脚尖", stiff: "落地屈膝缓冲" },
      restCue: "30 秒：原地摆臂预蹲两次，感受髋膝踝一起蹬出去。",
      relayFocus: "落地膝内扣",
      hiddenOnPrimary: true,
      need: ["lh", "rh", "lk", "rk", "la", "ra"],
      signal: "hipY", downIsLow: false,
    },
  };

  // 具体动作覆盖表：只写和模式默认不同的字段，避免为每个动作手写一套检测代码
  const OVERRIDES = {
    pulldown: { primaryView: "back", secondaryView: "side45", voice: { shrug: "沉肩往下拉", lean: "收紧腹部，别后仰" } },
    widePulldown: { primaryView: "back", secondaryView: "side45" },
    closePulldown: { primaryView: "back", secondaryView: "side45" },
    oneArmPulldown: { primaryView: "back", secondaryView: "side45", metrics: ["肩耳距", "肘轨", "躯干倾角"] },
    straightArm: { primaryView: "side45", secondaryView: "back", signal: "wristY", downIsLow: false },
    pullup: { primaryView: "back", secondaryView: "side45" },
    bandPulldown: { primaryView: "back", secondaryView: "side45" },
    row: { primaryView: "side45", secondaryView: "back" },
    dbRow: { primaryView: "side45", secondaryView: "back" },
    tBarRow: { primaryView: "side45", secondaryView: "back" },
    machineRow: { primaryView: "side45", secondaryView: "back" },
    seatRow: { primaryView: "side45", secondaryView: "back" },
    cableRow: { primaryView: "side45", secondaryView: "back" },
    bandRow: { primaryView: "side45", secondaryView: "back" },
    facePull: { primaryView: "front", secondaryView: "side45", voice: { shrug: "沉肩往脸上拉", lean: "胸口稳住" } },
    bandFace: { primaryView: "front", secondaryView: "side45" },
    dbRear: { primaryView: "back", secondaryView: "side45" },
    bench: { primaryView: "side45", secondaryView: "front" },
    closeBench: { primaryView: "side45", secondaryView: "front" },
    inclineBench: { primaryView: "side", secondaryView: "front" },
    inclineDbBench: { primaryView: "side", secondaryView: "front", voice: { flare: "肘收到约 45–70°，二型肩峰不要外展成一条直线", shrug: "肩胛贴凳再推" } },
    dbBench: { primaryView: "side", secondaryView: "front" },
    machineChest: { primaryView: "side45", secondaryView: "front" },
    cableFly: { primaryView: "front", secondaryView: "side45", signal: "wristX", downIsLow: false },
    pecDeck: { primaryView: "front", secondaryView: "side45", signal: "wristX", downIsLow: false },
    dip: { primaryView: "side45", secondaryView: "front" },
    pushup: { primaryView: "side", secondaryView: "front" },
    ohp: { primaryView: "side", secondaryView: "front" },
    dbPress: { primaryView: "side", secondaryView: "front" },
    arnoldPress: { primaryView: "front", secondaryView: "side" },
    machineShoulder: { primaryView: "side", secondaryView: "front" },
    inclineDbPress: { primaryView: "side", secondaryView: "front" },
    landmine: { primaryView: "side45", secondaryView: "front" },
    pikePush: { primaryView: "side", secondaryView: "front" },
    lateral: { primaryView: "front", secondaryView: "side", signal: "wristY", downIsLow: false, voice: { shrug: "沉肩再抬", swing: "不要借摆" } },
    cableLateral: { primaryView: "front", secondaryView: "side", signal: "wristY", downIsLow: false },
    squat: { primaryView: "side", secondaryView: "front" },
    frontSquat: { primaryView: "side", secondaryView: "front" },
    goblet: { primaryView: "side", secondaryView: "front" },
    smithSquat: { primaryView: "side", secondaryView: "front" },
    hackSquat: { primaryView: "side", secondaryView: "front" },
    legpress: { primaryView: "side45", secondaryView: "front" },
    bwSquat: { primaryView: "side", secondaryView: "front" },
    heelSquat: { primaryView: "side", secondaryView: "front" },
    bulgarian: { primaryView: "side", secondaryView: "front" },
    lunge: { primaryView: "side", secondaryView: "front" },
    splitSquat: { primaryView: "side", secondaryView: "front" },
    deadlift: { primaryView: "side", secondaryView: "back" },
    sumo: { primaryView: "front", secondaryView: "side" },
    rdl: { primaryView: "side", secondaryView: "back" },
    dbRdl: { primaryView: "side", secondaryView: "back" },
    rackPull: { primaryView: "side", secondaryView: "back" },
    trapBar: { primaryView: "side", secondaryView: "front" },
    hipThrust: { primaryView: "side", secondaryView: "front", signal: "hipY", downIsLow: false },
    gluteBridge: { primaryView: "side", secondaryView: "front", signal: "hipY", downIsLow: false },
    cablePull: { primaryView: "side", secondaryView: "back" },
    bwHinge: { primaryView: "side", secondaryView: "back" },
    curl: { primaryView: "side", secondaryView: "front" },
    bbCurl: { primaryView: "side", secondaryView: "front" },
    cableCurl: { primaryView: "side", secondaryView: "front" },
    bandCurl: { primaryView: "side", secondaryView: "front" },
    pushdown: { primaryView: "side", secondaryView: "front", signal: "elbow", downIsLow: false },
    ohExt: { primaryView: "side", secondaryView: "front" },
    dbExt: { primaryView: "side", secondaryView: "front" },
    benchDip: { primaryView: "side45", secondaryView: "front" },
    legCurl: { primaryView: "side", secondaryView: "back", signal: "knee", downIsLow: true },
    seatCurl: { primaryView: "side", secondaryView: "back", signal: "knee", downIsLow: true },
    lyingCurl: { primaryView: "side", secondaryView: "back", signal: "knee", downIsLow: true },
    legExt: { primaryView: "side", secondaryView: "front", signal: "knee", downIsLow: false },
    calfRaise: { primaryView: "side", secondaryView: "back", signal: "ankleY", downIsLow: false },
    crunch: { primaryView: "side", secondaryView: "front", signal: "shoulderY", downIsLow: false },
    hangLeg: { primaryView: "side", secondaryView: "front", signal: "ankleY", downIsLow: false },
    run: { pattern: "run" },
    standJump: { pattern: "sprint_jump", name: "立定跳远" },
    kneeClean: { pattern: "olympic", name: "膝上高翻" },
    hangClean: { pattern: "olympic", name: "悬垂高翻" },
    squatClean: { pattern: "olympic", name: "下蹲翻" },
    powerSnatch: { pattern: "olympic", name: "高抓" },
    squatSnatch: { pattern: "olympic", name: "下蹲抓" },
    pushPress: { pattern: "olympic", name: "借力推" },
    jerk: { pattern: "olympic", name: "挺举" },
    clean: { pattern: "olympic", name: "高翻 / 抓举" },
    rdl: { primaryView: "side", secondaryView: "back", voice: { knee: "膝微屈固定，髋向后折", round: "脊柱保持一条线" } },
    rackPull: { primaryView: "side", secondaryView: "back" },
  };

  PATTERNS.hpress = Object.assign({}, PATTERNS.hpush, { id: "hpress" });
  PATTERNS.vpress = Object.assign({}, PATTERNS.vpush, { id: "vpress" });
  PATTERNS.iso = Object.assign({}, PATTERNS.core, { id: "iso" });

  const PATTERN_OF_FIT = {
    vpull: "vpull", hpull: "hpull", hpress: "hpush", vpress: "vpush",
    squat: "squat", lunge: "unilateral", hinge: "hinge", arm: "core", iso: "core", olympic: "olympic",
  };

  function fitEx(id) {
    if (F && F.byEx) return F.byEx(id);
    return null;
  }
  function patternIdOf(exId, ex) {
    const ov = OVERRIDES[exId];
    if (ov && ov.pattern) return ov.pattern;
    if (exId === "run") return "run";
    if (exId === "standJump") return "sprint_jump";
    const src = ex || fitEx(exId);
    if (src && PATTERN_OF_FIT[src.pattern]) return PATTERN_OF_FIT[src.pattern];
    if (/curl|Ext|Raise|crunch|hang|pushdown|dip/i.test(exId)) return "core";
    const M = typeof module !== "undefined" && module.exports ? (() => { try { return require("./moves.js"); } catch (e) { return null; } })() : (typeof MOVES !== "undefined" ? MOVES : null);
    if (M && M.byId) {
      const mv = M.byId(exId);
      if (mv && PATTERNS[mv.pattern]) return mv.pattern;
    }
    return null;
  }

  function configOf(exId) {
    const id = String(exId || "");
    const ex = fitEx(id);
    const pid = patternIdOf(id, ex);
    const base = PATTERNS[pid];
    if (!base) return null;
    const ov = OVERRIDES[id] || {};
    const M = typeof module !== "undefined" && module.exports ? (() => { try { return require("./moves.js"); } catch (e) { return null; } })() : (typeof MOVES !== "undefined" ? MOVES : null);
    const mv = M && M.byId ? M.byId(id) : null;
    const name = ov.name || (ex && ex.name) || (mv && mv.name) || (id === "run" ? "跑步" : id === "standJump" ? "立定跳远" : id);
    return {
      id, name, pattern: base.id, patternName: base.name,
      primaryView: ov.primaryView || base.primaryView,
      secondaryView: ov.secondaryView || base.secondaryView,
      metrics: (ov.metrics || base.metrics).slice(),
      voice: Object.assign({}, base.voice, ov.voice || {}),
      restCue: ov.restCue || base.restCue,
      relayFocus: ov.relayFocus || base.relayFocus,
      hiddenOnPrimary: ov.hiddenOnPrimary != null ? ov.hiddenOnPrimary : base.hiddenOnPrimary,
      need: (ov.need || base.need).slice(),
      signal: ov.signal || base.signal,
      downIsLow: ov.downIsLow != null ? ov.downIsLow : base.downIsLow,
      lift: pid !== "run" && pid !== "jump" && pid !== "sprint_jump",
    };
  }

  function liftIds(exList) {
    const list = exList || (F && F.EX) || [];
    return list.map(e => e.id || e);
  }
  function coverage(exList) {
    const ids = liftIds(exList);
    const missing = [];
    const rows = ids.map(id => {
      const c = configOf(id);
      const okc = !!(c && c.pattern && c.primaryView && c.secondaryView && c.metrics && c.metrics.length && c.voice && c.restCue);
      if (!okc) missing.push(id);
      return { id, ok: okc, pattern: c && c.pattern, primaryView: c && c.primaryView, secondaryView: c && c.secondaryView };
    });
    return { ok: missing.length === 0 && ids.length > 0, n: ids.length, missing, rows };
  }
  function sportConfigs() {
    return [configOf("run"), configOf("standJump")];
  }

  // ---------------- 一帧特征 ----------------
  function pickSide(f) {
    const sc = s => [s === "l" ? K.lh : K.rh, s === "l" ? K.lk : K.rk, s === "l" ? K.ls : K.rs]
      .reduce((t, i) => t + (f[i] && f[i][2] != null ? f[i][2] : 0), 0);
    return sc("l") >= sc("r") ? "l" : "r";
  }
  function features(lm) {
    if (!lm || lm.length < 29) return null;
    const s = pickSide(lm);
    const shL = lm[K.ls], shR = lm[K.rs], hpL = lm[K.lh], hpR = lm[K.rh];
    const sh = ok(lm, K.ls) && ok(lm, K.rs) ? mid(shL, shR) : (ok(lm, s === "l" ? K.ls : K.rs) ? lm[s === "l" ? K.ls : K.rs] : null);
    const hp = ok(lm, K.lh) && ok(lm, K.rh) ? mid(hpL, hpR) : (ok(lm, s === "l" ? K.lh : K.rh) ? lm[s === "l" ? K.lh : K.rh] : null);
    const earL = lm[K.lear], earR = lm[K.rear];
    const visN = [K.ls, K.rs, K.lh, K.rh, K.le, K.re, K.lk, K.rk].filter(i => ok(lm, i)).length;
    const torso = sh && hp ? dist(sh, hp) : NaN;
    const shoulderEarL = ok(lm, K.ls) && ok(lm, K.lear) ? dist(shL, earL) : NaN;
    const shoulderEarR = ok(lm, K.rs) && ok(lm, K.rear) ? dist(shR, earR) : NaN;
    const shoulderEar = isF(shoulderEarL) && isF(shoulderEarR) ? (shoulderEarL + shoulderEarR) / 2 : (isF(shoulderEarL) ? shoulderEarL : shoulderEarR);
    const kneeL = ok(lm, K.lh) && ok(lm, K.lk) && ok(lm, K.la) ? ang(hpL, lm[K.lk], lm[K.la]) : NaN;
    const kneeR = ok(lm, K.rh) && ok(lm, K.rk) && ok(lm, K.ra) ? ang(hpR, lm[K.rk], lm[K.ra]) : NaN;
    const elbL = ok(lm, K.ls) && ok(lm, K.le) && ok(lm, K.lw) ? ang(shL, lm[K.le], lm[K.lw]) : NaN;
    const elbR = ok(lm, K.rs) && ok(lm, K.re) && ok(lm, K.rw) ? ang(shR, lm[K.re], lm[K.rw]) : NaN;
    const hipAng = sh && hp && ok(lm, s === "l" ? K.lk : K.rk) ? ang(sh, hp, lm[s === "l" ? K.lk : K.rk]) : NaN;
    const shoulderAt = side => {
      const shI = side === "l" ? K.ls : K.rs, elI = side === "l" ? K.le : K.re, hpI = side === "l" ? K.lh : K.rh;
      const hipP = ok(lm, hpI) ? lm[hpI] : hp;
      if (!(ok(lm, shI) && ok(lm, elI) && hipP)) return NaN;
      return ang(hipP, lm[shI], lm[elI]);
    };
    const shoulder = isF(shoulderAt(s)) ? shoulderAt(s) : shoulderAt(s === "l" ? "r" : "l");
    const wrY = ok(lm, K.lw) && ok(lm, K.rw) ? (lm[K.lw][1] + lm[K.rw][1]) / 2 : (ok(lm, K.lw) ? lm[K.lw][1] : (ok(lm, K.rw) ? lm[K.rw][1] : NaN));
    const wrX = ok(lm, K.lw) && ok(lm, K.rw) ? Math.abs(lm[K.lw][0] - lm[K.rw][0]) : NaN;
    const anY = ok(lm, K.la) && ok(lm, K.ra) ? (lm[K.la][1] + lm[K.ra][1]) / 2 : NaN;
    const shY = sh ? sh[1] : NaN;
    const hipW = ok(lm, K.lh) && ok(lm, K.rh) ? Math.abs(hpL[0] - hpR[0]) : NaN;
    const kneeIn = (() => {
      if (!(ok(lm, K.lk) && ok(lm, K.rk) && ok(lm, K.la) && ok(lm, K.ra) && isF(hipW) && hipW > 4)) return NaN;
      const midK = (lm[K.lk][0] + lm[K.rk][0]) / 2, midA = (lm[K.la][0] + lm[K.ra][0]) / 2;
      return Math.abs(lm[K.lk][0] - lm[K.rk][0]) / Math.max(4, Math.abs(lm[K.la][0] - lm[K.ra][0]));
    })();
    const elbowSpan = ok(lm, K.le) && ok(lm, K.re) && sh ? Math.abs(lm[K.le][0] - lm[K.re][0]) / Math.max(8, dist(shL, shR) || 1) : NaN;
    const ys = lm.filter(p => p && isF(p[1])).map(p => p[1]);
    const xs = lm.filter(p => p && isF(p[0])).map(p => p[0]);
    const out = {
      visN, torso, shoulderEar, shoulderEarRel: isF(shoulderEar) && isF(torso) && torso > 4 ? shoulderEar / torso : NaN,
      knee: isF(kneeL) && isF(kneeR) ? (kneeL + kneeR) / 2 : (isF(kneeL) ? kneeL : kneeR),
      kneeL, kneeR, elbow: isF(elbL) && isF(elbR) ? (elbL + elbR) / 2 : (isF(elbL) ? elbL : elbR),
      elbowL: elbL, elbowR: elbR, shoulder, hipAng, trunk: sh && hp ? Math.abs(fromVertical(hp, sh)) : NaN,
      wristY: wrY, wristX: wrX, ankleY: anY, shoulderY: shY, hipY: hp ? hp[1] : NaN, hipX: hp ? hp[0] : NaN,
      kneeTrack: kneeIn, elbowTrack: elbowSpan,
      height: ys.length ? Math.max(...ys) - Math.min(...ys) : 0,
      width: xs.length ? Math.max(...xs) - Math.min(...xs) : 0,
      complete: visN >= 5 && isF(torso) && torso > 8,
      upperOk: upperChainOk(lm),
    };
    const leg = standLegOk(lm, out);
    out.standOk = leg.ok;
    out.feetBelow = leg.feetBelow;
    out.reclined = !!(isF(out.trunk) && out.trunk >= 80) || (leg.haveFeet && !leg.feetBelow && isF(out.trunk) && out.trunk >= 55);
    return out;
  }
  function sideChain(lm, side) {
    const ids = side === "l" ? [K.ls, K.le, K.lw, K.lh] : [K.rs, K.re, K.rw, K.rh];
    if (!ids.every(i => ok(lm, i))) return false;
    const torso = dist(lm[ids[0]], lm[ids[3]]), upper = dist(lm[ids[0]], lm[ids[1]]), fore = dist(lm[ids[1]], lm[ids[2]]);
    if (!(torso > 8 && upper > 2 && fore > 2)) return false;
    const arm = (upper + fore) / torso, uf = upper / fore;
    return arm > 0.15 && arm < 3.2 && uf > 0.15 && uf < 4.0;
  }
  function upperChainOk(lm) {
    return sideChain(lm, "l") || sideChain(lm, "r");
  }
  function standLegOk(lm, feat) {
    const legSide = side => {
      const h = side === "l" ? K.lh : K.rh, k = side === "l" ? K.lk : K.rk, a = side === "l" ? K.la : K.ra;
      if (!(ok(lm, h) && ok(lm, k) && ok(lm, a))) return null;
      const thigh = dist(lm[h], lm[k]), shank = dist(lm[k], lm[a]);
      if (!(thigh > 4 && shank > 4)) return null;
      return { hipY: lm[h][1], span: thigh + shank, ankleY: lm[a][1] };
    };
    const L = legSide("l"), R = legSide("r"), use = L || R;
    if (!use || !feat || (!feat.upperOk && !(isF(feat.torso) && feat.torso > 8))) return { ok: false, feetBelow: false, haveFeet: !!(L || R) };
    const ankles = [L, R].filter(Boolean).map(x => x.ankleY);
    const feetBelow = ankles.length && Math.max(...ankles) > use.hipY + 0.35 * use.span;
    const trunkOk = !isF(feat.trunk) || feat.trunk < 80;
    return { ok: !!(feetBelow && trunkOk && feat.complete), feetBelow: !!feetBelow, haveFeet: true };
  }
  function signalValue(feat, cfg) {
    if (!feat) return NaN;
    const k = cfg.signal;
    if (k === "wristY") return feat.wristY;
    if (k === "wristX") return feat.wristX;
    if (k === "elbow") return feat.elbow;
    if (k === "knee") return feat.knee;
    if (k === "hipY") return feat.hipY;
    if (k === "ankleY") return feat.ankleY;
    if (k === "shoulderY") return feat.shoulderY;
    return feat.hipY;
  }
  const RECLINE_IDS = new Set(["bench", "closeBench", "inclineBench", "dbBench", "inclineDbBench", "inclineDbPress", "machineChest", "cableFly", "pecDeck", "pushup", "pikePush", "dip", "benchDip", "hipThrust", "gluteBridge", "lyingCurl", "crunch", "dbRear"]);
  const SEATED_IDS = new Set(["pulldown", "widePulldown", "closePulldown", "oneArmPulldown", "bandPulldown", "seatRow", "machineRow", "legpress", "hackSquat", "legExt", "seatCurl", "machineShoulder"]);
  const BENT_IDS = new Set(["row", "dbRow", "tBarRow", "cableRow", "bandRow", "facePull", "bandFace", "straightArm"]);
  function postureOf(cfg) {
    if (!cfg) return "stand";
    const id = cfg.id || "";
    if (RECLINE_IDS.has(id)) return "recline";
    if (SEATED_IDS.has(id)) return "seated";
    if (BENT_IDS.has(id)) return "bent";
    const p = cfg.pattern;
    if (p === "hpush" || p === "hpress" || p === "hpull" || p === "vpull" || p === "core" || p === "iso") return "upper";
    if ((p === "vpush" || p === "vpress") && /lateral/i.test(id)) return "upper";
    return "stand";
  }
  function inFrame(feat, cfg) {
    if (!feat || !(feat.height > 20)) return false;
    if (postureOf(cfg) === "stand") return !!(feat.standOk && feat.height > 40);
    return !!feat.upperOk;
  }
  function gateMsg(feat, cfg) {
    if (!feat) return "没看到人：请让动作相关部位进入画面";
    if (inFrame(feat, cfg)) return "";
    if (postureOf(cfg) === "stand" && feat.reclined) return "检测到躺姿或倾斜姿势\n若在做卧推等举铁，请切换对应动作";
    if (postureOf(cfg) !== "stand") return "上半身关键点看不清\n肩、肘、腕、髋要入镜";
    return "全身没有完整入镜\n（或姿势识别不可靠），这一帧不计算";
  }
  function hudLines(cfg, feat) {
    const deg = v => (isF(v) ? Math.round(v) + "°" : "–°");
    const p = cfg && cfg.pattern;
    const pose = postureOf(cfg);
    if (pose === "stand" && (!p || p === "squat" || p === "unilateral" || p === "hinge" || p === "olympic" || p === "run" || p === "jump" || p === "sprint_jump")) {
      return [["膝角", deg(feat && feat.knee)], ["躯干", deg(feat && feat.trunk)], ["髋角", deg(feat && feat.hipAng)]];
    }
    return [["肘角", deg(feat && feat.elbow)], ["肩角", deg(feat && feat.shoulder)], ["躯干", deg(feat && feat.trunk)]];
  }
  function readyPose(cfg, feat, base) {
    if (!inFrame(feat, cfg)) return false;
    if (postureOf(cfg) !== "stand") return true;
    if (cfg.pattern === "vpull") return isF(feat.wristY) && isF(feat.shoulderY) ? feat.wristY < feat.shoulderY + 30 : feat.complete;
    if (cfg.pattern === "squat") return !isF(feat.knee) || feat.knee > 145;
    if (cfg.pattern === "hinge") return !isF(feat.trunk) || feat.trunk < 28;
    if (cfg.pattern === "vpress" || cfg.pattern === "vpush") return !isF(feat.elbow) || feat.elbow < 120;
    if (cfg.pattern === "unilateral") return !isF(feat.knee) || feat.knee > 140;
    if (cfg.pattern === "olympic") return !isF(feat.knee) || feat.knee > 140;
    return feat.complete;
  }
  function faultsOf(cfg, feat, view, base) {
    const hits = [];
    if (!feat || !cfg) return hits;
    const b = base || {};
    if (isF(feat.shoulderEarRel) && isF(b.shoulderEarRel) && feat.shoulderEarRel < b.shoulderEarRel - TH.shrug) {
      hits.push({ key: "shrug", cue: cfg.voice.shrug || "沉肩" });
    }
    if (isF(feat.trunk) && isF(b.trunk) && Math.abs(feat.trunk - b.trunk) > TH.trunkLean) {
      hits.push({ key: "lean", cue: cfg.voice.lean || cfg.voice.round || "收紧腹部" });
    }
    if (isF(feat.elbowL) && isF(feat.elbowR) && Math.abs(feat.elbowL - feat.elbowR) > 18) {
      hits.push({ key: "asym", cue: cfg.voice.asym || "两边一起做" });
    }
    if (cfg.pattern === "squat" || cfg.pattern === "jump" || cfg.pattern === "unilateral" || cfg.pattern === "sprint_jump" || cfg.pattern === "olympic") {
      if (isF(feat.kneeTrack) && feat.kneeTrack < 0.72) hits.push({ key: "valgus", cue: cfg.voice.valgus || "膝盖对脚尖" });
    }
    if ((cfg.pattern === "hpush" || cfg.pattern === "hpress") && isF(feat.elbowTrack) && feat.elbowTrack > 1.55) {
      hits.push({ key: "flare", cue: cfg.voice.flare || "肘收到身体两侧" });
    }
    if ((cfg.pattern === "core" || cfg.pattern === "iso") && isF(feat.hipX) && isF(b.hipX) && Math.abs(feat.hipX - b.hipX) > 18) {
      hits.push({ key: "swing", cue: cfg.voice.swing || "身体稳住，不要借摆" });
    }
    if (cfg.pattern === "run" && view === "back" && isF(feat.hipY) && isF(b.hipY) && feat.hipY - b.hipY > 12) {
      hits.push({ key: "pelvis", cue: cfg.voice.pelvis || "骨盆放平" });
    }
    return hits;
  }
  function stabilityOf(feat, base) {
    if (!feat) return 0;
    let s = 100;
    if (isF(feat.shoulderEarRel) && base && isF(base.shoulderEarRel)) s -= clamp((base.shoulderEarRel - feat.shoulderEarRel) * 180, 0, 35);
    if (isF(feat.trunk) && base && isF(base.trunk)) s -= clamp(Math.abs(feat.trunk - base.trunk) * 1.2, 0, 30);
    if (isF(feat.elbowL) && isF(feat.elbowR)) s -= clamp(Math.abs(feat.elbowL - feat.elbowR) * 0.6, 0, 20);
    if (isF(feat.kneeTrack) && feat.kneeTrack < 0.8) s -= 12;
    return clamp(r0(s), 0, 100);
  }
  function symmetryOf(feat) {
    if (!feat) return 0;
    let d = 0, n = 0;
    if (isF(feat.elbowL) && isF(feat.elbowR)) { d += Math.abs(feat.elbowL - feat.elbowR); n++; }
    if (isF(feat.kneeL) && isF(feat.kneeR)) { d += Math.abs(feat.kneeL - feat.kneeR); n++; }
    if (!n) return 80;
    return clamp(r0(100 - d / n * 2.2), 0, 100);
  }

  // ---------------- 限频语音 ----------------
  function VoiceGate(maxCues) {
    const cap = maxCues == null ? TH.maxCues : maxCues;
    const spoken = [];
    return {
      spoken,
      trySay(text, kind) {
        if (!text) return null;
        if (kind === "start" || kind === "stop") {
          if (spoken.some(x => x.text === text)) return null;
          spoken.push({ text, kind });
          return text;
        }
        const cues = spoken.filter(x => x.kind === "cue");
        if (cues.length >= cap) return null;
        if (cues.some(x => x.text === text)) return null;
        spoken.push({ text, kind: "cue" });
        return text;
      },
      cueCount() { return spoken.filter(x => x.kind === "cue").length; },
    };
  }

  // ---------------- 免手触状态机 ----------------
  function Session(exId, opts = {}) {
    const cfg = configOf(exId);
    const view = opts.view || (cfg && cfg.primaryView) || "side";
    const gate = VoiceGate(opts.maxCues);
    let phase = "wait";
    let hold0 = null, still0 = null, gone0 = null, lastT = 0;
    let base = null, lastFeat = null, lastSig = NaN, lastMoveT = 0;
    let reps = 0, dir = 0, ext = NaN, peakSpeed = 0, lastSpeed = 0, consecFault = 0;
    let stopAt = null, stopHint = false;
    const faultLog = [];
    const speakQ = [];
    let minStab = 100, minSym = 100, rom = 0, sigLo = Infinity, sigHi = -Infinity, lastGate = "";
    const say = (text, kind) => {
      const got = gate.trySay(text, kind);
      if (got) speakQ.push(got);
      return got;
    };
    function snapshot() {
      return {
        phase, view, exId, name: cfg && cfg.name, reps, stopAt, stopHint,
        stability: clamp(r0((minStab + (lastFeat ? stabilityOf(lastFeat, base) : minStab)) / 2), 0, 100),
        symmetry: minSym, rom: isF(rom) ? r1(rom) : 0,
        faults: faultLog.slice(), speak: speakQ.splice(0, speakQ.length),
        cueCount: gate.cueCount(), cfg, feat: lastFeat, hud: hudLines(cfg, lastFeat), gate: lastGate, posture: postureOf(cfg),
      };
    }
    function settle() {
      phase = "settle";
      return snapshot();
    }
    return {
      cfg, view,
      phase: () => phase,
      push(lm, t) {
        const now = isF(t) ? t : lastT + 1 / 30;
        const dt = Math.max(0.001, now - lastT); lastT = now;
        const feat = features(lm);
        lastFeat = feat;
        const present = inFrame(feat, cfg);
        lastGate = present ? "" : gateMsg(feat, cfg);
        if (phase === "settle") return snapshot();
        if (phase === "wait" || phase === "hold") {
          if (!present || !readyPose(cfg, feat, base)) {
            phase = "wait"; hold0 = null;
            return snapshot();
          }
          if (phase === "wait") { phase = "hold"; hold0 = now; base = Object.assign({}, feat); }
          if (now - hold0 >= TH.holdS) {
            phase = "capture"; lastMoveT = now; still0 = null; gone0 = null;
            say("开始", "start");
            lastSig = signalValue(feat, cfg);
            ext = lastSig;
          }
          return snapshot();
        }
        // capture
        if (!present) {
          if (gone0 == null) gone0 = now;
          if (now - gone0 >= TH.goneS && reps > 0) return settle();
          return snapshot();
        }
        gone0 = null;
        const sig = signalValue(feat, cfg);
        if (isF(sig)) {
          sigLo = Math.min(sigLo, sig); sigHi = Math.max(sigHi, sig);
          rom = sigHi - sigLo;
        }
        const speed = isF(sig) && isF(lastSig) ? Math.abs(sig - lastSig) / dt : 0;
        if (speed > 8) lastMoveT = now;
        const moved = speed > 6;
        if (!moved) { if (still0 == null) still0 = now; }
        else still0 = null;
        // 次数：信号越过行程中线
        if (isF(sig) && isF(sigLo) && isF(sigHi) && sigHi - sigLo > 10) {
          const midv = (sigLo + sigHi) / 2;
          const goingDown = cfg.downIsLow ? sig < midv : sig > midv;
          if (dir === 0) dir = goingDown ? 1 : -1;
          else if (goingDown && dir < 0) dir = 1;
          else if (!goingDown && dir > 0) {
            dir = -1; reps++;
            lastSpeed = speed;
            if (speed > peakSpeed) peakSpeed = speed;
            const drop = peakSpeed > 0 ? (peakSpeed - speed) / peakSpeed : 0;
            const hits = faultsOf(cfg, feat, view, base);
            hits.forEach(h => { faultLog.push(h); say(h.cue, "cue"); });
            minStab = Math.min(minStab, stabilityOf(feat, base));
            minSym = Math.min(minSym, symmetryOf(feat));
            if (hits.length) consecFault++; else consecFault = 0;
            if ((consecFault >= 2 || (drop >= TH.speedDrop && reps >= 3)) && !stopHint) {
              stopHint = true; stopAt = reps;
              say("核心开始代偿，这次做完就收", "stop");
            }
          }
        }
        lastSig = sig;
        if (reps > 0 && still0 != null && now - still0 >= TH.pauseS) return settle();
        return snapshot();
      },
      result() {
        const snap = snapshot();
        snap.ok = reps > 0;
        snap.hiddenRisk = !!(cfg && cfg.hiddenOnPrimary && view === cfg.primaryView);
        snap.primaryOk = faultLog.length === 0 && reps > 0;
        return snap;
      },
      forceSettle() { return settle(); },
    };
  }

  function relayOf(opts) {
    const cfg = opts && opts.cfg || configOf(opts && opts.exId);
    if (!cfg) return { need: false };
    const view = opts.view || cfg.primaryView;
    const feel = opts.feel || "";
    const result = opts.result || {};
    const primaryOk = result.primaryOk !== false && !(result.faults && result.faults.length);
    const feelBad = feel === "red" || feel === "yellow";
    const hidden = !!(opts.hiddenRisk || result.hiddenRisk || (cfg.hiddenOnPrimary && view === cfg.primaryView));
    const onPrimary = view === cfg.primaryView;
    if (onPrimary && ((primaryOk && feelBad) || hidden)) {
      const from = viewName(view), to = viewName(cfg.secondaryView);
      const okText = primaryOk ? `${from}动作轨迹正常，` : `${from}这一组还要复查，`;
      return {
        need: true,
        nextView: cfg.secondaryView,
        text: `${okText}下组请将手机移至${to}，重点排查${cfg.relayFocus}`,
        reason: feelBad ? "feel" : "hidden",
      };
    }
    return { need: false };
  }

  function compareSets(prev, curr) {
    if (!prev || !curr) return { ok: false, notes: ["还没有两组可以对比"] };
    const pct = (a, b) => {
      if (!isF(a) || !isF(b) || a === 0) return null;
      return r0((b - a) / Math.abs(a) * 100);
    };
    const stab = pct(prev.stability, curr.stability);
    const sym = pct(prev.symmetry, curr.symmetry);
    const rom = pct(prev.rom, curr.rom);
    const notes = [];
    if (stab != null) notes.push(stab >= 0 ? `肩部稳定度较上一组提升 ${stab}%` : `肩部稳定度较上一组下降 ${Math.abs(stab)}%`);
    if (sym != null) notes.push(sym >= 0 ? `对称性较上一组提升 ${sym}%` : `对称性较上一组下降 ${Math.abs(sym)}%`);
    if (rom != null) notes.push(rom >= 0 ? `行程较上一组增加 ${rom}%` : `行程较上一组减少 ${Math.abs(rom)}%`);
    return {
      ok: true, stabilityPct: stab, symmetryPct: sym, romPct: rom, notes,
      improved: (stab || 0) > 0 || (sym || 0) > 0,
    };
  }

  function cardSpec(pack) {
    const p = pack || {};
    const cfg = p.cfg || configOf(p.exId) || {};
    return {
      title: "动作体检卡",
      name: p.name || cfg.name || "",
      date: p.date || ymd(new Date()),
      primaryView: viewName(p.primaryView || cfg.primaryView),
      secondaryView: viewName(p.secondaryView || cfg.secondaryView),
      primaryNote: p.primaryNote || "",
      secondaryNote: p.secondaryNote || "",
      compare: p.compare || null,
      nextCue: p.nextCue || cfg.restCue || "",
      stopAt: p.stopAt || null,
      relay: p.relay || null,
    };
  }

  function emptyStore() { return { sets: [], last: null }; }
  function loadStore(athleteId) {
    try {
      const raw = typeof localStorage !== "undefined" ? localStorage.getItem(STORE_KEY + ":" + (athleteId || "anon")) : null;
      if (!raw) return emptyStore();
      const x = JSON.parse(raw);
      return { sets: Array.isArray(x.sets) ? x.sets.slice(-40) : [], last: x.last || null };
    } catch (e) { return emptyStore(); }
  }
  function saveStore(athleteId, store) {
    const clean = { sets: (store && store.sets || []).slice(-40), last: store && store.last || null };
    try { if (typeof localStorage !== "undefined") localStorage.setItem(STORE_KEY + ":" + (athleteId || "anon"), JSON.stringify(clean)); } catch (e) { /* 忽略 */ }
    return clean;
  }
  function rememberSet(athleteId, rec) {
    const st = loadStore(athleteId);
    const date = rec && /^\d{4}-\d{2}-\d{2}$/.test(rec.date || "") ? rec.date : ymd(new Date());
    const row = Object.assign({}, rec, { date });
    st.sets = st.sets.concat([row]).slice(-40);
    st.last = row;
    return saveStore(athleteId, st);
  }
  function setsOf(athleteId, exId, date) {
    const d = date || ymd(new Date());
    return loadStore(athleteId).sets.filter(x => x.exId === exId && x.date === d);
  }

  const API = {
    PATTERNS, OVERRIDES, TH, VIEW_NAME, STORE_KEY,
    configOf, coverage, liftIds, sportConfigs, patternIdOf, viewName,
    features, faultsOf, readyPose, inFrame, postureOf, gateMsg, hudLines, stabilityOf, symmetryOf,
    Session, VoiceGate, relayOf, compareSets, cardSpec,
    loadStore, saveStore, rememberSet, setsOf, emptyStore,
    ymd, parseYmd,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = API; else root.LIFT = API;
})(typeof self !== "undefined" ? self : this);
