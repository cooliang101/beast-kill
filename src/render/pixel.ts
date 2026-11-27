// 像素风绘制原语：所有坐标先四舍五入到整数像素，再画硬边矩形，
// 避免抗锯齿产生半透明灰边（那样就不像像素画了）。

/** 一个"艺术像素"在世界上占多少屏幕像素（贴合像素风观感） */
export const TEXEL = 3;

/** 游玩真身专用的高精细像素密度（1 艺术像素 = 2 屏幕像素） */
export const BEAST_TEXEL = 2;

export interface PixelRamp {
  outline: string;
  deep: string;
  mid: string;
  light: string;
  highlight: string;
}

const rampCache = new Map<string, PixelRamp>();

function parseHexRgb(hex: string): [number, number, number] {
  let h = hex.replace('#', '').trim();
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h.slice(0, 6), 16);
  if (Number.isNaN(n)) return [255, 255, 255];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number): number => Math.max(0, Math.min(255, Math.round(v)));
  return `#${((c(r) << 16) | (c(g) << 8) | c(b)).toString(16).padStart(6, '0')}`;
}

function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number,
): [number, number, number] {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

/** 把世界半径换算成贴图的艺术像素半径 */
export function texelRadius(worldRadius: number): number {
  return Math.max(2, Math.round(worldRadius / TEXEL));
}

/** 真身专用像素半径：1 艺术像素 = 2 屏幕像素，兼顾硬边与轮廓/面部细节 */
export function beastTexelRadius(worldRadius: number): number {
  return Math.max(10, Math.round(worldRadius / BEAST_TEXEL));
}

export function pxPixel(ctx: CanvasRenderingContext2D, x: number, y: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
}

export function pxRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
}

export function pxLine(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string,
  thickness = 1,
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pxRect(ctx, x0 + dx * t - thickness / 2, y0 + dy * t - thickness / 2, thickness, thickness, color);
  }
}

export function pxEllipse(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  color: string,
): void {
  ctx.fillStyle = color;
  const rxi = Math.max(1, Math.round(rx));
  const ryi = Math.max(1, Math.round(ry));
  for (let y = -ryi; y <= ryi; y++) {
    const t = y / ryi;
    const w = Math.round(rxi * Math.sqrt(Math.max(0, 1 - t * t)));
    if (w <= 0) continue;
    ctx.fillRect(Math.round(cx - w), Math.round(cy + y), w * 2, 1);
  }
}

/** 棋盘抖动填充椭圆：像素风里表现柔光/闪白（半透明靠隔像素打点） */
export function pxDitherEllipse(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  color: string,
  alpha: number,
  phase = 0,
): void {
  ctx.fillStyle = color;
  ctx.globalAlpha = alpha;
  const rxi = Math.max(1, Math.round(rx));
  const ryi = Math.max(1, Math.round(ry));
  for (let y = -ryi; y <= ryi; y++) {
    const t = y / ryi;
    const w = Math.round(rxi * Math.sqrt(Math.max(0, 1 - t * t)));
    if (w <= 0) continue;
    for (let x = -w; x < w; x++) {
      if (((x + y + phase) & 1) !== 0) continue;
      ctx.fillRect(Math.round(cx + x), Math.round(cy + y), 1, 1);
    }
  }
  ctx.globalAlpha = 1;
}

/** 相对亮度 0~1（用于判断体色是否过暗） */
export function luminance(hex: string): number {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h, 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/**
 * 体色提亮：深色体色 + 深色描边会让单位变成一团黑影，
 * 因此亮度偏低的形态统一提亮一档，保证像素轮廓可辨。
 */
export function bodyFill(hex: string): string {
  return luminance(hex) < 0.34 ? shade(hex, 0.3) : hex;
}

/** 明暗调整：amount < 0 变暗（用来生成像素描边色），> 0 变亮（受光面） */
export function shade(hex: string, amount: number): string {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h, 16);
  let r = (n >> 16) & 255;
  let g = (n >> 8) & 255;
  let b = n & 255;
  if (amount >= 0) {
    r += (255 - r) * amount;
    g += (255 - g) * amount;
    b += (255 - b) * amount;
  } else {
    const k = 1 + amount;
    r *= k;
    g *= k;
    b *= k;
  }
  const c = (v: number): number => Math.max(0, Math.min(255, Math.round(v)));
  return `#${((c(r) << 16) | (c(g) << 8) | c(b)).toString(16).padStart(6, '0')}`;
}

