// End dates last until midnight here.
const timeZone = "Europe/Copenhagen";
const dayMs = 86_400_000;
const maxDays = 365;

export function timeZoneOffsetMs(date: Date): number {
  const name = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
    .formatToParts(date)
    .find((part) => part.type === "timeZoneName")?.value;
  const match = /GMT([+-])(\d{2}):(\d{2})/.exec(name ?? "");
  const minutes = match ? Number(match[2]) * 60 + Number(match[3]) : 0;

  return (match?.[1] === "-" ? -minutes : minutes) * 60_000;
}

function endOfDay(year: number, month: number, day: number): Date | null {
  const date = new Date(Date.UTC(year, month - 1, day, 23, 59, 59));

  // Date.UTC turns 31/02 into a day in March, so dates that do not exist are caught here.
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }

  return new Date(date.getTime() - timeZoneOffsetMs(date));
}

/** Reads 7d, 2w, 31/01/2027 or 2027-01-31. Returns null when it is not a date in the next year. */
export function parseLoaEnd(value: string, now = new Date()): Date | null {
  const input = value.trim().toLowerCase();
  const duration = /^(\d{1,3})\s*([dw])$/.exec(input);
  const dayFirst = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(input);
  const yearFirst = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(input);
  let end: Date | null = null;

  if (duration) {
    end = new Date(now.getTime() + Number(duration[1]) * (duration[2] === "w" ? 7 : 1) * dayMs);
  } else if (dayFirst) {
    end = endOfDay(Number(dayFirst[3]), Number(dayFirst[2]), Number(dayFirst[1]));
  } else if (yearFirst) {
    end = endOfDay(Number(yearFirst[1]), Number(yearFirst[2]), Number(yearFirst[3]));
  }

  return end && end > now && end.getTime() - now.getTime() <= maxDays * dayMs ? end : null;
}
