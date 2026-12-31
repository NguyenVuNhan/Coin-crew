import { Hono } from 'hono';
import type { AppBindings } from '@cc/api-db/env';
import { errorResponse } from '@cc/api-util/errors';
import { corsMiddleware } from '@cc/api-auth/cors';
import { authRoutes } from './auth/routes';
import { accountRoutes } from './auth/accountRoutes';
import { zaloMiniRoutes } from './auth/zaloMiniRoutes';
import { testLoginRoutes } from './auth/testLogin';
import { deviceMiddleware } from '@cc/api-auth/device';
import { accessRoutes } from './access/routes';
import { tripRoutes } from './trips/routes';
import { exchangeRateRoutes, type FxFetchFn } from './trips/exchangeRates';
import { personalFxRoutes } from './personal/fxRates';
import { locationRoutes } from './trips/locations';
import { participantRoutes } from './participants/routes';
import { joinRoutes } from './participants/join';
import { expenseRoutes } from './expenses/routes';
import { expensePayRoutes } from './expenses/payView';
import { bookingExtractRoutes } from './expenses/bookingExtract';
import { fundRoutes } from './fund/routes';
import { ratingRoutes } from './ratings/routes';
import { attendanceRoutes } from './attendance/routes';
import { bankRoutes } from './bank/routes';
import { paymentRoutes } from './payments/routes';
import { balanceRoutes } from './me/balances';
import { historyRoutes } from './me/history';
import { peopleRoutes } from './me/people';
import { ledgerRoutes } from './me/ledger';
import { settleRoutes } from './me/settle';
import { personRoutes } from './me/personRoutes';
import { myActivityRoutes } from './me/activity';
import { personalRoutes } from './personal/routes';
import { requestRoutes } from './requests/routes';
import { proposalRoutes } from './proposals/routes';
import { zaloChatRoutes } from './zalo/chatRoutes';
import { pageRoutes } from './og/routes';
import { feedbackRoutes } from './feedback/routes';
import { notificationSettingsRoutes } from './notifications/settingsRoutes';
import { pushRoutes } from './notifications/push/routes';
import { adminNotificationRoutes } from './notifications/adminRoutes';
import { captureRoutes } from './capture/routes';
import { sharingRoutes } from './me/sharingRoutes';
import { consentRoutes } from './capture/consent';

export function createApp(opts?: { fxFetch?: FxFetchFn }): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  app.onError((err) => errorResponse(err));
  app.notFound((c) => c.json({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404));

  app.use('/api/*', corsMiddleware);

  app.get('/api/health', (c) => c.json({ ok: true }));

  app.route('/api', captureRoutes());

  app.use('/api/*', deviceMiddleware);
  app.route('/api', authRoutes());
  app.route('/api', zaloMiniRoutes());
  app.route('/api', accountRoutes());
  app.route('/api', testLoginRoutes());
  app.route('/api', accessRoutes());
  app.route('/api', tripRoutes());
  app.route('/api', exchangeRateRoutes(opts?.fxFetch));
  app.route('/api', personalFxRoutes(opts?.fxFetch));
  app.route('/api', locationRoutes());
  app.route('/api', participantRoutes());
  app.route('/api', joinRoutes());
  app.route('/api', expenseRoutes());
  app.route('/api', expensePayRoutes());
  app.route('/api', bookingExtractRoutes());
  app.route('/api', fundRoutes());
  app.route('/api', ratingRoutes());
  app.route('/api', attendanceRoutes());
  app.route('/api', bankRoutes());
  app.route('/api', paymentRoutes());
  app.route('/api', balanceRoutes());
  app.route('/api', historyRoutes());
  app.route('/api', peopleRoutes());
  app.route('/api', ledgerRoutes());
  app.route('/api', settleRoutes());
  app.route('/api', personRoutes());
  app.route('/api', myActivityRoutes());
  app.route('/api', personalRoutes());
  app.route('/api', consentRoutes());
  app.route('/api', sharingRoutes());
  app.route('/api', requestRoutes());
  app.route('/api', proposalRoutes());
  app.route('/api', zaloChatRoutes());
  app.route('/api', feedbackRoutes());
  app.route('/api', notificationSettingsRoutes());
  app.route('/api', pushRoutes());
  app.route('/api', adminNotificationRoutes());
  app.route('/', pageRoutes());

  return app;
}
