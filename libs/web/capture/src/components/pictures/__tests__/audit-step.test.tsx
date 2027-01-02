import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { linesForServer, parseVcbList, type BankCandidate, type BankCheckView, type CheckedLine } from '@cc/core-capture';
import { fakePlatform, fakeReading } from '@cc/web-shared/test/fakePlatform';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { useMe } from '@cc/web-data-access/hooks';
import { PictureImportScreen } from '../../../screens/PictureImportScreen';
import { checkedLine, pictureFile, pictureText } from '../../../test/pictures';
import { BASE, baseRoutes, CHECK, resultView } from '../../../test/resultApi';

const LIST = '/api/me/personal/transactions';

const record = (over: Partial<BankCandidate> = {}): BankCandidate => ({
  kind: 'transaction', id: 'tx1', amount: 38_000, currency: 'VND', direction: 'out', walletId: 'w1',
  at: '2026-08-31T10:55:00+07:00', hasTime: true, title: 'Lunch', categoryId: 'food', walletName: 'Vietcombank',
  group: null, editable: true, ...over,
});

function Screen() {
  useMe();
  return <PictureImportScreen />;
}

async function openAudit(routes: Record<string, unknown>, platform = fakePlatform({ kind: 'web', apiBase: '', pictureReading: fakeReading([pictureText()]) })) {
  const api = mockApi(routes);
  renderAt(<Screen />, { route: '/import/pictures/check-1?view=audit', path: '/import/pictures/:id?', platform });
  await screen.findByTestId('pictures-audit');
  return { api, platform };
}

const of = (lines: CheckedLine[], over: Partial<BankCheckView> = {}) => resultView({ lines, ...over });
const sent = (api: ReturnType<typeof mockApi>, method: string, path: string) =>
  api.calls.filter((c) => c.method === method && c.path === path);

/** Answers a POST with the next view, which later GETs give too. */
function changing(first: BankCheckView, path: string, next: BankCheckView) {
  let view = first;
  return {
    ...baseRoutes(() => view),
    [`POST ${CHECK}/${path}`]: () => {
      view = next;
      return Response.json(view);
    },
  };
}

/** Chooses one picture on the result page, so that this device holds balances and crops, then opens the audit. */
async function readThenAudit(mode: 'on' | 'check', over: Partial<CheckedLine> = {}) {
  const text = pictureText();
  const keys = await linesForServer(parseVcbList(text, 0).lines);
  const lines = keys.map((input, i) =>
    checkedLine(`l${i}`, { ...input, walletId: 'w1', state: 'matched', match: record({ id: `tx${i}`, amount: input.amount }), ...over }));
  const view = of(lines);
  const api = mockApi({
    ...baseRoutes(view),
    'GET /api/me': { user: { id: 'u1', consentAt: '2026-01-01' }, personalArea: true, pictureImport: mode },
    [`POST ${BASE}`]: { id: 'check-1' },
    [`PUT ${CHECK}/lines`]: view,
    [`PUT ${CHECK}/differences`]: null,
    [`POST ${CHECK}/decide`]: view,
    [`GET ${LIST}`]: { rows: [], totals: [], groupRows: [] },
  });
  const platform = fakePlatform({
    kind: 'web', apiBase: '', pictureReading: fakeReading([text]), pickFiles: async () => [pictureFile('a.png')],
  });
  renderAt(<Screen />, { route: '/import/pictures', path: '/import/pictures/:id?', platform });
  await userEvent.click(await screen.findByTestId('pictures-choose'));
  await userEvent.click(await screen.findByTestId('pictures-check-all'));
  await screen.findByTestId('pictures-audit');
  return { api, platform, lines };
}

afterEach(() => vi.unstubAllGlobals());

