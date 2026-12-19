import z from 'zod'

export const ImportConfigSchema = z.object({
  sourceConfigId: z.string().min(1),
})

export type ImportConfigDto = z.infer<typeof ImportConfigSchema>
