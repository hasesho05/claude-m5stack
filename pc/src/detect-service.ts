import { basename } from "path"
import { FIELD_LIMITS } from "./types"

// cwd パスからサービス名を推定
// ホワイトリスト方式の includes() マッチ → fallback で basename(cwd)
// pure string matching のみ（ファイルシステムアクセスなし → 起動コストゼロ）

type ServicePattern = {
  readonly pattern: string
  readonly name: string
}

const SERVICE_PATTERNS: readonly ServicePattern[] = [
  // 利用者が自分のプロジェクトに合わせてカスタマイズする
  // 例: { pattern: "/serval/", name: "serval" },
]

const truncateService = (name: string): string => {
  return name.slice(0, FIELD_LIMITS.service)
}

export const detectService = (cwd: string): string => {
  const matchedPattern = SERVICE_PATTERNS.find(entry =>
    cwd.includes(entry.pattern)
  )

  if (matchedPattern) {
    return truncateService(matchedPattern.name)
  }

  // fallback: ディレクトリ名をそのまま使用
  // 制御文字を除去（改行によるJSONL注入防止）
  const directoryName = basename(cwd).replace(/[\x00-\x1f\x7f]/g, "")
  return truncateService(directoryName || "unknown")
}
