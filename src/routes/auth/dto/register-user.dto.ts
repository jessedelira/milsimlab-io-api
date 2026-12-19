import z from 'zod'

export const RegisterUserSchema = z.object({
  username: z.string().trim().min(4).max(32),
  email: z.email(),
  password: z.string().min(8),
})

export type RegisterUserDto = z.infer<typeof RegisterUserSchema>
