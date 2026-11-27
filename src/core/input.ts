// 键盘 + 指针虚拟摇杆输入（与原 demo 行为一致：指针拖拽优先于键盘）。

export class Input {
  readonly keys: Record<string, boolean> = {};
  readonly pointer = { active: false, startX: 0, startY: 0, currX: 0, currY: 0 };
  /** 由 Game 在非 PLAYING 状态置 false，屏蔽拖拽 */
  enabled = false;
  private readonly canvas: HTMLCanvasElement;
  private activePointerId: number | null = null;
  private dashQueued = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    window.addEventListener('blur', this.onBlur);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    window.removeEventListener('blur', this.onBlur);
    this.onBlur();
  }

  requestDash(): void {
    if (this.enabled) this.dashQueued = true;
  }

  consumeDash(): boolean {
    const v = this.dashQueued;
    this.dashQueued = false;
    return v;
  }

  private onContextMenu = (e: MouseEvent): void => {
    if (this.enabled) e.preventDefault();
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    const key = e.key.toLowerCase();
    this.keys[key] = true;
    if (this.enabled && !e.repeat && (e.code === 'Space' || key === ' ' || key === 'shift')) {
      if (e.code === 'Space' || key === ' ') e.preventDefault();
      this.dashQueued = true;
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys[e.key.toLowerCase()] = false;
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (!this.enabled) return;
    if (e.button === 2) {
      e.preventDefault();
      this.dashQueued = true;
      return;
    }
    this.activePointerId = e.pointerId;
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* 忽略合成事件等不支持捕获的场景 */
    }
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    this.pointer.active = true;
    this.pointer.startX = x;
    this.pointer.startY = y;
    this.pointer.currX = x;
    this.pointer.currY = y;
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.pointer.active) return;
    if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.currX = e.clientX - rect.left;
    this.pointer.currY = e.clientY - rect.top;
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;
    if (this.activePointerId !== null) {
      try {
        if (this.canvas.hasPointerCapture(this.activePointerId)) {
          this.canvas.releasePointerCapture(this.activePointerId);
        }
      } catch {
        /* ignore */
      }
      this.activePointerId = null;
    }
    this.pointer.active = false;
  };

  /** 窗口失焦时清空按键，避免"卡住一直走" */
  private onBlur = (): void => {
    for (const k of Object.keys(this.keys)) this.keys[k] = false;
    this.activePointerId = null;
    this.pointer.active = false;
    this.dashQueued = false;
  };

  /** 归一化移动向量（键盘 + 指针摇杆合成，未归一化前与 demo 一致由调用方处理） */
  moveVector(): { x: number; y: number } {
    let mx = 0;
    let my = 0;
    if (this.keys['w'] || this.keys['arrowup']) my -= 1;
    if (this.keys['s'] || this.keys['arrowdown']) my += 1;
    if (this.keys['a'] || this.keys['arrowleft']) mx -= 1;
    if (this.keys['d'] || this.keys['arrowright']) mx += 1;

    if (this.pointer.active) {
      const dx = this.pointer.currX - this.pointer.startX;
      const dy = this.pointer.currY - this.pointer.startY;
      const len = Math.hypot(dx, dy);
      if (len > 8) {
        mx = dx / len;
        my = dy / len;
      }
    }
    return { x: mx, y: my };
  }
}
