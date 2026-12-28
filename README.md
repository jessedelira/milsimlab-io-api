<div align="center">
  <h3>
    <b>
      MilSimLab API
    </b>
  </h3>
  <b>
    Backend API for MilSimLab
  </b>
</div>

# Getting Started

## Developer Setup

1. Clone the repo

   ```sh
   $ git clone https://github.com/jessedelira/milsimlab-io-api.git
   ```

2. Create database container (postgres database)

   ```sh
   $ docker compose up -d
   ```

3. Copy `.example.env` to an `.env` file you create

4. Run install command at root of project to install all dependencies

   ```sh
    npm install
   ```

5. Run database migrations

   ```sh
   $ npm run migrate:dev
   ```

6. Seed your application, the file `prisma.config.ts` will have a command set called `seed` where it will run the given seed files for local development. Running the following command to execute seeding

   ```sh
   $ npx prisma db seed
   ```

7. Finally, run following command to start the server
   ```sh
   $ npm run dev
   ```

## Code coverage

Run `npm run test:coverage` to print a summary and write `coverage/lcov.info`.
GitHub Actions uploads the report to Aikido using OIDC on pull requests and
pushes to `main` and `aikido-demo`. For workspaces outside the EU, set the
`AIKIDO_REGION` Actions variable to `us`, `au`, or `us-gov`.

After each base branch has a successful push upload, configure
[coverage thresholds in Aikido](https://help.aikido.dev/code-quality/code-coverage/pr-gating-on-code-coverage).

## Seeding

A `superuser` account will already exist in the database once seeding is finished

## Database

### Migrations

Migrations live in `prisma/migrations/` as timestamped folders (e.g. `20260520000000_add_email_drop_names`). Prisma applies them in folder-name order — newer timestamps run last — and tracks which ones have already run in the `_prisma_migrations` table.

**Create a new migration (local dev only):**

```sh
npm run prisma:create:migration nameOfMigrationHere
```

This runs `prisma migrate dev`, which diffs `schema.prisma` against your local DB, writes a new migration folder with the generated SQL, applies it, and regenerates the Prisma client.

**Apply pending migrations:**

- **Local dev:** `npm run migrate:dev` — applies anything new, prompts to reset on drift.
- **Prod:** `npm run migrate:deploy` — applies pending migrations only, never generates new ones, never prompts. Also re-runs the seed. Run this once per deploy _before_ the new server boots.

Never edit a migration that has already been applied to prod — write a new one instead.

## Deployment

The api is deployed via docker container (see `Dockerfile`), the Postgres instance is deployed separately. The docker-compose file will only be used for local development
