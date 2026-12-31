import type { Collection } from "mongodb";
import { mongo } from "./mongo.js";

export type TemporaryBanDocument = {
  /** Server and user, so a user has at most one temporary ban. */
  _id: string;
  guildId: string;
  userId: string;
  /** Part of the ban reason in Discord. Shows that the current ban is still this one. */
  marker: string;
  expiresAt: Date;
};

function collection(): Collection<TemporaryBanDocument> {
  return mongo.db().collection<TemporaryBanDocument>("temporary_bans");
}

export async function saveTemporaryBan(input: Omit<TemporaryBanDocument, "_id">): Promise<void> {
  const _id = `${input.guildId}:${input.userId}`;
  await collection().replaceOne({ _id }, input, { upsert: true });
}

export async function findExpiredTemporaryBans(now: Date): Promise<TemporaryBanDocument[]> {
  return collection().find({ expiresAt: { $lte: now } }).toArray();
}

/** Only deletes this exact ban, not a newer one for the same user. */
export async function deleteTemporaryBan(ban: Pick<TemporaryBanDocument, "guildId" | "userId" | "marker">): Promise<void> {
  await collection().deleteOne({ _id: `${ban.guildId}:${ban.userId}`, marker: ban.marker });
}
