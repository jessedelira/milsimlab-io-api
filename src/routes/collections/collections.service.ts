import type { Collection, User } from '../../../generated/prisma/client.js'

import { prisma } from '../../db/prisma.js'
import { AppError } from '../../util/error-handler.js'
import { HTTP_STATUS } from '../../util/http-status.enum.js'
import { hasFullAccess } from '../../util/plan.js'
import type {
  CreateCollectionDto,
  InviteMemberDto,
  UpdateCollectionDto,
} from './dto/create-collection.dto.js'

/* ===========================================================
 * Shapes returned to the web client
 * =========================================================== */

interface MemberSummary {
  userId: string
  username: string
  email: string
  addedAt: Date
  canEdit: boolean
}

interface CollectionConfigSummary {
  id: string
  name: string
  status: string
  scenarioId: string
  maxPlayers: number
  modCount: number
  crossPlatform: boolean
  updatedAt: Date
  // Attribution for the "Last edited" column on the collection detail page.
  // For shared collection configs, the last editor may differ from the
  // original creator.
  lastEditorId: string
  lastEditorUsername: string
}

function toSummary(c: Collection) {
  return {
    id: c.id,
    name: c.name,
    description: c.description,
    ownerId: c.ownerId,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  }
}

/* ===========================================================
 * Gating helpers
 * =========================================================== */

function assertCanUseCollections(user: User): void {
  if (!hasFullAccess(user)) {
    throw new AppError(
      'Your trial has ended. Subscribe to keep using collections.',
      HTTP_STATUS.PAYMENT_REQUIRED,
    )
  }
}

/**
 * Returns true if the user can view this collection (owner or *accepted*
 * member). Throws 404 (not 403) if not — don't leak existence. Pending
 * invitees don't see the collection here; they get it via listInvitations().
 */
async function loadCollectionForViewer(
  user: User,
  id: string,
): Promise<Collection> {
  const collection = await prisma.collection.findUnique({
    where: { id },
  })
  if (!collection) {
    throw new AppError('Collection not found.', HTTP_STATUS.NOT_FOUND)
  }
  if (collection.ownerId === user.id) return collection
  const membership = await prisma.collectionMember.findUnique({
    where: { collectionId_userId: { collectionId: id, userId: user.id } },
  })
  if (!membership || membership.status !== 'accepted') {
    throw new AppError('Collection not found.', HTTP_STATUS.NOT_FOUND)
  }
  return collection
}

/**
 * Returns the collection if the user can edit configs within it. Editing
 * requires (a) being a member or owner AND (b) currently holding a Pro plan.
 */
export async function assertCanEditCollection(
  user: User,
  collectionId: string,
): Promise<void> {
  assertCanUseCollections(user)
  await loadCollectionForViewer(user, collectionId) // throws 404 if not member
}

/* ===========================================================
 * Public API
 * =========================================================== */

export async function listCollections(user: User) {
  // Owned collections + collections you're a member of.
  const [owned, memberships] = await Promise.all([
    prisma.collection.findMany({
      where: { ownerId: user.id },
      orderBy: { updatedAt: 'desc' },
      include: {
        _count: {
          select: {
            configs: true,
            members: { where: { status: 'accepted' } },
          },
        },
      },
    }),
    prisma.collectionMember.findMany({
      where: { userId: user.id, status: 'accepted' },
      include: {
        collection: {
          include: {
            _count: {
              select: {
                configs: true,
                members: { where: { status: 'accepted' } },
              },
            },
          },
        },
      },
      orderBy: { acceptedAt: 'desc' },
    }),
  ])

  const ownedSummaries = owned.map((c) => ({
    ...toSummary(c),
    configCount: c._count.configs,
    memberCount: c._count.members,
    role: 'owner' as const,
  }))

  const memberSummaries = memberships
    .filter((m) => m.collection.ownerId !== user.id) // dedupe
    .map((m) => ({
      ...toSummary(m.collection),
      configCount: m.collection._count.configs,
      memberCount: m.collection._count.members,
      role: 'member' as const,
    }))

  return [...ownedSummaries, ...memberSummaries]
}

