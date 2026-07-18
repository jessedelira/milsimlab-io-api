import { nanoid } from 'nanoid'

import type { Config, User } from '../../../generated/prisma/client.js'
import { prisma } from '../../db/prisma.js'
import { AppError } from '../../util/error-handler.js'
import { HTTP_STATUS } from '../../util/http-status.enum.js'
import { hasFullAccess } from '../../util/plan.js'
import { diffConfigChanges } from './config-diff.js'
import type { CreateConfigDto } from './dto/create-config.dto.js'
import type { UpdateConfigDto } from './dto/update-config.dto.js'

/* ===========================================================
 * Types
 * =========================================================== */

interface ServerConfigShape {
  game?: {
    name?: string
    scenarioId?: string
    maxPlayers?: number
    crossPlatform?: boolean
    mods?: unknown[]
  }
}

function derive(serverConfig: unknown) {
  const game = (serverConfig as ServerConfigShape)?.game ?? {}
  return {
    scenarioId: game.scenarioId ?? '',
    maxPlayers: game.maxPlayers ?? 0,
    modCount: Array.isArray(game.mods) ? game.mods.length : 0,
    crossPlatform: Boolean(game.crossPlatform),
  }
}

function toSummary(c: Config) {
  return {
    id: c.id,
    name: c.name,
    description: c.description,
    status: c.status,
    scenarioId: c.scenarioId,
    maxPlayers: c.maxPlayers,
    modCount: c.modCount,
    crossPlatform: c.crossPlatform,
    collectionId: c.collectionId,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  }
}

function toDetail(c: Config) {
  return {
    ...toSummary(c),
    serverConfig: c.serverConfig,
    campaignGuide: c.campaignGuide,
  }
}

/**
 * True if the user is a member (or owner) of the given collection.
 * Used to decide whether they can view/edit configs in it.
 */
async function isCollectionAccessible(
  userId: string,
  collectionId: string,
): Promise<boolean> {
  const collection = await prisma.collection.findUnique({
    where: { id: collectionId },
  })
  if (!collection) return false
  if (collection.ownerId === userId) return true
  const membership = await prisma.collectionMember.findUnique({
    where: { collectionId_userId: { collectionId, userId } },
  })
  return Boolean(membership)
}

async function assertCanWriteToCollection(
  user: User,
  collectionId: string,
): Promise<void> {
  if (!hasFullAccess(user)) {
    throw new AppError(
      'Your trial has ended. Subscribe to keep editing collection configs.',
      HTTP_STATUS.PAYMENT_REQUIRED,
    )
  }
  if (!(await isCollectionAccessible(user.id, collectionId))) {
    throw new AppError('Collection not found.', HTTP_STATUS.NOT_FOUND)
  }
}

/* ===========================================================
 * Gating helpers
 * =========================================================== */

// Creating/duplicating a config requires full access (active trial or
// subscription). Read-only accounts keep their existing configs but can't add
// more. There is no per-account config cap anymore — the trial removed it.
function assertCanCreate(user: User): void {
  if (!hasFullAccess(user)) {
    throw new AppError(
      'Your trial has ended. Subscribe to create more configs.',
      HTTP_STATUS.PAYMENT_REQUIRED,
    )
  }
}

function assertCampaignGuideAllowed(user: User, value: string): void {
  if (value.trim() === '') return
  if (!hasFullAccess(user)) {
    throw new AppError(
      'Your trial has ended. Subscribe to edit the campaign guide.',
      HTTP_STATUS.PAYMENT_REQUIRED,
    )
  }
}

/**
 * Visibility gate. Returns the config row if the user can view it; throws
 * 404 otherwise. Used by both the configs and assets services so collection
 * members can read attachments on shared configs.
 */
export async function assertCanViewConfig(user: User, configId: string) {
  const row = await prisma.config.findUnique({ where: { id: configId } })
  if (!row) throw new AppError('Config not found.', HTTP_STATUS.NOT_FOUND)
  if (row.userId === user.id) return row
  if (
    row.collectionId &&
    (await isCollectionAccessible(user.id, row.collectionId))
  ) {
    return row
  }
  throw new AppError('Config not found.', HTTP_STATUS.NOT_FOUND)
}

