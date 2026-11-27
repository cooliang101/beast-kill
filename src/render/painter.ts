// 程序化像素异兽/小怪绘制引擎（高精细版本）。
//
// 坐标系约定（俯视视角，angle = 0 时）：
//   +X 为前方（头/吻/喙/神器前锋）
//   -X 为后方（尾/披风/尾羽）
//   ±Y 为左右对称两侧（肩/翅/四肢/双角）
//
// 本命真身绘制管线：
//   1. 在目标画布上画底层的阶梯光环（drawBeastAura，不走外描边，保持灵韵通透）；
//   2. 在离屏整数像素缓存画布上，以 angle = 0 逐层绘制：尾巴 → 羽翼/神环 → 躯干/甲胄 → 首颅/冠角 → 圣器；
//   3. 对缓存画布执行 4 邻域 1px 有色墨线描边后处理（applyPixelOutline），再做 source-atop 受击闪白；
//   4. 禁用平滑插值（imageSmoothingEnabled = false）贴回目标画布，杜绝任何预览/游戏内模糊。

import {
  applyPixelOutline,
  bodyFill,
  buildRamp,
  pxCurve,
  pxDitherEllipse,
  pxEllipse,
  pxLine,
  pxPixel,
  pxRect,
  pxRing,
  pxShadedEllipse,
  pxTri,
  shade,
} from './pixel';
import type { PixelRamp } from './pixel';
import type { BeastForm } from '../config/types';
import type { Enemy } from '../game/types';

type Ctx = CanvasRenderingContext2D;

export const KNOWN_ARCHETYPES = new Set([
  'cub',
  'wolf',
  'drake',
  'spider',
  'serpent',
  'bird',
  'turtle',
  'bat',
  'deity',
]);

export const KNOWN_WING_STYLES = new Set([
  'none',
  'wind_fins',
  'fin_wings',
  'bat_wings',
  'ribbon',
  'feathered_large',
  'cosmic_wings',
  'ribbon_fire',
  'halo_rings',
  'six_wings',
]);

export const KNOWN_TAIL_STYLES = new Set([
  'none',
  'fluffy',
  'wolf',
  'spiked_heavy',
  'fox',
  'stub',
  'eel',
  'whip',
  'peacock',
  'serpent',
  'ribbon_fire',
  'dragon',
]);

export const KNOWN_HORN_STYLES = new Set([
  'stub',
  'swept',
  'crown_spikes',
  'mandibles',
  'fox_ears',
  'bear_ears',
  'feeler',
  'bat_ears',
  'crest_gold',
  'demon_curved',
  'multi_heads',
  'crest_fire',
  'ice_crown',
  'bull_giant',
  'lion_mane',
  'antler_dragon',
  'ram_giant',
  'fire_crown',
  'tiger_king',
  'snake_entwine',
  'crown_god',
]);

export const KNOWN_AURA_STYLES = new Set([
  'chaos',
  'wind',
  'fire',
  'poison',
  'ice',
  'blood',
  'thunder',
  'rock',
  'phantom',
  'god',
]);

/** 复用离屏整数像素缓存画布，避免每帧创建 DOM 节点 */
let scratchCanvas: HTMLCanvasElement | null = null;
let scratchCtx: Ctx | null = null;

function ensureScratch(size: number): { canvas: HTMLCanvasElement; ctx: Ctx } | null {
  if (typeof document === 'undefined') return null;
  if (!scratchCanvas) {
    scratchCanvas = document.createElement('canvas');
    scratchCtx = scratchCanvas.getContext('2d', { willReadFrequently: true });
  }
  if (!scratchCtx) return null;
  if (scratchCanvas.width < size || scratchCanvas.height < size) {
    scratchCanvas.width = size;
    scratchCanvas.height = size;
  }
  return { canvas: scratchCanvas, ctx: scratchCtx };
}

function outlineOf(base: string): string {
  return buildRamp(base).outline;
}

function outlinedEllipse(ctx: Ctx, cx: number, cy: number, rx: number, ry: number, fill: string): void {
  pxEllipse(ctx, cx, cy, rx + 1, ry + 1, outlineOf(fill));
  pxEllipse(ctx, cx, cy, rx, ry, fill);
}

/** 锥形尾巴/触须/飘带（纯内部填充，外轮廓交给后处理统一描边以防断层） */
function taperedCurveTail(
  ctx: Ctx,
  baseX: number,
  baseY: number,
  angle: number,
  length: number,
  thickness: number,
  wave: number,
  ramp: PixelRamp,
  tipColor?: string,
  stripe = false,
): void {
  const segs = Math.max(5, Math.round(length * 0.7));
  let prevX = baseX;
  let prevY = baseY;
  for (let s = 1; s <= segs; s++) {
    const t = s / segs;
    const w = Math.sin(t * Math.PI * 1.65) * wave;
    const nx = -Math.sin(angle);
    const ny = Math.cos(angle);
    const x = baseX + Math.cos(angle) * length * t + nx * w;
    const y = baseY + Math.sin(angle) * length * t + ny * w;
    const th = Math.max(1, Math.round(thickness * (1 - t * 0.72)));
    const segColor = stripe && s % 2 === 0 ? ramp.deep : t > 0.72 && tipColor ? tipColor : ramp.mid;
    pxLine(ctx, prevX, prevY, x, y, segColor, th);
    if (th >= 3 && s < segs) {
      pxPixel(ctx, Math.round(x), Math.round(y - 1), ramp.light);
    }
    prevX = x;
    prevY = y;
  }
}

// ============================================================================
// 主入口
// ============================================================================

export function drawMythicalBeast(
  ctx: Ctx,
  form: BeastForm,
  x: number,
  y: number,
  radius: number,
  angle: number,
  walkPhase: number,
  hurtFlash = 0,
): void {
  const rT = Math.max(6, Math.round(radius));
  const pRamp = buildRamp(form.primary);
  const sRamp = buildRamp(form.secondary);
  const aRamp = buildRamp(form.accent);
  const bob = Math.round(Math.sin(walkPhase * 2) * Math.max(1, rT * 0.06));

  const half = Math.ceil(rT * 2.2) + 4;
  const box = half * 2;
  const scratch = ensureScratch(box);

  // 先在目标画布画底层灵韵光环（不受轮廓描边影响）
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  drawBeastAura(ctx, form, rT, walkPhase);

  if (scratch) {
    const { canvas: sc, ctx: sctx } = scratch;
    sctx.clearRect(0, 0, box, box);
    sctx.save();
    sctx.translate(half, half + bob);

    renderBeastLayers(sctx, form, rT, walkPhase, pRamp, sRamp, aRamp);
    sctx.restore();

    // 统一 1px 像素描边，生成干净闭合轮廓
    applyPixelOutline(sctx, box, box, hurtFlash > 0.18 ? '#ffffff' : pRamp.outline);

    // 严格裁剪在实心轮廓内的受击闪白抖动
    if (hurtFlash > 0) {
      sctx.save();
      sctx.globalCompositeOperation = 'source-atop';
      pxDitherEllipse(
        sctx,
        half,
        half,
        rT * 2.1,
        rT * 2.1,
        '#ffffff',
        Math.min(0.75, hurtFlash * 2.5),
        Math.floor(walkPhase * 4) & 1,
      );
      sctx.restore();
    }

    if (Math.abs(angle) > 0.001) {
      ctx.rotate(angle);
    }
    const prevSmooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(sc, 0, 0, box, box, -half, -half, box, box);
    ctx.imageSmoothingEnabled = prevSmooth;
  } else {
    // 无 DOM 降级直绘分支
    if (Math.abs(angle) > 0.001) ctx.rotate(angle);
    ctx.translate(0, bob);
    renderBeastLayers(ctx, form, rT, walkPhase, pRamp, sRamp, aRamp);
    if (hurtFlash > 0) {
      pxDitherEllipse(ctx, 0, 0, rT * 1.1, rT * 0.95, '#ffffff', Math.min(0.75, hurtFlash * 2.4), 0);
    }
  }

  ctx.restore();
}

