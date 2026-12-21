import { useLang } from '@cc/web-i18n';
import { Link } from 'react-router';
import { Pill } from '@cc/web-ui/components/Pill';
import type { AllocPlanView } from '@cc/core';

const messages = {
  en: {
    badge: 'Review needed',
    body: 'Loan allocations have been retired. Review how this plan distributes money.',
    link: 'Review allocation plan',
  },
  vi: {
    badge: 'Cần xem lại',
    body: 'Kế hoạch không còn phân bổ tiền cho khoản vay. Hãy xem lại cách phân bổ tiền.',
    link: 'Xem lại kế hoạch phân bổ',
  },
};

export function AllocPlanLoanReview({
  plan,
  variant,
}: {
  plan: AllocPlanView | null;
  variant: 'badge' | 'plan' | 'suggestion';
}) {
  const [lang] = useLang();
  if (!plan?.loans?.length) return null;

  const copy = messages[lang];
  if (variant === 'badge') return <Pill tone="warning">{copy.badge}</Pill>;

  return (
    <div data-testid="alloc-plan-loan-review" className="rounded-xl bg-warning-soft p-3 text-sm text-warning-foreground">
      <p className="m-0">{copy.body}</p>
      {variant === 'suggestion' && (
        <Link
          className="mt-2 inline-block font-semibold underline"
          to={`/allocation/plans?plan=${encodeURIComponent(plan.id)}`}
        >
          {copy.link}
        </Link>
      )}
    </div>
  );
}
