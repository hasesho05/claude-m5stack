import type { Renderer } from "./canvas-renderer"
import type { Session, SpriteSize } from "./types"
import { COLOR, getSlotColor, getTagTextColor } from "./types"
import type { AnimationState } from "./animations"
import { getSprite } from "./tako-sprite"

export type LayoutRegion = {
  x: number
  y: number
  width: number
  height: number
  spriteSize: SpriteSize
  spriteScale: number
}

export const calculateLayout = (sessionCount: 0 | 1 | 2 | 3): LayoutRegion[] => {
  switch (sessionCount) {
    case 0:
      return [{ x: 0, y: 0, width: 320, height: 240, spriteSize: "large", spriteScale: 5 }]
    case 1:
      return [{ x: 0, y: 0, width: 320, height: 240, spriteSize: "large", spriteScale: 4 }]
    case 2:
      return [
        { x: 0, y: 0, width: 320, height: 120, spriteSize: "large", spriteScale: 3 },
        { x: 0, y: 120, width: 320, height: 120, spriteSize: "large", spriteScale: 3 },
      ]
    case 3:
      return [
        { x: 0, y: 0, width: 320, height: 80, spriteSize: "large", spriteScale: 2 },
        { x: 0, y: 80, width: 320, height: 80, spriteSize: "large", spriteScale: 2 },
        { x: 0, y: 160, width: 320, height: 80, spriteSize: "large", spriteScale: 2 },
      ]
    default: {
      const _exhaustive: never = sessionCount
      throw new Error(`Unexpected session count: ${_exhaustive}`)
    }
  }
}

const STATE_LABELS: Record<string, string> = {
  idle: "",
  booting: "BOOTING",
  coding: "CODING",
  thinking: "THINKING",
  done: "DONE!",
  error: "ERROR",
  waiting: "WAITING",
  bye: "",
}

// 吹き出し描画（キャラの右上に表示）
const drawBubble = (
  renderer: Renderer,
  x: number,
  y: number,
  text: string,
  bgColor: number,
  textColor: number,
  textScale: number = 1,
) => {
  const charW = 6 * textScale
  const padding = 4
  const bubbleW = text.length * charW + padding * 2
  const bubbleH = 8 * textScale + padding * 2

  // 吹き出し背景（角丸風: 上下1px内側に短い線）
  renderer.drawRect(x + 1, y, bubbleW - 2, bubbleH, bgColor)
  renderer.drawRect(x, y + 1, bubbleW, bubbleH - 2, bgColor)

  // しっぽ（左下の三角）
  renderer.drawRect(x + 2, y + bubbleH, 2, 2, bgColor)
  renderer.drawRect(x + 4, y + bubbleH, 1, 1, bgColor)

  // テキスト
  renderer.drawText(x + padding, y + padding, text, textColor, textScale)
}

// ピル型タグバッジ描画（しっぽなし角丸）
const drawPillTag = (
  renderer: Renderer,
  x: number,
  y: number,
  text: string,
  bgColor: number,
  textColor: number,
  textScale: number = 1,
) => {
  const charW = 6 * textScale
  const padX = 3
  const padY = 1
  const tagW = text.length * charW + padX * 2
  const tagH = 8 * textScale + padY * 2

  // 擬似角丸（上下1px短い帯 + 左右1px短い帯）
  renderer.drawRect(x + 1, y, tagW - 2, tagH, bgColor)
  renderer.drawRect(x, y + 1, tagW, tagH - 2, bgColor)

  renderer.drawText(x + padX, y + padY, text, textColor, textScale)
}

// ツール別3x3ドットアイコン定義
type ToolIcon = {
  pixels: number[]  // 9要素の0/1配列（3x3）
  color: number     // RGB565
}

const TOOL_ICONS: Record<string, ToolIcon> = {
  Edit:  { pixels: [1, 0, 0, 0, 1, 0, 0, 0, 1], color: 0xffe0 },  // 斜め線 / 黄
  Read:  { pixels: [0, 1, 0, 1, 1, 1, 0, 1, 0], color: 0x5e1f },  // 十字 / 水色
  Write: { pixels: [1, 1, 0, 1, 1, 0, 0, 0, 1], color: 0x07e0 },  // 角+点 / 緑
  Bash:  { pixels: [0, 1, 0, 1, 1, 0, 0, 0, 1], color: 0xfbe0 },  // 稲妻 / 金
  Grep:  { pixels: [1, 1, 0, 1, 1, 0, 0, 0, 1], color: 0x07ff },  // 虫眼鏡 / シアン
  Glob:  { pixels: [1, 0, 1, 0, 0, 0, 1, 0, 1], color: 0xb17f },  // 散布 / 紫
  Task:  { pixels: [0, 1, 0, 1, 1, 1, 0, 1, 0], color: 0xf813 },  // 十字 / ピンク
}

const drawToolIcon = (
  renderer: Renderer,
  x: number,
  y: number,
  toolName: string,
) => {
  const icon = TOOL_ICONS[toolName]
  if (icon == null) return
  for (let py = 0; py < 3; py++) {
    for (let px = 0; px < 3; px++) {
      if (icon.pixels[py * 3 + px] === 0) continue
      renderer.drawRect(x + px, y + py, 1, 1, icon.color)
    }
  }
}

