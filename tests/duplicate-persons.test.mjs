// 重複人物（同名の別人・参院→衆院転身）のID基準化の検証
// 実行: node tests/duplicate-persons.test.mjs
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const engine = require("../js/engine.js");
const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");

const dataJs = readFileSync(new URL("../js/data.js", import.meta.url), "utf8");
const sandbox = { window: {} };
vm.runInNewContext(dataJs, sandbox);
const data = sandbox.window.SIM_DATA;

let ok = true;
function check(label, cond, detail = "") {
  console.log(`${label}: ${cond ? "OK" : "NG"} ${detail}`);
  if (!cond) ok = false;
}

// ---- 同名の別人は候補者IDで区別する ----
const kanekoFukushima = data.profiles["fukushima-1-1"];
const kanekoNiigata = data.profiles["niigata-4-2"];
const itoGunma = data.profiles["gunma-5-3"];
const itoTokyo = data.profiles["tokyo-22-1"];
check("同名の別人データ: 金子恵美2人（福島・無所属52歳／新潟・自民39歳）",
  kanekoFukushima.name === "金子恵美" && kanekoFukushima.age === 52 &&
  kanekoFukushima.party === "ind" &&
  kanekoNiigata.name === "金子恵美" && kanekoNiigata.age === 39 &&
  kanekoNiigata.party === "ldp");
check("同名の別人データ: 伊藤達也2人（群馬・共産34歳／東京・自民56歳）",
  itoGunma.name === "伊藤達也" && itoGunma.age === 34 &&
  itoGunma.party === "jcp" &&
  itoTokyo.name === "伊藤達也" && itoTokyo.age === 56 &&
  itoTokyo.party === "ldp");
check("人物キーは候補者ID優先で同名の別人が別人になる",
  engine.personKey({ ...kanekoFukushima, candidateId: "fukushima-1-1" }) ===
    "candidate:fukushima-1-1" &&
  engine.personKey({ ...kanekoNiigata, candidateId: "niigata-4-2" }) ===
    "candidate:niigata-4-2" &&
  engine.personKey({ ...itoGunma, candidateId: "gunma-5-3" }) !==
    engine.personKey({ ...itoTokyo, candidateId: "tokyo-22-1" }) &&
  engine.ministerKey({ name: "金子恵美", candidateId: "niigata-4-2" }) ===
    "candidate:niigata-4-2" &&
  engine.personKey({ name: "金子恵美" }) === "name:金子恵美");
const kanekoPool = [
  { name: "金子恵美", house: "衆", group: "ind", candidateId: "fukushima-1-1",
    partyName: "無所属", constituency: "福島第1区", age: 52, wins: 2,
    tags: ["閣僚経験", "法務分野"], profileKnown: true },
  { name: "金子恵美", house: "衆", group: "ldp", candidateId: "niigata-4-2",
    partyName: "自由民主党", constituency: "新潟第4区", age: 39, wins: 2,
    tags: ["閣僚経験", "外交分野"], profileKnown: true },
];
check("氏名だけでは同名の別人を特定できない（一意な場合だけ解決）",
  engine.resolveUniquePersonByName(kanekoPool, "金子恵美") === null &&
  engine.resolveUniquePersonByName([kanekoPool[0]], "金子恵美") ===
    kanekoPool[0] &&
  engine.dedupePersonPool(kanekoPool).length === 2);

// ---- 内閣構成サマリーの兼任一意化はID基準 ----
const kanekoLineup = [
  { post: "法務大臣", name: "金子恵美", group: "ind",
    candidateId: "fukushima-1-1" },
  { post: "外務大臣", name: "金子恵美", group: "ldp",
    candidateId: "niigata-4-2" },
];
const kanekoSummary = engine.cabinetSummary(kanekoLineup, (e) => {
  const m = kanekoPool.find(
    (x) => engine.personKey(x) === engine.personKey(e));
  return m ? { age: m.age, house: m.house, tags: m.tags,
               profileKnown: true } : null;
});
check("サマリー: 金子恵美2人を別ポストに任命したら2人と数える",
  kanekoSummary.people === 2 && kanekoSummary.posts === 2 &&
  kanekoSummary.houseMembers === 2 && kanekoSummary.ageKnown === 2 &&
  Math.abs(kanekoSummary.averageAge - 45.5) < 1e-9,
  JSON.stringify(kanekoSummary));
