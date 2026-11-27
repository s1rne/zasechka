// Talks to the real calendars and explorers. Run with: npm run test:network
import { describe, expect, it } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sha256 } from '@noble/hashes/sha2.js'
import { stamp, serializeProof, pendingAttestations } from '../src/core/ots.ts'
import { latestBlock } from '../src/core/chain.ts'
import { verifyRecording } from '../src/core/verify.ts'

const OTS = process.env.OTS_BIN ?? 'ots'
const fixture = (name: string) => new Uint8Array(readFileSync(join(__dirname, 'fixtures', name)))

describe('network', { timeout: 60000 }, () => {
  it('stamps a digest so the reference client reads the proof', async () => {
    const data = new TextEncoder().encode(`zasechka test ${Date.now()}`)
    const proof = await stamp(sha256(data))
    expect(pendingAttestations(proof.timestamp).length).toBeGreaterThan(0)
    const dir = mkdtempSync(join(tmpdir(), 'zs-'))
    writeFileSync(join(dir, 'd.txt'), data)
    writeFileSync(join(dir, 'd.txt.ots'), serializeProof(proof))
    const info = execFileSync(OTS, ['info', join(dir, 'd.txt.ots')]).toString()
    expect(info).toContain('PendingAttestation')
    const verify = spawnSync(OTS, ['--no-bitcoin', 'verify', join(dir, 'd.txt.ots')], { encoding: 'utf8' })
    expect(verify.stderr + verify.stdout).toContain('Pending confirmation in Bitcoin blockchain')
  })

  it('confirms the reference proof against Bitcoin block 358391', async () => {
    const v = await verifyRecording(fixture('hello-world.txt'), fixture('hello-world.txt.ots'), null)
    expect(v.hashMatches).toBe(true)
    expect(v.upper.state).toBe('confirmed')
    if (v.upper.state !== 'confirmed') return
    expect(v.upper.bound.height).toBe(358391)
    expect(v.upper.bound.time).toBe(1432827678000)
    expect(v.upper.bound.sources).toBeGreaterThanOrEqual(2)
  })

  it('rejects a file that differs from the proof', async () => {
    const v = await verifyRecording(new TextEncoder().encode('Hello World!!\n'), fixture('hello-world.txt.ots'), null)
    expect(v.hashMatches).toBe(false)
    expect(v.upper.state).toBe('mismatch')
  })

  it('gets the newest block from two explorers', async () => {
    const { value, sources } = await latestBlock()
    expect(value.height).toBeGreaterThan(900000)
    expect(sources).toBeGreaterThanOrEqual(1)
  })
})