/** 像素圆环（每行左右各画 thickness 像素） */
export function pxRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  color: string,
  thickness = 1,
): void {
  ctx.fillStyle = color;
  const rxi = Math.max(1, Math.round(rx));
  const ryi = Math.max(1, Math.round(ry));
  const t = Math.max(1, Math.round(thickness));
  for (let y = -ryi; y <= ryi; y++) {
    const k = 1 - (y * y) / (ryi * ryi);
    if (k <= 0) continue;
    const w = Math.round(rxi * Math.sqrt(k));
    ctx.fillRect(Math.round(cx) - w, Math.round(cy) + y, t, 1);
    ctx.fillRect(Math.round(cx) + w - t, Math.round(cy) + y, t, 1);
  }
}

export function pxTri(
  ctx: CanvasRenderingContext2D,
  x0: number, y0: number,
  x1: number, y1: number,
  x2: number, y2: number,
  color: string,
): void {
  ctx.fillStyle = color;
  const pts = [[Math.round(x0), Math.round(y0)], [Math.round(x1), Math.round(y1)], [Math.round(x2), Math.round(y2)]] as const;
  const minY = Math.min(pts[0][1], pts[1][1], pts[2][1]);
  const maxY = Math.max(pts[0][1], pts[1][1], pts[2][1]);
  for (let y = minY; y <= maxY; y++) {
    const xs: number[] = [];
    for (let i = 0; i < 3; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % 3];
      if (a[1] === b[1]) continue;
      const t = (y - a[1]) / (b[1] - a[1]);
      if (t < 0 || t > 1) continue;
      xs.push(a[0] + (b[0] - a[0]) * t);
    }
    if (xs.length < 2) continue;
    const lo = Math.round(Math.min(...xs));
    const hi = Math.round(Math.max(...xs));
    ctx.fillRect(lo, y, Math.max(1, hi - lo + 1), 1);
  }
}

/** 硬边描边的像素矩形（边框由 1 像素矩形拼成） */
export function pxStrokeRect(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number,
  color: string,
): void {
  pxRect(ctx, x, y, w, 1, color);
  pxRect(ctx, x, y + h - 1, w, 1, color);
  pxRect(ctx, x, y, 1, h, color);
  pxRect(ctx, x + w - 1, y, 1, h, color);
}

/** 整数像素网格二次贝塞尔曲线 */
export function pxCurve(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  color: string,
  thickness = 1,
): void {
  const d = Math.hypot(cx - x0, cy - y0) + Math.hypot(x1 - cx, y1 - cy);
  const steps = Math.max(4, Math.ceil(d * 1.4));
  ctx.fillStyle = color;
  const th = Math.max(1, Math.round(thickness));
  const half = Math.floor(th / 2);
  let lastX = Number.NaN;
  let lastY = Number.NaN;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const inv = 1 - t;
    const px = Math.round(inv * inv * x0 + 2 * inv * t * cx + t * t * x1);
    const py = Math.round(inv * inv * y0 + 2 * inv * t * cy + t * t * y1);
    if (px === lastX && py === lastY) continue;
    ctx.fillRect(px - half, py - half, th, th);
    lastX = px;
    lastY = py;
  }
}

/**
 * 构建色相偏移明暗阶梯（暗部偏冷靛紫、亮部偏暖金米，避免纯黑白调灰）：
 * 极暗输入色自动提亮一档以保证在深色星空地板上的轮廓辨识度。
 */
