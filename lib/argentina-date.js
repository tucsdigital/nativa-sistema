// Calendar days are wall-clock dates in Argentina, independent of the browser zone.
export function argentinaDateParts(iso) {
  if (!iso || !Number.isFinite(Date.parse(iso))) return { date: "", time: "" };
  const local = new Date(Date.parse(iso) - 3 * 60 * 60 * 1000).toISOString();
  return { date: local.slice(0, 10), time: local.slice(11, 16) };
}

export function argentinaDateToISO(date, time) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return "";
  const timestamp = Date.parse(`${date}T${time}:00-03:00`);
  if (!Number.isFinite(timestamp)) return "";
  const iso = new Date(timestamp).toISOString();
  // Reject normalized invalid dates (e.g. February 30).
  return argentinaDateParts(iso).date === date ? iso : "";
}

export function calendarDateFromDay(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return undefined;
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year, month - 1, date, 12);
}

export function dayFromCalendarDate(date) {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) return "";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
