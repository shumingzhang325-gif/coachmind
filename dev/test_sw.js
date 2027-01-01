// 离线缓存：CORE 不含大文件（addAll 不会因 19 MB 离线包失败）；激活新版本时保留离线包缓存；app.js 后台逐个缓存离线包
const fs = require("fs");
let ok = true; const chk = (c, m) => { console.log((c ? "✓ " : "✗ ") + m); if (!c) ok = false; };
const src = fs.readFileSync("../sw.js", "utf8"), app = fs.readFileSync("../app.js", "utf8");
const L = {}, self = { addEventListener: (t, f) => (L[t] = f), skipWaiting: () => {}, clients: { claim: () => {} } };
const deleted = [];
const caches = { keys: async () => ["coachmind-v1", "coachmind-offline-v1"], delete: async k => deleted.push(k), open: async () => ({ addAll: async () => {} }) };
const ctx = new Function("self", "caches", "location", src + "; return { CACHE, CORE, OFFLINE };")(self, caches, { origin: "https://x" });
chk(ctx.CACHE === "coachmind-v37", "缓存名 coachmind-v37");
chk(ctx.CORE.includes("method.js"), "CORE 含 method.js（体态因果、框架红线与饮食校准）");
chk(ctx.CORE.includes("ui.js"), "CORE 含 ui.js（Design 02 动效）");
chk(ctx.CORE.includes("icon.svg"), "CORE 含 icon.svg");
chk(ctx.CORE.includes("icon-512-maskable.png"), "CORE 含 maskable 图标");
chk(ctx.CORE.includes("session.js"), "CORE 含 session.js（v2.3 一分钟备课）");
chk(ctx.CORE.includes("fitness.js"), "CORE 含 fitness.js（健身增肌闭环）");
chk(ctx.CORE.includes("food.js"), "CORE 含 food.js（中式健身食材与配餐）");
chk(ctx.CORE.includes("lift.js"), "CORE 含 lift.js（举铁动作模式与实时检测）");
chk(ctx.CORE.includes("moves.js"), "CORE 含 moves.js（v3.0 全动作库与 AI 证据包）");
chk(ctx.CORE.includes("replay3d.js"), "CORE 含 replay3d.js（3D 骨架回放）");
chk(!ctx.CORE.some(f => /\.(task|wasm|mjs)$|mp4box|vision_wasm/.test(f)), "CORE 里没有模型和运算库");
chk(ctx.OFFLINE === "coachmind-offline-v1" && app.includes(`caches.open("${ctx.OFFLINE}")`), "app.js 与 sw.js 用同一个离线包缓存名");
let p; L.activate({ waitUntil: x => (p = x) });
p.then(() => {
  chk(deleted.includes("coachmind-v1") && !deleted.includes(ctx.OFFLINE), "激活新版本：删旧版缓存，保留离线包");
  for (const f of ["pose_landmarker_full.task", "vision_wasm_internal.wasm", "vision_wasm_internal.js", "vision_bundle.mjs", "mp4box.all.min.js"]) chk(app.includes(`["${f}"`), `离线包包含 ${f}`);
  chk(app.includes("正在下载离线包，约 19 MB") && app.includes("离线包已就绪"), "有下载中与完成提示");
  console.log(ok ? "\n全部通过 ✓" : "\n有失败 ✗"); process.exit(ok ? 0 : 1);
});
