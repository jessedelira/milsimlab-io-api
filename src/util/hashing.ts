import argon2 from 'argon2'

/**
 * Hashes given string input
 *
 * argon2.hash(input)
 *
 * @param password string
 * @returns hashed password
 */
export async function hashPassword(password: string) {
  return await argon2.hash(password)
}

/**
 * Verifies digest and plaintext password
 * @param digest
 * @param plainTextPassword
 * @returns
 */
export async function verifyPassword(
  digest: string,
  plainTextPassword: string,
) {
  return await argon2.verify(digest, plainTextPassword)
}
