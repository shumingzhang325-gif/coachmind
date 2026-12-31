// 方法论层：体态因果、框架红线、渐进/减载/分级、饮食校准与平台期分支
globalThis.self = globalThis;
const C = require("../coach.js"); globalThis.COACH = C;
const M = require("../method.js");
const F = require("../fitness.js");
const FOOD = require("../food.js");
const MOVES = require("../moves.js");
let fail = 0;
const check = (ok, msg) => { console.log((ok ? "✓ " : "✗ ") + msg); if (!ok) fail++; };
const today = C.parseYmd("2026-10-01");
const base = (x = {}) => F.sanitizeProfile(Object.assign({
  height_cm: 175, weight_kg: 75, age: 28, sex: "男", goal: "hypertrophy",
  layoff: "none", days: 4, injuries: [], equipment: F.EQUIP_KEYS.slice(),
  planStart: "2026-10-01", calorieMode: "fireAim",
}, x));

console.log("体态因果与纠正顺序");
{
  const lumbar = M.causalMap({ pains: ["lumbar"] }, {});
  check(lumbar.notes.some(n => /骨盆|髋/.test(n)) && /疼痛部位不是问题部位/.test(lumbar.principle), "腰酸先查骨盆与髋");
  const knee = M.causalMap({ pains: ["knee"] }, {});
  check(knee.notes.some(n => /髋和踝|髋踝/.test(n)), "膝痛先查髋踝");
  const asym = M.causalMap({ pains: ["asym"] }, { unevenShoulder: "notable" });
  check(asym.notes.some(n => /骨盆旋转|胸廓/.test(n) && /弱侧/.test(n)), "大小背/高低肩先查骨盆旋转并先恢复弱侧");
  const neck = M.causalMap({ pains: ["neck"] }, { forwardHead: "mild" });
  check(neck.notes.some(n => /胸廓|呼吸|肋骨/.test(n)), "肩颈紧先查胸廓压缩与呼吸");
  const sh = M.causalMap({ pains: ["shoulder"] }, { roundedShoulder: "notable" });
  check(sh.notes.some(n => /旋前旋后/.test(n) && /下角贴住肋骨/.test(n) && /夹紧/.test(n)), "圆肩先筛查小臂旋前旋后，并区分贴合与夹紧");
  const drills = M.sequenceDrills(["YTWL 各 8 次", "面拉或弹力带面拉 2×12"], { roundedShoulder: "notable" }, { pains: ["shoulder"] });
  const iBreath = drills.findIndex(d => /呼吸|肋骨/.test(d));
  const iLoad = drills.findIndex(d => /YTWL|面拉/.test(d));
  check(iBreath >= 0 && iLoad > iBreath, `纠正顺序呼吸在加载练习之前（${iBreath} < ${iLoad}）`);
  const p = base({ pains: ["shoulder"], posture: { labels: { roundedShoulder: "notable" }, views: {}, metrics: {}, manual: {} } });
  const W = F.weekPlan(p, today);
  const warm = (W.days.find(d => !d.rest) || {}).warm || [];
  check(warm.findIndex(x => /呼吸|肋骨|贴合/.test(x)) < warm.findIndex(x => /YTWL|面拉|胸/.test(x) || x === warm[warm.length - 1]), "课表热身先呼吸贴合再其他纠正");
  check(W.notes.some(n => /疼痛部位不是问题部位/.test(n)), "课表写明疼痛部位不是问题部位");
}

console.log("\n肩峰适配");
{
  const off = M.acromionAdapt(base(), { id: "bench" });
  check(!off, "未开启肩峰适配时不改卧推");
  const on = M.acromionAdapt(base({ acromionType2: true }), { id: "bench" });
  check(on && on.prefer === "dbBench" && /肘/.test(on.cue), "肩峰二型卧推改哑铃并提示收肘");
  const ant = M.acromionAdapt(base({ anteriorShoulder: true }), { id: "ohp" });
  check(ant && ant.prefer === "landmine", "肩前不适过头推改地雷管");
  const W = F.weekPlan(base({ acromionType2: true, days: 5 }), today);
  const bench = W.days.flatMap(d => d.main).find(m => m.from === "bench");
  check(bench && bench.id !== "bench" && /肘|肩峰|哑铃/.test((bench.reason || "") + (bench.cue || "")), `课表卧推已适配：${bench && bench.name}`);
}

