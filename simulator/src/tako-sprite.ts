import { COLOR } from "./types"
import type { AnimationFrame, SessionState, SpriteSize } from "./types"

// カラーパレット（インデックス → RGB565）
// 0: 透過  1: 本体メイン  2: ハイライト  3: 瞳/暗色  4: 白(汗)  5: エラー赤
const P = [
  COLOR.transparent, // 0
  COLOR.bodyMain,    // 1
  COLOR.highlight,   // 2
  COLOR.pupil,       // 3
  COLOR.eyeWhite,    // 4
  COLOR.errorRed,    // 5
]

// インデックス配列 → RGB565配列に変換
const toPixels = (indices: number[]): number[] => indices.map((i) => P[i])

// 略記エイリアス
const o = 0 // 透過
const B = 1 // bodyMain
const H = 2 // highlight
const E = 3 // eye/dark
const W = 4 // white (sweat)

// ============================================================
// 32x32 スプライト — 口なし、影なし、大きめキャラ
// ============================================================
// デザイン仕様:
//   本体: 20px幅 x 14px高 (cols 6-25, rows 4-17)
//   サイド突起: cols 4-5 と 26-27 (rows 9-11)
//   足: 4本 x 2px幅 x 4px高, rows 18-21
//   目: 2x3 縦長 (cols 10-11, 20-21, rows 9-11) — 正方形ではなく縦長
//   口: なし

// --- 共通の体パーツ（縦長目 2x3、口なし） ---
const normalBody = [
  // row 4: 体上端（ハイライト帯）
  o,o,o,o,o,o, H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H, o,o,o,o,o,o,
  // row 5
  o,o,o,o,o,o, H,H,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,H,H, o,o,o,o,o,o,
  // row 6
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  // row 7
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  // row 8
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  // row 9: 目上段 + サイド突起（2x3縦長目）
  o,o,o,o, B,B, B,B,B,B,E,E,B,B,B,B,B,B,B,B,E,E,B,B,B,B, B,B, o,o,o,o,
  // row 10: 目中段 + サイド突起
  o,o,o,o, B,B, B,B,B,B,E,E,B,B,B,B,B,B,B,B,E,E,B,B,B,B, B,B, o,o,o,o,
  // row 11: 目下段 + サイド突起
  o,o,o,o, B,B, B,B,B,B,E,E,B,B,B,B,B,B,B,B,E,E,B,B,B,B, B,B, o,o,o,o,
  // row 12
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  // row 13
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  // row 14
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  // row 15
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  // row 16
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  // row 17: 体下端
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
]

// 足パターン A: まっすぐ
const feetStraight = [
  o,o,o,o,o,o,o,o, B,B,o,o, B,B,o,o,o,o, B,B,o,o, B,B, o,o,o,o,o,o,o,o,
  o,o,o,o,o,o,o,o, B,B,o,o, B,B,o,o,o,o, B,B,o,o, B,B, o,o,o,o,o,o,o,o,
  o,o,o,o,o,o,o,o, B,B,o,o, B,B,o,o,o,o, B,B,o,o, B,B, o,o,o,o,o,o,o,o,
  o,o,o,o,o,o,o,o, B,B,o,o, B,B,o,o,o,o, B,B,o,o, B,B, o,o,o,o,o,o,o,o,
]

// 足パターン B: 外側に開く
const feetSpread = [
  o,o,o,o,o,o,o, B,B,o,o,o, B,B,o,o,o,o, B,B,o,o,o, B,B, o,o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,o,o,o,o, B,B,o,o,o,o, B,B,o,o,o,o, B,B, o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,o,o,o,o, B,B,o,o,o,o, B,B,o,o,o,o, B,B, o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,o,o,o,o, B,B,o,o,o,o, B,B,o,o,o,o, B,B, o,o,o,o,o,o,
]

