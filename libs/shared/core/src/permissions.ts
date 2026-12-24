import type { PaymentStatus } from './balances';

export type ActorKind = 'member' | 'guest' | 'viewer';
export interface Actor { kind: ActorKind; participantId: string | null; participantPending: boolean; isOrganiser: boolean; isAdmin?: boolean }

export function initialExpenseStatus(actor: Actor): 'approved' | 'pending' {
  return actor.kind === 'member' ? 'approved' : 'pending';
}

// A guest's payment into a member's account only counts once that member records or confirms it; a member's own record counts straight away (spec §9.4).
export function statusForNewPayment(a: { actorId: string; fromId: string; toId: string; receiverIsMember: boolean; payerIsMember: boolean }): 'says_paid' | 'confirmed' | 'forbidden' {
  if (a.actorId !== a.fromId && a.actorId !== a.toId) return 'forbidden';
  return a.receiverIsMember && a.actorId !== a.toId && !a.payerIsMember ? 'says_paid' : 'confirmed';
}

export function canRevisePayment(
  actor: Actor,
  p: { toId: string; status: PaymentStatus; confirmedById?: string | null },
  receiverIsMember: boolean,
): boolean {
  return (
    actor.kind === 'member' &&
    receiverIsMember &&
    actor.participantId !== null &&
    actor.participantId === p.toId &&
    p.status === 'confirmed' &&
    p.confirmedById === actor.participantId
  );
}
