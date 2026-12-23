#!/usr/bin/env python3
"""2017年衆院選（第48回）データ生成スクリプト。

原料（公開パッケージ外に保管）:
  ~/workspace/2017-election-game/work/asahi2017/group1-4.json
    朝日新聞2017年総選挙アーカイブの候補者一覧（小選挙区A01-A47、
    比例O01-O11）と比例開票（kaihyo/O01-O11）からの抽出。
  ~/workspace/2017-election-game/work/asahi2017/senate2016.json / senate2013.json
    朝日新聞2016年・2013年参院選アーカイブからの当選者プロフィール抽出（任意）。
  ~/workspace/2012-election-game/work/hr96-26.csv
    小選挙区候補者の得票数・得票率（2017年行）。

生成物: data/ 配下の8JSON（2012年版と同じスキーマ、ファイル名は2017）。
使い方: python3 scripts/build_2017_data.py
その後 python3 scripts/build_data.py で js/data.js を再生成する。
"""
import csv
import json
import pathlib
import re
import statistics

ROOT = pathlib.Path(__file__).resolve().parent.parent
WORK = ROOT.parent / "2017-election-game" / "work" / "asahi2017"
HR_CSV = ROOT.parent / "2012-election-game" / "work" / "hr96-26.csv"
OUT = ROOT / "data"

# 都道府県: (名前, ローマ字, 比例ブロックID)
PREFECTURES = [
    ("北海道", "hokkaido", "hokkaido"), ("青森", "aomori", "tohoku"),
    ("岩手", "iwate", "tohoku"), ("宮城", "miyagi", "tohoku"),
    ("秋田", "akita", "tohoku"), ("山形", "yamagata", "tohoku"),
    ("福島", "fukushima", "tohoku"), ("茨城", "ibaraki", "north-kanto"),
    ("栃木", "tochigi", "north-kanto"), ("群馬", "gunma", "north-kanto"),
    ("埼玉", "saitama", "north-kanto"), ("千葉", "chiba", "south-kanto"),
    ("東京", "tokyo", "tokyo"), ("神奈川", "kanagawa", "south-kanto"),
    ("新潟", "niigata", "hokuriku-shinetsu"), ("富山", "toyama", "hokuriku-shinetsu"),
    ("石川", "ishikawa", "hokuriku-shinetsu"), ("福井", "fukui", "hokuriku-shinetsu"),
    ("山梨", "yamanashi", "south-kanto"), ("長野", "nagano", "hokuriku-shinetsu"),
    ("岐阜", "gifu", "tokai"), ("静岡", "shizuoka", "tokai"),
    ("愛知", "aichi", "tokai"), ("三重", "mie", "tokai"),
    ("滋賀", "shiga", "kinki"), ("京都", "kyoto", "kinki"),
    ("大阪", "osaka", "kinki"), ("兵庫", "hyogo", "kinki"),
    ("奈良", "nara", "kinki"), ("和歌山", "wakayama", "kinki"),
    ("鳥取", "tottori", "chugoku"), ("島根", "shimane", "chugoku"),
    ("岡山", "okayama", "chugoku"), ("広島", "hiroshima", "chugoku"),
    ("山口", "yamaguchi", "chugoku"), ("徳島", "tokushima", "shikoku"),
    ("香川", "kagawa", "shikoku"), ("愛媛", "ehime", "shikoku"),
    ("高知", "kochi", "shikoku"), ("福岡", "fukuoka", "kyushu"),
    ("佐賀", "saga", "kyushu"), ("長崎", "nagasaki", "kyushu"),
    ("熊本", "kumamoto", "kyushu"), ("大分", "oita", "kyushu"),
    ("宮崎", "miyazaki", "kyushu"), ("鹿児島", "kagoshima", "kyushu"),
    ("沖縄", "okinawa", "kyushu"),
]
PREF = {name: (romaji, block) for name, romaji, block in PREFECTURES}
PREF_ORDER = {name: i for i, (name, _, _) in enumerate(PREFECTURES)}

BLOCKS = [
    ("hokkaido", "北海道", 8), ("tohoku", "東北", 13),
    ("north-kanto", "北関東", 19), ("south-kanto", "南関東", 22),
    ("tokyo", "東京", 17), ("hokuriku-shinetsu", "北陸信越", 11),
    ("tokai", "東海", 21), ("kinki", "近畿", 28),
    ("chugoku", "中国", 11), ("shikoku", "四国", 6), ("kyushu", "九州", 20),
]
BLOCK_ID = {name: bid for bid, name, _ in BLOCKS}
BLOCK_NAME = {bid: name for bid, name, _ in BLOCKS}

SMD_PARTY = {  # 朝日略称 -> (コード, 正式名)
    "自民": ("ldp", "自由民主党"), "立憲": ("cdp", "立憲民主党"),
    "希望": ("kibou", "希望の党"), "公明": ("komei", "公明党"),
    "共産": ("jcp", "日本共産党"), "維新": ("ishin", "日本維新の会"),
    "社民": ("sdp", "社会民主党"), "諸派": ("other", "諸派"),
    "無所": ("ind", "無所属"),
}
PR_PARTY = {  # 正式名 -> コード
    "自由民主党": "ldp", "立憲民主党": "cdp", "希望の党": "kibou",
    "公明党": "komei", "日本共産党": "jcp", "日本維新の会": "ishin",
    "社会民主党": "sdp", "新党大地": "daichi", "幸福実現党": "hrp",
    "日本のこころ": "kokoro", "支持政党なし": "shiji",
}

