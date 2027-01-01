// 举铁实时检测：上斜哑铃卧推 / 坐姿上肢 不走站立全身门槛；站立深蹲仍过滤半身幻觉
const LIFT = require("../lift.js");
const LIVE = require("../live.js");
const MOVES = require("../moves.js");

let fail = 0;
const check = (ok, msg) => { console.log((ok ? "✓ " : "✗ ") + msg); if (!ok) fail++; };
const K = LIVE.K;
const blank = () => Array.from({ length: 33 }, () => [NaN, NaN, 0.2]);

function inclinePose({ elbowDeg = 160, trunk = 72, hideLegs = false } = {}) {
  const f = blank();
  const put = (i, p, v = 0.95) => { f[i] = [p[0], p[1], v]; };
  const hip = [560, 520];
  const tr = trunk * Math.PI / 180;
  const sh = [hip[0] - 190 * Math.sin(tr), hip[1] - 190 * Math.cos(tr)];
  const elb = [sh[0] + 55, sh[1] + 25];
  const sx = sh[0] - elb[0], sy = sh[1] - elb[1];
  const a = elbowDeg * Math.PI / 180;
  const wr0 = [elb[0] + sx * Math.cos(a) - sy * Math.sin(a), elb[1] + sx * Math.sin(a) + sy * Math.cos(a)];
  const fl = Math.hypot(wr0[0] - elb[0], wr0[1] - elb[1]) || 1;
  const wr = [elb[0] + (wr0[0] - elb[0]) * 85 / fl, elb[1] + (wr0[1] - elb[1]) * 85 / fl];
  put(K.lh, hip); put(K.rh, [hip[0] + 6, hip[1] + 4], 0.7);
  put(K.ls, sh); put(K.rs, [sh[0] + 8, sh[1] + 4], 0.7);
  put(K.le, elb); put(K.re, [elb[0] + 6, elb[1] + 4], 0.7);
  put(K.lw, wr); put(K.rw, [wr[0] + 6, wr[1] + 4], 0.7);
  put(K.nose, [sh[0] - 30, sh[1] - 20]);
  if (!hideLegs) {
    put(K.lk, [hip[0] + 90, hip[1] + 40]); put(K.rk, [hip[0] + 96, hip[1] + 44], 0.7);
    put(K.la, [hip[0] + 170, hip[1] + 55]); put(K.ra, [hip[0] + 176, hip[1] + 59], 0.7);
  }
  return f;
}

function seatedPose({ elbowDeg = 150, pull = 0 } = {}) {
  const f = blank();
  const put = (i, p, v = 0.95) => { f[i] = [p[0], p[1], v]; };
  const cx = 400, hipY = 420;
  put(K.ls, [cx - 40, 220]); put(K.rs, [cx + 40, 220]);
  put(K.lh, [cx - 28, hipY]); put(K.rh, [cx + 28, hipY]);
  put(K.le, [cx - 50, 180 + pull * 70]); put(K.re, [cx + 50, 180 + pull * 70]);
  put(K.lw, [cx - 46, 120 + pull * 110]); put(K.rw, [cx + 46, 120 + pull * 110]);
  put(K.lk, [cx - 36, hipY + 30]); put(K.rk, [cx + 36, hipY + 30]);
  put(K.la, [cx - 40, hipY + 55]); put(K.ra, [cx + 40, hipY + 55]);
  put(K.nose, [cx, 180]);
  void elbowDeg;
  return f;
}

function halfBodyHallucination() {
  const f = blank();
  const put = (i, p, v = 0.95) => { f[i] = [p[0], p[1], v]; };
  put(K.ls, [300, 180]); put(K.rs, [360, 182]);
  put(K.le, [280, 240]); put(K.re, [380, 242]);
  put(K.lw, [270, 300]); put(K.rw, [390, 302]);
  put(K.lh, [310, 320]); put(K.rh, [350, 322]);
  // 识别程序猜出来的腿：比例离谱，且躯干接近水平
  put(K.lk, [200, 340]); put(K.rk, [450, 338]);
  put(K.la, [120, 350]); put(K.ra, [530, 348]);
  return f;
}

function drive(S, frames, t0 = 0) {
  let t = t0, last = null;
  frames.forEach(lm => { last = S.push(lm, t); t += 1 / 30; });
  return { last, t };
}

