import { describe, expect, test, beforeEach, afterEach } from "bun:test"
import { deduplicateEvents, detectFileChange, readFrom } from "../serial-daemon"
import { writeFileSync, unlinkSync, mkdirSync, statSync } from "fs"
import { join } from "path"
import { tmpdir } from "os"

// --- deduplicateEvents ---

const makeToolUse = (sessionId: string, tool: string) =>
  JSON.stringify({ event: "tool_use", session_id: sessionId, tool, file: "main.ts", service: "proj", ts: 1 })

const makeStop = (sessionId: string) =>
  JSON.stringify({ event: "stop", session_id: sessionId, service: "proj", ts: 1 })

describe("deduplicateEvents", () => {
  test("同一セッションの連続 tool_use は最後の1つだけ残る", () => {
    const lines = [
      makeToolUse("s1", "Read"),
      makeToolUse("s1", "Edit"),
      makeToolUse("s1", "Write"),
    ]
    const result = deduplicateEvents(lines)
    expect(result).toEqual([makeToolUse("s1", "Write")])
  })

  test("異なるセッションの tool_use は両方残る", () => {
    const lines = [
      makeToolUse("s1", "Read"),
      makeToolUse("s2", "Edit"),
    ]
    const result = deduplicateEvents(lines)
    expect(result).toEqual(lines)
  })

  test("tool_use 以外のイベントは集約されない", () => {
    const lines = [
      makeStop("s1"),
      makeStop("s1"),
    ]
    const result = deduplicateEvents(lines)
    expect(result).toEqual(lines)
  })

  test("tool_use と stop が交互の場合は全て残る", () => {
    const lines = [
      makeToolUse("s1", "Read"),
      makeStop("s1"),
      makeToolUse("s1", "Edit"),
    ]
    const result = deduplicateEvents(lines)
    expect(result).toEqual(lines)
  })

  test("空配列は空配列を返す", () => {
    expect(deduplicateEvents([])).toEqual([])
  })

  test("不正な JSON 行は保持される（パース失敗 → 集約対象外）", () => {
    const lines = ["not json", makeToolUse("s1", "Read")]
    const result = deduplicateEvents(lines)
    expect(result).toEqual(lines)
  })
})

// --- detectFileChange / readFrom ---

const TEST_DIR = join(tmpdir(), "claude-tako-test")
const TEST_FILE = join(TEST_DIR, "test-events.jsonl")

const cleanup = () => {
  try { unlinkSync(TEST_FILE) } catch { /* ignore */ }
}

describe("detectFileChange", () => {
  beforeEach(() => {
    mkdirSync(TEST_DIR, { recursive: true })
    cleanup()
  })

  afterEach(cleanup)

  test("ファイル不在 → missing", async () => {
    const result = await detectFileChange(TEST_FILE, { offset: 0, inode: 0 })
    expect(result).toBe("missing")
  })

  test("inode が同じでサイズ以上 → unchanged", async () => {
    writeFileSync(TEST_FILE, "line1\n")
    const stats = statSync(TEST_FILE)
    const result = await detectFileChange(TEST_FILE, { offset: 0, inode: stats.ino })
    expect(result).toBe("unchanged")
  })

  test("inode が変わった → rotated", async () => {
    writeFileSync(TEST_FILE, "line1\n")
    // inode 999999999 は実在しないので必ず不一致
    const result = await detectFileChange(TEST_FILE, { offset: 0, inode: 999999999 })
    expect(result).toBe("rotated")
  })

  test("サイズが offset より小さい → truncated", async () => {
    writeFileSync(TEST_FILE, "x")
    const stats = statSync(TEST_FILE)
    const result = await detectFileChange(TEST_FILE, { offset: 1000, inode: stats.ino })
    expect(result).toBe("truncated")
  })
})

describe("readFrom", () => {
  beforeEach(() => {
    mkdirSync(TEST_DIR, { recursive: true })
    cleanup()
  })

  afterEach(cleanup)

  test("offset 0 から全行を読み取る", async () => {
    writeFileSync(TEST_FILE, "line1\nline2\nline3\n")
    const { lines, newOffset } = await readFrom(TEST_FILE, 0)
    expect(lines).toEqual(["line1", "line2", "line3"])
    expect(newOffset).toBeGreaterThan(0)
  })

  test("途中の offset から差分のみ読み取る", async () => {
    const first = "line1\n"
    writeFileSync(TEST_FILE, first)
    const firstOffset = new TextEncoder().encode(first).byteLength

    // 追記
    const fd = Bun.file(TEST_FILE)
    writeFileSync(TEST_FILE, `${first}line2\nline3\n`)

    const { lines } = await readFrom(TEST_FILE, firstOffset)
    expect(lines).toEqual(["line2", "line3"])
  })

  test("不完全な行（末尾に改行なし）は読み飛ばす", async () => {
    writeFileSync(TEST_FILE, "complete\nincomplete")
    const { lines } = await readFrom(TEST_FILE, 0)
    expect(lines).toEqual(["complete"])
  })

  test("空ファイルでは空配列を返す", async () => {
    writeFileSync(TEST_FILE, "")
    const { lines, newOffset } = await readFrom(TEST_FILE, 0)
    expect(lines).toEqual([])
    expect(newOffset).toBe(0)
  })

  test("存在しないファイルでは空配列を返す", async () => {
    const { lines, newOffset } = await readFrom("/tmp/nonexistent-file-xyz.jsonl", 0)
    expect(lines).toEqual([])
    expect(newOffset).toBe(0)
  })
})