// 足パターン C: 内側に閉じる
const feetClose = [
  o,o,o,o,o,o,o,o,o, B,B,o, B,B,o,o,o,o,o,o, B,B,o, B,B, o,o,o,o,o,o,o,
  o,o,o,o,o,o,o,o,o,o, B,B, B,B,o,o,o,o,o,o, B,B, B,B, o,o,o,o,o,o,o,o,
  o,o,o,o,o,o,o,o,o,o, B,B, B,B,o,o,o,o,o,o, B,B, B,B, o,o,o,o,o,o,o,o,
  o,o,o,o,o,o,o,o,o,o, B,B, B,B,o,o,o,o,o,o, B,B, B,B, o,o,o,o,o,o,o,o,
]

// 空白行のショートカット
const blank = (rows: number): number[] => new Array(32 * rows).fill(o)

// --- idle: 4フレーム（ゆっくり上下浮遊） ---
const IDLE_0_32 = toPixels([...blank(4), ...normalBody, ...feetStraight, ...blank(10)])
const IDLE_1_32 = toPixels([...blank(3), ...normalBody, ...feetStraight, ...blank(11)])
const IDLE_2_32 = IDLE_0_32
const IDLE_3_32 = toPixels([...blank(5), ...normalBody, ...feetStraight, ...blank(9)])

// --- coding: 4フレーム（足パタパタ） ---
const CODING_0_32 = toPixels([...blank(4), ...normalBody, ...feetStraight, ...blank(10)])
const CODING_1_32 = toPixels([...blank(4), ...normalBody, ...feetSpread, ...blank(10)])
const CODING_2_32 = toPixels([...blank(4), ...normalBody, ...feetStraight, ...blank(10)])
const CODING_3_32 = toPixels([...blank(4), ...normalBody, ...feetClose, ...blank(10)])

// --- done: 3フレーム（ジャンプ + 万歳） ---
const DONE_0_32 = IDLE_0_32

// 嬉しい体（目が ^ ^）— 目位置を1行上に
const happyBody = [
  o,o,o,o,o,o, H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H, o,o,o,o,o,o,
  o,o,o,o,o,o, H,H,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,H,H, o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  // ^ ^ 目 + サイド突起（1行上に移動）
  o,o,o,o, B,B, B,B,B,E,B,E,B,B,B,B,B,B,B,B,E,B,E,B,B,B, B,B, o,o,o,o,
  o,o,o,o, B,B, B,B,B,B,E,B,B,B,B,B,B,B,B,B,B,E,B,B,B,B, B,B, o,o,o,o,
  o,o,o,o, B,B, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, B,B, o,o,o,o,
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
]

const DONE_1_32 = toPixels([
  ...blank(1),
  // 万歳の腕
  o,o,o,o, B,o,o,o,o,o,o,o,o,o,o,o,o,o,o,o,o,o,o,o,o,o,o, B, o,o,o,o,
  o,o,o,o,o, B,o,o,o,o,o,o,o,o,o,o,o,o,o,o,o,o,o,o,o,o, B, o, o,o,o,o,
  // 体（14行）
  ...happyBody,
  // 足（浮いてる — 1行空白 + 足4行）
  ...blank(1),
  o,o,o,o,o,o,o,o, B,B,o,o, B,B,o,o,o,o, B,B,o,o, B,B, o,o,o,o,o,o,o,o,
  o,o,o,o,o,o,o,o, B,B,o,o, B,B,o,o,o,o, B,B,o,o, B,B, o,o,o,o,o,o,o,o,
  o,o,o,o,o,o,o,o, B,B,o,o, B,B,o,o,o,o, B,B,o,o, B,B, o,o,o,o,o,o,o,o,
  o,o,o,o,o,o,o,o, B,B,o,o, B,B,o,o,o,o, B,B,o,o, B,B, o,o,o,o,o,o,o,o,
  ...blank(10),
])

const DONE_2_32 = DONE_1_32

// --- error: 2フレーム（赤点滅 + 汗マーク） ---

