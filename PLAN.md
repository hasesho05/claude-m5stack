# Claude Tako Monitor — 要件定義 & 実装計画

## Context

LLMハッカソン向けプロダクト。Claude Codeのセッション状態をM5Stack Core2で物理可視化する。
ローカルPC完結（インターネット不要）で、USB Serial通信を使用する。
**複数セッションの並列監視に対応し、画面を縦分割して各セッションの状態を同時表示する。**

---

## 要件定義

### プロダクト名

**Claude Tako Monitor**（仮）

### ゴール

Claude Codeの複数セッション（最大3つ）の状態を、M5Stack Core2上のドット絵マスコットキャラ「タコ」で物理可視化する。
キャラデザインは四角い体に短い足（2〜4本）のかわいい生き物（参考: `simulator/src/Claudecode.png`, `simulator/src/demo.png`）。
セッションがないときはキャラが待機するアイドル画面を表示する。

### ハードウェア

| 項目 | 仕様 |
|------|------|
| デバイス | M5Stack Core2（2インチ LCD 320x240, スピーカー内蔵, USB-C） |
| 接続方式 | USB Serial（115200bps） |
| ケーブル | USB-C データ通信対応ケーブル |

---

### 画面設計

#### 状態1: セッションなし（アイドル画面）

全画面でタコがゆっくり浮遊するアイドルアニメーション。スプライトは x5 スケール（160x160px）。
「Waiting...」は吹き出しでキャラの右上に表示。背景は黒。

```
┌──────────────────────────────────┐
│                  ┌───────────┐   │
│                  │ Waiting.. │   │  ← 吹き出し
│                  └─┘             │
│         ┌────────────┐           │
│         │            │           │
│         │  ▐▌    ▐▌  │           │  ← キャラ x5 スケール
│         │            │           │
│         └────────────┘           │
│           ││    ││               │
└──────────────────────────────────┘
```

#### 状態2: セッション1つ

全画面で1セッションを大きく表示。スプライト x4 スケール（128x128px）。

```
┌──────────────────────────────────┐
│ Serval                           │  ← サービス名（動的色）
│              ┌────────┐          │
│              │CODING  │          │  ← 吹き出し（状態ラベル）
│              └┘                  │
│    ┌────────────┐                │
│    │  ▐▌    ▐▌  │                │  ← キャラ x4
│    │            │                │
│    └────────────┘                │
│      ││    ││                    │
│ Edit: handler.go                 │  ← 最終アクション
└──────────────────────────────────┘
```

#### 状態3: セッション2〜3つ（縦分割）

画面を縦に均等分割（2分割: 各120px / 3分割: 各80px）。スプライトは x3 / x2 スケール。

```
┌──────────────────────────────────┐
│ Serval  ┌──────┐                 │
│         │CODING│  ┌──────┐       │  ← セッション1（x3 or x2）
│ Edit: h~└┘     │  │▐▌ ▐▌│       │
├──────────────────────────────────┤
│ Giraffe ┌──────┐  ┌──────┐      │
│         │DONE! │  │^   ^ │      │  ← セッション2
│         └┘     │  └──────┘      │
├──────────────────────────────────┤
│ Tiger   ┌──────┐  ┌──────┐      │
│         │ERROR │  │x   x │      │  ← セッション3
│ Bash: f~└┘     │  └──────┘      │
└──────────────────────────────────┘
```

#### セッション完了後の挙動

1. `Stop` イベント受信 → 「DONE!」表示（吹き出し）+ ファンファーレ音
2. **10秒後**にそのセッション枠を消去
3. 残りのセッションで画面を再分割（3→2→1→アイドル）
4. `SessionEnd` イベント受信 → bye アニメーション後に枠を消去

---

### 検知イベント（Claude Code hooks）

