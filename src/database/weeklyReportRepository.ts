import type { Collection } from "mongodb";
import { mongo } from "./mongo.js";

type WeeklyReportDocument = {
  /** The server. */
  _id: string;
  /** The end of the newest week that has been reported. */
  reportedUntil: Date;
};

function collection(): Collection<WeeklyReportDocument> {
  return mongo.db().collection<WeeklyReportDocument>("weekly_reports");
}

/** Returns true for one call per week. The first time ever only saves the week, so no old report is posted. */
export async function claimWeeklyReport(guildId: string, weekEnd: Date): Promise<boolean> {
  const first = await collection().updateOne(
    { _id: guildId },
    { $setOnInsert: { reportedUntil: weekEnd } },
    { upsert: true }
  );

  if (first.upsertedCount === 1) {
    return false;
  }

  const result = await collection().updateOne(
    { _id: guildId, reportedUntil: { $lt: weekEnd } },
    { $set: { reportedUntil: weekEnd } }
  );

  return result.modifiedCount === 1;
}

/** Lets a report that could not be posted be tried again. */
export async function releaseWeeklyReport(guildId: string, previousWeekEnd: Date): Promise<void> {
  await collection().updateOne({ _id: guildId }, { $set: { reportedUntil: previousWeekEnd } });
}
