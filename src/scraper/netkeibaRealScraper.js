// NETKEIBA リアルスクレイパー
import axios from "axios";
import * as cheerio from "cheerio";
import {
  generateRaceIds,
  generateYearRaceIds,
  generateWeekendRaceIds,
  parseRaceId,
  isValidRaceId
} from './raceIdGenerator.js';

const BASE_URL = "https://race.netkeiba.com";
const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36";

// 指定週の土日のレース一覧を取得
export async function fetchWeekendRaceList(weekOffset = 0) {
  const offsetText = weekOffset === 0 ? "今週" : weekOffset > 0 ? `${weekOffset}週後` : `${Math.abs(weekOffset)}週前`;
  console.log(`📅 NETKEIBAから${offsetText}の土日レース一覧を取得中...`);

  const today = new Date();
  const dayOfWeek = today.getDay(); // 0=日, 6=土

  // 基準となる土曜日を計算
  let baseSaturday;

  if (dayOfWeek === 0) {
    // 日曜日 → 昨日が土曜日
    baseSaturday = new Date(today.getTime() - 24 * 60 * 60 * 1000);
  } else if (dayOfWeek === 6) {
    // 土曜日 → 今日
    baseSaturday = new Date(today);
  } else {
    // 月〜金 → 次の土曜日
    const daysUntilSaturday = 6 - dayOfWeek;
    baseSaturday = new Date(today.getTime() + daysUntilSaturday * 24 * 60 * 60 * 1000);
  }

  // weekOffsetを適用
  const targetSaturday = new Date(baseSaturday.getTime() + weekOffset * 7 * 24 * 60 * 60 * 1000);
  const targetSunday = new Date(targetSaturday.getTime() + 24 * 60 * 60 * 1000);

  const dates = [
    getDateString(targetSaturday),
    getDateString(targetSunday)
  ];

  console.log(`📆 取得対象日: ${dates.join(', ')}`);

  const allRaces = [];

  for (const dateStr of dates) {
    try {
      const races = await fetchRacesByDate(dateStr);
      allRaces.push(...races);
    } catch (error) {
      console.error(`${dateStr}のレース取得エラー:`, error.message);
    }
  }

  console.log(`✅ 合計 ${allRaces.length}件のレースを取得`);
  return allRaces;
}

