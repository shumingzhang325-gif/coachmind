// 健身增肌闭环：停训降载、器械过滤、伤病替换、体态几何、纠正映射、碳循环、无效输入
globalThis.self = globalThis;
const C = require("../coach.js"); globalThis.COACH = C;
const F = require("../fitness.js");
globalThis.FITNESS = F;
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
  check(D.calorieMode === "fireAim" && D.target === 2400, `先开枪基线男 ${D.target} kcal`);
  check(D.proteinG === 180 && D.days[0].fat >= 40, `5:3:2 蛋白 ${D.proteinG} g，脂肪 ${D.days[0].fat} g`);
  const high = D.days.filter(d => d.carb === "high"), mid = D.days.filter(d => d.carb === "mid"), low = D.days.filter(d => d.carb === "low");
  const mean = a => a.reduce((s, d) => s + d.carbG, 0) / a.length;
  check(high.length && mid.length && low.length, `5 天课表含高/中/低碳日 ${high.length}/${mid.length}/${low.length}`);
  check(mean(high) > mean(mid) && mean(mid) > mean(low), `碳水克数 高 ${mean(high).toFixed(0)} > 中 ${mean(mid).toFixed(0)} > 低 ${mean(low).toFixed(0)}`);
  check(Math.abs(D.weekAvg - D.target) <= 80, `周均热量 ${D.weekAvg} 接近目标 ${D.target}`);
  const fat = F.dietPlan(base({ goal: "fatloss" }), F.weekPlan(base({ goal: "fatloss" }), today), today);
  check(fat.target === 2400 && fat.calorieMode === "fireAim", `减脂也先用初始计划 ${fat.target} kcal，两周后再瞄准`);
  const woman = F.dietPlan(base({ sex: "女", weight_kg: 60, height_cm: 165 }), F.weekPlan(base({ sex: "女", weight_kg: 60, height_cm: 165 }), today), today);
  check(woman.target === 1900, `女初始计划 ${woman.target} kcal`);
  const formula = F.dietPlan(base({ calorieMode: "formula", days: 5 }), F.weekPlan(base({ calorieMode: "formula", days: 5 }), today), today);
  check(formula.calorieMode === "formula" && formula.target >= formula.tdee + 150 && formula.target <= formula.tdee + 450, `公式模式增肌盈余 ${formula.target - formula.tdee}`);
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

function standLm(opt = {}) {
  const lm = blankLm();
  const femur = opt.femur || 100, torso = opt.torso || 110, tibia = opt.tibia || 100, arm = opt.arm || 140;
  put(lm, 11, 120, 80); put(lm, 12, 220, 80);
  put(lm, 13, 110, 80 + arm * 0.5); put(lm, 14, 230, 80 + arm * 0.5);
  put(lm, 15, 108, 80 + arm); put(lm, 16, 232, 80 + arm);
  put(lm, 23, 140, 80 + torso); put(lm, 24, 200, 80 + torso);
  put(lm, 25, 145, 80 + torso + femur); put(lm, 26, 195, 80 + torso + femur);
  put(lm, 27, 148, 80 + torso + femur + tibia); put(lm, 28, 192, 80 + torso + femur + tibia);
  put(lm, 0, 170, 40);
  return lm;
}
function squatSeq(nReps, fps, opt = {}) {
  const pose = [];
  const period = Math.round(fps * 2.4);
  const pad = () => {
    const lm = blankLm();
    put(lm, 11, 150, 88); put(lm, 12, 190, 88);
    put(lm, 23, 155, 200); put(lm, 24, 185, 200);
    put(lm, 25, 162, 280); put(lm, 26, 178, 280);
    put(lm, 27, 160, 370); put(lm, 28, 180, 370);
    pose.push(lm);
  };
  for (let i = 0; i < 8; i++) pad();
  for (let r = 0; r < nReps; r++) {
    const slow = opt.slowLast && r >= nReps - 2 ? 1.5 : 1;
    const P = Math.round(period * slow);
    for (let i = 0; i < P; i++) {
      const t = i / P;
      const phase = t < 0.45 ? t / 0.45 : t < 0.55 ? 1 : 1 - (t - 0.55) / 0.45;
      const hipY = 200 + 70 * phase;
      const trunk = 8 + (opt.trunkLast && r === nReps - 1 ? 28 : 16) * phase;
      const sway = (opt.swayLast && r === nReps - 1 ? 20 : 5) * Math.sin(t * Math.PI);
      const lm = blankLm();
      put(lm, 11, 150, 80 + trunk); put(lm, 12, 190, 80 + trunk);
      put(lm, 23, 155 + sway, hipY); put(lm, 24, 185 + sway, hipY);
      put(lm, 25, 162 + sway, hipY + 80); put(lm, 26, 178 + sway, hipY + 80);
      put(lm, 27, 160 + sway, hipY + 170); put(lm, 28, 180 + sway, hipY + 170);
      pose.push(lm);
    }
  }
  for (let i = 0; i < 8; i++) pad();
  if (opt.noise) pose.forEach((lm, i) => { lm[23][1] += ((i % 3) - 1) * opt.noise; });
  return pose;
}

