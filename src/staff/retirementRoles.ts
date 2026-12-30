import type { GuildMember } from "discord.js";
import { retirementExtraRemovedRoleIds, retirementRoleCutoffId, retirementRoles } from "../config/staffManagement.js";
import { hasAnyRole } from "./permissions.js";

/** An error whose message is safe to show to the command user. */
export class RetirementRoleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RetirementRoleError";
  }
}

export async function applyRetirementRoles(
  member: GuildMember
): Promise<{ removedRoleIds: string[]; addedRoleIds: string[] }> {
  const { guild } = member;
  const freshMember = await guild.members.fetch({ user: member.id, force: true });
  const guildRoles = await guild.roles.fetch();
  const cutoffRole = guildRoles.get(retirementRoleCutoffId);

  if (!cutoffRole) {
    throw new RetirementRoleError(`The retirement cutoff role (${retirementRoleCutoffId}) could not be found in this server.`);
  }

  const retirementRoleIds = new Set(retirementRoles.map((role) => role.roleId));

  // Managed roles (Server Booster, integrations) cannot be removed by a bot.
  const rolesToRemove = freshMember.roles.cache.filter(
    (role) =>
      !role.managed &&
      !retirementRoleIds.has(role.id) &&
      (role.comparePositionTo(cutoffRole) > 0 || retirementExtraRemovedRoleIds.includes(role.id))
  );

  const rolesToAdd = retirementRoles
    .filter((entry) => hasAnyRole(freshMember, entry.qualifyingRoleIds) && !freshMember.roles.cache.has(entry.roleId))
    .map((entry) => {
      const role = guildRoles.get(entry.roleId);

      if (!role) {
        throw new RetirementRoleError(`The ${entry.name} retirement role (${entry.roleId}) could not be found in this server.`);
      }

      return role;
    });

  const blockedRoles = [...rolesToRemove.values(), ...rolesToAdd].filter((role) => !role.editable);

  if (blockedRoles.length > 0) {
    const shown = blockedRoles.slice(0, 20).map((role) => `<@&${role.id}>`).join(", ");
    throw new RetirementRoleError(
      `No roles were changed. The bot needs Manage Roles, and its own role must be above: ${shown}`
    );
  }

  // One request, so a failure can never leave the member with only half of the changes.
  const remainingRoleIds = freshMember.roles.cache.filter((role) => !rolesToRemove.has(role.id)).map((role) => role.id);
  await freshMember.roles.set([...remainingRoleIds, ...rolesToAdd.map((role) => role.id)], "Staff retirement");

  return {
    removedRoleIds: [...rolesToRemove.keys()],
    addedRoleIds: rolesToAdd.map((role) => role.id)
  };
}
