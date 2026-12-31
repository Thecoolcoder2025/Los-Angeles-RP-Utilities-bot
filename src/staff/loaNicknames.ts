import type { GuildMember } from "discord.js";
import { setLoaNickname, type LoaDocument } from "../database/loaRepository.js";
import { logger } from "../logger.js";

const loaPrefix = "LOA | ";
const maxNicknameLength = 32;

function withoutAfk(name: string): string {
  return name.replace(/^\[AFK\]\s*/i, "");
}

function withoutLoa(name: string): string {
  return name.replace(/^LOA\s*\|\s*/i, "");
}

/** Discord never lets a bot rename the server owner. */
function canRename(member: GuildMember): boolean {
  if (!member.manageable) {
    logger.warn("LOA nickname was not changed because the bot may not rename this member", { userId: member.id });
  }

  return member.manageable;
}

/** Changes "F | Name" to "LOA | F | Name". A problem here never stops the LOA. */
export async function applyLoaNickname(member: GuildMember, caseNumber: number): Promise<void> {
  if (!canRename(member)) {
    return;
  }

  try {
    const previous = member.nickname ? withoutLoa(withoutAfk(member.nickname)) || null : null;
    const name = previous ?? withoutLoa(member.displayName);
    const applied = `${loaPrefix}${name}`.slice(0, maxNicknameLength).trim();

    // Saved first, because long names are cut and could not be restored without it.
    await setLoaNickname(caseNumber, { previous, applied });
    await member.setNickname(applied, "LOA started");
  } catch (error) {
    logger.warn("Could not set LOA nickname", { userId: member.id, error });
  }
}

/** Gives the old name back. A new name that was set during the LOA is kept. */
export async function restoreLoaNickname(member: GuildMember, saved: LoaDocument["nickname"]): Promise<void> {
  const current = withoutAfk(member.nickname ?? "");
  const withoutPrefix = withoutLoa(current);

  if (current === withoutPrefix || !canRename(member)) {
    return;
  }

  try {
    // /afk can cut the name further, so the start of the saved name is enough.
    const isUnchanged = saved?.applied.startsWith(current) ?? false;
    await member.setNickname(isUnchanged && saved ? saved.previous : withoutPrefix || null, "LOA ended");
  } catch (error) {
    logger.warn("Could not restore nickname after LOA", { userId: member.id, error });
  }
}
