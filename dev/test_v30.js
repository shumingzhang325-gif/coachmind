// v3.0：10 大动作模式、举重/RDL/自定义动作、One-Euro 与 3D 角、遮挡过滤、杠铃轨迹、体测修正、证据包与 DeepSeek 解析
const MOVES = require("../moves.js");
const LIFT = require("../lift.js");
const F = require("../fitness.js");
const C = require("../coach.js");

let fail = 0;
const check = (ok, msg) => { console.log((ok ? "✓ " : "✗ ") + msg); if (!ok) fail++; };

console.log("10 大动作模式与动作库");
{
  const ids = Object.keys(MOVES.PATTERNS);
  ["squat", "hinge", "hpush", "vpush", "hpull", "vpull", "unilateral", "core", "olympic", "sprint_jump"]
    .forEach(p => check(ids.includes(p) && MOVES.PATTERNS[p].name, `模式 ${p}`));
  check(ids.length === 10, `模式正好 10 个（现在 ${ids.length}）`);
  const cat = MOVES.catalog();
  check(F.EX.length === 71 && F.EX.every(e => MOVES.byId(e.id)), `健身库 ${F.EX.length} 个动作全部进入统一动作库`);
  ["rdl", "kneeClean", "hangClean", "squatClean", "powerSnatch", "squatSnatch", "pushPress", "jerk", "rackPull", "sprint", "standJump"]
    .forEach(id => check(!!MOVES.byId(id), `内置动作 ${id}`));
  check(MOVES.byId("rdl").pattern === "hinge" && MOVES.byId("kneeClean").pattern === "olympic", "RDL 走髋铰链，膝上高翻走奥林匹克");
  check(LIFT.configOf("kneeClean") && LIFT.configOf("kneeClean").pattern === "olympic", "举重动作可进入实时检测配置");
  check(LIFT.configOf("rdl") && LIFT.configOf("rdl").primaryView === "side", "罗马尼亚硬拉推荐侧面");
  ["rdl", "luomaniya", "罗马尼亚", "RDL"].forEach(q => check(MOVES.search(q).some(m => m.id === "rdl"), `搜索「${q}」能找到罗马尼亚硬拉`));
  check(MOVES.search("高翻").some(m => m.id === "kneeClean" || m.id === "clean"), "中文关键词能搜到高翻类");
  check(MOVES.search("", { pattern: "olympic" }).every(m => m.pattern === "olympic") && MOVES.search("", { pattern: "olympic" }).length >= 6, "按类型筛选奥林匹克");
  check(MOVES.search("", { muscle: "腘绳" }).some(m => m.id === "rdl"), "按肌群筛选腘绳肌");
}

console.log("\n自定义动作增删查");
{
  MOVES.removeCustom("custom_test_rdl");
  const bad = MOVES.addCustom({ name: "", pattern: "hinge" });
  check(!bad.ok, "空名称不能创建");
  const badP = MOVES.addCustom({ name: "测试动作", pattern: "nope" });
  check(!badP.ok, "未知模式不能创建");
  const add = MOVES.addCustom({ id: "custom_test_rdl", name: "壶铃硬拉变式", pattern: "hinge", equip: "壶铃", muscles: "腘绳肌" });
  check(add.ok && add.move.custom && MOVES.byId("custom_test_rdl"), "创建自定义动作后可按 id 取回");
  check(MOVES.search("壶铃硬拉").some(m => m.id === "custom_test_rdl"), "自定义动作可被搜索");
  check(LIFT.configOf("custom_test_rdl") && LIFT.configOf("custom_test_rdl").pattern === "hinge", "自定义动作可进入实时检测");
  const up = MOVES.updateCustom("custom_test_rdl", { name: "壶铃罗马尼亚硬拉", pattern: "hinge" });
  check(up.ok && MOVES.byId("custom_test_rdl").name === "壶铃罗马尼亚硬拉", "自定义动作可编辑");
  MOVES.removeCustom("custom_test_rdl");
  check(!MOVES.byId("custom_test_rdl"), "自定义动作可删除");
  check(MOVES.ymd(MOVES.parseYmd("2026-10-01")) === "2026-10-01" && C.ymd(C.parseYmd("2026-03-09")) === "2026-03-09", "日期走本地 ymd/parseYmd");
}

function blank() { return Array.from({ length: 33 }, () => [0, 0, 0]); }
function put(lm, i, x, y, v = 0.95, z) { lm[i] = z == null ? [x, y, v] : [x, y, v, z]; }
function squatPose(depth, opt = {}) {
  const lm = blank();
  const kneeY = 300 + depth * 40, hipY = 210 + depth * 50, shY = 90 + depth * 20;
  const vis = opt.vis == null ? 0.95 : opt.vis;
  put(lm, 11, 150, shY, vis); put(lm, 12, 190, shY, vis);
  put(lm, 13, 145, shY + 40); put(lm, 14, 195, shY + 40);
  put(lm, 15, 148, shY + 80); put(lm, 16, 192, shY + 80);
  put(lm, 23, 155, hipY, vis); put(lm, 24, 185, hipY, vis);
  put(lm, 25, 150, kneeY, vis); put(lm, 26, 190, kneeY, vis);
  put(lm, 27, 148, 380, vis); put(lm, 28, 192, 380, vis);
  put(lm, 29, 146, 388); put(lm, 30, 194, 388);
  put(lm, 31, 150, 392); put(lm, 32, 190, 392);
  put(lm, 0, 170, shY - 30);
  return lm;
}
function worldFrom(pose) {
  return pose.map(p => p ? [p[0] / 200, -p[1] / 200, p[2], 0.1] : p);
}