describe('the audit', () => {
  it('without a balance shows no top box and says so', async () => {
    await openAudit(baseRoutes(of([checkedLine('a')])));
    expect(screen.getByTestId('audit-no-balance')).toHaveTextContent("Account ··7890: no balance here");
    expect(screen.queryByTestId('audit-balance-7890')).toBeNull();
  });

  it('shows both balances on this device and saves only the difference', async () => {
    const { api } = await readThenAudit('on');
    const box = await screen.findByTestId('audit-balance-7890');
    expect(box).toHaveTextContent('Vietcombank shows');
    expect(box).toHaveTextContent('153.587');
    await waitFor(() => expect(sent(api, 'PUT', `${CHECK}/differences`).length).toBeGreaterThan(0));
    const body = sent(api, 'PUT', `${CHECK}/differences`).at(-1)!.body;
    expect(body).toEqual({ differences: [{ last4: '7890', at: '2026-08-31T10:55:03', amount: -846_413, unexplained: -846_413 }] });
    expect(JSON.stringify(api.calls)).not.toMatch(/153587|191587|1000000|balance/);
  });

  it('opened again shows the saved difference and its reasons without balances', async () => {
    const saved = { last4: '7890', at: '2026-08-31T10:55:03', amount: -38_000, unexplained: 0 };
    await openAudit(baseRoutes(of([checkedLine('a')], { differences: [saved] })));
    const box = screen.getByTestId('audit-balance-7890');
    expect(within(box).getByTestId('audit-reason-missing')).toHaveTextContent('38.000');
    expect(box).not.toHaveTextContent('Vietcombank shows');
  });

  it('after removal shows only the counts, the entries of the import and the notice', async () => {
    const view = of([], {
      removed: true,
      entries: [{ transactionId: 't9', date: '2026-08-31', time: '10:55', amount: 38_000, currency: 'VND', direction: 'out', title: 'Noodles' }],
    });
    view.import.check!.read = 3;
    await openAudit(baseRoutes(view));
    expect(screen.getByRole('link', { name: /Noodles/ })).toHaveAttribute('href', '/entries/t9');
    expect(screen.getByText('The bank lines were removed.')).toBeVisible();
    expect(screen.queryByTestId('audit-no-balance')).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('filters with counts, and shows Unsure only when there are any', async () => {
    const lines = [
      checkedLine('a', { state: 'different_date', match: record() }),
      checkedLine('b', { state: 'matched', match: record({ id: 'g', kind: 'group_expense', group: { tripId: 't1', name: 'Badminton', share: 10_000 } }) }),
      checkedLine('c', { state: 'matched', added: true, match: record({ id: 'c' }) }),
    ];
    await openAudit(baseRoutes(of(lines)));
    for (const name of ['All 3', 'Different 1', 'In groups 1', 'Just added 1']) expect(screen.getByRole('radio', { name })).toBeVisible();
    expect(screen.queryByRole('radio', { name: /Unsure/ })).toBeNull();
    await userEvent.click(screen.getByRole('radio', { name: 'In groups 1' }));
    expect(screen.getByTestId('audit-line-b')).toHaveTextContent('Badminton · your share 10.000');
    expect(screen.queryByTestId('audit-line-a')).toBeNull();
  });

  it('shows a corrected entry as Corrected and keeps it out of Just added', async () => {
    const lines = [
      checkedLine('a', { state: 'matched', added: true, corrected: true, match: record() }),
      checkedLine('c', { state: 'matched', added: true, match: record({ id: 'c' }) }),
    ];
    await openAudit(baseRoutes(of(lines)));
    expect(screen.getByTestId('audit-line-a')).toHaveTextContent('Corrected');
    expect(screen.getByTestId('audit-line-a')).not.toHaveTextContent('Just added');
    await userEvent.click(screen.getByRole('radio', { name: 'Just added 1' }));
    expect(screen.queryByTestId('audit-line-a')).toBeNull();
    expect(screen.getByTestId('audit-line-c')).toHaveTextContent('Just added');
  });

  it('shows a record named after its category in the language of the app', async () => {
    const match = record({ title: 'Ăn uống', categoryId: 'u1:food' });
    const category = { id: 'u1:food', parentId: null, type: 'expense', name: 'Ăn uống', icon: 'utensils', hidden: false, sortOrder: 0 };
    await openAudit({
      ...baseRoutes(of([checkedLine('a', { state: 'matched', match })])),
      'GET /api/me/personal/categories': { categories: [category] },
    });
    await waitFor(() => expect(screen.getByTestId('audit-line-a')).toHaveTextContent('Food & drink'));
    expect(screen.getByTestId('audit-line-a')).not.toHaveTextContent('Ăn uống');
    await userEvent.click(screen.getByTestId('audit-line-a'));
    const pair = await screen.findByTestId('pair');
    expect(pair).toHaveTextContent('Food & drink');
    expect(pair).not.toHaveTextContent('Ăn uống');
  });

  it('"not the same" sends that pair once and the line becomes missing', async () => {
    const before = of([checkedLine('a', { state: 'matched', match: record() })]);
    const { api } = await openAudit(changing(before, 'decide', of([checkedLine('a')])));
    await userEvent.click(screen.getByTestId('audit-line-a'));
    await userEvent.click(await screen.findByTestId('pair-not-same'));
    await waitFor(() => expect(screen.getByTestId('audit-line-a')).toHaveTextContent('Missing'));
    expect(sent(api, 'POST', `${CHECK}/decide`)[0]!.body).toEqual({ action: 'not_same', lineId: 'a', matchKind: 'transaction', matchId: 'tx1' });
    await waitFor(() => expect(screen.getByTestId('audit-line-a')).toHaveFocus());
  });

  it('"keep mine" sends one decision and clears the Different mark', async () => {
    const before = of([checkedLine('a', { state: 'different_date', match: record() })]);
    const { api } = await openAudit(changing(before, 'decide', of([checkedLine('a', { state: 'matched', match: record() })])));
    await userEvent.click(screen.getByTestId('audit-line-a'));
    await userEvent.click(await screen.findByTestId('pair-keep'));
    await waitFor(() => expect(screen.getByTestId('audit-line-a')).not.toHaveTextContent('Different date'));
    expect(sent(api, 'POST', `${CHECK}/decide`)[0]!.body).toMatchObject({ action: 'keep_mine' });
  });

  it.each([
    ['a copy', 'doubt-copy', false],
    ['a separate payment', 'doubt-separate', true],
  ])('answers an overlap as %s with one decision', async (_name, button, keep) => {
    const before = of([checkedLine('a', { doubts: ['overlap'], state: 'unsure', match: record() })]);
    const { api } = await openAudit(changing(before, 'decide', of([checkedLine('a', { state: 'matched', match: record() })])));
    await userEvent.click(screen.getByTestId('audit-line-a'));
    await userEvent.click(await screen.findByTestId(button));
    if (!keep) window.dispatchEvent(new Event('pagehide'));
    await waitFor(() => expect(sent(api, 'POST', `${CHECK}/decide`)).toHaveLength(1));
    expect(sent(api, 'POST', `${CHECK}/decide`)[0]!.body).toEqual({ action: 'overlap', lineId: 'a', keep });
  });

  it("uses the bank's wallet with one correction", async () => {
    const before = of([checkedLine('a', { state: 'different_wallet', match: record({ walletId: 'w2', walletName: 'Cash' }) })]);
    const { api } = await openAudit(changing(before, 'correct', of([checkedLine('a', { state: 'matched', match: record() })])));
    await userEvent.click(screen.getByTestId('audit-line-a'));
    await userEvent.click(await screen.findByRole('button', { name: "Use the bank's wallet" }));
    await waitFor(() => expect(screen.getByTestId('audit-line-a')).not.toHaveTextContent('Different wallet'));
    expect(sent(api, 'POST', `${CHECK}/correct`)).toHaveLength(1);
    expect(sent(api, 'POST', `${CHECK}/correct`)[0]!.body).toEqual({ lineId: 'a', use: 'wallet' });
  });

  it('says so and loads again when a correction comes too late', async () => {
    const view = of([checkedLine('a', { state: 'different_date', match: record() })]);
    const { api } = await openAudit({
      ...baseRoutes(view),
      [`POST ${CHECK}/correct`]: () => Response.json({ error: { code: 'ALREADY_HANDLED', message: 'x' } }, { status: 409 }),
    });
    await userEvent.click(screen.getByTestId('audit-line-a'));
    const gets = sent(api, 'GET', CHECK).length;
    await userEvent.click(await screen.findByTestId('pair-correct'));
    expect(await screen.findByText('This one changed meanwhile. The check was loaded again.')).toBeVisible();
    expect(sent(api, 'GET', CHECK).length).toBeGreaterThan(gets);
  });

  it.each(['different_wallet', 'different_date'] as const)('a group expense marked %s also offers keep mine, and stores the same decision', async (state) => {
    const match = record({ id: 'ge1', kind: 'group_expense', editable: false, group: { tripId: 't1', name: 'Badminton', share: 10_000 } });
    const before = of([checkedLine('a', { state, match })]);
    const { api } = await openAudit(changing(before, 'decide', of([checkedLine('a', { state: 'matched', match })])));
    await userEvent.click(screen.getByTestId('audit-line-a'));
    const pair = await screen.findByTestId('pair');
    expect(within(pair).getAllByRole('button').map((b) => b.textContent)).toEqual(['Open in Badminton', 'Keep mine', 'These are not the same payment']);
    await userEvent.click(screen.getByTestId('pair-keep'));
    await waitFor(() => expect(screen.getByTestId('audit-line-a')).not.toHaveTextContent(/Different (date|wallet)/));
    expect(sent(api, 'POST', `${CHECK}/decide`)[0]!.body).toEqual({
      action: 'keep_mine', lineId: 'a', matchKind: 'group_expense', matchId: 'ge1',
    });
  });

  it('opening a group from the pair does not leave the check, and going back returns to it', async () => {
    const match = record({ id: 'ge1', kind: 'group_expense', editable: false, group: { tripId: 't1', name: 'Badminton', share: 10_000 } });
    const view = of([
      checkedLine('a', { state: 'different_wallet', match }),
      checkedLine('missing-1', { state: 'missing' }),
    ]);
    const { api } = await openAudit({
      ...baseRoutes(view),
      [`POST ${CHECK}/leave`]: { moved: 1 },
    });
    await userEvent.click(screen.getByTestId('audit-line-a'));
    await userEvent.click(await screen.findByTestId('pair-group'));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/t\/t1$/));
    expect(sent(api, 'POST', `${CHECK}/leave`)).toHaveLength(0);
  });

  it('asks once before accepting a gap, then shows it as accepted', async () => {
    const gap = { id: 'g', last4: '7890', from: '2026-08-31T09:00:00', to: '2026-08-31T10:00:00', amount: -20_000, hint: false, accepted: false };
    const { api } = await openAudit(changing(
      of([checkedLine('a')], { gaps: [gap] }), 'decide', of([checkedLine('a')], { gaps: [{ ...gap, accepted: true }] })));
    await userEvent.click(screen.getByRole('button', { name: 'Accept this gap' }));
    expect(sent(api, 'POST', `${CHECK}/decide`)).toHaveLength(0);
    await userEvent.click(await screen.findByTestId('gap-accept-confirm'));
    await waitFor(() => expect(within(screen.getByTestId('audit-gap')).getByText('Accepted')).toBeVisible());
    expect(sent(api, 'POST', `${CHECK}/decide`).map((c) => c.body)).toEqual([{ action: 'accept_gap', gapId: 'g' }]);
  });

  it('check mode shows a crop for matched lines; one unmarked mistake sets the count to 0', async () => {
    vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1, close() {} }));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (done) { done(new Blob(['x'])); });
    URL.createObjectURL = () => 'blob:crop';
    URL.revokeObjectURL = () => {};
    const { platform } = await readThenAudit('check');
    expect(screen.getByTestId('row-crop-l0')).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'I compared these 2 amounts' }));
    await waitFor(() => expect(screen.getByTestId('audit-compared')).toHaveTextContent('2 of 300 compared'));
    await userEvent.click(screen.getByTestId('audit-line-l0'));
    await userEvent.click(await screen.findByTestId('wrong-amount-open'));
    const field = screen.getByTestId('wrong-amount-input');
    await userEvent.clear(field);
    await userEvent.type(field, '39000');
    await userEvent.click(screen.getByTestId('wrong-amount-save'));
    await waitFor(() => expect(platform.store.get('cc.pictureCheck.v1')).toContain('"compared":0,"wrongUnmarked":1'));
  });

  it('with "on" there are no extra crops and no counter', async () => {
    await readThenAudit('on');
    expect(screen.queryByTestId('row-crop-l0')).toBeNull();
    expect(screen.queryByTestId('audit-compared')).toBeNull();
  });
});

