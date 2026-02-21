# Simulator チケット一覧

M5Stack到着前にWebブラウザ上で画面表示・アニメーション・セッション管理の動作を検証するためのシミュレーター。
320x240ピクセルのCanvas上にM5Stack Core2と同等の描画を再現する。

---

## SIM-0: プロジェクト初期化

**ゴール**: `bun dev` で空の320x240 Canvasがブラウザに表示される

- [ ] `package.json` 作成（name: `claude-tako-simulator`、scripts: `dev`）
- [ ] `tsconfig.json` 作成（strict: true、target: ESNext）
- [ ] `index.html` 作成（Canvas要素 + script読み込み）
- [ ] `style.css` 作成（黒背景、Canvas中央配置）
- [ ] `src/main.ts` 作成（Canvas取得、2Dコンテキスト初期化）
- [ ] `src/types.ts` 作成（型定義の骨格のみ）
- [ ] Bunのdev server起動で `http://localhost:3000` にアクセスして表示確認

**成果物**: 空のCanvasが640x480px（2倍スケール）でブラウザに表示される

---

## SIM-1: 型定義

**ゴール**: simulator全体で使用する型を定義する

`src/types.ts` に以下を定義:

- [ ] `SessionState`: `"idle" | "booting" | "coding" | "thinking" | "done" | "error" | "waiting" | "bye"`
- [ ] `ServiceName`: `"Serval" | "Giraffe" | "Tiger" | "Koala" | "BQ View" | "Unknown"`
- [ ] `TakoEvent`: discriminated union（event名で分岐する9種のイベント型）
  - `session_start`, `prompt_submit`, `tool_use`, `tool_use_failure`, `stop`, `notification`, `subagent_start`, `subagent_stop`, `session_end`
- [ ] `Session`: セッション1つ分の状態（id, service, state, lastUpdate, doneTimer, currentTool, currentFile, hasSubagent）
- [ ] `SpriteSize`: `"large"（32x32）| "small"（24x24）`
- [ ] `AnimationFrame`: スプライトの1フレーム（ピクセル配列 + 幅 + 高さ）
- [ ] `Color`: カラーパレット定数（8色のタコ用 + 3色のUI用）

**依存**: SIM-0

---

## SIM-2: Canvas描画エンジン

**ゴール**: 320x240の仮想画面にピクセル単位で描画できるエンジン

`src/canvas-renderer.ts` に以下を実装:

- [ ] `createRenderer(canvas: HTMLCanvasElement)` — 初期化、内部で640x480（2倍スケール）に設定
- [ ] `clear(color: number)` — 全画面塗りつぶし（RGB565カラー値を受け取る）
- [ ] `drawPixel(x, y, color)` — 1ピクセル描画（2x2の実ピクセルに拡大）
- [ ] `drawRect(x, y, w, h, color)` — 矩形塗りつぶし
- [ ] `drawText(x, y, text, color, size?)` — テキスト描画（等幅フォント、M5Stack風）
- [ ] `drawSprite(x, y, pixels, w, h, transparentColor)` — スプライト描画（透過色`0xF81F`スキップ）
- [ ] `drawHLine(x, y, w, color)` — 水平線（セッション区切り線用）
- [ ] `rgb565ToRgb(color)` — RGB565 → RGB変換（Canvas描画用）
- [ ] `flush()` — 描画バッファをCanvasに反映（requestAnimationFrameと連携）

**描画座標系**: 左上原点、x: 0-319、y: 0-239
**スケーリング**: 内部320x240 → 表示640x480（2倍）

**依存**: SIM-0, SIM-1

---

## SIM-3: タコのドット絵定義

**ゴール**: 8状態 × 各フレームのスプライトデータをピクセル配列で定義する

デザイン参考: `simulator/src/Claudecode.png`（ドット絵原案）、`simulator/src/demo.png`（M5Stack実機例）
キャラは四角い体に短い足（2〜4本）のマスコット。リアルなタコではない。

`src/tako-sprite.ts` に以下を実装:

- [ ] カラーパレット定数（8色、3bitインデックス → RGB565マッピング）。色はデザイン画像に合わせて調整

```
0: 透過(0xF81F)  1: 本体メイン(暫定0xEB48)  2: 本体暗部(暫定0xCA86)  3: ハイライト(暫定0xFCCE)
4: 白目(0xFFFF)  5: 瞳/輪郭(0x0000)          6: 口(暫定0xC206)        7: エラー赤(0xF986)
```

