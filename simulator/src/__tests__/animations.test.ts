import { describe, expect, test } from "bun:test"
import { createAnimation, updateAnimation } from "../animations"
import type { SessionState } from "../types"

const NOW = 1000

describe("animations", () => {
  describe("createAnimation", () => {
    test("ループ状態(idle, coding, error, waiting)で loops=true", () => {
      const looping: SessionState[] = ["idle", "coding", "error", "waiting"]
      for (const state of looping) {
        const anim = createAnimation(state, NOW)
        expect(anim.loops).toBe(true)
        expect(anim.frameIndex).toBe(0)
        expect(anim.finished).toBe(false)
        expect(anim.state).toBe(state)
      }
    })

    test("非ループ状態(booting, done, thinking, bye)で loops=false", () => {
      const nonLooping: SessionState[] = ["booting", "done", "thinking", "bye"]
      for (const state of nonLooping) {
        const anim = createAnimation(state, NOW)
        expect(anim.loops).toBe(false)
        expect(anim.finished).toBe(false)
      }
    })
  })

  describe("updateAnimation", () => {
    test("間隔未満の経過ではフレームが進まない", () => {
      const anim = createAnimation("idle", NOW) // interval=500ms
      const next = updateAnimation(anim, NOW + 499)
      expect(next.frameIndex).toBe(0)
      expect(next).toBe(anim) // 同じ参照
    })

    test("idle(interval=500ms)で500ms経過するとフレーム1に進む", () => {
      const anim = createAnimation("idle", NOW)
      const next = updateAnimation(anim, NOW + 500)
      expect(next.frameIndex).toBe(1)
    })

    test("ループ状態では最終フレーム後にフレーム0に戻る", () => {
      // idle: 4フレーム、interval=500ms
      let anim = createAnimation("idle", NOW)
      let t = NOW
      // フレーム0→1→2→3→0
      for (let i = 0; i < 4; i++) {
        t += 500
        anim = updateAnimation(anim, t)
      }
      expect(anim.frameIndex).toBe(0)
      expect(anim.finished).toBe(false)
    })

    test("非ループ状態では最終フレームを超えようとした時に finished=true になる", () => {
      // booting: 3フレーム(0,1,2)、interval=200ms
      // nextFrame >= maxFrames で finished=true（3回目の更新で nextFrame=3 >= 3）
      let anim = createAnimation("booting", NOW)
      let t = NOW
      // フレーム0→1→2
      for (let i = 0; i < 3; i++) {
        t += 200
        anim = updateAnimation(anim, t)
      }
      expect(anim.frameIndex).toBe(2)
      expect(anim.finished).toBe(true)
    })

    test("finished 後は更新しても変化しない", () => {
      let anim = createAnimation("booting", NOW)
      let t = NOW
      for (let i = 0; i < 3; i++) {
        t += 200
        anim = updateAnimation(anim, t)
      }
      expect(anim.finished).toBe(true)
      const same = updateAnimation(anim, t + 1000)
      expect(same).toBe(anim)
    })

    test("thinking は10秒後に最終フレームに固定される", () => {
      // thinking: 4フレーム、interval=800ms
      const anim = createAnimation("thinking", NOW)
      const after10s = updateAnimation(anim, NOW + 10_001)
      expect(after10s.frameIndex).toBe(3) // maxFrames - 1
    })
  })

  describe("createAnimation as transition", () => {
    test("新しい AnimationState が生成される", () => {
      const anim = createAnimation("coding", NOW)
      expect(anim.state).toBe("coding")
      expect(anim.frameIndex).toBe(0)
      expect(anim.startTime).toBe(NOW)
      expect(anim.loops).toBe(true)
    })
  })
})
