export type SessionState = "idle" | "booting" | "coding" | "thinking" | "done" | "error" | "waiting" | "bye"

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

export type Session = {
  id: string
  service: string
  state: SessionState
  lastUpdate: number
  doneTimer: number | null
  currentTool: string
  currentFile: string
  hasSubagent: boolean
}

export type SpriteSize = "large" | "small"

export type AnimationFrame = {
  pixels: number[]
  width: number
  height: number
}

export const COLOR = {
  transparent: 0xf81f,
  bodyMain: 0xd300,     // オレンジ #D06000
  highlight: 0xd300,    // bodyMainと同色（ハイライトなし）
  eyeWhite: 0xffff,
  pupil: 0x2104,        // 濃い茶 #201020（真っ黒より柔らかい）
  errorRed: 0xf986,
  background: 0x0000,   // 黒
  codeText: 0xa714,
  statusBar: 0x18e3,    // 暗めのグレー
  bubbleBg: 0x2965,     // 吹き出し背景（暗いブルーグレー）
  bubbleText: 0xdefb,   // 吹き出しテキスト（明るいグレー）
} as const

// スロットインデックスに対応する固定色（最大3スロット）
const SLOT_COLORS: number[] = [
  0xfc60,  // オレンジ
  0x07ff,  // シアン
  0xf813,  // ピンク
]

export const getSlotColor = (slotIndex: number): number =>
  SLOT_COLORS[slotIndex % SLOT_COLORS.length]

// RGB565の明度からバッジテキスト色を判定（明るい背景→黒、暗い背景→白）
export const getTagTextColor = (bgColor: number): number => {
  const r = (bgColor >> 11) & 0x1f
  const g = (bgColor >> 5) & 0x3f
  const b = bgColor & 0x1f
  const brightness = r * 2 + g + b * 2
  return brightness < 60 ? 0xffff : 0x0000
}