export async function getCollection(user: User, id: string) {
  const collection = await loadCollectionForViewer(user, id)
  const [allMembers, configRows] = await Promise.all([
    prisma.collectionMember.findMany({
      where: { collectionId: id },
      include: { user: true },
      orderBy: { invitedAt: 'asc' },
    }),
    prisma.config.findMany({
      where: { collectionId: id },
      orderBy: { updatedAt: 'desc' },
      include: { updatedBy: { select: { id: true, username: true } } },
    }),
  ])
  const acceptedRows = allMembers.filter((m) => m.status === 'accepted')
  const pendingRows = allMembers.filter((m) => m.status === 'pending')

  const owner = await prisma.user.findUnique({ where: { id: collection.ownerId } })

  const members: MemberSummary[] = []
  // Owner is implicit; surface them as the first member.
  if (owner) {
    members.push({
      userId: owner.id,
      username: owner.username,
      email: owner.email,
      addedAt: collection.createdAt,
      canEdit: hasFullAccess(owner),
    })
  }
  for (const m of acceptedRows) {
    members.push({
      userId: m.userId,
      username: m.user.username,
      email: m.user.email,
      addedAt: m.acceptedAt ?? m.invitedAt,
      canEdit: hasFullAccess(m.user),
    })
  }

  // Pending invites are only surfaced to the owner so they can re-invite or
  // cancel; members don't need to see who hasn't accepted yet.
  const pendingInvites =
    collection.ownerId === user.id
      ? pendingRows.map((m) => ({
          userId: m.userId,
          username: m.user.username,
          email: m.user.email,
          invitedAt: m.invitedAt,
        }))
      : []

  const configs: CollectionConfigSummary[] = configRows.map((c) => ({
    id: c.id,
    name: c.name,
    status: c.status,
    scenarioId: c.scenarioId,
    maxPlayers: c.maxPlayers,
    modCount: c.modCount,
    crossPlatform: c.crossPlatform,
    updatedAt: c.updatedAt,
    lastEditorId: c.updatedBy.id,
    lastEditorUsername: c.updatedBy.username,
  }))

  return {
    ...toSummary(collection),
    role: collection.ownerId === user.id ? ('owner' as const) : ('member' as const),
    members,
    pendingInvites,
    configs,
  }
}

export async function createCollection(user: User, dto: CreateCollectionDto) {
  assertCanUseCollections(user)
  const created = await prisma.collection.create({
    data: {
      ownerId: user.id,
      name: dto.name,
      description: dto.description,
    },
  })
  return toSummary(created)
}

export async function updateCollection(
  user: User,
  id: string,
  dto: UpdateCollectionDto,
) {
  const collection = await prisma.collection.findUnique({ where: { id } })
  if (!collection || collection.ownerId !== user.id) {
    throw new AppError('Collection not found.', HTTP_STATUS.NOT_FOUND)
  }
  const updated = await prisma.collection.update({
    where: { id },
    data: { name: dto.name, description: dto.description },
  })
  return toSummary(updated)
}

export async function deleteCollection(user: User, id: string): Promise<void> {
  const collection = await prisma.collection.findUnique({ where: { id } })
  if (!collection || collection.ownerId !== user.id) {
    throw new AppError('Collection not found.', HTTP_STATUS.NOT_FOUND)
  }
  // Configs in the collection lose their collectionId (SET NULL onDelete)
  // — they become personal configs of their original owners. Cleaner than
  // cascading them away.
  await prisma.collection.delete({ where: { id } })
}

