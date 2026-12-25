/* 知练 CoachMind 中式健身饮食（v2.8）：食材库、按碳循环自动配餐、等量换食材、晨重热量校准。
   纯计算，不碰界面。日期一律用 COACH.ymd / COACH.parseYmd。
   营养值参考《中国食物成分表》常见可食部标准值，并标明生重/熟重/干重；品牌、部位和做法会有偏差，需教练审核。
   本模块不作医疗营养处方。localStorage 只存晨重、配餐勾选、换食材和热量校准。 */
(function (root) {
  "use strict";
  const C = typeof module !== "undefined" && module.exports ? require("./coach.js") : root.COACH;
  const isF = Number.isFinite;
  const r1 = v => Math.round(v * 10) / 10, r0 = v => Math.round(v);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ymd = d => (C && C.ymd ? C.ymd(d) : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
  const parseYmd = s => (C && C.parseYmd ? C.parseYmd(s) : (() => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || "")); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(s); })());
  const todayOf = d => ymd(d instanceof Date ? d : new Date());
  const STORE_KEY = "cm_food_v28";

  const CATS = [
    { k: "protein", name: "蛋白" },
    { k: "carb", name: "碳水" },
    { k: "fat", name: "脂肪" },
    { k: "veg", name: "蔬菜外卖" },
  ];
  const MEALS = [
    { k: "breakfast", name: "早餐", share: 0.25, pShare: 0.25, cShare: 0.22, fShare: 0.25 },
    { k: "lunch", name: "午餐", share: 0.30, pShare: 0.30, cShare: 0.33, fShare: 0.30 },
    { k: "post", name: "练后加餐", share: 0.20, pShare: 0.20, cShare: 0.15, fShare: 0.15 },
    { k: "dinner", name: "晚餐", share: 0.25, pShare: 0.25, cShare: 0.30, fShare: 0.30 },
  ];
  const CARB_CAP = { banana: 200, potato_cooked: 400, sweet_potato: 400, purple_potato: 400, oats_dry: 90, toast_ww: 105, rice_cooked: 450, corn_cooked: 350, bun: 200, noodle_cooked: 400, noodle_dry: 160 };
  const PROTEIN_MIN = { chicken_raw: 80, chicken_cooked: 70, thigh_raw: 80, beef_raw: 80, shank_raw: 80, beef_braised: 60, shrimp_raw: 80, basa_raw: 80, tofu_north: 100, yogurt_greek: 120, egg_white: 66 };
  const STATE = { raw: "生重", cooked: "熟重", dry: "干重", ready: "即食" };

  // 每 100 g 可食部。kcal/p/c/f 为参考值。unitG：1 个或 1 勺对应克数。
  const FOODS = [
    { id: "chicken_raw", name: "鸡胸肉", cat: "protein", state: "raw", kcal: 133, p: 19.4, c: 2.5, f: 5.0, unit: "g", keys: ["鸡胸", "鸡胸肉", "生鸡胸"], hand: { kind: "palm", grams: 100, unit: "掌心", text: "1 掌心生鸡胸约 100 g" }, swap: "protein" },
    { id: "chicken_cooked", name: "鸡胸肉", cat: "protein", state: "cooked", kcal: 177, p: 25.9, c: 3.3, f: 6.7, unit: "g", keys: ["鸡胸", "熟鸡胸", "鸡胸肉"], hand: { kind: "palm", grams: 90, unit: "掌心", text: "1 掌心熟鸡胸约 90 g" }, swap: "protein", note: "按生鸡胸加热失水约 25% 折成熟重" },
    { id: "thigh_raw", name: "去皮鸡腿肉", cat: "protein", state: "raw", kcal: 146, p: 20.2, c: 0.1, f: 6.8, unit: "g", keys: ["鸡腿", "去皮鸡腿"], hand: { kind: "palm", grams: 100, unit: "掌心", text: "1 掌心去皮鸡腿约 100 g" }, swap: "protein", note: "去皮后的常见参考值，带皮会明显更高" },
    { id: "beef_raw", name: "瘦牛肉", cat: "protein", state: "raw", kcal: 106, p: 20.2, c: 1.2, f: 2.3, unit: "g", keys: ["牛肉", "瘦牛肉", "牛腱", "牛腱子"], hand: { kind: "palm", grams: 100, unit: "掌心", text: "1 掌心瘦牛肉约 100 g" }, swap: "protein" },
    { id: "shank_raw", name: "牛腱子", cat: "protein", state: "raw", kcal: 98, p: 20.1, c: 0.5, f: 1.3, unit: "g", keys: ["牛腱", "牛腱子"], hand: { kind: "palm", grams: 100, unit: "掌心", text: "1 掌心牛腱子约 100 g" }, swap: "protein" },
    { id: "beef_braised", name: "卤牛肉", cat: "protein", state: "cooked", kcal: 246, p: 31.4, c: 3.2, f: 11.9, unit: "g", keys: ["卤牛肉", "酱牛肉"], hand: { kind: "palm", grams: 80, unit: "掌心", text: "1 掌心卤牛肉约 80 g" }, swap: "protein", note: "卤制后失水，脂肪和钠通常高于生瘦牛肉" },
    { id: "shrimp_raw", name: "虾仁", cat: "protein", state: "raw", kcal: 93, p: 18.6, c: 2.8, f: 0.8, unit: "g", keys: ["虾", "虾仁"], hand: { kind: "palm", grams: 100, unit: "掌心", text: "1 掌心虾仁约 100 g" }, swap: "protein" },
    { id: "basa_raw", name: "巴沙鱼 / 龙利鱼", cat: "protein", state: "raw", kcal: 90, p: 17.5, c: 0, f: 1.6, unit: "g", keys: ["巴沙", "龙利", "鱼"], hand: { kind: "palm", grams: 100, unit: "掌心", text: "1 掌心鱼片约 100 g" }, swap: "protein", note: "成分表少单列巴沙鱼，此处为常见白肉鱼近似值" },
    { id: "egg", name: "全蛋", cat: "protein", state: "raw", kcal: 144, p: 13.3, c: 2.8, f: 8.8, unit: "个", unitG: 50, keys: ["鸡蛋", "全蛋", "蛋"], hand: { kind: "piece", grams: 50, unit: "个", text: "1 个全蛋可食部约 50 g" }, swap: "protein" },
    { id: "egg_white", name: "蛋清", cat: "protein", state: "raw", kcal: 60, p: 11.6, c: 3.1, f: 0.1, unit: "g", keys: ["蛋清", "蛋白"], hand: { kind: "spoon", grams: 33, unit: "个蛋清", text: "1 个蛋清约 33 g" }, swap: "protein" },
    { id: "whey", name: "乳清蛋白粉", cat: "protein", state: "dry", kcal: 400, p: 80, c: 8, f: 6, unit: "勺", unitG: 30, keys: ["蛋白粉", "乳清", " whey"], hand: { kind: "scoop", grams: 30, unit: "勺", text: "1 平勺约 30 g，先看包装标签" }, swap: "protein", note: "品牌差异大，以包装营养成分表为准" },
    { id: "tofu_north", name: "北豆腐", cat: "protein", state: "ready", kcal: 116, p: 9.2, c: 3.0, f: 8.1, unit: "g", keys: ["豆腐", "北豆腐"], hand: { kind: "palm", grams: 120, unit: "掌心", text: "1 掌心北豆腐约 120 g" }, swap: "protein" },
    { id: "milk_low", name: "低脂牛奶", cat: "protein", state: "ready", kcal: 42, p: 3.4, c: 5.0, f: 1.0, unit: "ml", keys: ["牛奶", "低脂奶"], hand: { kind: "cup", grams: 250, unit: "盒", text: "1 盒约 250 ml" }, swap: "protein" },
    { id: "yogurt_greek", name: "无糖希腊酸奶", cat: "protein", state: "ready", kcal: 59, p: 10.0, c: 3.6, f: 0.4, unit: "g", keys: ["酸奶", "希腊酸奶"], hand: { kind: "cup", grams: 150, unit: "盒", text: "1 小盒约 150 g，选无糖" }, swap: "protein", note: "品牌差异大，避开含糖款" },

    { id: "rice_cooked", name: "米饭", cat: "carb", state: "cooked", kcal: 118, p: 2.6, c: 26.2, f: 0.3, unit: "g", keys: ["米饭", "白饭"], hand: { kind: "fist", grams: 150, unit: "拳头", text: "1 拳头熟米饭约 150 g" }, swap: "carb" },
    { id: "oats_dry", name: "生燕麦片", cat: "carb", state: "dry", kcal: 377, p: 13.2, c: 61.6, f: 6.7, unit: "g", keys: ["燕麦", "麦片"], hand: { kind: "fist", grams: 40, unit: "把", text: "1 把干燕麦约 40 g" }, swap: "carb" },
    { id: "sweet_potato", name: "红薯", cat: "carb", state: "cooked", kcal: 99, p: 1.1, c: 23.1, f: 0.2, unit: "g", keys: ["红薯", "地瓜"], hand: { kind: "fist", grams: 150, unit: "拳头", text: "1 拳头熟红薯约 150 g" }, swap: "carb" },
    { id: "purple_potato", name: "紫薯", cat: "carb", state: "cooked", kcal: 82, p: 1.6, c: 18.5, f: 0.2, unit: "g", keys: ["紫薯"], hand: { kind: "fist", grams: 150, unit: "拳头", text: "1 拳头熟紫薯约 150 g" }, swap: "carb", note: "成分表紫薯条目较少，按蒸熟薯类常见参考值" },
    { id: "corn_cooked", name: "玉米", cat: "carb", state: "cooked", kcal: 112, p: 4.0, c: 22.8, f: 1.2, unit: "g", keys: ["玉米"], hand: { kind: "fist", grams: 150, unit: "根", text: "1 中等玉米粒约 150 g" }, swap: "carb" },
    { id: "potato_cooked", name: "土豆", cat: "carb", state: "cooked", kcal: 69, p: 3.0, c: 15.3, f: 0.1, unit: "g", keys: ["土豆", "马铃薯"], hand: { kind: "fist", grams: 150, unit: "拳头", text: "1 拳头蒸土豆约 150 g" }, swap: "carb" },
    { id: "toast_ww", name: "全麦吐司", cat: "carb", state: "ready", kcal: 246, p: 9.0, c: 43.0, f: 3.4, unit: "片", unitG: 35, keys: ["吐司", "全麦", "面包"], hand: { kind: "slice", grams: 35, unit: "片", text: "1 片全麦吐司约 35 g" }, swap: "carb" },
    { id: "noodle_dry", name: "挂面", cat: "carb", state: "dry", kcal: 348, p: 10.1, c: 76.0, f: 0.7, unit: "g", keys: ["挂面", "干面"], hand: { kind: "fist", grams: 80, unit: "把", text: "1 把干挂面约 80 g" }, swap: "carb" },
    { id: "noodle_cooked", name: "挂面", cat: "carb", state: "cooked", kcal: 110, p: 3.9, c: 22.8, f: 0.4, unit: "g", keys: ["挂面", "面条", "汤面"], hand: { kind: "fist", grams: 180, unit: "拳头", text: "1 拳头熟挂面约 180 g" }, swap: "carb" },
    { id: "bun", name: "馒头", cat: "carb", state: "cooked", kcal: 236, p: 7.8, c: 49.8, f: 1.0, unit: "g", keys: ["馒头"], hand: { kind: "fist", grams: 100, unit: "个", text: "1 个中等馒头约 100 g" }, swap: "carb" },
    { id: "banana", name: "香蕉", cat: "carb", state: "ready", kcal: 93, p: 1.4, c: 22.0, f: 0.2, unit: "根", unitG: 100, keys: ["香蕉"], hand: { kind: "piece", grams: 100, unit: "根", text: "1 根中等香蕉可食部约 100 g" }, swap: "carb" },

    { id: "oil", name: "橄榄油 / 食用油", cat: "fat", state: "ready", kcal: 899, p: 0, c: 0, f: 99.9, unit: "g", keys: ["油", "橄榄油", "食用油"], hand: { kind: "spoon", grams: 10, unit: "勺", text: "1 瓷勺油约 10 g" }, swap: "fat" },
    { id: "nuts", name: "混合坚果", cat: "fat", state: "ready", kcal: 607, p: 20.0, c: 16.0, f: 54.0, unit: "g", keys: ["坚果"], hand: { kind: "palm", grams: 25, unit: "把", text: "1 小把坚果约 25 g" }, swap: "fat" },
    { id: "peanut_butter", name: "纯花生酱", cat: "fat", state: "ready", kcal: 594, p: 25.0, c: 16.0, f: 50.0, unit: "g", keys: ["花生酱"], hand: { kind: "spoon", grams: 15, unit: "勺", text: "1 勺花生酱约 15 g，选无糖纯酱" }, swap: "fat" },
    { id: "avocado", name: "牛油果", cat: "fat", state: "ready", kcal: 171, p: 2.0, c: 7.4, f: 15.3, unit: "g", keys: ["牛油果", "鳄梨"], hand: { kind: "fist", grams: 70, unit: "半个", text: "半个牛油果可食部约 70 g" }, swap: "fat" },

    { id: "broccoli", name: "西兰花", cat: "veg", state: "raw", kcal: 27, p: 3.5, c: 3.7, f: 0.6, unit: "g", keys: ["西兰花", "绿菜花"], hand: { kind: "fist", grams: 150, unit: "拳头", text: "1 拳头西兰花约 150 g，热量很低" }, swap: "veg", note: "低热量蔬菜，配餐里主要用来增加体积" },
    { id: "greens", name: "绿叶菜", cat: "veg", state: "raw", kcal: 14, p: 1.3, c: 2.0, f: 0.5, unit: "g", keys: ["青菜", "油菜", "绿叶菜", "菠菜"], hand: { kind: "fist", grams: 150, unit: "拳头", text: "1 拳头绿叶菜约 150 g，热量很低" }, swap: "veg", note: "低热量提示：清炒也会加油，食堂份量按下面估算项看" },
    { id: "canteen_veg", name: "食堂清炒蔬菜", cat: "veg", state: "cooked", kcal: 70, p: 2.5, c: 5.0, f: 4.5, unit: "g", keys: ["食堂", "清炒", "炒菜"], hand: { kind: "fist", grams: 150, unit: "拳头", text: "食堂 1 份清炒菜约 150–200 g，油往往比家里多" }, swap: "veg", note: "估算提醒：同样一盘菜，食堂用油常让热量翻倍，优先选少油窗口" },
    { id: "takeout_light", name: "外卖轻食", cat: "veg", state: "ready", kcal: 120, p: 12.0, c: 10.0, f: 4.0, unit: "g", keys: ["外卖", "轻食", "沙拉"], hand: { kind: "box", grams: 350, unit: "盒", text: "1 盒轻食约 300–400 g，酱汁另算" }, swap: "veg", note: "估算提醒：酱汁、坚果和沙拉酱很容易把轻食做成高热量" },
    { id: "takeout_rice", name: "外卖盖饭", cat: "carb", state: "cooked", kcal: 150, p: 6.0, c: 22.0, f: 4.0, unit: "g", keys: ["盖饭", "外卖", "盒饭"], hand: { kind: "box", grams: 450, unit: "盒", text: "1 份盖饭约 400–500 g，米饭常超过 1.5 拳头" }, swap: "carb", note: "估算提醒：盖饭碳水偏高，高碳日可以吃，低碳日建议把饭减半并去掉浇汁" },
  ];

  const BY_ID = Object.fromEntries(FOODS.map(f => [f.id, f]));
  const SWAP = {
    protein: ["chicken_raw", "chicken_cooked", "thigh_raw", "beef_raw", "shank_raw", "beef_braised", "shrimp_raw", "basa_raw", "egg", "egg_white", "whey", "tofu_north", "milk_low", "yogurt_greek"],
    carb: ["rice_cooked", "oats_dry", "sweet_potato", "purple_potato", "corn_cooked", "potato_cooked", "toast_ww", "noodle_dry", "noodle_cooked", "bun", "banana", "takeout_rice"],
    fat: ["oil", "nuts", "peanut_butter", "avocado"],
    veg: ["broccoli", "greens", "canteen_veg", "takeout_light"],
  };

  function foodOf(id) { return BY_ID[id] || null; }
  function stateLabel(f) { return f ? (STATE[f.state] || f.state) : ""; }

  function macrosOf(food, grams) {
    const g = Math.max(0, Number(grams) || 0);
    if (!food) return { kcal: 0, p: 0, c: 0, f: 0, grams: 0 };
    const k = g / 100;
    return { kcal: r1(food.kcal * k), p: r1(food.p * k), c: r1(food.c * k), f: r1(food.f * k), grams: r1(g) };
  }

  function addMac(a, b) {
    return { kcal: r1((a.kcal || 0) + (b.kcal || 0)), p: r1((a.p || 0) + (b.p || 0)), c: r1((a.c || 0) + (b.c || 0)), f: r1((a.f || 0) + (b.f || 0)) };
  }
  function zeroMac() { return { kcal: 0, p: 0, c: 0, f: 0 }; }

  function searchFoods(q, cat) {
    const s = String(q || "").trim().toLowerCase();
    return FOODS.filter(f => {
      if (cat && cat !== "all" && f.cat !== cat) return false;
      if (!s) return true;
      const blob = [f.name, f.id, stateLabel(f), ...(f.keys || [])].join(" ").toLowerCase();
      return blob.includes(s);
    });
  }

  function gramsForMacro(food, macro, target) {
    if (!food) return 0;
    const dens = food[macro];
    if (!(dens > 0.2)) return 0;
    return r1(clamp((Number(target) || 0) / dens * 100, 0, 1200));
  }

  function portionLabel(food, grams, mode) {
    if (!food) return "";
    const g = r1(grams);
    const unitBit = food.unitG ? `${r1(g / food.unitG)} ${food.unit}` : `${g} g`;
    if (mode !== "canteen") {
      return food.unitG ? `${unitBit}（${g} g，${stateLabel(food)}）` : `${g} g（${stateLabel(food)}）`;
    }
    const h = food.hand || { grams: 100, unit: "份", text: "" };
    const n = h.grams ? g / h.grams : 0;
    const shown = n >= 0.95 && n <= 1.05 ? `1 ${h.unit}` : `${r1(n)} ${h.unit}`;
    return `${shown} · 约 ${g} g（${stateLabel(food)}）`;
  }

  function defaultPicks(carb) {
    if (carb === "low") {
      return {
        breakfast: { protein: "egg", carb: "oats_dry", fat: "nuts", veg: "greens", drink: "milk_low" },
        lunch: { protein: "basa_raw", carb: "potato_cooked", fat: "oil", veg: "broccoli" },
        post: { protein: "whey", carb: "banana", fat: "peanut_butter", veg: null },
        dinner: { protein: "shrimp_raw", carb: "potato_cooked", fat: "avocado", veg: "greens" },
      };
    }
    if (carb === "high") {
      return {
        breakfast: { protein: "egg", carb: "oats_dry", fat: "nuts", veg: null, drink: "milk_low" },
        lunch: { protein: "chicken_raw", carb: "rice_cooked", fat: "oil", veg: "broccoli" },
        post: { protein: "whey", carb: "banana", fat: null, veg: null },
        dinner: { protein: "beef_raw", carb: "sweet_potato", fat: "oil", veg: "greens" },
      };
    }
    return {
        breakfast: { protein: "egg", carb: "oats_dry", fat: "nuts", veg: null, drink: "milk_low" },
      lunch: { protein: "chicken_cooked", carb: "rice_cooked", fat: "oil", veg: "broccoli" },
      post: { protein: "whey", carb: "banana", fat: null, veg: null },
      dinner: { protein: "basa_raw", carb: "potato_cooked", fat: "oil", veg: "greens" },
    };
  }

  function fillSlot(foodId, role, targetP, targetC, targetF) {
    const food = foodOf(foodId);
    if (!food) return null;
    let grams = 0;
    if (role === "protein") grams = gramsForMacro(food, "p", targetP);
    else if (role === "carb") grams = gramsForMacro(food, "c", targetC);
    else if (role === "fat") grams = gramsForMacro(food, "f", targetF);
    else grams = food.cat === "veg" ? 150 : 80;
    if (food.unitG) grams = Math.max(food.unitG * 0.5, Math.round(grams / (food.unitG / 2)) * (food.unitG / 2));
    else if (grams < (role === "fat" ? 2 : 8)) grams = 0;
    else grams = r0(grams);
    if (!(grams > 0) && role !== "veg") return null;
    const mac = macrosOf(food, grams);
    return { id: food.id, name: food.name, role, state: food.state, stateLabel: stateLabel(food), grams, mac, food };
  }

  function mealFromPicks(mealKey, picks, targets, mode) {
    const items = [];
    let used = zeroMac();
    const drinkOn = picks.drink === "milk_low" || picks.fat === "milk_low" || picks.protein === "milk_low";
    const milkMac = drinkOn ? macrosOf(foodOf("milk_low"), 250) : zeroMac();
    const protein = picks.protein && picks.protein !== "milk_low" ? fillSlot(picks.protein, "protein", Math.max(0, targets.p - milkMac.p), targets.c, targets.f) : null;
    if (protein) items.push(protein);
    const carbNeed = Math.max(0, targets.c - milkMac.c - (protein ? protein.mac.c : 0));
    const carb = picks.carb && picks.carb !== "milk_low" ? fillSlot(picks.carb, "carb", targets.p, carbNeed, targets.f) : null;
    if (carb) {
      const cap = CARB_CAP[carb.id];
      if (cap && carb.grams > cap) {
        const capped = fillSlot(carb.id, "carb", targets.p, foodOf(carb.id).c * cap / 100, targets.f);
        if (capped) {
          capped.grams = cap; capped.mac = macrosOf(foodOf(carb.id), cap);
          items.push(capped);
          const left = Math.max(0, carbNeed - capped.mac.c);
          const extraId = carb.id === "rice_cooked" ? "potato_cooked" : "rice_cooked";
          if (left >= 8) {
            const extra = fillSlot(extraId, "carb", targets.p, left, targets.f);
            if (extra) { extra.role = "carb2"; items.push(extra); }
          }
        } else items.push(carb);
      } else items.push(carb);
    }
    if (drinkOn) {
      const milkFood = foodOf("milk_low");
      items.push({ id: "milk_low", name: milkFood.name, role: "drink", state: milkFood.state, stateLabel: stateLabel(milkFood), grams: 250, mac: milkMac, food: milkFood });
    }
    const veg = picks.veg ? fillSlot(picks.veg, "veg", 0, 0, 0) : null;
    if (veg) items.push(veg);
    used = items.reduce((s, it) => addMac(s, it.mac), zeroMac());
    if (protein && used.p > targets.p + 1.5) {
      const others = used.p - protein.mac.p;
      let need = Math.max(0, targets.p - others);
      if (picks.protein === "egg") need = Math.max(need, 13.3);
      const next = fillSlot(picks.protein, "protein", need, targets.c, targets.f);
      const idx = items.findIndex(it => it.role === "protein");
      if (next) items[idx] = next; else if (idx >= 0) items.splice(idx, 1);
    } else if (protein && picks.protein === "egg" && protein.grams < 100) {
      const next = fillSlot("egg", "protein", 13.3, targets.c, targets.f);
      const idx = items.findIndex(it => it.role === "protein");
      if (next && idx >= 0) items[idx] = next;
    }
    const proteinNow = items.find(it => it.role === "protein");
    const minG = proteinNow && PROTEIN_MIN[proteinNow.id];
    if (proteinNow && minG && proteinNow.grams < minG) {
      const bumped = fillSlot(proteinNow.id, "protein", foodOf(proteinNow.id).p * minG / 100, targets.c, targets.f);
      const idx = items.findIndex(it => it.role === "protein");
      if (bumped && idx >= 0) {
        bumped.grams = minG; bumped.mac = macrosOf(foodOf(proteinNow.id), minG);
        items[idx] = bumped;
      }
    }
    used = items.reduce((s, it) => addMac(s, it.mac), zeroMac());
    const fatNeed = Math.max(0, targets.f - used.f);
    const fatId = picks.fat && picks.fat !== "milk_low" ? picks.fat : (fatNeed >= 3 ? "oil" : null);
    if (fatId && fatNeed >= 2) {
      const fat = fillSlot(fatId, "fat", targets.p, targets.c, fatNeed);
      if (fat) { items.push(fat); used = addMac(used, fat.mac); }
    }
    items.forEach(it => { it.portion = portionLabel(it.food, it.grams, mode); });
    return {
      k: mealKey, name: (MEALS.find(m => m.k === mealKey) || {}).name || mealKey,
      targets, items, totals: used,
      swaps: {
        protein: SWAP.protein, carb: SWAP.carb, fat: SWAP.fat,
      },
    };
  }

  function dayTargetsOf(day) {
    const src = day || {};
    const carbType = src.carb === "high" || src.carb === "low" || src.carb === "mid" ? src.carb
      : src.carbType === "high" || src.carbType === "low" ? src.carbType : "mid";
    const p = Number(src.protein != null ? src.protein : src.p) || 0;
    const c = Number(src.carbG != null ? src.carbG : (typeof src.c === "number" ? src.c : (typeof src.carb === "number" ? src.carb : 0))) || 0;
    const f = Number(src.fat != null ? src.fat : src.f) || 0;
    return {
      kcal: Number(src.kcal) || 0,
      p, c, f, protein: p, carbG: c, fat: f,
      carb: carbType, carbType,
      carbName: src.carbName || (carbType === "high" ? "高碳日" : carbType === "low" ? "低碳日" : "中碳日"),
      date: src.date, day: src.day, parts: src.parts, rest: !!src.rest,
    };
  }

  function planDayMeals(day, opts = {}) {
    const T = dayTargetsOf(day || {});
    const mode = opts.mode === "canteen" ? "canteen" : "scale";
    const picks0 = defaultPicks(T.carb);
    const saved = opts.swaps && typeof opts.swaps === "object" ? opts.swaps : {};
    const meals = MEALS.map(m => {
      const share = m.share;
      const targets = { kcal: r0(T.kcal * share), p: r1(T.p * (m.pShare || share)), c: r1(T.c * (m.cShare || share)), f: r1(T.f * (m.fShare || share)) };
      const picks = Object.assign({}, picks0[m.k], saved[m.k] || {});
      if ((saved[m.k] || {}).drink) picks.drink = saved[m.k].drink;
      return mealFromPicks(m.k, picks, targets, mode);
    });
    const planned = meals.reduce((s, m) => addMac(s, m.totals), zeroMac());
    return { ok: T.kcal > 0 && T.p > 0, date: T.date, carb: T.carb, carbName: T.carbName, targets: T, meals, planned, mode };
  }

  function swapMealFood(plan, mealKey, role, foodId, mode) {
    if (!plan || !plan.meals) return plan;
    const meal = plan.meals.find(m => m.k === mealKey);
    if (!meal) return plan;
    const food = foodOf(foodId);
    if (!food) return plan;
    const nextSwaps = {};
    plan.meals.forEach(m => {
      nextSwaps[m.k] = {};
      ["protein", "carb", "fat", "veg"].forEach(r => {
        const it = m.items.find(x => x.role === r);
        if (it) nextSwaps[m.k][r] = it.id;
      });
      if (m.items.some(x => x.id === "milk_low")) nextSwaps[m.k].drink = "milk_low";
    });
    nextSwaps[mealKey] = Object.assign({}, nextSwaps[mealKey], { [role]: foodId });
    return planDayMeals(plan.targets, { mode: mode || plan.mode, swaps: nextSwaps });
  }

  function eatenTotals(plan, eaten, extras) {
    let tot = zeroMac();
    (plan && plan.meals || []).forEach(m => {
      if (eaten && eaten[m.k]) tot = addMac(tot, m.totals);
    });
    (extras || []).forEach(x => {
      const f = foodOf(x.id);
      if (f) tot = addMac(tot, macrosOf(f, x.grams));
    });
    return tot;
  }

  function remainOf(targets, eaten) {
    return {
      kcal: r0((targets.kcal || 0) - (eaten.kcal || 0)),
      p: r1((targets.p || 0) - (eaten.p || 0)),
      c: r1((targets.c || 0) - (eaten.c || 0)),
      f: r1((targets.f || 0) - (eaten.f || 0)),
    };
  }

  function emptyStore() {
    return { mode: "scale", swaps: {}, eaten: {}, extras: {}, weights: {}, extraKcal: 0, appliedDate: null };
  }

  function sanitizeStore(raw) {
    const s = Object.assign(emptyStore(), raw && typeof raw === "object" ? raw : {});
    s.mode = s.mode === "canteen" ? "canteen" : "scale";
    s.extraKcal = clamp(r0(Number(s.extraKcal) || 0), -400, 400);
    s.appliedDate = /^\d{4}-\d{2}-\d{2}$/.test(s.appliedDate || "") ? s.appliedDate : null;
    const weights = {};
    Object.keys(s.weights || {}).forEach(d => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
      const n = Number(s.weights[d]);
      if (isF(n) && n >= 30 && n <= 250) weights[d] = r1(n);
    });
    s.weights = weights;
    s.swaps = s.swaps && typeof s.swaps === "object" ? s.swaps : {};
    s.eaten = s.eaten && typeof s.eaten === "object" ? s.eaten : {};
    s.extras = s.extras && typeof s.extras === "object" ? s.extras : {};
    return s;
  }

  function memoryBox() {
    if (!memoryBox.m) memoryBox.m = {};
    return memoryBox.m;
  }
  function loadStore(athleteId) {
    const key = STORE_KEY + ":" + (athleteId || "local");
    try {
      if (typeof localStorage !== "undefined") return sanitizeStore(JSON.parse(localStorage.getItem(key) || "null"));
    } catch (e) { /* 忽略 */ }
    return sanitizeStore(memoryBox()[key]);
  }
  function saveStore(athleteId, store) {
    const key = STORE_KEY + ":" + (athleteId || "local");
    const clean = sanitizeStore(store);
    try {
      if (typeof localStorage !== "undefined") localStorage.setItem(key, JSON.stringify(clean));
    } catch (e) { /* 忽略 */ }
    memoryBox()[key] = clean;
    return clean;
  }

  function logWeight(store, kg, date) {
    const s = sanitizeStore(store);
    const d = /^\d{4}-\d{2}-\d{2}$/.test(date || "") ? date : todayOf();
    const n = Number(kg);
    if (!(isF(n) && n >= 30 && n <= 250)) return { ok: false, store: s, error: "请填写 30–250 kg 的空腹体重" };
    s.weights[d] = r1(n);
    return { ok: true, store: s, date: d, kg: s.weights[d] };
  }

  function shiftDate(date, days) {
    const d = parseYmd(date);
    d.setDate(d.getDate() + days);
    return ymd(d);
  }

  function avgRange(weights, endDate, fromBack, toBack) {
    const vals = [];
    for (let i = fromBack; i <= toBack; i++) {
      const d = shiftDate(endDate, -i);
      if (weights[d] != null) vals.push(weights[d]);
    }
    if (!vals.length) return { n: 0, avg: null, dates: [] };
    return { n: vals.length, avg: r1(vals.reduce((s, v) => s + v, 0) / vals.length) };
  }

  function weightTrend(store, today) {
    const s = sanitizeStore(store);
    const end = /^\d{4}-\d{2}-\d{2}$/.test(today || "") ? today : todayOf(today);
    const days = [];
    for (let i = 13; i >= 0; i--) {
      const d = shiftDate(end, -i);
      days.push({ date: d, kg: s.weights[d] == null ? null : s.weights[d] });
    }
    const thisWeek = avgRange(s.weights, end, 0, 6);
    const lastWeek = avgRange(s.weights, end, 7, 13);
    const ready = thisWeek.n >= 3 && lastWeek.n >= 3;
    const delta = ready ? r1(thisWeek.avg - lastWeek.avg) : null;
    const rate = ready && lastWeek.avg ? (thisWeek.avg - lastWeek.avg) / lastWeek.avg : null;
    return {
      days, thisWeek, lastWeek, ready, delta, rate,
      ratePct: rate == null ? null : r1(rate * 1000) / 10,
    };
  }

  function calibrate(store, goal, today) {
    const trend = weightTrend(store, today);
    const g = goal === "fatloss" || goal === "recomp" ? goal : "hypertrophy";
    if (!trend.ready) {
      return {
        ready: false, deltaKcal: 0, trend,
        text: "先连续记录两周晨重（每周至少 3 次），再根据周均体重校准热量。",
      };
    }
    const pct = trend.rate * 100;
    let deltaKcal = 0, text = "";
    if (g === "hypertrophy") {
      if (pct < 0.2) {
        deltaKcal = 150;
        text = pct <= 0.05
          ? "近 2 周周均体重持平，建议日均 +150 kcal（优先加在训练日碳水）。"
          : `近 2 周周均体重只涨了 ${trend.ratePct}%，慢于增肌期望的每周 0.2%–0.5%，建议日均 +150 kcal（优先加在训练日碳水）。`;
      } else if (pct > 0.5) {
        deltaKcal = -150;
        text = `近 2 周周均体重涨了 ${trend.ratePct}%，快于增肌期望的每周 0.2%–0.5%，建议日均 −150 kcal。`;
      } else {
        text = `近 2 周周均体重变化 ${trend.ratePct}%，落在增肌期望的每周 0.2%–0.5%，先保持当前热量。`;
      }
    } else if (g === "fatloss") {
      if (pct > -0.4) {
        deltaKcal = -150;
        text = pct >= -0.05
          ? "近 2 周周均体重几乎没降，建议日均 −150 kcal。"
          : `近 2 周每周下降 ${Math.abs(trend.ratePct)}%，慢于减脂期望的每周 0.4%–0.8%，建议日均 −150 kcal。`;
      } else if (pct < -0.8) {
        deltaKcal = 150;
        text = `近 2 周每周下降 ${Math.abs(trend.ratePct)}%，快于减脂期望的每周 0.4%–0.8%，建议日均 +150 kcal，避免掉太快。`;
      } else {
        text = `近 2 周每周下降 ${Math.abs(trend.ratePct)}%，落在减脂期望的每周 0.4%–0.8%，先保持当前热量。`;
      }
    } else {
      if (Math.abs(pct) < 0.25) text = `近 2 周周均体重变化 ${trend.ratePct}%，维持塑形先保持当前热量。`;
      else if (pct > 0) { deltaKcal = -150; text = `近 2 周体重上升 ${trend.ratePct}%，维持塑形建议日均 −150 kcal。`; }
      else { deltaKcal = 150; text = `近 2 周体重下降 ${Math.abs(trend.ratePct)}%，维持塑形建议日均 +150 kcal。`; }
    }
    return { ready: true, deltaKcal, trend, text, goal: g };
  }

  function applyCalibration(store, suggestion, date) {
    const s = sanitizeStore(store);
    const d = suggestion && suggestion.deltaKcal ? suggestion.deltaKcal : 0;
    s.extraKcal = clamp(s.extraKcal + d, -400, 400);
    s.appliedDate = /^\d{4}-\d{2}-\d{2}$/.test(date || "") ? date : todayOf();
    return s;
  }
  function restoreBaseline(store) {
    const s = sanitizeStore(store);
    s.extraKcal = 0;
    s.appliedDate = null;
    return s;
  }

  function libraryIntegrity() {
    const need = ["chicken_raw", "chicken_cooked", "thigh_raw", "beef_raw", "shank_raw", "beef_braised", "shrimp_raw", "basa_raw", "egg", "egg_white", "whey", "tofu_north", "milk_low", "yogurt_greek", "rice_cooked", "oats_dry", "sweet_potato", "purple_potato", "corn_cooked", "potato_cooked", "toast_ww", "noodle_dry", "noodle_cooked", "bun", "banana", "oil", "nuts", "peanut_butter", "avocado", "broccoli", "greens", "canteen_veg", "takeout_light", "takeout_rice"];
    const missing = need.filter(id => !BY_ID[id]);
    const bad = FOODS.filter(f => !(f.kcal >= 0 && f.p >= 0 && f.c >= 0 && f.f >= 0 && STATE[f.state] && f.hand && f.hand.text));
    const rawCooked = FOODS.filter(f => /鸡胸|挂面/.test(f.name));
    return { ok: !missing.length && !bad.length, missing, bad: bad.map(f => f.id), n: FOODS.length, rawCooked: rawCooked.map(f => f.id + ":" + f.state) };
  }

  const API = {
    CATS, MEALS, FOODS, STATE, STORE_KEY, SWAP,
    foodOf, searchFoods, macrosOf, gramsForMacro, portionLabel, stateLabel,
    planDayMeals, swapMealFood, eatenTotals, remainOf, dayTargetsOf, defaultPicks,
    emptyStore, sanitizeStore, loadStore, saveStore, logWeight, weightTrend, calibrate,
    applyCalibration, restoreBaseline, libraryIntegrity, ymd, parseYmd, todayOf,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = API; else root.FOOD = API;
})(typeof self !== "undefined" ? self : this);