// x目の体（口なし）— 目位置を1行上に
const errorBody = [
  o,o,o,o,o,o, H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H, o,o,o,o,o,o,
  o,o,o,o,o,o, H,H,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,H,H, o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  // x目 + サイド突起（1行上に移動）
  o,o,o,o, B,B, B,B,B,E,B,E,B,B,B,B,B,B,B,B,E,B,E,B,B,B, B,B, o,o,o,o,
  o,o,o,o, B,B, B,B,B,B,E,B,B,B,B,B,B,B,B,B,B,E,B,B,B,B, B,B, o,o,o,o,
  o,o,o,o, B,B, B,B,B,E,B,E,B,B,B,B,B,B,B,B,E,B,E,B,B,B, B,B, o,o,o,o,
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
]

const ERROR_0_32 = toPixels([
  ...blank(3),
  // 汗マーク
  o,o,o,o,o,o,o,o,o,o,o,o,o,o,o,o,o,o,o,o,o,o,o,o,o,o,o, W,o,o,o,o,
  ...errorBody,
  ...feetStraight,
  ...blank(10),
])

// 赤色化
const ERROR_1_32 = ERROR_0_32.map((c) => {
  if (c === P[1] || c === P[2]) return P[5]
  return c
})

// --- thinking: 4フレーム（頭上「...」） ---

// 半目の体（口なし）
// 半目（横線のみ）— 目位置を1行上に
const sleepyBody = [
  o,o,o,o,o,o, H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H, o,o,o,o,o,o,
  o,o,o,o,o,o, H,H,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,H,H, o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  // 半目（横線 2px幅）+ サイド突起（1行上に移動）
  o,o,o,o, B,B, B,B,B,B,E,E,B,B,B,B,B,B,B,B,E,E,B,B,B,B, B,B, o,o,o,o,
  o,o,o,o, B,B, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, B,B, o,o,o,o,
  o,o,o,o, B,B, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, B,B, o,o,o,o,
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
]

// 「.」1個
const THINKING_0_32 = toPixels([
  ...blank(2),
  o,o,o,o,o,o,o,o,o,o,o,o,o,o,o,o, E,E, o,o,o,o,o,o,o,o,o,o,o,o,o,o,
  ...blank(1),
  ...normalBody,
  ...feetStraight,
  ...blank(10),
])

// 「..」2個
const THINKING_1_32 = toPixels([
  ...blank(2),
  o,o,o,o,o,o,o,o,o,o,o,o,o, E,E,o,o,o, E,E, o,o,o,o,o,o,o,o,o,o,o,o,
  ...blank(1),
  ...normalBody,
  ...feetStraight,
  ...blank(10),
])

// 「...」3個
const THINKING_2_32 = toPixels([
  ...blank(2),
  o,o,o,o,o,o,o,o,o,o, E,E,o,o,o, E,E,o,o,o, E,E, o,o,o,o,o,o,o,o,o,o,
  ...blank(1),
  ...normalBody,
  ...feetStraight,
  ...blank(10),
])

// 半目 + 「...」（10秒超）
const THINKING_3_32 = toPixels([
  ...blank(2),
  o,o,o,o,o,o,o,o,o,o, E,E,o,o,o, E,E,o,o,o, E,E, o,o,o,o,o,o,o,o,o,o,
  ...blank(1),
  ...sleepyBody,
  ...feetStraight,
  ...blank(10),
])

// --- waiting: 2フレーム（体が左右に揺れる） ---

// 左に2pxオフセットした体 — 縦長目 2x3、1行上
const bodyLeft = [
  o,o,o,o, H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H, o,o,o,o,o,o,o,o,
  o,o,o,o, H,H,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,H,H, o,o,o,o,o,o,o,o,
  o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,o,o,
  o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,o,o,
  o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,o,o,
  // 目上段 + サイド突起
  o,o, B,B, B,B,B,B,E,E,B,B,B,B,B,B,B,B,E,E,B,B,B,B, B,B, o,o,o,o,o,o,
  // 目中段
  o,o, B,B, B,B,B,B,E,E,B,B,B,B,B,B,B,B,E,E,B,B,B,B, B,B, o,o,o,o,o,o,
  // 目下段
  o,o, B,B, B,B,B,B,E,E,B,B,B,B,B,B,B,B,E,E,B,B,B,B, B,B, o,o,o,o,o,o,
  o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,o,o,
  o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,o,o,
  o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,o,o,
  o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,o,o,
  o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,o,o,
]

