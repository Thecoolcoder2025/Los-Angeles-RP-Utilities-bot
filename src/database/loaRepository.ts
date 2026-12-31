import type { Collection } from "mongodb";
import { getNextSequence } from "./countersRepository.js";
import { mongo } from "./mongo.js";

export type LoaStatus = "Pending" | "Active" | "Denied" | "Cancelled" | "Expired" | "Ended";

export type LoaDocument = {
  caseNumber: number;
  guildId: string;
  userId: string;
  reason: string;
  status: LoaStatus;
  createdAt: Date;
  endsAt: Date;
  /** Who accepted, denied or force started it. */
  decidedBy?: string;
  /** Who ended it. Missing when it ended by itself. */
  endedBy?: string;
  endedAt?: Date;
  messageId?: string;
  /** The nickname before the LOA (null means none) and the one the bot gave. */
  nickname?: { previous: string | null; applied: string };
};

const openStatuses: LoaStatus[] = ["Pending", "Active"];

function collection(): Collection<LoaDocument> {
  return mongo.db().collection<LoaDocument>("loas");
}

export async function createLoa(input: Omit<LoaDocument, "caseNumber">): Promise<LoaDocument> {
  const document: LoaDocument = { caseNumber: await getNextSequence("loaCaseNumber"), ...input };
  // insertOne adds _id to the object it gets, so it gets a copy.
  await collection().insertOne({ ...document });
  return document;
}

export async function deleteLoa(caseNumber: number): Promise<void> {
  await collection().deleteOne({ caseNumber });
}

export async function setLoaMessage(caseNumber: number, messageId: string): Promise<void> {
  await collection().updateOne({ caseNumber }, { $set: { messageId } });
}

export async function setLoaNickname(caseNumber: number, nickname: NonNullable<LoaDocument["nickname"]>): Promise<void> {
  await collection().updateOne({ caseNumber }, { $set: { nickname } });
}

export async function findLoa(guildId: string, caseNumber: number): Promise<LoaDocument | null> {
  return collection().findOne({ guildId, caseNumber });
}

/** The pending or active LOA of a member. */
export async function findOpenLoa(guildId: string, userId: string): Promise<LoaDocument | null> {
  return collection().findOne({ guildId, userId, status: { $in: openStatuses } });
}

export async function findActiveLoas(guildId: string): Promise<LoaDocument[]> {
  return collection().find({ guildId, status: "Active" }).sort({ endsAt: 1 }).toArray();
}

export async function findLoasPastEnd(now: Date): Promise<LoaDocument[]> {
  return collection().find({ status: { $in: openStatuses }, endsAt: { $lte: now } }).toArray();
}

/** Returns null when the LOA no longer has the expected status, e.g. because someone else was faster. */
export async function changeLoaStatus(
  caseNumber: number,
  from: LoaStatus,
  changes: Partial<Pick<LoaDocument, "decidedBy" | "endedBy" | "endedAt">> & { status: LoaStatus }
): Promise<LoaDocument | null> {
  return collection().findOneAndUpdate({ caseNumber, status: from }, { $set: changes }, { returnDocument: "after" });
}
