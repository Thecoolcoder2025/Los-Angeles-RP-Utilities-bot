import type { GuildMember, Role } from "discord.js";
import { chainOfCommand, staffBoards, type StaffBoard } from "../config/staffManagement.js";
import { getHighestStaffRank, type RankResult } from "./permissions.js";

export type BoardResult = {
  name: string;
  boardRoleId: string;
  rankRoleIds: string[];
};

export type PromotionRoleChangeResult = {
  previousRank: RankResult | null;
  previousBoard: BoardResult | null;
  newRank: RankResult;
  newBoard: BoardResult | null;
  removedRoleIds: string[];
  addedRoleIds: string[];
};

export class PromotionRoleUpdateError extends Error {
  details?: unknown;

  constructor(message: string) {
    super(message);
    this.name = "PromotionRoleUpdateError";
  }
}

function configuredRankRoleIds(board: StaffBoard): string[] {
  return board.rankNames
    .map((rankName) => chainOfCommand.find((rank) => rank.name === rankName)?.roleId)
    .filter((roleId): roleId is string => Boolean(roleId));
}

function configuredBoardRoleId(board: StaffBoard): string {
  return board.boardRoleId || chainOfCommand.find((rank) => rank.name === board.name)?.roleId || "";
}

function toBoardResult(board: StaffBoard): BoardResult {
  return {
    name: board.name,
    boardRoleId: configuredBoardRoleId(board),
    rankRoleIds: configuredRankRoleIds(board)
  };
}

function allConfiguredStaffRankRoleIds(): string[] {
  return staffBoards.flatMap((board) => configuredRankRoleIds(board));
}

function allConfiguredBoardRoleIds(): string[] {
  return staffBoards.map((board) => configuredBoardRoleId(board)).filter(Boolean);
}

async function fetchFreshMember(member: GuildMember): Promise<GuildMember> {
  return member.guild.members.fetch({ user: member.id, force: true });
}

export function getBoardForRank(roleId: string): BoardResult | null {
  if (!roleId) {
    return null;
  }

  const board = staffBoards.find((staffBoard) => configuredRankRoleIds(staffBoard).includes(roleId));
  return board ? toBoardResult(board) : null;
}

export function getCurrentStaffRank(member: GuildMember): RankResult | null {
  return getHighestStaffRank(member);
}

export function getCurrentBoard(member: GuildMember): BoardResult | null {
  const boardByBoardRole = staffBoards.find(
    (board) => configuredBoardRoleId(board) && member.roles.cache.has(configuredBoardRoleId(board))
  );

  if (boardByBoardRole) {
    return toBoardResult(boardByBoardRole);
  }

  const currentRank = getCurrentStaffRank(member);
  return currentRank ? getBoardForRank(currentRank.roleId) : null;
}

export function getConfiguredPromotionRank(role: Role): RankResult | null {
  const position = chainOfCommand.findIndex((rank) => rank.roleId === role.id);
  const rank = chainOfCommand[position];

  if (position === -1 || !rank) {
    return null;
  }

  return {
    name: rank.name,
    roleId: rank.roleId,
    position
  };
}

export async function applyPromotionRoles(
  member: GuildMember,
  newRankRole: Role
): Promise<PromotionRoleChangeResult> {
  const freshMember = await fetchFreshMember(member);
  const newRank = getConfiguredPromotionRank(newRankRole);

  if (!newRank) {
    throw new Error(`Role ${newRankRole.id} is not configured as a staff rank.`);
  }

  const previousRank = getCurrentStaffRank(freshMember);
  const previousBoard = getCurrentBoard(freshMember);
  const newBoard = getBoardForRank(newRank.roleId);
  const removedRoleIds = new Set<string>();
  const addedRoleIds = new Set<string>();

  for (const roleId of allConfiguredStaffRankRoleIds()) {
    if (roleId !== newRank.roleId && freshMember.roles.cache.has(roleId)) {
      removedRoleIds.add(roleId);
    }
  }

  for (const roleId of allConfiguredBoardRoleIds()) {
    if (roleId !== newBoard?.boardRoleId && freshMember.roles.cache.has(roleId)) {
      removedRoleIds.add(roleId);
    }
  }

  if (!freshMember.roles.cache.has(newRank.roleId)) {
    addedRoleIds.add(newRank.roleId);
  }

  if (newBoard?.boardRoleId && !freshMember.roles.cache.has(newBoard.boardRoleId)) {
    addedRoleIds.add(newBoard.boardRoleId);
  }

  const rolesToRemove = [...removedRoleIds];
  const rolesToAdd = [...addedRoleIds];
  let updatedMember = freshMember;

  if (rolesToRemove.length > 0) {
    updatedMember = await freshMember.roles.remove(rolesToRemove, "Automatic staff promotion role management").catch((error) => {
      const updateError = new PromotionRoleUpdateError(
        `Could not remove old staff roles. Check that the bot has Manage Roles and is above the target roles. ${error instanceof Error ? error.message : ""}`
      );
      updateError.details = { rolesToRemove, discordError: error };
      throw updateError;
    });
  }

  if (rolesToAdd.length > 0) {
    updatedMember = await updatedMember.roles.add(rolesToAdd, "Automatic staff promotion role management").catch((error) => {
      const updateError = new PromotionRoleUpdateError(
        `Could not add new staff roles. Check that the bot has Manage Roles and is above the target roles. ${error instanceof Error ? error.message : ""}`
      );
      updateError.details = { rolesToAdd, discordError: error };
      throw updateError;
    });
  }

  const refreshedMember = await fetchFreshMember(updatedMember);

  if (!refreshedMember.roles.cache.has(newRank.roleId)) {
    const updateError = new PromotionRoleUpdateError("Role update verification failed: target member does not have the new staff rank.");
    updateError.details = { expectedRoleId: newRank.roleId, memberRoleIds: [...refreshedMember.roles.cache.keys()] };
    throw updateError;
  }

  if (newBoard?.boardRoleId && !refreshedMember.roles.cache.has(newBoard.boardRoleId)) {
    const updateError = new PromotionRoleUpdateError("Role update verification failed: target member does not have the new board role.");
    updateError.details = { expectedRoleId: newBoard.boardRoleId, memberRoleIds: [...refreshedMember.roles.cache.keys()] };
    throw updateError;
  }

  return {
    previousRank,
    previousBoard,
    newRank,
    newBoard,
    removedRoleIds: rolesToRemove,
    addedRoleIds: rolesToAdd
  };
}
