// Pure change-detection for config revision history. No DB access — the
// service layer feeds it the stored row and the incoming save and records
// whatever lines come back.

interface ModEntry {
  modId?: unknown
  name?: unknown
  version?: unknown
}

interface GameShape {
  scenarioId?: string
  maxPlayers?: number
  crossPlatform?: boolean
  mods?: unknown[]
}

interface ServerConfigShape {
  game?: GameShape
}

// How many individual mod lines to spell out before collapsing the rest
// into "+N more" — a copied 100-mod server shouldn't produce a 100-line
// revision entry.
const MOD_LINE_CAP = 8

export interface DiffableConfigFields {
  name: string
  description: string
  status: string
  campaignGuide: string
  serverConfig: unknown
}

/**
 * Human-readable lines describing what a save changed, git-log style.
 * Empty array = nothing actually changed (the save is a no-op and no
 * revision should be recorded).
 */
export function diffConfigChanges(
  existing: DiffableConfigFields,
  incoming: DiffableConfigFields,
): string[] {
  const changes: string[] = []

  if (incoming.name !== existing.name) {
    changes.push(`Renamed "${existing.name}" to "${incoming.name}"`)
  }
  if (incoming.status !== existing.status) {
    changes.push(`Status changed from ${existing.status} to ${incoming.status}`)
  }
  if (incoming.description !== existing.description) {
    changes.push('Edited description')
  }
  if (incoming.campaignGuide !== existing.campaignGuide) {
    changes.push('Edited operation guide')
  }

  const before = (existing.serverConfig ?? {}) as ServerConfigShape
  const after = (incoming.serverConfig ?? {}) as ServerConfigShape

  const beforeScenario = before.game?.scenarioId ?? ''
  const afterScenario = after.game?.scenarioId ?? ''
  if (beforeScenario !== afterScenario) {
    changes.push(`Scenario changed to ${scenarioLabel(afterScenario)}`)
  }
  const beforeMax = before.game?.maxPlayers ?? 0
  const afterMax = after.game?.maxPlayers ?? 0
  if (beforeMax !== afterMax) {
    changes.push(`Max players changed from ${beforeMax} to ${afterMax}`)
  }
  const beforeCross = Boolean(before.game?.crossPlatform)
  const afterCross = Boolean(after.game?.crossPlatform)
  if (beforeCross !== afterCross) {
    changes.push(`Cross-platform ${afterCross ? 'enabled' : 'disabled'}`)
  }

  changes.push(...diffMods(mods(before), mods(after)))

  // Anything else (network, RCON, operating, game properties, …) collapses
  // into one generic line — compare with the already-reported fields
  // removed so it doesn't double-fire.
  if (
    stableStringify(stripReported(before)) !==
    stableStringify(stripReported(after))
  ) {
    changes.push('Edited server settings')
  }

  return changes
}

function mods(config: ServerConfigShape): ModEntry[] {
  const raw = config.game?.mods
  if (!Array.isArray(raw)) return []
  return raw.filter((m): m is ModEntry => typeof m === 'object' && m !== null)
}

function modKey(mod: ModEntry): string {
  return String(mod.modId ?? '').toUpperCase()
}

function modLabel(mod: ModEntry): string {
  const name = typeof mod.name === 'string' ? mod.name.trim() : ''
  return name || String(mod.modId ?? 'unknown mod')
}

function diffMods(before: ModEntry[], after: ModEntry[]): string[] {
  const beforeById = new Map(before.map((m) => [modKey(m), m]))
  const afterById = new Map(after.map((m) => [modKey(m), m]))

  const added = after.filter((m) => modKey(m) && !beforeById.has(modKey(m)))
  const removed = before.filter((m) => modKey(m) && !afterById.has(modKey(m)))
  const versionChanged = after.filter((m) => {
    const prev = beforeById.get(modKey(m))
    if (!prev) return false
    return (prev.version ?? '') !== (m.version ?? '')
  })

  const lines: string[] = []
  capped(added, 'Added', lines)
  capped(removed, 'Removed', lines)
  for (const mod of versionChanged.slice(0, MOD_LINE_CAP)) {
    const version =
      typeof mod.version === 'string' && mod.version !== ''
        ? `pinned to v${mod.version}`
        : 'unpinned (auto-latest)'
    lines.push(`Mod "${modLabel(mod)}" ${version}`)
  }
  return lines
}

function capped(mods: ModEntry[], verb: string, out: string[]): void {
  for (const mod of mods.slice(0, MOD_LINE_CAP)) {
    out.push(`${verb} mod "${modLabel(mod)}"`)
  }
  if (mods.length > MOD_LINE_CAP) {
    out.push(`${verb} ${mods.length - MOD_LINE_CAP} more mods`)
  }
}

function scenarioLabel(scenarioId: string): string {
  if (!scenarioId) return '(none)'
  // "{ECC61978EDCC2B5A}Missions/23_Campaign.conf" → "Missions/23_Campaign.conf"
  return scenarioId.replace(/^\{[0-9A-F]+\}/i, '')
}

/** Clone with the individually-reported game fields removed. */
function stripReported(config: ServerConfigShape): unknown {
  const clone = JSON.parse(JSON.stringify(config ?? {})) as ServerConfigShape
  if (clone.game) {
    delete clone.game.scenarioId
    delete clone.game.maxPlayers
    delete clone.game.crossPlatform
    delete clone.game.mods
  }
  return clone
}

/**
 * JSON.stringify with recursively sorted object keys, so two structurally
 * equal objects serialized from different sources (DB row vs request body)
 * compare equal regardless of key order.
 */
export function stableStringify(value: unknown): string {
  return JSON.stringify(sortKeys(value))
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys)
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      out[key] = sortKeys((value as Record<string, unknown>)[key])
    }
    return out
  }
  return value
}
