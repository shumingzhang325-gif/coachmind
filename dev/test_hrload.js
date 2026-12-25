// 心率负荷自测：区间时间、TRIMP、三种手表导出格式、各种“不可信”情况的提示
const H = require("../hrload.js");
let fail = 0;
const check = (ok, msg) => { console.log((ok ? "✓ " : "✗ ") + msg); if (!ok) fail++; };
const today = new Date("2026-10-01T10:00:00");
// 已知真值：最大心率 200；10 分钟 110（55%，1 区）+ 20 分钟 150（75%，3 区）+ 10 分钟 170（85%，4 区），每 5 秒一个点
const segs = [[10, 110], [20, 150], [10, 170]], samples = [];
let t = 0; for (const [m, hr] of segs) for (let k = 0; k < m * 12; k++) { samples.push([t, hr]); t += 5; }
samples.push([t, 170]);
const a = { hrMax: 200 };

{
  const Z = H.zoneMinutes(samples, 200);
  check(Math.abs(Z.mins[0] - 10) < 0.1 && Math.abs(Z.mins[2] - 20) < 0.1 && Math.abs(Z.mins[3] - 10) < 0.1, `区间时间 1 区 ${Z.mins[0].toFixed(1)}、3 区 ${Z.mins[2].toFixed(1)}、4 区 ${Z.mins[3].toFixed(1)} 分钟（真值 10 / 20 / 10）`);
  check(Math.round(H.edwardsTrimp(Z.mins)) === 110, `心率负荷 TRIMP = ${Math.round(H.edwardsTrimp(Z.mins))}（真值 10×1 + 20×3 + 10×4 = 110）`);
  const gap = samples.slice(0, 120).concat(samples.slice(120).map(([s, h]) => [s + 600, h]));
  const Zg = H.zoneMinutes(gap, 200);
  check(Math.abs(Zg.coveredMin - 40) < 0.2, `中途暂停 10 分钟不计入（有效 ${Zg.coveredMin.toFixed(1)} 分钟）`);
}
{
  const iso = s => new Date(Date.parse("2026-09-30T07:00:00Z") + s * 1000).toISOString();
  const tcx = `<?xml version="1.0"?><TrainingCenterDatabase><Activities><Activity><Lap><Track>${samples.map(([s, h]) => `<Trackpoint><Time>${iso(s)}</Time><HeartRateBpm><Value>${h}</Value></HeartRateBpm></Trackpoint>`).join("")}</Track></Lap></Activity></Activities></TrainingCenterDatabase>`;
  const gpx = `<gpx version="1.1"><trk><trkseg>${samples.map(([s, h]) => `<trkpt lat="0" lon="0"><time>${iso(s)}</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${h}</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions></trkpt>`).join("")}</trkseg></trk></gpx>`;
  const csv = "time,heart_rate\n" + samples.map(([s, h]) => `${iso(s)},${h}`).join("\n");
  for (const [name, text] of [["run.tcx", tcx], ["run.gpx", gpx], ["run.csv", csv]]) {
    const w = H.parseWorkout(name, text);
    const L = w && H.sessionLoad({ samples: w.samples, minutes: w.minutes }, a, today);
    check(w && w.minutes === 40 && L.trimp === 110, `${name}：读出 ${w && w.minutes} 分钟、TRIMP ${L && L.trimp}`);
  }
}
{
  const est = H.sessionLoad({ samples, minutes: 40 }, { birthYear: 2006 }, today);
  check(est.notes.some(n => /估算/.test(n)), `没有实测最大心率：用年龄估算并提示`);
  const st = H.sessionLoad({ samples, minutes: 40, rpe: 7, type: "最大力量" }, a, today);
  check(st.notes.some(n => /心率跟不上/.test(n)), `力量课：提示心率负荷会低估，以 RPE × 时长为准`);
  const tired = H.sessionLoad({ samples, minutes: 40, rpe: 19, type: "低强度有氧" }, a, today);
  check(tired.notes.some(n => /主观感觉很累/.test(n)), `主观很累、心率负荷不高：提示疲劳或不适`);
  const hot = H.sessionLoad({ samples, minutes: 40, rpe: 3, type: "低强度有氧" }, a, today);
  check(hot.notes.some(n => /主观感觉轻松/.test(n)), `心率负荷高、主观轻松：提示天热、脱水或刚生病`);
  const hi = H.sessionLoad({ samples: samples.map(([s, h]) => [s, h + 40]), minutes: 40 }, a, today);
  check(hi.notes.some(n => /超过设定的最大心率/.test(n)), `实测心率超过设定最大心率：提示更新`);
  const avgOnly = H.sessionLoad({ hrAvg: 150, minutes: 40 }, a, today);
  check(avgOnly.trimp === 120 && avgOnly.notes.some(n => /粗略|逐点/.test(n)), `只有平均心率：粗略估算并说明（${avgOnly.trimp}）`);
}

