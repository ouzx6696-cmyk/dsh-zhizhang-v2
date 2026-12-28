// Hygiene rule definitions, pattern tables, and B81 repair guides for Fanqie Workbench Skill v8.9.0.
// Pure zero-I/O TypeScript module using portable RegExp patterns (`u` flag, no inline flags).

export type HygieneCode =
  // Track 1 (8 hard codes)
  | "first_order_cliche"
  | "ai_tone_density"
  | "second_order_density"
  | "symmetric_cliche"
  | "dash_dense"
  | "para_brick_wall"
  | "ai_collapsed_name"
  | "fourth_wall"
  // Track 2 (12 vitality / syntax codes)
  | "para_thick"
  | "colloq_dehydration"
  | "semi_classical_hardening"
  | "low_dialogue_share"
  | "dash_overuse"
  | "cliche_cross_repeat"
  | "excl_overuse"
  | "flavor_clash"
  | "telegraph_staccato"
  | "report_list_style"
  | "mech_swap_repeat"
  | "ledger_in_prose";

export type MechanicalCode =
  | "empty_chapter"
  | "heading_mismatch"
  | "residue"
  | "markdown_residue"
  | "author_note"
  | "chapter_short"
  | "chapter_long";

export interface HygieneCodeGuide {
  readonly code: HygieneCode | MechanicalCode;
  readonly label: string;
  readonly track: 1 | 2 | 0;
  readonly repairTip: string;
  readonly keepBoundary: string;
}

export interface NamedPattern {
  readonly label: string;
  readonly regex: RegExp;
  readonly weight?: number;
}

// G16: 13 first-order cliché regexes (Track 1: >= 2 triggers `first_order_cliche`)
export const FIRST_ORDER_PATTERNS: readonly NamedPattern[] = [
  { label: "指节发白", regex: /指节(?:发白|泛白|捏得发白|攥得发白)/gu },
  { label: "瞳孔微缩", regex: /瞳孔(?:微缩|一缩|骤缩|猛地一缩|骤然一缩)/gu },
  { label: "喉结滚动", regex: /喉结(?:滚动|上下滚动|微动|滚了滚)/gu },
  { label: "嘴角/唇角勾起一抹", regex: /(?:嘴|唇)角勾起一抹/gu },
  { label: "唇角勾起", regex: /唇角勾起(?!一抹)/gu },
  { label: "唇角一勾", regex: /唇角一勾/gu },
  { label: "眼中闪过一抹", regex: /眼(?:中|底)闪过一抹/gu },
  { label: "空气凝固", regex: /空气(?:仿佛|似乎|瞬间)?凝固/gu },
  { label: "倒吸一口凉气", regex: /倒吸一?口凉气/gu },
  { label: "炸开了锅", regex: /炸开了锅/gu },
  { label: "鸦雀无声", regex: /鸦雀无声/gu },
  { label: "惨白如纸", regex: /惨白如纸/gu },
  { label: "呼吸微窒", regex: /呼吸(?:微窒|一滞|骤停)/gu },
];

// G17: 21 AI tone patterns (Track 1: >= 2 AND >= 1.5/k)
export const AI_TONE_PATTERNS: readonly NamedPattern[] = [
  { label: "仿佛在这一刻", regex: /仿佛在这一刻/gu },
  { label: "一股难以", regex: /一股难以(?:言喻|名状|形容|抑制)/gu },
  { label: "不容置疑", regex: /不容置疑/gu },
  { label: "一字一顿", regex: /一字一顿/gu },
  { label: "命运的齿轮", regex: /命运的齿轮/gu },
  { label: "心中涌起", regex: /心中涌起(?:一股|一阵|莫名)/gu },
  { label: "强压下", regex: /强压下(?:心头|心中|内心|胸口)/gu },
  { label: "漏了半拍", regex: /(?:心跳|心脏)?漏(?:了半|了一)拍/gu },
  { label: "不仅仅是……更是", regex: /不仅仅是[^。！？\n]{1,24}更是/gu },
  { label: "一抹……弧度", regex: /一抹[^。！？\n]{0,10}弧度/gu },
  { label: "眼底翻涌", regex: /眼底(?:翻涌|暗流涌动|深处泛起)/gu },
  { label: "难以名状", regex: /难以名状|莫可名状/gu },
  { label: "无声地诉说", regex: /(?:无声地|仿佛在)诉说着?/gu },
  { label: "仿佛被抽干", regex: /仿佛被抽干了/gu },
  { label: "时间仿佛静止", regex: /时间仿佛(?:静止|凝固|停滞)/gu },
  { label: "死一般的寂静", regex: /死一般的寂静/gu },
  { label: "冥冥之中", regex: /冥冥之中/gu },
  { label: "宿命般", regex: /宿命般/gu },
  { label: "如同一道闪电", regex: /如同一道闪电/gu },
  { label: "细思极恐", regex: /细思极恐/gu },
  { label: "不易察觉的", regex: /一丝不易察觉的/gu },
];

