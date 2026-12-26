/** Normalize the entire field after a keystroke or paste, keeping partial input editable. */
export function typeTime(raw: string): string {
  let digits = '';
  for (const char of raw) {
    if (digits.length === 4) break;
    if (digits.length === 1 && ':h.'.includes(char)) {
      digits = '0' + digits;
      continue;
    }
    if (!/\d/.test(char)) continue;
    if (!digits && char > '2') digits = '0';
    if (digits === '2' && char > '3') continue;
    if (digits.length === 2 && char > '5') continue;
    digits += char;
  }
  return digits.length <= 2 ? digits : digits.slice(0, 2) + ':' + digits.slice(2);
}

/** Null means the field was emptied and the caller should restore its previous value. */
export function finishTime(text: string): string | null {
  if (!text) return null;
  const [hours = '', minutes = ''] = text.split(':');
  return hours.padStart(2, '0') + ':' + minutes.padEnd(2, '0');
}