check("サマリー: 同一人物（同じ候補者ID）の兼任は1人と数える",
  engine.uniqueMinisters([
    ...kanekoLineup,
    { post: "総務大臣", name: "金子恵美", group: "ind",
      candidateId: "fukushima-1-1" },
  ]).length === 2 &&
  engine.cabinetSummary([
    { post: "法務大臣", member: "金子恵美",
      memberCandidateId: "fukushima-1-1" },
    { post: "外務大臣", member: "金子恵美",
      memberCandidateId: "niigata-4-2" },
  ], () => null).people === 2);

// ---- 史実閣僚の閣僚経験タグはID照合（同名別人・表記違い） ----
check("閣僚経験タグ: 史実の参院閣僚は参院IDで判定（表記違いでも本人）",
  engine.traitTags(data.senateProfiles["senate-183"]).includes("閣僚経験") &&
  engine.traitTags({ name: "林よしまさ", senateId: "senate-183",
                     career: "" }).includes("閣僚経験") &&
  engine.traitTags({ name: "安倍しんぞう", candidateId: "yamaguchi-4-1",
                     career: "" }).includes("閣僚経験"));
check("閣僚経験タグ: 同名でもIDが違う別人には付けない",
  !engine.traitTags({ name: "林芳正", candidateId: "fukushima-1-1",
                      career: "" }).includes("閣僚経験") &&
  !engine.traitTags({ ...kanekoFukushima, candidateId: "fukushima-1-1" })
    .includes("閣僚経験") &&
  !engine.traitTags({ ...kanekoNiigata, candidateId: "niigata-4-2" })
    .includes("閣僚経験") &&
  app.includes("function traitTagsWithId(prof, ids)"));

// ---- 組閣の再任照合はID基準（表記違い・同名別人） ----
const abe = { name: "安倍晋三", house: "衆", group: "ldp",
  candidateId: "yamaguchi-4-1", tags: ["閣僚経験"], wins: 9 };
const hayashi = { name: "林芳正", house: "参", group: "ldp",
  senateId: "senate-183", tags: ["閣僚経験", "文教分野"], wins: 2 };
const reappointed = engine.suggestFormationCabinet({
  posts: ["内閣総理大臣", "法務大臣", "外務大臣", "文部科学大臣", "総務大臣"],
  winner: abe,
  preCabinet: [
    // 氏名表記が違っても候補者IDが一致すれば本人として引き継ぐ
    { post: "法務大臣", name: "金子えみ", group: "ind",
      candidateId: "fukushima-1-1" },
    { post: "外務大臣", name: "金子恵美", group: "ldp",
      candidateId: "niigata-4-2" },
    // 参院閣僚も参院IDで照合し、表示はプール側の氏名にする
    { post: "文部科学大臣", name: "林よしまさ", group: "ldp",
      senateId: "senate-183" },
    // IDのない氏名だけの行は、同名の別人が複数いるため特定できず引き継がない
    { post: "総務大臣", name: "金子恵美", group: "ind" },
  ],
  pool: [abe, ...kanekoPool, hayashi],
  nominatingParties: ["ldp", "ind"],
});
const reByPost = Object.fromEntries(reappointed.map((r) => [r.post, r]));
check("再任照合: 表記違いでもID一致で引き継ぎ、同名の2人を別ポストへ置く",
  reByPost["法務大臣"].member === "金子恵美" &&
  reByPost["法務大臣"].memberCandidateId === "fukushima-1-1" &&
  reByPost["法務大臣"].source === "reappointed" &&
  reByPost["外務大臣"].member === "金子恵美" &&
  reByPost["外務大臣"].memberCandidateId === "niigata-4-2" &&
  reByPost["文部科学大臣"].member === "林芳正" &&
  reByPost["文部科学大臣"].memberSenateId === "senate-183" &&
  reByPost["総務大臣"].source !== "reappointed",
  JSON.stringify(reappointed));
