// 安全 DOM 构建工具：全部使用 createElement / createElementNS / textContent，
// 零 HTML 字符串注入，满足严格 Trusted Types CSP（require-trusted-types-for 'script'）。

export type DomChild = Node | string | number | null | undefined | false;

export interface ElProps {
  id?: string;
  className?: string;
  title?: string;
  type?: string;
  width?: number;
  height?: number;
  style?: Partial<CSSStyleDeclaration>;
  dataset?: Record<string, string>;
  onClick?: (e: MouseEvent) => void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

export function appendChildren(parent: Element, children: readonly DomChild[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === 'string' || typeof child === 'number') {
      parent.appendChild(document.createTextNode(String(child)));
    } else {
      parent.appendChild(child);
    }
  }
}

export function clearAndAppend(parent: Element, ...children: DomChild[]): void {
  parent.replaceChildren();
  appendChildren(parent, children);
}

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props?: ElProps | string | null,
  ...children: DomChild[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (typeof props === 'string') {
    el.className = props;
  } else if (props) {
    if (props.id !== undefined) el.id = props.id;
    if (props.className !== undefined) el.className = props.className;
    if (props.title !== undefined) el.title = props.title;
    if (props.type !== undefined) el.setAttribute('type', props.type);
    if (props.width !== undefined) {
      if (el instanceof HTMLCanvasElement) el.width = props.width;
      else el.setAttribute('width', String(props.width));
    }
    if (props.height !== undefined) {
      if (el instanceof HTMLCanvasElement) el.height = props.height;
      else el.setAttribute('height', String(props.height));
    }
    if (props.style) Object.assign(el.style, props.style);
    if (props.dataset) {
      for (const [key, value] of Object.entries(props.dataset)) {
        el.dataset[key] = value;
      }
    }
    if (props.onClick) el.onclick = props.onClick;
  }
  appendChildren(el, children);
  return el;
}

export function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
  ...children: SVGElement[]
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, String(value));
  }
  for (const child of children) {
    el.appendChild(child);
  }
  return el;
}
