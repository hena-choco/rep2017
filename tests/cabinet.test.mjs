// 内閣布陣（選挙結果に影響しないこと）・特性タグ・構成サマリー・首班指名選挙の検証
// 実行: node tests/cabinet.test.mjs
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const engine = require("../js/engine.js");

const dataJs = readFileSync(new URL("../js/data.js", import.meta.url), "utf8");
const sandbox = { window: {} };
vm.runInNewContext(dataJs, sandbox);
const data = sandbox.window.SIM_DATA;

let ok = true;
function check(label, cond, detail = "") {
  console.log(`${label}: ${cond ? "OK" : "NG"} ${detail}`);
  if (!cond) ok = false;
}

// 政党カラー・表示名
const expectedColors = {
  ldp: "#BD2C40", cdp: "#193F8F", kibou: "#2E7B4D", komei: "#F06292",
  jcp: "#7957DA", ishin: "#8BC34A", sdp: "#4FC3F7", daichi: "#2E7D32",
  shoha: "#757575", ind: "#BDBDBD",
};
check("政党カラー統一",
  engine.DISPLAY_GROUPS.every((g) => g.color === expectedColors[g.id]));
check("政党カラー背景の文字色は全て白",
  engine.DISPLAY_GROUPS.every((g) => g.text === "#fff"));
check("日本維新の会の表示名",
  engine.DISPLAY_GROUPS.find((g) => g.id === "ishin").name === "日本維新の会");

// 史実内閣がデフォルトで、補正は全政党ちょうど1.0
// 兼務ポストは1ポスト1行に分割され、全53ポストを20人が兼任する
check("史実内閣は53ポスト・20人",
  engine.HISTORICAL_CABINET.length === 53 &&
  engine.HISTORICAL_MINISTER_COUNT === 20 &&
  engine.uniqueMinisters(engine.HISTORICAL_CABINET).length === 20,
  `(${engine.HISTORICAL_CABINET.length}ポスト・${engine.HISTORICAL_MINISTER_COUNT}人)`);
const postCountByName = {};
for (const e of engine.HISTORICAL_CABINET) {
  postCountByName[e.name] = (postCountByName[e.name] || 0) + 1;
}
check("史実内閣の兼任者（麻生4・世耕5・松山8・梶山5ほか14人）",
  postCountByName["麻生太郎"] === 4 && postCountByName["野田聖子"] === 3 &&
  postCountByName["世耕弘成"] === 5 && postCountByName["松山政司"] === 8 &&
  postCountByName["梶山弘志"] === 5 && postCountByName["江崎鉄磨"] === 4 &&
  Object.values(postCountByName).filter((n) => n > 1).length === 14,
  JSON.stringify(Object.fromEntries(
    Object.entries(postCountByName).filter(([, n]) => n > 1))));
check("分割後のポスト名に結合表記（・）が残っていない（公式名の・は除く）",
  engine.HISTORICAL_CABINET.every((e) =>
    engine.splitCabinetPost(e.post).length === 1),
  engine.HISTORICAL_CABINET.map((e) => e.post).join(" / "));

// 旧形式の結合ポストは兼任形式へ展開できる（担当者を保持）
const expandedOld = engine.expandCabinetPosts([
  { post: "副総理・内閣府特命担当大臣（行政刷新）", name: "麻生太郎", group: "ldp" },
  { post: "総務大臣・内閣府特命担当大臣（沖縄及び北方対策）国家公安委員会委員長・内閣府特命担当大臣（消費者）",
    name: "小此木八郎", group: "ldp" },
  { post: "内閣府特命担当大臣（金融・新しい公共・少子化対策・男女共同参画）",
    member: "松山政司" },
  { post: "内閣府特命担当大臣（経済財政政策・科学技術政策）・国家戦略担当大臣",
    name: "茂木敏充", group: "ldp" },
  { post: "内閣府特命担当大臣（防災）・郵政民営化担当大臣", name: "江崎鉄磨", group: "ldp" },
]);
check("旧形式の結合ポストを分割展開できる",
  expandedOld.length === 2 + 4 + 4 + 3 + 2 &&
  expandedOld.filter((e) => e.name === "麻生太郎").length === 2 &&
  expandedOld.filter((e) => e.name === "小此木八郎").length === 4 &&
  expandedOld.filter((e) => e.member === "松山政司").length === 4 &&
  expandedOld.every((e) => engine.splitCabinetPost(e.post).length === 1),
  expandedOld.map((e) => `${e.post}:${e.name || e.member}`).join(" / "));
