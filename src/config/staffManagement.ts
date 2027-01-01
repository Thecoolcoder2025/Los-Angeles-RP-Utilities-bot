export type StaffRank = {
  name: string;
  roleId: string;
};

export type StaffBoard = {
  name: string;
  boardRoleId: string;
  rankNames: string[];
};

export const chainOfCommand: StaffRank[] = [
  // Fill in real Discord role IDs. Keep this ordered from LOWEST authority to HIGHEST authority.
  // Board of Moderation is intentionally not included as a Chain of Command rank.
  { name: "Board of Moderation", roleId: "1516441420037226607" },
  { name: "Trainee Moderator", roleId: "1516441445441994843" },
  { name: "Trial Moderator", roleId: "1516441440996163774" },
  { name: "Junior Moderator", roleId: "1516441436587819120" },
  { name: "Moderator", roleId: "1516441431907110924" },
  { name: "Senior Moderator", roleId: "1516441428237221898" },
  { name: "Head of Moderation", roleId: "1516441424155902104" },

  { name: "Board of Administration", roleId: "1516441394678599702" },
  { name: "Trial Administrator", roleId: "1516441415583010926" },
  { name: "Junior Administrator", roleId: "1516441411422130299" },
  { name: "Administrator", roleId: "1516441407089414176" },
  { name: "Senior Administrator", roleId: "1516441403239039047" },
  { name: "Head of Administration", roleId: "1516441398994407456" },

  { name: "Board of Internal Affairs", roleId: "1516441344095162478" },
  { name: "Trial Internal Affairs", roleId: "1516441373916528712" },
  { name: "Junior Internal Affairs", roleId: "1516441369592463360" },
  { name: "Internal Affairs", roleId: "1516441365586645092" },
  { name: "Senior Internal Affairs", roleId: "1516441361103192105" },
  { name: "Head of Internal Affairs", roleId: "1516441347995865140" },
  { name: "Internal Affairs Deputy Director", roleId: "1516441356896174130" },
  { name: "Internal Affairs Director (IA D)", roleId: "1516441352253214801" },

  { name: "Board of Management", roleId: "1538068207888240671" },
  { name: "Trial Management", roleId: "1516441339900854331" },
  { name: "Junior Management", roleId: "1516441332338397276" },
  { name: "Management", roleId: "1516441327863201922" },
  { name: "Senior Management", roleId: "1516441323673227305" },
  { name: "Deputy Head of Management", roleId: "1516441318975606995" },
  { name: "Head of Management", roleId: "1516441314726772766" },

  { name: "Board of Executives", roleId: "1516441293369381047" },
  { name: "Acting Head of Staff", roleId: "1523732553712795782" },
  { name: "Head of Staff", roleId: "1516441306082185336" },
  { name: "Deputy Community Manager", roleId: "1516441301652865056" },
  { name: "Acting Community Manager", roleId: "1523731296155734096" },
  { name: "Community Manager", roleId: "1516441297320415386" },

  { name: "Board of Directors", roleId: "1516441275287736420" },
  { name: "Assistant Director", roleId: "1516441288080232599" },
  { name: "Deputy Director", roleId: "1516441283600580628" },
  { name: "Acting Director", roleId: "1523729163880763404" },
  { name: "Director", roleId: "1516441279599218820" },

  { name: "Board of Foundership", roleId: "1516441255159271485" },
  { name: "Assistant Founder", roleId: "1516665091448373288" },
  { name: "Co-Founder", roleId: "1516441263082180659" },
  { name: "Acting Founder", roleId: "1523728629954121859" },
  { name: "Founder", roleId: "1516441259169026098" }
];

export const staffRanks = chainOfCommand;

