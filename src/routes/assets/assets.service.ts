import { randomUUID } from 'node:crypto'

import type { User } from '../../../generated/prisma/client.js'
import { prisma } from '../../db/prisma.js'
import { AppError } from '../../util/error-handler.js'
import { HTTP_STATUS } from '../../util/http-status.enum.js'
import {
  deleteObject,
  objectExists,
  signUploadUrl,
  signViewUrl,
} from '../../util/object-storage.js'
import {
  assertCanViewConfig,
  assertCanWriteConfig,
} from '../configs/configs.service.js'
import type { ConfirmAssetDto, UploadUrlDto } from './dto/upload-url.dto.js'

const PER_CONFIG_BYTE_LIMIT = 50 * 1024 * 1024 // 50 MB across all assets

function slugify(filename: string): string {
  // Keep extension, sanitize the rest.
  const lastDot = filename.lastIndexOf('.')
  const stem = lastDot > 0 ? filename.slice(0, lastDot) : filename
  const ext = lastDot > 0 ? filename.slice(lastDot) : ''
  const safeStem =
    stem
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'file'
  return `${safeStem}${ext.toLowerCase()}`
}

function makeStorageKey(configId: string, filename: string): string {
  return `configs/${configId}/${randomUUID()}-${slugify(filename)}`
}

/* ===========================================================
 * Public API
 * =========================================================== */

export async function requestUploadUrl(
  user: User,
  configId: string,
  dto: UploadUrlDto,
) {
  await assertCanWriteConfig(user, configId)

  // Pre-flight cap check on existing usage so the user gets feedback before
  // they actually upload bytes. The same check runs again at confirm-time
  // (in case multiple parallel uploads slip through).
  const usedBytes = await sumExistingBytes(configId)
  if (usedBytes + dto.sizeBytes > PER_CONFIG_BYTE_LIMIT) {
    throw new AppError(
      `Storage limit reached for this config (50 MB).`,
      HTTP_STATUS.PAYLOAD_TOO_LARGE,
    )
  }

  const storageKey = makeStorageKey(configId, dto.filename)
  const { url, expiresAt } = await signUploadUrl(
    storageKey,
    dto.mimeType,
    dto.sizeBytes,
  )
  return { uploadUrl: url, storageKey, expiresAt }
}

export async function confirmAsset(
  user: User,
  configId: string,
  dto: ConfirmAssetDto,
) {
  await assertCanWriteConfig(user, configId)

  // Defense: someone could call confirm with a key they didn't sign.
  if (!dto.storageKey.startsWith(`configs/${configId}/`)) {
    throw new AppError('Bad storage key.', HTTP_STATUS.BAD_REQUEST)
  }

  // Recheck the cap including this upload — covers concurrent confirms.
  const usedBytes = await sumExistingBytes(configId)
  if (usedBytes + dto.sizeBytes > PER_CONFIG_BYTE_LIMIT) {
    // Roll back the orphan object — the user already uploaded the bytes.
    await deleteObject(dto.storageKey).catch(() => undefined)
    throw new AppError(
      `Storage limit reached for this config (50 MB).`,
      HTTP_STATUS.PAYLOAD_TOO_LARGE,
    )
  }

  // Confirm the bucket actually has the object.
  const exists = await objectExists(dto.storageKey)
  if (!exists) {
    throw new AppError(
      'Upload did not complete. Try again.',
      HTTP_STATUS.BAD_REQUEST,
    )
  }

  const asset = await prisma.configAsset.create({
    data: {
      configId,
      uploaderId: user.id,
      filename: dto.filename,
      mimeType: dto.mimeType,
      sizeBytes: dto.sizeBytes,
      storageKey: dto.storageKey,
    },
  })

  return await withViewUrl(asset)
}

export async function listAssets(user: User, configId: string) {
  await assertCanViewConfig(user, configId)
  const rows = await prisma.configAsset.findMany({
    where: { configId },
    orderBy: { createdAt: 'desc' },
    include: { uploader: { select: { id: true, username: true } } },
  })
  return Promise.all(rows.map((r) => withViewUrl(r)))
}

export async function deleteAsset(
  user: User,
  configId: string,
  assetId: string,
): Promise<void> {
  await assertCanWriteConfig(user, configId)
  const asset = await prisma.configAsset.findUnique({ where: { id: assetId } })
  if (!asset || asset.configId !== configId) {
    throw new AppError('Asset not found.', HTTP_STATUS.NOT_FOUND)
  }
  // Bucket first; if it fails we still want to know the row is consistent.
  // If the bucket delete fails, we leave the row so a retry will work.
  try {
    await deleteObject(asset.storageKey)
  } catch (err) {
    console.warn(
      JSON.stringify({
        scope: 'assets',
        event: 'bucket.delete.failed',
        storageKey: asset.storageKey,
        error: err instanceof Error ? err.message : String(err),
      }),
    )
    throw new AppError(
      'Could not remove image from storage. Try again.',
      HTTP_STATUS.BAD_GATEWAY,
    )
  }
  await prisma.configAsset.delete({ where: { id: assetId } })
}

/* ===========================================================
 * Helpers
 * =========================================================== */

async function sumExistingBytes(configId: string): Promise<number> {
  const result = await prisma.configAsset.aggregate({
    where: { configId },
    _sum: { sizeBytes: true },
  })
  return result._sum.sizeBytes ?? 0
}

async function withViewUrl(asset: {
  id: string
  configId: string
  uploaderId: string
  filename: string
  mimeType: string
  sizeBytes: number
  storageKey: string
  createdAt: Date
  uploader?: { id: string; username: string }
}) {
  return {
    id: asset.id,
    configId: asset.configId,
    uploaderId: asset.uploaderId,
    uploaderUsername: asset.uploader?.username ?? null,
    filename: asset.filename,
    mimeType: asset.mimeType,
    sizeBytes: asset.sizeBytes,
    createdAt: asset.createdAt,
    viewUrl: await signViewUrl(asset.storageKey),
  }
}