// 閣僚の数値評価と内閣布陣の補正は廃止済み
check("エンジンに数値評価・内閣補正の関数が残っていない",
  !Object.keys(engine).some((k) => /ability|cabinetFactor|ministerDistrict/i.test(k)),
  Object.keys(engine).join(","));

// 兼任者は構成サマリーで1人として数える: 史実内閣に兼任ポストを追加しても
// 閣僚人数は変わらない
const extraConcurrent = [
  ...engine.HISTORICAL_CABINET,
  { post: "内閣府特命担当大臣（兼任テスト）", name: "麻生太郎", group: "ldp",
    candidateId: "fukuoka-8-1" },
  { post: "内閣府特命担当大臣（兼任テスト2）", name: "石井啓一", group: "komei",
    candidateId: "pr-north-kanto-komei-1" },
];
check("兼任ポストを追加しても閣僚人数は20人のまま",
  engine.uniqueMinisters(extraConcurrent).length === 20);
// 同一人物を何ポストに任命しても1人分として数える
const singlePost = [{ post: "副総理", name: "兼任テスト大臣", group: "ldp" }];
const manyPosts = Array.from({ length: 5 }, (_, i) => ({
  post: `ポスト${i + 1}`, name: "兼任テスト大臣", group: "ldp" }));
const lookupNone = () => null;
check("同一人物の複数ポスト任命は構成サマリーで1人分として数える",
  engine.cabinetSummary(singlePost, lookupNone).people === 1 &&
  engine.cabinetSummary(manyPosts, lookupNone).people === 1 &&
  engine.cabinetSummary(manyPosts, lookupNone).posts === 5);

// 無変更で史実議席を完全再現
const base = engine.simulate(data, { cabinetLineup: engine.HISTORICAL_CABINET });
const expected = { ldp: 281, cdp: 54, kibou: 50, komei: 29, jcp: 12,
  ishin: 11, sdp: 2, daichi: 0, shoha: 0, ind: 26 };
check("史実内閣・無変更で史実議席を完全再現",
  Object.entries(expected).every(([g, n]) => base.tally[g].total === n),
  JSON.stringify(Object.fromEntries(Object.entries(base.tally).map(([g, t]) => [g, t.total]))));

// 兼任ポストを追加しただけでは結果は変わらない
const extraResult = engine.simulate(data, { cabinetLineup: extraConcurrent });
check("兼任ポスト追加のみでは史実議席のまま",
  Object.entries(expected).every(([g, n]) => extraResult.tally[g].total === n),
  JSON.stringify(Object.fromEntries(
    Object.entries(extraResult.tally).map(([g, t]) => [g, t.total]))));

// 布陣をどう変えても議席は変わらない（内閣布陣は選挙結果に影響しない）
const tallyOf = (r) => Object.fromEntries(
  Object.entries(r.tally).map(([g, t]) => [g, t.total]));
const lineupVariants = {
  "空の布陣": [],
  "全ポスト空席": engine.HISTORICAL_CABINET.map((m) => ({ post: m.post, name: "", group: "ind" })),
  "閣僚1人を新人へ交代": engine.HISTORICAL_CABINET.map((m) =>
    m.name === "麻生太郎" ? { ...m, name: "新人", candidateId: undefined } : m),
  "立憲民主党中心の布陣": engine.HISTORICAL_CABINET.map((m) => ({ ...m, group: "cdp" })),
  "旧設定の数値項目が残った布陣": engine.HISTORICAL_CABINET.map((m) => ({ ...m, ability: 200 })),
  "首相だけの布陣": [{ post: "内閣総理大臣", name: "枝野幸男", group: "cdp" }],
};
for (const [label, lineup] of Object.entries(lineupVariants)) {
  const r = engine.simulate(data, { cabinetLineup: lineup });
  check(`布陣変更で議席が変わらない: ${label}`,
    JSON.stringify(tallyOf(r)) === JSON.stringify(expected) &&
    !("cabinetFactors" in r),
    JSON.stringify(tallyOf(r)));
}
// 支持率を動かせば結果は変わる（布陣への評価は支持率で表現する）
const supportMoved = engine.simulate(data, {
  cabinetLineup: lineupVariants["立憲民主党中心の布陣"],
  supportFactors: { cdp: 2.0 },
});
check("支持率を動かすと議席が変わる",
  supportMoved.tally.cdp.total > 54, `(54→${supportMoved.tally.cdp.total})`);

