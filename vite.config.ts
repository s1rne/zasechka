import { defineConfig, type Plugin } from 'vite'
import { createHash } from 'node:crypto'
import { execSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const commit = process.env.GITHUB_SHA?.slice(0, 7) ?? execSync('git rev-parse --short HEAD').toString().trim()
const repo = process.env.ZS_REPO ?? (process.env.GITHUB_REPOSITORY ? `https://github.com/${process.env.GITHUB_REPOSITORY}` : '')

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "connect-src 'self' https://*.opentimestamps.org https://*.eternitywall.com https://*.catallaxy.com https://mempool.space https://blockstream.info https://mempool.emzy.de https://mempool.ninja https://bitcoin.lu.ke https://mempool.bitaroo.net",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ')

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })
}

// Writes the service worker with the list of files to keep offline, and prints the
// build fingerprint that Settings shows, so anyone can compare the two.
function offline(): Plugin {
  return {
    name: 'zasechka-offline',
    apply: 'build',
    transformIndexHtml: (html) => html.replace('<meta charset="utf-8" />', `<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
    closeBundle() {
      const dist = 'dist'
      const sw = readFileSync('src/sw.js', 'utf8')
      const before = walk(dist).map((p) => relative(dist, p)).filter((p) => p !== 'files.json' && p !== 'sw.js')
      const files = [...before, 'sw.js'].sort()
      writeFileSync(join(dist, 'sw.js'), sw.replace("'__FILES__'", JSON.stringify(['./', ...before.sort(), 'files.json', 'sw.js'])).replace('__VERSION__', `${pkg.version}-${commit}`))
      writeFileSync(join(dist, 'files.json'), JSON.stringify(files))
      const lines = files.map((f) => `${createHash('sha256').update(readFileSync(join(dist, f))).digest('hex')}  ${f}\n`).join('')
      const digest = createHash('sha256').update(lines).digest('hex').slice(0, 16)
      writeFileSync(join(dist, 'SHA256SUMS'), lines)
      console.log(`\nbuild fingerprint ${digest}`)
    },
  }
}

export default defineConfig({
  base: './',
  define: {
    __BUILD__: JSON.stringify({ version: pkg.version, commit, repo }),
  },
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
  },
  plugins: [offline()],
})
