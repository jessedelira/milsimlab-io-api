import { seedUsers } from './seed/user.seed.js'

/**
 * Cannot use global prisma instance in seed files because of the server not running yet,
 * the prisma global references an instance of PrismaClient that is connected to the database. But
 * that doesn't happen when the npm i/seed commands are executed
 */
async function main() {
  await seedUsers()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
