import { svg } from './dom.ts'

// Line drawings for onboarding and empty states. Colors come from CSS classes so the
// pictures follow the light and dark themes.
type El = SVGElement
const line = (cls = 'a-ink') => ({ class: cls })

function frame(label: string, ...children: El[]): El {
  return framed('0 0 320 200', label, ...children)
}

function framed(viewBox: string, label: string, ...children: El[]): El {
  return svg('svg', { viewBox, class: 'art', role: 'img', 'aria-label': label }, ...children)
}

function seal(cx: number, cy: number, r: number, top: string, bottom: string, rot = -12): El {
  return svg('g', { transform: `rotate(${rot} ${cx} ${cy})`, class: 'a-seal' },
    svg('circle', { cx, cy, r, class: 'a-seal-ring' }),
    svg('circle', { cx, cy, r: r * 0.74, class: 'a-seal-thin' }),
    svg('text', { x: cx, y: cy - 2, 'text-anchor': 'middle', class: 'a-seal-big' }, top),
    svg('text', { x: cx, y: cy + r * 0.38, 'text-anchor': 'middle', class: 'a-seal-small' }, bottom),
  )
}

function phone(x: number, y: number, w: number, h: number, ...screen: El[]): El {
  return svg('g', {},
    svg('rect', { x, y, width: w, height: h, rx: 16, class: 'a-body' }),
    svg('rect', { x: x + 8, y: y + 14, width: w - 16, height: h - 30, rx: 6, class: 'a-screen' }),
    svg('rect', { x: x + w / 2 - 12, y: y + 5, width: 24, height: 4, rx: 2, class: 'a-fill-ink' }),
    ...screen,
  )
}

export function artRecord(label: string): El {
  return frame(label,
    phone(106, 14, 104, 176,
      svg('circle', { cx: 158, cy: 82, r: 19, class: 'a-face' }),
      svg('path', { d: 'M124 158c4-26 18-38 34-38s30 12 34 38z', class: 'a-face' }),
      svg('circle', { cx: 126, cy: 42, r: 4.5, class: 'a-rec' }),
    ),
    seal(226, 140, 38, '12.03', '2027'),
  )
}

export function artChain(label: string): El {
  const block = (x: number, hot = false) => svg('g', {},
    svg('rect', { x, y: 86, width: 58, height: 52, rx: 9, class: hot ? 'a-block-hot' : 'a-block' }),
    svg('path', { d: `M${x + 12} ${hot ? 128 : 102}h${34}M${x + 12} ${hot ? 120 : 112}h${hot ? 20 : 26}`, ...line(hot ? 'a-stamp-line' : 'a-ink-thin') }),
  )
  return frame(label,
    svg('path', { d: 'M76 112h18M150 112h18M224 112h18', ...line('a-ink') }),
    svg('path', { d: 'M4 112h14M300 112h14', ...line('a-ink-dash') }),
    block(18), block(94), block(168, true), block(242),
    seal(197, 108, 15, '', '', -10),
    svg('rect', { x: 182, y: 40, width: 30, height: 24, rx: 5, class: 'a-lock' }),
    svg('path', { d: 'M188 40v-7a9 9 0 0 1 18 0v7', ...line('a-stamp-line') }),
    svg('path', { d: 'M197 64v20', ...line('a-stamp-dash') }),
  )
}

export function artVerify(label: string): El {
  return frame(label,
    svg('path', { d: 'M54 34h58l22 22v100H54z', class: 'a-body' }),
    svg('path', { d: 'M112 34v22h22', ...line('a-ink') }),
    svg('path', { d: 'M82 82l26 16-26 16z', class: 'a-fill-ink' }),
    svg('path', { d: 'M66 132h56M66 142h38', ...line('a-ink-thin') }),
    svg('path', { d: 'M150 100h26', ...line('a-ink-dash') }),
    svg('circle', { cx: 222, cy: 92, r: 38, class: 'a-glass' }),
    svg('path', { d: 'M249 120l26 26', ...line('a-ink-bold') }),
    svg('path', { d: 'M204 93l12 12 23-25', ...line('a-ok') }),
    svg('rect', { x: 236, y: 22, width: 62, height: 30, rx: 8, class: 'a-tag' }),
    svg('text', { x: 267, y: 43, 'text-anchor': 'middle', class: 'a-tag-text' }, '2031'),
  )
}

export function artPrivate(label: string): El {
  return frame(label,
    phone(40, 14, 100, 172,
      svg('rect', { x: 72, y: 92, width: 36, height: 30, rx: 6, class: 'a-lock' }),
      svg('path', { d: 'M79 92v-9a11 11 0 0 1 22 0v9', ...line('a-stamp-line') }),
    ),
    svg('path', { d: 'M156 100h40', ...line('a-ink-dash') }),
    svg('path', { d: 'M190 92l10 8-10 8', ...line('a-ink') }),
    svg('path', { d: 'M214 54h50l18 18v84h-68z', class: 'a-body' }),
    svg('path', { d: 'M264 54v18h18', ...line('a-ink') }),
    svg('rect', { x: 232, y: 106, width: 32, height: 26, rx: 5, class: 'a-lock' }),
    svg('path', { d: 'M238 106v-8a10 10 0 0 1 20 0v8', ...line('a-stamp-line') }),
  )
}

export function artPlaces(label: string): El {
  return framed('0 50 320 130', label,
    svg('path', { d: 'M38 104a24 24 0 0 1 46-7 19 19 0 1 1 9 36H40a16 16 0 0 1-2-29z', class: 'a-cloud' }),
    svg('path', { d: 'M138 120l78-36-28 74-14-24z', class: 'a-plane' }),
    svg('path', { d: 'M174 134l42-50', ...line('a-ink-thin') }),
    svg('rect', { x: 246, y: 78, width: 34, height: 62, rx: 6, class: 'a-body' }),
    svg('rect', { x: 253, y: 62, width: 20, height: 18, rx: 2, class: 'a-screen' }),
    svg('path', { d: 'M257 68h4M265 68h4', ...line('a-ink-thin') }),
    svg('path', { d: 'M20 170h280', ...line('a-ink-dash') }),
  )
}

export function artEmpty(label: string): El {
  return frame(label,
    svg('circle', { cx: 160, cy: 100, r: 62, class: 'a-empty-ring' }),
    svg('circle', { cx: 160, cy: 100, r: 46, class: 'a-seal-thin' }),
    svg('path', { d: 'M160 80v40M140 100h40', ...line('a-stamp-line') }),
  )
}
