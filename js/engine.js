/* 2017衆議院議員選挙シミュレーター - 開票エンジン
 * ブラウザ (window.SimEngine) と Node (module.exports) の両方で使える。
 * 2012年版エンジンをモデルに、2017年（第48回、定数465）仕様へ調整。
 *
 * 得票モデル（史実校正済み）:
 *   候補者の予測得票率 = 選挙区の政党基礎票 × 候補者補正 × 支持率変化率
 *   政党基礎票 = その選挙区の当該政党の史実候補の baseSupport ÷ その候補の補正係数
 *   → 史実どおりの配置・支持率無変更では予測 = 史実得票率となり、結果が完全再現される。
 *   政党がその選挙区に候補を立てていなかった場合は、比例ブロックの政党得票率
 *   (blocks2017.baseShares) を政党基礎票の推計値とする。
 *
 * 候補者補正係数 correction(candidate, profile):
 *   1.00 を基準に、現職(前)+0.08 / 元職(元)+0.04、当選回数×0.01 (上限10回)、
 *   地方経験タグ数×0.02 (上限3)、推薦支持あり+0.05、
 *   略歴に「大臣」「首相」を含む場合+0.06。
 *   これは候補者本人の選挙区得票への補正であり、史実再現の校正を維持するため残す。
 *
 * 内閣布陣は選挙結果に影響しない。閣僚を単一の数値で評価することはせず、
 * 布陣への評価は支持率スライダーで利用者が表現する。閣僚候補の人物像は
 * 略歴から抽出した特性タグ（traitTags）と、内閣の構成サマリー
 * （cabinetSummary、人数・平均年齢などの事実のみ）で示す。
 */
