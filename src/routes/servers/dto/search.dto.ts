import z from 'zod'

export const SearchServersSchema = z.object({
  q: z.string().trim().min(2).max(100),
})

export type SearchServersDto = z.infer<typeof SearchServersSchema>