export async function inviteMember(
  user: User,
  collectionId: string,
  dto: InviteMemberDto,
) {
  const collection = await prisma.collection.findUnique({
    where: { id: collectionId },
  })
  if (!collection || collection.ownerId !== user.id) {
    throw new AppError('Collection not found.', HTTP_STATUS.NOT_FOUND)
  }

  // Look up the target by exact username only. Email lookup was removed to
  // avoid exposing a probing surface (an owner could guess emails to find
  // out who's signed up). Case-insensitive matching would be nicer but
  // Prisma needs a case-insensitive collation set up — exact match is fine.
  const needle = dto.username.trim()
  if (needle.includes('@')) {
    throw new AppError(
      'Use a username, not an email.',
      HTTP_STATUS.BAD_REQUEST,
    )
  }
  const target = await prisma.user.findFirst({
    where: { username: needle },
  })
  if (!target) {
    throw new AppError(
      'No user with that username.',
      HTTP_STATUS.NOT_FOUND,
    )
  }
  if (target.id === user.id) {
    throw new AppError(
      "You're already the owner of this collection.",
      HTTP_STATUS.BAD_REQUEST,
    )
  }
  // Any tier can be invited / be a member. Only Pro can EDIT configs once
  // inside the collection — that gate is enforced separately on writes.

  // Insert as 'pending' so the invitee has to accept. If they already have
  // a row (pending OR accepted), don't downgrade — re-invites are no-ops.
  const existing = await prisma.collectionMember.findUnique({
    where: { collectionId_userId: { collectionId, userId: target.id } },
  })
  if (!existing) {
    await prisma.collectionMember.create({
      data: { collectionId, userId: target.id, status: 'pending' },
    })
  }

  return {
    userId: target.id,
    username: target.username,
    email: target.email,
    status: existing?.status ?? 'pending',
  }
}

/* ===========================================================
 * Invitation acceptance
 * =========================================================== */

export async function listPendingInvitations(user: User) {
  const rows = await prisma.collectionMember.findMany({
    where: { userId: user.id, status: 'pending' },
    include: {
      collection: { include: { owner: true } },
    },
    orderBy: { invitedAt: 'desc' },
  })
  return rows.map((r) => ({
    collectionId: r.collectionId,
    name: r.collection.name,
    description: r.collection.description,
    invitedAt: r.invitedAt,
    invitedByUsername: r.collection.owner.username,
  }))
}

export async function acceptInvitation(
  user: User,
  collectionId: string,
): Promise<void> {
  const invite = await prisma.collectionMember.findUnique({
    where: { collectionId_userId: { collectionId, userId: user.id } },
  })
  if (!invite || invite.status !== 'pending') {
    throw new AppError('Invitation not found.', HTTP_STATUS.NOT_FOUND)
  }
  // Free users can join — they'll just be read-only members until they
  // upgrade. Edit-gating happens on writes, not on join.
  await prisma.collectionMember.update({
    where: { collectionId_userId: { collectionId, userId: user.id } },
    data: { status: 'accepted', acceptedAt: new Date() },
  })
}

export async function declineInvitation(
  user: User,
  collectionId: string,
): Promise<void> {
  const invite = await prisma.collectionMember.findUnique({
    where: { collectionId_userId: { collectionId, userId: user.id } },
  })
  if (!invite || invite.status !== 'pending') {
    throw new AppError('Invitation not found.', HTTP_STATUS.NOT_FOUND)
  }
  await prisma.collectionMember.delete({
    where: { collectionId_userId: { collectionId, userId: user.id } },
  })
}

export async function removeMember(
  user: User,
  collectionId: string,
  memberId: string,
): Promise<void> {
  const collection = await prisma.collection.findUnique({
    where: { id: collectionId },
  })
  if (!collection || collection.ownerId !== user.id) {
    throw new AppError('Collection not found.', HTTP_STATUS.NOT_FOUND)
  }
  if (memberId === user.id) {
    throw new AppError(
      "You can't remove yourself from a collection you own.",
      HTTP_STATUS.BAD_REQUEST,
    )
  }
  await prisma.collectionMember.deleteMany({
    where: { collectionId, userId: memberId },
  })
}
