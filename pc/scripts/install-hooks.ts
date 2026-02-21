// Claude Code の ~/.claude/settings.json に hooks 設定をインストールする
// 既存設定は上書きしない（マージ + 衝突検出）

import { existsSync, readFileSync, writeFileSync, mkdirSync } from "fs"
import { dirname, resolve } from "path"
import { isRecord } from "../src/types"

const SETTINGS_PATH = resolve(`${process.env.HOME}/.claude/settings.json`)
const HOOK_HANDLER_PATH = resolve(dirname(import.meta.dir), "src/hook-handler.ts")

// bun のフルパスを取得
const BUN_PATH = process.execPath

const HOOK_EVENTS = [
  "SessionStart",
  "UserPromptSubmit",
  "PostToolUse",
  "PostToolUseFailure",
  "Stop",
  "Notification",
  "SubagentStart",
  "SubagentStop",
  "SessionEnd",
] as const

type HookEntry = {
  type: string
  command: string
  timeout: number
  async: boolean
}

type HookGroup = {
  matcher: string
  hooks: HookEntry[]
}

// パスにスペースが含まれる環境を考慮してクォート
const createHookCommand = (): string => `"${BUN_PATH}" "${HOOK_HANDLER_PATH}"`

const createHookConfig = (): HookGroup => ({
  matcher: "",
  hooks: [
    {
      type: "command",
      command: createHookCommand(),
      timeout: 10,
      async: true,
    },
  ],
})

// --- 型ガード ---

const isHookGroupArray = (value: unknown): value is HookGroup[] =>
  Array.isArray(value) && value.every(
    (item) => isRecord(item) && "hooks" in item
  )

// --- 設定読み込み ---

const loadSettings = (): Record<string, unknown> => {
  if (!existsSync(SETTINGS_PATH)) return {}

  try {
    const content = readFileSync(SETTINGS_PATH, "utf-8")
    const parsed: unknown = JSON.parse(content)
    if (!isRecord(parsed)) return {}
    return parsed
  } catch {
    console.error(`Warning: failed to parse ${SETTINGS_PATH}, starting fresh`)
    return {}
  }
}

// --- マージ ---

const mergeHooks = (
  existingHooks: Record<string, unknown>,
  command: string
): { merged: Record<string, unknown>; warnings: string[]; added: string[] } => {
  const merged: Record<string, unknown> = { ...existingHooks }
  const warnings: string[] = []
  const added: string[] = []

  for (const eventName of HOOK_EVENTS) {
    const result = mergeHookForEvent(eventName, merged[eventName], command)

    if (result.warning) warnings.push(`  ${eventName}: ${result.warning}`)
    if (result.added) added.push(eventName)
    if (result.updated) merged[eventName] = result.updated
  }

  return { merged, warnings, added }
}

const mergeHookForEvent = (
  _eventName: string,
  existing: unknown,
  command: string
): { warning?: string; added?: boolean; updated?: unknown[] } => {
  if (!isHookGroupArray(existing) || existing.length === 0) {
    return { added: true, updated: [createHookConfig()] }
  }

  const alreadyInstalled = existing.some((group) =>
    group.hooks?.some((h) => h.command === command)
  )

  if (alreadyInstalled) {
    return { warning: "already installed, skipping" }
  }

  return {
    warning: "existing hooks found, appending",
    added: true,
    updated: [...existing, createHookConfig()],
  }
}

// --- メイン ---

const main = () => {
  console.log("Claude Tako Monitor — hooks installer")
  console.log("")

  // hook-handler の存在確認
  if (!existsSync(HOOK_HANDLER_PATH)) {
    console.error(`Error: hook-handler not found at ${HOOK_HANDLER_PATH}`)
    process.exit(1)
  }

  const command = createHookCommand()
  console.log(`Hook command: ${command}`)
  console.log(`Settings file: ${SETTINGS_PATH}`)
  console.log("")

  // 設定読み込み
  const settings = loadSettings()
  const rawHooks = settings.hooks
  const existingHooks: Record<string, unknown> =
    isRecord(rawHooks) ? rawHooks : {}

  // マージ
  const { merged, warnings, added } = mergeHooks(existingHooks, command)

  if (warnings.length > 0) {
    console.log("Warnings:")
    for (const w of warnings) {
      console.log(w)
    }
    console.log("")
  }

  if (added.length === 0) {
    console.log("All hooks already installed. Nothing to do.")
    return
  }

  // 書き込み
  const newSettings = { ...settings, hooks: merged }

  try {
    mkdirSync(dirname(SETTINGS_PATH), { recursive: true })
    writeFileSync(SETTINGS_PATH, `${JSON.stringify(newSettings, null, 2)}\n`, { mode: 0o600 })
  } catch (err) {
    console.error(`Error: failed to write settings file: ${err}`)
    process.exit(1)
  }

  console.log(`Installed hooks for: ${added.join(", ")}`)
  console.log("")
  console.log("Done! Restart Claude Code to activate hooks.")
}

main()