LOCAL_KEYWORDS = [
    "衆院議員秘書", "参院議員秘書", "議員秘書", "参院議員", "松下政経塾",
    "市議", "町議", "村議", "区議", "県議", "府議", "都議", "道議",
    "市長", "町長", "村長", "区長", "知事", "副知事",
]


def local_tags(career):
    if not career:
        return []
    return [k for k in LOCAL_KEYWORDS if k in career]


def norm(name):
    return re.sub(r"[\s　]", "", name or "")


def load_groups():
    smd, pr, results = [], [], []
    for n in range(1, 5):
        d = json.loads((WORK / f"group{n}.json").read_text())
        smd += d["smd"]
        pr += d["pr"]
        results += d["prResults"]
    return smd, pr, results


def main():
    smd_raw, pr_raw, pr_results = load_groups()
    assert len(smd_raw) == 936, len(smd_raw)
    assert len(pr_raw) == 855, len(pr_raw)
    assert len(pr_results) == 11

    # 小選挙区得票（hr96-26.csv 2017年行）
    votes = {}
    with open(HR_CSV, encoding="utf-8-sig") as f:
        for r in csv.DictReader(f):
            if r["year"] == "2017":
                votes[(r["pref"], int(r["kun"]), norm(r["j_name"]))] = r
    assert len(votes) == 936

    # 比例開票結果: (ブロック名, 氏名) -> {rank, sekihairitsu, elected, partyName}
    pr_result_by_name = {}
    for blk in pr_results:
        for party in blk["parties"]:
            for c in party["candidates"]:
                pr_result_by_name[(blk["block"], norm(c["name"]))] = {
                    "rank": c["rank"], "sekihairitsu": c.get("sekihairitsu"),
                    "elected": bool(c.get("elected")), "partyName": party["partyName"],
                }

    # 比例名簿の重複候補: 氏名 -> 名簿情報（小選挙区候補との紐付け用）
    pr_by_name = {}
    for c in pr_raw:
        pr_by_name.setdefault(norm(c["name"]), []).append(c)

    # ---- 小選挙区 ----
    districts = {}
    for c in smd_raw:
        key = (c["prefecture"], c["district"])
        districts.setdefault(key, []).append(c)
    assert len(districts) == 289, len(districts)

    constituencies = []
    profiles = {}
    cand_id_by_name_district = {}
    smd_winner_names = set()
    for (pref, num) in sorted(districts, key=lambda k: (PREF_ORDER[k[0]], k[1])):
        romaji, block_id = PREF[pref]
        district_id = f"{romaji}-{num}"
        district_name = f"{pref}第{num}区"
        rows = []
        for c in districts[(pref, num)]:
            # hr96-26.csv側で氏名が入れ替わっている3組（政党・惜敗率で確認済み）
            swap = {("東京", 15, "秋元司"): "柿沢未途", ("東京", 15, "柿沢未途"): "秋元司",
                    ("滋賀", 2, "田島一成"): "対月慈照", ("滋賀", 2, "対月慈照"): "田島一成",
                    ("東京", 8, "斎藤郁真"): "長内史子", ("東京", 8, "長内史子"): "斎藤郁真"}
            v = votes[(pref, num, norm(swap.get((pref, num, c["name"]), c["name"])))]
            rows.append((c, int(v["vote"]), float(v["voteshare"])))
        rows.sort(key=lambda t: -t[1])
        winner_name = norm(rows[0][0]["name"])
        smd_winner_names.add((pref, num, winner_name))
        candidates = []
        for i, (c, vote, share) in enumerate(rows, 1):
            cid = f"{district_id}-{i}"
            cand_id_by_name_district[(pref, num, norm(c["name"]))] = cid
            code, party_name = SMD_PARTY[c["partyShort"]]
            # 諸派の重複候補は比例名簿の正式政党で補正する
            if code == "other" and c.get("dual"):
                for entry in pr_by_name.get(norm(c["name"]), []):
                    if entry.get("dualDistrict"):
                        party_name = entry["partyName"]
                        code = PR_PARTY[party_name]
                        break
            is_winner = norm(c["name"]) == winner_name
            pr_res = pr_result_by_name.get((BLOCK_NAME[block_id], norm(c["name"])))
            if is_winner:
                result = "smd"
            elif pr_res and pr_res["elected"]:
                result = "prRevival"
            else:
                result = "lost"
            candidates.append({
                "id": cid, "name": c["name"], "party": code,
                "partyName": party_name, "status": c["status"],
                "baseSupport": share, "dual": bool(c.get("dual")),
                "votes": vote, "proportionalBlock": block_id,
                "historicalResult": result,
                "previousSmdWins": c.get("winsBefore") or 0,
                "age": c.get("age"),
            })
            profiles[cid] = {
                "candidateId": cid, "name": c["name"],
                "reading": c.get("reading") or "", "age": c.get("age"),
                "party": code, "partyName": party_name, "status": c["status"],
                "districtName": district_name, "proportionalBlock": block_id,
                "dual": bool(c.get("dual")),
                "houseWinsSince1996": c.get("winsBefore") or 0,
                "previousSmdWins": c.get("winsBefore") or 0,
                "career": c.get("career") or "",
                "localExperience": local_tags(c.get("career") or ""),
                "education": c.get("education") or "",
                "recommendation": c.get("recommendation") or "",
                # 当選回数は2017年当選分を含む表示（2012年版と同じ）
                "houseWins": (c.get("winsBefore") or 0) + (1 if result != "lost" else 0),
                "policy": None,
                "source": "朝日新聞 2017年総選挙 候補者一覧",
            }
        constituencies.append({
            "districtId": district_id, "districtName": district_name,
            "prefecture": pref, "number": num, "proportionalBlock": block_id,
            "source": "朝日新聞2017年総選挙 候補者一覧（小選挙区）／得票はhr96-26.csv",
            "candidates": candidates,
        })

    # ---- 比例名簿 ----
    # 重複候補の小選挙区ID解決: dualDistrict（例「静岡1区」）または氏名で引く
    def resolve_dual(entry):
        dd = entry.get("dualDistrict") or ""
        m = re.match(r"^(.+?)(\d+)区$", dd)
        if m:
            cid = cand_id_by_name_district.get(
                (m.group(1), int(m.group(2)), norm(entry["name"])))
            if cid:
                return cid
        hits = [cid for (p, n, nm), cid in cand_id_by_name_district.items()
                if nm == norm(entry["name"])]
        return hits[0] if len(hits) == 1 else None

    pr_lists = {bid: {} for bid, _, _ in BLOCKS}
    pr_only_count = 0
    for c in sorted(pr_raw, key=lambda x: (BLOCK_ID[x["block"]], x["partyName"], x["rank"])):
        block_id = BLOCK_ID[c["block"]]
        code = PR_PARTY[c["partyName"]]
        dual = bool(c.get("dualDistrict"))
        if dual:
            cid = resolve_dual(c)
            assert cid, f"dual unresolved: {c}"
        else:
            pr_only_count += 1
            cid = f"pr-{block_id}-{code}-{c['rank']}"
            # 同順位の比例単独が複数いる場合に備えて一意化
            base, k = cid, 2
            while cid in profiles:
                cid = f"{base}-{k}"
                k += 1
            pr_res = pr_result_by_name.get((c["block"], norm(c["name"])))
            elected = bool(pr_res and pr_res["elected"])
            profiles[cid] = {
                "candidateId": cid, "name": c["name"],
                "reading": c.get("reading") or "", "age": c.get("age"),
                "party": code, "partyName": c["partyName"], "status": c["status"],
                "districtName": f"比例{BLOCK_NAME[block_id]}ブロック",
                "proportionalBlock": block_id, "dual": False,
                "houseWinsSince1996": c.get("winsBefore") or 0,
                "previousSmdWins": c.get("winsBefore") or 0,
                "career": c.get("career") or "",
                "localExperience": local_tags(c.get("career") or ""),
                "education": c.get("education") or "",
                "recommendation": c.get("recommendation") or "",
                "houseWins": (c.get("winsBefore") or 0) + (1 if elected else 0),
                "policy": None,
                "source": "朝日新聞 2017年総選挙 候補者一覧（比例）",
            }
        pr_res = pr_result_by_name.get((c["block"], norm(c["name"])))
        entry = {
            "name": c["name"], "rank": c["rank"], "candidateId": cid,
            "dual": dual, "status": c["status"],
            "filedSekihairitsu": (str(pr_res["sekihairitsu"])
                                  if pr_res and pr_res.get("sekihairitsu") is not None
                                  else None),
        }
        if dual:
            prof = profiles[cid]
            entry["districtName"] = prof["districtName"]
            entry["historicalResult"] = (
                "smd" if any(cand["id"] == cid and cand["historicalResult"] == "smd"
                             for d in constituencies for cand in d["candidates"])
                else "prRevival" if pr_res and pr_res["elected"] else "lost")
        pr_lists[block_id].setdefault(code, []).append(entry)
    assert pr_only_count == 244, pr_only_count
    assert len(profiles) == 1180, len(profiles)

    # ---- 比例ブロック ----
    blocks = []
    national_pr_votes = {}
    for bid, name, seats in BLOCKS:
        res = next(r for r in pr_results if r["block"] == name)
        assert res["seats"] == seats, (name, res["seats"], seats)
        parties, base_shares, total = {}, {}, 0
        for p in res["parties"]:
            code = PR_PARTY[p["partyName"]]
            parties[code] = {"partyName": p["partyName"], "votes": p["votes"],
                             "share": p["share"], "seats": p["seats"]}
            base_shares[code] = p["share"]
            total += p["votes"]
            national_pr_votes[code] = national_pr_votes.get(code, 0) + p["votes"]
        blocks.append({"id": bid, "name": name, "seats": seats,
                       "totalVotes": total, "parties": parties,
                       "baseShares": base_shares})

    # ---- 支持率 ----
    total_pr = sum(national_pr_votes.values())
    actual_share = {code: round(v / total_pr * 100, 3)
                    for code, v in national_pr_votes.items()}
    # NHK政治意識月例調査 2017年10月7〜9日
    reference = {"ldp": 31.2, "kibou": 4.8, "cdp": 4.4, "komei": 3.8,
                 "jcp": 2.7, "ishin": 1.3, "sdp": 0.5}
    support = {
        "title": "2017年衆院選 政党支持率とスライダー基準値",
        "note": "基準支持率はNHK政治意識月例調査（2017年10月7〜9日）。"
                "スライダーの基準点（増減ゼロ）は史実比例得票率に校正し、"
                "スライダーは基準支持率からの変化率で得票率を動かす（2012年版と同じ方式）。",
        "displayGroups": {"ldp": "自民党", "cdp": "立憲民主党", "kibou": "希望の党",
                          "komei": "公明党", "jcp": "共産党", "ishin": "日本維新の会",
                          "sdp": "社民党", "daichi": "新党大地", "hrp": "諸派",
                          "kokoro": "諸派", "shiji": "諸派", "other": "諸派",
                          "ind": "無所属"},
        "partyNames": {"ldp": "自由民主党", "cdp": "立憲民主党", "kibou": "希望の党",
                       "komei": "公明党", "jcp": "日本共産党", "ishin": "日本維新の会",
                       "sdp": "社会民主党", "daichi": "新党大地", "hrp": "幸福実現党",
                       "kokoro": "日本のこころ", "shiji": "支持政党なし",
                       "other": "諸派（その他）", "ind": "無所属"},
        "polls": [{
            "id": "nhk-2017-10-07-09-support", "org": "NHK", "kind": "support",
            "dates": "2017-10-07/2017-10-09",
            "values": {**reference, "minshin": 1.6, "kokoro": 0.0},
            "noParty": 39.1, "undecided": 10.0,
            "note": "民進党1.6%・日本のこころ0.0%。新党大地・幸福実現党・支持政党なしは未公表のため、"
                    "スライダー基準値は史実比例得票率で代替する。無所属は小選挙区無所属得票率7.79%で代替。",
            "source": "NHK政治意識月例調査（2017年10月）",
        }],
        "actualPrVoteShare": actual_share,
        "recommendedBaseline": {
            "kind": "calibrated_actual_pr_share",
            "description": "スライダーの基準点（増減ゼロ）では実際の比例得票率を使い、史実の議席配分を再現する。"
                           "支持率スライダーを動かした場合は、基準支持率からの変化率を実際の得票率に掛ける。",
            "values": actual_share,
            "sliderReferenceSupport": {
                "description": "NHK政治意識月例調査 2017年10月7〜9日の政党支持率（%）。"
                               "支持なし39.1%、不明10.0%。",
                "values": reference, "noParty": 39.1,
            },
            "calibrationFactorFromSupport": {
                code: round(actual_share[code] / reference[code], 4)
                for code in reference if reference[code] > 0
            },
        },
    }

    # ---- 解散前衆院議員（472人 = 現職候補450 + 引退・不出馬22） ----
    house = []
    for d in constituencies:
        for cand in d["candidates"]:
            if cand["status"] == "前":
                house.append({
                    "name": cand["name"], "party": cand["partyName"],
                    "caucus": cand["partyName"], "electionType": "smd",
                    "constituency": d["districtName"],
                    "proportionalBlock": f"{BLOCK_NAME[d['proportionalBlock']]}ブロック",
                    "dualConstituencyAsListed": None, "ranIn2017": True,
                    "candidateId2017": cand["id"],
                    "candidateName2017": cand["name"],
                    "candidateParty2017": cand["partyName"],
                    "matchNote": None,
                    "note": "所属は2017年出馬政党で表示（解散直前の民進党分裂のため）",
                })
    for bid, lists in pr_lists.items():
        for code, entries in lists.items():
            for e in entries:
                if not e["dual"] and e["status"] == "前":
                    prof = profiles[e["candidateId"]]
                    house.append({
                        "name": e["name"], "party": prof["partyName"],
                        "caucus": prof["partyName"], "electionType": "pr",
                        "constituency": f"比例{BLOCK_NAME[bid]}ブロック",
                        "proportionalBlock": f"{BLOCK_NAME[bid]}ブロック",
                        "dualConstituencyAsListed": None, "ranIn2017": True,
                        "candidateId2017": e["candidateId"],
                        "candidateName2017": e["name"],
                        "candidateParty2017": prof["partyName"],
                        "matchNote": None,
                        "note": "所属は2017年出馬政党で表示（解散直前の民進党分裂のため）",
                    })
    # 引退・不出馬22名（第48回総選挙 引退・不出馬一覧）
    retirees = [
        ("佐田玄一郎", "自由民主党", "群馬第1区"), ("丹羽雄哉", "自由民主党", "茨城第6区"),
        ("北村茂男", "自由民主党", "石川第3区"), ("金子一義", "自由民主党", "岐阜第4区"),
        ("谷垣禎一", "自由民主党", "京都第5区"), ("平沼赳夫", "自由民主党", "岡山第3区"),
        ("高村正彦", "自由民主党", "山口第1区"), ("保岡興治", "自由民主党", "鹿児島第1区"),
        ("赤枝恒雄", "自由民主党", "比例東京ブロック"),
        ("横路孝弘", "民進党", "北海道第1区"), ("黄川田徹", "民進党", "岩手第3区"),
        ("大畠章宏", "民進党", "茨城第5区"), ("水戸将史", "民進党", "比例南関東ブロック"),
        ("鈴木克昌", "民進党", "比例東海ブロック"), ("川端達夫", "民進党", "比例近畿ブロック"),
        ("高木義明", "民進党", "比例九州ブロック"),
        ("漆原良夫", "公明党", "比例北陸信越ブロック"),
        ("樋口尚也", "公明党", "比例近畿ブロック"),
        ("武藤貴也", "無所属", "滋賀第4区"), ("中川俊直", "無所属", "広島第4区"),
        ("亀井静香", "無所属", "広島第6区"), ("上西小百合", "無所属", "比例近畿ブロック"),
    ]
    for name, party, constituency in retirees:
        house.append({
            "name": name, "party": party, "caucus": party,
            "electionType": "pr" if constituency.startswith("比例") else "smd",
            "constituency": constituency, "proportionalBlock": None,
            "dualConstituencyAsListed": None, "ranIn2017": False,
            "candidateId2017": None, "candidateName2017": None,
            "candidateParty2017": None, "matchNote": None,
            "note": "2017年総選挙に引退・不出馬",
        })
    assert len(house) == 472, len(house)

    # ---- 参院議員（242人。解散時点は欠員1で241人、竹内真二が2017-10-13繰上） ----
    senate = build_senate_members()
    assert len(senate) == 242, len(senate)
    senate_profiles = build_senate_profiles(senate)

    OUT.mkdir(parents=True, exist_ok=True)
    outputs = {
        "constituencies2017.json": constituencies,
        "proportionalLists2017.json": pr_lists,
        "blocks2017.json": blocks,
        "candidateProfiles2017.json": profiles,
        "partySupport2017.json": support,
        "houseMembersPreDissolution2017.json": house,
        "senateMembers2017.json": senate,
        "senateProfiles2017.json": senate_profiles,
    }
    for fname, data in outputs.items():
        (OUT / fname).write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n")
        print(fname, len(data))

    # 能力値校正用の経験スコア分布（engine.jsのrawAbilityScoreと同じ定義）
    raws = []
    for m in house:
        prof = profiles.get(m["candidateId2017"]) if m["candidateId2017"] else None
        raws.append(raw_score_house(prof))
    for m in senate:
        prof = senate_profiles.get(m["id"], {})
        raws.append(raw_score_senate(prof))
    print(f"ability calibration: n={len(raws)} meanRaw={statistics.mean(raws):.6f} "
          f"sdRaw={statistics.pstdev(raws):.6f}")


