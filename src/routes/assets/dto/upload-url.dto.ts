import z from 'zod'

export const ALLOWED_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp']
export const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024 // 5 MB

export const UploadUrlSchema = z.object({
  filename: z.string().min(1).max(255),
  mimeType: z
    .string()
    .refine(
      (v) => ALLOWED_MIME_TYPES.includes(v),
      'Only PNG, JPG, and WebP images are allowed.',
    ),
  sizeBytes: z
    .number()
    .int()
    .positive()
    .max(MAX_FILE_SIZE_BYTES, 'Image must be 5 MB or less.'),
})

export type UploadUrlDto = z.infer<typeof UploadUrlSchema>

export const ConfirmAssetSchema = z.object({
  storageKey: z.string().min(1).max(500),
  filename: z.string().min(1).max(255),
  mimeType: z
    .string()
    .refine(
      (v) => ALLOWED_MIME_TYPES.includes(v),
      'Only PNG, JPG, and WebP images are allowed.',
    ),
  sizeBytes: z.number().int().positive().max(MAX_FILE_SIZE_BYTES),
})

export type ConfirmAssetDto = z.infer<typeof ConfirmAssetSchema>
