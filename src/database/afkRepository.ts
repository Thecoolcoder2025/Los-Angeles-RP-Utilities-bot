import type { Collection, WithId } from "mongodb";
import { mongo } from "./mongo.js";

export type AfkDocument = {
  guildId: string;
  userId: string;
  reason: string;
  createdAt: Date;
  updatedAt: Date;
  previousNickname?: string | null;
};

function collection(): Collection<AfkDocument> {
  return mongo.db().collection<AfkDocument>("afk_statuses");
}

export async function setAfk(input: {
  guildId: string;
  userId: string;
  reason: string;
  previousNickname?: string | null;
}): Promise<WithId<AfkDocument>> {
  const now = new Date();

  await collection().updateOne(
    {
      guildId: input.guildId,
      userId: input.userId
    },
    {
      $set: {
        reason: input.reason,
        updatedAt: now
      },
      $setOnInsert: {
        guildId: input.guildId,
        userId: input.userId,
        createdAt: now,
        previousNickname: input.previousNickname ?? null
      }
    },
    { upsert: true }
  );

  const document = await findAfk(input.guildId, input.userId);

  if (!document) {
    throw new Error("AFK status was not saved.");
  }

  return document;
}

export async function findAfk(guildId: string, userId: string): Promise<WithId<AfkDocument> | null> {
  return collection().findOne({ guildId, userId });
}

export async function findAfkStatuses(guildId: string, userIds: string[]): Promise<WithId<AfkDocument>[]> {
  const uniqueUserIds = [...new Set(userIds)].filter(Boolean);

  if (uniqueUserIds.length === 0) {
    return [];
  }

  return collection()
    .find({
      guildId,
      userId: { $in: uniqueUserIds }
    })
    .toArray();
}

export async function clearAfk(guildId: string, userId: string): Promise<boolean> {
  const result = await collection().deleteOne({ guildId, userId });
  return result.deletedCount > 0;
}
