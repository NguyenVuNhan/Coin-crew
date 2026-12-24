import { describe, it, expect, afterEach, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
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
    expect(screen.getByTestId('consent-no-meaning')).toHaveTextContent('Tắt AI');
    expect(screen.getByTestId('consent-mask')).toHaveTextContent('chỉ giữ 4 số cuối');
    expect(screen.getByTestId('consent-server')).toHaveTextContent('máy chủ CoinCrew');
    expect(screen.getByTestId('consent-server')).toHaveTextContent('app Android');
    expect(screen.getByTestId('consent-change-note')).toHaveTextContent('Khóa nhập tự động');
  });

  it('starts with both switches off and saves the two answers separately', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      'GET /api/me/personal/capture/setup': { consent: null, samples: null, apps: [], lastTestAt: null },
      'PUT /api/me/personal/capture/consent': { consent: 'yes', samples: 'no', apps: [], lastTestAt: null },
    });
    const onClose = renderSheet();

    const ai = await screen.findByTestId('consent-ai-switch');
    const samples = screen.getByTestId('consent-samples-switch');
    expect(ai).toHaveAttribute('aria-checked', 'false');
    expect(samples).toHaveAttribute('aria-checked', 'false');
    expect(ai).toHaveAccessibleName('Đọc tin khó bằng AI');

    await user.click(ai);
    await user.click(screen.getByTestId('consent-save'));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const put = api.calls.filter((c) => c.method === 'PUT');
    expect(put).toEqual([
      { method: 'PUT', path: '/api/me/personal/capture/consent', body: { ai: 'yes', samples: 'no' } },
    ]);
  });

  it('opens on the saved answers', async () => {
    mockApi({
      'GET /api/me/personal/capture/setup': { consent: 'no', samples: 'yes', apps: [], lastTestAt: null },
    });
    renderSheet();

    await waitFor(() =>
      expect(screen.getByTestId('consent-samples-switch')).toHaveAttribute('aria-checked', 'true'),
    );
    expect(screen.getByTestId('consent-ai-switch')).toHaveAttribute('aria-checked', 'false');
  });

  it('shows an error and stays open when saving fails', async () => {
    const user = userEvent.setup();
    mockApi({
      'PUT /api/me/personal/capture/consent': () =>
        Response.json({ error: { code: 'INTERNAL', message: 'boom' } }, { status: 500 }),
    });
    const onClose = renderSheet();

    await user.click(await screen.findByTestId('consent-save'));

    await waitFor(() => expect(screen.getByTestId('consent-sheet').textContent).not.toBe(''));
    await waitFor(() =>
      expect(screen.getByTestId('consent-save')).not.toBeDisabled(),
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('consent-sheet').querySelector('[role="alert"], .fsl-inline-error')).not.toBeNull();
  });
});
