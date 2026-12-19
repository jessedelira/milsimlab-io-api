import { randomInt } from 'node:crypto'

/**
 * Cryptographically random numeric code for email verification / email change.
 * `Math.random()` is predictable and must not be used for anything a user
 * could brute-force.
 */
export function generateNumericCode(length: number): string {
  let code = ''
  for (let i = 0; i < length; i++) {
    code += randomInt(0, 10).toString()
  }
  return code
}