export const staffBoards: StaffBoard[] = [
  {
    name: "Board of Moderation",
    boardRoleId: "",
    rankNames: [
      "Trainee Moderator",
      "Trial Moderator",
      "Junior Moderator",
      "Moderator",
      "Senior Moderator",
      "Head of Moderation"
    ]
  },
  {
    name: "Board of Administration",
    boardRoleId: "",
    rankNames: [
      "Trial Administrator",
      "Junior Administrator",
      "Administrator",
      "Senior Administrator",
      "Head of Administration"
    ]
  },
  {
    name: "Board of Internal Affairs",
    boardRoleId: "",
    rankNames: [
      "Trial Internal Affairs",
      "Junior Internal Affairs",
      "Internal Affairs",
      "Senior Internal Affairs",
      "Head of Internal Affairs",
      "Internal Affairs Deputy Director",
      "Internal Affairs Director (IA D)"
    ]
  },
  {
    name: "Board of Management",
    boardRoleId: "",
    rankNames: [
      "Trial Management",
      "Junior Management",
      "Management",
      "Senior Management",
      "Deputy Head of Management",
      "Head of Management"
    ]
  },
  {
    name: "Board of Executives",
    boardRoleId: "",
    rankNames: [
      "Acting Head of Staff",
      "Head of Staff",
      "Deputy Community Manager",
      "Acting Community Manager",
      "Community Manager"
    ]
  },
  {
    name: "Board of Directors",
    boardRoleId: "",
    rankNames: ["Assistant Director", "Deputy Director", "Acting Director", "Director"]
  },
  {
    name: "Board of Foundership",
    boardRoleId: "",
    rankNames: ["Assistant Founder", "Co-Founder", "Acting Founder", "Founder"]
  }
];

function roleIdsAtOrAbove(rankName: string): string[] {
  const startIndex = chainOfCommand.findIndex((rank) => rank.name === rankName);

  if (startIndex === -1) {
    throw new Error(`Could not find Chain of Command rank: ${rankName}`);
  }

  return chainOfCommand
    .slice(startIndex)
    .map((rank) => rank.roleId)
    .filter(Boolean);
}

export const internalAffairsAndAboveRoleIds = roleIdsAtOrAbove("Board of Internal Affairs");
// The "Board of ..." roles in HR and over. All of them are pinged in raid, nuke and almost banned alerts.
export const hrBoardRoleIds = chainOfCommand
  .filter(({ name, roleId }) => name.startsWith("Board of ") && internalAffairsAndAboveRoleIds.includes(roleId))
  .map(({ roleId }) => roleId);
export const boardOfModerationAndAboveRoleIds = roleIdsAtOrAbove("Board of Moderation");
export const administrationAndAboveRoleIds = roleIdsAtOrAbove("Board of Administration");
export const managementAndAboveRoleIds = roleIdsAtOrAbove("Board of Management");
export const executivesAndAboveRoleIds = roleIdsAtOrAbove("Board of Executives");
export const foundershipAndAboveRoleIds = roleIdsAtOrAbove("Board of Foundership");

export const chainOfCommandBypassRoleIds = [
  "1535575675669315586"
];

// /retirement removes every role the member has that sits above this role in the Discord role list.
export const retirementRoleCutoffId = "1531653178196754627";

// Removed on retirement wherever they sit in the role list.
export const retirementExtraRemovedRoleIds = ["1517133448446349403", "1516813155538440282", "1525112026685378570"];

// A retiring member gets the role of every group they belonged to, e.g. an SHR member also gets the HR and Staff roles.
export const retirementRoles = [
  { name: "Foundership", roleId: "1531653178196754627", qualifyingRoleIds: foundershipAndAboveRoleIds },
  { name: "SHR", roleId: "1531652627090378792", qualifyingRoleIds: executivesAndAboveRoleIds },
  { name: "HR", roleId: "1531652930275508306", qualifyingRoleIds: internalAffairsAndAboveRoleIds },
  { name: "Staff", roleId: "1531653041734815915", qualifyingRoleIds: boardOfModerationAndAboveRoleIds }
];

