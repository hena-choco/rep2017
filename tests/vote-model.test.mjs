// 固定票・浮動票分離と、思想座標による票の自動配分の検証
// 実行: node tests/vote-model.test.mjs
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
function check(label, cond) {
  console.log(`${label}: ${cond ? "OK" : "NG"}`);
  if (!cond) ok = false;
}
function near(a, b, eps = 0.01) { return Math.abs(a - b) <= eps; }
function total(r) {
  return Object.values(r.tally).reduce((a, t) => a + t.total, 0);
}

// 0. 無変更で史実議席を完全再現（届出政党ベース・総465）
{
  const base = engine.simulate(data, {});
  check("無変更: 総465議席", total(base) === 465);
  check("無変更: 自民281・立憲54・希望50・公明29・共産12・維新11・社民2・無所属26",
    base.tally.ldp.total === 281 && base.tally.cdp.total === 54 &&
    base.tally.kibou.total === 50 && base.tally.komei.total === 29 &&
    base.tally.jcp.total === 12 && base.tally.ishin.total === 11 &&
    base.tally.sdp.total === 2 && base.tally.ind.total === 26);
}

// 1. 固定票割合・思想座標の初期値
check("固定票割合の初期値（自民50・立憲40・希望20・公明75・共産70・維新25・社民60・大地65・諸派50・無所属70）",
  JSON.stringify(engine.DEFAULT_FIXED_VOTE_SHARES) === JSON.stringify({
    ldp: 50, cdp: 40, kibou: 20, komei: 75, jcp: 70,
    ishin: 25, sdp: 60, daichi: 65, shoha: 50, ind: 70
  }));
check("諸派の党派別固定票割合の初期値（幸福70・こころ50・支持政党なし30・新党日本50・その他50）",
  JSON.stringify(engine.DEFAULT_SHOHA_FIXED_VOTE_SHARES) === JSON.stringify({
    hrp: 70, kokoro: 50, shiji: 30, shinnihon: 50, other: 50
  }));
check("無所属候補の固定票割合の初期値（現職70・前職60・元職55・新人40）",
  JSON.stringify(engine.INDEPENDENT_FIXED_VOTE_SHARE_DEFAULTS) === JSON.stringify({
    incumbent: 70, previous: 60, former: 55, newcomer: 40
  }) &&
  engine.independentFixedVoteShareDefault({ status: "前" }) === 70 &&
  engine.independentFixedVoteShareDefault({ status: "前", isExtra: true }) === 60 &&
  engine.independentFixedVoteShareDefault({ status: "元" }) === 55 &&
  engine.independentFixedVoteShareDefault({ status: "新" }) === 40);
check("思想座標の初期値（4軸・自民・立憲・希望・公明・共産・維新・社民・大地の8党）",
  JSON.stringify(engine.DEFAULT_IDEOLOGY_COORDS.ldp) === "[-1,5,-3,-4]" &&
  JSON.stringify(engine.DEFAULT_IDEOLOGY_COORDS.cdp) === "[3,-4,4,4]" &&
  JSON.stringify(engine.DEFAULT_IDEOLOGY_COORDS.kibou) === "[1,2,-2,3]" &&
  JSON.stringify(engine.DEFAULT_IDEOLOGY_COORDS.komei) === "[2,-1,1,1]" &&
  JSON.stringify(engine.DEFAULT_IDEOLOGY_COORDS.jcp) === "[5,-5,4,5]" &&
  JSON.stringify(engine.DEFAULT_IDEOLOGY_COORDS.ishin) === "[-2,3,-2,1]" &&
  JSON.stringify(engine.DEFAULT_IDEOLOGY_COORDS.sdp) === "[4,-5,5,5]" &&
  JSON.stringify(engine.DEFAULT_IDEOLOGY_COORDS.daichi) === "[2,-1,0,0]" &&
  !engine.DEFAULT_IDEOLOGY_COORDS.ind && !engine.DEFAULT_IDEOLOGY_COORDS.shoha);
check("思想座標の軸ラベル（経済・安全保障・価値観・エネルギー）",
  JSON.stringify(engine.IDEOLOGY_AXES.map((a) => [a.name, a.negative, a.positive])) ===
    JSON.stringify([
      ["経済", "市場重視", "再分配"],
      ["安全保障", "護憲", "改憲"],
      ["価値観", "保守", "リベラル"],
      ["エネルギー", "原発推進", "脱原発"]
    ]));
check("エネルギー軸の初期値（自民-4・立憲+4・希望+3・公明+1・共産+5・維新+1・社民+5・大地0）",
  engine.DEFAULT_IDEOLOGY_COORDS.ldp[3] === -4 &&
  engine.DEFAULT_IDEOLOGY_COORDS.cdp[3] === 4 &&
  engine.DEFAULT_IDEOLOGY_COORDS.kibou[3] === 3 &&
  engine.DEFAULT_IDEOLOGY_COORDS.komei[3] === 1 &&
  engine.DEFAULT_IDEOLOGY_COORDS.jcp[3] === 5 &&
  engine.DEFAULT_IDEOLOGY_COORDS.ishin[3] === 1 &&
  engine.DEFAULT_IDEOLOGY_COORDS.sdp[3] === 5 &&
  engine.DEFAULT_IDEOLOGY_COORDS.daichi[3] === 0);

// 2. 固定票の効き方: 得票倍率 = 固定票割合 + 浮動票割合 × 支持率変化率
check("固定票: 変化率1.0では固定票割合によらず倍率1.0（史実再現）",
  engine.effectiveSupportFactor("komei", 1.0) === 1 &&
  engine.effectiveSupportFactor("komei", 1.0, { komei: 0 }) === 1 &&
  engine.effectiveSupportFactor("komei", 1.0, { komei: 100 }) === 1);
