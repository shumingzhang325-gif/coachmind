// 3D 回放：投影与机位、重心/肩髋膝对称、时间轴红标、worldLandmarks 捕捉与 2D+z 回退
const R = require("../replay3d.js");

let fail = 0;
const check = (ok, msg) => { console.log((ok ? "✓ " : "✗ ") + msg); if (!ok) fail++; };

console.log("worldLandmarks 捕捉与回退");
{
  const packed = R.packWorldLm([
    { x: 0.1, y: 0.2, z: -0.05, visibility: 0.9 },
  ].concat(Array.from({ length: 32 }, (_, i) => ({ x: 0, y: 0, z: 0, visibility: 0.9 }))));
  check(packed[0][0] === 0.1 && packed[0][3] === -0.05 && packed[0][2] === 0.9, "MediaPipe 对象打包成 [x,y,vis,z]");

  const demo = R.demoSequence({ fps: 30 });
  check(R.worldLooksMetric(demo.world[0]), "示例世界坐标是合理的米制骨架");
  const cap = R.captureWorldFrame(demo.world[10], demo.pose[10], { W: demo.W, H: demo.H });
  check(cap.source === "world" && cap.world[23], "有合格 worldLandmarks 时直接保留");

  const cap2 = R.captureWorldFrame(null, demo.pose[10], { W: demo.W, H: demo.H });
  check(cap2.source === "fallback" && R.worldLooksMetric(cap2.world), "缺少 worldLandmarks 时用 2D+z 合成");

  const seq = R.ensureWorldSequence(demo.pose, demo.pose.map(() => null), { W: demo.W, H: demo.H });
  check(seq.usedFallback && seq.nFall === demo.N && seq.world.every(Boolean), "整段缺失世界坐标时全部回退");

  const seq2 = R.ensureWorldSequence(demo.pose, demo.world, { W: demo.W, H: demo.H });
  check(!seq2.usedFallback && seq2.nWorld === demo.N, "整段都有世界坐标时不走回退");
}

console.log("\n3D 投影与机位预设");
{
  const camF = R.camFromPreset("front");
  const camS = R.camFromPreset("side");
  const camB = R.camFromPreset("back");
  const camT = R.camFromPreset("top");
  const view = { w: 400, h: 400 };
  const L = [-0.18, 0.5, 0.03], Rs = [0.18, 0.5, 0.03];
  const pfL = R.projectPoint(L, camF, view), pfR = R.projectPoint(Rs, camF, view);
  check(pfL && pfR && pfL.x < pfR.x, "正面机位：左肩在画面左侧");
  const psL = R.projectPoint(L, camS, view), psR = R.projectPoint(Rs, camS, view);
  check(psL && psR && Math.abs(psL.x - psR.x) < Math.abs(pfL.x - pfR.x) * 0.45, "侧面机位：左右肩在画面上更靠近");
  const pbL = R.projectPoint(L, camB, view), pbR = R.projectPoint(Rs, camB, view);
  check(pbL && pbR && pbL.x > pbR.x, "背面机位：左右对调");
  const head = R.projectPoint([0, 0.7, 0], camT, view);
  const feet = R.projectPoint([0, -0.86, 0], camT, view);
  const headF = R.projectPoint([0, 0.7, 0], camF, view);
  const feetF = R.projectPoint([0, -0.86, 0], camF, view);
  check(head && feet && headF && feetF && Math.abs(head.y - feet.y) < Math.abs(headF.y - feetF.y) * 0.55, "俯视时机头与脚的屏幕高度差比起正面明显缩小");
  check(R.PRESET_ORDER.join() === "free,original,front,side,back,top", "六个机位预设齐全");
  const mid = R.lerpCam(camF, camS, 0.5);
  check(mid.az > camF.az && mid.az < camS.az, "机位切换可插值");
  const orb = R.orbitCam(camF, 40, -10, view);
  check(orb.preset === "free" && orb.az !== camF.az, "拖动进入自由机位");
  const zm = R.zoomCam(camF, 0.8);
  check(zm.dist < camF.dist, "缩放拉近相机");
  const names = R.PRESET_ORDER.map(id => R.PRESETS[id].name).join("");
  check(/自由/.test(names) && /原机位/.test(names) && /正面/.test(names) && /侧面/.test(names) && /背面/.test(names) && /俯视/.test(names), "机位中文名齐全");
}

