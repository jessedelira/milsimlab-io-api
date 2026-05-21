import z from 'zod'

export const CreateConfigSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(2000).default(''),
  status: z.enum(['live', 'draft', 'archived']).default('draft'),
  // serverConfig is the full Reforger JSON blob; we don't deep-validate here
  // (the client-side editor does that). z.unknown() preserves the shape.
  serverConfig: z.unknown(),
  campaignGuide: z.string().max(50_000).default(''),
})

export type CreateConfigDto = z.infer<typeof CreateConfigSchema>