check("固定票: 公明（固定75%）は支持率2倍で得票×1.25、希望（固定20%）は×1.80",
  near(engine.effectiveSupportFactor("komei", 2), 1.25) &&
  near(engine.effectiveSupportFactor("kibou", 2), 1.8));
check("固定票: 公明は支持率半減で得票×0.875、希望は×0.60（固定票が高いほど動きにくい）",
  near(engine.effectiveSupportFactor("komei", 0.5), 0.875) &&
  near(engine.effectiveSupportFactor("kibou", 0.5), 0.6));
check("固定票: 全政党で2倍・半減の得票倍率が式どおり（固定+浮動×変化率）",
  Object.entries(engine.DEFAULT_FIXED_VOTE_SHARES).every(([g, fixed]) =>
    near(engine.effectiveSupportFactor(g, 2), fixed / 100 + (1 - fixed / 100) * 2, 1e-9) &&
    near(engine.effectiveSupportFactor(g, 0.5), fixed / 100 + (1 - fixed / 100) * 0.5, 1e-9)));
check("固定票: 割合を0%に上書きすると変化率がそのまま掛かり、100%では動かない",
  near(engine.effectiveSupportFactor("ldp", 2, { ldp: 0 }), 2) &&
  near(engine.effectiveSupportFactor("ldp", 2, { ldp: 100 }), 1));
{
  // 小選挙区・比例とも同じ固定票割合が効く: 公明支持率2倍では
  // 比例得票率が基礎票×1.25になり、固定票0%上書きでは×2.00になる
  const doubled = engine.simulate(data, { supportFactors: { komei: 2 } });
  const noFixed = engine.simulate(data, {
    supportFactors: { komei: 2 }, fixedVoteShares: { komei: 0 }
  });
  const block = data.blocks.find((b) => b.id === "kinki");
  const prShare = (r) => r.blockResults.find((b) => b.block.id === "kinki")
    .partyResults.komei.votesShare;
  check("固定票: 比例得票にも同じ割合が適用される（公明2倍で基礎票×1.25）",
    near(prShare(doubled), block.baseShares.komei * 1.25, 0.001) &&
    near(prShare(noFixed), block.baseShares.komei * 2, 0.001));
  check("固定票: 固定票割合を変えても無変更（変化率1.0）では史実議席のまま",
    total(engine.simulate(data, {
      fixedVoteShares: { ldp: 0, cdp: 100, komei: 10 }
    })) === 465 &&
    engine.simulate(data, { fixedVoteShares: { ldp: 0, cdp: 100 } })
      .tally.ldp.total === 281);
}

// 2b. 諸派の党派別・無所属の候補者別固定票割合
{
  check("諸派: 党派別の初期値で得票倍率が決まる（幸福70%→2倍で×1.30、支持政党なし30%→×1.70、その他50%→×1.50）",
    near(engine.effectiveSupportFactor("hrp", 2), 1.3) &&
    near(engine.effectiveSupportFactor("shiji", 2), 1.7) &&
    near(engine.effectiveSupportFactor("other", 2), 1.5) &&
    near(engine.effectiveSupportFactor("kokoro", 0.5), 0.75));
  check("諸派: 党派別上書きが効き、諸派グループ値より優先される",
    near(engine.effectiveSupportFactor("hrp", 2, { shoha: 50 }, { hrp: 0 }), 2) &&
    near(engine.effectiveSupportFactor("hrp", 2, { shoha: 0 }), 2)); // 旧形式互換
  // 比例: 諸派支持率2倍で幸福実現党は基礎票×1.30、支持政党なしは×1.70
  const shohaDoubled = engine.simulate(data, { supportFactors: { shoha: 2 } });
  const tokyo = data.blocks.find((b) => b.id === "tokyo");
  const tokyoResult = shohaDoubled.blockResults
    .find((b) => b.block.id === "tokyo").partyResults;
  check("諸派: 比例得票に党派別の割合が適用される（幸福×1.30・支持政党なし×1.70）",
    near(tokyoResult.hrp.votesShare, tokyo.baseShares.hrp * 1.3, 0.001) &&
    near(tokyoResult.shiji.votesShare, tokyo.baseShares.shiji * 1.7, 0.001));
  // 小選挙区の諸派（other）候補にも党派別（その他50%）が効く
  const otherCand = data.constituencies.flatMap((d) => d.candidates)
    .find((c) => c.party === "other" && c.baseSupport > 1);
  const base = engine.simulate(data, {});
  check("諸派: 小選挙区の諸派候補はその他50%で2倍時に得票×1.50",
    near(shohaDoubled.candResult[otherCand.id].share /
      base.candResult[otherCand.id].share, 1.5, 0.001));

  // 無所属: 新・前・元による初期値が候補者ごとに効く
  const indCands = data.constituencies.flatMap((d) => d.candidates)
    .filter((c) => c.party === "ind" && c.baseSupport > 1);
  const indByStatus = {};
  for (const c of indCands) if (!indByStatus[c.status]) indByStatus[c.status] = c;
  const indDoubled = engine.simulate(data, { supportFactors: { ind: 2 } });
  const ratio = (r, c) => r.candResult[c.id].share / base.candResult[c.id].share;
  check("無所属: 前（現職70%）は支持率2倍で得票×1.30、元（55%）は×1.45、新（40%）は×1.60",
    near(ratio(indDoubled, indByStatus["前"]), 1.3, 0.001) &&
    near(ratio(indDoubled, indByStatus["元"]), 1.45, 0.001) &&
    near(ratio(indDoubled, indByStatus["新"]), 1.6, 0.001));
  const indOverride = engine.simulate(data, {
    supportFactors: { ind: 2 },
    independentFixedVoteShares: {
      [indByStatus["前"].id]: 0, [indByStatus["新"].id]: 100
    }
  });
  check("無所属: 候補者別上書き（0%→×2.00、100%→×1.00）が効く",
    near(ratio(indOverride, indByStatus["前"]), 2, 0.001) &&
    near(ratio(indOverride, indByStatus["新"]), 1, 0.001) &&
    near(ratio(indOverride, indByStatus["元"]), 1.45, 0.001));
  check("無所属: 比例用グループ値は従来どおり（初期値70%で2倍→×1.30）",
    near(engine.effectiveSupportFactor("ind", 2), 1.3) &&
    near(engine.effectiveSupportFactor("ind", 2, { ind: 0 }), 2));
  check("諸派・無所属の固定票を変えても無変更（変化率1.0）では史実議席のまま",
    (() => {
      const r = engine.simulate(data, {
        shohaFixedVoteShares: { hrp: 0, shiji: 100 },
        independentFixedVoteShares: { [indByStatus["前"].id]: 0 }
      });
      return total(r) === 465 && r.tally.ldp.total === 281 &&
        r.tally.cdp.total === 54 && r.tally.kibou.total === 50 &&
        r.tally.ind.total === 26;
    })());
}

