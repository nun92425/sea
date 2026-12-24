#!/usr/bin/env python3
"""ゆらぎゆら公式サムネイル（一時共有分）から MV 用のアトラスとロゴモザイクを生成する。

入力:
  --thumbs-dir  manifest.json と <videoId>.jpg が入ったディレクトリ（既定: /tmp/thumbs_all）
  --logo        ロゴ画像（既定: サムネtsuki_logo_nightsea_4k_water.png）
出力:
  mv/public/thumbs/atlas.webp   サムネイル一覧アトラス（144x81 × 28列）
  mv/public/thumbs/mosaic.webp  月の浮かぶ海ロゴのモザイクアート（1920x1080）
  mv/public/thumbs/meta.json    枚数・タイル配置・モザイク割り当て

注意:
  サムネイルの権利は元の権利者に帰属する。生成物は MV 内での利用のみを想定し、
  元画像そのものはリポジトリへ同梱しない。
"""
import argparse
import io
import json
import math
import os
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

TILE_W, TILE_H = 144, 81
ATLAS_COLS = 28
MOSAIC_COLS, MOSAIC_ROWS = 31, 30
MOSAIC_W, MOSAIC_H = 1920, 1080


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
    tiles = []
    for i, fn in enumerate(files):
        im = Image.open(thumbs_dir / fn).convert('RGB')
        # 320x180 の mqdefault を 144x81 へ縮小
        tile = im.resize((TILE_W, TILE_H), Image.Resampling.LANCZOS)
        tiles.append(tile)
        atlas.paste(tile, ((i % ATLAS_COLS) * TILE_W, (i // ATLAS_COLS) * TILE_H))
    atlas_path = out_dir / 'atlas.webp'
    atlas.save(atlas_path, 'WEBP', quality=55, method=4)
    return atlas, tiles, rows, atlas_path


def assign_mosaic(tiles, logo):
    """ロゴの明暗・色に合うサムネイルを重複なしで割り当てる。"""
    n = len(tiles)
    n_cells = MOSAIC_COLS * MOSAIC_ROWS
    assert n >= n_cells, f'need at least {n_cells} thumbnails, got {n}'

    # 目標セル色
    target = np.asarray(logo.resize((MOSAIC_COLS, MOSAIC_ROWS), Image.Resampling.BOX)).astype(np.float32)
    arr = np.asarray(logo).astype(np.float32)
    lum_full = arr.mean(2)
    # 文字・月・波のハイライトを拾い、セル単位に太らせる
    mask = np.clip((lum_full - 70.0) / (150.0 - 70.0), 0.0, 1.0)
    mask_img = Image.fromarray((mask * 255).astype(np.uint8))
    mask_dil = mask_img.filter(ImageFilter.MaxFilter(31)).filter(ImageFilter.GaussianBlur(8))
    mask_small = np.asarray(mask_dil.resize((MOSAIC_COLS, MOSAIC_ROWS), Image.Resampling.BOX)).astype(np.float32) / 255.0
    cell_bright = np.clip(mask_small * 1.25, 0.0, 1.0)
    navy = np.array([8.0, 22.0, 48.0], np.float32)
    ice = np.array([225.0, 243.0, 255.0], np.float32)
    styl = navy[None, None, :] * (1.0 - cell_bright[..., None]) + ice[None, None, :] * cell_bright[..., None]
    tcells = styl.reshape(-1, 3)

    # タイル平均色
    means = np.zeros((n, 3), np.float32)
    for i, tile in enumerate(tiles):
        a = np.asarray(tile.resize((8, 5), Image.Resampling.BOX)).astype(np.float32)
        means[i] = a.mean(axis=(0, 1))
    tile_lum = means.mean(1)
    cell_lum = tcells.mean(1)

    cost = np.zeros((n_cells, n), np.float32)
    for c in range(3):
        d = tcells[:, c:c + 1] - means[None, :, c]
        cost += d * d
    d = cell_lum[:, None] - tile_lum[None, :]
    cost += d * d * 4.0

    order = np.argsort(cost, axis=None)
    used_c = np.zeros(n_cells, bool)
    used_t = np.zeros(n, bool)
    assign = np.full(n_cells, -1, np.int32)
    count = 0
    for idx in order:
        ci = int(idx // n)
        ti = int(idx % n)
        if not used_c[ci] and not used_t[ti]:
            assign[ci] = ti
            used_c[ci] = True
            used_t[ti] = True
            count += 1
            if count == n_cells:
                break
    return assign, cell_bright, tcells, means, navy, ice


def render_mosaic(tiles, logo, out_dir, assign, cell_bright, tcells, means, navy, ice):
    out = Image.new('RGB', (MOSAIC_W, MOSAIC_H), (1, 8, 20))
    cw, ch = MOSAIC_W / MOSAIC_COLS, MOSAIC_H / MOSAIC_ROWS
    bflat = cell_bright.reshape(-1)
    for ci in range(MOSAIC_COLS * MOSAIC_ROWS):
        r, c = divmod(ci, MOSAIC_COLS)
        ti = int(assign[ci])
        w = int(round((c + 1) * cw)) - int(round(c * cw))
        h = int(round((r + 1) * ch)) - int(round(r * ch))
        im = tiles[ti].resize((w, h), Image.Resampling.LANCZOS)
        a = np.asarray(im).astype(np.float32)
        b = float(bflat[ci])
        tmean = means[ti]
        gain = np.clip((tcells[ci] + 8.0) / (tmean + 8.0), 0.2, 4.0)
        g = 1.0 + (gain - 1.0) * (0.45 + 0.5 * b)
        a = np.clip(a * g[None, None, :], 0.0, 255.0)
        if b < 0.25:
            lum = (a * np.array([0.299, 0.587, 0.114], np.float32)).sum(2, keepdims=True)
            a = a * 0.45 + lum * 0.35 + navy[None, None, :] * 0.25
        if b > 0.45:
            a = np.clip(a * 1.15 + 255.0 * 0.10 * b, 0.0, 255.0)
        # 1px の目地を入れてモザイク感を出す
        out.paste(Image.fromarray(a.astype(np.uint8)), (int(round(c * cw)), int(round(r * ch))))
    # 目地（細い濃紺のライン）
    arr = np.asarray(out).astype(np.float32)
    for c in range(1, MOSAIC_COLS):
        x = int(round(c * cw))
        if x < MOSAIC_W:
            arr[:, x, :] = arr[:, x, :] * 0.55 + navy * 0.45
    for r in range(1, MOSAIC_ROWS):
        y = int(round(r * ch))
        if y < MOSAIC_H:
            arr[y, :, :] = arr[y, :, :] * 0.55 + navy * 0.45
    # ロゴの輪郭をうっすら重ねて可読性を補強
    logo_small = np.asarray(logo.resize((MOSAIC_W, MOSAIC_H), Image.Resampling.LANCZOS)).astype(np.float32)
    arr = arr * 0.78 + logo_small * 0.22
    # 周辺を少し落とす
    yy, xx = np.mgrid[0:MOSAIC_H, 0:MOSAIC_W].astype(np.float32)
    dx = (xx / MOSAIC_W - 0.5) * 2.0
    dy = (yy / MOSAIC_H - 0.5) * 2.0
    vig = np.clip(1.0 - 0.28 * (dx * dx + dy * dy), 0.55, 1.0)
    arr *= vig[..., None]
    mosaic = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
    path = out_dir / 'mosaic.webp'
    mosaic.save(path, 'WEBP', quality=84, method=4)
    return path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--thumbs-dir', default=os.environ.get('THUMBS_DIR', '/tmp/thumbs_all'))
    ap.add_argument('--logo', default='サムネtsuki_logo_nightsea_4k_water.png')
    ap.add_argument('--out-dir', default='mv/public/thumbs')
    args = ap.parse_args()

    thumbs_dir, files, ids = load_items(args.thumbs_dir)
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    print(f'[thumbs] source: {thumbs_dir} ({len(files)} images)')
    atlas, tiles, rows, atlas_path = build_atlas(thumbs_dir, files, out_dir)
    print(f'[thumbs] atlas: {atlas_path} ({atlas.width}x{atlas.height}, {atlas_path.stat().st_size / 1024 / 1024:.2f} MB)')

    logo = Image.open(args.logo).convert('RGB')
    assign, cell_bright, tcells, means, navy, ice = assign_mosaic(tiles, logo)
    mosaic_path = render_mosaic(tiles, logo, out_dir, assign, cell_bright, tcells, means, navy, ice)
    print(f'[thumbs] mosaic: {mosaic_path} ({MOSAIC_W}x{MOSAIC_H}, {mosaic_path.stat().st_size / 1024:.0f} KB)')

    meta = {
        'count': len(files),
        'atlas': {'cols': ATLAS_COLS, 'rows': rows, 'tileW': TILE_W, 'tileH': TILE_H, 'width': atlas.width, 'height': atlas.height},
        'mosaic': {
            'cols': MOSAIC_COLS,
            'rows': MOSAIC_ROWS,
            'width': MOSAIC_W,
            'height': MOSAIC_H,
            'assign': [int(x) for x in assign],
            'bright': [round(float(x), 4) for x in cell_bright.reshape(-1)],
        },
        'videoIds': ids,
    }
    meta_path = out_dir / 'meta.json'
    meta_path.write_text(json.dumps(meta, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'[thumbs] meta: {meta_path} ({meta_path.stat().st_size / 1024:.0f} KB)')


if __name__ == '__main__':
    main()