// G18: 24 second-order clichés (Track 1: weighted sum >= 2.0 AND >= 3.0/k)
export const SECOND_ORDER_CLICHES: readonly NamedPattern[] = [
  { label: "猛地", regex: /猛地/gu, weight: 1 },
  { label: "骤然", regex: /骤然/gu, weight: 1 },
  { label: "冷笑", regex: /冷笑/gu, weight: 1 },
  { label: "瞬间", regex: /瞬间/gu, weight: 0.5 },
  { label: "闪过一丝", regex: /闪过一丝/gu, weight: 1 },
  { label: "深吸一口气", regex: /深吸了?一口气/gu, weight: 0.5 },
  { label: "意味深长", regex: /意味深长/gu, weight: 1 },
  { label: "下一秒", regex: /下一秒/gu, weight: 0.5 },
  { label: "就在这时", regex: /就在这时/gu, weight: 0.5 },
  { label: "挑眉", regex: /挑了?挑眉|挑眉/gu, weight: 1 },
  { label: "心头一震", regex: /心头一[震颤紧跳沉凛]/gu, weight: 1 },
  { label: "眼中闪过", regex: /眼中闪过(?!一抹)/gu, weight: 0.5 },
  { label: "嘴角微扬", regex: /嘴角微(?:微上)?扬/gu, weight: 1 },
  { label: "下意识", regex: /下意识地?/gu, weight: 1 },
  { label: "不由自主", regex: /不由自主地?/gu, weight: 1 },
  { label: "鬼使神差", regex: /鬼使神差地?/gu, weight: 1 },
  { label: "僵在原地", regex: /僵在原地|愣在原地/gu, weight: 1 },
  { label: "似笑非笑", regex: /似笑非笑/gu, weight: 1 },
  { label: "若有所思", regex: /若有所思/gu, weight: 1 },
  { label: "不动声色", regex: /不动声色地?/gu, weight: 1 },
  { label: "波澜不惊", regex: /波澜不惊/gu, weight: 1 },
  { label: "五味杂陈", regex: /五味杂陈|百感交集/gu, weight: 1 },
  { label: "脊背发凉", regex: /脊背发凉|后背发凉/gu, weight: 1 },
  { label: "沉声道", regex: /沉声(?:道|说道|开口)/gu, weight: 1 },
];

// Symmetric rhetorical pattern (Track 1: >= 3 AND >= 1.0/k)
export const SYMMETRIC_CLICHE_RE = /(?:不是[^。！？\n]{1,28}?而是|与其说[^。！？\n]{1,28}?不如说)/gu;

// Paired dash parentheticals (Track 1: >= 3 pairs)
export const PAIRED_DASH_RE = /——[^——\n]{2,40}——/gu;

// Single em-dash
export const ANY_DASH_RE = /——/gu;

// G19: AI collapsed names
export const AI_COLLAPSED_NAMES: readonly string[] = [
  "陆沉",
  "林渊",
  "沈砚",
  "苏清雪",
  "顾霆琛",
  "老许",
  "建国",
  "德海",
  "阿彪",
];

const COMMON_SURNAMES = "赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶姜戚谢邹喻柏水窦章云苏潘葛奚范彭郎鲁韦昌马苗凤花方俞任袁柳酆鲍史唐费廉岑薛雷贺倪汤滕殷罗毕郝邬安常乐于时傅皮卞齐康伍余元卜顾孟平黄和穆萧尹姚邵湛汪祁毛禹狄米贝明臧计伏成戴谈宋茅庞熊纪舒屈项祝董梁杜阮蓝闵席季麻强贾路娄危江童颜郭梅盛林刁钟徐邱骆高夏蔡田樊胡凌霍虞万支柯昝管卢莫经房裘缪干解应宗丁宣贲邓郁单杭洪包诸左石崔吉钮龚程嵇邢滑裴陆荣翁荀羊於惠甄曲家封芮羿储靳汲邴糜松井段富巫乌焦巴弓牧隗山谷车侯宓蓬全郗班仰秋仲伊宫宁仇栾暴甘钭厉戎祖武符刘景詹束龙叶幸司韶郜黎蓟薄印宿白怀蒲邰从鄂索咸籍赖卓蔺屠蒙池乔阴鬱胥能苍双闻莘党翟谭贡劳逄姬申扶堵冉宰郦雍卻璩桑桂濮牛寿通边扈燕冀郏浦尚农温别庄晏柴瞿阎充慕连茹习宦艾鱼容向古易慎戈廖庾终暨居衡步都耿满弘匡国文寇广禄阙东欧殳沃利蔚越夔隆师巩厍聂晁勾敖融冷辛阚那简饶空曾毋沙乜养鞠须丰巢关蒯相查后荆红游竺权逯盖益桓公";