console.log("\n骨节比例与动态动作建议");
{
  const long = F.anthroFromLm(standLm({ femur: 120, torso: 100, tibia: 100, arm: 100 }), "left");
  check(long.ok && long.ratios.femurTorso > 1.1 && long.ratios.armTorso < 1.1, `长股骨短臂比例 ${long.ratios.femurTorso}/${long.ratios.armTorso}`);
  const mech = F.mechProfile(long.ratios);
  check(mech.longFemur && mech.shortArms && mech.longLegs, `画像 ${mech.summary}`);
  const sq = F.variantAdvice(mech, "squat");
  check(sq && sq.prefer === "frontSquat" && /脚跟|宽站|前蹲/.test(sq.reason + sq.cue), "长股骨深蹲建议前蹲或垫脚跟");
  const dl = F.variantAdvice(mech, "deadlift");
  check(dl && dl.prefer === "sumo" && /相扑|六角|架上/.test(dl.reason), "长腿短臂硬拉建议相扑/六角杠/架上拉");
  const arms = F.mechProfile({ femurTorso: 0.9, femurTibia: 1.0, armTorso: 1.4 });
  const bp = F.variantAdvice(arms, "bench");
  check(arms.longArms && bp && bp.prefer === "dbBench" && /肩前|握距|哑铃/.test(bp.reason + bp.cue), "长臂卧推建议哑铃或收握距");
  const ang = F.dynamicAngles({ profile: mech }, "squat");
  check(ang.trunkLeanMax === F.TH.squatLeanLongFemur && ang.trunkLeanMax > F.TH.squatLeanDefault, `长股骨躯干前倾上限放宽到 ${ang.trunkLeanMax}°`);
  const fb = F.videoFeedback("squat", { trunk_lean_max_deg: 50, knee_min_deg: 90 }, { profile: mech, ratios: long.ratios });
  check(fb.some(n => /放宽|容忍/.test(n)) && !fb.some(n => /超过当前个体化上限/.test(n)), "长股骨 50° 前倾不误报躯干太前倾");
  const fb2 = F.videoFeedback("squat", { trunk_lean_max_deg: 50, knee_min_deg: 90 }, null);
  check(fb2.some(n => /超过当前个体化上限|躯干前倾/.test(n)), "普通比例 50° 前倾仍提示");
  const merged = F.mergeAnthro({ left: { ok: true, metrics: long.ratios, anthro: long } });
  check(merged && merged.profile && merged.notes.some(n => /2D/.test(n)), "合并比例带 2D 误差说明");
  const bad = F.anthroFromLm([], "front");
  check(!bad.ok, "没有关键点时不编造骨节比例");
  const p = base({ anthro: { ratios: long.ratios, profile: mech } });
  const W = F.weekPlan(p, today);
  const squat = W.days.flatMap(d => d.main).find(m => m.from === "squat");
  check(squat && (squat.id === "frontSquat" || /前倾|脚跟|前蹲/.test(squat.cue + (squat.reason || ""))), `课表深蹲个体化：${squat && squat.name}`);
  check(W.notes.some(n => /身材力学画像/.test(n)), "课表写出身材力学画像");
}

console.log("\n镜头抓组：计数 / Tempo / RIR / 疲劳");
{
  const pose = squatSeq(5, 30, { slowLast: true, trunkLast: true, swayLast: true, noise: 0.6 });
  const S = F.analyzeSet(pose, 30, { techId: "squat" });
  check(S.ok && S.reps === 5, `合成深蹲数出 ${S.reps} 次`);
  check(S.tempoMean && S.tempoMean.ecc_s > 0.3 && S.tempoMean.con_s > 0.3, `平均节奏 ${S.tempoMean && S.tempoMean.ecc_s}/${S.tempoMean.pause_s}/${S.tempoMean.con_s}`);
  check(S.items[0].romRel === 1 && S.items.every(x => x.romRel > 0.7), "相对行程以第 1 次为基准");
  check(S.lossPct >= 25 && /1–2|0–1/.test(S.rir.rir), `后程减速 ${S.lossPct}% → RIR ${S.rir.rir}`);
  check(S.vbtNote.includes("机位固定"), "RIR 注明 2D 相对速度、机位固定更准");
  check(S.fatigue && S.fatigue.flagged, `首尾疲劳代偿：${S.fatigue && S.fatigue.text}`);
  const jitter = [];
  for (let i = 0; i < 90; i++) {
    const lm = blankLm();
    put(lm, 11, 150, 90); put(lm, 12, 190, 90);
    put(lm, 23, 155 + (i % 3) - 1, 200); put(lm, 24, 185, 200);
    put(lm, 25, 162, 280); put(lm, 26, 178, 280);
    put(lm, 27, 160, 370); put(lm, 28, 180, 370);
    jitter.push(lm);
  }
  check(F.analyzeSet(jitter, 30, { techId: "squat" }).reps === 0, "站立抖动不误计次数");
  check(!F.analyzeSet([], 30).ok && !F.analyzeSet(null, 0).ok, "空视频与无效帧率不崩溃");
  const few = F.analyzeSet(squatSeq(2, 30), 30, { techId: "squat" });
  check(few.reps === 2 && few.notes.some(n => /不足 4 次/.test(n)), "不足 4 次仍计数并提示 RIR 仅供参考");
  const unk = F.analyzeSet(squatSeq(4, 30), 0, { techId: "squat" });
  check(unk.fps === 30 && unk.reps === 4, "帧率缺失时按 30 fps 保守计算");
  check(F.restSeconds(F.byEx("squat")) === 150 && F.restSeconds(F.byEx("curl")) === 75, "复合动作休息 150 秒，小肌群 75 秒");
}

