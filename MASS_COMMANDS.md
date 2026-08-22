# Mass Commands

Mass command permissions are configured in:

```text
src/config/staffManagement.ts
```

Roles that may use `/massinfract` go in:

```ts
massInfractAllowedRoles: [
  "ROLE_ID_1",
  "ROLE_ID_2"
]
```

Roles that may use `/masspromotion` go in:

```ts
massPromotionAllowedRoles: [
  "ROLE_ID_1",
  "ROLE_ID_2"
]
```

Deploy slash commands again:

```powershell
npm.cmd run deploy:commands
npm.cmd run dev
```

Test `/massinfract`:

```text
/massinfract
```

The command opens an interactive setup message.

Use the select menus:

```text
Select staff members
Select infraction type
Click Continue
```

Then fill the modal with the reason and optional ranks down.

Expected:

- each allowed user gets their own infraction case
- each allowed user gets their own MongoDB record
- denied users are listed under `Denied / Failed`
- Chain of Command is checked separately per user
- no MongoDB record is created for denied users

Test mass demotion:

```text
/massinfract
```

Use the select menus:

```text
Select staff members
Select infraction type: Demotion
Click Continue
```

Then enter:

```text
Reason: Mass demotion test
Ranks down - only for Demotion: 2
```

Test `/masspromotion`:

```text
/masspromotion
```

The command opens an interactive setup message.

Use the select menus:

```text
Select staff members
Select new rank
Click Continue
```

Then fill the modal with the reason.

Expected:

- each successful user gets their own promotion case
- each successful user gets their own MongoDB record
- new staff rank is added
- old staff rank is removed
- board role changes when the new rank belongs to a different board
- board role is kept when the new rank belongs to the same board
