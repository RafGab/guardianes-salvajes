/* ======================================================================
   MEDALLA SECRETA: una por mundo, sobre un trono de roca (campfire_rt.js).
   Camp Fire (cueva tras la cascada) y Lava (borde del cráter) la definen en su escenario; Roca, junto a su
   trono grande (nuevos3d.js). El resto usan estos escondites: sitios llanos, alcanzables y apartados del inicio.
   ====================================================================== */
const HIDDEN = {
  sandstorm: [80, -16], quake: [-60, -52], hurricane: [91.6, -97], flood: [40, -52], ice: [-28, -92], extreme: [-92, -20],
};

export function medalsFor(levelId, world, player) {
  if (world.sc.medals && world.sc.medals.length) return world.sc.medals;
  const p = HIDDEN[levelId];
  if (!p) return [];
  const [x, z] = p;
  return [{ x, y: player.floorY(x, z, 60) + 1.5, z, kind: 'medal', secret: levelId, solid: true }];
}
