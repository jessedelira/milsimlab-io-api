import { hashPassword } from '../../../util/hashing.js'
import { prisma } from '../../prisma.js'

export async function seedUsers() {
  const result = await prisma.user.findUnique({
    where: { username: 'superuser' },
  })

  if (result) {
    console.log('Users already seeded')

    return
  }

  const hashedPassword = await hashPassword('superuser')

  await prisma.user.create({
    data: {
      username: 'superuser',
      email: 'superuser@milsimlab.io',
      password: hashedPassword,
    },
  })

  await prisma.$disconnect()
}