- [ ] `SPRITES_LARGE`: 32x32スプライト（全画面 / 1セッション時）
  - `idle`: 4フレーム（上下浮遊のポーズ差分）
  - `booting`: 3フレーム（回転登場）
  - `coding`: 4フレーム（足パタパタ）
  - `thinking`: 4フレーム（頭上「...」、半目差分）
  - `done`: 3フレーム（ジャンプ万歳）
  - `error`: 2フレーム（赤点滅 + 汗マーク）
  - `waiting`: 2フレーム（体が左右に揺れる）
  - `bye`: 3フレーム（下にスライドして退場）
- [ ] `SPRITES_SMALL`: 24x24スプライト（2-3分割時）
  - 上記と同じ状態・フレーム数（縮小版）
- [ ] `getSprite(state, frameIndex, size)` — 状態とフレームから該当スプライトデータを返す

**注意**: 最初は `idle`（4フレーム）と `coding`（4フレーム）の32x32だけ作り、残りは後から埋める。未実装の状態は `idle` のフレーム0をフォールバック表示する。

**依存**: SIM-1

---

## SIM-4: アニメーション状態マシン

**ゴール**: セッション状態に応じたアニメーションフレーム制御

`src/animations.ts` に以下を実装:

- [ ] `AnimationState` 型: 現在の状態、フレームインデックス、最終フレーム更新時刻、ループ可否
- [ ] `createAnimation(state: SessionState)` — 初期アニメーション状態を生成
- [ ] `updateAnimation(anim, now)` — 時刻に基づいてフレームを進める。戻り値は更新後のAnimationState
  - `idle`: 500ms間隔でフレーム送り（ループ）
  - `booting`: 200ms間隔、3フレーム再生後 `coding` に遷移
  - `coding`: 300ms間隔でフレーム送り（ループ）
  - `thinking`: 800ms間隔、10秒超で半目フレームに固定
  - `done`: 200ms間隔、3フレーム再生後に最終フレーム固定
  - `error`: 400ms間隔で2フレーム交互（ループ）
  - `waiting`: 600ms間隔で2フレーム交互（ループ）
  - `bye`: 200ms間隔、3フレーム再生後にセッション削除を通知
- [ ] `transitionAnimation(current, newState)` — 状態遷移時のアニメーション切替

**純粋関数**: DOM依存なし、`Date.now()` は引数で受け取る

**依存**: SIM-1, SIM-3

---

## SIM-5: 画面レイアウト

**ゴール**: セッション数に応じた画面分割ロジック

`src/screen-layout.ts` に以下を実装:

- [ ] `LayoutRegion` 型: `{ x, y, width, height, spriteSize: "large" | "small" }`
- [ ] `calculateLayout(sessionCount: 0 | 1 | 2 | 3)` — セッション数に応じたレイアウト配列を返す
  - `0`: アイドル画面（全画面1リージョン、spriteSize: "large"）
  - `1`: 全画面（320x240、spriteSize: "large"）
  - `2`: 縦2分割（各320x120、spriteSize: "small"）
  - `3`: 縦3分割（各320x80、spriteSize: "small"）
- [ ] `renderSessionRegion(renderer, region, session, animation)` — 1セッション分の描画
  - ステータスバー: サービス名（左寄せ、サービス色）+ 状態テキスト（右寄せ）
  - タコスプライト: リージョン中央に描画
  - アクション行: `▶ {tool}: {file}` を下部に表示
  - セッション区切り線: 2-3分割時にリージョン間に水平線
- [ ] `renderIdleScreen(renderer, animation)` — アイドル画面描画
  - 背景色 `0x1917`、タコが画面中央付近で浮遊、下部に「Waiting...」テキスト
- [ ] サービス名→表示色のマッピング定数

**依存**: SIM-1, SIM-2, SIM-3, SIM-4

---

## SIM-6: セッション管理

**ゴール**: 最大3セッションのライフサイクル管理 + 30秒タイマー

`src/session-manager.ts` に以下を実装:

- [ ] `SessionSlot` 型: `Session` + `AnimationState` + スロットインデックス
- [ ] `SessionManager` の状態型: `{ slots: (SessionSlot | null)[], idleAnimation: AnimationState }`
- [ ] `createSessionManager()` — 初期状態（3スロット全てnull、アイドルアニメーション開始）
- [ ] `handleEvent(state, event, now)` — イベントを受けて状態を更新。純粋関数（新しいstateを返す）
  - `session_start`: 空きスロットにセッション追加、state=booting。空きがなければ`last_update`最古（DONE優先）を押し出し
  - `prompt_submit`: 該当セッションをthinkingに遷移
  - `tool_use`: 該当セッションをcodingに遷移、tool/file更新
  - `tool_use_failure`: 該当セッションをerrorに遷移
  - `stop`: 該当セッションをdoneに遷移、doneTimer開始（30秒）
  - `notification`: 該当セッションをwaitingに遷移
  - `subagent_start`: 該当セッションのhasSubagent=true
  - `subagent_stop`: 該当セッションのhasSubagent=false
  - `session_end`: 該当セッションをbyeに遷移 → アニメーション完了後スロット解放
  - **寛容モード**: session_startなしでtool_useが来た場合、暗黙的にセッション作成
- [ ] `updateTimers(state, now)` — 30秒タイマー経過チェック、期限切れセッションを解放
- [ ] `findSessionByEvent(state, event)` — session_idでスロットを検索

**依存**: SIM-1, SIM-4

---

## SIM-7: メインループ統合 + 操作UI

**ゴール**: 全モジュールを統合し、ブラウザ上でM5Stack画面を再現。操作UIでイベント発火テスト

`src/main.ts` に以下を実装:

- [ ] メインループ（`requestAnimationFrame`、50ms間隔で描画）
  - SessionManagerの状態に基づいてレイアウト計算
  - 各セッションリージョンを描画
  - セッション0の場合はアイドル画面
- [ ] 操作UI（Canvas下部にHTML要素）
  - 「Add Session」ボタン: サービス名選択 → session_startイベント発火
  - 状態切替ボタン群: 選択中セッションの状態を手動変更（coding / thinking / done / error / waiting）
  - 「tool_use」ボタン: ランダムなツール名・ファイル名でtool_useイベント発火
  - 「End Session」ボタン: session_endイベント発火
  - 「Auto Demo」ボタン: 事前定義したイベントシーケンスを自動再生（1-2秒間隔）
- [ ] セッション数表示（現在のアクティブセッション数）
- [ ] FPS表示（デバッグ用、右上に小さく）

**依存**: SIM-1 〜 SIM-6 すべて

---

## SIM-8: C++ヘッダーエクスポート

**ゴール**: ドット絵データをM5Stack用のC++ヘッダーファイルとしてエクスポート

`src/export-header.ts` に以下を実装:

- [ ] `exportToHeader(sprites)` — 全スプライトデータをC++ヘッダー文字列に変換
  - `#pragma once` + `#include <stdint.h>`
  - 定数定義: `TAKO_LARGE_W/H`, `TAKO_SMALL_W/H`, `COLOR_TRANSPARENT`
  - 各スプライト: `const uint16_t tako_{state}_{frame}[W * H] PROGMEM = { ... };`
  - RGB565値のカンマ区切り配列
- [ ] `rgbToRgb565(r, g, b)` — RGB → RGB565変換
- [ ] `rgb565ToRgb(color)` — RGB565 → RGB変換（プレビュー用）
- [ ] 操作UIに「Export .h」ボタン → ファイルダウンロード

**依存**: SIM-3

---

## 実装順序

```
SIM-0 プロジェクト初期化
  ↓
SIM-1 型定義
  ↓
SIM-2 Canvas描画エンジン ──┐
SIM-3 タコのドット絵定義 ──┤（並列可能）
  ↓                         ↓
SIM-4 アニメーション状態マシン
  ↓
SIM-5 画面レイアウト
  ↓
SIM-6 セッション管理
  ↓
SIM-7 メインループ統合 + 操作UI
  ↓
SIM-8 C++ヘッダーエクスポート（優先度低、後回し可）
```

## 完了の定義

以下がブラウザ上で動作すること:

1. アイドル画面でタコがゆらゆら浮遊する
2. 「Add Session」でセッション追加 → タコが登場しbootingアニメーション → coding遷移
3. 「tool_use」でタコの足がウネウネ + ツール名・ファイル名表示
4. 状態を「done」に変更 → ジャンプアニメーション → 30秒後に自動消去
5. 3セッション同時表示 → 3分割レイアウトで各タコが独立してアニメーション
6. 全セッション消去 → アイドル画面に戻る
