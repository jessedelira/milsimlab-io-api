import z from 'zod'

export const ConfirmEmailChangeSchema = z.object({
  code: z.string().length(6),
})

export type ConfirmEmailChangeDto = z.infer<typeof ConfirmEmailChangeSchema>