function renderBeastLayers(
  ctx: Ctx,
  form: BeastForm,
  rT: number,
  walkPhase: number,
  pRamp: PixelRamp,
  sRamp: PixelRamp,
  aRamp: PixelRamp,
): void {
  drawBeastTails(ctx, form, rT, walkPhase, pRamp, sRamp, aRamp);
  if (form.wings && form.wings !== 'none') {
    drawBeastWings(ctx, form, rT, walkPhase, pRamp, sRamp, aRamp);
  }
  drawBeastBody(ctx, form, rT, walkPhase, pRamp, sRamp, aRamp);
  drawBeastHead(ctx, form, rT, walkPhase, pRamp, sRamp, aRamp);
  drawBeastRelics(ctx, form, rT, walkPhase, sRamp, aRamp);
}

// ============================================================================
// 阶梯光环与主题气场
// ============================================================================

function drawBeastAura(ctx: Ctx, form: BeastForm, rT: number, phase: number): void {
  const stage = form.stage || 1;
  ctx.save();

  ctx.globalAlpha = stage >= 4 ? 0.28 : 0.2;
  pxRing(ctx, 0, 0, Math.round(rT * 1.38), Math.round(rT * 1.38), form.secondary, 1);

  if (stage >= 2) {
    ctx.globalAlpha = 0.16;
    pxRing(ctx, 0, 0, Math.round(rT * 1.62), Math.round(rT * 1.62), form.primary, 1);
  }

  if (stage >= 3) {
    // 旋转像素符文弧（高阶展开八卦/星宿断环）
    ctx.globalAlpha = stage >= 5 ? 0.42 : 0.3;
    const rr = rT * (stage >= 5 ? 1.88 : 1.76);
    const spin = phase * (stage >= 5 ? 0.45 : 0.3);
    const segs = stage >= 5 ? 8 : 6;
    for (let i = 0; i < segs; i++) {
      const a0 = spin + (i * Math.PI * 2) / segs;
      const a1 = a0 + 0.34;
      pxLine(
        ctx,
        Math.round(Math.cos(a0) * rr),
        Math.round(Math.sin(a0) * rr),
        Math.round(Math.cos(a1) * rr),
        Math.round(Math.sin(a1) * rr),
        form.accent,
        1,
      );
      if (stage >= 5) {
        pxPixel(ctx, Math.round(Math.cos(a0 + 0.17) * (rr + 2)), Math.round(Math.sin(a0 + 0.17) * (rr + 2)), form.secondary);
      }
    }
  }

  // 环绕主题灵光粒子（火/冰/雷/毒/神等微弱绕行光点）
  const dots = stage >= 5 ? 8 : stage >= 4 ? 6 : stage >= 3 ? 4 : 3;
  const auraColor =
    form.aura === 'fire' ? '#fb923c' :
    form.aura === 'ice' ? '#7dd3fc' :
    form.aura === 'thunder' ? '#fef08a' :
    form.aura === 'poison' ? '#a3e635' :
    form.aura === 'blood' ? '#f43f5e' :
    form.aura === 'wind' ? '#6ee7b7' :
    form.aura === 'rock' ? '#fcd34d' :
    form.aura === 'phantom' ? '#f472b6' :
    form.accent;

  ctx.globalAlpha = 0.58;
  for (let i = 0; i < dots; i++) {
    const a = phase * 0.85 + (i * Math.PI * 2) / dots;
    const rr = rT * (1.28 + (i % 2) * 0.24);
    const px = Math.round(Math.cos(a) * rr);
    const py = Math.round(Math.sin(a) * rr);
    if (form.aura === 'god' && i % 2 === 0) {
      pxRect(ctx, px, py, 2, 1, auraColor);
    } else {
      pxPixel(ctx, px, py, auraColor);
    }
  }

  ctx.globalAlpha = 1;
  ctx.restore();
}

// ============================================================================
// 尾巴系统（全 11 种 tailStyle，沿 -X 向后伸展）
// ============================================================================

function drawBeastTails(
  ctx: Ctx,
  form: BeastForm,
  rT: number,
  phase: number,
  pRamp: PixelRamp,
  sRamp: PixelRamp,
  aRamp: PixelRamp,
): void {
  const count = form.tails || 0;
  const style = form.tailStyle;
  if (count <= 0 || style === 'none') return;

  const baseX = -rT * 0.58;

  if (style === 'stub') {
    // 短促蓬松熊尾
    pxShadedEllipse(ctx, baseX - rT * 0.14, 0, Math.max(2, rT * 0.2), Math.max(2, rT * 0.18), sRamp, false);
    pxPixel(ctx, Math.round(baseX - rT * 0.24), 0, sRamp.highlight);
    return;
  }

  if (style === 'peacock' || style === 'ribbon_fire') {
    const isFire = style === 'ribbon_fire';
    for (let i = 0; i < count; i++) {
      const spread = count === 1 ? 0 : (i / (count - 1) - 0.5) * (count >= 5 ? 1.55 : 1.05);
      const wave = Math.sin(phase * 3.8 + i * 0.85) * rT * 0.18;
      const ang = Math.PI + spread;
      const len = rT * (isFire ? 1.38 : 1.45);
      taperedCurveTail(ctx, baseX, spread * rT * 0.16, ang, len, 3, wave, isFire ? sRamp : pRamp, sRamp.light);
      const tipX = Math.round(baseX + Math.cos(ang) * len - Math.sin(ang) * wave * 0.45);
      const tipY = Math.round(spread * rT * 0.16 + Math.sin(ang) * len + Math.cos(ang) * wave * 0.45);
      // 孔雀尾羽眼斑 / 凤尾火星
      pxRect(ctx, tipX - 1, tipY - 1, 3, 3, sRamp.mid);
      pxPixel(ctx, tipX, tipY, isFire ? aRamp.highlight : form.accent);
    }
    return;
  }

  if (style === 'fox') {
    // 妖狐/九尾：错相蓬松大尾扇
    const thick = count >= 6 ? 3 : 4;
    const fanArc = count >= 6 ? 1.85 : 1.15;
    for (let i = 0; i < count; i++) {
      const ratio = count === 1 ? 0 : i / (count - 1) - 0.5;
      const spread = ratio * fanArc;
      const wave = Math.sin(phase * 3.4 + i * 0.72) * rT * 0.2;
      const ang = Math.PI + spread;
      const len = rT * (1.12 + (i % 2) * 0.14);
      taperedCurveTail(ctx, baseX + 1, ratio * rT * 0.34, ang, len, thick, wave, sRamp, sRamp.highlight);
      const tipX = Math.round(baseX + 1 + Math.cos(ang) * len);
      const tipY = Math.round(ratio * rT * 0.34 + Math.sin(ang) * len + wave * 0.35);
      pxRect(ctx, tipX - 1, tipY - 1, 2, 2, sRamp.highlight);
    }
    return;
  }

  if (style === 'spiked_heavy') {
    // 骨刺重尾锤（巨蜥/巨龟/饕餮）
    const wave = Math.sin(phase * 3) * rT * 0.16;
    taperedCurveTail(ctx, baseX, 0, Math.PI, rT * 1.25, 4, wave, pRamp, sRamp.mid);
    for (let k = 1; k <= 3; k++) {
      const tx = Math.round(baseX - rT * (0.28 * k));
      const ty = Math.round(Math.sin(k * 1.1) * wave * 0.5);
      pxPixel(ctx, tx, ty - 3, aRamp.light);
      pxPixel(ctx, tx, ty + 3, aRamp.light);
    }
    const maceX = Math.round(baseX - rT * 1.25);
    const maceY = Math.round(wave * 0.4);
    pxShadedEllipse(ctx, maceX, maceY, Math.max(2, rT * 0.2), Math.max(2, rT * 0.2), sRamp, false);
    pxPixel(ctx, maceX - 2, maceY, aRamp.highlight);
    return;
  }

  if (style === 'dragon') {
    // 应龙/祖龙/烛龙/祝融：鳞甲龙尾 + 焰尾簇
    for (let i = 0; i < count; i++) {
      const spread = count === 1 ? 0 : (i / (count - 1) - 0.5) * 0.7;
      const wave = Math.sin(phase * 4.0 + i * 0.9) * rT * 0.24;
      const ang = Math.PI + spread;
      const len = rT * 1.32;
      taperedCurveTail(ctx, baseX, 0, ang, len, 4, wave, sRamp, aRamp.light, true);
      const tx = Math.round(baseX + Math.cos(ang) * len);
      const ty = Math.round(Math.sin(ang) * len + wave * 0.45);
      pxTri(ctx, tx - 3, ty, tx + 1, ty - 3, tx + 1, ty + 3, aRamp.mid);
      pxPixel(ctx, tx - 2, ty, aRamp.highlight);
    }
    return;
  }

  if (style === 'serpent' || style === 'eel') {
    // 蛇尾/电鳗鳍尾（贴合蛇躯尾部收束）
    const isEel = style === 'eel';
    for (let i = 0; i < count; i++) {
      const spread = count === 1 ? 0 : (i / (count - 1) - 0.5) * 0.85;
      const wave = Math.sin(phase * 4.8 + i) * rT * 0.22;
      const ang = Math.PI + spread;
      const len = rT * 1.2;
      taperedCurveTail(ctx, baseX - rT * 0.22, 0, ang, len, 3, wave, isEel ? sRamp : pRamp, aRamp.mid);
      if (isEel) {
        pxLine(
          ctx,
          baseX - rT * 0.4,
          0,
          baseX - rT * 1.25,
          wave * 0.5,
          aRamp.light,
          1,
        );
      }
    }
    return;
  }

  if (style === 'whip') {
    // 倒刺鞭尾（猫/蝠/混沌魔神）
    for (let i = 0; i < count; i++) {
      const spread = count === 1 ? 0 : (i / (count - 1) - 0.5) * 0.95;
      const wave = Math.sin(phase * 5 + i * 1.1) * rT * 0.28;
      const ang = Math.PI + spread;
      const len = rT * 1.38;
      taperedCurveTail(ctx, baseX, spread * rT * 0.15, ang, len, 2, wave, sRamp, aRamp.light);
      const tipX = Math.round(baseX + Math.cos(ang) * len);
      const tipY = Math.round(spread * rT * 0.15 + Math.sin(ang) * len + wave * 0.4);
      pxTri(ctx, tipX - 3, tipY, tipX, tipY - 2, tipX, tipY + 2, aRamp.highlight);
    }
    return;
  }

  // 'fluffy' / 'wolf' 默认狼尾/蓬松尾
  const fluffy = style === 'fluffy';
  const thick = fluffy ? 4 : 3;
  for (let i = 0; i < count; i++) {
    const spread = count === 1 ? 0 : (i / (count - 1) - 0.5) * 1.05;
    const wave = Math.sin(phase * 3.6 + i * 0.9) * rT * 0.2;
    const ang = Math.PI + spread;
    const len = rT * (fluffy ? 1.12 : 1.22);
    taperedCurveTail(ctx, baseX, spread * rT * 0.14, ang, len, thick, wave, sRamp, sRamp.highlight);
    if (fluffy) {
      const tipX = Math.round(baseX + Math.cos(ang) * len);
      const tipY = Math.round(spread * rT * 0.14 + Math.sin(ang) * len + wave * 0.4);
      pxRect(ctx, tipX - 1, tipY - 1, 2, 2, sRamp.highlight);
    }
  }
}