| hookイベント | 検知内容 | M5Stackアクション |
|-------------|---------|------------------|
| `SessionStart` | セッション開始 | 新しい枠を追加 + キャラ登場 + 「BOOTING...」 |
| `UserPromptSubmit` | ユーザー入力 | キャラが「！」リアクション |
| `PostToolUse` | ツール実行完了 | キャラの足がパタパタ + ツール名・ファイル名表示 |
| `PostToolUseFailure` | ツール実行失敗 | キャラが赤くなる + 「ERROR」 |
| `Stop` | 応答完了 | キャラがジャンプ + ファンファーレ音 + 「DONE!」→ 10秒後に消去 |
| `Notification` | 通知（入力待ち等） | キャラが揺れる + 「WAITING...」 |
| `SubagentStart` | サブエージェント起動 | キャラ横にドットインジケーター表示 |
| `SubagentStop` | サブエージェント終了 | ドットインジケーター消去 |
| `SessionEnd` | セッション終了 | キャラ退場 + 枠を即消去 |

### サービス名判定

hooks stdin の `cwd` フィールドから自動判定。**サービス名は固定リストではなく任意の文字列を受け付ける**。
表示色はサービス名の文字列ハッシュから8色パレットを使って動的に割り当てる（`getServiceColor()`）。

`detect-service.ts` はホワイトリスト方式の `includes()` で `cwd` からサービス名を推定するが、
マッチしない場合はディレクトリ名をそのままサービス名として使用する。

### サウンド

| イベント | 音 |
|---------|-----|
| Stop（応答完了） | ファンファーレ（短い達成感のある音） |
| その他 | 音なし |

---

### 通信アーキテクチャ

**daemon方式を採用**（毎回open/close方式のDTRリセット問題を回避）:

```
Claude Code hooks
  → bun /path/to/hook-handler.ts（軽量、イベントファイルにO_APPENDで追記するだけ）
  → ~/.claude-tako/events.jsonl（イベントキュー、パーミッション0600）
  → serial-daemon.ts（常駐、100msポーリングでファイルオフセット差分読み取り → Serial送信）
  → USB Serial
  → M5Stack Core2
```

**daemon方式の選択根拠**:

| 方式 | メリット | デメリット | 判断 |
|------|---------|-----------|------|
| daemon + JSONL（採用） | DTR問題回避、デバッグ容易 | プロセス管理が必要 | **採用** |
| Unix Domain Socket | リアルタイム性高、ファイル肥大化なし | hook-handler側の接続管理が複雑 | 見送り |
| hook-handlerが直接Serial | 構成がシンプル | DTRリセット問題 | 却下 |

### 通信プロトコル（USB Serial）

PC → M5Stack に送る JSON Lines 形式（LF区切り）。**`session_id` でセッションを識別**。

**daemon側で送信前にフィールド長をtruncate**（M5Stack固定長バッファに合わせる）:
- `session_id`: 最大39文字
- `service`: 最大15文字
- `tool`: 最大23文字
- `file`: **basename化** + 最大63文字（フルパスではなくファイル名のみ送信）

```json
{"event":"session_start","session_id":"abc123","service":"serval","ts":1708425600}
{"event":"prompt_submit","session_id":"abc123","service":"serval","ts":1708425605}
{"event":"tool_use","session_id":"abc123","tool":"Edit","file":"handler.go","service":"serval","ts":1708425610}
{"event":"tool_use_failure","session_id":"abc123","tool":"Bash","error":"exit code 1","service":"serval","ts":1708425620}
{"event":"stop","session_id":"abc123","service":"serval","ts":1708425630}
{"event":"notification","session_id":"abc123","message":"Waiting for input","service":"serval","ts":1708425640}
{"event":"subagent_start","session_id":"abc123","service":"serval","ts":1708425650}
{"event":"subagent_stop","session_id":"abc123","service":"serval","ts":1708425660}
{"event":"session_end","session_id":"abc123","service":"serval","ts":1708425680}
```

