import z from 'zod'

export const LookupServerSchema = z.object({
  ip: z.ipv4(),
  // The game port shown in the server browser (not the A2S query port,
  // though we accept either when matching).
  port: z.number().int().min(1).max(65535),
})

export type LookupServerDto = z.infer<typeof LookupServerSchema>
