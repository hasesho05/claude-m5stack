# Claude Tako Monitor

LLMハッカソン向けプロダクト。Claude Codeのセッション状態をM5Stack Core2でタコのドット絵キャラとして物理可視化する。

詳細な要件定義と実装計画は [PLAN.md](./PLAN.md) を参照。

## モノレポ構成

```
simulator/   # Webシミュレーター (TypeScript/Bun)
pc/          # hooks + serial-daemon (TypeScript/Bun)
m5stack/     # ファームウェア (Arduino C++)
```

各プロジェクトは独立した依存関係・ビルド設定を持つ。

---

## 共通ルール

### 型定義
- イベント型（`TakoEvent` 等）は `pc/src/types.ts` と `simulator/src/types.ts` で同じ定義を維持する
- イベント名・フィールド名を変更した場合、もう一方と `m5stack/` 側の文字列定数も必ず同期する
- サービス名は `string` 型（固定の union type ではない）。任意の文字列を受け付ける

### 状態マシン
- セッション状態は明示的な enum/union type で定義する（`idle | booting | coding | thinking | done | error | waiting | bye`）
- 状態遷移は `switch/case` で網羅的に書く（default で unexpected state をログ）

### 命名規則
- TypeScript: `camelCase`（変数・関数）、`PascalCase`（型・interface）
- C++: `snake_case`（変数・関数）、`PascalCase`（構造体・enum）
- ファイル名: TypeScript は `kebab-case.ts`、C++ は `snake_case.h`

### エラーハンドリング
- 外部入力（stdin、Serial、ファイル）は必ず try-catch + バリデーション
- 内部コード間の呼び出しは信頼して過剰な防御をしない

---

## TypeScript コーディング規則（simulator/ pc/ 共通）

### 関数定義
- **`function` 宣言禁止**。すべてアロー関数 `const fn = () => {}` で統一
- トップレベルのエクスポート関数も `export const fn = () => {}` とする
- 即時実行が必要な場合のみ `const main = async () => { ... }; main()` パターン

```ts
// Good
export const detectService = (cwd: string): string => { ... }
const parseEvent = (raw: string): TakoEvent | null => { ... }

// Bad
export function detectService(cwd: string): string { ... }
function parseEvent(raw: string): TakoEvent | null { ... }
```

### 型・interface
- オブジェクトの形状定義は `type` を使う（`interface` は使わない）
- union type を積極的に使い、状態を型で表現する
- `any` 禁止。外部入力には `unknown` を使い、型ガードで絞り込む
- `as` によるキャスト禁止（型ガード関数を書く）

```ts
// Good
type SessionState = "idle" | "booting" | "coding" | "thinking" | "done" | "error" | "waiting" | "bye"

type TakoEvent =
  | { event: "session_start"; sessionId: string; service: string }
  | { event: "tool_use"; sessionId: string; tool: string; file: string }
  | { event: "stop"; sessionId: string }

const isValidEvent = (data: unknown): data is TakoEvent => { ... }

// Bad
interface TakoEvent { event: string; sessionId?: string; ... }
const event = JSON.parse(raw) as TakoEvent
```

### 変数・定数
- `let` は最小限。不変なら `const` を使う
- `var` 禁止
- マジックナンバー禁止。定数に名前をつける

```ts
// Good
const MAX_SESSIONS = 3
const POLL_INTERVAL_MS = 100
const DONE_TIMEOUT_MS = 10_000

// Bad
if (sessions.length >= 3) { ... }
setTimeout(cleanup, 10000)
```

### モジュール・import
- 名前付きエクスポートのみ使用（`export default` 禁止）
- import は相対パスで、拡張子なし
- 1ファイル1責務。ファイルが200行を超えたら分割を検討

```ts
// Good
export const detectService = ...
import { detectService } from "./detect-service"

// Bad
export default detectService
import detectService from "./detect-service"
```

### 非同期処理
- コールバック禁止。`async/await` で統一
- Promise チェーン（`.then().catch()`）は使わない
- 並列実行は `Promise.all()` / `Promise.allSettled()`

```ts
// Good
const data = await Bun.file(path).text()
const [port, config] = await Promise.all([findPort(), loadConfig()])

// Bad
fs.readFile(path, (err, data) => { ... })
Bun.file(path).text().then(data => { ... })
```

### 文字列
- テンプレートリテラルを使う（文字列結合 `+` は禁止）
- 複数行文字列もテンプレートリテラル

```ts
// Good
const msg = `session ${id} started at ${ts}`

// Bad
const msg = "session " + id + " started at " + ts
```

### 条件分岐
- 早期 return でネストを浅く保つ
- 三項演算子は1段まで（ネスト禁止）
- `== null` のみ許可（`==` による暗黙の型変換はそれ以外禁止）

