import { describe, expect, it } from 'vitest'

import { diffConfigChanges, type DiffableConfigFields } from './config-diff.js'

function fields(
  overrides: Partial<DiffableConfigFields> = {},
  game: Record<string, unknown> = {},
): DiffableConfigFields {
  return {
    name: 'Op Anvil',
    description: 'desc',
    status: 'draft',
    campaignGuide: '',
    serverConfig: {
      bindPort: 2001,
      game: {
        name: 'Op Anvil',
        scenarioId: '{ECC61978EDCC2B5A}Missions/23_Campaign.conf',
        maxPlayers: 40,
        crossPlatform: true,
        mods: [],
        ...game,
      },
    },
    ...overrides,
  }
}

const mod = (modId: string, name: string, version?: string) =>
  version ? { modId, name, version } : { modId, name }

describe('diffConfigChanges', () => {
  it('returns nothing for a no-op save', () => {
    expect(diffConfigChanges(fields(), fields())).toEqual([])
  })

  it('is key-order insensitive for the generic settings comparison', () => {
    const a = fields()
    const b = fields()
    b.serverConfig = JSON.parse(
      JSON.stringify({
        game: (b.serverConfig as { game: unknown }).game,
        bindPort: 2001,
      }),
    )
    expect(diffConfigChanges(a, b)).toEqual([])
  })

  it('reports renames with both names', () => {
    expect(diffConfigChanges(fields(), fields({ name: 'Op Hammer' }))).toEqual([
      'Renamed "Op Anvil" to "Op Hammer"',
    ])
  })

  it('reports added and removed mods by name', () => {
    const before = fields({}, { mods: [mod('AAAAAAAAAAAAAA01', 'ACE Core')] })
    const after = fields({}, { mods: [mod('BBBBBBBBBBBBBB02', 'RIS Lasers')] })
    expect(diffConfigChanges(before, after)).toEqual([
      'Added mod "RIS Lasers"',
      'Removed mod "ACE Core"',
    ])
  })

  it('collapses long mod lists past the cap', () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      mod(`CCCCCCCCCCCCCC${String(i).padStart(2, '0')}`, `Mod ${i}`),
    )
    const changes = diffConfigChanges(fields(), fields({}, { mods: many }))
    expect(changes).toHaveLength(9)
    expect(changes.at(-1)).toBe('Added 4 more mods')
  })

  it('reports version pin changes', () => {
    const before = fields({}, { mods: [mod('AAAAAAAAAAAAAA01', 'ACE Core')] })
    const after = fields(
      {},
      { mods: [mod('AAAAAAAAAAAAAA01', 'ACE Core', '1.2.3')] },
    )
    expect(diffConfigChanges(before, after)).toEqual([
      'Mod "ACE Core" pinned to v1.2.3',
    ])
  })

  it('reports scenario, max players, and status changes', () => {
    const after = fields(
      { status: 'active' },
      {
        scenarioId: '{59AD59368755F41A}Missions/21_GM_Eden.conf',
        maxPlayers: 64,
      },
    )
    expect(diffConfigChanges(fields(), after)).toEqual([
      'Status changed from draft to active',
      'Scenario changed to Missions/21_GM_Eden.conf',
      'Max players changed from 40 to 64',
    ])
  })

  it('collapses unreported field edits into one generic line', () => {
    const after = fields()
    ;(after.serverConfig as { bindPort: number }).bindPort = 2999
    expect(diffConfigChanges(fields(), after)).toEqual([
      'Edited server settings',
    ])
  })

  it('does not double-report mod changes as generic settings edits', () => {
    const after = fields({}, { mods: [mod('AAAAAAAAAAAAAA01', 'ACE Core')] })
    expect(diffConfigChanges(fields(), after)).toEqual(['Added mod "ACE Core"'])
  })
})
