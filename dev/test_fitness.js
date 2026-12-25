// 健身增肌闭环：停训降载、器械过滤、伤病替换、体态几何、纠正映射、碳循环、无效输入
globalThis.self = globalThis;
const C = require("../coach.js"); globalThis.COACH = C;
const F = require("../fitness.js");
let fail = 0;
const check = (ok, msg) => { console.log((ok ? "✓ " : "✗ ") + msg); if (!ok) fail++; };
const today = C.parseYmd("2026-10-01");

const base = (x = {}) => F.sanitizeProfile(Object.assign({
  height_cm: 175, weight_kg: 75, age: 28, sex: "男", goal: "hypertrophy",
  layoff: "none", days: 4, injuries: [], equipment: F.EQUIP_KEYS.slice(),
  planStart: "2026-10-01",
}, x));

function blankLm() {
  return Array.from({ length: 33 }, () => [0, 0, 0]);
}
function put(lm, i, x, y, v = 0.95) { lm[i] = [x, y, v]; }
function frontLm(opt = {}) {
  const lm = blankLm();
  const sh = opt.sh || 0, pv = opt.pv || 0, valg = opt.valg || 0;
  put(lm, 11, 120, 80 + sh); put(lm, 12, 220, 80 - sh);
  put(lm, 23, 140, 200 + pv); put(lm, 24, 200, 200 - pv);
  put(lm, 25, 145 + valg, 280); put(lm, 26, 195 - valg, 280);
  put(lm, 27, 148, 360); put(lm, 28, 192, 360);
  put(lm, 0, 170, 40); put(lm, 7, 150, 50); put(lm, 8, 190, 50);
  return lm;
}
function sideLm(opt = {}) {
  const lm = blankLm();
  const fwd = opt.fwd || 0, round = opt.round || 0, hyper = !!opt.hyper;
  put(lm, 0, 210 + fwd, 48);
  put(lm, 8, 200 + fwd, 58); put(lm, 7, 188 + fwd, 58);
  put(lm, 12, 190, 110); put(lm, 11, 186, 112);
  put(lm, 24, 190 - round, 210); put(lm, 23, 186 - round, 212);
  put(lm, 26, hyper ? 184 : 190, 300); put(lm, 25, hyper ? 182 : 188, 302);
  put(lm, 28, 192, 380); put(lm, 27, 188, 382);
  return lm;
}

console.log("停训适应");
{
  const p = base({ layoff: "6+", planStart: "2026-10-01" });
  const A = F.adaptOf(p, today);
  check(A.active && A.weeks === 4 && A.rir[0] === 3 && A.rir[1] === 4 && A.setFactor === 0.6, `停训半年：恢复期 ${A.weeks} 周，RIR ${A.rir.join("–")}，组数系数 ${A.setFactor}`);
  const W = F.weekPlan(p, today);
  const squat = W.days.flatMap(d => d.main).find(m => /深蹲|腿举|高脚杯/.test(m.name));
  const p2 = base({ layoff: "none", planStart: "2026-10-01" });
  const W2 = F.weekPlan(p2, today);
  const squat2 = W2.days.flatMap(d => d.main).find(m => /深蹲|腿举|高脚杯/.test(m.name));
  check(squat && squat2 && squat.sets < squat2.sets, `停训半年主项组数 ${squat && squat.sets} < 持续训练 ${squat2 && squat2.sets}`);
  check(W.adapt.rir[0] === 3, "课表使用恢复期 RIR 3–4");
  const later = F.adaptOf(p, C.parseYmd("2026-11-05"));
  check(!later.active, "恢复期结束后不再降载");
  const mid = F.adaptOf(base({ layoff: "3-6", planStart: "2026-10-01" }), today);
  check(mid.active && mid.weeks === 3, "停训 3–6 个月开启 3 周恢复期");
  const short = F.adaptOf(base({ layoff: "1-3", planStart: "2026-10-01" }), today);
  check(!short.active, "停训 1–3 个月不自动进入 2–4 周恢复期");
}

console.log("\n器械过滤");
{
  const p = base({ equipment: ["band"] });
  const W = F.weekPlan(p, today);
  const names = W.days.flatMap(d => d.main.map(m => m.name));
  const bad = W.days.flatMap(d => d.main).filter(m => {
    const ex = F.byEx(m.id); return !ex || !F.hasEquip(ex.equip, ["band"]);
  });
  check(names.length > 0 && !bad.length, `只勾选弹力带/徒手时，课表动作都能做（${names.slice(0, 4).join("、")}）`);
  check(!names.some(n => /杠铃|史密斯|高位下拉|腿举/.test(n)), "未勾选的杠铃、器械动作不会出现");
  const pick = F.pickExercise("squat", p);
  check(pick && pick.ex.id === "bwSquat", `没有深蹲架时深蹲换成 ${pick && pick.ex.name}`);
}