console.log("\n语音解析、打卡与进步");
{
  const v = F.parseVoice("深蹲八十公斤 8次 下背疼");
  check(v.kg === 80 && v.reps === 8 && v.parts.includes("下背") && v.feel === "red", `语音解析 ${JSON.stringify(v)}`);
  const v2 = F.parseVoice("60kg 10次 感觉很准");
  check(v2.kg === 60 && v2.reps === 10 && v2.feel === "green", "阿拉伯数字与积极体感");
  const empty = F.parseVoice("");
  check(empty.kg == null && empty.reps == null && !empty.parts.length, "空语音不编造重量次数");
  const junk = F.parseVoice("今天天气不错");
  check(junk.kg == null && !junk.discomfort, "无关句子不误判不适");
  let p = base();
  let R = F.applyCheckin(p, { date: "2026-10-01", exId: "squat", name: "杠铃深蹲", kg: 60, reps: 8, feel: "green" }, today);
  check(R.ok && R.profile.lastLoads.squat.kg === 60, "一键打卡写入上次重量");
  R = F.applyCheckin(R.profile, { date: "2026-10-03", exId: "squat", name: "杠铃深蹲", kg: 60, reps: 10, feel: "green" }, today);
  check(R.progress.notes.some(n => /次数|容量|新高/.test(n)), `进步反馈：${R.progress.notes.join("；")}`);
  const last = F.lastLoadOf(R.profile, "squat");
  check(last.kg === 60 && last.reps === 10, "默认预填上次重量与次数");
  const bad = F.applyCheckin(p, { date: "2026-10-01" }, today);
  check(!bad.ok, "缺少动作时打卡失败");
}

console.log("\n异常触发器与证据包");
{
  let p = base({
    posture: { labels: { roundedShoulder: "notable" }, views: {}, metrics: {}, manual: {} },
    anthro: { ratios: { femurTorso: 1.12, femurTibia: 1.16, armTorso: 1.02 }, profile: F.mechProfile({ femurTorso: 1.12, femurTibia: 1.16, armTorso: 1.02 }) },
  });
  ["2026-10-01", "2026-10-03", "2026-10-05"].forEach(date => {
    p = F.applyCheckin(p, { date, exId: "squat", name: "杠铃深蹲", kg: 80, reps: 8, feel: "yellow" }, today).profile;
  });
  let T = F.scanTriggers(p);
  check(T.triggered && T.hits.some(h => h.type === "plateau"), "连续 3 次同重量同次数触发停滞");
  p = F.applyCheckin(p, { date: "2026-10-06", exId: "bench", name: "杠铃卧推", kg: 50, reps: 8, feel: "red", parts: ["肩前"] }, today).profile;
  p = F.applyCheckin(p, { date: "2026-10-08", exId: "bench", name: "杠铃卧推", kg: 50, reps: 8, feel: "red", parts: ["肩前"] }, today).profile;
  T = F.scanTriggers(p);
  check(T.hits.some(h => h.type === "red") && T.hits.some(h => h.type === "joint"), "连续标红与同一关节反复不适都能触发");
  const athlete = { wellness: [{ date: "2026-10-08", hr: { trimp: 42, hrAvg: 128 } }] };
  const pack = F.evidencePack(p, athlete, today);
  check(/会诊证据包/.test(pack.text) && /骨节比例/.test(pack.text) && /肩前/.test(pack.text) && /TRIMP 42/.test(pack.text), "证据包汇总姿态、比例、打卡与心率");
  check(pack.date === "2026-10-01" || /^\d{4}-\d{2}-\d{2}$/.test(pack.date), "证据包日期走本地 ymd");
  p = F.addExperiment(p, "改相扑硬拉两周后下背不适下降", today);
  const pack2 = F.evidencePack(p, athlete, today);
  check(/相扑硬拉/.test(pack2.text), "验证实验结论写入证据包");
  const clean = F.scanTriggers(base());
  check(!clean.triggered, "没有记录时不误报异常");
  const junk = F.sanitizeProfile({ logs: [{ date: "bad", kg: 9 }, { date: "2026-10-01", exId: "squat", kg: 9999, reps: -3, parts: ["耳朵"] }], experiments: [{ text: "" }] });
  check(junk.logs.length === 1 && junk.logs[0].kg === 500 && junk.logs[0].parts.length === 0, "异常打卡被夹紧，无效日期丢弃");
}

