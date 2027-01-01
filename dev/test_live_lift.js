// 实时举铁结算：正面侧平举识别机位、左右不对称与耸肩明细、有效框架次数、3D 回放红标
const LIFT = require("../lift.js");
const MOVES = require("../moves.js");
const R = require("../replay3d.js");
const fs = require("fs");

let fail = 0;
const check = (ok, msg) => { console.log((ok ? "✓ " : "✗ ") + msg); if (!ok) fail++; };

console.log("侧平举推荐机位");
{
  const mv = MOVES.byId("lateral");
  check(mv && mv.view === "front" && /正面/.test(mv.viewName), "动作库把哑铃侧平举标成正面拍摄");
  check(mv && !/侧面看完后，建议补拍正面/.test(mv.relay || ""), "侧平举不再使用侧面接力套话");
  const cfg = LIFT.configOf("lateral");
  check(cfg && cfg.primaryView === "front" && cfg.secondaryView === "side", "检测配置主视角正面、复查侧面");
}

console.log("\n正面 13 次侧平举：左右不对称 + 后程耸肩");
{
  const demo = LIFT.demoFrontLateralSet({ reps: 13, fps: 30 });
  const frontRatio = LIFT.viewRatio(demo.frames[20]);
  check(frontRatio > 0.45, `准备帧肩宽/躯干 ${frontRatio.toFixed(2)}，判定正面`);
  const detected = LIFT.detectView(demo.frames);
  check(detected.view === "front" && detected.badge === "已按正面视角分析", `整组识别为正面（${detected.view} ${detected.ratio}）`);

  const S = LIFT.Session("lateral", { view: "side" });
  demo.frames.forEach((lm, i) => S.push(lm, demo.times[i]));
  const r = S.result();
  const blob = JSON.stringify(r);
  check(r.reps === 13, `数出 ${r.reps}/13 次`);
  check(r.detectedView === "front" && r.viewBadge === "已按正面视角分析", "结算按真实正面视角，不沿用传入的侧面默认值");
  check(!/侧面看完后，建议补拍正面/.test(blob), "正面拍完后不出现「侧面看完后，建议补拍正面」");
  check(r.complementary && /已按正面视角分析/.test(r.complementary.text) && /补拍侧面/.test(r.complementary.text), `互补机位提示：${r.complementary && r.complementary.text}`);
  check((r.symmetryNotes || []).some(t => /右/.test(t) && /左/.test(t) && /高度差/.test(t)), `对称性明细：${(r.symmetryNotes || [])[0]}`);
  check(r.highSide === "右" && r.lowSide === "左", `指出右侧偏高、左侧偏低（${r.highSide}/${r.lowSide}）`);
  check((r.stabilityNotes || []).some(t => /耸肩/.test(t) && /10/.test(t)), `稳定度明细含后程耸肩：${(r.stabilityNotes || [])[0]}`);
  check(r.effectiveReps === 9 && /第 10/.test(r.frameworkText) && /有效框架/.test(r.frameworkText), `框架红线：${r.frameworkText}`);
  check((r.nextCues || []).length >= 2 && (r.nextCues || []).some(t => /肩胛平面|耸肩|控速/.test(t)), `下一组改法：${(r.nextCues || []).join("；")}`);
  check(r.stability < 100 && r.symmetry < 90, `分数被扣：稳定度 ${r.stability}　对称性 ${r.symmetry}`);

  const replay = LIFT.liveReplayPack(demo.frames, demo.frames.map(() => null), Object.assign({ name: "哑铃侧平举", pattern: "vpush" }, r), { W: demo.W, H: demo.H, srcFps: 30 });
  check(replay.n >= 60 && replay.n <= 240, `3D 回放帧数 ${replay.n}（降采样后仍可拖动）`);
  check(replay.pose.every(Boolean) && replay.world.every(Boolean), "回放同时保留 2D 关键点与 3D 世界坐标（缺世界坐标时回退）");
  check(replay.redCount >= 1 && replay.timeline.events.some(e => e.red && e.why), `时间轴红标 ${replay.redCount} 个`);
  check(replay.timeline.events.some(e => e.red && /耸肩|偏高|框架/.test(e.why || "")), "红标写明耸肩或左右偏高");
  const tl = R.buildTimeline(replay.pose, replay.world, replay.fps, { pattern: "vpush", name: "哑铃侧平举" }, { broken: true, text: r.frameworkText });
  check(tl.n === replay.n, "replay3d 时间轴可直接吃这组回放帧");
}

console.log("\n界面不再输出空结算");
{
  const app = fs.readFileSync(__dirname + "/../app.js", "utf8");
  const html = fs.readFileSync(__dirname + "/../index.html", "utf8");
  check(!/MOVES\.byId\(LV\.drill\)\.relay/.test(app), "stopLive 不再把静态 relay 套话写进结算");
  check(/renderLiveLiftSummary/.test(app) && /保存到本次训练记录/.test(app) && /AI 解剖深度点评/.test(app), "结算页含诊断、保存与 AI 按钮");
  check(/liveSkel3d/.test(app) && /livePhaseTrk/.test(app), "结算页挂上 3D 回放与红标时间轴");
  check(/已按正面视角分析/.test(app) || /viewBadge/.test(app), "结算页展示检测到的视角徽章");
  check(/#F5F2EB/.test(html) && /#B8532F/.test(html) && /live-lift/.test(html), "Design 02 色板与结算样式仍在");
  check(/previewLiveLiftDemo/.test(app), "提供合成结算预览，便于无摄像头验收");
}

console.log(fail ? `\n${fail} 项失败 ✗` : "\n全部通过 ✓");
process.exit(fail ? 1 : 0);