// 日付文字列を生成 (YYYYMMDD形式)
function getDateString(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}${month}${day}`;
}
// 指定日のレース一覧を取得（開催日程ページからスクレイピング）
async function fetchRacesByDate(dateStr) {
  try {
    console.log(`  ${dateStr}のレース一覧を取得中...`);

    // 開催日程ページ(AJAX): https://race.netkeiba.com/top/race_list_sub.html?kaisai_date=YYYYMMDD
    const url = `${BASE_URL}/top/race_list_sub.html?kaisai_date=${dateStr}`;
    const res = await axios.get(url, {
      headers: {
        "User-Agent": USER_AGENT,
        "X-Requested-With": "XMLHttpRequest"
      },
      timeout: 10000,
      responseType: "arraybuffer"
    });

    const iconv = await import("iconv-lite");
    // AJAXエンドポイント(race_list_sub.html)はUTF-8で返されるためUTF-8でデコード
    const html = iconv.default.decode(Buffer.from(res.data), "UTF-8");
    const $ = cheerio.load(html);

    const races = [];

    // レース一覧を抽出
    // 構造: .RaceList_Box -> .RaceList_DataList -> .RaceList_DataItem
    $(".RaceList_DataList").each((i, listEl) => {
      const $list = $(listEl);

      // 開催場名を取得 (例: 東京, 中山)
      // 親要素や兄弟要素から探す必要がある場合があるが、
      // ここではRaceList_DataListの中にレース情報が含まれている

      $list.find(".RaceList_DataItem").each((j, itemEl) => {
        try {
          const $item = $(itemEl);
          const $link = $item.find("a").first();
          const href = $link.attr("href");

          if (href && href.includes("race_id")) {
            const raceId = href.match(/race_id=(\d+)/)?.[1];

            if (raceId) {
              const raceNumText = $item.find(".Race_Num").text().trim(); // "1R"
              const raceNum = parseInt(raceNumText.replace("R", ""));

              const raceName = $item.find(".ItemTitle").text().trim();
              const raceData = $item.find(".RaceData").text().trim(); // "芝1600m" など

              // 開催場をIDから特定
              const venueName = extractVenueFromRaceId(raceId);

              races.push({
                raceId: raceId,
                raceName: raceName || `${venueName}${raceNum}R`,
                raceNumber: raceNum,
                date: dateStr,
                dateDisplay: formatDate(dateStr),
                venue: venueName,
                raceData: raceData,
                url: `${BASE_URL}/race/shutuba.html?race_id=${raceId}`,
                isReal: true
              });
            }
          }
        } catch (err) {
          console.error("レース項目解析エラー:", err.message);
        }
      });
    });

    // 開催場とレース番号でソート
    races.sort((a, b) => {
      if (a.venue !== b.venue) return a.venue.localeCompare(b.venue);
      return a.raceNumber - b.raceNumber;
    });

    console.log(`  ✅ ${dateStr}: ${races.length}件のレースを取得`);
    return races;

  } catch (error) {
    console.error(`${dateStr}取得エラー:`, error.message);
    return [];
  }
}

// race_idから開催場を抽出
function extractVenueFromRaceId(raceId) {
  // race_id形式: YYYYCCKKDDRR (CC:競馬場, KK:回, DD:日, RR:レース)
  // CC: 競馬場コード (01-10)
  const venueCode = raceId.substring(4, 6);
  const venueMap = {
    '01': '札幌', '02': '函館', '03': '福島', '04': '新潟',
    '05': '東京', '06': '中山', '07': '中京', '08': '京都',
    '09': '阪神', '10': '小倉'
  };
  return venueMap[venueCode] || '不明';
}

// 日付をフォーマット
function formatDate(dateStr) {
  const year = dateStr.substring(0, 4);
  const month = dateStr.substring(4, 6);
  const day = dateStr.substring(6, 8);
  const date = new Date(year, month - 1, day);
  const dayOfWeek = ['日', '月', '火', '水', '木', '金', '土'][date.getDay()];
  return `${year}年${month}月${day}日(${dayOfWeek})`;
}

// トップページから全レースを取得
export async function fetchAllRacesFromTop() {
  console.log("📅 NETKEIBAトップページから全レースを取得中...");

  try {
    const url = `${BASE_URL}/top/?rf=navi`;
    const res = await axios.get(url, {
      headers: { "User-Agent": USER_AGENT },
      timeout: 10000,
      responseType: "arraybuffer"
    });

    const iconv = await import("iconv-lite");
    const html = iconv.default.decode(Buffer.from(res.data), "EUC-JP");
    const $ = cheerio.load(html);

    const races = [];
    const raceIds = new Set();

    // race_idを含むすべてのリンクを抽出
    $("a[href*='race_id']").each((i, el) => {
      try {
        const href = $(el).attr("href");
        if (href && href.includes("race_id")) {
          const raceId = href.match(/race_id=(\d+)/)?.[1];

          if (raceId && !raceIds.has(raceId)) {
            raceIds.add(raceId);

            const raceName = $(el).text().trim() || `レース${raceId}`;
            const dateStr = raceId.substring(0, 8);

            races.push({
              raceId: raceId,
              raceName: raceName,
              date: dateStr,
              dateDisplay: formatDate(dateStr),
              venue: extractVenueFromRaceId(raceId),
              url: `${BASE_URL}/race/shutuba.html?race_id=${raceId}`
            });
          }
        }
      } catch (err) {
        // エラーは無視
      }
    });

    console.log(`✅ ${races.length}件のレースを取得`);
    return races;

  } catch (error) {
    console.error("❌ NETKEIBA取得エラー:", error.message);
    return [];
  }
}

// 今日の開催レース一覧を取得（後方互換性のため残す）
export async function fetchTodayRaceList() {
  return fetchAllRacesFromTop();
}

// 出馬表を取得（改善版 - EUC-JP対応）
export async function fetchShutubaTable(raceId) {
  console.log(`🐴 レースID ${raceId} の出馬表を取得中...`);

  try {
    const url = `${BASE_URL}/race/shutuba.html?race_id=${raceId}`;
    const res = await axios.get(url, {
      headers: {
        "User-Agent": USER_AGENT,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "ja,en-US;q=0.7,en;q=0.3"
      },
      timeout: 15000,
      responseType: "arraybuffer" // バイナリで取得
    });

    // EUC-JPをUTF-8にデコード
    const iconv = await import("iconv-lite");
    const html = iconv.default.decode(Buffer.from(res.data), "EUC-JP");
    const $ = cheerio.load(html);


    const horses = [];

    // レース情報を詳細に取得
    const raceInfo = {
      raceName: $(".RaceName").first().text().trim() ||
        $("h1.fntB").first().text().trim() ||
        "レース名不明",
      raceData: $(".RaceData01").first().text().trim() ||
        $(".RaceData").first().text().trim() || "",
      distance: "",
      surface: "",
      weather: $(".Weather").first().text().trim() ||
        $("span.Item01").first().text().trim() || "",
      condition: $(".Ground").first().text().trim() ||
        $("span.Item02").first().text().trim() || "",
      courseType: "",
      grade: "",
      prize: ""
    };

    // 距離と馬場を抽出（複数パターン対応）
    const raceDataText = raceInfo.raceData;
    const distanceMatch = raceDataText.match(/(\d+)m/) || raceDataText.match(/(\d{4})/);
    if (distanceMatch) raceInfo.distance = distanceMatch[1] + "m";

    // 馬場タイプ
    if (raceDataText.includes("芝") || raceDataText.includes("Turf")) {
      raceInfo.surface = "芝";
    } else if (raceDataText.includes("ダ") || raceDataText.includes("Dirt")) {
      raceInfo.surface = "ダート";
    } else if (raceDataText.includes("障")) {
      raceInfo.surface = "障害";
    }

    // コース種別（右・左・直線）
    if (raceDataText.includes("右")) raceInfo.courseType = "右";
    else if (raceDataText.includes("左")) raceInfo.courseType = "左";
    else if (raceDataText.includes("直線")) raceInfo.courseType = "直線";

    // グレード情報
    const gradeMatch = raceInfo.raceName.match(/(G[IVX]+|JpnI+|L)/);
    if (gradeMatch) raceInfo.grade = gradeMatch[1];

    // 出馬表を抽出（NETKEIBAの実際の構造に対応）
    $("tr.HorseList").each((i, el) => {
      try {
        const $row = $(el);
        const $cells = $row.find("td");

        if ($cells.length >= 10) {
          // 馬番（tr要素のid属性から取得: id="tr_15" → 馬番15）
          const rowId = $row.attr("id");
          const umaban = rowId ? rowId.replace("tr_", "") : "-";

          // 枠番（馬番から計算: 1-2→1枠, 3-4→2枠, ...）
          const umabanNum = parseInt(umaban);
          const wakuban = !isNaN(umabanNum) ? String(Math.ceil(umabanNum / 2)) : "-";

          // 馬名（3列目 - HorseInfoクラス内のリンク）
          const horseNameCell = $cells.eq(3);
          const horseName = horseNameCell.find(".HorseName a").first().text().trim();
          const horseId = horseNameCell.find(".HorseName a").first().attr("href")?.match(/horse\/(\d+)/)?.[1] || "";

          // 性齢（4列目）
          const barei = $cells.eq(4).text().trim();

          // 斤量（5列目）
          const kinryo = $cells.eq(5).text().trim();

          // 騎手（6列目）
          const jockeyCell = $cells.eq(6);
          const jockey = jockeyCell.find("a").first().text().trim() || jockeyCell.text().trim();
          const jockeyId = jockeyCell.find("a").first().attr("href")?.match(/jockey\/result\/recent\/(\d+)/)?.[1] || "";

          // 厩舎（7列目）
          const trainerCell = $cells.eq(7);
          const trainer = trainerCell.text().trim().replace(/\s+/g, '');
          const trainerId = trainerCell.find("a").first().attr("href")?.match(/trainer\/result\/recent\/(\d+)/)?.[1] || "";

          // 馬体重（8列目）
          const weight = $cells.eq(8).text().trim();

          // オッズ（9列目 - Popular クラス内のspan）
          const oddsCell = $cells.eq(9);
          let odds = oddsCell.find("span[id^='odds-']").text().trim();
          if (!odds || odds === "---.-" || odds === "---") odds = "-";

          // 人気（10列目 - Popular_Ninki クラス内のspan）
          const ninkiCell = $cells.eq(10);
          let ninki = ninkiCell.find("span[id^='ninki-']").text().trim();
          if (!ninki || ninki === "**") ninki = "-";

          const horseData = {
            枠番: wakuban || "-",
            馬番: umaban || "-",
            馬名: horseName || "不明",
            馬ID: horseId,
            性齢: barei || "-",
            斤量: kinryo || "-",
            騎手: jockey || "-",
            騎手ID: jockeyId,
            厩舎: trainer || "-",
            調教師ID: trainerId,
            馬体重: weight || "-",
            オッズ: odds,
            人気: ninki
          };

          // 有効なデータのみ追加
          if (horseData.馬名 && horseData.馬名 !== "不明" && horseData.馬名.length > 0) {
            horses.push(horseData);
          }
        }
      } catch (err) {
        console.error("行解析エラー:", err.message);
      }
    });

    console.log(`✅ ${horses.length}頭の出馬表を取得`);

    return {
      raceInfo: raceInfo,
      horses: horses
    };

  } catch (error) {
    console.error(`❌ 出馬表取得エラー (${raceId}):`, error.message);
    return {
      raceInfo: { raceName: "取得失敗", distance: "-", surface: "-" },
      horses: []
    };
  }
}

// オッズ情報を取得（単勝・複勝）
export async function fetchOdds(raceId) {
  console.log(`💰 レースID ${raceId} のオッズを取得中...`);

  try {
    const url = `${BASE_URL}/odds/index.html?race_id=${raceId}`;
    const res = await axios.get(url, {
      headers: {
        "User-Agent": USER_AGENT,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
      },
      timeout: 15000,
      responseType: "arraybuffer"
    });

    const iconv = await import("iconv-lite");
    const html = iconv.default.decode(Buffer.from(res.data), "EUC-JP");
    const $ = cheerio.load(html);

    const oddsData = [];

    // 単勝・複勝オッズテーブルを探す
    $("table.Odds_Table tbody tr, table tbody tr").each((i, el) => {
      try {
        const $row = $(el);
        const $cells = $row.find("td");

        if ($cells.length >= 3) {
          const umaban = $cells.eq(0).text().trim();
          const tanOdds = $cells.eq(1).text().trim();
          const fukuOdds = $cells.eq(2).text().trim();

          if (/^\d+$/.test(umaban)) {
            oddsData.push({
              馬番: umaban,
              単勝: tanOdds || "-",
              複勝: fukuOdds || "-"
            });
          }
        }
      } catch (err) {
        // エラーは無視
      }
    });

    console.log(`✅ ${oddsData.length}頭分のオッズを取得`);
    return oddsData;

  } catch (error) {
    console.error(`❌ オッズ取得エラー (${raceId}):`, error.message);
    return [];
  }
}

// レース結果を取得（改善版）
export async function fetchRaceResult(raceId) {
  console.log(`🏆 レースID ${raceId} の結果を取得中...`);

  try {
    const url = `${BASE_URL}/race/result.html?race_id=${raceId}`;
    const res = await axios.get(url, {
      headers: {
        "User-Agent": USER_AGENT,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
      },
      timeout: 15000,
      responseType: "arraybuffer"
    });

    const iconv = await import("iconv-lite");
    const html = iconv.default.decode(Buffer.from(res.data), "EUC-JP");
    const $ = cheerio.load(html);

    const results = [];

    // 複数のテーブルパターンに対応
    const tableSelectors = [
      ".Result_Table tbody tr",
      ".ResultTable tbody tr",
      "table.result_table tbody tr",
      ".RaceTableArea table tbody tr"
    ];

    for (const selector of tableSelectors) {
      $(selector).each((i, el) => {
        try {
          const $row = $(el);
          const $cells = $row.find("td");

          // ヘッダー行をスキップ
          if ($cells.length === 0 || $row.find("th").length > 0) return;

          if ($cells.length >= 8) {
            const result = {
              着順: $cells.eq(0).text().trim(),
              枠番: $cells.eq(1).text().trim(),
              馬番: $cells.eq(2).text().trim(),
              馬名: $cells.eq(3).find("a").first().text().trim() ||
                $cells.eq(3).text().trim().split(/\s+/)[0],
              性齢: $cells.eq(4).text().trim(),
              斤量: $cells.eq(5).text().trim(),
              騎手: $cells.eq(6).find("a").first().text().trim() ||
                $cells.eq(6).text().trim().split(/\s+/)[0],
              タイム: $cells.eq(7).text().trim(),
              着差: $cells.length > 8 ? $cells.eq(8).text().trim() : "-",
              人気: $cells.length > 9 ? $cells.eq(9).text().trim() : "-",
              単勝オッズ: $cells.length > 10 ? $cells.eq(10).text().trim() : "-",
              通過順位: $cells.length > 11 ? $cells.eq(11).text().trim() : "-",
              上がり3F: $cells.length > 12 ? $cells.eq(12).text().trim() : "-"
            };

            // 有効なデータのみ追加
            if (result.馬名 && result.馬名.length > 0 && !/^[\d\s]+$/.test(result.馬名)) {
              results.push(result);
            }
          }
        } catch (err) {
          console.error("結果行解析エラー:", err.message);
        }
      });

      if (results.length > 0) break; // データが取得できたらループ終了
    }

    console.log(`✅ ${results.length}件の結果を取得`);
    return results;

  } catch (error) {
    console.error(`❌ 結果取得エラー (${raceId}):`, error.message);
    return [];
  }
}

// 馬の詳細情報を取得
export async function fetchHorseDetail(horseId) {
  console.log(`🐴 馬ID ${horseId} の詳細情報を取得中...`);

  try {
    const url = `${BASE_URL}/horse/${horseId}/`;
    const res = await axios.get(url, {
      headers: {
        "User-Agent": USER_AGENT,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
      },
      timeout: 15000,
      responseType: "arraybuffer"
    });

    const iconv = await import("iconv-lite");
    const html = iconv.default.decode(Buffer.from(res.data), "EUC-JP");
    const $ = cheerio.load(html);

    const horseInfo = {
      馬名: $(".horse_title h1").text().trim() || "不明",
      性別: "",
      年齢: "",
      毛色: "",
      調教師: "",
      馬主: "",
      生産者: "",
      産地: "",
      父: "",
      母: "",
      母父: "",
      獲得賞金: "",
      通算成績: ""
    };

    // プロフィール情報を抽出
    $(".db_prof_table tr").each((i, el) => {
      const $row = $(el);
      const label = $row.find("th").text().trim();
      const value = $row.find("td").text().trim();

      if (label.includes("性齢")) horseInfo.性別 = value.charAt(0);
      if (label.includes("毛色")) horseInfo.毛色 = value;
      if (label.includes("調教師")) horseInfo.調教師 = value;
      if (label.includes("馬主")) horseInfo.馬主 = value;
      if (label.includes("生産者")) horseInfo.生産者 = value;
      if (label.includes("産地")) horseInfo.産地 = value;
      if (label.includes("父")) horseInfo.父 = value;
      if (label.includes("母")) horseInfo.母 = value;
      if (label.includes("母父")) horseInfo.母父 = value;
    });

    // 成績情報
    const recordText = $(".db_head_race .txt_01").text().trim();
    if (recordText) horseInfo.通算成績 = recordText;

    console.log(`✅ 馬情報を取得: ${horseInfo.馬名}`);
    return horseInfo;

  } catch (error) {
    console.error(`❌ 馬詳細取得エラー (${horseId}):`, error.message);
    return null;
  }
}

// 騎手情報を取得
export async function fetchJockeyDetail(jockeyId) {
  console.log(`👤 騎手ID ${jockeyId} の詳細情報を取得中...`);

  try {
    const url = `${BASE_URL}/jockey/${jockeyId}/`;
    const res = await axios.get(url, {
      headers: {
        "User-Agent": USER_AGENT,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
      },
      timeout: 15000,
      responseType: "arraybuffer"
    });

    const iconv = await import("iconv-lite");
    const html = iconv.default.decode(Buffer.from(res.data), "EUC-JP");
    const $ = cheerio.load(html);

    const jockeyInfo = {
      騎手名: $(".db_head_name h1").text().trim() || "不明",
      所属: "",
      生年月日: "",
      通算成績: "",
      本年成績: "",
      勝率: "",
      連対率: "",
      複勝率: ""
    };

    // プロフィール情報を抽出
    $(".db_prof_table tr").each((i, el) => {
      const $row = $(el);
      const label = $row.find("th").text().trim();
      const value = $row.find("td").text().trim();

      if (label.includes("所属")) jockeyInfo.所属 = value;
      if (label.includes("生年月日")) jockeyInfo.生年月日 = value;
    });

    // 成績情報
    const statsText = $(".db_head_race").text().trim();
    if (statsText) jockeyInfo.通算成績 = statsText;

    console.log(`✅ 騎手情報を取得: ${jockeyInfo.騎手名}`);
    return jockeyInfo;

  } catch (error) {
    console.error(`❌ 騎手詳細取得エラー (${jockeyId}):`, error.message);
    return null;
  }
}

// レースの払戻金を取得
export async function fetchPayback(raceId) {
  console.log(`💴 レースID ${raceId} の払戻金を取得中...`);

  try {
    const url = `${BASE_URL}/race/result.html?race_id=${raceId}`;
    const res = await axios.get(url, {
      headers: {
        "User-Agent": USER_AGENT,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
      },
      timeout: 15000,
      responseType: "arraybuffer"
    });

    const iconv = await import("iconv-lite");
    const html = iconv.default.decode(Buffer.from(res.data), "EUC-JP");
    const $ = cheerio.load(html);

    const payback = {
      単勝: [],
      複勝: [],
      枠連: [],
      馬連: [],
      ワイド: [],
      馬単: [],
      三連複: [],
      三連単: []
    };

    // 払戻テーブルを探す
    $(".pay_block, .Payout_Detail_Table").each((i, el) => {
      const $block = $(el);
      const type = $block.find(".pay_name, th").first().text().trim();

      $block.find("tr").each((j, row) => {
        const $row = $(row);
        const $cells = $row.find("td");

        if ($cells.length >= 2) {
          const combination = $cells.eq(0).text().trim();
          const amount = $cells.eq(1).text().trim();
          const popularity = $cells.length > 2 ? $cells.eq(2).text().trim() : "-";

          const paybackItem = {
            組合せ: combination,
            払戻金: amount,
            人気: popularity
          };

          if (type.includes("単勝")) payback.単勝.push(paybackItem);
          else if (type.includes("複勝")) payback.複勝.push(paybackItem);
          else if (type.includes("枠連")) payback.枠連.push(paybackItem);
          else if (type.includes("馬連")) payback.馬連.push(paybackItem);
          else if (type.includes("ワイド")) payback.ワイド.push(paybackItem);
          else if (type.includes("馬単")) payback.馬単.push(paybackItem);
          else if (type.includes("三連複")) payback.三連複.push(paybackItem);
          else if (type.includes("三連単")) payback.三連単.push(paybackItem);
        }
      });
    });

    console.log(`✅ 払戻金情報を取得`);
    return payback;

  } catch (error) {
    console.error(`❌ 払戻金取得エラー (${raceId}):`, error.message);
    return null;
  }
}



/**
 * 複数のレースIDから出馬表を一括取得
 * @param {string[]} raceIds - レースID配列
 * @param {object} options - オプション
 * @param {number} options.delay - リクエスト間隔（ミリ秒）
 * @param {number} options.maxRetries - 最大リトライ回数
 * @param {boolean} options.skipEmpty - 空のレースをスキップ
 * @returns {object[]} 出馬表データ配列
 */
export async function fetchMultipleShutubaTable(raceIds, options = {}) {
  const {
    delay = 1000,
    maxRetries = 2,
    skipEmpty = true
  } = options;

  console.log(`📊 ${raceIds.length}件のレースから出馬表を取得中...`);

  const results = [];
  let successCount = 0;
  let emptyCount = 0;
  let errorCount = 0;

  for (let i = 0; i < raceIds.length; i++) {
    const raceId = raceIds[i];
    const parsed = parseRaceId(raceId);

    let retries = 0;
    let success = false;

    while (retries <= maxRetries && !success) {
      try {
        const data = await fetchShutubaTable(raceId);

        if (data.horses.length > 0) {
          results.push({
            raceId: raceId,
            ...parsed,
            ...data
          });
          successCount++;
          success = true;

          if ((i + 1) % 10 === 0) {
            console.log(`  進捗: ${i + 1}/${raceIds.length} (成功:${successCount}, 空:${emptyCount}, エラー:${errorCount})`);
          }
        } else if (skipEmpty) {
          emptyCount++;
          success = true; // 空のレースはスキップ
        }

      } catch (error) {
        retries++;
        if (retries > maxRetries) {
          errorCount++;
          console.error(`  ✗ ${raceId} (${parsed.venueName} ${parsed.raceNumber}R): ${error.message}`);
        } else {
          await new Promise(resolve => setTimeout(resolve, delay * 2));
        }
      }
    }

    // レート制限対策
    if (i < raceIds.length - 1) {
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }

  console.log(`\n✅ 取得完了: 成功 ${successCount}件, 空 ${emptyCount}件, エラー ${errorCount}件`);

  return results;
}

/**
 * 指定期間のレースデータを一括取得
 * @param {object} options - オプション
 * @param {string} options.startDate - 開始日 (YYYYMMDD)
 * @param {string} options.endDate - 終了日 (YYYYMMDD)
 * @param {string[]} options.venueCodes - 競馬場コード配列
 * @param {number[]} options.kaiRange - 開催回数範囲 [min, max]
 * @param {number[]} options.dayRange - 開催日数範囲 [min, max]
 * @param {number[]} options.raceRange - レース番号範囲 [min, max]
 * @param {number} options.delay - リクエスト間隔（ミリ秒）
 * @returns {object[]} レースデータ配列
 */
export async function fetchRacesByPeriod(options = {}) {
  console.log("📅 指定期間のレースデータを取得中...");
  console.log(`  期間: ${options.startDate} ～ ${options.endDate || options.startDate}`);
  console.log(`  競馬場: ${options.venueCodes?.length || 10}箇所`);

  // レースIDを生成
  const raceIds = generateRaceIds(options);
  console.log(`  生成されたレースID: ${raceIds.length}件\n`);

  // 出馬表を一括取得
  const results = await fetchMultipleShutubaTable(raceIds, {
    delay: options.delay || 1000,
    skipEmpty: true
  });

  return results;
}

/**
 * 今週末（土日）のレースデータを取得
 * @param {number} weekOffset - 週のオフセット（0=今週、1=来週、-1=先週）
 * @param {object} options - オプション
 * @returns {object[]} レースデータ配列
 */
export async function fetchWeekendRaces(weekOffset = 0, options = {}) {
  const offsetText = weekOffset === 0 ? "今週" : weekOffset > 0 ? `${weekOffset}週後` : `${Math.abs(weekOffset)}週前`;
  console.log(`📅 ${offsetText}の土日レースデータを取得中...`);

  // 今週末のレースIDを生成
  const raceIds = generateWeekendRaceIds(weekOffset);
  console.log(`  生成されたレースID: ${raceIds.length}件\n`);

  // 出馬表を一括取得
  const results = await fetchMultipleShutubaTable(raceIds, {
    delay: options.delay || 1000,
    skipEmpty: true,
    maxRetries: options.maxRetries || 1
  });

  return results;
}

/**
 * 特定の年の全レースデータを取得
 * @param {string} year - 西暦 (YYYY)
 * @param {string[]} venueCodes - 競馬場コード配列
 * @param {object} options - オプション
 * @returns {object[]} レースデータ配列
 */
export async function fetchYearRaces(year, venueCodes = ['05', '06', '08'], options = {}) {
  console.log(`📅 ${year}年のレースデータを取得中...`);
  console.log(`  対象競馬場: ${venueCodes.length}箇所\n`);

  // 指定年のレースIDを生成
  const raceIds = generateYearRaceIds(year, venueCodes);
  console.log(`  生成されたレースID: ${raceIds.length}件\n`);

  // 出馬表を一括取得
  const results = await fetchMultipleShutubaTable(raceIds, {
    delay: options.delay || 1000,
    skipEmpty: true,
    maxRetries: options.maxRetries || 1
  });

  return results;
}

// エクスポート
export { generateRaceIds, generateYearRaceIds, generateWeekendRaceIds, parseRaceId, isValidRaceId };
