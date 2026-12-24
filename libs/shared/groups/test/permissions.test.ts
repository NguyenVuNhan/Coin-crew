import { describe, it, expect } from 'vitest';
import {
  type Action,
  type ActionContext,
  arrivedOutcome,
  can,
  canConfirmPayment,
  notArrivedOutcome,
} from '../src/permissions';
import { type Actor, canRevisePayment, initialExpenseStatus, statusForNewPayment } from '@cc/core';

const member = (id: string, isOrganiser = false, isAdmin = false): Actor => ({ kind: 'member', participantId: id, participantPending: false, isOrganiser, isAdmin });
const guest = (id: string, participantPending = false): Actor => ({ kind: 'guest', participantId: id, participantPending, isOrganiser: false });
const viewer: Actor = { kind: 'viewer', participantId: null, participantPending: false, isOrganiser: false };

const M = member('M');
const ADM = member('A', false, true);
const ORG = member('O', true);
const G = guest('G');
const GP = guest('GP', true);

type Row = [string, Actor, Action, ActionContext | undefined, boolean];
const rows: Row[] = [
  ['member view', M, 'view', undefined, true],
  ['guest view', G, 'view', undefined, true],
  ['pending view', GP, 'view', undefined, true],
  ['viewer view', viewer, 'view', undefined, true],
  ['member add', M, 'add_expense', undefined, true],
  ['guest add', G, 'add_expense', undefined, true],
  ['pending add', GP, 'add_expense', undefined, true],
  ['viewer add', viewer, 'add_expense', undefined, false],
];
for (const action of ['edit_expense', 'delete_expense'] as const) {
  rows.push(
    [`member ${action} of someone else, approved`, M, action, { expenseCreatedById: 'X', expenseStatus: 'approved' }, false],
    [`member ${action} own approved`, M, action, { expenseCreatedById: 'M', expenseStatus: 'approved' }, true],
    [`member ${action} own pending`, M, action, { expenseCreatedById: 'M', expenseStatus: 'pending' }, true],
    [`guest ${action} own pending`, G, action, { expenseCreatedById: 'G', expenseStatus: 'pending' }, true],
    [`guest ${action} own approved`, G, action, { expenseCreatedById: 'G', expenseStatus: 'approved' }, false],
    [`guest ${action} of someone else, pending`, G, action, { expenseCreatedById: 'X', expenseStatus: 'pending' }, false],
    [`pending ${action} own pending`, GP, action, { expenseCreatedById: 'GP', expenseStatus: 'pending' }, true],
    [`viewer ${action}`, viewer, action, { expenseCreatedById: 'X', expenseStatus: 'pending' }, false],
  );
}
// Admin-only member actions: non-admin member gets false; admin and organiser get true
for (const action of ['approve', 'merge', 'remove_person', 'regenerate_links', 'set_fewest', 'manage_bank', 'add_person', 'promote_admin'] as const) {
  rows.push(
    [`non-admin member ${action}`, M, action as Action, undefined, false],
    [`admin member ${action}`, ADM, action as Action, undefined, true],
    [`organiser ${action}`, ORG, action as Action, undefined, true],
    [`guest ${action}`, G, action as Action, undefined, false],
    [`pending ${action}`, GP, action as Action, undefined, false],
    [`viewer ${action}`, viewer, action as Action, undefined, false],
  );
}
// approve_expense and disable: allowed for admins, or members involved in the expense
for (const action of ['approve_expense', 'disable'] as const) {
  rows.push(
    [`non-admin member ${action} without involvement`, M, action as Action, undefined, false],
    [`non-admin member ${action} with involvement`, M, action as Action, { expenseInvolved: true }, true],
    [`admin member ${action} without involvement`, ADM, action as Action, undefined, true],
    [`organiser ${action} without involvement`, ORG, action as Action, undefined, true],
    [`guest ${action} with involvement`, G, action as Action, { expenseInvolved: true }, false],
    [`viewer ${action} with involvement`, viewer, action as Action, { expenseInvolved: true }, false],
  );
}
rows.push(
  ['organiser archive', ORG, 'archive', undefined, true],
  ['member archive', M, 'archive', undefined, false],
  ['guest archive', G, 'archive', undefined, false],
  ['organiser unarchive', ORG, 'unarchive', undefined, true],
  ['admin member unarchive', ADM, 'unarchive', undefined, false],
  ['member unarchive', M, 'unarchive', undefined, false],
  ['guest unarchive', G, 'unarchive', undefined, false],
  ['viewer unarchive', viewer, 'unarchive', undefined, false],
  ['organiser delete_group', ORG, 'delete_group', undefined, true],
  ['admin member delete_group', ADM, 'delete_group', undefined, false],
  ['member delete_group', M, 'delete_group', undefined, false],
  ['guest delete_group', G, 'delete_group', undefined, false],
  ['viewer delete_group', viewer, 'delete_group', undefined, false],
  ['organiser cancel_delete_group', ORG, 'cancel_delete_group', undefined, true],
  ['admin member cancel_delete_group', ADM, 'cancel_delete_group', undefined, false],
  ['member cancel_delete_group', M, 'cancel_delete_group', undefined, false],
  ['guest cancel_delete_group', G, 'cancel_delete_group', undefined, false],
  ['viewer cancel_delete_group', viewer, 'cancel_delete_group', undefined, false],
  ['organiser demote_admin', ORG, 'demote_admin', undefined, true],
  ['admin member demote_admin', ADM, 'demote_admin', undefined, false],
  ['non-admin member demote_admin', M, 'demote_admin', undefined, false],
  ['guest demote_admin', G, 'demote_admin', undefined, false],
  ['member own bank', M, 'set_own_bank', undefined, true],
  ['guest own bank', G, 'set_own_bank', undefined, true],
  ['guest replaces own bank while it waits', G, 'set_own_bank', { bankApproved: false }, true],
  ['guest changes own approved bank', G, 'set_own_bank', { bankApproved: true }, false],
  ['member changes own approved bank', M, 'set_own_bank', { bankApproved: true }, true],
  ['pending own bank', GP, 'set_own_bank', undefined, false],
  ['viewer own bank', viewer, 'set_own_bank', undefined, false],
  ['member records as payer', M, 'record_payment', { paymentFromId: 'M', paymentToId: 'G' }, true],
  ['member records as receiver', M, 'record_payment', { paymentFromId: 'G', paymentToId: 'M' }, true],
  ['guest records as payer', G, 'record_payment', { paymentFromId: 'G', paymentToId: 'M' }, true],
  ['guest not a party', G, 'record_payment', { paymentFromId: 'A', paymentToId: 'M' }, false],
  ['member not a party', M, 'record_payment', { paymentFromId: 'A', paymentToId: 'B' }, false],
  ['pending records', GP, 'record_payment', { paymentFromId: 'GP', paymentToId: 'M' }, false],
  ['viewer records', viewer, 'record_payment', { paymentFromId: 'A', paymentToId: 'M' }, false],
  ['member views bank when owing', M, 'view_bank', { owesTo: true }, true],
  ['guest views bank when owing', G, 'view_bank', { owesTo: true }, true],
  ['guest views bank when not owing', G, 'view_bank', { owesTo: false }, false],
  ['pending views bank', GP, 'view_bank', { owesTo: true }, false],
  ['viewer views bank', viewer, 'view_bank', { owesTo: true }, false],
  ['guest views bank of expense payer', G, 'view_bank', { owesTo: false, isExpensePayer: true }, true],
  ['viewer cannot view bank of expense payer', viewer, 'view_bank', { owesTo: false, isExpensePayer: true }, false],
);

