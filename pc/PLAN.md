# PC側 実装計画（Phase 1: hooks + serial-daemon）

## 概要

Claude Code hooks からイベントを受け取り、JSONL ファイルキュー経由で Serial daemon に渡し、USB Serial で M5Stack に送信する中間レイヤー。

```
Claude Code hooks (各イベントで bun プロセス起動)
  → hook-handler.ts (stdin JSON → ~/.claude-tako/events.jsonl に O_APPEND 追記)
  → serial-daemon.ts (100ms ポーリング, byte offset + inode 追跡, 差分読み取り → Serial 送信)
  → USB Serial (115200bps)
  → M5Stack Core2
```

---

## hooks API 精査結果

PLAN.md の想定を Claude Code 公式仕様と照合済み。**すべて実装可能**。

| 項目 | 結果 | 備考 |
|------|------|------|
| `session_id` が stdin に含まれるか | OK | 代替案不要 |
| `cwd` が stdin に含まれるか | OK | サービス名判定に直接使用可 |
| `PostToolUseFailure` イベント | OK | 存在する |
| `SubagentStart/Stop` イベント | OK | 存在する |
| `async: true` の挙動 | OK | バックグラウンド実行、Claude Code をブロックしない |
| `matcher: ""` の意味 | OK | 全マッチ |

### hooks stdin JSON スキーマ（共通フィールド）

```json
{
  "session_id": "abc123",
  "cwd": "/home/user/my-project",
  "hook_event_name": "PostToolUse",
  "transcript_path": "...",
  "permission_mode": "default"
}
```

イベント固有フィールド:
- `PostToolUse` / `PostToolUseFailure`: `tool_name`, `tool_input`, `tool_use_id`
- `PostToolUseFailure`: `error`, `is_interrupt`
- `Stop`: `stop_hook_active`, `last_assistant_message`
- `SessionStart`: `source`, `model`
- `SessionEnd`: `reason`
- `SubagentStart` / `SubagentStop`: `agent_id`, `agent_type`

### 未検証ブロッカー

**Bun + `serialport`（N-API）の互換性**。Step 5 で最初に検証する。

```bash
cd pc && bun add serialport && bun -e "const { SerialPort } = require('serialport'); console.log(await SerialPort.list())"
```

失敗時の代替案:
- Node.js に切り替え（serial-daemon.ts のみ）
- Bun FFI で termios 直接呼び出し

Serial 部分は `serial.ts` に閉じているため、他モジュールへの影響なし。

---

## ファイル構成

```
pc/
├── package.json
├── tsconfig.json
├── PLAN.md               # この文書
├── src/
│   ├── types.ts           # イベント型、HookInput 型
│   ├── hook-handler.ts    # stdin → JSONL 追記（自己完結、import 最小）
│   ├── serial-daemon.ts   # ファイル読み取り(offset/inode) + rotate + Serial 送信
│   ├── serial.ts          # Serial ポート検出・接続 + dry-run モード
│   └── detect-service.ts  # cwd からサービス名判定
└── scripts/
    ├── install-hooks.ts   # hooks 設定インストーラー（マージ + 衝突検出）
    └── test-sequence.ts   # テスト用イベント送信
```

hook-handler.ts の import ツリーに `serialport` が含まれないことを厳守する:

```
hook-handler.ts
  → types.ts         (型のみ、ランタイムコストゼロ)
  → detect-service.ts (path モジュールのみ)
  → (serialport は絶対に import しない)
```

---

## 実装順序

```
Step 1: プロジェクト初期化
  ↓
Step 2: types.ts
  ↓
Step 3: detect-service.ts（純粋ロジック、依存なし）
  ↓
Step 4: hook-handler.ts → 単体動作確認（JSONL 追記テスト）
  ↓  ここまでで Claude Code hooks 連携テスト可能
  ↓
Step 5: serial.ts + Bun/serialport 互換性検証 ← ブロッカー
  ↓
Step 6: serial-daemon.ts（offset/inode 追跡 + rotate + Serial 統合）
  ↓
Step 7: install-hooks.ts
  ↓
Step 8: test-sequence.ts
```