// 2c. 設定の保存・読み込み（version 7）と旧設定（version 6以前）の移行
{
  const oldDefaults = {
    ldp: 55, cdp: 40, kibou: 30, komei: 70, jcp: 70,
    ishin: 35, sdp: 60, daichi: 65, shoha: 50, ind: 70
  };
  const migrated = engine.normalizeFixedVoteSettings({
    version: 6, fixedVoteShares: oldDefaults
  });
  check("設定移行: version 6で旧初期値のままなら新しい初期値へ移行する",
    JSON.stringify(migrated.fixedVoteShares) ===
      JSON.stringify(engine.DEFAULT_FIXED_VOTE_SHARES) &&
    JSON.stringify(migrated.shohaFixedVoteShares) ===
      JSON.stringify(engine.DEFAULT_SHOHA_FIXED_VOTE_SHARES) &&
    JSON.stringify(migrated.independentFixedVoteShares) === "{}");
  const kept = engine.normalizeFixedVoteSettings({
    version: 6,
    fixedVoteShares: { ...oldDefaults, ldp: 60, komei: 60, shoha: 80 }
  });
  check("設定移行: version 6で変更済みの項目は保持し、諸派グループ値は全党派へ引き継ぐ",
    kept.fixedVoteShares.ldp === 60 && kept.fixedVoteShares.komei === 60 &&
    kept.fixedVoteShares.kibou === 20 &&
    Object.values(kept.shohaFixedVoteShares).every((v) => v === 80));
  const v5 = engine.normalizeFixedVoteSettings({ version: 5 });
  const noVersion = engine.normalizeFixedVoteSettings({});
  check("設定移行: version 5以前・項目なしでも新しい初期値で補われ壊れない",
    JSON.stringify(v5.fixedVoteShares) ===
      JSON.stringify(engine.DEFAULT_FIXED_VOTE_SHARES) &&
    JSON.stringify(noVersion.shohaFixedVoteShares) ===
      JSON.stringify(engine.DEFAULT_SHOHA_FIXED_VOTE_SHARES));
  const v7 = {
    version: 7,
    fixedVoteShares: { ...engine.DEFAULT_FIXED_VOTE_SHARES, ldp: 55 },
    shohaFixedVoteShares: { hrp: 150, shiji: 10 },
    independentFixedVoteShares: { "cand-a": 33, "cand-b": "x", "cand-c": -5 }
  };
  const roundTrip = engine.normalizeFixedVoteSettings(
    JSON.parse(JSON.stringify(v7)));
  check("設定保存: version 7の党派別・候補者別が往復し、不正値は範囲内・初期値に落とす",
    roundTrip.fixedVoteShares.ldp === 55 &&
    roundTrip.shohaFixedVoteShares.hrp === 100 &&
    roundTrip.shohaFixedVoteShares.shiji === 10 &&
    roundTrip.shohaFixedVoteShares.kokoro === 50 &&
    roundTrip.independentFixedVoteShares["cand-a"] === 33 &&
    !("cand-b" in roundTrip.independentFixedVoteShares) &&
    roundTrip.independentFixedVoteShares["cand-c"] === 0);
}