console.log("\nOne-Euro、3D 角与低置信度过滤");
{
  const f = MOVES.OneEuro(), xs = [], ys = [];
  for (let i = 0; i < 240; i++) { const v = 80 + ((i * 17) % 7) - 3; xs.push(v); ys.push(f.filter(v, i / 30)); }
  const sd = a => { const m = a.reduce((s, v) => s + v, 0) / a.length; return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length); };
  check(sd(ys.slice(20)) < sd(xs.slice(20)) * 0.7, `静止抖动 ${sd(xs.slice(20)).toFixed(2)} → ${sd(ys.slice(20)).toFixed(2)}`);
  const fast = MOVES.OneEuro(1.7, 0.08);
  let peakRaw = 0, peakF = 0, prev = 0, prevF = 0;
  for (let i = 0; i < 30; i++) {
    const v = i < 10 ? 0 : (i - 10) * 12;
    const fv = fast.filter(v, i / 60);
    if (i) { peakRaw = Math.max(peakRaw, Math.abs(v - prev) * 60); peakF = Math.max(peakF, Math.abs(fv - prevF) * 60); }
    prev = v; prevF = fv;
  }
  check(peakF > peakRaw * 0.7, `爆发动作峰值速度保留 ${peakF.toFixed(1)} / ${peakRaw.toFixed(1)}`);

  const pose = squatPose(0.2);
  const world = worldFrom(pose);
  const a3 = MOVES.jointAngle(pose, world, 23, 25, 27);
  const a2 = MOVES.jointAngle(pose, null, 23, 25, 27);
  check(a3.space === "3d" && Number.isFinite(a3.deg), `有世界坐标时走 3D 角 ${a3.deg.toFixed(1)}°`);
  check(a2.space === "2d" && Number.isFinite(a2.deg), `缺失世界坐标时降级 2D 角 ${a2.deg.toFixed(1)}°`);
  const right = [[0, 0, 1, 0], [0, 1, 1, 0], [1, 1, 1, 0]];
  check(Math.abs(MOVES.ang3(right[0], right[1], right[2]) - 90) < 0.5, "3D 直角约为 90°");

  const low = squatPose(0.2, { vis: 0.4 });
  const filtered = MOVES.filterVisibility(low);
  check(filtered.occluded && filtered.frame[25][2] === 0, "visibility < 0.6 的膝点被过滤");
  const hidden = MOVES.jointAngle(filtered.frame, null, 23, 25, 27);
  check(!Number.isFinite(hidden.deg), "低置信度关节点不输出角度");
}

console.log("\n杠铃轨迹与四层标准");
{
  const pose = [];
  for (let i = 0; i < 40; i++) {
    const t = i / 39;
    const depth = t < 0.45 ? t / 0.45 : 1 - (t - 0.45) / 0.55;
    const lm = squatPose(Math.max(0, depth));
    lm[15][0] += t * 18; lm[16][0] += t * 18;
    lm[15][1] -= t * 50; lm[16][1] -= t * 50;
    pose.push(lm);
  }
  const bar = MOVES.barPath(pose, 30, 0.002);
  check(bar.ok && bar.horizontal_px > 5 && bar.peak_vy > 0, `杠铃水平偏移 ${bar.horizontal_px} px，峰值上升速度 ${bar.peak_vy}`);
  const world = pose.map(worldFrom);
  const rdl = MOVES.analyzeMove(pose, world, 30, "rdl", { profile: {} });
  check(rdl.ok && rdl.layers.length === 4, "分析输出四层标准");
  check(rdl.layers[0].name.includes("安全") && rdl.layers[1].name.includes("动作目标") && rdl.layers[2].name.includes("解剖") && rdl.layers[3].name.includes("纵向"), "四层名称完整");
  check(rdl.metrics.space === "3d", "有 world landmarks 时报告 3D");
  const noW = MOVES.analyzeMove(pose, null, 30, "rdl", {});
  check(noW.metrics.space === "2d" && noW.notes.some(n => /2D/.test(n)), "无 3D 时优雅降级");
  const occPose = pose.map(f => { const g = f.map(p => p.slice()); g[25][2] = 0.3; g[26][2] = 0.3; return g; });
  const occ = MOVES.analyzeMove(occPose, null, 30, "squat", {});
  check(occ.occluded && occ.notes.some(n => /遮挡/.test(n)), "遮挡时报告提示已自动过滤");

  const base = MOVES.adjustThresholds({}, {});
  const longF = MOVES.adjustThresholds({}, { anthro: { ratios: { femurTorso: 0.62, femurTibia: 1.1, armTorso: 0.7 }, profile: { longFemur: true } } });
  check(longF.adjusted && longF.th.trunkMax > base.th.trunkMax, `长股骨放宽躯干上限 ${base.th.trunkMax} → ${longF.th.trunkMax}`);
  const ankle = MOVES.adjustThresholds({}, { limits: { ankle: "notable" } });
  check(ankle.adjusted && ankle.th.kneeDepth > base.th.kneeDepth && ankle.notes.some(n => /踝/.test(n)), "踝背屈受限会修正下蹲深度");
  const report = MOVES.analyzeMove(pose, world, 30, "squat", { profile: { limits: { ankle: "notable" }, anthro: { ratios: { femurTorso: 0.62 }, profile: { longFemur: true } } } });
  check(report.notes.some(n => /体测结构修正/.test(n)) && report.layers[2].hits.some(h => /已按你的体测结构修正标准/.test(h.text)), "报告写明已按体测结构修正标准");

  const oly = MOVES.analyzeMove(pose, world, 60, "kneeClean", { scale: 0.002 });
  check(oly.bar && oly.bar.ok && oly.triple && oly.triple.hip_s != null, "膝上高翻输出杠铃轨迹与三关节伸展时机");
  check(oly.camera.view === "side" && /正面/.test(oly.camera.relay), "举重推荐侧面并提示补正面");
}

