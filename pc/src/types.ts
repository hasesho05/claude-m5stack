// --- simulator/src/types.ts と同期する型 ---
// イベント名・フィールド名を変更した場合、simulator 側と m5stack 側も必ず同期すること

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

// Claude Code hooks の stdin JSON（使用するフィールドのみ）
export type HookInput = {
  session_id: string
  cwd: string
  hook_event_name: string
  tool_name?: string
  tool_input?: Record<string, unknown>
  error?: string
  message?: string
}

// hook_event_name → TakoEvent.event のマッピング
export const HOOK_EVENT_MAP: Record<string, TakoEvent["event"]> = {
  SessionStart: "session_start",
  UserPromptSubmit: "prompt_submit",
  PostToolUse: "tool_use",
  PostToolUseFailure: "tool_use_failure",
  Stop: "stop",
  Notification: "notification",
  SubagentStart: "subagent_start",
  SubagentStop: "subagent_stop",
  SessionEnd: "session_end",
}

// フィールド長上限（M5Stack 固定長バッファに合わせる）
export const FIELD_LIMITS = {
  sessionId: 39,
  service: 15,
  tool: 23,
  file: 63,
} as const

// 共通型ガード
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value != null && !Array.isArray(value)

// ファイルパス・定数
const HOME = process.env.HOME
if (HOME == null) {
  console.error("HOME environment variable is not set")
  process.exit(1)
}
export const TAKO_DIR = `${HOME}/.claude-tako`
export const EVENT_PATH = `${TAKO_DIR}/events.jsonl`
export const PID_PATH = `${TAKO_DIR}/daemon.pid`
export const SERIAL_BAUD = 115200
export const POLL_INTERVAL_MS = 100
export const MAX_FILE_SIZE_BYTES = 512 * 1024 // 512KB
export const RECONNECT_INTERVAL_MS = 3_000