/**
 * Edit gate. Returns the config row if the user can write to it; throws
 * otherwise. Personal configs: only the original creator (userId). Collection
 * configs: any Pro member of the collection. Free users always blocked from
 * writing to collection configs.
 */
export async function assertCanWriteConfig(user: User, configId: string) {
  const row = await prisma.config.findUnique({ where: { id: configId } })
  if (!row) throw new AppError('Config not found.', HTTP_STATUS.NOT_FOUND)
  if (row.userId === user.id) return row
  if (!row.collectionId) {
    throw new AppError('Config not found.', HTTP_STATUS.NOT_FOUND)
  }
  await assertCanWriteToCollection(user, row.collectionId)
  return row
}

/* ===========================================================
 * Public API
 * =========================================================== */

export async function listConfigs(user: User) {
  // The dashboard at /home shows personal configs only. Collection configs
  // surface under /collections/:id.
  const rows = await prisma.config.findMany({
    where: { userId: user.id, collectionId: null },
    orderBy: { updatedAt: 'desc' },
  })
  return rows.map(toSummary)
}

export async function getConfig(user: User, id: string) {
  const row = await prisma.config.findUnique({ where: { id } })
  if (!row) throw new AppError('Config not found.', HTTP_STATUS.NOT_FOUND)

  // Visibility: you can see a config if you own it OR it's in a collection
  // you're a member of (owner or member). Otherwise 404 (don't leak).
  let collectionOwnerId: string | null = null
  if (row.userId !== user.id) {
    if (!row.collectionId) {
      throw new AppError('Config not found.', HTTP_STATUS.NOT_FOUND)
    }
    const collection = await prisma.collection.findUnique({
      where: { id: row.collectionId },
    })
    if (!collection) {
      throw new AppError('Config not found.', HTTP_STATUS.NOT_FOUND)
    }
    collectionOwnerId = collection.ownerId
    if (collection.ownerId !== user.id) {
      const membership = await prisma.collectionMember.findUnique({
        where: {
          collectionId_userId: {
            collectionId: row.collectionId,
            userId: user.id,
          },
        },
      })
      if (!membership) {
        throw new AppError('Config not found.', HTTP_STATUS.NOT_FOUND)
      }
    }
  } else if (row.collectionId) {
    // Owner of the config but the config lives in a collection — need the
    // collection's owner to decide whether to mask passwords. (Edge case: the
    // config creator is a Pro member who isn't the collection owner.)
    const collection = await prisma.collection.findUnique({
      where: { id: row.collectionId },
    })
    collectionOwnerId = collection?.ownerId ?? null
  }

  // Enrich with scenarios discovered from the workshop cache, keyed by modId.
  // This is what powers the "Pick from your mods" dropdown on the Scenario
  // field in the editor.
  const mods = extractMods(row.serverConfig)
  const knownScenarios = await loadKnownScenarios(mods)

  // Password masking: for collection configs, only the COLLECTION OWNER sees
  // the real passwords. Members (even Pro editors) see "**********". Personal
  // configs are unaffected — the creator is always allowed to see them.
  const shouldMask = row.collectionId !== null && collectionOwnerId !== user.id
  const detail = toDetail(row)
  if (shouldMask) {
    detail.serverConfig = maskPasswords(detail.serverConfig) as never
  }

  // Only surface the share token to the config's owner (the one who can
  // enable/disable it) — never to collection members viewing the config.
  const isOwner = row.userId === user.id
  const shareToken = isOwner ? row.shareToken : null

  return {
    ...detail,
    knownScenarios,
    passwordsMasked: shouldMask,
    isOwner,
    shareToken,
  }
}

/**
 * Enable the public, read-only share link for a config's operation guide and
 * return its token. Owner-only; full access is enforced at the route.
 * Idempotent — returns the existing token if one is already set.
 */
export async function enableShareLink(user: User, id: string): Promise<string> {
  const row = await prisma.config.findUnique({ where: { id } })
  if (!row || row.userId !== user.id) {
    throw new AppError('Config not found.', HTTP_STATUS.NOT_FOUND)
  }
  if (row.shareToken) return row.shareToken
  const token = nanoid()
  await prisma.config.update({ where: { id }, data: { shareToken: token } })
  return token
}