// 2d. 思想座標の設定保存（4軸）と旧設定の読み込み
{
  // 現行形式（version 11・4要素 [経済, 安全保障, 価値観, エネルギー]）の往復
  const four = engine.normalizeIdeologyCoords({
    cdp: [1, 3, 4, -5], ldp: [9, 0, 0, 0]
  }, 11);
  check("設定保存: version 11の4軸座標が往復し、範囲外は-5〜+5に落とす",
    JSON.stringify(four.cdp) === "[1,3,4,-5]" && four.ldp[0] === 5 &&
    JSON.stringify(engine.normalizeIdeologyCoords(
      JSON.parse(JSON.stringify(four)), 11)) === JSON.stringify(four));
  // 旧設定（version 10以前・5要素）は2番目の要素（廃止した軸）を除く
  const old5 = engine.normalizeIdeologyCoords({
    cdp: [1, 2, 3, 4, -5], ldp: [-1, 3, 5, -3, -4],
    jcp: [5, 4, -5, 4, 5]
  }, 10);
  check("設定移行: 旧設定（5要素）では2番目の要素を除いて4軸にする",
    JSON.stringify(old5.cdp) === "[1,3,4,-5]" &&
    JSON.stringify(old5.ldp) === "[-1,5,-3,-4]" &&
    JSON.stringify(old5.jcp) === "[5,-5,4,5]" &&
    JSON.stringify(old5.kibou) === "[1,2,-2,3]");
  // 旧設定（エネルギー軸追加前・version 7以前の4要素
  // [経済, 廃止した軸, 安全保障, 価値観]）は2番目を除きエネルギーに初期値補完
  const old4 = engine.normalizeIdeologyCoords({
    ldp: [-1, 3, 5, -3], cdp: [0, 0, 0, 0], kibou: [1, -2, 2, -2]
  }, 7);
  check("設定移行: 旧設定（エネルギー軸追加前の4要素）では2番目を除きエネルギーに初期値を補う",
    JSON.stringify(old4.ldp) === "[-1,5,-3,-4]" &&
    JSON.stringify(old4.cdp) === "[0,0,0,4]" &&
    JSON.stringify(old4.kibou) === "[1,2,-2,3]" &&
    JSON.stringify(old4.jcp) === "[5,-5,4,5]");
  // 同じ4要素でも version で意味が変わる（現行形式を旧形式と誤認しない）
  check("設定移行: 4要素配列はversionで判別する（version 11は現行、7は旧形式）",
    JSON.stringify(engine.normalizeIdeologyCoords({ cdp: [1, 2, 3, 4] }, 11).cdp) ===
      "[1,2,3,4]" &&
    JSON.stringify(engine.normalizeIdeologyCoords({ cdp: [1, 2, 3, 4] }, 7).cdp) ===
      "[1,3,4,4]");
  check("設定移行: 旧形式（5要素・旧4要素）の上書きでも配分の重みは現行4軸で計算される",
    near(engine.transferRate("cdp", "jcp", {
      ideologyCoords: engine.normalizeIdeologyCoords({
        cdp: [3, 1, -4, 4, 4], jcp: [5, 4, -5, 4, 5]
      }, 10),
      coalitionPairs: [], recommended: false
    }), engine.transferRate("cdp", "jcp", {
      coalitionPairs: [], recommended: false
    }), 0.001) &&
    near(engine.transferRate("cdp", "jcp", {
      ideologyCoords: engine.normalizeIdeologyCoords({
        cdp: [3, 1, -4, 4], jcp: [5, 4, -5, 4]
      }, 7),
      coalitionPairs: [], recommended: false
    }), engine.transferRate("cdp", "jcp", {
      coalitionPairs: [], recommended: false
    }), 0.001));
}

// 3. 配分の重み（従来の配分の重み式）の自動計算（4軸RMS）
{
  const rate = engine.transferRate("cdp", "jcp");
  console.log(`  立憲→共産の配分の重み: ${rate.toFixed(1)}%（代表例・約70.9%）`);
  check("配分の重み代表例: 立憲→共産は70.9%（4軸RMS）", near(rate, 70.9, 0.05));
  check("配分の重み: 距離は4軸差のRMS（立憲-共産で√1.5≈1.22）",
    near(engine.ideologyDistance("cdp", "jcp"), Math.sqrt(6 / 4), 0.001));
  check("配分の重み: 推薦関係の共産→立憲は+15で上限85.0%（方向あり）",
    near(engine.transferRate("jcp", "cdp"), 85.0, 0.05) &&
    engine.transferRateDetail("jcp", "cdp").bonus === 15);
  const coalition = engine.transferRateDetail("ldp", "komei");
  const noBonus = engine.transferRate("ldp", "komei", {
    coalitionPairs: [], recommended: false
  });
  console.log(`  自民→公明の配分の重み: ${coalition.rate.toFixed(1)}%` +
    `（基礎${coalition.baseRate.toFixed(1)}%+連立・推薦15）`);
  check("配分の重み代表例: 自民→公明は基礎約34.6%+15で約49.6%（上乗せは一度だけ）",
    coalition.coalition && coalition.bonus === 15 &&
    near(coalition.distance, Math.sqrt(86 / 4), 0.001) &&
    near(noBonus, 34.6, 0.5) && near(coalition.rate, 49.6, 0.5) &&
    near(coalition.rate, noBonus + 15, 0.001));
  const kibouCdp = engine.transferRateDetail("kibou", "cdp");
  console.log(`  希望→立憲の配分の重み: ${kibouCdp.rate.toFixed(1)}%（上乗せなし）`);
  check("配分の重み代表例: 希望→立憲は約37.4%（4軸RMS・上乗せなし）",
    kibouCdp.bonus === 0 &&
    near(kibouCdp.distance, Math.sqrt(77 / 4), 0.001) &&
    near(kibouCdp.rate, 37.4, 0.5));
  check("配分の重み: 連立・推薦の上乗せは上限85%",
    engine.transferRate("cdp", "sdp", {
      ideologyCoords: { cdp: [0, 0, 0, 0], sdp: [0, 0, 0, 0] }
    }) === 85);
  check("配分の重み: 同政党内は90%",
    engine.transferRate("cdp", "cdp") === 90 &&
    engine.transferRate("ldp", "ldp") === 90);
  check("配分の重み: 無所属・諸派が関わる場合は一律30%",
    engine.transferRate("ind", "cdp") === 30 &&
    engine.transferRate("cdp", "ind") === 30 &&
    engine.transferRate("hrp", "ldp") === 30 &&
    engine.transferRate("ind", "ind") === 30);
  check("配分の重み: 座標を近づけると配分の重みが上がる（座標は変更可能）",
    engine.transferRate("ldp", "cdp", {
      ideologyCoords: { ldp: [3, -4, 4, 4] }
    }) > engine.transferRate("ldp", "cdp"));
  check("配分の重み: エネルギー軸だけ近づけても配分の重みが上がる（4軸目が効く）",
    engine.transferRate("ldp", "cdp", {
      ideologyCoords: { ldp: [-1, 5, -3, 4] },
      coalitionPairs: [], recommended: false
    }) > engine.transferRate("ldp", "cdp", {
      coalitionPairs: [], recommended: false
    }));
}

