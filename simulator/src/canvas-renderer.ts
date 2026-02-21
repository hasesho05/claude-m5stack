const VIRTUAL_W = 320
const VIRTUAL_H = 240
const SCALE = 2

export type Renderer = {
  clear: (color: number) => void
  drawPixel: (x: number, y: number, color: number) => void
  drawRect: (x: number, y: number, w: number, h: number, color: number) => void
  drawText: (x: number, y: number, text: string, color: number, size?: number) => void
  drawSprite: (x: number, y: number, pixels: number[], w: number, h: number, transparentColor: number) => void
  drawHLine: (x: number, y: number, w: number, color: number) => void
  flush: () => void
}

export const rgb565ToRgb = (color: number): [number, number, number] => {
  const r = ((color >> 11) & 0x1f) << 3
  const g = ((color >> 5) & 0x3f) << 2
  const b = (color & 0x1f) << 3
  return [r, g, b]
}

const rgb565ToCss = (color: number): string => {
  const [r, g, b] = rgb565ToRgb(color)
  return `rgb(${r},${g},${b})`
}

export const createRenderer = (canvas: HTMLCanvasElement): Renderer => {
  canvas.width = VIRTUAL_W * SCALE
  canvas.height = VIRTUAL_H * SCALE

  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("Failed to get 2d context")

  ctx.imageSmoothingEnabled = false

  const imageData = ctx.createImageData(VIRTUAL_W * SCALE, VIRTUAL_H * SCALE)
  const buf = imageData.data

  const setPixelScaled = (x: number, y: number, r: number, g: number, b: number) => {
    if (x < 0 || x >= VIRTUAL_W || y < 0 || y >= VIRTUAL_H) return
    const sx = x * SCALE
    const sy = y * SCALE
    for (let dy = 0; dy < SCALE; dy++) {
      for (let dx = 0; dx < SCALE; dx++) {
        const idx = ((sy + dy) * VIRTUAL_W * SCALE + (sx + dx)) * 4
        buf[idx] = r
        buf[idx + 1] = g
        buf[idx + 2] = b
        buf[idx + 3] = 255
      }
    }
  }

  const clear = (color: number) => {
    const [r, g, b] = rgb565ToRgb(color)
    for (let y = 0; y < VIRTUAL_H; y++) {
      for (let x = 0; x < VIRTUAL_W; x++) {
        setPixelScaled(x, y, r, g, b)
      }
    }
  }

  const drawPixel = (x: number, y: number, color: number) => {
    const [r, g, b] = rgb565ToRgb(color)
    setPixelScaled(x, y, r, g, b)
  }

  const drawRect = (x: number, y: number, w: number, h: number, color: number) => {
    const [r, g, b] = rgb565ToRgb(color)
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        setPixelScaled(x + dx, y + dy, r, g, b)
      }
    }
  }

  const drawText = (x: number, y: number, text: string, color: number, size: number = 1) => {
    // ImageDataバッファにテキストを直接描けないため、flush時にオーバーレイする
    // テキスト描画はctx.fillTextで行い、座標をスケール変換する
    textQueue.push({ x, y, text, color, size })
  }

  const textQueue: { x: number; y: number; text: string; color: number; size: number }[] = []

  const drawSprite = (x: number, y: number, pixels: number[], w: number, h: number, transparentColor: number) => {
    for (let py = 0; py < h; py++) {
      for (let px = 0; px < w; px++) {
        const c = pixels[py * w + px]
        if (c === transparentColor) continue
        const [r, g, b] = rgb565ToRgb(c)
        setPixelScaled(x + px, y + py, r, g, b)
      }
    }
  }

  const drawHLine = (x: number, y: number, w: number, color: number) => {
    const [r, g, b] = rgb565ToRgb(color)
    for (let dx = 0; dx < w; dx++) {
      setPixelScaled(x + dx, y, r, g, b)
    }
  }

  const flush = () => {
    ctx.putImageData(imageData, 0, 0)

    // テキストはputImageData後にctx.fillTextで描画
    for (const t of textQueue) {
      const fontSize = 7 * t.size * SCALE
      ctx.font = `${fontSize}px "Courier New", monospace`
      ctx.fillStyle = rgb565ToCss(t.color)
      ctx.textBaseline = "top"
      ctx.fillText(t.text, t.x * SCALE, t.y * SCALE)
    }
    textQueue.length = 0
  }

  return { clear, drawPixel, drawRect, drawText, drawSprite, drawHLine, flush }
}
