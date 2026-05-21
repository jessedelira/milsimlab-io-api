import z from 'zod'

export const UpdateConfigSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(2000).default(''),
  status: z.enum(['live', 'draft', 'archived']).default('draft'),
  serverConfig: z.unknown(),
  campaignGuide: z.string().max(50_000).default(''),
})

export type UpdateConfigDto = z.infer<typeof UpdateConfigSchema>