function cloneLm(lm) { return lm.map(p => p.slice()); }
function standTurnSeq() {
  const front = standLm({ femur: 100, torso: 110, tibia: 100, arm: 140 });
  put(front, 13, 110, 140); put(front, 14, 230, 140); put(front, 15, 108, 200); put(front, 16, 232, 200);
  const side = sideLm();
  put(side, 13, 188, 150); put(side, 14, 192, 150); put(side, 15, 190, 200); put(side, 16, 194, 200);
  put(side, 23, 186, 212); put(side, 24, 190, 210);
  put(side, 25, 188, 302); put(side, 26, 190, 300);
  put(side, 27, 188, 382); put(side, 28, 192, 380);
  const pose = [];
  for (let i = 0; i < 8; i++) pose.push(cloneLm(front));
  for (let i = 0; i < 8; i++) pose.push(cloneLm(side));
  return pose;
}
function ohsSeq(opt = {}) {
  const pose = [];
  for (let i = 0; i < 16; i++) {
    const t = i < 4 ? 0 : i < 12 ? (i - 4) / 8 : 1 - (i - 12) / 4;
    const deep = opt.shallow ? 0.28 : 1;
    const hipY = 200 + 108 * t * deep;
    const kneeY = 280 + 28 * t * deep;
    const kneeOut = opt.valgus ? -16 * t : 8 * t * deep;
    const shinFwd = opt.ankle ? 1 * t : 20 * t * deep;
    const trunkX = (opt.early && t > 0.15 && t < 0.55 ? 36 : 8) * t;
    const armY = opt.arms ? 20 + 90 * t : 18;
    const lm = blankLm();
    put(lm, 11, 130 + trunkX, 80 + 10 * t); put(lm, 12, 210 + trunkX, 80 + 10 * t);
    put(lm, 13, 124, 50); put(lm, 14, 216, 50);
    put(lm, 15, 128, armY); put(lm, 16, 212, armY);
    put(lm, 23, 145, hipY); put(lm, 24, 195, hipY);
    put(lm, 25, 145 - kneeOut + shinFwd * 0.2, kneeY); put(lm, 26, 195 + kneeOut - shinFwd * 0.2, kneeY);
    put(lm, 27, 148, 360); put(lm, 28, 192, 360);
    put(lm, 0, 170 + trunkX, 40);
    pose.push(lm);
  }
  return pose;
}
function shoulderSeq(opt = {}) {
  const pose = [];
  for (let i = 0; i < 12; i++) {
    const t = i / 11;
    const lean = opt.comp ? -16 * t : 0;
    const lm = blankLm();
    put(lm, 0, 200, 48);
    put(lm, 8, 196, 58); put(lm, 7, 188, 58);
    put(lm, 12, 190 + lean, 110); put(lm, 11, 186 + lean, 112);
    put(lm, 24, 190, 210); put(lm, 23, 186, 212);
    put(lm, 26, 190, 300); put(lm, 25, 188, 302);
    put(lm, 28, 192, 380); put(lm, 27, 188, 382);
    if (opt.limit) {
      put(lm, 14, 210, 110); put(lm, 13, 206, 112);
      put(lm, 16, 230, 108); put(lm, 15, 226, 110);
    } else {
      put(lm, 14, 190 + lean, 110 - 50 * t); put(lm, 13, 186 + lean, 112 - 50 * t);
      put(lm, 16, 190 + lean, 200 - 180 * t); put(lm, 15, 186 + lean, 202 - 180 * t);
    }
    pose.push(lm);
  }
  return pose;
}
function hingeSeq(opt = {}) {
  const pose = [];
  for (let i = 0; i < 12; i++) {
    const t = i / 11;
    const lean = (opt.limit ? 22 : 140) * t;
    const kneeBend = opt.knee ? 36 * t : 4 * t;
    const lm = blankLm();
    put(lm, 0, 200 + lean, 48 + lean * 0.15);
    put(lm, 8, 196 + lean, 58); put(lm, 7, 188 + lean, 58);
    put(lm, 12, 190 + lean, 110 + lean * 0.12); put(lm, 11, 186 + lean, 112 + lean * 0.12);
    put(lm, 24, 190, 210); put(lm, 23, 186, 212);
    put(lm, 26, 190 + kneeBend, 300); put(lm, 25, 188 + kneeBend, 302);
    put(lm, 28, 192, 380); put(lm, 27, 188, 382);
    put(lm, 16, 200 + lean, 160 + lean * 0.4); put(lm, 15, 196 + lean, 162 + lean * 0.4);
    pose.push(lm);
  }
  return pose;
}

