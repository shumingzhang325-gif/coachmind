/* 知练 CoachMind 项目技术库
   按“项群训练理论”（田麦久）组织：体能主导类 / 技能主导类。
   每个技术：技术环节 → 关键技术点 → 常见错误（视频里怎么看 / 技术原因 / 身体原因 / 纠正练习 / 伤病风险）
   内容为教练经验与运动训练学教材共识，标注“经验”的需结合老师意见校准。
   principles：这个技术背后的原理（knowledge.js 的 id），在技术页里链接到知识库。 */
(function (root) {
  "use strict";
  const GROUPS = [
    { id: "speed", name: "速度性", parent: "体能主导类", desc: "以最高速度为核心，周期性动作重复" },
    { id: "power", name: "快速力量性", parent: "体能主导类", desc: "在极短时间内发出最大力量：跳跃、投掷、举重" },
    { id: "endurance", name: "耐力性", parent: "体能主导类", desc: "周期性项目，比拼持续输出和动作经济性" },
    { id: "aesthetic", name: "表现难美性", parent: "技能主导类", desc: "动作难度与完成质量，由裁判评分" },
    { id: "net", name: "隔网对抗性", parent: "技能主导类", desc: "隔网击球，拼节奏、落点与技术细节" },
    { id: "field", name: "同场对抗性", parent: "技能主导类", desc: "同场身体对抗，技术在对抗和变向中完成" },
    { id: "hypertrophy", name: "增肌与力量", parent: "体能主导类", desc: "以肌肉横截面积和基础力量为目标，动作质量与渐进超负荷并重" },
  ];

  // 动作分析模式：general = 通用骨骼+关节角度+跳跃检测；sprint / clean 为专项模式
  const SPORTS = [
    { id: "sprint", name: "短跑", group: "speed", glyph: "sprint", techniques: [
      { id: "maxv", name: "途中跑（最高速度段）", mode: "sprint", principles: ["impulse", "grf", "ssc"],
        phases: ["着地", "支撑缓冲", "蹬伸", "腾空", "摆动腿前摆"],
        keyPoints: ["着地点靠近身体重心投影点，脚掌前部主动“扒地”着地", "支撑期短，髋部保持高位不“坐”", "躯干基本正直，略前倾", "摆动腿大腿前摆充分，折叠紧", "摆臂以肩为轴前后摆，放松不耸肩"],
        errors: [
          { error: "着地点过远（跨步着地）", look: "触地瞬间脚明显落在髋前方，小腿前伸、脚跟先着地", tech: "追求大步幅，缺少摆动腿下压“扒地”", body: "腘绳肌离心力量不足，无法在高速下主动下压", drills: ["直腿跑、A/B 步", "标志物间距跑（按步长放标志）", "北欧挺强化腘绳肌"], risk: "制动力增大，腘绳肌拉伤风险升高" },
          { error: "坐着跑（髋低）", look: "支撑期髋关节明显下沉，膝角小，躯干后仰", tech: "着地位置靠前，蹬伸方向偏上", body: "髋伸肌与踝关节刚度不足；核心稳定性差", drills: ["高抬腿行进、踝关节小步跑", "单腿支撑稳定练习、臀桥", "跳绳/连续跳提升踝刚度"], risk: "触地时间变长，速度下降" },
          { error: "后程摆臂幅度变小、动作变形", look: "60 米后肩部紧张耸起，摆臂幅度和步频下降", tech: "放松能力差", body: "速度耐力不足（磷酸原-糖酵解供能能力）", drills: ["120–150 米重复跑", "“最后 20 米放松保持”提示语训练"], risk: "暂无可靠依据" },
        ] },
      { id: "start", name: "起跑与加速", mode: "general", principles: ["grf", "impulse", "forcevel"],
        phases: ["预备姿势", "蹬离起跑器", "第一步着地", "加速跑（逐步抬起躯干）"],
        keyPoints: ["预备时前腿膝角约 90°、后腿约 120°（经验）", "蹬离时身体形成前倾直线（头-髋-踝）", "前几步着地点在重心后方，步长逐步增加", "躯干随速度增加逐渐抬起，不突然直立"],
        errors: [
          { error: "起跑后过早直立", look: "前 3–5 步躯干角度快速变大", tech: "缺少“推”的意识", body: "水平方向发力能力不足", drills: ["雪橇抗阻冲刺 10–20 米", "推墙练习、斜坡加速跑"], risk: "加速阶段速度损失" },
          { error: "第一步跨太大", look: "第一步着地点在身体前方，出现制动", tech: "急于拉大步长", body: "暂无可靠依据", drills: ["标志物引导前 6 步步长", "起跑后低头推地练习"], risk: "暂无可靠依据" },
        ] },
    ] },
    { id: "longjump", name: "跳远", group: "power", glyph: "jump", techniques: [
      { id: "approach", name: "助跑与起跳", mode: "general", principles: ["impulse", "ssc", "angular"],
        phases: ["助跑（步点稳定）", "最后几步节奏调整", "踏板起跳", "腾空", "落地"],
        keyPoints: ["助跑步点稳定，最后 6 步可复现", "倒数第二步稍长、重心略降，最后一步稍短", "起跳腿快速有力着板，摆动腿与双臂积极上摆", "起跳后身体向前上方腾起，不“冲过”板"],
        errors: [
          { error: "步点不稳、踩板不准", look: "连续试跳中踏板位置差异大，最后几步明显调整步幅", tech: "助跑节奏不固定、起跑方式不一致", body: "速度控制能力不足", drills: ["固定起跑方式的全程助跑", "标记中间检查点", "记录每次助跑步点"], risk: "犯规或减速起跳" },
          { error: "起跳时躯干过度后仰", look: "起跳瞬间肩明显落后于髋", tech: "为求高度过度制动", body: "起跳腿离心力量不足", drills: ["短程助跑起跳（4–6 步）", "跳深、单腿跳"], risk: "膝关节负荷大" },
        ] },
    ] },
    { id: "weightlifting", name: "举重（高翻/抓举）", group: "power", glyph: "lift", techniques: [
      { id: "clean", name: "高翻", mode: "clean", principles: ["forcevel", "torque", "impulse"],
        phases: ["预备", "第一次拉（离地到膝）", "过渡", "第二次拉（三关节伸展）", "下蹲翻腕", "接杠", "站起"],
        keyPoints: ["离地时杠铃在脚掌中部上方，背部平直", "第一次拉手臂伸直，杠铃贴近小腿", "第二次拉髋、膝、踝完全伸展后再下蹲", "杠铃轨迹接近竖直，不向前甩出", "接杠时肘部迅速前抬"],
        errors: [
          { error: "过早屈臂", look: "杠铃过膝前肘部已明显弯曲", tech: "用手臂“拽”杠铃", body: "下肢发力意识或力量不足", drills: ["高翻拉、悬垂高拉（直臂）", "降低负荷做技术课"], risk: "肘、腕负担增加" },
          { error: "伸髋不充分就下蹲", look: "杠铃最快时髋角明显小于 180°", tech: "急于接杠", body: "髋伸爆发力不足", drills: ["跳耸肩", "大腿中部拉"], risk: "暂无可靠依据" },
          { error: "杠铃向前甩出", look: "杠铃轨迹在第二次拉明显远离身体", tech: "髋撞杠", body: "暂无可靠依据", drills: ["悬垂位高翻，强调贴身", "暂停拉"], risk: "下背部负担增大" },
        ] },
    ] },
    { id: "distance", name: "中长跑", group: "endurance", glyph: "run", techniques: [
      { id: "economy", name: "跑步姿势与经济性", mode: "general", principles: ["energy", "ssc", "specificity"],
        phases: ["着地", "支撑", "蹬离", "腾空"],
        keyPoints: ["着地点接近身体下方，避免明显跨步", "步频适中（经验：多数跑者 170–180 步/分钟附近）", "躯干稳定，骨盆不左右大幅下沉", "摆臂自然，不横向交叉过中线"],
        errors: [
          { error: "跨步着地、脚跟重砸", look: "着地时膝关节几乎伸直，小腿前伸", tech: "步幅过大、步频低", body: "髋部力量不足导致代偿", drills: ["节拍器提高步频 5%–10%", "小步跑、原地快频"], risk: "胫骨、膝关节负荷增大" },
          { error: "骨盆侧倾明显", look: "单腿支撑时对侧骨盆下沉（需背面拍摄）", tech: "暂无可靠依据", body: "臀中肌力量不足", drills: ["侧卧抬腿、弹力带侧走", "单腿蹲"], risk: "髂胫束、膝前痛" },
        ] },
    ] },
    { id: "gymnastics", name: "体操（技巧）", group: "aesthetic", glyph: "flip", techniques: [
      { id: "backtuck", name: "团身后空翻", mode: "general", principles: ["angular", "impulse"],
        phases: ["准备（屈膝摆臂）", "起跳（双臂上摆+伸髋）", "腾空团身", "打开", "落地"],
        keyPoints: ["起跳以向上为主，双臂摆到头上方再团身", "起跳时髋膝踝充分伸展，不提前后仰", "团身紧、抱膝快，旋转在最高点附近完成", "看到地面后及时打开，屈膝缓冲落地"],
        errors: [
          { error: "起跳时提前后仰（倒着跳）", look: "起跳瞬间肩已在脚后方，腾空轨迹向后多、向上少", tech: "急于旋转，用后仰代替向上起跳", body: "下肢爆发力不足，只能靠后仰制造旋转", drills: ["蹦床/保护下的原地直体跳（强调垂直）", "摆臂起跳练习", "纵跳力量训练"], risk: "高度不够导致落地低头或颈部受伤，必须有保护" },
          { error: "团身不紧、团身过晚", look: "腾空中膝与胸距离大，旋转慢", tech: "起跳后没有立即收腹抱膝", body: "腹部与髋屈肌力量不足", drills: ["仰卧快速团身", "悬垂举腿", "蹦床团身跳"], risk: "旋转不足，落地前倾或跪地" },
          { error: "落地不稳、缓冲不足", look: "落地瞬间膝关节接近伸直，身体后坐或跳步", tech: "打开过晚或过早", body: "离心力量与踝稳定性不足", drills: ["跳下落地定型（跳箱落地）", "单腿平衡"], risk: "膝、踝扭伤；前交叉韧带风险" },
        ] },
    ] },
    { id: "diving", name: "跳水", group: "aesthetic", glyph: "dive", techniques: [
      { id: "takeoff", name: "起跳与入水", mode: "general", principles: ["angular", "balance"],
        phases: ["走板/站立", "起跳", "空中动作", "打开", "入水"],
        keyPoints: ["起跳与板的弹性节奏一致", "空中动作开始前有充分的腾起高度", "打开后身体成直线，压水花", "入水角度接近垂直"],
        errors: [
          { error: "起跳离板过近或过远", look: "起跳后身体与跳台/板的水平距离异常", tech: "起跳方向错误", body: "暂无可靠依据", drills: ["陆上起跳模仿", "蹦床起跳定向"], risk: "过近有碰板风险" },
          { error: "入水角度偏", look: "入水时身体与水面夹角明显小于 90°", tech: "打开时机不当", body: "核心控制不足", drills: ["陆上打开时机练习", "低台反复入水"], risk: "肩、腰受冲击" },
        ] },
    ] },
    { id: "volleyball", name: "排球", group: "net", glyph: "spike", techniques: [
      { id: "spike", name: "扣球", mode: "general", principles: ["chain", "impulse", "ssc"],
        phases: ["助跑（常用三步或四步）", "制动踏跳（双脚）", "起跳（双臂后摆再上摆）", "空中挥臂", "击球", "落地"],
        keyPoints: ["助跑最后一步大且快，身体后倾制动", "双臂从后向前上方用力摆动带动起跳", "空中形成“反弓”，挥臂以肩带肘带腕", "击球点在身体前上方最高点附近", "双脚落地并屈膝缓冲"],
        errors: [
          { error: "起跳高度不足", look: "腾空时间短（本 App 可测：腾空时间→纵跳高度）", tech: "最后一步制动不足，助跑速度没转化为向上", body: "下肢爆发力、反应力量不足", drills: ["助跑起跳摸高", "跳深、栏架跳", "深蹲/高翻力量训练"], risk: "暂无可靠依据" },
          { error: "击球点靠后或过低", look: "击球瞬间球在头部后方，手臂未伸直", tech: "起跳时机早于或晚于来球", body: "肩关节灵活性不足", drills: ["抛球定点扣球", "看二传出手再助跑的节奏练习", "肩关节灵活性练习"], risk: "肩袖负担增大" },
          { error: "单脚落地或落地僵硬", look: "落地时一侧先着地，膝关节接近伸直", tech: "空中失去平衡", body: "核心与离心力量不足", drills: ["跳箱落地定型", "空中平衡练习"], risk: "踝扭伤（常见落在对方或队友脚上）、前交叉韧带" },
        ] },
      { id: "set", name: "二传传球", mode: "general", principles: ["chain", "balance"],
        phases: ["移动到位", "取位（正对出球方向）", "手型准备", "触球（缓冲+发力）", "跟随"],
        keyPoints: ["提前到位，在球下方取位", "手型在额前上方，双手成半球形，拇指食指成三角", "触球时全身协调：屈膝缓冲再蹬伸", "出手方向由手指与手腕控制，跟随动作指向目标"],
        errors: [
          { error: "到位慢、在身体侧面传球", look: "触球时球在肩侧而非额前", tech: "判断与移动慢", body: "步法敏捷性不足", drills: ["滑步与交叉步移动传球", "抛球判断练习"], risk: "暂无可靠依据" },
          { error: "只用手臂传球（持球/连击风险）", look: "触球时膝关节几乎不屈伸，只有手臂动作", tech: "全身协调差", body: "手指力量不足", drills: ["对墙近距离快速传球", "手指俯卧撑"], risk: "手指挫伤" },
        ] },
    ] },
    { id: "badminton", name: "羽毛球", group: "net", glyph: "racket", techniques: [
      { id: "smash", name: "杀球与步法", mode: "general", principles: ["chain", "balance"],
        phases: ["启动（分腿垫步）", "后退步法", "起跳/蹬转", "挥拍击球", "回位"],
        keyPoints: ["对手击球瞬间分腿垫步", "侧身后退，最后一步到位", "蹬地转髋带动转肩挥臂", "击球点在身体右前上方（右手）", "击球后迅速回中"],
        errors: [
          { error: "启动慢", look: "对手击球时双脚仍平站", tech: "没有分腿垫步习惯", body: "反应与快速力量不足", drills: ["看信号启动练习", "多点步法"], risk: "暂无可靠依据" },
          { error: "只用手臂发力", look: "击球时髋和躯干几乎不转", tech: "动力链脱节", body: "躯干旋转力量不足", drills: ["药球转体抛", "徒手挥拍转体练习"], risk: "肩、肘劳损" },
        ] },
    ] },
    { id: "tennis", name: "网球", group: "net", glyph: "racket", techniques: [
      { id: "serve", name: "发球", mode: "general", principles: ["chain", "ssc"],
        phases: ["准备", "抛球", "下蹲蓄力（奖杯姿势）", "蹬伸挥拍", "击球", "随挥"],
        keyPoints: ["抛球稳定，位置在身体前上方", "奖杯姿势时膝关节屈曲、肩部侧转", "由下至上发力：蹬地→转髋→转肩→挥臂→旋腕", "击球点高，手臂伸直"],
        errors: [
          { error: "抛球不稳", look: "每次抛球位置差异大", tech: "抛球手臂动作不一致", body: "暂无可靠依据", drills: ["只抛不打、落点标记"], risk: "暂无可靠依据" },
          { error: "下肢不参与（只用手发球）", look: "击球前膝关节几乎不屈伸", tech: "动力链不完整", body: "下肢爆发力不足", drills: ["奖杯姿势定型", "蹬地起跳发球模仿"], risk: "肩袖劳损" },
        ] },
    ] },
    { id: "basketball", name: "篮球", group: "field", glyph: "shoot", techniques: [
      { id: "jumpshot", name: "跳投", mode: "general", principles: ["balance", "impulse", "variability"],
        phases: ["接球/运球急停", "屈膝下蹲", "起跳", "出手（最高点附近）", "落地"],
        keyPoints: ["急停稳，双脚与肩同宽", "起跳垂直，落地点与起跳点接近", "投篮手肘关节对准篮筐，出手时手臂伸直、手腕下压", "出手时机在最高点附近"],
        errors: [
          { error: "起跳前冲或后仰不稳定", look: "落地点与起跳点前后差距大", tech: "急停不稳", body: "核心和下肢离心控制不足", drills: ["急停跳投定点练习", "单腿稳定训练"], risk: "暂无可靠依据" },
          { error: "出手过早或过晚", look: "出手时身体仍在上升或已开始下落", tech: "节奏不一致", body: "纵跳高度不足导致提前出手", drills: ["近距离节奏投篮", "纵跳力量训练"], risk: "暂无可靠依据" },
        ] },
      { id: "landing", name: "落地与变向", mode: "general", principles: ["balance", "injury", "ssc"],
        phases: ["腾空", "着地", "缓冲", "变向蹬出"],
        keyPoints: ["双脚或前脚掌着地，膝与脚尖同方向", "着地后屈髋屈膝缓冲", "变向时降低重心"],
        errors: [
          { error: "落地僵硬", look: "着地瞬间膝关节接近伸直，缓冲幅度小", tech: "暂无可靠依据", body: "离心力量不足", drills: ["跳箱落地定型", "离心深蹲", "神经肌肉落地训练：每周 3 次、隔天、每次 60–90 分钟、共 6 周（Hewett 方案）"], risk: "前交叉韧带损伤风险升高（需正面拍摄看膝内扣）" },
        ] },
    ] },
    { id: "hypertrophy", name: "健身增肌与力量", group: "hypertrophy", glyph: "lift", techniques: [
      { id: "squat", name: "深蹲", mode: "general", principles: ["torque", "balance", "forcevel"],
        phases: ["站立预备", "屈髋屈膝下蹲", "最低点", "蹬伸站起"],
        keyPoints: ["目标肌群：股四头肌、臀大肌，核心维持躯干", "力线：膝与脚尖同向，杠铃大致在足中上方", "髋膝同时屈，深度以腰背保持中立为准", "站起时脚掌踩实，不要膝盖内扣"],
        errors: [
          { error: "膝内扣", look: "下蹲或站起时膝盖向内靠近，偏离脚尖方向（需正面拍摄）", tech: "髋外展外旋控制不足，或站距、脚尖方向不合适", body: "臀中肌力量或髋外旋控制不足", drills: ["弹力带侧走、蚌式开合", "减轻重量，镜子前练膝对脚尖"], risk: "膝前内侧负荷增大" },
          { error: "腰背弯曲（骨盆眨眼）", look: "最低点骨盆后倾，腰椎由中立变成屈曲", tech: "蹲得比当前髋踝灵活性更深", body: "髋、踝活动度或核心抗屈能力不足", drills: ["箱式深蹲控制深度", "踝背屈靠墙活动"], risk: "腰椎剪切与屈曲负荷增大" },
          { error: "脚跟离地或重心过度前移", look: "最低点脚跟抬起，躯干过度前倾", tech: "踝背屈受限或杠位不稳", body: "踝活动度不足", drills: ["高脚杯深蹲", "踝背屈练习"], risk: "膝前负荷增大" },
        ] },
      { id: "rdl", name: "罗马尼亚硬拉", mode: "general", principles: ["torque", "balance", "specificity"],
        phases: ["站立持铃", "髋向后推下放", "腘绳肌拉长位", "伸髋站起"],
        keyPoints: ["目标肌群：腘绳肌、臀大肌，竖脊肌维持脊柱", "力线：杠铃或哑铃贴近大腿小腿下行", "膝微屈后基本固定，动作来自髋铰链", "脊柱保持中立，不要为了摸到地面而圆背"],
        errors: [
          { error: "圆背下放", look: "下放时胸椎或腰椎明显弯曲", tech: "追求幅度，髋没有充分后移", body: "腘绳肌过紧或核心抗屈不足", drills: ["先做髋铰链徒手练习", "缩小幅度，杠铃始终贴腿"], risk: "腰椎屈曲负荷增大" },
          { error: "屈膝变成深蹲", look: "下放时膝角明显减小，臀部几乎垂直下降", tech: "髋铰链模式不清楚", body: "暂无可靠依据", drills: ["扶墙髋铰链", "臀推体会伸髋"], risk: "腘绳肌刺激下降" },
        ] },
      { id: "bench", name: "卧推", mode: "general", principles: ["torque", "chain", "forcevel"],
        phases: ["起杠与肩胛固定", "下放", "胸前停顿或轻触", "推起"],
        keyPoints: ["目标肌群：胸大肌、三角肌前束、肱三头肌", "力线：前臂在杠铃下方接近垂直，肩胛后缩下沉", "杠铃落到胸中下部，不要弹胸", "肩痛者避免大外展宽握和颈后类推举变式"],
        errors: [
          { error: "肘过度外展（约 90°）", look: "下放时上臂与躯干接近垂直", tech: "握距过宽或不会沉肩", body: "肩前侧控制不足", drills: ["改哑铃对握卧推", "减小外展，肘约 45–70°"], risk: "肩峰下间隙压力增大" },
          { error: "臀部离凳或过度挺腰", look: "推起时臀部离开凳面", tech: "重量过大，用腰桥借力过多", body: "暂无可靠依据", drills: ["降低重量，脚踩实、臀贴凳"], risk: "腰椎过伸负荷" },
        ] },
      { id: "pulldown", name: "高位下拉 / 引体", mode: "general", principles: ["chain", "torque", "specificity"],
        phases: ["悬垂或起始拉", "肩胛下沉", "肘向下拉", "还原"],
        keyPoints: ["目标肌群：背阔肌、肱二头肌，中下斜方协助肩胛", "力线：肘向下向身体两侧或前方走，不要只屈肘", "躯干稳定，不要过度后仰借力", "还原时肩胛可控地上提，不要突然甩上去"],
        errors: [
          { error: "过度后仰借力", look: "下拉时躯干大幅后倒", tech: "重量过大", body: "背阔发力感觉不足", drills: ["减轻重量，先练肩胛下沉", "弹力带下拉"], risk: "腰椎过伸、肩前侧代偿" },
          { error: "只用手臂拉", look: "肩胛几乎不动，肘很快弯曲", tech: "没有先沉肩", body: "下斜方、前锯肌控制不足", drills: ["直臂下压体会背阔", "面拉激活肩胛"], risk: "肘与肩前侧负担增大" },
        ] },
      { id: "row", name: "划船", mode: "general", principles: ["torque", "balance", "chain"],
        phases: ["髋铰链或坐姿预备", "肩胛后收", "肘向后拉", "还原"],
        keyPoints: ["目标肌群：背阔肌、菱形肌、三角肌后束", "力线：肘贴身或约 45° 向后，拉向下腹或腰际", "躯干稳定，腰椎中立", "还原时肩胛前伸但不圆背塌腰"],
        errors: [
          { error: "躯干前后甩动", look: "每次拉起身体明显起伏", tech: "重量过大，用惯性", body: "核心抗屈伸不足", drills: ["降低重量，停顿 1 秒", "单臂哑铃划船"], risk: "腰椎反复屈伸" },
          { error: "耸肩", look: "拉到终点肩靠近耳朵", tech: "上斜方代偿", body: "中下斜方激活不足", drills: ["面拉、YTWL", "拉之前先沉肩"], risk: "颈肩紧张" },
        ] },
      { id: "ohp", name: "推举", mode: "general", principles: ["torque", "balance", "forcevel"],
        phases: ["起始位（锁骨前）", "推起", "头顶稳定", "还原"],
        keyPoints: ["目标肌群：三角肌、肱三头肌，核心抗伸展", "力线：器械从面部前方推过，头稍后让再回中", "肋骨不要过度上翻，腰椎保持中立", "肩痛者避免颈后推举"],
        errors: [
          { error: "过度挺腰借力", look: "推起时腰椎明显过伸、肋骨外翻", tech: "重量过大或核心没收紧", body: "腹壁与臀的抗伸展不足", drills: ["降低重量，夹臀收腹", "半跪姿单臂哑铃推"], risk: "腰椎过伸" },
          { error: "杠铃向前绕脸过多或推不到位", look: "轨迹明显前绕，或肘未接近伸直", tech: "起始位太靠前或灵活性不足", body: "肩屈、胸椎伸展不足", drills: ["靠墙滑动、胸椎伸展", "减轻重量走直线"], risk: "肩峰下压力增大" },
        ] },
    ] },
    { id: "football", name: "足球", group: "field", glyph: "kick", techniques: [
      { id: "shot", name: "脚背正面射门", mode: "general", principles: ["chain", "balance"],
        phases: ["助跑", "支撑脚站位", "摆腿", "触球", "随摆"],
        keyPoints: ["支撑脚在球侧方约一拳距离，脚尖指向目标", "摆腿以髋发力，小腿快速前摆", "触球时脚背绷直、踝关节锁紧", "身体略前倾压住球"],
        errors: [
          { error: "球飞高", look: "触球时躯干后仰，支撑脚在球后方", tech: "支撑脚位置靠后", body: "暂无可靠依据", drills: ["标记支撑脚位置的定点射门"], risk: "暂无可靠依据" },
          { error: "发力不足", look: "摆腿幅度小，髋部未参与", tech: "只用小腿踢", body: "髋屈肌与核心力量不足", drills: ["弹力带摆腿", "药球练习"], risk: "内收肌拉伤" },
        ] },
    ] },
  ];

  const byId = id => SPORTS.find(s => s.id === id);
  const tech = (sid, tid) => { const s = byId(sid); return s && s.techniques.find(t => t.id === tid); };
  const API = { GROUPS, SPORTS, byId, tech };
  if (typeof module !== "undefined" && module.exports) module.exports = API; else root.SPORTLIB = API;
})(typeof self !== "undefined" ? self : this);
