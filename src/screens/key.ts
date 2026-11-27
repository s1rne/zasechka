import { h, icon } from '../ui/dom.ts'
import { app, download, fingerprint, go, isIos, page, progress, route } from '../app.ts'
import { checkPhrase, generatePhrase, publicKeyFromSecret, secretKeyFromPhrase, suggest, wordsFromText, PHRASE_LENGTH } from '../core/phrase.ts'
import { WORDS } from '../core/words.ts'
import { setSetting } from '../store.ts'

let draft: string[] | null = null

async function saveLock(words: string[]) {
  const secret = secretKeyFromPhrase(words)
  const lock = publicKeyFromSecret(secret)
  secret.fill(0)
  await setSetting('lock', lock)
  app.lock = lock
}

route(/^\/key$/, () => {
  const S = app.S
  return page({ title: S.key.chooseTitle, back: '/' },
    h('p', { class: 'lead' }, S.key.chooseText),
    h('div', { class: 'actions' },
      h('a', { class: 'btn primary', href: '#/key/new' }, S.key.create),
      h('a', { class: 'btn', href: '#/key/restore' }, S.key.have),
    ),
  )
})

function wordList(words: string[]) {
  return h('ol', { class: 'words', 'aria-label': app.S.key.newTitle },
    ...words.map((w, i) => h('li', null, h('span', { class: 'n', 'aria-hidden': 'true' }, String(i + 1)), h('span', { class: 'w' }, w))),
  )
}

route(/^\/key\/new$/, () => {
  const S = app.S
  draft ??= generatePhrase()
  return page({ title: S.key.newTitle, back: '/key' },
    progress(0),
    h('p', { class: 'lead' }, S.key.newText),
    wordList(draft),
    keyTools(draft),
    h('p', { class: 'note warn' }, icon('warn', 20), h('span', null, S.key.newWarn)),
    h('div', { class: 'actions sticky' }, h('a', { class: 'btn primary', href: '#/key/check' }, S.key.written)),
  )
})

function keyTools(words: string[]) {
  const S = app.S
  const text = `${S.key.keyFile}\n\n${words.map((w, i) => `${i + 1}. ${w}`).join('\n')}\n`
  const copy = h('button', {
    class: 'btn',
    on: {
      click: async () => {
        try {
          await navigator.clipboard.writeText(words.join(' '))
          copy.replaceChildren(icon('check', 20), S.key.copied)
          setTimeout(() => copy.replaceChildren(icon('copy', 20), S.key.copy), 2000)
        } catch {
          // clipboard refused; the words stay on screen to copy by hand
        }
      },
    },
  }, icon('copy', 20), S.key.copy)
  const vault = h('div', { class: 'vault' })
  const toVault = h('button', {
    class: 'btn',
    on: {
      click: async () => {
        if (await storeInPasswords(words)) {
          vault.replaceChildren(h('p', { class: 'status ok' }, icon('check', 18), S.key.vaultSaved))
        } else {
          vault.replaceChildren(h('p', { class: 'muted' }, isIos() ? S.key.vaultIos : S.key.vaultOther))
        }
      },
    },
  }, icon('lock', 20), S.key.vault)
  return h('div', { class: 'key-tools' },
    h('div', { class: 'row' },
      copy,
      h('button', { class: 'btn', on: { click: () => download('zasechka-key.txt', [text], 'text/plain;charset=utf-8') } }, icon('download', 20), S.key.downloadKey),
    ),
    toVault,
    h('p', { class: 'muted small' }, S.key.vaultHint),
    vault,
  )
}

function keyName(words: string[]): string {
  return `${app.S.name} ${fingerprint(publicKeyFromSecret(secretKeyFromPhrase(words)))}`
}

// Saves the key in the phone's password manager (Google Password Manager in Chrome),
// protected by the screen lock and synced with the phone's account.
async function storeInPasswords(words: string[]): Promise<boolean> {
  const Cred = (window as any).PasswordCredential
  if (!Cred || !navigator.credentials) return false
  try {
    const name = keyName(words)
    await navigator.credentials.store(new Cred({ id: name, name, password: words.join(' ') }))
    return true
  } catch {
    return false
  }
}

async function loadFromPasswords(): Promise<string | null> {
  if (!(window as any).PasswordCredential || !navigator.credentials) return null
  try {
    const cred = (await navigator.credentials.get({ password: true, mediation: 'required' } as CredentialRequestOptions)) as (Credential & { password?: string }) | null
    return cred?.password ?? null
  } catch {
    return null
  }
}

