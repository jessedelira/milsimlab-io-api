// Official Reforger scenarios shipped by Bohemia (as of 1.6.0).
// Mirrors milsimlab-io-web/src/data/vanilla-scenarios.ts — keep in sync.
// Used to resolve BattleMetrics' human-readable scenarioName back to the
// real scenarioId a serverconfig needs.

export interface VanillaScenario {
  name: string
  gameId: string
}

// Servers that don't override the mission header report the scenario as a
// Bohemia string-table key (e.g. '#AR-Campaign_ScenarioName_Everon') instead
// of a display name. Observed in the wild via BattleMetrics sampling —
// these keys are stable identifiers, so map them straight to scenarioIds.
export const VANILLA_SCENARIO_LOC_KEYS: Record<string, string> = {
  '#ar-campaign_scenarioname_everon':
    '{ECC61978EDCC2B5A}Missions/23_Campaign.conf',
  '#ar-campaign_scenarioname_arland':
    '{C41618FD18E9D714}Missions/23_Campaign_Arland.conf',
  '#ar-campaign_scenarioname_northcentral':
    '{C700DB41F0C546E1}Missions/23_Campaign_NorthCentral.conf',
  '#ar-campaign_smallscenarioname_northcentral':
    '{C700DB41F0C546E1}Missions/23_Campaign_NorthCentral.conf',
  '#ar-campaign_scenarioname_swcoast':
    '{28802845ADA64D52}Missions/23_Campaign_SWCoast.conf',
  '#ar-campaign_smallscenarioname_swcoast':
    '{28802845ADA64D52}Missions/23_Campaign_SWCoast.conf',
  '#ar-campaign_scenarioname_western':
    '{94992A3D7CE4FF8A}Missions/23_Campaign_Western.conf',
  '#ar-campaign_smallscenarioname_western':
    '{94992A3D7CE4FF8A}Missions/23_Campaign_Western.conf',
  '#ar-campaign_scenarioname_montignac':
    '{FDE33AFE2ED7875B}Missions/23_Campaign_Montignac.conf',
  '#ar-campaign_smallscenarioname_montignac':
    '{FDE33AFE2ED7875B}Missions/23_Campaign_Montignac.conf',
  '#ar-campaign_hqc_scenarioname_everon':
    '{0220741028718E7F}Missions/23_Campaign_HQC_Everon.conf',
  '#ar-campaign_hqc_scenarioname_arland':
    '{68D1240A11492545}Missions/23_Campaign_HQC_Arland.conf',
  '#ar-campaign_hqc_scenarioname_cain':
    '{BB5345C22DD2B655}Missions/23_Campaign_HQC_Cain.conf',
  '#ar-editor_mission_gm_eden_name':
    '{59AD59368755F41A}Missions/21_GM_Eden.conf',
  '#ar-editor_mission_gm_arland_name':
    '{2BBBE828037C6F4B}Missions/22_GM_Arland.conf',
  '#ar-editor_mission_gm_kolguyev_name':
    '{F45C6C15D31252E6}Missions/27_GM_Cain.conf',
  '#ar-combatscenarioeveron_name':
    '{DFAC5FABD11F2390}Missions/26_CombatOpsEveron.conf',
  '#ar-combatscenario_name': '{DAA03C6E6099D50F}Missions/24_CombatOps.conf',
  '#ar-combatscenarioarland_name':
    '{DAA03C6E6099D50F}Missions/24_CombatOps.conf',
  '#ar-cok_name': '{CB347F2F10065C9C}Missions/CombatOpsCain.conf',
}

