const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

(async () => {
  const source = fs.readFileSync(path.join(__dirname, "../lib/argentina-date.js"), "utf8");
  const { argentinaDateParts: parts, argentinaDateToISO: toISO, calendarDateFromDay: toCalendar, dayFromCalendarDate: fromCalendar } = await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
  assert.deepEqual(parts(""), { date: "", time: "" });
  assert.deepEqual(parts("invalid"), { date: "", time: "" });
  assert.deepEqual(parts("2026-11-05T02:59:00.000Z"), { date: "2026-11-04", time: "23:59" });
  assert.equal(toISO("2026-11-04", "23:59"), "2026-11-05T02:59:00.000Z");
  assert.equal(toISO("2026-11-04", "00:00"), "2026-11-04T03:00:00.000Z");
  assert.equal(toISO("2026-02-30", "12:00"), "");
  assert.equal(toISO("2028-02-29", "12:00"), "2028-02-29T15:00:00.000Z");
  assert.equal(toISO("2026-11-04", "24:00"), "");
  assert.equal(toISO("2026-11-04", "23:60"), "");
  assert.equal(toISO("", "12:00"), "");
  assert.equal(toISO("2026-11-04", ""), "");
  assert.equal(toCalendar(""), undefined);
  assert.equal(fromCalendar(new Date("invalid")), "");
  const originalZone = process.env.TZ;
  try {
    for (const zone of ["UTC", "America/Argentina/Buenos_Aires", "America/Los_Angeles", "Asia/Tokyo"]) {
      process.env.TZ = zone;
      assert.equal(fromCalendar(toCalendar("2026-11-04")), "2026-11-04", zone);
      assert.equal(toISO(fromCalendar(toCalendar("2026-11-04")), "23:59"), "2026-11-05T02:59:00.000Z", zone);
    }
  } finally {
    if (originalZone === undefined) delete process.env.TZ;
    else process.env.TZ = originalZone;
  }
  console.log("Argentina dates: validation, midnight boundaries and calendar round trips passed in 4 time zones.");
})().catch((error) => { console.error(error); process.exitCode = 1; });