/** Revoke a config's public share link. Owner-only. */
export async function disableShareLink(user: User, id: string): Promise<void> {
  const row = await prisma.config.findUnique({ where: { id } })
  if (!row || row.userId !== user.id) {
    throw new AppError('Config not found.', HTTP_STATUS.NOT_FOUND)
  }
  await prisma.config.update({ where: { id }, data: { shareToken: null } })
}

/**
 * Replace any password-shaped field inside a serverConfig with "**********".
 * Mutates a deep clone (the original JSON in the DB stays plain) so collection
 * members get back a redacted copy. The owner-only protection is enforced by
 * the caller — this is just the masking primitive.
 */
const PASSWORD_MASK = '**********'
function maskPasswords(serverConfig: unknown): unknown {
  if (!serverConfig || typeof serverConfig !== 'object') return serverConfig
  // Deep-clone via JSON so callers can't accidentally see the unmasked
  // version through a shared reference.
  const clone = JSON.parse(JSON.stringify(serverConfig)) as Record<
    string,
    unknown
  >
  const game = clone['game'] as Record<string, unknown> | undefined
  if (game) {
    if (typeof game['password'] === 'string' && game['password'] !== '') {
      game['password'] = PASSWORD_MASK
    }
    if (
      typeof game['passwordAdmin'] === 'string' &&
      game['passwordAdmin'] !== ''
    ) {
      game['passwordAdmin'] = PASSWORD_MASK
    }
  }
  const rcon = clone['rcon'] as Record<string, unknown> | undefined
  if (rcon && typeof rcon['password'] === 'string' && rcon['password'] !== '') {
    rcon['password'] = PASSWORD_MASK
  }
  return clone
}

/**
 * Strip password fields to empty strings. Used when duplicating a collection
 * config as a non-owner — the duplicator only ever saw "**********" via
 * getConfig, so they must not get a personal copy that carries the real
 * plaintext into their own library. Semantically different from
 * maskPasswords: the resulting config is *functional* (caller can re-enter
 * passwords) and contains no fake-secret marker that could be mistaken for
 * a real password.
 */
function stripSensitiveFields(serverConfig: unknown): unknown {
  if (!serverConfig || typeof serverConfig !== 'object') return serverConfig
  const clone = JSON.parse(JSON.stringify(serverConfig)) as Record<
    string,
    unknown
  >
  const game = clone['game'] as Record<string, unknown> | undefined
  if (game) {
    if (typeof game['password'] === 'string') game['password'] = ''
    if (typeof game['passwordAdmin'] === 'string') game['passwordAdmin'] = ''
  }
  const rcon = clone['rcon'] as Record<string, unknown> | undefined
  if (rcon && typeof rcon['password'] === 'string') {
    rcon['password'] = ''
  }
  return clone
}

interface KnownScenario {
  modId: string
  modName: string
  scenarios: Array<{ name: string; gameId: string; gameMode: string | null }>
}

function extractMods(
  serverConfig: unknown,
): Array<{ modId: string; name: string }> {
  const mods = (serverConfig as ServerConfigShape)?.game?.mods
  if (!Array.isArray(mods)) return []
  return mods
    .map((m) => {
      const mod = m as { modId?: unknown; name?: unknown }
      if (typeof mod?.modId !== 'string') return null
      return {
        modId: mod.modId.toUpperCase(),
        name: typeof mod.name === 'string' ? mod.name : '',
      }
    })
    .filter((m): m is { modId: string; name: string } => m !== null)
}

async function loadKnownScenarios(
  mods: Array<{ modId: string; name: string }>,
): Promise<KnownScenario[]> {
  if (mods.length === 0) return []
  const rows = await prisma.workshopModCache.findMany({
    where: { modId: { in: mods.map((m) => m.modId) }, upstreamOk: true },
  })
  const result: KnownScenario[] = []
  for (const mod of mods) {
    const cached = rows.find((r) => r.modId === mod.modId)
    if (!cached) continue
    const payload = cached.payload as {
      name?: string
      scenarios?: Array<{
        name?: string
        gameId?: string
        gameMode?: string | null
      }>
    }
    const scenarios = (payload.scenarios ?? [])
      .filter(
        (s): s is { name: string; gameId: string; gameMode?: string | null } =>
          typeof s.name === 'string' && typeof s.gameId === 'string',
      )
      .map((s) => ({
        name: s.name,
        gameId: s.gameId,
        gameMode: s.gameMode ?? null,
      }))
    if (scenarios.length === 0) continue
    result.push({
      modId: mod.modId,
      modName: payload.name || mod.name,
      scenarios,
    })
  }
  return result
}

