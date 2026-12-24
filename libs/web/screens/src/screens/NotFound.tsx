import { useT } from '@cc/web-i18n';
import { Button } from '@cc/web-ui/components/Button';
import { EmptyState } from '@cc/web-ui/components/EmptyState';
import { Screen } from '@cc/web-shared/components/Screen';

export function NotFound() {
  const t = useT();

  return (
    <Screen title={t('notFound.title')} back="/">
      <div data-testid="not-found">
        <EmptyState
          icon="searchX"
          title={t('notFound.title')}
          body={t('notFound.body')}
          action={
            <Button href="/" block>
              {t('notFound.home')}
            </Button>
          }
        />
      </div>
    </Screen>
  );
}
