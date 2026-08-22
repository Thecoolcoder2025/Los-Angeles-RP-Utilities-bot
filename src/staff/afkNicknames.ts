import type { GuildMember } from "discord.js";
import { logger } from "../logger.js";

const afkPrefix = "[AFK]";
const maxNicknameLength = 32;

function removeAfkPrefix(value: string): string {
  return value.replace(/^\[AFK\]\s*/i, "").trim();
}

function afkNicknameFor(member: GuildMember): string {
  const baseName = removeAfkPrefix(member.displayName) || member.user.username;
  const availableLength = maxNicknameLength - afkPrefix.length - 1;
  return `${afkPrefix} ${baseName.slice(0, availableLength)}`;
}

export async function applyAfkNickname(member: GuildMember): Promise<boolean> {
  if (!member.manageable) {
    logger.warn("Could not set AFK nickname because member is not manageable", {
      userId: member.id,
      guildId: member.guild.id
    });
    return false;
  }

  const nickname = afkNicknameFor(member);

  if (member.displayName === nickname) {
    return true;
  }

  try {
    await member.setNickname(nickname, "AFK status enabled");
    return true;
  } catch (error) {
    logger.warn("Failed to set AFK nickname", {
      userId: member.id,
      guildId: member.guild.id,
      error
    });
    return false;
  }
}

export async function restoreAfkNickname(member: GuildMember, previousNickname?: string | null): Promise<boolean> {
  if (!member.manageable) {
    logger.warn("Could not restore AFK nickname because member is not manageable", {
      userId: member.id,
      guildId: member.guild.id
    });
    return false;
  }

  const currentNickname = member.nickname ?? member.user.username;

  if (!currentNickname.match(/^\[AFK\]\s*/i)) {
    return true;
  }

  try {
    await member.setNickname(previousNickname ?? null, "AFK status removed");
    return true;
  } catch (error) {
    logger.warn("Failed to restore AFK nickname", {
      userId: member.id,
      guildId: member.guild.id,
      error
    });
    return false;
  }
}
