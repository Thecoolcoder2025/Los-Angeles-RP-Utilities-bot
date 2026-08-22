import { env } from "../config/env.js";
import { logger } from "../logger.js";

export type ErlcServerQuery = {
  Players?: boolean;
  Staff?: boolean;
  JoinLogs?: boolean;
  Queue?: boolean;
  KillLogs?: boolean;
  CommandLogs?: boolean;
  ModCalls?: boolean;
  EmergencyCalls?: boolean;
  Vehicles?: boolean;
};

export type ErlcPlayer = {
  Player: string;
  Permission?: string;
  Callsign?: string | null;
  Team?: string;
  WantedStars?: number;
  Location?: {
    LocationX?: number;
    LocationZ?: number;
    PostalCode?: string;
    StreetName?: string;
    BuildingNumber?: string;
  };
};

export type ErlcVehicle = {
  Name?: string;
  Owner?: string;
  Plate?: string;
  Texture?: string;
  ColorHex?: string;
  ColorName?: string;
};

export type ErlcServerInfo = {
  Name?: string;
  OwnerId?: number;
  CoOwnerIds?: number[];
  CurrentPlayers?: number;
  MaxPlayers?: number;
  JoinKey?: string;
  AccVerifiedReq?: string;
  TeamBalance?: boolean;
  Players?: ErlcPlayer[];
  Staff?: {
    Admins?: Record<string, string>;
    Mods?: Record<string, string>;
    Helpers?: Record<string, string>;
  };
  JoinLogs?: { Join?: boolean; Timestamp?: number; Player?: string }[];
  Queue?: number[];
  KillLogs?: { Killed?: string; Timestamp?: number; Killer?: string }[];
  CommandLogs?: { Player?: string; Timestamp?: number; Command?: string }[];
  ModCalls?: { Caller?: string; Moderator?: string; Timestamp?: number }[];
  EmergencyCalls?: {
    Team?: string;
    Caller?: number | string;
    Players?: unknown[];
    Position?: number[];
    StartedAt?: number;
    CallNumber?: number;
    Description?: string;
    PositionDescriptor?: string;
  }[];
  Vehicles?: ErlcVehicle[];
};

type CacheEntry = {
  expiresAt: number;
  data: ErlcServerInfo;
};

const cache = new Map<string, CacheEntry>();
const cacheMs = 15_000;

function requireApiKey(): string {
  if (!env.erlcApiKey) {
    throw new Error("ERLC_API_KEY is not configured.");
  }

  return env.erlcApiKey;
}

function queryKey(query: ErlcServerQuery): string {
  return Object.entries(query)
    .filter(([, enabled]) => enabled)
    .map(([key]) => key)
    .sort()
    .join(",");
}

function serverUrl(path: string): URL {
  return new URL(path, env.erlcApiBaseUrl);
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();

  if (!text) {
    return null;
  }

  try {
    return JSON.parse(text);
  } catch {
    return { message: text };
  }
}

function errorMessage(status: number, body: unknown): string {
  if (body && typeof body === "object") {
    const record = body as Record<string, unknown>;
    const message = typeof record.message === "string" ? record.message : undefined;
    const code = record.code !== undefined ? ` (${String(record.code)})` : "";

    if (message) {
      return `ER:LC API error ${status}${code}: ${message}`;
    }
  }

  return `ER:LC API error ${status}.`;
}

export async function fetchErlcServer(query: ErlcServerQuery = {}): Promise<ErlcServerInfo> {
  const key = queryKey(query);
  const cached = cache.get(key);

  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const url = serverUrl("/v2/server");

  for (const [name, enabled] of Object.entries(query)) {
    if (enabled) {
      url.searchParams.set(name, "true");
    }
  }

  const response = await fetch(url, {
    method: "GET",
    headers: {
      "server-key": requireApiKey()
    },
    signal: AbortSignal.timeout(10_000)
  });
  const body = await readJson(response);

  if (!response.ok) {
    throw new Error(errorMessage(response.status, body));
  }

  const data = body as ErlcServerInfo;
  cache.set(key, { data, expiresAt: Date.now() + cacheMs });
  return data;
}

export async function runErlcCommand(command: string): Promise<string> {
  const url = serverUrl("/v2/server/command");
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "server-key": requireApiKey()
    },
    body: JSON.stringify({ command }),
    signal: AbortSignal.timeout(10_000)
  });
  const body = await readJson(response);

  logger.info("ER:LC command API response", {
    endpoint: url.pathname,
    status: response.status,
    ok: response.ok,
    body
  });

  if (!response.ok) {
    throw new Error(errorMessage(response.status, body));
  }

  if (body && typeof body === "object" && typeof (body as Record<string, unknown>).message === "string") {
    return (body as { message: string }).message;
  }

  return "Success";
}

export function splitPlayer(value: string | undefined): { name: string; id: string } {
  if (!value) {
    return { name: "Unknown", id: "Unknown" };
  }

  const [name, id] = value.split(":");
  return { name: name || "Unknown", id: id || "Unknown" };
}
