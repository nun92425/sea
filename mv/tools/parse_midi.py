#!/usr/bin/env python3
"""歌詞用月の浮かぶ海.mid からメロディ（最上位声部）のノート列を抽出する。
MIDI: format 1, 480 ticks/quarter, tempo 416667us (144 BPM)。
Track 1「ピアノ」の同時発音のうち最上位音をメロディとして扱う。
"""
import json, struct, sys
from collections import defaultdict

def vlq(b, p):
    v = 0
    while True:
        x = b[p]; p += 1; v = (v << 7) | (x & 0x7f)
        if not x & 0x80:
            return v, p

def parse(path):
    data = open(path, 'rb').read()
    fmt, ntr, div = struct.unpack('>HHH', data[8:14])
    pos = 14
    tempo = 500000
    tracks = []
    for ti in range(ntr):
        ln = struct.unpack('>I', data[pos+4:pos+8])[0]
        tr = data[pos+8:pos+8+ln]; pos += 8 + ln
        p = 0; tick = 0; running = None; active = {}; notes = []
        while p < len(tr):
            delta, p = vlq(tr, p); tick += delta
            b = tr[p]
            if b == 0xff:
                p += 1; typ = tr[p]; p += 1; l, p = vlq(tr, p); payload = tr[p:p+l]; p += l
                if typ == 0x51 and ti == 0:
                    tempo = int.from_bytes(payload, 'big')
                continue
            if b in (0xf0, 0xf7):
                p += 1; l, p = vlq(tr, p); p += l; continue
            if b & 0x80:
                status = b; running = status; p += 1
            else:
                status = running
            hi = status & 0xf0
            if hi in (0xc0, 0xd0):
                p += 1; continue
            d1, d2 = tr[p], tr[p+1]; p += 2
            if hi == 0x90 and d2 > 0:
                active.setdefault(d1, []).append(tick)
            elif hi == 0x80 or (hi == 0x90 and d2 == 0):
                if active.get(d1):
                    st = active[d1].pop(0)
                    notes.append((st, tick, d1))
        notes.sort()
        tracks.append(notes)
    return tempo, div, tracks

def main():
    midi_path = sys.argv[1] if len(sys.argv) > 1 else '歌詞用月の浮かぶ海.mid'
    out_path = sys.argv[2] if len(sys.argv) > 2 else 'mv/src/midiData.js'
    tempo, div, tracks = parse(midi_path)
    spt = tempo / 1e6 / div
    by = defaultdict(list)
    for st, en, pitch in tracks[1]:
        by[st].append((pitch, en))
    melody = []
    for st in sorted(by):
        top_pitch, top_end = max(by[st], key=lambda x: x[0])
        melody.append({
            't': round(st * spt, 4),
            'p': top_pitch,
            'd': round((top_end - st) * spt, 4),
        })
    bpm = round(60.0 / (tempo / 1e6), 3)
    js = "// 自動生成: tools/parse_midi.py（歌詞用月の浮かぶ海.mid の Track 1 最上位声部）\n"
    js += f"export const BPM = {bpm};\n"
    js += f"export const BEAT = {round(60.0 / bpm, 6)};\n"
    js += f"export const MIDI_END = {round(max(n[1] for tr in tracks for n in tr) * spt, 4)};\n"
    js += "export const melody = [\n"
    for n in melody:
        js += f"  {{ t: {n['t']}, p: {n['p']}, d: {n['d']} }},\n"
    js += "];\n"
    open(out_path, 'w', encoding='utf-8').write(js)
    print(f'wrote {out_path}: {len(melody)} melody notes, BPM={bpm}, MIDI_END={js.split("MIDI_END = ")[1].split(";")[0]}')

if __name__ == '__main__':
    main()
