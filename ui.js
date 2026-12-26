/* Design 02：编辑部等高线、3D 焦点卡、磁吸底栏、分步显现。纯前端，无构建。 */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const reduced = () => window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

  const ICO = {
    today: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3.5v3M16 3.5v3M4 10h16"/></svg>',
    move: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="5" r="2.1"/><path d="M8 21l2.2-7.2L8 11h8l-2.2 2.8L16 21M9.2 13.8 6 16.5M14.8 13.8 18 16.5"/></svg>',
    posture: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="5.2" r="2.2"/><path d="M12 8v6.2M8.2 11.2 12 9.6l3.8 1.6M9 21l3-6.8L15 21"/></svg>',
    diet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 11c0 5 3.2 8 7 8s7-3 7-8"/><path d="M4 11h16"/><path d="M12 4v4M9 5.2c.6 1.4.6 2.4 0 3.6M15 5.2c-.6 1.4-.6 2.4 0 3.6"/></svg>',
    fit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10v4M7 8v8M17 8v8M20 10v4M7 12h10"/></svg>',
    live: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M5 12a7 7 0 0 1 14 0M3 12a9 9 0 0 1 18 0"/></svg>',
    video: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="6" width="12" height="12" rx="2"/><path d="M15.5 10.2 20.5 7.5v9l-5-2.7"/></svg>',
    kb: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 5.5h6.2A2.8 2.8 0 0 1 14 8.3V19H7.2A2.2 2.2 0 0 1 5 16.8V5.5z"/><path d="M19 5.5h-6.2A2.8 2.8 0 0 0 10 8.3V19h6.8A2.2 2.2 0 0 0 19 16.8V5.5z"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  };

  function paintIcons() {
    document.querySelectorAll("[data-ico]").forEach(el => {
      const name = el.getAttribute("data-ico");
      if (ICO[name] && !el.querySelector("svg")) el.insertAdjacentHTML("afterbegin", ICO[name]);
    });
    const back = $("backBtn");
    if (back && ICO.back) back.innerHTML = ICO.back;
  }

  /* ---------- 等高线 ---------- */
  const contour = { raf: 0, t: 0, running: false };
  function sizeCanvas(cv) {
    const r = cv.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(r.width * dpr));
    const h = Math.max(1, Math.round(r.height * dpr));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    return { w, h, dpr };
  }
  function drawContour(cv, t) {
    const ctx = cv.getContext("2d");
    const { w, h } = sizeCanvas(cv);
    ctx.clearRect(0, 0, w, h);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    for (let i = 0; i < 7; i++) {
      ctx.beginPath();
      ctx.strokeStyle = i === 3 ? "rgba(184,83,47,0.22)" : "rgba(17,17,17,0.065)";
      ctx.lineWidth = Math.max(1, (window.devicePixelRatio || 1) * 1.05);
      const y0 = h * (0.16 + i * 0.11);
      for (let x = 0; x <= w; x += 3) {
        const nx = x / w;
        const y = y0
          + Math.sin(nx * 7.4 + t * 0.55 + i * 0.72) * h * 0.055
          + Math.sin(nx * 3.1 + t * 0.28 + i * 1.1) * h * 0.038
          + Math.cos(nx * 11.2 - t * 0.18 + i) * h * 0.016;
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }
  function contourVisible() {
    const home = $("v-home");
    return home && home.classList.contains("on") && !document.hidden && !document.documentElement.classList.contains("cm-opening");
  }
  function stopContour() {
    contour.running = false;
    if (contour.raf) cancelAnimationFrame(contour.raf);
    contour.raf = 0;
  }
  function startContour() {
    const cv = $("cmContour");
    if (!cv) return;
    if (reduced()) { stopContour(); drawContour(cv, 0.8); return; }
    if (!contourVisible()) { stopContour(); return; }
    if (contour.running) return;
    contour.running = true;
    const tick = now => {
      if (!contour.running) return;
      if (!contourVisible()) { stopContour(); return; }
      contour.t = now / 1000;
      drawContour(cv, contour.t);
      contour.raf = requestAnimationFrame(tick);
    };
    contour.raf = requestAnimationFrame(tick);
  }

  /* ---------- 3D 焦点卡 ---------- */
  function bindTilt(el) {
    if (!el || el.dataset.tiltBound) return;
    el.dataset.tiltBound = "1";
    el.classList.add("cm-tilt");
    const reset = () => {
      el.style.transform = "perspective(900px) rotateX(0deg) rotateY(0deg)";
      el.style.setProperty("--gx", "50%");
      el.style.setProperty("--gy", "42%");
    };
    reset();
    if (reduced()) return;
    const move = (cx, cy) => {
      const r = el.getBoundingClientRect();
      const px = Math.min(1, Math.max(0, (cx - r.left) / Math.max(1, r.width)));
      const py = Math.min(1, Math.max(0, (cy - r.top) / Math.max(1, r.height)));
      const rx = (0.5 - py) * 9;
      const ry = (px - 0.5) * 11;
      el.style.transform = `perspective(900px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
      el.style.setProperty("--gx", (px * 100).toFixed(1) + "%");
      el.style.setProperty("--gy", (py * 100).toFixed(1) + "%");
    };
    el.addEventListener("pointermove", e => move(e.clientX, e.clientY));
    el.addEventListener("pointerleave", reset);
    el.addEventListener("pointerup", reset);
    el.addEventListener("pointercancel", reset);
  }

  /* ---------- 底栏 ---------- */
  function dockActive(view, pane) {
    if (view === "fit") {
      if (pane === "posture") return "posture";
      if (pane === "diet" || pane === "file" || pane === "profile") return "diet";
      return "today";
    }
    if (view === "new" || view === "calib" || view === "process" || view === "result" || view === "live" || view === "lift") return "move";
    if (view === "athlete" || view === "kb" || view === "sport" || view === "home") return "today";
    return "today";
  }
  function syncDock(view) {
    const dock = $("cmDock");
    if (!dock) return;
    const pane = window.CMApp && CMApp.getFitPane ? CMApp.getFitPane() : "";
    const cur = dockActive(view || (window.CMApp && CMApp.getView && CMApp.getView()) || "home", pane);
    dock.querySelectorAll("[data-dock]").forEach(b => {
      const on = b.dataset.dock === cur;
      b.classList.toggle("on", on);
      b.setAttribute("aria-current", on ? "page" : "false");
    });
    const hide = view === "side" || document.documentElement.classList.contains("cm-opening");
    dock.hidden = hide;
    document.body.classList.toggle("cm-dock-on", !hide);
    const scrim = document.querySelector(".cm-dock-scrim");
    if (scrim) scrim.hidden = hide;
  }
  function bindDock() {
    const dock = $("cmDock");
    if (!dock) return;
    dock.querySelectorAll("[data-dock]").forEach(b => {
      b.onclick = () => {
        const api = window.CMApp;
        if (!api) return;
        const k = b.dataset.dock;
        if (k === "today") api.home();
        else if (k === "move") api.analyze();
        else if (k === "posture") api.posture();
        else if (k === "diet") api.diet();
      };
    });
  }

  /* ---------- 分步显现 ---------- */
  function revealView() {
    if (reduced()) return;
    const view = document.querySelector("section.view.on");
    if (!view) return;
    view.classList.remove("cm-reveal");
    void view.offsetWidth;
    view.classList.add("cm-reveal");
    const kids = view.querySelectorAll(":scope > *, .desk-card, .fit-card, .person, .sport");
    kids.forEach((el, i) => {
      el.style.setProperty("--d", Math.min(i, 10) * 36 + "ms");
    });
  }

  function onView(v) {
    syncDock(v);
    revealView();
    if (v === "home") startContour(); else stopContour();
  }

  function boot() {
    paintIcons();
    bindTilt($("goFit"));
    bindDock();
    startContour();
    syncDock("home");
    window.addEventListener("resize", () => { const cv = $("cmContour"); if (cv) drawContour(cv, contour.t || 0.8); });
    document.addEventListener("visibilitychange", () => { if (document.hidden) stopContour(); else startContour(); });
    const openObs = new MutationObserver(() => {
      if (document.documentElement.classList.contains("cm-opening")) { stopContour(); const d = $("cmDock"); if (d) d.hidden = true; }
      else { syncDock(window.CMApp && CMApp.getView ? CMApp.getView() : "home"); startContour(); }
    });
    openObs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  }

  window.CMUI = { onView, startContour, stopContour, ICO };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
