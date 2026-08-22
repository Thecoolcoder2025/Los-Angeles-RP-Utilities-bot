import type { Collection, WithId } from "mongodb";
import { getNextSequence } from "./countersRepository.js";
import { mongo } from "./mongo.js";

export type SuggestionStatus = "Pending" | "Accepted" | "Denied";
export type SuggestionVote = "up" | "down";

export type SuggestionDocument = {
  caseNumber: number;
  authorId: string;
  suggestion: string;
  status: SuggestionStatus;
  upvoteUserIds: string[];
  downvoteUserIds: string[];
  createdAt: Date;
  messageId?: string;
  decidedBy?: string;
  decidedAt?: Date;
  decisionReason?: string;
};

function collection(): Collection<SuggestionDocument> {
  return mongo.db().collection<SuggestionDocument>("suggestions");
}

export async function createSuggestion(input: {
  authorId: string;
  suggestion: string;
}): Promise<WithId<SuggestionDocument>> {
  const caseNumber = await getNextSequence("suggestionCaseNumber");
  const document: SuggestionDocument = {
    caseNumber,
    authorId: input.authorId,
    suggestion: input.suggestion,
    status: "Pending",
    upvoteUserIds: [],
    downvoteUserIds: [],
    createdAt: new Date()
  };
  const result = await collection().insertOne(document);

  return {
    _id: result.insertedId,
    ...document
  };
}

export async function setSuggestionMessageId(caseNumber: number, messageId: string): Promise<void> {
  await collection().updateOne({ caseNumber }, { $set: { messageId } });
}

export async function findSuggestionByCaseNumber(caseNumber: number): Promise<WithId<SuggestionDocument> | null> {
  return collection().findOne({ caseNumber });
}

export async function toggleSuggestionVote(input: {
  caseNumber: number;
  userId: string;
  vote: SuggestionVote;
}): Promise<WithId<SuggestionDocument> | null> {
  const suggestion = await findSuggestionByCaseNumber(input.caseNumber);

  if (!suggestion || suggestion.status !== "Pending") {
    return suggestion;
  }

  const isUpvote = input.vote === "up";
  const currentVotes = isUpvote ? suggestion.upvoteUserIds : suggestion.downvoteUserIds;
  const oppositeField = isUpvote ? "downvoteUserIds" : "upvoteUserIds";
  const targetField = isUpvote ? "upvoteUserIds" : "downvoteUserIds";

  if (currentVotes.includes(input.userId)) {
    await collection().updateOne({ caseNumber: input.caseNumber }, { $pull: { [targetField]: input.userId } });
  } else {
    await collection().updateOne(
      { caseNumber: input.caseNumber },
      {
        $addToSet: { [targetField]: input.userId },
        $pull: { [oppositeField]: input.userId }
      }
    );
  }

  return findSuggestionByCaseNumber(input.caseNumber);
}

export async function setSuggestionStatus(input: {
  caseNumber: number;
  status: Exclude<SuggestionStatus, "Pending">;
  decidedBy: string;
  decisionReason: string;
}): Promise<WithId<SuggestionDocument> | null> {
  await collection().updateOne(
    { caseNumber: input.caseNumber },
    {
      $set: {
        status: input.status,
        decidedBy: input.decidedBy,
        decidedAt: new Date(),
        decisionReason: input.decisionReason
      }
    }
  );

  return findSuggestionByCaseNumber(input.caseNumber);
}
