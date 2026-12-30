# Los Angeles RP Utilities Bot

Et simpelt fundament til en Discord-bot med TypeScript, `discord.js` og MongoDB Atlas.

## Første installation

1. Installer Node.js 20 eller nyere fra <https://nodejs.org>.
2. Åbn PowerShell i projektmappen:
   `C:\Users\Ebbe\Desktop\Los Angeles RP Utilities bot`
3. Installer dependencies:
   ```powershell
   npm.cmd install
   ```
4. Kopier `.env.example` til `.env`.

## Environment variables

`.env` skal indeholde:

```env
DISCORD_TOKEN=
DISCORD_CLIENT_ID=
DISCORD_GUILD_ID=
MONGODB_URI=
MONGODB_DATABASE=los_angeles_rp_utilities
LOG_LEVEL=info
INFRACTION_LOG_CHANNEL_ID=
```

Commit aldrig `.env`. Den er ignoreret af `.gitignore`.

`INFRACTION_LOG_CHANNEL_ID` er valgfri. Hvis den er sat, sender botten nye infraction-cases til den kanal.

## Discord Setup

1. Gå til <https://discord.com/developers/applications>.
2. Klik **New Application**, eller vælg din eksisterende applikation.
3. Gå til **Bot** i venstremenuen.
4. Klik **Reset Token** eller **View Token**, og indsæt token lokalt i `.env` som `DISCORD_TOKEN`. Send ikke token i chatten.
5. Gå til **OAuth2** -> **General**.
6. Kopiér **Client ID** og indsæt den i `.env` som `DISCORD_CLIENT_ID`.
7. Find din Discord-server ID:
   - Åbn Discord.
   - Gå til **User Settings** -> **Advanced**.
   - Slå **Developer Mode** til.
   - Højreklik på serveren -> **Copy Server ID**.
   - Indsæt værdien i `.env` som `DISCORD_GUILD_ID`.
8. Gå til **OAuth2** -> **URL Generator**.
9. Vælg scopes: `bot` og `applications.commands`.
10. Vælg bot permission: `Send Messages`.
11. Åbn den genererede URL nederst, vælg din server, og inviter botten.

## MongoDB Atlas Setup

1. Gå til <https://cloud.mongodb.com>.
2. Vælg dit eksisterende project, eller opret et project.
3. Brug et eksisterende cluster, hvis du allerede har et. Ellers opret et gratis cluster via **Build a Database**.
4. Gå til **Database Access** i venstremenuen.
5. Klik **Add New Database User**.
6. Vælg **Password**.
7. Skriv et brugernavn, fx `discord_bot`.
8. Klik **Autogenerate Secure Password**, og gem passwordet lokalt. Send det ikke i chatten.
9. Under **Database User Privileges** vælg **Read and write to any database** for første lokale test.
10. Klik **Add User**.
11. Gå til **Network Access**.
12. Klik **Add IP Address**.
13. Klik **Add Current IP Address**.
14. Klik **Confirm** og vent til status ikke længere er pending.
15. Gå til **Database**.
16. Klik **Connect** på dit cluster.
17. Vælg **Drivers**.
18. Vælg **Node.js** og kopier connection string.
19. Indsæt connection string i `.env` som `MONGODB_URI`.
20. Erstat `<password>` i connection string med database-userens password. Brug ikke Discord-token her.
21. Sæt `MONGODB_DATABASE=los_angeles_rp_utilities`.

Collections oprettes automatisk første gang `/infract` gemmer en infraction i collectionen `infractions`.

## Start Botten

Registrer slash commands først:

```powershell
npm.cmd run deploy:commands
```

Start botten i development mode:

```powershell
npm.cmd run dev
```

Build og production start:

```powershell
npm.cmd run build
npm.cmd start
```

## Test

