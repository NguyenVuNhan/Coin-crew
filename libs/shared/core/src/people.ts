
export type PersonKey = `u:${string}` | `p:${string}`; // user id, or personal-ledger / unlinked guest participant id

export interface PersonItem {
  tripId: string;
  tripName: string;
  kind: 'group' | 'direct';
  amount: number;
  oldestOpenAt: string;
  /** The caller's participant id in this trip (set by the API, not by pairItems). */
  ownerPid?: string;
  /** The person's participant id in this trip (set by the API, not by pairItems). */
  otherPid?: string;
}
