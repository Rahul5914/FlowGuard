# Spoke & Sprocket, the second app

A second demo app that shares nothing with TaskPilot. It exists to show that the
FlowGuard check is portable.

| | TaskPilot | Spoke & Sprocket |
|---|---|---|
| Kind | React single-page app, built with Vite | Server-rendered pages, form posts and reloads |
| Dependencies | React, Vite | None. One file, `node:http` only |
| Port | 4173 | 4310 |
| Labels | Project name, Description, Due date, Teammate email | Your name, Bike type, What needs fixing, Preferred day, Email or mobile number |
| Controls | Text fields, a date | Text fields, a select, a date, a checkbox |

`npm run verify` copies the `flowguard/` folder and this app into a clean
temporary folder that has no `node_modules` above it, installs the check from its
own lockfile, and runs this app's journey with it (cases E1 to E3).

To try it by hand from this folder, with the check installed in the repository:

```bash
node ../../flowguard/bin/flowguard.mjs run
```

**Disclosed planted bug.** Started with `REPAIR_SHOP_BUG=drop-values`, the app
forgets everything except the contact field when a booking is rejected: the
classic server-rendered form that does not send submitted values back. The same
journey then fails on the recovery assertion:

```bash
REPAIR_SHOP_BUG=drop-values node ../../flowguard/bin/flowguard.mjs run     # bash
$env:REPAIR_SHOP_BUG = "drop-values"; node ..\..\flowguard\bin\flowguard.mjs run   # PowerShell
```

All data is made up and kept in memory until the server stops. Nobody is contacted.
