// テスト用イベント連続送信スクリプト
// ~/.claude-tako/events.jsonl に直接書き込む（hook-handler を経由しない）

import { appendFileSync, mkdirSync, writeFileSync } from "fs"
import type { TakoEvent } from "../src/types"
import { TAKO_DIR, EVENT_PATH } from "../src/types"

const sleep = (ms: number) => Bun.sleep(ms)

const writeEvent = (event: TakoEvent) => {
  const line = `${JSON.stringify(event)}\n`
  appendFileSync(EVENT_PATH, line, { mode: 0o600 })

  const sessionIdShort = event.session_id.slice(0, 8)
  const toolName = "tool" in event ? event.tool : ""
  console.log(`  → ${event.event} (${sessionIdShort}...) ${toolName}`)
}

const now = () => Math.floor(Date.now() / 1000)

// --- シナリオ定義 ---

const singleSessionScenario = async () => {
  console.log("\n=== Single Session Scenario ===\n")

  const sid = "test-single-001"
  const svc = "myapp"

  writeEvent({ event: "session_start", session_id: sid, service: svc, ts: now() })
  await sleep(1000)

  writeEvent({ event: "prompt_submit", session_id: sid, service: svc, ts: now() })
  await sleep(500)

  writeEvent({ event: "tool_use", session_id: sid, tool: "Read", file: "main.ts", service: svc, ts: now() })
  await sleep(800)

  writeEvent({ event: "tool_use", session_id: sid, tool: "Edit", file: "handler.go", service: svc, ts: now() })
  await sleep(800)

  writeEvent({ event: "tool_use", session_id: sid, tool: "Bash", file: "npm test", service: svc, ts: now() })
  await sleep(1000)

  writeEvent({ event: "stop", session_id: sid, service: svc, ts: now() })
  console.log("  (waiting 10s for done timer...)")
  await sleep(10000)

  writeEvent({ event: "session_end", session_id: sid, service: svc, ts: now() })
  await sleep(1000)

  console.log("  Done.\n")
}

const multiSessionScenario = async () => {
  console.log("\n=== Multi Session Scenario (3 sessions) ===\n")

  const sessions = [
    { id: "test-multi-001", service: "frontend" },
    { id: "test-multi-002", service: "backend" },
    { id: "test-multi-003", service: "infra" },
  ]

  // 3セッション順次起動
  await startSessions(sessions)
  await sleep(500)

  // 各セッションで tool_use
  await executeToolUses(sessions)

  // セッション状態変更
  await simulateSessionStates(sessions)

  // 全セッション終了
  await endSessions(sessions)

  console.log("  Done.\n")
}

const startSessions = async (sessions: Array<{ id: string; service: string }>): Promise<void> => {
  for (const session of sessions) {
    writeEvent({
      event: "session_start",
      session_id: session.id,
      service: session.service,
      ts: now()
    })
    await sleep(500)
  }
}

const executeToolUses = async (sessions: Array<{ id: string; service: string }>): Promise<void> => {
  const toolActions = [
    { session: sessions[0]!, tool: "Edit", file: "App.tsx" },
    { session: sessions[1]!, tool: "Bash", file: "go test" },
    { session: sessions[2]!, tool: "Read", file: "main.tf" },
  ]

  for (const action of toolActions) {
    writeEvent({
      event: "tool_use",
      session_id: action.session.id,
      tool: action.tool,
      file: action.file,
      service: action.session.service,
      ts: now()
    })
    await sleep(300)
  }
  await sleep(400)
}

const simulateSessionStates = async (sessions: Array<{ id: string; service: string }>): Promise<void> => {
  // セッション1 完了
  writeEvent({
    event: "stop",
    session_id: sessions[0]!.id,
    service: sessions[0]!.service,
    ts: now()
  })
  await sleep(2000)

  // セッション2 エラー
  writeEvent({
    event: "tool_use_failure",
    session_id: sessions[1]!.id,
    tool: "Bash",
    error: "exit code 1",
    service: sessions[1]!.service,
    ts: now()
  })
  await sleep(2000)

  // セッション3 通知（入力待ち）
  writeEvent({
    event: "notification",
    session_id: sessions[2]!.id,
    message: "Waiting for input",
    service: sessions[2]!.service,
    ts: now()
  })
  await sleep(2000)
}

const endSessions = async (sessions: Array<{ id: string; service: string }>): Promise<void> => {
  for (const session of sessions) {
    writeEvent({
      event: "stop",
      session_id: session.id,
      service: session.service,
      ts: now()
    })
    await sleep(500)
  }

  console.log("  (waiting 10s for done timers...)")
  await sleep(10000)

  for (const session of sessions) {
    writeEvent({
      event: "session_end",
      session_id: session.id,
      service: session.service,
      ts: now()
    })
    await sleep(300)
  }
  await sleep(700)
}

const subagentScenario = async () => {
  console.log("\n=== Subagent Scenario ===\n")

  const sid = "test-subagent-001"
  const svc = "myapp"

  writeEvent({ event: "session_start", session_id: sid, service: svc, ts: now() })
  await sleep(500)

  writeEvent({ event: "prompt_submit", session_id: sid, service: svc, ts: now() })
  await sleep(500)

  writeEvent({ event: "subagent_start", session_id: sid, service: svc, ts: now() })
  await sleep(1500)

  writeEvent({ event: "tool_use", session_id: sid, tool: "Grep", file: "*.ts", service: svc, ts: now() })
  await sleep(800)

  writeEvent({ event: "subagent_stop", session_id: sid, service: svc, ts: now() })
  await sleep(500)

  writeEvent({ event: "stop", session_id: sid, service: svc, ts: now() })
  await sleep(3000)

  writeEvent({ event: "session_end", session_id: sid, service: svc, ts: now() })
  await sleep(500)

  console.log("  Done.\n")
}

// --- デモ再生（会場フォールバック用） ---

const demoScenario = async () => {
  console.log("\n=== Demo Replay ===\n")

  // シングル → マルチ → サブエージェントを連続再生
  await singleSessionScenario()
  await multiSessionScenario()
  await subagentScenario()

  console.log("=== Demo Complete ===\n")
}

// --- メイン ---

const main = async () => {
  mkdirSync(TAKO_DIR, { mode: 0o700, recursive: true })

  const isDemo = process.argv.includes("--demo")
  const scenario = process.argv[2]

  if (isDemo) {
    await demoScenario()
    return
  }

  switch (scenario) {
    case "single":
      await singleSessionScenario()
      break
    case "multi":
      await multiSessionScenario()
      break
    case "subagent":
      await subagentScenario()
      break
    default:
      console.log("Usage: bun run scripts/test-sequence.ts <scenario>")
      console.log("")
      console.log("Scenarios:")
      console.log("  single    — 1 session lifecycle")
      console.log("  multi     — 3 concurrent sessions")
      console.log("  subagent  — session with subagent")
      console.log("  --demo    — replay all scenarios (for demo)")
      break
  }
}

main()
