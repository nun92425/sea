#!/usr/bin/env python3
"""ゆらぎゆら公式サムネイル（一時共有分）から MV 用のアトラスを生成する。

入力:
  --thumbs-dir  manifest.json と <videoId>.jpg が入ったディレクトリ（既定: /tmp/thumbs_all）
出力:
  mv/public/thumbs/atlas.webp   サムネイル一覧アトラス（144x81 × 28列）
  mv/public/thumbs/meta.json    枚数・タイル配置・動画ID

注意:
  サムネイルの権利は元の権利者に帰属する。生成物は MV 内でのめくり演出のみに
  利用し、元画像そのものはリポジトリへ同梱しない。ラスサビのモザイクアートは
  廃止し、クリーンなロゴエンブレム（public/logo/finale_emblem.webp）へ差し替えた。
"""
import argparse
import json
import math
import os
from pathlib import Path

from PIL import Image

TILE_W, TILE_H = 144, 81
ATLAS_COLS = 28


def load_items(thumbs_dir):
    thumbs_dir = Path(thumbs_dir)
    manifest_path = thumbs_dir / 'manifest.json'
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
        items = sorted(manifest.get('items', []), key=lambda x: x.get('order', 0))
        files = [it['file'] for it in items if (thumbs_dir / it['file']).exists()]
        ids = [it.get('videoId', Path(it['file']).stem) for it in items if (thumbs_dir / it['file']).exists()]
    else:
        files = sorted(p.name for p in thumbs_dir.glob('*.jpg'))
        ids = [Path(f).stem for f in files]
    return thumbs_dir, files, ids


def build_atlas(thumbs_dir, files, out_dir):
    n = len(files)
    rows = math.ceil(n / ATLAS_COLS)
    atlas = Image.new('RGB', (ATLAS_COLS * TILE_W, rows * TILE_H), (0, 0, 0))
    for i, fn in enumerate(files):
        im = Image.open(thumbs_dir / fn).convert('RGB')
        # 320x180 の mqdefault を 144x81 へ縮小
        tile = im.resize((TILE_W, TILE_H), Image.Resampling.LANCZOS)
        atlas.paste(tile, ((i % ATLAS_COLS) * TILE_W, (i // ATLAS_COLS) * TILE_H))
    atlas_path = out_dir / 'atlas.webp'
    atlas.save(atlas_path, 'WEBP', quality=55, method=4)
    return atlas, rows, atlas_path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--thumbs-dir', default=os.environ.get('THUMBS_DIR', '/tmp/thumbs_all'))
    ap.add_argument('--out-dir', default='mv/public/thumbs')
    args = ap.parse_args()

    thumbs_dir, files, ids = load_items(args.thumbs_dir)
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    print(f'[thumbs] source: {thumbs_dir} ({len(files)} images)')
    atlas, rows, atlas_path = build_atlas(thumbs_dir, files, out_dir)
    print(f'[thumbs] atlas: {atlas_path} ({atlas.width}x{atlas.height}, {atlas_path.stat().st_size / 1024 / 1024:.2f} MB)')

    meta = {
        'count': len(files),
        'atlas': {'cols': ATLAS_COLS, 'rows': rows, 'tileW': TILE_W, 'tileH': TILE_H, 'width': atlas.width, 'height': atlas.height},
        'videoIds': ids,
    }
    meta_path = out_dir / 'meta.json'
    meta_path.write_text(json.dumps(meta, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'[thumbs] meta: {meta_path} ({meta_path.stat().st_size / 1024:.0f} KB)')


if __name__ == '__main__':
    main()
