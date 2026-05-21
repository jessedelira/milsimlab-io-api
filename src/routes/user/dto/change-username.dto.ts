import z from 'zod'

export const ChangeUsernameSchema = z.object({
  username: z.string().min(4).max(32),
})

export type ChangeUsernameDto = z.infer<typeof ChangeUsernameSchema>
