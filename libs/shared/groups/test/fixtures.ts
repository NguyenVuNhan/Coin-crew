const eq = (ids: string[], each: number) => ids.map((participantId) => ({ participantId, amount: each }));

/** Mockup trip: Minh, An, Bình, Chi (docs/superpowers/mockups/v1-flow.html). The API's full set is in libs/api/domain/test. */
export const X = [
  { id: 'E1', payerId: 'M', amount: 3200000, status: 'approved' as const, createdById: 'M', shares: eq(['M', 'A', 'B', 'C'], 800000) },
];
