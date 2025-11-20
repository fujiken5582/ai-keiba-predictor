// 馬柱付き出馬表（shutuba_past.html）のスクレイパー
import axios from 'axios';
import * as cheerio from 'cheerio';
import iconv from 'iconv-lite';

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

export async function fetchShutubaPast(url) {
  try {
    console.log(`🐴 馬柱付き出馬表を取得中: ${url}`);

    const response = await axios.get(url, {
      headers: { 'User-Agent': USER_AGENT },
      responseType: 'arraybuffer'
    });

    const html = iconv.decode(Buffer.from(response.data), 'EUC-JP');
    const $ = cheerio.load(html);

    const raceTitle = $('.RaceName').text().trim();
    const raceData = $('.RaceData01').text().trim();
    const raceIdMatch = url.match(/race_id=(\d{12})/);
    const raceId = raceIdMatch ? raceIdMatch[1] : '';

    const distanceMatch = raceData.match(/(\d+)m/);
    const distance = distanceMatch ? parseInt(distanceMatch[1]) : 1600;
    const surfaceMatch = raceData.match(/(芝|ダート)/);
    const surface = surfaceMatch ? (surfaceMatch[1] === 'ダート' ? 'ダ' : '芝') : '芝';
    const conditionMatch = raceData.match(/(良|稍重|重|不良)/);
    const condition = conditionMatch ? conditionMatch[1].replace('稍重', '稍').replace('不良', '不') : '良';

    const horses = [];

    $('table.Shutuba_Table tbody tr').each((index, element) => {
      const $row = $(element);
      const cells = $row.find('td');
      if (cells.length < 5) return;

      const horseNumber = parseInt(cells.eq(1).text().trim()) || (index + 1);
      const cell3Text = cells.eq(3).text();
      const cell3Lines = cell3Text.split('\n').map(l => l.trim()).filter(l => l);
      const horseName = cell3Lines.length >= 2 ? cell3Lines[1] : '';

      if (!horseName) return;

      const cell4Text = cells.eq(4).text();
      const sexMatch = cell4Text.match(/(牡|牝|セ)/);
      const sex = sexMatch ? sexMatch[1] : '牡';
      const ageMatch = cell4Text.match(/(\d+)/);
      const age = ageMatch ? parseInt(ageMatch[1]) : 4;
      const cell4Lines = cell4Text.split('\n').map(l => l.trim()).filter(l => l);
      const jockey = cell4Lines.length >= 2 ? cell4Lines[1] : '騎手不明';
      const kinryoMatch = cell4Text.match(/(\d+\.?\d*)/);
      const kinryo = kinryoMatch ? parseFloat(kinryoMatch[1]) : 55;

      const trainerMatch = cell3Text.match(/(美浦|栗東)[・\s](.+?)\s/);
      const trainer = trainerMatch ? trainerMatch[2].trim() : '調教師不明';
      const weightMatch = cell3Text.match(/(\d{3})kg?\(([+-]?\d+)\)/);
      const weight = weightMatch ? parseInt(weightMatch[1]) : 480;
      const weightChange = weightMatch ? parseInt(weightMatch[2]) : 0;
      const sireMatch = cell3Text.match(/\((.+?)\)/);
      const sire = sireMatch ? sireMatch[1].trim() : '父馬不明';

      const pastRaces = [];
      for (let i = 5; i < Math.min(cells.length, 10); i++) {
        const pastText = cells.eq(i).text().trim();
        const rankMatch = pastText.match(/(\d+)頭\s+\d+番\s+(\d+)/);
        if (rankMatch) pastRaces.push({ rank: rankMatch[2], last3F: 0 });
      }

      horses.push({
        name: horseName,
        horseNumber: horseNumber,
        popularity: horseNumber,
        weight: weight,
        weightChange: weightChange,
        age: age,
        sex: sex,
        kinryo: kinryo,
        jockey: jockey,
        trainer: trainer,
        sire: sire,
        previousRank: pastRaces.length > 0 ? pastRaces[0].rank : '5',
        last3F: 0,
        corner4: 0,
        interval: 30,
        surface: surface,
        distance: distance,
        condition: condition
      });
    });

    console.log(`✅ ${horses.length}頭のデータを取得しました`);

    return {
      raceId: raceId,
      raceName: raceTitle,
      raceInfo: {
        raceName: raceTitle,
        distance: distance,
        surface: surface,
        condition: condition,
        date: new Date().toLocaleDateString('ja-JP')
      },
      venueName: '競馬場',
      horses: horses
    };
  } catch (error) {
    console.error('馬柱付き出馬表の取得エラー:', error);
    throw error;
  }
}