console.log("\n伤病禁忌替换");
{
  const lum = base({ injuries: ["lumbar"] });
  const W = F.weekPlan(lum, today);
  const ids = W.days.flatMap(d => d.main.map(m => m.id));
  check(!ids.includes("deadlift") && !ids.includes("row"), "腰椎不适：课表不含传统硬拉和杠铃划船");
  check(W.notes.some(n => /腰椎/.test(n)), "腰椎不适有安全边界提示");
  const sh = base({ injuries: ["shoulder"] });
  const ids2 = F.weekPlan(sh, today).days.flatMap(d => d.main.map(m => m.id));
  check(!ids2.includes("ohp") && !ids2.includes("bench"), "肩痛：课表不含杠铃推举和杠铃卧推");
  const pick = F.pickExercise("ohp", sh);
  check(pick && pick.ex.id !== "ohp" && pick.swapped, `肩痛推举换成 ${pick && pick.ex.name}`);
  const kn = F.pickExercise("lunge", base({ injuries: ["knee"] }));
  check(kn && kn.ex.id !== "lunge", `膝前痛弓步换成 ${kn && kn.ex.name}`);
}

console.log("\n四面体态几何");
{
  const flat = F.analyzeView("front", frontLm());
  check(flat.ok && Math.abs(flat.metrics.shoulderTilt) < 1 && flat.metrics.shoulderGrade === "ok", `正面水平肩倾角 ${flat.metrics.shoulderTilt}°`);
  const tilt = F.analyzeView("front", frontLm({ sh: 12 }));
  check(tilt.ok && Math.abs(tilt.metrics.shoulderTilt) >= 2.5 && tilt.metrics.shoulderGrade === "notable", `正面高低肩 ${tilt.metrics.shoulderTilt}° 判为明显`);
  const pel = F.analyzeView("front", frontLm({ pv: 12 }));
  check(pel.metrics.pelvisGrade === "notable", `正面骨盆侧倾 ${pel.metrics.pelvisTilt}°`);
  const valg = F.analyzeView("front", frontLm({ valg: 18 }));
  check(valg.metrics.kneeTrend === "valgus", `正面膝内扣趋势 ${valg.metrics.valgusL}/${valg.metrics.valgusR}`);
  const back = F.analyzeView("back", frontLm({ sh: 10 }));
  check(back.ok && back.metrics.shoulderGrade !== "ok", "背面也能算出双肩高低差");
  const side = F.analyzeView("left", sideLm({ fwd: 28 }));
  check(side.ok && side.metrics.forwardHeadGrade !== "ok", `左侧面头前引 ${side.metrics.forwardHeadDeg}°`);
  const sideOk = F.analyzeView("right", sideLm({ fwd: 0 }));
  check(sideOk.ok && sideOk.metrics.forwardHeadDeg < 12, `右侧面中立头位 ${sideOk.metrics.forwardHeadDeg}°`);
  const hyper = F.analyzeView("left", sideLm({ hyper: true }));
  check(hyper.ok && (hyper.metrics.kneeHyper === "mild" || hyper.metrics.kneeHyper === "notable"), `膝超伸判定 ${hyper.metrics.kneeHyper}，膝角 ${hyper.metrics.kneeAngle}°`);
  const bad = F.analyzeView("front", []);
  check(!bad.ok, "没有关键点时筛查失败，不编造角度");
  const part = F.mergePosture({ front: tilt });
  check(part.labels.unevenShoulder, "只传正面也能给出高低肩标签");
}

console.log("\n体态 → 纠正练习");
{
  const C1 = F.correctionsOf({ forwardHead: "notable", roundedShoulder: "mild" });
  check(C1.drills.some(d => /YTWL|面拉|胸/.test(d)), "头前引/圆肩映射到胸肌放松和 YTWL/面拉");
  const C2 = F.correctionsOf({ apt: "mild" });
  check(C2.drills.some(d => /死虫|臀桥|髋屈/.test(d)), "骨盆前倾映射到髂腰肌放松、死虫、臀桥");
  const C3 = F.correctionsOf({ unevenShoulder: "notable", pelvicLateral: "mild" });
  check(C3.drills.some(d => /侧桥|臀中|蚌式|侧卧/.test(d)), "高低肩/骨盆侧倾映射到单侧核心与臀中肌");
  const man = F.applyManualLabels({ unevenShoulder: "notable" }, { unevenShoulder: "ok", apt: true });
  check(!man.unevenShoulder && man.apt, "手动取消高低肩并勾选骨盆前倾");
  const p = base({ posture: { labels: { roundedShoulder: "notable" }, views: {}, metrics: {}, manual: {} } });
  const W = F.weekPlan(p, today);
  check(W.days.find(d => !d.rest).warm.some(x => /YTWL|面拉|胸/.test(x)), "纠正练习写入训练日热身激活块");
}

