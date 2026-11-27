import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { randomFillSync } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { concatBytes, bytesToHex } from '@noble/hashes/utils.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { checkPhrase, codeWords, generatePhrase, publicKeyFromSecret, secretKeyFromPhrase, wordsFromText } from '../src/core/phrase.ts'
import { AgeEncryptor, ageDecrypt, ageIdentity, ageRecipient } from '../src/core/age.ts'
import { parseProof, serializeProof, bitcoinAttestations } from '../src/core/ots.ts'
import { decodeContainer, encodeHeader, encodeTrailer } from '../src/core/container.ts'
import { makeZip, readZip } from '../src/core/zip.ts'

const random = (n: number) => new Uint8Array(randomFillSync(Buffer.alloc(n)))
const tmp = () => mkdtempSync(join(tmpdir(), 'zs-'))
const fixture = (name: string) => new Uint8Array(readFileSync(join(__dirname, 'fixtures', name)))

function encrypt(plain: Uint8Array, recipient: Uint8Array, piece = 7000): Uint8Array {
  const enc = new AgeEncryptor(recipient)
  const out = [enc.header]
  for (let i = 0; i < plain.length; i += piece) out.push(...enc.push(plain.subarray(i, i + piece)))
  out.push(enc.finish())
  return concatBytes(...out)
}

describe('phrase', () => {
  it('generates a phrase that passes its own check', () => {
    const p = generatePhrase()
    expect(p).toHaveLength(13)
    expect(checkPhrase(p)).toEqual({ ok: true, words: p })
  })

  it('accepts four-letter prefixes, capitals and ё', () => {
    const p = generatePhrase()
    const typed = p.map((w, i) => (i % 2 ? w.slice(0, 4).toUpperCase() : w.replaceAll('е', 'ё')))
    expect(checkPhrase(typed)).toEqual({ ok: true, words: p })
  })

  it('catches a swapped word', () => {
    const p = generatePhrase()
    const swapped = [p[1], p[0], ...p.slice(2)]
    if (p[0] !== p[1]) expect(checkPhrase(swapped)).toEqual({ ok: false, reason: 'checksum' })
  })

  it('names the unknown word', () => {
    const p = generatePhrase()
    p[5] = 'xyzw'
    expect(checkPhrase(p)).toEqual({ ok: false, reason: 'unknown', position: 5 })
  })

  it('reads a key out of pasted text', () => {
    const p = generatePhrase()
    const file = `Ключ Засечки. Открывает все ваши записи. Храните отдельно от записей.\n\n${p.map((w, i) => `${i + 1}. ${w}`).join('\n')}\n`
    expect(wordsFromText(file)).toEqual(p)
    expect(wordsFromText(p.join(' '))).toEqual(p)
    expect(wordsFromText(`мой ключ: ${p.map((w) => w.toUpperCase()).join(', ')}.`)).toEqual(p)
    expect(wordsFromText(p.map((w) => w.slice(0, 4)).join('\n'))).toEqual(p)
  })

  it('derives the same key every time', () => {
    const p = generatePhrase()
    expect(bytesToHex(secretKeyFromPhrase(p))).toBe(bytesToHex(secretKeyFromPhrase([...p])))
  })

  it('turns a block hash into four words', () => {
    const w = codeWords('000000000000000000013140e1c8b6676c219af7395eac23271bd690278273be')
    expect(w).toHaveLength(4)
    expect(new Set(w).size).toBe(4)
  })
})

