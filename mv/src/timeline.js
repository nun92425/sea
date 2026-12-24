// 正式タイムライン（フル版）— 歌詞用、フル月の浮かぶ海.mid（144 BPM）と公式歌詞PDFから作成。
// すべての時間は秒。1番（0〜106.17秒）は従来の演出・キューを維持し、
// 2番〜ラスサビ（106.17〜235.8秒）を明るい新演出として追加する。
import { melody, MIDI_END, BPM, BEAT } from './midiData.js';

export { BPM, BEAT };
export const MIDI_DURATION = MIDI_END; // 235.3752s（最終音符終端）
export const DURATION = 235.8;         // 最終余韻を含む尺

export const sections = [
  // 1番（既存演出を維持）
  { id: 'intro',      label: 'イントロ',        start: 0,       end: 8.13,    scene: 'ocean' },
  { id: 'verseA',     label: 'Aメロ',           start: 8.13,    end: 30.42,   scene: 'ocean' },
  { id: 'verseB',     label: 'Bメロ（深海）',    start: 30.42,   end: 56.46,   scene: 'deepSea' },
  { id: 'preChorus',  label: 'サビ前',          start: 56.46,   end: 66.46,   scene: 'deepSea' },
  { id: 'chorus',     label: 'サビ',            start: 66.46,   end: 95.0,    scene: 'ocean' },
  { id: 'outro',      label: 'アウトロ',        start: 95.0,    end: 106.17,  scene: 'ocean' },

  // 2番〜ラスサビ（明るい新演出）
  { id: 'interlude2', label: '間奏',            start: 106.17,  end: 108.125, scene: 'brightSea', mood: 'dawn' },
  { id: 'verse2A',    label: '2番 Aメロ',       start: 108.125, end: 123.125, scene: 'brightSea', mood: 'morning' },
  { id: 'verse2B',    label: '2番 Bメロ',       start: 123.125, end: 159.792, scene: 'brightSea', mood: 'daylight' },
  { id: 'chorus2',    label: '2番 サビ',        start: 159.792, end: 187.708, scene: 'brightSea', mood: 'sunny' },
  { id: 'bridge',     label: 'ブリッジ',        start: 187.708, end: 199.792, scene: 'brightSea', mood: 'dusk' },
  { id: 'lastChorus', label: 'ラスサビ',        start: 199.792, end: 228.708, scene: 'brightSea', mood: 'radiant' },
  { id: 'finalOutro', label: 'アウトロ',        start: 228.708, end: 235.8,   scene: 'brightSea', mood: 'golden' },
];

export const cues = {
  introStart: 0,
  title: { start: 1.65, end: 7.85 },
  dive: 30.42,
  rise: 66.46,
  chorusStart: 66.46,
  chorusEnd: 95.0,
  outroStart: 95.0,
  verse2Start: 108.125,
  chorus2Start: 159.792,
  bridgeStart: 187.708,
  lastChorusStart: 199.792,
  finalOutroStart: 228.708,
  creditsStart: 228.95,
  creditsEnd: 233.35,
  thanksStart: 233.65,
  thanksEnd: 235.65,
  fadeOutStart: 234.2,
};

// メロディ音符のオンセット時刻（秒）を範囲指定で取得
function onsetsIn(start, end) {
  return melody.filter((n) => n.t >= start - 0.02 && n.t <= end + 0.02).map((n) => n.t);
}
function relPulses(start, end) {
  return onsetsIn(start, end).map((t) => +(t - start).toFixed(3));
}

