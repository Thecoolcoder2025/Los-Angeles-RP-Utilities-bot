import type { Collection, Filter, WithId } from "mongodb";
import { mongo } from "./mongo.js";

export type SessionStatus = "OFFLINE" | "ONLINE";
export type SessionStartMethod = "VOTE" | "BOE_OVERRIDE";

export type CurrentSession = {
  sessionId: string;
  managerId: string;
  startedBy: string;
  startedAt: Date;
  startMethod: SessionStartMethod;
  overrideReason?: string | null;
};

export type SessionVote = {
  active: boolean;
  passed: boolean;
  messageId?: string | null;
  startedBy?: string | null;
  requiredVotes: number;
  voters: string[];
  createdAt?: Date | null;
  cancelledBy?: string | null;
  cancelledAt?: Date | null;
};

export type CompletedSession = CurrentSession & {
  endedAt: Date;
  endedBy: string;
};

export type SessionDocument = {
  guildId: string;
  status: SessionStatus;
  sessionInfoMessageId?: string | null;
  sessionInfoChannelId?: string | null;
  currentSession?: CurrentSession | null;
  vote: SessionVote;
  lastBoostAt?: Date | null;
  completedSessions?: CompletedSession[];
  createdAt: Date;
  updatedAt: Date;
};

function collection(): Collection<SessionDocument> {
  return mongo.db().collection<SessionDocument>("sessions");
}

let indexesReady: Promise<string> | null = null;

function ensureSessionIndexes(): Promise<string> {
  indexesReady ??= collection().createIndex({ guildId: 1 }, { name: "one_session_state_per_guild", unique: true });
  return indexesReady;
}

function emptyVote(requiredVotes = 0): SessionVote {
  return {
    active: false,
    passed: false,
    messageId: null,
    startedBy: null,
    requiredVotes,
    voters: [],
    createdAt: null,
    cancelledBy: null,
    cancelledAt: null
  };
}

function newSessionId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function getSessionState(guildId: string): Promise<WithId<SessionDocument>> {
  const now = new Date();
  await ensureSessionIndexes();

  const result = await collection().findOneAndUpdate(
    { guildId },
    {
      $setOnInsert: {
        guildId,
        status: "OFFLINE",
        sessionInfoMessageId: null,
        sessionInfoChannelId: null,
        currentSession: null,
        vote: emptyVote(),
        lastBoostAt: null,
        completedSessions: [],
        createdAt: now,
        updatedAt: now
      }
    },
    { upsert: true, returnDocument: "after" }
  );

  if (!result) {
    throw new Error("Session state could not be loaded.");
  }

  return result;
}

export async function saveSessionInfoMessage(
  guildId: string,
  channelId: string,
  messageId: string
): Promise<WithId<SessionDocument>> {
  await collection().updateOne(
    { guildId },
    { $set: { sessionInfoChannelId: channelId, sessionInfoMessageId: messageId, updatedAt: new Date() } }
  );
  return getSessionState(guildId);
}

export async function startSessionVote(input: {
  guildId: string;
  startedBy: string;
  requiredVotes: number;
}): Promise<WithId<SessionDocument> | null> {
  await getSessionState(input.guildId);
  const now = new Date();
  const result = await collection().findOneAndUpdate(
    {
      guildId: input.guildId,
      status: "OFFLINE",
      "vote.active": { $ne: true },
      "vote.passed": { $ne: true }
    },
    {
      $set: {
        vote: {
          active: true,
          passed: false,
          messageId: null,
          startedBy: input.startedBy,
          requiredVotes: input.requiredVotes,
          voters: [],
          createdAt: now,
          cancelledBy: null,
          cancelledAt: null
        },
        updatedAt: now
      }
    },
    { returnDocument: "after" }
  );

  return result;
}

export async function setSessionVoteMessage(guildId: string, messageId: string): Promise<WithId<SessionDocument>> {
  await collection().updateOne(
    { guildId, "vote.active": true },
    { $set: { "vote.messageId": messageId, updatedAt: new Date() } }
  );
  return getSessionState(guildId);
}