(function (global) {
  "use strict";

  // 政党カラーは指定色に統一（背景が政党カラーの要素の文字色は全政党 #fff）
  var DISPLAY_GROUPS = [
    { id: "ldp", name: "自民党", color: "#BD2C40", text: "#fff" },
    { id: "cdp", name: "立憲民主党", color: "#193F8F", text: "#fff" },
    { id: "kibou", name: "希望の党", color: "#2E7B4D", text: "#fff" },
    { id: "komei", name: "公明党", color: "#F06292", text: "#fff" },
    { id: "jcp", name: "共産党", color: "#7957DA", text: "#fff" },
    { id: "ishin", name: "日本維新の会", color: "#8BC34A", text: "#fff" },
    { id: "sdp", name: "社民党", color: "#4FC3F7", text: "#fff" },
    { id: "daichi", name: "新党大地", color: "#2E7D32", text: "#fff" },
    { id: "shoha", name: "諸派", color: "#757575", text: "#fff" },
    { id: "ind", name: "無所属", color: "#BDBDBD", text: "#fff" }
  ];
  // 政党コード -> 表示区分
  var PARTY_TO_GROUP = {
    ldp: "ldp", cdp: "cdp", kibou: "kibou", komei: "komei", jcp: "jcp",
    ishin: "ishin", sdp: "sdp", daichi: "daichi",
    hrp: "shoha", kokoro: "shoha", shiji: "shoha", shinnihon: "shoha",
    other: "shoha", ind: "ind"
  };

  // 首班指名のデフォルト投票先（連立相手は連立の首相候補を指名する）。
  // 2017年は自民党・公明党の連立で、公明党も安倍晋三を指名した。
  var PM_COALITION_DEFAULTS = { komei: "安倍晋三" };

  function correction(candidate, profile) {
    var c = 1.0;
    var status = (profile && profile.status) || candidate.status;
    if (status === "前") c += 0.08;
    else if (status === "元") c += 0.04;
    var wins = profile && typeof profile.houseWins === "number" ? profile.houseWins : 0;
    c += Math.min(wins, 10) * 0.01;
    var local = profile && profile.localExperience ? profile.localExperience.length : 0;
    c += Math.min(local, 3) * 0.02;
    if (profile && profile.recommendation) c += 0.05;
    if (profile && profile.career && /(大臣|首相)/.test(profile.career)) c += 0.06;
    return c;
  }

  // 第3次安倍第3次改造内閣（2017年8月3日発足）の解散時点（2017年9月28日）の布陣。
  // 参議院議員の閣僚は senateId で参院プロフィール（data/senateProfiles2017.json）を参照する。
  // 石井啓一は比例単独候補。兼務ポストは1ポスト1行に分割し、同一人物が複数行に
  // 現れる形（兼任）で表す。全53ポスト・20人。
  var HISTORICAL_CABINET = [
    { post: "内閣総理大臣", name: "安倍晋三", group: "ldp", candidateId: "yamaguchi-4-1" },
    { post: "副総理", name: "麻生太郎", group: "ldp", candidateId: "fukuoka-8-1" },
    { post: "財務大臣", name: "麻生太郎", group: "ldp", candidateId: "fukuoka-8-1" },
    { post: "内閣府特命担当大臣（金融）", name: "麻生太郎", group: "ldp", candidateId: "fukuoka-8-1" },
    { post: "デフレ脱却担当大臣", name: "麻生太郎", group: "ldp", candidateId: "fukuoka-8-1" },
    { post: "総務大臣", name: "野田聖子", group: "ldp", candidateId: "gifu-1-1" },
    { post: "内閣府特命担当大臣（マイナンバー制度）", name: "野田聖子", group: "ldp", candidateId: "gifu-1-1" },
    { post: "女性活躍担当大臣", name: "野田聖子", group: "ldp", candidateId: "gifu-1-1" },
    { post: "法務大臣", name: "上川陽子", group: "ldp", candidateId: "shizuoka-1-1" },
    { post: "外務大臣", name: "河野太郎", group: "ldp", candidateId: "kanagawa-15-1" },
    { post: "文部科学大臣", name: "林芳正", group: "ldp", house: "senate", senateId: "senate-183" },
    { post: "教育再生担当大臣", name: "林芳正", group: "ldp", house: "senate", senateId: "senate-183" },
    { post: "厚生労働大臣", name: "加藤勝信", group: "ldp", candidateId: "okayama-5-1" },
    { post: "働き方改革担当大臣", name: "加藤勝信", group: "ldp", candidateId: "okayama-5-1" },
    { post: "農林水産大臣", name: "斎藤健", group: "ldp", candidateId: "chiba-7-1" },
    { post: "経済産業大臣", name: "世耕弘成", group: "ldp", house: "senate", senateId: "senate-179" },
    { post: "産業競争力担当大臣", name: "世耕弘成", group: "ldp", house: "senate", senateId: "senate-179" },
    { post: "ロシア経済分野協力担当大臣", name: "世耕弘成", group: "ldp", house: "senate", senateId: "senate-179" },
    { post: "原子力経済被害担当大臣", name: "世耕弘成", group: "ldp", house: "senate", senateId: "senate-179" },
    { post: "原子力損害賠償・廃炉等支援機構担当大臣", name: "世耕弘成", group: "ldp", house: "senate", senateId: "senate-179" },
    { post: "国土交通大臣", name: "石井啓一", group: "komei", candidateId: "pr-north-kanto-komei-1" },
    { post: "水循環政策担当大臣", name: "石井啓一", group: "komei", candidateId: "pr-north-kanto-komei-1" },
    { post: "環境大臣", name: "中川雅治", group: "ldp", house: "senate", senateId: "senate-002" },
    { post: "内閣府特命担当大臣（原子力防災）", name: "中川雅治", group: "ldp", house: "senate", senateId: "senate-002" },
    { post: "防衛大臣", name: "小野寺五典", group: "ldp", candidateId: "miyagi-6-1" },
    { post: "内閣官房長官", name: "菅義偉", group: "ldp", candidateId: "kanagawa-2-1" },
    { post: "沖縄基地負担軽減担当大臣", name: "菅義偉", group: "ldp", candidateId: "kanagawa-2-1" },
    { post: "復興大臣", name: "吉野正芳", group: "ldp", candidateId: "fukushima-5-1" },
    { post: "福島原発事故再生総括担当大臣", name: "吉野正芳", group: "ldp", candidateId: "fukushima-5-1" },
    { post: "国家公安委員会委員長", name: "小此木八郎", group: "ldp", candidateId: "kanagawa-3-1" },
    { post: "内閣府特命担当大臣（防災）", name: "小此木八郎", group: "ldp", candidateId: "kanagawa-3-1" },
    { post: "国土強靱化担当大臣", name: "小此木八郎", group: "ldp", candidateId: "kanagawa-3-1" },
    { post: "内閣府特命担当大臣（沖縄及び北方対策）", name: "江崎鉄磨", group: "ldp", candidateId: "aichi-10-1" },
    { post: "内閣府特命担当大臣（消費者及び食品安全）", name: "江崎鉄磨", group: "ldp", candidateId: "aichi-10-1" },
    { post: "海洋政策担当大臣", name: "江崎鉄磨", group: "ldp", candidateId: "aichi-10-1" },
    { post: "領土問題担当大臣", name: "江崎鉄磨", group: "ldp", candidateId: "aichi-10-1" },
    { post: "内閣府特命担当大臣（経済財政政策）", name: "茂木敏充", group: "ldp", candidateId: "tochigi-5-1" },
    { post: "社会保障・税一体改革担当大臣", name: "茂木敏充", group: "ldp", candidateId: "tochigi-5-1" },
    { post: "人づくり革命担当大臣", name: "茂木敏充", group: "ldp", candidateId: "tochigi-5-1" },
    { post: "内閣府特命担当大臣（1億総活躍）", name: "松山政司", group: "ldp", house: "senate", senateId: "senate-162" },
    { post: "情報通信技術（IT）政策担当大臣", name: "松山政司", group: "ldp", house: "senate", senateId: "senate-162" },
    { post: "内閣府特命担当大臣（少子化対策）", name: "松山政司", group: "ldp", house: "senate", senateId: "senate-162" },
    { post: "内閣府特命担当大臣（男女共同参画）", name: "松山政司", group: "ldp", house: "senate", senateId: "senate-162" },
    { post: "クールジャパン戦略担当大臣", name: "松山政司", group: "ldp", house: "senate", senateId: "senate-162" },
    { post: "知的財産戦略担当大臣", name: "松山政司", group: "ldp", house: "senate", senateId: "senate-162" },
    { post: "内閣府特命担当大臣（科学技術政策）", name: "松山政司", group: "ldp", house: "senate", senateId: "senate-162" },
    { post: "宇宙政策担当大臣", name: "松山政司", group: "ldp", house: "senate", senateId: "senate-162" },
    { post: "内閣府特命担当大臣（地方創生）", name: "梶山弘志", group: "ldp", candidateId: "ibaraki-4-1" },
    { post: "内閣府特命担当大臣（規制改革）", name: "梶山弘志", group: "ldp", candidateId: "ibaraki-4-1" },
    { post: "まち・ひと・しごと創生担当大臣", name: "梶山弘志", group: "ldp", candidateId: "ibaraki-4-1" },
    { post: "行政改革担当大臣", name: "梶山弘志", group: "ldp", candidateId: "ibaraki-4-1" },
    { post: "国家公務員制度担当大臣", name: "梶山弘志", group: "ldp", candidateId: "ibaraki-4-1" },
    { post: "東京オリンピック競技大会・東京パラリンピック競技大会担当大臣", name: "鈴木俊一", group: "ldp", candidateId: "iwate-2-1" }
  ];

  // 閣僚エントリの人物キー。衆参714人の氏名に重複はないため氏名を主キーとし、
  // 氏名がない場合は候補者ID・参院IDで識別する。空席は null。
  function ministerKey(entry) {
    if (!entry) return null;
    var name = entry.name || entry.member;
    if (name) return "name:" + name;
    if (entry.candidateId) return "candidate:" + entry.candidateId;
    if (entry.senateId) return "senate:" + entry.senateId;
    return null;
  }

  // 兼任者を1人として数えるための一意化（最初に現れたエントリを残す）。
  function uniqueMinisters(lineup) {
    var seen = {}, out = [];
    (lineup || []).forEach(function (e) {
      var key = ministerKey(e);
      if (!key || seen[key]) return;
      seen[key] = true;
      out.push(e);
    });
    return out;
  }

  var HISTORICAL_MINISTER_COUNT = uniqueMinisters(HISTORICAL_CABINET).length; // 20人

  // 結合表記のポスト名を個別ポストへ分割する（旧形式設定の移行用）。
  // 例: 「副総理・内閣府特命担当大臣（行政刷新）」
  //       → ["副総理", "内閣府特命担当大臣（行政刷新）"]
  //     「内閣府特命担当大臣（金融・新しい公共・少子化対策・男女共同参画）」
  //       → 特命担当大臣4ポスト
  //     「総務大臣・内閣府特命担当大臣（沖縄及び北方対策）国家公安委員会委員長・…」
  //       のように区切りが欠けた結合表記にも対応する。
  // 公式ポスト名自体に「・」を含むものは分割しない
  var KNOWN_POSTS_WITH_DOT = [
    "原子力損害賠償・廃炉等支援機構担当大臣", "社会保障・税一体改革担当大臣",
    "まち・ひと・しごと創生担当大臣",
    "東京オリンピック競技大会・東京パラリンピック競技大会担当大臣"
  ];
  function splitCabinetPost(post) {
    if (!post) return [post];
    if (KNOWN_POSTS_WITH_DOT.indexOf(String(post).trim()) >= 0) return [post];
    var s = String(post).trim().replace(/）(?=(国家公安委員会委員長|内閣府特命担当大臣|内閣官房長官|副総理|国家戦略担当大臣|郵政民営化担当大臣))/g, "）・");
    var parts = [], depth = 0, cur = "";
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (ch === "（") depth++;
      else if (ch === "）") depth = Math.max(0, depth - 1);
      if (ch === "・" && depth === 0) { parts.push(cur); cur = ""; }
      else cur += ch;
    }
    if (cur) parts.push(cur);
    var out = [];
    parts.forEach(function (part) {
      part = part.trim();
      if (!part) return;
      var m = part.match(/^内閣府特命担当大臣（(.+)）$/);
      if (m && m[1].indexOf("・") >= 0) {
        m[1].split("・").forEach(function (inner) {
          inner = inner.trim();
          if (inner) out.push("内閣府特命担当大臣（" + inner + "）");
        });
      } else {
        out.push(part);
      }
    });
    return out.length ? out : [post];
  }

  // 結合ポストを含む布陣（旧形式設定）を、兼任の形（1ポスト1行）へ展開する。
  // {post, name, ...} 形式と {post, member} 形式の両方に対応し、担当者は保持する。
  function expandCabinetPosts(lineup) {
    var out = [];
    (lineup || []).forEach(function (e) {
      if (!e) return;
      splitCabinetPost(e.post).forEach(function (post) {
        var copy = {};
        Object.keys(e).forEach(function (k) { copy[k] = e[k]; });
        copy.post = post;
        out.push(copy);
      });
    });
    return out;
  }


  // ---- 建制順（公式の閣僚名簿の順序）----
  // 内閣総理大臣 → 副総理 → 各省大臣（建制順）→ 内閣官房長官 → 復興大臣
  // → 国家公安委員会委員長 → 内閣府特命担当大臣 → その他の担当大臣。
  // 兼任ポストはそれぞれの建制順の位置に分散して表示する。
  var MINISTRY_ORDER = ["総務大臣", "法務大臣", "外務大臣", "財務大臣",
    "文部科学大臣", "厚生労働大臣", "農林水産大臣", "経済産業大臣",
    "国土交通大臣", "環境大臣", "防衛大臣"];
  function cabinetPostRank(post) {
    var p = String(post || "");
    if (p === "内閣総理大臣") return 0;
    if (p === "副総理") return 1;
    var mi = MINISTRY_ORDER.indexOf(p);
    if (mi >= 0) return 10 + mi;
    if (p === "内閣官房長官") return 30;
    if (p === "復興大臣") return 31;
    if (p === "国家公安委員会委員長") return 32;
    if (p.indexOf("内閣府特命担当大臣") === 0) return 40;
    return 50; // その他の担当大臣・ユーザーが追加したポスト
  }
  // 同順位内では史実内閣での並びを優先し、未知のポストは入力順を保つ（安定ソート）。
  function sortCabinetPosts(lineup) {
    var known = {};
    HISTORICAL_CABINET.forEach(function (e, i) {
      if (!(e.post in known)) known[e.post] = i;
    });
    return (lineup || []).map(function (e, i) { return { e: e, i: i }; })
      .sort(function (a, b) {
        var ra = cabinetPostRank(a.e && a.e.post), rb = cabinetPostRank(b.e && b.e.post);
        if (ra !== rb) return ra - rb;
        var ka = a.e && a.e.post in known ? known[a.e.post] : 10000 + a.i;
        var kb = b.e && b.e.post in known ? known[b.e.post] : 10000 + b.i;
        return ka - kb;
      }).map(function (x) { return x.e; });
  }
  // 組閣（開票後）の初期ポスト: 基本ポストのみ。
  // 国家公安委員会委員長・内閣府特命担当大臣・その他の○○担当大臣は含めず、
  // 必要に応じてユーザーがポスト追加で入れる。
  var FORMATION_DEFAULT_POSTS = ["内閣総理大臣", "副総理"].concat(MINISTRY_ORDER,
    ["内閣官房長官", "復興大臣"]);
  function formationDefaultCabinet() {
    return FORMATION_DEFAULT_POSTS.map(function (post) {
      return { post: post, member: "" };
    });
  }

  // ---- 特性タグ（略歴からの抽出）----
  // 略歴は「党代表〈元〉財務相・県議」のように「・」と「〈元〉」で区切られた
  // 役職・経歴の列挙。トークンごとに判定し、判定できない人には付けない。
  // 衆院候補者プロフィールの略歴は2017年総選挙時点（解散時点の閣僚ポストを含む）、
  // 参院プロフィールの略歴は直近の参院選（2013年／2016年）時点のものである。
  function careerTokens(career) {
    return String(career || "").split(/[・〈〉]/)
      .map(function (t) { return t.trim(); })
      .filter(function (t) { return t.length > 0; });
  }

  // 閣僚級ポスト（国務大臣・副総理・官房長官・国家公安委員会委員長、
  // 旧防衛庁・科学技術庁・経済企画庁長官）。副大臣・政務官・首相補佐官・
  // ○○相秘書官・水産庁長官などは含めない。
  function isMinisterToken(t) {
    if (t === "首相" || t === "副総理" || t === "官房長官" ||
        t === "内閣官房長官" || t === "国家公安委員長") return true;
    if (/^(防衛庁|科技庁|科学技術庁|経企庁|経済企画庁)長官$/.test(t)) return true;
    if (/相$/.test(t)) return true; // 財務相・外相・行政刷新相など略称表記
    if (/(^|[^副])大臣$/.test(t)) return true;
    return false;
  }

  function isPartyExecutiveToken(t) {
    if (/党首$/.test(t)) return true;
    if (/^党(副)?総裁$/.test(t)) return true;
    // 全国政党の代表・副代表・代表代行・共同代表（県・道などの地方組織代表は除く）
    if (/^(党|民主党|民進党|民進|自由党|旧自由党|新進党|保守党|国民新党|維新の党|みんなの党|新党さきがけ|大阪維新の会|結いの党|生活の党|社民党|公明党|自民党|日本共産党|共産党|新党今はひとり|スポーツ平和党|新党大地)(代表|副代表|代表代行|代表代理|共同代表)$/.test(t)) return true;
    // 幹事長（県幹事長・都議会幹事長・団体幹事長は除く）
    if (/^(党|民進党|民主党|民主|新進党|自民党|国民新党|自由党|維新の党)?(参院)?(副)?幹事長(代理|代行)?$/.test(t) &&
        /幹事長/.test(t) && t !== "幹事長") return true;
    if (/^党参院(副)?幹事長$/.test(t)) return true;
    // 政調会長・総務会長（県組織のものは除く）
    if (/^(党|民進党|民主党|維新の党|党国会議員団)(政調会長|政調副会長|政調会長代理|政調筆頭副会長)$/.test(t)) return true;
    if (/^社民党政審会長$/.test(t)) return true;
    if (/^党(総務会長|総務副会長|総務会長代理)$/.test(t)) return true;
    // 国対委員長
    if (/(国対委員長|国対副委員長|国会対策委員長|国会対策副委員長)$/.test(t)) return true;
    if (/^(党|民進党|民主党)(選挙対策委員長|組織委員長)$/.test(t)) return true;
    if (/^党(副)?委員長$/.test(t)) return true; // 共産党委員長など
    return false;
  }

  // 専門分野。役職・所属から判定できる範囲のみ。党総務会長のような
  // 党運営役職は「総務分野」に数えない。
  var SPECIALTY_RULES = [
    ["財務・金融分野", /財務|大蔵|財政金融|金融相|金融行革|金融庁|税制調査会|税調|公認会計士|税理士|銀行.*支店長|経済評論家/],
    ["外交分野", /外相|外務|外交|大使館/],
    ["防衛分野", /防衛|国防|安全保障調査会/],
    ["厚生労働分野", /厚労|厚相|労相|厚生|労働省|少子化|医師|看護|理学療法士|検査技師|保育/],
    ["農林水産分野", /農水|農林|水産|農業|農協/],
    ["国土交通分野", /国交|国土交通|建設相|運輸相|建設省|運輸省/],
    ["文教分野", /文科|文教|文相|教育|教諭|教員|講師/],
    ["経済産業分野", /経産|経済産業|通産|産業競争力/],
    ["総務分野", /総務相|総務副大臣|総務政務官|総務省|総務委員長|自治相|自治省|郵政|郵便局/],
    ["法務分野", /法相|法務|司法|弁護士|検事|判事/],
    ["環境分野", /環境/]
  ];

  // profile: {career} を含むプロフィール（候補者・参院とも可）。
  // 戻り値: 特性タグの配列（表示順）。略歴がなければ空配列。
  function traitTags(profile) {
    var tokens = careerTokens(profile && profile.career);
    if (!tokens.length) return [];
    var has = {};
    function anyToken(re) {
      return tokens.some(function (t) { return re.test(t); });
    }
    if (tokens.indexOf("首相") >= 0) has["首相経験"] = true;
    if (tokens.some(isMinisterToken)) has["閣僚経験"] = true;
    if (anyToken(/(副大臣|政務官|政務次官)$/) || anyToken(/^(内閣)?官房副長官$/))
      has["副大臣・政務官等経験"] = true;
    if (tokens.some(isPartyExecutiveToken)) has["党役員経験"] = true;
    // 地方首長（知事・市長・町長・村長・区長。副知事・副市長は除く）
    if (anyToken(/(^|[^副])(知事|市長|町長|村長|区長)$/)) has["地方首長経験"] = true;
    if (anyToken(/(県議|市議|町議|村議|区議|都議|府議|道議)(長|会議員)?$/)) has["地方議員経験"] = true;
    // 官僚（中央省庁の職員・幹部。政治任用の閣僚級庁長官は除く）
    if (tokens.some(function (t) {
      if (isMinisterToken(t)) return false;
      return /(財務省|経産省|総務省|外務省|農水省|国交省|通産省|建設省|厚労省|大蔵省|法務省|文科省|郵政省|自治省|防衛省|環境省|内閣府|内閣官房|金融庁|警察庁|消防庁|公正取引委員会|会計検査院|人事院).*職員$/.test(t) ||
        /事務次官$/.test(t) || /審議官$/.test(t) ||
        /庁(長官|課長|部長|次長)$/.test(t) ||
        /(省|庁).*(局長|部長|課長|参事官|企画官)$/.test(t) ||
        /大使館.*書記官$/.test(t);
    })) has["官僚経験"] = true;
    // 地方行政（副知事・副市長・自治体職員・自治体幹部）
    if (tokens.some(function (t) {
      if (/(副知事|副市長)$/.test(t)) return true;
      if (/婦人の会/.test(t)) return false;
      if (/(道|県|市|町|村|自治体)(非常勤|臨時)?職員$/.test(t)) return true;
      if (/(県|市|町|村).*(総務部長|部長|課長)$/.test(t) && !/党/.test(t)) return true;
      return false;
    })) has["地方行政経験"] = true;
    if (anyToken(/(社員|会社長|社長|取締役|会社役員|執行役員|銀行員|総研研究員|会社会長|会社常務|銀行.*支店長)$/))
      has["民間経験"] = true;
    if (anyToken(/(議員秘書|政治家秘書)$/)) has["議員秘書経験"] = true;
    if (anyToken(/弁護士/)) has["弁護士"] = true;
    if (anyToken(/医師/)) has["医師"] = true;
    if (anyToken(/教授/)) has["教授"] = true;
    if (anyToken(/記者|アナウンサー|キャスター|リポーター|新聞社員|編集局|新聞.*(編集|政治部)|編集委員/))
      has["報道経験"] = true;
    if (anyToken(/歌手|俳優|女優|タレント|選手|プロレス/)) has["芸能・スポーツ経験"] = true;
    if (anyToken(/労組|労連|総連|自治労|労働組合|^連合/)) has["労働組合経験"] = true;
    SPECIALTY_RULES.forEach(function (rule) {
      var matched = tokens.some(function (t) {
        if (/秘書官$/.test(t)) return false; // 外相秘書官などは専門分野に数えない
        return rule[1].test(t);
      });
      if (matched) has[rule[0]] = true;
    });
    var order = ["首相経験", "閣僚経験", "副大臣・政務官等経験", "党役員経験",
      "地方首長経験", "地方議員経験", "官僚経験", "地方行政経験", "民間経験",
      "議員秘書経験", "弁護士", "医師", "教授", "報道経験", "芸能・スポーツ経験",
      "労働組合経験"]
      .concat(SPECIALTY_RULES.map(function (r) { return r[0]; }));
    return order.filter(function (label) { return has[label]; });
  }

  // 内閣の構成サマリー（事実の集計のみ。点数化せず、選挙結果にも影響しない）。
  // lineup: [{post, name|member, ...}]（兼任者は1人として数える）
  // lookup: (entry) -> {age, house:"衆"|"参", tags:[...], profileKnown:bool} | null
  //   age が数値でない人は平均年齢の分母から除く。profileKnown が false の人は
  //   閣僚経験・初入閣の判定対象から除く（判定できない項目は数えない）。
  // 性別はデータにないため集計しない。
  function cabinetSummary(lineup, lookup) {
    var people = uniqueMinisters(lineup).filter(function (e) {
      return e && (e.name || e.member);
    });
    var summary = {
      posts: (lineup || []).length,
      people: people.length,
      houseMembers: 0,
      senateMembers: 0,
      averageAge: null,
      ageKnown: 0,
      ministerExperienced: 0,
      firstTimeCabinet: 0,
      experienceJudged: 0,
      localChiefExperienced: 0,
      partyExecutiveExperienced: 0
    };
    var ageSum = 0;
    people.forEach(function (e) {
      var info = lookup ? lookup(e) : null;
      if (!info) return;
      if (info.house === "参" || info.house === "senate") summary.senateMembers++;
      else if (info.house === "衆" || info.house === "house") summary.houseMembers++;
      if (typeof info.age === "number" && isFinite(info.age)) {
        ageSum += info.age;
        summary.ageKnown++;
      }
      if (info.profileKnown) {
        summary.experienceJudged++;
        var tags = info.tags || [];
        if (tags.indexOf("閣僚経験") >= 0) summary.ministerExperienced++;
        else summary.firstTimeCabinet++;
        if (tags.indexOf("地方首長経験") >= 0) summary.localChiefExperienced++;
        if (tags.indexOf("党役員経験") >= 0) summary.partyExecutiveExperienced++;
      }
    });
    if (summary.ageKnown > 0) summary.averageAge = ageSum / summary.ageKnown;
    return summary;
  }

  /**
   * 首班指名選挙の計算。
   * houseTally / senateTally: {groupId: 議席数}
   * votes: {groupId: 投票先候補者名}（第1回投票）
   * runoffVotes: {groupId: 投票先候補者名}（決選投票。省略時は第1回と同じで、
   *   脱落候補へ投票した政党は棄権として扱う）
   * 過半数は衆議院233・参議院122。過半数に届かなければ上位2名の決選投票で
   * 相対多数により決める。両院で結果が異なれば憲法の規定により衆議院の議決が優先する。
   * 戻り値: {house: {round1, runoff, winner, decisiveRound},
   *          senate: 同様, winner, nominatingParties}
   * nominatingParties は、衆議院の決定的な投票で勝者を指名した政党（組閣の母体）。
   */
  function pmElection(houseTally, senateTally, votes, runoffVotes) {
    function count(tally, voteMap, allowed) {
      var totals = {};
      Object.keys(tally || {}).forEach(function (g) {
        var cand = voteMap && voteMap[g];
        if (!cand || !(tally[g] > 0)) return;
        if (allowed && allowed.indexOf(cand) < 0) return; // 脱落候補への投票は棄権
        totals[cand] = (totals[cand] || 0) + tally[g];
      });
      return totals;
    }
    // 候補者ごとの得票を投票政党別に分解する（グラフ表示用）。
    // 戻り値: {candidate: {total, byParty:{groupId:票数}}, abstain:{total,byParty}}
    function breakdown(tally, voteMap, allowed) {
      var out = {};
      Object.keys(tally || {}).forEach(function (g) {
        if (!(tally[g] > 0)) return;
        var cand = voteMap && voteMap[g];
        var key = cand && (!allowed || allowed.indexOf(cand) >= 0) ? cand : "棄権";
        if (!out[key]) out[key] = { total: 0, byParty: {} };
        out[key].total += tally[g];
        out[key].byParty[g] = (out[key].byParty[g] || 0) + tally[g];
      });
      return out;
    }
    function topTwo(totals) {
      return Object.keys(totals).sort(function (a, b) { return totals[b] - totals[a]; }).slice(0, 2);
    }
    function runHouse(tally, majority) {
      var round1 = count(tally, votes, null);
      var breakdown1 = breakdown(tally, votes, null);
      var ranked = topTwo(round1);
      if (ranked.length && round1[ranked[0]] >= majority) {
        return { round1: round1, runoff: null, breakdown1: breakdown1,
                 runoffBreakdown: null, winner: ranked[0], decisiveRound: 1 };
      }
      if (ranked.length < 2) {
        return { round1: round1, runoff: null, breakdown1: breakdown1,
                 runoffBreakdown: null, winner: ranked[0] || null, decisiveRound: 1 };
      }
      var runoffMap = {};
      Object.keys(tally || {}).forEach(function (g) {
        runoffMap[g] = (runoffVotes && runoffVotes[g]) || (votes && votes[g]);
      });
      var runoff = count(tally, runoffMap, ranked);
      var winner = (runoff[ranked[0]] || 0) >= (runoff[ranked[1]] || 0) ? ranked[0] : ranked[1];
      return { round1: round1, runoff: runoff, breakdown1: breakdown1,
               runoffBreakdown: breakdown(tally, runoffMap, ranked),
               winner: winner, decisiveRound: 2, finalists: ranked };
    }
    var house = runHouse(houseTally, 233);
    var senate = runHouse(senateTally, 122);
    var winner = house.winner; // 衆議院の優越
    var decisiveVotes = {};
    Object.keys(houseTally || {}).forEach(function (g) {
      decisiveVotes[g] = house.decisiveRound === 2
        ? ((runoffVotes && runoffVotes[g]) || (votes && votes[g]))
        : (votes && votes[g]);
    });
    var nominatingParties = Object.keys(houseTally || {}).filter(function (g) {
      return houseTally[g] > 0 && decisiveVotes && decisiveVotes[g] === winner;
    });
    return { house: house, senate: senate, winner: winner, nominatingParties: nominatingParties };
  }

  /**
   * state: {
   *   supportFactors: {groupId: 変化率}  // 1.0 = 基準（史実）
   *   withdrawn: {candidateId: true}      // 小選挙区の不出馬（全政党分）
   *   placement: {candidateId: districtId} // 入れ替え・移動後の配置（省略時は史実の選挙区）
   *   partyOverrides: {candidateId: partyCode} // 所属政党の変更
   *   extraCandidates: [{id,name,party,status,districtId,dual,prBlock,prRank}]
   *                                        // 新規擁立（dual=trueで比例重複にも追加）
   *   prDisabled: {candidateId: true}     // 比例名簿の無効化（小選挙区出馬とは別）
   *   prRanks: {"blockId|partyCode": {candidateId: 順位}}
   *                                        // 比例名簿順位の上書き。同順位可。
   *                                        // キーが存在する名簿では、指定のない
   *                                        // 候補者は史実順位（新規擁立は prRank）を使う
   *   prOrder: {"blockId|partyCode": [candidateId,...]}
   *                                        // 名簿内の並び順。同順位・同惜敗率時の
   *                                        // 決定的なタイブレークに使う。
   *                                        // prRanks がない旧形式設定では、並び順の
   *                                        // 位置（1始まり）を順位として扱い、
   *                                        // 従来の挙動をそのまま再現する
   *   cabinetLineup: 解散前の内閣布陣。選挙結果には影響しないため無視される
   *                                        // （旧形式設定との互換のため受け付けるだけ）
   * }
   * data: {constituencies, proportionalLists, blocks, profiles}
   */
  function simulate(data, state) {
    state = state || {};
    var factors = state.supportFactors || {};
    var withdrawn = state.withdrawn || {};
    var placement = state.placement || {};
    var partyOverrides = state.partyOverrides || {};
    var extraCandidates = state.extraCandidates || [];
    var prDisabled = state.prDisabled || {};
    var prOrder = state.prOrder || {};
    var prRanks = state.prRanks || {};
    var profiles = data.profiles || {};
    // 内閣布陣（state.cabinetLineup）は選挙結果に影響しない。
    // 布陣への評価は支持率変化率（supportFactors）で利用者が表現する。

    function factor(party) {
      var g = PARTY_TO_GROUP[party] || "shoha";
      return typeof factors[g] === "number" ? factors[g] : 1.0;
    }

    var blockById = {};
    data.blocks.forEach(function (b) { blockById[b.id] = b; });

    // 候補者の史実の選挙区と、選挙区×政党の基礎票
    var candById = {};
    var partyBase = {}; // districtId -> party -> 基礎票
    data.constituencies.forEach(function (d) {
      partyBase[d.districtId] = {};
      d.candidates.forEach(function (c) {
        candById[c.id] = { candidate: c, homeDistrict: d };
        var corr = correction(c, profiles[c.id]);
        var base = c.baseSupport / corr;
        // 同一政党が複数いる場合は最大の基礎票を採用
        if (!partyBase[d.districtId][c.party] || base > partyBase[d.districtId][c.party]) {
          partyBase[d.districtId][c.party] = base;
        }
      });
    });

    // 新規擁立候補を登録（史実候補と同じ扱い。基礎票は政党基礎票/ブロック得票率から推計）
    var districtById = {};
    data.constituencies.forEach(function (d) { districtById[d.districtId] = d; });
    extraCandidates.forEach(function (c) {
      var home = districtById[c.districtId];
      if (!home || candById[c.id]) return;
      candById[c.id] = {
        candidate: {
          id: c.id, name: c.name, party: c.party, partyName: c.partyName || c.party,
          status: c.status || "新", baseSupport: 0, dual: !!c.dual,
          proportionalBlock: home.proportionalBlock, isExtra: true, smd: !c.prOnly
        },
        homeDistrict: home
      };
    });
    function effCandidate(c) {
      var party = partyOverrides[c.id];
      if (!party || party === c.party) return c;
      var copy = {};
      Object.keys(c).forEach(function (k) { copy[k] = c[k]; });
      copy.party = party;
      copy.originalParty = c.party;
      return copy;
    }

    // 配置後の選挙区ごとに候補者を集める
    var districtCands = {};
    data.constituencies.forEach(function (d) { districtCands[d.districtId] = []; });
    Object.keys(candById).forEach(function (id) {
      if (withdrawn[id]) return;
      if (candById[id].candidate.smd === false) return; // 比例単独の新規擁立
      var entry = candById[id];
      var districtId = placement[id] || entry.homeDistrict.districtId;
      if (!districtCands[districtId]) districtCands[districtId] = [];
      districtCands[districtId].push(effCandidate(entry.candidate));
    });

    // 小選挙区の予測得票率と勝者
    var districtResults = [];
    var candResult = {}; // id -> {share, districtId, won, sekihairitsu}
    data.constituencies.forEach(function (d) {
      var rows = (districtCands[d.districtId] || []).map(function (c) {
        var base = partyBase[d.districtId][c.party];
        if (typeof base !== "number") {
          var blk = blockById[d.proportionalBlock];
          base = blk && blk.baseShares[c.party] ? blk.baseShares[c.party] : 1.0;
        }
        var share = base * correction(c, profiles[c.id]) * factor(c.party);
        return { candidate: c, share: share };
      });
      rows.sort(function (a, b) { return b.share - a.share; });
      var winnerShare = rows.length ? rows[0].share : 0;
      rows.forEach(function (r, i) {
        candResult[r.candidate.id] = {
          share: r.share,
          districtId: d.districtId,
          won: i === 0,
          sekihairitsu: winnerShare > 0 ? (r.share / winnerShare) * 100 : 0
        };
      });
      districtResults.push({
        district: d,
        rows: rows,
        winner: rows.length ? rows[0].candidate : null
      });
    });

    // 比例: ブロックごとにドント方式で政党議席を決め、名簿順（同順位は惜敗率順）で当選者を決める
    var blockResults = [];
    var prWinners = {}; // candidateId -> {block, party}
    data.blocks.forEach(function (b) {
      var lists = {};
      Object.keys(data.proportionalLists[b.id] || {}).forEach(function (party) {
        lists[party] = data.proportionalLists[b.id][party].slice();
      });
      extraCandidates.forEach(function (c) {
        if (!c.dual && !c.prOnly) return;
        var blockId = c.prBlock || (districtById[c.districtId] || {}).proportionalBlock;
        if (blockId !== b.id) return;
        var party = partyOverrides[c.id] || c.party;
        (lists[party] = lists[party] || []).push({
          name: c.name, rank: typeof c.prRank === "number" ? c.prRank : 999,
          candidateId: c.id, dual: !!c.dual, status: c.status || "新", isExtra: true
        });
      });
      var partyVotes = {};
      Object.keys(lists).forEach(function (party) {
        var share = b.baseShares[party] || 0;
        partyVotes[party] = share * factor(party);
      });
      // 当選可能な名簿候補（小選挙区当選者・惜敗率10%未満の重複候補・
      // 無効化された候補を除く）を先に確定する。その人数が政党ごとの
      // 獲得議席の上限になる。
      var eligibleByParty = {};
      Object.keys(lists).forEach(function (party) {
        var key = b.id + "|" + party;
        var order = prOrder[key];
        var hasRanks = Object.prototype.hasOwnProperty.call(prRanks, key);
        var rankOverrides = hasRanks ? (prRanks[key] || {}) : null;
        // 実効順位: prRanks の指定があればそれ、なければ史実順位。
        // prRanks がなく prOrder だけがある旧形式設定では、並び順の位置を
        // 順位として扱い従来の挙動を再現する（未掲載者はその後ろ）。
        function effRank(e) {
          if (rankOverrides) {
            var r = rankOverrides[e.candidateId];
            if (typeof r === "number" && isFinite(r)) return Math.max(1, Math.floor(r));
            return e.rank;
          }
          if (order) {
            var i = order.indexOf(e.candidateId);
            return i >= 0 ? i + 1 : order.length + e.rank;
          }
          return e.rank;
        }
        var eligible = lists[party].filter(function (e) {
          if (prDisabled[e.candidateId]) return false;
          if (e.dual && withdrawn[e.candidateId]) return false;
          var cr = candResult[e.candidateId];
          if (e.dual) {
            if (!cr) return false;          // 撤退等で小選挙区に出ていない
            if (cr.won) return false;       // 小選挙区当選者は比例対象外
            if (cr.sekihairitsu < 10) return false; // 惜敗率10%未満は対象外
          }
          return true;
        }).map(function (e) {
          // 元データを書き換えないよう複製し、実効順位と惜敗率を持たせる。
          // 惜敗率は小選挙区得票率÷当選者得票率（得票数比と同値）。
          // 比例単独候補には惜敗率がないため 0 とする。
          var copy = {};
          Object.keys(e).forEach(function (k) { copy[k] = e[k]; });
          copy.effRank = effRank(e);
          copy.sekihairitsu = e.dual && candResult[e.candidateId]
            ? candResult[e.candidateId].sekihairitsu : 0;
          copy._origIndex = lists[party].indexOf(e);
          copy._orderIndex = order ? order.indexOf(e.candidateId) : -1;
          return copy;
        });
        // 当選順: 名簿順位の昇順 → 同順位内は惜敗率の高い順
        // （実際の制度どおり）→ 同惜敗率は名簿内の並び順（prOrder、
        // なければ史実名簿の並び順）。比例単独候補は惜敗率0として扱うため、
        // 同順位の重複候補（惜敗率10%以上）より後になり、比例単独同士では
        // 名簿内の並び順で決まる。
        eligible.sort(function (a, b2) {
          if (a.effRank !== b2.effRank) return a.effRank - b2.effRank;
          if (a.sekihairitsu !== b2.sekihairitsu) return b2.sekihairitsu - a.sekihairitsu;
          var oa = a._orderIndex >= 0 ? a._orderIndex : 1e9 + a._origIndex;
          var ob = b2._orderIndex >= 0 ? b2._orderIndex : 1e9 + b2._origIndex;
          if (oa !== ob) return oa - ob;
          return a._origIndex - b2._origIndex;
        });
        eligibleByParty[party] = eligible;
      });
      // ドント方式（名簿候補者数を上限とする）。上限に達した政党は
      // 以後の配分から除外され、あふれた議席は他党へ再配分される。
      // 全党合計の当選可能候補者数が定数に満たない場合のみ欠員が出る。
      var seats = {};
      Object.keys(partyVotes).forEach(function (p) { seats[p] = 0; });
      for (var s = 0; s < b.seats; s++) {
        var best = null, bestVal = -1;
        Object.keys(partyVotes).forEach(function (p) {
          if (seats[p] >= eligibleByParty[p].length) return; // 名簿上限に達した政党は除外
          var v = partyVotes[p] / (seats[p] + 1);
          if (v > bestVal) { bestVal = v; best = p; }
        });
        if (best === null || bestVal <= 0) break;
        seats[best]++;
      }
      // 名簿から当選者を確定（配分議席数は上限以内なので当選者数と一致する）
      var partyResults = {};
      Object.keys(lists).forEach(function (party) {
        var eligible = eligibleByParty[party];
        var winners = eligible.slice(0, seats[party] || 0);
        winners.forEach(function (e) {
          prWinners[e.candidateId] = { block: b.id, party: party, entry: e };
        });
        partyResults[party] = {
          votesShare: partyVotes[party],
          seats: seats[party] || 0,
          winners: winners,
          eligible: eligible,
          cap: eligible.length
        };
      });
      blockResults.push({ block: b, partyResults: partyResults });
    });

    // 議席集計（表示10区分）
    var tally = {};
    DISPLAY_GROUPS.forEach(function (g) { tally[g.id] = { smd: 0, pr: 0, total: 0 }; });
    districtResults.forEach(function (r) {
      if (r.winner) tally[PARTY_TO_GROUP[r.winner.party] || "shoha"].smd++;
    });
    Object.keys(prWinners).forEach(function (id) {
      tally[PARTY_TO_GROUP[prWinners[id].party] || "shoha"].pr++;
    });
    DISPLAY_GROUPS.forEach(function (g) { tally[g.id].total = tally[g.id].smd + tally[g.id].pr; });

    return {
      districtResults: districtResults,
      blockResults: blockResults,
      candResult: candResult,
      prWinners: prWinners,
      tally: tally
    };
  }

  var api = {
    DISPLAY_GROUPS: DISPLAY_GROUPS,
    PARTY_TO_GROUP: PARTY_TO_GROUP,
    HISTORICAL_CABINET: HISTORICAL_CABINET,
    HISTORICAL_MINISTER_COUNT: HISTORICAL_MINISTER_COUNT,
    ministerKey: ministerKey,
    uniqueMinisters: uniqueMinisters,
    splitCabinetPost: splitCabinetPost,
    expandCabinetPosts: expandCabinetPosts,
    cabinetPostRank: cabinetPostRank,
    sortCabinetPosts: sortCabinetPosts,
    FORMATION_DEFAULT_POSTS: FORMATION_DEFAULT_POSTS,
    formationDefaultCabinet: formationDefaultCabinet,
    correction: correction,
    traitTags: traitTags,
    cabinetSummary: cabinetSummary,
    pmElection: pmElection,
    PM_COALITION_DEFAULTS: PM_COALITION_DEFAULTS,
    simulate: simulate
  };
  global.SimEngine = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
