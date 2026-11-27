// Encryption in the age v1 format (https://age-encryption.org/v1) with one X25519
// recipient. Files written here open with the standard `age` tool.
import { x25519 } from '@noble/curves/ed25519.js'
import { chacha20poly1305 } from '@noble/ciphers/chacha.js'
import { hkdf } from '@noble/hashes/hkdf.js'
import { hmac } from '@noble/hashes/hmac.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { concatBytes, randomBytes, utf8ToBytes } from '@noble/hashes/utils.js'

const CHUNK = 64 * 1024
const TAG = 16
const INTRO = 'age-encryption.org/v1\n'
const X25519_INFO = utf8ToBytes('age-encryption.org/v1/X25519')

function b64(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/=+$/, '')
}

function unb64(text: string): Uint8Array {
  const pad = text + '='.repeat((4 - (text.length % 4)) % 4)
  return Uint8Array.from(atob(pad), (c) => c.charCodeAt(0))
}

function wrapLines(text: string): string {
  const lines: string[] = []
  for (let i = 0; i < text.length; i += 64) lines.push(text.slice(i, i + 64))
  if (text.length % 64 === 0) lines.push('')
  return lines.join('\n')
}

function streamNonce(counter: number, last: boolean): Uint8Array {
  const n = new Uint8Array(12)
  new DataView(n.buffer).setUint32(7, counter)
  n[11] = last ? 1 : 0
  return n
}

export class AgeEncryptor {
  private key: Uint8Array
  private counter = 0
  private pending: Uint8Array[] = []
  private pendingSize = 0
  readonly header: Uint8Array

  constructor(recipient: Uint8Array) {
    const fileKey = randomBytes(16)
    const ephemeral = randomBytes(32)
    const share = x25519.getPublicKey(ephemeral)
    const shared = x25519.getSharedSecret(ephemeral, recipient)
    const wrapKey = hkdf(sha256, shared, concatBytes(share, recipient), X25519_INFO, 32)
    const body = chacha20poly1305(wrapKey, new Uint8Array(12)).encrypt(fileKey)
    const head = `${INTRO}-> X25519 ${b64(share)}\n${wrapLines(b64(body))}\n---`
    const macKey = hkdf(sha256, fileKey, undefined, utf8ToBytes('header'), 32)
    const mac = hmac(sha256, macKey, utf8ToBytes(head))
    const nonce = randomBytes(16)
    this.key = hkdf(sha256, fileKey, nonce, utf8ToBytes('payload'), 32)
    this.header = concatBytes(utf8ToBytes(`${head} ${b64(mac)}\n`), nonce)
  }

  // Returns the encrypted chunks that became complete. A full chunk is only sealed
  // once more data follows it, because the last chunk carries a different nonce.
  push(data: Uint8Array): Uint8Array[] {
    this.pending.push(data)
    this.pendingSize += data.length
    const out: Uint8Array[] = []
    while (this.pendingSize > CHUNK) out.push(this.seal(this.take(CHUNK), false))
    return out
  }

  finish(): Uint8Array {
    return this.seal(this.take(this.pendingSize), true)
  }

  private take(n: number): Uint8Array {
    const all = concatBytes(...this.pending)
    this.pending = n < all.length ? [all.subarray(n)] : []
    this.pendingSize = all.length - n
    return all.subarray(0, n)
  }

  private seal(chunk: Uint8Array, last: boolean): Uint8Array {
    return chacha20poly1305(this.key, streamNonce(this.counter++, last)).encrypt(chunk)
  }
}

export class AgeError extends Error {}

