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

## Requirements

Node.js **22.12 or newer** (Hono 5 is ESM-only). The Docker image and CI both
use Node 24.

## Developer Setup

1. Clone the repo

   ```sh
   $ git clone https://github.com/jessedelira/milsimlab-io-api.git
   ```

2. Start PostgreSQL and MinIO for local development. The one-shot `minio-bootstrap` service uses the AWS CLI to create `milsimlab-assets` if missing. An `Exited (0)` status for that service is expected.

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

## Aikido Zen (in-app firewall + API discovery)

[Aikido Zen](https://help.aikido.dev/zen-firewall/zen-installation-instructions/zen-firewall-for-nodejs-javascript-and-typescript/hono)
protects the API at runtime and automatically discovers its endpoints. As
traffic comes in, Zen learns each route (method + path, e.g.
`GET /api/configs/:number`) along with its query parameters and auth
type, and reports them to the **Routes** tab of the Aikido dashboard about
every 10 minutes.

Because the app is native ESM, Zen has to be preloaded with
`-r @aikidosec/firewall/instrument`. `npm start` and the Docker image already
do this. Zen does **not** work under `tsx`, so `npm run dev` runs without it.

To try endpoint discovery locally:

1. Set `AIKIDO_TOKEN` in `.env` to a Zen token for this app (Aikido dashboard
   → Zen → your app → token). Keep `AIKIDO_BLOCK=false` for detection-only mode.
2. Build and start the server with Zen loaded:

   ```sh
   $ npm run dev:zen
   ```

3. Send some requests to the API. Only routes that return a 2xx/3xx response
   are learned, so call real endpoints, not ones that return 404s or errors.
4. After about 10 minutes the routes show up under **Routes** in the dashboard.

Add `AIKIDO_DEBUG=true` to see Zen's startup output in the console.

> **Known limitation:** Zen 1.9.3 only hooks `hono@^4`, and this API runs on
> Hono 5 (startup logs `hono@5.x is not supported!`). Route, query and auth
> discovery still work through Zen's `node:http` hook, but request **body**
> schemas are not captured, and body parameters are not inspected for
> attacks, until Zen adds Hono 5 support.

## Deployment

The api is deployed via docker container (see `Dockerfile`), the Postgres instance is deployed separately. The docker-compose file will only be used for local development
