// レースID入力でnetkeiba.comからデータ取得してAI予測
import express from 'express';
import cors from 'cors';
import fs from 'fs';
import iconv from 'iconv-lite';
import { fetchShutubaTable, fetchWeekendRaceList } from './src/scraper/netkeibaRealScraper.js';
import { fetchShutubaPast } from './src/scraper/shutubaPastScraper.js';

const app = express();
app.use(cors());
app.use(express.json());

// リクエストロギングミドルウェア
app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
  next();
});

// ヘルスチェックエンドポイント
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

console.log("=== レースID予測アプリ起動 ===\n");

// AIモデルを読み込み
const modelInfo = JSON.parse(fs.readFileSync('ai-race-model.json', 'utf-8'));
const weights = modelInfo.weights;

console.log("✅ AIモデルを読み込みました");
console.log(`モデル精度: 1着的中率 ${(modelInfo.accuracy.first * 100).toFixed(2)}%\n`);

// 統計情報を読み込み
console.log("統計情報を計算中...");
const buffer = fs.readFileSync('20152025.csv');
const content = iconv.decode(buffer, 'Shift_JIS');
const lines = content.split('\n');

const trainerStats = {};
const sireStats = {};
const jockeyStats = {};

for (let i = 1; i < lines.length; i++) {
  const cols = lines[i].split(',');
  if (cols.length < 50) continue;

  const trainer = cols[28];
  const sire = cols[42];
  const jockey = cols[9];
  const isWinner = cols[20] === '１' || cols[20] === '1';

  if (!trainerStats[trainer]) trainerStats[trainer] = { wins: 0, total: 0 };
  if (!sireStats[sire]) sireStats[sire] = { wins: 0, total: 0 };
  if (!jockeyStats[jockey]) jockeyStats[jockey] = { wins: 0, total: 0 };

  trainerStats[trainer].total++;
  sireStats[sire].total++;
  jockeyStats[jockey].total++;

  if (isWinner) {
    trainerStats[trainer].wins++;
    sireStats[sire].wins++;
    jockeyStats[jockey].wins++;
  }
}

console.log("✅ 統計情報の計算完了\n");

// AI予測関数
function predictRace(horses) {
  return horses.map(horse => {
    let score = 0;

    score += (20 - (horse.popularity || 10)) * weights.popularity;
    score += (horse.weight || 480) * weights.weight;
    score += (horse.weightChange || 0) * weights.weightChange;
    score += (20 - (horse.horseNumber || 10)) * weights.horseNumber;
    score += (10 - (horse.age || 4)) * weights.age;
    score += (60 - (horse.kinryo || 55)) * weights.kinryo;

    const prevRank = parseInt(horse.previousRank) || 10;
    score += (20 - prevRank) * weights.previousRank;
    score += (horse.interval || 30) * weights.interval;

    if (horse.sex === '牡') score += weights.sexMale;
    if (horse.sex === '牝') score += weights.sexFemale;
    if (horse.sex === 'セ') score += weights.sexGelding;

    if (horse.surface === '芝') score += weights.surfaceTurf;
    if (horse.surface === 'ダ') score += weights.surfaceDirt;

    if (horse.condition === '良') score += weights.conditionGood;
    if (horse.condition === '稍') score += weights.conditionSlightlyHeavy;
    if (horse.condition === '重') score += weights.conditionHeavy;
    if (horse.condition === '不') score += weights.conditionBad;

    const distance = horse.distance || 1800;
    if (distance < 1400) score += weights.distanceShort;
    else if (distance < 2000) score += weights.distanceMedium;
    else score += weights.distanceLong;

    if (horse.last3F && horse.last3F > 0) {
      score += (40 - horse.last3F) * weights.last3F;
    }

    if (horse.corner4 && horse.corner4 > 0) {
      score += (20 - horse.corner4) * weights.corner4;
    }

    const trainerWinRate = trainerStats[horse.trainer]
      ? trainerStats[horse.trainer].wins / trainerStats[horse.trainer].total
      : 0.1;
    score += trainerWinRate * weights.trainerWinRate;

    const sireWinRate = sireStats[horse.sire]
      ? sireStats[horse.sire].wins / sireStats[horse.sire].total
      : 0.1;
    score += sireWinRate * weights.sireWinRate;

    const jockeyWinRate = jockeyStats[horse.jockey]
      ? jockeyStats[horse.jockey].wins / jockeyStats[horse.jockey].total
      : 0.1;

    const confidence = Math.min(100, Math.max(0, (score / 100) * 100));

    return {
      ...horse,
      aiScore: score,
      confidence: confidence,
      trainerWinRate: (trainerWinRate * 100).toFixed(1),
      sireWinRate: (sireWinRate * 100).toFixed(1),
      jockeyWinRate: (jockeyWinRate * 100).toFixed(1)
    };
  }).sort((a, b) => b.aiScore - a.aiScore);
}

