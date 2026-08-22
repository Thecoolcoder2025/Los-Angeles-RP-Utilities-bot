import type { Collection, WithId } from "mongodb";
import { getNextSequence } from "./countersRepository.js";
import { mongo } from "./mongo.js";

export type PromotionDocument = {
  caseNumber: number;
  staffId: string;
  newRankId: string;
  reason: string;
  issuerId: string;
  createdAt: Date;
};

function collection(): Collection<PromotionDocument> {
  return mongo.db().collection<PromotionDocument>("promotions");
}

export async function createPromotion(input: {
  staffId: string;
  newRankId: string;
  reason: string;
  issuerId: string;
}): Promise<WithId<PromotionDocument>> {
  const now = new Date();
  const caseNumber = await getNextSequence("promotionCaseNumber");
  const document: PromotionDocument = {
    caseNumber,
    staffId: input.staffId,
    newRankId: input.newRankId,
    reason: input.reason,
    issuerId: input.issuerId,
    createdAt: now
  };

  const result = await collection().insertOne(document);

  return {
    _id: result.insertedId,
    ...document
  };
}

export async function findPromotionByCaseNumber(caseNumber: number): Promise<WithId<PromotionDocument> | null> {
  return collection().findOne({ caseNumber });
}

export async function findPromotionsByStaffId(
  staffId: string,
  limit = 10,
  skip = 0
): Promise<WithId<PromotionDocument>[]> {
  return collection().find({ staffId }).sort({ caseNumber: -1 }).skip(skip).limit(limit).toArray();
}

export async function countPromotionsByStaffId(staffId: string): Promise<number> {
  return collection().countDocuments({ staffId });
}