describe('"checked up to" on the choose step', () => {
  it('says how far back to go, naming the wallet when there are several', async () => {
    mockApi({
      ...baseRoutes(of([])),
      [`GET ${BASE}/checked-up-to`]: { marks: [{ walletId: 'w1', at: '2026-12-31T19:40:00' }, { walletId: 'w2', at: '2026-12-01T08:00:00' }] },
    });
    const platform = fakePlatform({ kind: 'web', apiBase: '', pictureReading: fakeReading([pictureText()]) });
    renderAt(<Screen />, { route: '/import/pictures', path: '/import/pictures/:id?', platform });
    const notice = await screen.findByTestId('pictures-checked-up-to');
    await waitFor(() => expect(notice).toHaveTextContent('Vietcombank: you only need to go back to 31/12, 19:40.'));
    expect(notice).toHaveTextContent('Cash: you only need to go back to 1/12, 08:00.');
  });

  it('a payment in a group shows no share', async () => {
    const match = record({ id: 'g', kind: 'group_payment', group: { tripId: 't1', name: 'Badminton', share: 0 } });
    await openAudit(baseRoutes(of([checkedLine('a', { state: 'matched', match })])));
    expect(screen.getByTestId('audit-line-a')).toHaveTextContent('Badminton · debt paid back');
    expect(screen.getByTestId('audit-line-a')).not.toHaveTextContent('your share');
  });
});