// 4. 撤退時に残存候補全員へ自動配分される
{
  // 立憲・共産・自民がそろう選挙区を探す（千葉2区: 自民・立憲・希望・共産・維新）
  const district = data.constituencies.find((d) =>
    d.candidates.some((c) => c.party === "cdp") &&
    d.candidates.some((c) => c.party === "jcp") &&
    d.candidates.some((c) => c.party === "ldp"));
  const byParty = (party) => district.candidates.find((c) => c.party === party);
  const cdp = byParty("cdp"), jcp = byParty("jcp"), ldp = byParty("ldp");
  const kibou = byParty("kibou"), ishin = byParty("ishin");
  const base = engine.simulate(data, {});
  const baseShare = (c) => base.candResult[c.id].share;
  const allocOf = (applied, to) =>
    applied.allocations.find((a) => a.toCandidateId === to.id);

  // 不出馬にすると、設定なしでも残存候補全員へ自動配分される
  const moved = engine.simulate(data, { withdrawn: { [cdp.id]: true } });
  const applied = moved.voteDistributionsApplied[0];
  console.log(`  ${district.districtName}: ${cdp.name}（立憲・予測${applied.predictedShare.toFixed(1)}%）撤退時の自動配分 ` +
    applied.allocations.map((a) => {
      const to = district.candidates.find((c) => c.id === a.toCandidateId);
      return `${to.name}（${to.party}）${a.share.toFixed(1)}%`;
    }).join(" / ") + ` / 棄権・白票${applied.abstentionShare.toFixed(1)}%`);
  check("自動配分: 残存候補全員が配分先になり、合計は80%以下・棄権分20%以上で合わせて100%",
    moved.voteDistributionsApplied.length === 1 && !applied.manual &&
    applied.allocations.length === district.candidates.length - 1 &&
    applied.totalShare <= 80 + 1e-9 && applied.abstentionShare >= 20 - 1e-9 &&
    near(applied.totalShare + applied.abstentionShare, 100, 1e-9));
  check("自動配分: 上限は80%（AUTO_DISTRIBUTION_CAP）",
    engine.AUTO_DISTRIBUTION_CAP === 80);
  check("自動配分: 重み合計が80%超のときは比例縮小して合計80%・棄権20%",
    applied.weightTotal > 80 && applied.normalized &&
    near(applied.totalShare, 80, 1e-9) && near(applied.abstentionShare, 20, 1e-9) &&
    applied.allocations.every((a) =>
      near(a.share, a.weight * 80 / applied.weightTotal, 1e-9)));
  check("自動配分: 配分比率は重みの比率のまま（比例縮小しても不変）",
    applied.allocations.every((a) =>
      near(a.share / applied.totalShare, a.weight / applied.weightTotal, 1e-9)) &&
    near(allocOf(applied, jcp).share / allocOf(applied, ldp).share,
      allocOf(applied, jcp).weight / allocOf(applied, ldp).weight, 1e-9));
  // 代表例: 千葉2区・樋口博康（立憲）撤退（重み合計約148%→合計80%へ比例縮小）
  check("代表例: 千葉2区・樋口博康撤退は共産38.3/希望20.2/維新14.2/自民7.3/棄権20.0前後",
    district.districtName === "千葉第2区" && cdp.name === "樋口博康" &&
    near(allocOf(applied, jcp).share, 38.3, 0.15) &&
    near(allocOf(applied, kibou).share, 20.2, 0.15) &&
    near(allocOf(applied, ishin).share, 14.2, 0.15) &&
    near(allocOf(applied, ldp).share, 7.3, 0.15) &&
    near(applied.abstentionShare, 20.0, 0.15));
  check("自動配分: 思想座標が近い政党ほど配分が多い（共産>希望>維新>自民）",
    allocOf(applied, jcp).share > allocOf(applied, kibou).share &&
    allocOf(applied, kibou).share > allocOf(applied, ishin).share &&
    allocOf(applied, ishin).share > allocOf(applied, ldp).share);
  check("自動配分: 各配分先に撤退候補の予測得票×配分率が上乗せされる",
    applied.allocations.every((a) =>
      near(a.amount, baseShare(cdp) * a.share / 100, 0.001) &&
      near(moved.candResult[a.toCandidateId].transferIn, a.amount, 0.001) &&
      near(moved.candResult[a.toCandidateId].share,
        baseShare(district.candidates.find((c) => c.id === a.toCandidateId)) +
          a.amount, 0.001)));
  check("自動配分: 撤退候補自身は結果に現れず、総議席465を維持",
    !moved.candResult[cdp.id] && total(moved) === 465);

  // 重み合計が80%以下の場合はそのまま配分し、残りが棄権になる（正規化しない）
  {
    const eff = engine.effectiveVoteDistribution(
      { id: "from", party: "ldp" },
      [{ id: "a", party: "cdp" }, { id: "b", party: "jcp" }],
      null, data.profiles, {});
    check("自動配分: 重み合計80%以下では比例拡大せず重みどおり配分し、残りが棄権になる",
      eff.weightTotal < 80 && !eff.normalized &&
      near(eff.totalShare, eff.weightTotal, 1e-9) &&
      near(eff.abstentionShare, 100 - eff.weightTotal, 1e-9) &&
      eff.allocations.every((a) => near(a.share, a.weight, 1e-9)));
    // 重み合計60%（無所属・諸派への一律30%×2）なら配分合計60%・棄権40%
    const sixty = engine.effectiveVoteDistribution(
      { id: "from", party: "cdp" },
      [{ id: "a", party: "ind" }, { id: "b", party: "hrp" }],
      null, data.profiles, {});
    check("自動配分: 重み合計60%なら配分合計60%・棄権40%（上限まで拡大しない）",
      near(sixty.weightTotal, 60, 1e-9) && !sixty.normalized &&
      near(sixty.totalShare, 60, 1e-9) &&
      near(sixty.abstentionShare, 40, 1e-9) &&
      sixty.allocations.every((a) => near(a.share, 30, 1e-9)));
    // 配分先が同政党内1人だけ（重み90%）でも合計80%・棄権20%に収まる
    const sameParty = engine.effectiveVoteDistribution(
      { id: "from", party: "cdp" },
      [{ id: "a", party: "cdp" }],
      null, data.profiles, {});
    check("自動配分: 同政党内（重み90%）でも合計80%・棄権20%",
      near(sameParty.weightTotal, 90, 1e-9) && sameParty.normalized &&
      near(sameParty.allocations[0].share, 80, 1e-9) &&
      near(sameParty.abstentionShare, 20, 1e-9));
  }
  // 全選挙区・全候補者で自動配分の合計が80%を超えず、棄権分は20%以上
  {
    let allOk = true;
    for (const d of data.constituencies) {
      for (const c of d.candidates) {
        const eff = engine.effectiveVoteDistribution(
          c, d.candidates.filter((x) => x.id !== c.id),
          null, data.profiles, {});
        if (eff.totalShare > 80 + 1e-9 || eff.abstentionShare < 20 - 1e-9 ||
            !near(eff.totalShare + eff.abstentionShare, 100, 1e-9)) allOk = false;
        if (eff.weightTotal > 80 && !near(eff.totalShare, 80, 1e-9)) allOk = false;
        if (eff.weightTotal <= 80 &&
            !near(eff.totalShare, eff.weightTotal, 1e-9)) allOk = false;
        // 配分比率は重みの比率のまま
        if (eff.weightTotal > 0 && eff.allocations.some((a) =>
            !near(a.share / eff.totalShare, a.weight / eff.weightTotal, 1e-9))) {
          allOk = false;
        }
      }
    }
    check("自動配分: 全選挙区・全候補者で合計80%以下・棄権20%以上（超える場合のみ比例縮小、比率不変）",
      allOk);
  }

  // 手動調整: 他候補を0%にして一本化できる
  const unified = engine.simulate(data, {
    withdrawn: { [cdp.id]: true },
    voteDistributions: { [cdp.id]: { manual: true, shares: { [jcp.id]: 67 } } }
  });
  const unifiedApplied = unified.voteDistributionsApplied[0];
  check("手動配分: 他候補を0%にして共産へ一本化できる（残りは棄権）",
    unifiedApplied.manual &&
    near(allocOf(unifiedApplied, jcp).share, 67, 1e-9) &&
    unifiedApplied.allocations.filter((a) => a.toCandidateId !== jcp.id)
      .every((a) => a.share === 0) &&
    near(unifiedApplied.abstentionShare, 33, 1e-9) &&
    near(unified.candResult[jcp.id].share, baseShare(jcp) + baseShare(cdp) * 0.67, 0.001) &&
    near(unified.candResult[ldp.id].share, baseShare(ldp), 0.001));
  // 手動配分には上限80%を適用せず、合計100%まで配分できる（一本化・分割とも）
  const manualFull = engine.simulate(data, {
    withdrawn: { [cdp.id]: true },
    voteDistributions: { [cdp.id]: { manual: true, shares: { [jcp.id]: 100 } } }
  });
  const manualFullApplied = manualFull.voteDistributionsApplied[0];
  check("手動配分: 共産へ100%一本化できる（上限80%は自動配分のみ）",
    manualFullApplied.manual &&
    near(allocOf(manualFullApplied, jcp).share, 100, 1e-9) &&
    near(manualFullApplied.totalShare, 100, 1e-9) &&
    near(manualFullApplied.abstentionShare, 0, 1e-9) &&
    near(manualFull.candResult[jcp.id].share,
      baseShare(jcp) + baseShare(cdp), 0.001));
  const manualSplit = engine.simulate(data, {
    withdrawn: { [cdp.id]: true },
    voteDistributions: {
      [cdp.id]: { manual: true, shares: { [jcp.id]: 60, [kibou.id]: 40 } }
    }
  });
  check("手動配分: 分割でも合計100%まで配分できる",
    near(manualSplit.voteDistributionsApplied[0].totalShare, 100, 1e-9) &&
    near(manualSplit.voteDistributionsApplied[0].abstentionShare, 0, 1e-9));
  check("手動配分: 表示用の自動配分率（autoShare）は上限80%の自動配分の値",
    near(allocOf(manualFullApplied, jcp).autoShare,
      allocOf(applied, jcp).share, 1e-9));
  // 手動配分の合計が100%を超える設定は比例縮小されて100%に収まる
  const over = engine.simulate(data, {
    withdrawn: { [cdp.id]: true },
    voteDistributions: {
      [cdp.id]: { manual: true, shares: { [jcp.id]: 80, [ldp.id]: 80 } }
    }
  });
  check("手動配分: 合計100%超の設定は比例縮小され合計100%になる",
    near(over.voteDistributionsApplied[0].totalShare, 100, 1e-9) &&
    near(allocOf(over.voteDistributionsApplied[0], jcp).share, 50, 1e-9) &&
    near(allocOf(over.voteDistributionsApplied[0], ldp).share, 50, 1e-9));
  // 手動配分は思想座標を変更しても上書きされず、自動配分は追従する
  const coordsMoved = { ideologyCoords: { cdp: [-5, 5, -5, -5] } };
  const manualAfterCoords = engine.simulate(data, {
    withdrawn: { [cdp.id]: true }, ...coordsMoved,
    voteDistributions: { [cdp.id]: { manual: true, shares: { [jcp.id]: 50 } } }
  });
  const autoAfterCoords = engine.simulate(data, {
    withdrawn: { [cdp.id]: true }, ...coordsMoved
  });
  check("手動配分は座標変更で上書きされず、自動配分は座標変更に追従する",
    near(allocOf(manualAfterCoords.voteDistributionsApplied[0], jcp).share, 50, 1e-9) &&
    allocOf(autoAfterCoords.voteDistributionsApplied[0], jcp).share <
      allocOf(applied, jcp).share);

  // 複数候補の撤退はそれぞれ独立に配分し合算する
  const multi = engine.simulate(data, {
    withdrawn: { [cdp.id]: true, [kibou.id]: true }
  });
  const multiJcp = multi.voteDistributionsApplied.reduce((sum, d) => {
    const a = d.allocations.find((x) => x.toCandidateId === jcp.id);
    return sum + (a ? a.amount : 0);
  }, 0);
  check("複数撤退: それぞれ独立に配分され、配分先では合算される",
    multi.voteDistributionsApplied.length === 2 &&
    multi.voteDistributionsApplied.every((d) =>
      d.allocations.every((a) =>
        a.toCandidateId !== cdp.id && a.toCandidateId !== kibou.id)) &&
    near(multi.candResult[jcp.id].transferIn, multiJcp, 0.001) &&
    near(multi.candResult[jcp.id].share, baseShare(jcp) + multiJcp, 0.001) &&
    total(multi) === 465);

  // 配分先が後から不出馬になった場合
  // 自動配分: 残存候補で再計算し、上限80%を適用する（千葉2区で共産が
  // 不出馬になると重み合計は約77.3%で80%以下のため、配分率は重みのまま
  // 変わらず、共産の分は棄権・白票になる）
  const autoRecipientGone = engine.simulate(data, {
    withdrawn: { [cdp.id]: true, [jcp.id]: true }
  });
  const cdpApplied = autoRecipientGone.voteDistributionsApplied
    .find((d) => d.fromCandidateId === cdp.id);
  check("配分先不出馬（自動）: 残存候補で再計算し、重み合計80%以下では配分率不変・その分は棄権",
    cdpApplied.allocations.every((a) => a.toCandidateId !== jcp.id) &&
    near(cdpApplied.weightTotal, 77.3, 0.15) && !cdpApplied.normalized &&
    near(cdpApplied.totalShare, cdpApplied.weightTotal, 1e-9) &&
    near(cdpApplied.abstentionShare, 100 - cdpApplied.weightTotal, 1e-9) &&
    near(allocOf(cdpApplied, kibou).share,
      allocOf(cdpApplied, kibou).weight, 1e-9) &&
    allocOf(cdpApplied, kibou).share > allocOf(applied, kibou).share);
  // 自動配分で重み合計が80%超のままなら、残存候補へ再正規化される
  {
    const from = { id: "from", party: "cdp" };
    const all = [
      { id: "a", party: "jcp" }, { id: "b", party: "sdp" },
      { id: "c", party: "kibou" }, { id: "d", party: "ldp" }
    ];
    const before = engine.effectiveVoteDistribution(from, all, null, data.profiles, {});
    const after = engine.effectiveVoteDistribution(
      from, all.filter((x) => x.id !== "c"), null, data.profiles, {});
    check("配分先不出馬（自動・重み合計80%超）: 残存候補へ再正規化され合計80%・棄権20%を保つ",
      before.weightTotal > 80 && after.weightTotal > 80 &&
      near(before.totalShare, 80, 1e-9) && near(after.totalShare, 80, 1e-9) &&
      near(after.abstentionShare, 20, 1e-9) &&
      after.allocations.find((a) => a.toCandidateId === "a").share >
        before.allocations.find((a) => a.toCandidateId === "a").share);
  }
  // 自動配分で重み合計が80%以下なら、残存候補の配分率は変わらず
  // 不出馬になった配分先の分は棄権になる（再正規化で増やさない）
  {
    const from = { id: "from", party: "ldp" };
    const all = [
      { id: "a", party: "cdp" }, { id: "b", party: "jcp" },
      { id: "c", party: "sdp" }
    ];
    const before = engine.effectiveVoteDistribution(from, all, null, data.profiles, {});
    const after = engine.effectiveVoteDistribution(
      from, all.filter((x) => x.id !== "c"), null, data.profiles, {});
    check("配分先不出馬（自動・重み合計80%以下）: 配分率不変・その分は棄権",
      before.weightTotal <= 80 && after.weightTotal <= 80 &&
      !before.normalized && !after.normalized &&
      near(after.allocations.find((a) => a.toCandidateId === "a").share,
        before.allocations.find((a) => a.toCandidateId === "a").share, 1e-9) &&
      near(after.totalShare, after.weightTotal, 1e-9) &&
      near(after.abstentionShare, 100 - after.weightTotal, 1e-9) &&
      after.abstentionShare > before.abstentionShare);
  }
  // 手動配分: 再正規化せず、その分は棄権扱いになる
  const manualRecipientGone = engine.simulate(data, {
    withdrawn: { [cdp.id]: true, [jcp.id]: true },
    voteDistributions: {
      [cdp.id]: { manual: true, shares: { [jcp.id]: 50, [kibou.id]: 30 } }
    }
  });
  const manualGoneApplied = manualRecipientGone.voteDistributionsApplied
    .find((d) => d.fromCandidateId === cdp.id);
  check("配分先不出馬（手動）: 再正規化せず、その分は棄権扱いになる",
    near(allocOf(manualGoneApplied, kibou).share, 30, 1e-9) &&
    near(manualGoneApplied.unavailableShare, 50, 1e-9) &&
    near(manualGoneApplied.abstentionShare, 70, 1e-9) &&
    near(manualRecipientGone.candResult[kibou.id].transferIn,
      baseShare(cdp) * 0.3 + allocOf(
        manualRecipientGone.voteDistributionsApplied
          .find((d) => d.fromCandidateId === jcp.id), kibou).amount, 0.001));

  // 他選挙区の候補者への手動配分は棄権扱いになる
  const other = data.constituencies
    .find((d) => d.districtId !== district.districtId).candidates[0];
  const cross = engine.simulate(data, {
    withdrawn: { [cdp.id]: true },
    voteDistributions: {
      [cdp.id]: { manual: true, shares: { [other.id]: 50, [jcp.id]: 20 } }
    }
  });
  check("手動配分: 他選挙区の候補者への分は棄権扱いになる",
    near(cross.voteDistributionsApplied[0].unavailableShare, 50, 1e-9) &&
    near(cross.voteDistributionsApplied[0].abstentionShare, 80, 1e-9) &&
    near(allocOf(cross.voteDistributionsApplied[0], jcp).share, 20, 1e-9));

  // 出馬中の候補者に手動配分設定があっても配分しない
  const running = engine.simulate(data, {
    voteDistributions: { [cdp.id]: { manual: true, shares: { [jcp.id]: 90 } } }
  });
  check("撤退していない候補者の配分設定は効かない",
    running.voteDistributionsApplied.length === 0 &&
    near(running.candResult[jcp.id].share, baseShare(jcp), 0.001) &&
    total(running) === 465 && running.tally.ldp.total === 281);
}