console.log("\n个体区间：乳酸阈优先，其次心率储备，再次最大心率百分比");
{
  const lthrA = { hrMax: 200, hrRest: 50, lthr: 170 };
  const Z = H.zonesOf(lthrA, today);
  check(Z.method === "lthr" && Z.source === "实测乳酸阈区间", `有乳酸阈时用「${Z.source}」，不用心率储备或最大心率百分比`);
  check(Z.zones[0].label === "<145" && Z.zones[3].loBpm === 162 && Z.zones[3].hiBpm === 170 && Z.zones[4].label === ">170",
    `LTHR 170：1 区 ${Z.zones[0].label}，4 区 ${Z.zones[3].label}，5 区 ${Z.zones[4].label}`);
  check(H.zoneIndex(144, Z) === 0 && H.zoneIndex(145, Z) === 1 && H.zoneIndex(153, Z) === 2 && H.zoneIndex(162, Z) === 3 && H.zoneIndex(170, Z) === 3 && H.zoneIndex(171, Z) === 4,
    `LTHR 分区边界：144→1 区，145→2 区，153→3 区，162 与 170→4 区，171→5 区`);
  const hrrA = { hrMax: 200, hrRest: 50 };
  const Zh = H.zonesOf(hrrA, today);
  check(Zh.method === "hrr" && /Karvonen|心率储备/.test(Zh.source), `有最大心率和静息心率、没有乳酸阈：${Zh.source}`);
  // 心率储备 150：2 区 60–70% → 50+90=140 到 50+105-1=154
  check(Zh.zones[1].loBpm === 140 && H.zoneIndex(140, Zh) === 1, `Karvonen 2 区从 ${Zh.zones[1].loBpm} 次/分开始`);
  const Zm = H.zonesOf({ hrMax: 200 }, today);
  check(Zm.method === "hrmax" && Zm.source === "最大心率百分比", `只有最大心率：仍按百分比`);
  const Ze = H.zonesOf({ birthYear: 2006 }, today);
  check(Ze.method === "estimated" && /估算/.test(Ze.source), `没有实测最大心率：按年龄估算并标明`);
  const pri = H.zonesOf({ hrMax: 200, hrRest: 50, lthr: 168, birthYear: 2006 }, today);
  check(pri.method === "lthr", `三种数据都有时仍优先乳酸阈`);
}

console.log("\n30 分钟计时测试估算乳酸阈");
{
  const tt = [];
  for (let s = 0; s <= 30 * 60; s += 5) {
    const hr = s < 10 * 60 ? 150 + s / 60 : 168;          // 前 10 分钟上升，后 20 分钟稳定在 168
    tt.push([s, Math.round(hr)]);
  }
  const R = H.estimateLthrFromTT30(tt);
  check(R.ok && Math.abs(R.lthr - 168) <= 1, `最后 20 分钟平均心率 ≈ ${R.lthr}（真值 168）`);
  check(R.coveredMin >= 25 && R.notes.some(n => /较稳|教练审核/.test(n)), `覆盖 ${R.coveredMin} 分钟，并给出稳定性说明`);
  const short = tt.filter(p => p[0] <= 20 * 60);
  const Rs = H.estimateLthrFromTT30(short);
  check(!Rs.ok && Rs.notes.some(n => /25 分钟/.test(n)), `不足 25 分钟：拒绝估算`);
  const drift = [];
  for (let s = 0; s <= 30 * 60; s += 5) drift.push([s, s < 20 * 60 ? 160 : 176]);
  const Rd = H.estimateLthrFromTT30(drift);
  check(Rd.driftPct > 5 && Rd.notes.some(n => /上漂/.test(n)), `后半段心率上漂 ${Rd.driftPct}%：提示配速或天热`);
  const saved = H.applyCalibration({}, { lthr: R.lthr, lthrDate: "2026-10-01", lthrMethod: "tt30", hrRest: 48, hrMax: 198 });
  check(saved.lthr === R.lthr && saved.hrRest === 48 && saved.hrMax === 198 && saved.lthrMethod === "tt30", `测试结果和静息/最大心率可写入档案字段`);
}