// 歌詞キュー。style: title | title-sub | reflect | rise | center | glow | final | final-echo | credit | cursive | outro-title
// palette: 未指定=夜（1番既存） / bright=昼 / dusk=夕暮れ / gold=2番サビ / radiant=ラスサビ
// kana は MIDIメロディ同期用のひらがな読み。pulses は行内の音符オンセット（相対秒）。
const rawLyrics = [
  // イントロのタイトルロゴは logoOverlay（ロゴ映像 0–6.0s）が担当。ここではアーティスト名のみ重ねる。
  { id: 'title-sub', start: 1.95, end: 7.9, text: 'ゆらぎゆら', style: 'title-sub', x: 0.5, y: 0.80 },

  // Aメロ（1番）— 8.13–65.00（既存）
  { id: 'v1', start: 8.13,  end: 15.0,  text: '潮風の匂いが漂う\nユートピア', style: 'reflect', x: 0.5, y: 0.40, kana: 'しおかぜのにおいがただようゆーとぴあ' },
  { id: 'v2', start: 16.46, end: 25.0,  text: 'クリームとブルーの光が\nゆらいでいる', style: 'reflect', x: 0.5, y: 0.40, kana: 'くりーむとぶるーのひかりがゆらいでいる' },
  { id: 'v3', start: 30.42, end: 40.0,  text: '私は今、きみの目に\n届いていますか？', style: 'rise', x: 0.5, y: 0.45, kana: 'わたしはいまきみのめにとどいていますか' },
  { id: 'v4', start: 41.46, end: 47.29, text: '沈まないように浮かんでいる\n海月みたい', style: 'rise', x: 0.5, y: 0.45, kana: 'しずまないようにうかんでいるくらげみたい' },
  { id: 'v5', start: 48.13, end: 55.0,  text: '流されるままに\nどこかへ向かっている', style: 'rise', x: 0.5, y: 0.45, kana: 'ながされるままにどこかへむかっている' },
  { id: 'v6', start: 56.46, end: 65.0,  text: '私は今、きみの目に\n届いていますか？', style: 'center', x: 0.5, y: 0.45, kana: 'わたしはいまきみのめにとどいていますか' },

  // サビ（1番）— 66.46–95.00（既存）
  { id: 'c1', start: 66.46, end: 68.15, text: '出会えたことは', style: 'glow', x: 0.30, y: 0.47, kana: 'であえたことは' },
  { id: 'c2', start: 68.33, end: 71.1,  text: 'いつまでも心に宿る', style: 'glow', x: 0.30, y: 0.47, kana: 'いつまでもこころにやどる' },
  { id: 'c3', start: 71.46, end: 74.35, text: '流されないよ\nきみがいる', style: 'glow', x: 0.30, y: 0.47, kana: 'ながされないよきみがいる' },
  { id: 'c4', start: 74.79, end: 80.35, text: '痛みと光は\n共同体なんだ', style: 'glow', x: 0.30, y: 0.47, kana: 'いたみとひかりはきょうどうたいなんだ' },
  { id: 'c5', start: 81.46, end: 84.45, text: '置いてけぼりには\nしないから', style: 'glow', x: 0.30, y: 0.47, kana: 'おいてけぼりにはしないから' },
  { id: 'c6', start: 84.79, end: 90.2,  text: '哀しみごと漂って\n連れていって', style: 'glow', x: 0.30, y: 0.47, kana: 'かなしみごとただよってつれていって' },
  { id: 'c7', start: 91.46, end: 95.6,  text: '月の浮かぶ海へ', style: 'final', x: 0.30, y: 0.47, kana: 'つきのうかぶうみへ' },

  // 2番 Aメロ — 108.125–123.125（MIDI: L1=19音符, L2=22音符）
  { id: 'v2-1', start: 108.125, end: 114.3, text: '沈んでしまえば？\n期待して傷つく前に', style: 'reflect', palette: 'bright', x: 0.5, y: 0.40, kana: 'しずんでしまえばきたいしてきずつくまえに' },
  { id: 'v2-2', start: 114.792, end: 122.3, text: 'この目を閉じれば\nつらい思いをしなくていい', style: 'reflect', palette: 'bright', x: 0.5, y: 0.40, kana: 'このめをとじればつらいおもいをしなくていい' },

  // 2番 Bメロ — 123.125–159.792（前半3行: 123.125–131.667 / 後半3行: 134.167–158.234）
  { id: 'v2-3', start: 123.125, end: 125.6, text: '閉ざした声、暗い世界で', style: 'rise', palette: 'bright', x: 0.5, y: 0.44, kana: 'とざしたこえくらいへやで' },
  { id: 'v2-4', start: 126.042, end: 128.9, text: 'ゆらいだ光を追って', style: 'rise', palette: 'bright', x: 0.5, y: 0.44, kana: 'ゆらいだひかりをおって' },
  { id: 'v2-5', start: 129.792, end: 132.3, text: '静かな世界で', style: 'center', palette: 'bright', x: 0.5, y: 0.46, kana: 'しずかなせかいで' },
  { id: 'v2-6', start: 134.167, end: 142.6, text: '息をする私はひとり', style: 'rise', palette: 'bright', x: 0.5, y: 0.44, kana: 'いきをするわたしはひとり' },
  { id: 'v2-7', start: 143.333, end: 149.3, text: '届かない声に怯えて', style: 'rise', palette: 'bright', x: 0.5, y: 0.44, kana: 'とどかないこえにおびえて' },
  { id: 'v2-8', start: 150.0, end: 158.6, text: 'どこへも行けずに\n消えてしまいそうで', style: 'center', palette: 'bright', x: 0.5, y: 0.44, kana: 'どこへもいけずにきえてしまいそうで' },

  // 2番 サビ — 159.792–187.708（MIDI: 7+12 / 12 / 17 / 11 / 10+6 / 4音符）
  { id: 'c2-1', start: 159.792, end: 161.55, text: '出会えたことは', style: 'glow', palette: 'gold', x: 0.30, y: 0.47, kana: 'であえたことは' },
  { id: 'c2-2', start: 161.667, end: 164.3, text: 'いつまでも心に宿る', style: 'glow', palette: 'gold', x: 0.30, y: 0.47, kana: 'いつまでもこころにやどる' },
  { id: 'c2-3', start: 164.792, end: 167.6, text: 'ゆらぎはしないよ\nきみだけは', style: 'glow', palette: 'gold', x: 0.30, y: 0.47, kana: 'ゆらぎはしないよきみだけは' },
  { id: 'c2-4', start: 168.125, end: 173.5, text: '痛みと光は\n共同体なんだ', style: 'glow', palette: 'gold', x: 0.30, y: 0.47, kana: 'いたみとひかりはきょうどうたいなんだ' },
  { id: 'c2-5', start: 174.792, end: 177.8, text: '置いてけぼりには\nしないから', style: 'glow', palette: 'gold', x: 0.30, y: 0.47, kana: 'おいてけぼりにはしないから' },
  { id: 'c2-6', start: 178.125, end: 183.5, text: 'その傷ごと漂って\n連れていって', style: 'glow', palette: 'gold', x: 0.30, y: 0.47, kana: 'そのきずごとただよってつれていって' },
  { id: 'c2-7', start: 183.958, end: 186.5, text: '月の浮かぶ海へ', style: 'final', palette: 'gold', x: 0.30, y: 0.47, kana: 'つきのうかぶうみへ' },

  // ブリッジ（2番サビ後のCメロ）— 187.708–199.792
  // 歌詞PDFの掲載順は2番サビ前だが、MIDIでは2番サビ（159.792–185.0）の後に配置されている。
  { id: 'b2-1', start: 187.708, end: 190.8, text: '置いてかないでよって叫ぶ', style: 'center', palette: 'dusk', x: 0.5, y: 0.44, kana: 'おいてかないでよってさけぶ' },
  { id: 'b2-2', start: 191.458, end: 194.0, text: 'ひとりきり泣いてたら', style: 'rise', palette: 'dusk', x: 0.5, y: 0.44, kana: 'ひとりきりないてたら' },
  { id: 'b2-3', start: 194.375, end: 196.1, text: 'きみが見つけてくれた', style: 'center', palette: 'dusk', x: 0.5, y: 0.44, kana: 'きみがみつけてくれた' },
  { id: 'b2-4', start: 196.458, end: 199.3, text: 'この空から遠い青、\n水底で待ってる', style: 'center', palette: 'dusk', x: 0.5, y: 0.42, kana: 'このそらからとおいあおみなぞこでまってる' },

  // ラスサビ — 199.792–228.708（2番サビ同型 + 追加フレーズ）
  { id: 'lc-1',  start: 199.792, end: 201.55, text: '出会えたことは', style: 'glow', palette: 'radiant', x: 0.30, y: 0.47, kana: 'であえたことは' },
  { id: 'lc-2',  start: 201.667, end: 204.3,  text: 'いつまでも心に宿る', style: 'glow', palette: 'radiant', x: 0.30, y: 0.47, kana: 'いつまでもこころにやどる' },
  { id: 'lc-3',  start: 204.792, end: 207.6,  text: 'ゆらぎはしないよ\nきみだけは', style: 'glow', palette: 'radiant', x: 0.30, y: 0.47, kana: 'ゆらぎはしないよきみだけは' },
  { id: 'lc-4',  start: 208.125, end: 213.5,  text: '痛みと光は\n共同体なんだ', style: 'glow', palette: 'radiant', x: 0.30, y: 0.47, kana: 'いたみとひかりはきょうどうたいなんだ' },
  { id: 'lc-5',  start: 214.792, end: 217.8,  text: '置いてけぼりには\nしないから', style: 'glow', palette: 'radiant', x: 0.30, y: 0.47, kana: 'おいてけぼりにはしないから' },
  { id: 'lc-6',  start: 218.125, end: 221.0,  text: 'その傷ごと漂って', style: 'glow', palette: 'radiant', x: 0.30, y: 0.47, kana: 'そのきずごとただよって' },
  { id: 'lc-7',  start: 221.458, end: 223.5,  text: '連れていって', style: 'glow', palette: 'radiant', x: 0.30, y: 0.47, kana: 'つれていって' },
  { id: 'lc-8',  start: 224.792, end: 228.9,  text: '月の浮かぶ海へ', style: 'final', palette: 'radiant', x: 0.5, y: 0.80, kana: 'つきのうかぶうみへ' },
  { id: 'lc-9',  start: 234.167, end: 235.6,  text: '海へ', style: 'final-echo', palette: 'radiant', x: 0.5, y: 0.905, kana: 'うみへ' },

  // 最終アウトロ — 228.708–235.8（クレジットとサンクスは1番アウトロから移動）
  { id: 'outro-title',       start: 228.95, end: 233.35, text: '月の浮かぶ海', style: 'outro-title', palette: 'gold', x: 0.5, y: 0.545 },
  { id: 'credit-original',   start: 229.1,  end: 233.35, text: '原曲：ゆらぎゆら「月の浮かぶ海」', style: 'credit', palette: 'gold', x: 0.5, y: 0.615 },
  { id: 'credit-writer',     start: 229.25, end: 233.35, text: '作詞・作曲・編曲：にっけい', style: 'credit', palette: 'gold', x: 0.5, y: 0.665 },
  { id: 'credit-video',      start: 229.4,  end: 233.35, text: '映像・水音：すんすん', style: 'credit', palette: 'gold', x: 0.5, y: 0.715 },
  { id: 'credit-gb',         start: 229.55, end: 233.35, text: '公式ダンス映像：ゆらぎゆら「月の浮かぶ海」GB', style: 'credit', palette: 'gold', x: 0.5, y: 0.765 },
  { id: 'credit-thumbs',     start: 229.7,  end: 233.35, text: 'サムネイル素材：ゆらぎゆら公式チャンネル', style: 'credit', palette: 'gold', x: 0.5, y: 0.815 },
  { id: 'thanks',            start: 233.65, end: 235.65, text: 'Thank you, Yuragi Yura.', style: 'cursive', palette: 'gold', x: 0.5, y: 0.64 },
  { id: 'thanks-sub',        start: 233.95, end: 235.65, text: '— すんすん —', style: 'credit', palette: 'gold', x: 0.5, y: 0.76, sub: true },
];