1. Start botten med `npm.cmd run dev`.
2. Se i terminalen efter `Discord bot is ready`.
3. Åbn Discord-serveren hvor botten er inviteret.
4. Kør `/infract staff:@TestUser type:Warning reason:Test infraction`.
5. Den skal svare med `STAFF INFRACTION CREATED`.
6. Tjek MongoDB Atlas collectionen `infractions` for den nye case.

## Fejlfinding

- Forkert Discord token: Botten fejler ved `client.login`. Lav et nyt token i Discord Developer Portal -> **Bot**.
- Manglende slash commands: Kør `npm.cmd run deploy:commands` igen. Med `DISCORD_GUILD_ID` opdateres commands normalt hurtigt.
- Forkert Client ID: Tjek **OAuth2** -> **General** i Discord Developer Portal.
- Manglende environment variable: Startup-loggen fortæller navnet på den manglende variable.
- Forkert MongoDB URI: Tjek at URI starter med `mongodb+srv://` eller `mongodb://`, og at passwordet er sat ind.
- MongoDB authentication error: Tjek brugernavn/password under Atlas -> **Database Access**.
- IP ikke tilladt i Atlas: Gå til Atlas -> **Network Access** -> **Add IP Address** -> **Add Current IP Address**.
- MongoDB timeout: Tjek internetforbindelse, Atlas cluster-status og Network Access.

## Projektstruktur

```text
src/
  commands/          Slash commands
  config/            Environment config
  database/          MongoDB service og repositories
  deploy-commands.ts Registrerer slash commands hos Discord
  index.ts           Bot startup og event handling
  logger.ts          Simpel struktureret logging
```

## Staff Management: Infraction System

Det foerste staff-management system er `/infract`.

Slash command:

```text
/infract staff:@User type:Warning reason:Failure to follow staff procedures.
```

Infraction types:

- Notice
- Warning
- Strike
- Under Investigation
- Demotion
- Termination
- Blacklist

`Under Investigation` er en infraction type, ikke en status.

Nye infractions gemmes i MongoDB collectionen `infractions` med:

- `caseNumber`
- `staffId`
- `type`
- `reason`
- `issuerId`
- `createdAt`
- `status`

Status starter altid som `Active`.

Case numbers genereres sikkert i MongoDB via collectionen `counters`. Infractions og promotions kan derfor senere faa separate sequences.

### Retirement

```text
/retirement reason:Personal reasons message:Thank you for everything.
```

Staff bruger selv kommandoen, naar de vil stoppe. Den virker kun paa den, der koerer den.
`reason` er paakraevet, `message` er valgfri. Kommandoen:

- fjerner alle roller, medlemmet har over `retirementRoleCutoffId`, samt rollerne i `retirementExtraRemovedRoleIds`
- giver retirement-roller for hver gruppe, medlemmet var i (Foundership, SHR, HR, Staff)
- opretter en infraction case med typen `Retirement` og reagerer med :saluting_face: i log-kanalen

Botten skal have **Manage Roles** og **Add Reactions**, og dens egen rolle skal ligge over de roller, den skal fjerne.
Rollerne konfigureres i `src/config/staffManagement.ts`. `/infraction-revoke` giver ikke rollerne tilbage.

### Termination og Staff Blacklist

`/infract` og `/massinfract` med typen `Termination` eller `Staff Blacklist` fjerner de samme roller som `/retirement`, men giver ingen retirement-roller.
Hvis botten ikke kan fjerne rollerne, oprettes der ingen case. Blacklist-rollerne fjernes aldrig.
`Staff Blacklist` giver ogsaa rollen `staffBlacklistInfractionRoleId`.

### Konfigurer staff roles

Foer `/infract` kan bruges, skal Discord role IDs indsaettes i:

```text
src/config/staffManagement.ts
```

1. Aabn Discord.
2. Gaa til **User Settings** -> **Advanced**.
3. Slaa **Developer Mode** til.
4. Hojreklik paa en staff role i din server.
5. Klik **Copy Role ID**.
6. Indsaet role ID i `chainOfCommand` paa den rigtige rank.
7. Behold raekkefoelgen fra laveste rank til hoejeste rank.
8. Indsaet ikke `Board of Moderation`; den rolle er bevidst ikke en Chain of Command rank.

