import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setLang } from '@cc/web-i18n';
import { tripView } from '@cc/web-shared/test/fixtures';
import { linkTokens } from '@cc/web-util/linkTokens';
import { inviteCard } from '../shareCards';

describe('inviteCard view-only (GR-1)', () => {
  const origin = 'https://api.test';

  beforeEach(() => {
    localStorage.clear();
    setLang('en');
  });

  afterEach(() => {
    localStorage.clear();
  });

  it("uses view.links.view and view-only copy when which === 'view'", () => {
    const view = tripView({ links: { group: 'gtok-secret', view: 'vtok-only' } });
    const card = inviteCard(view, origin, 'view');

    expect(card.path).toBe('j/vtok-only');
    expect(card.url).toBe('https://api.test/j/vtok-only');
    expect(card.path).not.toContain('gtok-secret');
    expect(card.url).not.toContain('gtok-secret');
    expect(card.title).toBe(`See ${view.trip.name}'s spending`);
    expect(card.description).toBe('View-only link: nothing can be changed.');
    expect(card.text).toBe(`See ${view.trip.name}'s spending on CoinCrew`);
  });

  it("never falls back to groupToken or linkTokens when which === 'view' and links is null", () => {
    const view = tripView({ links: null });
    linkTokens.set(view.trip.id, 'gtok-stored');

    const card = inviteCard(view, origin, 'view');
    expect(card.path).toBe('j/');
    expect(card.url).toBe('https://api.test/j/');
    expect(card.path).not.toContain('gtok-stored');
    expect(card.url).not.toContain('gtok-stored');
  });

  it("still uses groupToken when which === 'group' or omitted", () => {
    const view = tripView({ links: { group: 'gtok-1', view: 'vtok-1' } });
    expect(inviteCard(view, origin).path).toBe('j/gtok-1');
    expect(inviteCard(view, origin, 'group').path).toBe('j/gtok-1');
  });
});
