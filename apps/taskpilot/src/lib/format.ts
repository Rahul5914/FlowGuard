import { isRealDate } from './validation.ts';

const LONG = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** "15 March 2027" for "2027-03-15". Empty text for anything that is not a real date. */
export function formatDueDate(iso: string): string {
  if (!isRealDate(iso)) return '';
  return LONG.format(new Date(`${iso}T00:00:00Z`));
}
