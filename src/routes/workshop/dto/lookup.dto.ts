import z from 'zod'

export const LookupModSchema = z.object({
  // Either a raw 16-char ID or a workshop URL containing one.
  modIdOrUrl: z.string().min(1).max(500),
})

export type LookupModDto = z.infer<typeof LookupModSchema>
