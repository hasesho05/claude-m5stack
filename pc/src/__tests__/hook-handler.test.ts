import { describe, expect, test } from "bun:test"
import {
  isValidHookInput,
  extractToolName,
  extractFileName,
  toTakoEvent,
} from "../hook-handler"
import type { HookInput } from "../types"

const validInput = {
  session_id: "abc-123",
  cwd: "/Users/foo/project",
  hook_event_name: "PostToolUse",
}

describe("isValidHookInput", () => {
  test("正常な入力を受理する", () => {
    expect(isValidHookInput(validInput)).toBe(true)
  })

  test("null を拒否する", () => {
    expect(isValidHookInput(null)).toBe(false)
  })

  test("文字列を拒否する", () => {
    expect(isValidHookInput("not an object")).toBe(false)
  })

  test("session_id が空文字で拒否する", () => {
    expect(isValidHookInput({ ...validInput, session_id: "" })).toBe(false)
  })

  test("session_id が128文字超で拒否する", () => {
    expect(isValidHookInput({ ...validInput, session_id: "x".repeat(129) })).toBe(false)
  })

  test("session_id に制御文字が含まれると拒否する", () => {
    expect(isValidHookInput({ ...validInput, session_id: "abc\x00def" })).toBe(false)
    expect(isValidHookInput({ ...validInput, session_id: "abc\ndef" })).toBe(false)
  })

  test("cwd が / で始まらないと拒否する", () => {
    expect(isValidHookInput({ ...validInput, cwd: "relative/path" })).toBe(false)
  })

  test("hook_event_name が欠損で拒否する", () => {
    const { hook_event_name: _, ...rest } = validInput
    expect(isValidHookInput(rest)).toBe(false)
  })
})

// --- extract 系関数 ---

const makeHookInput = (overrides: Partial<HookInput> = {}): HookInput => ({
  session_id: "test-session",
  cwd: "/Users/foo/project",
  hook_event_name: "PostToolUse",
  ...overrides,
})

describe("extractToolName", () => {
  test("tool_name を返す", () => {
    expect(extractToolName(makeHookInput({ tool_name: "Read" }))).toBe("Read")
  })

  test("tool_name が未定義なら空文字を返す", () => {
    expect(extractToolName(makeHookInput())).toBe("")
  })

  test("23文字を超える場合は切り詰める", () => {
    const longName = "a".repeat(30)
    expect(extractToolName(makeHookInput({ tool_name: longName }))).toBe("a".repeat(23))
  })
})

describe("extractFileName", () => {
  test("tool_input.file_path からベースネームを抽出する", () => {
    expect(extractFileName(makeHookInput({
      tool_input: { file_path: "/Users/foo/project/src/main.ts" },
    }))).toBe("main.ts")
  })

  test("tool_input.path からベースネームを抽出する", () => {
    expect(extractFileName(makeHookInput({
      tool_input: { path: "/Users/foo/README.md" },
    }))).toBe("README.md")
  })

  test("tool_input.command から値を抽出する", () => {
    expect(extractFileName(makeHookInput({
      tool_input: { command: "bun test" },
    }))).toBe("bun test")
  })

  test("tool_input が null なら空文字を返す", () => {
    expect(extractFileName(makeHookInput())).toBe("")
  })

  test("63文字を超える場合は切り詰める", () => {
    const longPath = `/path/${"a".repeat(70)}.ts`
    const result = extractFileName(makeHookInput({ tool_input: { file_path: longPath } }))
    expect(result.length).toBeLessThanOrEqual(63)
  })
})

// --- toTakoEvent ---

describe("toTakoEvent", () => {
  test("SessionStart → session_start イベントに変換", () => {
    const result = toTakoEvent(makeHookInput({ hook_event_name: "SessionStart" }))
    expect(result).not.toBeNull()
    expect(result!.event).toBe("session_start")
    expect(result!.session_id).toBe("test-session")
    expect(result!.service).toBe("project")
  })

  test("PostToolUse → tool_use イベントに変換（tool, file 付き）", () => {
    const result = toTakoEvent(makeHookInput({
      hook_event_name: "PostToolUse",
      tool_name: "Read",
      tool_input: { file_path: "/src/main.ts" },
    }))
    expect(result).not.toBeNull()
    expect(result!.event).toBe("tool_use")
    if (result!.event === "tool_use") {
      expect(result.tool).toBe("Read")
      expect(result.file).toBe("main.ts")
    }
  })

  test("PostToolUseFailure → tool_use_failure イベントに変換", () => {
    const result = toTakoEvent(makeHookInput({
      hook_event_name: "PostToolUseFailure",
      tool_name: "Bash",
      error: "command failed",
    }))
    expect(result).not.toBeNull()
    expect(result!.event).toBe("tool_use_failure")
    if (result!.event === "tool_use_failure") {
      expect(result.tool).toBe("Bash")
      expect(result.error).toBe("command failed")
    }
  })

  test("Notification → notification イベントに変換", () => {
    const result = toTakoEvent(makeHookInput({
      hook_event_name: "Notification",
      message: "task done",
    }))
    expect(result).not.toBeNull()
    expect(result!.event).toBe("notification")
    if (result!.event === "notification") {
      expect(result.message).toBe("task done")
    }
  })

  test("全9イベントが変換できる", () => {
    const eventNames = [
      "SessionStart", "UserPromptSubmit", "PostToolUse",
      "PostToolUseFailure", "Stop", "Notification",
      "SubagentStart", "SubagentStop", "SessionEnd",
    ]
    for (const name of eventNames) {
      const result = toTakoEvent(makeHookInput({ hook_event_name: name }))
      expect(result).not.toBeNull()
    }
  })

  test("未知の hook_event_name で null を返す", () => {
    expect(toTakoEvent(makeHookInput({ hook_event_name: "UnknownEvent" }))).toBeNull()
  })

  test("session_id が39文字を超える場合は切り詰める", () => {
    const longId = "s".repeat(50)
    const result = toTakoEvent(makeHookInput({
      hook_event_name: "SessionStart",
      session_id: longId,
    }))
    expect(result).not.toBeNull()
    expect(result!.session_id.length).toBeLessThanOrEqual(39)
  })

  test("ts が数値（Unix秒）で設定される", () => {
    const result = toTakoEvent(makeHookInput({ hook_event_name: "Stop" }))
    expect(result).not.toBeNull()
    expect(typeof result!.ts).toBe("number")
    expect(result!.ts).toBeGreaterThan(0)
  })
})
