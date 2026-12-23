// 固定票・浮動票分離と、思想座標による票の移転率の検証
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
check("思想座標の初期値（5軸・自民・立憲・希望・公明・共産・維新・社民・大地の8党）",
  JSON.stringify(engine.DEFAULT_IDEOLOGY_COORDS.ldp) === "[-1,3,5,-3,-4]" &&
  JSON.stringify(engine.DEFAULT_IDEOLOGY_COORDS.cdp) === "[3,1,-4,4,4]" &&
  JSON.stringify(engine.DEFAULT_IDEOLOGY_COORDS.kibou) === "[1,-2,2,-2,3]" &&
  JSON.stringify(engine.DEFAULT_IDEOLOGY_COORDS.komei) === "[2,1,-1,1,1]" &&
  JSON.stringify(engine.DEFAULT_IDEOLOGY_COORDS.jcp) === "[5,4,-5,4,5]" &&
  JSON.stringify(engine.DEFAULT_IDEOLOGY_COORDS.ishin) === "[-2,-4,3,-2,1]" &&
  JSON.stringify(engine.DEFAULT_IDEOLOGY_COORDS.sdp) === "[4,3,-5,5,5]" &&
  JSON.stringify(engine.DEFAULT_IDEOLOGY_COORDS.daichi) === "[2,4,-1,0,0]" &&
  !engine.DEFAULT_IDEOLOGY_COORDS.ind && !engine.DEFAULT_IDEOLOGY_COORDS.shoha);
check("思想座標の軸ラベル（経済・市場介入・安全保障・価値観・エネルギー）",
  JSON.stringify(engine.IDEOLOGY_AXES.map((a) => [a.name, a.negative, a.positive])) ===
    JSON.stringify([
      ["経済", "市場重視", "再分配"],
      ["市場介入", "民間主導", "国家主導"],
      ["安全保障", "護憲", "改憲"],
      ["価値観", "保守", "リベラル"],
      ["エネルギー", "原発推進", "脱原発"]
    ]));
check("エネルギー軸の初期値（自民-4・立憲+4・希望+3・公明+1・共産+5・維新+1・社民+5・大地0）",
  engine.DEFAULT_IDEOLOGY_COORDS.ldp[4] === -4 &&
  engine.DEFAULT_IDEOLOGY_COORDS.cdp[4] === 4 &&
  engine.DEFAULT_IDEOLOGY_COORDS.kibou[4] === 3 &&
  engine.DEFAULT_IDEOLOGY_COORDS.komei[4] === 1 &&
  engine.DEFAULT_IDEOLOGY_COORDS.jcp[4] === 5 &&
  engine.DEFAULT_IDEOLOGY_COORDS.ishin[4] === 1 &&
  engine.DEFAULT_IDEOLOGY_COORDS.sdp[4] === 5 &&
  engine.DEFAULT_IDEOLOGY_COORDS.daichi[4] === 0);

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

// 2d. 思想座標の設定保存（5軸）と旧設定（4軸）の読み込み
{
  const five = engine.normalizeIdeologyCoords({
    cdp: [1, 2, 3, 4, -5], ldp: [9, 0, 0, 0, 0]
  });
  check("設定保存: 5軸目のエネルギー軸が往復し、範囲外は-5〜+5に落とす",
    JSON.stringify(five.cdp) === "[1,2,3,4,-5]" && five.ldp[0] === 5 &&
    JSON.stringify(engine.normalizeIdeologyCoords(
      JSON.parse(JSON.stringify(five)))) === JSON.stringify(five));
  const old4 = engine.normalizeIdeologyCoords({
    ldp: [-1, 3, 5, -3], cdp: [0, 0, 0, 0], kibou: [1, -2, 2, -2]
  });
  check("設定移行: 旧設定（4軸）ではエネルギー軸に初期値を補う",
    JSON.stringify(old4.ldp) === "[-1,3,5,-3,-4]" &&
    JSON.stringify(old4.cdp) === "[0,0,0,0,4]" &&
    JSON.stringify(old4.kibou) === "[1,-2,2,-2,3]" &&
    JSON.stringify(old4.jcp) === "[5,4,-5,4,5]");
  check("設定移行: 4軸上書きでも移転率は5軸（補った初期値）で計算される",
    near(engine.transferRate("cdp", "jcp", {
      ideologyCoords: { cdp: [3, 1, -4, 4], jcp: [5, 4, -5, 4] },
      coalitionPairs: [], recommended: false
    }), engine.transferRate("cdp", "jcp", {
      coalitionPairs: [], recommended: false
    }), 0.001));
}

