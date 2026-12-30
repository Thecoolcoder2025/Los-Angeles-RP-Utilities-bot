import type { Collection, WithId } from "mongodb";
import { getNextSequence } from "./countersRepository.js";
import { mongo } from "./mongo.js";

export const infractionTypes = [
  "Notice",
  "Warning",
  "Strike",
  "Under Investigation",
  "Demotion",
  "Termination",
  "Staff Blacklist"
] as const;

export type InfractionType = (typeof infractionTypes)[number];
// Retirement is only issued through /retirement, so it is not a selectable type in /infract.
export type IssuedInfractionType = InfractionType | "Retirement";
export type StoredInfractionType = IssuedInfractionType | "Blacklist";
export type InfractionStatus = "Active" | "Appealed" | "Revoked";

export type InfractionDocument = {
  caseNumber: number;
  staffId: string;
  type: StoredInfractionType;
  reason: string;
  issuerId: string;
  createdAt: Date;
  status: InfractionStatus;
  appealReason?: string;
  appealedBy?: string;
  appealedAt?: Date;
  revocationReason?: string;
  revokedBy?: string;
  revokedAt?: Date;
  ranksDown?: number;
  retirementMessage?: string;
};

export type InfractionLogMessageDocument = {
  caseNumber: number;
  logChannelId: string;
  logMessageId: string;
  createdAt: Date;
  updatedAt: Date;
};

export function formatInfractionType(type: StoredInfractionType): IssuedInfractionType {
  return type === "Blacklist" ? "Staff Blacklist" : type;
}

function collection(): Collection<InfractionDocument> {
  return mongo.db().collection<InfractionDocument>("infractions");
}

function logMessagesCollection(): Collection<InfractionLogMessageDocument> {
  return mongo.db().collection<InfractionLogMessageDocument>("infraction_log_messages");
}

export async function createInfraction(input: {
  staffId: string;
  type: IssuedInfractionType;
  reason: string;
  issuerId: string;
  ranksDown?: number;
  retirementMessage?: string;
}): Promise<WithId<InfractionDocument>> {
  const now = new Date();
  const caseNumber = await getNextSequence("infractionCaseNumber");
  const document: InfractionDocument = {
    caseNumber,
    staffId: input.staffId,
    type: input.type,
    reason: input.reason,
    issuerId: input.issuerId,
    createdAt: now,
    status: "Active"
  };

  if (input.ranksDown !== undefined) {
    document.ranksDown = input.ranksDown;
  }

  if (input.retirementMessage) {
    document.retirementMessage = input.retirementMessage;
  }

  const result = await collection().insertOne(document);

  return {
    _id: result.insertedId,
    ...document
  };
}

export async function findInfractionByCaseNumber(caseNumber: number): Promise<WithId<InfractionDocument> | null> {
  return collection().findOne({ caseNumber });
}

export async function findInfractionsByStaffId(
  staffId: string,
  limit = 10,
  skip = 0
): Promise<WithId<InfractionDocument>[]> {
  return collection().find({ staffId }).sort({ caseNumber: -1 }).skip(skip).limit(limit).toArray();
}

export async function countInfractionsByStaffId(staffId: string): Promise<number> {
  return collection().countDocuments({ staffId });
}

export async function appealInfraction(input: {
  caseNumber: number;
  appealReason: string;
  appealedBy: string;
}): Promise<WithId<InfractionDocument> | null> {
  await collection().updateOne(
    { caseNumber: input.caseNumber },
    {
      $set: {
        status: "Appealed",
        appealReason: input.appealReason,
        appealedBy: input.appealedBy,
        appealedAt: new Date()
      }
    }
  );

  return findInfractionByCaseNumber(input.caseNumber);
}

export async function revokeInfraction(input: {
  caseNumber: number;
  revocationReason: string;
  revokedBy: string;
}): Promise<WithId<InfractionDocument> | null> {
  await collection().updateOne(
    { caseNumber: input.caseNumber },
    {
      $set: {
        status: "Revoked",
        revocationReason: input.revocationReason,
        revokedBy: input.revokedBy,
        revokedAt: new Date()
      }
    }
  );

  return findInfractionByCaseNumber(input.caseNumber);
}

export async function setInfractionLogMessage(input: {
  caseNumber: number;
  logChannelId: string;
  logMessageId: string;
}): Promise<void> {
  const now = new Date();

  await logMessagesCollection().updateOne(
    { caseNumber: input.caseNumber },
    {
      $setOnInsert: {
        caseNumber: input.caseNumber,
        createdAt: now
      },
      $set: {
        logChannelId: input.logChannelId,
        logMessageId: input.logMessageId,
        updatedAt: now
      }
    },
    { upsert: true }
  );
}

export async function findInfractionLogMessageByCaseNumber(
  caseNumber: number
): Promise<InfractionLogMessageDocument | null> {
  return logMessagesCollection().findOne({ caseNumber });
}
