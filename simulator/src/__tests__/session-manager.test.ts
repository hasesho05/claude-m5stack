import { describe, expect, test } from "bun:test"
import { createSessionManager, handleEvent, getActiveSessionCount, updateTimers } from "../session-manager"
import type { TakoEvent } from "../types"

const NOW = 1000

const mkEvent = (overrides: Partial<TakoEvent> & Pick<TakoEvent, "event" | "session_id">): TakoEvent => ({
  service: "TestService",
  ts: NOW,
  ...overrides,
} as TakoEvent)

describe("session-manager", () => {
  describe("session_start", () => {
    test("空きスロットに新セッションが作られ state=booting になる", () => {
      const state = createSessionManager(NOW)
      const event = mkEvent({ event: "session_start", session_id: "s1", service: "Serval" })
      const next = handleEvent(state, event, NOW)

      const slot = next.slots[0]
      expect(slot).not.toBeNull()
      expect(slot!.session.id).toBe("s1")
      expect(slot!.session.service).toBe("Serval")
      expect(slot!.session.state).toBe("booting")
      expect(slot!.session.doneTimer).toBeNull()
      expect(slot!.session.currentTool).toBe("")
      expect(slot!.session.currentFile).toBe("")
      expect(slot!.session.hasSubagent).toBe(false)
    })

    test("2つ目のセッションは2番目の空きスロットに入る", () => {
      let state = createSessionManager(NOW)
      state = handleEvent(state, mkEvent({ event: "session_start", session_id: "s1" }), NOW)
      state = handleEvent(state, mkEvent({ event: "session_start", session_id: "s2" }), NOW + 100)

      expect(state.slots[0]!.session.id).toBe("s1")
      expect(state.slots[1]!.session.id).toBe("s2")
      expect(state.slots[2]).toBeNull()
    })

    test("createSessionManager は3つの空スロットを持つ", () => {
      const state = createSessionManager(NOW)
      expect(state.slots).toHaveLength(3)
      expect(state.slots.every((s) => s === null)).toBe(true)
      expect(getActiveSessionCount(state)).toBe(0)
    })
  })

  describe("スロット満杯時の上書き", () => {
    const fillSlots = (now: number) => {
      let state = createSessionManager(now)
      state = handleEvent(state, mkEvent({ event: "session_start", session_id: "s1" }), now)
      state = handleEvent(state, mkEvent({ event: "session_start", session_id: "s2" }), now + 100)
      state = handleEvent(state, mkEvent({ event: "session_start", session_id: "s3" }), now + 200)
      return state
    }

    test("done状態のスロットが優先的に上書きされる", () => {
      let state = fillSlots(NOW)
      // s2をdoneにする
      state = handleEvent(state, mkEvent({ event: "stop", session_id: "s2" }), NOW + 300)
      expect(state.slots[1]!.session.state).toBe("done")

      // 4つ目のセッション → s2(done)が上書きされる
      state = handleEvent(state, mkEvent({ event: "session_start", session_id: "s4" }), NOW + 400)
      expect(state.slots[1]!.session.id).toBe("s4")
      expect(state.slots[0]!.session.id).toBe("s1")
      expect(state.slots[2]!.session.id).toBe("s3")
    })

    test("全activeなら最古のスロットが上書きされる", () => {
      const state = fillSlots(NOW)
      const next = handleEvent(state, mkEvent({ event: "session_start", session_id: "s4" }), NOW + 400)

      // s1が最古（NOW）なのでスロット0が上書きされる
      expect(next.slots[0]!.session.id).toBe("s4")
      expect(next.slots[1]!.session.id).toBe("s2")
      expect(next.slots[2]!.session.id).toBe("s3")
    })

    test("複数doneがあれば最古のdoneが上書きされる", () => {
      let state = fillSlots(NOW)
      state = handleEvent(state, mkEvent({ event: "stop", session_id: "s1" }), NOW + 300)
      state = handleEvent(state, mkEvent({ event: "stop", session_id: "s3" }), NOW + 400)

      // s1(done at 300) と s3(done at 400) → s1の方が古い
      state = handleEvent(state, mkEvent({ event: "session_start", session_id: "s5" }), NOW + 500)
      expect(state.slots[0]!.session.id).toBe("s5")
      expect(state.slots[1]!.session.id).toBe("s2")
      expect(state.slots[2]!.session.id).toBe("s3")
    })
  })

  describe("状態遷移", () => {
    const withSession = (now: number) => {
      let state = createSessionManager(now)
      state = handleEvent(state, mkEvent({ event: "session_start", session_id: "s1" }), now)
      return state
    }

    test("prompt_submit → thinking に遷移する", () => {
      let state = withSession(NOW)
      state = handleEvent(state, mkEvent({ event: "prompt_submit", session_id: "s1" }), NOW + 100)
      expect(state.slots[0]!.session.state).toBe("thinking")
    })

    test("tool_use → coding に遷移し tool/file が更新される", () => {
      let state = withSession(NOW)
      state = handleEvent(
        state,
        mkEvent({ event: "tool_use", session_id: "s1", tool: "Edit", file: "main.ts" } as Partial<TakoEvent> & Pick<TakoEvent, "event" | "session_id">),
        NOW + 100,
      )
      expect(state.slots[0]!.session.state).toBe("coding")
      expect(state.slots[0]!.session.currentTool).toBe("Edit")
      expect(state.slots[0]!.session.currentFile).toBe("main.ts")
    })

    test("tool_use が連続しても既にcoding状態ならアニメーションは維持される", () => {
      let state = withSession(NOW)
      state = handleEvent(
        state,
        mkEvent({ event: "tool_use", session_id: "s1", tool: "Read", file: "a.ts" } as Partial<TakoEvent> & Pick<TakoEvent, "event" | "session_id">),
        NOW + 100,
      )
      const anim1 = state.slots[0]!.animation

      state = handleEvent(
        state,
        mkEvent({ event: "tool_use", session_id: "s1", tool: "Edit", file: "b.ts" } as Partial<TakoEvent> & Pick<TakoEvent, "event" | "session_id">),
        NOW + 200,
      )
      // coding→codingではアニメーションオブジェクトが同じ参照
      expect(state.slots[0]!.animation).toBe(anim1)
      expect(state.slots[0]!.session.currentFile).toBe("b.ts")
    })

    test("tool_use_failure → error に遷移する", () => {
      let state = withSession(NOW)
      state = handleEvent(
        state,
        mkEvent({ event: "tool_use_failure", session_id: "s1", tool: "Bash", error: "timeout" } as Partial<TakoEvent> & Pick<TakoEvent, "event" | "session_id">),
        NOW + 100,
      )
      expect(state.slots[0]!.session.state).toBe("error")
      expect(state.slots[0]!.session.currentTool).toBe("Bash")
    })

    test("stop → done に遷移し doneTimer がセットされる", () => {
      let state = withSession(NOW)
      state = handleEvent(state, mkEvent({ event: "stop", session_id: "s1" }), NOW + 100)
      expect(state.slots[0]!.session.state).toBe("done")
      expect(state.slots[0]!.session.doneTimer).toBe(NOW + 100)
    })

    test("notification → waiting に遷移する", () => {
      let state = withSession(NOW)
      state = handleEvent(
        state,
        mkEvent({ event: "notification", session_id: "s1", message: "Permission needed" } as Partial<TakoEvent> & Pick<TakoEvent, "event" | "session_id">),
        NOW + 100,
      )
      expect(state.slots[0]!.session.state).toBe("waiting")
    })

    test("session_end → bye に遷移する", () => {
      let state = withSession(NOW)
      state = handleEvent(state, mkEvent({ event: "session_end", session_id: "s1" }), NOW + 100)
      expect(state.slots[0]!.session.state).toBe("bye")
    })

    test("存在しないsession_idへのイベントは状態を変えない", () => {
      const state = withSession(NOW)
      const next = handleEvent(state, mkEvent({ event: "prompt_submit", session_id: "unknown" }), NOW + 100)
      expect(next).toBe(state)
    })
  })

  describe("tool_use 寛容モード", () => {
    test("session_start なしでも tool_use でセッションが作られる", () => {
      const state = createSessionManager(NOW)
      const next = handleEvent(
        state,
        mkEvent({ event: "tool_use", session_id: "s1", tool: "Read", file: "index.ts" } as Partial<TakoEvent> & Pick<TakoEvent, "event" | "session_id">),
        NOW,
      )
      const slot = next.slots[0]
      expect(slot).not.toBeNull()
      expect(slot!.session.id).toBe("s1")
      expect(slot!.session.state).toBe("coding")
      expect(slot!.session.currentTool).toBe("Read")
      expect(slot!.session.currentFile).toBe("index.ts")
    })
  })

  describe("subagent", () => {
    test("subagent_start で hasSubagent=true、subagent_stop で false に戻る", () => {
      let state = createSessionManager(NOW)
      state = handleEvent(state, mkEvent({ event: "session_start", session_id: "s1" }), NOW)
      expect(state.slots[0]!.session.hasSubagent).toBe(false)

      state = handleEvent(state, mkEvent({ event: "subagent_start", session_id: "s1" }), NOW + 100)
      expect(state.slots[0]!.session.hasSubagent).toBe(true)

      state = handleEvent(state, mkEvent({ event: "subagent_stop", session_id: "s1" }), NOW + 200)
      expect(state.slots[0]!.session.hasSubagent).toBe(false)
    })
  })

  describe("updateTimers", () => {
    test("done 状態のスロットは10秒後にクリアされる", () => {
      let state = createSessionManager(NOW)
      state = handleEvent(state, mkEvent({ event: "session_start", session_id: "s1" }), NOW)
      state = handleEvent(state, mkEvent({ event: "stop", session_id: "s1" }), NOW + 100)

      // 9秒後: まだ残っている
      state = updateTimers(state, NOW + 100 + 9_999)
      expect(state.slots[0]).not.toBeNull()

      // 10秒後: クリアされる
      state = updateTimers(state, NOW + 100 + 10_000)
      expect(state.slots[0]).toBeNull()
    })

    test("bye 状態はアニメーション完了後にクリアされる", () => {
      let state = createSessionManager(NOW)
      state = handleEvent(state, mkEvent({ event: "session_start", session_id: "s1" }), NOW)
      state = handleEvent(state, mkEvent({ event: "session_end", session_id: "s1" }), NOW + 100)

      // アニメーション未完了: 残っている
      state = updateTimers(state, NOW + 200)
      expect(state.slots[0]).not.toBeNull()

      // アニメーションを完了状態にして再チェック
      const slot = state.slots[0]!
      state = {
        ...state,
        slots: [{ ...slot, animation: { ...slot.animation, finished: true } }, state.slots[1], state.slots[2]],
      }
      state = updateTimers(state, NOW + 300)
      expect(state.slots[0]).toBeNull()
    })

    test("変更がなければ同じオブジェクト参照を返す", () => {
      let state = createSessionManager(NOW)
      state = handleEvent(state, mkEvent({ event: "session_start", session_id: "s1" }), NOW)
      // booting状態 → タイマーに関係ない
      const next = updateTimers(state, NOW + 5000)
      expect(next).toBe(state)
    })
  })

  describe("状態遷移ガード", () => {
    test("bye 状態のセッションは tool_use で復活しない", () => {
      let state = createSessionManager(NOW)
      state = handleEvent(state, mkEvent({ event: "session_start", session_id: "s1" }), NOW)
      state = handleEvent(state, mkEvent({ event: "session_end", session_id: "s1" }), NOW + 100)
      expect(state.slots[0]!.session.state).toBe("bye")

      const next = handleEvent(
        state,
        mkEvent({ event: "tool_use", session_id: "s1", tool: "Read", file: "a.ts" } as Partial<TakoEvent> & Pick<TakoEvent, "event" | "session_id">),
        NOW + 200,
      )
      expect(next.slots[0]!.session.state).toBe("bye")
    })

    test("done 状態のセッションは prompt_submit で復活しない", () => {
      let state = createSessionManager(NOW)
      state = handleEvent(state, mkEvent({ event: "session_start", session_id: "s1" }), NOW)
      state = handleEvent(state, mkEvent({ event: "stop", session_id: "s1" }), NOW + 100)
      expect(state.slots[0]!.session.state).toBe("done")

      const next = handleEvent(state, mkEvent({ event: "prompt_submit", session_id: "s1" }), NOW + 200)
      expect(next.slots[0]!.session.state).toBe("done")
    })

    test("bye 状態のセッションは stop で復活しない", () => {
      let state = createSessionManager(NOW)
      state = handleEvent(state, mkEvent({ event: "session_start", session_id: "s1" }), NOW)
      state = handleEvent(state, mkEvent({ event: "session_end", session_id: "s1" }), NOW + 100)

      const next = handleEvent(state, mkEvent({ event: "stop", session_id: "s1" }), NOW + 200)
      expect(next.slots[0]!.session.state).toBe("bye")
    })
  })

  describe("ゾンビセッションタイムアウト", () => {
    test("5分間更新がないセッションは除去される", () => {
      let state = createSessionManager(NOW)
      state = handleEvent(state, mkEvent({ event: "session_start", session_id: "s1" }), NOW)

      // 4分59秒後: まだ残っている
      state = updateTimers(state, NOW + 299_999)
      expect(state.slots[0]).not.toBeNull()

      // 5分後: 除去される
      state = updateTimers(state, NOW + 300_000)
      expect(state.slots[0]).toBeNull()
    })
  })

  describe("getActiveSessionCount", () => {
    test("非nullスロットの数を正しく返す", () => {
      let state = createSessionManager(NOW)
      expect(getActiveSessionCount(state)).toBe(0)

      state = handleEvent(state, mkEvent({ event: "session_start", session_id: "s1" }), NOW)
      expect(getActiveSessionCount(state)).toBe(1)

      state = handleEvent(state, mkEvent({ event: "session_start", session_id: "s2" }), NOW + 100)
      expect(getActiveSessionCount(state)).toBe(2)

      state = handleEvent(state, mkEvent({ event: "session_start", session_id: "s3" }), NOW + 200)
      expect(getActiveSessionCount(state)).toBe(3)
    })
  })
})
