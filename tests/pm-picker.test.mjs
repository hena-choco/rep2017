// 首班指名の投票先選択: 他党候補の指名（第1回・決選投票）と
// 議員ピッカーの全件表示（200人上限の撤廃）の検証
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
check("当選議員は465人（首班指名ピッカーのpool）",
  electedNames.length === 465, `(${electedNames.length}人)`);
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
// 首班指名・決選投票ともpoolは当選議員全員で、自党に絞っていない
check("首班指名・決選投票のpoolは当選議員全員（政党で絞らない）",
  (app.match(/pool: elected,/g) || []).length === 2 &&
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

// デフォルト投票先: 公明党は安倍晋三、他は自党候補 → 安倍晋三310票
const defaultVotes = { ldp: "安倍晋三", cdp: "枝野幸男", kibou: "前原誠司",
  komei: engine.PM_COALITION_DEFAULTS.komei, jcp: "志位和夫",
  ishin: "片山虎之助", sdp: "吉田忠智", ind: "岡田克也" };
const pmDefault = engine.pmElection(houseTally, senateTally, defaultVotes, {});
check("デフォルト: 公明党は安倍晋三を指名し310票・組閣母体は自民＋公明",
  engine.PM_COALITION_DEFAULTS.komei === "安倍晋三" &&
  pmDefault.winner === "安倍晋三" &&
  pmDefault.house.round1["安倍晋三"] === 310 &&
  ["ldp", "komei"].every((g) => pmDefault.nominatingParties.includes(g)) &&
  pmDefault.nominatingParties.length === 2,
  JSON.stringify(pmDefault.house.round1));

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
const runoffVotes = { ldp: "安倍晋三", cdp: "枝野幸男", kibou: "前原誠司" };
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

// 設定保存・読み込みで投票先（他党候補含む）を保持する
check("設定保存・読み込みで投票先を保持（pmVotes/pmRunoffVotes往復）",
  app.includes("pmVotes: state.pmVotes, pmRunoffVotes: state.pmRunoffVotes") &&
  app.includes("state.pmVotes = c.pmVotes || {};") &&
  app.includes("state.pmRunoffVotes = c.pmRunoffVotes || {};"));
// 当選議員である限り、保存済みの投票先はデフォルトで上書きされない
check("当選議員への投票先はデフォルトで上書きされない",
  app.includes("if (!state.pmVotes[g.id] || !electedNames[state.pmVotes[g.id]])"));

console.log(ok ? "\n首班指名ピッカー検証: 全項目OK" : "\n首班指名ピッカー検証: NGあり");
process.exit(ok ? 0 : 1);
