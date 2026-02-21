// serial-daemon.ts — 常駐プロセス
// JSONL ファイルキューを 100ms ポーリングで監視し、Serial に送信する

import { rename, unlink, stat } from "fs/promises"
import { writeFileSync, existsSync, readFileSync, mkdirSync } from "fs"
import {
  TAKO_DIR,
  EVENT_PATH,
  PID_PATH,
  POLL_INTERVAL_MS,
  MAX_FILE_SIZE_BYTES,
  RECONNECT_INTERVAL_MS,
} from "./types"
import { type SerialConnection, findTakoPort, connectSerial, createDryRunSerial } from "./serial"

// --- ログ ---

const log = (level: "info" | "warn" | "error", msg: string) => {
  const ts = new Date().toISOString()
  console.error(`[${ts}] [daemon] [${level}] ${msg}`)
}

// --- PID 管理 ---

const isDaemonRunning = (): boolean => {
  if (!existsSync(PID_PATH)) return false

  const pid = parsePidFile()
  if (pid == null) return false

  return isProcessRunning(pid)
}

const parsePidFile = (): number | null => {
  try {
    const content = readFileSync(PID_PATH, "utf-8").trim()
    const pid = parseInt(content, 10)
    return Number.isNaN(pid) ? null : pid
  } catch {
    return null
  }
}

const isProcessRunning = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

const writePid = () => {
  writeFileSync(PID_PATH, String(process.pid), { mode: 0o600 })
}

const removePid = () => {
  unlink(PID_PATH).catch(() => {})
}

// --- ファイルキュー読み取り ---

type QueueState = {
  offset: number
  inode: number
}

type ReadResult = {
  lines: string[]
  newOffset: number
}

export const detectFileChange = async (
  filePath: string,
  state: QueueState
): Promise<"unchanged" | "rotated" | "truncated" | "missing"> => {
  try {
    const stats = await stat(filePath)
    if (stats.ino !== state.inode) return "rotated"
    if (stats.size < state.offset) return "truncated"
    return "unchanged"
  } catch {
    return "missing"
  }
}

export const readFrom = async (filePath: string, offset: number, expectedInode?: number): Promise<ReadResult> => {
  try {
    // inode を検証してから読み取る（detectFileChange との TOCTOU 防止）
    const stats = await stat(filePath)
    if (expectedInode != null && stats.ino !== expectedInode) {
      // ファイルが読み取り直前に置換された → offset 据え置きで次回に回す
      return { lines: [], newOffset: offset }
    }
    if (stats.size <= offset) return { lines: [], newOffset: offset }

    const file = Bun.file(filePath)
    const buffer = await file.slice(offset, stats.size).text()
    return parseBuffer(buffer, offset)
  } catch {
    return { lines: [], newOffset: offset }
  }
}

