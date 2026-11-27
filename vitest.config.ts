import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: process.env.NETWORK ? ['tests/network.test.ts'] : ['tests/core.test.ts'],
  },
})