**M5Stack側のセッション管理ロジック**:
- `session_id` をキーにして最大3セッションを**固定長構造体の配列**で管理（Arduino String不使用、ヒープ断片化防止）
- 4つ目のセッションが来た場合は `last_update` が最も古いセッションを押し出す（DONE状態のものを優先）
- `session_end` または `stop` 後10秒経過で枠を解放
- **寛容モード**: session_startなしでtool_useが来た場合、暗黙的にセッション作成
- **受信/描画ループ分離**: Serial受信は毎ループ処理、画面描画は50ms間隔（バッファオーバーフロー防止）
- **ゾンビセッション対策**: `last_update` から5分超経過で自動消去（stop/session_endが来ないケース）
- **Serial切断検知**: 最終受信から10秒超で「Disconnected」表示

```cpp
// セッション構造体（ヒープ不使用）
struct Session {
  char session_id[40];   // UUID(36文字) + null終端に対応
  char service[16];
  uint8_t state;         // IDLE/BOOTING/CODING/THINKING/DONE/ERROR/WAITING/BYE
  uint32_t last_update;
  uint32_t done_timer;   // stop後10秒カウント用
  char current_tool[24];
  char current_file[64]; // daemon側でbasename化済み
};
Session sessions[3];
```

**Serial受信パース方式**（String不使用）:
- 固定長 `char rxLine[256]` バッファ + 1文字ずつ読み取り + `\n` で区切り
- `StaticJsonDocument<384>` でパース
- パース失敗時はその行をスキップし次の `\n` まで読み飛ばす
- `strncpy` + null終端でバッファオーバーフロー防止

**serial-daemon.tsの運用**:
- **ファイル配置**: `~/.claude-tako/` ディレクトリ（`mode: 0o700`で作成）
  - イベントキュー: `~/.claude-tako/events.jsonl`（`mode: 0o600`）
  - PIDファイル: `~/.claude-tako/daemon.pid`
- **PIDファイル管理**: 起動時にPIDファイルが存在する場合、`ps -p <pid>` でプロセス生存確認。死んでいれば上書き
- **ファイル監視**: 100msポーリングでJSONLファイルを確認。ファイルオフセット（byte位置）を保持し、差分のみ読み取り
- **肥大化対策**: 読み取り済み1000行超でファイルをtruncate（先頭を破棄、オフセットリセット）
- Serialポート切断時は3秒間隔で自動再接続
- daemon起動時にJSONLファイルをtruncate（過去イベント破棄）
- SIGTERM/SIGINT/SIGHUPハンドラでSerial graceful close + PIDファイル削除

---

## 技術スタック

### PC側

| 項目 | 技術 |
|------|------|
| 言語 | TypeScript (Bun) |
| Serial通信 | `serialport` npm パッケージ |
| hooks連携 | hook-handler → ファイル追記 → serial-daemon → Serial送信 |
| 配置 | 別リポジトリ（新規作成） |

### M5Stack側

| 項目 | 技術 |
|------|------|
| フレームワーク | Arduino (C++) |
| ライブラリ | M5Core2, ArduinoJson, LovyanGFX（ダブルバッファリング） |
| 描画 | M5Canvas（スプライトベース、ちらつき防止、**PSRAM配置必須**: 320x240 RGB565 ダブルバッファ=約300KBはSRAMに収まらない） |
| サウンド | M5.Speaker.tone() |
| メモリ | PSRAM配置（ps_malloc / PROGMEM） |
| 開発環境 | Arduino IDE or PlatformIO |

### Webシミュレーター

| 項目 | 技術 |
|------|------|
| 言語 | TypeScript (Bun) |
| 描画 | HTML5 Canvas API（ピクセル単位、RGB565プレビュー対応） |
| UI | 素のHTML + CSS |
| エクスポート | C++ヘッダー（RGB565配列、透過色: マゼンタ `0xF81F`） |

---

## リポジトリ構成