describe('can', () => {
  it.each(rows)('%s', (_name, actor, action, ctx, expected) => expect(can(actor, action, ctx)).toBe(expected));
});

describe('initialExpenseStatus', () => {
  it('members count straight away, guests wait', () => {
    expect(initialExpenseStatus(M)).toBe('approved');
    expect(initialExpenseStatus(G)).toBe('pending');
    expect(initialExpenseStatus(GP)).toBe('pending');
  });
});

describe('statusForNewPayment', () => {
  const s = (actorId: string, fromId: string, toId: string, receiverIsMember: boolean, payerIsMember = false) =>
    statusForNewPayment({ actorId, fromId, toId, receiverIsMember, payerIsMember });
  it('guest → member, payer records', () => expect(s('C', 'C', 'M', true)).toBe('says_paid'));
  it('member marks received', () => expect(s('M', 'C', 'M', true)).toBe('confirmed'));
  it('member → guest, payer records', () => expect(s('M', 'M', 'C', false)).toBe('confirmed'));
  it('receiving guest marks received', () => expect(s('C', 'M', 'C', false)).toBe('confirmed'));
  it('guest → guest, payer records', () => expect(s('A', 'A', 'C', false)).toBe('confirmed'));
  it('guest → guest, receiver records', () => expect(s('C', 'A', 'C', false)).toBe('confirmed'));
  it('member → member, payer records: counts straight away', () => expect(s('M', 'M', 'N', true, true)).toBe('confirmed'));
  it('member → member, receiver records', () => expect(s('N', 'M', 'N', true, true)).toBe('confirmed'));
  it('third party', () => expect(s('B', 'A', 'M', true)).toBe('forbidden'));
});

