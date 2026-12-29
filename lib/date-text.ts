/**
 * Date text with a reused formatter.
 *
 * `date.toLocaleDateString(locale, options)` builds a whole Intl formatter, uses it once and throws it away. On a
 * mid-range phone that is several milliseconds each time, and the dashboard asked for the same few formats dozens of
 * times while it opened. Here each format is built once and kept; the text is exactly the same.
 */

const formats = new Map<string, Intl.DateTimeFormat>();

/**
 * Same text as `date.toLocaleDateString(locale, options)` — or `toLocaleTimeString` when `options` names an hour.
 *
 * `options` must name what to show (a day, a month, an hour…): without any, those two methods add defaults of their
 * own, and this function doesn't. The key holds the current time-zone offset, so a phone that changes time zone while
 * the app stays open gets a new formatter.
 */
export function dateText(date: Date, locale: string, options: Intl.DateTimeFormatOptions): string {
  // What the two methods return for such a date; format() would throw.
  if (Number.isNaN(date.getTime())) return "Invalid Date";
  const key = `${locale} ${new Date().getTimezoneOffset()} ${JSON.stringify(options)}`;
  let format = formats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, options);
    formats.set(key, format);
  }
  return format.format(date);
}
