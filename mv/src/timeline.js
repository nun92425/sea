// 正式タイムライン（1番）— 歌詞用月の浮かぶ海.mid（144 BPM, 1番）と公式歌詞PDFから作成。
// すべての時間は秒。音源到着後は先頭オフセット／尺を main.js 側で調整する。
import { melody, MIDI_END, BPM, BEAT } from './midiData.js';

export { BPM, BEAT };
export const MIDI_DURATION = MIDI_END; // 106.1668s
export const DURATION = 106.17;

export const sections = [
  { id: 'intro',     label: 'イントロ',        start: 0,     end: 8.13,  scene: 'ocean' },
  { id: 'verseA',    label: 'Aメロ',           start: 8.13,  end: 30.42, scene: 'ocean' },
  { id: 'verseB',    label: 'Bメロ（深海）',    start: 30.42, end: 56.46, scene: 'deepSea' },
  { id: 'preChorus', label: 'サビ前',          start: 56.46, end: 66.46, scene: 'deepSea' },
  { id: 'chorus',    label: 'サビ',            start: 66.46, end: 95.0,  scene: 'ocean' },
  { id: 'outro',     label: 'アウトロ',        start: 95.0,  end: 106.17, scene: 'ocean' },
];

export const cues = {
  introStart: 0,
  title: { start: 1.65, end: 7.85 },
  dive: 30.42,
  rise: 66.46,
  chorusStart: 66.46,
  chorusEnd: 95.0,
  outroStart: 95.0,
  creditsStart: 98.0,
  creditsEnd: 102.0,
  thanksStart: 102.35,
  thanksEnd: 105.75,
  fadeOutStart: 104.75,
};

// メロディ音符のオンセット時刻（秒）を範囲指定で取得
function onsetsIn(start, end) {
  return melody.filter((n) => n.t >= start - 0.02 && n.t <= end + 0.02).map((n) => n.t);
}
function relPulses(start, end) {
  return onsetsIn(start, end).map((t) => +(t - start).toFixed(3));
}

// 歌詞キュー。style: title | title-sub | reflect | rise | center | glow | final | credit | cursive
// kana は MIDIメロディ同期用のひらがな読み。pulses は行内の音符オンセット（相対秒）。
const rawLyrics = [
  // イントロのタイトルロゴは logoOverlay（ロゴ映像 0–6.0s）が担当。ここではアーティスト名のみ重ねる。
  { id: 'title-sub', start: 1.95, end: 7.9, text: 'ゆらぎゆら', style: 'title-sub', x: 0.5, y: 0.80 },

  // Aメロ（1番）— 8.13–65.00
  { id: 'v1', start: 8.13,  end: 15.0,  text: '潮風の匂いが漂う\nユートピア', style: 'reflect', x: 0.5, y: 0.40, kana: 'しおかぜのにおいがただようゆーとぴあ' },
  { id: 'v2', start: 16.46, end: 25.0,  text: 'クリームとブルーの光が\nゆらいでいる', style: 'reflect', x: 0.5, y: 0.40, kana: 'くりーむとぶるーのひかりがゆらいでいる' },
  { id: 'v3', start: 30.42, end: 40.0,  text: '私は今、きみの目に\n届いていますか？', style: 'rise', x: 0.5, y: 0.45, kana: 'わたしはいまきみのめにとどいていますか' },
  { id: 'v4', start: 41.46, end: 47.29, text: '沈まないように浮かんでいる\n海月みたい', style: 'rise', x: 0.5, y: 0.45, kana: 'しずまないようにうかんでいるくらげみたい' },
  { id: 'v5', start: 48.13, end: 55.0,  text: '流されるままに\nどこかへ向かっている', style: 'rise', x: 0.5, y: 0.45, kana: 'ながされるままにどこかへむかっている' },
  { id: 'v6', start: 56.46, end: 65.0,  text: '私は今、きみの目に\n届いていますか？', style: 'center', x: 0.5, y: 0.45, kana: 'わたしはいまきみのめにとどいていますか' },

  // サビ（1番）— 66.46–95.00
  { id: 'c1', start: 66.46, end: 68.15, text: '出会えたことは', style: 'glow', x: 0.30, y: 0.47, kana: 'であえたことは' },
  { id: 'c2', start: 68.33, end: 71.1,  text: 'いつまでも心に宿る', style: 'glow', x: 0.30, y: 0.47, kana: 'いつまでもこころにやどる' },
  { id: 'c3', start: 71.46, end: 74.35, text: '流されないよ\nきみがいる', style: 'glow', x: 0.30, y: 0.47, kana: 'ながされないよきみがいる' },
  { id: 'c4', start: 74.79, end: 80.35, text: '痛みと光は\n共同体なんだ', style: 'glow', x: 0.30, y: 0.47, kana: 'いたみとひかりはきょうどうたいなんだ' },
  { id: 'c5', start: 81.46, end: 84.45, text: '置いてけぼりには\nしないから', style: 'glow', x: 0.30, y: 0.47, kana: 'おいてけぼりにはしないから' },
  { id: 'c6', start: 84.79, end: 90.2,  text: '哀しみごと漂って\n連れていって', style: 'glow', x: 0.30, y: 0.47, kana: 'かなしみごとただよってつれていって' },
  { id: 'c7', start: 91.46, end: 95.6,  text: '月の浮かぶ海へ', style: 'final', x: 0.30, y: 0.47, kana: 'つきのうかぶうみへ' },

  // アウトロ — 95.00–106.17
  { id: 'outro-title', start: 97.95, end: 102.0, text: '月の浮かぶ海', style: 'outro-title', x: 0.5, y: 0.235 },
  { id: 'credit-original', start: 98.15, end: 102.0, text: '原曲：ゆらぎゆら「月の浮かぶ海」', style: 'credit', x: 0.5, y: 0.385 },
  { id: 'credit-writer',   start: 98.3, end: 102.0, text: '作詞・作曲・編曲：にっけい', style: 'credit', x: 0.5, y: 0.445 },
  { id: 'credit-video',    start: 98.45, end: 102.0, text: '映像・水音：すんすん', style: 'credit', x: 0.5, y: 0.505 },
  { id: 'credit-gb',       start: 98.6, end: 102.0, text: '公式ダンス映像：ゆらぎゆら「月の浮かぶ海」GB', style: 'credit', x: 0.5, y: 0.565 },
  { id: 'thanks', start: 102.35, end: 105.75, text: 'Thank you, Yuragi Yura.', style: 'cursive', x: 0.5, y: 0.49 },
  { id: 'thanks-sub', start: 102.68, end: 105.75, text: '— すんすん —', style: 'credit', x: 0.5, y: 0.60, sub: true },
];