def career_tier(career):
    c = career or ""
    if re.search(r"(首相|総理)", c):
        return 14
    if re.search(r"(大臣|長官)", c):
        return 10
    if re.search(r"(委員長|党代表|代表・|幹事長|政調会長)", c):
        return 7
    if re.search(r"(副大臣|政務官|知事|市長|教授)", c):
        return 5
    if "秘書" in c:
        return 1
    return 0


def raw_score_house(prof):
    if not prof:
        return 10 + 5 * 1.6  # 不出馬現職は当選5回で代替（engineと同じ）
    score = 10 if prof["status"] == "前" else 6 if prof["status"] == "元" else 0
    score += min(prof.get("houseWins") or 0, 12) * 1.6
    score += min(len(prof.get("localExperience") or []), 3) * 1.5
    if prof.get("recommendation"):
        score += 1
    score += career_tier(prof.get("career"))
    return score


def raw_score_senate(prof):
    wins = prof.get("senateWins")
    if not isinstance(wins, (int, float)):
        wins = 1
    score = 10 + min(wins, 12) * 1.6
    score += min(len(prof.get("localExperience") or []), 3) * 1.5
    if prof.get("recommendation"):
        score += 1
    score += career_tier(prof.get("career"))
    return score


# 参院議員リスト: 2016年当選121人（任期2022年まで）+ 2013年当選121人（任期2019年まで）。
# 所属は2017年9月時点。長沢広明（2017-09-26辞職）の繰上竹内真二（2017-10-13）を含め242人。
# 形式: (氏名, 政党, 選挙区) 選挙区が「比例」なら比例区。
SENATE_2016 = [
    ("蓮舫", "民進党", "東京都"), ("中川雅治", "自由民主党", "東京都"),
    ("竹谷とし子", "公明党", "東京都"), ("山添拓", "日本共産党", "東京都"),
    ("朝日健太郎", "自由民主党", "東京都"), ("小川敏夫", "民進党", "東京都"),
    ("三原じゅん子", "自由民主党", "神奈川県"), ("三浦信祐", "公明党", "神奈川県"),
    ("真山勇一", "民進党", "神奈川県"), ("中西健治", "無所属", "神奈川県"),
    ("藤川政人", "自由民主党", "愛知県"), ("斎藤嘉隆", "民進党", "愛知県"),
    ("里見隆治", "公明党", "愛知県"), ("伊藤孝恵", "民進党", "愛知県"),
    ("松川るい", "自由民主党", "大阪府"), ("浅田均", "日本維新の会", "大阪府"),
    ("石川博崇", "公明党", "大阪府"), ("高木佳保里", "日本維新の会", "大阪府"),
    ("長谷川岳", "自由民主党", "北海道"), ("徳永エリ", "民進党", "北海道"),
    ("鉢呂吉雄", "民進党", "北海道"),
    ("猪口邦子", "自由民主党", "千葉県"), ("元榮太一郎", "自由民主党", "千葉県"),
    ("小西洋之", "民進党", "千葉県"),
    ("関口昌一", "自由民主党", "埼玉県"), ("大野元裕", "民進党", "埼玉県"),
    ("西田実仁", "公明党", "埼玉県"),
    ("末松信介", "自由民主党", "兵庫県"), ("伊藤孝江", "公明党", "兵庫県"),
    ("片山大介", "日本維新の会", "兵庫県"),
    ("古賀之士", "民進党", "福岡県"), ("大家敏志", "自由民主党", "福岡県"),
    ("高瀬弘美", "公明党", "福岡県"),
    ("岡田広", "自由民主党", "茨城県"), ("郡司彰", "民進党", "茨城県"),
    ("岩井茂樹", "自由民主党", "静岡県"), ("平山佐知子", "民進党", "静岡県"),
    ("二之湯智", "自由民主党", "京都府"), ("福山哲郎", "民進党", "京都府"),
    ("宮澤洋一", "自由民主党", "広島県"), ("柳田稔", "民進党", "広島県"),
    ("田名部匡代", "民進党", "青森県"), ("木戸口英司", "無所属", "岩手県"),
    ("桜井充", "民進党", "宮城県"), ("石井浩郎", "自由民主党", "秋田県"),
    ("舟山康江", "無所属", "山形県"), ("増子輝彦", "民進党", "福島県"),
    ("上野通子", "自由民主党", "栃木県"), ("中曽根弘文", "自由民主党", "群馬県"),
    ("宮沢由佳", "民進党", "山梨県"), ("森裕子", "無所属", "新潟県"),
    ("野上浩太郎", "自由民主党", "富山県"), ("岡田直樹", "自由民主党", "石川県"),
    ("山崎正昭", "自由民主党", "福井県"), ("杉尾秀哉", "民進党", "長野県"),
    ("渡辺猛之", "自由民主党", "岐阜県"), ("芝博一", "民進党", "三重県"),
    ("小鑓隆史", "自由民主党", "滋賀県"), ("佐藤啓", "自由民主党", "奈良県"),
    ("鶴保庸介", "自由民主党", "和歌山県"), ("青木一彦", "自由民主党", "鳥取県・島根県"),
    ("小野田紀美", "自由民主党", "岡山県"), ("江島潔", "自由民主党", "山口県"),
    ("磯﨑仁彦", "自由民主党", "香川県"), ("山本順三", "自由民主党", "愛媛県"),
    ("中西祐介", "自由民主党", "徳島県・高知県"), ("福岡資麿", "自由民主党", "佐賀県"),
    ("金子原二郎", "自由民主党", "長崎県"), ("松村祥史", "自由民主党", "熊本県"),
    ("足立信也", "民進党", "大分県"), ("松下新平", "自由民主党", "宮崎県"),
    ("野村哲郎", "自由民主党", "鹿児島県"), ("伊波洋一", "無所属", "沖縄県"),
    ("徳茂雅之", "自由民主党", "比例"), ("小林正夫", "民進党", "比例"),
    ("青山繁晴", "自由民主党", "比例"), ("竹内真二", "公明党", "比例"),
    ("片山さつき", "自由民主党", "比例"), ("市田忠義", "日本共産党", "比例"),
    ("濱口誠", "民進党", "比例"), ("片山虎之助", "日本維新の会", "比例"),
    ("中西哲", "自由民主党", "比例"), ("今井絵理子", "自由民主党", "比例"),
    ("矢田稚子", "民進党", "比例"), ("秋野公造", "公明党", "比例"),
    ("足立敏之", "自由民主党", "比例"), ("田村智子", "日本共産党", "比例"),
    ("有田芳生", "民進党", "比例"), ("山谷えり子", "自由民主党", "比例"),
    ("渡辺喜美", "日本維新の会", "比例"), ("横山信一", "公明党", "比例"),
    ("藤木眞也", "自由民主党", "比例"), ("川合孝典", "民進党", "比例"),
    ("自見英子", "自由民主党", "比例"), ("進藤金日子", "自由民主党", "比例"),
    ("大門実紀史", "日本共産党", "比例"), ("難波奨二", "民進党", "比例"),
    ("熊野正士", "公明党", "比例"), ("髙階恵美子", "自由民主党", "比例"),
    ("石井苗子", "日本維新の会", "比例"), ("江崎孝", "民進党", "比例"),
    ("山田宏", "自由民主党", "比例"), ("藤井基之", "自由民主党", "比例"),
    ("福島瑞穂", "社会民主党", "比例"), ("谷合正明", "公明党", "比例"),
    ("岩渕友", "日本共産党", "比例"), ("那谷屋正義", "民進党", "比例"),
    ("阿達雅志", "自由民主党", "比例"), ("宇都隆史", "自由民主党", "比例"),
    ("石橋通宏", "民進党", "比例"), ("石井章", "日本維新の会", "比例"),
    ("浜田昌良", "公明党", "比例"), ("小川克巳", "自由民主党", "比例"),
    ("武田良介", "日本共産党", "比例"), ("宮島喜文", "自由民主党", "比例"),
    ("藤末健三", "民進党", "比例"), ("水落敏栄", "自由民主党", "比例"),
    ("宮崎勝", "公明党", "比例"), ("白眞勲", "民進党", "比例"),
    ("青木愛", "自由党", "比例"), ("園田修光", "自由民主党", "比例"),
]
SENATE_2013 = [
    ("丸川珠代", "自由民主党", "東京都"), ("山口那津男", "公明党", "東京都"),
    ("吉良佳子", "日本共産党", "東京都"), ("山本太郎", "自由党", "東京都"),
    ("武見敬三", "自由民主党", "東京都"),
    ("島村大", "自由民主党", "神奈川県"), ("松沢成文", "希望の党", "神奈川県"),
    ("佐々木さやか", "公明党", "神奈川県"), ("牧山弘恵", "民進党", "神奈川県"),
    ("東徹", "日本維新の会", "大阪府"), ("柳本卓治", "自由民主党", "大阪府"),
    ("杉久武", "公明党", "大阪府"), ("辰巳孝太郎", "日本共産党", "大阪府"),
    ("石井準一", "自由民主党", "千葉県"), ("豊田俊郎", "自由民主党", "千葉県"),
    ("長浜博行", "民進党", "千葉県"),
    ("古川俊治", "自由民主党", "埼玉県"), ("矢倉克夫", "公明党", "埼玉県"),
    ("行田邦子", "希望の党", "埼玉県"),
    ("酒井庸行", "自由民主党", "愛知県"), ("大塚耕平", "民進党", "愛知県"),
    ("薬師寺道代", "無所属", "愛知県"),
    ("伊達忠一", "自由民主党", "北海道"), ("小川勝也", "民進党", "北海道"),
    ("愛知治郎", "自由民主党", "宮城県"), ("和田政宗", "自由民主党", "宮城県"),
    ("上月良祐", "自由民主党", "茨城県"), ("藤田幸久", "民進党", "茨城県"),
    ("塚田一郎", "自由民主党", "新潟県"), ("風間直樹", "民進党", "新潟県"),
    ("吉田博美", "自由民主党", "長野県"), ("羽田雄一郎", "民進党", "長野県"),
    ("牧野京夫", "自由民主党", "静岡県"), ("榛葉賀津也", "民進党", "静岡県"),
    ("西田昌司", "自由民主党", "京都府"), ("倉林明子", "日本共産党", "京都府"),
    ("鴻池祥肇", "自由民主党", "兵庫県"), ("清水貴之", "日本維新の会", "兵庫県"),
    ("溝手顕正", "自由民主党", "広島県"), ("森本真治", "民進党", "広島県"),
    ("松山政司", "自由民主党", "福岡県"), ("野田国義", "民進党", "福岡県"),
    ("滝沢求", "自由民主党", "青森県"), ("平野達男", "自由民主党", "岩手県"),
    ("中泉松司", "自由民主党", "秋田県"), ("大沼瑞穂", "自由民主党", "山形県"),
    ("森まさこ", "自由民主党", "福島県"), ("高橋克法", "自由民主党", "栃木県"),
    ("山本一太", "自由民主党", "群馬県"), ("森屋宏", "自由民主党", "山梨県"),
    ("堂故茂", "自由民主党", "富山県"), ("山田修路", "自由民主党", "石川県"),
    ("滝波宏文", "自由民主党", "福井県"), ("大野泰正", "自由民主党", "岐阜県"),
    ("吉川有美", "自由民主党", "三重県"), ("二之湯武史", "自由民主党", "滋賀県"),
    ("堀井巌", "自由民主党", "奈良県"), ("世耕弘成", "自由民主党", "和歌山県"),
    ("舞立昇治", "自由民主党", "鳥取県"), ("島田三郎", "自由民主党", "島根県"),
    ("石井正弘", "自由民主党", "岡山県"), ("林芳正", "自由民主党", "山口県"),
    ("三木亨", "自由民主党", "徳島県"), ("三宅伸吾", "自由民主党", "香川県"),
    ("井原巧", "自由民主党", "愛媛県"), ("高野光二郎", "自由民主党", "高知県"),
    ("山下雄平", "自由民主党", "佐賀県"), ("古賀友一郎", "自由民主党", "長崎県"),
    ("馬場成志", "自由民主党", "熊本県"), ("礒崎陽輔", "自由民主党", "大分県"),
    ("長峯誠", "自由民主党", "宮崎県"), ("尾辻秀久", "自由民主党", "鹿児島県"),
    ("糸数慶子", "沖縄社会大衆党", "沖縄県"),
    ("柘植芳文", "自由民主党", "比例"), ("山田俊男", "自由民主党", "比例"),
    ("山本香苗", "公明党", "比例"), ("礒崎哲史", "民進党", "比例"),
    ("アントニオ猪木", "無所属", "比例"), ("佐藤正久", "自由民主党", "比例"),
    ("小池晃", "日本共産党", "比例"), ("川田龍平", "無所属", "比例"),
    ("石井みどり", "自由民主党", "比例"), ("平木大作", "公明党", "比例"),
    ("橋本聖子", "自由民主党", "比例"), ("浜野喜史", "民進党", "比例"),
    ("中山恭子", "希望の党", "比例"), ("羽生田俊", "自由民主党", "比例"),
    ("佐藤信秋", "自由民主党", "比例"), ("山下芳生", "日本共産党", "比例"),
    ("河野義博", "公明党", "比例"), ("相原久美子", "民進党", "比例"),
    ("山口和之", "無所属", "比例"), ("赤池誠章", "自由民主党", "比例"),
    ("儀間光男", "日本維新の会", "比例"), ("山東昭子", "自由民主党", "比例"),
    ("山本博司", "公明党", "比例"), ("衛藤晟一", "自由民主党", "比例"),
    ("大島九州男", "民進党", "比例"), ("紙智子", "日本共産党", "比例"),
    ("石田昌宏", "自由民主党", "比例"), ("藤巻健史", "無所属", "比例"),
    ("渡辺美知太郎", "無所属", "比例"), ("有村治子", "自由民主党", "比例"),
    ("若松謙維", "公明党", "比例"), ("神本美恵子", "民進党", "比例"),
    ("宮本周司", "自由民主党", "比例"), ("丸山和也", "自由民主党", "比例"),
    ("井上哲士", "日本共産党", "比例"), ("中野正志", "日本のこころ", "比例"),
    ("魚住裕一郎", "公明党", "比例"), ("又市征治", "社会民主党", "比例"),
    ("北村経夫", "自由民主党", "比例"), ("吉川沙織", "民進党", "比例"),
    ("井上義行", "無所属", "比例"), ("渡邉美樹", "自由民主党", "比例"),
    ("木村義雄", "無所属", "比例"), ("新妻秀規", "公明党", "比例"),
    ("室井邦彦", "日本維新の会", "比例"), ("仁比聡平", "日本共産党", "比例"),
    ("太田房江", "自由民主党", "比例"), ("石上俊雄", "民進党", "比例"),
]