console.log("\n快捷指令网址参数");
{
  const u = "https://shumingzhang325-gif.github.io/coachmind/?import_hr=1&date=2026-10-01&minutes=42&hrAvg=148&hrPeak=171&rpe=6&type=低强度有氧&samples=0:120,60:140,120:150";
  const P = H.parseImportPayload(u);
  check(P && P.date === "2026-10-01" && P.minutes === 42 && P.hrAvg === 148 && P.hrPeak === 171 && P.rpe === 6 && P.type === "低强度有氧",
    `查询参数读出日期、时长、平均/最高心率、RPE、类型`);
  check(P.samples && P.samples.length === 3 && P.samples[2][1] === 150, `紧凑心率点 sec:hr 能解析`);
  const Hsh = H.parseImportPayload("https://x/coachmind/#import_hr=1&date=2026-10-02&minutes=30&hrAvg=155");
  check(Hsh && Hsh.date === "2026-10-02" && Hsh.minutes === 30 && Hsh.hrAvg === 155, `hash 参数 #import_hr= 也能导入`);
  const compact = H.parseImportPayload("?import_hr=2026-10-03,50,160,180,7,乳酸阈");
  check(compact && compact.date === "2026-10-03" && compact.minutes === 50 && compact.hrAvg === 160 && compact.rpe === 7, `紧凑写法 import_hr=日期,分钟,平均心率,...`);
  check(H.parseImportPayload("https://x/coachmind/") == null, `普通打开首页：不当成导入`);
  check(H.parseImportPayload("https://x/coachmind/?import_hr=1&minutes=abc&hrAvg=900") == null, `无效时长和心率：不当成一次训练`);
  check(H.parseImportPayload("https://x/coachmind/?import_hr=1") == null, `只有开关、没有训练数据：不导入`);
  const tpl = H.importUrlTemplate("https://shumingzhang325-gif.github.io/coachmind/");
  check(/import_hr=1/.test(tpl) && /hrAvg=/.test(tpl) && /date=YYYY-MM-DD/.test(tpl), `模板含日期和心率字段，便于在快捷指令里替换`);
  const L = H.sessionLoad({ samples: P.samples, hrAvg: P.hrAvg, minutes: P.minutes, rpe: P.rpe, type: P.type }, { hrMax: 200, lthr: 170 }, today);
  check(L.zoneSource === "实测乳酸阈区间" && L.trimp > 0, `导入后按个体区间计算负荷（${L.zoneSource}，TRIMP ${L.trimp}）`);
}

console.log("\n计划心率目标：有氧课给出，短跑力量课不加");
{
  check(/目标心率/.test(H.blockHrNote("低强度有氧", ["轻松跑 40 分钟"], { lthr: 170 })), `低强度有氧：给出目标心率`);
  check(/目标心率/.test(H.blockHrNote("乳酸阈", ["节奏跑 20 分钟"], { hrMax: 190, hrRest: 48 })), `乳酸阈课：给出目标心率`);
  check(H.blockHrNote("最高速度", ["飞跑 30 m"], { lthr: 170 }) == null, `最高速度：心率跟不上，不加目标`);
  check(H.blockHrNote("力量", ["深蹲"], { lthr: 170 }) == null, `力量课：不加心率目标`);
  const hint = H.blockHrNote("低强度有氧", [], { lthr: 170 });
  check(/实测乳酸阈区间/.test(hint) && /次\/分/.test(hint), `有乳酸阈时目标写明来源：${hint}`);
}

console.log(fail ? `\n${fail} 项失败 ✗` : "\n全部通过 ✓");
process.exit(fail ? 1 : 0);
