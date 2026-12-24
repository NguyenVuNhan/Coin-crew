import { describe, expect, it } from 'vitest';
import { type Action, can } from '../src/permissions';
import type { Actor } from '@cc/core';

const member = (id: string, isOrganiser = false, isAdmin = false): Actor => ({
  kind: 'member',
  participantId: id,
  participantPending: false,
  isOrganiser,
  isAdmin,
});
const guest = (id: string, participantPending = false): Actor => ({
  kind: 'guest',
  participantId: id,
  participantPending,
  isOrganiser: false,
});
const viewer: Actor = {
  kind: 'viewer',
  participantId: null,
  participantPending: false,
  isOrganiser: false,
};

describe('rename_group permission', () => {
  it('rename_group permission is restricted to admins and the organiser', () => {
    const action = 'rename_group' as Action;
    expect(can(member('A', false, true), action)).toBe(true);
    expect(can(member('O', true, false), action)).toBe(true);
    expect(can(member('M', false, false), action)).toBe(false);
    expect(can(guest('G'), action)).toBe(false);
    expect(can(viewer, action)).toBe(false);
  });
});