const feetLeft = [
  o,o,o,o,o,o, B,B,o,o, B,B,o,o,o,o, B,B,o,o, B,B, o,o,o,o,o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,o,o, B,B,o,o,o,o, B,B,o,o, B,B, o,o,o,o,o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,o,o, B,B,o,o,o,o, B,B,o,o, B,B, o,o,o,o,o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,o,o, B,B,o,o,o,o, B,B,o,o, B,B, o,o,o,o,o,o,o,o,o,o,
]

// 右に2pxオフセットした体 — 縦長目 2x3、1行上
const bodyRight = [
  o,o,o,o,o,o,o,o, H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H, o,o,o,o,
  o,o,o,o,o,o,o,o, H,H,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,H,H, o,o,o,o,
  o,o,o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,
  o,o,o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,
  o,o,o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,
  // 目上段 + サイド突起
  o,o,o,o,o,o, B,B, B,B,B,B,B,B,E,E,B,B,B,B,B,B,B,B,E,E,B,B, B,B, o,o,
  // 目中段
  o,o,o,o,o,o, B,B, B,B,B,B,B,B,E,E,B,B,B,B,B,B,B,B,E,E,B,B, B,B, o,o,
  // 目下段
  o,o,o,o,o,o, B,B, B,B,B,B,B,B,E,E,B,B,B,B,B,B,B,B,E,E,B,B, B,B, o,o,
  o,o,o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,
  o,o,o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,
  o,o,o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,
  o,o,o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,
  o,o,o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,
]

const feetRight = [
  o,o,o,o,o,o,o,o,o,o, B,B,o,o, B,B,o,o,o,o, B,B,o,o, B,B, o,o,o,o,o,o,
  o,o,o,o,o,o,o,o,o,o, B,B,o,o, B,B,o,o,o,o, B,B,o,o, B,B, o,o,o,o,o,o,
  o,o,o,o,o,o,o,o,o,o, B,B,o,o, B,B,o,o,o,o, B,B,o,o, B,B, o,o,o,o,o,o,
  o,o,o,o,o,o,o,o,o,o, B,B,o,o, B,B,o,o,o,o, B,B,o,o, B,B, o,o,o,o,o,o,
]

const WAITING_0_32 = toPixels([...blank(4), ...bodyLeft, ...feetLeft, ...blank(10)])
const WAITING_1_32 = toPixels([...blank(4), ...bodyRight, ...feetRight, ...blank(10)])

// --- booting: 3フレーム（スケールアップ登場） ---

// フレーム0: 小さく中央 (10x7)
const BOOTING_0_32 = toPixels([
  ...blank(10),
  o,o,o,o,o,o,o,o,o,o,o, H,H,H,H,H,H,H,H,H,H, o,o,o,o,o,o,o,o,o,o,o,
  o,o,o,o,o,o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,o,o,o,o,o,
  o,o,o,o,o,o,o,o,o,o,o, B,B,B,E,E,E,E,B,B,B, o,o,o,o,o,o,o,o,o,o,o,
  o,o,o,o,o,o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,o,o,o,o,o,
  o,o,o,o,o,o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,o,o,o,o,o,
  o,o,o,o,o,o,o,o,o,o,o,o, B,B,o, B,B,o, B,B, o,o,o,o,o,o,o,o,o,o,o,o,
  o,o,o,o,o,o,o,o,o,o,o,o, B,B,o, B,B,o, B,B, o,o,o,o,o,o,o,o,o,o,o,o,
  ...blank(15),
])