export const XIAOMAN_NAME_RE = new RegExp(`[${COMMON_SURNAMES}]小满`, "gu");
export const LUCHEN_IDIOM_RE = /神州陆沉/gu;
export const JIANGUO_PLACE_RE = /建国(?:路|街|大道|村|镇|桥|门|北路|南路|东路|西路|小区|广场)/gu;

// G20: Fourth-wall / engineering chapter numbers (Track 1: >= 1)
export const FOURTH_WALL_RE = new RegExp(
  [
    "(?<![宪法刑法民法书经史典律条例])第[0-9０-９一二三四五六七八九十百千万两〇零]+[章卷](?![程法宗回])",
    "上一幕",
    "承接上章",
    "上[一二]章",
    "下[一二]章",
    "过渡水章",
    "(?:详见|参见|见)\\s*C0*\\d+(?![0-9])",
    "[（(]\\s*C0*\\d+(?:\\s*[-~～—–]\\s*C0*\\d+)?\\s*[）)]",
  ].join("|"),
  "gu",
);

// G21: Construction residue (Mechanical hard) & Markdown residue (Mechanical hint)
export const RESIDUE_PATTERNS: readonly RegExp[] = [
  /\uFFFD/gu,
  /[\[【]\s*(?:待补|TODO|FIXME|占位|此处省略|待完善|待填)[^\]】]{0,40}[\]】]/giu,
  /<!--[\s\S]*?-->/gu,
];