console.log("\n重心偏移与肩髋膝对称");
{
  const clean = R.squatWorld(0.15, { cave: 0, shift: 0, drop: 0 });
  const fault = R.squatWorld(1, { cave: 1, shift: 0.09, drop: 0.04 });
  const a = R.frameSymmetry(clean);
  const b = R.frameSymmetry(fault);
  check(a.ok && Math.abs(a.shiftM) < R.TH.comShift, `干净深蹲重心接近中线（${(a.shiftM * 100).toFixed(1)} cm）`);
  check(b.ok && b.shiftM > R.TH.comShift && /右/.test(b.shiftDir), `故障帧报重心向右偏移（${(b.shiftM * 100).toFixed(1)} cm）`);
  check(!a.dropSide, "干净深蹲肩带不报偏低");
  check(!!b.dropSide && /右肩/.test(b.dropSide), "故障帧报右肩偏低");
  check(!(a.kneeL && a.kneeL.cave) && !(a.kneeR && a.kneeR.cave), "干净深蹲不误报膝内扣");
  check((b.kneeL && b.kneeL.cave) || (b.kneeR && b.kneeR.cave), "故障帧报膝内扣");
  check(b.flags.some(f => f.key === "com") && b.flags.some(f => /kval/.test(f.key)), "故障帧同时给出重心与膝内扣标记");
  const chips = R.chipText(b);
  check(chips.some(c => c.warn && /重心/.test(c.t)), "指标芯片标出重心偏移");
}

console.log("\n时间轴相位与红标");
{
  const demo = R.demoSequence({ fps: 30 });
  const tl = R.buildTimeline(demo.pose, demo.world, demo.fps, { pattern: "squat", name: "杠铃深蹲" }, null);
  check(tl.bottoms.length >= 1, `检出最低点 ${tl.bottoms.length} 个`);
  check(tl.phases.some(p => p.kind === "ecc") && tl.phases.some(p => p.kind === "con") && tl.phases.some(p => p.kind === "bottom"), "时间轴含离心 / 底部 / 向心");
  check(tl.events.some(e => e.kind === "bottom" && !e.red), "最低点可点击事件");
  check(tl.redCount >= 1 && tl.events.some(e => e.red && e.why), "红标含框架/代偿原因");
  const red = tl.events.find(e => e.red);
  check(red && Math.abs(red.frame - demo.faultFrames.squatBottom) < 18, `红标靠近故意做错的深蹲底部（帧 ${red && red.frame}）`);
  const seq = R.sequenceSymmetry(demo.pose, demo.world);
  check(seq.caveFrames > 0 && seq.shiftFrames > 0, "整段摘要统计到膝内扣与重心偏移");
  check(/教练/.test(seq.summary), "对称摘要注明需教练审核");
}

console.log("\n干净序列不误报红标");
{
  const fps = 30, pose = [], world = [];
  for (let i = 0; i < 48; i++) {
    const t = i / 47;
    const depth = t < 0.5 ? t * 2 : (1 - t) * 2;
    const w = R.squatWorld(depth * 0.7, { cave: 0, shift: 0, drop: 0 });
    world.push(w); pose.push(R.worldToPose2d(w, { W: 360, H: 640 }));
  }
  const tl = R.buildTimeline(pose, world, fps, { pattern: "squat", name: "杠铃深蹲" }, null);
  check(tl.redCount === 0, `干净深蹲不误报红标（现在 ${tl.redCount}）`);
}

console.log(fail ? `\n有失败 ${fail} ✗` : "\n全部通过 ✓");
process.exit(fail ? 1 : 0);
