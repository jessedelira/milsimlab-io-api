import { prisma } from '../../db/prisma.js'
import { AppError } from '../../util/error-handler.js'
import { HTTP_STATUS } from '../../util/http-status.enum.js'
import { signViewUrl } from '../../util/object-storage.js'

/**
 * Public, read-only view of a config's operation guide, looked up by its
 * unguessable share token. Returns ONLY the guide name, markdown, and images
 * (with short-lived presigned URLs). Never exposes serverConfig, owner, or any
 * other config metadata.
 */
export async function getPublicGuide(token: string) {
  const config = await prisma.config.findUnique({
    where: { shareToken: token },
    include: { assets: { orderBy: { createdAt: 'asc' } } },
  })
  if (!config) {
    throw new AppError('Guide not found.', HTTP_STATUS.NOT_FOUND)
  }

  const images = await Promise.all(
    config.assets.map(async (asset) => ({
      id: asset.id,
      filename: asset.filename,
      mimeType: asset.mimeType,
      viewUrl: await signViewUrl(asset.storageKey),
    })),
  )

  return {
    name: config.name,
    campaignGuide: config.campaignGuide,
    updatedAt: config.updatedAt,
    images,
  }
}