---

## 各ステップの詳細

### Step 1: プロジェクト初期化

- `package.json`: name `claude-tako-pc`, dependencies `serialport`
- `tsconfig.json`: strict, ESNext, Bun 向け設定
- `bun install`

### Step 2: `src/types.ts`

simulator/src/types.ts から `TakoEvent` 型をコピー。PC 側固有の型を追加。

```ts
// --- simulator と同期する型 ---
export type TakoEvent =
  | { event: "session_start"; session_id: string; service: string; ts: number }
  | { event: "prompt_submit"; session_id: string; service: string; ts: number }
  | { event: "tool_use"; session_id: string; tool: string; file: string; service: string; ts: number }
  | { event: "tool_use_failure"; session_id: string; tool: string; error: string; service: string; ts: number }
  | { event: "stop"; session_id: string; service: string; ts: number }
  | { event: "notification"; session_id: string; message: string; service: string; ts: number }
  | { event: "subagent_start"; session_id: string; service: string; ts: number }
  | { event: "subagent_stop"; session_id: string; service: string; ts: number }
  | { event: "session_end"; session_id: string; service: string; ts: number }

// --- PC 側固有の型 ---

// Claude Code hooks の stdin JSON
export type HookInput = {
  session_id: string
  cwd: string
  hook_event_name: string
  tool_name?: string
  tool_input?: Record<string, unknown>
  error?: string
  message?: string
  source?: string
  reason?: string
  agent_type?: string
}

// hook_event_name → TakoEvent.event のマッピング
export type HookEventMap = {
  SessionStart: "session_start"
  UserPromptSubmit: "prompt_submit"
  PostToolUse: "tool_use"
  PostToolUseFailure: "tool_use_failure"
  Stop: "stop"
  Notification: "notification"
  SubagentStart: "subagent_start"
  SubagentStop: "subagent_stop"
  SessionEnd: "session_end"
}
```

SESSION_STATE 型や Session 型は PC 側では不要（描画しない）。
COLOR 定義も不要。

### Step 3: `src/detect-service.ts`

```ts
// cwd パスからサービス名を推定
// ホワイトリスト方式の includes() マッチ → fallback で path.basename(cwd)
// シェル実行に値を渡さない（セキュリティ）
// ファイルシステムアクセスなし（pure string matching のみ → 起動コストゼロ）

export const detectService = (cwd: string): string => {
  // ホワイトリストは利用者が自分のプロジェクトに合わせてカスタマイズ
  const whitelist: Array<{ pattern: string; name: string }> = [
    // 例: { pattern: "/serval/", name: "serval" },
  ]

  for (const entry of whitelist) {
    if (cwd.includes(entry.pattern)) return entry.name
  }

  // fallback: ディレクトリ名をそのまま使用
  return path.basename(cwd)
}
```

### Step 4: `src/hook-handler.ts`

**起動コスト最小化が最重要**。import は types.ts と detect-service.ts のみ。

処理フロー:
1. `Bun.stdin.text()` で stdin JSON 読み取り
2. `JSON.parse` + try-catch（失敗時 `process.exit(1)`）
3. 型ガードでバリデーション（制御文字排除、長さチェック）
4. `hook_event_name` → `TakoEvent.event` に変換
5. `detectService(cwd)` でサービス名取得
6. フィールド長 truncate: `session_id`(39), `service`(15), `tool`(23), `file`(63)
7. `file` は `path.basename()` 化
8. `~/.claude-tako/` ディレクトリがなければ `mode: 0o700` で作成
9. `JSON.stringify()` + `\n` を O_APPEND 追記

**O_APPEND の保証**: `Bun.write(path, data, { append: true })` が `O_APPEND` を使うか要検証。
不確実な場合は以下を使用:

```ts
const file = Bun.file(eventFilePath)
const writer = file.writer()
writer.write(`${JSON.stringify(event)}\n`)
writer.end()
```