console.log("\n框架红线与代偿");
{
  const squatRows = Array.from({ length: 12 }, () => ({ trunk: 50, hip: 48, knee: 95, shin: 8, torso: 120, hipY: 200 }));
  const sq = M.frameworkCheck({ pattern: "squat", name: "杠铃深蹲" }, { rows: squatRows }, {});
  check(sq.broken && /停损红线/.test(sq.redline) && sq.hits.some(h => /假屈髋|腰椎/.test(h.text)), "深蹲小腿垂直+过度屈髋触发红线");
  const rowRows = Array.from({ length: 12 }, (_, i) => ({ trunk: 40, hipY: 180 + (i % 2) * 40, torso: 120, elbowOut: 0.7, barHigh: 0.7 }));
  const row = M.frameworkCheck({ pattern: "hpull", name: "杠铃划船" }, { rows: rowRows }, {});
  check(row.broken && row.hits.some(h => /腰/.test(h.segment + h.text)) && row.hits.some(h => /肘|后束|斜方/.test(h.text)), "划船腰借力与肘外飞能报出");
  const latRows = Array.from({ length: 12 }, (_, i) => ({ shrug: 18, torso: 120, wrist: [100 + i * 3, 80], forwardDrift: 0.3 }));
  const lat = M.frameworkCheck({ pattern: "vpress", name: "哑铃侧平举", id: "lateral" }, { rows: latRows }, {});
  check(lat.broken && lat.hits.some(h => /耸肩|斜方/.test(h.text)), "侧平举耸肩触发红线");
  const okRows = Array.from({ length: 12 }, () => ({ trunk: 28, hip: 80, knee: 90, shin: 22, torso: 120, hipY: 200, shrug: 4 }));
  const ok = M.frameworkCheck({ pattern: "squat", name: "杠铃深蹲" }, { rows: okRows }, {});
  check(ok.ok && !ok.broken, "框架还在时不误报红线");
  check(/框架不能动/.test(MOVES.SYSTEM_PROMPT) && /停损红线/.test(MOVES.SYSTEM_PROMPT), "DeepSeek 提示词写入框架红线");
}

console.log("\n计划顺序、分级、渐进与减载");
{
  const W = F.weekPlan(base({ days: 4 }), today);
  const day = W.days.find(d => !d.rest && d.main.length >= 3);
  const firstTwo = day.main.slice(0, 2);
  check(firstTwo.every(m => m.freeWeight || m.compound), `训练日前两项偏自由重量复合：${firstTwo.map(m => m.name).join("、")}`);
  const laterMachine = day.main.slice(2).some(m => !m.freeWeight);
  check(laterMachine || day.main.length <= 3, "自由重量之后安排器械或孤立");
  const general = M.liftTier(base());
  check(!general.advanced && /直接组/.test(general.reason), "默认一般水平走直接组");
  const adv = M.liftTier(base({ layoff: "none", tierCheck: { framework: true, recover: true, progress: true } }));
  check(adv.advanced, "三项都过关才进入高阶");
  const gSets = F.weekPlan(base({ days: 4 }), today).days.flatMap(d => d.main).find(m => m.compound);
  const aSets = F.weekPlan(base({ days: 4, tierCheck: { framework: true, recover: true, progress: true } }), today).days.flatMap(d => d.main).find(m => m.compound);
  check(gSets && aSets && gSets.sets <= aSets.sets, `直接组 ${gSets && gSets.sets} 组 ≤ 高阶 ${aSets && aSets.sets} 组`);
  check(!/5 个动作每个 4 组|5×4/.test(JSON.stringify(F.weekPlan(base(), today).days)), "普通人课表不套 5 动作 4 组");
  const up = M.microProgress({ kg: 60, reps: 10 }, { kg: 60, reps: 10 }, { frameworkOk: true, repCap: 10 });
  check(up.action === "suggest" && up.deltaKg === 2.5 && /1.25/.test(up.text), "框架稳定且次数到顶建议一边 +1.25 kg");
  const broke = M.microProgress({ kg: 60, reps: 10 }, { kg: 62.5, reps: 8 }, { frameworkOk: false });
  check(broke.action === "hold" && /停损红线/.test(broke.text), "框架散了不加重量");
  const low = M.readinessOf({ readiness: { train: 2, sleep: 2, appetite: 3, mood: 2, neat: 2 } });
  check(low.deload && /减载|维持/.test(low.text), "状态差触发减载");
  const Wd = F.weekPlan(base({ readiness: { train: 2, sleep: 2, appetite: 2, mood: 2, neat: 2 } }), today);
  const s0 = F.weekPlan(base(), today).days.flatMap(d => d.main)[0];
  const s1 = Wd.days.flatMap(d => d.main)[0];
  check(s1 && s0 && s1.sets <= s0.sets, `减载后组数 ${s1 && s1.sets} ≤ 常态 ${s0 && s0.sets}`);
  check(F.adaptOf(base()).overload.includes("1.25"), "渐进说明改为一边 1.25 kg");
}