// ============================================================================
// 羽翼与神环系统（全 9 种非 none 样式，±Y 对称展开）
// ============================================================================

function drawBeastWings(
  ctx: Ctx,
  form: BeastForm,
  rT: number,
  phase: number,
  _pRamp: PixelRamp,
  sRamp: PixelRamp,
  aRamp: PixelRamp,
): void {
  const flap = Math.round(Math.sin(phase * 4.4) * Math.max(1, rT * 0.14));
  const wings = form.wings;

  if (wings === 'halo_rings') {
    // 神环圆轮（盘古/东皇/始麒麟）：肩背大圆神环 + 环绕光珠 + 四象刻度
    const haloX = Math.round(-rT * 0.12);
    const haloR = Math.round(rT * 1.18);
    pxRing(ctx, haloX, 0, haloR, haloR, sRamp.mid, 2);
    pxRing(ctx, haloX, 0, haloR - 1, haloR - 1, aRamp.light, 1);
    for (let i = 0; i < 6; i++) {
      const a = phase * 1.3 + (i * Math.PI * 2) / 6;
      const bx = Math.round(haloX + Math.cos(a) * (haloR + 1));
      const by = Math.round(Math.sin(a) * (haloR + 1));
      pxRect(ctx, bx - 1, by - 1, 2, 2, i % 2 === 0 ? aRamp.highlight : sRamp.light);
    }
    return;
  }

  if (wings === 'ribbon' || wings === 'ribbon_fire') {
    // 仙气飘带 / 南明烈焰绫（对称绕身向后飞舞）
    const isFire = wings === 'ribbon_fire';
    for (const side of [-1, 1]) {
      const baseY = side * rT * 0.36;
      const wave = Math.sin(phase * 4 + side * 1.2) * rT * 0.25;
      pxCurve(
        ctx,
        rT * 0.15,
        baseY,
        -rT * 0.35,
        side * rT * 1.15 + wave,
        -rT * 1.28,
        side * rT * 0.85 - wave * 0.5,
        sRamp.mid,
        3,
      );
      pxCurve(
        ctx,
        rT * 0.1,
        baseY,
        -rT * 0.35,
        side * rT * 1.1 + wave,
        -rT * 1.22,
        side * rT * 0.82 - wave * 0.5,
        isFire ? aRamp.highlight : sRamp.highlight,
        1,
      );
      if (isFire) {
        pxRect(
          ctx,
          Math.round(-rT * 1.32),
          Math.round(side * rT * 0.85 - wave * 0.5) - 1,
          3,
          3,
          aRamp.mid,
        );
        pxPixel(ctx, Math.round(-rT * 1.32), Math.round(side * rT * 0.85 - wave * 0.5), aRamp.highlight);
      }
    }
    return;
  }

  if (wings === 'wind_fins' || wings === 'fin_wings') {
    // 疾风翼鳍 / 水雷鳃鳍：双侧流线型鳍片
    const isFin = wings === 'fin_wings';
    for (const side of [-1, 1]) {
      const sy = side * rT * 0.34;
      const tipX = -rT * 0.58 - flap * 0.5;
      const tipY = side * rT * (isFin ? 1.05 : 0.95) - side * flap * 0.35;
      pxTri(ctx, rT * 0.16, sy, tipX, tipY, -rT * 0.42, side * rT * 0.32, sRamp.mid);
      // 鳍骨射线
      pxLine(ctx, rT * 0.05, sy, tipX + rT * 0.12, tipY * 0.85, sRamp.highlight, 1);
      pxLine(ctx, -rT * 0.1, sy, -rT * 0.48, side * rT * 0.68, aRamp.light, 1);
    }
    return;
  }

  if (wings === 'bat_wings') {
    // 蝙蝠恶魔翼：骨节翼爪 + 指骨撑条 + 内凹锯齿翼膜
    for (const side of [-1, 1]) {
      const sx = Math.round(-rT * 0.04);
      const sy = Math.round(side * rT * 0.3);
      const elbowX = Math.round(rT * 0.18 - flap * 0.3);
      const elbowY = Math.round(side * rT * 0.92);
      const tipX = Math.round(-rT * 0.65);
      const tipY = Math.round(side * rT * 1.28 - side * flap * 0.4);
      const midX = Math.round(-rT * 0.52);
      const midY = Math.round(side * rT * 0.82);

      // 翼膜主体（两片重叠避免过于单薄）
      pxTri(ctx, sx, sy, elbowX, elbowY, midX, midY, sRamp.deep);
      pxTri(ctx, elbowX, elbowY, tipX, tipY, midX, midY, sRamp.mid);
      // 翼膜内亮区
      pxTri(ctx, sx, sy, elbowX, Math.round(elbowY * 0.78), midX + 2, Math.round(midY * 0.75), sRamp.mid);

      // 骨架棱线
      pxLine(ctx, sx, sy, elbowX, elbowY, sRamp.light, 2);
      pxLine(ctx, elbowX, elbowY, tipX, tipY, sRamp.light, 1);
      pxLine(ctx, elbowX, elbowY, midX, midY, aRamp.mid, 1);
      // 翼关节前端小勾爪
      pxPixel(ctx, elbowX + 1, elbowY, aRamp.highlight);
    }
    return;
  }

  // 'feathered_large' / 'cosmic_wings' / 'six_wings'：多层羽翼
  const pairs = wings === 'six_wings' ? 3 : 1;
  const isCosmic = wings === 'cosmic_wings';
  for (let p = 0; p < pairs; p++) {
    const scaleP = 1 - p * 0.2;
    const xBase = rT * (0.16 - p * 0.24);
    const wingSpanY = rT * 1.28 * scaleP;
    const wingBackX = -rT * 0.88 * scaleP;
    const wingFlap = Math.round(flap * (0.6 - p * 0.12));

    for (const side of [-1, 1]) {
      const sy = side * rT * 0.26;
      // 三枚后掠错落飞羽（逐片外展并向 -X 后掠，保留尾缘羽尖缺口）
      for (let f = 0; f < 3; f++) {
        const rootX = xBase - f * rT * 0.14;
        const tipY = sy + side * wingSpanY * (1.0 - f * 0.24) - side * wingFlap * 0.35;
        const tipX = -rT * (0.28 + (2 - f) * 0.26);
        const midX = wingBackX + f * rT * 0.1;
        const midY = tipY - side * rT * 0.22;
        pxTri(ctx, rootX, sy, tipX, tipY, midX, midY, f === 0 ? sRamp.mid : sRamp.deep);
        if (isCosmic || wings === 'feathered_large') {
          pxPixel(ctx, Math.round(tipX), Math.round(tipY), f === 0 ? aRamp.highlight : sRamp.highlight);
        }
      }

      // 前缘翼肩高光与亮覆羽层
      pxTri(
        ctx,
        xBase,
        sy,
        -rT * 0.2,
        sy + side * wingSpanY * 0.8 - side * wingFlap * 0.24,
        -rT * 0.54,
        sy + side * wingSpanY * 0.34,
        sRamp.light,
      );
      pxLine(
        ctx,
        xBase,
        sy,
        -rT * 0.78 * scaleP,
        sy + side * wingSpanY * 0.96 - side * wingFlap * 0.3,
        sRamp.highlight,
        1,
      );

      if (isCosmic) {
        pxPixel(ctx, Math.round(-rT * 0.42), Math.round(sy + side * wingSpanY * 0.56), form.accent);
        pxPixel(ctx, Math.round(-rT * 0.26), Math.round(sy + side * wingSpanY * 0.38), '#ffffff');
      }
    }
  }
}

