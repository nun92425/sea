#!/usr/bin/env python3
"""歌詞用MIDI（フル版）からメロディ（Track 1 最上位声部）のノート列を抽出する。

MIDI: format 1, 480 ticks/quarter, tempo 416667us (144 BPM)。
Track 1「ピアノ」の同時発音のうち最上位音をメロディとして扱う。
テンポチェンジにも対応するため、テンポマップから tick→秒へ変換する。

使い方:
  python3 mv/tools/parse_midi.py
  python3 mv/tools/parse_midi.py 歌詞用、フル月の浮かぶ海.mid mv/src/midiData.js
"""
import json
import os
import struct
import sys
from collections import defaultdict


def vlq(b, p):
    v = 0
    while True:
        x = b[p]
        p += 1
        v = (v << 7) | (x & 0x7F)
        if not x & 0x80:
            return v, p


def parse(path):
    data = open(path, 'rb').read()
    fmt, ntr, div = struct.unpack('>HHH', data[8:14])
    pos = 14
    tempo_events = [(0, 500000)]
    raw_tracks = []
    for ti in range(ntr):
        ln = struct.unpack('>I', data[pos + 4:pos + 8])[0]
        tr = data[pos + 8:pos + 8 + ln]
        pos += 8 + ln
        p = 0
        tick = 0
        running = None
        active = {}
        notes = []
        while p < len(tr):
            delta, p = vlq(tr, p)
            tick += delta
            b = tr[p]
            if b == 0xFF:
                p += 1
                typ = tr[p]
                p += 1
                l, p = vlq(tr, p)
                payload = tr[p:p + l]
                p += l
                if typ == 0x51 and len(payload) == 3:
                    tempo_events.append((tick, int.from_bytes(payload, 'big')))
                continue
            if b in (0xF0, 0xF7):
                p += 1
                l, p = vlq(tr, p)
                p += l
                continue
            if b & 0x80:
                status = b
                running = status
                p += 1
            else:
                status = running
            if status is None:
                break
            hi = status & 0xF0
            if hi in (0xC0, 0xD0):
                p += 1
                continue
            d1, d2 = tr[p], tr[p + 1]
            p += 2
            if hi == 0x90 and d2 > 0:
                active.setdefault(d1, []).append(tick)
            elif hi == 0x80 or (hi == 0x90 and d2 == 0):
                if active.get(d1):
                    st = active[d1].pop(0)
                    notes.append((st, tick, d1))
        notes.sort()
        raw_tracks.append(notes)

    # テンポマップ（tick -> 秒）。同時刻の最後のテンポを優先。
    tempo_events.sort(key=lambda x: x[0])
    dedup = []
    for tick, tempo in tempo_events:
        if dedup and dedup[-1][0] == tick:
            dedup[-1] = (tick, tempo)
        else:
            dedup.append((tick, tempo))
    tempo_map = []
    sec = 0.0
    prev_tick = 0
    prev_tempo = dedup[0][1]
    for i, (tick, tempo) in enumerate(dedup):
        if i > 0:
            sec += (tick - prev_tick) * (prev_tempo / 1e6) / div
        tempo_map.append((tick, sec, tempo))
        prev_tick = tick
        prev_tempo = tempo

    def tick_to_sec(tick):
        lo, hi = 0, len(tempo_map) - 1
        while lo < hi:
            mid = (lo + hi + 1) // 2
            if tempo_map[mid][0] <= tick:
                lo = mid
            else:
                hi = mid - 1
        t0, s0, tempo = tempo_map[lo]
        return s0 + (tick - t0) * (tempo / 1e6) / div

    return tempo_map, div, raw_tracks, tick_to_sec


def main():
    midi_path = sys.argv[1] if len(sys.argv) > 1 else '歌詞用、フル月の浮かぶ海.mid'
    out_path = sys.argv[2] if len(sys.argv) > 2 else 'mv/src/midiData.js'
    if not os.path.exists(midi_path):
        fallback = '歌詞用月の浮かぶ海.mid'
        if os.path.exists(fallback):
            print(f'[warn] {midi_path} が見つからないため {fallback} を使用します')
            midi_path = fallback
        else:
            raise SystemExit(f'MIDI が見つかりません: {midi_path}')

    tempo_map, div, tracks, tick_to_sec = parse(midi_path)
    by = defaultdict(list)
    for st, en, pitch in tracks[1]:
        by[st].append((pitch, en))
    melody = []
    for st in sorted(by):
        top_pitch, top_end = max(by[st], key=lambda x: x[0])
        melody.append({
            't': round(tick_to_sec(st), 4),
            'p': top_pitch,
            'd': round(tick_to_sec(top_end) - tick_to_sec(st), 4),
        })
    tempo = tempo_map[0][2]
    bpm = round(60.0 / (tempo / 1e6), 3)
    end_tick = max(n[1] for tr in tracks for n in tr)
    midi_end = round(tick_to_sec(end_tick), 4)
    js = f"// 自動生成: tools/parse_midi.py（{os.path.basename(midi_path)} の Track 1 最上位声部）\n"
    js += f"export const BPM = {bpm};\n"
    js += f"export const BEAT = {round(60.0 / bpm, 6)};\n"
    js += f"export const MIDI_END = {midi_end};\n"
    js += f"export const NOTE_COUNT = {len(melody)};\n"
    js += "export const melody = [\n"
    for n in melody:
        js += f"  {{ t: {n['t']}, p: {n['p']}, d: {n['d']} }},\n"
    js += "];\n"
    open(out_path, 'w', encoding='utf-8').write(js)
    print(f'wrote {out_path}: {len(melody)} melody notes, BPM={bpm}, MIDI_END={midi_end}')
    if len(tempo_map) > 1:
        print('tempo changes:', [(t, round(s, 4), round(60e6 / tp, 3)) for t, s, tp in tempo_map])


if __name__ == '__main__':
    main()
