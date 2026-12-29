/** Names one case: `report-12` (a bug report from the game) or `ticket-1234567890` (a Discord ticket). */
export type CaseRef = { readonly kind: "report"; readonly id: number } | { readonly kind: "ticket"; readonly id: string };

export const keyOf = (ref: CaseRef): string => `${ref.kind}-${ref.id}`;

export const parseKey = (raw: unknown): CaseRef | null => {
  if (typeof raw !== "string") return null;
  const [, report, ticket] = /^(?:report-([1-9]\d{0,14})|ticket-(\d{5,25}))$/.exec(raw) ?? [];
  if (report) return { kind: "report", id: Number(report) };
  return ticket ? { kind: "ticket", id: ticket } : null;
};