const parseBuffer = (buffer: string, offset: number): ReadResult => {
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

// --- rotate ---

const ARCHIVE_PATH = `${EVENT_PATH}.old`

const rotateIfNeeded = async (): Promise<boolean> => {
  // 前回の .old がまだ残っている場合は rotate しない
  if (existsSync(ARCHIVE_PATH)) return false

  try {
    const stats = await stat(EVENT_PATH)
    if (stats.size <= MAX_FILE_SIZE_BYTES) return false
  } catch {
    return false
  }

  try {
    await rename(EVENT_PATH, ARCHIVE_PATH)

    // hook-handler が O_APPEND でファイルを自動作成済みの場合は上書きしない
    if (!existsSync(EVENT_PATH)) {
      writeFileSync(EVENT_PATH, "", { mode: 0o600 })
    }

    log("info", "rotated events.jsonl")
    return true
  } catch (err) {
    log("error", `rotate failed: ${err}`)
    return false
  }
}

const processArchive = async (serial: SerialConnection, fromOffset: number) => {
  // .old ファイルの残りを読み取り → 送信 → 削除
  if (!existsSync(ARCHIVE_PATH)) return

  try {
    const { lines } = await readFrom(ARCHIVE_PATH, fromOffset)
    const deduped = deduplicateEvents(lines)
    let allSent = true
    for (const line of deduped) {
      if (!serial.isConnected()) {
        allSent = false
        break
      }
      try {
        await serial.write(`${line}\n`)
      } catch {
        allSent = false
        break
      }
    }

    // 全件送信成功した場合のみ .old を削除
    if (allSent) {
      await unlink(ARCHIVE_PATH)
      log("info", "archive processed and deleted")
    } else {
      log("warn", "archive partially sent, keeping for retry")
    }
  } catch (err) {
    log("error", `archive processing failed: ${err}`)
  }
}

// --- バックプレッシャー対策 ---

const tryParseJson = (line: string): Record<string, unknown> | null => {
  try {
    const parsed: unknown = JSON.parse(line)
    if (typeof parsed !== "object" || parsed == null || Array.isArray(parsed)) return null
    return parsed as Record<string, unknown>
  } catch {
    return null
  }
}

// 同一セッションの連続 tool_use は最新のみ送信
export const deduplicateEvents = (lines: string[]): string[] => {
  const result: string[] = []

  for (let i = 0; i < lines.length; i++) {
    const currentLine = lines[i]
    if (currentLine == null) continue

    const nextLine = lines[i + 1]
    const current = tryParseJson(currentLine)
    const next = nextLine != null ? tryParseJson(nextLine) : null

    const shouldSkip =
      current?.event === "tool_use" &&
      next?.event === "tool_use" &&
      current?.session_id === next?.session_id

    if (!shouldSkip) {
      result.push(currentLine)
    }
  }

  return result
}

// --- Serial 接続管理 ---

const connectWithRetry = async (dryRun: boolean): Promise<SerialConnection> => {
  if (dryRun) {
    log("info", "dry-run mode: output to stdout")
    return createDryRunSerial()
  }

  while (true) {
    const connection = await attemptConnection()
    if (connection != null) return connection

    await Bun.sleep(RECONNECT_INTERVAL_MS)
  }
}

const attemptConnection = async (): Promise<SerialConnection | null> => {
  const portPath = await findTakoPort()
  if (portPath == null) {
    log("warn", "no M5Stack port found, retrying...")
    return null
  }

  try {
    const conn = await connectSerial(portPath)
    log("info", `connected to ${portPath}`)
    return conn
  } catch (err) {
    log("error", `connection failed: ${err}, retrying...`)
    return null
  }
}

// --- メインループ ---

type DaemonContext = {
  serial: SerialConnection
  queueState: QueueState
  dryRun: boolean
}

const main = async () => {
  const dryRun = process.argv.includes("--dry-run")

  // 環境準備
  mkdirSync(TAKO_DIR, { mode: 0o700, recursive: true })

  // 既存デーモンチェック
  if (isDaemonRunning()) {
    log("error", "daemon is already running")
    process.exit(1)
  }
  writePid()

  // JSONL ファイルが存在しなければ作成（既存イベントは破棄せず offset スキップで対応）
  if (!existsSync(EVENT_PATH)) {
    writeFileSync(EVENT_PATH, "", { mode: 0o600 })
  }

  const serial = await connectWithRetry(dryRun)
  const queueState = await initializeQueueState()
  const context: DaemonContext = { serial, queueState, dryRun }

  setupShutdownHandlers(context)
  setupReconnectHandler(context)

  log("info", `daemon started (pid: ${process.pid}, dry-run: ${dryRun})`)

  await runPollingLoop(context)
}

const initializeQueueState = async (): Promise<QueueState> => {
  const queueState: QueueState = { offset: 0, inode: 0 }

  try {
    const stats = await stat(EVENT_PATH)
    // 起動時は末尾にスキップ（ダウンタイム中の古いイベントを再送しない）
    queueState.offset = stats.size
    queueState.inode = stats.ino
  } catch {
    // ファイルが存在しない場合は初期値のまま
  }

  return queueState
}

const SHUTDOWN_TIMEOUT_MS = 2_000

const setupShutdownHandlers = (context: DaemonContext): void => {
  const shutdown = async () => {
    log("info", "shutting down")
    // serial.close() がハングした場合に備えてタイムアウトで強制終了
    setTimeout(() => process.exit(1), SHUTDOWN_TIMEOUT_MS)
    await context.serial.close()
    removePid()
    process.exit(0)
  }

  process.on("SIGTERM", shutdown)
  process.on("SIGINT", shutdown)
  process.on("SIGHUP", shutdown)
}

const setupReconnectHandler = (context: DaemonContext): void => {
  let isReconnecting = false

  const reconnectHandler = async () => {
    if (isReconnecting) return
    isReconnecting = true

    log("warn", "serial disconnected")
    context.serial = await connectWithRetry(context.dryRun)
    context.serial.onDisconnect(reconnectHandler)
    await skipToCurrentEnd(context.queueState)

    isReconnecting = false
  }

  context.serial.onDisconnect(reconnectHandler)
}

const runPollingLoop = async (context: DaemonContext): Promise<void> => {
  while (true) {
    // .old ファイルが残っている場合は先に処理する（前回の processArchive 失敗のリトライ）
    // リトライ時は offset=0 で全件読み取り（重複送信は可視化用途で許容）
    await processArchive(context.serial, 0)
    await handleFileChanges(context.serial, context.queueState)
    await sendPendingEvents(context.serial, context.queueState)
    await rotateIfNeeded()
    await Bun.sleep(POLL_INTERVAL_MS)
  }
}

const handleFileChanges = async (serial: SerialConnection, queueState: QueueState): Promise<void> => {
  const change = await detectFileChange(EVENT_PATH, queueState)

  switch (change) {
    case "rotated":
      // ローテーション処理
      await processArchive(serial, queueState.offset)
      await updateQueueState(queueState, 0)
      break
    case "truncated":
      // ファイルが切り詰められた
      log("warn", "file truncated, offset reset")
      await updateQueueState(queueState, 0)
      break
    case "missing":
      queueState.offset = 0
      queueState.inode = 0
      break
    case "unchanged":
      // 通常の差分読み取り
      break
    default: {
      const _exhaustive: never = change
      log("error", `unexpected file change: ${_exhaustive}`)
    }
  }
}

const updateQueueState = async (queueState: QueueState, offset: number): Promise<void> => {
  try {
    const stats = await stat(EVENT_PATH)
    queueState.offset = offset
    queueState.inode = stats.ino
  } catch {
    queueState.offset = 0
    queueState.inode = 0
  }
}

const skipToCurrentEnd = async (queueState: QueueState): Promise<void> => {
  try {
    const stats = await stat(EVENT_PATH)
    queueState.offset = stats.size
    queueState.inode = stats.ino
    log("info", `reconnected, skipping to offset ${queueState.offset}`)
  } catch {
    queueState.offset = 0
    queueState.inode = 0
  }
}

const sendPendingEvents = async (serial: SerialConnection, queueState: QueueState): Promise<void> => {
  const { lines, newOffset } = await readFrom(EVENT_PATH, queueState.offset, queueState.inode)
  if (lines.length === 0) return

  const deduped = deduplicateEvents(lines)
  let allSent = true
  for (const line of deduped) {
    if (!serial.isConnected()) {
      allSent = false
      break
    }

    try {
      await serial.write(`${line}\n`)
    } catch (err) {
      log("error", `serial write failed: ${err}`)
      allSent = false
      break
    }
  }

  // 全件送信成功した場合のみ offset を進める
  // 失敗時は次回ポーリングで再読み取り・再送信する
  if (allSent) {
    queueState.offset = newOffset
  }
}

if (import.meta.main) {
  main()
}