const wrongPerson = engine.suggestFormationCabinet({
  posts: ["内閣総理大臣", "法務大臣"],
  winner: abe,
  preCabinet: [
    { post: "法務大臣", name: "金子恵美", group: "ind",
      candidateId: "fukushima-1-1" },
  ],
  // プールには同名の別人（新潟）しかいない。別人へ再任を引き継がない。
  pool: [abe, { ...kanekoPool[1], tags: [] }],
  nominatingParties: ["ldp", "ind"],
});
check("再任照合: 同名の別人しかプールにいなければ引き継がない",
  wrongPerson.find((r) => r.post === "法務大臣").member === "",
  JSON.stringify(wrongPerson));
// 自動提案でも同名の2人を別ポストへそれぞれ提案できる
const suggestedBoth = engine.suggestFormationCabinet({
  posts: ["内閣総理大臣", "法務大臣", "外務大臣"],
  winner: abe,
  preCabinet: [],
  pool: [abe, ...kanekoPool],
  nominatingParties: ["ldp", "ind"],
});
check("自動提案: 同名の2人を別ポストへ提案しIDを併記する",
  suggestedBoth[1].memberCandidateId === "fukushima-1-1" &&
  suggestedBoth[2].memberCandidateId === "niigata-4-2" &&
  suggestedBoth.every((r) => r.member === "金子恵美" ||
    r.post === "内閣総理大臣"),
  JSON.stringify(suggestedBoth));
// 勝者が同名の別人の一人ならIDで本人を首相ポストへ置く。
// 氏名だけでは特定できないため首相ポストは空欄になる。
const winnerKaneko = engine.suggestFormationCabinet({
  posts: ["内閣総理大臣", "法務大臣"],
  winner: kanekoPool[1],
  preCabinet: [],
  pool: [abe, ...kanekoPool],
  nominatingParties: ["ldp", "ind"],
});
const winnerAmbiguous = engine.suggestFormationCabinet({
  posts: ["内閣総理大臣", "法務大臣"],
  winner: "金子恵美",
  preCabinet: [],
  pool: [abe, ...kanekoPool],
  nominatingParties: ["ldp", "ind"],
});
check("組閣の勝者: ID付きなら同名の本人、氏名だけでは特定できず空欄",
  winnerKaneko[0].member === "金子恵美" &&
  winnerKaneko[0].memberCandidateId === "niigata-4-2" &&
  winnerAmbiguous[0].member === "");
// 組閣行の正規化・空欄化でIDを保持する（旧設定の氏名だけの行も読める）
const normalizedIds = engine.normalizeFormationCabinet([
  { post: "法務大臣", member: "金子恵美",
    memberCandidateId: "fukushima-1-1", source: "manual", reason: "手動選択" },
  { post: "外務大臣", member: "金子恵美" },
  { post: "総務大臣", member: "", memberCandidateId: "niigata-4-2" },
]);
const clearedKaneko = engine.clearFormationCabinet(
  winnerKaneko, kanekoPool[1]);
check("組閣行: ID併記を保持し、空席行ではIDを落とし、旧形式も読める",
  normalizedIds[0].memberCandidateId === "fukushima-1-1" &&
  normalizedIds[1].member === "金子恵美" &&
  !("memberCandidateId" in normalizedIds[1]) &&
  !("memberCandidateId" in normalizedIds[2]) &&
  clearedKaneko[0].memberCandidateId === "niigata-4-2" &&
  clearedKaneko[1].member === "");

