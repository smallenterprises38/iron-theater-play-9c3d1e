// Gameplay realism tuning (gameplay-realism-v1).
// Every gameplay number lives here so it can be tuned without touching sim logic.
// Each value carries the real-world figure it is based on and the source.
//
// MAP SCALE
// The battlefield is WORLD_SIZE = 220 scene units across, and the layout treats
// scene units as metres, so 1 scene unit = 1 m. The village fight itself spans
// roughly 150 m.
//
// RANGE COMPRESSION
// Real effective ranges run from 500 m (M4A1) to 21,000 m (M109A7 HE). A linear
// scale that keeps the Abrams at its current 64 m would put the rifleman at
// ~11 m (too short to fight in a village) and the howitzer at ~448 m (twice the
// map). Ranges therefore use a square-root compression anchored on the Abrams:
//
//     game range (m) = RANGE_SCALE * sqrt(real effective range in m)
//     RANGE_SCALE    = 64 / sqrt(3000) = 1.1685
//
// Square root keeps the real ordering, shrinks the huge artillery gap enough to
// fit the map, and leaves the tank at the engagement distance the game already
// used. Real ratios between the direct-fire weapons are compressed, not kept.
export const RANGE_SCALE = 64 / Math.sqrt(3000);

export function compressedRange(realMetres) {
  return Math.round(RANGE_SCALE * Math.sqrt(realMetres) * 10) / 10;
}

// Real effective ranges (metres) used by the compression above.
export const REAL_EFFECTIVE_RANGE_M = {
  infantry: 500,   // M4A1, 500 m point targets (reference pack 02, [W-M4])
  recon: 1800,     // 12.7 mm M2HB, 1,800 m (reference pack 04/11, [W-M2])
  ifv: 3000,       // 25 mm M242 Bushmaster, 3,000 m (reference pack 03, [W-M242])
  mbt: 3000,       // 120 mm M256, maximum effective range 3,000 m (M829 APFSDS, Wikipedia "M829")
  spg: 21000,      // 155 mm M109A7 HE, 21 km (reference pack 05, [W-M109])
};

export const UNIT_STATS = {
  infantry: {
    name: 'Rifleman',
    hp: 85,                 // unchanged; abstract durability of one rifleman
    speed: 5.4,             // unchanged; 5.4 m/s = 19.4 km/h, a running pace (real sprint ~25 km/h, compressed for the small map)
    range: compressedRange(REAL_EFFECTIVE_RANGE_M.infantry), // 26.1 m; real 500 m
    fireRate: 1.2,          // seconds between aimed shots; ~50 aimed rounds/min. Real M4A1 cyclic 700-970 rpm, but aimed semi-auto fire is far slower
    magazine: 30,           // 30-round STANAG magazine (reference pack 02)
    reloadTime: 3.0,        // seconds for a trained magazine change, roughly 3 s
    dmg: 12,                // unchanged base damage against infantry
    splash: 0,
    heavy: false,
    radius: 0.7,
    accuracy: { stationary: 0.62, moving: 0.28 }, // firing on the move is much less accurate for a rifleman
    canFireMoving: true,
  },
  recon: {
    name: 'Cougar MRAP',
    hp: 210,                // unchanged
    speed: 9.2,             // unchanged; fastest vehicle. Real Cougar top speed 105 km/h (reference pack 04)
    range: compressedRange(REAL_EFFECTIVE_RANGE_M.recon), // 49.6 m; real 1,800 m
    fireRate: 0.8,          // seconds between .50 cal bursts; real M2HB cyclic 450-600 rpm, burst fire abstracted
    magazine: 0,
    reloadTime: 0,
    dmg: 18,                // unchanged base damage against infantry
    splash: 0,
    heavy: false,
    radius: 2.5,
    accuracy: { stationary: 0.70, moving: 0.38 }, // pintle/CROWS gun, poor on the move over rough ground
    canFireMoving: true,
  },
  ifv: {
    name: 'Bradley IFV',
    hp: 340,                // unchanged
    speed: 7.4,             // unchanged. Real M2A3 64 km/h road, 40 km/h off-road (reference pack 03)
    range: compressedRange(REAL_EFFECTIVE_RANGE_M.ifv), // 64.0 m; real 3,000 m
    fireRate: 1.0,          // seconds between 25 mm bursts; real M242 cyclic 200 rpm (low) or 500 rpm (high), fired in bursts
    magazine: 0,
    reloadTime: 0,
    dmg: 26,                // unchanged base damage against infantry (HE burst)
    splash: 2.2,
    heavy: false,
    radius: 2.8,
    accuracy: { stationary: 0.78, moving: 0.55 }, // stabilised turret, can fire on the move with a moderate penalty
    canFireMoving: true,
  },
  mbt: {
    name: 'Main Battle Tank',
    hp: 560,                // unchanged; toughest unit
    speed: 6.2,             // unchanged. Real M1A2 67 km/h governed road, 40 km/h off-road (reference pack 01)
    range: compressedRange(REAL_EFFECTIVE_RANGE_M.mbt), // 64.0 m; real 3,000 m
    fireRate: 7.5,          // seconds per 120 mm round; a trained loader sustains about 6-8 rounds/min (was 2.8 s, ~21 rpm)
    magazine: 0,
    reloadTime: 0,
    dmg: 95,                // unchanged base damage
    splash: 4.2,
    heavy: true,
    radius: 3.3,
    accuracy: { stationary: 0.85, moving: 0.68 }, // stabilised gun and fire control; Abrams is designed to fire accurately on the move
    canFireMoving: true,
  },
  spg: {
    name: '155mm Howitzer',
    hp: 280,                // unchanged. Real M109A7 has thin aluminium armour (reference pack 05)
    speed: 5.0,             // unchanged; slowest vehicle. Real M109A7 top speed 61 km/h (reference pack 05)
    range: compressedRange(REAL_EFFECTIVE_RANGE_M.spg), // 169.3 m; real 21 km. Covers the whole 220 m map from the rear line
    minRange: 22,           // deliberate gameplay floor: indirect fire cannot drop shells right next to itself (real minimum range is a few hundred metres)
    fireRate: 15.0,         // 4 rounds/min, the real M109 maximum for 3 minutes (reference pack 05). Sustained real rate is 1 round/min
    magazine: 0,
    reloadTime: 0,
    dmg: 130,               // unchanged base damage
    splash: 8.5,            // unchanged; a real 155 mm lethal radius is tens of metres, kept small so one shell does not clear the village
    heavy: true,
    radius: 3.3,
    accuracy: { stationary: 0.70, moving: 0 }, // indirect fire from a halt only
    canFireMoving: false,   // real self-propelled howitzers stop and lay the gun before firing
  },
};