// Members with this role cannot use bot commands.
export const staffBlacklistRoleId = "1535989259922579496";
// Given to a member when they receive a Staff Blacklist infraction.
export const staffBlacklistInfractionRoleId = "1513091023008436356";
// Given to staff on LOA by /loa. Staff with this role are skipped in activity checks.
export const activityCheckLoaRoleId = "1501990923674849341";
// /loa posts requests and leaves here.
export const loaChannelId = "1501992217764429874";
// Given to staff who do not respond to an activity check.
export const activityCheckInfractionType = "Strike";
// Every completed moderation command (/mute, /kick, /ban ...) is logged here.
export const moderationLogChannelId = "1587934717779517450";
// Ban appeals are posted here.
export const banAppealChannelId = "1588530078072049664";
// Discord does not send button presses from banned people, unless they share another server with the bot.
// So they appeal in this channel in "New York Roleplay | Appeals". The link is in the ban DM and must never expire.
export const appealServerChannelId = "1588538617859543102";
export const appealServerInviteUrl = "https://discord.gg/2m5K5FkZC2";
// How long someone must wait after a denied ban appeal.
export const banAppealWaitMs = 14 * 24 * 60 * 60_000;
// Shown to people whose ban appeal was accepted.
export const serverInviteUrl = "https://discord.gg/AUq8twcdru";
// The AutoMod rules in Server Settings > AutoMod. What they block is changed there, not in the bot.
// Members get an automatic warning when one of these blocks their message, and a timeout if timeoutMs is set.
// The name, and blocks if it is set, are shown in /automod.
export const automodRules: { ruleId: string; name: string; blocks?: string; reason: string; showWord?: boolean; timeoutMs?: number }[] = [
  // "Bloker brugerdefinerede ord" (the bad words)
  { ruleId: "1570156198408495264", name: "Bad words", reason: "Used a blocked word", showWord: true, timeoutMs: 30 * 60_000 },
  // "Block invite links"
  { ruleId: "1588516308012507198", name: "Invite links", blocks: "Links to Discord servers", reason: "Sent a link to another Discord server" },
  // "Bloker ord. der normalt markeres som uønskede" (Discord's own list of slurs)
  { ruleId: "1528451352278204477", name: "Slurs", reason: "Used a slur", timeoutMs: 60 * 60_000 },
  // "Block Mention Spam"
  { ruleId: "1528444461963546835", name: "Mass ping", reason: "Pinged too many people in one message", timeoutMs: 10 * 60_000 }
];

// Someone who sends this many messages within this time gets a warning in the chat, and the messages are deleted.
export const spamMessageCount = 5;
export const spamWindowMs = 10_000;
// The same message this many times within this time is also spam. Messages shorter than the minimum, like "ok", are fine.
export const spamRepeatCount = 3;
export const spamRepeatWindowMs = 60_000;
export const spamRepeatMinLength = 5;
// One message with this many emojis or lines, or mostly written in capital letters, is also spam.
export const spamEmojiCount = 10;
export const spamLineCount = 15;
export const spamCapsMinLetters = 20;
export const spamCapsShare = 0.8;
// The first times only give a warning in the chat. This many times within this time gives a timeout and a /warn warning.
export const spamPunishCount = 3;
export const spamPunishWindowMs = 10 * 60_000;
export const spamTimeoutMs = 10 * 60_000;
export const spamReason = "Kept spamming";
// "Partnerships". Spam is not checked in its channels.
export const partnershipsCategoryId = "1536053672692416584";
// "New York Residents". Channels this role cannot see are staff channels (and tickets), where spam is not checked.
export const residentRoleId = "1507453784903782430";

// "Bypass Ping Foundership". Members who ping Foundership get a warning, except staff, this role and in tickets.
export const foundershipPingBypassRoleId = "1588524223335506153";
export const foundershipPingReason = "Pinged Foundership";

