// v3.8：饮食蛋白质与热量边界、体态热身上限与周期、实时回放全长与红标时间戳、动作库扩充
const F = require("../fitness.js");
const FOOD = require("../food.js");
const M = require("../method.js");
const MOVES = require("../moves.js");
const LIFT = require("../lift.js");
const R = require("../replay3d.js");
const C = require("../coach.js");
const fs = require("fs");

let fail = 0;
const check = (ok, msg) => { console.log((ok ? "✓ " : "✗ ") + msg); if (!ok) fail++; };
const today = C.parseYmd("2026-12-15");
const base = (x = {}) => F.sanitizeProfile(Object.assign({
  height_cm: 175, weight_kg: 75, age: 28, sex: "男", goal: "hypertrophy",
  layoff: "none", days: 4, injuries: [], equipment: F.EQUIP_KEYS.slice(),
  planStart: "2026-12-01", calorieMode: "fireAim",
}, x));

console.log("饮食：蛋白质、公式微调、碳循环周均、掉秤过快");
{
  const p = base();
  const D = F.dietPlan(p, F.weekPlan(p, today), today);
  check(D.proteinG === 180 && D.proteinG !== 343, `2400 kcal 基线蛋白质 ${D.proteinG} g，不是 343 g`);
  check(D.days.every(d => d.protein === D.proteinG), "碳循环每天蛋白质锁定为同一克数");
  check(D.days.every(d => d.protein >= 140 && d.protein <= 200), `每日蛋白质落在 140–200 g：${D.days.map(d => d.protein).join(",")}`);
  const high = D.days.find(d => d.carb === "high") || D.days[0];
  const meal = FOOD.planDayMeals(high, {});
  check(meal.planned.p >= 140 && meal.planned.p <= 220 && Math.round(meal.planned.p) !== 343, `配餐蛋白质 ${meal.planned.p} g，不是 343 g`);
  check(Math.abs(D.weekAvg - D.target) <= 20, `碳循环周均 ${D.weekAvg} 接近目标 ${D.target}`);

  const d3 = F.dietPlan(base({ days: 3 }), F.weekPlan(base({ days: 3 }), today), today);
  check(Math.abs(d3.weekAvg - d3.target) <= 20, `3 天课表周均 ${d3.weekAvg} 接近目标 ${d3.target}（不再是 2335）`);

  const f0 = F.dietPlan(base({ calorieMode: "formula" }), F.weekPlan(base({ calorieMode: "formula" }), today), today);
  const f1 = F.dietPlan(base({ calorieMode: "formula", calorieAdjust: 100 }), F.weekPlan(base({ calorieMode: "formula" }), today), today);
  check(f1.target === f0.target + 100, `公式模式 +100 kcal 后目标 ${f1.target}，不是 ${f0.target + 200}`);

  const heavy = F.dietPlan(base({ calorieMode: "formula", goal: "fatloss", weight_kg: 156, height_cm: 180 }), null, today);
  check(heavy.proteinG !== 343 && heavy.proteinG <= 220, `大体重复核蛋白质 ${heavy.proteinG} g，不再显示 343 g`);
  check(heavy.days.every(d => d.protein !== 343), "配餐目标日蛋白质也不是 343 g");

  const rapid = M.weeklyAdjust({ sex: "男", goal: "fatloss", observeDays: 14, stall: false, ratePct: -1.15 });
  check(rapid.deltaKcal === 150 && /150/.test(rapid.text) && /1%/.test(rapid.text), `掉秤过快警告：${rapid.text}`);
  const st = FOOD.emptyStore();
  for (let i = 0; i < 14; i++) {
    const d = C.parseYmd("2026-10-01"); d.setDate(d.getDate() + i);
    st.weights[C.ymd(d)] = i < 7 ? 70 : 69.2;
  }
  const cal = FOOD.calibrate(st, "fatloss", "2026-10-14", { sex: "男" });
  check(cal.deltaKcal === 150 && /150/.test(cal.text), `晨重校准恢复 +150 kcal：${cal.text}`);
}

console.log("\n体态：热身上限与 6 周周期");
{
  const p = base({
    pains: ["shoulder"],
    posture: { labels: { roundedShoulder: "notable", apt: "mild", forwardHead: "mild" }, views: {}, metrics: {}, manual: {} },
  });
  const W = F.weekPlan(p, today);
  const trains = W.days.filter(d => !d.rest);
  check(trains.every(d => (d.warm || []).length <= 3), `每次训练热身不超过 3 个动作：${trains.map(d => d.warm.length).join(",")}`);
  check(trains.every(d => (d.warmMin || 6) <= 8), "热身时长约 5–8 分钟");
  const upper = trains.find(d => /上肢|胸|肩|推/.test(d.parts));
  const lower = trains.find(d => /下肢|腿/.test(d.parts));
  check(upper && upper.warm.some(x => /呼吸|贴合|面拉|胸椎/.test(x)), `上肢日热身对准肩胸：${upper && upper.warm.join("；")}`);
  check(lower && lower.warm.some(x => /骨盆|髋|踝|臀桥/.test(x)), `下肢日热身对准髋踝：${lower && lower.warm.join("；")}`);
  check(W.postureCycle && W.postureCycle.weeks === 6, "生成 6 周体态周期");
  check(W.postureCycle.thisWeekFocus.length >= 1 && W.postureCycle.thisWeekFocus.length <= 2, `本周重点 ${W.postureCycle.thisWeekFocus.join("；")}`);
  check(W.postureCycle.session && W.postureCycle.session.minutes >= 10 && W.postureCycle.session.minutes <= 12, "另有 10–12 分钟体态专项");
  check(/第 1–2 周|第 3–4 周|第 5–6 周/.test(W.postureCycle.phaseWeeks), `当前阶段 ${W.postureCycle.phaseWeeks}`);
}