Eksempel:

```ts
{ name: "Moderator", roleId: "123456789012345678" }
```

### Konfigurer hvem der maa bruge /infract

I samme fil skal du tilfoeje role IDs i:

```ts
staffPermissions.infract
```

Eksempel:

```ts
infract: ["123456789012345678", "234567890123456789"]
```

Botten bruger ikke kun Discord Administrator permission. Hvis din rolle ikke er i `staffPermissions.infract`, bliver kommandoen afvist.

### Chain of Command

Botten finder issuerens og targetens hoejeste konfigurerede staff role.

- Du kan infracte en staff member under din rank.
- Du kan ikke infracte samme rank.
- Du kan ikke infracte over din rank.

Disse omraader kan bypass Chain of Command for infractions, naar deres role IDs er sat i `chainOfCommandBypassRoleIds`:

- Board of Internal Affairs
- Board of Management
- Board of Executives
- Board of Directors
- Board of Foundership

Bypass-listen er separat fra selve rank order, saa du senere kan aendre bypass permissions uden at aendre hierarkiet.

### Infraction logging

Hvis du vil sende infraction logs til en Discord-kanal:

1. Hojreklik paa log-kanalen i Discord.
2. Klik **Copy Channel ID**.
3. Saet den i `.env`:

```env
INFRACTION_LOG_CHANNEL_ID=123456789012345678
```

### Test /infract

1. Udfyld role IDs i `src/config/staffManagement.ts`.
2. Koer:

```powershell
npm.cmd run build
npm.cmd run deploy:commands
npm.cmd run dev
```

3. I Discord, koer:

```text
/infract staff:@TestUser type:Warning reason:Test infraction
```

4. Du skal se en professionel embed-besked med `STAFF INFRACTION CREATED`.
5. Hvis `INFRACTION_LOG_CHANNEL_ID` er sat, skal samme case vises i log-kanalen.
6. Hvis Chain of Command blokerer handlingen, skal botten vise `CHAIN OF COMMAND` og ingen MongoDB-record oprettes.

## Promotion Permissions

Promotion permissions konfigureres centralt i:

```text
src/config/staffManagement.ts
```

Roller der maa issue promotions skal ind i:

```ts
promotionAllowedRoles: [
  "ROLE_ID_1",
  "ROLE_ID_2"
]
```

Disse roller bruges til:

- `/promotion`
- `/masspromotion`

Roller der maa se promotion records skal ind i:

```ts
promotionViewAllowedRoles: [
  "ROLE_ID_1",
  "ROLE_ID_2",
  "ROLE_ID_3"
]
```

Disse roller bruges til:

- `/promotions`
- `/promotion-view`

En bruger skal kun have én af de konfigurerede roller for at få adgang. Der er ingen hardcodede role IDs i command-filerne.

## Automatic Board Role Management

Promotion role changes bruger central config i:

```text
src/config/staffManagement.ts
```

Staff rank role IDs sættes i `chainOfCommand`. Board role IDs sættes i `staffBoards`.

Eksempel:

```ts
{
  name: "Board of Moderation",
  boardRoleId: "BOARD_OF_MODERATION_ROLE_ID",
  rankNames: [
    "Trainee Moderator",
    "Trial Moderator",
    "Junior Moderator",
    "Moderator",
    "Senior Moderator",
    "Head of Moderation"
  ]
}
```

Når `/promotion` og `/masspromotion` bliver implementeret, skal de bruge:

```ts
applyPromotionRoles(member, newRankRole)
```

Den helper:

- fjerner gammel staff rank
- fjerner gammel board role, hvis board skifter
- tilføjer ny staff rank
- tilføjer ny board role
- beholder board role, hvis promotion er inden for samme board
