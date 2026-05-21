import type { User } from '../../../../generated/prisma/client.js'

export type DeleteAccountResponseDto = {
  deletedSessionsCount: number
  deletedUser: User
}