// ============================================================================
// 躯干与九大原型（cub / wolf / drake / spider / serpent / bird / turtle / bat / deity）
// ============================================================================

function drawBeastBody(
  ctx: Ctx,
  form: BeastForm,
  rT: number,
  phase: number,
  pRamp: PixelRamp,
  sRamp: PixelRamp,
  aRamp: PixelRamp,
): void {
  switch (form.archetype) {
    case 'cub': {
      // 混沌幼崽：圆润毛绒团子身 + 4 只短胖小爪 + 脊背混沌印记
      const paws: Array<[number, number, number]> = [
        [rT * 0.28, -rT * 0.52, 0],
        [rT * 0.28, rT * 0.52, Math.PI],
        [-rT * 0.34, -rT * 0.48, Math.PI],
        [-rT * 0.34, rT * 0.48, 0],
      ];
      for (const [lx, ly, p] of paws) {
        const stride = Math.round(Math.sin(phase * 5 + p) * Math.max(1, rT * 0.14));
        pxRect(ctx, Math.round(lx + stride) - 1, Math.round(ly) - 1, 3, 3, pRamp.deep);
        pxPixel(ctx, Math.round(lx + stride) + 1, Math.round(ly), sRamp.light);
      }
      pxShadedEllipse(ctx, -rT * 0.08, 0, rT * 0.66, rT * 0.56, pRamp, true);
      // 两侧颊毛簇
      for (const side of [-1, 1]) {
        pxTri(ctx, rT * 0.1, side * rT * 0.42, -rT * 0.08, side * rT * 0.68, -rT * 0.18, side * rT * 0.38, sRamp.mid);
      }
      // 混沌印记亮核
      pxRect(ctx, Math.round(-rT * 0.12) - 1, -1, 3, 3, sRamp.mid);
      pxPixel(ctx, Math.round(-rT * 0.12), 0, aRamp.highlight);
      break;
    }

    case 'wolf': {
      // 狼/狐/猫/麒麟/穷奇/犼：前胸宽厚、腰身收窄的掠食者体型 + 4 条两段步足 + 领毛
      const legs: Array<[number, number, number]> = [
        [rT * 0.32, -rT * 0.52, 0],
        [rT * 0.32, rT * 0.52, Math.PI],
        [-rT * 0.44, -rT * 0.46, Math.PI],
        [-rT * 0.44, rT * 0.46, 0],
      ];
      for (const [lx, ly, p] of legs) {
        const stride = Math.round(Math.sin(phase * 5.2 + p) * Math.max(1, rT * 0.2));
        const signY = ly < 0 ? -1 : 1;
        const footX = Math.round(lx + stride);
        const footY = Math.round(ly + signY * rT * 0.16);
        pxLine(ctx, lx * 0.65, ly * 0.72, footX, footY, pRamp.deep, 2);
        // 麒麟足踏祥云
        if (form.id === 'qilin_sage' || form.id === 'shiqilin_sovereign') {
          pxRect(ctx, footX - 1, footY - 1, 3, 2, sRamp.light);
        } else {
          pxPixel(ctx, footX + 1, footY, aRamp.highlight);
        }
      }

      // 后躯 + 修长前胸
      pxShadedEllipse(ctx, -rT * 0.3, 0, rT * 0.48, rT * 0.42, pRamp, true);
      pxShadedEllipse(ctx, rT * 0.12, 0, rT * 0.54, rT * 0.54, pRamp, true);

      // 肩背鬃领（狐/狼/犼/白虎各有层次）
      for (const side of [-1, 1]) {
        pxTri(
          ctx,
          rT * 0.36,
          side * rT * 0.18,
          -rT * 0.04,
          side * rT * 0.56,
          -rT * 0.18,
          side * rT * 0.22,
          sRamp.mid,
        );
      }

      // 形态专属躯干斑纹
      if (form.id === 'baihu_slayer') {
        // 白虎庚金虎斑
        for (const sx of [-0.36, -0.1, 0.16]) {
          pxLine(ctx, rT * sx, -rT * 0.38, rT * (sx - 0.08), -rT * 0.1, aRamp.deep, 1);
          pxLine(ctx, rT * sx, rT * 0.38, rT * (sx - 0.08), rT * 0.1, aRamp.deep, 1);
          pxPixel(ctx, Math.round(rT * sx), 0, sRamp.mid);
        }
      } else if (form.id === 'qilin_sage' || form.id === 'shiqilin_sovereign') {
        // 麒麟龙鳞抖动斑
        for (let i = -2; i <= 1; i++) {
          pxPixel(ctx, Math.round(i * rT * 0.2), -2, sRamp.highlight);
          pxPixel(ctx, Math.round(i * rT * 0.2 + 1), 2, aRamp.light);
        }
      } else if (form.id === 'qiongqi_beast') {
        // 穷奇背脊骨刺
        for (let i = -2; i <= 1; i++) {
          pxRect(ctx, Math.round(i * rT * 0.22), -1, 2, 2, aRamp.light);
        }
      } else if (form.id === 'gale_wolf') {
        // 疾风裂风纹
        for (const side of [-1, 1]) {
          pxLine(ctx, rT * 0.2, side * rT * 0.34, -rT * 0.38, side * rT * 0.22, sRamp.highlight, 1);
        }
      } else if (form.id === 'phantom_cat') {
        // 幽冥灵猫月牙符文
        for (const side of [-1, 1]) {
          pxPixel(ctx, Math.round(-rT * 0.24), Math.round(side * rT * 0.26), aRamp.highlight);
          pxPixel(ctx, Math.round(-rT * 0.32), Math.round(side * rT * 0.22), sRamp.light);
        }
      } else {
        // 脊背亮线
        pxLine(ctx, -rT * 0.45, 0, rT * 0.25, 0, pRamp.light, 1);
      }
      break;
    }

    case 'drake': {
      // 重甲巨兽（熔岩巨蜥/狂暴战熊/夔牛/饕餮）：宽厚躯干 + 粗壮前踏四肢
      const isBear = form.id === 'berserk_bear';
      for (const side of [-1, 1]) {
        for (const front of [-1, 1]) {
          const stride = Math.round(Math.sin(phase * 4.2 + side * front) * Math.max(1, rT * 0.14));
          const lx = Math.round(front * rT * 0.38 + stride);
          const ly = Math.round(side * rT * 0.66);
          pxRect(ctx, lx - 2, ly - 1, 4, 3, pRamp.deep);
          pxPixel(ctx, lx + 2, ly, aRamp.highlight);
        }
      }

      pxShadedEllipse(ctx, -rT * 0.04, 0, rT * 0.78, rT * (isBear ? 0.74 : 0.64), pRamp, true);

      if (form.id === 'taotie_fiend') {
        // 饕餮背腹深渊噬口 + 环绕白金利齿
        pxEllipse(ctx, -rT * 0.06, 0, rT * 0.42, rT * 0.34, '#050208');
        pxRing(ctx, -rT * 0.06, 0, Math.round(rT * 0.44), Math.round(rT * 0.36), sRamp.mid, 1);
        for (let k = 0; k < 6; k++) {
          const a = (k * Math.PI * 2) / 6 + phase * 0.4;
          const fx = Math.round(-rT * 0.06 + Math.cos(a) * rT * 0.3);
          const fy = Math.round(Math.sin(a) * rT * 0.24);
          pxPixel(ctx, fx, fy, '#fef9c3');
        }
      } else if (form.id === 'magma_drake') {
        // 熔岩裂缝脉络 + 黑曜脊板
        for (let i = -2; i <= 1; i++) {
          const rx = Math.round(i * rT * 0.24);
          pxLine(ctx, rx, -rT * 0.34, rx - rT * 0.1, rT * 0.34, sRamp.mid, 1);
          pxPixel(ctx, rx, 0, aRamp.highlight);
        }
      } else if (form.id === 'berserk_bear') {
        // 战熊血怒抓痕 + 厚肩绒
        for (const side of [-1, 1]) {
          pxShadedEllipse(ctx, rT * 0.14, side * rT * 0.36, rT * 0.28, rT * 0.26, pRamp, false);
          pxLine(ctx, -rT * 0.15, side * rT * 0.3, rT * 0.15, side * rT * 0.16, sRamp.light, 1);
        }
      } else if (form.id === 'kuiniu_beast') {
        // 夔牛雷纹带
        for (const side of [-1, 1]) {
          pxCurve(ctx, rT * 0.22, side * rT * 0.2, 0, side * rT * 0.5, -rT * 0.32, side * rT * 0.28, aRamp.mid, 1);
        }
        pxLine(ctx, -rT * 0.5, 0, rT * 0.3, 0, sRamp.light, 1);
      }
      break;
    }

    case 'spider': {
      // 深渊毒蛛：8 条三段式毒肢 + 膨大毒囊腹 + 前胸头甲
      const legLift = Math.round(Math.sin(phase * 6) * Math.max(1, rT * 0.12));
      for (const side of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          const ang = side * (0.42 + i * 0.42);
          const lift = legLift * (i % 2 === 0 ? 1 : -1);
          const kx = Math.round(Math.cos(ang) * rT * 0.72);
          const ky = Math.round(Math.sin(ang) * rT * 0.72) + lift;
          const tx = Math.round(Math.cos(ang - side * 0.16) * rT * 1.24);
          const ty = Math.round(Math.sin(ang - side * 0.16) * rT * 1.24) + Math.round(lift * 0.5);
          pxLine(ctx, 0, side * Math.round(rT * 0.18), kx, ky, pRamp.deep, 2);
          pxLine(ctx, kx, ky, tx, ty, sRamp.mid, 1);
          pxPixel(ctx, tx, ty, aRamp.highlight);
        }
      }
      // 膨大毒腹（后）+ 胸甲（前）
      pxShadedEllipse(ctx, -rT * 0.46, 0, rT * 0.56, rT * 0.52, pRamp, true);
      pxShadedEllipse(ctx, rT * 0.22, 0, rT * 0.34, rT * 0.3, sRamp, false);
      // 毒腹砂漏魔纹
      pxTri(ctx, -rT * 0.46, 0, -rT * 0.7, -rT * 0.22, -rT * 0.7, rT * 0.22, sRamp.light);
      pxTri(ctx, -rT * 0.46, 0, -rT * 0.24, -rT * 0.18, -rT * 0.24, rT * 0.18, aRamp.mid);
      pxPixel(ctx, Math.round(-rT * 0.46), 0, aRamp.highlight);
      break;
    }

    case 'serpent': {
      // 蛇/龙/电鳗/女娲：10 节 S 形扭动蛇躯 + 鳞脊高光 + 龙爪
      const isDragon =
        form.id === 'yinglong_dragon' ||
        form.id === 'zhulong_creator' ||
        form.id === 'zulong_ancestor';
      const isNuwa = form.id === 'nuwa_saint';
      const isEel = form.id === 'thunder_eel';
      const segments = 10;

      for (let i = segments; i >= 1; i--) {
        const t = i / segments;
        const sx = Math.round((0.36 - t * 1.46) * rT);
        const sy = Math.round(Math.sin(phase * 4.4 - i * 0.58) * rT * (0.08 + t * 0.26));
        const sr = Math.max(2, Math.round(rT * (0.46 - t * 0.26)));
        const ramp = i % 2 === 0 ? pRamp : sRamp;
        pxShadedEllipse(ctx, sx, sy, sr, sr, ramp, false);
        if (i <= 7) {
          pxPixel(ctx, sx, sy - Math.max(1, Math.round(sr * 0.5)), aRamp.light);
        }
        // 龙爪（第 3 节与第 6 节左右伸爪）
        if (isDragon && (i === 3 || i === 6)) {
          for (const side of [-1, 1]) {
            const cx = sx + 2;
            const cy = sy + side * Math.round(sr + rT * 0.34);
            pxLine(ctx, sx, sy + side * sr, cx, cy, pRamp.deep, 2);
            pxPixel(ctx, cx + 1, cy, aRamp.highlight);
            pxPixel(ctx, cx - 1, cy + side, aRamp.highlight);
          }
        }
        if (isEel && i % 2 === 1) {
          pxPixel(ctx, sx, sy, sRamp.highlight);
        }
      }

      // 女娲圣躯：人首蛇身上半身披帛肩甲
      if (isNuwa) {
        pxShadedEllipse(ctx, rT * 0.2, 0, rT * 0.42, rT * 0.48, sRamp, true);
        pxRect(ctx, Math.round(rT * 0.14), -Math.round(rT * 0.32), 2, Math.round(rT * 0.64), aRamp.mid);
      }
      break;
    }

    case 'bird': {
      // 神鸟（雷鹏/毕方/鲲鹏/朱雀/帝俊/元凤）：流线飞禽胸廓 + 叠片羽衣 + 尾爪
      pxShadedEllipse(ctx, -rT * 0.06, 0, rT * 0.72, rT * 0.48, pRamp, true);
      // 叠羽肩披
      for (const side of [-1, 1]) {
        pxTri(ctx, rT * 0.36, side * rT * 0.12, -rT * 0.22, side * rT * 0.44, -rT * 0.38, side * rT * 0.1, sRamp.mid);
      }
      // 脊羽纹与星斑/日轮印
      pxLine(ctx, -rT * 0.56, 0, rT * 0.28, 0, sRamp.light, 1);
      if (form.id === 'kunpeng_myth') {
        pxPixel(ctx, Math.round(-rT * 0.2), -2, aRamp.highlight);
        pxPixel(ctx, Math.round(-rT * 0.38), 2, sRamp.highlight);
        pxPixel(ctx, 0, 3, '#fef9c3');
      } else if (form.id === 'dijun_emperor' || form.id === 'zhuque_phoenix' || form.id === 'yuanfeng_immortal') {
        pxRect(ctx, -1, -2, 3, 4, aRamp.mid);
        pxPixel(ctx, 0, 0, '#ffffff');
      }
      break;
    }

    case 'turtle': {
      // 磐石巨龟 / 玄武圣兽：4 只划水粗足 + 棱面龟甲 + 龟甲铭文 + 玄武盘蛇
      for (const side of [-1, 1]) {
        for (const front of [-1, 1]) {
          const swing = Math.round(Math.sin(phase * 3.8 + side * front) * Math.max(1, rT * 0.12));
          const fx = Math.round(front * rT * 0.46 + swing);
          const fy = Math.round(side * rT * 0.66);
          pxRect(ctx, fx - 2, fy - 2, 4, 4, sRamp.deep);
          pxPixel(ctx, fx + 2, fy, aRamp.light);
        }
      }

      // 外缘裙甲 + 内凸龟背
      pxShadedEllipse(ctx, -rT * 0.04, 0, rT * 0.82, rT * 0.76, sRamp, false);
      pxShadedEllipse(ctx, -rT * 0.04, 0, rT * 0.68, rT * 0.62, pRamp, true);

      // 龟甲六角裂纹 + 中心甲盾
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        pxLine(
          ctx,
          -rT * 0.04,
          0,
          Math.round(-rT * 0.04 + Math.cos(a) * rT * 0.62),
          Math.round(Math.sin(a) * rT * 0.56),
          aRamp.mid,
          1,
        );
      }
      pxShadedEllipse(ctx, -rT * 0.04, 0, rT * 0.28, rT * 0.24, sRamp, false);

      // 玄武圣兽：盘绕在背甲上的青翠灵蛇
      if (form.id === 'xuanwu_saint') {
        pxCurve(
          ctx,
          -rT * 0.45,
          -rT * 0.34,
          0,
          rT * 0.58,
          rT * 0.44,
          -rT * 0.38,
          aRamp.mid,
          3,
        );
        pxCurve(
          ctx,
          -rT * 0.45,
          -rT * 0.34,
          0,
          rT * 0.58,
          rT * 0.44,
          -rT * 0.38,
          aRamp.highlight,
          1,
        );
        // 灵蛇小首（向左前方扬起）
        const sx = Math.round(rT * 0.52);
        const sy = Math.round(-rT * 0.44);
        pxShadedEllipse(ctx, sx, sy, Math.max(2, rT * 0.16), Math.max(2, rT * 0.14), aRamp, false);
        pxPixel(ctx, sx + 1, sy, form.eyeColor);
      }
      break;
    }

    case 'bat': {
      // 噬血魔蝠：紧凑绒毛躯干（无四足兽腿！）+ 收拢后爪
      for (const side of [-1, 1]) {
        pxLine(ctx, -rT * 0.34, side * rT * 0.16, -rT * 0.64, side * rT * 0.26, pRamp.deep, 1);
        pxPixel(ctx, Math.round(-rT * 0.66), Math.round(side * rT * 0.28), aRamp.highlight);
      }
      pxShadedEllipse(ctx, -rT * 0.02, 0, rT * 0.5, rT * 0.36, pRamp, true);
      // 胸前绒领
      pxShadedEllipse(ctx, rT * 0.18, 0, rT * 0.22, rT * 0.3, sRamp, false);
      break;
    }

    case 'deity': {
      // 洪荒神魔（冰夷/祝融/共工/盘古/混沌魔神/东皇太一）：
      // 飘动战袍下摆（-X）+ 阔肩甲冑（±Y）+ 核心护心镜
      const capeWave = Math.round(Math.sin(phase * 3.8) * Math.max(1, rT * 0.16));
      pxTri(
        ctx,
        rT * 0.05,
        -rT * 0.52,
        rT * 0.05,
        rT * 0.52,
        -rT * 1.05,
        capeWave,
        sRamp.deep,
      );
      pxLine(ctx, rT * 0.02, 0, -rT * 0.92, capeWave, aRamp.mid, 1);

      // 胸甲
      pxShadedEllipse(ctx, rT * 0.04, 0, rT * 0.48, rT * 0.56, pRamp, true);

      // 左右重型肩甲（±Y 对称）
      for (const side of [-1, 1]) {
        const sy = Math.round(side * rT * 0.58);
        pxShadedEllipse(ctx, rT * 0.08, sy, rT * 0.34, rT * 0.28, sRamp, false);
        pxLine(ctx, rT * 0.22, sy, -rT * 0.08, sy + side * 2, aRamp.light, 1);
      }

      // 护心神纹宝石
      pxRect(ctx, Math.round(rT * 0.12) - 1, -2, 3, 4, aRamp.mid);
      pxPixel(ctx, Math.round(rT * 0.12), 0, '#ffffff');
      break;
    }

    default: {
      pxShadedEllipse(ctx, 0, 0, rT * 0.7, rT * 0.55, pRamp, true);
      break;
    }
  }
}