```
claude-tako-monitor/
├── README.md
├── simulator/                       # Webシミュレーター（Phase 0）
│   ├── index.html
│   ├── style.css
│   ├── src/
│   │   ├── main.ts                  # エントリーポイント
│   │   ├── canvas-renderer.ts       # 320x240 Canvas描画エンジン
│   │   ├── tako-sprite.ts           # タコのドット絵定義（ピクセル配列）
│   │   ├── animations.ts            # アニメーション状態マシン
│   │   ├── screen-layout.ts         # 画面レイアウト（分割ロジック）
│   │   ├── session-manager.ts       # セッション管理（最大3スロット）
│   │   └── export-header.ts         # C++ヘッダーファイルエクスポート
│   ├── package.json
│   └── tsconfig.json
├── pc/                              # PC側（Phase 1）
│   ├── package.json
│   ├── tsconfig.json
│   ├── src/
│   │   ├── hook-handler.ts          # hooks stdin → イベントファイル追記
│   │   ├── serial-daemon.ts         # 常駐プロセス: ファイル監視 → Serial送信
│   │   ├── serial.ts                # Serial ポート管理
│   │   └── detect-service.ts        # cwdからサービス名判定
│   └── scripts/
│       ├── install-hooks.ts         # Claude Code hooks設定インストーラー
│       └── test-sequence.ts         # テスト用イベント送信スクリプト
├── m5stack/                         # M5Stack側（Phase 2）
│   ├── claude-tako-monitor.ino      # メインスケッチ
│   ├── session_manager.h            # セッション管理（最大3スロット）
│   ├── screen_layout.h              # 画面レイアウト（分割ロジック）
│   ├── tako_sprites.h               # タコのドット絵データ（RGB565）
│   ├── animations.h                 # アニメーション状態マシン
│   └── sound.h                      # ファンファーレ音データ
└── assets/
    └── tako-sprite-sheet.png        # ドット絵の元画像（参考用）
```

---

## 実装計画

### Phase 0: Webシミュレーター（M5Stack到着前）— 完了

1. ~~`simulator/` プロジェクト初期化~~
2. ~~**canvas-renderer.ts** — 320x240 Canvas、ピクセル描画、2倍スケール、RGB565プレビュー~~
3. ~~**tako-sprite.ts** — タコのドット絵をピクセル配列で定義~~
4. ~~**animations.ts** — 状態マシン（idle / coding / done / error / waiting / thinking / booting / bye）~~
5. ~~**screen-layout.ts** — セッション数に応じたレイアウト分割~~
6. ~~**session-manager.ts** — セッション追加/削除、10秒タイマー~~
7. ~~**操作UI** — 状態・セッション数の切り替えボタン~~
8. ~~**export-header.ts** — RGB565変換 + C++ヘッダーエクスポート（透過色: `0xF81F`）~~

### Phase 1: PC側 hooks + daemon — 完了

詳細な設計・レビュー指摘の反映状況は [pc/PLAN.md](./pc/PLAN.md) を参照。

1. ~~`pc/` プロジェクト初期化~~
2. ~~**types.ts** — TakoEvent型（simulator同期）、HookInput型、定数定義~~
3. ~~**detect-service.ts** — cwd パスからサービス名を判定（ホワイトリスト + basename fallback）~~
4. ~~**hook-handler.ts** — stdin JSON → バリデーション → JSONL追記（`appendFileSync` で O_APPEND 保証）~~
5. ~~**serial.ts** — Serial ポート検出（VID/PIDフィルタ）・接続管理 + dry-run モード~~
6. ~~**serial-daemon.ts** — 常駐プロセス: offset/inode追跡 + rename方式rotate + dedup + 再接続offset skip~~
7. ~~**install-hooks.ts** — `~/.claude/settings.json` に全9イベントのhook設定をマージ（衝突検出付き）~~
8. ~~**test-sequence.ts** — テスト用イベント連続送信（single/multi/subagent/demo シナリオ）~~

