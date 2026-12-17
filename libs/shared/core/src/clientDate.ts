/**
 * Request header with the phone's own calendar day (`YYYY-MM-DD`). The web app sends it on every
 * call so the server dates what it writes (a payment, a settlement, a balance check) by the same
 * day as the person's own entries, never by the UTC day.
 */
export const CLIENT_DATE_HEADER = 'X-Client-Date';
