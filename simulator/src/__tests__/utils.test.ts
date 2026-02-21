import { describe, expect, test } from "bun:test"
import { rgb565ToRgb } from "../canvas-renderer"
import { getSlotColor, getTagTextColor } from "../types"

describe("rgb565ToRgb", () => {
  test("白(0xFFFF) → [248, 252, 248]", () => {
    // RGB565: R=31→248, G=63→252, B=31→248（左シフトで下位ビットは0）
    expect(rgb565ToRgb(0xffff)).toEqual([248, 252, 248])
  })

  test("黒(0x0000) → [0, 0, 0]", () => {
    expect(rgb565ToRgb(0x0000)).toEqual([0, 0, 0])
  })

  test("純赤(0xF800) → [248, 0, 0]", () => {
    expect(rgb565ToRgb(0xf800)).toEqual([248, 0, 0])
  })

  test("純緑(0x07E0) → [0, 252, 0]", () => {
    expect(rgb565ToRgb(0x07e0)).toEqual([0, 252, 0])
  })

  test("純青(0x001F) → [0, 0, 248]", () => {
    expect(rgb565ToRgb(0x001f)).toEqual([0, 0, 248])
  })
})

describe("getSlotColor", () => {
  test("スロット0,1,2でそれぞれ異なる色が返る", () => {
    const c0 = getSlotColor(0)
    const c1 = getSlotColor(1)
    const c2 = getSlotColor(2)
    expect(c0).not.toBe(c1)
    expect(c1).not.toBe(c2)
    expect(c0).not.toBe(c2)
  })

  test("同じインデックスで常に同じ色が返る", () => {
    expect(getSlotColor(0)).toBe(getSlotColor(0))
    expect(getSlotColor(1)).toBe(getSlotColor(1))
    expect(getSlotColor(2)).toBe(getSlotColor(2))
  })

  test("範囲外のインデックスでもクラッシュしない（mod で巡回）", () => {
    const color = getSlotColor(5)
    expect(typeof color).toBe("number")
    expect(color).toBeGreaterThanOrEqual(0)
  })
})

describe("getTagTextColor", () => {
  test("明るい背景色には黒テキストを返す", () => {
    // 黄色 0xffe0 は明るい
    expect(getTagTextColor(0xffe0)).toBe(0x0000)
  })

  test("暗い背景色には白テキストを返す", () => {
    // 黒 0x0000 は暗い
    expect(getTagTextColor(0x0000)).toBe(0xffff)
  })
})