// Damage multiplier by attacker kind -> target kind.
// 0 means the weapon cannot meaningfully harm that target.
export const DAMAGE_VS = {
  // 5.56 mm rifle: lethal to infantry, cannot penetrate armoured vehicles.
  infantry: { infantry: 1.0, recon: 0.0, ifv: 0.0, mbt: 0.0, spg: 0.0 },
  // 12.7 mm M2: kills infantry; Cougar is protected against .50 BMG (STANAG 4569 level 3),
  // Bradley base armour stops 14.5 mm all round, Abrams is immune, M109 aluminium can be holed at close range.
  recon:    { infantry: 1.0, recon: 0.25, ifv: 0.12, mbt: 0.0, spg: 0.45 },
  // 25 mm M242: strong against light vehicles and other IFVs; APDS can hurt an Abrams only from the sides/rear,
  // so the frontal case is represented by a small multiplier.
  ifv:      { infantry: 1.0, recon: 1.2, ifv: 1.0, mbt: 0.10, spg: 1.2 },
  // 120 mm tank gun: kills every vehicle on the field.
  mbt:      { infantry: 0.8, recon: 1.3, ifv: 1.3, mbt: 1.0, spg: 1.4 },
  // 155 mm HE: devastating to infantry and light vehicles through blast and fragments;
  // a direct or near hit can mission-kill a tank (tracks, optics, roof) but rarely destroys frontal armour.
  spg:      { infantry: 1.3, recon: 1.0, ifv: 0.9, mbt: 0.45, spg: 1.0 },
};

export const COMBAT = {
  movingSpeedThreshold: 0.6,   // m/s; below this a unit counts as stationary for accuracy
  rangeAccuracyFalloff: 0.35,  // hit chance at maximum range is (1 - 0.35) of the close-range value
  directFireJitter: [0.85, 1.15], // existing random spread on the interval between shots
  splashHitScatter: 1.25,      // metres, existing scatter of a shell that lands on target (+/-1.25)
  splashMissScatter: 7.0,      // metres, scatter of a missed shell; usually outside the lethal splash of the target
  acquisitionFactor: 1.15,     // existing: units notice enemies slightly beyond weapon range
};

// Commander "arty" fire mission (HUD order), separate from the on-map howitzer.
export const FIRE_MISSION = {
  cooldown: 45,        // seconds; was 14. A battery fire mission plus re-lay takes well over the old 14 s
  shells: 4,           // unchanged
  firstDelayMs: 450,   // unchanged flight delay
  intervalMs: 380,     // unchanged spacing between shells
  scatter: 7,          // unchanged (+/-7 m)
  dmg: 115,            // unchanged base damage
  splash: 9.0,         // unchanged
  vfxScale: 1.55,      // unchanged
  source: 'spg',       // damage uses the 155 mm HE row of DAMAGE_VS
};

export function damageMultiplier(attackerKind, targetKind) {
  const row = DAMAGE_VS[attackerKind];
  if (!row) return 1;
  const m = row[targetKind];
  return m === undefined ? 1 : m;
}
