// Renders the PNG icons from public/icon.svg. Run: node scripts/icons.mjs
import { chromium } from '@playwright/test'
import { readFileSync } from 'node:fs'

const svg = readFileSync('public/icon.svg', 'utf8')
const square = svg.replace('rx="112"', 'rx="0"')
// Maskable icons get cropped to a circle, so the mark shrinks into the safe zone.
const maskable = square.replace('<circle', '<g transform="translate(256 256) scale(0.72) translate(-256 -256)"><circle').replace('</svg>', '</g></svg>')
const browser = await chromium.launch()
const page = await browser.newPage()
for (const [name, size, src] of [['icon-180.png', 180, square], ['icon-192.png', 192, svg], ['icon-512.png', 512, svg], ['icon-maskable-512.png', 512, maskable]]) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${src}`)
  await page.screenshot({ path: `public/${name}`, omitBackground: true })
}
await browser.close()
