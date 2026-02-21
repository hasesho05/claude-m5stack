import { createRenderer } from "./canvas-renderer"
import { updateAnimation } from "./animations"
import { calculateLayout, renderSessionRegion, renderIdleScreen, renderDivider } from "./screen-layout"
import {
  createSessionManager,
  handleEvent,
  updateTimers,
  getActiveSessionCount,
} from "./session-manager"
import type { SessionManagerState } from "./session-manager"
import type { TakoEvent } from "./types"

// --- Canvas初期化 ---
const canvas = document.getElementById("screen")
if (!(canvas instanceof HTMLCanvasElement)) throw new Error("Canvas element #screen not found")
const renderer = createRenderer(canvas)

// --- 状態 ---
let managerState: SessionManagerState = createSessionManager(Date.now())
let sessionCounter = 0

// --- ランダムデータ ---
const DEMO_SERVICES = ["Serval", "Giraffe", "Tiger", "Koala", "BQ View", "Penguin", "Flamingo"]
const TOOLS = ["Edit", "Write", "Read", "Bash", "Grep", "Glob", "Task"]
const FILES = ["handler.go", "main.ts", "index.html", "config.yaml", "auth.rs", "api.py", "schema.sql"]

const randomItem = <T>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)]
const nextSessionId = (): string => `session-${++sessionCounter}`

// --- イベントディスパッチ ---
const dispatch = (event: TakoEvent) => {
  managerState = handleEvent(managerState, event, Date.now())
}

// --- メインループ ---
let lastDrawTime = 0
const DRAW_INTERVAL = 50 // 50ms = 20fps

const loop = (timestamp: number) => {
  requestAnimationFrame(loop)

  if (timestamp - lastDrawTime < DRAW_INTERVAL) return
  lastDrawTime = timestamp

  const now = Date.now()

  // タイマー更新
  managerState = updateTimers(managerState, now)

  // アニメーション更新
  managerState = {
    ...managerState,
    idleAnimation: updateAnimation(managerState.idleAnimation, now),
    slots: managerState.slots.map((slot) => {
      if (slot == null) return null
      return { ...slot, animation: updateAnimation(slot.animation, now) }
    }),
  }

  // 描画
  const count = getActiveSessionCount(managerState)
  if (count === 0) {
    renderIdleScreen(renderer, managerState.idleAnimation)
  } else {
    const layout = calculateLayout(count)
    let regionIdx = 0
    for (let slotIdx = 0; slotIdx < managerState.slots.length; slotIdx++) {
      const slot = managerState.slots[slotIdx]
      if (slot == null) continue
      const region = layout[regionIdx]
      renderSessionRegion(renderer, region, slot.session, slot.animation, slotIdx)
      // 分割線
      if (count >= 2 && regionIdx < count - 1) {
        renderDivider(renderer, region.y + region.height - 1)
      }
      regionIdx++
    }
  }

  renderer.flush()

  // セッション数表示を更新
  updateStatusDisplay(count)
}

requestAnimationFrame(loop)

// --- 操作UI ---
const controls = document.getElementById("controls")
if (controls == null) throw new Error("Controls element #controls not found")

const createButton = (label: string, onClick: () => void): HTMLButtonElement => {
  const btn = document.createElement("button")
  btn.textContent = label
  btn.style.cssText = `
    padding: 6px 14px;
    background: #313244;
    color: #cdd6f4;
    border: 1px solid #45475a;
    border-radius: 4px;
    font-family: "Courier New", monospace;
    font-size: 13px;
    cursor: pointer;
  `
  btn.addEventListener("mouseenter", () => { btn.style.background = "#45475a" })
  btn.addEventListener("mouseleave", () => { btn.style.background = "#313244" })
  btn.addEventListener("click", onClick)
  return btn
}

// セッション追加
controls.appendChild(createButton("Add Session", () => {
  const id = nextSessionId()
  const service = randomItem(DEMO_SERVICES)
  dispatch({ event: "session_start", session_id: id, service, ts: Date.now() })
}))