PARTY_CODE = {
    "自由民主党": "ldp", "民進党": "kibou", "希望の党": "kibou",
    "公明党": "komei", "日本共産党": "jcp", "日本維新の会": "ishin",
    "社会民主党": "sdp", "沖縄社会大衆党": "sdp", "自由党": "other",
    "日本のこころ": "kokoro", "無所属": "ind",
}
GROUP_NAME = {
    "自由民主党": "自由民主党・こころ", "民進党": "民進党・新緑風会",
    "希望の党": "民進党・新緑風会", "公明党": "公明党",
    "日本共産党": "日本共産党", "日本維新の会": "日本維新の会",
    "社会民主党": "希望の会（自由・社民）", "沖縄社会大衆党": "沖縄の風",
    "自由党": "希望の会（自由・社民）", "日本のこころ": "自由民主党・こころ",
    "無所属": "無所属",
}


def build_senate_members():
    members = []
    for year, term_end, rows in ((2016, 2022, SENATE_2016), (2013, 2019, SENATE_2013)):
        assert len(rows) == 121, (year, len(rows))
        for name, party, constituency in rows:
            is_pr = constituency == "比例"
            members.append({
                "id": f"senate-{len(members) + 1:03d}", "name": name,
                "group": GROUP_NAME[party], "party": party,
                "partyCode": PARTY_CODE[party],
                "constituency": "比例代表" if is_pr else f"{constituency}選挙区",
                "prefecture": None if is_pr else constituency,
                "constituencyType": "proportional" if is_pr else "district",
                "termEndYear": term_end, "termEndDate": None,
                "note": ("長沢広明の辞職（2017-09-26）に伴い2017-10-13繰上当選。"
                         "解散時点では欠員" if name == "竹内真二" else ""),
            })
    return members


