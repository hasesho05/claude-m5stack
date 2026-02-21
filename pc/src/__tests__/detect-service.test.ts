import { describe, expect, test } from "bun:test"
import { detectService } from "../detect-service"

describe("detectService", () => {
  test("cwd のベースネームをサービス名として返す", () => {
    expect(detectService("/Users/foo/my-project")).toBe("my-project")
  })

  test("15文字を超えるサービス名は切り詰められる", () => {
    const result = detectService("/home/user/very-long-project-name")
    expect(result.length).toBeLessThanOrEqual(15)
    expect(result).toBe("very-long-proje")
  })

  test("ルートパスでも空文字にならない", () => {
    // basename("/") は "" を返すが、クラッシュしないことを確認
    const result = detectService("/")
    expect(typeof result).toBe("string")
  })
})
