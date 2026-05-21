import z from 'zod'

export const DeleteAccountRequestSchema = z.object({
  userId: z.string(),
  username: z.string(),
  password: z.string(),
})

export type DeleteAccountRequestDto = z.infer<typeof DeleteAccountRequestSchema>
