import z from 'zod'

export const SearchModsSchema = z.object({
  query: z.string().min(2).max(200),
})

export type SearchModsDto = z.infer<typeof SearchModsSchema>