// ============================================================================
// 头部、吻部/喙部、复眼/灵瞳 与 21 种冠角耳饰
// ============================================================================

function drawBeastHead(
  ctx: Ctx,
  form: BeastForm,
  rT: number,
  phase: number,
  pRamp: PixelRamp,
  sRamp: PixelRamp,
  aRamp: PixelRamp,
): void {
  const hx = Math.round(
    form.archetype === 'deity' ? rT * 0.42 :
    form.archetype === 'cub' ? rT * 0.5 :
    rT * 0.56,
  );
  const eyeColor = form.eyeColor || '#fef08a';

  // 多头大蛇（八岐/相柳）：多条独立蜿蜒颈部前探
  if (form.horns === 'multi_heads') {
    const heads = 5;
    for (let h = 0; h < heads; h++) {
      const ratio = h / (heads - 1) - 0.5;
      const neckWave = Math.sin(phase * 3.6 + h * 1.2) * rT * 0.12;
      const headX = Math.round(hx + rT * (0.28 - Math.abs(ratio) * 0.25));
      const headY = Math.round(ratio * rT * 1.15 + neckWave);
      pxCurve(ctx, rT * 0.15, ratio * rT * 0.25, rT * 0.46, headY * 0.72, headX, headY, pRamp.deep, 3);
      pxCurve(ctx, rT * 0.15, ratio * rT * 0.25, rT * 0.46, headY * 0.72, headX, headY, pRamp.mid, 1);
      pxShadedEllipse(ctx, headX, headY, Math.max(3, rT * 0.24), Math.max(2, rT * 0.18), pRamp, false);
      // 毒牙与邪瞳
      pxPixel(ctx, headX + 2, headY - 1, '#ffffff');
      pxPixel(ctx, headX + 2, headY + 1, '#ffffff');
      pxPixel(ctx, headX + 1, headY - 1, eyeColor);
      pxPixel(ctx, headX + 1, headY + 1, eyeColor);
    }
    return;
  }

  // 头颅尺寸按原型区分
  const headRx =
    form.archetype === 'cub' ? rT * 0.46 :
    form.archetype === 'deity' ? rT * 0.34 :
    form.archetype === 'spider' ? rT * 0.26 :
    rT * 0.4;
  const headRy =
    form.archetype === 'cub' ? rT * 0.42 :
    form.archetype === 'deity' ? rT * 0.36 :
    form.archetype === 'spider' ? rT * 0.24 :
    rT * 0.34;

  // 头颅底层（先画耳角后面部分或头冠底层，再叠眼睛）
  pxShadedEllipse(ctx, hx, 0, headRx, headRy, pRamp, false);

  // 吻部 / 喙部 / 獠牙（+X 前伸；神明不画兽吻）
  if (form.archetype === 'bird') {
    // 锐利猛禽/神凰勾喙
    pxTri(ctx, hx + rT * 0.25, -rT * 0.18, hx + rT * 0.25, rT * 0.18, hx + rT * 0.72, 0, aRamp.mid);
    pxLine(ctx, hx + rT * 0.28, 0, hx + rT * 0.68, 0, aRamp.highlight, 1);
  } else if (form.archetype === 'bat') {
    // 魔蝠短吻 + 一对雪白尖牙
    pxTri(ctx, hx + rT * 0.24, -rT * 0.14, hx + rT * 0.24, rT * 0.14, hx + rT * 0.48, 0, pRamp.deep);
    pxPixel(ctx, Math.round(hx + rT * 0.4), -Math.max(1, Math.round(rT * 0.1)), '#ffffff');
    pxPixel(ctx, Math.round(hx + rT * 0.4), Math.max(1, Math.round(rT * 0.1)), '#ffffff');
  } else if (form.archetype === 'deity') {
    // 神明额冕压边 + 威严面甲纹
    pxRect(ctx, hx + Math.round(rT * 0.18), -Math.round(rT * 0.18), 2, Math.round(rT * 0.36), sRamp.light);
    pxPixel(ctx, hx + Math.round(rT * 0.08), 0, aRamp.highlight);
  } else if (form.archetype === 'spider') {
    // 蛛螯已在 drawHorns(mandibles) 中突出绘制
  } else {
    // 兽/龙/龟/幼崽前吻 + 鼻尖高光
    const snoutLen = form.archetype === 'cub' ? 0.44 : 0.62;
    pxTri(
      ctx,
      hx + rT * 0.22,
      -rT * 0.2,
      hx + rT * 0.22,
      rT * 0.2,
      hx + rT * snoutLen,
      0,
      pRamp.deep,
    );
    pxPixel(ctx, Math.round(hx + rT * snoutLen - 1), 0, pRamp.light);
    // 神龙长须（应龙/烛龙/祖龙）
    if (form.id === 'yinglong_dragon' || form.id === 'zhulong_creator' || form.id === 'zulong_ancestor') {
      for (const side of [-1, 1]) {
        const wave = Math.sin(phase * 4.5 + side) * 2;
        pxCurve(
          ctx,
          hx + rT * 0.42,
          side * rT * 0.14,
          hx + rT * 0.62,
          side * rT * 0.48 + wave,
          hx + rT * 0.22,
          side * rT * 0.68 + wave,
          aRamp.highlight,
          1,
        );
      }
    }
  }

  // 角 / 耳 / 冠冕（严格沿 +X 前 / ±Y 对称）
  drawHorns(ctx, form, rT, hx, pRamp, sRamp, aRamp);

  // 传神像素眼睛
  if (form.archetype === 'spider') {
    // 六眼毒蛛眼簇
    const ex = Math.round(hx + rT * 0.18);
    for (const side of [-1, 1]) {
      pxPixel(ctx, ex, Math.round(side * rT * 0.14), eyeColor);
      pxPixel(ctx, ex + 2, Math.round(side * rT * 0.08), aRamp.highlight);
      pxPixel(ctx, ex - 2, Math.round(side * rT * 0.18), eyeColor);
    }
    return;
  }

  const eyeX = Math.round(hx + rT * (form.archetype === 'cub' ? 0.18 : form.archetype === 'deity' ? 0.16 : 0.18));
  const eyeY = Math.max(2, Math.round(rT * (form.archetype === 'cub' ? 0.2 : 0.17)));
  const eyeDark = outlineOf(eyeColor);
  for (const side of [-1, 1]) {
    const sy = side * eyeY;
    if (rT >= 13) {
      // 暗眼眶底 + 虹膜亮色 + 1px 白色反光瞳点
      pxRect(ctx, eyeX - 1, sy - 1, 3, 2, eyeDark);
      pxRect(ctx, eyeX, sy - 1, 2, 2, eyeColor);
      pxPixel(ctx, eyeX + 1, sy - 1, '#ffffff');
    } else {
      pxRect(ctx, eyeX, sy - 1, 2, 2, eyeColor);
      pxPixel(ctx, eyeX + 1, sy, '#ffffff');
    }
  }
}