export const lyrics = rawLyrics.map((cue) => {
  const pulses = cue.kana && cue.style !== 'title' && cue.style !== 'credit' && cue.style !== 'cursive'
    ? relPulses(cue.start, cue.end)
    : [];
  return { ...cue, pulses };
});

// 波紋キュー（1番は既存を維持し、2番〜ラスサビはフレーズ頭＋要所のオンセットから追加）
function buildRipples() {
  const list = [];
  const add = (t, x = 0, z = 0, amp = 1) => list.push({ t: +t.toFixed(3), x, z, amp });
  // イントロ: 水滴（MIDI 1.46s〜）
  add(1.458, 0.0, -1.5, 1.05);
  add(2.292, -1.1, -2.4, 0.55);
  add(3.125, 1.3, -2.9, 0.62);
  add(4.792, -0.4, -2.0, 0.82);
  add(6.042, 0.8, -3.3, 0.48);

  // Aメロ: 各行頭＋要所の音符（既存）
  const aRipples = [
    8.13, 9.79, 10.63, 12.08, 12.92,
    16.46, 18.13, 19.38, 21.04, 23.13, 24.79,
    41.46, 43.13, 44.79, 46.04, 48.13, 49.79, 51.25, 53.75,
    56.46, 58.13, 59.38, 61.04, 63.13, 64.79,
  ];
  aRipples.forEach((t, i) => {
    add(t, Math.sin(i * 1.7) * 1.8, -2.0 - (i % 4) * 1.0, 0.62 + (i % 3) * 0.12);
  });

  // サビ: メロディの要所＋ブリーチング着水（既存）
  const cRipples = [
    66.46, 67.92, 68.33, 70.0, 71.46, 73.33, 74.79, 75.63, 76.46, 77.29,
    79.17, 81.46, 83.33, 84.79, 86.04, 88.13, 91.46, 94.17, 95.0,
  ];
  cRipples.forEach((t, i) => {
    add(t, Math.sin(i * 2.1) * 2.3, -2.2 - (i % 4) * 1.1, 0.85 + (i % 3) * 0.12);
  });
  add(74.95, 0.0, -7.5, 1.55); // クジラの着水

  // アウトロ: 余韻（既存）
  add(101.67, 0.2, -2.2, 0.8);
  add(102.71, -0.8, -3.0, 0.55);
  add(103.75, 0.6, -2.6, 0.62);
  add(105.42, 0.0, -3.2, 0.45);

  // 2番〜ラスサビ: フレーズ頭と要所
  const brightRipples = [
    // interlude2 / 2番A
    106.5, 107.3, 108.125, 108.958, 110.625, 112.708, 114.792, 115.625, 117.292, 118.542, 120.208, 121.667,
    // 2番B
    123.125, 124.792, 126.042, 127.708, 129.792, 131.458, 134.167, 135.0, 138.333, 140.0, 143.333, 145.0,
    146.667, 150.0, 151.667, 153.333, 155.0, 158.0,
    // 2番サビ
    159.792, 161.667, 164.792, 166.667, 168.125, 170.0, 174.792, 176.042, 178.125, 180.0, 181.458, 183.958, 185.0,
    // ブリッジ
    187.708, 189.792, 191.458, 192.708, 194.375, 196.458, 198.125,
    // ラスサビ
    199.792, 201.667, 204.792, 206.667, 208.125, 210.0, 214.792, 216.042, 218.125, 220.0, 221.458, 224.792,
    227.5, 228.333, 234.167,
  ];
  brightRipples.forEach((t, i) => {
    add(t, Math.sin(i * 1.9) * 2.6, -2.0 - (i % 5) * 1.0, 0.72 + (i % 3) * 0.10);
  });
  add(199.95, 0.0, -7.0, 1.5);  // ラスサビ頭の光の着水
  add(228.6, 0.0, -5.5, 1.1);   // 最終アウトロ前の余韻
  return list;
}