export function ageDecrypt(file: Uint8Array, secret: Uint8Array): Uint8Array {
  const text = new TextDecoder('latin1')
  const end = findHeaderEnd(file)
  const headText = text.decode(file.subarray(0, end.macStart))
  const lines = headText.split('\n')
  if (lines[0] + '\n' !== INTRO) throw new AgeError('not-age')
  const recipient = x25519.getPublicKey(secret)
  let fileKey: Uint8Array | undefined
  let i = 1
  while (i < lines.length && lines[i] !== '---') {
    if (!lines[i].startsWith('-> ')) throw new AgeError('not-age')
    const args = lines[i].slice(3).split(' ')
    let body = ''
    for (;;) {
      const line = lines[++i]
      if (line === undefined) throw new AgeError('not-age')
      body += line
      if (line.length < 64) break
    }
    i++
    if (fileKey || args[0] !== 'X25519' || args.length !== 2) continue
    const share = unb64(args[1])
    const shared = x25519.getSharedSecret(secret, share)
    const wrapKey = hkdf(sha256, shared, concatBytes(share, recipient), X25519_INFO, 32)
    try {
      fileKey = chacha20poly1305(wrapKey, new Uint8Array(12)).decrypt(unb64(body))
    } catch {
      // the stanza belongs to another key
    }
  }
  if (!fileKey) throw new AgeError('wrong-key')
  const macKey = hkdf(sha256, fileKey, undefined, utf8ToBytes('header'), 32)
  const mac = hmac(sha256, macKey, file.subarray(0, end.macStart))
  const given = unb64(text.decode(file.subarray(end.macStart + 1, end.headerEnd - 1)))
  if (b64(mac) !== b64(given)) throw new AgeError('damaged')
  const nonce = file.subarray(end.headerEnd, end.headerEnd + 16)
  const key = hkdf(sha256, fileKey, nonce, utf8ToBytes('payload'), 32)
  const payload = file.subarray(end.headerEnd + 16)
  const sealed = CHUNK + TAG
  const out: Uint8Array[] = []
  let counter = 0
  for (let off = 0; off < payload.length; off += sealed) {
    const chunk = payload.subarray(off, off + sealed)
    const last = off + sealed >= payload.length
    try {
      out.push(chacha20poly1305(key, streamNonce(counter++, last)).decrypt(chunk))
    } catch {
      throw new AgeError('damaged')
    }
  }
  return concatBytes(...out)
}

// Header ends with "---" + " " + base64 MAC + "\n". Returns the offset of the space
// after "---" and the offset of the first payload byte.
function findHeaderEnd(file: Uint8Array): { macStart: number; headerEnd: number } {
  const limit = Math.min(file.length, 4096)
  for (let i = 0; i + 4 < limit; i++) {
    if (file[i] === 0x0a && file[i + 1] === 0x2d && file[i + 2] === 0x2d && file[i + 3] === 0x2d && file[i + 4] === 0x20) {
      const macStart = i + 4
      for (let j = macStart + 1; j < limit; j++) {
        if (file[j] === 0x0a) return { macStart, headerEnd: j + 1 }
      }
    }
  }
  throw new AgeError('not-age')
}

// Bech32 for exporting keys in the form the `age` tool accepts.
const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'

function polymod(values: number[]): number {
  const gen = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3]
  let chk = 1
  for (const v of values) {
    const top = chk >>> 25
    chk = ((chk & 0x1ffffff) << 5) ^ v
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= gen[i]
  }
  return chk
}

function bech32(hrp: string, data: Uint8Array): string {
  const words: number[] = []
  let acc = 0
  let bits = 0
  for (const b of data) {
    acc = (acc << 8) | b
    bits += 8
    while (bits >= 5) {
      bits -= 5
      words.push((acc >>> bits) & 31)
    }
  }
  if (bits > 0) words.push((acc << (5 - bits)) & 31)
  const expand = [...hrp].map((c) => c.charCodeAt(0) >> 5).concat(0, [...hrp].map((c) => c.charCodeAt(0) & 31))
  const mod = polymod([...expand, ...words, 0, 0, 0, 0, 0, 0]) ^ 1
  const check = Array.from({ length: 6 }, (_, i) => (mod >>> (5 * (5 - i))) & 31)
  return hrp + '1' + [...words, ...check].map((w) => CHARSET[w]).join('')
}

export function ageRecipient(publicKey: Uint8Array): string {
  return bech32('age', publicKey)
}

export function ageIdentity(secret: Uint8Array): string {
  return bech32('age-secret-key-', secret).toUpperCase()
}
