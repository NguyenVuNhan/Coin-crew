import type { JSX } from 'react';
import { Link, useLocation } from 'react-router';
import { useT } from '@cc/web-i18n';
import { usePersonalArea } from '@cc/web-data-access/hooks';
import { useKeyboard } from '@cc/web-util/useKeyboard';
import { Icon, type IconName } from '@cc/web-ui/components/icons';
import { Button } from '@cc/web-ui/components/Button';
import { Popover, PopoverContent, PopoverTrigger } from '@cc/web-ui/components/ui/popover';
import { AccountMenu } from './AccountMenu';
import { cn } from '@cc/web-ui/lib/utils';

export type NavSection = 'home' | 'groups' | 'activity';

export interface AppNavProps {
  section: NavSection;
  addHref: string;
  planHref?: string;
}

interface NavItem {
  id: NavSection;
  labelKey: 'nav.home' | 'nav.groups' | 'nav.activity';
  href: string;
  icon: IconName;
}

const TAB_ROOTS: readonly string[] = ['/trips', '/groups', '/activity'];

export function AppNav({ section, addHref, planHref }: AppNavProps): JSX.Element {
  const t = useT();
  const location = useLocation();
  const personalArea = usePersonalArea();
  const shouldReplace = TAB_ROOTS.includes(location.pathname);
  const inGroup = location.pathname.startsWith('/t/') || location.pathname.startsWith('/j/');
  // The entry page has Chi / Thu tabs, so + opens a new expense directly (no menu in between).
  // With the Book off on Home, + opens /add to jump to the last place used (or pick one).
  // A screen may hand its own entry-form address (Transactions fills in the day being looked at).
  const resolvedAddHref =
    !planHref && !inGroup
      ? personalArea
        ? addHref.startsWith('/entries/new')
          ? addHref
          : '/entries/new?type=expense'
        : section === 'home'
          ? '/add'
          : addHref
      : addHref;
  // While typing on a phone the floating bar would ride up onto the keyboard and cover the field; step aside until it closes.
  const keyboardOpen = useKeyboard().open;

  const navItems: readonly NavItem[] = [
    {
      id: 'home',
      // B1: one stable first tab. /trips opens the Book when it's on, the groups home when off.
      labelKey: 'nav.home',
      href: '/trips',
      icon: 'home',
    },
    { id: 'groups', labelKey: 'nav.groups', href: '/groups', icon: 'users' },
    { id: 'activity', labelKey: 'nav.activity', href: '/activity', icon: 'clock' },
  ];

  const renderPlanMenu = (align: 'start' | 'end', side: 'top' | 'bottom') => (
    <PopoverContent aria-label={t('nav.add')} align={align} side={side} sideOffset={8} className="w-56 p-1.5 gap-1 rounded-2xl">
      <Link
        to={planHref!}
        data-testid="nav-plan-session"
        className="min-h-11 rounded-xl flex items-center gap-3 px-3 text-sm font-medium text-foreground hover:bg-secondary hover:text-secondary-foreground transition-colors no-underline"
      >
        <Icon name="calendar" size={18} />
        <span>{t('sport.planSession')}</span>
      </Link>
      <Link
        to={addHref}
        data-testid="nav-add-expense"
        className="min-h-11 rounded-xl flex items-center gap-3 px-3 text-sm font-medium text-foreground hover:bg-secondary hover:text-secondary-foreground transition-colors no-underline"
      >
        <Icon name="receipt" size={18} />
        <span>{t('expenseForm.add')}</span>
      </Link>
    </PopoverContent>
  );

  return (
    <nav
      aria-label={t('nav.label')}
      data-testid="app-nav"
      className="fsl-app-nav lg:shrink-0"
    >
      {/* Phone floating footer (below lg) */}
      <div
        data-testid="app-nav-bar"
        data-keyboard-open={keyboardOpen ? '' : undefined}
        className="fsl-app-nav__bar lg:hidden data-keyboard-open:hidden fixed bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] inset-x-0 mx-auto w-full max-w-[480px] px-4 z-20 flex items-center justify-between pointer-events-none"
      >
        <div className="pointer-events-auto flex items-center rounded-full bg-card shadow-lg p-1.5 border border-border">
          {navItems.map((item) => {
            const isCurrent = section === item.id;
            return (
              <Link
                key={item.id}
                to={item.href}
                replace={shouldReplace}
                data-testid={`nav-${item.id}`}
                aria-label={t(item.labelKey)}
                aria-current={isCurrent ? 'page' : undefined}
                className={cn(
                  'size-11 rounded-full inline-flex items-center justify-center transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  isCurrent
                    ? 'bg-secondary text-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon name={item.icon} size={22} />
              </Link>
            );
          })}
        </div>

        {planHref ? (
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                data-testid="nav-add"
                aria-label={t('nav.add')}
                className="pointer-events-auto size-14 rounded-full bg-foreground text-background shadow-lg inline-flex items-center justify-center text-3xl font-light hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-opacity shrink-0 leading-none select-none cursor-pointer border-0"
              >
                +
              </button>
            </PopoverTrigger>
            {renderPlanMenu('end', 'top')}
          </Popover>
        ) : (
          <Link
            to={resolvedAddHref}
            data-testid="nav-add"
            aria-label={t('nav.add')}
            className="pointer-events-auto size-14 rounded-full bg-foreground text-background shadow-lg inline-flex items-center justify-center text-3xl font-light hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-opacity shrink-0 leading-none select-none"
          >
            +
          </Link>
        )}
      </div>

      {/* Computer side panel (from lg) */}
      <aside
        data-testid="app-nav-side"
        className="fsl-app-nav__side hidden lg:flex flex-col w-60 h-screen sticky top-0 bg-card border-r border-border p-4 gap-2 shrink-0 select-none"
      >
        <div className="font-semibold text-lg text-foreground px-3 py-2">
          CoinCrew
        </div>

        {planHref ? (
          <Popover>
            <PopoverTrigger asChild>
              <Button
                variant="primary"
                block
                data-testid="nav-add"
                className="mb-2"
              >
                + {t('nav.add')}
              </Button>
            </PopoverTrigger>
            {renderPlanMenu('start', 'bottom')}
          </Popover>
        ) : (
          <Button
            variant="primary"
            block
            href={resolvedAddHref}
            data-testid="nav-add"
            className="mb-2"
          >
            + {t('nav.add')}
          </Button>
        )}

        <div className="flex flex-col gap-1">
          {navItems.map((item) => {
            const isCurrent = section === item.id;
            return (
              <Link
                key={item.id}
                to={item.href}
                replace={shouldReplace}
                data-testid={`nav-${item.id}`}
                aria-current={isCurrent ? 'page' : undefined}
                className={cn(
                  'min-h-11 rounded-full flex items-center gap-3 px-4 text-sm font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  isCurrent
                    ? 'bg-secondary text-foreground font-semibold'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <Icon name={item.icon} size={20} />
                <span>{t(item.labelKey)}</span>
              </Link>
            );
          })}
        </div>

        <div className="mt-auto pt-2">
          <AccountMenu variant="sheet" />
        </div>
      </aside>
    </nav>
  );
}
