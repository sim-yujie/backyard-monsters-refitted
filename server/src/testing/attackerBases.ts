/**
 * `ATTACKER_BASES_SQL` (`services/maproom/sight/sightService.ts`) as Postgres
 * answers it, over in-memory `AttackLogs` and `WorldMapCell` rows, for the
 * sight tests' stand-in entity managers: the cells on `worldid` of everyone
 * who has attacked `userid`, each attacker once.
 */
type Row = Record<string, unknown>;

export const attackerBasesLike = (logs: readonly Row[], cells: readonly Row[], [worldid, userid]: readonly unknown[]): Row[] => {
  const attackers = new Set(logs.filter((log) => log.defender_userid === userid).map((log) => log.attacker_userid));
  return cells.filter((cell) => cell.world === worldid && attackers.has(cell.uid)).map(({ x, y }) => ({ x, y }));
};