export const VANILLA_SCENARIOS: VanillaScenario[] = [
  {
    name: 'Conflict - Everon',
    gameId: '{ECC61978EDCC2B5A}Missions/23_Campaign.conf',
  },
  { name: 'Training', gameId: '{002AF7323E0129AF}Missions/Tutorial.conf' },
  {
    name: 'Game Master - Everon',
    gameId: '{59AD59368755F41A}Missions/21_GM_Eden.conf',
  },
  {
    name: 'Game Master - Arland',
    gameId: '{2BBBE828037C6F4B}Missions/22_GM_Arland.conf',
  },
  {
    name: 'Game Master - Kolguyev',
    gameId: '{F45C6C15D31252E6}Missions/27_GM_Cain.conf',
  },
  {
    name: 'Conflict - Northern Everon',
    gameId: '{C700DB41F0C546E1}Missions/23_Campaign_NorthCentral.conf',
  },
  {
    name: 'Conflict - Southern Everon',
    gameId: '{28802845ADA64D52}Missions/23_Campaign_SWCoast.conf',
  },
  {
    name: 'Conflict - Western Everon',
    gameId: '{94992A3D7CE4FF8A}Missions/23_Campaign_Western.conf',
  },
  {
    name: 'Conflict - Montignac',
    gameId: '{FDE33AFE2ED7875B}Missions/23_Campaign_Montignac.conf',
  },
  {
    name: 'Combat Ops - Arland',
    gameId: '{DAA03C6E6099D50F}Missions/24_CombatOps.conf',
  },
  {
    name: 'Conflict - Arland',
    gameId: '{C41618FD18E9D714}Missions/23_Campaign_Arland.conf',
  },
  {
    name: 'Combat Ops - Everon',
    gameId: '{DFAC5FABD11F2390}Missions/26_CombatOpsEveron.conf',
  },
  {
    name: 'Capture & Hold - Briars',
    gameId: '{3F2E005F43DBD2F8}Missions/CAH_Briars_Coast.conf',
  },
  {
    name: 'Capture & Hold - Montfort Castle',
    gameId: '{F1A1BEA67132113E}Missions/CAH_Castle.conf',
  },
  {
    name: 'Capture & Hold - Concrete Plant',
    gameId: '{589945FB9FA7B97D}Missions/CAH_Concrete_Plant.conf',
  },
  {
    name: 'Capture & Hold - Almara Factory',
    gameId: '{9405201CBD22A30C}Missions/CAH_Factory.conf',
  },
  {
    name: "Capture & Hold - Simon's Wood",
    gameId: '{1CD06B409C6FAE56}Missions/CAH_Forest.conf',
  },
  {
    name: 'Capture & Hold - Le Moule',
    gameId: '{7C491B1FCC0FF0E1}Missions/CAH_LeMoule.conf',
  },
  {
    name: 'Capture & Hold - Camp Blake',
    gameId: '{6EA2E454519E5869}Missions/CAH_Military_Base.conf',
  },
  {
    name: 'Capture & Hold - Morton',
    gameId: '{2B4183DF23E88249}Missions/CAH_Morton.conf',
  },
  {
    name: 'Elimination',
    gameId: '{C47A1A6245A13B26}Missions/SP01_ReginaV2.conf',
  },
  {
    name: 'Air Support',
    gameId: '{0648CDB32D6B02B3}Missions/SP02_AirSupport.conf',
  },
  {
    name: 'Conflict: HQ Commander - Everon',
    gameId: '{0220741028718E7F}Missions/23_Campaign_HQC_Everon.conf',
  },
  {
    name: 'Conflict: HQ Commander - Arland',
    gameId: '{68D1240A11492545}Missions/23_Campaign_HQC_Arland.conf',
  },
  {
    name: 'Conflict: HQ Commander - Kolguyev',
    gameId: '{BB5345C22DD2B655}Missions/23_Campaign_HQC_Cain.conf',
  },
  {
    name: 'Operation Omega 01: Over The Hills And Far Away',
    gameId: '{10B8582BAD9F7040}Missions/Scenario01_Intro.conf',
  },
  {
    name: 'Operation Omega 02: Radio Check',
    gameId: '{1D76AF6DC4DF0577}Missions/Scenario02_Steal.conf',
  },
  {
    name: 'Operation Omega 03: Light In The Dark',
    gameId: '{D1647575BCEA5A05}Missions/Scenario03_Villa.conf',
  },
  {
    name: 'Operation Omega 04: Red Silence',
    gameId: '{6D224A109B973DD8}Missions/Scenario04_Sabotage.conf',
  },
  {
    name: 'Operation Omega 05: Cliffhanger',
    gameId: '{FA2AB0181129CB16}Missions/Scenario05_Hill.conf',
  },
  {
    name: 'Combat Ops - Kolguyev',
    gameId: '{CB347F2F10065C9C}Missions/CombatOpsCain.conf',
  },
]