function drawHorns(
  ctx: Ctx,
  form: BeastForm,
  rT: number,
  hx: number,
  _pRamp: PixelRamp,
  sRamp: PixelRamp,
  aRamp: PixelRamp,
): void {
  const style = form.horns;

  switch (style) {
    case 'multi_heads':
      break;

    case 'antler_dragon': {
      // 分叉龙角/麒麟鹿角：向斜后方（-X, ±Y）分两叉展开
      for (const side of [-1, 1]) {
        pxLine(ctx, hx - rT * 0.08, side * rT * 0.24, hx - rT * 0.54, side * rT * 0.72, aRamp.mid, 2);
        pxLine(ctx, hx - rT * 0.28, side * rT * 0.46, hx - rT * 0.22, side * rT * 0.88, aRamp.light, 1);
        pxPixel(ctx, Math.round(hx - rT * 0.54), Math.round(side * rT * 0.72), aRamp.highlight);
      }
      break;
    }

    case 'crown_god': {
      // 创世五阶神冕（盘古/烛龙/女娲/帝俊/东皇）：横跨头顶 ±Y 的圣冠 + 中央神宝石
      for (let i = -2; i <= 2; i++) {
        const yOff = i * rT * 0.16;
        const len = rT * (i === 0 ? 0.36 : Math.abs(i) === 1 ? 0.28 : 0.22);
        pxLine(ctx, hx - rT * 0.1, yOff, hx - rT * 0.1 - len, yOff * 1.15, sRamp.mid, i === 0 ? 2 : 1);
        pxPixel(ctx, Math.round(hx - rT * 0.1 - len), Math.round(yOff * 1.15), aRamp.highlight);
      }
      pxRect(ctx, Math.round(hx - rT * 0.12), -1, 2, 2, aRamp.mid);
      break;
    }

    case 'bull_giant':
    case 'ram_giant':
    case 'demon_curved': {
      // 弯角巨牛/饕餮盘羊角/穷奇魔角：外扩再前勾
      const hookForward = style === 'bull_giant' ? 0.36 : 0.18;
      for (const side of [-1, 1]) {
        pxCurve(
          ctx,
          hx - rT * 0.04,
          side * rT * 0.24,
          hx - rT * 0.2,
          side * rT * 0.85,
          hx + rT * hookForward,
          side * rT * 0.74,
          sRamp.mid,
          2,
        );
        pxPixel(ctx, Math.round(hx + rT * hookForward), Math.round(side * rT * 0.74), aRamp.highlight);
      }
      break;
    }

    case 'fox_ears':
    case 'bear_ears':
    case 'bat_ears': {
      const tipBack = style === 'bat_ears' ? 0.44 : style === 'fox_ears' ? 0.46 : 0.28;
      const spreadY = style === 'bear_ears' ? 0.5 : 0.64;
      for (const side of [-1, 1]) {
        pxTri(
          ctx,
          hx + rT * 0.04,
          side * rT * 0.2,
          hx - rT * tipBack,
          side * rT * spreadY,
          hx - rT * 0.24,
          side * rT * 0.22,
          sRamp.mid,
        );
        // 内耳粉/亮耳廓
        pxPixel(ctx, Math.round(hx - rT * tipBack * 0.55), Math.round(side * rT * spreadY * 0.76), aRamp.light);
      }
      break;
    }

    case 'lion_mane': {
      // 金毛犼狮鬃：环绕头颈 360° 放射金焰鬃毛
      for (let i = -3; i <= 3; i++) {
        const a = Math.PI + i * 0.36;
        const len = rT * (0.48 + (i % 2 === 0 ? 0.14 : 0));
        pxLine(
          ctx,
          hx - rT * 0.12,
          Math.sin(a) * rT * 0.22,
          hx - rT * 0.12 + Math.cos(a) * len,
          Math.sin(a) * (rT * 0.34 + len * 0.65),
          i % 2 === 0 ? sRamp.light : aRamp.mid,
          2,
        );
      }
      break;
    }

    case 'ice_crown':
    case 'crest_gold':
    case 'crest_fire':
    case 'fire_crown':
    case 'crown_spikes': {
      // 后掠凤冠/冰晶冠/棘冠（按 ±Y 对称向 -X 展开，俯视视角清晰冠冕轮廓）
      const teeth = 5;
      for (let i = 0; i < teeth; i++) {
        const yOff = (i / (teeth - 1) - 0.5) * rT * 0.74;
        const len = rT * (i % 2 === 0 ? 0.5 : 0.32);
        pxTri(
          ctx,
          hx - rT * 0.08,
          yOff - 1,
          hx - rT * 0.08,
          yOff + 1,
          hx - rT * 0.08 - len,
          yOff * 1.2,
          i === 2 ? aRamp.highlight : aRamp.mid,
        );
      }
      break;
    }

    case 'tiger_king': {
      // 白虎杀神额前“王”字印（沿 +X 与 ±Y 居中排布，正视清晰可辨）
      const cx = Math.round(hx - rT * 0.02);
      pxLine(ctx, cx - rT * 0.16, 0, cx + rT * 0.16, 0, aRamp.deep, 1);
      pxLine(ctx, cx - rT * 0.14, -3, cx - rT * 0.14, 3, sRamp.mid, 1);
      pxLine(ctx, cx, -2, cx, 2, sRamp.mid, 1);
      pxLine(ctx, cx + rT * 0.14, -3, cx + rT * 0.14, 3, sRamp.mid, 1);
      break;
    }

    case 'snake_entwine': {
      // 玄武蛇缠冠饰：头顶双小棱脊
      for (const side of [-1, 1]) {
        pxCurve(ctx, hx, side * rT * 0.24, hx - rT * 0.34, side * rT * 0.5, hx - rT * 0.18, side * rT * 0.72, aRamp.mid, 1);
        pxPixel(ctx, Math.round(hx - rT * 0.18), Math.round(side * rT * 0.72), aRamp.highlight);
      }
      break;
    }

    case 'mandibles':
    case 'feeler': {
      // 毒蛛巨螯 / 电鳗触须（+X 前伸弯钩）
      const reach = style === 'mandibles' ? 0.56 : 0.68;
      for (const side of [-1, 1]) {
        pxCurve(
          ctx,
          hx + rT * 0.2,
          side * rT * 0.18,
          hx + rT * reach,
          side * rT * 0.36,
          hx + rT * (reach + 0.12),
          side * rT * 0.08,
          aRamp.mid,
          2,
        );
        pxPixel(ctx, Math.round(hx + rT * (reach + 0.12)), Math.round(side * rT * 0.08), aRamp.highlight);
      }
      break;
    }

    case 'swept':
    case 'stub':
    default: {
      const len = style === 'swept' ? 0.48 : 0.28;
      for (const side of [-1, 1]) {
        pxTri(
          ctx,
          hx,
          side * rT * 0.18,
          hx - rT * len,
          side * rT * (style === 'swept' ? 0.56 : 0.42),
          hx - rT * 0.2,
          side * rT * 0.12,
          aRamp.mid,
        );
        pxPixel(ctx, Math.round(hx - rT * len), Math.round(side * rT * (style === 'swept' ? 0.56 : 0.42)), aRamp.highlight);
      }
      break;
    }
  }
}