export const lyrics = rawLyrics.map((cue) => {
  const pulses = cue.kana && cue.style !== 'title' && cue.style !== 'credit' && cue.style !== 'cursive'
    ? relPulses(cue.start, cue.end)
    : [];
  return { ...cue, pulses };
});

// 波紋キュー（MIDIのメロディオンセット＋フレーズ頭から生成）
function buildRipples() {
  const list = [];
  const add = (t, x = 0, z = 0, amp = 1) => list.push({ t: +t.toFixed(3), x, z, amp });
  // イントロ: 水滴（MIDI 1.46s〜）
  add(1.458, 0.0, -1.5, 1.05);
  add(2.292, -1.1, -2.4, 0.55);
  add(3.125, 1.3, -2.9, 0.62);
  add(4.792, -0.4, -2.0, 0.82);
  add(6.042, 0.8, -3.3, 0.48);

  // Aメロ: 各行頭＋要所の音符
  const aRipples = [
    8.13, 9.79, 10.63, 12.08, 12.92,
    16.46, 18.13, 19.38, 21.04, 23.13, 24.79,
    41.46, 43.13, 44.79, 46.04, 48.13, 49.79, 51.25, 53.75,
    56.46, 58.13, 59.38, 61.04, 63.13, 64.79,
  ];
  aRipples.forEach((t, i) => {
    add(t, Math.sin(i * 1.7) * 1.8, -2.0 - (i % 4) * 1.0, 0.62 + (i % 3) * 0.12);
  });

  // サビ: メロディの要所＋ブリーチング着水
  const cRipples = [
    66.46, 67.92, 68.33, 70.0, 71.46, 73.33, 74.79, 75.63, 76.46, 77.29,
    79.17, 81.46, 83.33, 84.79, 86.04, 88.13, 91.46, 94.17, 95.0,
  ];
  cRipples.forEach((t, i) => {
    add(t, Math.sin(i * 2.1) * 2.3, -2.2 - (i % 4) * 1.1, 0.85 + (i % 3) * 0.12);
  });
  add(74.95, 0.0, -7.5, 1.55); // クジラの着水

  // アウトロ: 余韻
  add(101.67, 0.2, -2.2, 0.8);
  add(102.71, -0.8, -3.0, 0.55);
  add(103.75, 0.6, -2.6, 0.62);
  add(105.42, 0.0, -3.2, 0.45);
  return list;
}

export const ripples = buildRipples();
export const RIPPLE_LIFE = 7.0;

// サビのクジラのブリーチング（MIDI: サビ頭66.46 / 高音の頂点74.79）
export const whaleBreach = {
  start: 67.8,
  apex: 74.79,
  end: 84.5,
  splash: 74.95,
};

// クジラのシルエットが現れる（サビ前 56.46–66.46）
export const whaleShadow = {
  appear: 56.46,
  cross: 61.5,
  end: 65.8,
};

// 公式GBダンス映像（クロマキー合成）の表示区間
// サビ頭「出会えたことは」から、素材（31.5秒）を最後まで使用。サビ終わり〜アウトロ頭（約1.5小節）まで流れる。
export const gbOverlay = {
  start: 66.46,
  end: 97.98,
  fadeIn: 0.9,
  fadeOut: 1.8,
  videoOffset: 0,
  videoDuration: 31.5,
};

// オープニングのロゴ映像（6秒・ループ可能）。0〜6.0秒で1周し、最後の1.15秒で海のシーンへクロスフェード。
export const logoOverlay = {
  start: 0,
  end: 6.0,
  fadeOut: 1.15,
  videoDuration: 6.0,
  loop: true,
};

// トランジション
export const transitions = {
  dive: 30.42,   // 水面→深海
  rise: 66.46,   // 深海→サビの水面
  outro: 95.0,
};

// メロディ音符（シーン側の光・波紋演出用）
export const melodyNotes = melody;

export function getSection(t) {
  return sections.find((s) => t >= s.start && t < s.end) || sections[sections.length - 1];
}

export function getSceneName(t) {
  return getSection(t).scene;
}