**検証済み事項**:
- Bun + serialport（N-API）互換性: OK
- hook-handler → JSONL → daemon(dry-run) → stdout: 全フロー正常動作
- Claude Code hooks API: session_id, cwd 等すべて stdin JSON に含まれることを確認

### Phase 2: M5Stack ファームウェア

1. **Serial受信 + JSONパース** — ArduinoJson(`StaticJsonDocument<384>`)、`Serial.setRxBufferSize(1024)` を `Serial.begin` の前に呼ぶ、固定長charバッファ+手動改行検出
2. **session_manager.h** — session_id ベースで最大3セッション管理、10秒タイマー
3. **screen_layout.h** — 動的レイアウト（0→アイドル / 1→全画面 / 2→2分割 / 3→3分割）
4. **tako_sprites.h** — シミュレーターからエクスポートしたスプライトデータ（32x32、スケーリングで表示サイズ調整）
5. **animations.h** — 状態マシン + フレーム制御
6. **sound.h** — Stop時ファンファーレ（tone()）
7. **ダブルバッファリング** — M5Canvas(LovyanGFX)でちらつき防止、`createSprite`でPSRAMに配置

### Phase 3: 統合テスト + デモ準備

1. USB接続でテストイベント送信 → 表示確認
2. 複数セッション同時起動 → 分割表示確認
3. 10秒自動消去確認
4. 実際のClaude Codeセッションでhooks連携確認
5. **デモ用フォールバック** — 録画イベント再生モード（会場でClaude API不安定時の保険）

---

## キャラクターデザイン & アニメーション定義

### デザインコンセプト

四角い体に短い足（4本）のかわいいマスコットキャラ。リアルなタコではない。
参考画像: `simulator/src/Claudecode.png`（ドット絵原案）

- **口なし** — 目だけで表情を表現
- **影/暗部なし** — 全身同一色のフラットなデザイン
- **ハイライトなし** — bodyMain と同色
- **目は 2x3 縦長** — 正方形ではなく縦に長い
- **サイド突起** — 体の両サイドに2px幅の腕のような突起（目の行に配置）
- **背景は黒** (`0x0000`)

```
デザインイメージ（ASCII参考）:

  ┌──────────┐
  │          │
  │  ▐▌  ▐▌ │   ← 目（2x3 縦長ドット2つ）
  │          │
  └──────────┘
    ││  ││      ← 短い足（4本 x 2px幅）
```

### スプライトサイズ

すべて 32x32 ピクセルの単一サイズ。セッション数に応じてスケーリングで表示:

| モード | スプライト | スケール | 表示サイズ |
|--------|-----------|---------|-----------|
| アイドル | 32x32 | x5 | 160x160px |
| 1セッション | 32x32 | x4 | 128x128px |
| 2分割 | 32x32 | x3 | 96x96px |
| 3分割 | 32x32 | x2 | 64x64px |

### アニメーション状態 × フレーム数

| 状態 | フレーム数 | 動き | トリガー |
|------|-----------|------|---------|
| `idle` | 4 | ゆっくり上下に浮遊 | セッションなし時 |
| `booting` | 3 | 回転しながら登場 | SessionStart |
| `coding` | 4 | 足がパタパタ動く | PostToolUse |
| `thinking` | 2→4 | 頭上「...」、10秒超で目が半目に | UserPromptSubmit |
| `done` | 3 | ジャンプ + 万歳 | Stop |
| `error` | 2 | 赤く点滅 + 汗マーク | PostToolUseFailure |
| `waiting` | 2 | 体が左右に揺れる | Notification |
| `bye` | 3 | 下にスライドして退場 | SessionEnd |

### カラーパレット

**キャラ用（5色）**:

| # | 用途 | RGB565 | 備考 |
|---|------|--------|------|
| 0 | 透過 | `0xF81F` | マゼンタ |
| 1 | 本体メイン | `0xD300` | オレンジ `#D06000` |
| 2 | ハイライト | `0xD300` | bodyMain と同色（実質未使用） |
| 3 | 瞳 | `0x2104` | 濃い茶 `#201020` |
| 4 | 白目 | `0xFFFF` | 汗マーク等に使用 |
| 5 | エラー用赤 | `0xF986` | |

**UI用**:

| 用途 | RGB565 | 備考 |
|------|--------|------|
| 背景 | `0x0000` | 黒 |
| コードテキスト | `0xA714` | 緑系 |
| ステータスバー/分割線 | `0x18E3` | 暗めグレー |
| 吹き出し背景 | `0x2965` | 暗いブルーグレー |
| 吹き出しテキスト | `0xDEFB` | 明るいグレー |

**サービス名表示色**: 8色パレットから文字列ハッシュで動的割り当て。

### C++エクスポート形式

```cpp
#pragma once
#include <stdint.h>

#define TAKO_SPRITE_W 32
#define TAKO_SPRITE_H 32
#define COLOR_TRANSPARENT 0xF81F

const uint16_t tako_idle_0[TAKO_SPRITE_W * TAKO_SPRITE_H] PROGMEM = { ... };
// ... 各状態・フレームのデータ
```

---

## hooks設定（install-hooks.tsが生成する内容）

```json
{
  "hooks": {
    "SessionStart": [{
      "matcher": "",
      "hooks": [{ "type": "command", "command": "bun /path/to/hook-handler.ts", "timeout": 10, "async": true }]
    }],
    "UserPromptSubmit": [{
      "matcher": "",
      "hooks": [{ "type": "command", "command": "bun /path/to/hook-handler.ts", "timeout": 10, "async": true }]
    }],
    "PostToolUse": [{
      "matcher": "",
      "hooks": [{ "type": "command", "command": "bun /path/to/hook-handler.ts", "timeout": 10, "async": true }]
    }],
    "PostToolUseFailure": [{
      "matcher": "",
      "hooks": [{ "type": "command", "command": "bun /path/to/hook-handler.ts", "timeout": 10, "async": true }]
    }],
    "Stop": [{
      "matcher": "",
      "hooks": [{ "type": "command", "command": "bun /path/to/hook-handler.ts", "timeout": 10, "async": true }]
    }],
    "Notification": [{
      "matcher": "",
      "hooks": [{ "type": "command", "command": "bun /path/to/hook-handler.ts", "timeout": 10, "async": true }]
    }],
    "SubagentStart": [{
      "matcher": "",
      "hooks": [{ "type": "command", "command": "bun /path/to/hook-handler.ts", "timeout": 10, "async": true }]
    }],
    "SubagentStop": [{
      "matcher": "",
      "hooks": [{ "type": "command", "command": "bun /path/to/hook-handler.ts", "timeout": 10, "async": true }]
    }],
    "SessionEnd": [{
      "matcher": "",
      "hooks": [{ "type": "command", "command": "bun /path/to/hook-handler.ts", "timeout": 10, "async": true }]
    }]
  }
}
```

- 全フック `async: true`（Claude Codeの処理をブロックしない。寛容モードで`session_start`欠損も補完可能）
- `bun run` ではなく `bun` 直接実行（package.json解決を省略し起動コスト削減）

---

## 検証方法

### PC側の単体テスト
```bash
echo '{"session_id":"abc","cwd":"/path/to/serval/backend","hook_event_name":"PostToolUse","tool_name":"Edit","tool_input":{"file_path":"src/handler.go"}}' | bun run src/hook-handler.ts --dry-run
```

### M5Stack統合テスト
```bash
bun run scripts/test-sequence.ts
# → session_start → tool_use x3 → stop → 10秒待ち → 消去確認
# → 3セッション同時起動テスト
```