// フレーム1: 中サイズ
const BOOTING_1_32 = toPixels([
  ...blank(7),
  o,o,o,o,o,o,o,o, H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H, o,o,o,o,o,o,o,o,
  o,o,o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,o,o,
  o,o,o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,o,o,
  o,o,o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,o,o,
  o,o,o,o,o,o, B,B, B,B,B,E,E,B,B,B,B,B,B,E,E,B,B,B, B,B, o,o,o,o,o,o,
  o,o,o,o,o,o, B,B, B,B,B,E,E,B,B,B,B,B,B,E,E,B,B,B, B,B, o,o,o,o,o,o,
  o,o,o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,o,o,
  o,o,o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,o,o,
  o,o,o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,o,o,
  o,o,o,o,o,o,o,o,o, B,B,o,o, B,B,o,o, B,B,o,o, B,B, o,o,o,o,o,o,o,o,o,
  o,o,o,o,o,o,o,o,o, B,B,o,o, B,B,o,o, B,B,o,o, B,B, o,o,o,o,o,o,o,o,o,
  ...blank(14),
])

// フレーム2: フルサイズ
const BOOTING_2_32 = CODING_0_32

// --- bye: 3フレーム（下にスライドして退場） ---
const BYE_0_32 = IDLE_0_32

const BYE_1_32 = toPixels([...blank(12), ...normalBody, ...feetStraight, ...blank(2)])

// フレーム2: ほぼ画面外
const BYE_2_32 = toPixels([
  ...blank(24),
  o,o,o,o,o,o, H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H,H, o,o,o,o,o,o,
  o,o,o,o,o,o, H,H,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,H,H, o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  o,o,o,o,o,o, B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B,B, o,o,o,o,o,o,
  o,o,o,o, B,B, B,B,B,B,E,E,B,B,B,B,B,B,B,B,E,E,B,B,B,B, B,B, o,o,o,o,
  o,o,o,o, B,B, B,B,B,B,E,E,B,B,B,B,B,B,B,B,E,E,B,B,B,B, B,B, o,o,o,o,
])

// ============================================================
// スプライトデータ格納
// ============================================================

type SpriteMap = Record<string, number[][]>

const SPRITES_LARGE: SpriteMap = {
  idle: [IDLE_0_32, IDLE_1_32, IDLE_2_32, IDLE_3_32],
  booting: [BOOTING_0_32, BOOTING_1_32, BOOTING_2_32],
  coding: [CODING_0_32, CODING_1_32, CODING_2_32, CODING_3_32],
  thinking: [THINKING_0_32, THINKING_1_32, THINKING_2_32, THINKING_3_32],
  done: [DONE_0_32, DONE_1_32, DONE_2_32],
  error: [ERROR_0_32, ERROR_1_32],
  waiting: [WAITING_0_32, WAITING_1_32],
  bye: [BYE_0_32, BYE_1_32, BYE_2_32],
}

// 24x24 スプライト: 暫定でフォールバック
const SPRITES_SMALL: SpriteMap = {}

// スプライト取得（フォールバック対応）
export const getSprite = (state: SessionState, frameIndex: number, size: SpriteSize): AnimationFrame => {
  const w = size === "large" ? 32 : 24
  const h = w

  const map = size === "large" ? SPRITES_LARGE : SPRITES_SMALL
  const frames = map[state]

  if (frames && frames[frameIndex]) {
    return { pixels: frames[frameIndex], width: w, height: h }
  }

  // フォールバック: largeのidleフレーム0
  if (size === "large") {
    return { pixels: SPRITES_LARGE.idle[0], width: 32, height: 32 }
  }

  // small未実装時はlargeのidleフレーム0を返す
  return { pixels: SPRITES_LARGE.idle[0], width: 32, height: 32 }
}

export const getFrameCount = (state: SessionState): number => {
  const frames = SPRITES_LARGE[state]
  return frames ? frames.length : 1
}