```ts
// Good
const parse = (raw: string): TakoEvent | null => {
  const data = tryParseJson(raw)
  if (data == null) return null
  if (!isValidEvent(data)) return null
  return data
}

// Bad
const parse = (raw: string): TakoEvent | null => {
  const data = tryParseJson(raw)
  if (data != null) {
    if (isValidEvent(data)) {
      return data
    } else {
      return null
    }
  } else {
    return null
  }
}
```

### コメント
- コードで意図が伝わるならコメント不要
- 「なぜ」を書く。「何をしている」は書かない
- JSDoc は外部公開 API のみ。内部関数には不要

```ts
// Good
// O_APPEND でアトミックな追記を保証（複数hook-handlerの並行書き込み対策）
await Bun.write(eventFile, line, { append: true })

// Bad
// ファイルに書き込む
await Bun.write(eventFile, line, { append: true })
```

### 禁止事項まとめ
- `function` 宣言
- `interface`（`type` を使う）
- `any`（`unknown` を使う）
- `as` キャスト（型ガードを使う）
- `var`
- `export default`
- コールバック / `.then()` チェーン
- 文字列結合 `+`
- ネストした三項演算子
- `enum`（string union type を使う）
- `class`（このプロジェクトでは不要。純粋関数 + type で構成する）

---

## simulator/ (TypeScript/Bun)

### 構成方針
機能ベースのフラット構成。レイヤー分けしない。

```
simulator/src/
├── types.ts              # 共通型定義
├── main.ts               # エントリーポイント、DOM操作はここだけ
├── canvas-renderer.ts    # 320x240 Canvas描画エンジン
├── tako-sprite.ts        # タコのドット絵定義（ピクセル配列）
├── animations.ts         # アニメーション状態マシン
├── screen-layout.ts      # 画面レイアウト（分割ロジック）
├── session-manager.ts    # セッション管理（最大3スロット）
└── export-header.ts      # C++ヘッダーファイルエクスポート
```

### 規則
- DOM操作は `main.ts` のみ。他のモジュールは純粋なロジック
- Canvas APIでピクセル単位描画。外部描画ライブラリ不使用
- RGB565変換ロジックは `export-header.ts` に閉じる
- 状態マシンはライブラリ不使用、明示的な `switch/case`

---

## pc/ (TypeScript/Bun)

### 構成方針
機能ベースのフラット構成。

```
pc/src/
├── types.ts              # 共通型定義（イベント型、設定型）
├── hook-handler.ts       # stdin → JSONL追記（軽量、import最小）
├── serial-daemon.ts      # JSONL監視 → Serial送信（常駐プロセス）
├── serial.ts             # Serialポート検出・接続管理
├── detect-service.ts     # cwdからサービス名判定
└── scripts/
    ├── install-hooks.ts  # Claude Code hooks設定インストーラー
    └── test-sequence.ts  # テスト用イベント送信
```

### 規則
- `hook-handler.ts` は起動コスト最小化のため import を最小限に保つ
- `serial-daemon.ts` は常駐プロセス。graceful shutdown（SIGTERM/SIGINT/SIGHUP）対応必須
- 外部依存は `serialport` のみ。それ以外は Bun 標準 API を使う
- ファイルパスは `~/.claude-tako/` 配下（`/tmp` 不使用）
- `detect-service.ts` は `cwd` からサービス名を推定。マッチしない場合はディレクトリ名をそのまま使用。シェル実行に値を渡さない

---

## m5stack/ (Arduino C++)

### 構成方針
ヘッダーファイルで機能分離。`.ino` は1つのみ。

```
m5stack/
├── claude-tako-monitor.ino   # メインスケッチ（setup/loop）
├── session_manager.h         # セッション管理（最大3スロット）
├── screen_layout.h           # 画面レイアウト（分割ロジック）
├── tako_sprites.h            # タコのドット絵データ（RGB565, PROGMEM）
├── animations.h              # アニメーション状態マシン
└── sound.h                   # ファンファーレ音データ
```

### 規則
- **`String` クラス不使用**。固定長 `char[]` + `strncpy` + null終端でヒープ断片化防止
- スプライトデータは `PROGMEM` で Flash 配置
- 描画バッファは `createSprite` で **PSRAM に配置**（SRAMには300KB収まらない）
- Serial受信: 固定長 `char rxLine[256]` + 1文字ずつ読み取り + `\n` 区切り
- JSONパース: `StaticJsonDocument<384>`、パース失敗時は行スキップ
- 受信ループと描画ループは分離（Serial受信は毎ループ、描画は50ms間隔）
- `Serial.setRxBufferSize(1024)` は `Serial.begin()` の前に呼ぶ
