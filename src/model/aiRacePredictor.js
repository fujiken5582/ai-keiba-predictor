// AI競馬予測モデル（エクスポート版）
export function predictRace(horses, trainerStats, sireStats) {
  const weights = {
  "popularity": 0.156068513071268,
  "weight": 0.005206529717948421,
  "weightChange": 0.00024218740777448566,
  "horseNumber": -0.07240185326171078,
  "age": -0.13237613694643907,
  "kinryo": 0.0180785742238031,
  "previousRank": 5.562531059101324,
  "interval": -0.02580815101179964,
  "sexMale": 0.775660905828716,
  "sexFemale": -0.5355304917784095,
  "sexGelding": 1.201135594352724,
  "surfaceTurf": 0.08225737455949977,
  "surfaceDirt": 2.804212919330199,
  "conditionGood": -1.4101201550974438,
  "conditionSlightlyHeavy": 1.8942252078768629,
  "conditionHeavy": -2.5705384060543395,
  "conditionBad": 3.7253829778729073,
  "distanceShort": -1.8478925954020475,
  "distanceMedium": 1.5133977518010386,
  "distanceLong": 2.1057382352263114,
  "last3F": 5.12249609801458,
  "corner4": 0.6662853168692211,
  "trainerWinRate": 1.1524867357385997,
  "sireWinRate": 3.877144900361273,
  "random": -0.9281236268371842
};
  
  return horses.map(horse => {
    let score = 0;
    
    score += (20 - horse.popularity) * weights.popularity;
    score += horse.weight * weights.weight;
    score += horse.weightChange * weights.weightChange;
    score += (20 - horse.horseNumber) * weights.horseNumber;
    score += (10 - horse.age) * weights.age;
    score += (60 - horse.kinryo) * weights.kinryo;
    
    const prevRank = parseInt(horse.previousRank) || 10;
    score += (20 - prevRank) * weights.previousRank;
    score += horse.interval * weights.interval;
    
    if (horse.sex === '牡') score += weights.sexMale;
    if (horse.sex === '牝') score += weights.sexFemale;
    if (horse.sex === 'セ') score += weights.sexGelding;
    
    if (horse.surface === '芝') score += weights.surfaceTurf;
    if (horse.surface === 'ダ') score += weights.surfaceDirt;
    
    if (horse.condition === '良') score += weights.conditionGood;
    if (horse.condition === '稍') score += weights.conditionSlightlyHeavy;
    if (horse.condition === '重') score += weights.conditionHeavy;
    if (horse.condition === '不') score += weights.conditionBad;
    
    if (horse.distance < 1400) score += weights.distanceShort;
    else if (horse.distance < 2000) score += weights.distanceMedium;
    else score += weights.distanceLong;
    
    if (horse.last3F > 0) {
      score += (40 - horse.last3F) * weights.last3F;
    }
    
    if (horse.corner4 > 0) {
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
    
    return { horse, score };
  }).sort((a, b) => b.score - a.score);
}

export const modelInfo = {
  "name": "AI競馬予測モデル",
  "version": "1.0",
  "trainedRaces": 10000,
  "testRaces": 5861,
  "accuracy": {
    "first": 0.6067224023204232,
    "top3": 0.811806858897799
  },
  "weights": {
    "popularity": 0.156068513071268,
    "weight": 0.005206529717948421,
    "weightChange": 0.00024218740777448566,
    "horseNumber": -0.07240185326171078,
    "age": -0.13237613694643907,
    "kinryo": 0.0180785742238031,
    "previousRank": 5.562531059101324,
    "interval": -0.02580815101179964,
    "sexMale": 0.775660905828716,
    "sexFemale": -0.5355304917784095,
    "sexGelding": 1.201135594352724,
    "surfaceTurf": 0.08225737455949977,
    "surfaceDirt": 2.804212919330199,
    "conditionGood": -1.4101201550974438,
    "conditionSlightlyHeavy": 1.8942252078768629,
    "conditionHeavy": -2.5705384060543395,
    "conditionBad": 3.7253829778729073,
    "distanceShort": -1.8478925954020475,
    "distanceMedium": 1.5133977518010386,
    "distanceLong": 2.1057382352263114,
    "last3F": 5.12249609801458,
    "corner4": 0.6662853168692211,
    "trainerWinRate": 1.1524867357385997,
    "sireWinRate": 3.877144900361273,
    "random": -0.9281236268371842
  },
  "importance": {
    "popularity": 0.004188946964877446,
    "weight": 0.00013974552861655622,
    "weightChange": 0.000006500415662095765,
    "horseNumber": 0.0019432973218220554,
    "age": 0.0035530332555341864,
    "kinryo": 0.0004852368176887145,
    "previousRank": 0.14930075989394892,
    "interval": 0.0006927020301693359,
    "sexMale": 0.020819077040617133,
    "sexFemale": 0.01437387198729892,
    "sexGelding": 0.032239003264370826,
    "surfaceTurf": 0.00220782381224108,
    "surfaceDirt": 0.07526629789786156,
    "conditionGood": 0.03784824002975271,
    "conditionSlightlyHeavy": 0.050841830803544194,
    "conditionHeavy": 0.06899437203726765,
    "conditionBad": 0.0999909040655796,
    "distanceShort": 0.04959824327533732,
    "distanceMedium": 0.040620255772952654,
    "distanceLong": 0.056518932715464876,
    "last3F": 0.1374900296037042,
    "corner4": 0.01788338852544342,
    "trainerWinRate": 0.030933246679483464,
    "sireWinRate": 0.10406426026076106
  },
  "createdAt": "2025-11-18T15:34:26.234Z"
};