// What happens when a member reaches this many active warnings. Warnings removed with /unwarn do not count.
// Warnings and timeouts stop counting after this time. They can still be seen in /modlookup.
export const caseExpiryMs = 20 * 24 * 60 * 60_000;
export const warningTimeouts = [
  { warnings: 3, timeoutMs: 10 * 60_000 },
  { warnings: 6, timeoutMs: 30 * 60_000 },
  { warnings: 9, timeoutMs: 60 * 60_000 },
  { warnings: 12, timeoutMs: 24 * 60 * 60_000 }
];
// A member with this many timeouts is banned permanently. Timeouts from staff and from the bot both count.
export const timeoutBanCount = 9;
// At this many timeouts, HR is pinged in the mod log so they can talk to the member before the ban.
export const timeoutAlertCount = 7;
// "nuke-logs". Anti-nuke and anti-raid alerts are posted here.
export const securityLogChannelId = "1530894351910305824";

export type NukeAction =
  | "channelDelete"
  | "roleDelete"
  | "channelCreate"
  | "roleCreate"
  | "webhookCreate"
  | "removeMember"
  | "prune";
// Someone who does this many of one thing within this time loses their staff roles. The server owner is never stopped.
export const nukeWindowMs = 60_000;
export const nukeLimits: Record<NukeAction, { limit: number; label: string }> = {
  channelDelete: { limit: 5, label: "Deleted channels" },
  roleDelete: { limit: 5, label: "Deleted roles" },
  channelCreate: { limit: 10, label: "Created channels" },
  roleCreate: { limit: 10, label: "Created roles" },
  webhookCreate: { limit: 5, label: "Created webhooks" },
  removeMember: { limit: 5, label: "Banned or kicked members" },
  prune: { limit: 1, label: "Pruned members" }
};
// The bots on the server. They only give an alert, so for example a Xenon backup is not stopped. Other bots are kicked.
export const trustedBotIds = [
  "416358583220043796", // Xenon
  "497196352866877441", // Circle
  "500658624109084682", // Emoji.gg
  "530082442967646230", // Giveaway Boat
  "536991182035746816", // Wick
  "792842038332358656", // Discohook Utils
  "1043430551601811456", // Melonly
  "1462820530326474883", // CADLY
  "1573026758364758031" // Tropical CAD
];

// This many people joining within this time is a raid. Invites are paused, and new accounts are kicked in raid mode.
export const raidJoinCount = 10;
export const raidJoinWindowMs = 60_000;
export const raidModeMs = 10 * 60_000;
export const raidInvitePauseMs = 60 * 60_000;
export const raidMinAccountAgeMs = 7 * 24 * 60 * 60_000;

// A report about the week is posted here every Sunday at 18:00.
export const weeklyReportChannelId = "1588526951901954129";

// New members get a welcome message here.
export const welcomeChannelId = "1500426392087691337";

// /erlc info counts the members with this role as on duty.
export const onDutyRoleId = "1516779547838910564";

export const mediaPostedChannelId = "1525130143704551434";
export const mediaPostedCcRoleId = "1525133405052731402";
export const mediaPostedExtraAllowedRoleId = "1525125538342113321";
export const memberCountRoleId = "1507453784903782430";
export const ticketPanelChannelId = "1500486887243124736";
export const ticketGeneralSupportRoleId = "1544024081312256171";
export const ticketHrSupportRoleId = "1544024432316784680";
export const ticketLeadershipSupportRoleId = "1544024534980624468";
export const ticketGeneralCategoryId = "1538070581449195590";
export const ticketHrCategoryId = "1538070384119906326";
export const ticketLeadershipCategoryId = "1538070477510156298";

export const erlcCommandPermissionTiers = {
  mod: [
    ":h",
    ":m",
    ":pm",
    ":tp",
    ":bring",
    ":refresh",
    ":respawn",
    ":heal",
    ":jail",
    ":unjail",
    ":wanted",
    ":unwanted",
    ":load",
    ":modcall",
    ":free",
    ":startfire",
    ":stopfire",
    ":stopdumpsterfire"
  ],
  admin: [
    ":kick",
    ":ban",
    ":unban",
    ":kill",
    ":team",
    ":job",
    ":time",
    ":weather",
    ":pt",
    ":prty",
    ":down",
    ":loadlayout",
    ":unloadlayout"
  ],
  coOwner: [
    ":mod",
    ":unmod",
    ":admin",
    ":unadmin",
    ":shutdown",
    ":lock",
    ":unlock",
    ":helper",
    ":unhelper"
  ]
};