// スプライトをスケーリング描画
const drawScaledSprite = (
  renderer: Renderer,
  x: number,
  y: number,
  pixels: number[],
  w: number,
  h: number,
  scale: number,
  transparentColor: number,
) => {
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const c = pixels[py * w + px]
      if (c === transparentColor) continue
      renderer.drawRect(x + px * scale, y + py * scale, scale, scale, c)
    }
  }
}

export const renderSessionRegion = (
  renderer: Renderer,
  region: LayoutRegion,
  session: Session,
  anim: AnimationState,
  slotIndex: number,
) => {
  const { x, y, width, height, spriteScale } = region
  // 背景（黒）
  renderer.drawRect(x, y, width, height, COLOR.background)

  // タコスプライト（リージョン中央やや下にスケーリング描画）
  const sprite = getSprite(anim.state, anim.frameIndex, region.spriteSize)
  const scaledW = sprite.width * spriteScale
  const scaledH = sprite.height * spriteScale
  const topMargin = Math.max(12, spriteScale * 4)
  const spriteX = x + Math.floor((width - scaledW) / 2)
  const spriteY = y + topMargin + Math.floor((height - topMargin - scaledH) / 2)

  drawScaledSprite(
    renderer, spriteX, spriteY,
    sprite.pixels, sprite.width, sprite.height,
    spriteScale, COLOR.transparent,
  )

  // サブエージェントインジケーター
  if (session.hasSubagent) {
    const dotX = spriteX + scaledW + 6
    const dotY = spriteY + Math.floor(scaledH / 2)
    const dotSize = Math.max(2, spriteScale)
    renderer.drawRect(dotX, dotY, dotSize, dotSize, 0x07e0)
    renderer.drawRect(dotX + dotSize + 2, dotY, dotSize, dotSize, 0x07e0)
  }

  // テキストスケール（常に1x = 7px）
  const textScale = 1
  const charW = 6 * textScale
  const lineH = 8 * textScale

  // サービス名（ピル型タグバッジ）
  const serviceColor = getSlotColor(slotIndex)
  const tagTextColor = getTagTextColor(serviceColor)
  drawPillTag(renderer, x + 2, y + 2, session.service, serviceColor, tagTextColor, textScale)

  // 状態ラベル — 吹き出しでキャラの右上に表示
  const stateLabel = STATE_LABELS[session.state]
  if (stateLabel) {
    const bubbleH = 8 * textScale + 8
    const bubbleW = stateLabel.length * charW + 8
    let bubbleX = spriteX + scaledW - Math.floor(scaledW * 0.15)
    let bubbleY = spriteY - bubbleH + 2

    // 画面外クランプ
    if (bubbleX + bubbleW > x + width) bubbleX = x + width - bubbleW - 2
    if (bubbleY < y) bubbleY = y + 2

    // 状態によって吹き出し色を変える
    const isError = session.state === "error"
    const isDone = session.state === "done"
    const bubbleBg = isError ? 0x8000 : isDone ? 0x0320 : COLOR.bubbleBg
    const bubbleText = COLOR.bubbleText

    drawBubble(renderer, bubbleX, bubbleY, stateLabel, bubbleBg, bubbleText, textScale)
  }

  // アクション行（下部: ドットアイコン + テキスト）
  if (session.currentTool) {
    const actionY = y + height - lineH - 4
    const iconSize = 3

    // 3x3 ドットアイコン描画（テキストの垂直中央に合わせる）
    drawToolIcon(renderer, x + 4, actionY + Math.floor((lineH - iconSize) / 2), session.currentTool)

    // テキスト（アイコン右にマージン2px）
    const textStartX = x + 4 + iconSize + 2
    const toolLabel = session.currentTool
    const actionText = session.currentFile
      ? `${toolLabel}: ${session.currentFile}`
      : toolLabel
    const maxChars = Math.floor((width - (4 + iconSize + 2 + 4)) / charW)
    const displayText = actionText.length > maxChars ? `${actionText.slice(0, maxChars - 1)}~` : actionText
    renderer.drawText(textStartX, actionY, displayText, COLOR.codeText, textScale)
  }
}

export const renderIdleScreen = (renderer: Renderer, anim: AnimationState) => {
  renderer.clear(COLOR.background)

  // タコを画面中央やや下にスケール5で描画
  const sprite = getSprite(anim.state, anim.frameIndex, "large")
  const scale = 5
  const scaledW = sprite.width * scale
  const scaledH = sprite.height * scale
  const spriteX = Math.floor((320 - scaledW) / 2)
  const spriteY = Math.floor((240 - scaledH) / 2) + 10

  drawScaledSprite(
    renderer, spriteX, spriteY,
    sprite.pixels, sprite.width, sprite.height,
    scale, COLOR.transparent,
  )

  // 「Waiting...」吹き出し（キャラの右上、はみ出し防止）
  const bubbleW = 9 * 6 + 8
  let bubbleX = spriteX + scaledW - Math.floor(scaledW * 0.15)
  const bubbleH = 8 + 8
  let bubbleY = spriteY - bubbleH + 2

  if (bubbleX + bubbleW > 318) bubbleX = 318 - bubbleW
  if (bubbleY < 2) bubbleY = 2

  drawBubble(renderer, bubbleX, bubbleY, "Waiting...", COLOR.bubbleBg, COLOR.bubbleText)
}

export const renderDivider = (renderer: Renderer, y: number) => {
  renderer.drawHLine(0, y, 320, COLOR.statusBar)
}