console.log("\n引导式视频动作扫描");
{
  const stand = F.analyzeScanStep("stand", standTurnSeq());
  check(stand.ok && stand.anthro && stand.anthro.ratios, "站姿扫描抽样并算出骨节比例");
  check(stand.views && (stand.views.front || stand.views.left || stand.views.right), "站姿扫描采到正面或侧面");
  const ohsOk = F.analyzeScanStep("ohs", ohsSeq());
  check(ohsOk.ok && !ohsOk.limits.ankle && !ohsOk.limits.knee, `正常过顶深蹲不误报：${JSON.stringify(ohsOk.limits)} 膝角 ${ohsOk.metrics.minKnee}`);
  const ohsAnkle = F.analyzeScanStep("ohs", ohsSeq({ ankle: true, shallow: true, early: true }));
  check(ohsAnkle.ok && ohsAnkle.limits.ankle, `踝背屈受限能报出：${JSON.stringify(ohsAnkle.metrics)}`);
  const ohsKnee = F.analyzeScanStep("ohs", ohsSeq({ valgus: true }));
  check(ohsKnee.limits.knee, "过顶深蹲膝内扣能报出");
  const ohsArm = F.analyzeScanStep("ohs", ohsSeq({ arms: true }));
  check(ohsArm.limits.shoulder, "过顶深蹲双臂前掉能报出");
  const shOk = F.analyzeScanStep("shoulder", shoulderSeq());
  check(shOk.ok && !shOk.limits.shoulder, `正常肩屈不误报：${shOk.metrics.maxFlex}°`);
  const shBad = F.analyzeScanStep("shoulder", shoulderSeq({ limit: true, comp: true }));
  check(shBad.limits.shoulder, `肩屈受限能报出：${shBad.metrics.maxFlex}° 代偿 ${shBad.metrics.lumbarDelta}°`);
  const hgOk = F.analyzeScanStep("hinge", hingeSeq());
  check(hgOk.ok && !hgOk.limits.hinge, `正常髋铰链不误报：${hgOk.metrics.maxTrunk}°`);
  const hgBad = F.analyzeScanStep("hinge", hingeSeq({ limit: true, knee: true }));
  check(hgBad.limits.hinge, `髋铰链受限能报出：${hgBad.metrics.maxTrunk}°`);
  check(!F.analyzeScanStep("ohs", []).ok && !F.analyzeScanStep("stand", null).ok, "空扫描帧不崩溃");
  check(!F.analyzeScanStep("unknown", standTurnSeq()).ok, "未知步骤拒绝");
  let p = base();
  p.scan.steps = { stand, ohs: ohsAnkle, shoulder: shBad, hinge: hgBad };
  const merged = F.mergeScan(p.scan);
  check(merged.limits.ankle && merged.limits.shoulder && merged.limits.hinge, "合并扫描得到结构受限清单");
  p.scan.limits = merged.limits;
  const man = F.applyManualLimits(merged.limits, { ankle: "ok", knee: "notable" });
  check(!man.ankle && man.knee === "notable", "手动微调可关掉踝受限并打开膝受限");
  p.scan.manual = { ankle: "ok" };
  const W = F.weekPlan(p, today);
  const squat = W.days.flatMap(d => d.main).find(m => m.from === "squat" || /深蹲|腿举|哈克/.test(m.name));
  check(squat && squat.id !== "heelSquat", "手动取消踝受限后不再强制垫脚跟深蹲");
  p.scan.manual = {};
  const W2 = F.weekPlan(p, today);
  const squat2 = W2.days.flatMap(d => d.main).find(m => m.from === "squat");
  check(squat2 && /heelSquat|hackSquat|legpress/.test(squat2.id), `踝受限后深蹲改成 ${squat2 && squat2.name}`);
  check(W2.days.some(d => (d.warm || []).some(x => /踝关节松解/.test(x))), "踝受限写入热身松解");
  const ohp = W2.days.flatMap(d => d.main).find(m => m.from === "ohp");
  check(!ohp || ohp.id !== "ohp", `肩受限后避开严格过顶推：${ohp && ohp.name}`);
  check(W2.days.some(d => (d.warm || []).some(x => /胸椎伸展|面拉/.test(x))), "肩受限写入胸椎与面拉热身");
  const hinge = W2.days.flatMap(d => d.main).find(m => m.from === "rdl" || m.from === "deadlift");
  check(hinge && /rackPull|trapBar|legCurl|hipThrust/.test(hinge.id), `铰链受限后拉类改成 ${hinge && hinge.name}`);
  check(W2.days.some(d => (d.warm || []).some(x => /臀桥/.test(x))), "铰链受限写入臀桥热身");
  const noLegs = F.weekPlan(base({
    equipment: ["band", "dumbbell"],
    scan: { limits: { ankle: "notable" }, steps: {}, manual: {}, metrics: {}, notes: [] },
  }), today);
  const sq3 = noLegs.days.flatMap(d => d.main).find(m => m.from === "squat" || /深蹲|腿举|哈克/.test(m.name));
  check(sq3 && sq3.id !== "hackSquat" && sq3.id !== "legpress", `没有腿部器械时不安排哈克或腿举：${sq3 && sq3.name}`);
  const pack = F.evidencePack(p, {}, today);
  check(/动作扫描结构受限/.test(pack.text) && /踝关节背屈受限/.test(pack.text), "证据包写入扫描受限");
}

