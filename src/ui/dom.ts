type Child = Node | string | number | false | null | undefined | Child[]
type Props = Record<string, unknown> & { class?: string; on?: Record<string, (e: any) => void> }

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props | null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (k === 'on') {
        for (const [ev, fn] of Object.entries(v as Record<string, (e: Event) => void>)) el.addEventListener(ev, fn)
      } else if (k === 'class') {
        el.className = v as string
      } else if (v === true) {
        el.setAttribute(k, '')
      } else if (v !== false && v !== null && v !== undefined) {
        if (k in el && typeof v !== 'string') (el as any)[k] = v
        else el.setAttribute(k, String(v))
      }
    }
  }
  append(el, children)
  return el
}

function append(el: Node, children: Child[]) {
  for (const c of children) {
    if (c === false || c === null || c === undefined) continue
    if (Array.isArray(c)) append(el, c)
    else el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c)
  }
}

const SVG = 'http://www.w3.org/2000/svg'

export function svg(tag: string, attrs: Record<string, string | number> = {}, ...children: (SVGElement | string)[]): SVGElement {
  const el = document.createElementNS(SVG, tag)
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v))
  for (const c of children) el.append(c)
  return el
}

export function icon(name: keyof typeof ICONS, size = 24): SVGElement {
  return svg('svg', { viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': 'true', class: 'icon' }, ...ICONS[name]())
}

const stroke = { fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }

const ICONS = {
  back: () => [svg('path', { ...stroke, d: 'M15 5l-7 7 7 7' })],
  check: () => [svg('path', { ...stroke, d: 'M5 12.5l4.5 4.5L19 7' })],
  cross: () => [svg('path', { ...stroke, d: 'M6 6l12 12M18 6L6 18' })],
  clock: () => [svg('circle', { ...stroke, cx: 12, cy: 12, r: 8.5 }), svg('path', { ...stroke, d: 'M12 7.5V12l3 2' })],
  eye: () => [svg('path', { ...stroke, d: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z' }), svg('circle', { ...stroke, cx: 12, cy: 12, r: 3 })],
  flip: () => [svg('path', { ...stroke, d: 'M4 9a8 8 0 0 1 14-3l2 2M20 15a8 8 0 0 1-14 3l-2-2M20 4v4h-4M4 20v-4h4' })],
  gear: () => [svg('path', { ...stroke, d: 'M4 7h9M17 7h3M4 17h3M11 17h9' }), svg('circle', { ...stroke, cx: 15, cy: 7, r: 2 }), svg('circle', { ...stroke, cx: 9, cy: 17, r: 2 })],
  download: () => [svg('path', { ...stroke, d: 'M12 4v11M7 10.5l5 5 5-5M5 19.5h14' })],
  share: () => [svg('path', { ...stroke, d: 'M12 15V4M7.5 8.5L12 4l4.5 4.5M6 12v7.5h12V12' })],
  warn: () => [svg('path', { ...stroke, d: 'M12 3.5l9.5 16.5h-19z' }), svg('path', { ...stroke, d: 'M12 10v4.5M12 17.2v.3' })],
  copy: () => [svg('rect', { ...stroke, x: 8.5, y: 8.5, width: 11, height: 11, rx: 2 }), svg('path', { ...stroke, d: 'M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5' })],
  lock: () => [svg('rect', { ...stroke, x: 5, y: 10.5, width: 14, height: 10, rx: 2 }), svg('path', { ...stroke, d: 'M8 10.5V8a4 4 0 0 1 8 0v2.5' })],
  mic: () => [svg('rect', { ...stroke, x: 9, y: 3, width: 6, height: 11, rx: 3 }), svg('path', { ...stroke, d: 'M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21' })],
}

export function clear(el: Element) {
  while (el.firstChild) el.firstChild.remove()
}
