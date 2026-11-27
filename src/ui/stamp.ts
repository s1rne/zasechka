import { svg } from './dom.ts'

// The round seal shown on a sealed record: date on the upper arc, block on the lower.
export function stampMark(opts: { top: string; bottom: string; center: string; state: 'wait' | 'ok' }): SVGElement {
  const id = 'arc' + Math.random().toString(36).slice(2, 8)
  return svg('svg', { viewBox: '0 0 200 200', class: `stamp stamp-${opts.state}`, role: 'img', 'aria-label': `${opts.center} ${opts.top} ${opts.bottom}` },
    svg('defs', {},
      svg('path', { id: id + 't', d: 'M 30 100 A 70 70 0 0 1 170 100' }),
      svg('path', { id: id + 'b', d: 'M 24 100 A 76 76 0 0 0 176 100' }),
    ),
    svg('circle', { cx: 100, cy: 100, r: 94, class: 'ring' }),
    svg('circle', { cx: 100, cy: 100, r: 86, class: 'ring thin' }),
    svg('circle', { cx: 100, cy: 100, r: 56, class: 'ring thin' }),
    svg('text', { class: 'arc' }, svg('textPath', { href: `#${id}t`, startOffset: '50%', 'text-anchor': 'middle' }, opts.top)),
    svg('text', { class: 'arc' }, svg('textPath', { href: `#${id}b`, startOffset: '50%', 'text-anchor': 'middle' }, opts.bottom)),
    svg('text', { x: 100, y: 112, class: 'center', 'text-anchor': 'middle' }, opts.center),
  )
}

// The sign of the app: a seal ring with a notch at one o'clock.
export function notch(size = 28): SVGElement {
  return svg('svg', { viewBox: '0 0 32 32', width: size, height: size, class: 'notch', 'aria-hidden': 'true' },
    svg('circle', { cx: 16, cy: 16, r: 12.5, class: 'notch-ring' }),
    svg('path', { d: 'M22.25 5.2L18.6 11.5', class: 'notch-cut' }),
  )
}
