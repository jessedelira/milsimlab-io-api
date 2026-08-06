declare global {
  namespace NodeJS {
    interface ProcessEnv {
      // Database
      DATABASE_URL: string

      // Application
      NODE_ENV: 'development' | 'production' | 'test'
      PORT: string

      // CORS
      CORS_ORIGIN: string

      // Rate Limiting
      RATE_LIMIT_WINDOW_MS: string
      RATE_LIMIT_MAX_REQUESTS: string

      // Security
      BCRYPT_SALT_ROUNDS: string
      SESSION_MAX_AGE: string

      // Email
      RESEND_API_KEY: string
      FROM_EMAIL: string

      // App
      APP_URL: string

      // Stripe
      STRIPE_SECRET_KEY: string
      STRIPE_WEBHOOK_SECRET: string
      STRIPE_PRO_PRICE_ID: string
      STRIPE_SUPPORTER_PRICE_ID: string

      // Object storage (S3-compatible: MinIO locally, Railway in prod)
      OBJECT_STORAGE_ENDPOINT: string
      OBJECT_STORAGE_REGION: string
      OBJECT_STORAGE_BUCKET: string
      OBJECT_STORAGE_ACCESS_KEY_ID: string
      OBJECT_STORAGE_SECRET_ACCESS_KEY: string
      OBJECT_STORAGE_FORCE_PATH_STYLE: string
    }
  }
}

export {}
