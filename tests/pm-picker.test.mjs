// 首班指名の投票先選択: 衆院当選議員＋参議院議員の指名（第1回・決選投票）、
// 他党候補の指名、デフォルト投票先、議員ピッカーの全件表示の検証
// 実行: node tests/pm-picker.test.mjs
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

// 無変更で史実議席（届出政党ベース・総465）を完全再現
const result = engine.simulate(data, {});
const expected = { ldp: 281, cdp: 54, kibou: 50, komei: 29, jcp: 12,
  ishin: 11, sdp: 2, daichi: 0, shoha: 0, ind: 26 };
const houseTally = Object.fromEntries(
  Object.entries(result.tally).map(([g, t]) => [g, t.total]));
check("無変更で史実議席を完全再現（総465）",
  Object.entries(expected).every(([g, n]) => houseTally[g] === n) &&
  Object.values(houseTally).reduce((a, n) => a + n, 0) === 465,
  JSON.stringify(houseTally));

// 当選議員全員（小選挙区＋比例）が首班指名ピッカーの候補になる
const seen = new Set();
const electedNames = [];
for (const dr of result.districtResults) {
  if (dr.winner && !seen.has(dr.winner.id)) {
    seen.add(dr.winner.id);
    electedNames.push(dr.winner.name);
  }
}
for (const id of Object.keys(result.prWinners)) {
  if (!seen.has(id)) {
    seen.add(id);
    electedNames.push(result.prWinners[id].entry.name);
  }
}
check("当選議員は465人",
  electedNames.length === 465, `(${electedNames.length}人)`);
// 指名対象は衆院当選議員465人＋参議院議員242人＝707人。
// 人物の同一性は氏名ではなく候補者ID・参院IDで数える（同名の別人は
// 別人として両方入り、参院→衆院転身者は参院側から除かれる。
// 2017年は転身者0人のため707人のまま）。
const senateNames = data.senateMembers.map((m) => m.name);
const nomineeNames = [...electedNames, ...senateNames];
const nomineeKeys = [
  ...[...seen].map((id) => engine.personKey({ candidateId: id })),
  ...data.senateMembers.map((m) => engine.personKey({ senateId: m.id })),
];
check("首班指名の指名対象は衆465＋参242＝707人（人物キーで重複なし）",
  senateNames.length === 242 && nomineeNames.length === 707 &&
  nomineeKeys.length === 707 && new Set(nomineeKeys).size === 707 &&
  Object.keys(engine.SENATE_CANDIDATE_LINKS).length === 0,
  `(${electedNames.length}+${senateNames.length})`);
// 参院議員の党首級は指名対象。非議員の党首・落選者は対象外
check("片山虎之助・福島瑞穂・山口那津男（参院議員）は指名対象",
  ["片山虎之助", "福島瑞穂", "山口那津男"].every((n) => senateNames.includes(n)));
check("吉田忠智・小池百合子・松井一郎・鈴木宗男は非議員・落選で指名対象外",
  ["吉田忠智", "小池百合子", "松井一郎", "鈴木宗男"]
    .every((n) => !nomineeNames.includes(n)));
// 内閣編成ピッカーのpool（解散前衆院＋参院）は714人
check("内閣編成ピッカーのpoolは衆参714人",
  data.houseMembers.length + data.senateMembers.length === 714,
  `(${data.houseMembers.length}+${data.senateMembers.length})`);
// 氏名順では志位和夫・枝野幸男が201・202人目で、旧200人上限では
// 検索なしに表示されなかった（今回の不具合の再現条件）
const byName = [...electedNames].sort((a, b) => a.localeCompare(b, "ja"));
check("氏名順で志位和夫・枝野幸男は200人目より後ろ",
  byName.indexOf("志位和夫") >= 200 && byName.indexOf("枝野幸男") >= 200,
  `(志位和夫=${byName.indexOf("志位和夫") + 1}人目, ` +
  `枝野幸男=${byName.indexOf("枝野幸男") + 1}人目)`);

