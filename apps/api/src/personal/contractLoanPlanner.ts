import { Hono } from 'hono';
import type { AppBindings } from '@cc/api-db/env';
import { requirePersonal } from '@cc/api-auth/personal';
import { ApiError } from '@cc/api-util/errors';

export function contractLoanPlannerRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  const retired = () => {
    throw new ApiError('NOT_FOUND', 404, 'Loan planner has been retired');
  };
  app.get('/me/personal/loans/planner', requirePersonal, retired);
  app.get('/me/personal/loans/funds/:walletId', requirePersonal, retired);
  app.put('/me/personal/loans/funds/:walletId', requirePersonal, retired);

  return app;
}
