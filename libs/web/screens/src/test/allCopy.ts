import { fillVars, type CopyVars } from '@cc/web-i18n/copy';
import { getLang } from '@cc/web-i18n';
import * as allocation from '@cc/web-allocation/copy';
import * as budgets from '@cc/web-budgets/copy';
import * as capture from '@cc/web-capture/copy';
import * as events from '@cc/web-events/copy';
import * as groups from '@cc/web-groups/copy';
import * as loans from '@cc/web-loans/copy';
import * as reports from '@cc/web-reports/copy';
import * as book from '../copy';

const libraries = [allocation, budgets, capture, events, groups, loans, reports, book];

/** Every library's text in one place, for tests that check the copy as a whole. */
export const en: Record<string, string> = Object.assign({}, ...libraries.map((library) => library.en));
export const vi: Record<string, string> = Object.assign({}, ...libraries.map((library) => library.vi));
export const t = (key: string, vars?: CopyVars): string => fillVars((getLang() === 'vi' ? vi : en)[key] ?? key, vars);
