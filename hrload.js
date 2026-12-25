/* 知练 CoachMind 心率与训练负荷（为接入手表做准备）
   - 心率区间优先级：① 实测/标定的乳酸阈心率 LTHR →「实测乳酸阈区间」；
     ② 同时有实测最大心率和静息心率 → Karvonen 心率储备区间；
     ③ 否则仍按最大心率百分比（实测 hrMax，或 208 − 0.7 × 年龄，界面标明估算）。
   - 乳酸阈区间按 LTHR 锚定：Z1 <85%，Z2 85–89%，Z3 90–94%，Z4 95–100%（乳酸阈），Z5 >100%。
   - 30 分钟计时测试：有效覆盖 ≥ 25 分钟时，取最后 20 分钟平均心率作为场地估算的 LTHR（非抽血）。
   - 心率负荷用区间加权法（Edwards TRIMP）：每个区间的分钟数 × 区间序号（1–5）求和。
   - 主观负荷（sRPE）= RPE × 分钟，适用于所有训练，仍是负荷监控的主线；心率负荷作为客观补充。
   - 局限：心率反映心肺负担。短跑、力量、跳跃这类单次几秒的训练心率跟不上，心率负荷会严重低估，这类课以 sRPE 为准。
   - 读取手表导出文件：TCX、GPX（含心率扩展）、CSV（时间, 心率）。iPhone 网页 App 读不到“健康”App，
     只能通过导出文件或“快捷指令”用网址参数把当天训练交给本页。
   本库未核对 Edwards TRIMP、年龄公式、Karvonen 公式的原始文献，按教材共识处理。乳酸阈场地测试是经验做法，需教练审核。 */