または `node:fs` の `appendFileSync` を使用（O_APPEND が保証される）。

入力バリデーション:

```ts
const isValidHookInput = (data: unknown): data is HookInput => {
  if (typeof data !== "object" || data == null) return false
  const obj = data as Record<string, unknown>

  if (typeof obj.session_id !== "string") return false
  if (obj.session_id.length === 0 || obj.session_id.length > 39) return false
  if (/[\x00-\x1f]/.test(obj.session_id)) return false

  if (typeof obj.cwd !== "string") return false
  if (!obj.cwd.startsWith("/")) return false

  if (typeof obj.hook_event_name !== "string") return false

  return true
}
```

### Step 5: `src/serial.ts`

`serialport` パッケージのラッパー。

- ポート検出: `SerialPort.list()` → VID/PID フィルタ
  - CH9102: `0x1A86`
  - CP2104: `0x10C4`
- 接続管理: open / close / write / error handling
- dry-run モード: Serial の代わりに stdout に JSON 出力

```ts
export type SerialConnection = {
  write: (data: string) => Promise<void>
  close: () => Promise<void>
  isConnected: () => boolean
}

// 実ポート接続
export const connectSerial = async (portPath: string): Promise<SerialConnection> => { ... }

// dry-run（stdout 出力）
export const createDryRunSerial = (): SerialConnection => ({
  write: async (data) => { process.stdout.write(data) },
  close: async () => {},
  isConnected: () => true,
})

// ポート自動検出
export const findTakoPort = async (): Promise<string | null> => { ... }
```

### Step 6: `src/serial-daemon.ts`

常駐プロセス。ファイルキューの読み取り・rotate ロジックをインライン実装。

#### PID ファイル管理

```ts
const TAKO_DIR = `${process.env.HOME}/.claude-tako`
const PID_PATH = `${TAKO_DIR}/daemon.pid`
const EVENT_PATH = `${TAKO_DIR}/events.jsonl`

// process.kill(pid, 0) で存在チェックのみ（ps コマンドは不使用）
const isDaemonRunning = async (): Promise<boolean> => {
  const content = await Bun.file(PID_PATH).text().catch(() => null)
  if (content == null) return false
  const pid = parseInt(content.trim(), 10)
  if (Number.isNaN(pid)) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
```

#### ファイル読み取り（offset + inode 追跡）

```ts
type QueueState = {
  offset: number
  inode: number
}

type ReadResult = {
  lines: string[]
  newOffset: number
}

// ファイル変化検出
const detectFileChange = async (
  filePath: string,
  state: QueueState
): Promise<"unchanged" | "rotated" | "truncated"> => {
  const stats = await Bun.file(filePath).stat()
  if (stats.ino !== state.inode) return "rotated"
  if (stats.size < state.offset) return "truncated"
  return "unchanged"
}

// 差分読み取り（部分行は次回に回す）
const readFrom = async (filePath: string, offset: number): Promise<ReadResult> => {
  const file = Bun.file(filePath)
  const stats = await file.stat()
  if (stats.size <= offset) return { lines: [], newOffset: offset }

  const buffer = await file.slice(offset, stats.size).text()
  const lastNewline = buffer.lastIndexOf("\n")

  if (lastNewline === -1) {
    // 完全な行がまだない → offset 据え置き
    return { lines: [], newOffset: offset }
  }

  const complete = buffer.substring(0, lastNewline)
  const lines = complete.split("\n").filter(Boolean)
  const bytesConsumed = new TextEncoder().encode(buffer.substring(0, lastNewline + 1)).byteLength
  return { lines, newOffset: offset + bytesConsumed }
}
```

#### ファイル rotate（rename + recreate）

