// Bitcoin block data from public explorers. Two independent sources are asked so
// one compromised explorer cannot fake a block. Several mirrors of the same open API
// are listed because any one of them can be blocked, rate-limited or down.
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'

export const EXPLORERS = [
  'https://mempool.space/api',
  'https://blockstream.info/api',
  'https://mempool.emzy.de/api',
  'https://mempool.ninja/api',
  'https://bitcoin.lu.ke/api',
  'https://mempool.bitaroo.net/api',
]

export interface Block {
  height: number
  hash: string
  // milliseconds since 1970, as written by the miner
  time: number
  merkleRoot: string
}

export class ChainError extends Error {}

// One retry after a pause: mobile networks and rate-limited explorers often fail once.
async function get(url: string, timeoutMs: number): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
      if (res.ok) return res
      if (attempt > 0 || res.status < 429) throw new ChainError(`http-${res.status}`)
    } catch (e) {
      if (attempt > 0 || e instanceof ChainError) throw e
    }
    await new Promise((r) => setTimeout(r, 1500))
  }
}

const HEX64 = /^[0-9a-f]{64}$/

async function blockFrom(api: string, hash: string, timeoutMs: number): Promise<Block> {
  const b = await (await get(`${api}/block/${hash}`, timeoutMs)).json()
  if (b.id !== hash || !HEX64.test(b.merkle_root) || !Number.isInteger(b.height)) throw new ChainError('bad-block')
  return { height: b.height, hash, time: b.timestamp * 1000, merkleRoot: b.merkle_root }
}

async function hashAt(api: string, height: number, timeoutMs: number): Promise<string> {
  const hash = (await (await get(`${api}/block-height/${height}`, timeoutMs)).text()).trim()
  if (!HEX64.test(hash)) throw new ChainError('bad-hash')
  return hash
}

export interface Checked<T> {
  value: T
  sources: number
}

// The newest block. Other explorers are asked for the same hash rather than their own
// tip, because two explorers often differ by one block for a few seconds.
export async function latestBlock(timeoutMs = 8000): Promise<Checked<Block>> {
  for (const [i, api] of EXPLORERS.entries()) {
    try {
      const hash = (await (await get(`${api}/blocks/tip/hash`, timeoutMs)).text()).trim()
      if (!HEX64.test(hash)) throw new ChainError('bad-hash')
      const block = await blockFrom(api, hash, timeoutMs)
      for (const other of EXPLORERS.slice(i + 1)) {
        try {
          if ((await blockFrom(other, hash, timeoutMs)).merkleRoot === block.merkleRoot) return { value: block, sources: 2 }
        } catch {
          // this one lags by a block or is unreachable, try the next
        }
      }
      return { value: block, sources: 1 }
    } catch {
      // try the next explorer
    }
  }
  throw new ChainError('unreachable')
}

// A block by height. Explorers are asked until two agree; any disagreement fails.
export async function blockAt(height: number, timeoutMs = 8000): Promise<Checked<Block>> {
  const found: Block[] = []
  const ask = async (api: string) => {
    try {
      found.push(await blockFrom(api, await hashAt(api, height, timeoutMs), timeoutMs))
    } catch {
      // counted below
    }
  }
  await Promise.all(EXPLORERS.slice(0, 3).map(ask))
  for (const api of EXPLORERS.slice(3)) {
    if (found.length >= 2) break
    await ask(api)
  }
  if (!found.length) throw new ChainError('unreachable')
  if (found.some((b) => b.hash !== found[0].hash || b.merkleRoot !== found[0].merkleRoot)) throw new ChainError('disagree')
  return { value: found[0], sources: found.length }
}

// Explorers print the merkle root byte-reversed relative to the header bytes that
// OpenTimestamps commits to.
export function merkleRootMatches(block: Block, msg: Uint8Array): boolean {
  return bytesToHex(hexToBytes(block.merkleRoot).reverse()) === bytesToHex(msg)
}
