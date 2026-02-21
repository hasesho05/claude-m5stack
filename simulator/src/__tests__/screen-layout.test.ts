import { describe, expect, test } from "bun:test"
import { calculateLayout } from "../screen-layout"

describe("calculateLayout", () => {
  test("0セッション: 1リージョン, 320x240, scale 5", () => {
    const regions = calculateLayout(0)
    expect(regions).toHaveLength(1)
    expect(regions[0]).toEqual({ x: 0, y: 0, width: 320, height: 240, spriteSize: "large", spriteScale: 5 })
  })

  test("1セッション: 1リージョン, 320x240, scale 4", () => {
    const regions = calculateLayout(1)
    expect(regions).toHaveLength(1)
    expect(regions[0]).toEqual({ x: 0, y: 0, width: 320, height: 240, spriteSize: "large", spriteScale: 4 })
  })

  test("2セッション: 2リージョン, 各320x120, scale 3", () => {
    const regions = calculateLayout(2)
    expect(regions).toHaveLength(2)
    expect(regions[0]).toEqual({ x: 0, y: 0, width: 320, height: 120, spriteSize: "large", spriteScale: 3 })
    expect(regions[1]).toEqual({ x: 0, y: 120, width: 320, height: 120, spriteSize: "large", spriteScale: 3 })
  })

  test("3セッション: 3リージョン, 各320x80, scale 2", () => {
    const regions = calculateLayout(3)
    expect(regions).toHaveLength(3)
    expect(regions[0]).toEqual({ x: 0, y: 0, width: 320, height: 80, spriteSize: "large", spriteScale: 2 })
    expect(regions[1]).toEqual({ x: 0, y: 80, width: 320, height: 80, spriteSize: "large", spriteScale: 2 })
    expect(regions[2]).toEqual({ x: 0, y: 160, width: 320, height: 80, spriteSize: "large", spriteScale: 2 })
  })
})
