import { sha256 } from '@noble/hashes/sha2.js'
import { utf8ToBytes } from '@noble/hashes/utils.js'
import { x25519 } from '@noble/curves/ed25519.js'
import { WORDS } from './words.ts'

export const PHRASE_WORDS = 12
export const PHRASE_LENGTH = PHRASE_WORDS + 1

const INDEX = new Map<string, number>()
WORDS.forEach((w, i) => INDEX.set(w.slice(0, 4), i))

export function normalizeWord(input: string): string {
  return input.trim().toLowerCase().replaceAll('ё', 'е')
}

// Every word in the list has a unique four-letter prefix, so the first four letters
// decide the word and a typo after them does not matter.
export function lookupWord(input: string): number | undefined {
  const w = normalizeWord(input)
  if (w.length < 4) return undefined
  return INDEX.get(w.slice(0, 4))
}

const FULL = new Set(WORDS)

// Pulls the key out of pasted text: the numbered list from the key file, a line of
// words, or words surrounded by other text.
export function wordsFromText(text: string): string[] {
  const numbered = [...text.matchAll(/^\s*(\d{1,2})\s*[.):]?\s*(\p{L}+)/gmu)]
  if (numbered.length >= 2) {
    return numbered.sort((x, y) => Number(x[1]) - Number(y[1])).map((m) => normalizeWord(m[2]))
  }
  const tokens = (text.match(/\p{L}+/gu) ?? []).map(normalizeWord)
  const exact = tokens.filter((t) => FULL.has(t))
  const loose = tokens.flatMap((t) => {
    const i = lookupWord(t)
    return i === undefined ? [] : [WORDS[i]]
  })
  // Ordinary words around the key can be in the list too; the checksum finds the key.
  for (const found of [exact, loose]) {
    for (let at = 0; at + PHRASE_LENGTH <= found.length; at++) {
      const key = found.slice(at, at + PHRASE_LENGTH)
      if (checkPhrase(key).ok) return key
    }
  }
  return exact.length >= PHRASE_LENGTH ? exact : loose
}

export function suggest(input: string, limit = 4): string[] {
  const w = normalizeWord(input)
  if (!w) return []
  const out: string[] = []
  for (const word of WORDS) {
    if (word.startsWith(w)) out.push(word)
    if (out.length === limit) break
  }
  return out
}

function randomIndex(): number {
  const buf = new Uint16Array(1)
  const limit = 65536 - (65536 % WORDS.length)
  for (;;) {
    crypto.getRandomValues(buf)
    if (buf[0] < limit) return buf[0] % WORDS.length
  }
}

function checksumIndex(words: readonly string[]): number {
  const h = sha256(utf8ToBytes('zasechka/v1/check\n' + words.join(' ')))
  return ((h[0] << 8) | h[1]) % WORDS.length
}

export function generatePhrase(): string[] {
  const words = Array.from({ length: PHRASE_WORDS }, () => WORDS[randomIndex()])
  return [...words, WORDS[checksumIndex(words)]]
}

export type PhraseCheck =
  | { ok: true; words: string[] }
  | { ok: false; reason: 'length' | 'unknown' | 'checksum'; position?: number }

export function checkPhrase(inputs: readonly string[]): PhraseCheck {
  const filled = inputs.map(normalizeWord).filter(Boolean)
  if (filled.length !== PHRASE_LENGTH) return { ok: false, reason: 'length' }
  const words: string[] = []
  for (let i = 0; i < filled.length; i++) {
    const idx = lookupWord(filled[i])
    if (idx === undefined) return { ok: false, reason: 'unknown', position: i }
    words.push(WORDS[idx])
  }
  if (words[PHRASE_WORDS] !== WORDS[checksumIndex(words.slice(0, PHRASE_WORDS))]) {
    return { ok: false, reason: 'checksum' }
  }
  return { ok: true, words }
}

export function secretKeyFromPhrase(words: readonly string[]): Uint8Array {
  return sha256(utf8ToBytes('zasechka/v1/x25519\n' + words.slice(0, PHRASE_WORDS).join(' ')))
}

export function publicKeyFromSecret(secret: Uint8Array): Uint8Array {
  return x25519.getPublicKey(secret)
}

// Four words from the last eight bytes of a block hash. Spoken at the start of a
// recording, they prove the recording was made after that block appeared.
export function codeWords(blockHashHex: string): string[] {
  const tail = blockHashHex.slice(-16)
  const out: string[] = []
  for (let i = 0; i < 4; i++) {
    out.push(WORDS[parseInt(tail.slice(i * 4, i * 4 + 4), 16) % WORDS.length])
  }
  return out
}
