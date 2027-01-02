// A transfer's bank words are long: its title is the other party, when that is certain.
import type { BankDoubt, CheckedLine } from '@cc/core-capture';

const ACCOUNT = /^(··\d{4}|\d+) (.+)$/u;
const TKP = /^#TKP#NP([\d·]+)VCB#(?: *HKD)? +(.+)$/iu;
const VQRQ = /^VQRQ([A-Z0-9·]+) (?:HKD )?(.+)$/iu;
const NAME = /^\p{L}+(?: \p{L}+)*(?: \(\p{L}+\))?$/u;
/** The server keeps this many characters: longer words may be cut inside a name. */
const KEPT = 200;

function parseParty(raw: string): { account?: string; name: string } | null {
  let account: string | undefined;
  let name = raw;
  const tkp = TKP.exec(raw);
  if (tkp) {
    account = tkp[1];
    name = tkp[2]!;
  } else {
    const vqrq = VQRQ.exec(raw);
    if (vqrq) {
      const ending = /(··\d{4}|\d{4})$/u.exec(vqrq[1]!);
      if (ending) account = ending[1];
      name = vqrq[2]!;
    } else {
      const acc = ACCOUNT.exec(raw);
      if (acc) {
        account = acc[1];
        name = acc[2]!;
      }
    }
  }
  if (!NAME.test(name) || /^HKD$/i.test(name)) return null;
  return { account, name };
}

/** The sender or receiver who is not the person, or null: never a guess. */
export function otherParty(words: string, direction: 'in' | 'out' | null, last4: string | null): string | null {
  const text = words.trim().replace(/\s+/g, ' ');
  if (!direction || text.length >= KEPT || (text.match(/(?<= )toi(?= )/gi)?.length ?? 0) !== 1) return null;
  const split = /^CT ?tu (.+) toi (.+)$/iu.exec(text);
  if (!split) return null;
  const from = parseParty(split[1]!);
  const to = parseParty(split[2]!.replace(/ tai [A-Z]{2,8}$/u, ''));
  if (!from || !to) return null;
  const [mine, theirs, name] = direction === 'out' ? [from.account, to.account, to.name] : [to.account, from.account, from.name];
  if (mine && !(last4 && mine.endsWith(last4))) return null;
  if (theirs && last4 && theirs.endsWith(last4)) return null;
  return name;
}

/** Doubts that leave it open which side is the person, or whether the name was read whole. */
const UNCLEAR: BankDoubt[] = ['direction', 'account', 'partial'];

/** What a line is called in the lists and its sheet: the other party, else the bank's words. */
export function lineTitle(line: Pick<CheckedLine, 'words' | 'direction' | 'last4' | 'doubts'>): string {
  const clear = !line.doubts.some((d) => UNCLEAR.includes(d));
  return (clear ? otherParty(line.words, line.direction, line.last4) : null) ?? line.words;
}