export async function createConfig(user: User, dto: CreateConfigDto) {
  // POST /api/configs always creates a PERSONAL config. Use the
  // collection-scoped endpoints to put one in a collection.
  assertCanCreate(user)
  assertCampaignGuideAllowed(user, dto.campaignGuide)

  const derived = derive(dto.serverConfig)
  const created = await prisma.config.create({
    data: {
      userId: user.id,
      updatedById: user.id,
      collectionId: null,
      name: dto.name,
      description: dto.description,
      status: dto.status,
      serverConfig: dto.serverConfig as never,
      campaignGuide: dto.campaignGuide,
      ...derived,
    },
  })
  await recordRevision(created.id, user.id, ['Created config'])
  return toDetail(created)
}

/**
 * Create a config directly inside a collection. Pro + member required.
 * Personal slot limits do NOT apply — collection configs are separate.
 */
export async function createConfigInCollection(
  user: User,
  collectionId: string,
  dto: CreateConfigDto,
) {
  await assertCanWriteToCollection(user, collectionId)
  assertCampaignGuideAllowed(user, dto.campaignGuide)

  const derived = derive(dto.serverConfig)
  const created = await prisma.config.create({
    data: {
      userId: user.id,
      updatedById: user.id,
      collectionId,
      name: dto.name,
      description: dto.description,
      status: dto.status,
      serverConfig: dto.serverConfig as never,
      campaignGuide: dto.campaignGuide,
      ...derived,
    },
  })
  await recordRevision(created.id, user.id, ['Created config'])
  return toDetail(created)
}

/**
 * Copy an existing personal config you own into a collection. The original
 * stays untouched — this creates a brand-new row with a brand-new id.
 * Editing the collection copy never affects the original.
 */
export async function importIntoCollection(
  user: User,
  collectionId: string,
  sourceConfigId: string,
) {
  await assertCanWriteToCollection(user, collectionId)

  const source = await prisma.config.findUnique({
    where: { id: sourceConfigId },
  })
  if (!source || source.userId !== user.id || source.collectionId !== null) {
    throw new AppError(
      'Source config not found in your personal library.',
      HTTP_STATUS.NOT_FOUND,
    )
  }

  // If the source has a campaign guide and we can't write one here, drop it
  // — but the full-access check already ran in assertCanWriteToCollection, so
  // this is belt-and-suspenders.
  const guide = hasFullAccess(user) ? source.campaignGuide : ''

  const created = await prisma.config.create({
    data: {
      userId: user.id,
      updatedById: user.id,
      collectionId,
      name: source.name,
      description: source.description,
      status: 'draft',
      serverConfig: source.serverConfig as never,
      campaignGuide: guide,
      scenarioId: source.scenarioId,
      maxPlayers: source.maxPlayers,
      modCount: source.modCount,
      crossPlatform: source.crossPlatform,
    },
  })
  await recordRevision(created.id, user.id, [
    `Imported from personal config "${source.name}"`,
  ])
  return toDetail(created)
}

