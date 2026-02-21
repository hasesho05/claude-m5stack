// Claude Code hooks から呼ばれる短命プロセス
// 起動コスト最小化のため import を最小限に保つ
// serialport は絶対に import しない

import { basename } from "path"
import { mkdirSync, appendFileSync } from "fs"
import { type HookInput, type TakoEvent, HOOK_EVENT_MAP, FIELD_LIMITS, TAKO_DIR, EVENT_PATH, isRecord } from "./types"
import { detectService } from "./detect-service"

// --- バリデーション ---

export const isValidHookInput = (data: unknown): data is HookInput => {
  if (!isRecord(data)) return false

  if (typeof data.session_id !== "string") return false
  if (data.session_id.length === 0 || data.session_id.length > 128) return false
  if (/[\x00-\x1f]/.test(data.session_id)) return false

  if (typeof data.cwd !== "string") return false
  if (!data.cwd.startsWith("/")) return false

  if (typeof data.hook_event_name !== "string") return false

  return true
}

// --- フィールド抽出 ---

const truncate = (str: string, limit: number): string => str.slice(0, limit)

export const extractToolName = (input: HookInput): string =>
  truncate(input.tool_name ?? "", FIELD_LIMITS.tool)

export const extractFileName = (input: HookInput): string => {
  if (input.tool_input == null) return ""

  // ツールによってファイルパスのフィールド名が異なる
  const filePath =
    (typeof input.tool_input.file_path === "string" && input.tool_input.file_path) ||
    (typeof input.tool_input.path === "string" && input.tool_input.path) ||
    (typeof input.tool_input.command === "string" && input.tool_input.command) ||
    ""

  return truncate(basename(filePath), FIELD_LIMITS.file)
}

// --- イベント変換 ---

export const toTakoEvent = (input: HookInput): TakoEvent | null => {
  const eventName = HOOK_EVENT_MAP[input.hook_event_name]
  if (eventName == null) return null

  const sessionId = truncate(input.session_id, FIELD_LIMITS.sessionId)
  const service = detectService(input.cwd)
  const ts = Math.floor(Date.now() / 1000)

  const baseEvent = { session_id: sessionId, service, ts }

  switch (eventName) {
    case "session_start":
      return { event: "session_start", ...baseEvent }
    case "prompt_submit":
      return { event: "prompt_submit", ...baseEvent }
    case "tool_use":
      return {
        event: "tool_use",
        ...baseEvent,
        tool: extractToolName(input),
        file: extractFileName(input)
      }
    case "tool_use_failure":
      return {
        event: "tool_use_failure",
        ...baseEvent,
        tool: extractToolName(input),
        error: truncate(input.error ?? "", 63)
      }
    case "stop":
      return { event: "stop", ...baseEvent }
    case "notification":
      return {
        event: "notification",
        ...baseEvent,
        message: truncate(input.message ?? "", 63)
      }
    case "subagent_start":
      return { event: "subagent_start", ...baseEvent }
    case "subagent_stop":
      return { event: "subagent_stop", ...baseEvent }
    case "session_end":
      return { event: "session_end", ...baseEvent }
    default: {
      // 網羅性チェック
      const _exhaustive: never = eventName
      return _exhaustive
    }
  }
}

// --- ディレクトリ確保 ---

const ensureTakoDir = () => {
  try {
    mkdirSync(TAKO_DIR, { mode: 0o700, recursive: true })
  } catch {
    // 既に存在する場合は無視
  }
}

// --- メイン ---

const main = async () => {
  let raw: string
  try {
    raw = await Bun.stdin.text()
  } catch (err) {
    console.error(`[hook-handler] stdin read failed: ${err}`)
    process.exit(1)
  }

  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch (err) {
    console.error(`[hook-handler] JSON parse failed: ${err}`)
    process.exit(1)
  }

  if (!isValidHookInput(data)) {
    console.error("[hook-handler] invalid hook input")
    process.exit(1)
  }

  const event = toTakoEvent(data)
  if (event == null) {
    // 未対応の hook_event_name → 無視して正常終了
    process.exit(0)
  }

  ensureTakoDir()

  // O_APPEND でアトミック追記（appendFileSync は O_APPEND を保証する）
  // JSON.stringify で再シリアライズ（改行・null文字の注入防止）
  const line = `${JSON.stringify(event)}\n`
  appendFileSync(EVENT_PATH, line, { mode: 0o600 })
}

// bun test 時は main() を実行しない
if (import.meta.main) {
  main()
}