# 名寄せエイリアス: 表示名 -> 朝日一覧・抽出原料での別表記
# 森まさこは朝日2013一覧では「森雅子」表記。礒崎陽輔は正しい漢字が「礒崎」で、
# 抽出原料（senate2013.json）には「磯崎陽輔」表記で入っている。
SENATE_NAME_ALIASES = {
    "森まさこ": ("森雅子",),
    "礒崎陽輔": ("磯崎陽輔",),
}
# 当選者抽出に含まれない議員の補完（朝日候補者詳細ページから）。
# 竹内真二は2016年比例で次点落選し、長沢広明の辞職に伴い2017-10-13に
# 繰上当選したため、2016年当選者121人の抽出に含まれない。
SENATE_PROFILE_SUPPLEMENT = {
    (2016, "竹内真二"): {
        "reading": "たけうちしんじ", "age": 52, "status": "新",
        "recommendation": "", "career": "公明新聞編集局次長兼政治部長",
        "education": "早大",
    },
}
# 補完・表記訂正した3人の注記と出典URL
SENATE_PROFILE_NOTES = {
    "竹内真二": ("2016年比例次点、2017-10-13繰上当選で初当選（当選回数1回）",
                 "https://www.asahi.com/senkyo/senkyo2016/carta/C000021VL.htm"),
    "森まさこ": ("当選回数は新顔1回・現職/元職2回の推計"
                 "（朝日2013一覧では「森雅子」表記）",
                 "http://www.asahi.com/senkyo/senkyo2013/carta/B00000CTA.htm"),
    "礒崎陽輔": ("当選回数は新顔1回・現職/元職2回の推計"
                 "（氏名の漢字は「礒崎」が正）",
                 "http://www.asahi.com/senkyo/senkyo2013/carta/B000011M7.htm"),
}