route(/^\/key\/check$/, () => {
  const S = app.S
  if (!draft) {
    go('/key/new')
    return h('div')
  }
  const words = draft
  const positions = pickPositions(words.length, 1)
  let step = 0
  const body = h('div', { class: 'quiz' })
  const draw = () => {
    const pos = positions[step]
    const options = shuffle([words[pos], ...decoys(words, pos, 3)])
    const msg = h('p', { class: 'quiz-msg', 'aria-live': 'polite' })
    body.replaceChildren(
      h('p', { class: 'quiz-q' }, S.key.checkText(pos + 1)),
      h('div', { class: 'choices' },
        ...options.map((w) => h('button', {
          class: 'btn choice',
          on: {
            click: async (e: Event) => {
              if (w === words[pos]) {
                step++
                if (step < positions.length) return draw()
                await saveLock(words)
                draft = null
                go('/key/done')
              } else {
                const btn = e.currentTarget as HTMLButtonElement
                btn.classList.add('wrong')
                btn.disabled = true
                const at = words.indexOf(w)
                msg.textContent = at >= 0 ? S.key.checkWrong(at + 1) : S.key.checkNotInKey
              }
            },
          },
        }, w)),
      ),
      msg,
    )
  }
  draw()
  return page({ title: S.key.checkTitle, back: '/key/new' },
    progress(1),
    body,
    h('div', { class: 'actions' }, h('a', { class: 'btn quiet', href: '#/key/new' }, S.key.showAgain)),
  )
})

route(/^\/key\/done$/, () => {
  const S = app.S
  if (!app.lock) {
    go('/')
    return h('div')
  }
  return page({ title: S.key.doneTitle, back: null },
    progress(2),
    h('div', { class: 'lockbox' },
      icon('lock', 28),
      h('div', null, h('strong', null, S.key.lockName(fingerprint(app.lock))), h('p', { class: 'muted' }, S.key.lockHint)),
    ),
    h('p', { class: 'lead' }, S.key.doneText),
    h('div', { class: 'actions sticky' },
      h('a', { class: 'btn primary big', href: '#/record' }, S.key.firstRecord),
      h('a', { class: 'btn quiet', href: '#/' }, S.key.later),
    ),
  )
})

export type PhraseInput = {
  el: HTMLElement
  read: () => ReturnType<typeof checkPhrase>
  count: () => number
  clear: () => void
  fillText: (text: string) => boolean
}

