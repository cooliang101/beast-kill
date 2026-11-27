// 封面动态预览与各弹窗内的形态预览绘制（DOM Canvas2D，不进 60fps 主循环）。
//
// 像素风做法：画布后备存储用"真身艺术像素分辨率"（与游戏内 2× 颗粒一致），
// 再由 CSS 最近邻放大（image-rendering: pixelated），杜绝任何模糊。

import { ALL_FORMS } from '../config/forms';
import { drawMythicalBeast } from '../render/painter';
import { beastTexelRadius } from '../render/pixel';
import type { BeastForm } from '../config/types';

const previewForms: BeastForm[] = [
  ALL_FORMS.stage1[0],
  ALL_FORMS.stage2[0],
  ALL_FORMS.stage3[0],
  ALL_FORMS.stage4[1],
  ALL_FORMS.stage5[1],
];

/** 把画布调整为指定像素分辨率（或按世界半径比例留白）并返回画布中心 */
function fitTexelCanvas(cvs: HTMLCanvasElement, worldRadius: number, exactSize?: number): number {
  const rT = beastTexelRadius(worldRadius);
  const pad = Math.ceil(rT * 1.2) + 4;
  const size = exactSize ?? (rT + pad) * 2;
  if (cvs.width !== size || cvs.height !== size) {
    cvs.width = size;
    cvs.height = size;
  }
  return size / 2;
}

/** 封面实时骨骼渲染循环（混沌幼崽 → 疾风魔狼 → 九天雷鹏 → 太古应龙 → 烛龙创世） */
export function startPreviewLoop(isStart: () => boolean): () => void {
  let rafId = 0;
  let stopped = false;
  const tick = (): void => {
    if (stopped) return;
    if (isStart()) {
      const cvs = document.getElementById('heroPreviewCanvas') as HTMLCanvasElement | null;
      if (cvs) {
        // 340 × 105 精确 2× 映射到 680 × 210 CSS 容器
        if (cvs.width !== 340 || cvs.height !== 105) {
          cvs.width = 340;
          cvs.height = 105;
        }
        const c = cvs.getContext('2d');
        if (c) {
          c.imageSmoothingEnabled = false;
          const t = performance.now() / 1000;
          const w = cvs.width;
          const h = cvs.height;
          c.clearRect(0, 0, w, h);
          previewForms.forEach((f, idx) => {
            const px = Math.round(w * 0.11 + idx * w * 0.195);
            const py = Math.round(h * 0.5);
            const rT = 12 + idx * 2;
            drawMythicalBeast(c, f, px, py, rT, 0, t * 2 + idx, 0);
          });
        }
      }
    }
    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);
  return () => {
    stopped = true;
    cancelAnimationFrame(rafId);
  };
}

/** 进化弹窗三张候选卡预览（66×66 → 132×132 精确 2×） */
export function drawEvolutionPreviews(forms: BeastForm[]): void {
  setTimeout(() => {
    forms.forEach((f, idx) => {
      const cvs = document.getElementById(`evoPreviewCanvas_${idx}`) as HTMLCanvasElement | null;
      if (!cvs) return;
      const c = cvs.getContext('2d');
      if (!c) return;
      const mid = fitTexelCanvas(cvs, 30, 66);
      c.imageSmoothingEnabled = false;
      c.clearRect(0, 0, cvs.width, cvs.height);
      drawMythicalBeast(c, f, mid, mid, 15, 0, idx * 1.5, 0);
    });
  }, 20);
}

/** 图鉴全部形态小图（54×54，完整容纳五阶光环与九尾羽翼） */
export function drawCodexPreviews(forms: BeastForm[]): void {
  setTimeout(() => {
    for (const f of forms) {
      const cvs = document.getElementById(`codex_cvs_${f.id}`) as HTMLCanvasElement | null;
      if (!cvs) continue;
      const c = cvs.getContext('2d');
      if (!c) continue;
      const mid = fitTexelCanvas(cvs, 24, 54);
      c.imageSmoothingEnabled = false;
      c.clearRect(0, 0, cvs.width, cvs.height);
      drawMythicalBeast(c, f, mid, mid, 12, 0, 1.2, 0);
    }
  }, 30);
}

/** 结算弹窗最终形态头像（60×60 → 120×120 精确 2×） */
export function drawEndPreview(form: BeastForm): void {
  const cvs = document.getElementById('endFormPreview') as HTMLCanvasElement | null;
  if (!cvs) return;
  const c = cvs.getContext('2d');
  if (!c) return;
  const mid = fitTexelCanvas(cvs, 28, 60);
  c.imageSmoothingEnabled = false;
  c.clearRect(0, 0, cvs.width, cvs.height);
  drawMythicalBeast(c, form, mid, mid, 14, 0, 2.0, 0);
}

/** 本局构筑面板的当前真身头像（56×56 → 112×112 精确 2×） */
export function drawBuildFormPreview(form: BeastForm): void {
  setTimeout(() => {
    const cvs = document.getElementById('buildFormPreview') as HTMLCanvasElement | null;
    if (!cvs) return;
    const c = cvs.getContext('2d');
    if (!c) return;
    const mid = fitTexelCanvas(cvs, 26, 56);
    c.imageSmoothingEnabled = false;
    c.clearRect(0, 0, cvs.width, cvs.height);
    drawMythicalBeast(c, form, mid, mid, 13, 0, 1.6, 0);
  }, 20);
}
