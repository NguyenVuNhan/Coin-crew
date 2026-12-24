import type { SplitMode } from '@cc/core';
import type { SplitResult } from '@cc/core-groups';
import { formatVnd } from '@cc/core';
import { useT } from '../copy';
import { fromEntryValue } from '@cc/web-util/splitInput';

type T = ReturnType<typeof useT>;

/**
 * The line under the split picker: the mode in words, how many people it counts and the result so far. An equal
 * split says what each pays; exact amounts and percentages say what is left (or over), and with blank boxes how many
 * share what is left, naming the person when only one does.
 * `total` is the amount being split (null until it is typed); `assigned` is the sum of the typed values (hundredths of a
 * percent for percentages, dong for exact amounts); `autoCount` and `autoName` describe the blank boxes.
 */
export function splitCaption(
  t: T,
  mode: SplitMode,
  people: number,
  result: SplitResult | null,
  total: number | null,
  assigned: number,
  autoCount: number,
  autoName: string,
  fmt: (amount: number) => string = formatVnd,
): string {
  switch (mode) {
    case 'equal': {
      if (!result || !result.ok) return t('split.captionEqualNone', { n: people });
      // The few dong that do not divide evenly make some shares one more than the rest: the line gives the smallest.
      const each = Math.min(...result.shares.map((s) => s.amount));
      const allEqual = result.shares.every((s) => s.amount === each);
      return t(allEqual ? 'split.captionEqual' : 'split.captionEqualAbout', { n: people, each: fmt(each) });
    }
    case 'amounts': {
      if (total === null) return t('split.captionExact', { n: people });
      const left = total - assigned;
      if (left < 0) return t('split.captionExactOver', { n: people, amount: fmt(-left) });
      if (autoCount === 0) {
        return left === 0 ? t('split.captionExact', { n: people }) : t('split.captionExactLeft', { n: people, amount: fmt(left) });
      }
      if (left === 0) {
        return autoCount === 1
          ? t('split.captionExactNothingOne', { n: people, name: autoName })
          : t('split.captionExactNothing', { n: people, k: autoCount });
      }
      return autoCount === 1
        ? t('split.captionExactLeftFor', { n: people, amount: fmt(left), name: autoName })
        : t('split.captionExactShare', { n: people, k: autoCount, amount: fmt(left) });
    }
    case 'percent': {
      const left = 10000 - assigned;
      const pct = fromEntryValue('percent', Math.abs(left));
      if (left < 0) return t('split.captionPercentOver', { n: people, pct });
      if (autoCount === 0) {
        return left === 0 ? t('split.captionPercent', { n: people }) : t('split.captionPercentLeft', { n: people, pct });
      }
      if (left === 0) {
        return autoCount === 1
          ? t('split.captionPercentNothingOne', { n: people, name: autoName })
          : t('split.captionPercentNothing', { n: people, k: autoCount });
      }
      return autoCount === 1
        ? t('split.captionPercentLeftFor', { n: people, pct, name: autoName })
        : t('split.captionPercentShare', { n: people, k: autoCount, pct });
    }
    case 'shares':
      return t('split.captionShares', { n: people });
    case 'adjust':
      return t('split.captionAdjust', { n: people });
  }
}