describe('canConfirmPayment', () => {
  it('receiving member, says_paid', () => expect(canConfirmPayment(member('M'), { toId: 'M', status: 'says_paid' }, true)).toBe(true));
  it('already confirmed', () => expect(canConfirmPayment(member('M'), { toId: 'M', status: 'confirmed' }, true)).toBe(false));
  it('member who is not the receiver', () => expect(canConfirmPayment(member('N'), { toId: 'M', status: 'says_paid' }, true)).toBe(false));
  it('guest receiver never confirms', () => expect(canConfirmPayment(guest('C'), { toId: 'C', status: 'says_paid' }, false)).toBe(false));
});

describe('notArrivedOutcome', () => {
  it('member receiver rejects says_paid', () => expect(notArrivedOutcome(member('M'), { toId: 'M', status: 'says_paid' }, true)).toBe('reject'));
  it('guest receiver flags confirmed', () => expect(notArrivedOutcome(guest('C'), { toId: 'C', status: 'confirmed' }, false)).toBe('flag'));
  it('not the receiver', () => expect(notArrivedOutcome(guest('A'), { toId: 'C', status: 'confirmed' }, false)).toBe('forbidden'));
  it('member receiver on confirmed', () => expect(notArrivedOutcome(member('M'), { toId: 'M', status: 'confirmed' }, true)).toBe('forbidden'));
  it('viewer', () => expect(notArrivedOutcome(viewer, { toId: 'C', status: 'confirmed' }, false)).toBe('forbidden'));
});

describe('arrivedOutcome', () => {
  it('member receiver counts a payment they said did not arrive', () => expect(arrivedOutcome(member('M'), { toId: 'M', status: 'rejected', notArrived: false }, true)).toBe('confirm'));
  it('guest receiver clears their own report', () => expect(arrivedOutcome(guest('C'), { toId: 'C', status: 'confirmed', notArrived: true }, false)).toBe('clear'));
  it('guest receiver with nothing reported', () => expect(arrivedOutcome(guest('C'), { toId: 'C', status: 'confirmed', notArrived: false }, false)).toBe('forbidden'));
  it('member receiver on a payment still waiting', () => expect(arrivedOutcome(member('M'), { toId: 'M', status: 'says_paid', notArrived: false }, true)).toBe('forbidden'));
  it('another member', () => expect(arrivedOutcome(member('N'), { toId: 'M', status: 'rejected', notArrived: false }, true)).toBe('forbidden'));
  it("a member on a guest's report", () => expect(arrivedOutcome(member('M'), { toId: 'C', status: 'confirmed', notArrived: true }, false)).toBe('forbidden'));
  it('the payer', () => expect(arrivedOutcome(guest('C'), { toId: 'M', status: 'rejected', notArrived: false }, true)).toBe('forbidden'));
  it('viewer', () => expect(arrivedOutcome(viewer, { toId: 'C', status: 'confirmed', notArrived: true }, false)).toBe('forbidden'));
});

describe('canRevisePayment', () => {
  it('canRevisePayment: only the member receiver who confirmed it', () => {
    const nhan = { kind: 'member', participantId: 'nhan', participantPending: false, isOrganiser: false } as const;
    expect(canRevisePayment(nhan, { toId: 'nhan', status: 'confirmed', confirmedById: 'nhan' }, true)).toBe(true);
    expect(canRevisePayment(nhan, { toId: 'nhan', status: 'confirmed', confirmedById: 'lan' }, true)).toBe(false);
    expect(canRevisePayment(nhan, { toId: 'nhan', status: 'says_paid', confirmedById: null }, true)).toBe(false);
    expect(canRevisePayment({ ...nhan, kind: 'guest' }, { toId: 'nhan', status: 'confirmed', confirmedById: 'nhan' }, false)).toBe(false);
  });
});

describe('canConfirmPayment — claim payment to a guest', () => {
  const admin = { kind: 'member' as const, participantId: 'M', participantPending: false, isOrganiser: false, isAdmin: true };
  const plain = { ...admin, isAdmin: false };
  it('an admin confirms it', () => expect(canConfirmPayment(admin, { toId: 'G', status: 'says_paid', claimPending: true }, false)).toBe(true));
  it('a non-admin member cannot', () => expect(canConfirmPayment(plain, { toId: 'G', status: 'says_paid', claimPending: true }, false)).toBe(false));
  it('an admin cannot confirm an ordinary payment to a guest', () => expect(canConfirmPayment(admin, { toId: 'G', status: 'says_paid' }, false)).toBe(false));
  it('an admin cannot confirm a claim payment to another member', () => expect(canConfirmPayment(admin, { toId: 'X', status: 'says_paid', claimPending: true }, true)).toBe(false));
});