console.log("动作库与姿势分类");
{
  check(!!MOVES.byId("inclineDbBench") && MOVES.search("上斜哑铃卧推").some(m => m.id === "inclineDbBench"), "搜索能找到上斜哑铃卧推");
  check(MOVES.search("平板卧推").some(m => m.id === "dbBench" || m.id === "bench"), "搜索平板卧推能找到卧推动作");
  const cfg = LIFT.configOf("inclineDbBench");
  check(cfg && cfg.pattern === "hpush" && cfg.primaryView === "side", "上斜哑铃卧推走水平推、正侧面");
  check(LIFT.postureOf(cfg) === "recline", "上斜哑铃卧推按躺姿门槛");
  check(LIFT.postureOf(LIFT.configOf("pulldown")) === "seated", "高位下拉按坐姿门槛");
  check(LIFT.postureOf(LIFT.configOf("row")) === "bent", "杠铃划船按俯身门槛");
  check(LIFT.postureOf(LIFT.configOf("squat")) === "stand", "杠铃深蹲仍按站立门槛");
  check(LIFT.postureOf(LIFT.configOf("deadlift")) === "stand", "传统硬拉仍按站立门槛");
}

console.log("\n上斜哑铃卧推：侧面躺姿通过上肢门槛并计数");
{
  const pose = inclinePose({ elbowDeg: 160, trunk: 72 });
  const feat = LIFT.features(pose);
  const cfg = LIFT.configOf("inclineDbBench");
  check(feat.upperOk && LIFT.inFrame(feat, cfg), "躯干约 72°、脚靠近髋：上斜卧推判定入框");
  check(!feat.standOk, "同一帧不满足站立全身门槛");
  check(LIFT.inFrame(LIFT.features(inclinePose({ hideLegs: true })), cfg), "小腿被凳挡住仍可入框");
  const hud = LIFT.hudLines(cfg, feat);
  check(hud[0][0] === "肘角" && hud[1][0] === "肩角" && hud[2][0] === "躯干", `HUD 为肘角/肩角/躯干（${hud.map(x => x.join("")).join(" ")}）`);
  check(hud.every(x => /°$/.test(x[1]) && x[1] !== "–°"), "卧推 HUD 三个角度都有读数");

  const S = LIFT.Session("inclineDbBench", { view: "side" });
  const ready = drive(S, Array.from({ length: 50 }, () => inclinePose({ elbowDeg: 162 })));
  check(ready.last.phase === "capture", `准备稳定后进入捕捉（${ready.last.phase}）`);
  const reps = [];
  for (let r = 0; r < 4; r++) {
    for (let i = 0; i < 12; i++) reps.push(inclinePose({ elbowDeg: 162 - i * 8 }));
    for (let i = 0; i < 12; i++) reps.push(inclinePose({ elbowDeg: 66 + i * 8 }));
  }
  const done = drive(S, reps, ready.t);
  check(done.last.reps === 4, `上斜哑铃卧推数出 ${done.last.reps}/4 次`);
  check(done.last.hud && done.last.hud[0][0] === "肘角", "捕捉中 HUD 持续给出肘角");
}

console.log("\n坐姿上肢：高位下拉不要求脚在髋下方");
{
  const cfg = LIFT.configOf("pulldown");
  const feat = LIFT.features(seatedPose({ pull: 0 }));
  check(feat.upperOk && LIFT.inFrame(feat, cfg), "坐姿下拉上肢链完整即可入框");
  const S = LIFT.Session("pulldown", { view: "back" });
  const ready = drive(S, Array.from({ length: 50 }, () => seatedPose({ pull: 0 })));
  check(ready.last.phase === "capture" || ready.last.phase === "hold", `坐姿准备阶段 ${ready.last.phase}`);
  const seq = [];
  for (let r = 0; r < 3; r++) {
    for (let i = 0; i < 12; i++) seq.push(seatedPose({ pull: i / 11 }));
    for (let i = 0; i < 12; i++) seq.push(seatedPose({ pull: 1 - i / 11 }));
  }
  const done = drive(S, seq, ready.t);
  check(done.last.reps >= 2, `坐姿下拉至少数出 ${done.last.reps} 次`);
}

console.log("\n站立动作仍过滤半身幻觉");
{
  const fake = halfBodyHallucination();
  const feat = LIFT.features(fake);
  check(!LIFT.inFrame(feat, LIFT.configOf("squat")), "半身幻觉骨架不能进入站立深蹲捕捉");
  check(!LIVE.features(fake, { mode: "stand" }).reliable, "live.js 站立门槛同样拒绝半身幻觉");
  const S = LIVE.Session("squat");
  let st;
  for (let i = 0; i < 10; i++) st = S.push(fake, i / 30);
  check(S.summary().n === 0 && st.reps === 0, "半身幻觉不计数");
}

console.log(fail ? `\n${fail} 项失败 ✗` : "\n全部通过 ✓");
process.exit(fail ? 1 : 0);
