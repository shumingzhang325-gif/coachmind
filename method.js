/* 知练 CoachMind 训练方法论层：体态因果、框架红线、渐进与分级、先开枪再瞄准饮食。
   纯计算，不碰界面。日期一律用 COACH.ymd / COACH.parseYmd。
   数字与因果来自公开训练笔记的经验模板，需教练审核，不作医疗诊断。
   不含赛前脱水、药物或极端备赛方案。 */
(function (root) {
  "use strict";
  const C = typeof module !== "undefined" && module.exports ? require("./coach.js") : root.COACH;
  const isF = Number.isFinite;
  const r0 = v => Math.round(v);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ymd = d => (C && C.ymd ? C.ymd(d) : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
  const parseYmd = s => (C && C.parseYmd ? C.parseYmd(s) : (() => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || "")); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(s); })());
  const todayOf = d => ymd(d instanceof Date ? d : new Date());

  const REDLINE = "停损红线：框架散了就停组或降重";
  const PAINS = {
    lumbar: "腰酸 / 下背不适",
    knee: "膝痛 / 膝弹响",
    asym: "大小背 / 大小臀 / 高低肩",
    neck: "肩颈紧 / 上斜方紧",
    shoulder: "圆肩 / 翼状肩胛 / 肩弹响",
    anterior: "肩前不适",
  };
  const LABEL_PAIN = {
    apt: "lumbar", ppt: "lumbar", pelvicLateral: "asym", unevenShoulder: "asym",
    kneeValgus: "knee", kneeVarus: "knee", kneeHyper: "knee",
    forwardHead: "neck", roundedShoulder: "shoulder",
  };

  const CAUSE = {
    lumbar: {
      pain: "腰酸",
      root: "先查骨盆是否回正、髋能不能真正屈伸，不要先把腰当问题部位。",
      drills: ["骨盆中立呼吸 6 次", "死虫保持腰椎中立 2×6/侧", "臀桥 2×10，顶端不挺腰"],
    },
    knee: {
      pain: "膝痛或膝弹响",
      root: "先查髋和踝的活动度与力线：足底是否踩稳、膝是否对脚尖、髋是否会屈。膝盖常常是受害者。",
      drills: ["足三点踩实站立 3×20 秒", "踝背屈靠墙 2×8/侧", "蚌式开合 2×12/侧"],
    },
    asym: {
      pain: "大小背、大小臀或高低肩",
      root: "先查骨盆旋转和胸廓位置。弱侧还不能发力、不能承重时，先恢复训练能力，再做对称纠正。",
      drills: ["侧卧呼吸，感受下侧肋骨扩张 6 次/侧", "弱侧单腿站立 3×20 秒", "弱侧臀桥或侧桥 2×8"],
    },
    neck: {
      pain: "肩颈紧、上斜方紧",
      root: "先查胸廓是否被压扁、呼吸是否只会耸肩。让肋骨向两侧和后侧扩张，肩颈才会松下来。",
      drills: ["侧后方肋骨扩张呼吸 6 次", "鳄鱼呼吸或仰卧 90/90 呼吸 6 次", "靠墙站立，呼气时肋骨回落 6 次"],
    },
    shoulder: {
      pain: "圆肩、翼状肩胛或肩弹响",
      root: "先筛查小臂旋前旋后，再看胸廓。然后练前锯肌和下斜方，让肩胛下角贴住肋骨。贴合是下角贴住肋骨，夹紧是两块肩胛往中间挤，两件事不要练反。",
      drills: ["小臂旋前旋后 2×10/侧", "墙滑或俯卧撑顶端把肩胛推开贴合 2×8", "前锯肌推墙 2×10", "俯身 Y 字，感受肩胛下角贴住肋骨 2×8"],
    },
    anterior: {
      pain: "肩前不适",
      root: "卧推开肘取决于肩峰结构。亚洲人二型肩峰较多，肩峰下空间偏小，开肘过大容易撞击。标准要适配结构。",
      drills: ["肩胛贴合俯卧撑顶端 2×8", "弹力带外旋 2×12，肘贴身"],
    },
  };

  const BREATH_DRILLS = [
    "侧后方肋骨扩张呼吸 6 次，先对位再呼吸",
    "肩胛下角贴合：俯卧撑顶端或墙滑 2×8，不要先夹紧肩胛",
  ];

  function uniq(arr) {
    const out = [];
    (arr || []).forEach(x => { if (x && !out.includes(x)) out.push(x); });
    return out;
  }

  function painKeysOf(profile, labels) {
    const p = profile || {};
    const keys = [];
    (p.pains || []).forEach(k => { if (PAINS[k]) keys.push(k); });
    Object.keys(labels || {}).forEach(k => {
      if (labels[k] && labels[k] !== "ok" && LABEL_PAIN[k]) keys.push(LABEL_PAIN[k]);
    });
    if (p.anteriorShoulder || p.acromionType2 || (p.injuries || []).includes("shoulder")) keys.push("anterior");
    if ((p.injuries || []).includes("lumbar")) keys.push("lumbar");
    if ((p.injuries || []).includes("knee")) keys.push("knee");
    return uniq(keys);
  }

  function causalMap(profile, labels) {
    const keys = painKeysOf(profile, labels);
    const items = keys.map(k => Object.assign({ key: k, name: PAINS[k] }, CAUSE[k]));
    const drills = sequenceDrills(items.flatMap(x => x.drills || []), labels, profile);
    return {
      principle: "疼痛部位不是问题部位。先查相邻关节和腔体对位，再谈局部放松或加量。",
      keys, items, drills,
      notes: items.map(x => `${x.pain}：${x.root}`),
    };
  }

  function sequenceDrills(drills, labels, profile) {
    const causal = [];
    painKeysOf(profile, labels).forEach(k => (CAUSE[k].drills || []).forEach(d => causal.push(d)));
    const rest = (drills || []).filter(d => !/夹肩胛|夹紧肩胛/.test(d));
    const ordered = uniq(BREATH_DRILLS.concat(causal, rest));
    const breath = ordered.filter(d => /呼吸|肋骨|对位|贴合|前锯|旋前|旋后|下角/.test(d));
    const weak = ordered.filter(d => /弱侧|单腿|单侧/.test(d) && !breath.includes(d));
    const other = ordered.filter(d => !breath.includes(d) && !weak.includes(d));
    return breath.concat(weak, other);
  }

  function acromionAdapt(profile, ex) {
    const p = profile || {};
    const on = !!(p.acromionType2 || p.anteriorShoulder || (p.injuries || []).includes("shoulder") || (p.pains || []).includes("anterior"));
    if (!on || !ex) return null;
    const id = ex.id || ex;
    if (id === "bench" || id === "inclineBench") {
      return {
        prefer: "dbBench",
        reason: "肩峰二型或肩前不适：卧推开肘过大容易撞击。改哑铃卧推或窄一些的握距，肘角收一点，轨迹走胸中下部。",
        cue: "肘不要死命外展到一条线。肩胛下角贴住凳面，肘约 45–70°，前臂仍接近垂直。",
      };
    }
    if (id === "ohp" || id === "dbPress") {
      return {
        prefer: "landmine",
        reason: "肩峰条件一般时，过头推举改地雷管或微上斜哑铃推，减少肩峰下挤压。",
        cue: "不要强迫推到完全过顶。肋骨下沉，肩胛贴合后再推。",
      };
    }
    if (id === "widePulldown") {
      return {
        prefer: "pulldown",
        reason: "宽握大外展对肩峰下空间不友好，改常规握距下拉。",
        cue: "肘向下向身体侧下方走，不要耸肩。",
      };
    }
    return { prefer: null, reason: "已开启肩峰适配：推类动作收肘、调握距，必要时改哑铃或器械。", cue: "开肘角度按自己的肩峰空间来，不套别人的开肘。" };
  }

  function isFreeWeight(ex) {
    if (!ex) return false;
    const eq = ex.equip || [];
    const machine = eq.some(k => k === "cable" || k === "machinePress" || k === "pulldown" || k === "legs" || k === "smith");
    const free = eq.some(k => k === "rack" || k === "dumbbell" || k === "pullup" || k === "bench");
    if (machine && !free) return false;
    if (eq.includes("band") && !free && !machine) return true;
    return free && !eq.includes("smith");
  }
  function isCompound(ex) {
    return !!(ex && ["squat", "hinge", "hpress", "vpress", "hpull", "vpull", "lunge"].includes(ex.pattern));
  }

  function orderMain(main, byEx) {
    const rows = (main || []).slice();
    const scored = rows.map((m, i) => {
      const ex = byEx ? byEx(m.id) : null;
      const free = isFreeWeight(ex);
      const compound = m.compound || isCompound(ex);
      let rank = 3;
      if (free && compound) rank = 0;
      else if (free) rank = 1;
      else if (compound) rank = 2;
      return { m, i, rank };
    });
    scored.sort((a, b) => a.rank - b.rank || a.i - b.i);
    const freeComp = scored.filter(x => x.rank === 0).map(x => x.m);
    const rest = scored.filter(x => x.rank !== 0).map(x => x.m);
    return freeComp.slice(0, 2).concat(rest, freeComp.slice(2));
  }

  function liftTier(profile) {
    const p = profile || {};
    const t = p.tierCheck && typeof p.tierCheck === "object" ? p.tierCheck : {};
    const framework = t.framework === true || t.framework === "ok";
    const recover = t.recover === true || t.recover === "ok";
    const progress = t.progress === true || t.progress === "ok";
    const advanced = framework && recover && progress && p.layoff === "none";
    return {
      advanced,
      name: advanced ? "高阶" : "一般 / 恢复训练",
      reason: advanced
        ? "框架稳、恢复跟得上、数据在涨，可以逐步提高容量，但仍以框架为前提。"
        : "判断水平不看训练年限，看三件事：动作框架稳不稳、恢复跟不跟得上、数据涨不涨。三项未齐，先做直接组，一组一组把质量做完。",
      protocol: advanced ? "advanced" : "straight",
    };
  }

  function schemeFor(profile, adapt, compound) {
    const tier = liftTier(profile);
    const rir = (adapt && adapt.rir) || [1, 2];
    let sets = compound ? 3 : 2;
    if (tier.advanced && profile && profile.goal === "hypertrophy") sets = compound ? 4 : 3;
    if (profile && profile.goal === "fatloss") sets = compound ? 3 : 2;
    if (adapt && adapt.setFactor) sets = Math.max(2, Math.round(sets * adapt.setFactor));
    const ready = readinessOf(profile);
    if (ready.deload) sets = Math.max(2, Math.round(sets * 0.6));
    const reps = compound ? ((adapt && adapt.active) || !tier.advanced ? "8–10" : "6–10") : "10–15";
    const rest = compound ? 150 : 75;
    const kind = tier.advanced ? "容量组" : "直接组";
    return {
      sets, reps, rir: `${rir[0]}–${rir[1]}`, rest, tier, kind,
      text: `${sets} × ${reps}　${kind}　RIR ${rir[0]}–${rir[1]}　组间 ${rest} 秒`,
    };
  }

  function readinessOf(profile) {
    const r = (profile && profile.readiness) || {};
    const keys = ["train", "sleep", "appetite", "mood", "neat"];
    const vals = keys.map(k => Number(r[k])).filter(n => n >= 1 && n <= 5);
    if (vals.length < 3) {
      return { known: false, deload: false, hold: false, score: null, text: "还没有足够的状态记录。先记下训练状态、睡眠、食欲、情绪和日常活动量，再决定要不要加重量。" };
    }
    const avg = vals.reduce((s, v) => s + v, 0) / vals.length;
    const low = vals.filter(v => v <= 2).length;
    const deload = avg <= 2.6 || low >= 2;
    const hold = !deload && (avg < 3.4 || low >= 1);
    return {
      known: true, deload, hold, score: Math.round(avg * 10) / 10, low,
      text: deload
        ? "恢复还没有回来：训练状态、睡眠、食欲、情绪或日常活动量偏低。先减载或维持，不要叠加神经疲劳。"
        : hold
          ? "状态一般：本周维持重量，先把框架做稳，暂不加重量。"
          : "状态已回调：可以在框架不散的前提下小步渐进。",
    };
  }

  function microProgress(prev, curr, opts) {
    const o = opts || {};
    const frameworkOk = o.frameworkOk !== false;
    const ready = o.readiness || { deload: false, hold: false };
    if (!curr) return { action: "none", deltaKg: 0, text: "还没有可对比的记录。" };
    if (ready.deload) return { action: "deload", deltaKg: 0, text: "恢复未回调，先减载或维持，不加重量。" };
    if (!frameworkOk) return { action: "hold", deltaKg: 0, text: `${REDLINE}。动作质量没守住，先退回或维持，不加重量。` };
    if (ready.hold) return { action: "hold", deltaKg: 0, text: "状态一般，本周只巩固，不加重。" };
    if (prev && curr.kg === prev.kg && curr.reps > prev.reps) {
      return { action: "reps", deltaKg: 0, text: `同重量次数从 ${prev.reps} 提到 ${curr.reps}。次数走到目标上限、框架仍在，再考虑加重。` };
    }
    if (prev && curr.kg > prev.kg) {
      const jump = curr.kg - prev.kg;
      if (jump > 2.5 + 1e-6) return { action: "tooFast", deltaKg: 2.5, text: `这次加重 ${jump} kg，跳得偏大。下次按一边 1.25 kg（合计 2.5 kg）小步走，并确认框架还在。` };
      return { action: "up", deltaKg: jump, text: `重量从 ${prev.kg} kg 加到 ${curr.kg} kg。确认框架没散，再巩固这一档。` };
    }
    if (prev && curr.kg === prev.kg && curr.reps >= (o.repCap || 10) && frameworkOk) {
      return { action: "suggest", deltaKg: 2.5, text: "框架还在、次数已到上限：下次一边加 1.25 kg（合计 2.5 kg）。每周最多动一个变量。" };
    }
    return { action: "hold", deltaKg: 0, text: "先把这一档做稳。渐进是在可恢复范围内长期向上，不是每次都更重。" };
  }

  function extrema(rows, key, fn) {
    const vs = (rows || []).map(m => m && isF(m[key]) ? m[key] : NaN).filter(isF);
    return vs.length ? fn(vs) : NaN;
  }
  function mean(rows, key) {
    return extrema(rows, key, vs => vs.reduce((s, v) => s + v, 0) / vs.length);
  }

  function frameworkCheck(move, series, profile) {
    const rows = (series && series.rows) || [];
    const pat = move && move.pattern;
    const name = (move && (move.name || move.id)) || "";
    const hits = [];
    const maxTrunk = extrema(rows, "trunk", vs => Math.max(...vs));
    const minKnee = extrema(rows, "knee", vs => Math.min(...vs));
    const minHip = extrema(rows, "hip", vs => Math.min(...vs));
    const shin = mean(rows, "shin");
    const shrug = extrema(rows, "shrug", vs => Math.max(...vs));
    const flare = extrema(rows, "elbowOut", vs => Math.max(...vs));
    const heave = (() => {
      const ys = rows.map(m => m && isF(m.hipY) ? m.hipY : NaN).filter(isF);
      if (ys.length < 6) return NaN;
      return Math.max(...ys) - Math.min(...ys);
    })();
    const torso = extrema(rows, "torso", vs => Math.max(...vs));
    const shrugTh = isF(torso) ? torso * 0.08 : 12;

    if (isF(maxTrunk) && maxTrunk > 52) {
      hits.push({ key: "cavity", segment: "腔体 / 脊柱", text: `躯干倾角最大约 ${Math.round(maxTrunk)}°，腔体对位或脊柱中立可能已经散了。` });
    }

    if (pat === "squat" || /深蹲/.test(name)) {
      const shinVertical = isF(shin) && shin < 12;
      const hingeDump = isF(minHip) && minHip < 55 && isF(maxTrunk) && maxTrunk > 42;
      if (shinVertical && (hingeDump || (isF(maxTrunk) && maxTrunk > 48))) {
        hits.push({
          key: "falseHinge", segment: "髋 / 腰椎",
          text: "小腿几乎垂直，却靠过度屈髋把身体折下去，腰椎容易跟着代偿。真正的屈髋是骨盆绕股骨头转，脊柱保持中立；假屈髋是腰椎弯曲冒充髋屈。",
        });
      }
      if (isF(minKnee) && isF(shin) && shin < 10 && minKnee < 100) {
        hits.push({ key: "shin", segment: "踝 / 膝", text: "为了小腿垂直而限制膝前移时，先看髋膝踝是否一起工作，不要用腰去凑深度。" });
      }
    }

    if (pat === "hpull" || /划船/.test(name)) {
      if (isF(heave) && isF(torso) && heave > torso * 0.18) {
        hits.push({ key: "heave", segment: "腰", text: "拉的时候躯干起伏偏大，是腰在借力。躯干应像一块木板，重量宁轻勿借。" });
      }
      if (isF(flare) && flare > 0.55) {
        hits.push({ key: "flare", segment: "后束 / 斜方", text: "肘往外飞，后束和斜方在抢活。肘应往髋部方向拉。" });
      }
      if (/杠铃划船|划船/.test(name) && /胸|高/.test((profile && profile.rowCue) || "")) {
        hits.push({ key: "barHigh", segment: "上背", text: "杠铃轨迹往胸口走，练的是上背，不是背阔。练背阔应拉向下腹。" });
      }
      const barHigh = extrema(rows, "barHigh", vs => Math.max(...vs));
      if (isF(barHigh) && barHigh > 0.55) {
        hits.push({ key: "barHigh", segment: "上背", text: "杠铃或把手终点偏高、靠近胸口，目标容易从上背滑走。练背阔时拉向下腹。" });
      }
    }

    if (/侧平举|lateral/i.test(name) || (move && move.id === "lateral") || (move && move.id === "cableLateral")) {
      if (isF(shrug) && shrug > shrugTh) {
        hits.push({ key: "shrug", segment: "上斜方", text: "侧平举出现耸肩，斜方在抢。肩胛应灵活配合肱骨，不沉肩锁死，也不耸肩。" });
      }
      const swing = (() => {
        const xs = rows.map(m => m && m.wrist ? m.wrist[0] : NaN).filter(isF);
        if (xs.length < 6) return NaN;
        let acc = 0;
        for (let i = 2; i < xs.length; i++) acc += Math.abs(xs[i] - 2 * xs[i - 1] + xs[i - 2]);
        return acc / xs.length;
      })();
      if (isF(swing) && swing > 6) {
        hits.push({ key: "swing", segment: "惯性", text: "侧平举有甩动借惯性的迹象。中束靠精准，不靠把哑铃甩起来。" });
      }
      const drift = extrema(rows, "forwardDrift", vs => Math.max(...vs));
      if (isF(drift) && drift > 0.18) {
        hits.push({ key: "drift", segment: "前束", text: "轨迹往前飞，离开肩胛平面，容易练成前束。肘往两侧远处送，走肩胛平面。" });
      }
      if (isF(shrug) && shrug < -shrugTh * 1.4) {
        hits.push({ key: "lockScap", segment: "肩胛", text: "沉肩沉到肩胛锁死。侧平举要肩胛灵活贴合，不是把肩胛钉住。" });
      }
    }

    const broken = hits.length > 0;
    return {
      ok: !broken,
      broken,
      redline: broken ? REDLINE : "",
      hits,
      segments: uniq(hits.map(h => h.segment)),
      text: broken
        ? `${REDLINE}。代偿部位：${uniq(hits.map(h => h.segment)).join("、")}。重量可以降、组数可以减，框架不能散。`
        : "框架还在：腔体对位、肩胛贴合、下肢力线和脊柱中立可作为训练参考。标准按你的结构适配，不套一条死角度。",
    };
  }

  function fireAimBase(profile) {
    const sex = profile && profile.sex === "女" ? "女" : "男";
    const kcal = sex === "女" ? 1900 : 2400;
    return { sex, kcal, split: { carb: 0.50, protein: 0.30, fat: 0.20 } };
  }

  function fireAimMacros(kcal, sex) {
    const k = Math.max(1200, r0(kcal));
    let fatG = r0(k * 0.20 / 9);
    const fatLo = r0(k * 0.15 / 9), fatHi = r0(k * 0.25 / 9);
    const lazy = (sex === "女" ? 50 : (k >= 2400 ? 70 : 60));
    if (fatG < 50 && lazy >= 50 && k * 0.25 / 9 >= 50) fatG = Math.min(fatHi, Math.max(fatG, 50));
    fatG = clamp(fatG, fatLo, fatHi);
    const proteinG = r0(k * 0.30 / 4);
    const carbG = Math.max(40, r0((k - proteinG * 4 - fatG * 9) / 4));
    const used = proteinG * 4 + carbG * 4 + fatG * 9;
    return { kcal: r0(used), protein: proteinG, carb: carbG, fat: fatG, split: "5:3:2" };
  }

  function whyNotMultiplier() {
    return "倍数饮食会误导：同样 100 kg，职业运动员和肥胖者不能按同一个克数吃脂肪；40 kg 的人吃 6 倍碳水可能不到一天所需，100 kg 的人吃 6 倍又会直接盈余。先给一个能执行的初始热量，观察两周再瞄准。";
  }

  function weeklyAdjust(opts) {
    const o = opts || {};
    const sex = o.sex === "女" ? "女" : "男";
    const goal = o.goal === "fatloss" || o.goal === "recomp" ? o.goal : "hypertrophy";
    const days = Number(o.observeDays) || 0;
    if (days < 14) {
      return { ready: false, deltaKcal: 0, branch: "observe", text: "先按初始计划观察两周，记下晨重、训练和状态，再按周微调。先开枪，再瞄准。" };
    }
    const ratePct = Number(o.ratePct);
    if (goal === "fatloss" && isF(ratePct) && ratePct <= -1) {
      return { ready: true, deltaKcal: 150, branch: "rapidLoss", text: `体重下降超过每周 1%（约 ${Math.abs(ratePct).toFixed(2)}%/周）：先把热量加回 150 kcal/天，避免掉太快、掉肌肉。` };
    }
    const plateau = plateauDiagnose(o);
    if (plateau.hit) return plateau;
    const stall = !!o.stall;
    const strengthDrop = !!o.strengthDrop;
    const gainingFat = !!o.gainingFat;
    if (goal === "fatloss") {
      if (!stall) return { ready: true, deltaKcal: 0, branch: "keep", text: "减脂体重还在下降，继续吃到瓶颈，先不改热量。" };
      const cut = sex === "女" ? 100 : 200;
      return { ready: true, deltaKcal: -cut, branch: "cutCarb", text: `减脂遇到瓶颈：本周从碳水里减 ${cut} kcal（${sex === "女" ? "女" : "男"}）。观察，不要同时改训练和饮食两个变量。` };
    }
    if (goal === "hypertrophy") {
      if (gainingFat) {
        return { ready: true, deltaKcal: 0, branch: "auditTrain", text: "增肌期体重涨得偏快、脂肪感明显：先审视训练容量、动作质量和有没有真正渐进超负荷，不要立刻减热量。" };
      }
      if (stall || strengthDrop) {
        return { ready: true, deltaKcal: 250, branch: "addCarb", text: "增肌两周不涨或力量下滑：本周碳水加 250 kcal。" };
      }
      return { ready: true, deltaKcal: 0, branch: "keep", text: "体重和力量还在按目标走，先保持当前热量。" };
    }
    return { ready: true, deltaKcal: 0, branch: "keep", text: "维持塑形先保持当前热量，只在趋势明确偏离时微调。" };
  }

  function plateauDiagnose(opts) {
    const o = opts || {};
    if (!o.plateau) return { hit: false };
    const lowEnergy = !!o.lowEnergy;
    const neatDrop = !!o.neatDrop;
    if (lowEnergy || neatDrop) {
      return {
        hit: true, ready: true, deltaKcal: 250, branch: "reverse",
        trainCutDays: 6,
        text: "平台期同时精力差、日常活动量下降：先反向饮食，热量加 200–300 kcal，训练量下调 5–7 天，把代谢拉回来。继续少吃并强迫多动，容易暴食崩溃。",
      };
    }
    return {
      hit: true, ready: true, deltaKcal: -150, branch: "cutSmall",
      text: "平台期但精力正常、日常活动量没有下降：热量可能偏高，先减 100–200 kcal 再观察。不是每天进步才叫进步。",
    };
  }

  function cyclePhase(day) {
    const d = Number(day);
    if (!(d >= 1 && d <= 28)) return null;
    if (d <= 5) return { id: "menses", name: "经期", days: "第 1–5 天", tip: "雌激素偏低，食欲可能较差，失血容易缺铁。适量碳水、蛋白质和优质脂肪，可安排动物内脏等补铁食物。不作医疗处方。" };
    if (d <= 14) return { id: "follicular", name: "卵泡期", days: "第 6–14 天", tip: "雌激素上升，胰岛素敏感度较高，代谢和力量往往更好。可多吃碳水、优质蛋白和优质脂肪，Omega-3 有助抗炎。" };
    if (d <= 17) return { id: "ovulatory", name: "排卵期", days: "第 15–17 天", tip: "雌激素达峰，孕激素上升，胰岛素敏感度下降但饥饿感可能更强。选低脂肪、高质量碳水和强饱腹食物，蛋白质要够。" };
    return { id: "luteal", name: "黄体期", days: "第 18–28 天", tip: "孕激素偏高、雌激素下降，胰岛素敏感度较低。碳水可略降、蛋白质保持充足，注意钙镁，帮助应对经前不适。" };
  }

  function cycleDayOf(profile, today) {
    const start = profile && profile.cycleStart;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start || "")) return null;
    const a = parseYmd(start), b = parseYmd(todayOf(today));
    const diff = Math.round((b - a) / 864e5);
    if (!isF(diff) || diff < 0) return null;
    return (diff % 28) + 1;
  }

  function nutritionCards(profile, today) {
    const p = profile || {};
    const cards = [
      { id: "surplus", title: "增肌盈余分给碳水和蛋白", text: "热量盈余时脂肪 4–8 小时就能重新储存，碳水和蛋白质转成脂肪要走更长的代谢路径。盈余优先给碳水和蛋白质，脂肪吃够即可，不要靠花生酱、坚果不知不觉超标。" },
      { id: "fasted", title: "不提倡空腹力量训练", text: "晨起皮质醇偏高、肝糖原偏低，可能出现力量暂时不差、但容量很快崩掉的假象。长期空腹力训不利于增肌。偶尔避不开时：先喝约 20 g 葡萄糖水或蜂蜜水，再补约 10 g EAA 或 20 g 分离乳清，并带上电解质。" },
      { id: "powder", title: "蛋白粉放在两个窗口", text: "蛋白粉释放快、维持弱，最适合晨起和练后这两个容易负氮的窗口。其他餐次仍以固体蛋白为主，不要把全天蛋白都换成粉。" },
      { id: "caffeine", title: "咖啡因一天不超过 400 mg", text: "普通人日常咖啡因不建议超过 400 mg。过量常见情绪不稳、暴食、失眠、食欲起伏。咖啡是透支神经，练中补糖是能源，两者不是一回事。" },
      { id: "fiber", title: "便秘先换可溶纤维", text: "花菜、西兰花、卷心菜梗多、不可溶纤维多，容易吸水成硬团。可增加叶片菜、燕麦、香蕉、牛油果、奇亚籽、洋车前子壳粉和豆类，食材不要长期只吃那几样。" },
    ];
    const showCycle = p.sex === "女" || p.showCycle;
    if (showCycle) {
      const day = cycleDayOf(p, today) || p.cycleDay;
      const phase = cyclePhase(day);
      cards.push({
        id: "cycle", title: "女性四周饮食参考",
        text: phase
          ? `${phase.name}（${phase.days}）：${phase.tip}`
          : "可在建档里填写最近一次月经开始日。经期 1–5、卵泡期 6–14、排卵期 15–17、黄体期 18–28。这是训练饮食参考，不是医疗建议。",
        phase,
      });
    }
    return cards;
  }

  function observeDays(planStart, today) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(planStart || "")) return 0;
    return Math.max(0, Math.round((parseYmd(todayOf(today)) - parseYmd(planStart)) / 864e5));
  }

  const API = {
    REDLINE, PAINS, CAUSE, BREATH_DRILLS,
    causalMap, sequenceDrills, painKeysOf, acromionAdapt,
    isFreeWeight, isCompound, orderMain, liftTier, schemeFor, readinessOf, microProgress,
    frameworkCheck, fireAimBase, fireAimMacros, whyNotMultiplier, weeklyAdjust, plateauDiagnose,
    cyclePhase, cycleDayOf, nutritionCards, observeDays, ymd, parseYmd, todayOf,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = API; else root.METHOD = API;
})(typeof self !== "undefined" ? self : this);