export const MARKDOWN_RESIDUE_RE = /\*\*[^*\n]{1,40}\*\*|`[^`\n]{1,40}`/gu;

// G07: Residual chapter heading on line 1 of body (Mechanical hard)
export const BODY_LEADING_HEADING_RE = /^(?:#{1,3}\s*)?(?:第\s*[0-9０-９一二三四五六七八九十百千万两〇零]+\s*[章回节]|C0*\d+)(?:\s|：|:|$)/u;

// G22: Author note in last 5 lines (Mechanical hint)
export const AUTHOR_NOTE_RE = /^(?:PS|P\.S\.|ps|作者有话说|作者的话|求月票|求推荐票|求追读|求收藏|第[0-9一二三四五六七八九十]+更|加更|感谢.{0,20}打赏)/iu;

// Track 2: Semi-classical hardening vocabulary
export const SEMI_CLASSICAL_TERMS: readonly string[] = [
  "皆",
  "遂",
  "乃",
  "颇",
  "甚",
  "竟",
  "然则",
  "盖因",
  "岂料",
  "未曾",
  "毋庸",
  "何必",
  "须知",
  "且慢",
  "休要",
  "莫非",
  "若非",
  "唯恐",
  "尚且",
  "终究",
  "俄而",
  "旋即",
  "须臾",
  "顷刻",
  "倏忽",
  "良久",
  "片刻",
  "颔首",
  "哂笑",
  "作罢",
  "端详",
  "忖度",
  "思忖",
  "沉吟",
  "默然",
  "肃然",
  "愕然",
  "凛然",
  "嫣然",
  "惘然",
  "淡然",
  "欣然",
  "慨然",
  "断然",
  "竟敢",
  "岂容",
  "焉能",
  "诚然",
  "固然",
  "纵然",
  "虽说",
  "殊不知",
  "不料",
  "岂止",
  "无妨",
  "何妨",
  "切莫",
  "切记",
  "且看",
  "暂且",
];

// G29: Ending AI trailer clichés
export const ENDING_AI_RE = /(?:命运的齿轮|拉开序幕|新的征程|风暴才刚刚开始|一切才刚刚开始|真正的考验才刚|好戏才刚刚开始|更大的风暴|新的篇章)/gu;

// B81: Complete 20-code + 7-mechanical repair tips & keep boundaries
export const HYGIENE_CODE_GUIDES: Readonly<Record<HygieneCode | MechanicalCode, HygieneCodeGuide>> = {
  // Mechanical (0)
  empty_chapter: {
    code: "empty_chapter",
    label: "空章",
    track: 0,
    repairTip: "补写本章正文内容后再进行体检或审稿。",
    keepBoundary: "仅草稿占位阶段允许暂空。",
  },
  heading_mismatch: {
    code: "heading_mismatch",
    label: "正文首行残留章标题",
    track: 0,
    repairTip: "删除正文首行重复的「第N章 / # 标题」，章题统一由标题栏维护。",
    keepBoundary: "若故事内人物朗读古籍章节名，不应放在首行充当标题。",
  },
  residue: {
    code: "residue",
    label: "施工残留/坏字符",
    track: 0,
    repairTip: "清理所有 [待补/TODO/占位]、HTML 注释或乱码字符（U+FFFD）。",
    keepBoundary: "正文交付零容忍，无保留例外。",
  },
  markdown_residue: {
    code: "markdown_residue",
    label: "Markdown 格式残留",
    track: 0,
    repairTip: "去掉正文中的 **粗体** 与反引号，改用纯中文标点与动作强调。",
    keepBoundary: "系统提示框统一用【】而不用 Markdown 语法。",
  },
  author_note: {
    code: "author_note",
    label: "末尾作者附言",
    track: 0,
    repairTip: "移除正文末尾的 PS、求月票、加更或感谢打赏等附言，保持正文纯净。",
    keepBoundary: "如确需留给读者的话，请在发布平台附言栏填写。",
  },
  chapter_short: {
    code: "chapter_short",
    label: "章长偏短",
    track: 0,
    repairTip: "检查主戏是否未演足交手或结果落地，补实正面戏肉而非注水凑字。",
    keepBoundary: "刻意设计的极短高潮转折章可在作者确认后保留。",
  },
  chapter_long: {
    code: "chapter_long",
    label: "章长偏长",
    track: 0,
    repairTip: "检查是否塞入了多场独立主戏或重复过渡，可拆分到下一章或收紧旁白。",
    keepBoundary: "卷末重场收官章可适度放宽。",
  },

  // Track 1 (8 hard codes)
  first_order_cliche: {
    code: "first_order_cliche",
    label: "一阶套话（≥2 处）",
    track: 1,
    repairTip: "将「指节发白、瞳孔微缩、倒吸凉气」等生理套话换成具体物件受力、视线落点或行为选择。",
    keepBoundary: "全章偶发 1 处且贴合紧张峰值时可保留，避免连续重复。",
  },
  ai_tone_density: {
    code: "ai_tone_density",
    label: "AI 腔密度过高",
    track: 1,
    repairTip: "删去「仿佛在这一刻、不容置疑、命运的齿轮」等抽象拔高腔，直接写具体动作与后果。",
    keepBoundary: "保留人物本身严肃宣言的口语语气，去掉旁白替读者总结意义的话。",
  },
  second_order_density: {
    code: "second_order_density",
    label: "二阶套词过密",
    track: 1,
    repairTip: "大幅压缩「猛地、骤然、冷笑、挑眉、心头一震」，用前置因果和干净动词替代副词加速。",
    keepBoundary: "确需突发转向时每千字至多保留 1–2 处强转折词。",
  },
  symmetric_cliche: {
    code: "symmetric_cliche",
    label: "对称排比腔过密",
    track: 1,
    repairTip: "拆散「不是……而是 / 与其说……不如说」的书面论证句，直接落到当事人真实判断。",
    keepBoundary: "人物辩论或正式说理场合可保留 1–2 处。",
  },
  dash_dense: {
    code: "dash_dense",
    label: "成对破折号夹注过密",
    track: 1,
    repairTip: "将「——……——」夹注拆成独立短句或融入行动顺叙，减少打断阅读节奏。",
    keepBoundary: "仅保留真正打断思绪或反转题眼的 1–2 处夹注。",
  },
  para_brick_wall: {
    code: "para_brick_wall",
    label: "砖块长段墙",
    track: 1,
    repairTip: "按动作转换、视线落点或说话人换段，让段落契合当前阅读载体呼吸。",
    keepBoundary: "一条完整不可拆分的推演证据链可以留在同段，不必强行碎切。",
  },
  ai_collapsed_name: {
    code: "ai_collapsed_name",
    label: "AI 趋同人名",
    track: 1,
    repairTip: "将高频趋同人名（如陆沉、林渊、沈砚、苏清雪、某小满）替换为贴合本世界阶层与地域的命名。",
    keepBoundary: "若为本书既定主角/地名，可在书籍档案的豁免人名中添加；成语「神州陆沉」与地名「建国路」已自动豁免。",
  },
  fourth_wall: {
    code: "fourth_wall",
    label: "第四墙/工程章号泄漏",
    track: 1,
    repairTip: "删除正文中的「第N章、上一幕、详见 C001」等工程注释，改成故事内时间与事件指代。",
    keepBoundary: "故事内真实典籍或律法的章节引用（如《刑法》第三章、章程、卷宗）保留。",
  },

  // Track 2 (12 vitality/syntax codes)
  para_thick: {
    code: "para_thick",
    label: "段均偏厚",
    track: 2,
    repairTip: "对照当前载体与节奏档，将叙述中过满的复合段按动作/观察切开。",
    keepBoundary: "推演、蓄势或高潮段落允许比日常段落略厚。",
  },
  colloq_dehydration: {
    code: "colloq_dehydration",
    label: "口语脱水",
    track: 2,
    repairTip: "正文过于书面干涩（「的/了/着」过少），顺着活人说话与动作气口理顺句法。",
    keepBoundary: "古风文言或电报/档案摘录片段可酌情放宽。",
  },
  semi_classical_hardening: {
    code: "semi_classical_hardening",
    label: "半文言板结",
    track: 2,
    repairTip: "按本书语域档清理「遂、乃、俄而、颔首、沉吟」等伪古风套词，改用准确白话动词。",
    keepBoundary: "高身份古装角色正式对话或公文信札按角色身份保留。",
  },
  low_dialogue_share: {
    code: "low_dialogue_share",
    label: "对话/交互占比过低",
    track: 2,
    repairTip: "检查是否陷入大段闷头旁白或静态心理分析，把交锋落回带潜台词的对白与现场交互。",
    keepBoundary: "独行探险、潜行伏击或孤境求生章可合理低对话。",
  },
  dash_overuse: {
    code: "dash_overuse",
    label: "破折号偏多",
    track: 2,
    repairTip: "减少习惯性破折号解释，用逗号、句号或具体动作自然衔接。",
    keepBoundary: "译文/西幻语域可适度放宽，但仍将破折号留给压题眼的停顿。",
  },
  cliche_cross_repeat: {
    code: "cliche_cross_repeat",
    label: "跨章重复一阶套话",
    track: 2,
    repairTip: "同一套话在多章反复出现，请换用本章独有的实物细节或动作反应。",
    keepBoundary: "若为角色刻意的标志性口头禅，应写入风味契约豁免表。",
  },
  excl_overuse: {
    code: "excl_overuse",
    label: "感叹号过载",
    track: 2,
    repairTip: "遮住感叹号重读：靠动词与后果撑住力度，而不是靠满屏感叹号拔高音量。",
    keepBoundary: "极端混乱喊杀或惊变现场可局部保留。",
  },
  flavor_clash: {
    code: "flavor_clash",
    label: "风味契约破味词命中",
    track: 2,
    repairTip: "核对命中的禁区破味词（硬拦截）与语境复核词，替换为符合本世界语域与时代刻度的表达。",
    keepBoundary: "已列入契约豁免短语的组合自动放行。",
  },
  telegraph_staccato: {
    code: "telegraph_staccato",
    label: "电报腔/碎句连砸",
    track: 2,
    repairTip: "把连续砍掉主谓的极短句与单破折号半句合回完整动作气口。",
    keepBoundary: "重锤表态、垂危喘息、默契问答、抖包袱停顿与冷硬角色习惯这五类极短句保留。",
  },
  report_list_style: {
    code: "report_list_style",
    label: "汇报清单腔/总结腔",
    track: 2,
    repairTip: "去掉「第一/第二、综上所述、冒号分点、长顿号清单」，把信息拆进人物行动与对峙里。",
    keepBoundary: "故事内真实的军报、账单宣读或清单查验可局部保留。",
  },
  mech_swap_repeat: {
    code: "mech_swap_repeat",
    label: "机械构式/换壳口癖复读",
    track: 2,
    repairTip: "清理高频复读的「一下X了、顿了顿/沉默一瞬、微微/轻轻一X」等机械微动作壳子。",
    keepBoundary: "单处准确动作可留，重在消除同章连片复读。",
  },
  ledger_in_prose: {
    code: "ledger_in_prose",
    label: "正文记账流水",
    track: 2,
    repairTip: "把钱粮、库存、经验值与时间差核算退回后台状态账，正文只演拿数字当刀子的对质。",
    keepBoundary: "人物当面核账、讨价还价或以具体数字逼迫对方改口时，放在引号对白中演足。",
  },
};