(function (root) {
  "use strict";
  const isF = Number.isFinite;
  const ZONES = [[0.5, 0.6], [0.6, 0.7], [0.7, 0.8], [0.8, 0.9], [0.9, 1.01]];
  const ZONE_NAMES = ["1 区 恢复", "2 区 有氧基础", "3 区 有氧强化", "4 区 乳酸阈", "5 区 最大强度"];
  const LTHR_ZONE_NAMES = ["1 区 轻松", "2 区 有氧", "3 区 节奏", "4 区 乳酸阈", "5 区 阈上"];
  // 心率负荷不可信的课型：单次用力很短，心率滞后
  const HR_INVALID = /力量|最大力量|爆发|快速伸缩|跳|最高速度|加速|冲刺|举重|高翻|抓举|技术/;
  const HR_TARGET = /低强度有氧|长距离|节奏跑|乳酸阈|最大摄氧量|有氧|恢复/;

  function hrMaxOf(a, today = new Date()) {
    a = a || {};
    if (isF(a.hrMax) && a.hrMax > 120) return { value: a.hrMax, estimated: false };
    if (isF(a.birthYear)) { const age = today.getFullYear() - a.birthYear; return { value: Math.round(208 - 0.7 * age), estimated: true, note: "按年龄估算，个体误差常在 ±10 次/分以上，建议实测" }; }
    return null;
  }
  function hrRestOf(a) {
    return a && isF(a.hrRest) && a.hrRest >= 30 && a.hrRest <= 120 ? a.hrRest : null;
  }
  function lthrOf(a) {
    return a && isF(a.lthr) && a.lthr >= 100 && a.lthr <= 220 ? a.lthr : null;
  }

  function zoneRow(i, name, loBpm, hiBpm, extra) {
    return Object.assign({ i, name, loBpm, hiBpm, label: `${loBpm}–${hiBpm}` }, extra || {});
  }

  // 个体心率区间：有 LTHR 用乳酸阈锚定；否则有最大+静息用心率储备；否则最大心率百分比
  function zonesOf(a, today = new Date()) {
    a = a || {};
    const HM = hrMaxOf(a, today), rest = hrRestOf(a), lthr = lthrOf(a);
    if (lthr) {
      const p = f => Math.round(lthr * f);
      const z2lo = p(0.85), z3lo = p(0.90), z4lo = p(0.95);
      const zones = [
        zoneRow(0, LTHR_ZONE_NAMES[0], Math.max(rest || 0, 0) || 1, Math.max(z2lo - 1, 1), { pct: "<85% LTHR" }),
        zoneRow(1, LTHR_ZONE_NAMES[1], z2lo, z3lo - 1, { pct: "85–89% LTHR" }),
        zoneRow(2, LTHR_ZONE_NAMES[2], z3lo, z4lo - 1, { pct: "90–94% LTHR" }),
        zoneRow(3, LTHR_ZONE_NAMES[3], z4lo, lthr, { pct: "95–100% LTHR" }),
        zoneRow(4, LTHR_ZONE_NAMES[4], lthr + 1, HM && HM.value > lthr ? HM.value : lthr + 20, { pct: ">100% LTHR" }),
      ];
      zones[0].label = `<${z2lo}`;
      zones[4].label = `>${lthr}`;
      return { method: "lthr", source: "实测乳酸阈区间", estimated: false, lthr, hrMax: HM && HM.value, hrRest: rest, zones, names: LTHR_ZONE_NAMES,
        note: a.lthrMethod === "tt30" ? "来自 30 分钟计时测试（最后 20 分钟平均心率），需教练审核" : "按档案中的乳酸阈心率计算，需教练审核" };
    }
    if (HM && !HM.estimated && rest && HM.value > rest + 20) {
      const hrr = HM.value - rest;
      const bpm = f => Math.round(rest + f * hrr);
      const edges = [0.5, 0.6, 0.7, 0.8, 0.9, 1];
      const zones = ZONES.map((_, i) => zoneRow(i, ZONE_NAMES[i], bpm(edges[i]), i === 4 ? HM.value : bpm(edges[i + 1]) - (i < 4 ? 1 : 0), { pct: `${Math.round(edges[i] * 100)}–${Math.round(edges[i + 1] * 100)}% 心率储备` }));
      zones[4].hiBpm = HM.value; zones[4].label = `${zones[4].loBpm}–${HM.value}`;
      return { method: "hrr", source: "心率储备区间（Karvonen）", estimated: false, hrMax: HM.value, hrRest: rest, zones, names: ZONE_NAMES,
        note: "目标心率 = 静息心率 + 强度% ×（最大心率 − 静息心率）" };
    }
    if (HM) {
      const zones = ZONES.map(([lo, hi], i) => {
        const loBpm = Math.round(HM.value * lo), hiBpm = i === 4 ? HM.value : Math.round(HM.value * hi) - 1;
        return zoneRow(i, ZONE_NAMES[i], loBpm, hiBpm, { pct: `${Math.round(lo * 100)}–${Math.round(Math.min(hi, 1) * 100)}% 最大心率` });
      });
      return { method: HM.estimated ? "estimated" : "hrmax", source: HM.estimated ? "最大心率百分比（按年龄估算）" : "最大心率百分比",
        estimated: !!HM.estimated, hrMax: HM.value, hrRest: rest, zones, names: ZONE_NAMES,
        note: HM.estimated ? HM.note : "未标定乳酸阈、也没有静息心率：暂按最大心率百分比" };
    }
    return null;
  }

  function zoneIndex(hr, Z) {
    if (!Z || !isF(hr)) return -1;
    if (Z.method === "lthr") {
      const lthr = Z.lthr, p = f => Math.round(lthr * f);
      if (hr < p(0.85)) return hr >= 30 ? 0 : -1;
      if (hr < p(0.90)) return 1;
      if (hr < p(0.95)) return 2;
      if (hr <= lthr) return 3;
      return 4;
    }
    if (Z.method === "hrr") {
      const hrr = Z.hrMax - Z.hrRest; if (!(hrr > 0)) return -1;
      const f = (hr - Z.hrRest) / hrr;
      if (f < 0.5) return -1;
      const z = ZONES.findIndex(([lo, hi]) => f >= lo && f < hi);
      return z >= 0 ? z : 4;
    }
    const hrMax = typeof Z === "number" ? Z : Z.hrMax;
    if (!(hrMax > 0)) return -1;
    const f = hr / hrMax, z = ZONES.findIndex(([lo, hi]) => f >= lo && f < hi);
    if (z >= 0) return z;
    if (f < 0.5) return -1;
    return 4;
  }

  // samples：[[秒, 心率], ...]，按时间排序；相邻两点之间的时间算给前一个心率（超过 30 秒的间隔视为暂停，不计）
  // hrMaxOrZones：数字时按最大心率百分比（兼容旧测试）；也可传入 zonesOf 的结果
  function zoneMinutes(samples, hrMaxOrZones) {
    const Z = typeof hrMaxOrZones === "number" ? { method: "hrmax", hrMax: hrMaxOrZones } : hrMaxOrZones;
    const mins = [0, 0, 0, 0, 0]; let below = 0, covered = 0;
    for (let i = 0; i + 1 < samples.length; i++) {
      const dt = samples[i + 1][0] - samples[i][0], hr = samples[i][1];
      if (!(dt > 0) || dt > 30 || !isF(hr) || hr < 30 || hr > 240) continue;
      covered += dt;
      const z = zoneIndex(hr, Z);
      if (z >= 0) mins[z] += dt / 60; else below += dt / 60;
    }
    return { mins, below, coveredMin: covered / 60 };
  }
  function edwardsTrimp(mins) { return mins.reduce((s, m, i) => s + m * (i + 1), 0); }

  function meanHr(samples, t0, t1) {
    let sum = 0, w = 0;
    for (let i = 0; i + 1 < samples.length; i++) {
      const a = samples[i][0], b = samples[i + 1][0], hr = samples[i][1];
      if (!(b > a) || b - a > 30 || !isF(hr) || hr < 30 || hr > 240) continue;
      const lo = Math.max(a, t0), hi = Math.min(b, t1);
      if (hi > lo) { sum += hr * (hi - lo); w += hi - lo; }
    }
    return w > 0 ? { mean: sum / w, sec: w } : null;
  }

  // 30 分钟计时测试：最后 20 分钟平均心率 ≈ 场地乳酸阈心率（非抽血）
  function estimateLthrFromTT30(samples) {
    const notes = [];
    if (!samples || samples.length < 10) return { ok: false, notes: ["心率点太少，无法估算乳酸阈"] };
    const Z = zoneMinutes(samples, 200);
    const coveredMin = Z.coveredMin;
    if (coveredMin < 25) return { ok: false, coveredMin, notes: [`有效心率覆盖只有 ${coveredMin.toFixed(1)} 分钟，30 分钟测试至少需要 25 分钟`] };
    const tEnd = samples[samples.length - 1][0], tStart = samples[0][0];
    const spanMin = (tEnd - tStart) / 60;
    if (spanMin < 25) return { ok: false, coveredMin, notes: ["记录时长不足 25 分钟"] };
    const last20 = meanHr(samples, tEnd - 20 * 60, tEnd);
    if (!last20 || last20.sec < 18 * 60) return { ok: false, coveredMin, notes: ["最后 20 分钟心率不完整，请检查手表是否中途脱落"] };
    const firstHalf = meanHr(samples, tEnd - 20 * 60, tEnd - 10 * 60);
    const secondHalf = meanHr(samples, tEnd - 10 * 60, tEnd);
    const lthr = Math.round(last20.mean);
    let driftBpm = null, driftPct = null;
    if (firstHalf && secondHalf) {
      driftBpm = Math.round((secondHalf.mean - firstHalf.mean) * 10) / 10;
      driftPct = firstHalf.mean > 0 ? Math.round((secondHalf.mean - firstHalf.mean) / firstHalf.mean * 1000) / 10 : null;
    }
    const hrs = [];
    for (let i = 0; i < samples.length; i++) {
      if (samples[i][0] >= tEnd - 20 * 60 && isF(samples[i][1]) && samples[i][1] >= 30) hrs.push(samples[i][1]);
    }
    const mu = hrs.reduce((s, v) => s + v, 0) / hrs.length;
    const sd = Math.sqrt(hrs.reduce((s, v) => s + (v - mu) ** 2, 0) / hrs.length);
    if (lthr < 120 || lthr > 210) notes.push(`估算乳酸阈 ${lthr} 次/分超出常见范围，请确认这是全力 30 分钟计时，而不是轻松跑`);
    if (driftPct != null && driftPct > 5) notes.push(`后 10 分钟比前 10 分钟高 ${driftBpm} 次/分（上漂 ${driftPct}%）：配速可能前快后慢，或天热、脱水`);
    else if (driftPct != null && driftPct < -5) notes.push(`后 10 分钟心率下降 ${Math.abs(driftBpm)} 次/分：后程可能减速，乳酸阈会被低估`);
    else notes.push("最后 20 分钟心率较稳，适合作为场地乳酸阈参考");
    if (sd > 8) notes.push(`最后 20 分钟心率波动较大（标准差 ${sd.toFixed(1)}），结果可靠性下降`);
    if (coveredMin < 28) notes.push("有效覆盖不足 28 分钟：可用，但不如完整 30 分钟稳");
    let reliability = "high";
    if (sd > 8 || (driftPct != null && Math.abs(driftPct) > 5) || coveredMin < 28 || lthr < 120 || lthr > 210) reliability = "mid";
    if (sd > 12 || coveredMin < 25 || !last20) reliability = "low";
    notes.push("这是场地估算，不是实验室抽血乳酸阈；生病、高温、前一天大负荷都会让心率偏高。需教练审核。");
    return { ok: reliability !== "low", lthr, coveredMin: Math.round(coveredMin * 10) / 10, last20Mean: Math.round(last20.mean * 10) / 10,
      driftBpm, driftPct, sd: Math.round(sd * 10) / 10, reliability, notes };
  }

  function applyCalibration(a, patch) {
    const out = Object.assign({}, a || {});
    if (!patch) return out;
    if (patch.hrMax === "" || patch.hrMax == null) { if ("hrMax" in patch) delete out.hrMax; }
    else if (isF(Number(patch.hrMax)) && Number(patch.hrMax) > 120 && Number(patch.hrMax) <= 230) out.hrMax = Math.round(Number(patch.hrMax));
    if (patch.hrRest === "" || patch.hrRest == null) { if ("hrRest" in patch) delete out.hrRest; }
    else if (isF(Number(patch.hrRest)) && Number(patch.hrRest) >= 30 && Number(patch.hrRest) <= 120) out.hrRest = Math.round(Number(patch.hrRest));
    if (patch.lthr === "" || patch.lthr == null) {
      if ("lthr" in patch) { delete out.lthr; delete out.lthrDate; delete out.lthrMethod; delete out.lthrPace; }
    } else if (isF(Number(patch.lthr)) && Number(patch.lthr) >= 100 && Number(patch.lthr) <= 220) {
      out.lthr = Math.round(Number(patch.lthr));
      if (patch.lthrDate) out.lthrDate = String(patch.lthrDate);
      if (patch.lthrMethod) out.lthrMethod = String(patch.lthrMethod);
      if (patch.lthrPace != null && patch.lthrPace !== "") out.lthrPace = patch.lthrPace;
    }
    return out;
  }

  function zoneOfHr(hr, a, today) {
    const Z = zonesOf(a, today); if (!Z || !isF(hr)) return null;
    const i = zoneIndex(hr, Z);
    if (i < 0) return { i: -1, name: "低于 1 区", source: Z.source, zones: Z };
    return { i, name: Z.zones[i].name, bpm: Z.zones[i].label, source: Z.source, zones: Z };
  }

  function wantsHrTarget(title, items) {
    const t = String(title || ""), text = t + " " + (items || []).join(" ");
    if (HR_INVALID.test(t) && !/有氧|乳酸阈|节奏跑|低强度/.test(t)) return false;
    if (/^休息/.test(t) || /测试日|比赛/.test(t)) return false;
    if (HR_TARGET.test(t) || /轻松跑|放松跑|轻松有氧|低强度有氧/.test(text)) return true;
    return false;
  }
  function zoneForBlock(title, items) {
    const t = String(title || "");
    if (!wantsHrTarget(t, items)) return null;
    if (/乳酸阈/.test(t)) return 3;
    if (/最大摄氧量/.test(t)) return 4;
    if (/节奏跑/.test(t)) return 2;
    if (/恢复/.test(t) && !/有氧|放松跑|轻松/.test(t + (items || []).join(""))) return 0;
    if (/恢复/.test(t)) return 0;
    return 1;
  }
  function blockHrNote(title, items, a, today) {
    const zi = zoneForBlock(title, items); if (zi == null) return null;
    const Z = zonesOf(a, today); if (!Z) return null;
    const z = Z.zones[zi];
    return `目标心率 ${z.label} 次/分（${z.name}，${Z.source}）`;
  }
  function annotatePlan(PL, a, today) {
    if (!PL || !PL.weeks) return PL;
    PL.weeks.forEach(w => (w.days || []).forEach(d => (d.blocks || []).forEach(b => {
      const note = blockHrNote(b.t, b.items, a, today);
      if (note) b.hrHint = note; else delete b.hrHint;
    })));
    return PL;
  }

  function physioFromHr(hr, a, today) {
    if (!hr) return null;
    const avg = hr.hrAvg, peak = hr.hrPeak;
    const Zavg = isF(avg) ? zoneOfHr(avg, a, today) : null;
    const Zpeak = isF(peak) ? zoneOfHr(peak, a, today) : null;
    let tag = "";
    if (Zpeak && Zpeak.i >= 3) tag = "接近或超过乳酸阈";
    else if (Zavg && Zavg.i <= 1) tag = "轻松有氧区";
    else if (Zavg && Zavg.i === 2) tag = "节奏/有氧强化";
    else if (Zavg && Zavg.i >= 3) tag = "接近或超过乳酸阈";
    return { tag, hrAvg: avg, hrPeak: peak, zone: Zavg && Zavg.name, source: Zavg && Zavg.source, trimp: hr.trimp };
  }

  // 一次训练的负荷汇总：sRPE（主线）+ 心率负荷（补充）+ 可信度说明
  function sessionLoad(sess, a, today) {
    const out = { notes: [] };
    if (isF(sess.rpe) && isF(sess.minutes)) out.srpe = Math.round(sess.rpe * sess.minutes);
    const Z = zonesOf(a || {}, today), HM = hrMaxOf(a || {}, today);
    if (sess.samples && sess.samples.length > 10 && Z) {
      const zm = zoneMinutes(sess.samples, Z);
      out.zoneMin = zm.mins.map(m => Math.round(m * 10) / 10);
      out.trimp = Math.round(edwardsTrimp(zm.mins));
      const hrs = sess.samples.map(s => s[1]).filter(v => isF(v) && v > 30);
      out.hrAvg = Math.round(hrs.reduce((s, v) => s + v, 0) / hrs.length); out.hrPeak = Math.max(...hrs);
      out.zoneSource = Z.source;
      if (Z.estimated) out.notes.push("最大心率是" + (HM && HM.note ? HM.note : "按年龄估算"));
      if (Z.method !== "lthr" && HM && out.hrPeak > HM.value * 1.02) out.notes.push(`本次最高心率 ${out.hrPeak} 超过设定的最大心率 ${HM.value}：请在档案里更新实测最大心率`);
      if (Z.method === "lthr" && out.hrPeak > Z.lthr * 1.08) out.notes.push(`本次最高心率 ${out.hrPeak} 明显高于乳酸阈 ${Z.lthr}：若不是间歇或比赛，请核对手表`);
    } else if (isF(sess.hrAvg) && isF(sess.minutes) && Z) {
      const zi = zoneIndex(sess.hrAvg, Z);
      if (zi >= 0) { out.trimp = Math.round(sess.minutes * (zi + 1)); out.notes.push("没有逐点心率样本：心率负荷按平均心率粗略估算，间歇训练会被低估"); out.zoneSource = Z.source; }
    }
    if (isF(out.trimp) && sess.type && HR_INVALID.test(sess.type)) out.notes.push(`“${sess.type}”这类短时间用力的训练，心率跟不上，心率负荷会明显低估，请以 RPE × 时长为准`);
    if (isF(out.srpe) && isF(out.trimp) && out.trimp > 0 && !(sess.type && HR_INVALID.test(sess.type))) {
      const r = out.srpe / out.trimp;
      if (r > 6) out.notes.push("主观感觉很累，但心率负荷不高：可能是疲劳积累或身体不适，留意明天的状态");
      else if (r < 1.2) out.notes.push("心率负荷高，但主观感觉轻松：可能是天热、脱水、刚生病，或 RPE 记录偏低");
    }
    return out;
  }

  // ---------------- 快捷指令网址 ----------------
  function parseQuery(qs) {
    const out = {};
    String(qs || "").replace(/^[?#]/, "").split("&").forEach(part => {
      if (!part) return;
      const i = part.indexOf("=");
      let k, v;
      try { k = decodeURIComponent((i < 0 ? part : part.slice(0, i)).replace(/\+/g, " ")); v = decodeURIComponent((i < 0 ? "" : part.slice(i + 1)).replace(/\+/g, " ")); }
      catch (e) { k = i < 0 ? part : part.slice(0, i); v = i < 0 ? "" : part.slice(i + 1); }
      if (k) out[k] = v;
    });
    return out;
  }
  function parseSamplesCompact(s) {
    if (!s) return null;
    const samples = [];
    String(s).split(/[,，;；\s]+/).forEach(p => {
      const m = /^(\d+(?:\.\d+)?)[:：](\d+(?:\.\d+)?)$/.exec(p.trim());
      if (m) samples.push([Number(m[1]), Number(m[2])]);
    });
    return samples.length ? samples.sort((a, b) => a[0] - b[0]) : null;
  }
  function ymdOk(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")); }
  function parseImportPayload(input) {
    let search = "", hash = "";
    if (input && typeof input === "object" && (input.search != null || input.hash != null || input.href)) {
      if (input.href) {
        try { const u = new URL(input.href, "https://coachmind.local/"); search = u.search; hash = u.hash; }
        catch (e) { search = input.search || ""; hash = input.hash || ""; }
      } else { search = input.search || ""; hash = input.hash || ""; }
    } else {
      const s = String(input || "");
      const hi = s.indexOf("#"), qi = s.indexOf("?");
      if (qi >= 0) search = s.slice(qi, hi >= 0 && hi > qi ? hi : undefined);
      if (hi >= 0) hash = s.slice(hi);
      if (!search && !hash && /import_hr|hrAvg|minutes=/.test(s)) search = s.startsWith("?") || s.startsWith("#") ? s : "?" + s;
    }
    const q = parseQuery(search);
    // hash 形如 #import_hr=1&minutes=40 或 #import_hr?minutes=40
    const hashBody = String(hash || "").replace(/^#/, "").replace(/^import_hr\?/, "import_hr=1&");
    const h = parseQuery(hashBody);
    const all = Object.assign({}, q, h);
    const flag = all.import_hr;
    if (flag == null && !all.hrAvg && !all.minutes && !all.samples) return null;
    if (flag === "0" || flag === "false") return null;
    // 紧凑写法：import_hr=日期,分钟,平均心率,最高心率,rpe,类型
    if (flag && flag !== "1" && flag !== "true" && /,/.test(flag) && !all.minutes) {
      const c = flag.split(",");
      if (ymdOk(c[0])) all.date = c[0];
      if (c[1]) all.minutes = c[1];
      if (c[2]) all.hrAvg = c[2];
      if (c[3]) all.hrPeak = c[3];
      if (c[4]) all.rpe = c[4];
      if (c[5]) all.type = c[5];
    }
    const num = k => { const v = Number(all[k]); return isF(v) ? v : undefined; };
    const samples = parseSamplesCompact(all.samples);
    const minutes0 = num("minutes"), hrAvg0 = num("hrAvg"), hrPeak0 = num("hrPeak"), rpe0 = num("rpe");
    const minutes = minutes0 > 0 && minutes0 <= 600 ? minutes0 : (samples ? Math.round((samples[samples.length - 1][0] - samples[0][0]) / 60) : undefined);
    const hrAvg = hrAvg0 > 30 && hrAvg0 < 240 ? hrAvg0 : undefined;
    const hrPeak = hrPeak0 > 30 && hrPeak0 < 250 ? hrPeak0 : undefined;
    const rpe = rpe0 >= 0 && rpe0 <= 10 ? rpe0 : undefined;
    if (!(minutes > 0) && !(hrAvg > 0) && !samples) return null;
    const date = ymdOk(all.date) ? all.date : null;
    return { date, minutes, hrAvg, hrPeak, rpe, type: all.type ? String(all.type).slice(0, 40) : "", samples, source: "shortcut" };
  }
  function importUrlTemplate(base) {
    const rootUrl = String(base || "").replace(/[?#].*$/, "").replace(/\/?$/, "/");
    return `${rootUrl}?import_hr=1&date=YYYY-MM-DD&minutes=分钟&hrAvg=平均心率&hrPeak=最高心率&rpe=RPE&type=训练类型`;
  }

  // ---------------- 读取手表导出文件 ----------------
  const tsec = s => Date.parse(s) / 1000;
  function fromPairs(pairs) {
    const ok = pairs.filter(p => isF(p[0]) && isF(p[1])).sort((x, y) => x[0] - y[0]);
    if (ok.length < 2) return null;
    const t0 = ok[0][0];
    return { start: new Date(t0 * 1000).toISOString(), minutes: Math.round((ok[ok.length - 1][0] - t0) / 60), samples: ok.map(p => [p[0] - t0, p[1]]) };
  }
  function parseTCX(text) {
    const pairs = [];
    for (const m of text.matchAll(/<Trackpoint>([\s\S]*?)<\/Trackpoint>/g)) {
      const t = /<Time>([^<]+)<\/Time>/.exec(m[1]), h = /<HeartRateBpm[^>]*>\s*<Value>(\d+)<\/Value>/.exec(m[1]);
      if (t && h) pairs.push([tsec(t[1]), Number(h[1])]);
    }
    return fromPairs(pairs);
  }
  function parseGPX(text) {
    const pairs = [];
    for (const m of text.matchAll(/<trkpt\b[\s\S]*?<\/trkpt>/g)) {
      const t = /<time>([^<]+)<\/time>/.exec(m[0]), h = /<(?:\w+:)?hr>(\d+)<\/(?:\w+:)?hr>/.exec(m[0]);
      if (t && h) pairs.push([tsec(t[1]), Number(h[1])]);
    }
    return fromPairs(pairs);
  }
  // CSV：第一列时间（ISO 时间或秒数），第二列心率；有表头也可以
  function parseCSV(text) {
    const pairs = [];
    for (const line of text.split(/\r?\n/)) {
      const c = line.split(/[,;\t]/).map(x => x.trim().replace(/^"|"$/g, ""));
      if (c.length < 2) continue;
      const t = /^\d+(\.\d+)?$/.test(c[0]) ? Number(c[0]) : tsec(c[0]), h = Number(c[1]);
      if (isF(t) && isF(h)) pairs.push([t, h]);
    }
    return fromPairs(pairs);
  }
  function parseWorkout(name, text) {
    const n = (name || "").toLowerCase();
    if (n.endsWith(".tcx") || /<TrainingCenterDatabase/.test(text)) return parseTCX(text);
    if (n.endsWith(".gpx") || /<gpx\b/.test(text)) return parseGPX(text);
    return parseCSV(text);
  }

  const API = { ZONES, ZONE_NAMES, LTHR_ZONE_NAMES, HR_INVALID, hrMaxOf, hrRestOf, lthrOf, zonesOf, zoneIndex, zoneMinutes, edwardsTrimp,
    sessionLoad, estimateLthrFromTT30, applyCalibration, zoneOfHr, wantsHrTarget, zoneForBlock, blockHrNote, annotatePlan, physioFromHr,
    parseImportPayload, parseSamplesCompact, importUrlTemplate, parseTCX, parseGPX, parseCSV, parseWorkout };
  if (typeof module !== "undefined" && module.exports) module.exports = API; else root.HRLOAD = API;
})(typeof self !== "undefined" ? self : this);
