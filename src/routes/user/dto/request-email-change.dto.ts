import z from 'zod'

export const RequestEmailChangeSchema = z.object({
  newEmail: z.email(),
})

export type RequestEmailChangeDto = z.infer<typeof RequestEmailChangeSchema>