console.log("\n证据包与 DeepSeek 解析");
{
  const pose = Array.from({ length: 20 }, (_, i) => squatPose(i < 10 ? i / 10 : (20 - i) / 10));
  const an = MOVES.analyzeMove(pose, pose.map(worldFrom), 30, "rdl", { profile: { injuries: [{ part: "lumbar", status: "history" }] } });
  const pack = MOVES.evidencePack({
    date: "2026-12-26", move: an.move, metrics: an.metrics, layers: an.layers,
    profile: { injuries: [{ part: "lumbar", status: "history" }], limits: { hinge: "mild" } },
    feel: "腰有点紧", view: "侧面", occluded: an.occluded,
  });
  check(/结构化证据包/.test(pack) && /罗马尼亚硬拉/.test(pack) && /四层规则/.test(pack) && /腰有点紧/.test(pack), "证据包含动作、四层规则与体感");
  check(!/sk-|apiKey|Bearer /.test(pack), "证据包不含密钥");
  check(MOVES.SYSTEM_PROMPT.includes("①") && MOVES.SYSTEM_PROMPT.includes("④"), "系统提示词要求四段式输出");

  const parsed = MOVES.parseDeepSeek({
    choices: [{ message: { content: "① 核心现象确认\n膝微屈不够固定。\n② 跨维度根因假设（串联体态/骨节/体感）\n髋铰链幅度不足。\n③ 下一组立刻执行的 1–2 条动作提示\n先把髋往后推。\n④ 单变量排查实验与器械/热身微调\n只改站距再拍一次。" } }],
  });
  check(parsed.ok && /膝微屈/.test(parsed.sections.confirm) && /髋往后推/.test(parsed.sections.cue) && /站距/.test(parsed.sections.experiment), "能解析 DeepSeek 四段式回复");
  const raw = MOVES.parseDeepSeek("① 现象\nA\n② 根因\nB\n③ 提示\nC\n④ 实验\nD");
  check(raw.ok && raw.sections.cause.includes("B"), "纯文本回复也能分段");

  const s0 = MOVES.defaultAiSettings();
  check(s0.baseUrl === "https://coachmind-deepseek-proxy.vercel.app" && s0.model === "deepseek-chat" && s0.apiKey === "", "默认 Base URL 为 Vercel 代理，Key 为空");
  MOVES.saveAiSettings({ baseUrl: "https://example.workers.dev", model: "deepseek-reasoner", apiKey: "local-only" });
  const s1 = MOVES.loadAiSettings();
  check(s1.baseUrl === "https://example.workers.dev" && s1.model === "deepseek-reasoner" && s1.apiKey === "local-only", "设置只写在本地存储");
  const body = MOVES.buildChatBody(pack, s1);
  check(body.model === "deepseek-reasoner" && body.messages[0].role === "system" && body.messages[1].content.includes("证据包"), "请求体含系统提示与证据包");
  MOVES.saveAiSettings({ baseUrl: "https://api.deepseek.com", apiKey: "" });
  check(!MOVES.hasAiKey(), "直连官方地址且清空 Key 后回到未配置状态");
  MOVES.saveAiSettings({ apiKey: "" });
  check(MOVES.hasAiKey() && MOVES.loadAiSettings().baseUrl === "https://coachmind-deepseek-proxy.vercel.app", "清空 Key 后回到默认 Vercel 代理，可无 Key 调用");
}

console.log(fail ? `\n${fail} 项失败 ✗` : "\n全部通过 ✓");
process.exit(fail ? 1 : 0);