console.log("\n食材库、配餐换算与晨重校准");
{
  const FOOD = require("../food.js");
  const lib = FOOD.libraryIntegrity();
  check(lib.ok && lib.n >= 30, `食材库完整 ${lib.n} 项`);
  check(FOOD.foodOf("chicken_raw").state === "raw" && FOOD.foodOf("chicken_cooked").state === "cooked", "鸡胸肉同时有生重和熟重");
  check(FOOD.foodOf("noodle_dry").state === "dry" && FOOD.foodOf("noodle_cooked").state === "cooked", "挂面同时有干重和熟重");
  check(FOOD.foodOf("rice_cooked").state === "cooked" && FOOD.foodOf("oats_dry").state === "dry", "米饭标熟重、燕麦标干重");
  check(FOOD.searchFoods("鸡胸").length >= 2 && FOOD.searchFoods("", "fat").every(f => f.cat === "fat"), "关键词搜索和分类筛选可用");
  check(FOOD.FOODS.every(f => f.hand && f.hand.text && FOOD.stateLabel(f)), "每项都有生熟标签和手掌/拳头/勺子参考");

  const p = base({ days: 5, goal: "hypertrophy" });
  const W = F.weekPlan(p, today);
  const D = F.dietPlan(p, W, today);
  ["high", "mid", "low"].forEach(carb => {
    const day = D.days.find(d => d.carb === carb);
    const plan = FOOD.planDayMeals(day);
    const t = plan.targets, g = plan.planned;
    const pct = (a, b) => Math.abs(a - b) / Math.max(1, b);
    check(plan.meals.length === 4 && plan.meals.map(m => m.name).join("") === "早餐午餐练后加餐晚餐", `${day.carbName}拆成 4 餐`);
    check(pct(g.kcal, t.kcal) <= 0.10, `${day.carbName}配餐热量误差 ${(pct(g.kcal, t.kcal) * 100).toFixed(1)}%`);
    check(pct(g.p, t.p) <= 0.16 && pct(g.c, t.c) <= 0.12 && pct(g.f, t.f) <= 0.16, `${day.carbName}三大营养素误差 P${(pct(g.p, t.p) * 100).toFixed(1)}% C${(pct(g.c, t.c) * 100).toFixed(1)}% F${(pct(g.f, t.f) * 100).toFixed(1)}%`);
    check(plan.meals.every(m => m.items.some(it => it.role === "protein" && it.grams > 0)), `${day.carbName}每餐都有主蛋白克重`);
  });

  const high = D.days.find(d => d.carb === "high");
  let plan = FOOD.planDayMeals(high);
  const lunchP = plan.meals.find(m => m.k === "lunch").items.find(it => it.role === "protein");
  plan = FOOD.swapMealFood(plan, "lunch", "protein", "shrimp_raw");
  const shrimp = plan.meals.find(m => m.k === "lunch").items.find(it => it.role === "protein");
  check(shrimp.id === "shrimp_raw" && Math.abs(shrimp.mac.p - lunchP.mac.p) <= 1.6, `鸡胸换虾仁后蛋白 ${shrimp.mac.p} g ≈ 原来 ${lunchP.mac.p} g，虾仁 ${shrimp.grams} g`);
  const lunchBefore = FOOD.planDayMeals(high).meals.find(m => m.k === "lunch");
  const lunchCarb0 = lunchBefore.items.filter(it => it.role === "carb" || it.role === "carb2").reduce((s, it) => s + it.mac.c, 0);
  plan = FOOD.swapMealFood(FOOD.planDayMeals(high), "lunch", "carb", "sweet_potato");
  const lunchAfter = plan.meals.find(m => m.k === "lunch");
  const potato = lunchAfter.items.find(it => it.role === "carb");
  const lunchCarb1 = lunchAfter.items.filter(it => it.role === "carb" || it.role === "carb2").reduce((s, it) => s + it.mac.c, 0);
  check(potato.id === "sweet_potato" && Math.abs(lunchCarb1 - lunchCarb0) <= 3.5, `米饭换红薯后本餐碳水 ${lunchCarb1.toFixed(1)} g ≈ 原来 ${lunchCarb0.toFixed(1)} g，红薯 ${potato.grams} g`);
  const beef = FOOD.swapMealFood(FOOD.planDayMeals(high), "lunch", "protein", "beef_braised").meals.find(m => m.k === "lunch").items.find(it => it.role === "protein");
  check(beef.id === "beef_braised" && beef.stateLabel === "熟重", "卤牛肉按熟重等量换算");
  const canteen = FOOD.planDayMeals(high, { mode: "canteen" });
  check(canteen.meals[1].items.some(it => /掌心|拳头|勺/.test(it.portion)), "食堂模式给出掌心/拳头/勺子份量");

  const end = "2026-10-14";
  let st = FOOD.emptyStore();
  for (let i = 13; i >= 0; i--) {
    const d = C.ymd((() => { const x = C.parseYmd(end); x.setDate(x.getDate() - i); return x; })());
    st = FOOD.logWeight(st, 75.0, d).store;
  }
  let cal = FOOD.calibrate(st, "hypertrophy", end, { sex: "男" });
  check(cal.ready && cal.deltaKcal === 250 && /250/.test(cal.text), `连续两周体重持平触发碳水 +250：${cal.text}`);
  st = FOOD.applyCalibration(st, cal, end);
  check(st.extraKcal === 250, "采纳后热量校准 +250");
  const up = F.dietPlan(p, W, today, { extraKcal: st.extraKcal });
  check(up.target === D.target + 250 && up.extraKcal === 250, `应用到碳循环后目标 ${up.target}`);
  st = FOOD.restoreBaseline(st);
  check(st.extraKcal === 0 && F.dietPlan(p, W, today, { extraKcal: 0 }).target === D.target, "还原为初始计划");

  st = FOOD.emptyStore();
  for (let i = 13; i >= 0; i--) {
    const d = C.ymd((() => { const x = C.parseYmd(end); x.setDate(x.getDate() - i); return x; })());
    const kg = i >= 7 ? 75.0 : 75.6;
    st = FOOD.logWeight(st, kg, d).store;
  }
  cal = FOOD.calibrate(st, "hypertrophy", end, { sex: "男" });
  check(cal.ready && cal.deltaKcal === 0 && /训练/.test(cal.text), `增肌涨得偏快先审视训练：${cal.text}`);

  const trend = FOOD.weightTrend(st, end);
  check(trend.days.length === 14 && trend.thisWeek.avg === 75.6 && trend.lastWeek.avg === 75, "近 14 天趋势与周均体重可对比");
  check(C.ymd(C.parseYmd(end)) === end, "晨重日期走本地 ymd/parseYmd");
  const badW = FOOD.logWeight(FOOD.emptyStore(), 12, end);
  check(!badW.ok, "异常晨重不写入");
}

