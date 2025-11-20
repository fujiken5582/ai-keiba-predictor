// レースID入力でnetkeiba.comからデータ取得してAI予測
import express from 'express';
import cors from 'cors';
import { fetchShutubaTable, fetchWeekendRaceList } from './src/scraper/netkeibaRealScraper.js';
import { fetchShutubaPast } from './src/scraper/shutubaPastScraper.js';
import { predictRace, modelInfo } from './src/model/aiRacePredictor.js';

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

// ルートパス
app.get('/', (req, res) => {
  res.send(`
    <html>
      <head><title>AI競馬予測システム</title></head>
      <body>
        <h1>AI競馬予測システム</h1>
        <p>アプリケーションは正常に動作しています。</p>
        <p><a href="/race-id-viewer.html">レース予測ページへ</a></p>
      </body>
    </html>
  `);
});

console.log("=== レースID予測アプリ起動 ===\n");
console.log("✅ AIモデルを読み込みました");
console.log(`モデル精度: 1着的中率 ${(modelInfo.accuracy.first * 100).toFixed(2)}%\n`);

// 統計情報（デフォルト値を使用）
const trainerStats = {};
const sireStats = {};
const jockeyStats = {};

console.log("✅ 統計情報を初期化しました\n");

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
      return res.status(400).json({ error: 'URLからレースIDを抽出できません' });
    }

    const raceId = raceIdMatch[1];
    console.log(`抽出されたレースID: ${raceId}`);

    // URLの種類を判定
    let raceData;
    try {
      if (url.includes('shutuba_past.html')) {
        console.log('馬柱付き出馬表を取得します');
        raceData = await fetchShutubaPast(url);
      } else {
        console.log('通常の出馬表を取得します');
        raceData = await fetchShutubaTable(raceId);
      }
    } catch (scrapeError) {
      console.error('スクレイピング処理中にエラーが発生:', scrapeError);
      throw new Error(`データ取得に失敗しました: ${scrapeError.message}`);
    }

    if (!raceData || !raceData.horses || raceData.horses.length === 0) {
      return res.status(404).json({ error: 'レースデータが見つかりません' });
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
      details: error.message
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

    const predictions = predictRace(horses, trainerStats, sireStats);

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
        horseName: p.horse.name,
        horseNumber: p.horse.horseNumber,
        popularity: p.horse.popularity,
        aiScore: p.score.toFixed(2),
        confidence: ((p.score / 100) * 100).toFixed(1) + '%',
        recommendation: i < 3 ? '◎○▲'[i] : '',
        details: {
          weight: p.horse.weight,
          age: p.horse.age,
          sex: p.horse.sex,
          kinryo: p.horse.kinryo,
          previousRank: p.horse.previousRank,
          last3F: p.horse.last3F,
          trainer: p.horse.trainer,
          sire: p.horse.sire,
          jockey: p.horse.jockey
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
    success: true,
    model: {
      name: modelInfo.name,
      version: modelInfo.version,
      trainedRaces: modelInfo.trainedRaces,
      accuracy: {
        first: (modelInfo.accuracy.first * 100).toFixed(2) + '%',
        top3: (modelInfo.accuracy.top3 * 100).toFixed(2) + '%'
      },
      createdAt: modelInfo.createdAt
    }
  });
});

// 静的ファイルの提供
app.use(express.static('.'));

const PORT = process.env.PORT || 3003;
app.listen(PORT, () => {
  console.log(`\n🚀 サーバー起動完了!`);
  console.log(`\nAPI エンドポイント:`);
  console.log(`  GET  /api/race-list - 今週のレース一覧`);
  console.log(`  POST /api/fetch-race - レースデータ取得`);
  console.log(`  POST /api/predict - レース予測`);
  console.log(`  GET  /api/model-info - モデル情報`);
  console.log(`\nWebインターフェース: http://localhost:${PORT}/race-id-viewer.html`);
});
