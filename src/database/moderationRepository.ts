import type { Collection } from "mongodb";
import { getNextSequence } from "./countersRepository.js";
import { mongo } from "./mongo.js";

export type ModerationCaseDocument = {
  caseNumber: number;
  guildId: string;
  /** The command name, e.g. "ban". */
  action: string;
  userId: string;
  moderatorId: string;
  reason: string;
  durationMs: number | null;
  /** null when the action does not send a DM. */
  dmSent: boolean | null;
  createdAt: Date;
  /** Set when a warning has been removed with /unwarn. */
  removedBy?: string;
  /** Set on timeouts when the member is unbanned, so their next timeout does not ban them again. */
  cleared?: boolean;
};

function collection(): Collection<ModerationCaseDocument> {
  return mongo.db().collection<ModerationCaseDocument>("moderation_cases");
}

export async function createModerationCase(
  input: Omit<ModerationCaseDocument, "caseNumber">
): Promise<ModerationCaseDocument> {
  const document: ModerationCaseDocument = { caseNumber: await getNextSequence("moderationCaseNumber"), ...input };
  // insertOne adds _id to the object it gets, so it gets a copy.
  await collection().insertOne({ ...document });
  return document;
}

export async function findModerationCase(guildId: string, caseNumber: number): Promise<ModerationCaseDocument | null> {
  return collection().findOne({ guildId, caseNumber });
}

/** Counts cases like this one given after `since`, up to and including it, so two at the same time each get their own number. */
export async function countActiveCases(
  { guildId, userId, action, caseNumber }: Pick<ModerationCaseDocument, "guildId" | "userId" | "action" | "caseNumber">,
  since: Date
): Promise<number> {
  return collection().countDocuments({
    guildId,
    userId,
    action,
    removedBy: { $exists: false },
    cleared: { $exists: false },
    caseNumber: { $lte: caseNumber },
    createdAt: { $gt: since }
  });
}

export async function clearTimeouts(guildId: string, userId: string): Promise<void> {
  await collection().updateMany({ guildId, userId, action: "timeout" }, { $set: { cleared: true } });
}

export async function findLatestCase(
  guildId: string,
  userId: string,
  action: string
): Promise<ModerationCaseDocument | null> {
  return collection().findOne({ guildId, userId, action }, { sort: { caseNumber: -1 } });
}

/** After `start`, up to and including `end`. */
export async function findModerationCasesBetween(
  guildId: string,
  start: Date,
  end: Date
): Promise<ModerationCaseDocument[]> {
  return collection().find({ guildId, createdAt: { $gt: start, $lte: end } }).toArray();
}

export async function countCasesByModerator(
  guildId: string,
  moderatorId: string,
  action: string,
  since: Date
): Promise<number> {
  return collection().countDocuments({ guildId, moderatorId, action, createdAt: { $gt: since } });
}

/** Returns false when the warning was already removed. */
export async function markWarningRemoved(guildId: string, caseNumber: number, removedBy: string): Promise<boolean> {
  const result = await collection().updateOne(
    { guildId, caseNumber, action: "warn", removedBy: { $exists: false } },
    { $set: { removedBy } }
  );

  return result.modifiedCount === 1;
}

export async function findModerationCasesByUserId(
  guildId: string,
  userId: string,
  limit: number,
  skip: number
): Promise<ModerationCaseDocument[]> {
  return collection().find({ guildId, userId }).sort({ caseNumber: -1 }).skip(skip).limit(limit).toArray();
}

export async function countModerationCasesByUserId(guildId: string, userId: string): Promise<number> {
  return collection().countDocuments({ guildId, userId });
}
