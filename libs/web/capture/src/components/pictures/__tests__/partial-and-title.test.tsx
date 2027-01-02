import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { linesForServer, parseVcbList } from '@cc/core-capture';
import { checkedLine, pictureText } from '../../../test/pictures';
import { baseRoutes, CHECK, renderResult, resultView } from '../../../test/resultApi';

const sent = (api: Awaited<ReturnType<typeof renderResult>>, method: string, path: string) =>
  api.calls.filter((c) => c.method === method && c.path === path);
const WORDS = 'CT tu ··7890 NGUYEN VAN A toi TRAN MINH';

describe('a transfer and a partly read line', () => {
  it('is titled by the other party, with the bank words below it in the sheet', async () => {
    const view = () => resultView({ lines: [checkedLine('a', { words: WORDS })] });
    await renderResult(baseRoutes(view));
    expect(screen.getByTestId('bank-line-a')).toHaveTextContent('TRAN MINH');
    expect(screen.getByTestId('bank-line-a')).not.toHaveTextContent('NGUYEN VAN A');
    await userEvent.click(screen.getByTestId('bank-line-a'));
    expect(await screen.findByTestId('line-sheet')).toHaveTextContent(WORDS);
  });

  it('asks about a partly read line with its own words and sends one answer', async () => {
    let doubts: ['partial'] | [] = ['partial'];
    const view = () => resultView({ lines: [checkedLine('a', { doubts, state: doubts.length ? 'unsure' : 'missing' })] });
    const api = await renderResult({
      ...baseRoutes(view),
      [`POST ${CHECK}/decide`]: () => {
        doubts = [];
        return Response.json(view());
      },
    });
    expect(screen.getByTestId('bank-line-a')).toHaveTextContent('Only partly read');
    await userEvent.click(screen.getByTestId('bank-line-a'));
    expect(await screen.findByText(/shows only part of this notification/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Yes, keep it' }));
    await waitFor(() => expect(sent(api, 'POST', `${CHECK}/decide`)[0]?.body).toEqual({ action: 'partial', lineId: 'a', keep: true }));
  });

  it('a cut notification is sent as partly read, not as a copy', async () => {
    const text = pictureText(['So du TK VCB 1234567890 -38,000 VND luc 31-08-2026 10:55:03. So du 1,000 VND. Ref MBVCB.1']);
    const [line] = await linesForServer([{ ...parseVcbList(text, 0).lines[0]!, doubts: ['incomplete'] }]);
    expect(line!.doubts).toEqual(['partial']);
  });
});
