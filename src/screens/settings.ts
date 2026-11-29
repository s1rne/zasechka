import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { h, icon } from '../ui/dom.ts'
import { app, confirmInline, fingerprint, go, page, render, route, setLang } from '../app.ts'
import { setSetting, wipeAll } from '../store.ts'

declare const __BUILD__: { version: string; commit: string; repo: string }

async function buildDigest(): Promise<string> {
  const files = (await (await fetch('files.json')).json()) as string[]
  const lines: string[] = []
  for (const f of [...files].sort()) {
    const data = new Uint8Array(await (await fetch(f)).arrayBuffer())
    lines.push(`${bytesToHex(sha256(data))}  ${f}\n`)
  }
  return bytesToHex(sha256(new TextEncoder().encode(lines.join('')))).slice(0, 16)
}

route(/^\/settings$/, () => {
  const S = app.S
  const T = S.settings
  const keyActions = h('div', { class: 'actions' }, h('button', {
    class: 'btn',
    on: {
      click: async () => {
        if (await confirmInline(keyActions, T.newKeyText, T.newKey, S.cancel)) {
          await setSetting('lock', null)
          app.lock = null
          go('/key')
        }
      },
    },
  }, T.newKey))
  const wipeActions = h('div', { class: 'actions' }, h('button', {
    class: 'btn danger',
    on: {
      click: async () => {
        if (await confirmInline(wipeActions, T.wipeText, T.wipeYes, S.cancel, true)) {
          await wipeAll()
          app.lock = null
          go('/')
        }
      },
    },
  }, T.wipe))
  const langs = h('div', { class: 'segmented', role: 'group', 'aria-label': T.language },
    ...[['ru', 'Русский'], ['en', 'English']].map(([code, label]) => h('button', {
      class: 'btn',
      'aria-pressed': String(S.lang === code),
      on: { click: async () => { await setLang(code); render() } },
    }, label)),
  )
  const digest = h('dd', { class: 'mono' }, '…')
  buildDigest().then((d) => (digest.textContent = d)).catch(() => (digest.textContent = '?'))
  return page({ title: T.title, back: '/' },
    app.lock && h('section', null,
      h('h2', null, T.lock),
      h('p', { class: 'lockbox' }, icon('lock', 24), h('strong', null, fingerprint(app.lock))),
      h('p', { class: 'muted' }, T.lockText),
      keyActions,
    ),
    h('section', null, h('h2', null, T.language), langs),
    h('section', null,
      h('h2', null, T.wipe),
      h('p', { class: 'muted' }, T.wipeText),
      wipeActions,
    ),
    h('section', null,
      h('h2', null, T.version),
      h('dl', { class: 'facts' },
        h('dt', null, T.version), h('dd', null, `${__BUILD__.version} (${__BUILD__.commit})`),
        h('dt', null, T.build), digest,
      ),
      h('p', { class: 'muted' }, T.buildHint),
      __BUILD__.repo ? h('p', null, h('a', { href: __BUILD__.repo, rel: 'noopener' }, T.source)) : null,
    ),
    h('section', { class: 'support' }, h('p', { class: 'muted' }, app.S.support.text), h('p', null, h('a', { href: app.S.support.url, rel: 'noopener', target: '_blank' }, app.S.support.link))),
  )
})

route(/^\/about$/, () => {
  const S = app.S
  return page({ title: S.about.title, back: '/', className: 'about' },
    ...S.about.sections.map(([title, paras]) => h('section', null, h('h2', null, title), ...paras.map((p) => h('p', null, p)))),
    __BUILD__.repo ? h('p', null, h('a', { href: __BUILD__.repo, rel: 'noopener' }, S.about.source)) : null,
    h('section', { class: 'support' }, h('p', { class: 'muted' }, S.support.text), h('p', null, h('a', { href: S.support.url, rel: 'noopener', target: '_blank' }, S.support.link))),
  )
})
