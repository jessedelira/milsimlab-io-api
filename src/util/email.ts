import { Resend } from 'resend'

import { FROM_EMAIL } from '../config/email.config.js'

let cachedClient: Resend | null = null
function client(): Resend | null {
  if (cachedClient) return cachedClient
  const key = process.env.RESEND_API_KEY
  if (!key) return null
  cachedClient = new Resend(key)
  return cachedClient
}

export async function sendVerificationCode(
  toEmail: string,
  code: string,
  username: string,
): Promise<void> {
  const subject = `Your MilSimLab code: ${code}`
  const text = [
    `Hi ${username},`,
    '',
    `Your MilSimLab verification code is: ${code}`,
    '',
    "This code expires in 15 minutes. If you didn't sign up for MilSimLab, you can safely ignore this email.",
    '',
    'MilSimLab',
  ].join('\n')

  const resend = client()
  if (!resend) {
    // Dev fallback: no API key configured. Log to stdout so the developer can
    // copy the code out of the API logs.
    console.log(`[email] (no RESEND_API_KEY) ${toEmail}: ${subject}`)
    console.log(text)
    return
  }

  const result = await resend.emails.send({
    from: FROM_EMAIL,
    to: toEmail,
    subject,
    text,
  })

  if (result.error) {
    console.error('[email] Resend error', result.error)
    throw new Error(
      `Failed to send verification email: ${result.error.message}`,
    )
  }
}