```ts
const MAX_FILE_SIZE_BYTES = 512 * 1024 // 512KB

const rotateIfNeeded = async (filePath: string): Promise<boolean> => {
  const archivePath = `${filePath}.old`

  // 前回の .old がまだ残っている場合は rotate しない
  if (await Bun.file(archivePath).exists()) return false

  const stats = await Bun.file(filePath).stat()
  if (stats.size <= MAX_FILE_SIZE_BYTES) return false

  await rename(filePath, archivePath)

  // hook-handler が O_APPEND でファイルを自動作成済みの場合は上書きしない
  if (!(await Bun.file(filePath).exists())) {
    await Bun.write(filePath, "", { mode: 0o600 })
  }

  return true
}
```

#### Serial バックプレッシャー

115200bps で約 100 msg/sec。高頻度 hook 時にバッファが溜まる可能性への対策:

```ts
// 同一セッションの連続 tool_use は最新のみ送信
const deduplicateEvents = (lines: string[]): string[] => {
  const result: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const current = tryParseJson(lines[i])
    const next = i + 1 < lines.length ? tryParseJson(lines[i + 1]) : null

    // 次も同セッションの tool_use なら現在をスキップ
    if (
      current?.event === "tool_use" &&
      next?.event === "tool_use" &&
      current?.session_id === next?.session_id
    ) {
      continue
    }
    result.push(lines[i])
  }
  return result
}
```

#### Serial 再接続時の offset スキップ

```ts
const onSerialReconnect = async (state: QueueState) => {
  // 再接続時は過去イベントをスキップ（可視化用途なので再送不要）
  const stats = await Bun.file(EVENT_PATH).stat()
  state.offset = stats.size
  state.inode = stats.ino
  console.error(`[daemon] serial reconnected, skipping to offset ${state.offset}`)
}
```

#### シグナル処理

```ts
const shutdown = async (serial: SerialConnection) => {
  console.error("[daemon] shutting down")
  await serial.close()
  await unlink(PID_PATH).catch(() => {})
  process.exit(0)
}

process.on("SIGTERM", () => shutdown(serial))
process.on("SIGINT", () => shutdown(serial))
process.on("SIGHUP", () => shutdown(serial))
```

#### ログ

```ts
// シンプルな console.error ベース（ハッカソンスコープ）
// "[daemon] serial connected to /dev/tty.usbserial-XXX"
// "[daemon] rotate: events.jsonl → events.jsonl.old"
// "[daemon] parse error at line, skipping"
// "[daemon] serial disconnected, reconnecting in 3s"
```

#### メインループ

```ts
const POLL_INTERVAL_MS = 100

const main = async () => {
  // 1. PID チェック → PID ファイル書き込み
  // 2. JSONL ファイル truncate（過去イベント破棄）
  // 3. Serial 接続（--dry-run なら stdout モード）
  // 4. ポーリングループ
  while (true) {
    const change = await detectFileChange(EVENT_PATH, queueState)
    switch (change) {
      case "rotated":
        // .old の残りを読み取り → 送信 → .old 削除 → 新ファイルを offset=0 で開始
        break
      case "truncated":
        // offset=0, inode 更新
        break
      case "unchanged":
        // 通常の差分読み取り
        break
    }

    const { lines, newOffset } = await readFrom(EVENT_PATH, queueState.offset)
    if (lines.length > 0) {
      const deduped = deduplicateEvents(lines)
      for (const line of deduped) {
        await serial.write(`${line}\n`)
      }
      queueState.offset = newOffset
    }

    // rotate チェック
    const rotated = await rotateIfNeeded(EVENT_PATH)
    if (rotated) {
      console.error("[daemon] rotated events.jsonl")
    }

    await Bun.sleep(POLL_INTERVAL_MS)
  }
}
```

### Step 7: `scripts/install-hooks.ts`

`~/.claude/settings.json` に全 9 イベントの hook 設定をマージ。

マージ戦略:
- 既存キーに同じ command が既にある → スキップ（重複防止）
- 既存キーに異なる hook がある → 配列に追加 + 警告出力
- 新規キー → そのまま追加