// 3. 移転率の自動計算（5軸RMS）
{
  const rate = engine.transferRate("cdp", "jcp");
  console.log(`  立憲→共産の移転率: ${rate.toFixed(1)}%（代表例・約67%）`);
  check("移転率代表例: 立憲→共産は約67.1%（5軸RMS）", near(rate, 67.1, 0.5));
  check("移転率: 距離は5軸差のRMS（立憲-共産で√3≈1.73）",
    near(engine.ideologyDistance("cdp", "jcp"), Math.sqrt(15 / 5), 0.001));
  check("移転率: 推薦関係の共産→立憲は+15で約82.1%（方向あり）",
    near(engine.transferRate("jcp", "cdp"), rate + 15, 0.5) &&
    near(engine.transferRate("jcp", "cdp"), 82.1, 0.5));
  const coalition = engine.transferRateDetail("ldp", "komei");
  const noBonus = engine.transferRate("ldp", "komei", {
    coalitionPairs: [], recommended: false
  });
  console.log(`  自民→公明の移転率: ${coalition.rate.toFixed(1)}%` +
    `（基礎${coalition.baseRate.toFixed(1)}%+連立・推薦15）`);
  check("移転率代表例: 自民→公明は基礎約39.1%+15で約54.1%（上乗せは一度だけ）",
    coalition.coalition && coalition.bonus === 15 &&
    near(coalition.distance, Math.sqrt(90 / 5), 0.001) &&
    near(noBonus, 39.1, 0.5) && near(coalition.rate, 54.1, 0.5) &&
    near(coalition.rate, noBonus + 15, 0.001));
  const kibouCdp = engine.transferRateDetail("kibou", "cdp");
  console.log(`  希望→立憲の移転率: ${kibouCdp.rate.toFixed(1)}%（上乗せなし）`);
  check("移転率代表例: 希望→立憲は約40.2%（5軸RMS・上乗せなし）",
    kibouCdp.bonus === 0 &&
    near(kibouCdp.distance, Math.sqrt(86 / 5), 0.001) &&
    near(kibouCdp.rate, 40.2, 0.5));
  check("移転率: 連立・推薦の上乗せは上限85%",
    engine.transferRate("cdp", "sdp", {
      ideologyCoords: { cdp: [0, 0, 0, 0, 0], sdp: [0, 0, 0, 0, 0] }
    }) === 85);
  check("移転率: 同政党内は90%",
    engine.transferRate("cdp", "cdp") === 90 &&
    engine.transferRate("ldp", "ldp") === 90);
  check("移転率: 無所属・諸派が関わる場合は一律30%",
    engine.transferRate("ind", "cdp") === 30 &&
    engine.transferRate("cdp", "ind") === 30 &&
    engine.transferRate("hrp", "ldp") === 30 &&
    engine.transferRate("ind", "ind") === 30);
  check("移転率: 座標を近づけると移転率が上がる（座標は変更可能）",
    engine.transferRate("ldp", "cdp", {
      ideologyCoords: { ldp: [3, 1, -4, 4, 4] }
    }) > engine.transferRate("ldp", "cdp"));
  check("移転率: エネルギー軸だけ近づけても移転率が上がる（5軸目が効く）",
    engine.transferRate("ldp", "cdp", {
      ideologyCoords: { ldp: [-1, 3, 5, -3, 4] },
      coalitionPairs: [], recommended: false
    }) > engine.transferRate("ldp", "cdp", {
      coalitionPairs: [], recommended: false
    }));
}