// API: 今週のレース一覧を取得
app.get('/api/race-list', async (req, res) => {
  try {
    console.log('今週のレース一覧を取得リクエスト');
    const races = await fetchWeekendRaceList();

    res.json({
      success: true,
      data: races,
      count: races.length,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('レース一覧取得エラー:', error);
    res.status(500).json({ error: 'レース一覧の取得に失敗しました: ' + error.message });
  }
});

// API: URLからデータ取得
app.post('/api/fetch-race', async (req, res) => {
  const startTime = Date.now();
  try {
    const { url } = req.body;

    if (!url) {
      return res.status(400).json({ error: 'URLが必要です' });
    }

    console.log(`URL ${url} からデータを取得中...`);

    // URLからレースIDを抽出
    const raceIdMatch = url.match(/race_id=(\d{12})/);
    if (!raceIdMatch) {
      return res.status(400).json({ error: 'URLからレースIDを抽出できません。正しいnetkeibaのURLか確認してください。' });
    }

    const raceId = raceIdMatch[1];
    console.log(`抽出されたレースID: ${raceId}`);

    // URLの種類を判定
    let raceData;
    try {
      if (url.includes('shutuba_past.html')) {
        // 馬柱付き出馬表
        console.log('馬柱付き出馬表を取得します');
        raceData = await fetchShutubaPast(url);
      } else {
        // 通常の出馬表
        console.log('通常の出馬表を取得します');
        raceData = await fetchShutubaTable(raceId);
      }
    } catch (scrapeError) {
      console.error('スクレイピング処理中にエラーが発生:', scrapeError);
      throw new Error(`データ取得に失敗しました: ${scrapeError.message}`);
    }

    if (!raceData || !raceData.horses || raceData.horses.length === 0) {
      return res.status(404).json({ error: 'レースデータが見つかりません。レースIDが正しいか、またはデータが存在するか確認してください。' });
    }

    const duration = Date.now() - startTime;
    console.log(`✅ ${raceData.horses.length}頭のデータを取得しました (所要時間: ${duration}ms)`);

    res.json({
      success: true,
      data: raceData,
      meta: {
        fetchTime: duration,
        timestamp: new Date().toISOString()
      }
    });

  } catch (error) {
    const duration = Date.now() - startTime;
    console.error(`レースデータ取得エラー (${duration}ms):`, error);
    res.status(500).json({
      error: 'サーバー内部エラーが発生しました',
      details: error.message,
      suggestion: 'しばらく待ってから再試行するか、別のURLを試してください。'
    });
  }
});

// API: レース予測
app.post('/api/predict', (req, res) => {
  try {
    const { horses } = req.body;

    if (!horses || !Array.isArray(horses)) {
      return res.status(400).json({ error: '馬データが必要です' });
    }

    const predictions = predictRace(horses);

    res.json({
      success: true,
      modelInfo: {
        name: modelInfo.name,
        version: modelInfo.version,
        accuracy: {
          first: (modelInfo.accuracy.first * 100).toFixed(2) + '%',
          top3: (modelInfo.accuracy.top3 * 100).toFixed(2) + '%'
        }
      },
      predictions: predictions.map((p, i) => ({
        rank: i + 1,
        horseName: p.name,
        horseNumber: p.horseNumber,
        popularity: p.popularity,
        aiScore: p.aiScore.toFixed(2),
        confidence: p.confidence.toFixed(1) + '%',
        trainerWinRate: p.trainerWinRate + '%',
        sireWinRate: p.sireWinRate + '%',
        jockeyWinRate: p.jockeyWinRate + '%',
        recommendation: i < 3 ? '◎○▲'[i] : '',
        details: {
          weight: p.weight,
          age: p.age,
          sex: p.sex,
          kinryo: p.kinryo,
          previousRank: p.previousRank,
          last3F: p.last3F,
          trainer: p.trainer,
          sire: p.sire,
          jockey: p.jockey
        }
      }))
    });

    console.log(`予測実行: ${horses.length}頭`);

  } catch (error) {
    console.error('予測エラー:', error);
    res.status(500).json({ error: '予測に失敗しました' });
  }
});

// API: モデル情報
app.get('/api/model-info', (req, res) => {
  res.json({
    name: modelInfo.name,
    version: modelInfo.version,
    trainedRaces: modelInfo.trainedRaces,
    testRaces: modelInfo.testRaces,
    accuracy: {
      first: (modelInfo.accuracy.first * 100).toFixed(2) + '%',
      top3: (modelInfo.accuracy.top3 * 100).toFixed(2) + '%'
    }
  });
});

// 静的ファイル
app.use(express.static('.'));

const PORT = 3003;
app.listen(PORT, () => {
  console.log(`✅ サーバー起動: http://localhost:${PORT}`);
  console.log(`\nAPI エンドポイント:`);
  console.log(`  POST /api/fetch-race - レースデータ取得`);
  console.log(`  POST /api/predict - レース予測`);
  console.log(`  GET  /api/model-info - モデル情報`);
  console.log(`\nWebインターフェース: http://localhost:${PORT}/race-id-viewer.html\n`);
});
