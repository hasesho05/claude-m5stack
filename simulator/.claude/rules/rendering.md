---
paths:
  - "src/canvas-renderer.ts"
  - "src/screen-layout.ts"
  - "src/tako-sprite.ts"
---

# 描画ルール

- Canvas APIでピクセル単位描画。外部描画ライブラリ不使用
- 仮想解像度は 320×240、表示は 640×480（SCALE=2）
- 色はすべて RGB565 形式（16bit）で扱う。CSS色への変換は `rgb565ToRgb` 経由
- スプライトデータは 32×32 ピクセルのインデックスカラー配列。パレットで RGB565 に展開
- `screen-layout.ts` の `renderSessionRegion` / `renderIdleScreen` が描画の組み立てを担当
- DOM操作は `main.ts` のみ。描画モジュールは純粋なロジックとして保つ