console.log("\n饮食校准与平台期");
{
  const mac = M.fireAimMacros(2400, "男");
  check(mac.protein === 180 && mac.fat >= 50 && mac.fat <= 70, `男 2400 的 5:3:2：P${mac.protein} F${mac.fat}`);
  check(/倍数/.test(M.whyNotMultiplier()), "说明倍数饮食为何误导");
  const obs = M.weeklyAdjust({ sex: "男", goal: "fatloss", observeDays: 7, stall: true });
  check(!obs.ready && /两周/.test(obs.text), "未满两周只观察不调热量");
  const cutM = M.weeklyAdjust({ sex: "男", goal: "fatloss", observeDays: 14, stall: true });
  check(cutM.deltaKcal === -200, "男减脂瓶颈每周碳水 -200 kcal");
  const cutF = M.weeklyAdjust({ sex: "女", goal: "fatloss", observeDays: 14, stall: true });
  check(cutF.deltaKcal === -100, "女减脂瓶颈每周碳水 -100 kcal");
  const bulk = M.weeklyAdjust({ sex: "男", goal: "hypertrophy", observeDays: 14, stall: true });
  check(bulk.deltaKcal === 250, "增肌停滞加 250 kcal 碳水");
  const fatGain = M.weeklyAdjust({ sex: "男", goal: "hypertrophy", observeDays: 14, gainingFat: true });
  check(fatGain.deltaKcal === 0 && /训练/.test(fatGain.text), "增肌长脂先审视训练");
  const rev = M.plateauDiagnose({ plateau: true, lowEnergy: true, neatDrop: true });
  check(rev.deltaKcal === 250 && rev.trainCutDays >= 5 && /反向/.test(rev.text), "低能量平台期走反向饮食");
  const cut = M.plateauDiagnose({ plateau: true, lowEnergy: false, neatDrop: false });
  check(cut.deltaKcal === -150 && /100–200|100-200/.test(cut.text), "精力正常的平台期小幅减热量");
  const cards = M.nutritionCards({ sex: "女", cycleStart: "2026-09-20" }, C.parseYmd("2026-09-22"));
  check(cards.some(c => c.id === "fasted" && /20 g/.test(c.text)) && cards.some(c => c.id === "caffeine" && /400/.test(c.text)), "空腹力训与咖啡因卡片");
  check(cards.some(c => c.id === "cycle" && /经期/.test(c.text)), "女性周期卡按日期显示经期");
  check(cards.some(c => c.id === "fiber" && /可溶|叶片/.test(c.text)) && cards.some(c => c.id === "powder" && /晨起/.test(c.text)), "纤维与蛋白粉时机卡片");
  check(cards.some(c => c.id === "surplus" && /4–8|4-8/.test(c.text)), "增肌盈余不堆脂肪");
  const maleCards = M.nutritionCards({ sex: "男" }, today);
  check(!maleCards.some(c => c.id === "cycle"), "男性默认不显示周期卡");
  check(M.ymd(M.parseYmd("2026-10-01")) === "2026-10-01" && C.ymd(C.parseYmd("2026-03-09")) === "2026-03-09", "日期走本地 ymd/parseYmd");
  const st = FOOD.emptyStore();
  const early = FOOD.calibrate(st, "fatloss", "2026-10-01", { sex: "女" });
  check(!early.ready, "晨重不足两周不校准");
  const stalled = FOOD.emptyStore();
  for (let i = 0; i < 14; i++) {
    const d = C.parseYmd("2026-10-01"); d.setDate(d.getDate() + i);
    stalled.weights[C.ymd(d)] = 70;
  }
  const revFood = FOOD.calibrate(stalled, "fatloss", "2026-10-14", { sex: "女", plateau: true, lowEnergy: true, neatDrop: true });
  check(revFood.deltaKcal === 250 && /反向/.test(revFood.text), "平台期低能量走反向饮食");
  const cutFood = FOOD.calibrate(stalled, "fatloss", "2026-10-14", { sex: "男", plateau: true, lowEnergy: false, neatDrop: false });
  check(cutFood.deltaKcal === -150 && /100/.test(cutFood.text), "平台期精力正常则小幅减热量");
}

console.log(fail ? `\n${fail} 项失败 ✗` : "\n全部通过 ✓");
process.exit(fail ? 1 : 0);