// ============================================================================
// 神器法宝点缀（女娲五彩石 / 盘古开天神斧 / 东皇混沌钟 / 祝融火轮 等）
// ============================================================================

function drawBeastRelics(
  ctx: Ctx,
  form: BeastForm,
  rT: number,
  phase: number,
  sRamp: PixelRamp,
  aRamp: PixelRamp,
): void {
  const floatBob = Math.round(Math.sin(phase * 3.8) * Math.max(1, rT * 0.12));

  switch (form.id) {
    case 'nuwa_saint': {
      // 女娲五彩补天神石环绕
      const stoneColors = ['#f43f5e', '#fbbf24', '#34d399', '#38bdf8', '#c084fc'];
      for (let i = 0; i < stoneColors.length; i++) {
        const a = phase * 1.4 + (i * Math.PI * 2) / stoneColors.length;
        const sx = Math.round(Math.cos(a) * rT * 1.12);
        const sy = Math.round(Math.sin(a) * rT * 1.12);
        pxRect(ctx, sx - 1, sy - 1, 2, 2, stoneColors[i]);
        pxPixel(ctx, sx, sy - 1, '#ffffff');
      }
      return;
    }
    case 'pangu_titan': {
      // 盘古右前方开天巨斧 + 左侧盘古元珠
      const ax = Math.round(rT * 0.55);
      const ay = Math.round(rT * 0.96 + floatBob);
      pxLine(ctx, ax - 3, ay - 2, ax + 4, ay + 3, '#fde047', 2);
      pxTri(ctx, ax + 2, ay + 1, ax + 7, ay - 2, ax + 5, ay + 6, '#f43f5e');
      pxPixel(ctx, ax + 6, ay + 2, '#ffffff');
      pxShadedEllipse(ctx, Math.round(rT * 0.5), Math.round(-rT * 0.96 - floatBob), 2, 2, aRamp, false);
      return;
    }
    case 'donghuang_taiyi': {
      // 东皇混沌钟（右侧钟廓）+ 左侧星辰珠
      const bx = Math.round(rT * 0.52);
      const by = Math.round(rT * 0.95 + floatBob);
      pxTri(ctx, bx - 3, by - 2, bx + 4, by - 4, bx + 4, by + 3, '#fef08a');
      pxPixel(ctx, bx, by, '#c084fc');
      pxRect(ctx, Math.round(rT * 0.5), Math.round(-rT * 0.95 - floatBob) - 1, 3, 3, '#c084fc');
      return;
    }
    case 'zhurong_fire':
    case 'gonggong_water':
    case 'bingyi_deity':
    case 'chaos_fiend': {
      // 双侧法珠/火轮/冰镜/魔眼
      for (const side of [-1, 1]) {
        const fx = Math.round(rT * 0.5);
        const fy = Math.round(side * rT * 0.94 + Math.sin(phase * 4 + side) * Math.max(1, rT * 0.1));
        pxShadedEllipse(ctx, fx, fy, Math.max(2, Math.round(rT * 0.18)), Math.max(2, Math.round(rT * 0.18)), aRamp, false);
        pxPixel(ctx, fx, fy, form.id === 'chaos_fiend' ? '#f472b6' : '#ffffff');
      }
      return;
    }
    default: {
      if (form.archetype === 'deity') {
        for (const side of [-1, 1]) {
          const fx = Math.round(rT * 0.48);
          const fy = Math.round(side * rT * 0.9 + floatBob * side);
          pxRect(ctx, fx - 1, fy - 1, 2, 2, sRamp.light);
        }
      }
    }
  }
}