export const ripples = buildRipples();
export const RIPPLE_LIFE = 7.0;

// 1番サビのクジラのブリーチング（既存）
export const whaleBreach = {
  start: 67.8,
  apex: 74.79,
  end: 84.5,
  splash: 74.95,
};

// 1番サビ前に現れるクジラの影（既存）
export const whaleShadow = {
  appear: 56.46,
  cross: 61.5,
  end: 65.8,
};

// 公式GBダンス映像（1番サビ〜アウトロ頭。既存）
export const gbOverlay = {
  start: 66.46,
  end: 97.98,
  fadeIn: 0.9,
  fadeOut: 1.8,
  videoOffset: 0,
  videoDuration: 31.5,
};

// オープニングのロゴ映像（既存）
export const logoOverlay = {
  start: 0,
  end: 6.0,
  fadeOut: 1.15,
  videoDuration: 6.0,
  loop: true,
};

// サムネイルのパラパラめくり→ロゴエンブレム解禁
export const thumbSequence = {
  start: 195.7,       // 「この空から〜」の直前から気配を出す
  full: 197.2,        // 画面全体がめくりに覆われる
  resolveStart: 199.45, // ラスサビ頭に向けてエンブレムへ収束
  resolveEnd: 200.35,
  end: 200.95,
  cols: 10,
  rows: 7,
};

