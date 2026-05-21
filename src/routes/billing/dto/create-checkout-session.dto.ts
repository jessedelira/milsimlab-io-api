import z from 'zod'

export const CreateCheckoutSessionSchema = z.object({
  tier: z.enum(['pro']),
})

export type CreateCheckoutSessionDto = z.infer<
  typeof CreateCheckoutSessionSchema
>
