import type { SessionState } from "./types"
import { getFrameCount } from "./tako-sprite"

export type AnimationState = {
  state: SessionState
  frameIndex: number
  lastFrameTime: number
  startTime: number
  loops: boolean
  finished: boolean
}

// 状態ごとのフレーム間隔（ms）
const FRAME_INTERVALS: Record<SessionState, number> = {
  idle: 500,
  booting: 200,
  coding: 300,
  thinking: 800,
  done: 200,
  error: 400,
  waiting: 600,
  bye: 200,
}

// ループする状態
const LOOPING_STATES: Set<SessionState> = new Set(["idle", "coding", "error", "waiting"])

export const createAnimation = (state: SessionState, now: number): AnimationState => ({
  state,
  frameIndex: 0,
  lastFrameTime: now,
  startTime: now,
  loops: LOOPING_STATES.has(state),
  finished: false,
})

export const updateAnimation = (anim: AnimationState, now: number): AnimationState => {
  if (anim.finished) return anim

  const interval = FRAME_INTERVALS[anim.state]
  const elapsed = now - anim.lastFrameTime

  if (elapsed < interval) return anim

  const maxFrames = getFrameCount(anim.state)
  const nextFrame = anim.frameIndex + 1

  // thinking: 10秒超で半目フレーム(index 3)に固定
  if (anim.state === "thinking" && now - anim.startTime > 10_000) {
    return { ...anim, frameIndex: maxFrames - 1, lastFrameTime: now }
  }

  if (nextFrame >= maxFrames) {
    if (anim.loops) {
      // ループ: フレーム0に戻る
      return { ...anim, frameIndex: 0, lastFrameTime: now }
    }
    // 非ループ: 最終フレームで停止
    return { ...anim, frameIndex: maxFrames - 1, lastFrameTime: now, finished: true }
  }

  return { ...anim, frameIndex: nextFrame, lastFrameTime: now }
}

