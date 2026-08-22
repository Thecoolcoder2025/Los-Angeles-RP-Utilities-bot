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

export async function endActivityCheck(caseNumber: number): Promise<WithId<ActivityCheckDocument> | null> {
  await collection().updateOne(
    { caseNumber, endedAt: { $exists: false } },
    {
      $set: {
        endedAt: new Date()
      }
    }
  );

  return findActivityCheckByCaseNumber(caseNumber);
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
