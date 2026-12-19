import z from 'zod'

export const CreateCollectionSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(2000).default(''),
})

export type CreateCollectionDto = z.infer<typeof CreateCollectionSchema>

export const UpdateCollectionSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(2000).default(''),
})

export type UpdateCollectionDto = z.infer<typeof UpdateCollectionSchema>

export const InviteMemberSchema = z.object({
  // Invitee is looked up by exact username — easier than requiring user IDs
  // the inviter probably doesn't know. Email lookup was removed to avoid
  // exposing a probing surface for who's signed up.
  username: z.string().trim().min(1).max(64),
})

export type InviteMemberDto = z.infer<typeof InviteMemberSchema>
