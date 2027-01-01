import type { Collection } from "mongodb";
import { getNextSequence } from "./countersRepository.js";
import { mongo } from "./mongo.js";

export type AntiNukeCase = {
  caseNumber: number;
  guildId: string;
  userId: string;
  removedRoleIds: string[];
  createdAt: Date;
  restoredBy?: string;
};

function collection(): Collection<AntiNukeCase> {
  return mongo.db().collection<AntiNukeCase>("anti_nuke_cases");
}

export async function createAntiNukeCase(input: Omit<AntiNukeCase, "caseNumber">): Promise<AntiNukeCase> {
  const document: AntiNukeCase = { caseNumber: await getNextSequence("antiNukeCaseNumber"), ...input };
  // insertOne adds _id to the object it gets, so it gets a copy.
  await collection().insertOne({ ...document });
  return document;
}

export async function findAntiNukeCase(guildId: string, caseNumber: number): Promise<AntiNukeCase | null> {
  return collection().findOne({ guildId, caseNumber });
}

export async function markAntiNukeRestored(guildId: string, caseNumber: number, restoredBy: string): Promise<void> {
  await collection().updateOne({ guildId, caseNumber }, { $set: { restoredBy } });
}
