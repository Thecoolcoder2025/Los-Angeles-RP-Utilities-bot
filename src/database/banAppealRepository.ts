import { MongoServerError, type Collection } from "mongodb";
import { getNextSequence } from "./countersRepository.js";
import { mongo } from "./mongo.js";

export type BanAppealDocument = {
  appealNumber: number;
  guildId: string;
  userId: string;
  /** null when the ban was not made with this bot. */
  banCaseNumber: number | null;
  banReason: string;
  bannedBy: string | null;
  whyBanned: string;
  whyUnban: string;
  status: "Pending" | "Accepted" | "Denied";
  createdAt: Date;
  messageId?: string;
  decidedBy?: string;
  decisionReason?: string;
  decidedAt?: Date;
  /** Denied with the Blacklist button. */
  blacklisted?: boolean;
};

export type AppealBlacklistDocument = {
  /** Server and user. */
  _id: string;
  guildId: string;
  userId: string;
  reason: string;
  addedBy: string;
  createdAt: Date;
};

const duplicateKeyCode = 11_000;

function collection(): Collection<BanAppealDocument> {
  return mongo.db().collection<BanAppealDocument>("ban_appeals");
}

function blacklist(): Collection<AppealBlacklistDocument> {
  return mongo.db().collection<AppealBlacklistDocument>("ban_appeal_blacklist");
}

let indexReady: Promise<string> | null = null;

function ensureIndex(): Promise<string> {
  indexReady ??= collection()
    .createIndex(
      { guildId: 1, userId: 1 },
      { name: "one_pending_appeal_per_user", unique: true, partialFilterExpression: { status: "Pending" } }
    )
    .catch((error: unknown) => {
      indexReady = null;
      throw error;
    });

  return indexReady;
}

/** Returns null when the user already has an open appeal. */
export async function createBanAppeal(
  input: Omit<BanAppealDocument, "appealNumber" | "status">
): Promise<BanAppealDocument | null> {
  await ensureIndex();
  const appeal: BanAppealDocument = {
    appealNumber: await getNextSequence("banAppealNumber"),
    status: "Pending",
    ...input
  };

  try {
    // insertOne adds _id to the object it gets, so it gets a copy.
    await collection().insertOne({ ...appeal });
    return appeal;
  } catch (error) {
    if (error instanceof MongoServerError && error.code === duplicateKeyCode) {
      return null;
    }

    throw error;
  }
}

export async function setBanAppealMessage(appealNumber: number, messageId: string): Promise<void> {
  await collection().updateOne({ appealNumber }, { $set: { messageId } });
}

export async function deleteBanAppeal(appealNumber: number): Promise<void> {
  await collection().deleteOne({ appealNumber });
}

export async function findBanAppeal(guildId: string, appealNumber: number): Promise<BanAppealDocument | null> {
  return collection().findOne({ guildId, appealNumber });
}

export async function findLatestBanAppeal(guildId: string, userId: string): Promise<BanAppealDocument | null> {
  return collection().findOne({ guildId, userId }, { sort: { appealNumber: -1 } });
}

/** Returns null when someone else already answered the appeal. */
export async function decideBanAppeal(
  appealNumber: number,
  decision: Required<Pick<BanAppealDocument, "status" | "decidedBy" | "decisionReason" | "decidedAt" | "blacklisted">>
): Promise<BanAppealDocument | null> {
  return collection().findOneAndUpdate(
    { appealNumber, status: "Pending" },
    { $set: decision },
    { returnDocument: "after" }
  );
}

/** Opens the appeal again when the unban or the blacklist failed. */
export async function reopenBanAppeal(appealNumber: number): Promise<void> {
  await collection().updateOne(
    { appealNumber },
    { $set: { status: "Pending" }, $unset: { decidedBy: "", decisionReason: "", decidedAt: "", blacklisted: "" } }
  );
}

/** Returns false when the user was already blacklisted. */
export async function addToAppealBlacklist(input: Omit<AppealBlacklistDocument, "_id">): Promise<boolean> {
  const result = await blacklist().updateOne(
    { _id: `${input.guildId}:${input.userId}` },
    { $setOnInsert: input },
    { upsert: true }
  );

  return result.upsertedCount === 1;
}

/** Returns false when the user was not blacklisted. */
export async function removeFromAppealBlacklist(guildId: string, userId: string): Promise<boolean> {
  return (await blacklist().deleteOne({ _id: `${guildId}:${userId}` })).deletedCount === 1;
}

export async function isAppealBlacklisted(guildId: string, userId: string): Promise<boolean> {
  return (await blacklist().findOne({ _id: `${guildId}:${userId}` })) !== null;
}

export async function findAppealBlacklist(guildId: string): Promise<AppealBlacklistDocument[]> {
  return blacklist().find({ guildId }).sort({ createdAt: -1 }).toArray();
}