// 首班指名: 史実議席で各党が自党候補へ投票すると安倍晋三が過半数で勝つ
const houseTally = Object.fromEntries(
  Object.entries(base.tally).map(([g, t]) => [g, t.total]));
const senateTally = {};
for (const g of engine.DISPLAY_GROUPS) senateTally[g.id] = 0;
const MEMBER_GROUP = { "自由民主党": "ldp", "立憲民主党": "cdp", "希望の党": "kibou",
  "民進党": "kibou", "公明党": "komei", "日本共産党": "jcp",
  "日本維新の会": "ishin", "社会民主党": "sdp", "沖縄社会大衆党": "sdp",
  "自由党": "shoha", "日本のこころ": "shoha", "無所属": "ind" };
for (const m of data.senateMembers) {
  const gid = MEMBER_GROUP[m.party];
  if (gid) senateTally[gid]++;
}
const votes = { ldp: "安倍晋三", cdp: "枝野幸男", kibou: "渡辺周",
  komei: "山口那津男", jcp: "志位和夫", ishin: "片山虎之助",
  sdp: "福島瑞穂", shoha: "青木愛", ind: "小沢一郎" };
const pm = engine.pmElection(houseTally, senateTally, votes, {});
check("首班指名: 安倍晋三が衆議院で過半数（281票）",
  pm.winner === "安倍晋三" && pm.house.round1["安倍晋三"] === 281 &&
  pm.house.decisiveRound === 1,
  JSON.stringify(pm.house.round1));
check("組閣の母体は勝者を指名した政党のみ",
  JSON.stringify(pm.nominatingParties) === JSON.stringify(["ldp"]),
  JSON.stringify(pm.nominatingParties));

// 投票先変更: 公明党が安倍晋三へ投票すると母体に公明党が加わる
const pm2 = engine.pmElection(houseTally, senateTally,
  { ...votes, komei: "安倍晋三" }, {});
check("投票先変更で組閣の母体が変わる",
  pm2.house.round1["安倍晋三"] === 310 &&
  pm2.nominatingParties.includes("ldp") && pm2.nominatingParties.includes("komei"),
  JSON.stringify(pm2.nominatingParties));

// 連立デフォルト: 公明党は安倍晋三を指名し、自民＋公明が組閣母体
check("首班指名デフォルト: 公明は安倍晋三を指名",
  engine.PM_COALITION_DEFAULTS.komei === "安倍晋三",
  JSON.stringify(engine.PM_COALITION_DEFAULTS));
const pmCoalition = engine.pmElection(houseTally, senateTally,
  { ...votes, ...engine.PM_COALITION_DEFAULTS }, {});
check("連立指名: 安倍晋三310票・組閣母体は自民＋公明",
  pmCoalition.winner === "安倍晋三" &&
  pmCoalition.house.round1["安倍晋三"] === 310 &&
  ["ldp", "komei"].every((g) => pmCoalition.nominatingParties.includes(g)),
  JSON.stringify(pmCoalition.nominatingParties));

// 決選投票: 過半数に届かない場合は上位2名で相対多数
const pm3 = engine.pmElection(
  { ldp: 200, cdp: 150, ishin: 115 }, { ldp: 80, cdp: 90, ishin: 72 },
  { ldp: "候補A", cdp: "候補B", ishin: "候補C" },
  { ishin: "候補B" });
check("決選投票で相対多数の候補が勝つ",
  pm3.house.decisiveRound === 2 && pm3.winner === "候補B" &&
  pm3.house.runoff["候補B"] === 265,
  JSON.stringify(pm3.house));
check("決選投票で勝者を指名した政党が組閣の母体",
  pm3.nominatingParties.includes("cdp") && pm3.nominatingParties.includes("ishin") &&
  !pm3.nominatingParties.includes("ldp"),
  JSON.stringify(pm3.nominatingParties));