console.log("\n碳循环");
{
  const p = base({ days: 5, goal: "hypertrophy" });
  const W = F.weekPlan(p, today);
  const D = F.dietPlan(p, W, today);
  check(D.ok && D.bmr > 1400 && D.tdee > D.bmr, `BMR ${D.bmr}，TDEE ${D.tdee}`);
  check(D.proteinPerKg >= 1.6 && D.proteinPerKg <= 2.2, `蛋白质 ${D.proteinPerKg} g/kg`);
  const high = D.days.filter(d => d.carb === "high"), mid = D.days.filter(d => d.carb === "mid"), low = D.days.filter(d => d.carb === "low");
  const mean = a => a.reduce((s, d) => s + d.carbG, 0) / a.length;
  check(high.length && mid.length && low.length, `5 天课表含高/中/低碳日 ${high.length}/${mid.length}/${low.length}`);
  check(mean(high) > mean(mid) && mean(mid) > mean(low), `碳水克数 高 ${mean(high).toFixed(0)} > 中 ${mean(mid).toFixed(0)} > 低 ${mean(low).toFixed(0)}`);
  check(Math.abs(D.weekAvg - D.target) <= 25, `周均热量 ${D.weekAvg} 接近目标 ${D.target}`);
  check(D.target >= D.tdee + 150 && D.target <= D.tdee + 450, `增肌目标热量相对 TDEE 为 ${D.target - D.tdee}`);
  const fat = F.dietPlan(base({ goal: "fatloss" }), F.weekPlan(base({ goal: "fatloss" }), today), today);
  check(fat.target <= fat.tdee - 200 && fat.target >= fat.tdee - 600, `减脂缺口 ${fat.tdee - fat.target} kcal`);
  const adjP = base({ days: 5, goal: "hypertrophy", calorieAdjust: 50 });
  const adj = F.dietPlan(adjP, F.weekPlan(adjP, today), today);
  check(adj.target === D.target + 50, `手动微调 +50 后目标 ${adj.target}`);
  const legs = W.days.find(d => d.parts === "腿"), arms = W.days.find(d => d.parts === "手臂"), rest = W.days.find(d => d.rest);
  check(legs.carb === "high" && arms.carb === "low" && rest.carb === "low", "腿日高碳、手臂日和休息日低碳");
}

console.log("\n边界与无效输入");
{
  const empty = F.sanitizeProfile({});
  check(F.profileErrors(empty).length >= 3, "空建档给出身高体重年龄错误");
  const junk = F.sanitizeProfile({ height_cm: 12, weight_kg: -3, age: 200, days: 9, goal: "xx", equipment: ["nope"], injuries: ["nope"] });
  check(!junk.height_cm && !junk.weight_kg && !junk.age && junk.days === 4 && junk.goal === "hypertrophy", "越界数字被丢弃，天数和目标回到默认");
  check(junk.equipment.includes("band") && !junk.injuries.length, "无效器械被忽略，至少保留徒手");
  const no = F.dietPlan({ height_cm: 175 }, null, today);
  check(!no.ok, "缺体重年龄时饮食计算失败");
  const d = F.bmrOf({ weight_kg: 75, height_cm: 175, age: 28, sex: "男" });
  check(Math.abs(d - (10 * 75 + 6.25 * 175 - 5 * 28 + 5)) < 0.01, `Mifflin-St Jeor 男 ${d}`);
  const dw = F.bmrOf({ weight_kg: 60, height_cm: 165, age: 30, sex: "女" });
  check(Math.abs(dw - (10 * 60 + 6.25 * 165 - 5 * 30 - 161)) < 0.01, `Mifflin-St Jeor 女 ${dw}`);
  check(C.ymd(C.parseYmd("2026-10-01")) === "2026-10-01", "日期走本地 ymd/parseYmd");
  const sw = F.weekPlan(base({ days: 4 }), today);
  const day = sw.days.find(x => !x.rest && x.main[0] && x.main[0].alts.length);
  if (day) {
    const next = F.swapMove(sw, day.date, day.main[0].from, day.main[0].alts[0].id);
    const now = next.days.find(x => x.date === day.date).main.find(m => m.from === day.main[0].from);
    check(now && now.id === day.main[0].alts[0].id, `一键替换为 ${now && now.name}`);
  } else check(false, "课表应提供可替换动作");
}

console.log(fail ? `\n${fail} 项失败 ✗` : "\n全部通过 ✓");
process.exit(fail ? 1 : 0);