export async function updateConfig(
  user: User,
  id: string,
  dto: UpdateConfigDto,
) {
  // Visibility check first — don't leak existence. You can edit a config if
  // you own it OR it lives in a collection you can write to (i.e. you're a
  // Pro member of that collection).
  const existing = await prisma.config.findUnique({ where: { id } })
  if (!existing) throw new AppError('Config not found.', HTTP_STATUS.NOT_FOUND)

  // Read-only accounts (trial lapsed, no subscription) can view and export
  // their configs but not edit them. (For collection configs this is also
  // enforced via assertCanWriteToCollection below; checking here covers the
  // personal-owner path.)
  if (!hasFullAccess(user)) {
    throw new AppError(
      'Your trial has ended. Subscribe to keep editing configs.',
      HTTP_STATUS.PAYMENT_REQUIRED,
    )
  }

  // For collection configs, any full-access member can edit. For personal,
  // only the owner. The original userId is attribution only — non-owners
  // can edit a collection config without it being "their" config.
  let canSeePasswords = true
  if (existing.userId !== user.id) {
    if (!existing.collectionId) {
      throw new AppError('Config not found.', HTTP_STATUS.NOT_FOUND)
    }
    await assertCanWriteToCollection(user, existing.collectionId)
  }
  if (existing.collectionId) {
    const collection = await prisma.collection.findUnique({
      where: { id: existing.collectionId },
    })
    canSeePasswords = collection?.ownerId === user.id
  }

  assertCampaignGuideAllowed(user, dto.campaignGuide)

  // If the editor never saw the real passwords (they got "**********" from
  // getConfig), preserve the stored value instead of overwriting it with the
  // mask. This is the boring-but-correct way to handle round-tripped masked
  // fields — the alternative is a more invasive PATCH endpoint.
  const incomingServerConfig = canSeePasswords
    ? dto.serverConfig
    : preservePasswordsFromExisting(dto.serverConfig, existing.serverConfig)

  const derived = derive(incomingServerConfig)
  const changes = diffConfigChanges(existing, {
    name: dto.name,
    description: dto.description,
    status: dto.status,
    campaignGuide: dto.campaignGuide,
    serverConfig: incomingServerConfig,
  })
  const updated = await prisma.config.update({
    where: { id },
    data: {
      name: dto.name,
      description: dto.description,
      status: dto.status,
      serverConfig: incomingServerConfig as never,
      campaignGuide: dto.campaignGuide,
      // Stamp who actually performed the edit — may differ from the original
      // creator (userId) for shared collection configs.
      updatedById: user.id,
      // collectionId is intentionally NOT updated — configs are created in
      // a context (personal or collection) and stay there. Use the import
      // endpoint to share a copy across.
      ...derived,
    },
  })
  if (changes.length > 0) {
    await recordRevision(id, user.id, changes)
  }
  return toDetail(updated)
}

/**
 * Non-owners of a collection see "**********" instead of the real passwords.
 * If they save the config and the masked value comes back unchanged, swap in
 * the real stored value so we don't clobber it. Any other value (including
 * empty string) is treated as an intentional change and passes through.
 */
function preservePasswordsFromExisting(
  incoming: unknown,
  existing: unknown,
): unknown {
  if (!incoming || typeof incoming !== 'object') return incoming
  const clone = JSON.parse(JSON.stringify(incoming)) as Record<string, unknown>
  const stored = (existing ?? {}) as Record<string, unknown>
  const cloneGame = clone['game'] as Record<string, unknown> | undefined
  const storedGame = stored['game'] as Record<string, unknown> | undefined
  if (cloneGame && storedGame) {
    if (cloneGame['password'] === PASSWORD_MASK) {
      cloneGame['password'] = storedGame['password'] ?? ''
    }
    if (cloneGame['passwordAdmin'] === PASSWORD_MASK) {
      cloneGame['passwordAdmin'] = storedGame['passwordAdmin'] ?? ''
    }
  }
  const cloneRcon = clone['rcon'] as Record<string, unknown> | undefined
  const storedRcon = stored['rcon'] as Record<string, unknown> | undefined
  if (cloneRcon && storedRcon && cloneRcon['password'] === PASSWORD_MASK) {
    cloneRcon['password'] = storedRcon['password'] ?? ''
  }
  return clone
}

export async function deleteConfig(user: User, id: string): Promise<void> {
  const existing = await prisma.config.findUnique({ where: { id } })
  if (!existing) throw new AppError('Config not found.', HTTP_STATUS.NOT_FOUND)

  // Personal config: only the original creator can delete.
  // Collection config: either the original creator OR the collection owner
  // can delete. Other Pro members (who CAN edit) cannot delete — that's
  // intentional. Tier doesn't gate delete: a free-tier collection owner can
  // still clean up their own collection.
  if (existing.userId === user.id) {
    await prisma.config.delete({ where: { id } })
    return
  }

  if (!existing.collectionId) {
    // Personal config you don't own — don't leak existence.
    throw new AppError('Config not found.', HTTP_STATUS.NOT_FOUND)
  }

  const collection = await prisma.collection.findUnique({
    where: { id: existing.collectionId },
  })
  if (!collection) {
    throw new AppError('Config not found.', HTTP_STATUS.NOT_FOUND)
  }
  if (collection.ownerId !== user.id) {
    // Member of the collection (possibly Pro, possibly editor) but not the
    // owner and not the creator — they should "remove from collection"
    // instead of hard-deleting.
    throw new AppError(
      'Only the original creator or the collection owner can delete this config.',
      HTTP_STATUS.FORBIDDEN,
    )
  }

  await prisma.config.delete({ where: { id } })
}