console.log("\n实时回放：全长保留与红标时间戳");
{
  const buf = LIFT.makeClipBuf(240);
  for (let i = 0; i <= 42 * 12; i++) LIFT.pushAdaptiveClip(buf, { t: i / 12, i }, 1 / 12);
  check(buf.frames.length <= 240, `42 秒自适应稀释后帧数 ${buf.frames.length}`);
  check(buf.frames[0].t <= 0.1, `保留开头 t=${buf.frames[0].t}`);
  check(buf.frames[buf.frames.length - 1].t >= 41.5, `保留结尾 t=${buf.frames[buf.frames.length - 1].t}`);
  check(buf.frames[buf.frames.length - 1].t - buf.frames[0].t >= 41, "整组 42 秒从第 1 次到最后一次都在");

  const pose = [];
  const times = [];
  for (let i = 0; i < 120; i++) {
    const t = i / 12;
    times.push(t);
    const lm = LIFT.lateralPose({ raise: 0.4, shrug: t >= 7.6 && t <= 8.6 ? 18 : 0 });
    pose.push(lm);
  }
  const diagnosis = {
    name: "哑铃侧平举", pattern: "vpush",
    markers: [{ i: 96, t: 8.0, why: "耸肩", red: true }],
  };
  const pack = LIFT.liveReplayPack(pose, pose.map(() => null), diagnosis, { times, srcFps: 12, fps: 12, cap: 240, W: 360, H: 640 });
  const reds = (pack.timeline.events || []).filter(e => e.red && /耸肩/.test(e.why || ""));
  check(reds.length >= 1, `耸肩红标 ${reds.length} 个`);
  reds.forEach(e => {
    const t = pack.times[e.frame];
    check(t >= 7.2 && t <= 9.2, `耸肩红标落在真实时刻 ${t && t.toFixed(2)} s，而不是后半段干净帧`);
  });
  const late = (pack.timeline.events || []).filter(e => e.red && /耸肩/.test(e.why || "") && pack.times[e.frame] > 20);
  check(!late.length, "后半段干净次数不再被摊上耸肩红标");

  const pose1 = pose[96];
  const ann = R.faultAnnotations(pose1, [{ why: "耸肩" }], { scale: 1 });
  check(ann.items.length === 1 && ann.items[0].label === "耸肩借力" && /沉肩/.test(ann.banner), `原视频标注：${ann.items[0] && ann.items[0].label} / ${ann.banner}`);
  const ops = [];
  const ctx = {
    canvas: { width: 360, height: 640 },
    save() {}, restore() {}, beginPath() {}, arc() { ops.push("arc"); }, stroke() {}, fill() {},
    moveTo() {}, lineTo() {}, closePath() {}, fillRect() {},
    fillText(t) { ops.push(String(t)); },
    measureText(t) { return { width: String(t).length * 12 }; },
  };
  R.drawVideoFaults(ctx, pose1, [{ why: "耸肩" }, { why: "右膝内扣" }], { scale: 1 });
  check(ops.includes("arc") && ops.some(x => /耸肩借力/.test(x)), "原视频画布画出红圈和中文标注");
}

console.log("\n动作库扩充与搜索");
{
  const cat = MOVES.catalog();
  check(cat.length >= 110, `动作库 ${cat.length} 个（要求 110+）`);
  check(MOVES.search("杠铃上斜卧推").some(m => m.name === "杠铃上斜卧推" || m.id === "inclineBench"), "搜索到杠铃上斜卧推");
  check(MOVES.search("龙门架绳索Y举").some(m => m.id === "cableYRaise" && m.name === "龙门架绳索Y举"), "搜索到龙门架绳索Y举");
  check(!!MOVES.byId("cableYRaise") && !!MOVES.byId("inclineBench"), "两个点名动作都在库里");
  const app = fs.readFileSync(__dirname + "/../app.js", "utf8");
  const html = fs.readFileSync(__dirname + "/../index.html", "utf8");
  check(/原视频标错/.test(html) && /3D 多视角/.test(html) && /同屏对照/.test(html), "回放模式改为原视频标错优先");
  check(!/\.replay-modes \{ display: none; \}/.test(html) && /#liveReplayModes \{ display: flex; \}/.test(html), "桌面仍显示回放模式按钮，实时回放可切到 3D");
  check(/MediaRecorder/.test(app) && /pushAdaptiveClip/.test(app), "实时捕捉会录像，并用自适应稀释保留整组");
  check(/fitPostureCycle/.test(app), "课表和体态页展示周期安排");
}

console.log(fail ? `\n${fail} 项失败 ✗` : "\n全部通过 ✓");
process.exit(fail ? 1 : 0);
