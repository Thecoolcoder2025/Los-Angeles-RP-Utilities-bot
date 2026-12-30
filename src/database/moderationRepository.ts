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