export async function duplicateConfig(user: User, id: string) {
  const source = await prisma.config.findUnique({ where: { id } })
  if (!source) throw new AppError('Config not found.', HTTP_STATUS.NOT_FOUND)

  // Same visibility rule as get/update — owner or member of the source's
  // collection. Also track whether the duplicator was seeing masked
  // passwords (i.e. they aren't the collection owner) so we know whether to
  // strip secrets out of the copy.
  let isCollectionOwner = false
  if (source.userId !== user.id) {
    if (!source.collectionId) {
      throw new AppError('Config not found.', HTTP_STATUS.NOT_FOUND)
    }
    if (!(await isCollectionAccessible(user.id, source.collectionId))) {
      throw new AppError('Config not found.', HTTP_STATUS.NOT_FOUND)
    }
  }
  if (source.collectionId) {
    const collection = await prisma.collection.findUnique({
      where: { id: source.collectionId },
    })
    isCollectionOwner = collection?.ownerId === user.id
  }

  // Duplicates always land in the user's *personal* library — never auto-
  // copy into a collection (less surprising and avoids accidental sharing).
  assertCanCreate(user)

  const guide = hasFullAccess(user) ? source.campaignGuide : ''

  // Security: a collection member who only saw "**********" via getConfig
  // must NOT walk away with a personal copy carrying the real plaintext
  // passwords. Strip them to "" so the new owner has to re-enter. The
  // duplicator is allowed to keep the secrets iff they are either the
  // config's original creator OR the collection's owner (both of whom
  // already see the unmasked values in getConfig).
  const sawRealPasswords =
    source.userId === user.id || isCollectionOwner || !source.collectionId
  const duplicatedServerConfig = sawRealPasswords
    ? source.serverConfig
    : stripSensitiveFields(source.serverConfig)

  const created = await prisma.config.create({
    data: {
      userId: user.id,
      updatedById: user.id,
      collectionId: null,
      name: `${source.name} (copy)`,
      description: source.description,
      status: 'draft',
      serverConfig: duplicatedServerConfig as never,
      campaignGuide: guide,
      scenarioId: source.scenarioId,
      maxPlayers: source.maxPlayers,
      modCount: source.modCount,
      crossPlatform: source.crossPlatform,
    },
  })
  await recordRevision(created.id, user.id, [
    `Duplicated from "${source.name}"`,
  ])
  return toDetail(created)
}

/* ===========================================================
 * Revision history
 * =========================================================== */

async function recordRevision(
  configId: string,
  editorId: string,
  changes: string[],
): Promise<void> {
  await prisma.configRevision.create({ data: { configId, editorId, changes } })
}

/**
 * Newest-first change log for a config. Same visibility rule as getConfig:
 * the owner, or any member of the config's collection.
 */
export async function listRevisions(user: User, id: string) {
  const config = await prisma.config.findUnique({ where: { id } })
  if (!config) throw new AppError('Config not found.', HTTP_STATUS.NOT_FOUND)
  if (config.userId !== user.id) {
    if (
      !config.collectionId ||
      !(await isCollectionAccessible(user.id, config.collectionId))
    ) {
      throw new AppError('Config not found.', HTTP_STATUS.NOT_FOUND)
    }
  }

  const rows = await prisma.configRevision.findMany({
    where: { configId: id },
    orderBy: { createdAt: 'desc' },
    take: 100,
    include: { editor: { select: { username: true } } },
  })
  return rows.map((row) => ({
    id: row.id,
    createdAt: row.createdAt,
    changes: (row.changes ?? []) as string[],
    editorUsername: row.editor?.username ?? null,
  }))
}
