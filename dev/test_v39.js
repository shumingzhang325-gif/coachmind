// v3.9：DeepSeek 默认走 Vercel 代理；无 Key 时代理可调用；直连官方地址仍需 Key
const fs = require("fs");

if (typeof localStorage === "undefined") {
  const mem = {};
  global.localStorage = {
    getItem: k => (Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null),
    setItem: (k, v) => { mem[k] = String(v); },
    removeItem: k => { delete mem[k]; },
  };
}

const MOVES = require("../moves.js");

let fail = 0;
const check = (ok, msg) => { console.log((ok ? "✓ " : "✗ ") + msg); if (!ok) fail++; };
const PROXY = "https://coachmind-deepseek-proxy.vercel.app";
const OFFICIAL = "https://api.deepseek.com";

function resetAiStore() {
  try { localStorage.removeItem(MOVES.STORE_AI); } catch (e) { /* 忽略 */ }
}

console.log("默认代理与无 Key 调用");
{
  resetAiStore();
  const d = MOVES.defaultAiSettings();
  check(d.baseUrl === PROXY && d.apiKey === "" && d.model === "deepseek-chat", "默认 Base URL 是 Vercel 代理，Key 为空");
  const loaded = MOVES.loadAiSettings();
  check(loaded.baseUrl === PROXY && loaded.apiKey === "", "从未保存设置时读到默认 Vercel 代理");
  check(MOVES.isKeylessProxy(PROXY) && MOVES.isKeylessProxy("https://example.workers.dev") && MOVES.isKeylessProxy("https://my-proxy.example.com"), "Vercel / workers.dev / 自定义代理都算无 Key 可用");
  check(!MOVES.isKeylessProxy(OFFICIAL) && MOVES.isOfficialDeepSeek(OFFICIAL) && MOVES.isOfficialDeepSeek(OFFICIAL + "/"), "直连 api.deepseek.com 不算无 Key 代理");
  check(MOVES.canUseAi({ baseUrl: PROXY, apiKey: "" }) && MOVES.hasAiKey(), "默认 Vercel 代理无本地 Key 时 hasAiKey / canUseAi 放行");
  check(MOVES.canUseAi({ baseUrl: "https://coachmind.workers.dev", apiKey: "" }), "workers.dev 代理无本地 Key 时放行");
  check(!MOVES.canUseAi({ baseUrl: OFFICIAL, apiKey: "" }), "直连 https://api.deepseek.com 且无 Key 时拦截");
  check(MOVES.canUseAi({ baseUrl: OFFICIAL, apiKey: "sk-local" }), "直连官方地址但本机有 Key 时放行");
}

console.log("\n旧默认升级与手动改回官方地址");
{
  resetAiStore();
  localStorage.setItem(MOVES.STORE_AI, JSON.stringify({ baseUrl: OFFICIAL, model: "deepseek-chat", apiKey: "" }));
  const up = MOVES.loadAiSettings();
  check(up.baseUrl === PROXY && up.apiKey === "", "旧用户仍停在官方默认地址且没有 Key 时，自动升到 Vercel 代理");

  localStorage.setItem(MOVES.STORE_AI, JSON.stringify({ baseUrl: OFFICIAL, model: "deepseek-chat", apiKey: "sk-keep" }));
  const kept = MOVES.loadAiSettings();
  check(kept.baseUrl === OFFICIAL && kept.apiKey === "sk-keep", "旧用户已填官方 Key 时，继续直连官方地址");

  MOVES.saveAiSettings({ baseUrl: OFFICIAL, model: "deepseek-chat", apiKey: "" });
  const manual = MOVES.loadAiSettings();
  check(manual.baseUrl === OFFICIAL && !MOVES.hasAiKey(), "用户在设置里改回官方地址后保持该地址，且无 Key 不能调用");

  MOVES.saveAiSettings({ baseUrl: "https://my.workers.dev/", model: "deepseek-reasoner", apiKey: "" });
  const worker = MOVES.loadAiSettings();
  check(worker.baseUrl === "https://my.workers.dev" && MOVES.hasAiKey(), "自定义 workers.dev 代理去掉末尾斜杠后仍可无 Key 调用");
}

console.log("\n401 提示与界面文案");
{
  const vercel401 = MOVES.aiHttpError(401, { error: "未配置 DeepSeek Key" }, PROXY);
  check(/DEEPSEEK_API_KEY/.test(vercel401) && /Vercel/.test(vercel401) && /个人 Key/.test(vercel401), "Vercel 代理 401 提示去 Environment Variables 加 DEEPSEEK_API_KEY，或本机粘贴 Key");
  const official401 = MOVES.aiHttpError(401, { error: { message: "未配置 DeepSeek Key" } }, OFFICIAL);
  check(/个人 Key/.test(official401) && !/Environment Variables/.test(official401), "非 Vercel 地址的同类 401 提示填写个人 Key 或改用代理");
  check(MOVES.aiHttpError(500, { error: "boom" }, PROXY) === "boom", "其它错误仍返回接口原文");

  const html = fs.readFileSync("../index.html", "utf8");
  const app = fs.readFileSync("../app.js", "utf8");
  const sw = fs.readFileSync("../sw.js", "utf8");
  check(html.includes(PROXY) && /Key 可以留空/.test(html) && /使用 Vercel 代理时可留空/.test(html), "设置面板写出默认代理，并说明 Key 可留空");
  check(/\.ai-set \{[^}]*z-index:\s*50/.test(html) && /\.ai-card \{[^}]*max-height:\s*calc\(100dvh/.test(html) && /\.ai-card \{[^}]*overflow:\s*auto/.test(html), "设置面板盖过底栏，小屏高度不超过视口并可滚动");
  check(!/workers\.dev/.test(app), "app.js 不再只把 workers.dev 当成无 Key 代理");
  check(/canUseAi/.test(app) && /aiHttpError/.test(app) && /DEEPSEEK_API_KEY/.test(fs.readFileSync("../moves.js", "utf8")), "调用前走 canUseAi，失败时走统一 401 文案");
  check(/coachmind-v40/.test(sw), "Service Worker 缓存名升到 coachmind-v40");
}

console.log(fail ? `\n${fail} 项失败 ✗` : "\n全部通过 ✓");
process.exit(fail ? 1 : 0);