describe('age', () => {
  const secret = secretKeyFromPhrase(generatePhrase())
  const pub = publicKeyFromSecret(secret)

  for (const size of [1, 65535, 65536, 65537, 300000]) {
    it(`round-trips ${size} bytes and opens with the age tool`, () => {
      const plain = random(size)
      const file = encrypt(plain, pub)
      expect(bytesToHex(sha256(ageDecrypt(file, secret)))).toBe(bytesToHex(sha256(plain)))
      const dir = tmp()
      writeFileSync(join(dir, 'key.txt'), ageIdentity(secret) + '\n')
      writeFileSync(join(dir, 'f.age'), file)
      const out = execFileSync('age', ['-d', '-i', join(dir, 'key.txt'), join(dir, 'f.age')])
      expect(bytesToHex(sha256(new Uint8Array(out)))).toBe(bytesToHex(sha256(plain)))
    })
  }

  it('opens a file made by the age tool', () => {
    const dir = tmp()
    const plain = random(150000)
    writeFileSync(join(dir, 'p.bin'), plain)
    execFileSync('age', ['-r', ageRecipient(pub), '-o', join(dir, 'p.age'), join(dir, 'p.bin')])
    const got = ageDecrypt(new Uint8Array(readFileSync(join(dir, 'p.age'))), secret)
    expect(bytesToHex(sha256(got))).toBe(bytesToHex(sha256(plain)))
  })

  it('rejects another key and a changed byte', () => {
    const file = encrypt(new Uint8Array(1000), pub)
    expect(() => ageDecrypt(file, secretKeyFromPhrase(generatePhrase()))).toThrow('wrong-key')
    const bad = file.slice()
    bad[bad.length - 30] ^= 1
    expect(() => ageDecrypt(bad, secret)).toThrow('damaged')
  })
})

describe('opentimestamps', () => {
  it('parses and re-serializes the reference proof byte for byte', () => {
    const bytes = fixture('hello-world.txt.ots')
    const proof = parseProof(bytes)
    expect(bytesToHex(proof.digest)).toBe(bytesToHex(sha256(fixture('hello-world.txt'))))
    expect(bitcoinAttestations(proof.timestamp).map((a) => a.height)).toEqual([358391])
    expect(bytesToHex(serializeProof(proof))).toBe(bytesToHex(bytes))
  })

  it('finds the merkle root of block 358391', () => {
    const [att] = bitcoinAttestations(parseProof(fixture('hello-world.txt.ots')).timestamp)
    expect(bytesToHex(att.msg.slice().reverse())).toBe('8a1b66ecb7cbd07d8139a7e7d7f2c41aab1f5009b8364aaf61d03ad245e47e00')
  })
})

describe('container and zip', () => {
  it('round-trips a record', () => {
    const video = random(5000)
    const header = { format: 'zasechka/1' as const, created: '2026-11-27T10:00:00.000Z', mime: 'video/mp4', block: null, words: [] }
    const trailer = { sha256: 'ab', size: 5000, durationMs: 1000, ots: null }
    const got = decodeContainer(concatBytes(encodeHeader(header), video, encodeTrailer(trailer)))
    expect(got.header).toEqual(header)
    expect(got.trailer).toEqual(trailer)
    expect(bytesToHex(got.video)).toBe(bytesToHex(video))
  })

  it('writes a zip that other tools read and reads it back', async () => {
    const entries = [
      { name: 'запись.mp4', data: random(40000) },
      { name: 'README.txt', data: new TextEncoder().encode('проверка') },
    ]
    const zip = makeZip(entries)
    const dir = tmp()
    writeFileSync(join(dir, 'a.zip'), zip)
    const listed = execFileSync('python3', ['-I', '-c', 'import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);print(z.testzip());print(*z.namelist())', join(dir, 'a.zip')]).toString()
    expect(listed).toBe('None\nзапись.mp4 README.txt\n')
    const back = await readZip(zip)
    expect(back.map((e) => [e.name, bytesToHex(sha256(e.data))])).toEqual(entries.map((e) => [e.name, bytesToHex(sha256(e.data))]))
  })

  it('reads a deflated zip made by python', async () => {
    const dir = tmp()
    execFileSync('python3', ['-I', '-c', 'import zipfile,sys;z=zipfile.ZipFile(sys.argv[1],"w",zipfile.ZIP_DEFLATED);z.writestr("a.txt","привет "*500);z.close()', join(dir, 'd.zip')])
    const [e] = await readZip(new Uint8Array(readFileSync(join(dir, 'd.zip'))))
    expect(new TextDecoder().decode(e.data)).toBe('привет '.repeat(500))
  })
})
