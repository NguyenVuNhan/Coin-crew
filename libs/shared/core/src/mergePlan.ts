export type MergeStep =
  | { kind: 'link' }
  | { kind: 'merge'; tripId: string; tripName: string; fromPid: string; intoPid: string }
  | { kind: 'ask_admin'; tripId: string; tripName: string; fromPid: string; intoPid: string }
  | { kind: 'ask_user'; tripId: string; tripName: string; tripKind: 'group' | 'direct'; guestPid: string; userId: string; needsAdmin: boolean };
export type MergeTag = 'link' | 'merge' | 'ask_admin' | 'ask_user';
export type MergeBlock =
  | { reason: 'both_signed_in' }
  | { reason: 'claim_pending'; tripName: string; byTarget: boolean }
  | { reason: 'request_pending'; tripName: string };
export type MergePlan = { ok: true; tag: MergeTag; steps: MergeStep[] } | { ok: false; block: MergeBlock };
