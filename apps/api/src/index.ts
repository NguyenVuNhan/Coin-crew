import { createApp } from './app';
import type { Env } from '@cc/api-db/env';
import { runScheduled } from './schedule';

const app = createApp();

export default {
  fetch: app.fetch,
  scheduled: runScheduled,
} satisfies ExportedHandler<Env>;
