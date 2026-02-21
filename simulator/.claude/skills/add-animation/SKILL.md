---
name: add-animation
description: タコのドット絵アニメーション状態を追加・編集する。新しい状態やフレームの追加、既存アニメーションの調整に使う。
disable-model-invocation: true
allowed-tools: Read, Edit, Write, Bash
argument-hint: "[状態名] [説明]"
---

# アニメーション追加・編集

## 変更が必要なファイル

新しい `SessionState` を追加する場合、以下を**すべて**同期する:

1. **`simulator/src/types.ts`** — `SessionState` union type に状態を追加
2. **`simulator/src/tako-sprite.ts`** — スプライトデータ（32×32 ピクセル配列）と `SPRITES_LARGE` マッピング
3. **`simulator/src/animations.ts`** — `FRAME_INTERVALS` に間隔追加、ループ状態なら `LOOPING_STATES` にも追加
4. **`simulator/src/screen-layout.ts`** — `STATE_LABELS` に表示ラベル追加
5. **`pc/src/types.ts`** — 同じ `SessionState` を同期
6. **`m5stack/` 側の文字列定数** — C++ 側の状態文字列も同期

## スプライトデータ形式

- 32×32 ピクセル、インデックスカラー
- パレット: `[transparent(0xf81f), bodyMain(0xd300), highlight, pupil(0x2104), eyeWhite(0xffff), errorRed(0xf986)]`
- `PROGMEM` 配列との互換性を意識する

## 手順

1. 影響範囲のファイルを確認
2. `types.ts` の `SessionState` を更新
3. スプライトデータを `tako-sprite.ts` に追加
4. `animations.ts`, `screen-layout.ts` を更新
5. `bun test` でテスト実行
6. 他プロジェクト（`pc/`, `m5stack/`）との同期を確認
