/* 知练 CoachMind 3D 多角度骨架回放：世界坐标捕捉与 2D+z 回退、透视投影与机位、
   重心投影 / 左右肩髋膝对称、相位时间轴与框架红线标记、示例动作序列。
   纯计算 + 零依赖 canvas 绘制，不碰 MediaPipe 二进制。日期不在本文件处理。
   阈值是经验值，需教练审核，不作医疗诊断。 */
(function (root) {
  "use strict";
  const isF = Number.isFinite;
  const r1 = v => Math.round(v * 10) / 10;
  const r2 = v => Math.round(v * 100) / 100;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const DEG = 180 / Math.PI;
  const TAU = Math.PI * 2;

  const K = {
    nose: 0, lear: 7, rear: 8,
    ls: 11, rs: 12, le: 13, re: 14, lw: 15, rw: 16,
    lh: 23, rh: 24, lk: 25, rk: 26, la: 27, ra: 28,
    lheel: 29, rheel: 30, lt: 31, rt: 32,
  };
  const LEFT = new Set([1, 2, 3, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 27, 29, 31]);
  const BONES = [
    [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
    [11, 23], [12, 24], [23, 24],
    [23, 25], [25, 27], [27, 29], [29, 31], [27, 31],
    [24, 26], [26, 28], [28, 30], [30, 32], [28, 32],
    [0, 11], [0, 12],
  ];
  const PRESETS = {
    free: { id: "free", name: "自由", az: 0.55, el: 0.22 },
    original: { id: "original", name: "原机位", az: 0.18, el: 0.12 },
    front: { id: "front", name: "正面", az: 0, el: 0.08 },
    side: { id: "side", name: "侧面", az: Math.PI / 2, el: 0.08 },
    back: { id: "back", name: "背面", az: Math.PI, el: 0.08 },
    top: { id: "top", name: "俯视", az: 0.02, el: 1.42 },
  };
  const PRESET_ORDER = ["free", "original", "front", "side", "back", "top"];

  // Winter / Dempster 简化节段质量，经验模板
  const SEG = [
    { w: 0.081, pts: [0] },
    { w: 0.497, pts: [11, 12, 23, 24] },
    { w: 0.028, pts: [11, 13] }, { w: 0.028, pts: [12, 14] },
    { w: 0.022, pts: [13, 15] }, { w: 0.022, pts: [14, 16] },
    { w: 0.100, pts: [23, 25] }, { w: 0.100, pts: [24, 26] },
    { w: 0.061, pts: [25, 27, 31] }, { w: 0.061, pts: [26, 28, 32] },
  ];

  const TH = {
    comShift: 0.035,       // 米，相对支撑面中点
    shoulderDropM: 0.025,  // 米
    shoulderTiltDeg: 6,
    pelvicTiltDeg: 6,
    kneeCave: 0.035,       // 米，膝相对髋踝连线向内
    kneeSplay: 0.045,
    minVis: 0.45,
  };

  function visOf(p) { return p && p[2] != null ? p[2] : 1; }
  function okPt(p, minVis) {
    if (!p || !isF(p[0]) || !isF(p[1])) return false;
    const cut = minVis == null ? TH.minVis : minVis;
    return visOf(p) >= cut;
  }
  function xyzOf(p) {
    if (!p) return null;
    const z = p.length > 3 && isF(p[3]) ? p[3] : (p.length > 2 && isF(p[2]) && Math.abs(p[2]) > 1.5 ? p[2] : 0);
    // 打包格式 [x, y, vis, z]；若第三位不像可见度则当作 z
    if (p.length > 3 && isF(p[3])) return [p[0], p[1], p[3]];
    if (p.length === 3 && isF(p[2]) && (p[2] < 0 || p[2] > 1)) return [p[0], p[1], p[2]];
    return [p[0], p[1], isF(z) ? z : 0];
  }
  function packWorldLm(w) {
    if (!w) return null;
    if (Array.isArray(w) && w.length >= 33 && Array.isArray(w[0])) {
      return w.map(p => {
        if (!p) return null;
        if (p.length >= 4) return [p[0], p[1], p[2] == null ? 1 : p[2], p[3]];
        if (p.length === 3) return [p[0], p[1], 1, p[2]];
        return [p[0], p[1], 1, 0];
      });
    }
    return w.map(p => p ? [p.x, p.y, p.visibility == null ? 1 : p.visibility, p.z] : null);
  }
  function worldLooksMetric(world) {
    if (!world || !world[K.lh] || !world[K.rh]) return false;
    const a = xyzOf(world[K.lh]), b = xyzOf(world[K.rh]);
    if (!a || !b) return false;
    const hipW = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    return hipW > 0.08 && hipW < 0.7;
  }
  function mid3(a, b) {
    if (!a || !b) return a || b || null;
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  }
  function dist3(a, b) {
    if (!a || !b) return NaN;
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  }

  // 2D 像素骨架 + z 深度 → 近似世界坐标（髋中点为原点，米）
  function synthWorldFrom2d(pose, size) {
    if (!pose || pose.length < 33) return null;
    const W = size && size.W ? size.W : 1, H = size && size.H ? size.H : 1;
    const hipL = pose[K.lh], hipR = pose[K.rh];
    if (!okPt(hipL, 0.2) || !okPt(hipR, 0.2)) return null;
    const hx = (hipL[0] + hipR[0]) / 2, hy = (hipL[1] + hipR[1]) / 2;
    const shL = pose[K.ls], shR = pose[K.rs];
    const ankL = pose[K.la], ankR = pose[K.ra];
    let bodyPx = 0;
    if (okPt(shL, 0.2) && okPt(ankL, 0.2)) bodyPx = Math.max(bodyPx, Math.hypot(shL[0] - ankL[0], shL[1] - ankL[1]));
    if (okPt(shR, 0.2) && okPt(ankR, 0.2)) bodyPx = Math.max(bodyPx, Math.hypot(shR[0] - ankR[0], shR[1] - ankR[1]));
    if (!(bodyPx > 8)) bodyPx = Math.max(W, H) * 0.55;
    const mPerPx = 0.92 / bodyPx; // 肩到踝约 0.92 m，经验值
    const zOf = p => {
      if (!p) return 0;
      if (p.length > 3 && isF(p[3])) return p[3] * (p[3] > 2 || p[3] < -2 ? mPerPx : 1);
      return 0;
    };
    return pose.map(p => {
      if (!p || !isF(p[0]) || !isF(p[1])) return null;
      const x = (p[0] - hx) * mPerPx;
      const y = -((p[1] - hy) * mPerPx); // 画面 y 向下 → 世界 y 向上
      return [x, y, visOf(p), zOf(p)];
    });
  }

  function captureWorldFrame(worldRaw, pose2d, size) {
    const packed = worldRaw ? packWorldLm(worldRaw) : null;
    if (packed && worldLooksMetric(packed)) return { world: packed, source: "world" };
    const synth = synthWorldFrom2d(pose2d, size);
    if (synth) return { world: synth, source: packed ? "fallback-weak" : "fallback" };
    return { world: packed, source: packed ? "world-weak" : "none" };
  }

  function ensureWorldSequence(poseSeq, worldSeq, size) {
    const n = Math.max((poseSeq || []).length, (worldSeq || []).length);
    const world = new Array(n), sources = new Array(n);
    let nWorld = 0, nFall = 0;
    for (let i = 0; i < n; i++) {
      const cap = captureWorldFrame(worldSeq && worldSeq[i], poseSeq && poseSeq[i], size);
      world[i] = cap.world;
      sources[i] = cap.source;
      if (cap.source === "world" || cap.source === "world-weak") nWorld++;
      else if (cap.source.indexOf("fallback") === 0) nFall++;
    }
    return { world, sources, nWorld, nFall, usedFallback: nFall > 0 };
  }

  function detectYUp(world) {
    if (!world) return true;
    const nose = world[K.nose] && xyzOf(world[K.nose]);
    const ank = (world[K.la] && xyzOf(world[K.la])) || (world[K.ra] && xyzOf(world[K.ra]));
    if (nose && ank) return nose[1] > ank[1];
    const hip = world[K.lh] && xyzOf(world[K.lh]);
    if (nose && hip) return nose[1] > hip[1];
    return true;
  }

  function toYUp(world) {
    if (!world) return null;
    if (detectYUp(world)) return world.map(p => p ? p.slice() : null);
    return world.map(p => p ? [p[0], -p[1], p[2], p.length > 3 ? p[3] : 0] : null);
  }

  function pt3(world, i) {
    if (!world || !okPt(world[i])) return null;
    return xyzOf(world[i]);
  }

  function comOf(world) {
    const w = toYUp(world);
    if (!w) return null;
    let sx = 0, sy = 0, sz = 0, sw = 0;
    for (const s of SEG) {
      const pts = s.pts.map(i => pt3(w, i)).filter(Boolean);
      if (!pts.length) continue;
      const c = pts.reduce((a, p) => [a[0] + p[0], a[1] + p[1], a[2] + p[2]], [0, 0, 0]).map(v => v / pts.length);
      sx += c[0] * s.w; sy += c[1] * s.w; sz += c[2] * s.w; sw += s.w;
    }
    if (sw < 0.4) return null;
    return [sx / sw, sy / sw, sz / sw];
  }

  function feetOf(world) {
    const w = toYUp(world);
    if (!w) return null;
    const l = pt3(w, K.la) || pt3(w, K.lheel) || pt3(w, K.lt);
    const r = pt3(w, K.ra) || pt3(w, K.rheel) || pt3(w, K.rt);
    if (!l && !r) return null;
    const groundY = Math.min(l ? l[1] : Infinity, r ? r[1] : Infinity);
    const mid = l && r ? mid3(l, r) : (l || r);
    return { left: l, right: r, mid, groundY, width: l && r ? Math.hypot(l[0] - r[0], l[2] - r[2]) : 0.2 };
  }

  function lineOffset(p, a, b) {
    // 点到直线 ab 的水平偏移（xz 平面），带符号：左负右正相对 a→b
    if (!p || !a || !b) return NaN;
    const vx = b[0] - a[0], vz = b[2] - a[2];
    const n = Math.hypot(vx, vz);
    if (n < 1e-6) return p[0] - a[0];
    return ((p[0] - a[0]) * vz - (p[2] - a[2]) * vx) / n;
  }

  function kneeTrack(world, side) {
    const w = toYUp(world);
    const hip = pt3(w, side === "l" ? K.lh : K.rh);
    const knee = pt3(w, side === "l" ? K.lk : K.rk);
    const ank = pt3(w, side === "l" ? K.la : K.ra);
    if (!hip || !knee || !ank) return null;
    const t = clamp((knee[1] - hip[1]) / ((ank[1] - hip[1]) || 1e-6), 0, 1);
    const expectX = hip[0] + (ank[0] - hip[0]) * t;
    const expectZ = hip[2] + (ank[2] - hip[2]) * t;
    const dx = knee[0] - expectX;
    const inward = side === "l" ? dx : -dx; // 左膝向右 / 右膝向左 = 内扣
    return { dx, dz: knee[2] - expectZ, inward, cave: inward > TH.kneeCave, splay: inward < -TH.kneeSplay, knee, expect: [expectX, knee[1], expectZ] };
  }

  function frameSymmetry(world, pose) {
    const src = worldLooksMetric(world) ? world : (world || (pose ? synthWorldFrom2d(pose) : null));
    const w = toYUp(src);
    const empty = {
      ok: false, com: null, comGround: null, bos: null, shiftM: NaN, shiftDir: "",
      shoulderDropM: NaN, shoulderTiltDeg: NaN, dropSide: "",
      pelvicTiltDeg: NaN, pelvicSide: "",
      kneeL: null, kneeR: null, flags: [],
    };
    if (!w) return empty;
    const com = comOf(w);
    const feet = feetOf(w);
    const ls = pt3(w, K.ls), rs = pt3(w, K.rs), lh = pt3(w, K.lh), rh = pt3(w, K.rh);
    let shiftM = NaN, shiftDir = "居中", comGround = null, bos = null;
    if (com && feet && feet.mid) {
      bos = [feet.mid[0], feet.groundY, feet.mid[2]];
      comGround = [com[0], feet.groundY, com[2]];
      shiftM = com[0] - feet.mid[0];
      if (shiftM > TH.comShift) shiftDir = "重心向右偏移";
      else if (shiftM < -TH.comShift) shiftDir = "重心向左偏移";
    }
    let shoulderDropM = NaN, shoulderTiltDeg = NaN, dropSide = "";
    if (ls && rs) {
      shoulderDropM = ls[1] - rs[1];
      const dx = rs[0] - ls[0], dy = rs[1] - ls[1];
      shoulderTiltDeg = Math.atan2(dy, dx || 1e-6) * DEG;
      if (Math.abs(shoulderDropM) > TH.shoulderDropM || Math.abs(shoulderTiltDeg) > TH.shoulderTiltDeg) {
        dropSide = shoulderDropM < 0 ? "左肩偏低" : "右肩偏低";
      }
    }
    let pelvicTiltDeg = NaN, pelvicSide = "";
    if (lh && rh) {
      const dx = rh[0] - lh[0], dy = rh[1] - lh[1];
      pelvicTiltDeg = Math.atan2(dy, dx || 1e-6) * DEG;
      if (Math.abs(pelvicTiltDeg) > TH.pelvicTiltDeg) pelvicSide = pelvicTiltDeg < 0 ? "左髋偏低" : "右髋偏低";
    }
    const kneeL = kneeTrack(w, "l"), kneeR = kneeTrack(w, "r");
    const flags = [];
    if (shiftDir && shiftDir !== "居中") flags.push({ key: "com", text: shiftDir, joint: null });
    if (dropSide) flags.push({ key: "shoulder", text: dropSide, joint: dropSide.indexOf("左") === 0 ? K.ls : K.rs });
    if (pelvicSide) flags.push({ key: "pelvis", text: pelvicSide, joint: pelvicSide.indexOf("左") === 0 ? K.lh : K.rh });
    if (kneeL && kneeL.cave) flags.push({ key: "kvalL", text: "左膝内扣", joint: K.lk });
    if (kneeR && kneeR.cave) flags.push({ key: "kvalR", text: "右膝内扣", joint: K.rk });
    if (kneeL && kneeL.splay) flags.push({ key: "kvarL", text: "左膝外拐", joint: K.lk });
    if (kneeR && kneeR.splay) flags.push({ key: "kvarR", text: "右膝外拐", joint: K.rk });
    return {
      ok: !!(com && feet),
      com, comGround, bos, feet, shiftM, shiftDir,
      shoulderDropM, shoulderTiltDeg, dropSide,
      pelvicTiltDeg, pelvicSide,
      kneeL, kneeR, flags,
      world: w,
    };
  }

  function hipSignal(worldSeq, poseSeq) {
    const n = Math.max((worldSeq || []).length, (poseSeq || []).length);
    const ys = [];
    for (let i = 0; i < n; i++) {
      const w = worldSeq && worldSeq[i] ? toYUp(worldSeq[i]) : (poseSeq && poseSeq[i] ? toYUp(synthWorldFrom2d(poseSeq[i])) : null);
      const lh = w && pt3(w, K.lh), rh = w && pt3(w, K.rh);
      ys.push(lh && rh ? (lh[1] + rh[1]) / 2 : (lh || rh ? (lh || rh)[1] : NaN));
    }
    return ys;
  }

  function findBottoms(ys, fps) {
    const n = ys.length;
    const vals = ys.filter(isF);
    if (vals.length < 6) return [];
    const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo;
    if (!(span > 0.04)) return [];
    const minGap = Math.max(2, Math.round(0.35 * (fps || 30)));
    const bottoms = [];
    for (let i = 1; i < n - 1; i++) {
      if (!isF(ys[i])) continue;
      const prev = isF(ys[i - 1]) ? ys[i - 1] : ys[i];
      const next = isF(ys[i + 1]) ? ys[i + 1] : ys[i];
      if (!(ys[i] <= prev && ys[i] <= next)) continue;
      if (hi - ys[i] < span * 0.35) continue;
      if (bottoms.length && i - bottoms[bottoms.length - 1] < minGap) {
        if (ys[i] < ys[bottoms[bottoms.length - 1]]) bottoms[bottoms.length - 1] = i;
        continue;
      }
      bottoms.push(i);
    }
    return bottoms;
  }

  function phasesFromBottoms(n, bottoms, ys) {
    const phases = [];
    if (!bottoms.length) {
      phases.push({ kind: "move", start: 0, end: Math.max(0, n - 1), label: "动作" });
      return phases;
    }
    const vals = ys.filter(isF);
    const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1;
    bottoms.forEach((b, k) => {
      const left0 = k === 0 ? 0 : bottoms[k - 1];
      const right1 = k === bottoms.length - 1 ? n - 1 : bottoms[k + 1];
      let start = b, end = b;
      for (let i = b; i >= left0; i--) if (isF(ys[i]) && ys[i] >= hi - span * 0.38) { start = i; break; }
      for (let i = b; i <= right1; i++) if (isF(ys[i]) && ys[i] >= hi - span * 0.38) { end = i; break; }
      const pause = Math.max(1, Math.round((end - start) * 0.08));
      const bot0 = Math.max(start, b - pause), bot1 = Math.min(end, b + pause);
      if (bot0 > start) phases.push({ kind: "ecc", start, end: bot0 - 1, label: "离心" });
      phases.push({ kind: "bottom", start: bot0, end: bot1, label: "底部" });
      if (end > bot1) phases.push({ kind: "con", start: bot1 + 1, end, label: "向心" });
    });
    return phases;
  }

  function perFrameFramework(world, pose, move) {
    const hits = [];
    const sym = frameSymmetry(world, pose);
    (sym.flags || []).forEach(f => hits.push({ key: f.key, text: f.text, joint: f.joint, red: true }));
    const w = toYUp(worldLooksMetric(world) ? world : (world || (pose ? synthWorldFrom2d(pose) : null)));
    if (w) {
      const ls = pt3(w, K.ls), rs = pt3(w, K.rs), lh = pt3(w, K.lh), rh = pt3(w, K.rh);
      if (ls && rs && lh && rh) {
        const sh = mid3(ls, rs), hp = mid3(lh, rh);
        const trunk = Math.abs(Math.atan2(sh[0] - hp[0], sh[1] - hp[1]) * DEG);
        if (trunk > 52) hits.push({ key: "cavity", text: "躯干倾角偏大，腔体对位或脊柱中立可能已经散了", joint: null, red: true });
      }
      const pat = move && move.pattern;
      const name = (move && (move.name || move.id)) || "";
      if (pat === "squat" || /深蹲/.test(name)) {
        const ank = pt3(w, K.la) || pt3(w, K.ra);
        const knee = pt3(w, K.lk) || pt3(w, K.rk);
        const hip = pt3(w, K.lh) || pt3(w, K.rh);
        const sh = pt3(w, K.ls) || pt3(w, K.rs);
        if (ank && knee && hip && sh) {
          const shin = Math.abs(Math.atan2(Math.hypot(knee[0] - ank[0], knee[2] - ank[2]), Math.max(1e-6, knee[1] - ank[1])) * DEG);
          const thigh = [knee[0] - hip[0], knee[1] - hip[1], knee[2] - hip[2]];
          const torso = [sh[0] - hip[0], sh[1] - hip[1], sh[2] - hip[2]];
          const nd = Math.hypot(...thigh) * Math.hypot(...torso);
          const hipFlex = nd ? Math.acos(clamp((thigh[0] * torso[0] + thigh[1] * torso[1] + thigh[2] * torso[2]) / nd, -1, 1)) * DEG : 180;
          const trunk = Math.abs(Math.atan2(sh[0] - hip[0], Math.max(1e-6, sh[1] - hip[1])) * DEG);
          const kneeBend = (() => {
            const a = [hip[0] - knee[0], hip[1] - knee[1], hip[2] - knee[2]];
            const b = [ank[0] - knee[0], ank[1] - knee[1], ank[2] - knee[2]];
            const n = Math.hypot(...a) * Math.hypot(...b);
            return n ? Math.acos(clamp((a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / n, -1, 1)) * DEG : 180;
          })();
          if (kneeBend < 145 && shin < 12 && (hipFlex < 70 || trunk > 42)) {
            hits.push({ key: "falseHinge", text: "小腿几乎垂直，却靠过度屈髋把身体折下去，腰椎容易跟着代偿", joint: K.lh, red: true });
          }
        }
      }
    }
    return { hits, broken: hits.length > 0, symmetry: sym };
  }

  function buildTimeline(poseSeq, worldSeq, fps, move, framework) {
    const n = Math.max((poseSeq || []).length, (worldSeq || []).length);
    const ys = hipSignal(worldSeq, poseSeq);
    const bottoms = findBottoms(ys, fps);
    const phases = phasesFromBottoms(n, bottoms, ys);
    const events = [];
    bottoms.forEach((b, i) => events.push({ frame: b, kind: "bottom", label: `第 ${i + 1} 次最低点`, red: false }));
    const reds = [];
    for (let i = 0; i < n; i++) {
      const pf = perFrameFramework(worldSeq && worldSeq[i], poseSeq && poseSeq[i], move);
      if (!pf.broken) continue;
      const why = pf.hits.map(h => h.text).join("；");
      reds.push({ frame: i, kind: "red", label: "框架 / 代偿", why, hits: pf.hits, red: true });
    }
    // 相邻红标合并，保留该段最严重的一帧（命中最多）
    const merged = [];
    reds.forEach(ev => {
      const last = merged[merged.length - 1];
      if (last && ev.frame - last.frame <= 2) {
        if ((ev.hits || []).length >= (last.hits || []).length) merged[merged.length - 1] = ev;
      } else merged.push(ev);
    });
    merged.forEach(ev => events.push(ev));
    if (framework && framework.broken && !merged.length) {
      const mid = bottoms[0] != null ? bottoms[0] : Math.floor(n / 2);
      events.push({
        frame: mid, kind: "red", red: true, label: "框架红线",
        why: framework.text || framework.redline || "框架不能动",
        hits: framework.hits || [],
      });
    }
    events.sort((a, b) => a.frame - b.frame || (a.red === b.red ? 0 : a.red ? 1 : -1));
    return { n, phases, events, bottoms, ys, redCount: merged.length };
  }

  function sequenceSymmetry(poseSeq, worldSeq) {
    const n = Math.max((poseSeq || []).length, (worldSeq || []).length);
    const frames = [];
    let maxShift = 0, maxShoulder = 0, maxPelvis = 0, caveN = 0, shiftN = 0, dropN = 0;
    let worst = 0, worstScore = -1;
    for (let i = 0; i < n; i++) {
      const s = frameSymmetry(worldSeq && worldSeq[i], poseSeq && poseSeq[i]);
      frames.push(s);
      const sh = Math.abs(s.shiftM) || 0;
      if (sh > maxShift) maxShift = sh;
      if (isF(s.shiftM) && Math.abs(s.shiftM) > TH.comShift) shiftN++;
      if (s.dropSide) { dropN++; maxShoulder = Math.max(maxShoulder, Math.abs(s.shoulderDropM) || 0); }
      if (s.pelvicSide) maxPelvis = Math.max(maxPelvis, Math.abs(s.pelvicTiltDeg) || 0);
      if ((s.kneeL && s.kneeL.cave) || (s.kneeR && s.kneeR.cave)) caveN++;
      const score = sh * 8 + (s.flags ? s.flags.length : 0);
      if (score > worstScore) { worstScore = score; worst = i; }
    }
    const notes = [];
    if (shiftN) notes.push(`有 ${shiftN} 帧重心偏离支撑面中点（最大 ${Math.round(maxShift * 100)} cm）`);
    if (dropN) notes.push(`有 ${dropN} 帧肩带左右不平（最大落差 ${Math.round(maxShoulder * 100)} cm）`);
    if (caveN) notes.push(`有 ${caveN} 帧出现膝内扣`);
    if (!notes.length) notes.push("这一段重心投影和左右肩髋膝大致对称");
    notes.push("阈值是经验值，需教练审核，不作医疗诊断");
    return {
      frames, maxShiftM: maxShift, shiftFrames: shiftN, dropFrames: dropN, caveFrames: caveN,
      maxShoulderM: maxShoulder, maxPelvicDeg: maxPelvis, worstFrame: worst, notes,
      summary: notes.join("。") + "。",
    };
  }

  // ---------------- 相机与投影 ----------------
  function defaultCam() {
    return { az: PRESETS.original.az, el: PRESETS.original.el, dist: 2.35, tx: 0, ty: -0.18, tz: 0, fov: 0.88, preset: "original" };
  }
  function camFromPreset(id, base) {
    const p = PRESETS[id] || PRESETS.original;
    const c = Object.assign(defaultCam(), base || {});
    if (id !== "free") { c.az = p.az; c.el = p.el; }
    c.preset = id;
    return c;
  }
  function lerpCam(a, b, t) {
    const u = clamp(t, 0, 1);
    const ease = u * u * (3 - 2 * u);
    let daz = b.az - a.az;
    while (daz > Math.PI) daz -= TAU;
    while (daz < -Math.PI) daz += TAU;
    return {
      az: a.az + daz * ease,
      el: a.el + (b.el - a.el) * ease,
      dist: a.dist + (b.dist - a.dist) * ease,
      tx: a.tx + (b.tx - a.tx) * ease,
      ty: a.ty + (b.ty - a.ty) * ease,
      tz: a.tz + (b.tz - a.tz) * ease,
      fov: a.fov + ((b.fov || a.fov) - a.fov) * ease,
      preset: b.preset || a.preset,
    };
  }
  function rotatePoint(p, cam) {
    const x = p[0] - cam.tx, y = p[1] - cam.ty, z = p[2] - cam.tz;
    const caz = Math.cos(cam.az), saz = Math.sin(cam.az);
    const cel = Math.cos(cam.el), sel = Math.sin(cam.el);
    const x1 = x * caz - z * saz;
    const z1 = x * saz + z * caz;
    const y2 = y * cel - z1 * sel;
    const z2 = y * sel + z1 * cel;
    return [x1, y2, z2];
  }
  function projectPoint(p, cam, view) {
    const r = rotatePoint(p, cam);
    const z = r[2] + cam.dist;
    if (z < 0.12) return null;
    const f = (view.h * 0.5) / Math.tan((cam.fov || 0.92) * 0.5);
    return {
      x: view.w * 0.5 + (r[0] * f) / z,
      y: view.h * 0.52 - (r[1] * f) / z,
      z, depth: z,
    };
  }
  function orbitCam(cam, dx, dy, view) {
    const next = Object.assign({}, cam);
    next.az = cam.az + dx * 0.008;
    next.el = clamp(cam.el + dy * 0.008, -0.15, 1.35);
    next.preset = "free";
    return next;
  }
  function zoomCam(cam, factor) {
    const next = Object.assign({}, cam);
    next.dist = clamp(cam.dist * factor, 1.4, 8);
    return next;
  }

  // ---------------- 示例动作 ----------------
  function blank33() { return Array.from({ length: 33 }, () => [0, 0, 0.96, 0]); }
  function fillHoles(frame) {
    if (!frame) return frame;
    const nose = frame[K.nose] || [0, 0, 0.96, 0];
    const lw = frame[K.lw] || nose, rw = frame[K.rw] || nose;
    return frame.map((p, i) => p ? p : ((i >= 17 && i <= 22) ? (i % 2 ? lw : rw) : nose).slice());
  }
  function putW(lm, i, x, y, z, v) { lm[i] = [x, y, v == null ? 0.96 : v, z]; }
  function putP(lm, i, x, y, v) { lm[i] = [x, y, v == null ? 0.96 : v, 0]; }

  function squatWorld(depth, opt) {
    const o = opt || {};
    const cave = o.cave || 0;       // 0–1 膝内扣
    const shift = o.shift || 0;     // 米，正值向右
    const drop = o.drop || 0;       // 米，右肩下沉
    const lm = blank33();
    const hipY = 0.02 - depth * 0.28;
    const kneeY = -0.42 + depth * 0.06;
    const ankY = -0.86;
    const shY = 0.50 - depth * 0.16;
    const stance = 0.13;
    const kneeIn = cave * 0.10;
    putW(lm, K.lh, -0.10 + shift, hipY, 0.02);
    putW(lm, K.rh, 0.10 + shift, hipY, 0.02);
    putW(lm, K.lk, -stance + kneeIn, kneeY, 0.06 + depth * 0.12 + cave * 0.02);
    putW(lm, K.rk, stance - kneeIn, kneeY, 0.06 + depth * 0.12 + cave * 0.02);
    putW(lm, K.la, -stance, ankY, 0.04);
    putW(lm, K.ra, stance, ankY, 0.04);
    putW(lm, K.lheel, -stance, ankY - 0.02, -0.02);
    putW(lm, K.rheel, stance, ankY - 0.02, -0.02);
    putW(lm, K.lt, -stance, ankY - 0.01, 0.12);
    putW(lm, K.rt, stance, ankY - 0.01, 0.12);
    putW(lm, K.ls, -0.18 + shift * 0.6, shY, 0.03);
    putW(lm, K.rs, 0.18 + shift * 0.6, shY - drop, 0.03);
    putW(lm, K.le, -0.22, shY - 0.22, 0.08);
    putW(lm, K.re, 0.22, shY - 0.22 - drop, 0.08);
    putW(lm, K.lw, -0.16, shY - 0.08, 0.18);
    putW(lm, K.rw, 0.16, shY - 0.08 - drop, 0.18);
    putW(lm, K.nose, shift * 0.5, shY + 0.22, 0.08);
    putW(lm, K.lear, -0.07 + shift * 0.5, shY + 0.20, 0.02);
    putW(lm, K.rear, 0.07 + shift * 0.5, shY + 0.20, 0.02);
    return lm;
  }

  function rowWorld(phase, opt) {
    const o = opt || {};
    const flare = o.flare || 0;
    const lm = blank33();
    const hipY = -0.08, shY = 0.22, ankY = -0.86;
    putW(lm, K.lh, -0.10, hipY, 0.18);
    putW(lm, K.rh, 0.10, hipY, 0.18);
    putW(lm, K.lk, -0.12, -0.46, 0.10);
    putW(lm, K.rk, 0.12, -0.46, 0.10);
    putW(lm, K.la, -0.13, ankY, 0.02);
    putW(lm, K.ra, 0.13, ankY, 0.02);
    putW(lm, K.lheel, -0.13, ankY - 0.02, -0.04);
    putW(lm, K.rheel, 0.13, ankY - 0.02, -0.04);
    putW(lm, K.lt, -0.13, ankY - 0.01, 0.10);
    putW(lm, K.rt, 0.13, ankY - 0.01, 0.10);
    putW(lm, K.ls, -0.18, shY, 0.28);
    putW(lm, K.rs, 0.18, shY, 0.28);
    const pull = phase; // 0 下放 1 拉起
    putW(lm, K.le, -0.20 - flare * 0.12, shY - 0.18 + pull * 0.10, 0.22 - pull * 0.16);
    putW(lm, K.re, 0.20 + flare * 0.12, shY - 0.18 + pull * 0.10, 0.22 - pull * 0.16);
    putW(lm, K.lw, -0.12, shY - 0.38 + pull * 0.28, 0.30 - pull * 0.22);
    putW(lm, K.rw, 0.12, shY - 0.38 + pull * 0.28, 0.30 - pull * 0.22);
    putW(lm, K.nose, 0, shY + 0.16, 0.34);
    putW(lm, K.lear, -0.07, shY + 0.14, 0.28);
    putW(lm, K.rear, 0.07, shY + 0.14, 0.28);
    return lm;
  }

  function worldToPose2d(world, size) {
    const W = (size && size.W) || 360, H = (size && size.H) || 640;
    const w = toYUp(world);
    const scale = H * 0.38;
    const cx = W * 0.5, cy = H * 0.58;
    return fillHoles(w.map(p => {
      if (!p) return null;
      const xyz = xyzOf(p);
      return [cx + xyz[0] * scale, cy - xyz[1] * scale, visOf(p), xyz[2]];
    }), 0);
  }

  function demoSequence(opts) {
    const o = opts || {};
    const fps = o.fps || 30;
    const size = { W: o.W || 360, H: o.H || 640 };
    const pose = [], world = [];
    const squatN = Math.round(fps * 2.4);
    for (let i = 0; i < squatN; i++) {
      const t = i / (squatN - 1);
      const depth = t < 0.5 ? t * 2 : (1 - t) * 2;
      const fault = t > 0.38 && t < 0.62;
      const w = squatWorld(depth, fault ? { cave: 1, shift: 0.09, drop: 0.04 } : { cave: 0, shift: 0, drop: 0 });
      world.push(fillHoles(w));
      pose.push(worldToPose2d(w, size));
    }
    const rowN = Math.round(fps * 1.6);
    for (let i = 0; i < rowN; i++) {
      const t = i / (rowN - 1);
      const phase = t < 0.5 ? t * 2 : (1 - t) * 2;
      const fault = t > 0.4 && t < 0.7;
      const w = rowWorld(phase, fault ? { flare: 1 } : { flare: 0 });
      world.push(fillHoles(w));
      pose.push(worldToPose2d(w, size));
    }
    return {
      pose, world, fps, N: pose.length, W: size.W, H: size.H,
      moveId: "squat", action: "general",
      faultFrames: { squatBottom: Math.round(squatN * 0.5), rowPull: squatN + Math.round(rowN * 0.55) },
      note: "示例动作：深蹲最低点故意做出膝内扣和重心右偏，随后划船出现肘外展。阈值需教练审核。",
    };
  }

  // ---------------- canvas 绘制 ----------------
  function boneColor(a, b) {
    const left = LEFT.has(a) && LEFT.has(b);
    const right = !LEFT.has(a) && !LEFT.has(b) && a !== 0 && b !== 0;
    if (left) return "#E7A183";
    if (right) return "#F5F2EB";
    return "#B8532F";
  }

  function drawGround(ctx, cam, view, groundY) {
    const gy = isF(groundY) ? groundY : -0.86;
    ctx.save();
    ctx.strokeStyle = "rgba(245,242,235,0.28)";
    ctx.lineWidth = 1;
    for (let i = -6; i <= 6; i++) {
      const a = projectPoint([i * 0.18, gy, -1.1], cam, view);
      const b = projectPoint([i * 0.18, gy, 1.1], cam, view);
      const c = projectPoint([-1.1, gy, i * 0.18], cam, view);
      const d = projectPoint([1.1, gy, i * 0.18], cam, view);
      if (a && b) { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
      if (c && d) { ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.stroke(); }
    }
    ctx.restore();
  }

  function drawShadow(ctx, cam, view, world, groundY) {
    const w = toYUp(world);
    if (!w) return;
    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    [K.la, K.ra, K.lheel, K.rheel].forEach(i => {
      const p = pt3(w, i); if (!p) return;
      const g = projectPoint([p[0], groundY, p[2]], cam, view);
      if (!g) return;
      ctx.beginPath(); ctx.ellipse(g.x, g.y, 10, 4, 0, 0, TAU); ctx.fill();
    });
    ctx.restore();
  }

  function drawSkeleton(ctx, cam, view, world, callouts) {
    const w = toYUp(world);
    if (!w) return;
    const proj = w.map(p => {
      if (!okPt(p, 0.2)) return null;
      return projectPoint(xyzOf(p), cam, view);
    });
    const bones = BONES.map(([a, b]) => {
      if (!proj[a] || !proj[b]) return null;
      return { a, b, z: (proj[a].z + proj[b].z) / 2 };
    }).filter(Boolean).sort((x, y) => y.z - x.z);
    ctx.lineCap = "round";
    bones.forEach(bn => {
      ctx.strokeStyle = boneColor(bn.a, bn.b);
      ctx.lineWidth = 3.2;
      ctx.beginPath(); ctx.moveTo(proj[bn.a].x, proj[bn.a].y); ctx.lineTo(proj[bn.b].x, proj[bn.b].y); ctx.stroke();
    });
    // 躯干 / 骨盆平面
    const quad = (ids, fill) => {
      if (ids.some(i => !proj[i])) return;
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(proj[ids[0]].x, proj[ids[0]].y);
      ids.slice(1).forEach(i => ctx.lineTo(proj[i].x, proj[i].y));
      ctx.closePath(); ctx.fill();
    };
    quad([11, 12, 24, 23], "rgba(184,83,47,0.18)");
    quad([23, 24, 26, 25], "rgba(245,242,235,0.08)");
    // 脊柱线
    if (proj[11] && proj[12] && proj[23] && proj[24]) {
      const sx = (proj[11].x + proj[12].x) / 2, sy = (proj[11].y + proj[12].y) / 2;
      const hx = (proj[23].x + proj[24].x) / 2, hy = (proj[23].y + proj[24].y) / 2;
      ctx.strokeStyle = "#B8532F"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(hx, hy); ctx.stroke();
    }
    for (let j = 0; j < 33; j++) {
      if (!proj[j] || j < 11) continue;
      ctx.fillStyle = LEFT.has(j) ? "#E7A183" : "#F5F2EB";
      ctx.beginPath(); ctx.arc(proj[j].x, proj[j].y, 3.4, 0, TAU); ctx.fill();
    }
    if (callouts) drawCallouts(ctx, cam, view, w, proj, callouts);
  }

  function drawCallouts(ctx, cam, view, world, proj, sym) {
    if (!sym || !sym.ok) return;
    const feet = feetOf(world);
    const gy = feet ? feet.groundY : -0.86;
    if (sym.com && feet) {
      const top = projectPoint(sym.com, cam, view);
      const g = projectPoint([sym.com[0], gy, sym.com[2]], cam, view);
      const bos = projectPoint([feet.mid[0], gy, feet.mid[2]], cam, view);
      if (top && g) {
        ctx.strokeStyle = "rgba(245,242,235,0.7)"; ctx.setLineDash([4, 4]); ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(top.x, top.y); ctx.lineTo(g.x, g.y); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "#F5F2EB"; ctx.beginPath(); ctx.arc(g.x, g.y, 4.5, 0, TAU); ctx.fill();
      }
      if (bos) {
        ctx.strokeStyle = "#B8532F"; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(bos.x, bos.y, 6, 0, TAU); ctx.stroke();
      }
      if (g && bos && Math.abs(sym.shiftM) > TH.comShift) {
        ctx.strokeStyle = "#FF5A4A"; ctx.fillStyle = "#FF5A4A"; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.moveTo(bos.x, bos.y); ctx.lineTo(g.x, g.y); ctx.stroke();
        const ang = Math.atan2(g.y - bos.y, g.x - bos.x);
        ctx.beginPath();
        ctx.moveTo(g.x, g.y);
        ctx.lineTo(g.x - 10 * Math.cos(ang - 0.4), g.y - 10 * Math.sin(ang - 0.4));
        ctx.lineTo(g.x - 10 * Math.cos(ang + 0.4), g.y - 10 * Math.sin(ang + 0.4));
        ctx.closePath(); ctx.fill();
        ctx.font = "600 12px sans-serif";
        ctx.fillText(sym.shiftDir, g.x + 8, g.y - 8);
      }
    }
    (sym.flags || []).forEach(f => {
      if (f.joint == null || !proj[f.joint]) return;
      const p = proj[f.joint];
      ctx.strokeStyle = "#FF5A4A"; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(p.x, p.y, 11, 0, TAU); ctx.stroke();
      ctx.fillStyle = "#FF5A4A"; ctx.font = "600 12px sans-serif";
      ctx.fillText(f.text, p.x + 12, p.y - 8);
    });
  }

  function renderFrame(ctx, world, cam, opts) {
    const o = opts || {};
    const view = { w: ctx.canvas.width, h: ctx.canvas.height };
    ctx.clearRect(0, 0, view.w, view.h);
    ctx.fillStyle = "#111111";
    ctx.fillRect(0, 0, view.w, view.h);
    const w = world ? toYUp(worldLooksMetric(world) ? world : world) : null;
    const feet = w ? feetOf(w) : null;
    const gy = feet ? feet.groundY : -0.86;
    drawGround(ctx, cam, view, gy);
    if (w) {
      drawShadow(ctx, cam, view, w, gy);
      const sym = o.symmetry || frameSymmetry(world);
      drawSkeleton(ctx, cam, view, w, o.callouts === false ? null : sym);
    } else {
      ctx.fillStyle = "rgba(245,242,235,0.55)";
      ctx.font = "14px sans-serif";
      ctx.fillText("这一帧没有可用的 3D 骨架", 16, 28);
    }
  }

  function bindOrbit(canvas, getCam, setCam, redraw) {
    if (!canvas) return () => {};
    let drag = null, pinch = null;
    const pts = new Map();
    const onDown = e => {
      canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 1) drag = { x: e.clientX, y: e.clientY };
      if (pts.size === 2) {
        const a = [...pts.values()];
        pinch = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
        drag = null;
      }
    };
    const onMove = e => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2 && pinch) {
        const a = [...pts.values()];
        const d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
        if (d > 8) { setCam(zoomCam(getCam(), pinch / d)); pinch = d; redraw(); }
        return;
      }
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag = { x: e.clientX, y: e.clientY };
      setCam(orbitCam(getCam(), dx, dy));
      redraw();
    };
    const onUp = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (!pts.size) drag = null; };
    const onWheel = e => { e.preventDefault(); setCam(zoomCam(getCam(), e.deltaY > 0 ? 1.08 : 0.92)); redraw(); };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.style.touchAction = "none";
    return () => {
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("wheel", onWheel);
    };
  }

  function faultLabelOf(why) {
    const s = String(why || "");
    if (/右肩偏低|右肩低/.test(s)) return "右肩偏低";
    if (/左肩偏低|左肩低/.test(s)) return "左肩偏低";
    if (/耸肩/.test(s)) return "耸肩借力";
    if (/右膝内扣/.test(s)) return "右膝内扣";
    if (/左膝内扣/.test(s)) return "左膝内扣";
    if (/膝内扣/.test(s)) return "膝内扣";
    if (/重心右/.test(s)) return "重心右偏";
    if (/重心左/.test(s)) return "重心左偏";
    if (/腰椎|框架散|腔体/.test(s)) return "腰椎代偿/框架散了";
    if (/右臂偏高/.test(s)) return "右臂偏高";
    if (/左臂偏高/.test(s)) return "左臂偏高";
    if (/晃动|借摆/.test(s)) return "躯干晃动";
    return s.slice(0, 12) || "动作代偿";
  }
  function faultJointOf(why) {
    const s = String(why || "");
    if (/右肩|右臂/.test(s)) return K.rs;
    if (/左肩|左臂/.test(s)) return K.ls;
    if (/耸肩/.test(s)) return K.rs;
    if (/右膝/.test(s)) return K.rk;
    if (/左膝|膝内扣/.test(s)) return K.lk;
    if (/重心|腰椎|框架|晃动|借摆/.test(s)) return K.rh;
    return K.rs;
  }
  function faultFixOf(why) {
    const s = String(why || "");
    if (/耸肩/.test(s)) return "先沉肩，再把重量送出去，肩不要往耳朵靠。";
    if (/肩偏低|臂偏高/.test(s)) return "两边一起抬、一起放，弱侧对镜子找高度。";
    if (/膝内扣/.test(s)) return "膝对脚尖，脚跟踩实，不要让膝盖往里倒。";
    if (/重心/.test(s)) return "重心放回两脚中间，不要把髋推向一侧。";
    if (/腰椎|框架/.test(s)) return "肋骨回落、腰椎中立，框架散了就停组或降重。";
    if (/晃动|借摆/.test(s)) return "躯干稳住，不要借摆把重量甩起来。";
    return "看红圈标出的关节，下一帧先把这个位置改回来。";
  }
  function faultAnnotations(pose, faults, opts) {
    const o = opts || {};
    const scale = o.scale || 1;
    const list = (faults || []).filter(Boolean);
    const items = [];
    list.forEach((f, idx) => {
      const why = f.why || f.label || f.text || "";
      const joint = f.joint != null ? f.joint : faultJointOf(why);
      const p = pose && pose[joint];
      if (!p || !isF(p[0]) || !isF(p[1])) return;
      const x = p[0] * scale, y = p[1] * scale;
      items.push({
        joint, x, y, r: 16 + idx * 2,
        label: faultLabelOf(why),
        fix: faultFixOf(why),
        arrowTo: { x: x + 28, y: y - 22 },
      });
    });
    return { items, banner: items[0] ? items[0].fix : "" };
  }
  function drawVideoFaults(ctx, pose, faults, opts) {
    if (!ctx) return { items: [], banner: "" };
    const pack = faultAnnotations(pose, faults, opts);
    const w = ctx.canvas ? ctx.canvas.width : 320, h = ctx.canvas ? ctx.canvas.height : 240;
    pack.items.forEach(it => {
      ctx.save();
      ctx.strokeStyle = "#FF3B30"; ctx.fillStyle = "#FF3B30"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(it.x, it.y, it.r, 0, TAU); ctx.stroke();
      const ang = Math.atan2(it.y - it.arrowTo.y, it.x - it.arrowTo.x);
      ctx.beginPath(); ctx.moveTo(it.arrowTo.x, it.arrowTo.y); ctx.lineTo(it.x - Math.cos(ang) * it.r, it.y - Math.sin(ang) * it.r); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(it.x - Math.cos(ang) * it.r, it.y - Math.sin(ang) * it.r);
      ctx.lineTo(it.x - Math.cos(ang - 0.4) * (it.r + 10), it.y - Math.sin(ang - 0.4) * (it.r + 10));
      ctx.lineTo(it.x - Math.cos(ang + 0.4) * (it.r + 10), it.y - Math.sin(ang + 0.4) * (it.r + 10));
      ctx.closePath(); ctx.fill();
      ctx.font = "600 13px sans-serif";
      const tw = Math.max(72, ctx.measureText ? ctx.measureText(it.label).width + 16 : 88);
      const px = Math.min(w - tw - 8, it.arrowTo.x + 6), py = Math.max(18, it.arrowTo.y - 10);
      ctx.fillStyle = "rgba(17,17,17,0.88)";
      ctx.fillRect(px, py - 16, tw, 22);
      ctx.fillStyle = "#F5F2EB";
      ctx.fillText(it.label, px + 8, py);
      ctx.restore();
    });
    if (pack.banner) {
      ctx.save();
      ctx.fillStyle = "rgba(17,17,17,0.82)";
      ctx.fillRect(0, h - 36, w, 36);
      ctx.fillStyle = "#F5F2EB"; ctx.font = "600 13px sans-serif";
      ctx.fillText(pack.banner, 12, h - 14);
      ctx.restore();
    }
    return pack;
  }

  function chipText(sym) {
    if (!sym || !sym.ok) return [{ k: "na", t: "这一帧对称指标不足", warn: false }];
    const chips = [];
    chips.push({ k: "com", t: isF(sym.shiftM) ? `${sym.shiftDir} ${Math.round(Math.abs(sym.shiftM) * 100)} cm` : "重心投影不足", warn: !!(sym.shiftDir && sym.shiftDir !== "居中") });
    chips.push({ k: "sh", t: isF(sym.shoulderTiltDeg) ? `肩倾斜 ${r1(sym.shoulderTiltDeg)}°${sym.dropSide ? "　" + sym.dropSide : ""}` : "肩高度不足", warn: !!sym.dropSide });
    chips.push({ k: "pv", t: isF(sym.pelvicTiltDeg) ? `髋倾斜 ${r1(sym.pelvicTiltDeg)}°${sym.pelvicSide ? "　" + sym.pelvicSide : ""}` : "髋高度不足", warn: !!sym.pelvicSide });
    const kl = sym.kneeL && (sym.kneeL.cave ? "左膝内扣" : sym.kneeL.splay ? "左膝外拐" : "左膝轨迹可");
    const kr = sym.kneeR && (sym.kneeR.cave ? "右膝内扣" : sym.kneeR.splay ? "右膝外拐" : "右膝轨迹可");
    chips.push({ k: "kn", t: [kl, kr].filter(Boolean).join("　") || "膝轨迹不足", warn: !!((sym.kneeL && (sym.kneeL.cave || sym.kneeL.splay)) || (sym.kneeR && (sym.kneeR.cave || sym.kneeR.splay))) });
    return chips;
  }

  const API = {
    K, BONES, PRESETS, PRESET_ORDER, TH, SEG,
    packWorldLm, worldLooksMetric, synthWorldFrom2d, captureWorldFrame, ensureWorldSequence,
    detectYUp, toYUp, comOf, feetOf, frameSymmetry, sequenceSymmetry,
    hipSignal, findBottoms, buildTimeline, perFrameFramework,
    defaultCam, camFromPreset, lerpCam, projectPoint, rotatePoint, orbitCam, zoomCam,
    demoSequence, squatWorld, rowWorld, worldToPose2d,
    renderFrame, bindOrbit, chipText,
    faultLabelOf, faultJointOf, faultFixOf, faultAnnotations, drawVideoFaults,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  root.REPLAY3D = API;
})(typeof window !== "undefined" ? window : globalThis);
