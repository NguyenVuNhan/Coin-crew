import { describe, it, expect, afterEach, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { ConsentSheet } from '../capture/ConsentSheet';

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderSheet(onClose = vi.fn()) {
  renderAt(<ConsentSheet open onClose={onClose} />, {
    route: '/settings/capture',
    path: '/settings/capture',
  });
  act(() => {
    setLang('vi', false);
  });
  return onClose;
}

describe('ConsentSheet (capture AI + samples consent)', () => {
  it('lists every C3 item: Gemini, Groq, training, Google Sheet, masking, "Không" and the server note', async () => {
    mockApi({});
    renderSheet();

    const sheet = await screen.findByTestId('consent-sheet');
    const text = sheet.textContent ?? '';
    expect(text).toContain('Gemini');
    expect(text).toContain('Groq');
    expect(text).toContain('huấn luyện');
    expect(text).toContain('Google Sheet');
    expect(screen.getByTestId('consent-mask-example')).toHaveTextContent('****3456');
    expect(screen.getByTestId('consent-mask-example')).toHaveTextContent('[SỐ DƯ]');
    expect(screen.getByTestId('consent-no-meaning')).toHaveTextContent('Không dùng AI nào cả');
    expect(screen.getByTestId('consent-server')).toHaveTextContent('máy chủ CoinCrew');
    expect(screen.getByTestId('consent-server')).toHaveTextContent('app Android');
    expect(screen.getByTestId('consent-change-note')).toHaveTextContent('Khóa nhập tự động');
  });

  it('"Đồng ý" sends { choice: "yes" } and closes on success', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      'PUT /api/me/personal/capture/consent': { consent: 'yes', apps: [], lastTestAt: null },
    });
    const onClose = renderSheet();

    await user.click(await screen.findByTestId('consent-yes'));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const put = api.calls.filter((c) => c.method === 'PUT');
    expect(put).toEqual([
      { method: 'PUT', path: '/api/me/personal/capture/consent', body: { choice: 'yes' } },
    ]);
  });

  it('"Không, cảm ơn" sends { choice: "no" } and closes on success', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      'PUT /api/me/personal/capture/consent': { consent: 'no', apps: [], lastTestAt: null },
    });
    const onClose = renderSheet();

    await user.click(await screen.findByTestId('consent-no'));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const put = api.calls.filter((c) => c.method === 'PUT');
    expect(put).toEqual([
      { method: 'PUT', path: '/api/me/personal/capture/consent', body: { choice: 'no' } },
    ]);
  });

  it('shows an error and stays open when saving fails', async () => {
    const user = userEvent.setup();
    mockApi({
      'PUT /api/me/personal/capture/consent': () =>
        Response.json({ error: { code: 'INTERNAL', message: 'boom' } }, { status: 500 }),
    });
    const onClose = renderSheet();

    await user.click(await screen.findByTestId('consent-yes'));

    await waitFor(() => expect(screen.getByTestId('consent-sheet').textContent).not.toBe(''));
    await waitFor(() =>
      expect(screen.getByTestId('consent-yes')).not.toBeDisabled(),
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('consent-sheet').querySelector('[role="alert"], .fsl-inline-error')).not.toBeNull();
  });
});
