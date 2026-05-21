-- Per-mod cache of scraped Reforger workshop payloads.

CREATE TABLE "workshop_mod_cache" (
    "mod_id" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "fetched_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "upstream_ok" BOOLEAN NOT NULL,

    CONSTRAINT "workshop_mod_cache_pkey" PRIMARY KEY ("mod_id")
);