console.log("\n举铁动作模式全量映射");
{
  const LIFT = require("../lift.js");
  const cov = LIFT.coverage(F.EX);
  check(cov.ok && cov.n === F.EX.length && !cov.missing.length, `增肌库 ${cov.n} 个动作全部映射到模式与主/复查视角`);
  const pats = new Set(F.EX.map(e => LIFT.configOf(e.id).pattern));
  ["vpull", "hpull", "hpush", "vpush", "squat", "hinge", "core", "unilateral"].forEach(p => check(pats.has(p), `模式 ${p} 有具体动作`));
  const named = ["pulldown", "widePulldown", "closePulldown", "pullup", "oneArmPulldown", "straightArm",
    "cableRow", "row", "dbRow", "tBarRow", "machineRow", "facePull",
    "bench", "dbBench", "inclineBench", "machineChest", "cableFly", "pecDeck", "dip",
    "ohp", "dbPress", "machineShoulder", "arnoldPress", "lateral", "cableLateral",
    "squat", "frontSquat", "goblet", "hackSquat", "legpress", "bulgarian", "lunge",
    "deadlift", "sumo", "rdl", "rackPull", "trapBar", "hipThrust", "gluteBridge",
    "bbCurl", "curl", "cableCurl", "pushdown", "ohExt", "seatCurl", "lyingCurl", "legExt", "calfRaise", "crunch", "hangLeg"];
  check(named.every(id => F.byEx(id) && LIFT.configOf(id) && LIFT.configOf(id).primaryView && LIFT.configOf(id).secondaryView && LIFT.configOf(id).restCue), "用户列出的全量举铁动作都有配置");
  const pd = LIFT.configOf("pulldown");
  check(pd.primaryView === "back" && pd.secondaryView === "side45" && pd.voice.shrug === "沉肩往下拉", "高位下拉主视角背面、复查侧面 45°");
  const run = LIFT.configOf("run"), jmp = LIFT.configOf("standJump");
  check(run && run.primaryView === "side" && run.secondaryView === "back", "跑步：侧面看步频/着地，背面看骨盆/足内翻");
  check(jmp && jmp.primaryView === "side" && jmp.secondaryView === "front", "立定跳远：侧面看蹬伸，正面看落地膝内扣");
  const plans = [3, 4, 5].flatMap(days => {
    const W = F.weekPlan(base({ days, split3: days === 3 ? "ppl" : "full" }), today);
    return W.days.flatMap(d => d.main || []);
  });
  const missPlan = plans.filter(m => { const c = LIFT.configOf(m.id); return !c || !c.primaryView || !c.secondaryView; });
  check(plans.length > 0 && !missPlan.length, `课表动作 ${plans.length} 条全部可直连检测`);
  check(LIFT.ymd(LIFT.parseYmd("2026-10-01")) === "2026-10-01", "检测模块日期走本地 ymd/parseYmd");
}

function liftBlank() { return Array.from({ length: 33 }, () => [0, 0, 0]); }
function liftPut(lm, i, x, y, v = 0.95) { lm[i] = [x, y, v]; }
function pullLm(opt = {}) {
  const lm = liftBlank();
  const shrug = opt.shrug || 0, pull = opt.pull || 0, lean = opt.lean || 0;
  liftPut(lm, 11, 120, 90 - shrug); liftPut(lm, 12, 220, 90 - shrug);
  liftPut(lm, 7, 140, 70); liftPut(lm, 8, 200, 70);
  liftPut(lm, 13, 110, 70 + pull * 50); liftPut(lm, 14, 230, 70 + pull * 50);
  liftPut(lm, 15, 115, 40 + pull * 80); liftPut(lm, 16, 225, 40 + pull * 80);
  liftPut(lm, 23, 140 + lean, 210); liftPut(lm, 24, 200 + lean, 210);
  liftPut(lm, 25, 145, 300); liftPut(lm, 26, 195, 300);
  liftPut(lm, 27, 148, 380); liftPut(lm, 28, 192, 380);
  liftPut(lm, 0, 170, 50);
  return lm;
}
function driveLift(S, frames, t0 = 0) {
  let t = t0, last = null; const speaks = [];
  frames.forEach(lm => { last = S.push(lm, t); speaks.push(...(last.speak || [])); t += 1 / 30; });
  return { last, speaks, t };
}
function holdReady(n = 50) { return Array.from({ length: n }, () => pullLm()); }
function onePull(shrug = 0) {
  const out = [];
  for (let i = 0; i < 12; i++) out.push(pullLm({ pull: i / 11, shrug }));
  for (let i = 0; i < 12; i++) out.push(pullLm({ pull: 1 - i / 11, shrug }));
  return out;
}