def build_senate_profiles(members):
    """朝日2016/2013参院選抽出（あれば）からプロフィールを生成する。
    抽出がない場合は氏名・選挙年のみの最小プロフィールとし、欠落を明記する。"""
    extracted = {}
    for fname, year in (("senate2016.json", 2016), ("senate2013.json", 2013)):
        path = WORK / fname
        if path.exists():
            for name, p in json.loads(path.read_text()).items():
                extracted[(year, norm(name))] = p
    for key, p in SENATE_PROFILE_SUPPLEMENT.items():
        extracted.setdefault(key, p)
    profiles = {}
    for m in members:
        year = 2016 if m["termEndYear"] == 2022 else 2013
        p = extracted.get((year, norm(m["name"])), {})
        if not p.get("career"):
            for alias in SENATE_NAME_ALIASES.get(m["name"], ()):
                p = extracted.get((year, norm(alias)), p)
                if p.get("career"):
                    break
        status = p.get("status")
        # 当選回数: 朝日一覧に回数がないため、新顔=1回、現職・元職は推計2回とする
        wins = 1 if status == "新" else 2 if status in ("前", "元") else None
        career = p.get("career") or ""
        profiles[m["id"]] = {
            "senateId": m["id"], "name": m["name"],
            "reading": p.get("reading") or None,
            "ageAtElection": p.get("age"), "electionYear": year,
            "partyShortAtElection": p.get("partyShort"),
            "recommendation": p.get("recommendation") or "",
            "constituencyText": m["constituency"],
            "statusAtElection": status, "senateWins": wins,
            "career": career or None, "education": p.get("education") or None,
            "birthplace": None, "localExperience": local_tags(career),
            "policy": None,
            "source": f"朝日新聞{year}参院選 候補者一覧" if p else "未取得（欠落）",
            "sourceUrl": SENATE_PROFILE_NOTES.get(m["name"], (None, None))[1],
            "note": (SENATE_PROFILE_NOTES[m["name"]][0]
                     if m["name"] in SENATE_PROFILE_NOTES
                     else "当選回数は新顔1回・現職/元職2回の推計" if wins
                     else "プロフィール未取得"),
        }
    return profiles


if __name__ == "__main__":
    main()
