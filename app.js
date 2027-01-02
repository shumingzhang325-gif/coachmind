/* 知练 CoachMind App：本机存储、视频逐帧处理、姿态估计、标定、结果展示 */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const TH = CM_THRESHOLDS, CARDS = CM_CARDS;
  // 识别运行时（由 Emscripten 编译）会调用全局函数 dbg() 输出调试信息。
  // 页面里任何 id="dbg" 的元素都会被浏览器当成全局变量 dbg，导致运行时崩溃；这里提前放一个真正的函数。
  for (const name of ["dbg"]) if (typeof window[name] !== "function") window[name] = (...args) => { try { console.debug("[识别运行时]", ...args); } catch (e) { /* 忽略 */ } };
  const MP_VERSION = "0.10.14";
  // 运算库来源：先用你自己网站上的文件，再依次尝试国内镜像和国外 CDN
  const LIB_SOURCES = [
    { name: "本站文件", bundle: new URL("vision_bundle.mjs", location.href).href, wasm: new URL(".", location.href).href.replace(/\/$/, "") },
    { name: "npmmirror 国内镜像", bundle: `https://registry.npmmirror.com/@mediapipe/tasks-vision/${MP_VERSION}/files/vision_bundle.mjs`, wasm: `https://registry.npmmirror.com/@mediapipe/tasks-vision/${MP_VERSION}/files/wasm` },
    { name: "jsDelivr", bundle: `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/vision_bundle.mjs`, wasm: `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm` },
    { name: "jsDelivr 备用", bundle: `https://fastly.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/vision_bundle.mjs`, wasm: `https://fastly.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm` },
    { name: "unpkg", bundle: `https://unpkg.com/@mediapipe/tasks-vision@${MP_VERSION}/vision_bundle.mjs`, wasm: `https://unpkg.com/@mediapipe/tasks-vision@${MP_VERSION}/wasm` },
  ];
  const MODEL_SOURCES = [
    { name: "你的网站", url: new URL("pose_landmarker_full.task", location.href).href },
    { name: "Google", url: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task" },
  ];
  const MP4BOX_SOURCES = ["mp4box.all.min.js", "https://registry.npmmirror.com/mp4box/0.5.2/files/dist/mp4box.all.min.js", "https://cdn.jsdelivr.net/npm/mp4box@0.5.2/dist/mp4box.all.min.js"];
  const WORK_LONG_SIDE = 1280;           // 处理分辨率：长边 1280 像素
  const MAX_SECONDS_WARN = 3;
  const ACTION_NAME = { sprint: "短跑", clean: "高翻 / 抓举", general: "动作分析", live: "实时捕捉", move: "动作库分析" };
  function actionLabel(o) {
    if (o && o.moveId && window.MOVES) { const m = MOVES.byId(o.moveId); if (m) return m.name; }
    if (o && o.action === "live" && o.drill && window.LIVE) { const d = LIVE.DRILLS.find(x => x.id === o.drill); if (d) return `实时　${d.name}`; }
    if (o && o.action === "live" && o.drill && window.MOVES) { const m = MOVES.byId(o.drill); if (m) return `实时　${m.name}`; }
    if (o && o.sportId && window.SPORTLIB) { const s = SPORTLIB.byId(o.sportId), t = SPORTLIB.tech(o.sportId, o.techId); if (s && t) return `${s.name}　${t.name}`; }
    return ACTION_NAME[o && o.action] || "";
  }
  function engineActionOf(moveId, fallback) {
    if (window.MOVES && moveId) {
      const e = MOVES.engineOf(moveId);
      if (e === "sprint" || e === "clean" || e === "general") return e;
    }
    return fallback || "general";
  }

  // ---------------- 工具 ----------------
  function toast(msg, ms = 2200) { const t = $("toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove("on"), ms); }
  function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const fmtDate = iso => { const d = new Date(iso); return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
  const round = (v, k = 3) => (Number.isFinite(v) ? Math.round(v * 10 ** k) / 10 ** k : null);

  // ---------------- 本机数据库（IndexedDB） ----------------
  let dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open("coachmind", 2);
      r.onupgradeneeded = () => {
        const d = r.result;
        for (const n of ["athletes", "analyses", "files"]) if (!d.objectStoreNames.contains(n)) d.createObjectStore(n, { keyPath: "id" });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  async function store(name, mode, fn) {
    const d = await db();
    return new Promise((res, rej) => {
      const tx = d.transaction(name, mode), st = tx.objectStore(name);
      const req = fn(st);
      tx.oncomplete = () => res(req && req.result);
      tx.onerror = () => rej(tx.error);
    });
  }
  const dbAll = name => store(name, "readonly", s => s.getAll());
  const dbPut = (name, obj) => store(name, "readwrite", s => s.put(obj));
  const dbDel = (name, id) => store(name, "readwrite", s => s.delete(id));
  const dbGet = (name, id) => store(name, "readonly", s => s.get(id));

  // ---------------- 视图切换 ----------------
  const S = {};                // 当前分析的状态
  window.__cmState = S;        // 便于排查问题
  // 实时动作捕捉的状态（放在前面：show() 离开页面时要用它关摄像头）
  const LV = { drill: "squat", kind: "test", facing: "environment", voice: true, stream: null, running: false, session: null, smoother: null, raf: 0, vfc: 0,
    t0: 0, n: 0, fpsT: 0, fpsN: 0, fps: 0, lastSpoken: "", lastSpokenT: 0, lastReps: 0, viewing: null,
    clip: [], lastClipT: -1, replay: null, lastResult: null };
  const LF = { exId: "", view: "", facing: "environment", voice: true, stream: null, running: false, session: null, raf: 0, vfc: 0,
    t0: 0, lastLm: null, lastKey: null, athleteId: null, fromFit: false, feel: "", result: null, compare: null, relay: null };
  let viewStack = ["home"];
  const VIEW_META = {
    home: { title: "", step: 0 }, sport: { title: "项目技术库", step: 0 }, new: { title: "选择视频", step: 1 }, calib: { title: "片段与标定", step: 2 },
    process: { title: "分析", step: 3 }, result: { title: "分析结果", step: 0 }, athlete: { title: "运动员", step: 0 },
    live: { title: "实时动作捕捉", step: 0 }, kb: { title: "知识库", step: 0 }, side: { title: "场边模式", step: 0 },
    fit: { title: "健身增肌", step: 0 }, lift: { title: "实时动作检测", step: 0 },
  };
  function show(v, push = true) {
    if (v !== "live" && LV.running) stopLive(false);   // 离开实时页面：关摄像头
    if (v !== "lift" && typeof stopLift === "function" && LF.running) stopLift(false);
    if (v !== "side" && typeof stopSide === "function") stopSide();   // 离开场边模式：停计时、释放屏幕常亮
    if (v !== "fit" && v !== "lift" && typeof stopFitRest === "function") stopFitRest();
    document.querySelectorAll("section.view").forEach(s => s.classList.toggle("on", s.id === "v-" + v));
    if (push && viewStack[viewStack.length - 1] !== v) viewStack.push(v);
    const m = VIEW_META[v];
    $("backBtn").hidden = v === "home";
    $("title").textContent = m.title;
    $("bar").classList.toggle("line", v !== "home");
    $("stepper").hidden = !m.step;
    $("stepper").querySelectorAll("i").forEach((el, k) => el.classList.toggle("on", k < m.step));
    window.scrollTo(0, 0);
    $("bar").hidden = v === "home";
    if (v === "home") { viewStack = ["home"]; stopPlayback(); renderHome(); renderPeople(); renderSports(); renderModelState(); playHeroVid(); } else { const hv = $("heroVid"); if (hv) hv.pause(); }
    if (window.CMUI && typeof CMUI.onView === "function") CMUI.onView(v);
  }
  $("backBtn").onclick = () => {
    if (S.processing) { S.cancel = true; return; }
    viewStack.pop();
    const prev = viewStack[viewStack.length - 1] || "home";
    if (prev === "athlete" && A.cur) { openAthlete(A.cur.id, A.pane); return; }
    show(prev === "process" ? "calib" : prev, false);
  };

  // ---------------- 首页 ----------------
  let athleteFilter = null;
  function renderToday() {
    const d = new Date(), wk = "日一二三四五六"[d.getDay()];
    $("today").innerHTML = `<b>${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}</b>星期${wk}`;
  }
  async function renderHome() {
    const [athletes, analyses] = await Promise.all([dbAll("athletes"), dbAll("analyses")]);
    const chips = $("athleteFilter");
    chips.innerHTML = athletes.length > 1 ? [`<button aria-pressed="${!athleteFilter}" data-a="">全部</button>`]
      .concat(athletes.map(a => `<button aria-pressed="${athleteFilter === a.id}" data-a="${a.id}">${esc(a.name)}</button>`)).join("") : "";
    chips.querySelectorAll("button").forEach(b => b.onclick = () => { athleteFilter = b.dataset.a || null; renderHome(); });
    const list = analyses.filter(a => !athleteFilter || a.athleteId === athleteFilter).sort((a, b) => b.id - a.id);
    $("historyList").innerHTML = list.length ? list.map(a => {
      const d = new Date(a.date);
      const [val, unit] = a.action === "live"
        ? (a.drill === "cmj" && a.summary.heightBest != null ? [(a.summary.heightBest * 100).toFixed(1), "cm 最好"] : a.drill === "balance" && a.summary.holdBest != null ? [a.summary.holdBest.toFixed(1), "s 最长"] : [String(a.summary.n || 0), a.drill === "highknee" ? "步" : "次"])
        : a.action === "sprint"
        ? [a.summary.contact_time_s != null ? a.summary.contact_time_s.toFixed(3) : "–", "s 触地"]
        : a.action === "general"
        ? (a.summary.jump_height_cm != null ? [a.summary.jump_height_cm.toFixed(1), "cm 跳高"] : [a.summary.knee_min_deg != null ? a.summary.knee_min_deg.toFixed(0) : "–", "° 最小膝角"])
        : [a.summary.peak_bar_velocity_mps != null ? a.summary.peak_bar_velocity_mps.toFixed(2) : "–", "m/s 峰速"];
      const n = a.action === "live" ? (a.faults || []).reduce((t, f) => t + f.n, 0) : (a.hits || []).length;
      const tag = a.reviewed ? `<span class="ok">教练已确认</span>` : n ? `<span class="flag">${n} 个待查问题</span>` : "";
      return `<li><button data-id="${a.id}">
        <span class="d"><b>${String(d.getDate()).padStart(2, "0")}</b>${d.getMonth() + 1}月</span>
        <span><span class="who">${esc(a.athleteName || "未指定")}</span><br><span class="what">${esc(actionLabel(a))}　${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}</span></span>
        <span class="val">${val}<small>${unit}</small>${tag}</span></button></li>`;
    }).join("") : `<li class="blank">还没有记录。选一个动作，分析第一段视频。</li>`;
    $("historyList").querySelectorAll("button[data-id]").forEach(b => b.onclick = () => { const rec = list.find(x => x.id === Number(b.dataset.id)); if (rec && rec.action === "live") openLiveSaved(rec); else openSaved(Number(b.dataset.id)); });
  }
  document.querySelectorAll(".lane").forEach(b => b.onclick = () => startNew(b.dataset.action));

  // ---------------- 新建分析 ----------------
  async function startNew(action, opts = {}) {
    for (const k of Object.keys(S)) delete S[k];
    S.sportId = opts.sportId || null; S.techId = opts.techId || null;
    S.moveId = opts.moveId || opts.techId || (action === "sprint" ? "sprint" : action === "clean" ? "clean" : "general");
    S.action = engineActionOf(S.moveId, action);
    $("newTitle").textContent = S.sportId ? actionLabel(S) : ((window.MOVES && MOVES.byId(S.moveId) && MOVES.byId(S.moveId).name) || ACTION_NAME[S.action] || "视频") + "分析";
    $("markerField").hidden = S.action !== "sprint";
    $("fileInfo").innerHTML = ""; $("fpsBox").hidden = true; $("fileInput").value = ""; $("pickBox").hidden = false;
    renderMovePicker();
    await renderAthleteSelect(opts.athleteId);
    show("new");
  }
  async function renderAthleteSelect(selectId) {
    const athletes = (await dbAll("athletes")).sort((a, b) => a.name.localeCompare(b.name, "zh"));
    const sel = $("athleteSel");
    sel.innerHTML = athletes.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join("") + `<option value="__new">＋ 添加运动员</option>`;
    const want = selectId || athleteFilter || localStorage.getItem("cm_lastAthlete");
    if (want && athletes.some(a => a.id === want)) sel.value = want;
    else if (!athletes.length) sel.value = "__new";
    $("addAthleteRow").hidden = sel.value !== "__new";
  }
  $("athleteSel").onchange = () => { $("addAthleteRow").hidden = $("athleteSel").value !== "__new"; if (!$("addAthleteRow").hidden) $("newAthleteName").focus(); };
  $("addAthleteBtn").onclick = async () => {
    const name = $("newAthleteName").value.trim();
    if (!name) { toast("请输入姓名或编号"); return; }
    const a = { id: "a" + Date.now(), name, created: new Date().toISOString() };
    await dbPut("athletes", a);
    $("newAthleteName").value = "";
    await renderAthleteSelect(a.id);
    toast(`已添加 ${name}`);
  };

  function loadScriptFrom(urls) {
    return urls.reduce((p, url) => p.then(ok => ok || new Promise(res => {
      const el = document.createElement("script"); el.src = url; el.onload = () => res(true); el.onerror = () => { el.remove(); res(false); };
      document.head.appendChild(el); setTimeout(() => res(!!window.MP4Box), 8000);
    })), Promise.resolve(false));
  }

  // 帧率检测：① 逐帧精确测量 ② 解析 MP4/MOV 文件头 ③ 都失败时按 30 并提示
  async function detectFps(file, video) {
    try {
      const f = await probeFps(video);
      if (f && f > 5 && f < 2000) return { fps: f, method: "逐帧测量" };
    } catch (e) { /* 继续 */ }
    try {
      if (!window.MP4Box) await loadScriptFrom(MP4BOX_SOURCES);
      if (!window.MP4Box) throw new Error("no mp4box");
      const buf = await file.arrayBuffer();
      buf.fileStart = 0;
      const mp4 = MP4Box.createFile();
      let info = null;
      mp4.onReady = i => { info = i; };
      mp4.appendBuffer(buf); mp4.flush();
      const tr = info && info.videoTracks && info.videoTracks[0];
      if (tr && tr.nb_samples && tr.duration) return { fps: tr.nb_samples / (tr.duration / tr.timescale), method: "文件信息" };
    } catch (e) { /* 继续 */ }
    return { fps: 30, method: "未能检测", unknown: true };
  }

  const hiddenVideo = document.createElement("video");
  hiddenVideo.muted = true; hiddenVideo.playsInline = true; hiddenVideo.preload = "auto";
  hiddenVideo.setAttribute("playsinline", "");
  hiddenVideo.style.cssText = "position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none";
  document.body.appendChild(hiddenVideo);

  // iOS 在视频“播放过一次”之前可能不加载画面，这里静音播放一下再暂停
  async function primeVideo(video) {
    await new Promise((res, rej) => {
      if (video.readyState >= 1) return res();
      video.onloadedmetadata = res; video.onerror = () => rej(new Error("视频无法解码"));
      video.load();
    });
    try { await video.play(); video.pause(); } catch (e) { /* 忽略 */ }
    for (let k = 0; k < 40 && video.readyState < 2; k++) await sleep(50);
    if (video.readyState < 2) throw new Error("视频画面加载失败");
  }

  $("fileInput").onchange = async e => {
    const file = e.target.files[0];
    if (!file) return;
    if (S.url) URL.revokeObjectURL(S.url);
    S.file = file; S.url = URL.createObjectURL(file);
    $("pickBox").hidden = true;
    $("fileInfo").innerHTML = `<div class="filecard"><span class="nm">${esc(file.name)}</span><span class="sp">正在读取…</span></div>`;
    hiddenVideo.src = S.url;
    try {
      await primeVideo(hiddenVideo);
    } catch (err) {
      $("pickBox").hidden = false;
      $("fileInfo").innerHTML = `<div class="msg"><b>这个视频无法读取。</b>请在 iPhone 设置 → 相机 → 格式 里选“兼容性最佳”后重拍。</div>`;
      return;
    }
    $("fileInfo").innerHTML = `<div class="filecard"><span class="nm">${esc(file.name)}</span><span class="sp">正在逐帧测量帧率…</span></div>`;
    const d = await detectFps(file, hiddenVideo);
    await seek(hiddenVideo, 0);
    S.fpsFile = d.fps; S.duration = hiddenVideo.duration;
    S.vw = hiddenVideo.videoWidth; S.vh = hiddenVideo.videoHeight;
    const k = Math.min(1, WORK_LONG_SIDE / Math.max(S.vw, S.vh));
    S.W = Math.round(S.vw * k); S.H = Math.round(S.vh * k);
    S.start = 0; S.end = S.duration;
    const hi = d.fps >= 100;
    $("fpsReal").value = CM.defaultFps(d.fps, d.unknown); S.slowmoOk = false;   // 默认按文件真实帧率；改成 240 时在下一步确认一次
    $("fileInfo").innerHTML = `<div class="filecard">
        <span class="nm">${esc(file.name)}</span>
        <span class="sp">${S.vw}×${S.vh}　${S.duration.toFixed(2)} 秒　${d.method}</span>
        <span class="fps ${hi ? "good" : "low"}">${Math.round(d.fps)}<small>帧/秒</small></span>
        <label class="btn sm re" for="fileInput">换一个视频</label>
      </div>` +
      (d.unknown ? `<div class="msg"><b>没测出帧率，慢动作原片请改成 240。</b>下面先按普通视频 30 帧计算。</div>` :
       hi ? `<div class="msg ok"><b>高帧率原片，</b>可以直接分析。</div>`
          : `<div class="msg"><b>只有 ${Math.round(d.fps)} 帧/秒。</b>如果这是 iPhone 慢动作被导出成了慢放视频，把下面改成 240；如果本来就是普通速度拍的，保持 ${Math.round(d.fps)}（触地时间这类毫秒级指标会不准，步频仍可参考）。</div>`);
    $("fpsBox").hidden = false;
  };

  $("toRangeBtn").onclick = () => {
    const sel = $("athleteSel").value;
    if (sel === "__new") { toast("请先添加运动员"); return; }
    const fps = Number($("fpsReal").value);
    if (!(fps >= 24)) { toast("请填写帧率"); return; }
    if (!S.slowmoOk && CM.needsSlowmoConfirm(S.fpsFile, fps)) {
      if (!confirm(`这个视频文件只有 ${Math.round(S.fpsFile)} 帧/秒，你填的是 ${fps}。\n只有 iPhone 慢动作导出的慢放视频才这样填；普通速度拍的视频按 ${fps} 算，触地和腾空时间会变成真实值的几分之一。\n确定按 ${fps} 帧计算吗？`)) return;
      S.slowmoOk = true;
    }
    S.fpsReal = fps; S.athleteId = sel; S.athleteName = $("athleteSel").selectedOptions[0].textContent;
    localStorage.setItem("cm_lastAthlete", sel);
    S.fitAnthro = null; S.fitLimits = null; S.fitInjuries = null; S.fitProfile = null;
    if (sel) {
      dbGet("athletes", sel).then(ath => {
        if (!ath) return;
        S.fitInjuries = ath.injuries || [];
        if (ath.fitness && window.FITNESS) {
          const fp = FITNESS.sanitizeProfile(ath.fitness);
          S.fitProfile = fp; S.fitAnthro = fp.anthro || null; S.fitLimits = FITNESS.limitsOf(fp);
        }
      }).catch(() => {});
    }
    S.markerDist = Number($("markerDist").value) || null;
    S.calibPts = []; S.phase = "range";
    enterCalib();
  };

  // ---------------- 片段与标定 ----------------
  const cc = $("calibCanvas"), cctx = cc.getContext("2d");
  // 跳到时间 t，返回画面实际呈现帧的时间戳（浏览器不支持时返回 null）
  async function seek(video, t, waitMs = 60) {
    t = Math.max(0, Math.min(video.duration - 1e-3, t));
    if (Math.abs(video.currentTime - t) < 1e-6 && video.readyState >= 2) return null;
    let frameP = null;
    if ("requestVideoFrameCallback" in video) frameP = new Promise(r => video.requestVideoFrameCallback((_, m) => r(m.mediaTime)));
    await new Promise(res => {
      const done = () => { clearTimeout(to); res(); };
      const to = setTimeout(res, 1500);
      video.addEventListener("seeked", done, { once: true });
      video.currentTime = t;
    });
    return frameP ? Promise.race([frameP, sleep(waitMs).then(() => null)]) : null;
  }

  // 精确测帧率：逐步向后跳，记录画面切换时刻；跨 10 帧取平均，再吸附到常见帧率。与屏幕刷新率无关。
  const STD_FPS = [24, 25, 30, 48, 50, 60, 100, 120, 240, 480, 960];
  async function probeFps(video) {
    if (!("requestVideoFrameCallback" in video)) return null;
    let base = null;
    for (const t of [video.duration * 0.3, video.duration * 0.3 + 0.013, video.duration * 0.5]) {
      base = await seek(video, t, 150);
      if (base != null) break;
    }
    if (base == null) return null;
    const first = base;
    let guess = 0, count = 0;
    for (let k = 0; k < 10; k++) {
      let next = null, d = guess ? guess * 1.02 : 0.0005;
      const stepD = guess ? Math.max(0.0003, guess * 0.1) : 0.0005;
      for (let tries = 0; tries < 120 && next == null; tries++, d += stepD) {
        if (base + d >= video.duration - 0.002) break;
        const m = await seek(video, base + d, 90);
        if (m != null && m > base + 1e-5) next = m;
      }
      if (next == null) break;
      count++; base = next;
      guess = (base - first) / count;
    }
    if (!count) return null;
    const raw = count / (base - first);
    const snap = STD_FPS.find(f => Math.abs(raw - f) / f < 0.05);
    return snap || raw;
  }

  function drawCalib() {
    cctx.drawImage(hiddenVideo, 0, 0, S.W, S.H);
    const lw = Math.max(2, S.W / 400);
    cctx.lineWidth = lw;
    if (S.target) {
      const side = S.roiFrac * Math.min(S.W, S.H), [tx, ty] = S.target;
      cctx.strokeStyle = "#B8532F"; cctx.lineWidth = lw * 1.4;
      cctx.strokeRect(tx - side / 2, ty - side / 2, side, side);
      cctx.beginPath(); cctx.moveTo(tx - lw * 5, ty); cctx.lineTo(tx + lw * 5, ty); cctx.moveTo(tx, ty - lw * 5); cctx.lineTo(tx, ty + lw * 5); cctx.stroke();
    }
    if (window.MOVES && S.moveId) {
      const gde = MOVES.cameraGuide(S.moveId);
      cctx.save();
      cctx.strokeStyle = "rgba(184,83,47,0.45)"; cctx.lineWidth = lw;
      const cx = S.W * 0.5, top = S.H * 0.12, bot = S.H * 0.92, w = S.W * (gde.view === "front" || gde.view === "back" ? 0.28 : 0.16);
      cctx.strokeRect(cx - w, top, w * 2, bot - top);
      cctx.fillStyle = "rgba(184,83,47,0.85)"; cctx.font = `${Math.round(lw * 8)}px sans-serif`;
      cctx.fillText((gde.viewName || "") + "引导框", cx - w, top - lw * 2);
      cctx.restore();
    }
    if (S.phase === "calib") {
      S.calibPts.forEach((p, i) => {
        cctx.fillStyle = "#B8532F"; cctx.strokeStyle = "#fff";
        cctx.beginPath(); cctx.arc(p[0], p[1], lw * 4, 0, 7); cctx.fill(); cctx.stroke();
        if (S.action === "sprint" && i === 1) { cctx.strokeStyle = "#B8532F"; cctx.beginPath(); cctx.moveTo(...S.calibPts[0]); cctx.lineTo(...p); cctx.stroke(); }
      });
      if (S.action === "clean" && S.calibPts.length === 2) {
        const [c, e] = S.calibPts, r = Math.hypot(e[0] - c[0], e[1] - c[1]);
        cctx.strokeStyle = "#B8532F"; cctx.lineWidth = lw * 1.5; cctx.beginPath(); cctx.arc(c[0], c[1], r, 0, 7); cctx.stroke();
      }
    }
  }
  function calibText() {
    const n = Math.round((S.end - S.start) * S.fpsFile);
    $("rangeInfo").innerHTML = `片段 <span class="n">${(S.end - S.start).toFixed(2)}</span> 秒　<span class="n">${n}</span> 帧`;
    const sel = $("rangeSel");
    sel.style.left = (S.start / S.duration * 100) + "%"; sel.style.width = ((S.end - S.start) / S.duration * 100) + "%";
    const perFrame = 0.12;
    $("calibWarn").innerHTML = n * perFrame > 60 ? `<div class="msg"><b>片段较长，</b>${n} 帧预计要处理 ${Math.round(n * perFrame / 60)} 分钟左右。建议只保留运动员经过的部分。</div>` : "";
  }
  function setCalibHead(t) { $("calibHead").style.left = (t / S.duration * 100) + "%"; $("calibTime").textContent = t.toFixed(3) + " s"; }
  async function enterCalib() {
    cc.width = S.W; cc.height = S.H;
    $("calibScrub").max = 1000;
    $("calibScrub").value = Math.round(S.start / S.duration * 1000);
    setCalibHead(S.start);
    show("calib");
    updateCalibUI();
    await seek(hiddenVideo, S.phase === "range" ? hiddenVideo.currentTime || S.start : S.start + 0.5 / S.fpsFile);
    drawCalib();
  }
  function updateCalibUI() {
    const range = S.phase === "range", pick = S.phase === "pick";
    $("roiRow").hidden = !pick || !S.target;
    if (pick) {
      $("calibTitle").textContent = "选择运动员";
      if (!S.target) $("calibHint").textContent = "点一下要分析的运动员（点在腰部附近）。App 会自动找到他并调好框的大小，之后金色框会一直跟着他。";
      $("rangeControls").hidden = true; $("calibControls").hidden = false;
      $("skipCalib").hidden = false; $("skipCalib").textContent = S.target ? "不用框，分析整个画面" : "跳过，分析整个画面";
      $("undoPt").textContent = "重新选";
      $("calibRuler").style.pointerEvents = "none"; $("calibRuler").style.opacity = "0.45";
      $("calibNext").textContent = (S.action === "general" || S.action === "move") ? "开始分析" : "下一步：标定";
      $("calibNext").disabled = !S.target;
      calibText(); return;
    }
    $("undoPt").textContent = "撤销"; $("skipCalib").textContent = "不标定，直接分析";
    $("calibTitle").textContent = range ? "选择片段" : (S.action === "sprint" ? "标定距离" : "标定杠铃片");
    $("calibHint").textContent = range ? "拖动时间尺，把起点设在运动员入画前、终点设在出画后。高翻的终点设在接杠站稳后。"
      : S.action === "sprint" ? `在画面上依次点两个标志桶的底部（间距 ${S.markerDist} 米）。不标定也能算触地时间，但算不了步长和速度。`
      : S.calibPts.length === 0 ? "先点杠铃片的中心。不标定也可以分析，杠铃轨迹会改用双手腕中点。" : S.calibPts.length === 1 ? "再点杠铃片的边缘。" : "绿圈应该正好套住杠铃片。不对就撤销重点。";
    $("rangeControls").hidden = !range; $("calibControls").hidden = range;
    $("skipCalib").hidden = S.action !== "sprint" && S.action !== "clean";
    $("calibRuler").style.pointerEvents = range ? "" : "none";
    $("calibRuler").style.opacity = range ? "1" : "0.45";
    $("calibNext").textContent = range ? "下一步：选择运动员" : "开始分析";
    $("calibNext").disabled = !range && (S.action === "sprint" && S.calibPts.length === 1);
    calibText();
  }
  $("calibScrub").oninput = async e => {
    const t = S.duration * e.target.value / 1000;
    setCalibHead(t);
    if (S.seeking) { S.pendingSeek = t; return; }
    S.seeking = true;
    await seek(hiddenVideo, t); drawCalib();
    while (S.pendingSeek != null) { const p = S.pendingSeek; S.pendingSeek = null; await seek(hiddenVideo, p); drawCalib(); }
    S.seeking = false;
  };
  $("setStart").onclick = () => { S.start = Math.min(hiddenVideo.currentTime, S.end - 0.1); calibText(); toast("已设起点 " + S.start.toFixed(2) + " s"); };
  $("setEnd").onclick = () => { S.end = Math.max(hiddenVideo.currentTime, S.start + 0.1); calibText(); toast("已设终点 " + S.end.toFixed(2) + " s"); };
  cc.addEventListener("pointerdown", e => {
    const b = cc.getBoundingClientRect();
    const p = [(e.clientX - b.left) * S.W / b.width, (e.clientY - b.top) * S.H / b.height];
    if (S.phase === "pick") { S.target = p; drawCalib(); updateCalibUI(); autoFitTarget(p); return; }
    if (S.phase !== "calib") return;
    if (S.calibPts.length >= 2) S.calibPts = [];
    S.calibPts.push(p);
    drawCalib(); updateCalibUI();
  });
  // 点选后自动适配框：从很小到整个画面逐级尝试，取“点击位置附近确实识别到人”的最小框
  async function autoFitTarget(p) {
    const token = (S.fitToken = (S.fitToken || 0) + 1);
    $("calibHint").textContent = "正在寻找运动员…（第一次需要加载识别程序）";
    let lm;
    try { lm = await getLandmarker(() => {}); } catch (e) { $("calibHint").textContent = "识别程序还没准备好，先按默认框分析；也可以用滑块手动调整框的大小。"; return; }
    if (token !== S.fitToken) return;
    const minSide = Math.min(S.W, S.H), kv = S.vw / S.W, CROP = 512;
    const rc = document.createElement("canvas"); rc.width = rc.height = CROP; const rctx = rc.getContext("2d");
    const imageMode = typeof lm.detect === "function" && typeof lm.setOptions === "function";
    if (imageMode) { try { await lm.setOptions({ runningMode: "IMAGE" }); } catch (e) { /* 忽略 */ } }
    let found = null;
    try {
      for (const frac of [0.06, 0.09, 0.13, 0.18, 0.25, 0.35, 0.5, 0.75, 1.0]) {
        const side = Math.min(frac * minSide, S.W, S.H);
        const sx = Math.max(0, Math.min(S.W - side, p[0] - side / 2)), sy = Math.max(0, Math.min(S.H - side, p[1] - side / 2));
        rctx.drawImage(hiddenVideo, sx * kv, sy * kv, side * kv, side * kv, 0, 0, CROP, CROP);
        let r;
        if (imageMode) r = lm.detect(rc);
        else { lmClock += 1000; r = lm.detectForVideo(rc, lmClock); }
        for (const l of (r.landmarks || [])) {
          const f = l.map(q => [sx + q.x * side, sy + q.y * side]);
          const hx = (f[23][0] + f[24][0]) / 2, hy = (f[23][1] + f[24][1]) / 2;
          const ys = f.map(q => q[1]), hgt = Math.max(...ys) - Math.min(...ys);
          if (Math.hypot(hx - p[0], hy - p[1]) < Math.max(0.6 * side, hgt) && hgt > 0.2 * side) { found = { hx, hy, hgt }; break; }
        }
        if (found) break;
      }
    } finally { if (imageMode) { try { await lm.setOptions({ runningMode: "VIDEO" }); } catch (e) { /* 忽略 */ } } }
    if (token !== S.fitToken || S.phase !== "pick") return;
    if (found) {
      S.target = [found.hx, found.hy];
      S.roiFrac = Math.max(0.06, Math.min(1, 2.4 * found.hgt / minSide));
      $("roiSize").value = Math.round(S.roiFrac * 100);
      drawCalib(); updateCalibUI();
      $("calibHint").textContent = `已找到运动员（画面中约 ${Math.round(found.hgt)} 像素高），框已自动调好。`;
    } else {
      $("calibHint").textContent = "在点的位置没找到人。请点在运动员身体上（腰部附近），或拖动滑块把框调小后再点一次。";
    }
  }
  $("undoPt").onclick = () => { if (S.phase === "pick") { S.target = null; } else S.calibPts.pop(); drawCalib(); updateCalibUI(); };
  $("skipCalib").onclick = async () => {
    if (S.phase === "pick") { S.target = null; if (S.action === "general" || S.action === "move") { runAnalysis(); return; } S.phase = "calib"; S.calibPts = []; await enterCalib(); return; }
    S.calibPts = []; runAnalysis();
  };
  $("roiSize").oninput = e => { S.roiFrac = Number(e.target.value) / 100; drawCalib(); };
  $("calibNext").onclick = async () => {
    if (S.phase === "range") { S.phase = "pick"; S.target = null; S.roiFrac = S.roiFrac || 0.35; $("roiSize").value = Math.round(S.roiFrac * 100); await enterCalib(); return; }
    if (S.phase === "pick") { if (S.action === "general" || S.action === "move") { S.calibPts = []; runAnalysis(); return; } S.phase = "calib"; S.calibPts = []; await enterCalib(); return; }
    if (S.action === "sprint" && S.calibPts.length === 1) { toast("还差一个标志桶"); return; }
    if (S.action === "clean" && S.calibPts.length < 2) { S.calibPts = []; }
    runAnalysis();
  };

  // ---------------- 姿态模型 ----------------
  let landmarkerP = null, loadLog = [], lmClock = 0;
  const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(what + "超时")), ms))]);
  const stageErr = stage => Object.assign(new Error(stage), { stage });
  const MODEL_MIN_BYTES = 1_000_000;
  const isZip = buf => { const b = new Uint8Array(buf, 0, 4); return b[0] === 0x50 && b[1] === 0x4B; };

  // 检查 .task（ZIP）结构是否完整：末尾目录记录、中央目录、里面有没有 .tflite
  // 检查 .task（ZIP）结构是否完整。直接按字节读取，不用 DataView（Safari 对下载得到的数据会报错）
  function zipCheck(buf) {
    let u;
    try { u = buf instanceof Uint8Array ? buf : new Uint8Array(buf); } catch (e) { return { ok: false, reason: "无法读取文件内容" }; }
    const n = u.length;
    const u16 = i => u[i] | (u[i + 1] << 8);
    const u32 = i => (u[i] | (u[i + 1] << 8) | (u[i + 2] << 16) | (u[i + 3] << 24)) >>> 0;
    if (n < 22) return { ok: false, reason: "文件太小" };
    if (u32(0) !== 0x04034b50) return { ok: false, reason: "开头不是 ZIP 文件头" };
    let e = -1;
    for (let i = n - 22; i >= Math.max(0, n - 65557); i--) if (u[i] === 0x50 && u32(i) === 0x06054b50) { e = i; break; }
    if (e < 0) return { ok: false, reason: "找不到 ZIP 结尾目录，文件被截断或损坏" };
    const count = u16(e + 10), cdSize = u32(e + 12), cdOff = u32(e + 16);
    if (cdOff + cdSize > e) return { ok: false, reason: "ZIP 目录位置对不上，文件内容被改动过（常见于换行符转换）" };
    const names = [];
    let p = cdOff;
    for (let k = 0; k < count; k++) {
      if (p + 46 > n || u32(p) !== 0x02014b50) return { ok: false, reason: "ZIP 目录记录损坏" };
      const nl = u16(p + 28), xl = u16(p + 30), cl = u16(p + 32), lho = u32(p + 42);
      if (lho + 4 > n || u32(lho) !== 0x04034b50) return { ok: false, reason: "ZIP 内文件位置错乱，文件内容被改动过" };
      let name = ""; for (let j = 0; j < nl; j++) name += String.fromCharCode(u[p + 46 + j]);
      names.push(name);
      p += 46 + nl + xl + cl;
    }
    if (!names.some(s => s.endsWith(".tflite"))) return { ok: false, reason: "ZIP 里没有模型（.tflite）" };
    return { ok: true, names };
  }
  function safeZipCheck(buf) { try { return zipCheck(buf); } catch (e) { return { ok: false, reason: "检查时出错：" + errText(e) }; } }

  // 模型候选：本机保存 → 你的网站 → Google。每个都先检查 ZIP 结构，坏的跳过
  async function* modelCandidates(onStatus) {
    try {
      const rec = await dbGet("files", "pose_model");
      if (rec && rec.bytes) {
        const z = safeZipCheck(rec.bytes);
        if (z.ok) yield { bytes: rec.bytes, from: "本机保存（" + (rec.from || "") + "）", cached: true };
        else { loadLog.push(`模型　本机保存的文件：${z.reason}，已删除`); await dbDel("files", "pose_model"); }
      }
    } catch (e) { /* 继续 */ }
    for (const m of MODEL_SOURCES) {
      onStatus && onStatus(`正在下载姿态模型（${m.name}）`);
      let buf;
      try {
        const r = await withTimeout(fetch(m.url, { cache: "no-store" }), 90000, "下载");
        if (!r.ok) { loadLog.push(`模型　${m.name}：${r.status === 404 ? "找不到这个文件（404），仓库里没有它" : "服务器返回错误 " + r.status}`); continue; }
        buf = await withTimeout(r.arrayBuffer(), 120000, "下载");
      } catch (e) { loadLog.push(`模型　${m.name}：连不上${m.name === "Google" ? "（国内网络通常访问不了）" : ""}（${errText(e)}）`); continue; }
      if (buf.byteLength < 1000 && new TextDecoder().decode(new Uint8Array(buf, 0, 7)) === "version") { loadLog.push(`模型　${m.name}：这是 Git LFS 占位文件（${buf.byteLength} 字节），GitHub Pages 不提供真实文件`); continue; }
      const z = safeZipCheck(buf);
      if (!z.ok) { loadLog.push(`模型　${m.name}：文件已损坏（${z.reason}，${(buf.byteLength / 1e6).toFixed(2)} MB）`); continue; }
      yield { bytes: buf, from: m.name, cached: false };
    }
  }

  const errText = e => (e && (e.message || e.type || (typeof e === "string" ? e : ""))) || (() => { try { return JSON.stringify(e); } catch (x) { return String(e); } })();

  function getLandmarker(onStatus) {
    if (landmarkerP) return landmarkerP;
    loadLog = [];
    landmarkerP = (async () => {
      const libs = [];                       // 已加载的运算库（按来源）
      let libTried = 0;
      async function nextLib() {
        while (libTried < LIB_SOURCES.length) {
          const c = LIB_SOURCES[libTried++];
          onStatus && onStatus(`正在加载运算库（${c.name}）`);
          try { const L = { src: c, lib: await withTimeout(import(c.bundle), 20000, "下载") }; libs.push(L); return L; }
          catch (e) { loadLog.push(`运算库　${c.name}：${errText(e)}`); }
        }
        return null;
      }
      const isModelErr = t => /zip archive|model asset|flatbuffer|Invalid model|tflite/i.test(t);
      async function tryStart(L, w, bytes) {
        let fileset;
        try { fileset = await withTimeout(L.lib.FilesetResolver.forVisionTasks(w.wasm), 15000, "准备"); }
        catch (e) { fileset = { wasmLoaderPath: `${w.wasm}/vision_wasm_internal.js`, wasmBinaryPath: `${w.wasm}/vision_wasm_internal.wasm` }; }
        let modelBad = false;
        for (const delegate of ["GPU", "CPU"]) {
          onStatus && onStatus(`正在启动识别（${w.name}${delegate === "CPU" ? "，兼容模式" : ""}）`);
          try {
            const lm = await withTimeout(L.lib.PoseLandmarker.createFromOptions(fileset, {
              baseOptions: { modelAssetBuffer: new Uint8Array(bytes), delegate }, runningMode: "VIDEO", numPoses: 2,
              minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
            }), 60000, "启动");
            loadLog.push(`成功：运算库 ${L.src.name} + 运行环境 ${w.name} + ${delegate}`);
            return { lm };
          } catch (e) {
            const t = errText(e).split("=== Source Location")[0].trim();
            loadLog.push(`运行环境　库:${L.src.name}　环境:${w.name}　${delegate}：${t}`);
            if (isModelErr(t)) { modelBad = true; break; }   // 模型本身坏了，换运行环境也没用
          }
        }
        return { modelBad };
      }

      let gotModel = false, runtimeOnly = true;
      for await (const M of modelCandidates(onStatus)) {
        gotModel = true;
        let modelBad = false;
        // 先用已加载的库 + 同源运行环境；没有就加载下一个库
        const pairs = async function* () {
          for (const L of libs) yield [L, L.src];
          let L; while ((L = await nextLib())) yield [L, L.src];
          for (const L2 of libs) for (const w of LIB_SOURCES) if (w !== L2.src) yield [L2, w];
        };
        for await (const [L, w] of pairs()) {
          const r = await tryStart(L, w, M.bytes);
          if (r.lm) {
            if (!M.cached) { try { await dbPut("files", { id: "pose_model", bytes: M.bytes, from: M.from, saved: new Date().toISOString() }); } catch (e) { /* 忽略 */ } }
            return r.lm;
          }
          if (r.modelBad) { modelBad = true; break; }
        }
        if (!modelBad) { runtimeOnly = true; break; }            // 模型没问题，是运行环境的问题
        loadLog.push(`模型　${M.from}：识别程序打不开这个模型文件，换下一个来源`);
        if (M.cached) { try { await dbDel("files", "pose_model"); } catch (e) { /* 忽略 */ } }
        runtimeOnly = false;
      }
      if (!libs.length && libTried >= LIB_SOURCES.length) throw stageErr("lib");
      if (!gotModel || !runtimeOnly) throw stageErr("model");
      throw stageErr("runtime");
    })();
    landmarkerP.catch(() => { landmarkerP = null; });
    return landmarkerP;
  }

  // ---------- 识别环境自检：一屏看清哪一环出问题 ----------
  async function diagnose() {
    const rows = [];
    const ok = (name, good, detail) => rows.push({ name, good, detail });
    const ua = navigator.userAgent, ios = (ua.match(/OS (\d+)_(\d+)/) || []).slice(1).join(".");
    ok("系统", true, ios ? `iOS ${ios}` : ua.slice(0, 60));
    ok("WebAssembly", typeof WebAssembly === "object", typeof WebAssembly === "object" ? "支持" : "不支持");
    let simd = false;
    try { simd = WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch (e) { /* 忽略 */ }
    ok("SIMD", simd, simd ? "支持" : "不支持（需要 nosimd 版本的运行环境文件）");
    let gl = false; try { gl = !!document.createElement("canvas").getContext("webgl2"); } catch (e) { /* 忽略 */ }
    ok("WebGL2", gl, gl ? "支持（可用 GPU 模式）" : "不支持（只能用兼容模式）");
    const check = async (file, min, magic) => {
      try {
        const r = await withTimeout(fetch(new URL(file, location.href).href, { cache: "no-store" }), 30000, "下载");
        if (!r.ok) return ok(file, false, r.status === 404 ? "仓库里没有这个文件（404）" : `服务器返回 ${r.status}`);
        const buf = await r.arrayBuffer(), b = new Uint8Array(buf.slice(0, 8));
        const head = [...b.slice(0, 4)].map(x => x.toString(16).padStart(2, "0")).join(" ");
        const text = new TextDecoder().decode(b);
        if (text.startsWith("version")) return ok(file, false, `这是 Git LFS 占位文件（${buf.byteLength} 字节），不是真实文件。GitHub Pages 不提供 LFS 文件，需要取消 LFS 直接提交`);
        if (buf.byteLength < min) return ok(file, false, `只有 ${(buf.byteLength / 1024).toFixed(0)} KB，文件不完整`);
        if (magic && !magic(b)) return ok(file, false, `文件头 ${head} 不对，文件已损坏或不是这个格式`);
        ok(file, true, `${(buf.byteLength / 1e6).toFixed(2)} MB`);
      } catch (e) { ok(file, false, `读取失败：${errText(e)}`); }
    };
    await check("vision_bundle.mjs", 50000);
    await check("vision_wasm_internal.js", 50000);
    await check("vision_wasm_internal.wasm", 1000000, b => b[0] === 0 && b[1] === 0x61 && b[2] === 0x73 && b[3] === 0x6d);
    try {
      const r = await withTimeout(fetch(new URL("pose_landmarker_full.task", location.href).href, { cache: "no-store" }), 30000, "下载");
      if (!r.ok) ok("pose_landmarker_full.task", false, r.status === 404 ? "仓库里没有这个文件（404）" : `服务器返回 ${r.status}`);
      else { const buf = await r.arrayBuffer(), z = safeZipCheck(buf); ok("pose_landmarker_full.task", z.ok, z.ok ? `${(buf.byteLength / 1e6).toFixed(2)} MB，结构完整` : `${(buf.byteLength / 1e6).toFixed(2)} MB，${z.reason}`); }
    } catch (e) { ok("pose_landmarker_full.task", false, `读取失败：${errText(e)}`); }
    try {
      const rec = await dbGet("files", "pose_model");
      if (rec && rec.bytes) { const z = safeZipCheck(rec.bytes); ok("本机保存的模型", z.ok, `${(rec.bytes.byteLength / 1e6).toFixed(2)} MB，来自${rec.from}${z.ok ? "" : "，" + z.reason}`); }
      else ok("本机保存的模型", true, "还没有");
    } catch (e) { /* 忽略 */ }
    return rows;
  }
  function diagHtml(rows) {
    return `<p style="margin:14px 0 6px;font-weight:600">识别环境自检</p><table class="cmp">${rows.map(r => `<tr><td style="width:40%">${esc(r.name)}</td><td style="text-align:left;font-family:var(--font);font-size:13px;color:${r.good ? "var(--muted)" : "var(--red)"}">${r.good ? "✓ " : "✗ "}${esc(r.detail)}</td></tr>`).join("")}</table>`;
  }
  async function clearCachesAndRetry() {
    try { await dbDel("files", "pose_model"); } catch (e) { /* 忽略 */ }
    try { for (const k of await caches.keys()) await caches.delete(k); } catch (e) { /* 忽略 */ }
    landmarkerP = null;
    toast("已清除缓存，重新下载");
    runAnalysis();
  }

  // 从“文件”App 导入模型
  async function importModelFile(file) {
    if (!file) return false;
    const buf = await file.arrayBuffer();
    if (buf.byteLength < MODEL_MIN_BYTES) { toast("这个文件太小，不是姿态模型"); return false; }
    const z = safeZipCheck(buf);
    if (!z.ok) { toast(`这个文件不能用：${z.reason}`); return false; }
    await dbPut("files", { id: "pose_model", bytes: buf, from: "手动导入", saved: new Date().toISOString() });
    landmarkerP = null;
    toast(`模型已保存到本机（${(buf.byteLength / 1e6).toFixed(1)} MB）`);
    renderModelState();
    return true;
  }
  async function renderModelState() {
    try {
      const rec = await dbGet("files", "pose_model");
      $("modelState").innerHTML = rec && rec.bytes ? `<b>已保存在本机</b>　${(rec.bytes.byteLength / 1e6).toFixed(1)} MB，来自${esc(rec.from || "")}` : "还没有保存。第一次分析时会自动下载";
    } catch (e) { $("modelState").textContent = "无法读取"; }
  }
  $("runDiag").onclick = async () => { $("diagHome").innerHTML = `<p class="lead" style="font-size:13px;margin:10px 0 0">正在检查…</p>`; $("diagHome").innerHTML = diagHtml(await diagnose()); };
  $("modelFile").onchange = async e => {
    const ok = await importModelFile(e.target.files[0]);
    e.target.value = "";
    if (ok && $("v-process").classList.contains("on")) runAnalysis();
  };

  // ---------------- 逐帧分析 ----------------
  const pc = $("procCanvas");
  async function runAnalysis() {
    if (window.CM_PREVIEW) {
      show("process");
      $("procHead").hidden = true; $("procStage").hidden = true; $("procError").hidden = false;
      $("procError").innerHTML = `<h3>预览版不能做视频识别</h3><p>这个链接是设计与功能预览，所在平台的安全策略不允许加载姿态识别程序。运动员档案、训练计划、项目技术库都可以正常使用。</p>
        <p>视频分析请打开正式版：</p><p><a href="https://shumingzhang325-gif.github.io/coachmind/" style="color:var(--green);word-break:break-all">shumingzhang325-gif.github.io/coachmind</a></p>`;
      $("retryProc").hidden = true; $("cancelProc").textContent = "返回";
      return;
    }
    show("process");
    S.processing = true; S.cancel = false;
    pc.width = S.W; pc.height = S.H;
    const pctx = pc.getContext("2d", { willReadFrequently: true });
    $("procBar").style.width = "0%"; $("procPct").innerHTML = `0<small>%</small>`;
    $("procStage").hidden = true; $("procError").hidden = true; $("procHead").hidden = false;
    $("retryProc").hidden = true; $("cancelProc").textContent = "取消";
    let lm;
    try { lm = await getLandmarker(t => { $("procStatus").textContent = t + "…"; }); }
    catch (e) {
      S.processing = false;
      const stage = e.stage || "internal";
      $("procHead").hidden = true;
      $("procError").hidden = false;
      const detail = `<div id="diagBox"><p class="lead" style="font-size:13px;margin:12px 0 0">正在自检识别环境…</p></div>
        <details open style="margin-top:12px"><summary style="color:var(--muted);font-size:14px;cursor:pointer">详细日志（截图发给开发者）</summary><code>${loadLog.map(esc).join("<br>") || esc(errText(e))}</code></details>
        <button class="btn" id="clearRetry" style="width:100%;margin-top:12px">清除缓存后重新下载</button>`;
      const T = {
        lib: `<h3>运算库没有加载成功</h3><p>App 从你的网站和几个镜像都没拿到运算库文件。</p>
          <ol><li>确认 GitHub 仓库里有 vision_bundle.mjs、vision_wasm_internal.js、vision_wasm_internal.wasm 三个文件（由“下载离线文件.bat”下载）</li><li>或者打开能访问国外网站的网络后点“重试”</li></ol>`,
        model: `<h3>没拿到姿态模型文件</h3>
          <p>识别需要模型文件 pose_landmarker_full.task（约 9 MB），App 试了这些地方都没拿到能用的：</p>
          <ul style="margin:6px 0 10px;padding-left:18px">${loadLog.filter(l => l.startsWith("模型")).map(l => `<li style="margin:4px 0">${esc(l.replace(/^模型　/, ""))}</li>`).join("")}</ul>
          <p style="font-weight:600;margin:12px 0 4px">解决办法（任选一个）</p>
          <ol><li><b>最快：</b>在能访问国外网站的网络下，用 Safari 打开首页“姿态识别模型”里的地址，下载到“文件”App，然后点下面的“从文件导入模型”</li>
          <li>让仓库里的 pose_landmarker_full.task 恢复正常（上面写着“你的网站”的那一行说明了它现在的问题）</li></ol>
          <label class="btn go" for="modelFile" style="margin-top:14px;width:100%">从文件导入模型</label>`,
        internal: `<h3>App 出错了</h3><p>这是 App 自身的程序错误，不是你的文件或网络问题。请把这一屏截图发给开发者：</p><p style="font-family:monospace;font-size:13px;color:var(--muted)">${esc(errText(e))}</p>`,
        runtime: `<h3>识别程序启动失败</h3><p>模型已经拿到，但识别程序没有启动起来。App 已经把所有来源组合都试过了。下面的自检表里标红的一项就是原因。</p>
          <ol><li>最常见：仓库里的运算库和运行环境文件版本不一致，或上传时被改坏（例如被存成了 Git LFS 占位文件）。按自检结果重新上传那几个文件</li><li>点“清除缓存后重新下载”，排除手机里缓存了坏文件的可能</li><li>还不行就把这一整屏截图发给开发者</li></ol>`,
      };
      $("procError").innerHTML = T[stage] + detail;
      $("clearRetry").onclick = clearCachesAndRetry;
      diagnose().then(rows => { const b = $("diagBox"); if (b) b.innerHTML = diagHtml(rows); });
      $("retryProc").hidden = false; $("cancelProc").textContent = "返回";
      return;
    }
    $("procStage").hidden = false;
    const N = Math.max(2, Math.round((S.end - S.start) * S.fpsFile));
    const pose = new Array(N).fill(null), world = new Array(N).fill(null);
    const usePlate = S.action === "clean" && S.calibPts && S.calibPts.length === 2;
    const bar = usePlate ? new Array(N).fill([NaN, NaN]) : null;
    let tracker = null, lastMT = null, dupes = 0;
    const runBase = lmClock + 1000;
    const t0 = performance.now();
    // 跟踪框：裁剪运动员周围区域放大到 512 像素再识别
    const CROP = 512, rc = document.createElement("canvas"); rc.width = rc.height = CROP;
    const rctx = rc.getContext("2d");
    const minSide = Math.min(S.W, S.H), kv = S.vw / S.W;
    let tcx = S.target ? S.target[0] : null, tcy = S.target ? S.target[1] : null, tside = S.target ? (S.roiFrac || 0.35) * minSide : 0, tvx = 0, tvy = 0, lost = 0;
    let prevHip = null, prevH = null;
    const roiBoxes = new Array(N).fill(null);
    // 重复帧检测：缩成 48×27 灰度图比较
    const SGW = 256, SGH = 144, sg = document.createElement("canvas"); sg.width = SGW; sg.height = SGH;
    const sgx = sg.getContext("2d", { willReadFrequently: true });
    let prevSig = null, sameFrames = 0;
    for (let i = 0; i < N; i++) {
      if (S.cancel) { S.processing = false; toast("已取消"); show("calib", false); return; }
      const mt = await seek(hiddenVideo, S.start + (i + 0.5) / S.fpsFile);
      if (mt != null && lastMT != null && Math.abs(mt - lastMT) < 1e-6) dupes++;
      if (mt != null) lastMT = mt;
      pctx.drawImage(hiddenVideo, 0, 0, S.W, S.H);
      sgx.drawImage(hiddenVideo, 0, 0, SGW, SGH);
      const sd = sgx.getImageData(0, 0, SGW, SGH).data;
      // 数“明显变化”的像素：少于 4 个就算和上一帧完全相同（小目标移动也能被察觉）
      if (prevSig) { let changed = 0; for (let k = 0; k < sd.length && changed < 4; k += 4) if (Math.abs(sd[k] - prevSig[k]) > 10 || Math.abs(sd[k + 1] - prevSig[k + 1]) > 10 || Math.abs(sd[k + 2] - prevSig[k + 2]) > 10) changed++; if (changed < 4) sameFrames++; }
      prevSig = sd;
      let ts = Math.max(lmClock + 1, runBase + Math.round(i * 1000 / S.fpsReal)); lmClock = ts;
      try {
        let cands = [], worlds = [];
        const packWorld = w => w ? w.map(p => [p.x, p.y, p.visibility == null ? 1 : p.visibility, p.z]) : null;
        if (S.target) {
          const side = Math.min(tside, S.W, S.H);
          const sx = Math.max(0, Math.min(S.W - side, tcx - side / 2)), sy = Math.max(0, Math.min(S.H - side, tcy - side / 2));
          roiBoxes[i] = [sx, sy, side];
          rctx.drawImage(hiddenVideo, sx * kv, sy * kv, side * kv, side * kv, 0, 0, CROP, CROP);
          const r = lm.detectForVideo(rc, ts);
          cands = (r.landmarks || []).map(l => l.map(p => [sx + p.x * side, sy + p.y * side, p.visibility == null ? 1 : p.visibility, p.z == null ? 0 : p.z * side]));
          worlds = (r.worldLandmarks || []).map(packWorld);
        } else {
          const r = lm.detectForVideo(pc, ts);
          cands = (r.landmarks || []).map(l => l.map(p => [p.x * S.W, p.y * S.H, p.visibility == null ? 1 : p.visibility, p.z == null ? 0 : p.z * S.W]));
          worlds = (r.worldLandmarks || []).map(packWorld);
        }
        const hipOf = f => [(f[23][0] + f[24][0]) / 2, (f[23][1] + f[24][1]) / 2];
        const heightOf = f => { const ys = f.map(p => p[1]); return Math.max(...ys) - Math.min(...ys); };
        // 按“预测位置”选人：上一帧位置 + 速度。站着不动的旁观者不会和预测一致
        const base = S.target ? [tcx, tcy] : prevHip;
        const pred = base ? [base[0] + tvx, base[1] + tvy] : null;
        let best = null, bestI = -1, ambiguous = false;
        if (cands.length) {
          if (pred) {
            const cost = f => Math.hypot(hipOf(f)[0] - pred[0], hipOf(f)[1] - pred[1]) + (prevH ? 0.5 * Math.abs(heightOf(f) - prevH) : 0);
            const order = cands.map((f, idx) => ({ f, idx })).sort((x, y) => cost(x.f) - cost(y.f));
            best = order[0].f; bestI = order[0].idx;
            if (order[1]) { const c0 = cost(order[0].f), c1 = cost(order[1].f); ambiguous = c1 < 1.5 * c0 + 2 && c1 < 0.5 * (prevH || heightOf(best)); }
          } else {
            bestI = 0; best = cands[0];
            cands.forEach((f, idx) => { if (heightOf(f) > heightOf(best)) { best = f; bestI = idx; } });
          }
        }
        if (best) {
          pose[i] = best; world[i] = worlds[bestI] || null;
          const h = hipOf(best), bh = heightOf(best);
          if (base && !ambiguous) { tvx = 0.5 * (h[0] - base[0]) + 0.5 * tvx; tvy = 0.5 * (h[1] - base[1]) + 0.5 * tvy; }
          if (S.target) {
            // 交叉时（两个人一样近）按原速度继续走，不被旁人带偏
            if (ambiguous) { tcx += tvx; tcy += tvy; } else { tcx = h[0]; tcy = h[1]; }
            tside = 0.8 * tside + 0.2 * Math.max(0.12 * minSide, Math.min(minSide, 2.6 * bh));
            lost = 0;
          }
          prevHip = ambiguous && base ? [base[0] + tvx, base[1] + tvy] : h;
          prevH = prevH ? 0.8 * prevH + 0.2 * bh : bh;
        } else if (S.target) { tcx += tvx; tcy += tvy; tside = Math.min(minSide, tside * 1.08); lost++; }
      } catch (e) { /* 单帧失败跳过 */ }
      if (bar) {
        const img = pctx.getImageData(0, 0, S.W, S.H).data, g = new Uint8Array(S.W * S.H);
        for (let j = 0, k = 0; j < g.length; j++, k += 4) g[j] = (img[k] * 77 + img[k + 1] * 150 + img[k + 2] * 29) >> 8;
        if (i === 0) {
          const [c, e] = S.calibPts;
          tracker = new CM.PlateTracker(g, S.W, S.H, c[0], c[1], Math.hypot(e[0] - c[0], e[1] - c[1]));
          bar[0] = [c[0], c[1]];
        } else bar[i] = tracker.update(g);
      }
      if (i % 4 === 0 || i === N - 1) {
        drawOverlay(pctx, pose[i], { bar, i, scale: 1 });
        if (roiBoxes[i]) { const [bx, by, bs] = roiBoxes[i]; pctx.strokeStyle = "#B8532F"; pctx.lineWidth = Math.max(2, S.W / 400); pctx.strokeRect(bx, by, bs, bs); }
        const el = (performance.now() - t0) / 1000, left = el / (i + 1) * (N - i - 1);
        $("procBar").style.width = ((i + 1) / N * 100).toFixed(1) + "%";
        $("procPct").innerHTML = `${Math.floor((i + 1) / N * 100)}<small>%</small>`;
        $("procStatus").textContent = `第 ${i + 1} 帧，共 ${N} 帧　还需约 ${Math.ceil(left)} 秒`;
        await sleep(0);
      }
    }
    S.processing = false;
    if (window.MOVES) {
      const explosive = S.moveId && MOVES.byId(S.moveId) && (MOVES.byId(S.moveId).pattern === "olympic" || MOVES.byId(S.moveId).pattern === "sprint_jump");
      const sm = MOVES.smoothSequence(pose, S.fpsReal, { explosive });
      for (let i = 0; i < pose.length; i++) pose[i] = sm.frames[i];
      S.occluded = sm.occluded;
    }
    if (window.REPLAY3D) {
      const ens = REPLAY3D.ensureWorldSequence(pose, world, { W: S.W, H: S.H });
      world = ens.world; S.worldFallback = ens.usedFallback;
    }
    if (window.MOVES) {
      const explosiveW = S.moveId && MOVES.byId(S.moveId) && (MOVES.byId(S.moveId).pattern === "olympic" || MOVES.byId(S.moveId).pattern === "sprint_jump");
      world = MOVES.smoothSequence(world, S.fpsReal, { explosive: explosiveW }).frames;
    }
    S.pose = pose; S.world = world; S.bar = bar; S.N = N; S.dupes = dupes; S.sameFrames = sameFrames;
    S.detectedRatio = pose.filter(Boolean).length / Math.max(1, N);
    const detected = pose.filter(Boolean).length / N;
    computeResult(detected);
    S.saved = false; S.savedId = null; S.verdicts = {}; S.coachNote = "";
    showResult(true);
  }
  $("cancelProc").onclick = () => { if (S.processing) S.cancel = true; else show("calib", false); };
  $("retryProc").onclick = () => runAnalysis();

  function computeResult(detected) {
    let scale = null;
    if (S.action === "sprint" && S.calibPts.length === 2 && S.markerDist) {
      const [a, b] = S.calibPts; scale = S.markerDist / Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
    if (S.action === "clean" && S.calibPts && S.calibPts.length === 2) { const [c, e] = S.calibPts; scale = CM.PLATE_DIAMETER_M / (2 * Math.hypot(e[0] - c[0], e[1] - c[1])); }
    const dupRatio = S.N ? (S.sameFrames || 0) / S.N : 0;
    let fpsNote = null;
    if (dupRatio > 0.2 && S.fpsReal > S.fpsFile * 1.5) {
      fpsNote = `有 ${Math.round(dupRatio * 100)}% 的帧和前一帧完全相同，这是实时录制的视频（例如屏幕录制、网络视频），不是慢动作原片。已改按文件实际帧率 ${Math.round(S.fpsFile)} fps 计算。触地时间这类毫秒级指标在低帧率下不可靠，步频（节奏）仍可参考。`;
      S.fpsReal = Math.round(S.fpsFile);
    } else if (dupRatio > 0.2) fpsNote = `有 ${Math.round(dupRatio * 100)}% 的帧是重复画面，原视频帧率偏低，时间类指标误差较大。`;
    const fs = S.fpsReal;
    S.scale = scale;
    S.result = S.action === "sprint" ? CM.analyzeSprint(S.pose, fs, TH, scale)
      : (S.action === "clean" && S.bar && S.calibPts && S.calibPts.length === 2) ? CM.analyzeClean(S.bar, fs, scale, TH, detected > 0.5 ? S.pose : null)
      : CM.analyzeGeneral(S.pose, fs, TH);
    if (fpsNote) S.result.notes.unshift(fpsNote);
    if (detected < 0.8) S.result.notes.unshift(`只有 ${Math.round(detected * 100)}% 的帧识别到人体，结果可能不完整。检查光线、遮挡和人物大小。`);
    if (S.dupes > S.N * 0.03) S.result.notes.unshift(`有 ${S.dupes} 帧读取重复，时间类指标可能偏差。`);
    if (S.fpsReal < 100) S.result.notes.unshift(`按 ${S.fpsReal} fps 计算，时间类指标误差较大。`);
    S.hits = CM.matchCards(S.result, TH, CARDS);
    attachMoveReport();
  }
  function athleteProfileOf() {
    return S.fitProfile || { anthro: S.fitAnthro, limits: S.fitLimits, injuries: S.fitInjuries };
  }
  function attachMoveReport() {
    if (!window.MOVES || !S.pose) return;
    const profile = athleteProfileOf();
    S.moveReport = MOVES.analyzeMove(S.pose, S.world, S.fpsReal, S.moveId || (S.action === "sprint" ? "sprint" : S.action === "clean" ? "clean" : "general"), { scale: S.scale, profile });
    if (!S.bar && S.moveReport.bar && S.moveReport.bar.path) S.bar = S.moveReport.bar.path;
    (S.moveReport.notes || []).forEach(n => { if (S.result && S.result.notes && !S.result.notes.includes(n)) S.result.notes.push(n); });
    if (S.result && S.moveReport.metrics) Object.assign(S.result.summary, {
      knee_min_deg: S.result.summary.knee_min_deg ?? S.moveReport.metrics.knee_min_deg,
      trunk_lean_max_deg: S.result.summary.trunk_lean_max_deg ?? S.moveReport.metrics.trunk_max_deg,
    });
  }

  // ---------------- 绘制叠加层 ----------------
  function drawOverlay(ctx, p, o) {
    const s = o.scale || 1, lw = Math.max(2, (ctx.canvas.width / 360)) ;
    if (p) {
      ctx.lineWidth = lw; ctx.strokeStyle = "rgba(255,255,255,.95)";
      for (const [a, b] of CM.SKELETON) {
        if (!p[a] || !p[b]) continue;
        ctx.beginPath(); ctx.moveTo(p[a][0] * s, p[a][1] * s); ctx.lineTo(p[b][0] * s, p[b][1] * s); ctx.stroke();
      }
      ctx.fillStyle = "#E7A183";
      for (let j = 11; j < 33; j++) if (p[j]) { ctx.beginPath(); ctx.arc(p[j][0] * s, p[j][1] * s, lw * 1.6, 0, 7); ctx.fill(); }
    }
    if (o.air) {
      ctx.fillStyle = "#FF6A4A"; ctx.font = `600 ${Math.round(lw * 9)}px ${getComputedStyle(document.body).fontFamily}`;
      ctx.fillText("腾空", lw * 6, lw * 14);
    }
    if (o.contactSide) {
      const S2 = CM.SIDES[o.contactSide];
      if (p && p[S2.foot]) { ctx.strokeStyle = "#FF6A4A"; ctx.lineWidth = lw * 1.5; ctx.beginPath(); ctx.arc(p[S2.foot][0] * s, p[S2.foot][1] * s, lw * 6, 0, 7); ctx.stroke(); }
      ctx.fillStyle = "#FF6A4A"; ctx.font = `600 ${Math.round(lw * 9)}px ${getComputedStyle(document.body).fontFamily}`;
      ctx.fillText(o.contactSide === "left" ? "左脚触地" : "右脚触地", lw * 6, lw * 14);
    }
    if (o.bar) {
      ctx.strokeStyle = "#FF6A4A"; ctx.lineWidth = lw * 1.2; ctx.beginPath();
      let started = false;
      for (let k = 0; k <= o.i && k < o.bar.length; k++) {
        const q = o.bar[k]; if (!q || !Number.isFinite(q[0])) continue;
        if (!started) { ctx.moveTo(q[0] * s, q[1] * s); started = true; } else ctx.lineTo(q[0] * s, q[1] * s);
      }
      ctx.stroke();
      const q = o.bar[Math.min(o.i, o.bar.length - 1)];
      if (q && Number.isFinite(q[0])) { ctx.fillStyle = "#FF6A4A"; ctx.beginPath(); ctx.arc(q[0] * s, q[1] * s, lw * 2.5, 0, 7); ctx.fill(); }
    }
  }

  // ---------------- 结果页 ----------------
  const pv = $("playVideo"), ov = $("playOverlay"), octx = ov.getContext("2d");
  let playing = false, contactByFrame = null;

  const BOARD = {
    sprint: ["contact_time_s", "step_length_m", "speed_mps"],
    sprintNoContact: ["cadence_spm", "cadence_swing_hz", "n_contacts"],
    clean: ["peak_bar_velocity_mps", "max_bar_height_m", "drop_under_m"],
    general: ["jump_height_cm", "flight_time_s", "landing_knee_min_deg"],
    generalNoJump: ["knee_min_deg", "hip_min_deg", "trunk_lean_max_deg"],
  };
  function showResult(live) {
    $("playerWrap").hidden = !live; $("noVideo").hidden = live;
    renderResultPanels();
    show("result");
    if (live) setupPlayer();
  }
  function renderResultPanels() {
    const R = S.result;
    const hitMetrics = new Set(S.hits.map(h => h.condition.metric));
    const d = new Date(S.date || Date.now());
    const boardAct = (S.action === "clean" && (R.summary.peak_bar_velocity_mps == null) && R.summary.jump_height_cm == null && R.summary.knee_min_deg != null) ? "general" : S.action;
    const [k0, k1, k2] = BOARD[boardAct === "general" && R.summary.jump_height_cm == null ? "generalNoJump" : boardAct === "sprint" && R.summary.contact_time_s == null && R.summary.cadence_spm != null ? "sprintNoContact" : boardAct] || BOARD.generalNoJump;
    const cell = k => { const v = R.summary[k]; const [name, unit] = CM.LABELS[k] || [k, ""]; return { v: v == null ? "–" : CM.fmt(v, unit), unit: v == null ? "" : unit, name, hit: hitMetrics.has(k) }; };
    const m0 = cell(k0), m1 = cell(k1), m2 = cell(k2);
    $("board").innerHTML = `<div class="who"><span>${esc(S.athleteName || "")}　${esc(actionLabel(S))}</span><span class="n">${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}</span></div>
      <div class="main"><b>${m0.v}</b><small>${m0.unit}</small></div>
      <div class="lbl ${m0.hit ? "hit" : ""}">${m0.name}${m0.hit ? "　偏离参考值" : ""}</div>
      <div class="sub">${[m1, m2].map(m => `<div class="${m.hit ? "hit" : ""}"><b>${m.v}<small>${m.unit}</small></b><span class="lbl">${m.name}</span></div>`).join("")}</div>`;
    $("resNotes").innerHTML = (R.notes || []).map(n => `<div class="msg">${esc(n)}</div>`).join("");
    renderSymSummary();
    const U = CM.uncertainty ? CM.uncertainty(R) : {};     // 每个指标的测量误差（帧率、方法、关键点抖动）
    $("metrics").innerHTML = Object.entries(R.summary).filter(([k]) => k !== "side_analyzed" && k !== "jump_fitted").map(([k, v]) => {
      const [name, unit] = CM.LABELS[k] || [k, ""];
      return `<div class="${hitMetrics.has(k) ? "hit" : ""}"><dt>${name}</dt><dd>${esc(CM.fmt(v, unit))}<small>${unit}${U[k] ? ` ±${esc(CM.fmt(U[k], unit))}` : ""}</small></dd></div>`;
    }).join("") || `<div><dt>没有得到指标</dt><dd>–</dd></div>`;
    $("stepsBox").innerHTML = S.action === "sprint" && R.steps && R.steps.length ? `<h3 class="sec">逐步数据</h3><div class="tablewrap"><table class="steps">
      <tr><th>步</th><th>触地 s</th><th>腾空 s</th><th>步长 m</th><th>着地距离 m</th></tr>
      ${R.steps.map((s, i) => `<tr><td><span class="side" style="background:var(--lane-${s.side === "left" ? "l" : "r"})"></span>${i + 1}</td><td>${s.contact_time_s.toFixed(3)}</td><td>${s.flight_time_s != null ? s.flight_time_s.toFixed(3) : "–"}</td>
      <td>${s.step_length_m != null ? s.step_length_m.toFixed(2) : "–"}</td><td>${s.touchdown_distance_m != null ? s.touchdown_distance_m.toFixed(2) : "–"}</td></tr>`).join("")}
      </table></div>` : "";
    renderCards();
    renderPhysioBox();
    $("coachNote").value = S.coachNote || "";
    $("deleteBtn").hidden = !S.savedId;
    $("saveBtn").textContent = S.savedId ? "更新" : "保存";

    contactByFrame = null;
    if (S.action === "sprint" && R.steps) {
      contactByFrame = new Map();
      R.steps.forEach(s => { for (let f = s.touchdown_frame; f <= s.toeoff_frame; f++) contactByFrame.set(f, s.side); });
    }
    renderStrip();
    renderCompare(); renderDebug(); setupMarking(); renderChecklist();
    if (S.detectedRatio != null && S.detectedRatio < 0.15 && S.file) {
      const box = document.createElement("div"); box.className = "msg"; box.style.cssText = "border-color:rgba(184,83,47,.35);background:rgba(184,83,47,.08)";
      box.innerHTML = `<b style="color:var(--gold)">几乎没识别到人（${Math.round(S.detectedRatio * 100)}% 的帧）</b><br>人在画面里太小或有其他人时，请回到上一步点一下运动员，App 会自动把框调到合适大小。<button class="btn go" id="rePick" style="width:100%;margin-top:12px">重新选择运动员</button>`;
      $("resNotes").prepend(box);
      $("rePick").onclick = async () => { S.phase = "pick"; S.target = null; show("calib"); await enterCalib(); };
    }
    $("toPlanBtn").hidden = !S.hits.length || !S.athleteId;
    renderMoveLayers();
    if ($("feelRow")) $("feelRow").querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", b.dataset.feel === (S.feel || "")));
    if (window.FITNESS && S.sportId === "hypertrophy") {
      const notes = FITNESS.videoFeedback(S.techId, R.summary || {}, S.fitAnthro || null);
      const box = document.createElement("div"); box.className = "msg ok";
      box.innerHTML = `<b>增肌动作反馈</b><br>${notes.map(esc).join("<br>")}`;
      $("resNotes").append(box);
      if (S.pose && S.pose.length) {
        const set = FITNESS.analyzeSet(S.result && S.result.pose || S.pose, S.fpsReal, { techId: S.techId });
        S.fitSet = set;
        const sb = document.createElement("div"); sb.className = "msg ok";
        const tempo = set.tempoMean ? `${set.tempoMean.ecc_s} / ${set.tempoMean.pause_s} / ${set.tempoMean.con_s} 秒` : "–";
        sb.innerHTML = `<b>本组自动抓取</b><br>次数 ${set.reps || 0}　节奏（离心/停顿/向心）${esc(tempo)}` +
          (set.lossPct != null ? `<br>相对速度下降 ${set.lossPct}%　${esc(set.rir && set.rir.label || "")}` : `<br>${esc(set.rir && set.rir.label || "")}`) +
          `<br><small>${esc(set.vbtNote || "2D 相对速度估算，机位固定时更准")}</small>` +
          (set.fatigue ? `<br>${esc(set.fatigue.text)}` : "") +
          (set.notes || []).slice(1).map(n => `<br><small>${esc(n)}</small>`).join("");
        $("resNotes").append(sb);
        if (set.ok) {
          const pb = document.createElement("div"); pb.className = "fit-win"; pb.id = "fitVidWin";
          pb.innerHTML = `<b>本组已从镜头读出</b><p>可回到增肌闭环「执行」页，对照上次同动作记录看进步。</p>`;
          $("resNotes").append(pb);
        }
      }
    }
  }

  function renderCards() {
    $("cards").innerHTML = S.hits.length ? S.hits.map(h => {
      const v = S.verdicts[h.id] || "";
      const sec = COACH.cardSections ? COACH.cardSections(h) : { seen: h.symptom_text, causes: [], next: [] };
      return `<article class="dx" data-id="${h.id}">
        <div class="code">${h.id}</div>
        <h4>${esc(h.title)}</h4>
        ${h.safety_flag ? `<p class="safety">涉及伤病风险，须由教练或队医判断后再调整训练。</p>` : ""}
        <p class="sym"><b>看到了什么　</b>${esc(sec.seen)}</p>
        ${h.hypotheses.map((y, i) => `<div class="hyp"><span class="ab">${esc(y.id)}</span><div><b>${esc(y.text)}</b>
          <div class="kv"><span>可能原因</span>${esc(sec.causes[i] || y.text)}</div>
          <div class="kv"><span>验证</span>${esc(y.test)}</div><div class="kv"><span>下次课练什么</span>${esc((h.prescriptions[y.id] || "暂无可靠依据"))}</div></div></div>`).join("")}
        <details><summary>依据　${esc(h.evidence_level)}</summary>
          ${h.evidence.map(e => `<div class="ev">【${esc(e.type)}】${esc(e.citation)}${e.doi ? `<br><a href="https://doi.org/${esc(e.doi)}" target="_blank" rel="noopener">doi.org/${esc(e.doi)}</a>` : ""}<div class="sub">${esc(e.supports)}</div></div>`).join("")}
        </details>
        <div class="verdict" role="group" aria-label="教练判断">
          ${[["agree", "认同"], ["test", "先做测试"], ["disagree", "不认同"]].map(([k, t]) => `<button data-v="${k}" aria-pressed="${v === k}">${t}</button>`).join("")}
        </div>
      </article>`;
    }).join("") : `<div class="clear">${S.hits.borderline && S.hits.borderline.length ? "没有确认的问题。" : "各项指标都在参考范围内，没有触发问题规则。"}可以逐帧回看视频，把观察写进教练备注。</div>`;
    // 边缘结果：超出阈值的部分小于测量误差（或样本太少），不下结论，只提示复测
    const bl = S.hits.borderline || [];
    if (bl.length) $("cards").insertAdjacentHTML("beforeend", `<div class="msg"><b>边缘结果（不下结论，建议复测）</b>${bl.map(h => `<div style="margin-top:6px">${esc(h.title)}：${esc(h.symptom_text)}<br><small>${esc(h.reason)}${h.reason === "在测量误差范围内" ? "；用 240 帧慢动作、三脚架固定机位再拍一次" : ""}</small></div>`).join("")}</div>`);
    $("cards").querySelectorAll(".verdict button").forEach(b => b.onclick = () => {
      const id = b.closest(".dx").dataset.id;
      S.verdicts[id] = S.verdicts[id] === b.dataset.v ? "" : b.dataset.v;
      renderCards();
    });
  }

  // 触地条（短跑） / 杠铃轨迹与速度（高翻）
  function renderStrip() {
    const R = S.result, box = $("strip");
    if (S.action === "general") {
      const sr = R.series || {}; if (!sr.knee || !sr.knee.length) { box.innerHTML = ""; return; }
      const n = sr.knee.length, W = 600, H = 220, x = i => 34 + i / Math.max(1, n - 1) * (W - 40), y = v => 12 + (190 - v) / 190 * (H - 40);
      const line = (arr, c) => `<path d="${arr.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(Number.isFinite(v) ? v : 180).toFixed(1)}`).join("")}" fill="none" stroke="${c}" stroke-width="2.5" stroke-linejoin="round"/>`;
      let bands = "", s0 = -1;
      (sr.air || []).forEach((v, i) => { if (v && s0 < 0) s0 = i; if ((!v || i === n - 1) && s0 >= 0) { bands += `<rect x="${x(s0)}" y="6" width="${Math.max(2, x(i) - x(s0))}" height="${H - 34}" fill="color-mix(in srgb, var(--red) 16%, transparent)"/>`; s0 = -1; } });
      const grid = [60, 90, 120, 150, 180].map(v => `<line x1="34" x2="${W - 6}" y1="${y(v)}" y2="${y(v)}" stroke="var(--rule)"/><text x="2" y="${y(v) + 4}" font-size="12" fill="var(--muted)" font-family="DIN Alternate, Bahnschrift, sans-serif">${v}°</text>`).join("");
      box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" id="stripSvg" role="img" aria-label="关节角度曲线">${grid}${bands}
        ${line(sr.knee, "var(--green)")}${line(sr.hip, "var(--ink)")}${sr.elbow ? line(sr.elbow, "var(--muted)") : ""}
        <line id="playhead" x1="${x(0)}" x2="${x(0)}" y1="6" y2="${H - 28}" stroke="var(--red)" stroke-width="2.5"/>
        <text x="34" y="${H - 6}" font-size="13" fill="var(--green)">膝角</text><text x="84" y="${H - 6}" font-size="13" fill="var(--ink)">髋角</text><text x="134" y="${H - 6}" font-size="13" fill="var(--muted)">肘角</text><text x="184" y="${H - 6}" font-size="13" fill="var(--red)">红色区域 = 腾空</text></svg>
        <div class="cap"><span>关节角度随时间变化</span><span>点按跳转</span></div>`;
      S.stripX = x;
      const svg = $("stripSvg"); svg.addEventListener("pointerdown", stripSeek); svg.addEventListener("pointermove", e => { if (e.buttons) stripSeek(e); });
      return;
    }
    if (S.action === "sprint") {
      const steps = R.steps || [], N = S.N || (steps.length ? steps[steps.length - 1].toeoff_frame + 30 : 100);
      const W = 600, laneH = 56, H = laneH * 2 + 30, x = f => f / N * W;
      const x0 = 26; const xx = f => x0 + f / N * (W - x0); const lane = (side, y) => steps.filter(s => s.side === side).map(s =>
        `<rect x="${xx(s.touchdown_frame)}" y="${y}" width="${Math.max(3, xx(s.toeoff_frame + 1) - xx(s.touchdown_frame))}" height="${laneH - 10}" rx="4" fill="var(--lane-${side === "left" ? "l" : "r"})"/>` +
        `<text x="${xx(s.touchdown_frame) + 4}" y="${y + laneH / 2 + 2}" font-size="17" font-family="DIN Alternate, Bahnschrift, sans-serif" fill="${side === "left" ? "var(--green-ink)" : "var(--bg)"}">${(s.contact_time_s * 1000).toFixed(0)}</text>`).join("");
      box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" id="stripSvg" role="img" aria-label="左右脚触地时间轴">
        <rect x="0" y="0" width="${W}" height="${laneH * 2}" fill="var(--sunk)" rx="8"/>
        <line x1="0" x2="${W}" y1="${laneH}" y2="${laneH}" stroke="var(--rule)"/>
        <text x="6" y="${laneH / 2 + 6}" font-size="15" fill="var(--muted)">左</text>
        <text x="6" y="${laneH * 1.5 + 6}" font-size="15" fill="var(--muted)">右</text>
        <g transform="translate(0,5)">${lane("left", 0)}${lane("right", laneH)}</g>
        <line id="playhead" x1="0" x2="0" y1="0" y2="${laneH * 2}" stroke="var(--red)" stroke-width="3"/>
        <text x="0" y="${H - 6}" font-size="15" fill="var(--muted)">0</text>
        <text x="${W}" y="${H - 6}" font-size="15" fill="var(--muted)" text-anchor="end" class="num">${(N / S.fpsReal).toFixed(2)} s</text>
      </svg><div class="cap"><span>左右脚触地（毫秒）</span><span>点按跳转</span></div>`;
      S.stripX = f => xx(f);
    } else {
      const sr = R.series || {};
      if (!sr.h || !sr.h.length) { box.innerHTML = ""; return; }
      const h = sr.h, dx = sr.dx, vy = sr.vy, n = h.length, ev = R.events || {};
      const W = 1000, H = 420, pw = 360;
      // 左：杠铃轨迹（等比例），右：竖直速度曲线
      const xs = dx.filter(Number.isFinite), hs = h.filter(Number.isFinite);
      const span = Math.max(0.3, Math.max(...hs) - Math.min(0, ...hs), (Math.max(...xs) - Math.min(...xs)) * 1.2);
      const k = (H - 40) / span, cx0 = pw / 2, cy0 = H - 20;
      const path = h.map((v, i) => `${i ? "L" : "M"}${(cx0 + dx[i] * k).toFixed(1)},${(cy0 - v * k).toFixed(1)}`).join("");
      const vmax = Math.max(...vy.filter(Number.isFinite)), vmin = Math.min(...vy.filter(Number.isFinite));
      const gx = i => pw + 40 + i / (n - 1) * (W - pw - 50), gy = v => 20 + (vmax - v) / (vmax - vmin || 1) * (H - 60);
      const vpath = vy.map((v, i) => `${i ? "L" : "M"}${gx(i).toFixed(1)},${gy(v).toFixed(1)}`).join("");
      const evNames = { liftoff: "离地", peak_velocity: "最大速度", top: "最高", catch: "接杠" };
      const marks = Object.entries(ev).map(([key, i]) => `<circle cx="${gx(i)}" cy="${gy(vy[i])}" r="6" fill="var(--red)"/><text x="${gx(i) + 8}" y="${gy(vy[i]) - 8}" font-size="15" fill="var(--muted)">${evNames[key]}</text>`).join("");
      box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" id="stripSvg" role="img" aria-label="杠铃轨迹与速度">
        <rect x="0" y="0" width="${pw}" height="${H}" rx="10" fill="var(--sunk)"/>
        <line x1="${cx0}" x2="${cx0}" y1="10" y2="${H - 10}" stroke="var(--rule)" stroke-dasharray="4 6"/>
        <path d="${path}" fill="none" stroke="var(--ink)" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>
        <text x="12" y="${H - 10}" font-size="15" fill="var(--muted)">← 靠近身体　远离身体 →</text>
        <line x1="${pw + 40}" x2="${W - 10}" y1="${gy(0)}" y2="${gy(0)}" stroke="var(--rule)"/>
        <path d="${vpath}" fill="none" stroke="var(--green)" stroke-width="3"/>${marks}
        <text x="${pw + 40}" y="${H - 8}" font-size="15" fill="var(--muted)">杠铃竖直速度（峰值 ${vmax.toFixed(2)} m/s）</text>
        <line id="playhead" x1="${gx(0)}" x2="${gx(0)}" y1="10" y2="${H - 30}" stroke="var(--red)" stroke-width="2"/>
        <circle id="pathDot" cx="${cx0}" cy="${cy0}" r="8" fill="var(--red)"/>
      </svg><div class="cap"><span>杠铃轨迹　竖直速度</span><span>点按跳转</span></div>`;
      S.stripX = gx; S.pathPt = i => [cx0 + dx[i] * k, cy0 - h[i] * k];
    }
    const svg = $("stripSvg");
    svg.addEventListener("pointerdown", stripSeek);
    svg.addEventListener("pointermove", e => { if (e.buttons) stripSeek(e); });
  }
  function stripSeek(e) {
    if ((!S.url && !S.demo) || $("playerWrap").hidden) return;
    const svg = $("stripSvg"), b = svg.getBoundingClientRect(), vb = svg.viewBox.baseVal;
    const xv = (e.clientX - b.left) / b.width * vb.width;
    let best = 0, bd = Infinity;
    for (let i = 0; i < S.N; i += 1) { const d = Math.abs(S.stripX(i) - xv); if (d < bd) { bd = d; best = i; } }
    gotoFrame(best);
  }
  function setPlayhead(i) {
    const ph = $("playhead"); if (!ph || !S.stripX) return;
    const x = S.stripX(i); ph.setAttribute("x1", x); ph.setAttribute("x2", x);
    const dot = $("pathDot"); if (dot && S.pathPt) { const p = S.pathPt(Math.min(i, S.result.series.h.length - 1)); dot.setAttribute("cx", p[0]); dot.setAttribute("cy", p[1]); }
  }

  // 播放器 + 3D 骨架回放
  const synthCv = $("playSynth"), synthCtx = synthCv ? synthCv.getContext("2d") : null;
  const skelCv = $("skel3d"), skelCtx = skelCv ? skelCv.getContext("2d") : null;
  let cam3d = window.REPLAY3D ? REPLAY3D.defaultCam() : null;
  let camGoal = cam3d, camAnim = 0, orbitBound = false, demoTimer = 0, demoLast = 0;
  function playRate() { const b = document.querySelector(".speed [aria-pressed=true]"); return b ? Number(b.dataset.rate) : 0.25; }
  function frameOf(t) { return Math.max(0, Math.min(S.N - 1, Math.round((t - S.start) * S.fpsFile - 0.5))); }
  function playIndex() { return S.demo ? Math.max(0, Math.min((S.N || 1) - 1, Math.round(S.playI || 0))) : frameOf(pv.currentTime); }
  function poseAt(i) { return ((S.result && S.result.pose) || S.pose || [])[i]; }
  function worldAt(i) { return (S.world || [])[i]; }
  function fitCanvas(cv, cssW, cssH) {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(2, Math.round(cssW * dpr)), h = Math.max(2, Math.round(cssH * dpr));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  }
  function drawSynthFrame(i) {
    if (!synthCv || !synthCtx || !S.demo) return;
    const box = synthCv.parentElement;
    const cssW = box.clientWidth || S.W || 360;
    const maxH = 240;
    const cssH = Math.min(maxH, Math.round(cssW * ((S.H || 640) / (S.W || 360))));
    synthCv.style.width = cssW + "px"; synthCv.style.height = cssH + "px";
    fitCanvas(synthCv, cssW, cssH);
    synthCtx.fillStyle = "#111111"; synthCtx.fillRect(0, 0, synthCv.width, synthCv.height);
    const p = poseAt(i);
    if (p) {
      const scale = Math.min(synthCv.width / S.W, synthCv.height / S.H);
      const ox = (synthCv.width - S.W * scale) / 2, oy = (synthCv.height - S.H * scale) / 2;
      synthCtx.save(); synthCtx.translate(ox, oy);
      drawOverlay(synthCtx, p, { scale, bar: S.bar, i });
      synthCtx.restore();
    }
  }
  function draw3dFrame(i) {
    if (!skelCv || !skelCtx || !window.REPLAY3D) return;
    const cssW = skelCv.clientWidth || 320, cssH = skelCv.clientHeight || 280;
    fitCanvas(skelCv, cssW, cssH);
    if (camAnim) {
      camAnim = Math.min(1, camAnim + 0.12);
      cam3d = REPLAY3D.lerpCam(cam3d, camGoal, camAnim);
      if (camAnim >= 1) camAnim = 0;
      else requestAnimationFrame(() => draw3dFrame(playIndex()));
    }
    const world = worldAt(i) || (poseAt(i) && REPLAY3D.synthWorldFrom2d(poseAt(i), { W: S.W, H: S.H }));
    const sym = (S.symSeq && S.symSeq.frames[i]) || REPLAY3D.frameSymmetry(world, poseAt(i));
    REPLAY3D.renderFrame(skelCtx, world, cam3d, { symmetry: sym, callouts: true });
    renderSymChips(sym);
    setPhaseHead(i);
  }
  function renderSymChips(sym) {
    const box = $("symChips"); if (!box || !window.REPLAY3D) return;
    box.innerHTML = REPLAY3D.chipText(sym).map(c => `<span class="${c.warn ? "warn" : ""}">${esc(c.t)}</span>`).join("");
  }
  function renderSymSummary() {
    const box = $("symSummary"); if (!box) return;
    if (!window.REPLAY3D || !S.pose) { box.hidden = true; return; }
    S.symSeq = REPLAY3D.sequenceSymmetry(S.pose, S.world);
    const move = window.MOVES && S.moveId ? MOVES.byId(S.moveId) : { pattern: S.action === "sprint" ? "sprint_jump" : "core", name: actionLabel(S) };
    S.timeline = REPLAY3D.buildTimeline(S.pose, S.world, S.fpsReal, move, S.moveReport && S.moveReport.framework);
    box.hidden = false;
    box.innerHTML = `<b>重心与左右对称</b><br>${esc(S.symSeq.summary)}${S.worldFallback ? "<br><small>部分帧没有世界坐标，已用画面关键点加深度回退估算。</small>" : ""}`;
  }
  function setPhaseHead(i) {
    const hd = $("phaseHead"); if (!hd || !S.N) return;
    hd.style.left = (S.N > 1 ? i / (S.N - 1) * 100 : 0) + "%";
  }
  function renderPhaseTimeline() {
    const trk = $("phaseTrk"); if (!trk) return;
    const tl = S.timeline; if (!tl) { trk.innerHTML = ""; return; }
    const n = Math.max(1, (S.N || tl.n) - 1);
    const x = f => (f / n * 100);
    const blocks = (tl.phases || []).map(p => `<i class="ph ${esc(p.kind)}" style="left:${x(p.start)}%;width:${Math.max(0.6, x(p.end) - x(p.start))}%" title="${esc(p.label)}"></i>`).join("");
    const marks = (tl.events || []).map((e, k) => `<button type="button" class="mk ${e.red ? "red" : ""}" data-k="${k}" style="left:${x(e.frame)}%" aria-label="${esc(e.label)}"></button>`).join("");
    trk.innerHTML = `${blocks}${marks}<b class="hd" id="phaseHead"></b>`;
    trk.querySelectorAll(".mk").forEach(btn => {
      const jump = ev => {
        ev.preventDefault();
        ev.stopPropagation();
        const e = tl.events[Number(btn.dataset.k)];
        if (!e) return;
        gotoFrame(e.frame);
        if (e.red) {
          document.querySelectorAll(".speed button").forEach(x => x.setAttribute("aria-pressed", x.dataset.rate === "0.5" || (!document.querySelector('.speed [data-rate="0.5"]') && x.dataset.rate === "0.25")));
          if (!S.demo) { pv.pause(); pv.playbackRate = 0.5; }
        }
        if ($("phaseWhy")) $("phaseWhy").textContent = e.red ? (`第 ${e.frame + 1} 帧：${e.why || e.label}`) : (`第 ${e.frame + 1} 帧：${e.label}`);
      };
      btn.addEventListener("pointerdown", jump);
      btn.onclick = jump;
    });
  }
  function phaseSeek(e) {
    if (e.target && e.target.closest && e.target.closest(".mk")) return;
    const trk = $("phaseTrk"); if (!trk || !S.N) return;
    const b = trk.getBoundingClientRect();
    const t = clamp01((e.clientX - b.left) / Math.max(1, b.width));
    gotoFrame(Math.round(t * (S.N - 1)));
  }
  const clamp01 = v => Math.max(0, Math.min(1, v));
  function bindReplayUi() {
    if (!window.REPLAY3D || !skelCv) return;
    if (!orbitBound) {
      REPLAY3D.bindOrbit(skelCv, () => cam3d, c => { cam3d = c; camGoal = c; camAnim = 0; $("camPills") && $("camPills").querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", b.dataset.cam === "free")); }, () => draw3dFrame(playIndex()));
      orbitBound = true;
    }
    if ($("camPills")) $("camPills").querySelectorAll("button").forEach(b => b.onclick = () => {
      $("camPills").querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", x === b));
      camGoal = REPLAY3D.camFromPreset(b.dataset.cam, cam3d);
      camAnim = 0.001;
      draw3dFrame(playIndex());
    });
    if ($("replayModes")) $("replayModes").querySelectorAll("button").forEach(b => b.onclick = () => {
      $("replayModes").querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", x === b));
      if ($("replayStage")) $("replayStage").dataset.mode = b.dataset.mode;
      drawPlayFrame();
    });
    const trk = $("phaseTrk");
    if (trk && !trk.dataset.bound) {
      trk.dataset.bound = "1";
      trk.addEventListener("pointerdown", phaseSeek);
      trk.addEventListener("pointermove", e => { if (e.buttons) phaseSeek(e); });
    }
  }
  function drawPlayFrame() {
    const i = playIndex();
    const host = S.demo && synthCv ? synthCv : pv;
    const w = host.clientWidth || S.W || 320, h = host.clientHeight || S.H || 240, dpr = window.devicePixelRatio || 1;
    if (ov.width !== Math.round(w * dpr)) { ov.width = Math.round(w * dpr); ov.height = Math.round(h * dpr); }
    octx.clearRect(0, 0, ov.width, ov.height);
    if (S.demo) drawSynthFrame(i);
    else drawOverlay(octx, poseAt(i), { scale: ov.width / S.W, bar: S.bar, i, contactSide: contactByFrame && contactByFrame.get(i), air: S.action === "general" && S.result.series && S.result.series.air && S.result.series.air[i] });
    if (window.REPLAY3D && REPLAY3D.drawVideoFaults) {
      const evs = ((S.timeline && S.timeline.events) || []).filter(e => e.red && Math.abs((e.frame || 0) - i) <= 1);
      const faults = evs.map(e => ({ why: e.why || e.label, joint: e.hits && e.hits[0] && e.hits[0].joint }));
      if (!faults.length && S.symSeq && S.symSeq.frames && S.symSeq.frames[i] && S.symSeq.frames[i].flags) {
        S.symSeq.frames[i].flags.forEach(f => faults.push({ why: f.text, joint: f.joint }));
      }
      REPLAY3D.drawVideoFaults(octx, poseAt(i), faults, { scale: ov.width / (S.W || ov.width) });
    }
    $("playScrub").value = i;
    $("playHead").style.left = (S.N > 1 ? i / (S.N - 1) * 100 : 0) + "%";
    $("frameInfo").textContent = `第 ${i + 1} 帧，共 ${S.N} 帧`;
    $("frameMs").textContent = `${(i / S.fpsReal * 1000).toFixed(0)} ms`;
    setPlayhead(i);
    draw3dFrame(i);
  }
  async function gotoFrame(i) {
    stopPlayback();
    i = Math.max(0, Math.min(S.N - 1, i));
    if (S.demo) { S.playI = i; drawPlayFrame(); return; }
    await seek(pv, S.start + (i + 0.5) / S.fpsFile);
    drawPlayFrame();
  }
  function loop() {
    if (!playing) return;
    if (S.demo) {
      const now = performance.now();
      const dt = (now - demoLast) / 1000; demoLast = now;
      S.playI = (S.playI || 0) + dt * S.fpsReal * playRate();
      if (S.playI >= S.N - 1) S.playI = 0;
      drawPlayFrame();
      demoTimer = requestAnimationFrame(loop);
      return;
    }
    if (pv.currentTime >= S.end - 1e-3) { pv.currentTime = S.start; }
    drawPlayFrame();
    if ("requestVideoFrameCallback" in pv) pv.requestVideoFrameCallback(loop); else requestAnimationFrame(loop);
  }
  const ICON_PLAY = "<svg viewBox=\"0 0 24 24\" fill=\"currentColor\"><path d=\"M8 5v14l11-7z\"/></svg>", ICON_PAUSE = "<svg viewBox=\"0 0 24 24\" fill=\"currentColor\"><rect x=\"6\" y=\"5\" width=\"4\" height=\"14\" rx=\"1\"/><rect x=\"14\" y=\"5\" width=\"4\" height=\"14\" rx=\"1\"/></svg>";
  function stopPlayback() { playing = false; pv.pause(); if (demoTimer) cancelAnimationFrame(demoTimer); demoTimer = 0; $("playBtn").innerHTML = ICON_PLAY; $("playBtn").setAttribute("aria-label", "播放"); }
  async function setupPlayer() {
    $("playScrub").max = S.N - 1;
    bindReplayUi();
    renderPhaseTimeline();
    if ($("replayStage")) $("replayStage").classList.toggle("demo", !!S.demo);
    const defaultMode = window.innerWidth < 900 ? "video" : "split";
    if ($("replayStage")) $("replayStage").dataset.mode = defaultMode;
    if ($("replayModes")) $("replayModes").querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", b.dataset.mode === defaultMode));
    cam3d = window.REPLAY3D ? REPLAY3D.camFromPreset("original") : null;
    camGoal = cam3d; camAnim = 0;
    if ($("camPills")) $("camPills").querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", b.dataset.cam === "original"));
    if ($("phaseWhy")) $("phaseWhy").textContent = S.demo ? "示例动作：拖动 3D 画面可 360° 旋转，红点是故意做出的代偿。" : "";
    if (S.demo) { S.playI = 0; drawPlayFrame(); return; }
    pv.src = S.url;
    try { await primeVideo(pv); } catch (e) { toast("回放视频加载失败"); }
    await gotoFrame(0);
  }
  $("playBtn").onclick = async () => {
    if (playing) { stopPlayback(); return; }
    playing = true; $("playBtn").innerHTML = ICON_PAUSE; $("playBtn").setAttribute("aria-label", "暂停");
    if (S.demo) { demoLast = performance.now(); loop(); return; }
    pv.playbackRate = playRate();
    try { await pv.play(); } catch (e) { stopPlayback(); toast("无法播放"); return; }
    loop();
  };
  $("prevFrame").onclick = () => gotoFrame(playIndex() - 1);
  $("nextFrame").onclick = () => gotoFrame(playIndex() + 1);
  $("playScrub").oninput = e => gotoFrame(Number(e.target.value));
  document.querySelectorAll(".speed button").forEach(b => b.onclick = () => {
    document.querySelectorAll(".speed button").forEach(x => x.setAttribute("aria-pressed", x === b));
    if (!S.demo) pv.playbackRate = Number(b.dataset.rate);
  });
  window.addEventListener("resize", () => { if ($("v-result").classList.contains("on") && !$("playerWrap").hidden) drawPlayFrame(); });
  if ($("demoReplayBtn")) $("demoReplayBtn").onclick = () => startDemoReplay();
  function startDemoReplay() {
    if (!window.REPLAY3D) return toast("3D 回放模块未加载");
    const demo = REPLAY3D.demoSequence({ fps: 30, W: 360, H: 640 });
    for (const k of Object.keys(S)) delete S[k];
    S.demo = true; S.action = "general"; S.moveId = "squat"; S.athleteName = "示例动作";
    S.pose = demo.pose; S.world = demo.world; S.N = demo.N; S.fpsReal = demo.fps; S.fpsFile = demo.fps;
    S.W = demo.W; S.H = demo.H; S.start = 0; S.end = demo.N / demo.fps; S.playI = 0;
    S.date = new Date().toISOString(); S.worldFallback = false;
    computeResult(1);
    if (S.result && S.result.notes) S.result.notes.unshift(demo.note);
    S.saved = false; S.savedId = null; S.verdicts = {}; S.coachNote = "";
    showResult(true);
  }

  // ---------------- 保存、分享、历史 ----------------
  function packSeries() {
    const R = S.result;
    if (S.action === "general" && R.series && R.series.knee) {
      const step = Math.max(1, Math.ceil(R.series.knee.length / 600));
      const pick = arr => arr.filter((_, i) => i % step === 0).map(v => round(v, 1));
      return { knee: pick(R.series.knee), hip: pick(R.series.hip), elbow: pick(R.series.elbow), air: R.series.air.filter((_, i) => i % step === 0) };
    }
    if (S.action !== "clean" || !R.series || !R.series.h) return {};
    const step = Math.max(1, Math.ceil(R.series.h.length / 600));
    const pick = a => a.filter((_, i) => i % step === 0).map(v => round(v, 4));
    const ev = {}; for (const [k, i] of Object.entries(R.events || {})) ev[k] = Math.round(i / step);
    return { h: pick(R.series.h), dx: pick(R.series.dx), vy: pick(R.series.vy), events: ev };
  }
  $("saveBtn").onclick = async () => {
    const R = S.result;
    const rec = {
      id: S.savedId || Date.now(), date: S.date || new Date().toISOString(),
      athleteId: S.athleteId, athleteName: S.athleteName, action: S.action, moveId: S.moveId || null, sportId: S.sportId || null, techId: S.techId || null, checks: S.checks || {},
      layers: S.moveReport && S.moveReport.layers || null, evidence: S.evidenceText || null, aiText: S.aiText || null,
      jumps: (S.result.jumps || []).map(j => Object.assign({}, j)), fileName: S.file ? S.file.name : S.fileName,
      fpsReal: S.fpsReal, N: S.N, summary: R.summary, contactMethod: R.contactMethod || null, confirmed: !!(R.manual || R.manualJump), tilt: R.tilt ?? null, depthDrift: R.depthDrift ?? null, steps: R.steps || null, notes: R.notes || [],
      hits: S.hits.map(h => h.id), verdicts: S.verdicts, coachNote: $("coachNote").value.trim(),
      reviewed: Object.values(S.verdicts).some(Boolean), series: S.savedSeries || packSeries(),
      physio: S.physio || null,
    };
    await dbPut("analyses", rec);
    if (window.FITNESS && S.sportId === "hypertrophy" && S.athleteId && S.fitSet && S.fitSet.ok) {
      try {
        const ath = await dbGet("athletes", S.athleteId);
        if (ath) {
          const fp = FITNESS.sanitizeProfile(ath.fitness || {});
          const prev = [...(fp.videoSets || [])].reverse().find(v => v.exId === (S.techId || ""));
          const pack = { date: todayStr(), exId: S.techId || "", name: S.techId || "", reps: S.fitSet.reps, rir: S.fitSet.rir, fatigue: S.fitSet.fatigue, lossPct: S.fitSet.lossPct, items: (S.fitSet.items || []).map(x => ({ concSpeed: x.concSpeed, sway: x.sway, trunk: x.trunk })) };
          fp.videoSets = (fp.videoSets || []).concat([pack]).slice(-40);
          ath.fitness = fp;
          await dbPut("athletes", ath);
          const win = FITNESS.progressFeedback(prev ? { kg: 0, reps: prev.reps, video: prev } : null, { kg: 0, reps: pack.reps, video: pack });
          if (win.improved) FIT.win = win.notes.join("；");
        }
      } catch (e) { /* 写入失败不影响保存分析 */ }
    }
    S.savedId = rec.id; S.date = rec.date; S.savedSeries = rec.series; S.coachNote = rec.coachNote;
    $("saveBtn").textContent = "更新"; $("deleteBtn").hidden = false;
    toast("已保存到本机");
  };
  $("deleteBtn").onclick = async () => {
    if (!S.savedId || !confirm("删除这条记录？删除后无法恢复。")) return;
    await dbDel("analyses", S.savedId); toast("已删除"); show("home");
  };
  async function openSaved(id) {
    const rec = (await dbAll("analyses")).find(a => a.id === id);
    if (!rec) return;
    for (const k of Object.keys(S)) delete S[k];
    Object.assign(S, { action: rec.action, moveId: rec.moveId || rec.techId || rec.action, sportId: rec.sportId, techId: rec.techId, checks: Object.assign({}, rec.checks || {}), athleteId: rec.athleteId, athleteName: rec.athleteName, fpsReal: rec.fpsReal, N: rec.N,
      savedId: rec.id, date: rec.date, verdicts: Object.assign({}, rec.verdicts), coachNote: rec.coachNote, fileName: rec.fileName, savedSeries: rec.series, physio: rec.physio || null, evidenceText: rec.evidence || "", aiText: rec.aiText || "" });
    if (rec.layers) S.moveReport = { layers: rec.layers, notes: [], metrics: rec.summary || {}, move: window.MOVES ? MOVES.byId(S.moveId) : null };
    const series = rec.series || {};
    S.result = { action: rec.action, fps: rec.fpsReal, contactMethod: rec.contactMethod || null, depthDrift: rec.depthDrift ?? null, manual: !!rec.confirmed, summary: rec.summary, steps: rec.steps, notes: rec.notes, events: series.events || {}, series, jumps: rec.jumps || [] };
    if (rec.action === "general" && series.knee) S.N = series.knee.length;
    if (rec.action === "clean" && series.h) S.N = series.h.length;
    S.hits = CM.matchCards(S.result, TH, CARDS);
    showResult(false);
  }

  function reportText() {
    const R = S.result, L = [`知练 CoachMind　${S.athleteName}　${actionLabel(S)}`, fmtDate(S.date || new Date().toISOString()), ""];
    L.push("【关键指标】");
    for (const [k, v] of Object.entries(R.summary)) { const [n, u] = CM.LABELS[k] || [k, ""]; L.push(`${n}：${CM.fmt(v, u)} ${u}`); }
    L.push("", "【诊断】");
    if (!S.hits.length) L.push("未触发问题规则。");
    const vt = { agree: "教练认同", test: "待测试确认", disagree: "教练不认同" };
    for (const h of S.hits) {
      L.push(`${h.id} ${h.title}${S.verdicts[h.id] ? `（${vt[S.verdicts[h.id]]}）` : ""}`, `  ${h.symptom_text}`);
      h.hypotheses.forEach(y => L.push(`  · ${y.text}｜验证：${y.test}`));
    }
    const note = $("coachNote").value.trim(); if (note) L.push("", "【教练备注】", note);
    L.push("", "AI 建议仅供参考，由教练确认。");
    return L.join("\n");
  }
  $("shareBtn").onclick = async () => {
    const text = reportText();
    if (navigator.share) { try { await navigator.share({ title: "知练诊断报告", text }); return; } catch (e) { if (e.name === "AbortError") return; } }
    try { await navigator.clipboard.writeText(text); toast("报告已复制"); } catch (e) { toast("复制失败"); }
  };

  // 导出 CSV（用于研究一：AI 与教练判断一致性）
  $("exportCsv").onclick = async () => {
    const all = (await dbAll("analyses")).sort((a, b) => a.id - b.id);
    if (!all.length) { toast("还没有数据"); return; }
    const keys = [...new Set(all.flatMap(a => Object.keys(a.summary || {})))];
    const cardIds = CARDS.cards.map(c => c.id);
    const head = ["日期", "运动员", "动作", "帧率", ...keys.map(k => (CM.LABELS[k] || (window.LIVE && LIVE.LABELS[k]) || [k])[0]), ...cardIds.map(id => id + "_AI"), ...cardIds.map(id => id + "_教练"), "教练备注"];
    const q = v => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const rows = all.map(a => [a.date, a.athleteName, a.action === "live" ? actionLabel(a) : ACTION_NAME[a.action], a.fpsReal, ...keys.map(k => a.summary[k]),
      ...cardIds.map(id => (a.hits || []).includes(id) ? 1 : 0), ...cardIds.map(id => (a.verdicts || {})[id] || ""), a.coachNote].map(q).join(","));
    const csv = "\uFEFF" + [head.map(q).join(","), ...rows].join("\n");
    const file = new File([csv], `知练数据_${COACH.ymd(new Date())}.csv`, { type: "text/csv" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === "AbortError") return; } }
    const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  };

  // ================= 运动员：画像、计划、档案 =================
  const A = { cur: null, pane: "profile", week: null, checkin: false };
  // 本地日期（toISOString 是 UTC：北京时间早上 8 点前会变成昨天，计划里的周一会显示成周日）
  const todayStr = () => COACH.ymd(new Date());
  const daysTo = d => d ? Math.round((COACH.parseYmd(d) - COACH.parseYmd(todayStr())) / 864e5) : null;
  const f2 = v => (Number.isFinite(v) ? v.toFixed(2) : "–");
  const refHtml = keys => keys.filter(k => COACH.REFS[k]).map(k => { const r = COACH.REFS[k]; return `<div>${esc(r.t)}${r.doi ? ` <a href="https://doi.org/${r.doi}" target="_blank" rel="noopener">doi.org/${r.doi}</a>` : ""}</div>`; }).join("");

  async function latestVideo(athleteId) {
    const all = (await dbAll("analyses")).filter(a => a.athleteId === athleteId && a.action === "sprint" && a.summary && Number.isFinite(a.summary.contact_time_s));
    all.sort((a, b) => b.id - a.id);
    return all[0] ? all[0].summary : null;
  }
  async function computeAthlete(a) {
    // 计划从固定起点往前走（旧版每次从今天重算，永远停在第 1 周）
    if (!a.planStart) { a.planStart = todayStr(); try { await dbPut("athletes", a); } catch (e) { /* 忽略 */ } }
    const video = await latestVideo(a.id);
    const P = COACH.profile(a, video);
    // 大脑：汇总这名运动员的视频诊断、实时捕捉、测试和每日状态，做鉴别诊断，得出训练重点
    let B = null;
    if (window.BRAIN) {
      const recs = (await dbAll("analyses")).filter(r => r.athleteId === a.id).map(r => r.action === "live" && window.LIVE ? Object.assign({ drillName: (LIVE.DRILLS.find(d => d.id === r.drill) || {}).name || "" }, r) : r);
      const O = BRAIN.observationsFromRecords(recs, { CM, TH, CARDS });
      B = BRAIN.reason(a, O.observations, P, { acwr: COACH.loadRatio(a), excluded: O.excluded });
    }
    const addons = window.BRAIN ? Object.fromEntries(Object.entries(BRAIN.CAPS).map(([k, v]) => [k, { name: v.name, addon: v.addon }])) : {};
    const focus = [...new Set([...(B ? B.focus : P.weakest || []), ...(a.focus || [])])];
    return { video, P, B, I: COACH.insights(a, P, video), PL: COACH.plan(a, P, new Date(), { focus, addons, drills: a.drills || [] }), R: COACH.readiness(a) };
  }
  function currentWeekIndex(PL) {
    const t = COACH.parseYmd(todayStr());
    let idx = 0;
    PL.weeks.forEach((w, i) => { if (COACH.parseYmd(w.start) <= t) idx = i; });
    return idx;
  }

  function renderHeroEvent(athletes) {
    const box = $("heroEvent"); if (!box) return;
    const next = athletes.map(a => ({ a, d: daysTo(a.goalDate) })).filter(x => x.d != null && x.d >= 0).sort((x, y) => x.d - y.d)[0];
    if (next) {
      const sp = window.SPORTLIB ? SPORTLIB.byId(next.a.sport || "sprint") : null;
      box.innerHTML = `<p class="eyebrow">即将到来</p><h2>${esc(next.a.name)}　${esc(sp ? sp.name : "")}</h2>
        <p class="italic">${esc(next.a.goalText || (Number.isFinite(next.a.goalTime) ? `目标 ${next.a.goalTime} 秒` : "目标比赛"))}<br>${next.a.goalDate.replace(/-/g, ".")} · 还有 ${next.d} 天</p>
        <button class="link" id="heroEventGo">查看训练计划</button>`;
      const go = $("heroEventGo"); if (go) go.onclick = () => openAthlete(next.a.id);
    } else {
      box.innerHTML = `<p class="eyebrow">运动员</p><h2>建立第一份档案</h2><p class="italic">目标、测试、每日状态，都在这里。</p><button class="link" id="heroEventGo">添加运动员</button>`;
      const go = $("heroEventGo"); if (go) go.onclick = () => { const b = $("addPerson"); if (b) b.click(); };
    }
  }
  async function renderPeople() {
    const athletes = (await dbAll("athletes")).sort((a, b) => a.name.localeCompare(b.name, "zh"));
    renderHeroEvent(athletes);
    const cards = athletes.map(a => {
      const R = COACH.readiness(a), d = daysTo(a.goalDate);
      const line = Number.isFinite(a.pb) && Number.isFinite(a.goalTime) ? `${a.pb} → ${a.goalTime} 秒` : "点开完善档案和目标";
      return `<button class="person" data-id="${a.id}"><span><span class="nm"><i class="dot ${R.level}"></i>${esc(a.name)}</span><span class="ln">${line}</span></span>
        ${d != null && d >= 0 ? `<span class="cd">${d}<small>天后目标日</small></span>` : "<span></span>"}</button>`;
    });
    cards.push(`<button class="person add" id="addPerson">＋ 添加运动员</button>`);
    $("people").innerHTML = cards.join("");
    $("people").querySelectorAll(".person[data-id]").forEach(b => b.onclick = () => openAthlete(b.dataset.id));
    $("addPerson").onclick = async () => {
      const a = { id: "a" + Date.now(), name: "新运动员", sex: "男", sessionsPerWeek: 4, tests: [], wellness: [], created: new Date().toISOString() };
      await dbPut("athletes", a);
      openAthlete(a.id, "info");
    };
  }

  async function openAthlete(id, pane) {
    const a = (await dbAll("athletes")).find(x => x.id === id);
    if (!a) return;
    A.cur = a; A.pane = pane || "profile"; A.week = null; A.checkin = false; A.prep = null;
    await renderAthlete();
    show("athlete");
  }
  async function saveAthlete() { await dbPut("athletes", A.cur); }

  async function renderAthlete() {
    const a = A.cur, C = await computeAthlete(a);
    A.C = C;
    const d = daysTo(a.goalDate);
    const sp = window.SPORTLIB ? SPORTLIB.byId(a.sport || "sprint") : null;
    if (sp && sp.id !== "sprint") {
      $("aBoard").innerHTML = `<div class="who"><span>${esc(a.name)}　${esc(sp.name)}</span><span>${a.goalDate ? a.goalDate.replace(/-/g, "/") : "未设目标日期"}</span></div>
        <div class="main"><b>${d != null && d >= 0 ? d : "–"}</b><small>天</small></div><div class="lbl">距离目标比赛</div>
        <div class="sub"><div><b style="font-size:20px">${esc(a.goalText || "未填写目标")}</b><span class="lbl">目标</span></div><div><b style="font-size:20px">${esc(SPORTLIB.GROUPS.find(g => g.id === sp.group).name)}</b><span class="lbl">项群</span></div></div>`;
      renderAthleteToday(); renderPrep();
      document.querySelectorAll(".tabs button").forEach(b => { b.setAttribute("aria-pressed", b.dataset.pane === A.pane); b.onclick = () => { A.pane = b.dataset.pane; renderPanes(); }; });
      renderPanes(); return;
    }
    $("aBoard").innerHTML = `<div class="who"><span>${esc(a.name)}　100 米</span><span>${a.goalDate ? a.goalDate.replace(/-/g, "/") : "未设目标日期"}</span></div>
      <div class="main"><b>${Number.isFinite(a.goalTime) ? a.goalTime.toFixed(2) : "–"}</b><small>s</small></div>
      <div class="lbl">目标成绩</div>
      <div class="sub">
        <div><b>${Number.isFinite(a.pb) ? a.pb.toFixed(2) : "–"}<small>s</small></b><span class="lbl">当前最好</span></div>
        <div><b>${d != null && d >= 0 ? d : "–"}<small>天</small></b><span class="lbl">${Number.isFinite(C.P.improvePct) ? `需要快 ${C.P.improvePct.toFixed(1)}%` : "距目标日"}</span></div>
      </div>`;
    renderAthleteToday(); renderPrep();
    document.querySelectorAll(".tabs button").forEach(b => { b.setAttribute("aria-pressed", b.dataset.pane === A.pane); b.onclick = () => { A.pane = b.dataset.pane; renderPanes(); }; });
    renderPanes();
  }
  function renderPanes() {
    document.querySelectorAll(".tabs button").forEach(b => b.setAttribute("aria-pressed", b.dataset.pane === A.pane));
    ["profile", "plan", "info"].forEach(p => $("p-" + p).classList.toggle("on", p === A.pane));
    if (A.pane === "profile") renderProfilePane();
    if (A.pane === "plan") renderPlanPane();
    if (A.pane === "info") renderInfoPane();
  }

  // ----- 今日 -----
  function renderAthleteToday() {
    const a = A.cur, { PL, R } = A.C;
    const wi = currentWeekIndex(PL), w = PL.weeks[wi];
    const dow = (new Date().getDay() + 6) % 7;
    const day0 = w && COACH.parseYmd(w.start) <= COACH.parseYmd(todayStr()) ? w.days.find(x => x.dow === dow) : null;
    const day = COACH.adjustDay ? COACH.adjustDay(day0, R) : day0;     // 打卡状态一般 → 降强度；状态差 → 改恢复
    const prepared = window.SESSION && a.sessions && a.sessions[todayStr()] && !a.sessions[todayStr()].rest ? a.sessions[todayStr()] : null;
    const stateNote = prepared && (R.level === "red" || R.level === "yellow") ? `<div class="msg" style="margin:6px 0">今天状态${R.level === "red" ? "差" : "一般"}，这堂课是之前排的：点“修改这堂课”，按今天的状态重新排</div>` : "";
    const sess = prepared ? stateNote + `<div class="prep-sum">已备课　共 ${prepared.total} 分钟${prepared.edited ? "　教练改过" : ""}${prepared.run && prepared.run.done ? "　已完成" : ""}</div>` + prepared.blocks.map(b => `<div class="bk"><b>${esc(b.t)}<span class="pmin">${b.min} 分</span></b>${b.items.map(i => `<div>${esc(i)}</div>`).join("")}</div>`).join("")
      : day ? day.blocks.map(b => `<div class="bk"><b>${esc(b.t)}</b>${b.items.map(i => `<div>${esc(i)}</div>`).join("")}${b.hrHint ? `<div class="hrhint">${esc(b.hrHint)}</div>` : ""}</div>`).join("") : `<div class="bk"><b>今天没有安排训练</b><div>休息或轻松活动</div></div>`;
    const canPrep = window.SESSION && day0 && !day0.blocks.every(b => /^休息/.test(b.t));
    const lv = { green: "状态良好", yellow: "注意", red: "需要恢复", none: "今天还没打卡" }[R.level];
    // 今天可能已有场边模式写入的 RPE 和时长（没有睡眠、疲劳）：缺的项用默认值，不能显示成空
    const last = (a.wellness || []).filter(x => Number.isFinite(x.sleep)).slice(-1)[0] || {};
    const cur = Object.assign({ sleep: last.sleep || 8, fatigue: 2, soreness: 2 }, (a.wellness || []).find(x => x.date === todayStr()) || {});
    const scale = (k, v) => `<div class="scale" data-k="${k}">${[1, 2, 3, 4, 5].map(n => `<button data-v="${n}" aria-pressed="${v === n}">${n}</button>`).join("")}</div>`;
    $("aToday").innerHTML = `<div class="hd"><i class="dot ${R.level}"></i><span class="grow">今天　${lv}</span><button class="btn sm" id="ciBtn">${A.checkin ? "收起" : R.level === "none" ? "打卡" : "修改"}</button></div>
      <p>${esc(R.text)}${R.reasons && R.reasons.length ? `（${R.reasons.join("，")}）` : ""}${R.note ? `<br><small style="color:var(--muted)">${esc(R.note)}</small>` : ""}</p>
      ${A.checkin ? `<div class="checkin">
        <div class="inrow"><label>昨晚睡眠（小时）<input type="number" inputmode="decimal" id="ciSleep" value="${cur.sleep}" step="0.5" min="0" max="14"></label><label>晨脉（可选，起床后静躺 1 分钟）<input type="number" inputmode="numeric" id="ciHrRest" value="${cur.hrRest ?? ""}" min="30" max="120"></label></div>
        <div class="q"><span>疲劳程度（1 很轻松，5 很累）</span>${scale("fatigue", cur.fatigue)}</div>
        <div class="q"><span>肌肉酸痛（1 没有，5 很痛）</span>${scale("soreness", cur.soreness)}</div>
        <div class="inrow"><label>训练 RPE（0–10，训练后填）<input type="number" inputmode="decimal" id="ciRpe" value="${cur.rpe ?? ""}" min="0" max="10"></label><label>训练时长（分钟）<input type="number" inputmode="numeric" id="ciMin" value="${cur.minutes ?? ""}" min="0"></label></div>
        <div class="inrow"><label>平均心率（可选）<input type="number" inputmode="numeric" id="ciHrAvg" value="${cur.hr && cur.hr.hrAvg ? cur.hr.hrAvg : ""}" min="30" max="230"></label><label>导入手表记录<input type="file" id="ciHrFile" accept=".tcx,.gpx,.csv,.txt,application/xml,text/xml,text/csv"></label></div>
        <p class="lead" style="font-size:12px;margin:0 0 8px">手表记录：从 Garmin Connect、Strava、HealthFit（Apple Watch）等导出 TCX / GPX / CSV 文件。也可以用快捷指令一键导入（见档案页）。短跑、力量、跳跃课心率跟不上，以 RPE × 时长为准。</p>
        <button class="btn go" id="ciSave">保存今日状态</button></div>` : ""}
      ${cur.hr ? `<div class="msg" style="margin-top:8px"><b>心率负荷</b>　${cur.hr.trimp != null ? `TRIMP ${cur.hr.trimp}` : ""}${cur.hr.hrAvg ? `　平均 ${cur.hr.hrAvg}` : ""}${cur.hr.hrPeak ? `　最高 ${cur.hr.hrPeak}` : ""}${cur.hr.zoneMin ? `<br><small>${cur.hr.zoneMin.map((m, i) => `${i + 1} 区 ${m} 分`).join("　")}</small>` : ""}${(cur.hr.notes || []).map(n => `<br><small>${esc(n)}</small>`).join("")}</div>` : ""}
      <div class="sess"><b style="font-size:15px">${w ? `第 ${wi + 1} 周　${w.phaseName}${w.deload ? "　调整周" : ""}` : ""}</b>${day && day.adjusted ? `<div class="msg" style="margin:6px 0">${day.adjusted === "race" ? "比赛日：比赛照常，按状态打卡加了提醒" : day.adjusted === "red" ? "今天状态差，已把计划改为恢复课" : "今天状态一般，高强度内容已降强度"}</div>` : ""}${sess}
      ${canPrep ? `<div class="prep-cta"><button class="btn sm" id="prepOpen">${prepared ? "修改这堂课" : "一分钟备课"}</button>${prepared ? `<button class="btn go sm" id="sideOpen">场边模式</button>` : ""}</div>` : ""}</div>`;
    $("ciBtn").onclick = () => { A.checkin = !A.checkin; renderAthleteToday(); };
    if ($("prepOpen")) $("prepOpen").onclick = () => openPrep(todayStr());
    if ($("sideOpen")) $("sideOpen").onclick = () => startSide(todayStr());
    if (A.checkin) {
      const vals = { fatigue: cur.fatigue, soreness: cur.soreness };
      $("aToday").querySelectorAll(".scale").forEach(s => s.querySelectorAll("button").forEach(b => b.onclick = () => {
        vals[s.dataset.k] = Number(b.dataset.v);
        s.querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", x === b));
      }));
      let imported = null;
      $("ciHrFile").onchange = async ev => {
        const f = ev.target.files && ev.target.files[0]; if (!f || !window.HRLOAD) return;
        try { imported = HRLOAD.parseWorkout(f.name, await f.text()); } catch (e) { imported = null; }
        if (!imported) { toast("没读出心率数据：请导出含心率的 TCX / GPX / CSV"); return; }
        if (!$("ciMin").value) $("ciMin").value = imported.minutes;
        toast(`已读取 ${imported.minutes} 分钟、${imported.samples.length} 个心率点`);
      };
      $("ciSave").onclick = async () => {
        const e = { date: todayStr(), sleep: Number($("ciSleep").value) || 0, fatigue: vals.fatigue, soreness: vals.soreness };
        const rpe = Number($("ciRpe").value), mins = Number($("ciMin").value), hrRest = Number($("ciHrRest").value);
        if ($("ciRpe").value !== "" && rpe >= 0) e.rpe = rpe;
        if (mins > 0) e.minutes = mins;
        if (hrRest >= 30 && hrRest <= 120) e.hrRest = hrRest;
        if (window.HRLOAD && (imported || Number($("ciHrAvg").value) > 0)) {
          const type = day0 && day0.blocks[0] ? day0.blocks[0].t : "";
          const L = HRLOAD.sessionLoad({ samples: imported ? imported.samples : null, hrAvg: Number($("ciHrAvg").value) || undefined, minutes: e.minutes, rpe: e.rpe, type }, a);
          e.hr = { trimp: L.trimp, hrAvg: L.hrAvg || Number($("ciHrAvg").value) || undefined, hrPeak: L.hrPeak, zoneMin: L.zoneMin, notes: L.notes, source: imported ? "file" : "manual" };
        } else if (cur.hr) e.hr = cur.hr;
        a.wellness = (a.wellness || []).filter(x => x.date !== e.date).concat([e]).sort((x, y) => x.date < y.date ? -1 : 1);
        await saveAthlete(); A.checkin = false; toast("已保存今日状态");
        await renderAthlete();
      };
    }
  }

  // ----- 一分钟备课：按可用时间、器材、场地、当天状态，把计划里的一天排成一堂课 -----
  function planDayFor(date) {
    const PL = A.C.PL, t = COACH.parseYmd(date), dow = (t.getDay() + 6) % 7;
    let wi = -1;
    PL.weeks.forEach((w, i) => { const s = COACH.parseYmd(w.start); if (s <= t && t - s < 7 * 864e5) wi = i; });
    const w = PL.weeks[wi];
    return w ? { w, wi, day: w.days.find(x => x.dow === dow) || null } : { w: null, wi, day: null };
  }
  function prepOpts(date) {
    const PL = A.C.PL, D = planDayFor(date);
    return { R: date === todayStr() ? A.C.R : null, F: PL.factors, group: PL.sport ? PL.sport.group : "speed", week: D.w ? Object.assign({ index: D.wi }, D.w) : null, date, athlete: A.cur };
  }
  async function savePrep(S) {
    const a = A.cur, keep = {};
    a.sessions = a.sessions || {};
    a.sessions[S.date] = S;
    const cut = COACH.ymd(new Date(Date.now() - 60 * 864e5));         // 只留最近 60 天
    Object.keys(a.sessions).forEach(k => { if (k >= cut) keep[k] = a.sessions[k]; });
    a.sessions = keep;
    await saveAthlete();
  }
  function genPrep(date) {
    const a = A.cur, D = planDayFor(date), ctx = a.prepCtx || {};
    const S = SESSION.build(D.day, Object.assign({ minutes: ctx.minutes || 90, equipment: ctx.equipment || null, straight: ctx.straight || null }, prepOpts(date)));
    S.date = date;
    return S;
  }
  async function openPrep(date) {
    if (!window.SESSION) return;
    const a = A.cur;
    let S = a.sessions && a.sessions[date];
    if (!S) { S = genPrep(date); await savePrep(S); }
    A.prep = { date };
    renderPrep(); renderAthleteToday();
    const box = $("aPrep"); if (box) box.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function renderPrep() {
    const box = $("aPrep"); if (!box) return;
    if (!A.prep || !window.SESSION || !A.cur) { box.innerHTML = ""; box.hidden = true; return; }
    box.hidden = false;
    const a = A.cur, date = A.prep.date, D = planDayFor(date);
    let S = a.sessions && a.sessions[date];
    if (!S) { box.innerHTML = ""; return; }
    SESSION.finish(S, prepOpts(date));                                   // 用最新的当天状态重新自检
    const stale = D.day && S.src !== SESSION.srcOf(D.day);
    const ctx = S.ctx, eq = ctx.equipment;
    const dt = COACH.parseYmd(date), wd = "日一二三四五六"[dt.getDay()];
    const PARTS = SESSION.PARTS;
    const extras = [];
    const B = A.C.B;
    if (B) B.focus.forEach(k => { const c = window.BRAIN && BRAIN.CAPS[k]; if (c) extras.push({ t: "重点：" + c.name, items: [c.addon] }); });
    const lib = D.w ? SESSION.library(A.C.PL, D.wi, extras) : [];
    const blocks = S.blocks.map((b, i) => {
      const main = b.kind !== "warm" && b.kind !== "cool";
      return `<div class="pb ${b.kind}"><div class="pbh"><span class="pk">${PARTS[b.kind] ? PARTS[b.kind].name : ""}</span>
        <span class="pm"><button data-act="minus" data-i="${i}" aria-label="减 5 分钟">−</button><b>${b.min}</b><small>分</small><button data-act="plus" data-i="${i}" aria-label="加 5 分钟">＋</button></span></div>
        <h4>${esc(b.t)}</h4>${b.items.map(x => b.kind === "warm" || b.kind === "cool" ? `<div class="pi demo-li">${window.MOVEPHOTOS ? MOVEPHOTOS.textHtml(x) : ""}<span>${esc(x)}</span></div>` : `<div class="pi">${esc(x)}</div>`).join("")}
        ${b.notes.map(n => `<div class="pn">${esc(n)}</div>`).join("")}
        ${main ? `<div class="pba"><button data-act="up" data-i="${i}">上移</button><button data-act="down" data-i="${i}">下移</button><button data-act="del" data-i="${i}">删除</button></div>` : ""}</div>`;
    }).join("");
    const L = S.load;
    box.innerHTML = `<div class="prep">
      <div class="hd"><b class="grow">备课　${dt.getMonth() + 1}/${dt.getDate()} 周${wd}</b><button class="x" id="prepClose" aria-label="收起">×</button></div>
      <p class="lead" style="margin:4px 0 10px;font-size:13px">${esc(S.title || "")}　课的内容来自训练计划和诊断推理；这里只按条件排顺序、分时间，教练可以再改。</p>
      <div class="pctx"><label>可用时间<input type="number" inputmode="numeric" id="pMin" value="${ctx.minutes}" min="20" max="240" step="5"><span>分钟</span></label>
        <label>直道长度<input type="number" inputmode="numeric" id="pStraight" value="${ctx.straight || ""}" placeholder="不限" min="10" max="400"><span>米</span></label></div>
      <div class="chips" id="pEq">${SESSION.EQUIP.map(e => `<button data-k="${e.k}" aria-pressed="${!eq || eq.includes(e.k)}">${e.name}</button>`).join("")}</div>
      <button class="btn sm" id="pGen" style="width:100%">按这些条件重新排${S.edited ? "（会替换你的修改）" : ""}</button>
      ${stale ? `<div class="msg">训练计划已经更新（新的测试、诊断或伤病记录），这堂课是按旧计划排的，建议重新排。</div>` : ""}
      ${S.rest ? "" : `<div class="psum"><b>${S.total}</b> 分钟（可用 ${ctx.minutes}）　主体负荷约 ${L.main}${L.planned ? `，计划 ${L.planned}` : ""}<small>RPE × 分钟，估算</small></div>`}
      ${S.checks.map(c => `<div class="chk ${c.level}">${c.level === "warn" ? "<b>注意</b>　" : ""}${esc(c.text)}</div>`).join("")}
      ${(S.notes || []).map(n => `<div class="chk tip">${esc(n)}</div>`).join("")}
      ${blocks}
      ${!S.rest && lib.length ? `<div class="addtest"><select id="pAdd">${lib.map((b, i) => `<option value="${i}">${esc(b.t)}</option>`).join("")}</select><button class="btn sm" id="pAddBtn">加一项</button></div>` : ""}
      ${!S.rest ? `<button class="btn go" id="pSide" style="width:100%;margin-top:12px">场边模式</button>` : ""}
      <p class="lead" style="font-size:12px;margin-top:10px">排课规则（经验原则，见知识库“课内顺序”）：热身 → 速度与技术 → 专项 → 力量与爆发 → 耐力 → 预防 → 放松。时间不够时先压次要内容，速度和力量课减组数、不缩短组间休息；不会为了填满时间而加量。</p>
    </div>`;
    const redo = async S2 => { await savePrep(S2); renderPrep(); renderAthleteToday(); };
    $("prepClose").onclick = () => { A.prep = null; renderPrep(); };
    $("pEq").querySelectorAll("button").forEach(b => b.onclick = () => b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") !== "true"));
    $("pGen").onclick = async () => {
      if (S.edited && !confirm("重新排会替换你对这堂课的修改，继续？")) return;
      const minutes = Number($("pMin").value), straight = Number($("pStraight").value);
      const on = [...$("pEq").querySelectorAll("button")].filter(b => b.getAttribute("aria-pressed") === "true").map(b => b.dataset.k);
      a.prepCtx = { minutes: minutes >= 20 ? minutes : 90, equipment: on.length === SESSION.EQUIP.length ? null : on, straight: straight > 0 ? straight : null };
      await redo(genPrep(date)); toast("已按新条件排好");
    };
    box.querySelectorAll("[data-act]").forEach(b => b.onclick = async () => {
      const i = Number(b.dataset.i), o = prepOpts(date), act = b.dataset.act;
      if (act === "minus") SESSION.setMin(S, i, S.blocks[i].min - 5, o);
      if (act === "plus") SESSION.setMin(S, i, S.blocks[i].min + 5, o);
      if (act === "up") SESSION.move(S, i, -1, o);
      if (act === "down") SESSION.move(S, i, 1, o);
      if (act === "del") SESSION.remove(S, i, o);
      await redo(S);
    });
    if ($("pAddBtn")) $("pAddBtn").onclick = async () => { const blk = lib[Number($("pAdd").value)]; if (blk) { SESSION.add(S, blk, prepOpts(date)); await redo(S); toast(`已加入：${blk.t}`); } };
    if ($("pSide")) $("pSide").onclick = () => startSide(date);
    demoBind(box);
  }

  // ----- 场边模式：按时间线走，到点提醒；结束时记录 RPE 和实际时长（进入负荷监控） -----
  var SD = { S: null, date: null, timer: null, wake: null, audio: null, voice: true, alerted: -1, ending: false };   // var：show() 早于这里执行时也不会报错
  const mmss = ms => { const t = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
  function sideNow() { const r = SD.S.run; return r.paused || Date.now(); }
  async function sideSave() { try { await savePrep(SD.S); } catch (e) { /* 忽略 */ } }
  async function keepAwake() {
    try { if ("wakeLock" in navigator && !SD.wake) { SD.wake = await navigator.wakeLock.request("screen"); SD.wake.addEventListener("release", () => { SD.wake = null; }); } } catch (e) { SD.wake = null; }
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && SD.timer) keepAwake(); });
  function beep() {
    try {
      const ctx = SD.audio; if (!ctx) return;
      [0, 0.25].forEach(t0 => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
        g.gain.setValueAtTime(0.0001, ctx.currentTime + t0); g.gain.exponentialRampToValueAtTime(0.4, ctx.currentTime + t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t0 + 0.2);
        o.start(ctx.currentTime + t0); o.stop(ctx.currentTime + t0 + 0.22); });
    } catch (e) { /* 忽略 */ }
  }
  function sideSay(text) { try { if (SD.voice && window.speechSynthesis) { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = "zh-CN"; speechSynthesis.speak(u); } } catch (e) { /* 忽略 */ } }
  async function startSide(date) {
    if (!window.SESSION || !A.cur) return;
    // 声音和语音必须在点击的同一时刻创建/解锁（iPhone 的要求），所以放在任何 await 之前
    try { SD.audio = SD.audio || new (window.AudioContext || window.webkitAudioContext)(); if (SD.audio.state === "suspended") SD.audio.resume(); } catch (e) { SD.audio = null; }
    try { if (window.speechSynthesis) speechSynthesis.speak(new SpeechSynthesisUtterance("")); } catch (e) { /* 忽略 */ }
    let S = A.cur.sessions && A.cur.sessions[date];
    if (!S) { S = genPrep(date); await savePrep(S); }
    if (S.rest || !S.blocks.length) { toast("今天没有训练内容"); return; }
    SD.S = S; SD.date = date; SD.ending = false;
    const now = Date.now();
    if (!S.run || S.run.done) S.run = { idx: 0, t0: now, pauseMs: 0, bStart: now, bPauseMs: 0, paused: null };   // 已有进度（页面被系统关掉后重开）就接着走
    S.run.idx = Math.min(S.run.idx, S.blocks.length - 1);              // 开始后教练删过内容
    SD.alerted = -1;
    await sideSave();
    show("side");
    sideSay(`开始：${S.blocks[S.run.idx].t}`);
    keepAwake();
    renderSide();
    clearInterval(SD.timer); SD.timer = setInterval(tickSide, 500);
  }
  function stopSide() {
    if (!SD) return;
    clearInterval(SD.timer); SD.timer = null;
    try { if (SD.wake) SD.wake.release(); } catch (e) { /* 忽略 */ }
    SD.wake = null;
  }
  function renderSide() {
    const S = SD.S, r = S.run, b = S.blocks[r.idx], nx = S.blocks[r.idx + 1], box = $("sideBox");
    if (!box) return;
    if (SD.ending) { renderSideEnd(); return; }
    const PARTS = SESSION.PARTS;
    box.innerHTML = `<div class="side-top"><span>${r.idx + 1} / ${S.blocks.length}</span><span id="sdTotal"></span></div>
      <div class="side-prog"><i id="sdProg"></i></div>
      <p class="eyebrow" style="margin-top:18px">${PARTS[b.kind] ? PARTS[b.kind].name : ""}　计划 ${b.min} 分钟</p>
      <h2 class="side-t">${esc(b.t)}</h2>
      <div class="side-clock" id="sdClock">--:--</div>
      <div class="side-items">${b.items.map(x => (b.kind === "warm" || b.kind === "cool") ? `<div class="demo-li">${window.MOVEPHOTOS ? MOVEPHOTOS.textHtml(x) : ""}<span>${esc(x)}</span></div>` : `<div>${esc(x)}</div>`).join("")}${b.notes.map(n => `<div class="pn">${esc(n)}</div>`).join("")}</div>
      <p class="side-next">${nx ? `下一项：${esc(nx.t)}（${nx.min} 分钟）` : "这是最后一项"}</p>
      <div class="side-ctrl"><button class="btn" id="sdPrev" ${r.idx ? "" : "disabled"}>上一项</button><button class="btn" id="sdPause">${r.paused ? "继续" : "暂停"}</button><button class="btn go" id="sdNext">${nx ? "下一项" : "结束"}</button></div>
      <div class="side-ctrl"><button class="btn quiet" id="sdVoice">声音：${SD.voice ? "开" : "关"}</button><button class="btn quiet" id="sdEnd">结束训练</button></div>`;
    const go = async d => {
      const now = Date.now();
      if (r.paused) { r.pauseMs += now - r.paused; r.paused = null; }
      r.idx = Math.max(0, Math.min(S.blocks.length - 1, r.idx + d)); r.bStart = now; r.bPauseMs = 0; SD.alerted = -1;
      sideSay(`${S.blocks[r.idx].t}`);
      await sideSave(); renderSide();
    };
    $("sdPrev").onclick = () => go(-1);
    $("sdNext").onclick = () => (nx ? go(1) : (SD.ending = true, renderSide()));
    $("sdPause").onclick = async () => {
      const now = Date.now();
      if (r.paused) { const d = now - r.paused; r.pauseMs += d; r.bPauseMs += d; r.paused = null; } else r.paused = now;
      await sideSave(); renderSide();
    };
    $("sdVoice").onclick = () => { SD.voice = !SD.voice; renderSide(); };
    $("sdEnd").onclick = () => { SD.ending = true; renderSide(); };
    demoBind(box);
    tickSide();
  }
  function tickSide() {
    if (!SD.S || SD.ending) return;
    const S = SD.S, r = S.run, b = S.blocks[r.idx], now = sideNow();
    const el = now - r.bStart - r.bPauseMs, left = b.min * 60000 - el, tot = now - r.t0 - r.pauseMs;
    const c = $("sdClock"); if (!c) return;
    c.textContent = left >= 0 ? mmss(left) : "+" + mmss(-left);
    c.classList.toggle("over", left < 0); c.classList.toggle("paused", !!r.paused);
    $("sdTotal").textContent = `已练 ${mmss(tot)}　计划 ${S.total} 分钟`;
    const done = S.blocks.slice(0, r.idx).reduce((s, x) => s + x.min, 0) * 60000 + Math.min(el, b.min * 60000);
    $("sdProg").style.width = `${Math.min(100, done / (S.total * 60000) * 100).toFixed(1)}%`;
    if (left <= 0 && SD.alerted !== r.idx && !r.paused) {
      SD.alerted = r.idx; beep();
      const nx = S.blocks[r.idx + 1];
      sideSay(nx ? `时间到。下一项：${nx.t}` : "时间到，训练结束");
    }
  }
  function renderSideEnd() {
    const S = SD.S, r = S.run, tot = Math.max(1, Math.round((sideNow() - r.t0 - r.pauseMs) / 60000));
    const prev = (A.cur.wellness || []).find(x => x.date === SD.date) || {};
    let rpe = Number.isFinite(prev.rpe) ? prev.rpe : null;
    $("sideBox").innerHTML = `<p class="eyebrow" style="margin-top:12px">训练结束</p><h2 class="side-t">这堂课有多累？</h2>
      <p class="lead">RPE：0 = 休息，5 = 吃力，10 = 极限。按整堂课的感觉打分，稍微休息后再打更准。</p>
      <div class="scale rpe" id="sdRpe">${Array.from({ length: 11 }, (_, n) => `<button data-v="${n}" aria-pressed="${rpe === n}">${n}</button>`).join("")}</div>
      <label class="side-min">实际时长<input type="number" inputmode="numeric" id="sdMin" value="${tot}" min="1" max="400"><span>分钟（计划 ${S.total}）</span></label>
      <button class="btn go" id="sdSave" style="width:100%;margin-top:14px">保存</button>
      <button class="btn quiet" id="sdBack" style="width:100%;margin-top:8px">返回继续训练</button>
      <p class="lead" style="font-size:12px;margin-top:12px">RPE × 时长 = 这堂课的负荷，进入每周负荷和急慢性负荷比。手表导入的心率可以在“今天”打卡里补充。</p>`;
    $("sdRpe").querySelectorAll("button").forEach(b => b.onclick = () => { rpe = Number(b.dataset.v); $("sdRpe").querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", x === b)); });
    $("sdBack").onclick = () => { SD.ending = false; renderSide(); };
    $("sdSave").onclick = async () => {
      if (rpe == null) { toast("请选择 RPE"); return; }
      const a = A.cur, mins = Number($("sdMin").value);
      a.wellness = SESSION.logSession(a.wellness, SD.date, rpe, mins);
      S.run.done = true; S.actual = { rpe, minutes: Math.round(mins) };
      await savePrep(S);
      stopSide(); SD.ending = false;
      toast(`已记录：RPE ${rpe} × ${Math.round(mins)} 分钟`);
      if (viewStack[viewStack.length - 1] === "side") viewStack.pop();   // 返回键不再回到场边模式
      openAthlete(a.id, "plan");
    };
  }

  // ----- 画像 -----
  function radarSvg(radar) {
    const n = radar.length, cx = 170, cy = 158, R = 112, maxS = 120;
    const ang = i => -Math.PI / 2 + i * 2 * Math.PI / n;
    const P = (i, s) => [cx + Math.cos(ang(i)) * R * s / maxS, cy + Math.sin(ang(i)) * R * s / maxS];
    const ring = s => radar.map((_, i) => P(i, s).map(v => v.toFixed(1)).join(",")).join(" ");
    const curPts = radar.map((x, i) => P(i, Number.isFinite(x.score) ? x.score : 0).map(v => v.toFixed(1)).join(",")).join(" ");
    const spokes = radar.map((_, i) => { const [x, y] = P(i, maxS); return `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="var(--rule)"/>`; }).join("");
    const labels = radar.map((x, i) => {
      const [lx, ly] = P(i, maxS + 22), anchor = Math.abs(lx - cx) < 8 ? "middle" : lx > cx ? "start" : "end";
      const s = Number.isFinite(x.score) ? `${x.score}` : "缺数据";
      return `<text x="${lx}" y="${ly}" text-anchor="${anchor}" font-size="14" fill="var(--ink)" font-weight="600">${x.name}</text>
        <text x="${lx}" y="${ly + 16}" text-anchor="${anchor}" font-size="13" fill="${Number.isFinite(x.score) ? (x.score < 90 ? "var(--red)" : "var(--muted)") : "var(--muted)"}" font-family="DIN Alternate, Bahnschrift, sans-serif">${s}</text>`;
    }).join("");
    const dots = radar.map((x, i) => Number.isFinite(x.score) ? `<circle cx="${P(i, x.score)[0]}" cy="${P(i, x.score)[1]}" r="4" fill="var(--green)"/>` : "").join("");
    return `<svg viewBox="-28 0 396 330" role="img" aria-label="能力雷达">${spokes}
      <polygon points="${ring(50)}" fill="none" stroke="var(--rule)"/>
      <polygon points="${ring(100)}" fill="none" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="5 4"/>
      <polygon points="${curPts}" fill="color-mix(in srgb, var(--green) 22%, transparent)" stroke="var(--green)" stroke-width="2.5"/>${dots}${labels}</svg>
      <div class="legend"><span><i style="background:var(--green)"></i>当前</span><span><i style="background:var(--ink)"></i>目标模型 = 100</span></div>`;
  }
  function renderProfilePane() {
    const a = A.cur, { P, I, video } = A.C, E = COACH.ELITE;
    const needGoal = !Number.isFinite(a.goalTime) || !Number.isFinite(a.pb);
    const rows = [
      ["最高速度 m/s", P.cur.vmax, P.tgt.vmax, E.v],
      ["30 米起跑 s", P.cur.t30, P.tgt.t30, null],
      ["30 米行进间 s", Number.isFinite(P.cur.vmax) ? 30 / P.cur.vmax : null, P.tgt.flying30, 30 / E.v],
      ["触地时间 s", video && video.contact_time_s, P.targets.ct, E.ct],
      ["腾空时间 s", video && video.flight_time_s, null, E.ft],
      ["步长 m", video && video.step_length_m, P.combos && P.combos.slAtSameSF, E.sl],
      ["步频 步/秒", video && video.step_frequency_hz, P.combos && P.combos.sfAtSameSL, E.sf],
    ];
    const fmt3 = (v, k) => Number.isFinite(v) ? (k.includes("触地") || k.includes("腾空") ? v.toFixed(3) : v.toFixed(2)) : "–";
    $("p-profile").innerHTML = `
      ${needGoal ? `<div class="msg"><b>先完善档案：</b>填写 100 米最好成绩、目标成绩和目标日期，才能计算目标模型和训练计划。<button class="btn sm" style="margin-left:8px" id="goInfo">去填写</button></div>` : ""}
      <h3 class="sec">能力画像</h3>
      <div class="radarbox">${radarSvg(P.radar)}</div>
      <ul class="axes">${P.radar.map(x => `<li><span class="an">${x.name}</span><span class="as ${Number.isFinite(x.score) && x.score < 90 ? "low" : ""}">${Number.isFinite(x.score) ? x.score : "–"}</span>
        <span class="ad">${x.cur ? `现在 ${esc(x.cur)}　目标 ${esc(x.tgt || "–")}` : `需要：${esc(x.need)}`}</span></li>`).join("")}</ul>
      <h3 class="sec">与目标模型、优秀运动员对比</h3>
      <table class="cmp"><tr><th></th><th>现在</th><th>目标</th><th>${E.name}</th></tr>
        ${rows.map(r => `<tr><td>${r[0]}</td><td>${fmt3(r[1], r[0])}</td><td class="tg">${fmt3(r[2], r[0])}</td><td>${fmt3(r[3], r[0])}</td></tr>`).join("")}</table>
      <p class="lead" style="margin-top:8px;font-size:13px">目标由短跑单指数速度模型从目标成绩倒推（未计后程减速，实际需求略高）；最高速度来源：${esc(P.cur.vmaxSrc || "暂无")}。${E.name}数据为${E.note}。</p>
      <details class="ins" style="padding:10px 18px"><summary style="font-size:13px;color:var(--muted)">模型与数据来源</summary>${refHtml(["samozino2016", "coh2018"])}</details>
      ${brainHtml(A.C.B)}
      <h3 class="sec">多学科分析</h3>
      ${I.map(x => `<div class="ins"><div class="ar">${esc(x.area)}</div><h4>${esc(x.title)}</h4><ul>${x.bullets.map(b => `<li>${esc(b)}</li>`).join("")}</ul>
        ${x.refs.length || x.level ? `<details><summary>依据${x.level ? "　" + esc(x.level) : ""}</summary>${refHtml(x.refs)}</details>` : ""}</div>`).join("")}`;
    const gi = $("goInfo"); if (gi) gi.onclick = () => { A.pane = "info"; renderPanes(); };
    if (typeof bindPrinciples === "function") bindPrinciples($("p-profile"));
  }

  // 大脑的推理结果：训练重点（推理链、可信度、复测）、还不能确定的、需要补的测试、安全提醒、被教练排除的
  function brainHtml(B) {
    if (!B) return "";
    const conf = { 高: "两个以上来源互相印证", 中: "单一来源，多次出现或差距明显", 低: "证据还少，先复测" };
    return `<h3 class="sec">诊断推理</h3>
      ${B.cautions.map(c => `<div class="msg" style="border-color:rgba(180,83,9,.35)"><b style="color:#B45309">${c.level === "injury" ? "伤病" : c.level === "load" ? "负荷" : "安全"}</b>　${esc(c.text)}</div>`).join("")}
      ${B.priorities.length ? B.priorities.slice(0, 5).map((p, i) => `<div class="ins"><div class="ar">训练重点 ${i + 1}${i < 3 ? "　已写进训练计划" : ""}</div>
        <h4>${esc(p.name)}　<small style="font-weight:400">可信度 ${p.confidence}（${conf[p.confidence]}）</small></h4>
        <ul>${p.why.slice(0, 4).map(w => `<li>${esc(w)}</li>`).join("")}</ul>
        <p style="font-size:13px;margin:6px 0 0">练什么：${esc(p.addon)}<br>怎么复测：${esc(p.retest)}</p>
        ${principleChips(p.principles)}</div>`).join("") : `<p class="lead">还没有足够的数据做判断。</p>`}
      ${B.undecided.length ? `<div class="ins"><div class="ar">还不能确定</div><ul>${B.undecided.map(t => `<li>${esc(t)}</li>`).join("")}</ul></div>` : ""}
      ${B.gaps.length ? `<div class="msg">${B.gaps.map(esc).join("<br>")}</div>` : ""}
      ${B.excluded.length ? `<details class="ins" style="padding:10px 18px"><summary style="font-size:13px;color:var(--muted)">教练排除的结论 ${B.excluded.length} 条</summary><ul>${B.excluded.map(x => `<li>${esc(x.text)}</li>`).join("")}</ul></details>` : ""}
      <p class="lead" style="font-size:12px">推理方法：每个现象列出几种可能原因，用测试、视频、实时捕捉的数据互相证实或排除；规则权重是经验值，结论需教练确认。教练在视频结果里点“不认同”的问题不会进入推理。</p>`;
  }

  // ----- 计划 -----
  function renderPlanPane() {
    const { PL } = A.C, now = currentWeekIndex(PL);
    if (A.week == null) A.week = now;
    const w = PL.weeks[A.week];
    const phaseColor = { gp: "var(--ph1)", sp: "var(--ph2)", cp: "var(--ph3)", taper: "var(--ph4)" };
    const G = PL.group;
    $("p-plan").innerHTML = `
      ${G ? `<div class="ins"><div class="ar">${esc(G.name)}</div><h4>训练重点</h4><ul>${G.priorities.map(x => `<li>${esc(x)}</li>`).join("")}</ul>
        <details><summary>项群特点、测试指标与伤病预防</summary><p>${esc(G.traits)}</p><p><b>测试：</b>${G.tests.map(esc).join("；")}</p><p><b>预防：</b>${G.prehab.map(esc).join("；")}</p></details></div>` : ""}
      ${(PL.notes || []).map(n => `<div class="msg">${esc(n)}</div>`).join("")}
      <h3 class="sec">${PL.total} 周计划</h3>
      <div class="weeks">${PL.weeks.map((x, i) => `<button class="wk ${x.phase} ${x.deload ? "deload" : ""} ${i === now ? "now" : ""}" data-i="${i}" aria-pressed="${i === A.week}">${i + 1}${x.test ? `<span class="t">测</span>` : ""}</button>`).join("")}</div>
      <div class="phases">${PL.phases.map(p => `<span><i style="background:${phaseColor[p.key]}"></i>${p.name} ${p.weeks} 周</span>`).join("")}<span>斜纹 = 调整周　测 = 测试</span></div>
      <div class="wkhead"><b>第 ${A.week + 1} 周　${w.phaseName}${w.deload ? "　调整周" : ""}</b><span>${w.start.slice(5).replace("-", "/")} 起</span></div>
      <p class="lead" style="margin:-4px 0 12px">${esc(PL.phases.find(p => p.key === w.phase).goal)}${w.deload ? "。本周训练量约为平时的 60%，让身体吸收训练效果" : ""}</p>
      ${w.days.map(d => { const date = COACH.parseYmd(w.start); date.setDate(date.getDate() + d.dow); const isToday = COACH.ymd(date) === todayStr();
        const ds = COACH.ymd(date), canPrep = window.SESSION && ds >= todayStr() && !d.blocks.every(b => /^休息/.test(b.t)), done = A.cur.sessions && A.cur.sessions[ds];
        return `<div class="day ${isToday ? "today-day" : ""}"><div class="dn">${d.day}<small>${date.getMonth() + 1}/${date.getDate()}</small>${canPrep ? `<button class="dprep" data-prep="${ds}">${done ? "已备课" : "备课"}</button>` : ""}</div><div>${d.blocks.map(b => `<div class="bk"><b>${esc(b.t)}</b>${b.items.map(i => `<div>${esc(i)}</div>`).join("")}${b.hrHint ? `<div class="hrhint">${esc(b.hrHint)}</div>` : ""}</div>`).join("")}</div></div>`; }).join("")}
      ${PL.focus.length ? `<div class="msg ok" style="margin-top:12px"><b>当前重点：</b>${PL.focus.map(f => (window.BRAIN && BRAIN.CAPS[f] ? BRAIN.CAPS[f].name : f)).join("、")}（来自“画像”页的诊断推理）</div>` : ""}
      ${PL.load ? `<p class="lead" style="font-size:13px;margin-top:12px">负荷自检：本周计划负荷约 ${PL.load.weekly[A.week]}（RPE × 分钟，估算）${PL.load.ratio[A.week] != null ? `，是前几周平均的 ${PL.load.ratio[A.week]} 倍` : ""}。全程最大 ${PL.load.max ?? "–"} 倍（建议 ≤ 1.3）${w.ramp ? `；本周是过渡周，量约为课表的 ${Math.round(w.ramp * 100)}%` : ""}。</p>` : ""}
      <p class="lead" style="font-size:13px;margin-top:12px">计划从 ${esc(PL.start || "")} 开始，按周期化原则排到目标日期，是模板建议，需要教练审核调整。每个测试周录入新成绩后，画像和计划会自动更新。</p>
      <details class="ins" style="padding:10px 18px"><summary style="font-size:13px;color:var(--muted)">依据</summary>${refHtml(PL.refs)}</details>`;
    $("p-plan").querySelectorAll(".wk").forEach(b => b.onclick = () => { A.week = Number(b.dataset.i); renderPlanPane(); });
    $("p-plan").querySelectorAll("[data-prep]").forEach(b => b.onclick = () => openPrep(b.dataset.prep));
    const nowEl = $("p-plan").querySelector(".wk.now"); if (nowEl) nowEl.scrollIntoView({ block: "nearest", inline: "center" });
  }

  function hrPanelHtml(a) {
    if (!window.HRLOAD) return "";
    const Z = HRLOAD.zonesOf(a);
    const src = Z ? Z.source : "还不能计算区间";
    const zones = Z ? `<ul class="hr-zones">${Z.zones.map(z => `<li><span>${esc(z.name)}<br><small>${esc(z.pct || "")}</small></span><b>${esc(z.label)}</b></li>`).join("")}</ul>
      <p class="lead" style="font-size:12px">${esc(Z.note || "")}　单位：次/分</p>` : `<p class="lead">请填写出生年份，或实测最大心率，才能估算区间。</p>`;
    const lthrLine = a.lthr ? `已标定乳酸阈 ${a.lthr} 次/分${a.lthrDate ? "　" + a.lthrDate.replace(/-/g, "/") : ""}${a.lthrMethod === "tt30" ? "　30 分钟测试" : a.lthrMethod === "manual" ? "　手动填写" : ""}` : "尚未标定乳酸阈：有实测值或完成 30 分钟计时测试后，区间会改按乳酸阈计算";
    const tpl = HRLOAD.importUrlTemplate(new URL(".", location.href).href);
    return `<div class="hr-panel" id="hrPanel">
      <h3>个体心率域与乳酸阈标定</h3>
      <p class="hr-src">${esc(src)}</p>
      <p class="lead" style="font-size:13px">${esc(lthrLine)}</p>
      ${zones}
      <h3 class="sec">手动写入</h3>
      <div class="inrow"><label>静息心率（次/分）<input type="number" inputmode="numeric" id="hrRestIn" min="30" max="120" value="${a.hrRest ?? ""}"></label>
        <label>最大心率（次/分）<input type="number" inputmode="numeric" id="hrMaxIn" min="121" max="230" value="${a.hrMax ?? ""}"></label></div>
      <div class="inrow"><label>乳酸阈心率（次/分）<input type="number" inputmode="numeric" id="lthrIn" min="100" max="220" value="${a.lthr ?? ""}"></label>
        <label>阈值配速（可选）<input type="text" id="lthrPaceIn" placeholder="如 4:10/km" value="${esc(a.lthrPace || "")}"></label></div>
      <button class="btn go" id="hrSaveManual" style="width:100%;margin-top:8px">保存到档案</button>
      <h3 class="sec">30 分钟计时测试</h3>
      <p class="lead" style="font-size:13px">充分热身后全力跑、骑或游 30 分钟。取最后 20 分钟平均心率作为场地乳酸阈。有效覆盖至少 25 分钟。这不是抽血测试，结果需教练审核。</p>
      <div class="inrow"><label>导入测试的手表记录<input type="file" id="hrTtFile" accept=".tcx,.gpx,.csv,.txt,application/xml,text/xml,text/csv"></label></div>
      <div id="hrTtOut"></div>
      <h3 class="sec">Apple Watch 快捷指令配置步骤</h3>
      <div class="hr-guide">
        <ol>
          <li>打开 iPhone「快捷指令」，点右上角加号。</li>
          <li>添加操作「查找健康样本」或「查找体能训练」，选出今天这次训练。</li>
          <li>读取时长、平均心率、最高心率；需要时再填 RPE 和训练类型。</li>
          <li>添加「打开 URL」，把下面的模板贴进去，把中文占位换成快捷指令变量。日期用本地日期，不要用世界时。</li>
          <li>保存后可放到主屏幕。训练结束点一下，会打开知练并请你确认写入当前运动员。</li>
        </ol>
        <p>本页读不到「健康」App 里的数据，只能靠快捷指令打开这个网址，或导入 TCX / GPX / CSV。</p>
      </div>
      <button class="btn" id="hrCopyTpl" style="width:100%">复制导入网址模板</button>
      <p class="lead" style="font-size:12px;margin-top:8px;word-break:break-all">${esc(tpl)}</p>
      <div class="inrow" style="margin-top:10px"><label>也可以在这里导入 TCX / GPX / CSV<input type="file" id="hrFileImport" accept=".tcx,.gpx,.csv,.txt,application/xml,text/xml,text/csv"></label></div>
    </div>`;
  }
  function bindHrPanel(a) {
    if (!$("hrPanel") || !window.HRLOAD) return;
    $("hrSaveManual").onclick = async () => {
      const patch = { hrRest: $("hrRestIn").value, hrMax: $("hrMaxIn").value, lthr: $("lthrIn").value, lthrPace: $("lthrPaceIn").value.trim(), lthrDate: todayStr(), lthrMethod: "manual" };
      const next = HRLOAD.applyCalibration(a, patch);
      ["hrMax", "hrRest", "lthr", "lthrDate", "lthrMethod", "lthrPace"].forEach(k => { if (next[k] == null) delete a[k]; else a[k] = next[k]; });
      await saveAthlete(); A.C = await computeAthlete(a); toast("已保存心率标定"); renderInfoPane(); renderBoardOnly();
    };
    $("hrCopyTpl").onclick = async () => {
      const tpl = HRLOAD.importUrlTemplate(new URL(".", location.href).href);
      try { await navigator.clipboard.writeText(tpl); toast("已复制导入网址模板"); }
      catch (e) { prompt("请长按复制", tpl); }
    };
    const readWorkout = async file => {
      if (!file) return null;
      try { return HRLOAD.parseWorkout(file.name, await file.text()); } catch (e) { return null; }
    };
    $("hrTtFile").onchange = async ev => {
      const w = await readWorkout(ev.target.files && ev.target.files[0]);
      if (!w) { toast("没读出心率数据：请导出含心率的 TCX / GPX / CSV"); return; }
      const R = HRLOAD.estimateLthrFromTT30(w.samples);
      $("hrTtOut").innerHTML = `<div class="msg ${R.ok ? "ok" : ""}"><b>${R.ok ? `估算乳酸阈 ${R.lthr} 次/分` : "这次记录还不能用来标定"}</b>
        ${R.coveredMin != null ? `<br>有效覆盖 ${R.coveredMin} 分钟` : ""}${R.reliability ? `　可靠性 ${R.reliability === "high" ? "较高" : R.reliability === "mid" ? "一般" : "偏低"}` : ""}
        ${(R.notes || []).map(n => `<br><small>${esc(n)}</small>`).join("")}</div>
        ${R.ok ? `<button class="btn go" id="hrTtSave" style="width:100%">把 ${R.lthr} 写入乳酸阈</button>` : ""}`;
      if ($("hrTtSave")) $("hrTtSave").onclick = async () => {
        const next = HRLOAD.applyCalibration(a, { lthr: R.lthr, lthrDate: todayStr(), lthrMethod: "tt30" });
        a.lthr = next.lthr; a.lthrDate = next.lthrDate; a.lthrMethod = next.lthrMethod;
        await saveAthlete(); A.C = await computeAthlete(a); toast("已写入乳酸阈，区间已更新"); renderInfoPane();
      };
    };
    $("hrFileImport").onchange = async ev => {
      const w = await readWorkout(ev.target.files && ev.target.files[0]);
      if (!w) { toast("没读出心率数据：请导出含心率的 TCX / GPX / CSV"); return; }
      pendingHrImport = { date: todayStr(), minutes: w.minutes, samples: w.samples, source: "file", type: "" };
      const L = HRLOAD.sessionLoad({ samples: w.samples, minutes: w.minutes }, a);
      pendingHrImport.hrAvg = L.hrAvg; pendingHrImport.hrPeak = L.hrPeak;
      showHrImport(pendingHrImport, a, L);
    };
  }
  async function renderPhysioBox() {
    const box = $("physioBox"); if (!box) return;
    const tags = ["轻松有氧区", "节奏/有氧强化", "接近或超过乳酸阈", "未标注"];
    let athlete = null;
    if (S.athleteId) athlete = (await dbAll("athletes")).find(x => x.id === S.athleteId);
    const day = S.date ? COACH.ymd(new Date(S.date)) : todayStr();
    const well = athlete && (athlete.wellness || []).find(x => x.date === day);
    const same = well && well.hr ? HRLOAD.physioFromHr(well.hr, athlete) : null;
    if (!S.physio && same) S.physio = Object.assign({ date: day, from: "same-day" }, same);
    const cur = (S.physio && S.physio.tag) || "未标注";
    const summary = S.physio && (S.physio.hrAvg || S.physio.zone) ? `当天心率${S.physio.hrAvg ? "　平均 " + S.physio.hrAvg : ""}${S.physio.hrPeak ? "　最高 " + S.physio.hrPeak : ""}${S.physio.zone ? "　" + S.physio.zone : ""}${S.physio.source ? "　" + S.physio.source : ""}` : (same ? "已找到当天导入的心率，可对照技术动作" : "当天还没有心率记录。可先在打卡或快捷指令里导入，再回来对照。");
    box.innerHTML = `<p class="lead" style="font-size:13px">${esc(summary)}</p>
      <p class="lead" style="font-size:12px">给这段视频标上当时的生理状态，方便比较轻松和接近乳酸阈时的技术。</p>
      <div class="chips" id="physioTags">${tags.map(t => `<button data-tag="${esc(t)}" aria-pressed="${cur === t}">${esc(t)}</button>`).join("")}</div>`;
    box.querySelectorAll("[data-tag]").forEach(b => b.onclick = () => {
      const tag = b.dataset.tag === "未标注" ? "" : b.dataset.tag;
      S.physio = Object.assign({}, S.physio || same || {}, { tag, date: day });
      box.querySelectorAll("[data-tag]").forEach(x => x.setAttribute("aria-pressed", x === b));
    });
  }
  let pendingHrImport = null;
  function showHrImport(payload, athlete, L) {
    const box = $("hrImportBox"); if (!box) return;
    const date = payload.date || todayStr();
    const prev = athlete && (athlete.wellness || []).find(x => x.date === date);
    $("hrImportBody").innerHTML = `<p>${esc(athlete ? athlete.name : "还没有运动员档案")}　${esc(date.replace(/-/g, "/"))}</p>
      <p>时长 ${payload.minutes || "–"} 分钟${payload.hrAvg || (L && L.hrAvg) ? "　平均心率 " + (payload.hrAvg || L.hrAvg) : ""}${payload.hrPeak || (L && L.hrPeak) ? "　最高 " + (payload.hrPeak || L.hrPeak) : ""}${payload.rpe != null ? "　RPE " + payload.rpe : ""}${payload.type ? "　" + esc(payload.type) : ""}</p>
      ${L && L.trimp != null ? `<p>心率负荷 TRIMP ${L.trimp}${L.srpe != null ? "　主观负荷 " + L.srpe : ""}</p>` : ""}
      ${prev && prev.hr ? `<p class="lead" style="font-size:13px">这一天已经有心率记录，确认后会覆盖原来的心率负荷。</p>` : ""}
      ${(L && L.notes || []).map(n => `<p class="lead" style="font-size:13px">${esc(n)}</p>`).join("")}
      ${athlete ? "" : "<p>请先添加一名运动员，再导入。</p>"}`;
    box.hidden = false;
    $("hrImportOk").onclick = async () => { await confirmHrImport(); };
    $("hrImportCancel").onclick = () => { pendingHrImport = null; box.hidden = true; };
  }
  async function confirmHrImport() {
    const payload = pendingHrImport; if (!payload) { $("hrImportBox").hidden = true; return; }
    const athletes = (await dbAll("athletes")).sort((a, b) => a.name.localeCompare(b.name, "zh"));
    const last = localStorage.getItem("cm_lastAthlete");
    const a = athletes.find(x => x.id === last) || athletes[0];
    if (!a) { toast("请先添加运动员"); return; }
    const date = payload.date && /^\d{4}-\d{2}-\d{2}$/.test(payload.date) ? payload.date : todayStr();
    const prev = (a.wellness || []).find(x => x.date === date) || { date };
    const L = HRLOAD.sessionLoad({ samples: payload.samples, hrAvg: payload.hrAvg, minutes: payload.minutes, rpe: payload.rpe, type: payload.type }, a);
    const e = Object.assign({}, prev, { date });
    if (payload.minutes > 0) e.minutes = payload.minutes;
    if (payload.rpe != null) e.rpe = payload.rpe;
    e.hr = { trimp: L.trimp, hrAvg: L.hrAvg || payload.hrAvg, hrPeak: L.hrPeak || payload.hrPeak, zoneMin: L.zoneMin, notes: L.notes, source: payload.source || "shortcut", type: payload.type || "", zoneSource: L.zoneSource };
    a.wellness = (a.wellness || []).filter(x => x.date !== date).concat([e]).sort((x, y) => x.date < y.date ? -1 : 1);
    await dbPut("athletes", a);
    pendingHrImport = null; $("hrImportBox").hidden = true;
    toast("已写入当天训练心率");
    await openAthlete(a.id, "profile");
  }
  async function bootHrImport() {
    if (!window.HRLOAD) return;
    const flagged = /(?:\?|&|#)import_hr(?:=|&|$|\?)/.test(location.search + location.hash);
    const payload = HRLOAD.parseImportPayload(location.href);
    if (flagged) { try { history.replaceState(null, "", location.pathname); } catch (e) { /* 忽略 */ } }
    if (!payload || (!(payload.minutes > 0) && !(payload.hrAvg > 0) && !payload.samples)) {
      if (flagged) toast("导入参数不完整或无效，没有写入");
      return;
    }
    const athletes = await dbAll("athletes");
    const last = localStorage.getItem("cm_lastAthlete");
    const a = athletes.find(x => x.id === last) || athletes[0] || null;
    pendingHrImport = payload;
    const L = a ? HRLOAD.sessionLoad({ samples: payload.samples, hrAvg: payload.hrAvg, minutes: payload.minutes, rpe: payload.rpe, type: payload.type }, a) : null;
    showHrImport(payload, a, L);
  }

  // ----- 档案 -----
  function renderInfoPane() {
    const a = A.cur, tg = COACH.profile(a, null).targets;
    const tests = (a.tests || []).slice().sort((x, y) => x.date < y.date ? 1 : -1);
    $("p-info").innerHTML = `
      <h3 class="sec">基本信息</h3>
      <div class="group form">
        <div class="row"><label>姓名</label><input data-f="name" value="${esc(a.name)}"></div>
        <div class="row"><label>项目</label><select data-f="sport">${(window.SPORTLIB ? SPORTLIB.SPORTS : []).map(s => `<option value="${s.id}" ${(a.sport || "sprint") === s.id ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></div>
        <div class="row"><label>性别</label><select data-f="sex"><option ${a.sex !== "女" ? "selected" : ""}>男</option><option ${a.sex === "女" ? "selected" : ""}>女</option></select></div>
        <div class="row"><label>身高</label><input class="n" type="number" inputmode="decimal" data-f="height_cm" value="${a.height_cm ?? ""}"><span class="unit">cm</span></div>
        <div class="row"><label>体重</label><input class="n" type="number" inputmode="decimal" data-f="weight_kg" value="${a.weight_kg ?? ""}"><span class="unit">kg</span></div>
        <div class="row"><label>出生年份</label><input class="n" type="number" inputmode="numeric" data-f="birthYear" placeholder="如 2008" value="${a.birthYear ?? ""}"></div>
        <div class="row"><label>系统训练年限</label><input class="n" type="number" inputmode="decimal" step="0.5" data-f="trainingYears" value="${a.trainingYears ?? ""}"><span class="unit">年</span></div>
        <div class="row"><label>实测最大心率</label><input class="n" type="number" inputmode="numeric" data-f="hrMax" placeholder="不填按年龄估算" value="${a.hrMax ?? ""}"><span class="unit">次/分</span></div>
        <div class="row"><label>静息心率</label><input class="n" type="number" inputmode="numeric" data-f="hrRest" placeholder="起床后静卧" value="${a.hrRest ?? ""}"><span class="unit">次/分</span></div>
        <div class="row"><label>乳酸阈心率</label><input class="n" type="number" inputmode="numeric" data-f="lthr" placeholder="可选，实测或 30 分钟测试" value="${a.lthr ?? ""}"><span class="unit">次/分</span></div>
      </div>
      ${hrPanelHtml(a)}
      <h3 class="sec">伤病</h3>
      <div class="group">
        <div class="addtest"><select id="injPart">${Object.entries(window.BRAIN ? BRAIN.INJURY_PARTS : {}).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>
          <select id="injStatus"><option value="current">当前</option><option value="history">既往（已恢复）</option></select><input id="injNote" placeholder="说明（可选）"><button class="btn go sm" id="injAdd">添加</button></div>
        <ul class="tests">${(a.injuries || []).length ? a.injuries.map((x, i) => `<li><span class="tn">${esc((window.BRAIN ? BRAIN.INJURY_PARTS[x.part] : x.part) || x.part)}</span><span class="tv" style="font-size:14px">${x.status === "current" ? "当前" : "既往"}</span><span class="td">${esc(x.note || "")}</span><button class="x" data-inj="${i}" aria-label="删除">×</button></li>`).join("")
          : `<li style="color:var(--muted);font-size:14px">没有伤病记录。有伤病时请填写，计划会按部位调整（调整内容需队医确认）。</li>`}</ul>
      </div>
      <h3 class="sec">成绩与目标</h3>
      <div class="group form">
        ${(a.sport || "sprint") !== "sprint" ? `<div class="row"><label>目标</label><input data-f="goalText" placeholder="如：省运会进前三" value="${esc(a.goalText || "")}"></div>` : ""}
        <div class="row" ${(a.sport || "sprint") !== "sprint" ? "hidden" : ""}><label>100 米最好成绩</label><input class="n" type="number" inputmode="decimal" step="0.01" data-f="pb" value="${a.pb ?? ""}"><span class="unit">s</span></div>
        <div class="row" ${(a.sport || "sprint") !== "sprint" ? "hidden" : ""}><label>目标成绩</label><input class="n" type="number" inputmode="decimal" step="0.01" data-f="goalTime" value="${a.goalTime ?? ""}"><span class="unit">s</span></div>
        <div class="row"><label>目标日期</label><input type="date" data-f="goalDate" value="${a.goalDate || ""}"></div>
        <div class="row"><label>每周训练次数</label><select data-f="sessionsPerWeek">${[3, 4, 5, 6].map(n => `<option ${Number(a.sessionsPerWeek || 4) === n ? "selected" : ""}>${n}</option>`).join("")}</select></div>
      </div>
      <h3 class="sec">测试成绩</h3>
      <div class="group">
        <div class="addtest"><select id="tType">${Object.entries(COACH.TESTS).map(([k, t]) => `<option value="${k}">${t.name}</option>`).join("")}</select>
          <input type="number" inputmode="decimal" step="0.01" id="tVal" placeholder="成绩"><input type="date" id="tDate" value="${todayStr()}"><button class="btn go sm" id="tAdd">添加</button></div>
        <ul class="tests">${tests.length ? tests.map(t => `<li><span class="tn">${COACH.TESTS[t.type] ? COACH.TESTS[t.type].name : t.type}</span><span class="tv">${t.value}<small style="font-size:12px;color:var(--muted)"> ${COACH.TESTS[t.type] ? COACH.TESTS[t.type].unit : ""}</small></span><span class="td">${t.date.slice(2).replace(/-/g, "/")}</span><button class="x" data-del="${t.id}" aria-label="删除">×</button></li>`).join("")
          : `<li style="color:var(--muted);font-size:14px">还没有测试成绩。建议先测：30 米行进间跑、30 米起跑、立定跳远、深蹲 1RM。</li>`}</ul>
      </div>
      <h3 class="sec">参考目标（经验值，可按老师意见修改）</h3>
      <div class="group form">
        <div class="row"><label>深蹲 / 体重</label><input class="n" type="number" inputmode="decimal" step="0.1" data-t="squat_ratio" value="${tg.squat_ratio}"><span class="unit">倍</span></div>
        <div class="row"><label>立定跳远</label><input class="n" type="number" inputmode="decimal" step="0.05" data-t="slj" value="${tg.slj}"><span class="unit">m</span></div>
        <div class="row"><label>途中跑触地时间</label><input class="n" type="number" inputmode="decimal" step="0.005" data-t="ct" value="${tg.ct}"><span class="unit">s</span></div>
      </div>
      <button class="btn" id="openFitFromAth" style="width:100%;margin:8px 0">打开健身增肌闭环</button>
      <button class="danger" id="delAthlete">删除这名运动员</button>`;
    const P = $("p-info");
    P.querySelectorAll("[data-f]").forEach(el => el.onchange = async () => {
      const f = el.dataset.f, num = ["height_cm", "weight_kg", "pb", "goalTime", "sessionsPerWeek", "birthYear", "trainingYears", "hrMax", "hrRest", "lthr"].includes(f);
      a[f] = num ? (el.value === "" ? undefined : Number(el.value)) : el.value.trim();
      if (f === "lthr" && a.lthr) { a.lthrDate = todayStr(); a.lthrMethod = a.lthrMethod || "manual"; }
      if (f === "lthr" && !a.lthr) { delete a.lthrDate; delete a.lthrMethod; delete a.lthrPace; }
      if (f === "goalDate") a.planStart = todayStr();      // 换了目标：计划从本周重新开始
      if (f === "name" && !a.name) a.name = "未命名";
      await saveAthlete(); A.C = await computeAthlete(a); await renderBoardOnly(); if (f === "sport" || f === "hrMax" || f === "hrRest" || f === "lthr") { A.pane = "info"; renderPanes(); } toast("已保存");
    });
    P.querySelectorAll("[data-t]").forEach(el => el.onchange = async () => {
      a.targets = Object.assign({}, a.targets || {}, { [el.dataset.t]: Number(el.value) });
      await saveAthlete(); toast("已保存");
    });
    $("tAdd").onclick = async () => {
      const v = Number($("tVal").value);
      if (!(v > 0)) { toast("请输入成绩"); return; }
      a.tests = (a.tests || []).concat([{ id: "t" + Date.now(), type: $("tType").value, value: v, date: $("tDate").value || todayStr() }]);
      await saveAthlete(); toast("已添加，画像和计划已更新"); A.C = await computeAthlete(a); renderInfoPane(); renderBoardOnly();
    };
    $("injAdd").onclick = async () => {
      a.injuries = (a.injuries || []).concat([{ part: $("injPart").value, status: $("injStatus").value, note: $("injNote").value.trim(), date: todayStr() }]);
      await saveAthlete(); A.C = await computeAthlete(a); toast("已添加，计划已按伤病调整"); renderInfoPane();
    };
    P.querySelectorAll("[data-inj]").forEach(b => b.onclick = async () => {
      a.injuries = (a.injuries || []).filter((_, i) => i !== Number(b.dataset.inj)); await saveAthlete(); A.C = await computeAthlete(a); renderInfoPane();
    });
    bindHrPanel(a);
    P.querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
      a.tests = (a.tests || []).filter(t => t.id !== b.dataset.del); await saveAthlete(); renderInfoPane();
    });
    if ($("openFitFromAth")) $("openFitFromAth").onclick = () => openFit(a.id);
    $("delAthlete").onclick = async () => {
      if (!confirm(`删除 ${a.name} 的档案？训练记录会保留。`)) return;
      await dbDel("athletes", a.id); toast("已删除"); show("home");
    };
  }
  async function renderBoardOnly() { const keep = A.pane; await renderAthlete(); A.pane = keep; }

  // ================= 结果页：对比、手动标记、调试、加入计划 =================
  async function renderCompare() {
    const box = $("cmpBox");
    if (S.action !== "sprint") { box.innerHTML = ""; return; }
    const a = (await dbAll("athletes")).find(x => x.id === S.athleteId);
    const sm = S.result.summary, E = COACH.ELITE;
    const P = a ? COACH.profile(a, sm) : null;
    const items = [
      ["触地时间", sm.contact_time_s, P && P.targets.ct, E.ct, "s", 3, true],
      ["腾空时间", sm.flight_time_s, null, E.ft, "s", 3, false],
      ["步频", sm.step_frequency_hz, P && P.combos && P.combos.sfAtSameSL, E.sf, "步/秒", 2, false],
      ["步长", sm.step_length_m, P && P.combos && P.combos.slAtSameSF, E.sl, "m", 2, false],
      ["速度", sm.speed_mps, P && P.tgt.vmax, E.v, "m/s", 2, false],
    ].filter(x => Number.isFinite(x[1]));
    if (!items.length) { box.innerHTML = ""; return; }
    box.innerHTML = `<h3 class="sec" style="margin-top:4px">与目标、${E.name}对比</h3><div class="bars">${items.map(([n, v, t, e, u, d]) => {
      const max = Math.max(v, t || 0, e) * 1.12, pc = x => (x / max * 100).toFixed(1) + "%";
      return `<div class="br"><div class="bl"><span>${n}</span><b>${v.toFixed(d)} <small style="font-size:12px;color:var(--muted)">${u}</small></b></div>
        <div class="track"><div class="fill" style="width:${pc(v)}"></div>${Number.isFinite(t) ? `<div class="mk t" style="left:${pc(t)}"></div>` : ""}<div class="mk e" style="left:${pc(e)}"></div></div>
        <div class="keys">${Number.isFinite(t) ? `<span><i style="background:var(--green)"></i>目标 ${t.toFixed(d)}</span>` : ""}<span><i style="background:var(--red)"></i>${E.name} ${e.toFixed(d)}</span></div></div>`;
    }).join("")}</div>${!a || !Number.isFinite(a.goalTime) ? `<p class="lead" style="font-size:13px;margin-top:6px">在运动员档案里设定目标成绩后，这里会显示目标值。</p>` : ""}`;
  }

  function renderDebug() {
    const R = S.result, box = $("dbgBox");
    if (S.action !== "sprint" || !R.debug) { box.hidden = true; return; }
    box.hidden = false;
    const n = R.debug.left.ty.length, W = 600, H = 150, x = i => i / (n - 1) * W;
    const panel = (key, f, thr, label) => {
      const vals = ["left", "right"].map(s => R.debug[s][key].map(v => f(v, R.debug[s])));
      const all = vals.flat().filter(Number.isFinite), mx = Math.max(...all, thr * 1.2), mn = Math.min(0, ...all);
      const y = v => H - 16 - (v - mn) / (mx - mn || 1) * (H - 26);
      const line = (arr, c) => `<path d="${arr.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(Number.isFinite(v) ? v : mn).toFixed(1)}`).join("")}" fill="none" stroke="${c}" stroke-width="2"/>`;
      const spans = (R.steps || []).map(s => `<rect x="${x(s.touchdown_frame)}" y="0" width="${Math.max(2, x(s.toeoff_frame) - x(s.touchdown_frame))}" height="${H - 12}" fill="color-mix(in srgb, var(--${s.side === "left" ? "green" : "ink"}) 14%, transparent)"/>`).join("");
      return `<svg viewBox="0 0 ${W} ${H}">${spans}${line(vals[0], "var(--lane-l)")}${line(vals[1], "var(--lane-r)")}
        <line x1="0" x2="${W}" y1="${y(thr)}" y2="${y(thr)}" stroke="var(--red)" stroke-dasharray="5 4"/><text x="4" y="${H - 2}" font-size="13" fill="var(--muted)">${label}</text></svg>`;
    };
    const L = R.debug.left;
    $("debugPlot").innerHTML = panel("ty", (v, d) => d.groundY - v, L.groundY - L.nearY, "脚尖离地高度（像素），虚线以下才可能是触地") +
      panel("vx", (v, d) => v / (d.slowV / TH.sprint.stance_speed_ratio), TH.sprint.stance_speed_ratio, "脚尖水平速度 ÷ 跑速，虚线以下才可能是触地") +
      `<p>绿线左脚，深色线右脚；色块是识别到的触地。左右腿标签互换纠正 ${R.legSwaps || 0} 次。触地要求“足够低”和“几乎不动”同时满足。如果两条曲线从没同时落到虚线以下，常见原因：机位在动、人物太小或被遮挡、跑速太慢。截图这里发给开发者可以帮助排查。</p>`;
  }

  // 手动标记
  function setupMarking() {
    const box = $("markBox");
    // 像 My Jump、MySprint 那样，让教练逐帧核对关键帧：自动识别只是起点，人工确认后结果最可信
    box.hidden = !(S.action === "sprint" && !$("playerWrap").hidden);
    setupJumpCheck();
    if (box.hidden) return;
    S.manual = S.manual || [];
    S.markSide = S.markSide || "left";
    $("markSide").querySelectorAll("button").forEach(b => { b.setAttribute("aria-pressed", b.dataset.s === S.markSide); b.onclick = () => { S.markSide = b.dataset.s; setupMarking(); }; });
    const done = S.manual.filter(c => c.to != null).length, open = S.manual.find(c => c.to == null);
    $("markInfo").textContent = S.manual.length ? `已手动标记 ${done} 次完整触地${open ? `，${open.side === "left" ? "左" : "右"}脚等待标记离地` : ""}。` : `自动识别的触地已在下方色条标出。逐帧回看：脚刚接触地面的一帧点“着地”，刚离开地面的一帧点“离地”；和自动结果不一致时，以手动标记为准，结果会记为“已人工核对”。`;
  }
  // 纵跳：核对起跳帧（第一帧双脚离地）和落地帧（第一帧接触地面），腾空时间 = 帧差 ÷ 帧率
  function setupJumpCheck() {
    const box = $("jumpBox"), J = S.result && S.result.jumps && S.result.jumps[0];
    box.hidden = !(S.action === "general" && !$("playerWrap").hidden && J);
    if (box.hidden) return;
    S.jm = S.jm || {};
    const auto = `自动识别：第 ${J.takeoff + 1} 帧离地、第 ${J.landing + 1} 帧着地。`;
    $("jumpInfo").textContent = S.result.manualJump ? `已人工核对：第 ${S.jm.off + 1} 帧离地、第 ${S.jm.on + 1} 帧着地。${auto}` : `${auto}逐帧回看，找到第一帧双脚离地点“离地”，第一帧接触地面点“着地”；结果会记为“已人工核对”。`;
  }
  function applyJumpCheck() {
    const { off, on } = S.jm || {};
    if (!(on > off)) return;
    const t = (on - off) / S.fpsReal, sm = S.result.summary;
    sm.flight_time_s = Math.round(t * 1000) / 1000; sm.jump_height_cm = Math.round(9.81 * t * t / 8 * 1000) / 10; sm.jump_fitted = false;
    S.result.manualJump = true;
    S.result.notes = [`跳跃高度按教练核对的帧计算：第 ${off + 1} 帧离地、第 ${on + 1} 帧着地，腾空 ${sm.flight_time_s} s。`].concat((S.result.notes || []).filter(n => !/教练核对的帧/.test(n)));
    S.hits = CM.matchCards(S.result, TH, CARDS);
    renderResultPanels();
  }
  $("jumpOff").onclick = () => { S.jm = Object.assign(S.jm || {}, { off: frameOf(pv.currentTime) }); toast(`离地：第 ${S.jm.off + 1} 帧`); applyJumpCheck(); setupJumpCheck(); };
  $("jumpOn").onclick = () => { const i = frameOf(pv.currentTime); if (S.jm && S.jm.off != null && i <= S.jm.off) { toast("着地帧要在离地帧之后"); return; } S.jm = Object.assign(S.jm || {}, { on: i }); toast(`着地：第 ${i + 1} 帧`); applyJumpCheck(); setupJumpCheck(); };
  $("jumpClear").onclick = () => { S.jm = {}; toast("已清除，请重新分析以恢复自动结果"); setupJumpCheck(); };
  function recomputeFromManual() {
    const cts = S.manual.filter(c => c.to != null && c.to > c.td).map(c => ({ side: c.side, td: c.td, to: c.to }));
    if (!cts.length) return;
    const keep = { debug: S.result.debug, legSwaps: S.result.legSwaps, pose: S.result.pose };
    S.result = Object.assign(CM.sprintFromContacts(keep.pose || S.pose, S.fpsReal, TH, S.scale, cts), keep);
    S.result.notes.unshift(`以下结果使用教练手动标记的 ${cts.length} 次触地。`);
    S.result.manual = true;
    S.hits = CM.matchCards(S.result, TH, CARDS);
    renderResultPanels();
  }
  $("markTd").onclick = () => {
    const i = frameOf(pv.currentTime);
    S.manual = (S.manual || []).filter(c => !(c.side === S.markSide && c.to == null));
    S.manual.push({ side: S.markSide, td: i, to: null });
    toast(`${S.markSide === "left" ? "左" : "右"}脚着地：第 ${i + 1} 帧`); setupMarking();
  };
  $("markTo").onclick = () => {
    const i = frameOf(pv.currentTime);
    const c = (S.manual || []).find(x => x.side === S.markSide && x.to == null);
    if (!c) { toast("先标记这只脚的着地"); return; }
    if (i <= c.td) { toast("离地帧要在着地帧之后"); return; }
    c.to = i; toast(`触地 ${((i - c.td + 1) / S.fpsReal * 1000).toFixed(0)} ms`);
    S.markSide = S.markSide === "left" ? "right" : "left";
    setupMarking(); recomputeFromManual();
  };
  $("markClear").onclick = () => { S.manual = []; setupMarking(); toast("已清除手动标记，请重新分析以恢复自动结果"); };

  $("toPlanBtn").onclick = async () => {
    const a = (await dbAll("athletes")).find(x => x.id === S.athleteId);
    if (!a) return;
    const keep = S.hits.filter(h => S.verdicts[h.id] !== "disagree");
    const add = COACH.focusFromHits(keep.map(h => h.id));
    a.focus = [...new Set([...(a.focus || []), ...add])];
    a.drills = COACH.drillsFromHits(keep, CARDS);
    await dbPut("athletes", a);
    toast("已加入训练计划重点，纠正练习会排进下周课表");
  };


  // ================= 项目技术库 =================
  const GLYPH = {
    sprint: '<circle cx="31" cy="8" r="4"/><path d="M28 14l-7 10 8 5-3 12M21 24l-9 2M28 14l6 8 8-1M26 34l-11 6"/>',
    run: '<circle cx="26" cy="8" r="4"/><path d="M25 14l-3 13 6 6-2 11M22 27l-7 4M25 15l5 8 6 1M24 18l-7 5"/>',
    jump: '<circle cx="34" cy="10" r="4"/><path d="M31 16l-9 8 10 3M22 24l-10 4-4 8M31 16l7 6M26 20l-8-6M6 44h36"/>',
    lift: '<path d="M6 12h36"/><rect x="7" y="7" width="4" height="10" rx="1"/><rect x="37" y="7" width="4" height="10" rx="1"/><circle cx="24" cy="21" r="3.5"/><path d="M24 25v9M18 44l6-10 6 10M17 12l7 10 7-10"/>',
    flip: '<circle cx="20" cy="22" r="4"/><path d="M24 24c6 0 8 4 6 8s-8 4-10 0M20 26l-4 6"/><path d="M36 10a16 16 0 1 0 4 16" stroke-dasharray="3 4"/><path d="M40 20l0 6-6 0"/>',
    dive: '<circle cx="24" cy="30" r="4"/><path d="M24 26V10M20 8l4 2 4-2M24 34l-2 6M24 34l2 6M6 44c4-2 8-2 12 0s8 2 12 0 8-2 12 0"/>',
    spike: '<path d="M4 44V24h2v20"/><circle cx="36" cy="6" r="3.5"/><circle cx="24" cy="14" r="4"/><path d="M24 18l1 12-4 12M25 30l6 12M24 20l8-10M24 20l-8 2"/>',
    racket: '<circle cx="22" cy="14" r="4"/><path d="M22 18l1 12-5 12M23 30l6 12M22 20l9-8M22 21l-8 4"/><ellipse cx="35" cy="7" rx="4" ry="5"/><path d="M33 11l-2 3"/>',
    shoot: '<circle cx="24" cy="12" r="4"/><path d="M24 16v14l-5 12M24 30l5 12M24 18l3-9M24 18l-3-9"/><circle cx="25" cy="5" r="3"/><path d="M34 4h10M36 4l2 5h2l2-5"/>',
    kick: '<circle cx="20" cy="8" r="4"/><path d="M20 12l2 14-4 16M22 26l12-6M20 16l-8 6M20 16l8 3"/><circle cx="39" cy="22" r="4"/>',
  };
  const glyph = (k, size = 40) => `<svg viewBox="0 0 48 48" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GLYPH[k] || GLYPH.run}</svg>`;
  let sportGroup = "";
  function renderSports() {
    if (!window.SPORTLIB) return;
    const G = SPORTLIB.GROUPS;
    $("sportGroups").innerHTML = [`<button aria-pressed="${!sportGroup}" data-g="">全部</button>`].concat(G.map(g => `<button aria-pressed="${sportGroup === g.id}" data-g="${g.id}">${g.name}</button>`)).join("");
    $("sportGroups").querySelectorAll("button").forEach(b => b.onclick = () => { sportGroup = b.dataset.g; renderSports(); });
    const list = SPORTLIB.SPORTS.filter(s => !sportGroup || s.group === sportGroup);
    $("sportGrid").innerHTML = list.map(s => {
      const src = (window.MOVEPHOTOS && MOVEPHOTOS.sportPhoto(s.id)) || `img/sport-${s.id}.jpg`;
      return `<button class="sport photo" data-s="${s.id}"><img class="sport-ph" src="${src}" alt="" loading="lazy" decoding="async" data-fb="img/sport-hypertrophy.jpg" onerror="this.onerror=null;this.src=this.dataset.fb"><b>${esc(s.name)}</b><span>${esc(G.find(g => g.id === s.group).name)}　${s.techniques.length} 项技术</span></button>`;
    }).join("");
    $("sportGrid").querySelectorAll(".sport").forEach(b => { b.onclick = () => openSport(b.dataset.s); });
  }
  function sportPhotoUrl(id) {
    return (window.MOVEPHOTOS && MOVEPHOTOS.sportPhoto(id)) || `img/sport-${id}.jpg`;
  }
  function demoBind(root) { if (window.MOVEPHOTOS) MOVEPHOTOS.bind(root || document); }
  function errorRows(er) {
    const row = (k, v) => v && v !== "—" ? `<div class="er"><span>${k}</span><div>${Array.isArray(v) ? v.map(esc).join("<br>") : esc(v)}</div></div>` : "";
    return row("视频里怎么看", er.look) + row("技术原因", er.tech) + row("身体原因", er.body) + row("纠正练习", er.drills) + row("伤病风险", er.risk);
  }
  function openSport(id) {
    const s = SPORTLIB.byId(id), g = SPORTLIB.GROUPS.find(x => x.id === s.group);
    $("sportHead").classList.add("photo"); $("sportHead").style.backgroundImage = "";
    const sportSrc = sportPhotoUrl(id);
    $("sportHead").innerHTML = `<img class="sport-ph" src="${sportSrc}" alt="" loading="lazy" decoding="async" data-fb="img/sport-hypertrophy.jpg" onerror="this.onerror=null;this.src=this.dataset.fb"><div><div class="sh-path">${esc(g.parent)}　${esc(g.name)}</div><h2 class="big" style="margin:4px 0">${esc(s.name)}</h2><p class="lead" style="margin:0">${esc(g.desc)}</p></div>`;
    $("sportBody").innerHTML = s.techniques.map(t => `<article class="tech">
      <h3>${esc(t.name)}</h3>
      ${window.MOVEPHOTOS ? MOVEPHOTOS.sportHtml(id, t.name) : `<img class="demo-img" src="${sportSrc}" alt="${esc(t.name)}" loading="lazy" data-fb="img/sport-hypertrophy.jpg" onerror="this.onerror=null;this.src=this.dataset.fb">`}
      <div class="phases-seq">${t.phases.map((p, i) => `<span><i>${i + 1}</i>${esc(p)}</span>`).join("")}</div>
      <h4>关键技术点</h4><ul class="kp">${t.keyPoints.map(k => `<li>${esc(k)}</li>`).join("")}</ul>
      <h4>常见错误</h4>${t.errors.map(er => `<details class="errd"><summary>${esc(er.error)}</summary>${errorRows(er)}</details>`).join("")}
      ${principleChips(t.principles)}
      <button class="btn go" data-t="${t.id}" style="width:100%;margin-top:14px">分析这个技术的视频</button></article>`).join("") +
      `<p class="lead" style="font-size:13px;margin-top:14px">技术库按项群训练理论组织，内容为教练经验与教材共识，个别数值为经验参考，请结合老师意见使用。</p>`;
    bindPrinciples($("sportBody"));
    demoBind($("sportBody"));
    $("sportBody").querySelectorAll("button[data-t]").forEach(b => b.onclick = () => {
      const t = SPORTLIB.tech(id, b.dataset.t);
      startNew(t.mode === "general" ? "general" : t.mode, { sportId: id, techId: t.id });
    });
    show("sport");
  }
  // ---------------- 实时动作捕捉 ----------------
  // 摄像头逐帧识别 → live.js 计算角度、计数、判断错误 → 画骨架、显示提示、可选语音。离开页面自动关摄像头。
  const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 29], [29, 31], [27, 31], [28, 30], [30, 32], [28, 32]];
  const fmt = (v, d = 0) => Number.isFinite(v) ? v.toFixed(d) : "–";
  const principleChips = ids => window.KB && ids && ids.length ? `<div class="pchips">背后的原理：${ids.map(id => KB.byId(id)).filter(Boolean).map(p => `<button data-p="${p.id}">${esc(p.name)}</button>`).join("")}</div>` : "";
  const bindPrinciples = box => box.querySelectorAll(".pchips button[data-p]").forEach(b => b.onclick = () => openKb("principles", b.dataset.p));

  async function openLive(drill) {
    if (!window.LIVE) return;
    if (drill) { LV.drill = drill; LV.kind = LIVE.DRILLS.some(d => d.id === drill) ? "test" : "lift"; }
    LV.viewing = null;
    renderLiveDrills();
    $("liveSummary").innerHTML = "";
    $("liveLimits").innerHTML = LIVE.LIMITS.map(t => `<li>${esc(t)}</li>`).join("");
    const athletes = (await dbAll("athletes")).sort((a, b) => a.name.localeCompare(b.name, "zh"));
    $("liveAthlete").innerHTML = `<option value="">不指定</option>` + athletes.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join("");
    const last = localStorage.getItem("cm_lastAthlete"); if (last && athletes.some(a => a.id === last)) $("liveAthlete").value = last;
    show("live");
  }
  const LIVE_QUICK = [
    ["inclineDbBench", "上斜哑铃卧推"], ["dbBench", "哑铃卧推"], ["bench", "平板卧推"],
    ["pulldown", "高位下拉"], ["row", "杠铃划船"], ["seatRow", "坐姿划船"],
    ["squat", "杠铃深蹲"], ["deadlift", "传统硬拉"], ["lateral", "侧平举"], ["curl", "二头弯举"],
  ];
  function liveMoveName(id) {
    const D = window.LIVE && LIVE.DRILLS.find(d => d.id === id);
    if (D) return D.name;
    const M = window.MOVES && MOVES.byId(id);
    return (M && M.name) || id;
  }
  function pickLiveDrill(id) {
    if (LV.running) return toast("先点“结束”再换动作");
    LV.drill = id;
    LV.kind = LIVE.DRILLS.some(d => d.id === id) ? "test" : "lift";
    renderLiveDrills();
    $("liveSummary").innerHTML = "";
  }
  function renderLiveDrills() {
    const D = LIVE.DRILLS.find(d => d.id === LV.drill);
    const M = window.MOVES && MOVES.byId(LV.drill);
    if ($("liveKind")) $("liveKind").querySelectorAll("button").forEach(b => {
      b.setAttribute("aria-pressed", b.dataset.k === (LV.kind || "test"));
      b.onclick = () => { if (LV.running) return toast("先点“结束”再换动作"); LV.kind = b.dataset.k; renderLiveDrills(); };
    });
    if ($("liveNow")) $("liveNow").textContent = "当前：" + liveMoveName(LV.drill);
    $("liveDrills").hidden = (LV.kind || "test") !== "test";
    $("liveDrills").innerHTML = LIVE.DRILLS.map(d => `<button aria-pressed="${d.id === LV.drill}" data-d="${d.id}">${esc(d.name)}</button>`).join("");
    $("liveDrills").querySelectorAll("button").forEach(b => b.onclick = () => pickLiveDrill(b.dataset.d));
    if ($("liveQuick")) {
      $("liveQuick").hidden = (LV.kind || "test") !== "lift";
      $("liveQuick").innerHTML = LIVE_QUICK.map(([id, name]) => `<button type="button" aria-pressed="${id === LV.drill}" data-id="${id}">${esc(name)}</button>`).join("");
      $("liveQuick").querySelectorAll("button").forEach(b => b.onclick = () => pickLiveDrill(b.dataset.id));
    }
    if (window.MOVES) renderLiveMoveList();
    if (D) {
      $("liveSetup").innerHTML = `<b>${D.view === "side" ? "侧面拍摄" : D.view === "front" ? "正面拍摄" : "侧面或正面"}</b>　${esc(D.setup)}`;
      $("liveUnit").textContent = D.unit;
    } else if (M) {
      $("liveSetup").innerHTML = `<b>${esc(M.viewName)}</b>　${esc(M.guide || M.cue || "")}`;
      if ($("liveGuide")) $("liveGuide").hidden = true;
      $("liveUnit").textContent = "次";
    }
    if ($("liveGuide")) {
      const guide = M ? `${M.viewName || ""}　${M.guide || ""}`.trim() : "";
      $("liveGuide").hidden = !guide;
      $("liveGuide").textContent = guide;
    }
    if ($("liveDemo")) {
      $("liveDemo").innerHTML = window.MOVEPHOTOS ? MOVEPHOTOS.html(LV.drill, liveMoveName(LV.drill)) : "";
      demoBind($("liveDemo"));
    }
    if (M) {
      const cfg = window.LIFT ? LIFT.configOf(LV.drill) : null;
      const view = (cfg && cfg.primaryView) || M.view;
      const label = view === "front" ? "正面" : view === "back" ? "背面" : (M.viewName || "正侧面");
      setCamFrame($("liveFrame"), view === "side45" ? "side45" : view, label);
    }
    else if (D) setCamFrame($("liveFrame"), D.view === "front" ? "front" : "side", D.view === "front" ? "正面" : "正侧面");
  }
  function speak(text) {
    if (!LV.voice || !text || !("speechSynthesis" in window)) return;
    try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = "zh-CN"; u.rate = 1.05; speechSynthesis.speak(u); } catch (e) { /* 忽略 */ }
  }
  async function startLive() {
    if (LV.running) return stopLive(true);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast("这个浏览器不能使用摄像头，请用 Safari 打开"); return; }
    // iOS 只允许在点击时第一次发声：先说一个空句子“解锁”语音
    if (LV.voice && "speechSynthesis" in window) { try { speechSynthesis.speak(new SpeechSynthesisUtterance("")); } catch (e) { /* 忽略 */ } }
    const idle = $("liveIdle"); idle.hidden = false;
    $("liveStart").disabled = true;
    let lm;
    try { lm = await getLandmarker(t => { idle.textContent = t + "…"; }); }
    catch (e) { idle.textContent = "识别程序没有准备好：" + errText(e); $("liveStart").disabled = false; return; }
    idle.textContent = "正在打开摄像头…";
    try {
      LV.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: LV.facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
    } catch (e) {
      idle.textContent = e && e.name === "NotAllowedError" ? "没有摄像头权限：请在 设置 → Safari → 相机 里允许，再点“开始”。" : "打不开摄像头：" + errText(e);
      $("liveStart").disabled = false; return;
    }
    const cam = $("liveCam");
    cam.srcObject = LV.stream; cam.muted = true; cam.playsInline = true;
    try { await cam.play(); } catch (e) { /* 部分浏览器 play 会被拒绝，但画面仍会出来 */ }
    $("liveStage").classList.toggle("mirror", LV.facing === "user");
    idle.hidden = true; $("liveHud").hidden = false;
    $("liveStart").disabled = false; $("liveStart").textContent = "结束"; $("liveSummary").innerHTML = "";
    LV.liftMode = !(LIVE.DRILLS.find(d => d.id === LV.drill));
    const liftCfg = LV.liftMode && window.LIFT ? LIFT.configOf(LV.drill) : null;
    LV.session = LV.liftMode && window.LIFT ? LIFT.Session(LV.drill, { view: (liftCfg && liftCfg.primaryView) || "side" }) : LIVE.Session(LV.drill);
    LV.smoother = window.MOVES ? MOVES.Smoother({ explosive: LV.drill === "cmj" || (MOVES.byId(LV.drill) && MOVES.byId(LV.drill).pattern === "olympic") }) : LIVE.Smoother();
    LV.running = true; LV.t0 = performance.now(); LV.n = 0; LV.fpsT = LV.t0; LV.fpsN = 0; LV.lastReps = 0; LV.lastSpoken = "";
    LV.clip = []; LV.lastClipT = -1; LV.replay = null; LV.lastResult = null;
    LV.clipBuf = window.LIFT && LIFT.makeClipBuf ? LIFT.makeClipBuf(360) : { frames: [], stride: 1, tick: 0, cap: 360, lastT: -1 };
    LV.snaps = []; startLiveRecord();
    const step = () => {
      if (!LV.running) return;
      liveFrame(lm, cam);
      if (cam.requestVideoFrameCallback) LV.vfc = cam.requestVideoFrameCallback(step); else LV.raf = requestAnimationFrame(step);
    };
    step();
  }
  function liveFrame(lm, cam) {
    const W = cam.videoWidth, H = cam.videoHeight;
    if (!W || !H || cam.readyState < 2) return;
    const cv = $("liveCanvas"); if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const now = performance.now(), t = (now - LV.t0) / 1000;
    const ts = Math.max(lmClock + 1, Math.round(now)); lmClock = ts;   // 时间戳必须单调递增（和视频分析共用 lmClock）
    let frame = null;
    try {
      const r = lm.detectForVideo(cam, ts);
      // 画面外的点是识别程序“猜”的：一律当作看不到，免得算出不存在的膝角
      const inView = p => p.x > -0.02 && p.x < 1.02 && p.y > -0.02 && p.y < 1.02;
      const cands = (r.landmarks || []).map(l => l.map(p => [p.x * W, p.y * H, inView(p) ? (p.visibility == null ? 1 : p.visibility) : 0]));
      const hgt = f => { const ys = f.map(p => p[1]); return Math.max(...ys) - Math.min(...ys); };
      let bestI = -1;
      if (cands.length) { bestI = 0; cands.forEach((f, i) => { if (hgt(f) > hgt(cands[bestI])) bestI = i; }); frame = cands[bestI]; }   // 画面里最大的人
      if (frame && window.MOVES) frame = MOVES.filterVisibility(frame).frame;
      const packW = w => w ? w.map(p => [p.x, p.y, p.visibility == null ? 1 : p.visibility, p.z]) : null;
      LV.world = bestI >= 0 && r.worldLandmarks && r.worldLandmarks[bestI] ? packW(r.worldLandmarks[bestI]) : null;
      if (LV.world && window.MOVES) LV.world = MOVES.filterVisibility(LV.world).frame;
    } catch (e) { $("liveWarn").textContent = "识别出错：" + errText(e); return; }
    const sm = frame ? LV.smoother.push(frame, t) : null;
    LV.lastLm = sm;
    const st = LV.session.push(sm, t);
    LV.fpsN++; if (now - LV.fpsT > 1000) { LV.fps = LV.fpsN * 1000 / (now - LV.fpsT); LV.fpsN = 0; LV.fpsT = now; $("liveFps").textContent = `识别 ${LV.fps.toFixed(0)} 帧/秒${LV.fps < 15 ? "（偏低：跳高、步频误差会变大）" : ""}`; }
    if (LV.liftMode) { LV.clipW = W; LV.clipH = H; pushLiveClip(sm, LV.world, t, st); }
    if (LV.liftMode) {
      const lines = (st.hud && st.hud.length) ? st.hud : (window.LIFT && LIFT.hudLines ? LIFT.hudLines(st.cfg, st.feat) : []);
      $("liveReps").textContent = String(st.reps || 0);
      $("liveMetric").innerHTML = lines.map((row, i) => i === 0 ? `${esc(row[0])} <b>${esc(row[1])}</b>` : `${esc(row[0])} ${esc(row[1])}`).join("<br>");
      const cue = (st.faults && st.faults.length ? st.faults[st.faults.length - 1].cue : "") || (st.phase === "hold" ? "保持准备姿势" : "");
      const cueEl = $("liveCue"); cueEl.textContent = cue; cueEl.classList.toggle("on", !!cue);
      $("liveWarn").textContent = !sm ? "没看到人\n请让动作相关部位进入画面" : (st.gate || "");
      (st.speak || []).forEach(txt => speak(txt));
      drawLive(cv, sm, { cue: "", features: {} });
      return;
    }
    drawLive(cv, sm, st);
    // 界面
    $("liveReps").textContent = LV.drill === "balance" ? (st.holding ? st.holdS.toFixed(1) : (st.last ? st.last.hold.toFixed(1) : "0")) : st.reps;
    $("liveMetric").innerHTML = liveMetricHtml(st);
    $("liveWarn").textContent = !sm ? "没看到人\n请让全身进入画面" : st.viewMsg || (st.features && !Number.isFinite(st.features.knee) ? "看不清膝和脚踝\n请退后一点，让全身入镜" : "");
    const cueEl = $("liveCue"); cueEl.textContent = st.cue; cueEl.classList.toggle("on", !!st.cue);
    // 语音：新提示才说；每完成一次（没有提示时）报数
    if (st.cue && (st.cue !== LV.lastSpoken || now - LV.lastSpokenT > 4000)) { speak(st.cue); LV.lastSpoken = st.cue; LV.lastSpokenT = now; }
    else if (st.reps > LV.lastReps && !st.cue && LV.drill !== "balance") speak(String(st.reps));
    LV.lastReps = st.reps;
  }
  function liveMetricHtml(st) {
    const F = st.features || {}, L = st.last;
    switch (LV.drill) {
      case "squat": {
        const k3 = window.MOVES && LV.world && LV.lastLm ? MOVES.jointAngle(LV.lastLm, LV.world, 23, 25, 27) : null;
        const kneeTxt = k3 && Number.isFinite(k3.deg) ? `${fmt(k3.deg)}°（3D）` : `${fmt(F.knee)}°`;
        return `膝角 <b>${kneeTxt}</b><br>躯干 ${fmt(F.trunk)}°　小腿 ${fmt(F.shin)}°${L ? `<br>上一次最低 ${fmt(L.knee)}°` : ""}`;
      }
      case "squatFront": return `膝内扣 左 ${fmt(F.valgusL, 2)}　右 ${fmt(F.valgusR, 2)}${L ? `<br>上一次最大 ${fmt(Math.max(L.valgusL, L.valgusR), 2)}` : ""}`;
      case "cmj": return st.airborne ? `<b>腾空</b>` : L ? `上一跳 <b>${fmt(L.height * 100)}</b> 厘米<br>腾空 ${fmt(L.flight, 3)} s　落地膝角 ${fmt(L.landKnee)}°` : "准备好就跳";
      case "highknee": return `左腿 ${fmt(F.thighL)}°　右腿 ${fmt(F.thighR)}°${L ? `<br>上一步 ${fmt(L.thigh)}°` : ""}`;
      case "balance": return st.holding ? `骨盆倾斜 <b>${fmt(Math.abs(F.pelvis), 1)}°</b>` : "抬起一只脚开始计时";
    }
    return "";
  }
  function drawLive(cv, f, st) {
    const g = cv.getContext("2d");
    g.clearRect(0, 0, cv.width, cv.height);
    if (!f) return;
    const bad = st.cue && st.last && st.last.faults && st.last.faults.length;
    const lw = Math.max(3, cv.width / 240);
    g.lineCap = "round"; g.lineWidth = lw;
    for (const [a, b] of BONES) {
      const p = f[a], q = f[b];
      if (!p || !q || p[2] < 0.5 || q[2] < 0.5) continue;
      g.strokeStyle = bad ? "rgba(231,185,106,0.95)" : "rgba(242,237,228,0.9)";
      g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke();
    }
    g.fillStyle = "#E7A183";
    for (const i of [11, 12, 23, 24, 25, 26, 27, 28]) { const p = f[i]; if (p && p[2] >= 0.5) { g.beginPath(); g.arc(p[0], p[1], lw * 1.4, 0, Math.PI * 2); g.fill(); } }
  }
  function pickLiveMime() {
    if (!window.MediaRecorder) return "";
    const cands = ["video/mp4", "video/webm;codecs=vp8", "video/webm"];
    return cands.find(t => { try { return MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t); } catch (e) { return false; } }) || "";
  }
  function startLiveRecord() {
    LV.recChunks = []; LV.recorder = null;
    if (LV.recBlobUrl) { try { URL.revokeObjectURL(LV.recBlobUrl); } catch (e) { /* 忽略 */ } LV.recBlobUrl = null; }
    if (!LV.stream || !window.MediaRecorder) return;
    try {
      const mime = pickLiveMime();
      LV.recorder = mime ? new MediaRecorder(LV.stream, { mimeType: mime }) : new MediaRecorder(LV.stream);
      LV.recorder.ondataavailable = e => { if (e.data && e.data.size) LV.recChunks.push(e.data); };
      LV.recorder.start(250);
    } catch (e) { LV.recorder = null; }
  }
  function finishLiveRecord() {
    return new Promise(resolve => {
      const rec = LV.recorder;
      if (!rec || rec.state === "inactive") { resolve(LV.recBlobUrl || null); return; }
      rec.onstop = () => {
        try {
          const blob = new Blob(LV.recChunks || [], { type: rec.mimeType || "video/webm" });
          if (blob.size) LV.recBlobUrl = URL.createObjectURL(blob);
        } catch (e) { /* 忽略 */ }
        resolve(LV.recBlobUrl || null);
      };
      try { rec.stop(); } catch (e) { resolve(LV.recBlobUrl || null); }
    });
  }
  async function stopLive(showSum) {
    const wasRunning = LV.running;
    LV.running = false;
    const cam = $("liveCam");
    if (LV.vfc && cam.cancelVideoFrameCallback) cam.cancelVideoFrameCallback(LV.vfc);
    cancelAnimationFrame(LV.raf);
    const recUrl = wasRunning ? await finishLiveRecord() : LV.recBlobUrl;
    if (LV.stream) { LV.stream.getTracks().forEach(tr => tr.stop()); LV.stream = null; }
    cam.srcObject = null;
    $("liveStart").textContent = "开始"; $("liveHud").hidden = true; $("liveIdle").hidden = false; $("liveIdle").textContent = "点“开始”打开摄像头";
    $("liveCue").classList.remove("on"); $("liveWarn").textContent = "";
    const cv = $("liveCanvas"); cv.getContext("2d").clearRect(0, 0, cv.width, cv.height);
    if ("speechSynthesis" in window) { try { speechSynthesis.cancel(); } catch (e) { /* 忽略 */ } }
    if (showSum && wasRunning && LV.session) {
      if (LV.liftMode) {
        const r = LV.session.result ? LV.session.result() : LV.session.forceSettle();
        renderLiveLiftSummary(r, true, recUrl);
      } else renderLiveSummary(LV.session.summary(), true);
    }
  }
  function copyLm(lm) { return lm ? lm.map(p => (p ? p.slice() : p)) : null; }
  function pushLiveClip(lm, world, t, st) {
    if (!lm) return;
    const tags = [];
    if (st && st.faults && st.faults.length) tags.push(st.faults[st.faults.length - 1].key);
    const frame = { t, lm: copyLm(lm), world: copyLm(world), tags, reps: st && st.reps || 0 };
    if (window.LIFT && LIFT.pushAdaptiveClip) {
      if (!LV.clipBuf) LV.clipBuf = LIFT.makeClipBuf(360);
      LIFT.pushAdaptiveClip(LV.clipBuf, frame, 1 / 12);
      LV.clip = LV.clipBuf.frames;
    } else {
      if (LV.lastClipT >= 0 && t - LV.lastClipT < 1 / 12) return;
      LV.lastClipT = t;
      LV.clip.push(frame);
      while (LV.clip.length > 360) {
        const last = LV.clip[LV.clip.length - 1];
        LV.clip = LV.clip.filter((_, i) => i % 2 === 0);
        if (LV.clip[LV.clip.length - 1] !== last) LV.clip.push(last);
      }
    }
    if (!LV.recorder && LV.snaps && LV.snaps.length < 80 && (!LV.snaps.length || t - LV.snaps[LV.snaps.length - 1].t >= 0.45)) {
      try {
        const cam = $("liveCam");
        if (cam && cam.videoWidth) {
          const c = document.createElement("canvas"); c.width = 180; c.height = 320;
          c.getContext("2d").drawImage(cam, 0, 0, 180, 320);
          LV.snaps.push({ t, url: c.toDataURL("image/jpeg", 0.5) });
        }
      } catch (e) { /* 忽略 */ }
    }
  }
  function liveClipPack(result) {
    const pose = (LV.clip || []).map(f => f.lm);
    const world = (LV.clip || []).map(f => f.world);
    const times = (LV.clip || []).map(f => f.t);
    if (window.LIFT && LIFT.liveReplayPack) return LIFT.liveReplayPack(pose, world, result, { times, srcFps: 12, fps: 12, cap: 360, W: 360, H: 640 });
    return { pose, world, timeline: { events: [], redCount: 0, phases: [] }, n: pose.length, fps: 12, times };
  }
  function renderLiveLiftSummary(r, canSave, recUrl) {
    const name = (window.MOVES && MOVES.byId(LV.drill) && MOVES.byId(LV.drill).name) || (r && r.name) || LV.drill;
    const pack = liveClipPack(r);
    const liveMode = window.innerWidth < 900 ? "video" : "split";
    LV.lastResult = r; LV.replay = { pack, i: 0, cam: window.REPLAY3D ? REPLAY3D.camFromPreset("front") : null, playing: 0, recUrl: recUrl || LV.recBlobUrl || null, mode: liveMode };
    const hint = r.complementary && r.complementary.text ? r.complementary.text : "";
    const badge = r.viewBadge || (r.detectedView === "front" ? "已按正面视角分析" : r.detectedView === "side" ? "已按侧面视角分析" : "");
    $("liveSummary").innerHTML = `<div class="live-sum live-lift" id="liveLiftSum">
      <h3>${esc(name)}</h3>
      ${badge ? `<div class="view-badge">${esc(badge)}</div>` : ""}
      <div class="kv">
        <div><span>次数</span><b>${r.reps || 0}</b></div>
        <div><span>稳定度</span><b>${r.stability ?? "–"}</b></div>
        <div><span>对称性</span><b>${r.symmetry ?? "–"}</b></div>
        <div><span>有效框架</span><b>${r.effectiveReps ?? "–"}</b></div>
      </div>
      <h4>对称性扣分明细</h4><ul>${(r.symmetryNotes || ["本组对称数据不足"]).map(x => `<li>${esc(x)}</li>`).join("")}</ul>
      <h4>稳定度扣分明细</h4><ul>${(r.stabilityNotes || ["本组稳定数据不足"]).map(x => `<li>${esc(x)}</li>`).join("")}</ul>
      <div class="framework"><b>框架红线</b><p>${esc(r.frameworkText || "框架检查未完成")}</p></div>
      <h4>下一组直接改法</h4><ol class="cues">${(r.nextCues || []).map(x => `<li>${esc(x)}</li>`).join("")}</ol>
      ${hint ? `<p class="lead" style="font-size:13px;margin-top:10px">${esc(hint)}</p>` : ""}
      <div class="live-replay" id="liveReplay">
        <h4>原视频标错回放</h4>
        <div class="replay-modes" id="liveReplayModes" role="group" aria-label="回放布局">
          <button type="button" data-mode="video" aria-pressed="${LV.replay.mode === "video"}">原视频标错</button>
          <button type="button" data-mode="3d" aria-pressed="${LV.replay.mode === "3d"}">3D 多视角</button>
          <button type="button" data-mode="split" aria-pressed="${LV.replay.mode === "split"}">同屏对照</button>
        </div>
        <div class="live-replay-stage" id="liveReplayStage" data-mode="${LV.replay.mode}">
          <div class="live-video-wrap">
            <video id="liveReplayVideo" playsinline muted preload="auto"></video>
            <canvas id="liveReplaySnap" width="360" height="640"></canvas>
            <canvas id="liveFaultOv" width="360" height="640"></canvas>
          </div>
          <div class="replay-3d"><canvas id="liveSkel3d" width="640" height="360" aria-label="实时举铁 3D 骨架回放"></canvas></div>
        </div>
        <div class="cam-pills" id="liveCamPills" role="group" aria-label="3D 机位">
          <button type="button" data-cam="free">自由</button>
          <button type="button" data-cam="front" aria-pressed="true">正面</button>
          <button type="button" data-cam="side">侧面</button>
          <button type="button" data-cam="back">背面</button>
          <button type="button" data-cam="top">俯视</button>
        </div>
        <div class="phase-tl">
          <div class="trk" id="livePhaseTrk" role="slider" aria-label="代偿时间轴" tabindex="0"></div>
          <p class="phase-why" id="livePhaseWhy">红点是真正出现代偿的那一帧。点按会跳到原视频对应画面，并标出问题关节。</p>
        </div>
        <input type="range" id="livePlayScrub" min="0" max="${Math.max(0, (pack.n || 1) - 1)}" value="0" aria-label="回放帧" style="width:100%;margin-top:8px">
      </div>
      <p class="lead" style="font-size:12px;margin-top:10px">实时测量用于练习中的反馈。阈值为经验值，需教练审核，不作医疗诊断。</p>
      ${canSave && r.reps ? `<button class="btn go" id="liveLiftSave" style="width:100%;margin-top:8px">保存到本次训练记录</button>` : ""}
      <button class="btn" id="liveLiftAi" style="width:100%;margin-top:8px">AI 解剖深度点评</button>
      <div class="live-ai" id="liveAiOut"></div>
    </div>`;
    bindLiveReplay();
    const sv = $("liveLiftSave");
    if (sv) sv.onclick = () => saveLiveLift(r);
    if ($("liveLiftAi")) $("liveLiftAi").onclick = () => runLiveLiftAi(r);
  }
  function bindLiveReplay() {
    const cv = $("liveSkel3d"); if (!cv || !window.REPLAY3D || !LV.replay) return;
    const ctx = cv.getContext("2d");
    const vid = $("liveReplayVideo"), snap = $("liveReplaySnap"), fov = $("liveFaultOv");
    if (vid && LV.replay.recUrl) { vid.hidden = false; vid.src = LV.replay.recUrl; if (snap) snap.hidden = true; }
    else if (vid) vid.hidden = true;
    const drawVideo = i => {
      const R = LV.replay; if (!R || !R.pack) return;
      const pose = R.pack.pose[i];
      const evs = ((R.pack.timeline && R.pack.timeline.events) || []).filter(e => e.red && Math.abs((e.frame || 0) - i) <= 1);
      const faults = evs.map(e => ({ why: e.why || e.label }));
      const noVideo = !vid || vid.hidden || !LV.replay.recUrl;
      if (snap && noVideo && LV.snaps && LV.snaps.length) {
        const t = (R.pack.times && R.pack.times[i]) || (i / (R.pack.fps || 12));
        let best = LV.snaps[0];
        LV.snaps.forEach(s => { if (Math.abs(s.t - t) < Math.abs(best.t - t)) best = s; });
        const img = new Image();
        img.onload = () => {
          snap.hidden = false; snap.width = img.width; snap.height = img.height;
          snap.getContext("2d").drawImage(img, 0, 0);
        };
        img.src = best.url;
      } else if (snap && noVideo && pose) {
        snap.hidden = false;
        snap.width = LV.clipW || 400; snap.height = LV.clipH || 640;
        const g = snap.getContext("2d");
        g.fillStyle = "#111111"; g.fillRect(0, 0, snap.width, snap.height);
        g.lineCap = "round"; g.lineWidth = Math.max(4, snap.width / 90);
        g.strokeStyle = "rgba(242,237,228,0.92)";
        for (const [a, b] of BONES) {
          const p = pose[a], q = pose[b];
          if (!p || !q || (p[2] != null && p[2] < 0.5) || (q[2] != null && q[2] < 0.5)) continue;
          g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke();
        }
        g.fillStyle = "#E7A183";
        [11, 12, 23, 24, 25, 26, 27, 28].forEach(k => { const p = pose[k]; if (p) { g.beginPath(); g.arc(p[0], p[1], Math.max(5, snap.width / 70), 0, Math.PI * 2); g.fill(); } });
      }
      if (fov) {
        const host = (vid && !vid.hidden) ? vid : snap;
        const cssW = (host && host.clientWidth) || 320, cssH = (host && host.clientHeight) || 240;
        const dpr = window.devicePixelRatio || 1;
        fov.width = Math.round(cssW * dpr); fov.height = Math.round(cssH * dpr);
        const fctx = fov.getContext("2d");
        fctx.clearRect(0, 0, fov.width, fov.height);
        const srcW = (vid && !vid.hidden && vid.videoWidth) || LV.clipW || (snap && snap.width) || 360;
        const srcH = (vid && !vid.hidden && vid.videoHeight) || LV.clipH || (snap && snap.height) || 640;
        const sx = pose && pose[11] ? fov.width / srcW : 1;
        const sy = pose && pose[11] ? fov.height / srcH : 1;
        const scaled = pose && Math.abs(sx - sy) > 0.02 ? pose.map(p => p ? [p[0] * sx, p[1] * sy, p[2]] : p) : pose;
        REPLAY3D.drawVideoFaults(fctx, scaled, faults, { scale: Math.abs(sx - sy) > 0.02 ? 1 : sx });
      }
      if (vid && !vid.hidden && R.pack.n > 1 && isFinite(vid.duration) && vid.duration > 0) {
        const t = (i / (R.pack.n - 1)) * vid.duration;
        if (Math.abs((vid.currentTime || 0) - t) > 0.04) try { vid.currentTime = t; } catch (e) { /* 忽略 */ }
      }
    };
    const draw = () => {
      const R = LV.replay; if (!R || !R.pack) return;
      const i = Math.max(0, Math.min((R.pack.n || 1) - 1, R.i || 0));
      const cssW = cv.clientWidth || 320, cssH = cv.clientHeight || 260;
      const dpr = window.devicePixelRatio || 1;
      cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr);
      const world = (R.pack.world && R.pack.world[i]) || (R.pack.pose[i] && REPLAY3D.synthWorldFrom2d(R.pack.pose[i], { W: 360, H: 640 }));
      const pose = R.pack.pose[i];
      const sym = REPLAY3D.frameSymmetry(world, pose);
      REPLAY3D.renderFrame(ctx, world, R.cam, { symmetry: sym, callouts: true });
      drawVideo(i);
      if ($("livePlayScrub")) $("livePlayScrub").value = i;
    };
    const seek = i => { LV.replay.i = i; draw(); };
    if ($("liveReplayModes")) $("liveReplayModes").querySelectorAll("button").forEach(b => b.onclick = () => {
      $("liveReplayModes").querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", x === b));
      if ($("liveReplayStage")) $("liveReplayStage").dataset.mode = b.dataset.mode;
      LV.replay.mode = b.dataset.mode;
      draw();
    });
    const tl = LV.replay.pack.timeline || { events: [], n: LV.replay.pack.n };
    const trk = $("livePhaseTrk");
    if (trk) {
      const n = Math.max(1, (LV.replay.pack.n || 1) - 1);
      const x = f => (f / n * 100);
      const blocks = (tl.phases || []).map(p => `<i class="ph ${esc(p.kind)}" style="left:${x(p.start)}%;width:${Math.max(0.6, x(p.end) - x(p.start))}%"></i>`).join("");
      const marks = (tl.events || []).map((e, k) => `<button type="button" class="mk ${e.red ? "red" : ""}" data-k="${k}" style="left:${x(e.frame)}%" aria-label="${esc(e.why || e.label)}"></button>`).join("");
      trk.innerHTML = `${blocks}${marks}<b class="hd" id="livePhaseHead"></b>`;
      trk.querySelectorAll(".mk").forEach(btn => {
        const jump = ev => {
          ev.preventDefault();
          ev.stopPropagation();
          const e = tl.events[Number(btn.dataset.k)];
          if (!e) return;
          seek(e.frame);
          if (vid && !vid.hidden) { try { vid.pause(); vid.playbackRate = 0.5; } catch (err) { /* 忽略 */ } }
          if ($("livePhaseWhy")) $("livePhaseWhy").textContent = e.red ? (`第 ${e.frame + 1} 帧：${e.why || e.label}`) : (`第 ${e.frame + 1} 帧：${e.label}`);
        };
        btn.addEventListener("pointerdown", jump);
        btn.onclick = jump;
      });
      const phaseSeek = e => {
        if (e.target && e.target.closest && e.target.closest(".mk")) return;
        const b = trk.getBoundingClientRect();
        const t = Math.max(0, Math.min(1, (e.clientX - b.left) / Math.max(1, b.width)));
        seek(Math.round(t * n));
      };
      trk.onpointerdown = phaseSeek;
    }
    if ($("liveCamPills")) $("liveCamPills").querySelectorAll("button").forEach(b => b.onclick = () => {
      $("liveCamPills").querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", x === b));
      LV.replay.cam = REPLAY3D.camFromPreset(b.dataset.cam, LV.replay.cam);
      draw();
    });
    REPLAY3D.bindOrbit(cv, () => LV.replay.cam, c => { LV.replay.cam = c; draw(); }, draw);
    if ($("livePlayScrub")) $("livePlayScrub").oninput = e => seek(Number(e.target.value));
    draw();
  }
  async function saveLiveLift(r) {
    const aid = $("liveAthlete") && $("liveAthlete").value;
    const date = todayStr();
    if (window.LIFT && LIFT.rememberSet) {
      LIFT.rememberSet(aid || "anon", {
        date, exId: LV.drill, reps: r.reps, stability: r.stability, symmetry: r.symmetry, rom: r.rom,
        view: r.detectedView, viewBadge: r.viewBadge, faults: r.faults, effectiveReps: r.effectiveReps,
        symmetryNotes: r.symmetryNotes, stabilityNotes: r.stabilityNotes, frameworkText: r.frameworkText, nextCues: r.nextCues,
      });
    }
    try {
      const athletes = await dbAll("athletes"), a = athletes.find(x => x.id === aid);
      const rec = { id: Date.now(), date, action: "live", drill: LV.drill, athleteId: aid || null, athleteName: a ? a.name : "",
        summary: { n: r.reps, reps: r.reps, stability: r.stability, symmetry: r.symmetry, rom: r.rom, view: r.detectedView, effectiveReps: r.effectiveReps,
          viewBadge: r.viewBadge, frameworkText: r.frameworkText, symmetryNotes: r.symmetryNotes, stabilityNotes: r.stabilityNotes, nextCues: r.nextCues,
          complementary: r.complementary, detectedView: r.detectedView },
        reps: r.repLog || [], faults: r.faults || [], hits: [], lift: true };
      await dbPut("analyses", rec);
      if (aid) localStorage.setItem("cm_lastAthlete", aid);
    } catch (e) { /* 本机库不可用时仍保留 lift 本地记录 */ }
    const sv = $("liveLiftSave"); if (sv) { sv.disabled = true; sv.textContent = "已保存"; }
    toast("已保存到本次训练记录");
  }
  async function runLiveLiftAi(r) {
    const out = $("liveAiOut"); if (!out) return;
    if (!window.MOVES) { out.innerHTML = `<p class="lead">动作库未加载，无法组装证据包。</p>`; return; }
    const profile = athleteProfileOf();
    const evidence = window.LIFT && LIFT.evidenceFromLive ? LIFT.evidenceFromLive(r, profile) : "";
    if (!(MOVES.canUseAi ? MOVES.canUseAi() : MOVES.hasAiKey())) {
      out.innerHTML = `<p class="lead">未配置 DeepSeek Key。本机诊断已经给出对称、稳定、框架和下一组改法。可到动作分析页的“DeepSeek 设置”填入 Key，Key 只存在本机。若使用默认 Vercel 代理，Key 可以留空。</p>`;
      return;
    }
    const s = MOVES.loadAiSettings();
    out.textContent = "正在请 DeepSeek 做解剖推理…";
    try {
      const url = s.baseUrl.replace(/\/$/, "") + "/chat/completions";
      const headers = { "Content-Type": "application/json" };
      if (s.apiKey) headers.Authorization = "Bearer " + s.apiKey;
      const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(MOVES.buildChatBody(evidence, s)) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(MOVES.aiHttpError ? MOVES.aiHttpError(res.status, data, s.baseUrl) : ((data.error && (data.error.message || data.error)) || ("接口返回 " + res.status)));
      const parsed = MOVES.parseDeepSeek(data);
      MOVES.cacheAi("live-" + (LV.drill || "lift") + "-" + todayStr(), { text: parsed.text, moveId: LV.drill });
      out.innerHTML = formatAi(parsed.text);
    } catch (e) {
      const msg = e && e.message ? e.message : "网络或跨域限制";
      out.innerHTML = `<p class="lead">${/未配置 DeepSeek Key|DEEPSEEK_API_KEY/.test(msg) ? esc(msg) : `这次没有连上 DeepSeek：${esc(msg)}。本机诊断仍然有效，也可把 Base URL 改成自己的代理。`}</p>`;
    }
  }
  // 汇总：指标、每一次的记录、主要问题 + 提示语 + 背后的原理；可以保存到训练记录
  function renderLiveSummary(S, canSave) {
    const D = LIVE.DRILLS.find(d => d.id === S.drill);
    const skip = new Set(["drill", "name", "reps", "faults"]);
    const unitOf = k => (LIVE.LABELS[k] || [])[1] || "";
    const show1 = (k, v) => {
      if (k === "heightBest" || k === "heightMean" || k === "heightSd") return `${fmt(v * 100, 1)} cm`;
      if (k === "fullRate" || k === "detectRate" || k === "viewOkRate") return v == null ? "–" : `${Math.round(v * 100)}%`;
      if (k === "valgusMax" || k === "swayMean") return `${fmt(v, 2)}`;
      return `${fmt(v, unitOf(k) === "s" ? 2 : 0)} ${unitOf(k) === "s" ? "s" : unitOf(k)}`;
    };
    const kv = Object.entries(S).filter(([k, v]) => !skip.has(k) && (typeof v === "number" || v == null) && LIVE.LABELS[k])
      .map(([k, v]) => `<div><span>${esc(LIVE.LABELS[k][0])}</span><b>${k === "n" ? v : show1(k, v)}</b></div>`).join("");
    const cols = { squat: [["knee", "最低膝角", 0], ["trunk", "躯干", 0], ["down", "下蹲 s", 2], ["up", "起立 s", 2]], squatFront: [["depth", "下蹲深度", 2], ["valgusL", "左内扣", 2], ["valgusR", "右内扣", 2]],
      cmj: [["height", "跳高 cm", 1, 100], ["flight", "腾空 s", 3], ["landKnee", "落地膝角", 0]], highknee: [["side", "腿"], ["thigh", "抬腿角", 0]], balance: [["hold", "保持 s", 1], ["pelvis", "骨盆°", 1], ["sway", "晃动", 2]] }[S.drill];
    const rows = S.reps.slice(-30).map(r => `<tr><td>${r.n}</td>${cols.map(([k, , d, mul]) => `<td>${typeof r[k] === "string" ? (r[k] === "L" ? "左" : "右") : fmt(r[k] * (mul || 1), d)}</td>`).join("")}<td class="fault">${r.faults.map(k => ({ shallow: "深度不够", lean: "前倾过大", heel: "脚跟离地", hipfirst: "髋先起", valgus: "膝内扣", stiff: "落地僵硬", low: "抬腿低", back: "后仰", pelvis: "骨盆下沉", sway: "晃动大" }[k] || k)).join("、")}</td></tr>`).join("");
    const faults = S.faults.length ? S.faults.map(f => `<li><b>${f.n} 次</b>　${esc(f.cue || f.key)}</li>`).join("") : `<li>没有发现明显问题。</li>`;
    $("liveSummary").innerHTML = `<div class="live-sum">
      <h3>${esc(D.name)}　${S.n} ${esc(D.unit === "秒" ? "次" : D.unit)}</h3>
      <div class="kv">${kv}</div>
      <h4>主要问题（按出现次数）</h4><ul>${faults}</ul>
      ${principleChips(D.principles)}
      ${S.reps.length ? `<h4 style="margin-top:16px">每一次</h4><div class="tablewrap"><table><tr><th>#</th>${cols.map(c => `<th>${c[1]}</th>`).join("")}<th>问题</th></tr>${rows}</table></div>` : ""}
      <p class="lead" style="font-size:12px;margin-top:10px">实时测量用于练习中的反馈；毫秒级指标请用 240 帧慢动作视频分析。阈值为经验值，需教练校准。</p>
      ${canSave && S.n ? `<button class="btn go" id="liveSave" style="width:100%;margin-top:8px">保存到训练记录</button>` : ""}
    </div>`;
    bindPrinciples($("liveSummary"));
    const sv = $("liveSave");
    if (sv) sv.onclick = async () => {
      const aid = $("liveAthlete").value, athletes = await dbAll("athletes"), a = athletes.find(x => x.id === aid);
      const summary = {}; for (const [k, v] of Object.entries(S)) if (typeof v === "number" && Number.isFinite(v)) summary[k] = Math.round(v * 1000) / 1000;
      const rec = { id: Date.now(), date: new Date().toISOString(), action: "live", drill: S.drill, athleteId: aid || null, athleteName: a ? a.name : "",
        summary, reps: S.reps, faults: S.faults, hits: [] };
      await dbPut("analyses", rec);
      if (aid) localStorage.setItem("cm_lastAthlete", aid);
      sv.disabled = true; sv.textContent = "已保存"; toast("已保存到训练记录");
    };
  }
  async function openLiveSaved(rec) {
    await openLive(rec.drill);
    const D = LIVE.DRILLS.find(d => d.id === rec.drill);
    if (!D) {
      await openLive(rec.drill);
      if (rec.lift || (rec.summary && rec.summary.stability != null)) {
        LV.clip = [];
        renderLiveLiftSummary(Object.assign({ name: liveMoveName(rec.drill), faults: rec.faults || [], repLog: rec.reps || [] }, rec.summary || {}), false);
        $("liveSummary").insertAdjacentHTML("beforeend", `<button class="btn" id="liveDel" style="width:100%;margin-top:10px">删除这条记录</button>`);
        $("liveDel").onclick = async () => { if (!confirm("删除这条记录？删除后无法恢复。")) return; await dbDel("analyses", rec.id); toast("已删除"); show("home"); };
        return;
      }
      $("liveSummary").innerHTML = `<div class="msg"><b>${esc(liveMoveName(rec.drill))}</b><br>完成 ${(rec.summary && rec.summary.n) || (rec.reps && rec.reps.length) || 0} 次</div>`;
      return;
    }
    const S = Object.assign({ drill: rec.drill, name: D.name, reps: rec.reps || [], faults: rec.faults || [] }, rec.summary);
    renderLiveSummary(S, false);
    $("liveSummary").insertAdjacentHTML("beforeend", `<button class="btn" id="liveDel" style="width:100%;margin-top:10px">删除这条记录</button>`);
    $("liveDel").onclick = async () => { if (!confirm("删除这条记录？删除后无法恢复。")) return; await dbDel("analyses", rec.id); toast("已删除"); show("home"); };
  }
  $("liveStart").onclick = startLive;
  $("liveFlip").onclick = async () => { LV.facing = LV.facing === "user" ? "environment" : "user"; if (LV.running) { await stopLive(false); await startLive(); } else toast(LV.facing === "user" ? "已切换到前置镜头" : "已切换到后置镜头"); };
  $("liveVoice").onclick = () => { LV.voice = !LV.voice; $("liveVoice").setAttribute("aria-pressed", LV.voice); $("liveVoice").textContent = "语音：" + (LV.voice ? "开" : "关"); if (!LV.voice && "speechSynthesis" in window) speechSynthesis.cancel(); };
  if ($("goLive")) $("goLive").onclick = () => openLive();
  document.addEventListener("visibilitychange", () => { if (document.hidden && LV.running) stopLive(true); });

  // ---------------- 健身增肌闭环 ----------------
  const FIT = { id: null, pane: "profile", busy: false, draft: {}, restLeft: 0, restTotal: 0, restTick: 0, win: "", restCue: "", compareNote: "", relay: null, relayEx: "" };
  function stopFitRest() { if (FIT.restTick) { clearInterval(FIT.restTick); FIT.restTick = 0; } FIT.restLeft = 0; }
  function startFitRest(sec) {
    stopFitRest();
    FIT.restTotal = Math.max(15, Math.round(sec) || 150);
    FIT.restLeft = FIT.restTotal;
    FIT.restTick = setInterval(() => {
      FIT.restLeft--;
      const n = $("fitRestN"); if (n) n.textContent = String(Math.max(0, FIT.restLeft));
      if (FIT.restLeft <= 0) { stopFitRest(); toast("休息结束，可以开始下一组"); const box = $("fitRest"); if (box) box.hidden = true; }
    }, 1000);
  }
  function fitProfileOf(a) {
    const F = FITNESS.defaultProfile();
    const src = Object.assign({}, F, a && a.fitness || {});
    if (a) {
      if (a.height_cm) src.height_cm = a.height_cm;
      if (a.weight_kg) src.weight_kg = a.weight_kg;
      if (a.sex) src.sex = a.sex;
      if (a.birthYear) src.age = new Date().getFullYear() - Number(a.birthYear);
      if (!src.planStart) src.planStart = a.fitness && a.fitness.planStart || todayStr();
    }
    return FITNESS.sanitizeProfile(src);
  }
  async function fitAthlete() {
    if (!FIT.id) return null;
    return (await dbAll("athletes")).find(x => x.id === FIT.id) || null;
  }
  async function saveFit(p) {
    const a = await fitAthlete(); if (!a) return;
    a.fitness = FITNESS.sanitizeProfile(p);
    if (p.height_cm) a.height_cm = p.height_cm;
    if (p.weight_kg) a.weight_kg = p.weight_kg;
    if (p.sex) a.sex = p.sex;
    if (p.age) a.birthYear = new Date().getFullYear() - Number(p.age);
    if (!a.sport) a.sport = "hypertrophy";
    await dbPut("athletes", a);
    if (A.cur && A.cur.id === a.id) A.cur = a;
  }
  function compressImage(file, maxSide, quality) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const s = Math.min(1, maxSide / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(img.width * s)); c.height = Math.max(1, Math.round(img.height * s));
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        res({ canvas: c, w: c.width, h: c.height, dataUrl: c.toDataURL("image/jpeg", quality) });
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error("照片读不出来")); };
      img.src = url;
    });
  }
  async function detectStill(canvas) {
    const lm = await getLandmarker(t => toast(t, 1600));
    const imageMode = typeof lm.detect === "function" && typeof lm.setOptions === "function";
    if (imageMode) { try { await lm.setOptions({ runningMode: "IMAGE" }); } catch (e) { /* 忽略 */ } }
    try {
      const r = imageMode ? lm.detect(canvas) : (lmClock += 1000, lm.detectForVideo(canvas, lmClock));
      const L = (r.landmarks && r.landmarks[0]) || [];
      return L.map(q => [q.x * canvas.width, q.y * canvas.height, q.visibility]);
    } finally { if (imageMode) { try { await lm.setOptions({ runningMode: "VIDEO" }); } catch (e) { /* 忽略 */ } } }
  }
  function drawPosture(canvas, img, lm, view) {
    const ctx = canvas.getContext("2d");
    canvas.width = img.w; canvas.height = img.h;
    ctx.drawImage(img.canvas, 0, 0);
    ctx.strokeStyle = "rgba(231,161,131,0.9)"; ctx.lineWidth = Math.max(1, img.w / 240);
    ctx.beginPath(); ctx.moveTo(img.w / 2, 0); ctx.lineTo(img.w / 2, img.h); ctx.stroke();
    ctx.strokeStyle = "rgba(238,231,216,0.55)";
    ctx.beginPath(); ctx.moveTo(0, img.h / 2); ctx.lineTo(img.w, img.h / 2); ctx.stroke();
    if (!lm || lm.length < 29) return;
    const bones = [[11, 12], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [7, 11], [8, 12]];
    ctx.strokeStyle = "#E7A183"; ctx.lineWidth = Math.max(2, img.w / 180);
    bones.forEach(([i, j]) => { if (lm[i] && lm[j]) { ctx.beginPath(); ctx.moveTo(lm[i][0], lm[i][1]); ctx.lineTo(lm[j][0], lm[j][1]); ctx.stroke(); } });
    ctx.fillStyle = "#EEE7D8";
    [0, 7, 8, 11, 12, 23, 24, 25, 26, 27, 28].forEach(i => { if (lm[i]) { ctx.beginPath(); ctx.arc(lm[i][0], lm[i][1], Math.max(3, img.w / 90), 0, Math.PI * 2); ctx.fill(); } });
    if ((view === "front" || view === "back") && lm[11] && lm[12]) {
      ctx.strokeStyle = "#D0674C"; ctx.beginPath(); ctx.moveTo(lm[11][0], lm[11][1]); ctx.lineTo(lm[12][0], lm[12][1]); ctx.stroke();
    }
  }
  async function openFit(athleteId) {
    if (!window.FITNESS) { toast("健身模块未加载"); return; }
    const athletes = (await dbAll("athletes")).sort((a, b) => a.name.localeCompare(b.name, "zh"));
    $("fitAthlete").innerHTML = athletes.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join("") + `<option value="__new">＋ 添加运动员</option>`;
    const want = athleteId || localStorage.getItem("cm_lastAthlete");
    if (want && athletes.some(a => a.id === want)) $("fitAthlete").value = want;
    else if (athletes[0]) $("fitAthlete").value = athletes[0].id;
    else $("fitAthlete").value = "__new";
    if ($("fitAthlete").value === "__new") {
      const a = { id: "a" + Date.now(), name: "健身学员", sex: "男", sessionsPerWeek: 4, tests: [], wellness: [], sport: "hypertrophy", created: new Date().toISOString(), fitness: FITNESS.defaultProfile() };
      a.fitness.planStart = todayStr();
      await dbPut("athletes", a);
      return openFit(a.id);
    }
    FIT.id = $("fitAthlete").value;
    localStorage.setItem("cm_lastAthlete", FIT.id);
    renderFit();
    show("fit");
  }
  function fitTabs() {
    $("fitTabs").querySelectorAll("button").forEach(b => {
      b.setAttribute("aria-pressed", b.dataset.p === FIT.pane);
      b.onclick = () => { FIT.pane = b.dataset.p; renderFit(); if (window.CMUI && CMUI.onView) CMUI.onView("fit"); };
    });
  }
  async function renderFit() {
    if (!window.FITNESS) return;
    fitTabs();
    const a = await fitAthlete();
    const box = $("fitBody");
    if (!a) { box.innerHTML = `<p class="lead">请先添加运动员。</p>`; return; }
    const p = fitProfileOf(a);
    const trig = FITNESS.scanTriggers(p);
    const banner = trig.triggered ? `<div class="fit-alert"><b>训练异常提醒</b>${trig.hits.map(h => `<p>${esc(h.text)}</p>`).join("")}<p>已汇总到「档案」，可复制会诊证据包发给教练。</p></div>` : "";
    const win = FIT.win ? `<div class="fit-win"><b>即时进步</b><p>${esc(FIT.win)}</p></div>` : "";
    if (FIT.pane === "profile") renderFitProfile(box, a, p, banner + win);
    else if (FIT.pane === "equip") renderFitEquip(box, a, p, banner + win);
    else if (FIT.pane === "posture") renderFitPosture(box, a, p, banner + win);
    else if (FIT.pane === "plan") renderFitPlan(box, a, p, banner + win);
    else if (FIT.pane === "exec") renderFitExec(box, a, p, banner + win);
    else if (FIT.pane === "file") renderFitFile(box, a, p, banner + win);
    else renderFitDiet(box, a, p, banner + win);
  }
  function renderFitProfile(box, a, p, head = "") {
    const adapt = FITNESS.adaptOf(p);
    box.innerHTML = head + `
      <div class="group form">
        <div class="row"><label for="fitH">身高</label><input class="n" id="fitH" type="number" inputmode="decimal" value="${p.height_cm ?? ""}"><span class="unit">cm</span></div>
        <div class="row"><label for="fitW">体重</label><input class="n" id="fitW" type="number" inputmode="decimal" value="${p.weight_kg ?? ""}"><span class="unit">kg</span></div>
        <div class="row"><label for="fitBf">体脂率（可选）</label><input class="n" id="fitBf" type="number" inputmode="decimal" value="${p.bodyFat ?? ""}"><span class="unit">%</span></div>
        <div class="row"><label for="fitAge">年龄</label><input class="n" id="fitAge" type="number" inputmode="numeric" value="${p.age ?? ""}"><span class="unit">岁</span></div>
        <div class="row"><label for="fitSex">性别</label><select id="fitSex"><option ${p.sex !== "女" ? "selected" : ""}>男</option><option ${p.sex === "女" ? "selected" : ""}>女</option></select></div>
        <div class="row"><label for="fitGoal">目标</label><select id="fitGoal">${Object.entries(FITNESS.GOALS).map(([k, n]) => `<option value="${k}" ${p.goal === k ? "selected" : ""}>${n}</option>`).join("")}</select></div>
        <div class="row"><label for="fitLay">停训时长</label><select id="fitLay">${Object.entries(FITNESS.LAYOFFS).map(([k, n]) => `<option value="${k}" ${p.layoff === k ? "selected" : ""}>${n}</option>`).join("")}</select></div>
        <div class="row"><label for="fitDays">每周训练</label><select id="fitDays">${[3, 4, 5].map(n => `<option value="${n}" ${p.days === n ? "selected" : ""}>${n} 天</option>`).join("")}</select></div>
        <div class="row" ${p.days === 3 ? "" : "hidden"}><label for="fitSplit">3 天安排</label><select id="fitSplit"><option value="full" ${p.split3 !== "ppl" ? "selected" : ""}>全身</option><option value="ppl" ${p.split3 === "ppl" ? "selected" : ""}>推拉腿</option></select></div>
        <div class="row"><label for="fitCalMode">热量算法</label><select id="fitCalMode"><option value="fireAim" ${p.calorieMode !== "formula" ? "selected" : ""}>先开枪再瞄准</option><option value="formula" ${p.calorieMode === "formula" ? "selected" : ""}>公式估算</option></select></div>
        <div class="row" ${p.sex === "女" || p.showCycle ? "" : "hidden"} id="fitCycleRow"><label for="fitCycle">最近月经开始日</label><input id="fitCycle" type="date" value="${p.cycleStart || ""}"></div>
      </div>
      <h3 class="sec">伤病与禁忌</h3>
      <div class="fit-chips" id="fitInj">${Object.entries(FITNESS.INJURIES).map(([k, v]) => `<button data-k="${k}" aria-pressed="${p.injuries.includes(k)}">${esc(v.name)}</button>`).join("")}</div>
      <h3 class="sec">结构适配与水平</h3>
      <div class="fit-chips" id="fitStruct">
        <button type="button" data-k="acromionType2" aria-pressed="${!!p.acromionType2}">肩峰二型适配</button>
        <button type="button" data-k="anteriorShoulder" aria-pressed="${!!p.anteriorShoulder}">肩前不适</button>
        <button type="button" data-k="showCycle" aria-pressed="${!!p.showCycle}">显示周期饮食</button>
      </div>
      <p class="fit-note">肩峰二型或肩前不适时，卧推和推举会自动收肘、改握距，或换成哑铃、地雷管等更友好的变式。水平不看训练年限，看框架、恢复和数据。</p>
      <div class="fit-chips" id="fitTier">
        <button type="button" data-k="framework" aria-pressed="${!!(p.tierCheck && p.tierCheck.framework)}">框架稳定</button>
        <button type="button" data-k="recover" aria-pressed="${!!(p.tierCheck && p.tierCheck.recover)}">恢复跟得上</button>
        <button type="button" data-k="progress" aria-pressed="${!!(p.tierCheck && p.tierCheck.progress)}">数据在进步</button>
      </div>
      <div class="msg ok"><b>停训适应</b><br>${esc(adapt.note)}</div>
      ${p.injuries.map(k => `<p class="fit-note">${esc(FITNESS.INJURIES[k].note)}</p>`).join("")}
      <p class="fit-note">填好身高、体重、年龄后，课表和饮食才能计算。默认按停训半年以上、先做恢复期处理，可改成你的实际情况。</p>
      <button class="btn go" id="fitSaveProf" style="width:100%">保存建档</button>`;
    $("fitInj").querySelectorAll("button").forEach(b => b.onclick = () => b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") !== "true"));
    if ($("fitStruct")) $("fitStruct").querySelectorAll("button").forEach(b => b.onclick = () => b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") !== "true"));
    if ($("fitTier")) $("fitTier").querySelectorAll("button").forEach(b => b.onclick = () => b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") !== "true"));
    $("fitDays").onchange = () => { $("fitSplit").closest(".row").hidden = $("fitDays").value !== "3"; };
    $("fitSex").onchange = () => { const row = $("fitCycleRow"); if (row) row.hidden = $("fitSex").value !== "女" && !( $("fitStruct") && $("fitStruct").querySelector('[data-k="showCycle"]').getAttribute("aria-pressed") === "true"); };
    $("fitSaveProf").onclick = async () => {
      p.height_cm = $("fitH").value; p.weight_kg = $("fitW").value; p.bodyFat = $("fitBf").value; p.age = $("fitAge").value;
      p.sex = $("fitSex").value; p.goal = $("fitGoal").value; p.layoff = $("fitLay").value; p.days = Number($("fitDays").value);
      p.split3 = $("fitSplit") ? $("fitSplit").value : "full";
      p.calorieMode = $("fitCalMode") ? $("fitCalMode").value : "fireAim";
      p.cycleStart = $("fitCycle") && $("fitCycle").value ? $("fitCycle").value : null;
      p.injuries = [...$("fitInj").querySelectorAll("button[aria-pressed=true]")].map(b => b.dataset.k);
      p.acromionType2 = $("fitStruct") && $("fitStruct").querySelector('[data-k="acromionType2"]').getAttribute("aria-pressed") === "true";
      p.anteriorShoulder = $("fitStruct") && $("fitStruct").querySelector('[data-k="anteriorShoulder"]').getAttribute("aria-pressed") === "true";
      p.showCycle = $("fitStruct") && $("fitStruct").querySelector('[data-k="showCycle"]').getAttribute("aria-pressed") === "true";
      p.tierCheck = {
        framework: $("fitTier") && $("fitTier").querySelector('[data-k="framework"]').getAttribute("aria-pressed") === "true",
        recover: $("fitTier") && $("fitTier").querySelector('[data-k="recover"]').getAttribute("aria-pressed") === "true",
        progress: $("fitTier") && $("fitTier").querySelector('[data-k="progress"]').getAttribute("aria-pressed") === "true",
      };
      if (!p.planStart) p.planStart = todayStr();
      const clean = FITNESS.sanitizeProfile(p), err = FITNESS.profileErrors(clean);
      if (err.length) { toast(err[0]); return; }
      await saveFit(clean); toast("建档已保存"); renderFit();
    };
  }
  function renderFitEquip(box, a, p, head = "") {
    box.innerHTML = head + `
      <p class="fit-note">只勾选这家场馆现在能用的器械。排课表时不会安排未勾选的器械动作。</p>
      <div class="fit-chips" id="fitEq">${FITNESS.EQUIP.map(e => `<button data-k="${e.k}" aria-pressed="${p.equipment.includes(e.k)}">${esc(e.name)}</button>`).join("")}</div>
      <h3 class="sec">器械备忘照片</h3>
      <p class="fit-note">照片会压成低分辨率缩略图，只存在这台手机的档案里，方便下次认器械。</p>
      <div class="fit-photos" id="fitPh">${(p.photos || []).map(ph => `<figure><img src="${ph.thumb}" alt="${esc(ph.name)}"><figcaption>${esc(ph.name)}</figcaption></figure>`).join("")}</div>
      <div class="seg" style="margin-top:10px"><button class="btn" id="fitEqShot">拍摄器械</button><button class="btn" id="fitEqPick">从相册选</button></div>
      <button class="btn go" id="fitSaveEq" style="width:100%;margin-top:12px">保存器械清单</button>`;
    $("fitEq").querySelectorAll("button").forEach(b => b.onclick = () => b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") !== "true"));
    const addPhoto = async file => {
      if (!file) return;
      try {
        const im = await compressImage(file, 240, 0.55);
        if (im.dataUrl.length > 70000) { toast("照片压缩后仍偏大，请换一张更简单的"); return; }
        p.photos = (p.photos || []).concat([{ id: "p" + Date.now(), name: file.name ? file.name.slice(0, 20) : "器械", thumb: im.dataUrl }]).slice(-8);
        await saveFit(p); toast("已加入器械备忘"); renderFit();
      } catch (e) { toast("照片处理失败"); }
    };
    $("fitEqShot").onclick = () => { $("fitCam").onchange = () => addPhoto($("fitCam").files[0]); $("fitCam").click(); };
    $("fitEqPick").onclick = () => { $("fitFile").onchange = () => addPhoto($("fitFile").files[0]); $("fitFile").click(); };
    $("fitSaveEq").onclick = async () => {
      p.equipment = [...$("fitEq").querySelectorAll("button[aria-pressed=true]")].map(b => b.dataset.k);
      await saveFit(p); toast("器械清单已保存"); renderFit();
    };
  }
  function metricLine(view, m) {
    if (!m) return "";
    if (view === "front" || view === "back") {
      return `高低肩 ${m.shoulderTilt ?? "–"}°　骨盆侧倾 ${m.pelvisTilt ?? "–"}°` +
        (view === "front" && m.kneeTrend ? `　膝趋势 ${m.kneeTrend === "valgus" ? "内扣" : m.kneeTrend === "varus" ? "外翻" : "大致对称"}` : "") +
        (view === "back" && m.stanceAsym != null ? `　站姿差 ${m.stanceAsym}` : "");
    }
    return `头前引 ${m.forwardHeadDeg ?? "–"}°　圆肩倾向 ${m.roundShoulderDeg ?? "–"}°　骨盆 ${m.pelvisHint === "apt" ? "前倾倾向" : m.pelvisHint === "ppt" ? "后倾倾向" : "大致中立"}　膝 ${m.kneeHyper === "notable" ? "超伸倾向" : m.kneeHyper === "mild" ? "接近伸直" : "未见明显超伸"}`;
  }
  function scanGuide(step) {
    if (window.MOVEPHOTOS) return MOVEPHOTOS.scanHtml(step, "扫描示范");
    return `<img src="img/sport-hypertrophy.jpg" alt="扫描示范" loading="lazy" data-fb="img/sport-hypertrophy.jpg" onerror="this.onerror=null;this.src=this.dataset.fb">`;
  }
  function renderFitPosture(box, a, p, head = "") {
    const labels = FITNESS.applyManualLabels(p.posture.labels || {}, p.posture.manual || {});
    const corr = FITNESS.correctionsOf(labels, p);
    const causal = corr.causal || (window.METHOD ? METHOD.causalMap(p, labels) : { items: [], notes: [], principle: "" });
    const an = p.anthro || (p.posture && p.posture.anthro);
    const mech = an && (an.profile || (an.ratios ? FITNESS.mechProfile(an.ratios) : null));
    const limits = FITNESS.limitsOf(p);
    const scan = p.scan || {};
    box.innerHTML = head + `
      <p class="fit-note">主流程是引导式视频动作扫描。请穿贴身衣物，全身入镜。可现场录像或上传测试视频。2D 视频大约有 ±${FITNESS.TH.scanErrDeg}° 误差，结果只作训练参考，不作医疗诊断。</p>
      <div class="fit-scan">${FITNESS.SCAN_STEPS.map((s, i) => {
        const rec = (scan.steps || {})[s.k];
        return `<article class="fit-step"><div class="hd"><b>步骤 ${i + 1}　${esc(s.name)}</b><span class="st">${rec && rec.ok ? "已完成" : "待测"}</span></div>
          <div class="fit-guide">${scanGuide(s.k)}<p>${esc(s.hint)}</p></div>
          <div class="btns"><button type="button" data-scan="${s.k}" data-src="cam">现场录像</button><button type="button" data-scan="${s.k}" data-src="file">上传视频</button></div>
          <p class="fit-note">${rec && rec.notes && rec.notes[0] ? esc(rec.notes.filter(n => !/误差/.test(n))[0] || rec.notes[0]) : "尚未扫描"}</p></article>`;
      }).join("")}</div>
      <h3 class="sec">解剖结构受限清单（可手动微调）</h3>
      <div class="fit-limits" id="fitLim">${Object.entries(FITNESS.LIMITS).map(([k, n]) => `<button data-k="${k}" aria-pressed="${!!(limits[k] && limits[k] !== "ok")}">${esc(n)}${limits[k] === "mild" ? " · 边缘" : limits[k] ? " · 提示" : ""}</button>`).join("")}</div>
      <p class="fit-note">勾选表示当前按该受限安排课表。可关掉误报，或手动打开现场看到的受限。2D 视频筛查不能代替康复评估。</p>
      <h3 class="sec">疼痛与因果自查</h3>
      <p class="fit-note">${esc(causal.principle || "疼痛部位不是问题部位。先查相邻关节和腔体对位。")}</p>
      <div class="fit-chips" id="fitPain">${window.METHOD ? Object.entries(METHOD.PAINS).map(([k, n]) => `<button type="button" data-k="${k}" aria-pressed="${(p.pains || []).includes(k)}">${esc(n)}</button>`).join("") : ""}</div>
      ${causal.items && causal.items.length ? `<div class="fit-card"><h3>先查哪里</h3>${causal.items.map(x => `<p><b>${esc(x.pain)}</b>　${esc(x.root)}</p>`).join("")}</div>` : ""}
      ${corr.anatomy.length ? `<div class="fit-card"><h3>紧张与薄弱（训练参考）</h3><ul>${corr.anatomy.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""}
      ${(() => { const cycle = FITNESS.postureCycle ? FITNESS.postureCycle(p, labels, new Date()) : null; return cycle ? `<div class="fit-card" id="fitPostureCycle"><h3>体态周期　第 ${cycle.week} / ${cycle.weeks} 周</h3>
        <p><b>${esc(cycle.phaseWeeks)}　${esc(cycle.phaseName)}</b></p>
        <p>本周重点：${(cycle.thisWeekFocus || []).map(esc).join("；")}</p>
        <p class="fit-note">${cycle.later && cycle.later.length ? "后续阶段：" + cycle.later.map(esc).join("　") : "本周期最后阶段：把纠正整合进正式动作。"}</p>
        <p class="fit-note">训练前热身只保留 2–3 个对应当天动作的练习，约 5–8 分钟，不会把全部纠正动作堆进一次热身。</p>
        <p><b>${esc(cycle.session.title)}</b></p><ul>${(cycle.session.drills || []).map(x => `<li class="demo-li">${window.MOVEPHOTOS ? MOVEPHOTOS.textHtml(x) : ""}<span>${esc(x)}</span></li>`).join("")}</ul></div>` : ""; })()}
      ${an && an.ratios ? `<div class="fit-card"><h3>身材力学画像</h3>
        <p>股骨/躯干 ${an.ratios.femurTorso ?? "–"}　股骨/胫骨 ${an.ratios.femurTibia ?? "–"}　臂长/躯干 ${an.ratios.armTorso ?? "–"}</p>
        <p>${esc(mech && mech.summary || "")}</p>
        ${(mech && mech.advice || []).map(x => `<p class="fit-note">${esc(x)}</p>`).join("")}
        <p class="fit-note">2D 拍照误差边界：投影缩短、站姿旋转、衣物宽松都可能让比例偏差约 5–10%。不需要尺子，也不能当成真实骨长。结果只作训练参考。</p>
      </div>` : `<p class="fit-note">完成站姿扫描或拍一张能看清肩、髋、膝、踝的照片后，会自动计算骨节比例。</p>`}
      <h3 class="sec">体态标签（可手动修正）</h3>
      <div class="fit-chips" id="fitLab">${Object.entries(FITNESS.LABELS).map(([k, n]) => `<button data-k="${k}" aria-pressed="${!!labels[k]}">${esc(n)}</button>`).join("")}</div>
      <details class="fit-static"><summary>备用：四面静态拍照</summary>
      <p class="fit-note">视频不方便时，仍可按正面、背面、左侧面、右侧面拍照。2D 照片大约有 ±${FITNESS.TH.photoErrDeg}° 误差。</p>
      <div class="fit-views">${FITNESS.VIEWS.map(v => {
        const rec = (p.posture.views || {})[v.k];
        return `<div class="fit-view"><div class="nm">${v.name}</div><canvas id="fitCv-${v.k}" width="240" height="320"></canvas>
          <div class="btns"><label>拍摄<input type="file" accept="image/*" capture="environment" data-v="${v.k}" hidden></label>
          <label>相册<input type="file" accept="image/*" data-v="${v.k}" hidden></label></div>
          <p class="fit-note">${rec && rec.ok ? esc(metricLine(v.k, rec.metrics)) : rec && rec.notes ? esc(rec.notes[0]) : "尚未拍摄"}</p></div>`;
      }).join("")}</div></details>`;
    FITNESS.VIEWS.forEach(v => {
      const rec = (p.posture.views || {})[v.k], cv = $("fitCv-" + v.k);
      if (rec && rec.thumb && cv) { const im = new Image(); im.onload = () => { cv.width = im.width; cv.height = im.height; cv.getContext("2d").drawImage(im, 0, 0); }; im.src = rec.thumb; }
    });
    box.querySelectorAll(".fit-view input[type=file]").forEach(inp => inp.onchange = () => runFitView(inp.dataset.v, inp.files[0]));
    box.querySelectorAll("button[data-scan]").forEach(b => b.onclick = () => {
      const inp = b.dataset.src === "cam" ? $("fitScanCam") : $("fitScanFile");
      inp.onchange = () => runFitScan(b.dataset.scan, inp.files[0]);
      inp.value = ""; inp.click();
    });
    $("fitLab").querySelectorAll("button").forEach(b => b.onclick = async () => {
      const on = b.getAttribute("aria-pressed") !== "true";
      p.posture.manual = Object.assign({}, p.posture.manual || {}, { [b.dataset.k]: on ? "notable" : "ok" });
      await saveFit(p); renderFit();
    });
    $("fitLim").querySelectorAll("button").forEach(b => b.onclick = async () => {
      const on = b.getAttribute("aria-pressed") !== "true";
      p.scan = p.scan || FITNESS.defaultProfile().scan;
      p.scan.manual = Object.assign({}, p.scan.manual || {}, { [b.dataset.k]: on ? "notable" : "ok" });
      await saveFit(p); renderFit();
    });
    if ($("fitPain")) $("fitPain").querySelectorAll("button").forEach(b => b.onclick = async () => {
      const on = b.getAttribute("aria-pressed") !== "true";
      const set = new Set(p.pains || []);
      if (on) set.add(b.dataset.k); else set.delete(b.dataset.k);
      p.pains = [...set];
      if (b.dataset.k === "anterior") p.anteriorShoulder = on;
      await saveFit(p); renderFit();
    });
    demoBind(box);
  }
  async function sampleScanVideo(file) {
    const url = URL.createObjectURL(file);
    hiddenVideo.src = url;
    try {
      await primeVideo(hiddenVideo);
      const dur = Math.min(hiddenVideo.duration || 6, 12);
      if (!(dur > 0.4)) throw new Error("视频太短");
      const landmarker = await getLandmarker(t => toast(t, 1600));
      if (typeof landmarker.setOptions === "function") { try { await landmarker.setOptions({ runningMode: "VIDEO" }); } catch (e) { /* 忽略 */ } }
      const W0 = hiddenVideo.videoWidth || 720, H0 = hiddenVideo.videoHeight || 1280;
      const scale = Math.min(1, 720 / Math.max(W0, H0));
      const W = Math.max(2, Math.round(W0 * scale)), H = Math.max(2, Math.round(H0 * scale));
      const canvas = document.createElement("canvas"); canvas.width = W; canvas.height = H;
      const ctx = canvas.getContext("2d");
      const N = Math.max(8, Math.min(72, Math.round(dur * 8)));
      const pose = [];
      for (let i = 0; i < N; i++) {
        await seek(hiddenVideo, (i + 0.5) * dur / N);
        ctx.drawImage(hiddenVideo, 0, 0, W, H);
        lmClock = Math.max(lmClock + 1, Math.round(performance.now()));
        try {
          const r = landmarker.detectForVideo(canvas, lmClock);
          const L = (r.landmarks && r.landmarks[0]) || [];
          pose.push(L.length >= 29 ? L.map(q => [q.x * W, q.y * H, q.visibility]) : null);
        } catch (e) { pose.push(null); }
        if (i % 6 === 0) toast(`正在识别扫描视频 ${i + 1}/${N}`, 900);
        await sleep(0);
      }
      return pose;
    } finally {
      URL.revokeObjectURL(url);
      try { hiddenVideo.removeAttribute("src"); hiddenVideo.load(); } catch (e) { /* 忽略 */ }
    }
  }
  async function runFitScan(step, file) {
    if (!file || FIT.busy) return;
    FIT.busy = true; toast("正在分析动作扫描视频…", 2400);
    try {
      const a = await fitAthlete(); const p = fitProfileOf(a);
      const pose = await sampleScanVideo(file);
      const R = FITNESS.analyzeScanStep(step, pose);
      p.scan = p.scan || FITNESS.defaultProfile().scan;
      p.scan.steps = Object.assign({}, p.scan.steps, { [step]: { ok: R.ok, metrics: R.metrics || {}, notes: R.notes || [], limits: R.limits || {} } });
      const merged = FITNESS.mergeScan(p.scan);
      p.scan.limits = merged.limits; p.scan.metrics = merged.metrics; p.scan.notes = merged.notes;
      p.scan.date = todayStr();
      if (step === "stand" && R.ok) {
        if (R.views) {
          p.posture.views = Object.assign({}, p.posture.views, R.views);
          const mp = FITNESS.mergePosture(p.posture.views);
          p.posture.labels = mp.labels; p.posture.metrics = mp.metrics; p.posture.notes = mp.notes;
          p.posture.anthro = mp.anthro || R.anthro || p.posture.anthro;
        }
        if (R.anthro) p.anthro = R.anthro;
        if (R.labels) p.posture.labels = Object.assign({}, p.posture.labels || {}, R.labels);
      }
      await saveFit(p); toast(R.ok ? "已完成该步扫描" : (R.notes[0] || "扫描失败"));
      FIT.pane = "posture"; renderFit();
    } catch (e) { toast("动作扫描失败：" + (e && e.message ? e.message : "请重试")); }
    FIT.busy = false;
  }
  async function runFitView(view, file) {
    if (!file || FIT.busy) return;
    FIT.busy = true; toast("正在识别体态照片…", 2400);
    try {
      const a = await fitAthlete(); const p = fitProfileOf(a);
      const im = await compressImage(file, 720, 0.82);
      const lm = await detectStill(im.canvas);
      const Aview = FITNESS.analyzeView(view, lm);
      const thumbC = document.createElement("canvas");
      drawPosture(thumbC, im, lm, view);
      const thumb = thumbC.toDataURL("image/jpeg", 0.62);
      p.posture.views = Object.assign({}, p.posture.views, { [view]: { ok: Aview.ok, metrics: Aview.metrics || {}, notes: Aview.notes || [], thumb, anthro: Aview.anthro || null } });
      const merged = FITNESS.mergePosture(p.posture.views);
      p.posture.labels = merged.labels; p.posture.metrics = merged.metrics; p.posture.notes = merged.notes;
      p.posture.anthro = merged.anthro || null;
      p.anthro = merged.anthro || p.anthro;
      await saveFit(p); toast(Aview.ok ? "已完成该视角筛查" : (Aview.notes[0] || "识别失败"));
      FIT.pane = "posture"; renderFit();
    } catch (e) { toast("体态识别失败：" + (e && e.message ? e.message : "请重试")); }
    FIT.busy = false;
  }
  function renderFitPlan(box, a, p, head = "") {
    const W = FITNESS.weekPlan(p);
    if (!W.ok) { box.innerHTML = `${head}<div class="msg"><b>还不能排课</b><br>${W.errors.map(esc).join("<br>")}</div><button class="btn go" id="fitNeedProf" style="width:100%">先去建档</button>`; $("fitNeedProf").onclick = () => { FIT.pane = "profile"; renderFit(); }; return; }
    const ready = window.METHOD ? METHOD.readinessOf(p) : null;
    const readyCard = `<div class="fit-card" id="fitReady"><h3>今日状态</h3>
      <p class="fit-note">记下训练状态、睡眠、食欲、情绪和日常活动量。恢复没回来就减载或维持，不叠加神经疲劳。</p>
      <div class="fit-ready">${[["train","训练状态"],["sleep","睡眠"],["appetite","食欲"],["mood","情绪"],["neat","日常活动"]].map(([k, n]) => `<label>${n}<select data-ready="${k}"><option value="" ${!(Number((p.readiness || {})[k]) >= 1) ? "selected" : ""}>未记</option>${[1,2,3,4,5].map(v => `<option value="${v}" ${Number((p.readiness || {})[k]) === v ? "selected" : ""}>${v}</option>`).join("")}</select></label>`).join("")}</div>
      <p class="fit-note">${esc(ready && ready.text || "")}</p>
      <button class="btn sm" id="fitReadySave" type="button">保存今日状态</button></div>`;
    const cycle = W.postureCycle || (FITNESS.postureCycle ? FITNESS.postureCycle(p, W.labels, new Date()) : null);
    const cycleCard = cycle ? `<div class="fit-card" id="fitPostureCycle"><h3>体态周期　第 ${cycle.week} / ${cycle.weeks} 周</h3>
      <p><b>${esc(cycle.phaseWeeks)}　${esc(cycle.phaseName)}</b></p>
      <p>本周重点：${(cycle.thisWeekFocus || []).map(esc).join("；")}</p>
      <p class="fit-note">${cycle.later && cycle.later.length ? "后续阶段：" + cycle.later.map(esc).join("　") : "本周期最后阶段：把纠正整合进正式动作。"}</p>
      <p class="fit-note">${esc(cycle.note || "")}</p>
      <p><b>${esc(cycle.session.title)}</b></p><ul>${(cycle.session.drills || []).map(x => `<li class="demo-li">${window.MOVEPHOTOS ? MOVEPHOTOS.textHtml(x) : ""}<span>${esc(x)}</span></li>`).join("")}</ul></div>` : "";
    box.innerHTML = head + readyCard + cycleCard + W.notes.map(n => `<p class="fit-note">${esc(n)}</p>`).join("") + W.days.map(d => `
      <article class="fit-card">
        <h3>${esc(d.day)}　${esc(d.parts)}${d.rest ? "" : "　" + (d.carb === "high" ? "高碳" : d.carb === "low" ? "低碳" : "中碳")}</h3>
        <p>热身激活${d.warmMin ? "　约 " + d.warmMin + " 分钟" : ""}</p><ul>${(d.warm || []).map(x => `<li class="demo-li">${window.MOVEPHOTOS ? MOVEPHOTOS.textHtml(x) : ""}<span>${esc(x)}</span></li>`).join("")}</ul>
        ${(d.main || []).map(m => `<div class="fit-move">${window.MOVEPHOTOS ? MOVEPHOTOS.html(m.id, m.name) : ""}<b>${esc(m.name)}</b><div class="cue">${esc(m.muscles)}</div><div class="sch">${esc(m.scheme)}</div><div class="cue">${esc(m.cue)}</div>
          ${m.reason ? `<div class="cue">${esc(m.reason)}</div>` : ""}
          ${m.alts && m.alts.length ? `<div class="fit-swap"><select data-date="${d.date}" data-from="${m.from}">${m.alts.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join("")}</select><button class="btn sm" data-swap="${d.date}" data-from="${m.from}">替换</button></div>` : ""}
          <button type="button" class="btn fit-detect" data-detect="${m.id}">实时动作检测</button>
        </div>`).join("")}
      </article>`).join("") +
      `<button class="btn go" id="fitGoExec" style="width:100%;margin-top:8px">进入今日执行打卡</button>
      <button class="btn" id="fitVid" style="width:100%;margin-top:8px">拍摄增肌动作视频</button>`;
    box.querySelectorAll("button[data-swap]").forEach(b => b.onclick = async () => {
      const sel = box.querySelector(`select[data-date="${b.dataset.swap}"][data-from="${b.dataset.from}"]`);
      if (!sel) return;
      const next = FITNESS.swapMove(W, b.dataset.swap, b.dataset.from, sel.value);
      await saveFit(next.profile); toast("已替换动作"); renderFit();
    });
    demoBind(box);
    $("fitGoExec").onclick = () => { FIT.pane = "exec"; renderFit(); };
    if ($("fitReadySave")) $("fitReadySave").onclick = async () => {
      p.readiness = p.readiness || {};
      box.querySelectorAll("[data-ready]").forEach(sel => {
        const v = Number(sel.value);
        if (v >= 1 && v <= 5) p.readiness[sel.dataset.ready] = v;
        else delete p.readiness[sel.dataset.ready];
      });
      await saveFit(p); toast("今日状态已保存"); renderFit();
    };
    $("fitVid").onclick = () => startNew("general", { sportId: "hypertrophy", techId: "squat", athleteId: a.id });
    box.querySelectorAll("[data-detect]").forEach(b => b.onclick = () => openLift(b.dataset.detect, { athleteId: a.id, fromFit: true }));
  }
  function foodStore() { return window.FOOD ? FOOD.loadStore(FIT.id) : null; }
  function saveFoodStore(st) { if (window.FOOD) FOOD.saveStore(FIT.id, st); }
  function barPct(got, tgt) { const t = Number(tgt) || 0; if (!(t > 0)) return 0; return Math.max(0, Math.min(100, Math.round((Number(got) || 0) / t * 100))); }
  function renderFitDiet(box, a, p, head = "") {
    const W = FITNESS.weekPlan(p);
    let st = foodStore() || { mode: "scale", swaps: {}, eaten: {}, extras: {}, weights: {}, extraKcal: 0 };
    const D = FITNESS.dietPlan(p, W, new Date(), { extraKcal: st.extraKcal || 0 });
    if (!D.ok) { box.innerHTML = `${head}<div class="msg"><b>还不能计算饮食</b><br>${(D.errors || []).map(esc).join("<br>")}</div>`; return; }
    if (!window.FOOD) { box.innerHTML = `${head}<div class="msg"><b>饮食模块未加载</b></div>`; return; }
    const today = todayStr();
    const day = D.days.find(d => d.date === today) || D.days[0];
    const swaps = (st.swaps && st.swaps[today]) || {};
    const plan = FOOD.planDayMeals(day, { mode: st.mode, swaps });
    const eatenMap = (st.eaten && st.eaten[today]) || {};
    const extras = (st.extras && st.extras[today]) || [];
    const eaten = FOOD.eatenTotals(plan, eatenMap, extras);
    const remain = FOOD.remainOf(plan.targets, eaten);
    const trend = FOOD.weightTrend(st, today);
    const readyNow = window.METHOD ? METHOD.readinessOf(p) : { deload: false };
    const lowEnergy = !!(readyNow.known && readyNow.score != null && readyNow.score <= 2.6);
    const neatDrop = !!(p.readiness && Number(p.readiness.neat) <= 2);
    const ratePct = trend.ready && trend.rate != null ? trend.rate * 100 : null;
    const fatStall = p.goal === "fatloss" && ratePct != null && ratePct > -0.15;
    const flat = !!(trend.ready && Math.abs(trend.rate || 0) < 0.0015);
    const cal = FOOD.calibrate(st, p.goal, today, {
      sex: p.sex, plateau: !!(fatStall || (flat && (lowEnergy || neatDrop))),
      lowEnergy, neatDrop,
      strengthDrop: false,
    });
    const cards = window.METHOD ? METHOD.nutritionCards(p, today) : [];
    const cat = FIT.foodCat || "all";
    const q = FIT.foodQ || "";
    const foods = FOOD.searchFoods(q, cat);
    const spark = trend.days.map(d => d.kg);
    const known = spark.filter(v => v != null);
    const minW = known.length ? Math.min(...known) : 0, maxW = known.length ? Math.max(...known) : 1;
    const spanW = Math.max(0.4, maxW - minW);
    box.innerHTML = head + `
      <div class="fit-card" id="fitWeightCard"><h3>晨重打卡</h3>
        <p>早上空腹称重，只记今天的体重。日期按本地日历保存。</p>
        <div class="fit-weight-row">
          <input class="n" id="fitKgMorning" type="number" inputmode="decimal" min="30" max="250" step="0.1" placeholder="${p.weight_kg || 70}" value="${st.weights[today] || ""}">
          <span>kg</span>
          <button class="btn sm" id="fitKgSave" type="button">记下今日晨重</button>
        </div>
        <div class="fit-spark" aria-hidden="true">${trend.days.map(d => {
          const h = d.kg == null ? 8 : Math.round(10 + (d.kg - minW) / spanW * 36);
          return `<i style="height:${h}px" title="${esc(d.date)}"></i>`;
        }).join("")}</div>
        <p class="fit-note">近 14 天　本周均 ${trend.thisWeek.avg == null ? "—" : trend.thisWeek.avg + " kg"}　上周均 ${trend.lastWeek.avg == null ? "—" : trend.lastWeek.avg + " kg"}${trend.delta == null ? "" : "　差 " + (trend.delta > 0 ? "+" : "") + trend.delta + " kg"}</p>
      </div>
      <div class="fit-card" id="fitCalCard"><h3>周校准 · 先开枪再瞄准</h3>
        <p>${esc(cal.text)}</p>
        <p class="fit-note">当前校准 ${st.extraKcal ? ((st.extraKcal > 0 ? "+" : "") + st.extraKcal + " kcal") : "初始计划"}。先观察两周，再按周改碳水。平台期先看精力和日常活动量，不先砍热量。</p>
        <div class="fit-cal-btns">
          <button class="btn sm ok" id="fitCalApply" type="button" ${cal.ready && cal.deltaKcal ? "" : "disabled"}>采纳并应用到碳循环目标</button>
          <button class="btn sm" id="fitCalReset" type="button">还原为初始计划</button>
        </div>
      </div>
      <div class="fit-card"><h3>每日目标</h3>
        <p>${D.calorieMode === "formula" ? `基础代谢 ${D.bmr} kcal　维持 ${D.tdee} kcal　` : ""}目标 ${D.target} kcal　周均 ${D.weekAvg} kcal</p>
        <p>蛋白质 ${D.proteinG} g/天${D.calorieMode === "formula" ? `（${D.proteinPerKg} g/kg）` : "　碳蛋脂约 5:3:2"}${D.proteinCapped ? "　已按热量上限封顶" : ""}${D.extraKcal ? "　已按周校准 " + (D.extraKcal > 0 ? "+" : "") + D.extraKcal + " kcal" : ""}</p>
        <div class="row fit-kcal"><label for="fitAdj">热量微调</label><input class="n" id="fitAdj" type="range" min="-200" max="200" step="25" value="${p.calorieAdjust || 0}"><span class="n" id="fitAdjN">${p.calorieAdjust || 0}</span></div>
      </div>
      <div class="fit-card" id="fitMealHead"><h3>今日配餐　${esc(day.carbName)}</h3>
        <p>${esc(day.day)}　${esc(day.parts)}　计划 ${plan.planned.kcal} / 目标 ${plan.targets.kcal} kcal</p>
        <div class="fit-prog">
          ${[["kcal", "热量", plan.planned.kcal, plan.targets.kcal], ["p", "蛋白", plan.planned.p, plan.targets.p], ["c", "碳水", plan.planned.c, plan.targets.c], ["f", "脂肪", plan.planned.f, plan.targets.f]].map(([k, n, g, t]) =>
            `<div><div class="hd"><span>今日已配 / 目标 · ${n}</span><b class="n">${g} / ${t}</b></div><div class="trk"><i style="width:${barPct(g, t)}%"></i></div></div>`).join("")}
        <p class="fit-note">今日已吃 ${eaten.kcal} kcal　蛋白 ${eaten.p} g　碳水 ${eaten.c} g　脂肪 ${eaten.f} g</p>
        </div>
        <p class="fit-note">还差 ${remain.kcal} kcal　蛋白 ${remain.p} g　碳水 ${remain.c} g　脂肪 ${remain.f} g</p>
        <div class="fit-mode" id="fitMode">
          <button type="button" data-m="scale" aria-pressed="${st.mode !== "canteen"}">精称模式（克数）</button>
          <button type="button" data-m="canteen" aria-pressed="${st.mode === "canteen"}">食堂外卖估算模式（掌心·拳头·勺子）</button>
        </div>
      </div>
      ${plan.meals.map(m => `<article class="fit-card fit-meal" data-meal="${m.k}">
        <div class="fit-meal-hd"><h3>${esc(m.name)}</h3><span class="n">${m.totals.kcal} kcal</span></div>
        <p class="fit-note">本餐目标 蛋白 ${m.targets.p} g　碳水 ${m.targets.c} g　脂肪 ${m.targets.f} g</p>
        ${m.items.map(it => `<div class="fit-foodline">
          <div><b>${esc(it.name)}</b> <em>${esc(it.stateLabel)}</em><div class="cue">${esc(it.portion)}</div>
          <div class="cue">${it.mac.kcal} kcal　P ${it.mac.p}　C ${it.mac.c}　F ${it.mac.f}</div></div>
          ${it.role === "protein" || it.role === "carb" || it.role === "fat" ? `<div class="fit-swap"><select data-meal="${m.k}" data-role="${it.role}">${(FOOD.SWAP[it.role] || []).map(id => { const f = FOOD.foodOf(id); return `<option value="${id}" ${id === it.id ? "selected" : ""}>${esc(f.name)} · ${esc(FOOD.stateLabel(f))}</option>`; }).join("")}</select><button class="btn sm" data-swapmeal="${m.k}" data-role="${it.role}" type="button">换食材</button></div>` : ""}
        </div>`).join("")}
        <button class="btn ${eatenMap[m.k] ? "" : "go"}" data-eat="${m.k}" type="button" style="width:100%;margin-top:8px">${eatenMap[m.k] ? "本餐已吃，点此取消" : "一键勾选本餐已吃"}</button>
      </article>`).join("")}
      <div class="fit-card"><h3>快捷补充记录</h3>
        <div class="fit-extra">
          <select id="fitExtraFood">${FOOD.FOODS.map(f => `<option value="${f.id}">${esc(f.name)} · ${esc(FOOD.stateLabel(f))}</option>`).join("")}</select>
          <input class="n" id="fitExtraG" type="number" min="1" max="1200" step="1" value="100" inputmode="decimal">
          <button class="btn sm" id="fitExtraAdd" type="button">记下</button>
        </div>
        ${extras.length ? extras.map((x, i) => { const f = FOOD.foodOf(x.id); const mac = FOOD.macrosOf(f, x.grams); return `<p class="fit-note">${esc(f ? f.name : x.id)} ${x.grams} g　${mac.kcal} kcal <button class="link" data-exdel="${i}" type="button">删除</button></p>`; }).join("") : `<p class="fit-note">加餐、饮料或没按配餐吃的食物可以记在这里。</p>`}
      </div>
      ${cards.map(c => `<div class="fit-card"><h3>${esc(c.title)}</h3><p>${esc(c.text)}</p></div>`).join("")}
      ${D.notes.map(n => `<p class="fit-note">${esc(n)}</p>`).join("")}
      <div class="fit-diet">${D.days.map(d => `<div class="d"><div class="hd"><span>${esc(d.day)}　${esc(d.parts)}</span><span>${esc(d.carbName)}</span></div>
        <div class="mac"><div><b>${d.kcal}</b><span>kcal</span></div><div><b>${d.carbG}</b><span>碳水 g</span></div><div><b>${d.protein}</b><span>蛋白 g</span></div><div><b>${d.fat}</b><span>脂肪 g</span></div></div>
        <p class="fit-note">${esc(d.peri)}</p></div>`).join("")}</div>
      <div class="fit-card" id="fitFoodLib"><h3>中式健身食材库</h3>
        <p class="fit-note">每 100 g 参考《中国食物成分表》常见标准值，并标明生重或熟重。手掌、拳头、勺子只作目测参考。</p>
        <input class="fit-quick" id="fitFoodQ" type="search" placeholder="搜索鸡胸、米饭、燕麦…" value="${esc(q)}">
        <div class="fit-chips" id="fitFoodCat">
          <button type="button" data-c="all" aria-pressed="${cat === "all"}">全部</button>
          ${FOOD.CATS.map(c => `<button type="button" data-c="${c.k}" aria-pressed="${cat === c.k}">${esc(c.name)}</button>`).join("")}
        </div>
        <div class="fit-lib">${foods.map(f => `<div class="fit-lib-item">
          <div class="hd"><b>${esc(f.name)}</b><span>${esc(FOOD.stateLabel(f))}</span></div>
          <div class="mac"><div><b>${f.kcal}</b><span>kcal</span></div><div><b>${f.p}</b><span>蛋白</span></div><div><b>${f.c}</b><span>碳水</span></div><div><b>${f.f}</b><span>脂肪</span></div></div>
          <p class="fit-note">${esc(f.hand && f.hand.text || "")}${f.note ? "　" + esc(f.note) : ""}</p>
        </div>`).join("") || `<p class="fit-note">没有匹配的食材。</p>`}</div>
      </div>`;
    $("fitAdj").oninput = () => { $("fitAdjN").textContent = $("fitAdj").value; };
    $("fitAdj").onchange = async () => { p.calorieAdjust = Number($("fitAdj").value); await saveFit(p); renderFit(); };
    $("fitKgSave").onclick = () => {
      const R = FOOD.logWeight(st, $("fitKgMorning").value, today);
      if (!R.ok) { toast(R.error); return; }
      saveFoodStore(R.store); toast("已记下今日晨重 " + R.kg + " kg"); renderFit();
    };
    $("fitCalApply").onclick = () => {
      if (!cal.ready || !cal.deltaKcal) { toast("目前不必调整热量"); return; }
      st = FOOD.applyCalibration(st, cal, today); saveFoodStore(st); toast("已应用到碳循环目标"); renderFit();
    };
    $("fitCalReset").onclick = () => { st = FOOD.restoreBaseline(st); saveFoodStore(st); toast("已还原为初始计划"); renderFit(); };
    box.querySelectorAll("#fitMode button").forEach(b => b.onclick = () => { st.mode = b.dataset.m; saveFoodStore(st); renderFit(); });
    box.querySelectorAll("button[data-swapmeal]").forEach(b => b.onclick = () => {
      const sel = box.querySelector(`select[data-meal="${b.dataset.swapmeal}"][data-role="${b.dataset.role}"]`);
      if (!sel) return;
      st.swaps = st.swaps || {}; st.swaps[today] = st.swaps[today] || {};
      st.swaps[today][b.dataset.swapmeal] = Object.assign({}, st.swaps[today][b.dataset.swapmeal], { [b.dataset.role]: sel.value });
      saveFoodStore(st); toast("已按目标克数重算份量"); renderFit();
    });
    box.querySelectorAll("button[data-eat]").forEach(b => b.onclick = () => {
      st.eaten = st.eaten || {}; st.eaten[today] = st.eaten[today] || {};
      st.eaten[today][b.dataset.eat] = !st.eaten[today][b.dataset.eat];
      saveFoodStore(st); renderFit();
    });
    $("fitExtraAdd").onclick = () => {
      const id = $("fitExtraFood").value, grams = Number($("fitExtraG").value);
      if (!FOOD.foodOf(id) || !(grams > 0)) { toast("请选择食材并填写克数"); return; }
      st.extras = st.extras || {}; st.extras[today] = (st.extras[today] || []).concat([{ id, grams }]);
      saveFoodStore(st); renderFit();
    };
    box.querySelectorAll("button[data-exdel]").forEach(b => b.onclick = () => {
      st.extras[today] = (st.extras[today] || []).filter((_, i) => i !== Number(b.dataset.exdel));
      saveFoodStore(st); renderFit();
    });
    $("fitFoodQ").onchange = () => { FIT.foodQ = $("fitFoodQ").value; renderFit(); };
    $("fitFoodQ").oninput = () => { FIT.foodQ = $("fitFoodQ").value; };
    $("fitFoodQ").onkeydown = e => { if (e.key === "Enter") { FIT.foodQ = $("fitFoodQ").value; renderFit(); } };
    box.querySelectorAll("#fitFoodCat button").forEach(b => b.onclick = () => { FIT.foodCat = b.dataset.c; renderFit(); });
  }
  function schemeReps(m) {
    const n = parseInt(String(m && m.reps || "8"), 10);
    return Number.isFinite(n) && n > 0 ? n : 8;
  }
  function draftOf(exId, p, move) {
    if (!FIT.draft[exId]) {
      const last = FITNESS.lastLoadOf(p, exId);
      FIT.draft[exId] = { kg: last.kg || 0, reps: last.reps || schemeReps(move), feel: "", parts: [], note: "", openRed: false };
    }
    return FIT.draft[exId];
  }
  function speechEngine() {
    try { return window.SpeechRecognition || window.webkitSpeechRecognition || null; } catch (e) { return null; }
  }
  function renderFitExec(box, a, p, head = "") {
    const W = FITNESS.weekPlan(p);
    if (!W.ok) { box.innerHTML = `${head}<div class="msg"><b>还不能执行</b><br>${W.errors.map(esc).join("<br>")}</div>`; return; }
    const today = todayStr();
    const day = W.days.find(d => d.date === today) || W.days.find(d => !d.rest) || W.days[0];
    const restCue = FIT.restCue ? `<p class="fit-note">${esc(FIT.restCue)}</p>` : "";
    const restCmp = FIT.compareNote ? `<p class="fit-note">${esc(FIT.compareNote)}</p>` : "";
    const restRelay = FIT.relay && FIT.relay.need ? `<div class="lift-card lift-relay" id="fitRelay"><p>${esc(FIT.relay.text)}</p><button class="btn go" type="button" id="fitRelayGo" style="width:100%;margin-top:8px">切到复查机位</button></div>` : "";
    const restHtml = `<div class="fit-rest" id="fitRest" ${FIT.restLeft > 0 ? "" : "hidden"}><div>组间休息</div><div class="n" id="fitRestN">${FIT.restLeft || 0}</div>
      ${restCue}${restCmp}${restRelay}
      <div class="adj"><button type="button" id="fitRestM">−15 秒</button><button type="button" id="fitRestP">＋15 秒</button><button type="button" id="fitRestSkip">跳过</button></div></div>`;
    if (!day || day.rest) {
      box.innerHTML = `${head}${restHtml}<p class="fit-note">今天是休息日。可以做轻松散步或拉伸。</p>`;
    } else {
      box.innerHTML = `${head}${restHtml}<p class="fit-note">${esc(day.day)}　${esc(day.parts)}。点 ✓ 即完成本组，重量默认上次记录。大复合动作组间默认 150 秒，小肌群 75 秒。框架散了就停组或降重。加重按一边 1.25 kg、合计 2.5 kg。</p>` +
        (day.main || []).map(m => {
          const d = draftOf(m.id, p, m);
          const done = (p.logs || []).filter(x => x.date === today && x.exId === m.id).length;
          return `<article class="fit-card" data-ex="${m.id}">
            ${window.MOVEPHOTOS ? MOVEPHOTOS.html(m.id, m.name) : ""}
            <h3>${esc(m.name)}</h3>
            <p>${esc(m.scheme)}　已完成 ${done}/${m.sets} 组</p>
            <div class="fit-kg"><button type="button" data-kg="${m.id}" data-d="-2.5">−2.5kg</button><span class="n" id="fitKg-${m.id}">${d.kg} kg × ${d.reps || "–"}</span><button type="button" data-kg="${m.id}" data-d="2.5">＋2.5kg</button></div>
            <p class="fit-note">停损红线：框架散了就停组或降重。下次加重合计 2.5 kg（一边 1.25 kg）。</p>
            <div class="fit-do"><button type="button" data-rep="${m.id}" data-d="-1">−1 次</button><button type="button" data-rep="${m.id}" data-d="1">＋1 次</button><button type="button" class="ok" data-done="${m.id}">✓ 完成本组</button></div>
            <div class="fit-feel">${[["green","绿 · 发力很准"],["yellow","黄 · 一般"],["red","红 · 没感觉或不适"]].map(([k, n]) => `<button type="button" data-feel="${m.id}" data-f="${k}" aria-pressed="${d.feel === k}">${n}</button>`).join("")}</div>
            <div class="fit-red" id="fitRed-${m.id}" ${d.feel === "red" || d.openRed ? "" : "hidden"}>
              <div class="fit-chips">${FITNESS.PARTS.map(part => `<button type="button" data-part="${m.id}" data-p="${part}" aria-pressed="${d.parts.includes(part)}">${part}</button>`).join("")}</div>
              <button type="button" class="fit-voice" data-voice="${m.id}">语音速记</button>
              <input class="fit-quick" data-quick="${m.id}" placeholder="也可直接打字：80公斤 8次 下背不适" value="${esc(d.note || "")}">
            </div>
            <button type="button" class="btn fit-detect" data-detect="${m.id}" style="width:100%;margin-top:8px">实时动作检测</button>
            <button type="button" class="btn" data-vid="${m.id}" style="width:100%;margin-top:8px">拍这一组视频自动计数</button>
          </article>`;
        }).join("");
    }
    const bindRest = () => {
      if ($("fitRestM")) $("fitRestM").onclick = () => { FIT.restLeft = Math.max(0, FIT.restLeft - 15); FIT.restTotal = Math.max(15, FIT.restTotal - 15); if ($("fitRestN")) $("fitRestN").textContent = FIT.restLeft; };
      if ($("fitRestP")) $("fitRestP").onclick = () => { FIT.restLeft += 15; FIT.restTotal += 15; if ($("fitRest")) $("fitRest").hidden = false; if ($("fitRestN")) $("fitRestN").textContent = FIT.restLeft; if (!FIT.restTick) startFitRest(FIT.restLeft); };
      if ($("fitRestSkip")) $("fitRestSkip").onclick = () => { stopFitRest(); if ($("fitRest")) $("fitRest").hidden = true; };
    };
    bindRest();
    if ($("fitRelayGo") && FIT.relay) $("fitRelayGo").onclick = () => openLift(FIT.relayEx || "", { athleteId: a.id, fromFit: true, view: FIT.relay.nextView });
    box.querySelectorAll("[data-detect]").forEach(b => b.onclick = () => openLift(b.dataset.detect, { athleteId: a.id, fromFit: true }));
    box.querySelectorAll("[data-kg]").forEach(b => b.onclick = () => {
      const d = draftOf(b.dataset.kg, p); d.kg = Math.max(0, Math.round((d.kg + Number(b.dataset.d)) * 2) / 2);
      const el = $("fitKg-" + b.dataset.kg); if (el) el.textContent = `${d.kg} kg × ${d.reps || "–"}`;
    });
    box.querySelectorAll("[data-rep]").forEach(b => b.onclick = () => {
      const d = draftOf(b.dataset.rep, p); d.reps = Math.max(0, (d.reps || 0) + Number(b.dataset.d));
      const el = $("fitKg-" + b.dataset.rep); if (el) el.textContent = `${d.kg} kg × ${d.reps || "–"}`;
    });
    box.querySelectorAll("[data-feel]").forEach(b => b.onclick = () => {
      const d = draftOf(b.dataset.feel, p); d.feel = b.dataset.f; d.openRed = d.feel === "red";
      renderFit();
    });
    box.querySelectorAll("[data-part]").forEach(b => b.onclick = () => {
      const d = draftOf(b.dataset.part, p);
      d.parts = d.parts.includes(b.dataset.p) ? d.parts.filter(x => x !== b.dataset.p) : d.parts.concat([b.dataset.p]);
      b.setAttribute("aria-pressed", d.parts.includes(b.dataset.p));
    });
    const applyText = (exId, text) => {
      const parsed = FITNESS.parseVoice(text);
      const d = draftOf(exId, p);
      if (parsed.kg != null) d.kg = parsed.kg;
      if (parsed.reps != null) d.reps = parsed.reps;
      if (parsed.parts.length) d.parts = [...new Set(d.parts.concat(parsed.parts))];
      if (parsed.feel) d.feel = parsed.feel;
      d.note = parsed.text; d.openRed = d.feel === "red" || parsed.discomfort;
    };
    box.querySelectorAll("[data-quick]").forEach(inp => inp.onchange = () => { applyText(inp.dataset.quick, inp.value); renderFit(); });
    box.querySelectorAll("[data-voice]").forEach(b => b.onclick = () => {
      const SR = speechEngine();
      if (!SR) {
        const inp = box.querySelector(`[data-quick="${b.dataset.voice}"]`);
        if (inp) { inp.hidden = false; inp.focus(); }
        toast("这台设备暂不支持语音，请用下面的快捷文本框");
        return;
      }
      try {
        const rec = new SR();
        rec.lang = "zh-CN"; rec.interimResults = false; rec.maxAlternatives = 1;
        rec.onresult = ev => {
          const text = ev.results && ev.results[0] && ev.results[0][0] && ev.results[0][0].transcript || "";
          applyText(b.dataset.voice, text); toast(text ? "已记下：" + text : "没有听清，请再试一次"); renderFit();
        };
        rec.onerror = () => { toast("语音没听清，请改用快捷文本框"); const inp = box.querySelector(`[data-quick="${b.dataset.voice}"]`); if (inp) inp.focus(); };
        rec.start(); toast("请说重量、次数或哪里不适");
      } catch (e) { toast("语音启动失败，请改用快捷文本框"); }
    });
    box.querySelectorAll("[data-done]").forEach(b => b.onclick = async () => {
      const m = (day.main || []).find(x => x.id === b.dataset.done); if (!m) return;
      const d = draftOf(m.id, p);
      const done = (p.logs || []).filter(x => x.date === today && x.exId === m.id).length;
      const R = FITNESS.applyCheckin(p, { date: today, exId: m.id, name: m.name, set: done + 1, kg: d.kg, reps: d.reps, feel: d.feel, parts: d.parts, note: d.note });
      if (!R.ok) { toast(R.error || "打卡失败"); return; }
      FIT.win = (R.progress && R.progress.notes || []).join("；");
      await saveFit(R.profile);
      const pref = (p.restPref && p.restPref[m.id]) || m.rest || FITNESS.restSeconds(FITNESS.byEx(m.id));
      startFitRest(pref);
      toast("已完成本组");
      renderFit();
    });
    box.querySelectorAll("[data-vid]").forEach(b => b.onclick = () => startNew("general", { sportId: "hypertrophy", techId: b.dataset.vid, athleteId: a.id }));
    demoBind(box);
  }
  function renderFitFile(box, a, p, head = "") {
    const pack = FITNESS.evidencePack(p, a);
    const trig = pack.triggers;
    box.innerHTML = `${head}<div class="fit-card"><h3>个人解剖代偿档案</h3>
      <p>${trig.triggered ? "当前有异常信号，建议把证据包发给真人教练或用于深度排查。" : "目前没有触发停滞、连续标红或关节反复不适。仍可导出档案备查。"}</p>
      <textarea class="fit-pack" id="fitPack" readonly>${esc(pack.text)}</textarea>
      <button class="btn go" id="fitCopy" style="width:100%;margin-top:8px">一键复制会诊证据包</button>
    </div>
    <h3 class="sec">验证实验结论</h3>
    <p class="fit-note">例如：改相扑硬拉两周后下背不适是否下降。只记训练观察，不作医疗结论。</p>
    <input class="fit-quick" id="fitExp" placeholder="写下这次验证看到了什么">
    <button class="btn" id="fitExpSave" style="width:100%;margin-top:8px">记下结论</button>
    ${(p.experiments || []).slice().reverse().map(x => `<p class="fit-note">${esc(x.date)}　${esc(x.text)}</p>`).join("")}`;
    $("fitCopy").onclick = async () => {
      const text = pack.text;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(text);
        else { $("fitPack").focus(); $("fitPack").select(); document.execCommand("copy"); }
        toast("证据包已复制");
      } catch (e) {
        try { $("fitPack").focus(); $("fitPack").select(); document.execCommand("copy"); toast("证据包已复制"); }
        catch (e2) { toast("请长按文本手动复制"); }
      }
    };
    $("fitExpSave").onclick = async () => {
      const next = FITNESS.addExperiment(p, $("fitExp").value);
      await saveFit(next); toast("已记下验证结论"); renderFit();
    };
  }
  $("fitAthlete").onchange = async () => {
    if ($("fitAthlete").value === "__new") {
      const a = { id: "a" + Date.now(), name: "健身学员", sex: "男", sessionsPerWeek: 4, tests: [], wellness: [], sport: "hypertrophy", created: new Date().toISOString(), fitness: FITNESS.defaultProfile() };
      a.fitness.planStart = todayStr();
      await dbPut("athletes", a); return openFit(a.id);
    }
    FIT.id = $("fitAthlete").value; localStorage.setItem("cm_lastAthlete", FIT.id); renderFit();
  };
  if ($("goFit")) $("goFit").onclick = () => openFit();

  // ---------------- 知识库 ----------------
  let kbTab = "loop";
  function openKb(tab, pid) {
    if (!window.KB) return;
    kbTab = tab || kbTab;
    renderKb(pid);
    show("kb");
    if (pid) { const el = document.getElementById("kbp-" + pid); if (el) { el.open = true; setTimeout(() => el.scrollIntoView({ behavior: "smooth", block: "start" }), 50); } }
  }
  function refText(id) { const r = (window.COACH && COACH.REFS[id]) || KB.EXTRA_REFS[id]; return r ? `${esc(r.t)}${r.doi ? ` <span>doi:${esc(r.doi)}</span>` : ""}` : esc(id); }
  function renderKb() {
    document.querySelectorAll("#kbTabs button").forEach(b => { b.setAttribute("aria-pressed", b.dataset.k === kbTab); b.onclick = () => { kbTab = b.dataset.k; renderKb(); }; });
    const box = $("kbBody");
    if (kbTab === "loop") {
      box.innerHTML = `<p class="lead" style="margin-top:14px">每一次训练都是一个闭环：先弄清成绩由什么决定，再测量、诊断、开处方、改动作，最后复测，回到起点。</p>` +
        KB.LOOP.map((s, i) => `<div class="kb-step"><div class="no">${i + 1}</div><div><h3>${esc(s.name)}</h3><p class="q">${esc(s.q)}</p><ul>${s.steps.map(x => `<li>${esc(x)}</li>`).join("")}</ul><div class="app">在 App 里：${esc(s.app)}</div></div></div>`).join("");
    } else if (kbTab === "principles") {
      const techOf = pid => (window.SPORTLIB ? SPORTLIB.SPORTS.flatMap(s => s.techniques.filter(t => (t.principles || []).includes(pid)).map(t => ({ s, t }))) : []);
      const drillOf = pid => (window.LIVE ? LIVE.DRILLS.filter(d => d.principles.includes(pid)) : []);
      box.innerHTML = KB.DOMAINS.map(d => `<h3 class="kb-dom">${esc(d.name)}<small>${esc(d.q)}</small></h3>` + KB.PRINCIPLES.filter(p => p.domain === d.id).map(p => {
        const ts = techOf(p.id), ds = drillOf(p.id);
        return `<details class="kb-p" id="kbp-${p.id}"><summary><b>${esc(p.name)}</b><span>${esc(p.rule)}</span></summary>
          <div>${p.level.map(l => `<span class="kb-lv ${l === "debate" ? "debate" : ""}">${esc(KB.LEVELS[l])}</span>`).join("")}</div>
          <h4>为什么</h4><p>${esc(p.why)}</p>
          <h4>在哪里体现</h4><ul>${p.seen.map(x => `<li>${esc(x)}</li>`).join("")}</ul>
          <h4>怎么测</h4><ul>${p.measure.map(x => `<li>${esc(x)}</li>`).join("")}</ul>
          <h4>适用边界</h4><p class="limits">${esc(p.limits)}</p>
          ${p.refs.length ? `<h4>文献</h4>${p.refs.map(r => `<p class="kb-ref">${refText(r)}</p>`).join("")}` : ""}
          ${ts.length || ds.length ? `<h4>相关技术与练习</h4><div class="pchips">${ts.map(({ s, t }) => `<button data-sport="${s.id}">${esc(s.name)}·${esc(t.name)}</button>`).join("")}${ds.map(x => `<button data-drill="${x.id}">实时·${esc(x.name)}</button>`).join("")}</div>` : ""}
        </details>`;
      }).join("")).join("");
      box.querySelectorAll("button[data-sport]").forEach(b => b.onclick = () => openSport(b.dataset.sport));
      box.querySelectorAll("button[data-drill]").forEach(b => b.onclick = () => openLive(b.dataset.drill));
    } else if (kbTab === "brain" && window.BRAIN) {
      // 大脑的推理规则全部公开：现象 → 可能原因（先验比例）→ 用什么证据区分 → 原理
      const discText = d => typeof d.text === "function" ? "（根据测试数据）" : d.text;
      box.innerHTML = `<p class="lead" style="margin-top:14px">大脑像医生看病一样做“鉴别诊断”：一个现象列出几种可能原因，再用测试、视频和实时捕捉的数据证实或排除。下面是全部规则；比例是经验先验，需教练校准。教练“不认同”的结论不会进入推理。</p>` +
        Object.entries(BRAIN.RULES).map(([id, R]) => `<details class="kb-p"><summary><b>${esc(R.label)}</b><span>${esc(id)}　可能原因：${R.causes.map(c => `${esc(BRAIN.CAPS[c.cap].name)} ${Math.round(c.w * 100)}%`).join("　")}</span></summary>
          <h4>可能原因</h4><ul>${R.causes.map(c => `<li>${esc(BRAIN.CAPS[c.cap].name)}：${esc(c.why)}</li>`).join("")}</ul>
          ${(R.disc || []).length ? `<h4>用什么证据区分</h4><ul>${R.disc.map(d => `<li>${esc(BRAIN.CAPS[d.cap].name)} × ${d.factor}：${esc(discText(d))}</li>`).join("")}</ul>` : ""}
          ${R.safety ? `<h4>安全</h4><p class="limits">${esc(R.safety)}</p>` : ""}
          ${principleChips(R.principles)}</details>`).join("");
      bindPrinciples(box);
    } else if (kbTab === "measure") {
      const M = KB.MEASURES;
      box.innerHTML = `<p class="lead" style="margin-top:14px">同一个指标，用不同方法测，可靠程度不同。✓ 可靠　～ 有条件　✗ 不可靠</p>
        <div class="tablewrap"><table class="kb-table"><tr><th>指标</th>${M.cols.map(c => `<th>${esc(c)}</th>`).join("")}</tr>
        ${M.rows.map(r => `<tr><td>${esc(r.name)}${r.note ? `<div class="note">${esc(r.note)}</div>` : ""}</td>${r.v.map(v => `<td class="c">${v}</td>`).join("")}</tr>`).join("")}</table></div>`;
    } else {
      box.innerHTML = `<p class="lead" style="margin-top:14px">常见说法的正反两面，以及本系统的做法。</p>` + KB.DEBATES.map(d => `<div class="kb-deb"><h3>${esc(d.q)}</h3>
        <p><b>正方</b>${esc(d.pro)}</p><p><b>反方</b>${esc(d.con)}</p><p class="ours"><b>我们的做法</b>${esc(d.ours)}</p>
        ${d.refs.map(r => `<p class="kb-ref">${refText(r)}</p>`).join("")}</div>`).join("");
    }
  }
  if ($("goKb")) $("goKb").onclick = () => openKb("loop");
  // 结果页：技术要点检查（教练逐条判断）+ 常见错误对照
  function renderChecklist() {
    const box = $("checkBox");
    const t = S.sportId && window.SPORTLIB ? SPORTLIB.tech(S.sportId, S.techId) : null;
    if (!t) { box.innerHTML = ""; return; }
    S.checks = S.checks || {};
    const opts = [["ok", "达标"], ["fix", "待改进"]];
    box.innerHTML = `<h3 class="sec">技术要点检查</h3><p class="lead" style="margin-top:-4px">一边逐帧回放，一边逐条判断。结果会随记录保存。</p>
      <div class="checks">${t.keyPoints.map((k, i) => `<div class="ck"><p>${esc(k)}</p><div class="verdict">${opts.map(([v, l]) => `<button data-i="${i}" data-v="${v}" aria-pressed="${S.checks[i] === v}">${l}</button>`).join("")}</div></div>`).join("")}</div>
      <h3 class="sec">常见错误对照</h3>${t.errors.map(er => `<details class="errd"><summary>${esc(er.error)}</summary>${errorRows(er)}</details>`).join("")}`;
    box.querySelectorAll(".ck button").forEach(b => b.onclick = () => { const i = b.dataset.i; S.checks[i] = S.checks[i] === b.dataset.v ? "" : b.dataset.v; renderChecklist(); });
  }

  // ---------------- 首页工作台 ----------------
  const HERO = {
    sprint: { title: "SPRINT", eyebrow: "第一章　速度", issue: "Chapter I · The Anatomy of Speed", story: "看清每一次触地", line: "慢动作逐帧看技术", go: "分析短跑视频", action: "sprint" },
    lift: { title: "POWER", eyebrow: "第二章　力量", issue: "Chapter II · The Path of the Bar", story: "看清杠铃轨迹", line: "侧面慢动作看发力", go: "分析举重视频", action: "clean" },
  };
  function setText(id, text) { const el = $(id); if (el) el.textContent = text; }
  function setWorld(w) {
    const H = HERO[w] || HERO.sprint;
    document.querySelectorAll(".mnav button[data-w]").forEach(b => b.setAttribute("aria-pressed", b.dataset.w === w));
    setText("heroTitle", H.title); setText("heroLine", H.line); setText("heroEyebrow", H.eyebrow);
    setText("heroIssue", H.issue); setText("heroStory", H.story);
    const go = $("heroGo");
    if (go) {
      go.dataset.action = H.action;
      const label = $("heroGoLabel");
      if (label) label.textContent = H.go; else if (!go.querySelector("h2")) go.textContent = H.go;
    }
    try { localStorage.setItem("cm_world", w); } catch (e) { /* 忽略 */ }
  }
  let videoUrlP = null;   // 开屏视频 blob 地址（见 videoUrl）
  // 开场：本次打开第一次先播实拍开屏，之后直接进工作台
  {
    const hero = $("hero");
    let seen = false; try { seen = sessionStorage.getItem("cm_intro") === "1"; sessionStorage.setItem("cm_intro", "1"); } catch (e) { /* 忽略 */ }
    const reveal = () => { if (hero) hero.classList.remove("intro"); };
    const reduced = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    const importingHr = /(?:\?|&|#)import_hr(?:=|&|$|\?)/.test(location.search + location.hash);
    const opening = !seen && !reduced && !importingHr;   // 快捷指令导入时跳过开屏，直接确认写入
    const openingBox = $("opening");
    if (opening) playOpening(() => { reveal(); playHeroVid(); });
    else {
      if (openingBox) { openingBox.hidden = true; openingBox.classList.remove("out", "still"); }
      document.documentElement.classList.remove("cm-opening", "cm-opening-out");
      document.documentElement.classList.add("cm-skip-opening");
      playHeroVid(); setTimeout(reveal, 300);
    }
  }
  // 首页封面视频已去掉；若旧节点还在则离开首页时暂停
  function playHeroVid() {
    const v = $("heroVid"); if (!v) return;
    videoUrl().then(u => { if (v.src !== u) v.src = u; return startVid(v); }).catch(() => {});
  }
  document.addEventListener("visibilitychange", () => { const v = $("heroVid"); if (v && document.hidden) v.pause(); else if (v && $("v-home") && $("v-home").classList.contains("on")) playHeroVid(); });
  const heroBox = $("hero");
  if (heroBox) heroBox.addEventListener("click", () => { const v = $("heroVid"); if (v && v.paused) playHeroVid(); });
  // 视频先整段下载成 blob 再播放：Safari 播放 Service Worker 返回的视频经常失败，blob 地址最稳，离线也能播
  function videoUrl() {
    if (!videoUrlP) videoUrlP = fetch("img/opening.mp4").then(r => { if (!r.ok) throw new Error("视频 " + r.status); return r.blob(); })
      .then(b => URL.createObjectURL(b.type === "video/mp4" ? b : new Blob([b], { type: "video/mp4" })))
      .catch(e => { videoUrlP = null; throw e; });
    return videoUrlP;
  }
  function startVid(v) { v.muted = true; v.playsInline = true; const p = v.play(); return p && p.then ? p : Promise.resolve(); }
  // 开屏视频：实拍 + 大号衬线标题。约 1.4 秒后自动进入首页；点屏幕、“开始训练”或“跳过”立刻进入。
  // 视频没到或不能自动播放（低电量模式等）时先静帧，同样按时进入。
  function playOpening(done) {
    const box = $("opening"), vid = $("openVid"), prog = $("openProg");
    let closed = false, playing = false, raf = 0, stillTimer = 0, autoTimer = 0;
    const close = () => {
      if (closed) return; closed = true; cancelAnimationFrame(raf); clearTimeout(stillTimer); clearTimeout(autoTimer);
      box.classList.add("out");
      document.documentElement.classList.add("cm-opening-out");
      done();
      setTimeout(() => {
        box.hidden = true; box.classList.remove("out", "still");
        document.documentElement.classList.remove("cm-opening", "cm-opening-out");
        document.documentElement.classList.add("cm-skip-opening");
        try { vid.pause(); } catch (e) { /* 忽略 */ }
      }, 400);
    };
    const tick = () => { if (vid.duration) prog.style.transform = `scaleX(${Math.min(1, vid.currentTime / Math.max(vid.duration, 1.4))})`; raf = requestAnimationFrame(tick); };
    const still = () => {
      if (closed || playing || box.classList.contains("still")) return;
      box.classList.add("still"); prog.style.transition = "transform 1.2s linear"; requestAnimationFrame(() => { prog.style.transform = "scaleX(1)"; });
    };
    const go = () => {
      if (closed || playing) return;
      videoUrl().then(u => {
        if (closed) return;
        if (vid.src !== u) vid.src = u;
        return startVid(vid).then(() => {
          if (closed) return;
          playing = true; clearTimeout(stillTimer); box.classList.remove("still"); prog.style.transition = "none"; raf = requestAnimationFrame(tick);
        });
      }).catch(still);
    };
    document.documentElement.classList.add("cm-opening");
    document.documentElement.classList.remove("cm-skip-opening", "cm-opening-out");
    box.hidden = false;
    $("openGo").onclick = e => { e.stopPropagation(); close(); };
    $("openSkip").onclick = e => { e.stopPropagation(); close(); };
    box.onclick = close;
    vid.onended = close;
    go();
    stillTimer = setTimeout(() => { if (!playing) still(); }, 700);
    autoTimer = setTimeout(close, 1400);
  }
  document.querySelectorAll(".mnav button[data-w]").forEach(b => b.onclick = () => setWorld(b.dataset.w));
  document.querySelectorAll(".mnav a").forEach(l => l.onclick = e => { e.preventDefault(); const t = document.querySelector(l.getAttribute("href")); if (t) t.scrollIntoView({ behavior: "smooth", block: "start" }); });
  if ($("heroGo")) $("heroGo").onclick = () => startNew($("heroGo").dataset.action);
  if ($("goFitNav")) $("goFitNav").onclick = () => openFit();
  setWorld((() => { try { return localStorage.getItem("cm_world") || "sprint"; } catch (e) { return "sprint"; } })());

  // ---------------- 启动 ----------------
  if (!window.CM_PREVIEW && "serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
  // 离线包：首次联网打开后，在后台把模型和运算库逐个存进单独的缓存（与 sw.js 的 OFFLINE 同名）。
  // 每个文件独立下载、校验，一个失败不影响其他；没下完的下次打开再试。只存 App 实际加载的文件（目前是 SIMD 版运算库）。
  async function cacheOfflinePack() {
    if (window.CM_PREVIEW || !("caches" in window) || location.protocol !== "https:") return;
    const files = [
      ["pose_landmarker_full.task", b => safeZipCheck(b.buffer).ok],
      ["vision_wasm_internal.wasm", b => b[0] === 0 && b[1] === 0x61 && b[2] === 0x73 && b[3] === 0x6d],
      ["vision_wasm_internal.js", b => b.length > 50000],
      ["vision_bundle.mjs", b => b.length > 50000],
      ["mp4box.all.min.js", b => b.length > 50000],
    ];
    try {
      const cache = await caches.open("coachmind-offline-v1");
      const todo = [];
      for (const [f, ok] of files) { const u = new URL(f, location.href).href; if (!(await cache.match(u))) todo.push([u, ok]); }
      if (!todo.length) return;
      if (navigator.onLine === false) return;
      toast("正在下载离线包，约 19 MB", 3000);
      const res = await Promise.all(todo.map(async ([u, ok]) => {
        try {
          const r = await fetch(u, { cache: "no-cache" });
          if (!r.ok) return false;
          const buf = await r.clone().arrayBuffer();
          if (!ok(new Uint8Array(buf))) return false;
          await cache.put(u, r);
          return true;
        } catch (e) { return false; }
      }));
      if (res.every(Boolean)) toast("离线包已就绪，没网也能分析");
      else toast(`离线包还差 ${res.filter(x => !x).length} 个文件，下次打开时会继续下载`, 3000);
    } catch (e) { /* 存储空间不足等：只影响离线分析，下次再试 */ }
  }
  // ---------------- 举铁实时检测（v2.9） ----------------
  const LIFT_BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]];
  function liftSpeak(text) {
    if (!LF.voice || !text || !("speechSynthesis" in window)) return;
    try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = "zh-CN"; u.rate = 1.05; speechSynthesis.speak(u); } catch (e) { /* 忽略 */ }
  }
  function liftPhaseText(phase) {
    return { wait: "等待入框", hold: "准备姿态，保持稳定", capture: "捕捉中", settle: "本组结算" }[phase] || phase;
  }
  function drawLift(cv, lm) {
    const g = cv.getContext("2d");
    g.clearRect(0, 0, cv.width, cv.height);
    if (!lm) return;
    const lw = Math.max(3, cv.width / 240);
    g.lineCap = "round"; g.lineWidth = lw; g.strokeStyle = "rgba(242,237,228,0.9)";
    LIFT_BONES.forEach(([a, b]) => {
      const p = lm[a], q = lm[b];
      if (!p || !q || (p[2] != null && p[2] < 0.45) || (q[2] != null && q[2] < 0.45)) return;
      g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke();
    });
    g.fillStyle = "#E7A183";
    [11, 12, 13, 14, 23, 24, 25, 26].forEach(i => { const p = lm[i]; if (p) { g.beginPath(); g.arc(p[0], p[1], lw * 1.3, 0, Math.PI * 2); g.fill(); } });
  }
  function renderLiftSetup() {
    const cfg = window.LIFT && LIFT.configOf(LF.exId);
    if (!cfg) { $("liftLead").textContent = "这个动作还没有检测配置。"; return; }
    $("liftTitle").textContent = cfg.name;
    $("liftLead").textContent = `${cfg.patternName}　主推荐${LIFT.viewName(cfg.primaryView)}，复查${LIFT.viewName(cfg.secondaryView)}。监测：${cfg.metrics.join("、")}。`;
    $("liftSetup").textContent = `当前机位：${LIFT.viewName(LF.view || cfg.primaryView)}。点一次开始后走到器械位置，入框并保持准备姿态约 1.5 秒会自动开始；停顿约 4 秒或离开画面后自动结算。每组最多语音纠正 1–2 句。`;
    const M = window.MOVES && MOVES.byId(LF.exId);
    setCamFrame($("liftFrame"), (M && M.view) || cfg.primaryView, (M && M.viewName) || LIFT.viewName(LF.view || cfg.primaryView));
  }
  async function openLift(exId, opts = {}) {
    if (!window.LIFT) { toast("检测模块未加载"); return; }
    const cfg = LIFT.configOf(exId);
    if (!cfg) { toast("这个动作暂不能检测"); return; }
    LF.exId = exId; LF.view = opts.view || cfg.primaryView; LF.athleteId = opts.athleteId || FIT.id || null;
    LF.fromFit = !!opts.fromFit; LF.feel = ""; LF.result = null; LF.compare = null; LF.relay = null;
    $("liftAfter").innerHTML = "";
    $("liftIdle").hidden = false; $("liftIdle").textContent = "点“开始检测”打开摄像头并解锁语音";
    $("liftHud").hidden = true; $("liftPhase").hidden = true;
    $("liftStart").textContent = "开始检测";
    renderLiftSetup();
    show("lift");
  }
  async function startLift() {
    if (LF.running) return stopLift(true);
    if (!window.LIFT) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast("这个浏览器不能使用摄像头，请用 Safari 打开，或上传测试视频"); return; }
    if (LF.voice && "speechSynthesis" in window) { try { speechSynthesis.speak(new SpeechSynthesisUtterance("")); } catch (e) { /* 忽略 */ } }
    const idle = $("liftIdle"); idle.hidden = false; $("liftStart").disabled = true;
    let lm;
    try { lm = await getLandmarker(t => { idle.textContent = t + "…"; }); }
    catch (e) { idle.textContent = "识别程序没有准备好：" + errText(e); $("liftStart").disabled = false; return; }
    idle.textContent = "正在打开摄像头…";
    try {
      LF.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: LF.facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
    } catch (e) {
      idle.textContent = e && e.name === "NotAllowedError" ? "没有摄像头权限：请在设置里允许相机，或改用上传测试视频。" : "打不开摄像头：" + errText(e);
      $("liftStart").disabled = false; return;
    }
    const cam = $("liftCam");
    cam.srcObject = LF.stream; cam.muted = true; cam.playsInline = true;
    try { await cam.play(); } catch (e) { /* 部分浏览器会拒绝 play，画面仍可能出来 */ }
    idle.hidden = true; $("liftHud").hidden = false; $("liftPhase").hidden = false;
    $("liftStart").disabled = false; $("liftStart").textContent = "结束";
    LF.session = LIFT.Session(LF.exId, { view: LF.view });
    LF.running = true; LF.t0 = performance.now();
    const step = () => {
      if (!LF.running) return;
      liftFrame(lm, cam);
      if (cam.requestVideoFrameCallback) LF.vfc = cam.requestVideoFrameCallback(step); else LF.raf = requestAnimationFrame(step);
    };
    step();
  }
  function liftFrame(lm, cam) {
    const W = cam.videoWidth, H = cam.videoHeight;
    if (!W || !H || cam.readyState < 2) return;
    const cv = $("liftCanvas"); if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const now = performance.now(), t = (now - LF.t0) / 1000;
    const ts = Math.max(lmClock + 1, Math.round(now)); lmClock = ts;
    let frame = null;
    try {
      const r = lm.detectForVideo(cam, ts);
      const inView = p => p.x > -0.02 && p.x < 1.02 && p.y > -0.02 && p.y < 1.02;
      const cands = (r.landmarks || []).map(l => l.map(p => [p.x * W, p.y * H, inView(p) ? (p.visibility == null ? 1 : p.visibility) : 0]));
      const hgt = f => { const ys = f.map(p => p[1]); return Math.max(...ys) - Math.min(...ys); };
      let bestI = -1;
      if (cands.length) { bestI = 0; cands.forEach((f, i) => { if (hgt(f) > hgt(cands[bestI])) bestI = i; }); frame = cands[bestI]; }
      if (frame && window.MOVES) frame = MOVES.filterVisibility(frame).frame;
      const packW = w => w ? w.map(p => [p.x, p.y, p.visibility == null ? 1 : p.visibility, p.z]) : null;
      LF.world = bestI >= 0 && r.worldLandmarks && r.worldLandmarks[bestI] ? packW(r.worldLandmarks[bestI]) : null;
      if (LF.world && window.MOVES) LF.world = MOVES.filterVisibility(LF.world).frame;
    } catch (e) { return; }
    if (!LF.smoother && window.MOVES) LF.smoother = MOVES.Smoother({ explosive: true });
    const sm = frame && LF.smoother ? LF.smoother.push(frame, t) : frame;
    LF.lastLm = sm;
    const st = LF.session.push(sm, t);
    drawLift(cv, sm);
    $("liftReps").textContent = String(st.reps || 0);
    $("liftPhase").textContent = liftPhaseText(st.phase);
    const hud = (st.hud && st.hud.length) ? st.hud.map(row => `${row[0]} ${row[1]}`).join("　") : "";
    $("liftMetric").textContent = st.stopHint ? "建议止步" : (st.faults && st.faults.length ? st.faults[st.faults.length - 1].cue : hud);
    (st.speak || []).forEach(liftSpeak);
    if (st.phase === "settle") finishLift(st);
  }
  function finishLift(st) {
    const result = LF.session ? LF.session.result() : st;
    LF.result = result;
    stopLift(false);
    const cfg = LIFT.configOf(LF.exId);
    const date = todayStr();
    const prev = LIFT.setsOf(LF.athleteId, LF.exId, date);
    const rec = {
      date, exId: LF.exId, name: cfg && cfg.name, view: LF.view, reps: result.reps,
      stability: result.stability, symmetry: result.symmetry, rom: result.rom,
      stopAt: result.stopAt, faults: (result.faults || []).map(f => f.key),
    };
    LIFT.rememberSet(LF.athleteId, rec);
    const sets = LIFT.setsOf(LF.athleteId, LF.exId, date);
    LF.compare = sets.length >= 2 ? LIFT.compareSets(sets[sets.length - 2], sets[sets.length - 1]) : null;
    LF.relay = LIFT.relayOf({ cfg, view: LF.view, result, feel: LF.feel });
    renderLiftAfter(result, cfg);
  }
  function renderLiftAfter(result, cfg) {
    const cmp = LF.compare && LF.compare.ok ? LF.compare.notes.map(esc).join("<br>") : (result.reps ? "这是今天该动作的第 1 组。组间可按下面的 30 秒微调做准备。" : "这一组没有数到有效次数。");
    const relay = LF.relay && LF.relay.need ? `<div class="lift-card lift-relay" id="liftRelay"><h3>接力排查</h3><p>${esc(LF.relay.text)}</p><button class="btn go" type="button" id="liftRelayGo" style="width:100%;margin-top:8px">切到复查机位</button></div>` : "";
    $("liftAfter").innerHTML = `
      <div class="lift-card"><h3>本组结算</h3>
        <p>完成 ${result.reps || 0} 次　稳定度 ${result.stability ?? "–"}　对称性 ${result.symmetry ?? "–"}　行程 ${result.rom ?? "–"}</p>
        ${result.stopAt ? `<p>建议止步次数：第 ${result.stopAt} 次。核心开始代偿，这次做完就收。</p>` : ""}
        <p>${cmp}</p>
        <p>${esc(cfg && cfg.restCue || "")}</p>
        <div class="lift-feel">${[["green", "发力很准"], ["yellow", "发力不对"], ["red", "没泵感或不适"]].map(([k, n]) => `<button type="button" data-lf="${k}" aria-pressed="${LF.feel === k}">${n}</button>`).join("")}</div>
      </div>
      ${relay}
      <div class="lift-card"><h3>动作体检卡</h3>
        <canvas class="lift-preview" id="liftCard" width="720" height="1280"></canvas>
        <button class="btn go" type="button" id="liftExport" style="width:100%;margin-top:8px">下载保存体检卡</button>
      </div>
      ${LF.fromFit ? `<button class="btn" type="button" id="liftBackFit" style="width:100%;margin-top:8px">回到课表执行</button>` : ""}`;
    paintLiftCard();
    $("liftAfter").querySelectorAll("[data-lf]").forEach(b => b.onclick = () => {
      LF.feel = b.dataset.lf;
      LF.relay = LIFT.relayOf({ cfg, view: LF.view, result: LF.result, feel: LF.feel });
      FIT.relay = LF.relay; FIT.relayEx = LF.exId;
      renderLiftAfter(LF.result, cfg);
    });
    if ($("liftRelayGo")) $("liftRelayGo").onclick = () => openLift(LF.exId, { athleteId: LF.athleteId, fromFit: LF.fromFit, view: LF.relay.nextView });
    if ($("liftExport")) $("liftExport").onclick = exportLiftCard;
    if ($("liftBackFit")) $("liftBackFit").onclick = () => {
      FIT.restCue = cfg && cfg.restCue || "";
      FIT.compareNote = LF.compare && LF.compare.notes ? LF.compare.notes.join("；") : "";
      FIT.relay = LF.relay; FIT.relayEx = LF.exId;
      FIT.pane = "exec"; openFit(LF.athleteId);
    };
  }
  function paintLiftCard() {
    const cv = $("liftCard"); if (!cv || !window.LIFT) return;
    const cfg = LIFT.configOf(LF.exId) || {};
    const spec = LIFT.cardSpec({
      cfg, exId: LF.exId, name: cfg.name, date: todayStr(),
      primaryView: cfg.primaryView, secondaryView: cfg.secondaryView,
      primaryNote: LF.result ? `完成 ${LF.result.reps} 次，稳定度 ${LF.result.stability}，对称性 ${LF.result.symmetry}` : "",
      secondaryNote: LF.relay && LF.relay.need ? LF.relay.text : "本组未触发复查",
      compare: LF.compare, nextCue: cfg.restCue, stopAt: LF.result && LF.result.stopAt, relay: LF.relay,
    });
    const g = cv.getContext("2d");
    g.fillStyle = "#111111"; g.fillRect(0, 0, cv.width, cv.height);
    const wrap = (text, x, y, maxW, lh) => {
      const s = String(text || "");
      let line = "", yy = y;
      for (const ch of s) {
        const next = line + ch;
        if (g.measureText(next).width > maxW && line) { g.fillText(line, x, yy); line = ch; yy += lh; }
        else line = next;
      }
      if (line) { g.fillText(line, x, yy); yy += lh; }
      return yy;
    };
    g.fillStyle = "#E7A183"; g.font = "28px serif"; g.fillText("知练 · 动作体检卡", 40, 70);
    g.fillStyle = "#F5F2EB"; g.font = "42px serif"; g.fillText(spec.name || "", 40, 130);
    g.font = "22px sans-serif"; g.fillStyle = "rgba(245,242,235,0.62)"; g.fillText(spec.date, 40, 168);
    g.fillStyle = "#F5F2EB"; g.font = "24px sans-serif";
    const lines = [
      `主视角 ${spec.primaryView}　${spec.primaryNote}`,
      `复查视角 ${spec.secondaryView}　${spec.secondaryNote}`,
      spec.stopAt ? `建议止步次数：第 ${spec.stopAt} 次` : "本组未见连续代偿喊停",
      ...(spec.compare && spec.compare.notes ? spec.compare.notes : ["尚无组间对比"]),
      "下组修正：" + (spec.nextCue || ""),
      "2D 实时检测只作训练参考，需教练审核。",
    ];
    let y = 220;
    lines.forEach(t => { y = wrap(t, 40, y, 640, 36) + 10; });
    if (LF.lastLm) {
      const box = { x: 40, y: Math.min(y + 16, 900), w: 640, h: 320 };
      g.fillStyle = "#131313"; g.fillRect(box.x, box.y, box.w, box.h);
      const lm = LF.lastLm;
      const xs = lm.filter(Boolean).map(p => p[0]), ys = lm.filter(Boolean).map(p => p[1]);
      if (xs.length) {
        const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
        const sc = Math.min(box.w / Math.max(1, maxX - minX), box.h / Math.max(1, maxY - minY)) * 0.8;
        const ox = box.x + box.w / 2 - (minX + maxX) / 2 * sc, oy = box.y + box.h / 2 - (minY + maxY) / 2 * sc;
        g.strokeStyle = "#E7A183"; g.lineWidth = 3;
        LIFT_BONES.forEach(([a, b]) => {
          if (!lm[a] || !lm[b]) return;
          g.beginPath(); g.moveTo(lm[a][0] * sc + ox, lm[a][1] * sc + oy); g.lineTo(lm[b][0] * sc + ox, lm[b][1] * sc + oy); g.stroke();
        });
      }
    }
  }
  function exportLiftCard() {
    paintLiftCard();
    const cv = $("liftCard"); if (!cv) return;
    try {
      const a = document.createElement("a");
      a.download = `coachmind-${LF.exId || "lift"}-${todayStr()}.png`;
      a.href = cv.toDataURL("image/png");
      a.click();
      toast("体检卡已开始下载");
    } catch (e) { toast("这台设备暂不能直接下载，请长按预览图保存"); }
  }
  function stopLift(showSum) {
    const was = LF.running;
    LF.running = false;
    const cam = $("liftCam");
    if (LF.vfc && cam && cam.cancelVideoFrameCallback) cam.cancelVideoFrameCallback(LF.vfc);
    cancelAnimationFrame(LF.raf);
    if (LF.stream) { LF.stream.getTracks().forEach(tr => tr.stop()); LF.stream = null; }
    if (cam) cam.srcObject = null;
    if ($("liftStart")) { $("liftStart").textContent = "开始检测"; $("liftStart").disabled = false; }
    if ($("liftHud")) $("liftHud").hidden = true;
    if ($("liftPhase")) $("liftPhase").hidden = true;
    if ($("liftIdle")) { $("liftIdle").hidden = false; $("liftIdle").textContent = "点“开始检测”打开摄像头并解锁语音"; }
    const cv = $("liftCanvas"); if (cv) cv.getContext("2d").clearRect(0, 0, cv.width, cv.height);
    if ("speechSynthesis" in window) { try { speechSynthesis.cancel(); } catch (e) { /* 忽略 */ } }
    if (showSum && was && LF.session && LF.session.phase() !== "settle") finishLift(LF.session.forceSettle());
  }
  async function runLiftVideo(file) {
    if (!file || !window.LIFT) return;
    if (LF.voice && "speechSynthesis" in window) { try { speechSynthesis.speak(new SpeechSynthesisUtterance("")); } catch (e) { /* 忽略 */ } }
    toast("正在用测试视频做检测…", 2400);
    try {
      const pose = await sampleScanVideo(file);
      LF.session = LIFT.Session(LF.exId, { view: LF.view });
      let last = null;
      pose.forEach((lm, i) => { last = LF.session.push(lm, i / 8); LF.lastLm = lm; });
      if (last && last.phase !== "settle") last = LF.session.forceSettle();
      finishLift(last || LF.session.result());
    } catch (e) { toast("测试视频检测失败：" + (e && e.message ? e.message : "请重试")); }
  }
  window.__cmLift = {
    open: openLift,
    previewAfter(result) {
      const cfg = window.LIFT && LIFT.configOf(LF.exId);
      LF.result = result || { reps: 8, stability: 84, symmetry: 88, rom: 42, stopAt: 6, faults: [], primaryOk: true, hiddenRisk: true };
      LF.compare = LIFT.compareSets({ stability: 70, symmetry: 80, rom: 40 }, LF.result);
      LF.relay = LIFT.relayOf({ cfg, view: LF.view, result: LF.result, feel: LF.feel || "red" });
      renderLiftAfter(LF.result, cfg);
    },
  };
  if ($("liftStart")) $("liftStart").onclick = startLift;
  if ($("liftFlip")) $("liftFlip").onclick = async () => { LF.facing = LF.facing === "user" ? "environment" : "user"; if (LF.running) { stopLift(false); await startLift(); } else toast(LF.facing === "user" ? "已切换到前置镜头" : "已切换到后置镜头"); };
  if ($("liftVoice")) $("liftVoice").onclick = () => { LF.voice = !LF.voice; $("liftVoice").setAttribute("aria-pressed", LF.voice); $("liftVoice").textContent = "语音：" + (LF.voice ? "开" : "关"); if (!LF.voice && "speechSynthesis" in window) speechSynthesis.cancel(); };
  if ($("liftUpload")) $("liftUpload").onclick = () => { $("liftFile").onchange = () => runLiftVideo($("liftFile").files[0]); $("liftFile").value = ""; $("liftFile").click(); };
  document.addEventListener("visibilitychange", () => { if (document.hidden && LF.running) stopLift(true); });

  // ---------------- v3.0 动作选择器、四层报告、证据包与 DeepSeek ----------------
  function fillPatternSelect(sel, withEmpty) {
    if (!sel || !window.MOVES) return;
    const keep = sel.value;
    sel.innerHTML = (withEmpty ? `<option value="">全部类型</option>` : "") + Object.values(MOVES.PATTERNS).map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join("");
    if (keep && [...sel.options].some(o => o.value === keep)) sel.value = keep;
  }
  function renderMovePicker() {
    if (!window.MOVES || !$("moveList")) return;
    fillPatternSelect($("movePattern"), true);
    fillPatternSelect($("customPattern"), false);
    const muscles = ["股四头", "臀", "腘绳", "胸", "背", "肩", "核心", "肱"];
    const equips = ["杠铃", "哑铃", "徒手", "绳索", "龙门架", "史密斯", "固定器械", "弹力"];
    if ($("moveMuscle") && $("moveMuscle").options.length < 3) $("moveMuscle").innerHTML = `<option value="">全部肌群</option>` + muscles.map(x => `<option value="${x}">${x}</option>`).join("");
    if ($("moveEquip") && $("moveEquip").options.length < 3) $("moveEquip").innerHTML = `<option value="">全部器械</option>` + equips.map(x => `<option value="${x}">${x}</option>`).join("");
    const q = $("moveSearch") ? $("moveSearch").value : "";
    const list = MOVES.search(q, { pattern: $("movePattern") && $("movePattern").value, muscle: $("moveMuscle") && $("moveMuscle").value, equip: $("moveEquip") && $("moveEquip").value });
    $("moveList").innerHTML = list.slice(0, 160).map(m => `<button type="button" data-id="${esc(m.id)}" aria-pressed="${m.id === S.moveId}"><b>${esc(m.name)}</b><small>${esc(m.patternName)}　${esc(m.muscles || "")}　${esc(m.viewName)}</small></button>`).join("") || `<p class="lead" style="padding:12px">没有匹配的动作</p>`;
    $("moveList").querySelectorAll("button[data-id]").forEach(b => b.onclick = () => pickMove(b.dataset.id));
    const cur = MOVES.byId(S.moveId);
    if ($("moveNow")) $("moveNow").textContent = cur ? `当前：${cur.name}　${cur.patternName}` : "请选择动作";
    if ($("moveGuide") && cur) $("moveGuide").textContent = `${cur.viewName}：${cur.guide} ${cur.relay}`;
    if ($("moveDemo")) {
      $("moveDemo").innerHTML = cur && window.MOVEPHOTOS ? MOVEPHOTOS.html(cur.id, cur.name) : "";
      demoBind($("moveDemo"));
    }
    if (cur) setCamFrame($("calibFrame"), cur.view, cur.viewName);
    renderCustomList();
  }
  function setCamFrame(el, view, label) {
    if (!el) return;
    el.dataset.view = view || "side";
    el.dataset.label = label || "推荐机位";
  }
  function pickMove(id) {
    if (!window.MOVES) return;
    const m = MOVES.byId(id); if (!m) return;
    S.moveId = id; S.action = engineActionOf(id, "general");
    $("newTitle").textContent = m.name + "分析";
    if ($("markerField")) $("markerField").hidden = S.action !== "sprint";
    renderMovePicker();
  }
  function renderCustomList() {
    if (!$("customList") || !window.MOVES) return;
    const list = MOVES.loadCustom();
    $("customList").innerHTML = list.map(c => `<div class="row" style="margin-top:8px"><span>${esc(c.name)}</span><button class="btn sm" type="button" data-edit="${esc(c.id)}">编辑</button><button class="btn sm quiet" type="button" data-del="${esc(c.id)}">删除</button></div>`).join("");
    $("customList").querySelectorAll("[data-del]").forEach(b => b.onclick = () => {
      MOVES.removeCustom(b.dataset.del);
      if ($("moveSearch")) $("moveSearch").value = "";
      if (S.moveId === b.dataset.del) pickMove("general"); else renderMovePicker();
    });
    $("customList").querySelectorAll("[data-edit]").forEach(b => b.onclick = () => {
      const c = MOVES.loadCustom().find(x => x.id === b.dataset.edit); if (!c) return;
      $("customName").value = c.name; $("customPattern").value = c.pattern; $("customEquip").value = c.equip || ""; $("customMuscles").value = c.muscles || "";
      $("customSave").dataset.edit = c.id;
    });
  }
  function renderLiveMoveList() {
    if (!$("liveMoveList") || !window.MOVES) return;
    fillPatternSelect($("liveMovePattern"), true);
    const q = $("liveMoveSearch") ? $("liveMoveSearch").value : "";
    const searching = !!(q || ($("liveMovePattern") && $("liveMovePattern").value) || (LV.kind === "lift"));
    $("liveMoveList").hidden = !searching;
    if (!searching) return;
    const list = MOVES.search(q, { pattern: $("liveMovePattern") && $("liveMovePattern").value });
    $("liveMoveList").innerHTML = list.slice(0, 160).map(m => `<button type="button" data-id="${esc(m.id)}" aria-pressed="${m.id === LV.drill}"><b>${esc(m.name)}</b><small>${esc(m.patternName)}　${esc(m.viewName)}</small></button>`).join("") || `<p class="lead" style="padding:12px">没有匹配的动作</p>`;
    $("liveMoveList").querySelectorAll("button[data-id]").forEach(b => b.onclick = () => pickLiveDrill(b.dataset.id));
  }
  function renderMoveLayers() {
    if (!$("layerBox")) return;
    if (!S.moveReport && window.MOVES && S.pose) attachMoveReport();
    const R = S.moveReport;
    if (!R || !R.layers) { $("layerBox").innerHTML = ""; if ($("evidencePack")) $("evidencePack").value = S.evidenceText || ""; if ($("aiOut")) $("aiOut").textContent = S.aiText || ""; return; }
    const red = R.framework && R.framework.broken ? `<div class="fit-alert"><b>${esc(R.framework.redline || "停损红线：框架散了就停组或降重")}</b><p>${esc(R.framework.text || "")}</p></div>` : "";
    const demo = window.MOVEPHOTOS && (S.moveId || (R.move && R.move.id)) ? MOVEPHOTOS.html(S.moveId || R.move.id, (R.move && R.move.name) || "动作示范") : "";
    $("layerBox").innerHTML = demo + red + `<h3 class="sec">四层评判标准</h3>` + R.layers.map(L => `<div class="layer"><h4>${L.id}. ${esc(L.name)}</h4>${(L.hits || []).map(h => `<p>${esc(h.text)}</p>`).join("")}</div>`).join("");
    demoBind($("layerBox"));
    const profile = athleteProfileOf();
    S.evidenceText = window.MOVES ? MOVES.evidencePack({ date: todayStr(), move: R.move, metrics: R.metrics, layers: R.layers, framework: R.framework, profile, feel: S.feel || "", view: R.camera && R.camera.view, occluded: R.occluded, moveId: S.moveId }) : "";
    if ($("evidencePack")) $("evidencePack").value = S.evidenceText;
    if ($("aiOut")) {
      const cached = S.aiText || (window.MOVES && MOVES.loadAiCache(S.savedId || S.moveId) || {}).text || "";
      $("aiOut").innerHTML = cached ? formatAi(cached) : (window.MOVES && (MOVES.canUseAi ? MOVES.canUseAi() : MOVES.hasAiKey()) ? "" : `<p class="lead">未配置 DeepSeek Key。本地四层报告已完整给出。可一键复制证据包，或点“DeepSeek 设置”填入 Key 解锁 AI 深度推理。Key 只存在本机。若使用默认 Vercel 代理，Key 可以留空。</p>`);
    }
  }
  function formatAi(text) {
    const p = window.MOVES ? MOVES.parseDeepSeek(text) : { text };
    if (p.sections && (p.sections.confirm || p.sections.cause)) {
      return `<div class="layer"><h4>① 核心现象确认</h4><p>${esc(p.sections.confirm)}</p></div>
        <div class="layer"><h4>② 跨维度根因假设</h4><p>${esc(p.sections.cause)}</p></div>
        <div class="layer"><h4>③ 下一组立刻执行</h4><p>${esc(p.sections.cue)}</p></div>
        <div class="layer"><h4>④ 单变量排查实验</h4><p>${esc(p.sections.experiment)}</p></div>`;
    }
    return `<div class="ai-out">${esc(p.text || text)}</div>`;
  }
  async function runDeepSeek() {
    if (!window.MOVES) return;
    if (!S.evidenceText) renderMoveLayers();
    if (!(MOVES.canUseAi ? MOVES.canUseAi() : MOVES.hasAiKey())) {
      toast("请先在设置里填写 API Key，或改用代理地址");
      openAiSet(); return;
    }
    const s = MOVES.loadAiSettings();
    $("aiOut").textContent = "正在请 DeepSeek 做解剖推理…";
    try {
      const url = s.baseUrl.replace(/\/$/, "") + "/chat/completions";
      const headers = { "Content-Type": "application/json" };
      if (s.apiKey) headers.Authorization = "Bearer " + s.apiKey;
      const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(MOVES.buildChatBody(S.evidenceText, s)) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(MOVES.aiHttpError ? MOVES.aiHttpError(res.status, data, s.baseUrl) : ((data.error && (data.error.message || data.error)) || ("接口返回 " + res.status)));
      const parsed = MOVES.parseDeepSeek(data);
      S.aiText = parsed.text;
      MOVES.cacheAi(S.savedId || Date.now(), { text: parsed.text, moveId: S.moveId });
      $("aiOut").innerHTML = formatAi(parsed.text);
    } catch (e) {
      const msg = e && e.message ? e.message : "网络或跨域限制";
      $("aiOut").innerHTML = `<p class="lead">${/未配置 DeepSeek Key|DEEPSEEK_API_KEY/.test(msg) ? esc(msg) : `这次没有连上 DeepSeek：${esc(msg)}。可复制证据包，或把 Base URL 改回官方地址并填写 Key。`}</p>`;
    }
  }
  function openAiSet() {
    if (!window.MOVES || !$("aiSetBox")) return;
    const s = MOVES.loadAiSettings();
    $("dsBase").value = s.baseUrl; $("dsModel").value = s.model; $("dsKey").value = s.apiKey;
    $("aiSetBox").hidden = false;
  }
  if ($("moveSearch")) $("moveSearch").oninput = () => renderMovePicker();
  if ($("movePattern")) $("movePattern").onchange = () => renderMovePicker();
  if ($("moveMuscle")) $("moveMuscle").onchange = () => renderMovePicker();
  if ($("moveEquip")) $("moveEquip").onchange = () => renderMovePicker();
  if ($("customSave")) $("customSave").onclick = () => {
    const r = MOVES.addCustom({ id: $("customSave").dataset.edit || "", name: $("customName").value, pattern: $("customPattern").value, equip: $("customEquip").value, muscles: $("customMuscles").value });
    if (!r.ok) return toast(r.error);
    $("customSave").dataset.edit = ""; $("customName").value = ""; $("customEquip").value = ""; $("customMuscles").value = "";
    if ($("moveSearch")) $("moveSearch").value = "";
    pickMove(r.move.id); toast("自定义动作已保存到本机");
  };
  if ($("liveMoveSearch")) $("liveMoveSearch").oninput = () => renderLiveDrills();
  if ($("liveMovePattern")) $("liveMovePattern").onchange = () => renderLiveDrills();
  if ($("feelRow")) $("feelRow").querySelectorAll("button").forEach(b => b.onclick = () => {
    S.feel = S.feel === b.dataset.feel ? "" : b.dataset.feel;
    $("feelRow").querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", x.dataset.feel === (S.feel || "")));
    renderMoveLayers();
  });
  if ($("copyPack")) $("copyPack").onclick = async () => {
    const t = $("evidencePack") && $("evidencePack").value;
    try { await navigator.clipboard.writeText(t || ""); toast("证据包已复制"); } catch (e) { $("evidencePack").select(); toast("请长按文本复制"); }
  };
  if ($("aiGuideBtn")) $("aiGuideBtn").onclick = () => runDeepSeek();
  if ($("aiSetBtn")) $("aiSetBtn").onclick = () => openAiSet();
  if ($("dsClose")) $("dsClose").onclick = () => { $("aiSetBox").hidden = true; };
  if ($("dsSave")) $("dsSave").onclick = () => {
    MOVES.saveAiSettings({ baseUrl: $("dsBase").value.trim() || MOVES.defaultAiSettings().baseUrl, model: $("dsModel").value, apiKey: $("dsKey").value.trim() });
    $("aiSetBox").hidden = true; toast("DeepSeek 设置已保存在本机"); renderMoveLayers();
  };

  if (document.readyState === "complete") setTimeout(cacheOfflinePack, 3000);
  else window.addEventListener("load", () => setTimeout(cacheOfflinePack, 3000));
  $("bar").hidden = true;
  renderHome(); renderPeople(); renderSports(); renderModelState();
  bootHrImport();
  window.CMApp = {
    home() { show("home"); },
    analyze() {
      let w = "sprint";
      try { w = localStorage.getItem("cm_world") || "sprint"; } catch (e) { /* 忽略 */ }
      startNew(w === "lift" ? "clean" : "sprint");
    },
    posture() { FIT.pane = "posture"; openFit(); },
    diet() { FIT.pane = "diet"; openFit(); },
    getView() { return viewStack[viewStack.length - 1] || "home"; },
    getFitPane() { return FIT.pane; },
    async previewLiveLiftDemo() {
      if (!window.LIFT) return null;
      await openLive("lateral");
      const demo = LIFT.demoFrontLateralSet({ reps: 13 });
      LV.drill = "lateral"; LV.liftMode = true; LV.clip = []; LV.lastClipT = -1;
      LV.clipBuf = window.LIFT && LIFT.makeClipBuf ? LIFT.makeClipBuf(360) : null; LV.snaps = [];
      LV.clipW = demo.W || 400; LV.clipH = demo.H || 640;
      const sess = LIFT.Session("lateral", { view: "front" });
      demo.frames.forEach((lm, i) => {
        const st = sess.push(lm, demo.times[i]);
        pushLiveClip(lm, null, demo.times[i], st);
      });
      const result = sess.result();
      renderLiveLiftSummary(result, true);
      return { result, clip: LV.clip.length, replay: LV.replay && LV.replay.pack };
    },
  };
  window.__cmLiveLift = { preview: () => window.CMApp.previewLiveLiftDemo() };
  if (window.CMUI && CMUI.onView) CMUI.onView("home");
})();
