# Claude Tako Monitor — アーキテクチャガイド

## 全体像

Claude Code のセッション状態を M5Stack Core2 上のタコキャラで物理可視化するシステム。
3つのコンポーネントが連携して動作する。

```
┌─────────────────── PC（Mac）─────────────────────────┐
│                                                       │
│  Claude Code セッション (1〜3個)                       │
│    │ hooks (各イベントで bun プロセス起動)              │
│    ▼                                                  │
│  pc/hook-handler.ts     短命プロセス、JSONL に追記     │
│    │ O_APPEND                                         │
│    ▼                                                  │
│  ~/.claude-tako/events.jsonl    ファイルキュー          │
│    │ 100ms ポーリング                                  │
│    ▼                                                  │
│  pc/serial-daemon.ts    常駐プロセス、Serial に送信    │
│                                                       │
└────────┬──────────────────────────────────────────────┘
         │ USB Serial (115200bps, JSON Lines)
         ▼
┌────────────────────────────────────────────────────────┐
│  M5Stack Core2                                         │
│  m5stack/claude-tako-monitor.ino                       │
│                                                        │
│  Serial受信 → JSONパース → セッション管理 → 画面描画   │
│  タコのドット絵 + 吹き出し + ファンファーレ             │
└────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────┐
│  ブラウザ (開発用)                                      │
│  simulator/                                            │
│                                                        │
│  M5Stack の画面を Canvas でシミュレート                  │
│  スプライトデータを C++ ヘッダーにエクスポート           │
└────────────────────────────────────────────────────────┘
```

---

## 3つのコンポーネントの役割

### simulator/ — 開発用 Web シミュレータ

**何をするか**: M5Stack の 320x240 LCD をブラウザ上の Canvas で再現する。

**2つの目的がある**:

1. **デザイン確認**: 実機なしでレイアウト・アニメーション・状態遷移をブラウザで確認・デバッグできる
2. **スプライトエクスポート**: タコのドット絵データ (TypeScript のピクセル配列) を C++ ヘッダーファイル (RGB565, PROGMEM) に変換し、m5stack/ にそのまま持っていける

```
simulator/src/tako-sprite.ts    ← TypeScript でドット絵を定義
       │
       │  export-header.ts で変換
       ▼
m5stack/tako_sprites.h          ← C++ の uint16_t 配列 (RGB565, PROGMEM)
```

**本番では使わない**: simulator はあくまで開発ツール。実際の可視化は M5Stack が行う。

### pc/ — hooks 中間サーバー

**何をするか**: Claude Code の hooks イベントをキャッチし、USB Serial 経由で M5Stack に転送する。

**なぜ必要か**: Claude Code hooks はシェルコマンドしか呼べない。毎回 Serial ポートを open/close すると DTR リセット問題 (M5Stack が再起動してしまう) が起きる。daemon が Serial を開きっぱなしにすることで回避する。

**2つのプロセスで構成**:

| プロセス | 寿命 | 役割 |
|---------|------|------|
| `hook-handler.ts` | 短命 (hook ごとに起動→終了) | stdin の JSON を JSONL ファイルに追記するだけ |
| `serial-daemon.ts` | 常駐 | JSONL を 100ms ポーリングで監視し、Serial に送信 |

ファイルキュー (`~/.claude-tako/events.jsonl`) で 2 つを疎結合にしている。

### m5stack/ — 表示デバイス (ファームウェア)

**何をするか**: USB Serial で受け取った JSON を元に、LCD 上にタコのアニメーションを描画する。

**自律的に動作する**: PC から状態イベントを受け取るだけ。描画ロジック・アニメーション制御・セッション管理はすべて M5Stack 側で完結する。

---

## コンポーネント間で共有できるもの / できないもの

| 要素 | simulator → m5stack | 方法 |
|------|:-------------------:|------|
| スプライトデータ (ドット絵) | **共有できる** | `export-header.ts` で RGB565 の C++ ヘッダーに変換 |
| カラーパレット定数 | **共有できる** | RGB565 値をそのままコピー |
| アニメーション状態名 | **概念を共有** | 状態名・遷移ルールは同じだが実装は別 |
| セッション管理ロジック | **概念を共有** | 最大3スロット、押し出しルールは同じだが実装は別 |
| レイアウト分割の数値 | **概念を共有** | 分割サイズの定数は流用可 |
| 描画コード | **共有できない** | simulator は Canvas API、m5stack は LovyanGFX |
| フレーム制御 | **共有できない** | ブラウザの requestAnimationFrame vs Arduino の loop() |

**要約**: データ (スプライト・定数) はエクスポートできるが、コード (描画・アニメーション) は API が異なるため別々に書く。

---

## 通信プロトコル (pc → m5stack)

USB Serial で JSON Lines (LF 区切り) を送信する。

```json
{"event":"session_start","session_id":"abc123","service":"myapp","ts":1708425600}
{"event":"tool_use","session_id":"abc123","tool":"Edit","file":"handler.go","service":"myapp","ts":1708425610}
{"event":"stop","session_id":"abc123","service":"myapp","ts":1708425630}
```

フィールド長は pc 側 (serial-daemon) で truncate 済み:

| フィールド | 最大長 | 備考 |
|-----------|--------|------|
| `session_id` | 39 文字 | UUID + null 終端 |
| `service` | 15 文字 | |
| `tool` | 23 文字 | |
| `file` | 63 文字 | basename 化済み |

---

## 開発フロー

```
Phase 0: simulator でデザイン確認 + スプライト作成      ← 完了
Phase 1: pc/ の hooks + daemon 実装                    ← 完了
Phase 2: m5stack/ のファームウェア実装                   ← 次
Phase 3: 統合テスト + デモ準備
```

Phase 2 の開始時にやること:
1. simulator の `export-header.ts` でスプライトデータを C++ ヘッダーに変換
2. 変換したヘッダーを `m5stack/tako_sprites.h` に配置
3. ファームウェアの描画コードを LovyanGFX で実装
