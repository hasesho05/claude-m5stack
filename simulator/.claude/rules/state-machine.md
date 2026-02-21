---
paths:
  - "src/session-manager.ts"
  - "src/animations.ts"
---

# 状態マシンルール

## セッション状態
- `SessionState = "idle" | "booting" | "coding" | "thinking" | "done" | "error" | "waiting" | "bye"`
- 状態遷移は `handleEvent` で `switch/case` を使い網羅的に記述する

## アニメーション
- ループ状態: `idle`, `coding`, `error`, `waiting`（最終フレーム後にフレーム0に戻る）
- 非ループ状態: `booting`, `done`, `thinking`, `bye`（最終フレームで `finished=true`）
- `thinking` は10秒超で最終フレーム（半目）に固定される
- フレーム間隔は状態ごとに `FRAME_INTERVALS` で定義（idle=500ms, booting=200ms 等）

## 不変更新
- 状態オブジェクトは直接変更しない。常にスプレッド構文で新オブジェクトを返す
- `handleEvent` / `updateTimers` / `updateAnimation` はすべて純粋関数