export function buildRamp(hex: string): PixelRamp {
  const key = hex.trim().toLowerCase();
  const cached = rampCache.get(key);
  if (cached) return cached;

  const midHex = bodyFill(key);
  const midRgb = parseHexRgb(midHex);
  const coolShadow: [number, number, number] = [18, 12, 42];
  const warmHighlight: [number, number, number] = [255, 248, 220];

  const deepRgb = mixRgb([midRgb[0] * 0.68, midRgb[1] * 0.64, midRgb[2] * 0.72], coolShadow, 0.28);
  const outlineRgb = mixRgb([midRgb[0] * 0.34, midRgb[1] * 0.3, midRgb[2] * 0.38], coolShadow, 0.45);
  const lightRgb = mixRgb(midRgb, warmHighlight, 0.28);
  const highlightRgb = mixRgb(midRgb, warmHighlight, 0.56);

  const ramp: PixelRamp = {
    outline: rgbToHex(outlineRgb[0], outlineRgb[1], outlineRgb[2]),
    deep: rgbToHex(deepRgb[0], deepRgb[1], deepRgb[2]),
    mid: rgbToHex(midRgb[0], midRgb[1], midRgb[2]),
    light: rgbToHex(lightRgb[0], lightRgb[1], lightRgb[2]),
    highlight: rgbToHex(highlightRgb[0], highlightRgb[1], highlightRgb[2]),
  };
  rampCache.set(key, ramp);
  return ramp;
}

/** 把 #rrggbb 转为 Uint32Array 小端 ABGR 字节序（0xffBBGGRR） */
export function hexToRgba32(hex: string): number {
  const [r, g, b] = parseHexRgb(hex);
  return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

/** 三段赛璐璐立体明暗椭圆（±Y 对称背脊受光 + 可选 2x2 抖动过渡） */
export function pxShadedEllipse(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  ramp: PixelRamp,
  dither = true,
): void {
  const rxi = Math.max(1, Math.round(rx));
  const ryi = Math.max(1, Math.round(ry));
  const cxi = Math.round(cx);
  const cyi = Math.round(cy);

  for (let y = -ryi; y <= ryi; y++) {
    const ty = y / ryi;
    const w = Math.round(rxi * Math.sqrt(Math.max(0, 1 - ty * ty)));
    if (w <= 0) continue;
    for (let x = -w; x < w; x++) {
      const tx = x / rxi;
      // 伪 3D 法向估计：中心+前上微偏亮，外沿沉入深色阴影
      const nd = Math.hypot((tx - 0.08) * 0.9, ty + 0.16);
      let col = ramp.mid;
      if (nd > 0.86) {
        col = dither && nd < 0.94 && ((x + y) & 1) === 0 ? ramp.mid : ramp.deep;
      } else if (nd < 0.42 && ty < 0.25) {
        col = dither && nd > 0.34 && ((x + y) & 1) === 0 ? ramp.mid : ramp.light;
      }
      ctx.fillStyle = col;
      ctx.fillRect(cxi + x, cyi + y, 1, 1);
    }
  }
}

/**
 * 像素级 4 邻域 1px 有色描边后处理：
 * 读取缓冲画布像素，凡透明像素相邻存在不透明（alpha >= 128）像素，
 * 自动写入 1 像素轮廓色；不污染内部色块，确保轮廓零锯齿零灰边。
 */
export function applyPixelOutline(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  outlineHex: string,
): void {
  if (w <= 0 || h <= 0) return;
  const img = ctx.getImageData(0, 0, w, h);
  const dst = new Uint32Array(img.data.buffer);
  const src = new Uint32Array(dst);
  const abgr = hexToRgba32(outlineHex);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      if ((src[idx] >>> 24) >= 128) continue;
      const opaqueNeighbor =
        (x > 0 && (src[idx - 1] >>> 24) >= 128) ||
        (x + 1 < w && (src[idx + 1] >>> 24) >= 128) ||
        (y > 0 && (src[idx - w] >>> 24) >= 128) ||
        (y + 1 < h && (src[idx + w] >>> 24) >= 128);
      if (opaqueNeighbor) {
        dst[idx] = abgr;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}