// 特性タグ: 略歴から判定できる範囲で付け、判定できない人には付けない
const profileByName = {};
for (const m of data.houseMembers) {
  profileByName[m.name] = m.candidateId2017 ? data.profiles[m.candidateId2017] : null;
}
for (const m of data.senateMembers) profileByName[m.name] = data.senateProfiles[m.id];
const tagsOf = (name) => engine.traitTags(profileByName[name]);
check("特性タグ代表例: 安倍晋三（首相・閣僚・党役員）",
  ["首相経験", "閣僚経験", "党役員経験"].every((t) => tagsOf("安倍晋三").includes(t)),
  tagsOf("安倍晋三").join("・"));
check("特性タグ代表例: 麻生太郎（財務・金融分野／外交分野／民間経験）",
  ["首相経験", "閣僚経験", "財務・金融分野", "外交分野", "民間経験"]
    .every((t) => tagsOf("麻生太郎").includes(t)),
  tagsOf("麻生太郎").join("・"));
check("特性タグ代表例: 斎藤健（官僚経験・農林水産分野）",
  ["閣僚経験", "官僚経験", "農林水産分野"].every((t) => tagsOf("斎藤健").includes(t)),
  tagsOf("斎藤健").join("・"));
check("特性タグ代表例: 蓮舫（閣僚経験・党役員経験・報道経験）",
  ["閣僚経験", "党役員経験", "報道経験"].every((t) => tagsOf("蓮舫").includes(t)),
  tagsOf("蓮舫").join("・"));
check("特性タグ代表例: 逢坂誠二（地方首長経験）／太田房江（地方首長・官僚・教授）",
  tagsOf("逢坂誠二").includes("地方首長経験") &&
  ["地方首長経験", "官僚経験", "教授", "経済産業分野"]
    .every((t) => tagsOf("太田房江").includes(t)),
  `${tagsOf("逢坂誠二").join("・")} / ${tagsOf("太田房江").join("・")}`);
check("特性タグ代表例: 山添拓（弁護士・法務分野）／今井絵理子（芸能・スポーツ経験）",
  tagsOf("山添拓").includes("弁護士") && tagsOf("山添拓").includes("法務分野") &&
  tagsOf("今井絵理子").includes("芸能・スポーツ経験"),
  `${tagsOf("山添拓").join("・")} / ${tagsOf("今井絵理子").join("・")}`);
// 副大臣・政務官・首相補佐官・○○相秘書官は閣僚経験に数えない。
// ただし史実内閣の参院閣僚（世耕弘成・中川雅治・松山政司）は、参院略歴が
// 入閣前の記載でも閣僚経験タグが付く（世耕弘成は2016年8月から経済産業大臣
// で再任。なお略歴に根拠がないため経済産業分野タグは付かない）。
check("史実内閣の参院閣僚3人に閣僚経験タグが付く（世耕・中川・松山）",
  ["世耕弘成", "中川雅治", "松山政司"]
    .every((n) => tagsOf(n).includes("閣僚経験")) &&
  tagsOf("世耕弘成").includes("副大臣・政務官等経験") &&
  !tagsOf("世耕弘成").includes("経済産業分野") &&
  !tagsOf("吉川貴盛").includes("閣僚経験"),
  `${tagsOf("世耕弘成").join("・")} / ${tagsOf("吉川貴盛").join("・")}`);
// プロフィールのない引退・不出馬議員にはタグを付けない
check("プロフィールなしの議員には特性タグを付けない",
  engine.traitTags(null).length === 0 && tagsOf("谷垣禎一").length === 0);
// 714人全体の付与状況（判定できない人には無理に付けない）
const tagCounts = {};
let noTagCount = 0;
const poolProfiles = [
  ...data.houseMembers.map((m) =>
    m.candidateId2017 ? data.profiles[m.candidateId2017] : null),
  ...data.senateMembers.map((m) => data.senateProfiles[m.id]),
];
for (const prof of poolProfiles) {
  const tags = engine.traitTags(prof);
  if (!tags.length) noTagCount++;
  for (const t of tags) tagCounts[t] = (tagCounts[t] || 0) + 1;
}
check("特性タグ付与人数（714人中、閣僚経験116人・地方首長経験31人・タグなし31人）",
  poolProfiles.length === 714 &&
  tagCounts["閣僚経験"] === 116 && tagCounts["地方首長経験"] === 31 &&
  tagCounts["首相経験"] === 4 && noTagCount === 31,
  JSON.stringify(tagCounts));