// 5. 設定保存・読み込み（version 11）と旧設定（譲る相手指定）の移行
{
  const district = data.constituencies.find((d) =>
    d.candidates.some((c) => c.party === "cdp") &&
    d.candidates.some((c) => c.party === "jcp"));
  const cdp = district.candidates.find((c) => c.party === "cdp");
  const jcp = district.candidates.find((c) => c.party === "jcp");
  const base = engine.simulate(data, {});

  const migratedManual = engine.normalizeVoteDistributionSettings({
    version: 9,
    voteTransfers: { [cdp.id]: { toCandidateId: jcp.id, rate: 50 } }
  });
  check("旧設定移行: 手動移転率はその相手への一本化配分（他候補0%）になる",
    JSON.stringify(migratedManual) === JSON.stringify({
      [cdp.id]: { manual: true, shares: { [jcp.id]: 50 } }
    }));
  const migratedAuto = engine.normalizeVoteDistributionSettings({
    version: 9,
    voteTransfers: { [cdp.id]: { toCandidateId: jcp.id, rate: null } }
  });
  check("旧設定移行: 自動計算だった場合はその相手への配分率だけ自動計算を維持する",
    JSON.stringify(migratedAuto) === JSON.stringify({
      [cdp.id]: { manual: true, shares: { [jcp.id]: null } }
    }));
  // 旧形式のまま simulate に渡しても一本化配分として効く
  const legacyAuto = engine.simulate(data, {
    withdrawn: { [cdp.id]: true },
    voteTransfers: { [cdp.id]: { toCandidateId: jcp.id, rate: null } }
  });
  const legacyApplied = legacyAuto.voteDistributionsApplied[0];
  check("旧設定移行: 自動計算の譲渡は従来どおりその相手だけに重み分が移る",
    legacyApplied.manual &&
    near(legacyApplied.allocations.find((a) => a.toCandidateId === jcp.id).share,
      engine.transferRate("cdp", "jcp"), 0.001) &&
    legacyApplied.allocations.filter((a) => a.toCandidateId !== jcp.id)
      .every((a) => a.share === 0) &&
    near(legacyAuto.candResult[jcp.id].share,
      base.candResult[jcp.id].share +
        base.candResult[cdp.id].share * engine.transferRate("cdp", "jcp") / 100,
      0.001));
  const legacyManual = engine.simulate(data, {
    withdrawn: { [cdp.id]: true },
    voteTransfers: { [cdp.id]: { toCandidateId: jcp.id, rate: 50 } }
  });
  check("旧設定移行: 手動移転率50%は一本化配分50%として効く",
    near(legacyManual.candResult[jcp.id].share,
      base.candResult[jcp.id].share + base.candResult[cdp.id].share * 0.5, 0.001));
  // 旧設定移行分（自動計算のまま）は上限80%で変えない:
  // 立憲→社民の重みは推薦+15で上限85%のため、そのまま85%配分される
  {
    const eff = engine.effectiveVoteDistribution(
      { id: "from", party: "cdp" },
      [{ id: "a", party: "sdp" }, { id: "b", party: "ldp" }],
      { manual: true, shares: { a: null } }, data.profiles, {});
    check("旧設定移行: 自動計算の一本化配分は上限80%を適用せず重みどおり（85%）",
      eff.manual && near(eff.allocations[0].weight, 85, 1e-9) &&
      near(eff.allocations[0].share, 85, 1e-9) &&
      near(eff.allocations[1].share, 0, 1e-9) &&
      near(eff.abstentionShare, 15, 1e-9));
  }

  // 新形式の保存・読み込み往復と不正値の処理
  const saved = {
    version: 11,
    voteDistributions: {
      [cdp.id]: { manual: true, shares: { [jcp.id]: 40, "someone-else": 10 } },
      "auto-candidate": { manual: false, shares: { [jcp.id]: 90 } },
      "over-total": { manual: true, shares: { a: 80, b: 80 } },
      "bad-values": { manual: true, shares: { a: "x", b: -5, c: 150 } }
    }
  };
  const roundTrip = engine.normalizeVoteDistributionSettings(
    JSON.parse(JSON.stringify(saved)));
  check("設定保存: version 11の手動配分が往復し、自動配分はキーを持たない",
    JSON.stringify(roundTrip[cdp.id]) ===
      JSON.stringify(saved.voteDistributions[cdp.id]) &&
    !("auto-candidate" in roundTrip));
  check("設定保存: 合計100%超・不正値は比例縮小・範囲内に落とす",
    near(roundTrip["over-total"].shares.a, 50, 1e-9) &&
    near(roundTrip["over-total"].shares.b, 50, 1e-9) &&
    !("a" in roundTrip["bad-values"].shares) &&
    roundTrip["bad-values"].shares.b === 0 &&
    roundTrip["bad-values"].shares.c === 100);
  check("設定移行: 配分設定のない旧設定でも壊れず自動配分になる",
    JSON.stringify(engine.normalizeVoteDistributionSettings({ version: 5 })) === "{}" &&
    JSON.stringify(engine.normalizeVoteDistributionSettings({})) === "{}");
}

console.log(ok ? "\n固定票・票の配分検証: 全項目OK" : "\n固定票・票の配分検証: NGあり");
process.exit(ok ? 0 : 1);
