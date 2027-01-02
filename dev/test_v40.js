// v4.0：项目卡真实照片、动作示范 URL、照片卡对比度
const fs = require("fs");
const path = require("path");

if (typeof localStorage === "undefined") {
  const mem = {};
  global.localStorage = {
    getItem: k => (Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null),
    setItem: (k, v) => { mem[k] = String(v); },
    removeItem: k => { delete mem[k]; },
  };
}

const SPORTLIB = require("../sports.js");
const MOVES = require("../moves.js");
const PHOTOS = require("../move-photos.js");

let fail = 0;
const check = (ok, msg) => { console.log((ok ? "✓ " : "✗ ") + msg); if (!ok) fail++; };

function jpegInfo(file) {
  const buf = fs.readFileSync(file);
  if (buf.length < 100 || buf[0] !== 0xff || buf[1] !== 0xd8) return { ok: false, bytes: buf.length };
  return { ok: true, bytes: buf.length };
}

console.log("项目卡照片");
{
  check(SPORTLIB.SPORTS.length === 12, `项目库 12 个（现在 ${SPORTLIB.SPORTS.length}）`);
  SPORTLIB.SPORTS.forEach(s => {
    const file = path.join(__dirname, "..", "img", `sport-${s.id}.jpg`);
    const exists = fs.existsSync(file);
    const info = exists ? jpegInfo(file) : { ok: false, bytes: 0 };
    check(exists && info.ok && info.bytes > 8000, `${s.name} 有有效 JPEG（${info.bytes} 字节）`);
    check(PHOTOS.sportPhoto(s.id) === `img/sport-${s.id}.jpg`, `${s.id} 回退路径指向本站照片`);
  });
  const dive = jpegInfo(path.join(__dirname, "..", "img", "sport-diving.jpg"));
  const hyp = jpegInfo(path.join(__dirname, "..", "img", "sport-hypertrophy.jpg"));
  check(dive.ok && dive.bytes < 200000, "跳水照片已换成较小的真实跳水 JPEG");
  check(hyp.ok && hyp.bytes < 150000, "增肌照片小于 150 KB");
}

console.log("\n动作示范照片");
{
  const cat = MOVES.catalog();
  check(cat.length >= 149, `动作库至少 149 个（现在 ${cat.length}）`);
  let mapped = 0, fallback = 0, bad = [];
  cat.forEach(m => {
    const rec = PHOTOS.of(m.id);
    const real = rec && typeof rec.img === "string" && rec.img.length > 8 &&
      (rec.img.startsWith(PHOTOS.CDN) || /^img\/sport-[a-z]+\.jpg$/.test(rec.img));
    const html = PHOTOS.html(m.id, m.name);
    const htmlOk = /loading="lazy"/.test(html) && /MOVEPHOTOS\.fail/.test(html) && /<img /.test(html) && !/<svg/.test(html);
    if (!real || !htmlOk) bad.push(m.id);
    if (rec && rec.matched) {
      mapped++;
      if (!rec.img.startsWith("https://cdn.jsdelivr.net/gh/yuhonas/free-exercise-db@main/exercises/")) bad.push(m.id + ":cdn");
      if (rec.end && !rec.end.startsWith(PHOTOS.CDN)) bad.push(m.id + ":end");
    } else {
      fallback++;
      if (!rec || !fs.existsSync(path.join(__dirname, "..", rec.img))) bad.push(m.id + ":fb");
    }
  });
  check(bad.length === 0, `每个动作都解析到真实照片 URL${bad.length ? "：" + bad.slice(0, 8).join(",") : ""}`);
  check(mapped >= 140, `至少 140 个动作匹配到公共领域示范（现在 ${mapped}）`);
  check(fallback >= 1, `无精确匹配的动作走本地项目照片（现在 ${fallback}）`);
  ["stand", "ohs", "shoulder", "hinge"].forEach(k => {
    const rec = PHOTOS.scanOf(k);
    check(rec.img.startsWith(PHOTOS.CDN), `扫描步骤 ${k} 有真实示范照片`);
  });
  const warm = PHOTOS.fromText("弹力带面拉 2×15");
  check(warm.img.includes("Band_Pull_Apart"), "热身「弹力带面拉」匹配到弹力带示范");
  const html = PHOTOS.html("squat", "深蹲");
  check(/看结束姿势/.test(html), "有结束帧时提供一键切换");
}

console.log("\n界面与缓存");
{
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const app = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  const sw = fs.readFileSync(path.join(__dirname, "..", "sw.js"), "utf8");
  check(/linear-gradient\(to top, rgba\(17,17,17,0\.82\) 0%, rgba\(17,17,17,0\.28\) 55%, rgba\(17,17,17,0\.08\) 100%\)/.test(html), "照片卡有底部暗渐变");
  check(/\.sport\.photo b[\s\S]{0,120}#F5F2EB/.test(html) && /rgba\(245,242,235,0\.82\)/.test(html), "照片卡标题暖白、副标题半透明暖白");
  check(/src="move-photos\.js"/.test(html) && html.indexOf("moves.js") < html.indexOf("move-photos.js"), "页面加载 move-photos.js");
  check(/class="sport photo"/.test(app) && /img\/sport-\$\{s\.id\}\.jpg|MOVEPHOTOS\.sportPhoto/.test(app), "项目卡直接放入真实照片");
  check(!/sportPhoto\(b\.dataset\.s/.test(app), "项目卡不再等 Image 预加载才显示照片");
  check(!/scanGuide[\s\S]{0,400}<svg/.test(app), "扫描示范不再使用火柴人 SVG");
  check(/coachmind-v40/.test(sw) && /move-photos\.js/.test(sw), "Service Worker 缓存升到 v40 并包含示范脚本");
}

console.log(fail ? `\n${fail} 项失败 ✗` : "\n全部通过 ✓");
process.exit(fail ? 1 : 0);