// 内閣の構成サマリー: 史実内閣（53ポスト・20人、衆16・参4）
function poolInfo(name) {
  const house = data.houseMembers.find((m) => m.name === name);
  if (house) {
    const prof = house.candidateId2017 ? data.profiles[house.candidateId2017] : null;
    return { age: prof ? prof.age : null, house: "衆",
             tags: engine.traitTags(prof), profileKnown: !!prof };
  }
  const senate = data.senateMembers.find((m) => m.name === name);
  if (senate) {
    const prof = data.senateProfiles[senate.id];
    return { age: prof.ageAtElection + (2017 - prof.electionYear), house: "参",
             tags: engine.traitTags(prof), profileKnown: true };
  }
  return null;
}
const histSummary = engine.cabinetSummary(
  engine.HISTORICAL_CABINET, (e) => poolInfo(e.name || e.member));
check("構成サマリー: 史実内閣は53ポスト・20人（衆16・参4）",
  histSummary.posts === 53 && histSummary.people === 20 &&
  histSummary.houseMembers === 16 && histSummary.senateMembers === 4,
  JSON.stringify(histSummary));
check("構成サマリー: 史実内閣の平均年齢61.95歳（20人全員判明）",
  histSummary.ageKnown === 20 && Math.abs(histSummary.averageAge - 61.95) < 1e-9,
  `(平均=${histSummary.averageAge})`);
check("構成サマリー: 閣僚経験者20人・初入閣0人（略歴判定、20人中）",
  histSummary.experienceJudged === 20 &&
  histSummary.ministerExperienced === 20 && histSummary.firstTimeCabinet === 0,
  JSON.stringify(histSummary));
// 判定できない人は分母から除く（プロフィールなし・年齢不明・プール外）
const mixedSummary = engine.cabinetSummary([
  { post: "内閣総理大臣", name: "安倍晋三" },
  { post: "副総理", name: "安倍晋三" },
  { post: "財務大臣", name: "谷垣禎一" },
  { post: "外務大臣", name: "プール外の人物" },
  { post: "法務大臣", name: "" },
], (e) => poolInfo(e.name || e.member));
check("構成サマリー: 兼任1人・判定不能者は分母から除外",
  mixedSummary.people === 3 && mixedSummary.ageKnown === 1 &&
  mixedSummary.experienceJudged === 1 &&
  mixedSummary.ministerExperienced === 1 && mixedSummary.firstTimeCabinet === 0 &&
  Math.abs(mixedSummary.averageAge - 63) < 1e-9,
  JSON.stringify(mixedSummary));

// 参院プロフィールの充足率（略歴・読みは242人全員、学歴は241人。
// アントニオ猪木は朝日2013一覧に学歴の記載がない）
const senateProfiles = Object.values(data.senateProfiles || {});
check("参院プロフィール242人分（略歴・読み242人、学歴241人）",
  senateProfiles.length === 242 &&
  senateProfiles.filter((p) => p.career).length === 242 &&
  senateProfiles.filter((p) => p.reading).length === 242 &&
  senateProfiles.filter((p) => p.education).length === 241 &&
  senateProfiles.filter((p) => !p.education)
    .every((p) => p.name === "アントニオ猪木"),
  `(n=${senateProfiles.length}, 略歴=${senateProfiles.filter((p) => p.career).length}, ` +
  `読み=${senateProfiles.filter((p) => p.reading).length}, ` +
  `学歴=${senateProfiles.filter((p) => p.education).length})`);
// 補完した3人（繰上当選・表記ゆれ・漢字訂正）
const byName = Object.fromEntries(senateProfiles.map((p) => [p.name, p]));
check("補完3人のプロフィール（竹内真二・森まさこ・礒崎陽輔）",
  byName["竹内真二"]?.senateWins === 1 &&
  byName["竹内真二"]?.statusAtElection === "新" &&
  byName["竹内真二"]?.education === "早大" &&
  byName["森まさこ"]?.senateWins === 2 &&
  byName["森まさこ"]?.statusAtElection === "前" &&
  byName["森まさこ"]?.recommendation === "公明" &&
  byName["礒崎陽輔"]?.senateWins === 2 &&
  byName["礒崎陽輔"]?.statusAtElection === "前" &&
  byName["礒崎陽輔"]?.recommendation === "公明" &&
  !byName["磯崎陽輔"] &&
  data.senateMembers.some((m) => m.name === "礒崎陽輔") &&
  !data.senateMembers.some((m) => m.name === "磯崎陽輔"));

