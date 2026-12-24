import type { Action, ActionContext } from '@cc/core-groups';
import { can } from '@cc/core-groups';
import type { ResolvedActor } from './actor';
import { ApiError } from '@cc/api-util/errors';

export function ensure(actor: ResolvedActor, action: Action, ctx?: ActionContext): void {
  if (!can(actor, action, ctx)) {
    throw new ApiError('FORBIDDEN', 403);
  }
}
