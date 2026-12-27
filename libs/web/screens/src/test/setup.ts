import '@cc/web-shared/test/setup';
import { afterEach } from 'vitest';
import { forgetDeposit } from '@cc/web-loans/components/lastDeposit';

// Kept in memory on purpose, so one test's deposit would fill the next test's form.
afterEach(forgetDeposit);
