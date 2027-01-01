import type { Collection, WithId } from "mongodb";
import { getNextSequence } from "./countersRepository.js";
import { mongo } from "./mongo.js";

export type ActivityCheckDocument = {
  caseNumber: number;
  guildId: string;
  channelId: string;
  createdBy: string;
  createdAt: Date;
  endsAt: Date;
  endedAt?: Date;
  staffUserIds: string[];
  loaUserIds: string[];
  respondedUserIds: string[];
  messageId?: string;
  /** Set when the check ends, until everyone who did not respond has been infracted. */
  infractionsPending?: boolean;
  infractedUserIds?: string[];
  /** Set when the reminder DMs have been sent. */
  remindersSent?: boolean;
  remindedUserIds?: string[];
};

function collection(): Collection<ActivityCheckDocument> {
  return mongo.db().collection<ActivityCheckDocument>("activity_checks");
}

export async function createActivityCheck(input: {
  guildId: string;
  channelId: string;
  createdBy: string;
  endsAt: Date;
  staffUserIds: string[];
  loaUserIds: string[];
}): Promise<WithId<ActivityCheckDocument>> {
  const caseNumber = await getNextSequence("activityCheckCaseNumber");
  const document: ActivityCheckDocument = {
    caseNumber,
    guildId: input.guildId,
    channelId: input.channelId,
    createdBy: input.createdBy,
    createdAt: new Date(),
    endsAt: input.endsAt,
    staffUserIds: input.staffUserIds,
    loaUserIds: input.loaUserIds,
    respondedUserIds: []
  };
  const result = await collection().insertOne(document);

  return {
    _id: result.insertedId,
    ...document
  };
}

export async function setActivityCheckMessageId(caseNumber: number, messageId: string): Promise<void> {
  await collection().updateOne({ caseNumber }, { $set: { messageId } });
}

export async function findActivityCheckByCaseNumber(caseNumber: number): Promise<WithId<ActivityCheckDocument> | null> {
  return collection().findOne({ caseNumber });
}

export async function findOpenActivityChecks(): Promise<WithId<ActivityCheckDocument>[]> {
  return collection().find({ endedAt: { $exists: false } }).toArray();
}

/** Open checks that are posted and have not had their reminder yet. */
export async function findActivityChecksWithoutReminder(now: Date): Promise<WithId<ActivityCheckDocument>[]> {
  return collection()
    .find({
      endedAt: { $exists: false },
      endsAt: { $gt: now },
      messageId: { $exists: true },
      remindersSent: { $ne: true }
    })
    .toArray();
}

/** Returns false when this person should not get a reminder: already reminded, already responded, or the check is over. */
export async function claimActivityCheckReminder(caseNumber: number, userId: string): Promise<boolean> {
  const result = await collection().updateOne(
    {
      caseNumber,
      endedAt: { $exists: false },
      endsAt: { $gt: new Date() },
      respondedUserIds: { $ne: userId },
      remindedUserIds: { $ne: userId }
    },
    { $addToSet: { remindedUserIds: userId } }
  );

  return result.modifiedCount === 1;
}

export async function finishActivityCheckReminders(caseNumber: number): Promise<void> {
  await collection().updateOne({ caseNumber }, { $set: { remindersSent: true } });
}

/** justEnded is only true for the call that ended the check. */
export async function endActivityCheck(
  caseNumber: number
): Promise<{ check: WithId<ActivityCheckDocument> | null; justEnded: boolean }> {
  const result = await collection().updateOne(
    { caseNumber, endedAt: { $exists: false } },
    {
      $set: {
        endedAt: new Date(),
        infractionsPending: true
      }
    }
  );

  return { check: await findActivityCheckByCaseNumber(caseNumber), justEnded: result.modifiedCount === 1 };
}

export async function findActivityChecksWithPendingInfractions(): Promise<WithId<ActivityCheckDocument>[]> {
  return collection().find({ infractionsPending: true }).toArray();
}

/** Returns false when this person already got an infraction for this check. */
export async function claimActivityCheckInfraction(caseNumber: number, userId: string): Promise<boolean> {
  const result = await collection().updateOne(
    { caseNumber, infractedUserIds: { $ne: userId } },
    { $addToSet: { infractedUserIds: userId } }
  );

  return result.modifiedCount === 1;
}

export async function releaseActivityCheckInfraction(caseNumber: number, userId: string): Promise<void> {
  await collection().updateOne({ caseNumber }, { $pull: { infractedUserIds: userId } });
}

export async function finishActivityCheckInfractions(caseNumber: number): Promise<void> {
  await collection().updateOne({ caseNumber }, { $unset: { infractionsPending: "" } });
}

export async function addActivityCheckResponse(input: {
  caseNumber: number;
  userId: string;
}): Promise<WithId<ActivityCheckDocument> | null> {
  await collection().updateOne(
    { caseNumber: input.caseNumber },
    {
      $addToSet: {
        respondedUserIds: input.userId
      }
    }
  );

  return findActivityCheckByCaseNumber(input.caseNumber);
}