export function phraseInput(onChange?: (ok: boolean) => void): PhraseInput {
  const S = app.S
  const inputs: HTMLInputElement[] = []
  const list = h('datalist', { id: 'zs-words' })
  const changed = () => onChange?.(checkPhrase(inputs.map((x) => x.value)).ok)
  const fill = (from: number, words: string[]) => {
    words.slice(0, PHRASE_LENGTH - from).forEach((w, i) => {
      inputs[from + i].value = w
      inputs[from + i].classList.remove('bad')
    })
    inputs[Math.min(PHRASE_LENGTH - 1, from + words.length)].focus()
    changed()
  }
  // A whole key starts from the first field wherever it was pasted.
  const fillText = (text: string, from = 0) => {
    const words = wordsFromText(text)
    if (!words.length) return false
    fill(words.length >= PHRASE_LENGTH ? 0 : from, words)
    return true
  }
  const onPaste = (from: number) => (e: ClipboardEvent) => {
    if (fillText(e.clipboardData?.getData('text') ?? '', from)) e.preventDefault()
  }
  const grid = h('ol', { class: 'words entry' })
  for (let i = 0; i < PHRASE_LENGTH; i++) {
    const input = h('input', {
      type: 'text',
      inputmode: 'text',
      autocomplete: 'off',
      autocapitalize: 'none',
      autocorrect: 'off',
      spellcheck: false,
      list: 'zs-words',
      enterkeyhint: i === PHRASE_LENGTH - 1 ? 'done' : 'next',
      'aria-label': `${i + 1}`,
      on: {
        paste: onPaste(i),
        input: () => {
          if (/\s\S/.test(input.value.trim())) fillText(input.value, i)
          const hint = suggest(input.value, 6)
          list.replaceChildren(...hint.map((w) => h('option', { value: w })))
          input.classList.remove('bad')
          changed()
        },
        keydown: (e: KeyboardEvent) => {
          if (e.key === 'Enter' && i < PHRASE_LENGTH - 1) {
            e.preventDefault()
            inputs[i + 1].focus()
          }
        },
        blur: () => {
          const v = input.value.trim()
          if (v.length >= 4) {
            const match = WORDS.find((w) => w.startsWith(v.toLowerCase().replaceAll('ё', 'е').slice(0, 4)))
            if (match) input.value = match
            else input.classList.add('bad')
          }
        },
      },
    })
    inputs.push(input)
    grid.append(h('li', null, h('span', { class: 'n', 'aria-hidden': 'true' }, String(i + 1)), input))
  }
  const oneLine = h('input', {
    type: 'password',
    autocomplete: 'current-password',
    class: 'one-line',
    placeholder: S.key.oneLine,
    'aria-label': S.key.oneLine,
    on: {
      paste: (e: ClipboardEvent) => {
        e.preventDefault()
        fillText(e.clipboardData?.getData('text') ?? '')
      },
      // Password managers fill the field without a paste event.
      input: () => {
        if (wordsFromText(oneLine.value).length >= PHRASE_LENGTH) {
          fillText(oneLine.value)
          oneLine.value = ''
        }
      },
    },
  })
  const fromVault = (window as any).PasswordCredential
    ? h('button', {
        class: 'btn',
        type: 'button',
        on: {
          click: async () => {
            const got = await loadFromPasswords()
            if (got) fillText(got)
          },
        },
      }, icon('lock', 20), S.key.fromVault)
    : null
  const keyFile = h('input', { type: 'file', accept: '.txt,text/plain', class: 'file-input', id: 'key-file' }) as HTMLInputElement
  keyFile.addEventListener('change', async () => {
    const f = keyFile.files?.[0]
    if (f) fillText(await f.text())
    keyFile.value = ''
  })
  return {
    el: h('div', null,
      h('div', { class: 'entry-tools' },
        fromVault,
        h('label', { class: 'btn', for: 'key-file' }, S.key.fromFile),
        keyFile,
      ),
      oneLine,
      h('p', { class: 'muted' }, S.key.restorePaste),
      grid,
      list,
    ),
    read: () => {
      const res = checkPhrase(inputs.map((x) => x.value))
      if (!res.ok && res.reason === 'unknown' && res.position !== undefined) inputs[res.position].classList.add('bad')
      return res
    },
    count: () => inputs.filter((x) => x.value.trim()).length,
    clear: () => inputs.forEach((x) => (x.value = '')),
    fillText: (text) => fillText(text),
  }
}

export function phraseError(res: ReturnType<typeof checkPhrase>, count: number): string {
  const S = app.S
  if (res.ok) return ''
  if (res.reason === 'length') return S.key.errLength(count)
  if (res.reason === 'unknown') return S.key.errUnknown((res.position ?? 0) + 1)
  return S.key.errChecksum
}

route(/^\/key\/restore$/, () => {
  const S = app.S
  const entry = phraseInput()
  const err = h('p', { class: 'error', role: 'alert' })
  const submit = async () => {
    const res = entry.read()
    if (!res.ok) {
      err.textContent = phraseError(res, entry.count())
      return
    }
    await saveLock(res.words)
    entry.clear()
    go('/key/done')
  }
  return page({ title: S.key.restoreTitle, back: '/key' },
    h('p', { class: 'lead' }, S.key.restoreText),
    entry.el,
    err,
    h('div', { class: 'actions sticky' }, h('button', { class: 'btn primary', on: { click: submit } }, S.key.restoreDone)),
  )
})

function pickPositions(n: number, k: number): number[] {
  const all = Array.from({ length: n }, (_, i) => i)
  return shuffle(all).slice(0, k).sort((a, b) => a - b)
}

function decoys(words: string[], pos: number, k: number): string[] {
  const out = new Set<string>()
  const pool = words.filter((_, i) => i !== pos && words[i] !== words[pos])
  for (const w of shuffle(pool)) {
    if (out.size === k - 1) break
    out.add(w)
  }
  while (out.size < k) {
    const w = WORDS[crypto.getRandomValues(new Uint16Array(1))[0] % WORDS.length]
    if (!words.includes(w)) out.add(w)
  }
  return [...out]
}

function shuffle<T>(arr: T[]): T[] {
  const a = arr.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1)
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