// 月の浮かぶ海ロゴエンブレムの表示区間（ラスサビ〜最終アウトロ）
export const finaleOverlay = {
  appear: 199.45,
  chorusStart: 200.15,
  chorusEnd: 224.45,
  finalStart: 224.45,
  finalEnd: 228.708,
  end: 235.8,
};

// NOVAのメンダコ・ウミガメ・ラッコのシルエット配置（brightSea のワールド座標）
// x/y/z: 基準位置, driftX/driftY: 区間内の移動量, scale: 平面サイズ, bob: 上下の揺れ
export const novaCues = [
  // 2番 Aメロ: メンダコが夜明けの空をゆっくり漂う
  { type: 'mendako', start: 111.0, end: 122.4, x: -12.8, y: 9.8, z: -20, scale: 8.2, driftX: 3.4, driftY: -0.2, bob: 0.5, rot: -0.10, opacity: 0.90 },
  // 2番 Bメロ: ウミガメが海面を大きく横切る
  { type: 'turtle',  start: 126.5, end: 158.8, x: -14.0, y: 1.15, z: -13, scale: 8.5, driftX: 28.0, driftY: 0.3, bob: 0.32, rot: 0.05, opacity: 0.90 },
  // 2番 サビ: ラッコが海にぷかぷか浮かぶ
  { type: 'otter',   start: 160.5, end: 186.8, x: 6.7, y: 1.35, z: -10.5, scale: 6.4, driftX: -1.8, driftY: 0.12, bob: 0.20, rot: 0.03, opacity: 0.92 },
  // ブリッジ: メンダコが夕暮れの空に現れる
  { type: 'mendako', start: 188.2, end: 198.4, x: 11.5, y: 9.2, z: -20, scale: 7.6, driftX: -4.2, driftY: 0.3, bob: 0.45, rot: 0.10, opacity: 0.86 },
  // ラスサビ: 3匹が夜明けの海に集う（左の歌詞・右のエンブレムを避けて配置）
  { type: 'mendako', start: 201.0, end: 227.2, x: -12.5, y: 11.2, z: -24, scale: 8.8, driftX: 5.2, driftY: -0.2, bob: 0.55, rot: -0.08, opacity: 0.84 },
  { type: 'turtle',  start: 201.5, end: 227.5, x: -17.5, y: 0.85, z: -17, scale: 7.6, driftX: 6.5, driftY: 0.20, bob: 0.26, rot: -0.04, opacity: 0.88 },
  { type: 'otter',   start: 200.6, end: 227.8, x: 5.6, y: 1.0, z: -1.8, scale: 3.1, driftX: 0.9, driftY: 0.06, bob: 0.10, rot: -0.03, opacity: 0.90 },
];

// トランジション
export const transitions = {
  dive: 30.42,       // 1番 水面→深海
  rise: 66.46,       // 1番 深海→サビの水面
  outro: 95.0,       // 1番 サビ→アウトロ
  brightStart: 106.17, // 1番アウトロ→2番の夜明け（明るい新シーンへ）
  toVerse2: 108.125, // 2番 Aメロ頭
  toChorus2: 159.792,
  toBridge: 187.708,
  toLastChorus: 199.792,
  toFinalOutro: 228.708,
};

// メロディ音符（シーン側の光・波紋演出用）
export const melodyNotes = melody;

export function getSection(t) {
  return sections.find((s) => t >= s.start && t < s.end) || sections[sections.length - 1];
}

export function getSceneName(t) {
  return getSection(t).scene;
}
