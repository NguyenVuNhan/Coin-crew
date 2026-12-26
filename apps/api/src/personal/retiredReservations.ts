import { Hono } from 'hono';
import { requirePersonal } from '@cc/api-auth/personal';
import { getSessionUser } from '@cc/api-auth/session';
import { getDb } from '@cc/api-db/client';
import type { AppBindings } from '@cc/api-db/env';
import { ApiError } from '@cc/api-util/errors';
import { loadCachedWalletsSummary } from './wallets';

export function retiredReservationRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();
  const path = '/me/personal/reservations';
  app.get(path, requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const { wallets, walletBalances } = await loadCachedWalletsSummary(getDb(c.env), user.id, true);
    return c.json({
      reservations: [], lots: [],
      wallets: wallets.map(({ id, startAmount, lockedMinor }) => {
        const liquidMinor = walletBalances.get(id) ?? startAmount;
        return { walletId: id, liquidMinor, availableMinor: liquidMinor, reservedMinor: 0, lockedMinor };
      }),
    });
  });

  function retired(): never {
    throw new ApiError('CONFLICT', 409, 'Reserving money was removed. Refresh the app.');
  }
  app.post(path, requirePersonal, retired);
  app.post(`${path}/:id/movements`, requirePersonal, retired);
  return app;
}