// These need a player in the game (teleport to yourself, or a list on your own screen), so /erlc run cannot use them.
export const erlcInGameOnlyCommands = [
  ":to",
  ":tocar",
  ":toatv",
  ":view",
  ":startnearfire",
  ":logs",
  ":killlogs",
  ":kl",
  ":bans",
  ":commands",
  ":cmds",
  ":helpers",
  ":mods",
  ":admins"
];

export const staffPermissions = {
  infract: [
    // Internal Affairs and every rank above it may use /infract.
    ...internalAffairsAndAboveRoleIds
  ],
  massInfractAllowedRoles: [
    // Internal Affairs and every rank above it may use /massinfract.
    ...internalAffairsAndAboveRoleIds
  ],
  promotionAllowedRoles: [
    // Management and every rank above it may use /promotion.
    ...managementAndAboveRoleIds
  ],
  massPromotionAllowedRoles: [
    // Management and every rank above it may use /masspromotion.
    ...managementAndAboveRoleIds
  ],
  promotionViewAllowedRoles: [
        ...managementAndAboveRoleIds
  ],
  viewInfractions: [
    ...internalAffairsAndAboveRoleIds
  ],
  appealInfractions: [
       ...managementAndAboveRoleIds
  ],
  revokeInfractions: [
        ...managementAndAboveRoleIds
  ],
  nicknameAllowedRoles: [
    // Management and every rank above it may use /nick.
    ...managementAndAboveRoleIds
  ],
  afkManagementAllowedRoles: [
    // Management and every rank above it may use /endafk.
    ...managementAndAboveRoleIds
  ],
  ticketManagementAllowedRoles: [
    // Management and every rank above it may manage ticket panels and ticket users.
    ...managementAndAboveRoleIds
  ],
  sayAllowedRoles: [
    // Foundership only may use /say.
    ...foundershipAndAboveRoleIds
  ],
  suggestionDecisionAllowedRoles: [
    // Foundership only may accept or deny suggestions.
    ...foundershipAndAboveRoleIds
  ],
  mediaPostedAllowedRoles: [
    // Foundership and the configured media-posted access role may use /media-posted.
    ...foundershipAndAboveRoleIds,
    mediaPostedExtraAllowedRoleId
  ],
  activityCheckAllowedRoles: [
    // Management and every rank above it may use /activity-check.
    ...managementAndAboveRoleIds
  ],
  loaManagementAllowedRoles: [
    // Board of Executives and every rank above it may accept, start, end and list LOAs.
    ...executivesAndAboveRoleIds
  ],
  adminCheckAllowedRoles: [
    // Foundership only may use /admin-check.
    ...foundershipAndAboveRoleIds
  ],
  banAppealAllowedRoles: [
    // Board of Executives and every rank above it may answer ban appeals and use /appeal-blacklist and /unban.
    // Members with Administrator may also do it.
    ...executivesAndAboveRoleIds
  ],
  automodBypassRoles: [
    // Board of Executives and every rank above it, and admins, get no automatic punishments.
    ...executivesAndAboveRoleIds
  ],
  moderationAllowedRoles: [
    // Internal Affairs and every rank above it may use the mute, deafen, timeout, kick and ban commands.
    // Members with Administrator may also use them.
    ...internalAffairsAndAboveRoleIds
  ],
  erlcModCommandAllowedRoles: [
    // Board of Moderation and every rank above it may run Mod-tier ER:LC API commands.
    ...boardOfModerationAndAboveRoleIds
  ],
  erlcAdminCommandAllowedRoles: [
    // Board of Administration and every rank above it may run Admin-tier ER:LC API commands.
    ...administrationAndAboveRoleIds
  ],
  erlcCoOwnerCommandAllowedRoles: [
    // BoE and every rank above it may run Co-owner-tier ER:LC API commands.
    ...executivesAndAboveRoleIds
  ],
  massInfract: [
    ...internalAffairsAndAboveRoleIds
  ]
};
