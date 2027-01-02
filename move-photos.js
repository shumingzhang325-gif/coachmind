/* 动作示范照片：free-exercise-db 公共领域起始/结束帧。无匹配时回退到本站项目照片。 */
(function (root) {
  "use strict";
  const CDN = "https://cdn.jsdelivr.net/gh/yuhonas/free-exercise-db@main/exercises/";
  const MAP = {"kneeClean":["Clean_from_Blocks/0.jpg","Clean_from_Blocks/1.jpg"],"hangClean":["Hang_Clean/0.jpg","Hang_Clean/1.jpg"],"squatClean":["Clean/0.jpg","Clean/1.jpg"],"powerSnatch":["Power_Snatch/0.jpg","Power_Snatch/1.jpg"],"squatSnatch":["Snatch/0.jpg","Snatch/1.jpg"],"pushPress":["Push_Press/0.jpg","Push_Press/1.jpg"],"jerk":["Split_Jerk/0.jpg","Split_Jerk/1.jpg"],"clean":["Clean/0.jpg","Clean/1.jpg"],"sprint":["Single-Cone_Sprint_Drill/0.jpg","Single-Cone_Sprint_Drill/1.jpg"],"standJump":["Standing_Long_Jump/0.jpg","Standing_Long_Jump/1.jpg"],"cmj":["Freehand_Jump_Squat/0.jpg","Freehand_Jump_Squat/1.jpg"],"highknee":null,"balance":["Single_Leg_Push-off/0.jpg","Single_Leg_Push-off/1.jpg"],"general":null,"squatFront":["Bodyweight_Squat/0.jpg","Bodyweight_Squat/1.jpg"],"inclineDbBench":["Incline_Dumbbell_Press/0.jpg","Incline_Dumbbell_Press/1.jpg"],"bbDeclineBench":["Decline_Barbell_Bench_Press/0.jpg","Decline_Barbell_Bench_Press/1.jpg"],"smithInclineBench":["Smith_Machine_Incline_Bench_Press/0.jpg","Smith_Machine_Incline_Bench_Press/1.jpg"],"dbInclineBench":["Incline_Dumbbell_Press/0.jpg","Incline_Dumbbell_Press/1.jpg"],"dbDeclineBench":["Decline_Dumbbell_Bench_Press/0.jpg","Decline_Dumbbell_Bench_Press/1.jpg"],"dbFly":["Dumbbell_Flyes/0.jpg","Dumbbell_Flyes/1.jpg"],"cableFlyHigh":["Cable_Crossover/0.jpg","Cable_Crossover/1.jpg"],"cableFlyMid":["Cable_Crossover/0.jpg","Cable_Crossover/1.jpg"],"cableFlyLow":["Low_Cable_Crossover/0.jpg","Low_Cable_Crossover/1.jpg"],"machineChestPress":["Leverage_Chest_Press/0.jpg","Leverage_Chest_Press/1.jpg"],"chestDip":["Dips_-_Chest_Version/0.jpg","Dips_-_Chest_Version/1.jpg"],"reversePulldown":["Underhand_Cable_Pulldowns/0.jpg","Underhand_Cable_Pulldowns/1.jpg"],"cableStraightArm":["Straight-Arm_Pulldown/0.jpg","Straight-Arm_Pulldown/1.jpg"],"cableOneArmPulldown":["One_Arm_Lat_Pulldown/0.jpg","One_Arm_Lat_Pulldown/1.jpg"],"cableRowWide":["Seated_Cable_Rows/0.jpg","Seated_Cable_Rows/1.jpg"],"cableRowClose":["Seated_Cable_Rows/0.jpg","Seated_Cable_Rows/1.jpg"],"cableRowOne":["Seated_Cable_Rows/0.jpg","Seated_Cable_Rows/1.jpg"],"pendlayRow":["Bent_Over_Barbell_Row/0.jpg","Bent_Over_Barbell_Row/1.jpg"],"dbBentRow":["Bent_Over_Two-Dumbbell_Row/0.jpg","Bent_Over_Two-Dumbbell_Row/1.jpg"],"chestSupportedRow":["Dumbbell_Incline_Row/0.jpg","Dumbbell_Incline_Row/1.jpg"],"chinup":["Chin-Up/0.jpg","Chin-Up/1.jpg"],"assistedPullup":["Band_Assisted_Pull-Up/0.jpg","Band_Assisted_Pull-Up/1.jpg"],"backRaise":["Hyperextensions_Back_Extensions/0.jpg","Hyperextensions_Back_Extensions/1.jpg"],"bbPressStand":["Standing_Military_Press/0.jpg","Standing_Military_Press/1.jpg"],"bbPressSit":["Seated_Barbell_Military_Press/0.jpg","Seated_Barbell_Military_Press/1.jpg"],"smithPress":["Smith_Machine_Overhead_Shoulder_Press/0.jpg","Smith_Machine_Overhead_Shoulder_Press/1.jpg"],"dbPressSit":["Dumbbell_Shoulder_Press/0.jpg","Dumbbell_Shoulder_Press/1.jpg"],"machineLateral":["Side_Lateral_Raise/0.jpg","Side_Lateral_Raise/1.jpg"],"cableYRaise":["Standing_Dumbbell_Straight-Arm_Front_Delt_Raise_Above_Head/0.jpg","Standing_Dumbbell_Straight-Arm_Front_Delt_Raise_Above_Head/1.jpg"],"cableFacePull":["Face_Pull/0.jpg","Face_Pull/1.jpg"],"reversePecDeck":["Reverse_Machine_Flyes/0.jpg","Reverse_Machine_Flyes/1.jpg"],"bbFrontRaise":["Standing_Front_Barbell_Raise_Over_Head/0.jpg","Standing_Front_Barbell_Raise_Over_Head/1.jpg"],"dbFrontRaise":["Front_Dumbbell_Raise/0.jpg","Front_Dumbbell_Raise/1.jpg"],"bbShrug":["Barbell_Shrug/0.jpg","Barbell_Shrug/1.jpg"],"dbShrug":["Dumbbell_Shrug/0.jpg","Dumbbell_Shrug/1.jpg"],"highBarSquat":["Barbell_Squat/0.jpg","Barbell_Squat/1.jpg"],"lowBarSquat":["Barbell_Full_Squat/0.jpg","Barbell_Full_Squat/1.jpg"],"hackPress":["Leg_Press/0.jpg","Leg_Press/1.jpg"],"bbLunge":["Barbell_Lunge/0.jpg","Barbell_Lunge/1.jpg"],"stiffDeadlift":["Stiff-Legged_Barbell_Deadlift/0.jpg","Stiff-Legged_Barbell_Deadlift/1.jpg"],"bbHipThrust":["Barbell_Hip_Thrust/0.jpg","Barbell_Hip_Thrust/1.jpg"],"machineHipThrust":["Barbell_Hip_Thrust/0.jpg","Barbell_Hip_Thrust/1.jpg"],"cableKickback":["One-Legged_Cable_Kickback/0.jpg","One-Legged_Cable_Kickback/1.jpg"],"hipAbduct":["Thigh_Abductor/0.jpg","Thigh_Abductor/1.jpg"],"hipAdduct":["Thigh_Adductor/0.jpg","Thigh_Adductor/1.jpg"],"standCalf":["Standing_Calf_Raises/0.jpg","Standing_Calf_Raises/1.jpg"],"seatCalf":["Barbell_Seated_Calf_Raise/0.jpg","Barbell_Seated_Calf_Raise/1.jpg"],"ezCurl":["EZ-Bar_Curl/0.jpg","EZ-Bar_Curl/1.jpg"],"dbAltCurl":["Dumbbell_Alternate_Bicep_Curl/0.jpg","Dumbbell_Alternate_Bicep_Curl/1.jpg"],"hammerCurl":["Hammer_Curls/0.jpg","Hammer_Curls/1.jpg"],"inclineDbCurl":["Incline_Dumbbell_Curl/0.jpg","Incline_Dumbbell_Curl/1.jpg"],"preacherCurl":["Preacher_Curl/0.jpg","Preacher_Curl/1.jpg"],"cablePushdownBar":["Triceps_Pushdown/0.jpg","Triceps_Pushdown/1.jpg"],"cablePushdownV":["Triceps_Pushdown_-_V-Bar_Attachment/0.jpg","Triceps_Pushdown_-_V-Bar_Attachment/1.jpg"],"cablePushdownRope":["Triceps_Pushdown_-_Rope_Attachment/0.jpg","Triceps_Pushdown_-_Rope_Attachment/1.jpg"],"skullCrusher":["EZ-Bar_Skullcrusher/0.jpg","EZ-Bar_Skullcrusher/1.jpg"],"dbSkull":["Lying_Dumbbell_Tricep_Extension/0.jpg","Lying_Dumbbell_Tricep_Extension/1.jpg"],"cableOhExt":["Cable_Rope_Overhead_Triceps_Extension/0.jpg","Cable_Rope_Overhead_Triceps_Extension/1.jpg"],"closeGripBench":["Close-Grip_Barbell_Bench_Press/0.jpg","Close-Grip_Barbell_Bench_Press/1.jpg"],"triDip":["Dips_-_Triceps_Version/0.jpg","Dips_-_Triceps_Version/1.jpg"],"cableCrunch":["Cable_Crunch/0.jpg","Cable_Crunch/1.jpg"],"abWheel":["Ab_Roller/0.jpg","Ab_Roller/1.jpg"],"pallofPress":["Pallof_Press/0.jpg","Pallof_Press/1.jpg"],"squat":["Barbell_Squat/0.jpg","Barbell_Squat/1.jpg"],"goblet":["Goblet_Squat/0.jpg","Goblet_Squat/1.jpg"],"smithSquat":["Smith_Machine_Squat/0.jpg","Smith_Machine_Squat/1.jpg"],"legpress":["Leg_Press/0.jpg","Leg_Press/1.jpg"],"bwSquat":["Bodyweight_Squat/0.jpg","Bodyweight_Squat/1.jpg"],"frontSquat":["Front_Barbell_Squat/0.jpg","Front_Barbell_Squat/1.jpg"],"heelSquat":["Bodyweight_Squat/0.jpg","Bodyweight_Squat/1.jpg"],"hackSquat":["Hack_Squat/0.jpg","Hack_Squat/1.jpg"],"rdl":["Romanian_Deadlift/0.jpg","Romanian_Deadlift/1.jpg"],"dbRdl":["Stiff-Legged_Dumbbell_Deadlift/0.jpg","Stiff-Legged_Dumbbell_Deadlift/1.jpg"],"deadlift":["Barbell_Deadlift/0.jpg","Barbell_Deadlift/1.jpg"],"sumo":["Sumo_Deadlift/0.jpg","Sumo_Deadlift/1.jpg"],"trapBar":["Trap_Bar_Deadlift/0.jpg","Trap_Bar_Deadlift/1.jpg"],"rackPull":["Rack_Pulls/0.jpg","Rack_Pulls/1.jpg"],"hipThrust":["Barbell_Hip_Thrust/0.jpg","Barbell_Hip_Thrust/1.jpg"],"cablePull":["Cable_Deadlifts/0.jpg","Cable_Deadlifts/1.jpg"],"bwHinge":["Band_Good_Morning/0.jpg","Band_Good_Morning/1.jpg"],"bench":["Barbell_Bench_Press_-_Medium_Grip/0.jpg","Barbell_Bench_Press_-_Medium_Grip/1.jpg"],"closeBench":["Close-Grip_Barbell_Bench_Press/0.jpg","Close-Grip_Barbell_Bench_Press/1.jpg"],"dbBench":["Dumbbell_Bench_Press/0.jpg","Dumbbell_Bench_Press/1.jpg"],"machineChest":["Machine_Bench_Press/0.jpg","Machine_Bench_Press/1.jpg"],"pushup":["Pushups/0.jpg","Pushups/1.jpg"],"ohp":["Barbell_Shoulder_Press/0.jpg","Barbell_Shoulder_Press/1.jpg"],"dbPress":["Standing_Dumbbell_Press/0.jpg","Standing_Dumbbell_Press/1.jpg"],"inclineDbPress":["Incline_Dumbbell_Press/0.jpg","Incline_Dumbbell_Press/1.jpg"],"machineShoulder":["Leverage_Shoulder_Press/0.jpg","Leverage_Shoulder_Press/1.jpg"],"landmine":["Landmine_Linear_Jammer/0.jpg","Landmine_Linear_Jammer/1.jpg"],"pikePush":["Handstand_Push-Ups/0.jpg","Handstand_Push-Ups/1.jpg"],"pullup":["Pullups/0.jpg","Pullups/1.jpg"],"pulldown":["Wide-Grip_Lat_Pulldown/0.jpg","Wide-Grip_Lat_Pulldown/1.jpg"],"bandPulldown":null,"row":["Bent_Over_Barbell_Row/0.jpg","Bent_Over_Barbell_Row/1.jpg"],"dbRow":["One-Arm_Dumbbell_Row/0.jpg","One-Arm_Dumbbell_Row/1.jpg"],"seatRow":["Seated_Cable_Rows/0.jpg","Seated_Cable_Rows/1.jpg"],"cableRow":["Seated_Cable_Rows/0.jpg","Seated_Cable_Rows/1.jpg"],"bandRow":["Band_Pull_Apart/0.jpg","Band_Pull_Apart/1.jpg"],"lunge":["Dumbbell_Lunges/0.jpg","Dumbbell_Lunges/1.jpg"],"splitSquat":["Split_Squat_with_Dumbbells/0.jpg","Split_Squat_with_Dumbbells/1.jpg"],"legCurl":["Lying_Leg_Curls/0.jpg","Lying_Leg_Curls/1.jpg"],"legExt":["Leg_Extensions/0.jpg","Leg_Extensions/1.jpg"],"facePull":["Face_Pull/0.jpg","Face_Pull/1.jpg"],"bandFace":["Band_Pull_Apart/0.jpg","Band_Pull_Apart/1.jpg"],"dbRear":["Reverse_Flyes/0.jpg","Reverse_Flyes/1.jpg"],"curl":["Dumbbell_Bicep_Curl/0.jpg","Dumbbell_Bicep_Curl/1.jpg"],"cableCurl":["Standing_Biceps_Cable_Curl/0.jpg","Standing_Biceps_Cable_Curl/1.jpg"],"bandCurl":null,"pushdown":["Triceps_Pushdown/0.jpg","Triceps_Pushdown/1.jpg"],"dbExt":["Standing_Dumbbell_Triceps_Extension/0.jpg","Standing_Dumbbell_Triceps_Extension/1.jpg"],"benchDip":["Bench_Dips/0.jpg","Bench_Dips/1.jpg"],"lateral":["Side_Lateral_Raise/0.jpg","Side_Lateral_Raise/1.jpg"],"cableLateral":["Cable_Seated_Lateral_Raise/0.jpg","Cable_Seated_Lateral_Raise/1.jpg"],"widePulldown":["Wide-Grip_Lat_Pulldown/0.jpg","Wide-Grip_Lat_Pulldown/1.jpg"],"closePulldown":["Close-Grip_Front_Lat_Pulldown/0.jpg","Close-Grip_Front_Lat_Pulldown/1.jpg"],"oneArmPulldown":["One_Arm_Lat_Pulldown/0.jpg","One_Arm_Lat_Pulldown/1.jpg"],"straightArm":["Straight-Arm_Pulldown/0.jpg","Straight-Arm_Pulldown/1.jpg"],"tBarRow":["T-Bar_Row_with_Handle/0.jpg","T-Bar_Row_with_Handle/1.jpg"],"machineRow":["Leverage_Iso_Row/0.jpg","Leverage_Iso_Row/1.jpg"],"inclineBench":["Barbell_Incline_Bench_Press_-_Medium_Grip/0.jpg","Barbell_Incline_Bench_Press_-_Medium_Grip/1.jpg"],"cableFly":["Cable_Crossover/0.jpg","Cable_Crossover/1.jpg"],"pecDeck":["Butterfly/0.jpg","Butterfly/1.jpg"],"dip":["Parallel_Bar_Dip/0.jpg","Parallel_Bar_Dip/1.jpg"],"arnoldPress":["Arnold_Dumbbell_Press/0.jpg","Arnold_Dumbbell_Press/1.jpg"],"bulgarian":["Split_Squat_with_Dumbbells/0.jpg","Split_Squat_with_Dumbbells/1.jpg"],"gluteBridge":["Butt_Lift_Bridge/0.jpg","Butt_Lift_Bridge/1.jpg"],"bbCurl":["Barbell_Curl/0.jpg","Barbell_Curl/1.jpg"],"ohExt":["Standing_Dumbbell_Triceps_Extension/0.jpg","Standing_Dumbbell_Triceps_Extension/1.jpg"],"seatCurl":["Seated_Leg_Curl/0.jpg","Seated_Leg_Curl/1.jpg"],"lyingCurl":["Lying_Leg_Curls/0.jpg","Lying_Leg_Curls/1.jpg"],"calfRaise":["Standing_Calf_Raises/0.jpg","Standing_Calf_Raises/1.jpg"],"crunch":["Crunches/0.jpg","Crunches/1.jpg"],"hangLeg":["Hanging_Leg_Raise/0.jpg","Hanging_Leg_Raise/1.jpg"]};
  const SCAN = {"stand":["Bodyweight_Squat/0.jpg","Bodyweight_Squat/1.jpg"],"ohs":["Overhead_Squat/0.jpg","Overhead_Squat/1.jpg"],"shoulder":["Standing_Dumbbell_Straight-Arm_Front_Delt_Raise_Above_Head/0.jpg","Standing_Dumbbell_Straight-Arm_Front_Delt_Raise_Above_Head/1.jpg"],"hinge":["Romanian_Deadlift/0.jpg","Romanian_Deadlift/1.jpg"]};
  const TEXT = [["臀桥",["Butt_Lift_Bridge/0.jpg","Butt_Lift_Bridge/1.jpg"]],["蚌式",["Monster_Walk/0.jpg","Monster_Walk/1.jpg"]],["弹力带面拉",["Band_Pull_Apart/0.jpg","Band_Pull_Apart/1.jpg"]],["面拉",["Face_Pull/0.jpg","Face_Pull/1.jpg"]],["胸椎",["Cat_Stretch/0.jpg","Cat_Stretch/1.jpg"]],["墙滑",["Scapular_Pull-Up/0.jpg","Scapular_Pull-Up/1.jpg"]],["踝",["Ankle_Circles/0.jpg","Ankle_Circles/1.jpg"]],["髋绕环",["Standing_Hip_Circles/0.jpg","Standing_Hip_Circles/1.jpg"]],["髋屈",["Standing_Hip_Flexors/0.jpg","Standing_Hip_Flexors/1.jpg"]],["绕肩",["Shoulder_Circles/0.jpg","Shoulder_Circles/1.jpg"]],["死虫",["Dead_Bug/0.jpg","Dead_Bug/1.jpg"]],["呼吸",["Bodyweight_Squat/0.jpg","Bodyweight_Squat/1.jpg"]],["收下巴",["Chin_To_Chest_Stretch/0.jpg","Chin_To_Chest_Stretch/1.jpg"]],["侧桥",["Side_Bridge/0.jpg","Side_Bridge/1.jpg"]],["YTWL",["Band_Pull_Apart/0.jpg","Band_Pull_Apart/1.jpg"]],["靠墙",["Bodyweight_Squat/0.jpg","Bodyweight_Squat/1.jpg"]],["拉伸",["Standing_Hip_Flexors/0.jpg","Standing_Hip_Flexors/1.jpg"]]];
  const SPORT_FB = {
    sprint: "img/sport-sprint.jpg", longjump: "img/sport-longjump.jpg", weightlifting: "img/sport-weightlifting.jpg",
    distance: "img/sport-distance.jpg", gymnastics: "img/sport-gymnastics.jpg", diving: "img/sport-diving.jpg",
    volleyball: "img/sport-volleyball.jpg", badminton: "img/sport-badminton.jpg", tennis: "img/sport-tennis.jpg",
    basketball: "img/sport-basketball.jpg", football: "img/sport-football.jpg", hypertrophy: "img/sport-hypertrophy.jpg",
  };
  const PATTERN_FB = {
    squat: "img/sport-hypertrophy.jpg", hinge: "img/sport-hypertrophy.jpg", hpush: "img/sport-hypertrophy.jpg",
    vpush: "img/sport-hypertrophy.jpg", hpull: "img/sport-hypertrophy.jpg", vpull: "img/sport-hypertrophy.jpg",
    unilateral: "img/sport-hypertrophy.jpg", core: "img/sport-hypertrophy.jpg",
    olympic: "img/sport-weightlifting.jpg", sprint_jump: "img/sport-sprint.jpg",
  };
  function cdn(p) { return p ? CDN + p : ""; }
  function fallbackOf(id, pattern) {
    if (SPORT_FB[id]) return SPORT_FB[id];
    if (pattern && PATTERN_FB[pattern]) return PATTERN_FB[pattern];
    const m = root.MOVES && MOVES.byId ? MOVES.byId(id) : null;
    if (m && PATTERN_FB[m.pattern]) return PATTERN_FB[m.pattern];
    return "img/sport-hypertrophy.jpg";
  }
  function of(id) {
    const frames = MAP[id];
    const fb = fallbackOf(id);
    if (frames && frames.length) return { img: cdn(frames[0]), end: frames[1] ? cdn(frames[1]) : "", fallback: fb, matched: true };
    return { img: fb, end: "", fallback: fb, matched: false };
  }
  function sportPhoto(id) { return SPORT_FB[id] || "img/sport-hypertrophy.jpg"; }
  function scanOf(step) {
    const frames = SCAN[step] || SCAN.stand;
    return { img: cdn(frames[0]), end: frames[1] ? cdn(frames[1]) : "", fallback: "img/sport-hypertrophy.jpg" };
  }
  function fromText(text) {
    const s = String(text || "");
    for (let i = 0; i < TEXT.length; i++) if (s.includes(TEXT[i][0])) {
      const frames = TEXT[i][1];
      return { img: cdn(frames[0]), end: frames[1] ? cdn(frames[1]) : "", fallback: "img/sport-hypertrophy.jpg" };
    }
    if (root.MOVES && MOVES.search) {
      const hit = MOVES.search(s.replace(/\d.*/, "").trim())[0];
      if (hit) return of(hit.id);
    }
    return { img: "img/sport-hypertrophy.jpg", end: "", fallback: "img/sport-hypertrophy.jpg" };
  }
  function fail(img) {
    if (!img || img.dataset.fell) return;
    img.dataset.fell = "1";
    img.src = img.dataset.fb || "img/sport-hypertrophy.jpg";
  }
  function figure(rec, alt) {
    const a = String(alt || "动作示范").replace(/"/g, "");
    const end = rec.end ? ` data-end="${rec.end}"` : "";
    const btn = rec.end ? `<button type="button" class="demo-flip">看结束姿势</button>` : "";
    return `<figure class="demo-ph"${end}><img class="demo-img" src="${rec.img}" alt="${a}" loading="lazy" decoding="async" data-fb="${rec.fallback}" onerror="MOVEPHOTOS.fail(this)">${btn}</figure>`;
  }
  function html(id, alt) { return figure(of(id), alt); }
  function scanHtml(step, alt) { return figure(scanOf(step), alt || "扫描示范"); }
  function textHtml(text) { return figure(fromText(text), text); }
  function sportHtml(id, alt) { const src = sportPhoto(id); return figure({ img: src, end: "", fallback: src }, alt || "项目示范"); }
  function bind(rootEl) {
    (rootEl || document).querySelectorAll(".demo-ph").forEach(fig => {
      const btn = fig.querySelector(".demo-flip");
      const img = fig.querySelector("img");
      if (!btn || !img || btn.dataset.bound) return;
      btn.dataset.bound = "1";
      btn.onclick = e => {
        e.preventDefault(); e.stopPropagation();
        const start = img.dataset.start || img.getAttribute("src");
        img.dataset.start = start;
        const showingEnd = img.dataset.phase === "end";
        img.src = showingEnd ? start : (fig.dataset.end || start);
        img.dataset.phase = showingEnd ? "start" : "end";
        btn.textContent = showingEnd ? "看结束姿势" : "看起始姿势";
      };
    });
  }
  const API = { CDN, MAP, of, sportPhoto, scanOf, fromText, html, scanHtml, textHtml, sportHtml, bind, fail, fallbackOf };
  if (typeof module !== "undefined" && module.exports) module.exports = API; else root.MOVEPHOTOS = API;
})(typeof self !== "undefined" ? self : this);