```ts
// 設定する hook のテンプレート
const createHookConfig = (handlerPath: string) => ({
  matcher: "",
  hooks: [{ type: "command", command: `bun ${handlerPath}`, timeout: 10, async: true }],
})

const HOOK_EVENTS = [
  "SessionStart", "UserPromptSubmit", "PostToolUse", "PostToolUseFailure",
  "Stop", "Notification", "SubagentStart", "SubagentStop", "SessionEnd",
] as const
```

### Step 8: `scripts/test-sequence.ts`

テスト用イベントを `~/.claude-tako/events.jsonl` に直接書き込み。

シナリオ:
1. session_start → tool_use x3（1秒間隔）→ stop → 10秒待ち → session_end
2. 3セッション同時テスト（3つの session_id で交互にイベント送信）
3. `--demo` フラグで録画イベント再生（会場フォールバック用）

---

## M5Stack なしでの検証方法

```bash
# 1. hooks 設定をインストール
bun run scripts/install-hooks.ts

# 2. Claude Code セッション開始 → hook-handler.ts が呼ばれる
# 3. JSONL にイベントが追記されたか確認
cat ~/.claude-tako/events.jsonl

# 4. daemon を dry-run モードで起動
bun run src/serial-daemon.ts --dry-run
# → stdout に JSON Lines が流れるか確認

# 5. テストシーケンスで動作確認
bun run scripts/test-sequence.ts
# → dry-run daemon がリアルタイムで反応するか確認
```

---

## 定数一覧

| 定数 | 値 | 用途 |
|------|----|------|
| `TAKO_DIR` | `~/.claude-tako/` | データディレクトリ (mode 0o700) |
| `EVENT_PATH` | `~/.claude-tako/events.jsonl` | イベントキュー (mode 0o600) |
| `PID_PATH` | `~/.claude-tako/daemon.pid` | PID ファイル |
| `POLL_INTERVAL_MS` | `100` | ポーリング間隔 |
| `MAX_FILE_SIZE_BYTES` | `512 * 1024` | rotate 閾値 (512KB) |
| `SERIAL_BAUD` | `115200` | Serial ボーレート |
| `RECONNECT_INTERVAL_MS` | `3000` | Serial 再接続間隔 |
| `MAX_SESSION_ID_LEN` | `39` | session_id truncate 長 |
| `MAX_SERVICE_LEN` | `15` | service truncate 長 |
| `MAX_TOOL_LEN` | `23` | tool truncate 長 |
| `MAX_FILE_LEN` | `63` | file truncate 長 |

---

## レビュー指摘の反映状況

### 反映済み（高優先度）

| 指摘 | 対策 |
|------|------|
| JSONL truncate 時のレースコンディション | rename + recreate 方式。空ファイル作成前に exists() チェック |
| 部分行読み取り | lastIndexOf("\n") で完全行のみ処理、remainder は次回に回す |
| offset/inode 不整合 | detectFileChange() で inode 変化・size 縮小を検出しリセット |
| .old の二重 rotate | .old 存在時は rotate 抑制 |
| Serial バックプレッシャー | 同セッション連続 tool_use は最新のみ送信 |

### 反映済み（中優先度）

| 指摘 | 対策 |
|------|------|
| settings.json マージ衝突 | 重複 command はスキップ、異なる hook は append + 警告 |
| Serial 再接続時の過去イベント | offset を末尾にスキップ |
| ログ戦略 | console.error("[daemon] ...") でシンプルなログ出力 |

### 意図的に見送り（YAGNI / ハッカソンスコープ外）

| 指摘 | 理由 |
|------|------|
| event-queue.ts 抽象化 | 過剰。ロジックは serial-daemon.ts にインライン |
| createMemoryEventQueue テスト用実装 | テストは実ファイル (tmpdir) で十分 |
| Adaptive polling | 100ms 固定で問題なし |
| ステータスファイル (status.json) | 消費者がいない |
| PID + ps コマンドライン検証 | process.kill(pid, 0) で十分 |
| 構造化 JSON ログ | console.error で十分 |
| Circuit Breaker パターン | 3秒再接続で十分 |
| systemd/launchd サービス化 | ハッカソンでは手動起動 |
