import { config } from "dotenv";

// VS Code terminals can hold old .env values from when they were opened, so the file always wins.
config({ override: true });

type EnvConfig = {
  discordToken: string;
  discordClientId: string;
  discordGuildId?: string;
  mongodbUri: string;
  mongodbDatabase: string;
  logLevel: "debug" | "info" | "warn" | "error";
  promotionLogChannelId?: string;
  infractionLogChannelId?: string;
  commandLogChannelId?: string;
  suggestionChannelId?: string;
  suggestionLogChannelId?: string;
  activityCheckChannelId?: string;
  ticketLogChannelId?: string;
  sessionsChannelId?: string;
  sessionLogChannelId?: string;
  sessionManagerRoleIds: string[];
  boeRoleIds: string[];
  sessionNotificationRoleId?: string;
  sessionPingRoleId?: string;
  sessionStaffBoardPingRoleIds: string[];
  sessionVotesRequired: number;
  sessionBoostCooldownMinutes: number;
  erlcServerName: string;
  erlcServerOwner: string;
  erlcServerCode: string;
  erlcApiKey?: string;
  erlcApiBaseUrl: string;
};

const allowedLogLevels = ["debug", "info", "warn", "error"] as const;

function required(name: string): string {
  const value = process.env[name]?.trim();

  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

function optional(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value || undefined;
}

function optionalList(name: string): string[] {
  return (optional(name) ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

function optionalInteger(name: string, fallback: number): number {
  const value = optional(name);

  if (!value) {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);

  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`Invalid ${name} "${value}". Use a positive whole number.`);
  }

  return parsed;
}

function readLogLevel(): EnvConfig["logLevel"] {
  const value = optional("LOG_LEVEL") ?? "info";

  if (!allowedLogLevels.includes(value as EnvConfig["logLevel"])) {
    throw new Error(`Invalid LOG_LEVEL "${value}". Use one of: ${allowedLogLevels.join(", ")}`);
  }

  return value as EnvConfig["logLevel"];
}

export const env: EnvConfig = {
  discordToken: required("DISCORD_TOKEN"),
  discordClientId: required("DISCORD_CLIENT_ID"),
  discordGuildId: optional("DISCORD_GUILD_ID"),
  mongodbUri: required("MONGODB_URI"),
  mongodbDatabase: optional("MONGODB_DATABASE") ?? "los_angeles_rp_utilities",
  logLevel: readLogLevel(),
  promotionLogChannelId: optional("PROMOTION_LOG_CHANNEL_ID"),
  infractionLogChannelId: optional("INFRACTION_LOG_CHANNEL_ID"),
  commandLogChannelId: optional("COMMAND_LOG_CHANNEL_ID"),
  suggestionChannelId: optional("SUGGESTION_CHANNEL_ID"),
  suggestionLogChannelId: optional("SUGGESTION_LOG_CHANNEL_ID"),
  activityCheckChannelId: optional("ACTIVITY_CHECK_CHANNEL_ID"),
  ticketLogChannelId: optional("TICKET_LOG_CHANNEL_ID"),
  sessionsChannelId: optional("SESSIONS_CHANNEL_ID"),
  sessionLogChannelId: optional("SESSION_LOG_CHANNEL_ID"),
  sessionManagerRoleIds: optionalList("SESSION_MANAGER_ROLE_IDS"),
  boeRoleIds: optionalList("BOE_ROLE_IDS"),
  sessionNotificationRoleId: optional("SESSION_NOTIFICATION_ROLE_ID"),
  sessionPingRoleId: optional("SESSION_PING_ROLE_ID"),
  sessionStaffBoardPingRoleIds: optionalList("SESSION_STAFF_BOARD_PING_ROLE_IDS"),
  sessionVotesRequired: optionalInteger("SESSION_VOTES_REQUIRED", 8),
  sessionBoostCooldownMinutes: optionalInteger("SESSION_BOOST_COOLDOWN_MINUTES", 15),
  erlcServerName: optional("ERLC_SERVER_NAME") ?? "New York Roleplay",
  erlcServerOwner: optional("ERLC_SERVER_OWNER") ?? "DenLilleUdforsker",
  erlcServerCode: optional("ERLC_SERVER_CODE") ?? "Not configured",
  erlcApiKey: optional("ERLC_API_KEY"),
  erlcApiBaseUrl: optional("ERLC_API_BASE_URL") ?? "https://api.erlc.gg"
};
