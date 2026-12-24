import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderAt } from '@cc/web-shared/test/render';
import { fakePlatform } from '@cc/web-shared/test/fakePlatform';
import { tripView } from '@cc/web-shared/test/fixtures';
import type { ShareCard } from '@cc/web-platform';
import { InviteSheet } from '../InviteSheet';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('InviteSheet view-only share (GR-1)', () => {
  it('zmp: sharing the view-only link uses links.view and never links.group', async () => {
    const fake = fakePlatform({ kind: 'zmp', apiBase: 'https://api.test' });
    const view = tripView({ links: { group: 'gtok-edit', view: 'vtok-read' } });

    renderAt(<InviteSheet view={view} open onClose={() => {}} />, { platform: fake });

    const sheet = await screen.findByRole('dialog', { name: 'Invite' });
    const viewFieldset = within(sheet).getByRole('group', { name: 'View-only link' });
    await userEvent.click(within(viewFieldset).getByRole('button', { name: 'Share' }));

    expect(fake.calls.share).toHaveLength(1);
    const card = fake.calls.share[0]![0] as ShareCard;
    expect(card.path).toBe('j/vtok-read');
    expect(card.url).toBe('https://api.test/j/vtok-read');
    expect(card.path).not.toContain('gtok-edit');
    expect(card.url).not.toContain('gtok-edit');
    expect(card.title).toBe(`See ${view.trip.name}'s spending`);
    expect(card.description).toBe('View-only link: nothing can be changed.');
    expect(card.text).toBe(`See ${view.trip.name}'s spending on CoinCrew`);
  });

  it('zmp: sharing the group link still uses links.group', async () => {
    const fake = fakePlatform({ kind: 'zmp', apiBase: 'https://api.test' });
    const view = tripView({ links: { group: 'gtok-edit', view: 'vtok-read' } });

    renderAt(<InviteSheet view={view} open onClose={() => {}} />, { platform: fake });

    const sheet = await screen.findByRole('dialog', { name: 'Invite' });
    const groupFieldset = within(sheet).getByRole('group', { name: 'Group link' });
    await userEvent.click(within(groupFieldset).getByRole('button', { name: 'Share' }));

    expect(fake.calls.share).toHaveLength(1);
    const card = fake.calls.share[0]![0] as ShareCard;
    expect(card.path).toBe('j/gtok-edit');
    expect(card.url).toBe('https://api.test/j/gtok-edit');
  });

  it('web: navigator.share uses the view-only url for the view-only row and group url for the group row', async () => {
    const navShare = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, share: navShare });

    const webPlatform = fakePlatform({ kind: 'web', apiBase: 'https://api.test' });
    const view = tripView({ links: { group: 'gtok-edit', view: 'vtok-read' } });

    renderAt(<InviteSheet view={view} open onClose={() => {}} />, { platform: webPlatform });

    const sheet = await screen.findByRole('dialog', { name: 'Invite' });

    const viewFieldset = within(sheet).getByRole('group', { name: 'View-only link' });
    await userEvent.click(within(viewFieldset).getByRole('button', { name: 'Share' }));
    expect(navShare).toHaveBeenCalledTimes(1);
    expect(navShare.mock.calls[0]![0].url).toContain('/j/vtok-read');
    expect(navShare.mock.calls[0]![0].url).not.toContain('gtok-edit');
    expect(navShare.mock.calls[0]![0].text).toBe(`See ${view.trip.name}'s spending on CoinCrew`);

    const groupFieldset = within(sheet).getByRole('group', { name: 'Group link' });
    await userEvent.click(within(groupFieldset).getByRole('button', { name: 'Share' }));
    expect(navShare).toHaveBeenCalledTimes(2);
    expect(navShare.mock.calls[1]![0].url).toContain('/j/gtok-edit');
    expect(navShare.mock.calls[1]![0].text).toContain('Join');
  });
});
