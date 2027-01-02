import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, screen } from '@testing-library/react';
import { setLang } from '@cc/web-i18n';
import { ToUpdateRow } from '@cc/web-capture/components/ToUpdateRow';
import { mockApi, renderAt } from '../../test/render';
import { Privacy } from '../Privacy';

const me = (pictureImport?: string) => ({ user: { id: 'u1', consentAt: '2026-01-01' }, personalArea: true, pictureImport });
const items = (n: number) => ({ items: Array.from({ length: n }, (_, i) => ({ transactionId: `t${i}` })) });

function show(routes: Record<string, unknown>) {
  const api = mockApi(routes);
  renderAt(<ToUpdateRow />, { route: '/trips' });
  return api;
}
const asked = (api: ReturnType<typeof mockApi>) => api.calls.filter((c) => c.path === '/api/me/personal/to-update');

afterEach(() => vi.unstubAllGlobals());

describe('the "Other, to update" row', () => {
  it('counts the open entries and leads to the list', async () => {
    show({ 'GET /api/me': me('on'), 'GET /api/me/personal/to-update': items(3) });
    expect(await screen.findByRole('link', { name: 'Other, to update · 3' })).toHaveAttribute('href', '/import/to-update');
  });

  it.each([
    ['nothing is open', items(0)],
    ['it cannot be loaded', () => new Response('{}', { status: 500 })],
    ['it is still loading', () => new Promise<Response>(() => {})],
  ])('shows nothing when %s', async (_name, answer) => {
    const api = show({ 'GET /api/me': me('on'), 'GET /api/me/personal/to-update': answer });
    await vi.waitFor(() => expect(asked(api)).toHaveLength(1));
    await act(async () => {});
    expect(screen.queryByTestId('to-update-row')).toBeNull();
  });

  it('asks nothing without the switch', async () => {
    const api = show({ 'GET /api/me': me() });
    await vi.waitFor(() => expect(api.calls.some((c) => c.path === '/api/me')).toBe(true));
    await act(async () => {});
    expect(asked(api)).toHaveLength(0);
  });
});

describe('the privacy notice', () => {
  it('says how bank checks are kept, in both languages', () => {
    mockApi({});
    renderAt(<Privacy />, { route: '/privacy' });
    const text = () => screen.getByTestId('privacy-pictures').textContent!;
    for (const part of ['Checking against your bank.', 'on its own server', 'within 90 days', 'stay on your list without', 'delete one check or all']) {
      expect(text()).toContain(part);
    }
    act(() => setLang('vi'));
    for (const part of ['Đối chiếu với ngân hàng.', 'trên máy chủ của mình', 'trong vòng 90 ngày', 'vẫn còn trong danh sách', 'xóa ngay từng lần hoặc tất cả']) {
      expect(text()).toContain(part);
    }
  });

  it('speaks only of pictures, and says a card payment keeps its shop name, in both languages', () => {
    mockApi({});
    renderAt(<Privacy />, { route: '/privacy' });
    const text = () => screen.getByTestId('privacy-pictures').textContent!;
    act(() => setLang('en'));
    expect(text()).toContain('Pictures you choose are read on your device');
    expect(text()).not.toContain('video');
    expect(text()).toContain('without the bank\'s words. The shop name of a card payment stays as the name of that entry in your book.');
    act(() => setLang('vi'));
    expect(text()).toContain('Ảnh bạn chọn được đọc ngay trên máy');
    expect(text()).not.toContain('video');
    expect(text()).toContain('không còn nội dung ngân hàng ghi. Tên cửa hàng của khoản quẹt thẻ vẫn là tên của khoản đó trong sổ của bạn.');
  });
});
