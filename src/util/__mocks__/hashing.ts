import { vi } from 'vitest'

export const verifyPassword: (
  digest: string,
  plainTextPassword: string,
) => Promise<boolean> = vi.fn()

export const hashPassword: (password: string) => Promise<string> = vi.fn()
