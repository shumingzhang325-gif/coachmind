/**
 * 知练 CoachMind · DeepSeek 转发模板（Cloudflare Worker，零依赖）
 *
 * 用途：把学员浏览器里的「结构化证据包」转到 DeepSeek，Key 只放在 Worker 密钥里，
 * 不必发给每一台手机。仓库和前端都不要写真实 Key。
 *
 * 部署（有 Cloudflare 账号即可）：
 * 1. 新建 Worker，把本文件贴进去。
 * 2. Settings → Variables 添加密钥：DEEPSEEK_API_KEY = 你的 DeepSeek Key
 *    可选变量：DEEPSEEK_BASE（默认 https://api.deepseek.com）
 *              ALLOW_ORIGIN（默认 *，正式使用请改成你的 GitHub Pages 域名）
 * 3. 部署后把 Worker 地址填进 App 的「API Base URL」，Key 栏可以留空
 *    （若 Worker 自己校验来源，也可继续让学员填自己的 Key，由本模板原样转发）。
 *
 * 请求：POST JSON，正文与 DeepSeek /chat/completions 相同。
 * 浏览器会带 Authorization: Bearer <学员本地 Key>；若请求没带 Key，则改用环境变量。
 */
export default {
  async fetch(request, env) {
    const origin = env.ALLOW_ORIGIN || "*";
    const cors = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (request.method !== "POST") {
      return new Response(JSON.stringify({ error: "只接受 POST" }), { status: 405, headers: { ...cors, "Content-Type": "application/json" } });
    }
    const base = (env.DEEPSEEK_BASE || "https://api.deepseek.com").replace(/\/$/, "");
    const incoming = request.headers.get("Authorization") || "";
    const key = incoming.replace(/^Bearer\s+/i, "").trim() || env.DEEPSEEK_API_KEY || "";
    if (!key) {
      return new Response(JSON.stringify({ error: "未配置 DeepSeek Key" }), { status: 401, headers: { ...cors, "Content-Type": "application/json" } });
    }
    let body;
    try { body = await request.text(); } catch (e) {
      return new Response(JSON.stringify({ error: "无法读取请求" }), { status: 400, headers: { ...cors, "Content-Type": "application/json" } });
    }
    const up = await fetch(base + "/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
      body,
    });
    const text = await up.text();
    return new Response(text, { status: up.status, headers: { ...cors, "Content-Type": "application/json" } });
  },
};