// ピッカー共通描画: 表示上限なしで該当者全員を描画する
const pickerStart = app.indexOf("function renderPickerList()");
const pickerEnd = app.indexOf('["picker-house"', pickerStart);
const pickerBody = app.slice(pickerStart, pickerEnd);
check("ピッカーは表示上限なしで全件描画する（200人上限・先頭表示の文言なし）",
  pickerStart >= 0 && pickerEnd > pickerStart &&
  !/\.slice\(0,\s*\d+\)/.test(pickerBody) &&
  !pickerBody.includes("先頭") &&
  pickerBody.includes("rows.forEach") &&
  pickerBody.includes('"該当 " + rows.length + "人"'));
// ピッカーは共通関数で、内閣編成・首班指名・決選投票・組閣の全てが使う
check("ピッカーは共通（内閣編成・首班指名・決選投票・組閣の4か所）",
  (app.match(/openPicker\(\{/g) || []).length === 4 &&
  (app.match(/function renderPickerList\(\)/g) || []).length === 1);
// フィルタ初期値は全政党・全会派（任意に絞り込める形を残す）
check("ピッカーフィルタ初期値は全政党・全会派",
  app.includes("'<option value=\"\">全政党</option>'") &&
  app.includes("'<option value=\"\">全会派</option>'") &&
  app.includes('document.getElementById("picker-party").value = "";') &&
  app.includes('document.getElementById("picker-caucus").value = "";'));
// 首班指名・決選投票ともpoolは指名対象全員（衆院当選＋参院）で、自党に絞っていない
check("首班指名・決選投票のpoolは指名対象全員707人（政党で絞らない）",
  (app.match(/pool: nominees,/g) || []).length === 2 &&
  app.includes("function nomineeMembers(result)") &&
  app.includes("engine.postElectionSenateMembers(") &&
  app.includes("engine.dedupePersonPool(elected.concat(senate))") &&
  app.includes('data-pick-pm-vote') && app.includes('data-pick-pm-runoff'));

// 参議院集計（cabinet.test.mjs と同じ区分）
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

// デフォルト投票先（全党）: 党首級（参院議員含む）。公明党は連立デフォルトで
// 安倍晋三（党首・山口那津男は手動選択可）。諸派・無所属は当選回数最多の
// 自党議員（諸派は参院のみのため青木愛、無所属は小沢一郎）。
// 新党大地は議席0のためデフォルト投票なし。
const defaultVotes = { ldp: "安倍晋三", cdp: "枝野幸男", kibou: "渡辺周",
  komei: engine.PM_COALITION_DEFAULTS.komei, jcp: "志位和夫",
  ishin: "片山虎之助", sdp: "福島瑞穂", shoha: "青木愛", ind: "小沢一郎" };
check("デフォルト党首級: 維新=片山虎之助・社民=福島瑞穂・公明党首=山口那津男",
  app.includes('ishin: "片山虎之助", sdp: "福島瑞穂"') &&
  app.includes('komei: "山口那津男"') &&
  app.includes('kibou: "渡辺周"') && app.includes('daichi: "鈴木宗男"'));
const pmDefault = engine.pmElection(houseTally, senateTally, defaultVotes, {});
check("デフォルト: 公明党は安倍晋三を指名し310票・組閣母体は自民＋公明",
  engine.PM_COALITION_DEFAULTS.komei === "安倍晋三" &&
  pmDefault.winner === "安倍晋三" &&
  pmDefault.house.round1["安倍晋三"] === 310 &&
  pmDefault.house.round1["片山虎之助"] === 11 &&
  pmDefault.house.round1["福島瑞穂"] === 2 &&
  pmDefault.senate.round1["安倍晋三"] === 146 &&
  pmDefault.senate.round1["片山虎之助"] === 11 &&
  pmDefault.senate.round1["福島瑞穂"] === 3 &&
  ["ldp", "komei"].every((g) => pmDefault.nominatingParties.includes(g)) &&
  pmDefault.nominatingParties.length === 2,
  JSON.stringify(pmDefault.house.round1) + " / 参" +
  JSON.stringify(pmDefault.senate.round1));

// 参院議員の党首級を自党・他党が指名できる（第1回）
const pmLdpToKatayama = engine.pmElection(houseTally, senateTally,
  { ...defaultVotes, ldp: "片山虎之助" }, {});
check("参院指名: 維新（自党）＋自民（他党）が片山虎之助を指名（11+281=292票で勝者）",
  pmLdpToKatayama.winner === "片山虎之助" &&
  pmLdpToKatayama.house.round1["片山虎之助"] === 292 &&
  pmLdpToKatayama.house.breakdown1["片山虎之助"].byParty.ishin === 11 &&
  pmLdpToKatayama.house.breakdown1["片山虎之助"].byParty.ldp === 281 &&
  ["ldp", "ishin"].every((g) => pmLdpToKatayama.nominatingParties.includes(g)),
  JSON.stringify(pmLdpToKatayama.house.round1));
const pmLdpToFukushima = engine.pmElection(houseTally, senateTally,
  { ...defaultVotes, ldp: "福島瑞穂" }, {});
check("参院指名: 社民（自党）＋自民（他党）が福島瑞穂を指名（2+281=283票で勝者）",
  pmLdpToFukushima.winner === "福島瑞穂" &&
  pmLdpToFukushima.house.round1["福島瑞穂"] === 283 &&
  pmLdpToFukushima.senate.round1["福島瑞穂"] === 124 &&
  ["ldp", "sdp"].every((g) => pmLdpToFukushima.nominatingParties.includes(g)),
  JSON.stringify(pmLdpToFukushima.house.round1));
const pmKomeiYamaguchi = engine.pmElection(houseTally, senateTally,
  { ...defaultVotes, komei: "山口那津男" }, {});
const pmLdpToYamaguchi = engine.pmElection(houseTally, senateTally,
  { ...defaultVotes, ldp: "山口那津男" }, {});
check("参院指名: 公明（自党）が山口那津男を指名（衆29票・参25票）／自民（他党）も指名でき勝者になる",
  pmKomeiYamaguchi.house.round1["山口那津男"] === 29 &&
  pmKomeiYamaguchi.senate.round1["山口那津男"] === 25 &&
  pmLdpToYamaguchi.winner === "山口那津男" &&
  pmLdpToYamaguchi.house.round1["山口那津男"] === 281 &&
  JSON.stringify(pmLdpToYamaguchi.nominatingParties) === JSON.stringify(["ldp"]),
  JSON.stringify(pmLdpToYamaguchi.house.round1));
// 決選投票でも参院議員を指名できる（片山虎之助が決選の候補者になる）
const pmRunoffKatayama = engine.pmElection(
  { ldp: 200, ishin: 150, kibou: 115 }, { ldp: 80, ishin: 90, kibou: 72 },
  { ldp: "安倍晋三", ishin: "片山虎之助", kibou: "渡辺周" },
  { kibou: "片山虎之助" });
check("決選投票の参院指名: 希望の党が片山虎之助へ投票（150+115=265票で勝者）",
  pmRunoffKatayama.house.decisiveRound === 2 &&
  pmRunoffKatayama.winner === "片山虎之助" &&
  pmRunoffKatayama.house.runoff["片山虎之助"] === 265 &&
  ["ishin", "kibou"].every((g) => pmRunoffKatayama.nominatingParties.includes(g)),
  JSON.stringify(pmRunoffKatayama.house.runoff));
// 参院の過半数は実数242人の122票（121票では決選、122票で第1回決定）
const pmSenate121 = engine.pmElection(
  { ldp: 281, kibou: 50 }, { ldp: 121, kibou: 121 },
  { ldp: "安倍晋三", kibou: "渡辺周" }, {});
const pmSenate122 = engine.pmElection(
  { ldp: 281, kibou: 50 }, { ldp: 122, kibou: 120 },
  { ldp: "安倍晋三", kibou: "渡辺周" }, {});
check("参院過半数122票: 121票は決選投票、122票は第1回で決定（グラフ母数242）",
  pmSenate121.senate.decisiveRound === 2 &&
  pmSenate122.senate.decisiveRound === 1 &&
  pmSenate122.senate.winner === "安倍晋三" &&
  app.includes('pmGraphHtml("参議院 第1回投票", pm.senate.breakdown1, senateTotal, 122, labelForKey)'),
  JSON.stringify(pmSenate121.senate.round1));
// 勝者が参院議員で組閣母体に含まれない場合も首相ポストに置ける
const formationYamaguchi = engine.suggestFormationCabinet({
  winner: "山口那津男", preCabinet: [],
  pool: [
    { name: "山口那津男", group: "komei", house: "参", tags: [], wins: 2 },
    { name: "安倍晋三", group: "ldp", house: "衆", tags: ["閣僚経験"], wins: 9 },
  ],
  nominatingParties: ["ldp"],
});
check("組閣保証: 母体外の参院議員・山口那津男が首相ポストに入る（他ポストには入らない）",
  formationYamaguchi[0].post === "内閣総理大臣" &&
  formationYamaguchi[0].member === "山口那津男" &&
  formationYamaguchi[0].source === "winner" &&
  formationYamaguchi.slice(1).every((r) => r.member !== "山口那津男") &&
  app.includes("勝者が参院議員で母体政党に含まれない場合も首相ポストに置けるよう加える"),
  JSON.stringify(formationYamaguchi[0]));

// 他党候補の指名（第1回）: 立憲民主党が安倍晋三を指名できる
const pmCdpToAbe = engine.pmElection(houseTally, senateTally,
  { ...defaultVotes, cdp: "安倍晋三" }, {});
check("他党指名: 立憲民主党が安倍晋三を指名（310+54=364票・母体に立憲）",
  pmCdpToAbe.winner === "安倍晋三" &&
  pmCdpToAbe.house.round1["安倍晋三"] === 364 &&
  pmCdpToAbe.house.breakdown1["安倍晋三"].byParty.cdp === 54 &&
  ["ldp", "komei", "cdp"].every((g) => pmCdpToAbe.nominatingParties.includes(g)),
  JSON.stringify(pmCdpToAbe.house.round1));
// 他党候補の指名（第1回）: 自民党が枝野幸男を指名できる
const pmLdpToEdano = engine.pmElection(houseTally, senateTally,
  { ...defaultVotes, ldp: "枝野幸男" }, {});
check("他党指名: 自民党が枝野幸男を指名（54+281=335票で勝者・母体は自民＋立憲）",
  pmLdpToEdano.winner === "枝野幸男" &&
  pmLdpToEdano.house.round1["枝野幸男"] === 335 &&
  pmLdpToEdano.house.breakdown1["枝野幸男"].byParty.ldp === 281 &&
  ["ldp", "cdp"].every((g) => pmLdpToEdano.nominatingParties.includes(g)) &&
  !pmLdpToEdano.nominatingParties.includes("komei"),
  JSON.stringify(pmLdpToEdano.house.round1));

// 決選投票でも他党候補を指名できる（過半数なし→上位2名の決選）
const runoffTally = { ldp: 200, cdp: 150, kibou: 115 };
const runoffSenate = { ldp: 80, cdp: 90, kibou: 72 };
const runoffVotes = { ldp: "安倍晋三", cdp: "枝野幸男", kibou: "渡辺周" };
// 希望の党が決選で他党の枝野幸男へ投票
const pmRunoffKibou = engine.pmElection(runoffTally, runoffSenate,
  runoffVotes, { kibou: "枝野幸男" });
check("決選投票の他党指名: 希望の党が枝野幸男へ投票（150+115=265票で勝者）",
  pmRunoffKibou.house.decisiveRound === 2 &&
  pmRunoffKibou.winner === "枝野幸男" &&
  pmRunoffKibou.house.runoff["枝野幸男"] === 265 &&
  ["cdp", "kibou"].every((g) => pmRunoffKibou.nominatingParties.includes(g)),
  JSON.stringify(pmRunoffKibou.house.runoff));
// 自民党が決選で他党の枝野幸男へ投票（希望の党は安倍晋三へ）
const pmRunoffLdp = engine.pmElection(runoffTally, runoffSenate,
  runoffVotes, { ldp: "枝野幸男", kibou: "安倍晋三" });
check("決選投票の他党指名: 自民党が枝野幸男へ投票（150+200=350票で勝者）",
  pmRunoffLdp.house.decisiveRound === 2 &&
  pmRunoffLdp.winner === "枝野幸男" &&
  pmRunoffLdp.house.runoff["枝野幸男"] === 350 &&
  pmRunoffLdp.house.runoffBreakdown["枝野幸男"].byParty.ldp === 200 &&
  ["cdp", "ldp"].every((g) => pmRunoffLdp.nominatingParties.includes(g)) &&
  !pmRunoffLdp.nominatingParties.includes("kibou"),
  JSON.stringify(pmRunoffLdp.house.runoff));

// 設定保存・読み込みで投票先（参院議員・他党候補含む）を保持する
check("設定保存・読み込みで投票先を保持（氏名＋同名別人区別用ID往復・version 13）",
  app.includes("version: 13") &&
  app.includes("pmVotes: state.pmVotes, pmVoteIds: state.pmVoteIds") &&
  app.includes("pmRunoffVotes: state.pmRunoffVotes, pmRunoffVoteIds: state.pmRunoffVoteIds") &&
  app.includes("state.pmVotes = c.pmVotes || {};") &&
  app.includes("state.pmVoteIds = c.pmVoteIds || {};") &&
  app.includes("state.pmRunoffVotes = c.pmRunoffVotes || {};") &&
  app.includes("state.pmRunoffVoteIds = c.pmRunoffVoteIds || {};"));
// 指名対象（衆院当選＋参院）である限り、保存済みの投票先は上書きされない
check("参院議員への投票先はデフォルトで上書きされない（ID・一意な氏名で解決）",
  app.includes("resolveVoteEntry(") &&
  app.includes("state.pmVotes[g.id], state.pmVoteIds[g.id], nominees"));
// 旧設定（version 11以前）の旧デフォルトだけを新デフォルトへ移行する
check("旧設定移行: 旧デフォルト（谷畑孝・照屋寛徳）を破棄し手動選択は保持",
  app.includes('if (state.pmVotes.ishin === "谷畑孝") {') &&
  app.includes("delete state.pmVotes.ishin; delete state.pmVoteIds.ishin;") &&
  app.includes('if (state.pmVotes.sdp === "照屋寛徳") {') &&
  app.includes("delete state.pmVotes.sdp; delete state.pmVoteIds.sdp;"));

// PM_LEADERS の全エントリが指名対象プール（無変更時の衆院当選議員＋
// 参院議員）で自党区分として解決できるか。氏名表記のずれがあると
// デフォルト投票先が黙って代替候補に落ちるため、ここで検出する。
// 例外は比例北海道で落選し議席0の鈴木宗男のみ。
{
  const pmLeaders = Object.fromEntries(
    [...app.match(/var PM_LEADERS = \{[^}]+\};/)[0]
      .matchAll(/(\w+):\s*"([^"]+)"/g)].map((m) => [m[1], m[2]]));
  const memberPartyGroup = Object.fromEntries(
    [...app.match(/var MEMBER_PARTY_GROUP = \{[^}]+\};/)[0]
      .matchAll(/"([^"]+)":\s*"([^"]+)"/g)].map((m) => [m[1], m[2]]));
  const nomineePool = [];
  const nomineeSeen = new Set();
  for (const dr of result.districtResults) {
    if (dr.winner && !nomineeSeen.has(dr.winner.id)) {
      nomineeSeen.add(dr.winner.id);
      nomineePool.push({ name: dr.winner.name,
        group: engine.PARTY_TO_GROUP[dr.winner.party] || "shoha" });
    }
  }
  for (const [id, w] of Object.entries(result.prWinners)) {
    if (!nomineeSeen.has(id)) {
      nomineeSeen.add(id);
      nomineePool.push({ name: w.entry.name,
        group: engine.PARTY_TO_GROUP[w.party] || "shoha" });
    }
  }
  for (const m of data.senateMembers) {
    nomineePool.push({ name: m.name,
      group: memberPartyGroup[m.party] || "ind" });
  }
  const unresolvedLeaders = Object.entries(pmLeaders)
    .filter(([g, name]) => !nomineePool.some(
      (m) => m.name === name && m.group === g))
    .map(([g, name]) => `${g}:${name}`);
  check("PM_LEADERSが指名対象プールで自党区分として解決できる（既知の落選例外を除く）",
    JSON.stringify(unresolvedLeaders) ===
      JSON.stringify(["daichi:鈴木宗男"]),
    `(未解決=${unresolvedLeaders.join(",") || "なし"})`);
}

console.log(ok ? "\n首班指名ピッカー検証: 全項目OK" : "\n首班指名ピッカー検証: NGあり");
process.exit(ok ? 0 : 1);
