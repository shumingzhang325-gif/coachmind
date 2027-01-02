/* 离线缓存：首次联网打开后，App、姿态模型和运算库都存在手机里，训练场没网也能用 */
const CACHE = "coachmind-v40";
// 离线包（模型和运算库，约 19 MB）单独放一个缓存：不进 CORE 的 addAll（弱网下一个大文件失败会让整个安装失败），
// 由 app.js 在首次打开后后台逐个下载；发版换 CACHE 名时也不删，免得每次重下 19 MB
const OFFLINE = "coachmind-offline-v1";
const CORE = ["./", "index.html", "app.js", "ui.js", "engine.js", "coach.js", "sports.js", "knowledge.js", "live.js", "brain.js", "hrload.js", "session.js", "method.js", "fitness.js", "food.js", "moves.js", "move-photos.js", "lift.js", "replay3d.js", "manifest.webmanifest", "icon.svg", "icon-180.png", "icon-192.png", "icon-512.png", "icon-512-maskable.png", "img/sport-diving.jpg", "img/sport-hypertrophy.jpg", "img/sport-sprint.jpg", "img/sport-longjump.jpg", "img/sport-weightlifting.jpg", "img/sport-distance.jpg", "img/sport-gymnastics.jpg", "img/sport-volleyball.jpg", "img/sport-badminton.jpg", "img/sport-tennis.jpg", "img/sport-basketball.jpg", "img/sport-football.jpg"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== OFFLINE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET" || req.url.startsWith("blob:")) return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === location.origin;
  const isLib = /jsdelivr\.net|storage\.googleapis\.com|npmmirror\.com|unpkg\.com/.test(url.host);
  if (!sameOrigin && !isLib) return;
  if (sameOrigin && /\.(html|js)$|\/$/.test(url.pathname)) {
    // 自己的代码：先联网取最新（no-cache：跳过浏览器 10 分钟的 HTTP 缓存，发布后马上生效），失败再用缓存
    e.respondWith(fetch(req.url, { cache: "no-cache" }).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put(req, c)); return r; }).catch(() => caches.match(req)));
    return;
  }
  // 模型和运算库：先用缓存（含独立离线包），没有再下载并存起来
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => {
    if (r.ok) { const c = r.clone(); caches.open(CACHE).then(x => x.put(req, c)); }
    return r;
  })));
});