// 首班指名グラフ用 breakdown: 票数合計が衆465・参242と一致
function breakdownTotal(bd) {
  return Object.values(bd || {}).reduce((a, r) => a + r.total, 0);
}
function breakdownPartyTotal(bd) {
  return Object.values(bd || {}).reduce(
    (a, r) => a + Object.values(r.byParty).reduce((x, y) => x + y, 0), 0);
}
check("首班指名 breakdown 合計: 衆465・参242",
  breakdownTotal(pm.house.breakdown1) === 465 &&
  breakdownPartyTotal(pm.house.breakdown1) === 465 &&
  breakdownTotal(pm.senate.breakdown1) === 242 &&
  breakdownPartyTotal(pm.senate.breakdown1) === 242,
  `(衆=${breakdownTotal(pm.house.breakdown1)}, 参=${breakdownTotal(pm.senate.breakdown1)})`);
check("首班指名 breakdown: 安倍晋三281票は自民党票のみ",
  pm.house.breakdown1["安倍晋三"].total === 281 &&
  pm.house.breakdown1["安倍晋三"].byParty.ldp === 281);
check("決選投票 breakdown 合計も衆465・参242",
  breakdownTotal(pm3.house.runoffBreakdown) === 465 &&
  breakdownTotal(pm3.senate.runoffBreakdown) === 242,
  `(衆=${breakdownTotal(pm3.house.runoffBreakdown)}, 参=${breakdownTotal(pm3.senate.runoffBreakdown)})`);


// 建制順: 兼任ポストが担当者ごとに固まらず、建制順の位置に分散する
const sortedPosts = engine.sortCabinetPosts(engine.HISTORICAL_CABINET).map((e) => e.post);
const ranks = sortedPosts.map((post) => engine.cabinetPostRank(post));
check("建制順ソート: ランクが単調非減少",
  ranks.every((r, i) => i === 0 || ranks[i - 1] <= r), sortedPosts.join(" / "));
check("建制順: 総理→副総理→総務→法務→外務→財務の順",
  sortedPosts.slice(0, 6).join(",") ===
  "内閣総理大臣,副総理,総務大臣,法務大臣,外務大臣,財務大臣",
  sortedPosts.slice(0, 6).join(","));
check("建制順: 特命担当大臣は国家公安委員会委員長の後、その他の担当大臣は最後",
  sortedPosts.indexOf("国家公安委員会委員長") <
    sortedPosts.findIndex((post) => post.startsWith("内閣府特命担当大臣")) &&
  sortedPosts.findIndex((post) => post.startsWith("内閣府特命担当大臣")) <
    sortedPosts.findIndex((post) => engine.cabinetPostRank(post) === 50));
// 追加ポストも建制順の位置へ入る
const withAdded = engine.sortCabinetPosts(
  engine.formationDefaultCabinet().concat([
    { post: "内閣府特命担当大臣（防災）", member: "" },
    { post: "国家公安委員会委員長", member: "" },
    { post: "○○担当大臣", member: "" },
  ])).map((e) => e.post);
check("追加ポストの建制順挿入（公安→特命→その他担当）",
  withAdded.indexOf("復興大臣") < withAdded.indexOf("国家公安委員会委員長") &&
  withAdded.indexOf("国家公安委員会委員長") <
    withAdded.indexOf("内閣府特命担当大臣（防災）") &&
  withAdded[withAdded.length - 1] === "○○担当大臣", withAdded.join(" / "));
// 組閣の初期ポストは基本15ポストのみ
const formationDefault = engine.formationDefaultCabinet();
check("組閣初期ポストは基本15ポストのみ（公安・特命・その他担当なし）",
  formationDefault.length === 15 &&
  formationDefault[0].post === "内閣総理大臣" &&
  formationDefault.every((e) => e.post !== "国家公安委員会委員長" &&
    !e.post.startsWith("内閣府特命担当大臣") &&
    engine.cabinetPostRank(e.post) <= 31),
  formationDefault.map((e) => e.post).join(" / "));

console.log(ok ? "\n内閣・首班指名検証: 全項目OK" : "\n内閣・首班指名検証: NGあり");
process.exit(ok ? 0 : 1);