// tool_use
controls.appendChild(createButton("Tool Use", () => {
  const slot = managerState.slots.find((s) => s != null)
  if (slot == null) return
  dispatch({
    event: "tool_use",
    session_id: slot.session.id,
    tool: randomItem(TOOLS),
    file: randomItem(FILES),
    service: slot.session.service,
    ts: Date.now(),
  })
}))

// 状態変更ボタン
const stateButtons: { label: string; event: TakoEvent["event"] }[] = [
  { label: "Thinking", event: "prompt_submit" },
  { label: "Done", event: "stop" },
  { label: "Error", event: "tool_use_failure" },
  { label: "Waiting", event: "notification" },
]

for (const { label, event } of stateButtons) {
  controls.appendChild(createButton(label, () => {
    const slot = managerState.slots.find((s) => s != null)
    if (slot == null) return
    const base = { session_id: slot.session.id, service: slot.session.service, ts: Date.now() }
    switch (event) {
      case "prompt_submit":
        dispatch({ event: "prompt_submit", ...base })
        break
      case "stop":
        dispatch({ event: "stop", ...base })
        break
      case "tool_use_failure":
        dispatch({ event: "tool_use_failure", tool: "Bash", error: "exit code 1", ...base })
        break
      case "notification":
        dispatch({ event: "notification", message: "Waiting for input", ...base })
        break
    }
  }))
}

// End Session
controls.appendChild(createButton("End Session", () => {
  const slot = managerState.slots.find((s) => s != null)
  if (slot == null) return
  dispatch({ event: "session_end", session_id: slot.session.id, service: slot.session.service, ts: Date.now() })
}))

// Auto Demo
controls.appendChild(createButton("Auto Demo", () => {
  const demoSequence = async () => {
    const id1 = nextSessionId()
    dispatch({ event: "session_start", session_id: id1, service: "Serval", ts: Date.now() })

    await delay(1500)
    dispatch({ event: "tool_use", session_id: id1, tool: "Read", file: "main.ts", service: "Serval", ts: Date.now() })

    await delay(1000)
    dispatch({ event: "tool_use", session_id: id1, tool: "Edit", file: "handler.go", service: "Serval", ts: Date.now() })

    await delay(800)
    const id2 = nextSessionId()
    dispatch({ event: "session_start", session_id: id2, service: "Giraffe", ts: Date.now() })

    await delay(1200)
    dispatch({ event: "tool_use", session_id: id2, tool: "Bash", file: "test.sh", service: "Giraffe", ts: Date.now() })

    await delay(1000)
    const id3 = nextSessionId()
    dispatch({ event: "session_start", session_id: id3, service: "Tiger", ts: Date.now() })

    await delay(1500)
    dispatch({ event: "tool_use_failure", session_id: id2, tool: "Bash", error: "exit 1", service: "Giraffe", ts: Date.now() })

    await delay(2000)
    dispatch({ event: "stop", session_id: id1, service: "Serval", ts: Date.now() })

    await delay(1000)
    dispatch({ event: "tool_use", session_id: id3, tool: "Write", file: "config.yaml", service: "Tiger", ts: Date.now() })

    await delay(2000)
    dispatch({ event: "stop", session_id: id3, service: "Tiger", ts: Date.now() })

    await delay(1500)
    dispatch({ event: "session_end", session_id: id2, service: "Giraffe", ts: Date.now() })
  }
  demoSequence()
}))

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

// --- ステータス表示 ---
const statusEl = document.createElement("div")
statusEl.style.cssText = `
  color: #6c7086;
  font-size: 12px;
  font-family: "Courier New", monospace;
  margin-top: 8px;
`
const parentEl = controls.parentElement
if (parentEl == null) throw new Error("Controls parent element not found")
parentEl.appendChild(statusEl)

const updateStatusDisplay = (count: number) => {
  statusEl.textContent = `Sessions: ${count}/3`
}