// ---- 首班指名・決選投票は同名の別人を合算しない ----
const pmSameName = engine.pmElection(
  { ldp: 200, ind: 150, komei: 115 }, { ldp: 121, ind: 13, komei: 25 },
  { ldp: "candidate:niigata-4-2", ind: "candidate:fukushima-1-1",
    komei: { name: "金子恵美", candidateId: "niigata-4-2" } },
  {});
check("首班指名: 同名の別人への投票は合算されずIDで勝者が決まる",
  pmSameName.house.round1["candidate:niigata-4-2"] === 315 &&
  pmSameName.house.round1["candidate:fukushima-1-1"] === 150 &&
  pmSameName.winner === "candidate:niigata-4-2" &&
  pmSameName.nominatingParties.includes("ldp") &&
  pmSameName.nominatingParties.includes("komei") &&
  !pmSameName.nominatingParties.includes("ind"),
  JSON.stringify(pmSameName.house.round1));
const pmRunoffSameName = engine.pmElection(
  { ldp: 200, ind: 150, cdp: 115 }, { ldp: 80, ind: 72, cdp: 90 },
  { ldp: "candidate:niigata-4-2", ind: "candidate:fukushima-1-1",
    cdp: "candidate:tokyo-8-1" },
  { cdp: "candidate:fukushima-1-1" });
check("決選投票: 同名の別人が決選の2人になりIDで勝者が決まる",
  pmRunoffSameName.house.decisiveRound === 2 &&
  pmRunoffSameName.house.finalists.includes("candidate:niigata-4-2") &&
  pmRunoffSameName.house.finalists.includes("candidate:fukushima-1-1") &&
  pmRunoffSameName.house.runoff["candidate:fukushima-1-1"] === 265 &&
  pmRunoffSameName.winner === "candidate:fukushima-1-1",
  JSON.stringify(pmRunoffSameName.house));

// ---- 参院IDと候補者IDの対応表（2017年は転身者0人） ----
check("対応表: 2017年は参院→衆院転身者0人で対応表は空",
  Object.keys(engine.SENATE_CANDIDATE_LINKS).length === 0 &&
  Object.keys(engine.CANDIDATE_SENATE_LINKS).length === 0);
// 仕組み自体の検証: 対応表へ一時的に1件入れて除外ロジックを確認する
// （将来のデータ差し替えで転身者が現れた場合の挙動）。
engine.SENATE_CANDIDATE_LINKS["senate-183"] = "yamaguchi-4-1";
try {
  const senateEntry = { name: "林芳正", house: "参", senateId: "senate-183" };
  const houseEntry = { name: "林芳正", house: "衆",
    candidateId: "yamaguchi-4-1" };
  check("転身者: 人物キーが候補者IDへ正規化されプールで1人になる",
    engine.personKey(senateEntry) === "candidate:yamaguchi-4-1" &&
    engine.dedupePersonPool([senateEntry, houseEntry]).length === 1 &&
    engine.dedupePersonPool([senateEntry, houseEntry])[0].house === "衆");
  check("転身者: 衆院当選時は参院側から除外、落選時は参院に残る",
    engine.isPostElectionSenateExcluded(senateEntry, ["yamaguchi-4-1"]) &&
    !engine.isPostElectionSenateExcluded(senateEntry, []) &&
    engine.postElectionSenateMembers(
      data.senateMembers, ["yamaguchi-4-1"]).length === 241 &&
    engine.postElectionSenateMembers(data.senateMembers, []).length === 242);
} finally {
  delete engine.SENATE_CANDIDATE_LINKS["senate-183"];
}

// ---- 無変更時の史実再現・参院集計・首班指名デフォルトが不変 ----
const result = engine.simulate(data, {});
const expected = { ldp: 281, cdp: 54, kibou: 50, komei: 29, jcp: 12,
  ishin: 11, sdp: 2, daichi: 0, shoha: 0, ind: 26 };
