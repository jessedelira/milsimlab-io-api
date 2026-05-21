import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

/* ===========================================================
 * Configuration
 * =========================================================== */

// Read env at call time so .env edits don't require rebuilding the client;
// we still cache the constructed client per-config to avoid re-handshaking.
let cachedClient: S3Client | undefined
let cachedBucket: string | undefined

function getClient(): { client: S3Client; bucket: string } {
  if (cachedClient && cachedBucket) {
    return { client: cachedClient, bucket: cachedBucket }
  }
  const endpoint = process.env.OBJECT_STORAGE_ENDPOINT
  const region = process.env.OBJECT_STORAGE_REGION || 'us-east-1'
  const bucket = process.env.OBJECT_STORAGE_BUCKET
  const accessKeyId = process.env.OBJECT_STORAGE_ACCESS_KEY_ID
  const secretAccessKey = process.env.OBJECT_STORAGE_SECRET_ACCESS_KEY
  const forcePathStyle =
    (process.env.OBJECT_STORAGE_FORCE_PATH_STYLE || '').toLowerCase() === 'true'

  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    throw new Error(
      'Object storage is not configured. Check OBJECT_STORAGE_* env vars.',
    )
  }

  cachedClient = new S3Client({
    endpoint,
    region,
    credentials: { accessKeyId, secretAccessKey },
    forcePathStyle,
  })
  cachedBucket = bucket
  return { client: cachedClient, bucket: cachedBucket }
}

const UPLOAD_TTL_SECONDS = 15 * 60 // 15 minutes
const VIEW_TTL_SECONDS = 60 * 60 // 1 hour

/* ===========================================================
 * Public API
 * =========================================================== */

export async function signUploadUrl(
  key: string,
  mimeType: string,
  sizeBytes: number,
): Promise<{ url: string; expiresAt: Date }> {
  const { client, bucket } = getClient()
  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    ContentType: mimeType,
    ContentLength: sizeBytes,
  })
  const url = await getSignedUrl(client, command, {
    expiresIn: UPLOAD_TTL_SECONDS,
    // Force the SDK to include ContentType/ContentLength in the signed
    // payload so PUTs that don't match are rejected at the bucket.
    unhoistableHeaders: new Set(['content-type', 'content-length']),
  })
  return {
    url,
    expiresAt: new Date(Date.now() + UPLOAD_TTL_SECONDS * 1000),
  }
}

export async function signViewUrl(key: string): Promise<string> {
  const { client, bucket } = getClient()
  const command = new GetObjectCommand({ Bucket: bucket, Key: key })
  return getSignedUrl(client, command, { expiresIn: VIEW_TTL_SECONDS })
}

export async function objectExists(key: string): Promise<boolean> {
  const { client, bucket } = getClient()
  try {
    await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))
    return true
  } catch (err) {
    // 404 / NotFound → object isn't there. Any other error bubbles.
    if (
      err instanceof Error &&
      (err.name === 'NotFound' || err.name === 'NoSuchKey')
    ) {
      return false
    }
    throw err
  }
}

export async function deleteObject(key: string): Promise<void> {
  const { client, bucket } = getClient()
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }))
}