console.log("\n状态机：入框、自动开始、结束、语音限频、代偿喊停");
{
  const LIFT = require("../lift.js");
  const S = LIFT.Session("pulldown", { view: "back" });
  check(S.push(null, 0).phase === "wait", "没看到人时停在等待入框");
  const early = driveLift(S, holdReady(20), 1 / 30);
  check(early.last.phase === "hold", "入框后进入准备稳定，未满 1.5 秒不开拍");
  const go = driveLift(S, holdReady(30), early.t);
  check(go.last.phase === "capture" && go.speaks.includes("开始"), "准备姿态稳定约 1.5 秒后语音轻报开始");
  const reps = driveLift(S, onePull(0).concat(onePull(0), onePull(0)), go.t);
  check(reps.last.reps === 3, `正常下拉数出 ${reps.last.reps} 次`);
  const pause = driveLift(S, Array.from({ length: 130 }, () => pullLm()), reps.t);
  check(pause.last.phase === "settle", "动作结束停顿约 4 秒进入本组结算");

  const S2 = LIFT.Session("pulldown", { view: "back" });
  const ready2 = driveLift(S2, holdReady(50));
  const bad = driveLift(S2, onePull(0).concat(onePull(16), onePull(16), onePull(16)), ready2.t);
  check(bad.speaks.includes("沉肩往下拉"), "背面查到耸肩时播报沉肩往下拉");
  check(bad.last.cueCount <= 2, `每组纠正语音不超过 2 句（实际 ${bad.last.cueCount}）`);
  check(bad.last.stopHint && bad.last.stopAt >= 2 && bad.speaks.includes("核心开始代偿，这次做完就收"), `连续代偿后喊停，建议止步第 ${bad.last.stopAt} 次`);
  const g = LIFT.VoiceGate(2);
  check(g.trySay("沉肩往下拉", "cue") && g.trySay("收紧腹部，别后仰", "cue") && !g.trySay("两边一起拉", "cue") && g.cueCount() === 2, "语音限频：第三句纠正不再播报");

  const S3 = LIFT.Session("pulldown", { view: "back" });
  const ready3 = driveLift(S3, holdReady(50).concat(onePull(0)));
  const gone = driveLift(S3, Array.from({ length: 30 }, () => null), ready3.t);
  check(gone.last.phase === "settle", "离开取景框后自动进入本组结算");
}

console.log("\n多机位接力排查与组间对比");
{
  const LIFT = require("../lift.js");
  const cfg = LIFT.configOf("pulldown");
  const okRelay = LIFT.relayOf({ cfg, view: "back", result: { primaryOk: true, hiddenRisk: true, faults: [] }, feel: "red" });
  check(okRelay.need && okRelay.nextView === "side45" && /背面动作轨迹正常/.test(okRelay.text) && /侧面 45°/.test(okRelay.text) && /后仰/.test(okRelay.text), `体感标红触发接力：${okRelay.text}`);
  const yel = LIFT.relayOf({ cfg, view: "back", result: { primaryOk: true, faults: [] }, feel: "yellow" });
  check(yel.need && yel.reason === "feel", "黄灯发力不对也触发接力排查");
  const hid = LIFT.relayOf({ cfg, view: "back", result: { primaryOk: true, hiddenRisk: true, faults: [] }, feel: "green" });
  check(hid.need && hid.reason === "hidden", "主视角无法排除隐性代偿时也提示换机位");
  const no = LIFT.relayOf({ cfg: Object.assign({}, cfg, { hiddenOnPrimary: false }), view: "back", result: { primaryOk: true, hiddenRisk: false, faults: [] }, feel: "green" });
  check(!no.need, "主视角正常且体感良好、无隐性风险时不打扰");
  const side = LIFT.relayOf({ cfg, view: "side45", result: { primaryOk: true, faults: [] }, feel: "red" });
  check(!side.need, "已经在复查机位时不再重复弹同一条接力");
  const cmp = LIFT.compareSets({ stability: 70, symmetry: 80, rom: 40 }, { stability: 84, symmetry: 88, rom: 42 });
  check(cmp.ok && cmp.stabilityPct === 20 && /肩部稳定度较上一组提升 20%/.test(cmp.notes.join("")), `第 2 组对比第 1 组：${cmp.notes[0]}`);
  const down = LIFT.compareSets({ stability: 90, symmetry: 90, rom: 50 }, { stability: 81, symmetry: 90, rom: 50 });
  check(down.stabilityPct === -10 && /下降 10%/.test(down.notes[0]), "稳定度下降时给出负向对比，不报假进步");
  const card = LIFT.cardSpec({ exId: "pulldown", date: "2026-10-01", compare: cmp, stopAt: 6 });
  check(card.name === "高位下拉" && card.date === "2026-10-01" && /侧面/.test(card.secondaryView), "体检卡数据含动作名、日期与复查视角");
}

console.log(fail ? `\n${fail} 项失败 ✗` : "\n全部通过 ✓");
process.exit(fail ? 1 : 0);