export async function toggleSessionVote(input: {
  guildId: string;
  userId: string;
}): Promise<{ state: WithId<SessionDocument>; added: boolean; passedNow: boolean } | null> {
  const state = await getSessionState(input.guildId);

  if (!state.vote.active || state.vote.passed || state.status !== "OFFLINE") {
    return null;
  }

  const added = !state.vote.voters.includes(input.userId);

  await collection().updateOne(
    { guildId: input.guildId, "vote.active": true, "vote.passed": false, status: "OFFLINE" },
    added ? { $addToSet: { "vote.voters": input.userId }, $set: { updatedAt: new Date() } } : { $pull: { "vote.voters": input.userId }, $set: { updatedAt: new Date() } }
  );

  let updated = await getSessionState(input.guildId);
  const passedNow = updated.vote.active && updated.vote.voters.length >= updated.vote.requiredVotes;

  if (passedNow) {
    await collection().updateOne(
      { guildId: input.guildId, "vote.active": true, status: "OFFLINE" },
      { $set: { "vote.active": false, "vote.passed": true, updatedAt: new Date() } }
    );
    updated = await getSessionState(input.guildId);
  }

  return { state: updated, added, passedNow };
}

export async function cancelSessionVote(input: {
  guildId: string;
  cancelledBy: string;
}): Promise<WithId<SessionDocument> | null> {
  const now = new Date();
  const result = await collection().findOneAndUpdate(
    { guildId: input.guildId, status: "OFFLINE", "vote.active": true },
    {
      $set: {
        "vote.active": false,
        "vote.passed": false,
        "vote.cancelledBy": input.cancelledBy,
        "vote.cancelledAt": now,
        updatedAt: now
      }
    },
    { returnDocument: "after" }
  );

  return result;
}

export async function startSessionFromVote(input: {
  guildId: string;
  managerId: string;
  allowPartial?: boolean;
}): Promise<WithId<SessionDocument> | null> {
  const now = new Date();
  const currentSession: CurrentSession = {
    sessionId: newSessionId(),
    managerId: input.managerId,
    startedBy: input.managerId,
    startedAt: now,
    startMethod: "VOTE",
    overrideReason: null
  };
  const filter: Filter<SessionDocument> = input.allowPartial
    ? {
        guildId: input.guildId,
        status: "OFFLINE",
        $or: [{ "vote.passed": true }, { "vote.active": true, "vote.voters.0": { $exists: true } }]
      }
    : { guildId: input.guildId, status: "OFFLINE", "vote.passed": true };
  const result = await collection().findOneAndUpdate(
    filter,
    {
      $set: {
        status: "ONLINE",
        currentSession,
        vote: emptyVote(),
        lastBoostAt: null,
        updatedAt: now
      }
    },
    { returnDocument: "after" }
  );

  return result;
}

export async function startSessionWithoutVote(input: {
  guildId: string;
  managerId: string;
  reason: string;
}): Promise<WithId<SessionDocument> | null> {
  const now = new Date();
  const currentSession: CurrentSession = {
    sessionId: newSessionId(),
    managerId: input.managerId,
    startedBy: input.managerId,
    startedAt: now,
    startMethod: "BOE_OVERRIDE",
    overrideReason: input.reason
  };
  const result = await collection().findOneAndUpdate(
    { guildId: input.guildId, status: "OFFLINE" },
    {
      $set: {
        status: "ONLINE",
        currentSession,
        vote: emptyVote(),
        lastBoostAt: null,
        updatedAt: now
      }
    },
    { returnDocument: "after" }
  );

  return result;
}

export async function setSessionBoosted(guildId: string): Promise<WithId<SessionDocument> | null> {
  const result = await collection().findOneAndUpdate(
    { guildId, status: "ONLINE" },
    { $set: { lastBoostAt: new Date(), updatedAt: new Date() } },
    { returnDocument: "after" }
  );

  return result;
}

export async function shutdownSession(input: {
  guildId: string;
  endedBy: string;
}): Promise<{ before: WithId<SessionDocument>; after: WithId<SessionDocument> } | null> {
  const before = await getSessionState(input.guildId);

  if (before.status !== "ONLINE" || !before.currentSession) {
    return null;
  }

  const now = new Date();
  const completedSession: CompletedSession = {
    ...before.currentSession,
    endedAt: now,
    endedBy: input.endedBy
  };

  await collection().updateOne(
    { guildId: input.guildId, status: "ONLINE", "currentSession.sessionId": before.currentSession.sessionId },
    {
      $set: {
        status: "OFFLINE",
        currentSession: null,
        vote: emptyVote(),
        lastBoostAt: null,
        updatedAt: now
      },
      $push: { completedSessions: completedSession }
    }
  );

  return { before, after: await getSessionState(input.guildId) };
}