// ============================================================================
// 野生小怪（低分辨率，靠 1 像素细节辨识）
// ============================================================================

/** 仅绘制兽体（腿/身/眼），供贴图烘焙；hurt 白色变体由 white 控制 */
export function drawWildMonsterBody(
  ctx: Ctx,
  x: number,
  y: number,
  angle: number,
  walkPhase: number,
  radius: number,
  primary: string,
  secondary: string,
  accent: string,
  white = false,
  _lineScale = 1,
): void {
  const rT = Math.max(3, Math.round(radius));
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  ctx.rotate(angle);

  const body = white ? '#ffffff' : bodyFill(primary);

  // 腿
  const swing = Math.round(Math.sin(walkPhase * 4) * rT * 0.2);
  for (const side of [-1, 1]) {
    pxLine(ctx, rT * 0.1, side * rT * 0.3, rT * 0.2 + swing * side, side * rT * 0.85, shade(body, -0.3), 1);
    pxLine(ctx, -rT * 0.3, side * rT * 0.3, -rT * 0.35 - swing * side, side * rT * 0.8, shade(body, -0.3), 1);
  }

  // 躯干
  outlinedEllipse(ctx, 0, 0, rT * 0.85, rT * 0.6, body);
  // 背脊
  if (!white) {
    for (let i = -1; i <= 1; i++) {
      pxRect(ctx, Math.round(i * rT * 0.45), Math.round(-rT * 0.55), 1, 1, secondary);
    }
  }
  // 头
  outlinedEllipse(ctx, rT * 0.6, 0, rT * 0.4, rT * 0.34, body);
  // 眼
  const eye = rT >= 6 ? 2 : 1;
  pxRect(ctx, Math.round(rT * 0.7), -Math.round(rT * 0.14), eye, eye, accent);
  pxRect(ctx, Math.round(rT * 0.7), Math.round(rT * 0.14), eye, eye, accent);

  ctx.restore();
}

/** 兼容旧签名的完整小怪绘制（含血条/警示环），保留给调试场景 */
export function drawWildMonster(ctx: Ctx, e: Enemy): void {
  const r = e.radius;
  const rT = Math.max(3, Math.round(r / 3));
  drawWildMonsterBody(
    ctx,
    e.x,
    e.y,
    e.angle,
    e.walkPhase,
    rT * (e.isBoss ? 2.6 : 1),
    e.hurtTimer > 0 ? '#ffffff' : e.primary,
    e.secondary,
    e.accent,
  );

  if (e.isBoss) {
    ctx.save();
    ctx.globalAlpha = 0.55;
    pxRing(ctx, e.x, e.y, r * 1.25, r * 1.25, '#ef4444', 2);
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  if (e.isBoss || e.hp < e.maxHp) {
    const bw = e.isBoss ? r * 2.2 : r * 1.5;
    const bh = e.isBoss ? 6 : 4;
    const y = e.y - r - 12;
    pxRect(ctx, e.x - bw / 2 - 1, y - 1, bw + 2, bh + 2, '#000000');
    pxRect(ctx, e.x - bw / 2, y, bw, bh, '#1a1a24');
    pxRect(ctx, e.x - bw / 2, y, bw * Math.max(0, e.hp / e.maxHp), bh, e.isBoss ? '#f43f5e' : '#fb923c');
  }
}
