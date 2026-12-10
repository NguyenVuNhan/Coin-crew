import type { CaptureMeta } from '../api-types';
import {
  parseCapture,
  type CaptureTemplate,
  type ParsedCapture,
} from './templates';

/**
 * Built-in capture formats maintained from owner-reviewed samples.
 * IDs follow `builtin:<source>:<n>`. Starts empty until real-phone fixtures land.
 */
export const BUILTIN_CAPTURE_TEMPLATES: CaptureTemplate[] = [];

/**
 * Parse a notification with user templates first; if none match (`templateId === null`),
 * fall back to built-in templates for that source with `trusted: false`.
 */
export function parseWithBuiltins(
  source: string,
  text: string,
  userTemplates: CaptureTemplate[],
  builtins: CaptureTemplate[] = BUILTIN_CAPTURE_TEMPLATES,
): ParsedCapture {
  const userResult = parseCapture(source, text, userTemplates);
  if (userResult.templateId !== null) {
    return userResult;
  }

  if (builtins.length > 0) {
    const builtinResult = parseCapture(source, text, builtins);
    if (builtinResult.templateId !== null) {
      return { ...builtinResult, trusted: false };
    }
  }

  return userResult;
}

/**
 * True when an ingested capture item is a problem item eligible for background AI reading
 * and unknown-layout sampling (for consenting users).
 */
export function isProblemItem(meta: CaptureMeta): boolean {
  return (
    !meta.test &&
    !meta.notPayment &&
    (meta.needsAmount || meta.templateId === null) &&
    !meta.explicitFields
  );
}
