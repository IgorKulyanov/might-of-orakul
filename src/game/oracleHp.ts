/**
 * Лечение оракула в бою.
 * Стартовый максимум задаёт уровень, но хил сверх него поднимает и текущее HP, и потолок.
 */
export function healOracle(
  side: { hp: number; maxHp: number },
  amount: number,
): number {
  const n = Math.max(0, Math.floor(Number(amount) || 0));
  if (n <= 0) return 0;
  const before = side.hp;
  side.hp += n;
  if (side.hp > side.maxHp) side.maxHp = side.hp;
  return side.hp - before;
}
