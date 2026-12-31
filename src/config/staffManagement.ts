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

  { name: "Board of Management", roleId: "1516441310247256226" },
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
