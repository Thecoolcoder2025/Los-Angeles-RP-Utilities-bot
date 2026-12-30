import type { GuildMember } from "discord.js";
import type { InfractionType } from "../database/infractionRepository.js";
import {
  retirementExtraRemovedRoleIds,
  retirementRoleCutoffId,
  retirementRoles,
  staffBlacklistInfractionRoleId,
  staffBlacklistRoleId
} from "../config/staffManagement.js";
import { hasAnyRole } from "./permissions.js";

/** An error whose message is safe to show to the command user. */
export class StaffRoleUpdateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StaffRoleUpdateError";
  }
}

type RoleChanges = { removedRoleIds: string[]; addedRoleIds: string[] };

/** Removes the member's staff roles and gives them the matching retirement roles. */
export async function applyRetirementRoles(member: GuildMember): Promise<RoleChanges> {
  return removeStaffRoles(member, "Staff retirement", (freshMember) =>
    retirementRoles.filter((entry) => hasAnyRole(freshMember, entry.qualifyingRoleIds))
  );
}

/**
 * Termination and Staff Blacklist remove the same roles as a retirement, without giving retirement roles.
 * Staff Blacklist also gives the blacklist role. Other types change nothing and return null.
 */
export async function applyInfractionRoles(member: GuildMember, type: InfractionType): Promise<RoleChanges | null> {
  if (type === "Termination") {
    return removeStaffRoles(member, "Staff termination", () => []);
  }

  if (type === "Staff Blacklist") {
    return removeStaffRoles(member, "Staff blacklist", () => [
      { name: "Staff Blacklist", roleId: staffBlacklistInfractionRoleId }
    ]);
  }

  return null;
}

async function removeStaffRoles(
  member: GuildMember,
  auditReason: string,
  getRolesToAdd: (freshMember: GuildMember) => { name: string; roleId: string }[]
): Promise<RoleChanges> {
  const { guild } = member;
  const freshMember = await guild.members.fetch({ user: member.id, force: true });
  const guildRoles = await guild.roles.fetch();
  const cutoffRole = guildRoles.get(retirementRoleCutoffId);

  if (!cutoffRole) {
    throw new StaffRoleUpdateError(`The staff cutoff role (${retirementRoleCutoffId}) could not be found in this server.`);
  }

  // The blacklist roles must survive, or leaving the team would lift a blacklist.
  const keptRoleIds = new Set([
    ...retirementRoles.map((role) => role.roleId),
    staffBlacklistRoleId,
    staffBlacklistInfractionRoleId
  ]);

  // Managed roles (Server Booster, integrations) cannot be removed by a bot.
  const rolesToRemove = freshMember.roles.cache.filter(
    (role) =>
      !role.managed &&
      !keptRoleIds.has(role.id) &&
      (role.comparePositionTo(cutoffRole) > 0 || retirementExtraRemovedRoleIds.includes(role.id))
  );

  const rolesToAdd = getRolesToAdd(freshMember)
    .filter((entry) => !freshMember.roles.cache.has(entry.roleId))
    .map((entry) => {
      const role = guildRoles.get(entry.roleId);

      if (!role) {
        throw new StaffRoleUpdateError(`The ${entry.name} role (${entry.roleId}) could not be found in this server.`);
      }

      return role;
    });

  const blockedRoles = [...rolesToRemove.values(), ...rolesToAdd].filter((role) => !role.editable);

  if (blockedRoles.length > 0) {
    const shown = blockedRoles.slice(0, 20).map((role) => `<@&${role.id}>`).join(", ");
    throw new StaffRoleUpdateError(
      `No roles were changed. The bot needs Manage Roles, and its own role must be above: ${shown}`
    );
  }

  // One request, so a failure can never leave the member with only half of the changes.
  const remainingRoleIds = freshMember.roles.cache.filter((role) => !rolesToRemove.has(role.id)).map((role) => role.id);
  await freshMember.roles.set([...remainingRoleIds, ...rolesToAdd.map((role) => role.id)], auditReason);

  return {
    removedRoleIds: [...rolesToRemove.keys()],
    addedRoleIds: rolesToAdd.map((role) => role.id)
  };
}
