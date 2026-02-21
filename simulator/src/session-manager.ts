import type { Session, SessionState, TakoEvent } from "./types"
import type { AnimationState } from "./animations"
import { createAnimation } from "./animations"

export type SessionSlot = {
  session: Session
  animation: AnimationState
}

export type SessionManagerState = {
  slots: (SessionSlot | null)[]
  idleAnimation: AnimationState
}

const DONE_TIMEOUT_MS = 10_000
const ZOMBIE_TIMEOUT_MS = 5 * 60 * 1_000
const MAX_SLOTS = 3

// bye/done 状態からの遷移を許可しない（退場中・完了済みのセッションを復活させない）
const TERMINAL_STATES: Set<SessionState> = new Set(["bye", "done"])

export const createSessionManager = (now: number): SessionManagerState => ({
  slots: [null, null, null],
  idleAnimation: createAnimation("idle", now),
})

const createSession = (id: string, service: string, now: number): Session => ({
  id,
  service,
  state: "booting",
  lastUpdate: now,
  doneTimer: null,
  currentTool: "",
  currentFile: "",
  hasSubagent: false,
})

const findSlotIndex = (state: SessionManagerState, sessionId: string): number =>
  state.slots.findIndex((s) => s != null && s.session.id === sessionId)

const findEmptySlotIndex = (state: SessionManagerState): number =>
  state.slots.findIndex((s) => s == null)

// 最古のスロットを見つける（DONE状態優先で押し出し）
const findOldestSlotIndex = (state: SessionManagerState): number => {
  let oldestIdx = 0
  let oldestTime = Infinity
  let hasDone = false

  for (let i = 0; i < MAX_SLOTS; i++) {
    const slot = state.slots[i]
    if (slot == null) continue

    const isDone = slot.session.state === "done"
    if (isDone && !hasDone) {
      hasDone = true
      oldestIdx = i
      oldestTime = slot.session.lastUpdate
    } else if (isDone === hasDone && slot.session.lastUpdate < oldestTime) {
      oldestIdx = i
      oldestTime = slot.session.lastUpdate
    }
  }

  return oldestIdx
}

export const handleEvent = (
  state: SessionManagerState,
  event: TakoEvent,
  now: number,
): SessionManagerState => {
  const slots: (SessionSlot | null)[] = [...state.slots]

  switch (event.event) {
    case "session_start": {
      let idx = findEmptySlotIndex(state)
      if (idx === -1) {
        idx = findOldestSlotIndex(state)
      }
      const session = createSession(event.session_id, event.service, now)
      slots[idx] = {
        session,
        animation: createAnimation("booting", now),
      }
      return { ...state, slots }
    }

    case "prompt_submit": {
      const idx = findSlotIndex(state, event.session_id)
      if (idx === -1) return state
      const slot = slots[idx]!
      if (TERMINAL_STATES.has(slot.session.state)) return state
      slots[idx] = {
        session: { ...slot.session, state: "thinking", lastUpdate: now, doneTimer: null },
        animation: createAnimation("thinking", now),
      }
      return { ...state, slots }
    }

    case "tool_use": {
      let idx = findSlotIndex(state, event.session_id)
      // 寛容モード: session_startなしでもセッション作成
      if (idx === -1) {
        idx = findEmptySlotIndex(state)
        if (idx === -1) idx = findOldestSlotIndex(state)
        const session = createSession(event.session_id, event.service, now)
        session.state = "coding"
        session.currentTool = event.tool
        session.currentFile = event.file
        slots[idx] = {
          session,
          animation: createAnimation("coding", now),
        }
        return { ...state, slots }
      }
      const slot = slots[idx]!
      if (TERMINAL_STATES.has(slot.session.state)) return state
      slots[idx] = {
        session: {
          ...slot.session,
          state: "coding",
          lastUpdate: now,
          doneTimer: null,
          currentTool: event.tool,
          currentFile: event.file,
        },
        animation: slot.session.state === "coding" ? slot.animation : createAnimation("coding", now),
      }
      return { ...state, slots }
    }

    case "tool_use_failure": {
      const idx = findSlotIndex(state, event.session_id)
      if (idx === -1) return state
      const slot = slots[idx]!
      if (TERMINAL_STATES.has(slot.session.state)) return state
      slots[idx] = {
        session: {
          ...slot.session,
          state: "error",
          lastUpdate: now,
          doneTimer: null,
          currentTool: event.tool,
        },
        animation: createAnimation("error", now),
      }
      return { ...state, slots }
    }

    case "stop": {
      const idx = findSlotIndex(state, event.session_id)
      if (idx === -1) return state
      const slot = slots[idx]!
      if (slot.session.state === "bye") return state
      slots[idx] = {
        session: { ...slot.session, state: "done", lastUpdate: now, doneTimer: now },
        animation: createAnimation("done", now),
      }
      return { ...state, slots }
    }

    case "notification": {
      const idx = findSlotIndex(state, event.session_id)
      if (idx === -1) return state
      const slot = slots[idx]!
      if (TERMINAL_STATES.has(slot.session.state)) return state
      slots[idx] = {
        session: { ...slot.session, state: "waiting", lastUpdate: now, doneTimer: null },
        animation: createAnimation("waiting", now),
      }
      return { ...state, slots }
    }

    case "subagent_start": {
      const idx = findSlotIndex(state, event.session_id)
      if (idx === -1) return state
      const slot = slots[idx]!
      slots[idx] = {
        session: { ...slot.session, hasSubagent: true, lastUpdate: now },
        animation: slot.animation,
      }
      return { ...state, slots }
    }

    case "subagent_stop": {
      const idx = findSlotIndex(state, event.session_id)
      if (idx === -1) return state
      const slot = slots[idx]!
      slots[idx] = {
        session: { ...slot.session, hasSubagent: false, lastUpdate: now },
        animation: slot.animation,
      }
      return { ...state, slots }
    }

    case "session_end": {
      const idx = findSlotIndex(state, event.session_id)
      if (idx === -1) return state
      const slot = slots[idx]!
      slots[idx] = {
        session: { ...slot.session, state: "bye", lastUpdate: now, doneTimer: null },
        animation: createAnimation("bye", now),
      }
      return { ...state, slots }
    }

    default:
      return state
  }
}

// タイマー経過チェック + bye完了後のスロット解放 + ゾンビセッション除去
export const updateTimers = (state: SessionManagerState, now: number): SessionManagerState => {
  const slots: (SessionSlot | null)[] = [...state.slots]
  let changed = false

  for (let i = 0; i < MAX_SLOTS; i++) {
    const slot = slots[i]
    if (slot == null) continue

    // done → 10秒経過で解放
    if (slot.session.state === "done" && slot.session.doneTimer != null) {
      if (now - slot.session.doneTimer >= DONE_TIMEOUT_MS) {
        slots[i] = null
        changed = true
      }
    }

    // bye → アニメーション完了で解放
    if (slot.session.state === "bye" && slot.animation.finished) {
      slots[i] = null
      changed = true
    }

    // ゾンビセッション → 5分間更新がなければ解放
    if (slot != null && now - slot.session.lastUpdate >= ZOMBIE_TIMEOUT_MS) {
      slots[i] = null
      changed = true
    }
  }

  return changed ? { ...state, slots } : state
}

export const getActiveSessionCount = (state: SessionManagerState): 0 | 1 | 2 | 3 => {
  const count = state.slots.filter((s) => s != null).length
  if (count > 3) return 3
  return count as 0 | 1 | 2 | 3
}
