---
paths:
  - "src/session-manager.ts"
---

# セッションスロット管理

- 最大3スロット（`MAX_SLOTS = 3`）の固定長配列
- 空きスロットは `null`
- スロット満杯時の上書き優先度: `done` 状態 > 最古の `lastUpdate`
- `done` 状態のセッションは `DONE_TIMEOUT_MS`（10秒）後に `updateTimers` でクリア
- `bye` 状態のセッションはアニメーション完了（`finished=true`）後にクリア
- `tool_use` は寛容モード: `session_start` なしでもセッションを自動作成する
- `tool_use` が連続する場合（coding→coding）、アニメーションオブジェクトは再生成しない