### E2Eテスト
1. serial-daemon を起動: `bun run src/serial-daemon.ts`
2. Claude Codeセッション1を起動 → 全画面表示でタコ登場
3. 別ターミナルでセッション2を起動 → 2分割に切り替わる
4. セッション1が応答完了 → ファンファーレ + 10秒後に消去 → 全画面に戻る
5. 全セッション終了 → アイドル画面（タコが浮遊 + Waiting...）

### デモ用フォールバックテスト
```bash
bun run scripts/test-sequence.ts --demo
# → 事前録画したイベントシーケンスを再生（会場保険用）
```

---

## 実装時の注意事項

レビューにより特定された、実装フェーズで対応すべき事項。

### 実装前の検証（ブロッカー）— 全項目検証済み

| 項目 | 結果 | 備考 |
|------|------|------|
| hooks stdinに`session_id`が含まれるか | **OK** | Claude Code公式仕様で確認。代替案不要 |
| `cwd`が含まれるか | **OK** | サービス名判定に直接使用可 |
| Bun + `serialport` (N-API) の互換性 | **OK** | `SerialPort.list()` 正常動作を確認 |
| Serialポート名の特定 | **OK** | VID/PIDフィルタ + パス名パターンマッチで実装済み |
| `PostToolUseFailure` イベント存在 | **OK** | 公式仕様に存在 |
| `SubagentStart/Stop` イベント存在 | **OK** | 公式仕様に存在 |

### hook-handler.ts の実装規約

- stdin入力は `JSON.parse` + try-catch（失敗時は `process.exit(1)`）
- 型ガードによるバリデーション（制御文字排除、長さチェック、`cwd` 絶対パスチェック）
- 全フィールドに最大長制限を適用（`session_id`:39, `service`:15, `tool`:23, `file`:63）
- `file` は `path.basename()` でファイル名のみに短縮
- JSONLへの書き込みは `JSON.stringify()` で再シリアライズ（改行・null文字の注入防止）
- ファイル追記は `appendFileSync`（`O_APPEND` によるアトミック書き込み）
- import は最小限（`serialport` は絶対に import しない → 起動コスト最小化）
- `detect-service.ts` は `cwd` からサービス名を推定。マッチしない場合はディレクトリ名をそのまま使用（シェル実行に渡さない）

### serial-daemon.ts の実装規約

- byte offset + inode によるファイル変化追跡（truncate/rotate を検出してリセット）
- 差分読み取り時、最後の `\n` までを処理対象とし、不完全な末尾行は次回に回す（部分行対策）
- ファイル肥大化対策は rename + recreate 方式（直接truncateではない）
  - `.old` ファイルが存在する間は rotate 抑制（二重rotate防止）
  - rename 後、空ファイル作成前に exists() チェック（hook-handler との競合窓対策）
- 同一セッションの連続 `tool_use` は最新のみ送信（Serial バックプレッシャー対策）
- Serial 再接続時は offset を末尾にスキップ（過去イベント再送不要）
- ポーリング方式（100ms固定間隔）
- SIGTERM/SIGINT/SIGHUP で graceful shutdown（Serial close + PID ファイル削除）
- ログは `console.error("[daemon] ...")` でシンプルに出力

### install-hooks.ts の実装規約

- 既存の `~/.claude/settings.json` の hooks 設定を読み込み、**マージ**する（上書き禁止）
- 同じ command が既にインストール済みの場合はスキップ（重複防止）
- 異なる hook が存在する場合は配列に追加 + 警告出力
- bun のフルパスと hook-handler.ts のフルパスをコマンドに埋め込み

### M5Stack側の実装規約

- `Serial.setRxBufferSize(1024)` は `Serial.begin()` の**前に**呼ぶ
- 全文字列コピーは `strncpy` + null終端（`str[sizeof(str)-1] = '\0'`）
- `deserializeJson` のエラーコードを確認し、失敗時は行スキップ
- 描画バッファは `createSprite` でPSRAMに配置（SRAMには300KB収まらない）