check("無変更で史実議席を完全再現（総465・届出政党ベース）",
  Object.entries(expected).every(([g, n]) => result.tally[g].total === n) &&
  Object.values(result.tally).reduce((a, t) => a + t.total, 0) === 465,
  JSON.stringify(Object.fromEntries(
    Object.entries(result.tally).map(([g, t]) => [g, t.total]))));
const electedIds = new Set();
for (const dr of result.districtResults) {
  if (dr.winner) electedIds.add(dr.winner.id);
}
for (const id of Object.keys(result.prWinners)) electedIds.add(id);
const MEMBER_GROUP = { "自由民主党": "ldp", "立憲民主党": "cdp",
  "希望の党": "kibou", "民進党": "kibou", "公明党": "komei",
  "日本共産党": "jcp", "日本維新の会": "ishin", "おおさか維新の会": "ishin",
  "社会民主党": "sdp", "沖縄社会大衆党": "sdp", "新党大地": "daichi",
  "自由党": "shoha", "日本のこころ": "shoha", "幸福実現党": "shoha",
  "無所属": "ind" };
const senateTally = {};
for (const g of engine.DISPLAY_GROUPS) senateTally[g.id] = 0;
for (const m of engine.postElectionSenateMembers(
    data.senateMembers, [...electedIds])) {
  const gid = MEMBER_GROUP[m.party];
  if (gid) senateTally[gid]++;
}
check("参院集計が不変（242人: 自民121・希望52・公明25ほか）",
  JSON.stringify(senateTally) === JSON.stringify({
    ldp: 121, cdp: 0, kibou: 52, komei: 25, jcp: 14, ishin: 11,
    sdp: 3, daichi: 0, shoha: 3, ind: 13 }) &&
  Object.values(senateTally).reduce((a, n) => a + n, 0) === 242,
  JSON.stringify(senateTally));
const houseTally = Object.fromEntries(
  Object.entries(result.tally).map(([g, t]) => [g, t.total]));
const pmDefault = engine.pmElection(houseTally, senateTally, {
  ldp: "candidate:yamaguchi-4-1", komei: "candidate:yamaguchi-4-1",
  cdp: "枝野幸男", kibou: "渡辺周", jcp: "志位和夫",
  ishin: "片山虎之助", sdp: "福島瑞穂", shoha: "青木愛", ind: "小沢一郎",
}, {});
check("首班指名デフォルト: 安倍晋三310票（人物キー投票でも維持）",
  pmDefault.winner === "candidate:yamaguchi-4-1" &&
  pmDefault.house.round1["candidate:yamaguchi-4-1"] === 310 &&
  pmDefault.nominatingParties.length === 2,
  JSON.stringify(pmDefault.house.round1));

// ---- 画面側の配線（ID保存・除外・兼任バッジ） ----
check("画面: 氏名保存＋ID併記（version 13）で旧設定を一意照合で補完する",
  app.includes("version: 13") &&
  app.includes("pmVoteIds: state.pmVoteIds") &&
  app.includes("state.pmVoteIds = c.pmVoteIds || {};") &&
  app.includes("backfillCabinetLineupIds();") &&
  app.includes("resolveUniquePoolByName(memberPool, row.name)"));
check("画面: 首班指名・組閣プールと参院集計に転身者除外が入っている",
  app.includes("function senateTally(elected)") &&
  app.includes("engine.postElectionSenateMembers(") &&
  app.includes("senateTally(elected)") &&
  app.includes("engine.dedupePersonPool(pool)"));
check("画面: 兼任バッジと組閣配置は人物キー基準",
  app.includes("function otherPostsByPerson(rows, excludeIndex, pool)") &&
  app.includes("(pickerState.assignments || {})[engine.personKey(m)]") &&
  app.includes("assignFormationRowEntry(state.formationCabinet[i], chosen,") &&
  !app.includes("poolByName") && !app.includes("otherPostsByName"));

console.log(ok ? "\n重複人物検証: 全項目OK" : "\n重複人物検証: NGあり");
process.exit(ok ? 0 : 1);
