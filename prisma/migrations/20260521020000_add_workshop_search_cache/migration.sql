-- Per-query cache of workshop search results (short TTL handled in code).

CREATE TABLE "workshop_search_cache" (
    "query" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "fetched_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workshop_search_cache_pkey" PRIMARY KEY ("query")
);
