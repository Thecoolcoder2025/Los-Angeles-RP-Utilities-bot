import type { Collection, WithId } from "mongodb";
import { mongo } from "./mongo.js";

export type TicketType = "general" | "hr" | "leadership";
export type TicketStatus = "Open" | "Closed";

export type TicketDocument = {
  guildId: string;
  channelId: string;
  ownerId: string;
  type: TicketType;
  reason: string;
  status: TicketStatus;
  claimedBy?: string | null;
  openingMessageId?: string | null;
  closeRequestBy?: string | null;
  closeRequestReason?: string | null;
  closeRequestMessageId?: string | null;
  closeRequestCreatedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
  closedAt?: Date | null;
  closedBy?: string | null;
  closeReason?: string | null;
};

function collection(): Collection<TicketDocument> {
  return mongo.db().collection<TicketDocument>("tickets");
}

let indexesReady: Promise<string> | null = null;

function ensureTicketIndexes(): Promise<string> {
  indexesReady ??= collection().createIndex(
    { guildId: 1, ownerId: 1, status: 1 },
    {
      name: "one_open_ticket_per_owner",
      unique: true,
      partialFilterExpression: { status: "Open" }
    }
  );

  return indexesReady;
}

export async function createTicket(input: {
  guildId: string;
  channelId: string;
  ownerId: string;
  type: TicketType;
  reason: string;
}): Promise<WithId<TicketDocument>> {
  const now = new Date();
  await ensureTicketIndexes();

  await collection().insertOne({
    guildId: input.guildId,
    channelId: input.channelId,
    ownerId: input.ownerId,
    type: input.type,
    reason: input.reason,
    status: "Open",
    claimedBy: null,
    openingMessageId: null,
    closeRequestBy: null,
    closeRequestReason: null,
    closeRequestMessageId: null,
    closeRequestCreatedAt: null,
    createdAt: now,
    updatedAt: now,
    closedAt: null,
    closedBy: null,
    closeReason: null
  });

  const ticket = await findTicketByChannel(input.guildId, input.channelId);

  if (!ticket) {
    throw new Error("Ticket was not saved.");
  }

  return ticket;
}

export async function setTicketOpeningMessageId(
  guildId: string,
  channelId: string,
  openingMessageId: string
): Promise<WithId<TicketDocument> | null> {
  const now = new Date();
  await collection().updateOne(
    { guildId, channelId, status: "Open" },
    { $set: { openingMessageId, updatedAt: now } }
  );
  return findTicketByChannel(guildId, channelId);
}

export async function setTicketCloseRequest(input: {
  guildId: string;
  channelId: string;
  requestedBy: string;
  reason: string;
  messageId: string;
}): Promise<WithId<TicketDocument> | null> {
  const now = new Date();
  await collection().updateOne(
    { guildId: input.guildId, channelId: input.channelId, status: "Open" },
    {
      $set: {
        closeRequestBy: input.requestedBy,
        closeRequestReason: input.reason,
        closeRequestMessageId: input.messageId,
        closeRequestCreatedAt: now,
        updatedAt: now
      }
    }
  );
  return findTicketByChannel(input.guildId, input.channelId);
}

export async function clearTicketCloseRequest(guildId: string, channelId: string): Promise<WithId<TicketDocument> | null> {
  const now = new Date();
  await collection().updateOne(
    { guildId, channelId, status: "Open" },
    {
      $set: {
        closeRequestBy: null,
        closeRequestReason: null,
        closeRequestMessageId: null,
        closeRequestCreatedAt: null,
        updatedAt: now
      }
    }
  );
  return findTicketByChannel(guildId, channelId);
}

export async function findOpenTicketByOwner(guildId: string, ownerId: string): Promise<WithId<TicketDocument> | null> {
  return collection().findOne({ guildId, ownerId, status: "Open" });
}

export async function findTicketByChannel(guildId: string, channelId: string): Promise<WithId<TicketDocument> | null> {
  return collection().findOne({ guildId, channelId, status: "Open" });
}

export async function setTicketType(
  guildId: string,
  channelId: string,
  type: TicketType
): Promise<WithId<TicketDocument> | null> {
  const now = new Date();
  await collection().updateOne({ guildId, channelId, status: "Open" }, { $set: { type, updatedAt: now } });
  return findTicketByChannel(guildId, channelId);
}

export async function claimTicket(
  guildId: string,
  channelId: string,
  userId: string
): Promise<WithId<TicketDocument> | null> {
  const now = new Date();
  await collection().updateOne(
    { guildId, channelId, status: "Open", claimedBy: { $in: [null, undefined] } },
    { $set: { claimedBy: userId, updatedAt: now } }
  );
  return findTicketByChannel(guildId, channelId);
}

export async function unclaimTicket(guildId: string, channelId: string): Promise<WithId<TicketDocument> | null> {
  const now = new Date();
  await collection().updateOne(
    { guildId, channelId, status: "Open" },
    { $set: { claimedBy: null, updatedAt: now } }
  );
  return findTicketByChannel(guildId, channelId);
}

export async function closeTicket(guildId: string, channelId: string, closedBy: string, closeReason: string): Promise<void> {
  const now = new Date();
  await collection().updateOne(
    { guildId, channelId, status: "Open" },
    {
      $set: {
        status: "Closed",
        closedAt: now,
        closedBy,
        closeReason,
        updatedAt: now
      }
    }
  );
}