// 4. 撤退時に譲る相手へ票が移る
{
  // 立憲・共産・自民がそろう選挙区を探す
  const district = data.constituencies.find((d) =>
    d.candidates.some((c) => c.party === "cdp") &&
    d.candidates.some((c) => c.party === "jcp") &&
    d.candidates.some((c) => c.party === "ldp"));
  const cdp = district.candidates.find((c) => c.party === "cdp");
  const jcp = district.candidates.find((c) => c.party === "jcp");
  const base = engine.simulate(data, {});
  const baseJcp = base.candResult[jcp.id].share;
  const baseCdp = base.candResult[cdp.id].share;

  // 譲る相手を選ばなければ従来どおり票は消える
  const plain = engine.simulate(data, { withdrawn: { [cdp.id]: true } });
  check("撤退（譲渡なし）: 相手の得票は増えない",
    near(plain.candResult[jcp.id].share, baseJcp, 0.001) &&
    plain.voteTransfersApplied.length === 0);

  // 自動計算の移転率（立憲→共産 約67%）で譲る
  const moved = engine.simulate(data, {
    withdrawn: { [cdp.id]: true },
    voteTransfers: { [cdp.id]: { toCandidateId: jcp.id, rate: null } }
  });
  const applied = moved.voteTransfersApplied[0];
  console.log(`  ${district.districtName}: ${cdp.name}（立憲）→${jcp.name}（共産）` +
    ` 移転率${applied.rate.toFixed(1)}% 上乗せ${applied.amount.toFixed(2)}pt`);
  check("撤退（譲渡あり）: 撤退候補の予測得票×移転率が相手に上乗せされる",
    moved.voteTransfersApplied.length === 1 &&
    near(applied.rate, engine.transferRate("cdp", "jcp"), 0.001) &&
    near(applied.amount, baseCdp * applied.rate / 100, 0.001) &&
    near(moved.candResult[jcp.id].share, baseJcp + applied.amount, 0.001) &&
    near(moved.candResult[jcp.id].transferIn, applied.amount, 0.001));
  check("撤退（譲渡あり）: 撤退候補自身は結果に現れず、総議席465を維持",
    !moved.candResult[cdp.id] && total(moved) === 465);

  // 移転率の個別上書き
  const overridden = engine.simulate(data, {
    withdrawn: { [cdp.id]: true },
    voteTransfers: { [cdp.id]: { toCandidateId: jcp.id, rate: 50 } }
  });
  check("撤退（移転率上書き50%）: 上書きした率で票が移る",
    overridden.voteTransfersApplied[0].overridden &&
    near(overridden.candResult[jcp.id].share, baseJcp + baseCdp * 0.5, 0.001));

  // 譲る相手も不出馬なら移転しない（連鎖移転なし）
  const ldp = district.candidates.find((c) => c.party === "ldp");
  const chained = engine.simulate(data, {
    withdrawn: { [cdp.id]: true, [jcp.id]: true },
    voteTransfers: {
      [cdp.id]: { toCandidateId: jcp.id, rate: null },
      [jcp.id]: { toCandidateId: ldp.id, rate: null }
    }
  });
  check("撤退: 譲る相手も不出馬の場合はその票は移転しない",
    chained.voteTransfersApplied.length === 1 &&
    chained.voteTransfersApplied[0].fromCandidateId === jcp.id);

  // 他選挙区の候補者へは譲れない
  const other = data.constituencies
    .find((d) => d.districtId !== district.districtId).candidates[0];
  const cross = engine.simulate(data, {
    withdrawn: { [cdp.id]: true },
    voteTransfers: { [cdp.id]: { toCandidateId: other.id, rate: null } }
  });
  check("撤退: 他選挙区の候補者へは票を譲れない",
    cross.voteTransfersApplied.length === 0);

  // 出馬中の候補者に譲渡設定があっても移転しない
  const running = engine.simulate(data, {
    voteTransfers: { [cdp.id]: { toCandidateId: jcp.id, rate: null } }
  });
  check("撤退していない候補者の譲渡設定は効かない",
    running.voteTransfersApplied.length === 0 &&
    near(running.candResult[jcp.id].share, baseJcp, 0.001));
}

console.log(ok ? "\n固定票・移転率検証: 全項目OK" : "\n固定票・移転率検証: NGあり");
process.exit(ok ? 0 : 1);
