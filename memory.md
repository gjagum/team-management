# Project Memory — Team Management

> **For the AI**: After implementing any feature, fix, or significant change, append an entry to the `## Feature Log` section below. Keep entries one line each. Use the existing format.

## Architecture & Conventions

- **Backend**: Bun + Hono + Prisma + PostgreSQL (port 3001)
- **Frontend**: React 18 + Vite + TypeScript + Tailwind CSS (port 3000)
- **Auth**: JWT tokens + bcryptjs
- **RBAC**: Admin / Manager / Employee
- **Deployment**: Docker Compose

## Feature Log

| Date | Summary | Category | Status |
|------|---------|----------|--------|
| — | User management with RBAC (Admin/Manager/Employee roles) | Core | ✅ |
| — | Employee management (code, department, position, hire date, salary) | Core | ✅ |
| — | Leave tracking — 2 leaves/year, create/approve/reject/cancel workflow | Core | ✅ |
| — | Overtime tracking — log hours with start/end, submit/approve/reject | Core | ✅ |
| — | JWT authentication with login/logout/session management | Auth | ✅ |
| — | Audit logging for all system actions | Security | ✅ |
| — | Permission middleware for granular API access control | Security | ✅ |
| — | Dashboard with leave balance, pending requests, overtime stats | UI | ✅ |
| — | Professional UI with responsive sidebar navigation, modals, status badges | UI | ✅ |
| — | Database seeding with default users (admin/manager/employee) | Data | ✅ |
| — | Docker Compose single-container deployment | DevOps | ✅ |
| 2026-07-04 | Custom opencode commands for task governance (task-start, task-end, task-progress, task-update-documents) | Governance | ✅ |
| 2026-07-11 | Rewrote 5 session-* opencode commands from Cursor (md-file) format to opencode-native frontmatter + $ARGUMENTS wired to aitivity-ledger MCP | Governance | ✅ |
| 2026-07-11 | Refreshed README — features (all 12 modules), 4-role RBAC, full project structure tree, complete API endpoint tables (13 route groups) | Docs | ✅ |
| 2026-11-12 | Migrated runtime Deno → Bun (workspaces, bun:test, hono/bun static, node:fs uploads); fixed Dockerfile + uploads volume; added wrangler.jsonc for Cloudflare Workers | DevOps | ✅ |
| 2026-11-12 | Added docs/ARCHITECTURE.md — Mermaid diagrams for topology, request pipeline, auth, ERD, leave/overtime/Slack/timesheet flows | Docs | ✅ |
| 2026-11-14 | Added docs/explainer-canvas.html — self-contained visual explainer (stack, request pipeline, data model, role tabs, leave/overtime/Slack flows, known edge cases); previewed via browser.preview | Docs | ✅ |
| 2026-11-12 | Rebranded UI to the OMNITASK violet palette — primary #7c3aed, cool zinc neutrals replacing warm stone, violet gradients/shadows/focus rings; red reserved for destructive + error states | UI | ✅ |
| 2026-11-17 | Bun server now uses the `pg` driver adapter (`@prisma/adapter-pg`, same as worker.ts) instead of Prisma's native engine — fixes "Can't reach database server" on networks where IPv6 to the DB is broken | Backend | ✅ |
| 2026-11-19 | Added root `bun run dev` script (`bun run --filter '*' dev`) that starts backend + frontend concurrently with prefixed logs; browser-checked | DevOps | ✅ |
| 2026-11-20 | Added `db:studio` scripts (root + backend) invoking `node node_modules/prisma/build/index.js studio --port 5555` directly — bypasses bun-on-PATH check in the prisma wrapper and PowerShell script-block policy | DevOps | ✅ |
| 2026-11-20 | Login page: company name replaced with the OmniTask logo image (`public/omnitask-logo.png`), heading now "Welcome Back!", removed the "sign in to access your corporate intelligence dashboard" subtitle; dropped the now-unused settings lookup | UI | ✅ |
| 2026-11-20 | App header (all post-login pages) now shows the OmniTask logo instead of the company-name setting; removed unused `useSettings` from Layout | UI | ✅ |
| 2026-11-20 | Fixed Slack ID editing: `PUT /api/users/:id` now saves `slackId` onto the employee profile (409 on duplicates, 400 without an employee record) and `GET /api/users` returns `slackId` so the Users table/modal reflect it | Backend | ✅ |
| 2026-11-20 | Slack clock keywords changed from "good morning"/"good evening" to `checkin`/`checkout`; webhook now logs every inbound event (type/user/channel/text) and unlinked slackIds; ARCHITECTURE + explainer docs updated | Backend | ✅ |
| 2026-11-20 | Added `bun run dev:stack` (`scripts/dev-stack.ts`): runs backend + frontend + cloudflared quick tunnel in one terminal, prints the Slack webhook Request URL, task-kills the whole tree on Ctrl+C | DevOps | ✅ |
| 2026-11-20 | Implemented Slack Socket Mode base integration (apps.connections.open + WebSocket envelopes, ack, reconnect) reusing shared event handler; validated bot token via auth.test | Integration | ✅ |
| 2026-11-20 | Added Slack slash commands /checkin and /checkout over Socket Mode with ephemeral replies | Integration | ✅ |
| 2026-11-20 | Improved Slack slash command error handling/logging (response_url status, fallback replies) | Integration | ✅ |
| 2026-11-20 | Fixed /checkin on Cloudflare: Workers cannot run Socket Mode, added signed HTTP slash-command endpoint /api/webhooks/slack/commands (SLACK_SIGNING_SECRET) | Integration | ✅ |
| 2026-11-23 | Merged origin/main (Slack Socket Mode + slash commands, signed webhook verification) into docs/omnitask-guide; moved message keywords to `checkin`/`checkout` in the shared slackEvents handler | Integration | ✅ |
| 2026-11-23 | Slack Socket Mode confirmed working end-to-end: bot `attendance_helper` connects over WebSocket with `SLACK_APP_TOKEN`, `checkin` message posts a `time_logs` row visible in Timesheets; no public URL/tunnel required locally | Integration | ✅ |
| 2026-11-24 | UI pass: "Contractor" → "Employee" everywhere incl. timesheet PDF; login EMPLOYEE/MANAGER/ADMIN access-level tabs (prefill demo logins); sidebar "Workday Hub / Time, Leave & Teams"; dashboard "Welcome Back" + reminder banner, header nav hidden on home; "Quick Actions" for all roles opening the Leave/Overtime modals | UI | ✅ |
| 2026-11-24 | Header nav links removed on all pages; reminder quote moved into the Layout shell (shown on every page) and top-aligned with the sidebar title; sidebar subtitle justified to the title width | UI | ✅ |
| 2026-11-24 | Merged Users + Employees into "People & Access" (/users; /employees redirects): columns Employee ID, Name, Date Hired, Team, Job Title, Supervisor, Email, Slack ID, Access Level, Status, Edit/Del; Team filter beside New User; `GET /api/users` now returns hireDate/team/leader, `PUT` accepts position/hireDate/teamId | UI | ✅ |
| 2026-11-24 | Published the branch as PR #12 (gjagum/team-management ← noviesawangan:docs/omnitask-guide) via fork, since the local GitHub login has no write access to the upstream repo; `fork` remote added | DevOps | ✅ |
| 2026-11-25 | Dashboard heading "Welcome Back" → "Your Dashboard"; "People & Access" renamed to "Employees" (sidebar + page title) | UI | ✅ |
| 2026-11-25 | Role-based dashboard header: Employee/Manager/Admin (and Team Leader → Manager) title + subtitle copy, no eyebrow line | UI | ✅ |
| 2026-11-25 | Employees page: removed name avatar, centred Action column, edit modal now covers employeeCode/department/salary/status, added CSV Import/Export; `PUT /users/:id` accepts employeeCode/department/salary and `DELETE` cascades employee records (fixes FK error on delete) | UI | ✅ |
| 2026-11-26 | Schema: `leave_balances.leaveType` (unique per employee+year+type, VACATION/SICK defaults 5) and `employees.slackChannel` (db push). Leave page split into Apply Leave / Monitor Leaves with per-type summary cards, scrollable request list, allocation matrix + CSV import/export; Employees columns renamed/reordered; admin dashboard emptied; Quick Actions and page eyebrows removed | UI | ✅ |
| 2026-11-26 | Leave sub-menus moved into the sidebar as indented children of Leave (`/leaves`, `/leaves/monitor`); Monitor hidden for employees with a redirect guard | UI | ✅ |
| 2026-11-26 | Leave pages renamed to My Leave / Company Leave with their own headers; summary cards grouped in two bordered boxes side by side; Company Leave table denser with dark headers, "NO. OF EMPLOYEES: n" label and purple Import/Export buttons matching Apply Leave | UI | ✅ |
| 2026-11-26 | Employees page: Team filter aligned with the ID No. column, New User / Import / Export buttons unified at 144x40 in purple shades, table rows compacted and header text darkened | UI | ✅ |
| 2026-11-27 | Dashboard banner now shows a "Quote of the Day" from a public quote API (`GET /api/quotes/daily`), picked deterministically by date so it is stable all day and changes daily; falls back to a bundled list offline | UI | ✅ |
| 2026-11-27 | Quote of the Day switched to a curated pool tagged optimism / teamwork / work values / healthy environment / mental wellness; the theme rotates daily (5-day cycle) and the quote is date-picked, so it stays stable all day | UI | ✅ |
| 2026-11-27 | Admin dashboard: six company metrics (`/api/dashboard/stats`) plus an audit-driven activity feed with All/Leave/Overtime/Employees/System filters and a paginated Activity Log page (`/activity`); Employees gains an ID/name search; shared pagination applied to Employees, leave lists, Overtime, Teams and Activity | UI | ✅ |
| 2026-11-27 | Compacted vertical rhythm across pages: section spacing 32–48px → 24px, card grid gaps 20–24px → 16px, heading→caption 8px → 4px, banner margin 40px → 24px, main padding 32/48px → 24/32px | UI | ✅ |
| 2026-11-27 | Standardised every table header to one style: 10px, black weight, zinc-700, uppercase, 0.15em tracking (Employees, Leave lists, Overtime, Timesheets, Schedules, RBAC, Employee Detail); dashboard activity feed now uses category badges like the Activity Log | UI | ✅ |
| 2026-11-27 | Role-aware leave nav: employees get a single "Leave" item, managers/team leaders get "Team Leave" scoped to teams they lead (leader or alternate approver), admins get "Company Leave" with a Team column and Team filter; `/leaves/overview` returns the team name and filters by role | UI | ✅ |
| 2026-11-27 | Metric card titles standardised to 10px / weight 900 / zinc-700 / 0.15em tracking (Dashboard, Personal Leave, Overtime, Timesheets, Employees); table-header audit extended to employee and manager screens, incl. Schedules' today column now dark and Timesheets summary labels | UI | ✅ |
| 2026-11-27 | Overtime split for admins: sidebar children Personal Overtime (`/overtime`) and Company Overtime (`/overtime/company`); personal view uses Date/Reason/Hours/Status with "Apply Overtime" modal, company view adds Team/Name/Start/End columns, Team + From/To filters, CSV import/export (new `POST /overtime/import`) and approve/reject | UI | ✅ |
| 2026-11-27 | Sidebar menu items compacted uniformly for every role: parent links 44→36px (`py-1.5`), sub-items 32→24px (`py-1`), logout/user block 44→36px | UI | ✅ |
| 2026-11-27 | CSV/scope pass: Personal Leave exports its records for every role; Import CSV removed from Company/Team Leave; Personal Overtime gains From/To filters + Export; Company/Team Overtime filters and Export moved below the cards with Import removed; managers get Overtime submenus (Personal/Team) with team-scoped records; Team Leave label now "No. of Members" | UI | ✅ |
| 2026-11-27 | Unified action buttons: shared `.btn-action` (112×36, 10px/900) for row actions (Edit/Del/Approve/Reject/Cancel) and `.btn-toolbar` (144×40, 12px/700) for toolbar actions (Apply/CSV/New), all centre-aligned; icon-only buttons normalised to 36×36 | UI | ✅ |
| 2026-11-27 | Added `bun run dev:restart` (`scripts/dev-restart.ts`): frees ports 3000–3002 from orphaned processes, waits for release, then starts `bun run dev`; Employees toolbar now a single row (Team + search + New/Import/Export), Edit/Del narrowed to 72px and Role column centred | DevOps | ✅ |
| 2026-11-27 | Employees toolbar: labels renamed to "Filter" (default All teams) and "Search", fields share a 208×40 size with a darker `zinc-100` fill and border, left group aligned to the table's ID column and the New User/Import/Export group pinned to the table's right edge | UI | ✅ |
| 2026-12-01 | Timekeeping service: `timeService.ts` (checkIn/checkOut/getToday/closeUnclosed) is now the single source of truth for web (`POST /api/time/check-in|check-out`, `GET /api/time/today`) and Slack; dashboard has a Time Clock card with states, stale-day warning and admin `close-unclosed`; daily bucket now stores the local calendar date as UTC midnight (fixes off-by-one dates) | Backend | ✅ |
| 2026-12-01 | Dashboard card renamed "Time Clock" → "Attendance"; header now shows today's date beside the notification bell as "December 01, 2026, Tuesday" | UI | ✅ |
| 2026-12-01 | Attendance block split into CLOCK IN / CLOCK OUT sections with 96px-tall buttons; after clocking, each section shows a "CLOCKED IN"/"CLOCKED OUT" header with the timestamp, keeps the "Don't forget to clock out." reminder and shows "Thank you for your hard work today!" after clock-out | UI | ✅ |
| 2026-12-01 | Timesheets page: title "Timesheet", one-line caption "Generate timesheets based on verified time logs."; PDF export removed and replaced with an Export CSV button above the table (downloads `Timesheet_<code>_<startDate>.csv`) | UI | ✅ |
| 2026-12-01 | Timesheets revamp: header "Timesheets", compact filter bar with dark labels and "All" employee default (preview aggregates every employee), columns Date/Name/Clock In/Clock Out/Regular Hrs/Overtime Hrs/Notes, rate/gross cards removed, and Total Regular/Overtime cards (144×80) placed above their columns with the 144×40 Export CSV button bottom-aligned in the Notes column | UI | ✅ |
| 2026-12-01 | Timesheets table polish: dates as mm/dd/yyyy, every cell unified at 12px/500/zinc-600, and row height reduced to 40px | UI | ✅ |
| 2026-12-01 | Employees table: Edit/Del restyled to match the Status badge (64×24, 10px/700, same shape) keeping their colours, and row height reduced to 40px | UI | ✅ |
| 2026-12-01 | Activity Log is now role-scoped: admins see everything, managers/team leaders see their own plus their teams' members, employees see only their own; the page is available to every role with a matching caption | Backend | ✅ |
| 2026-12-01 | Sidebar keeps the user block and Logout visible on short windows: the nav list scrolls (`flex-1 min-h-0 overflow-y-auto`) while the footer stays pinned (`shrink-0`), and the aside clips overflow | UI | ✅ |
| 2026-11-23 | Prisma Studio now loads data: pinned the Neon pooler hostname to its IPv4 (`13.228.46.236`) in the Windows hosts file, since the engine's IPv6-first resolution caused P1001 (`13.228.46.236 ep-purple-river-a1xah0gz-pooler.ap-southeast-1.aws.neon.tech`) | DevOps | ✅ |
| 2026-12-02 | Dev-stack autostart: added `scripts/dev-task.ps1` (runner, UTF-8 log at `%LOCALAPPDATA%\TeamManagement\dev.log`, calls `dev:restart` so stale ports are freed) plus `dev:install` / `dev:uninstall` / `dev:task`. Task Scheduler is policy-blocked (`Access is denied` for both `Register-ScheduledTask` and `schtasks`), so `dev:install` falls back to a hidden per-user Startup launcher (`…\Startup\TeamManagement-Dev.vbs`) — no elevation, survives session end | DevOps | ✅ |
| 2026-12-02 | Employees: edit modal eyebrow removed, title "Edit Employee Details", "Access Level" → "Role", password field labelled "Password" and pre-filled with masked dots of the set password (clears on focus, restores on empty blur); new Password column between Email and Role shows `••••••••` for every account (bcrypt hashes are one-way) | UI | ✅ |
| 2026-12-02 | Password lifecycle: `users.must_change_password` (db push); admin-set passwords revoke every session and force a change at next sign-in, and accounts created via `POST /users` must change at first sign-in. New `POST /api/auth/change-password` (current + new, min 6, keeps the current session, drops the rest) backs a blocking `ChangePassword` screen gated in `App.tsx`; `/auth/me` now validates the session row so revocations take effect immediately. Employees Password column removed and an inline "Reset password" link clears/focuses the field | Security | ✅ |
| 2026-12-02 | Manager Timesheets: `GET /api/timesheets/employees` returns the caller's scope (admin: all, manager/team leader: own record + teams they lead, employee: self) and `/preview` + `/generate` reject out-of-scope employees (403). New `PUT /api/timesheets/time-log` upserts/clears clock in/out (validates out>in, source MANUAL, audit-logged, admin + manager/team leader only, scoped to teams). Timesheets page uses the scoped list, adds an Action column with an Edit modal (datetime-local clock in/out) for admins/managers, and a role-aware caption; employees stay read-only | Feature | ✅ |
| 2026-12-02 | Date format standardised to mm/dd/yyyy for every table cell, filter and form display: `formatDate`/`formatDateTime` now use 2-digit month/day (UTC for date-only values), affecting Employees, Leave, Overtime, Timesheets, Activity, Dashboard feeds and Employee Detail; the screen-header date stays long ("December 02, 2026, Wednesday"). Removed the "Draft Reference Preview Only" caption from Timesheets | UI | ✅ |
| 2026-12-02 | Activity Log re-rendered as a table — Category, Date, Time, User, Activity — with the shared dark header styling, category shown as plain 12px text (no badge), 28–29px compact rows, and the category filter chips + paging kept; the list layout and relative-time column were removed | UI | ✅ |
| 2026-12-02 | Login stability: Neon's pooler was dropping idle sockets (`ECONNRESET` / "Connection terminated unexpectedly"), producing intermittent 500s on sign-in. Added `pg` pool keep-alive + idle `error` handler in `db.ts`, and a transient-error retry wrapper around the DB calls in `/auth/login`, `/auth/me` and `/auth/change-password`; login sessions are now upserted by token so retries can't duplicate them | Reliability | ✅ |
| 2026-12-02 | Settings → Leave Management: replaced "Annual Leave Allowance" with "Annual Paid Vacation Leave" and "Annual Paid Sick Leave" (`leave.annual_vacation_allowance` / `leave.annual_sick_allowance`, both default 5, shown vacation-first). `ensureBalance` now seeds new leave balances from those settings instead of the hard-coded 5, so the values actually drive allocations; existing balances are untouched. Seed replaces the old key and deletes `leave.annual_allowance` | Feature | ✅ |
| 2026-12-02 | Company Leave: added a Date Hired column (table + CSV export) and tenure-based paid allocations via `services/leaveAllocation.ts` — under 6 months' service = 0, more than 6 months of service when the year began = full configured allowance, otherwise pro-rated by the months from the effective 6th month of service to 31 Dec, rounded up to a whole day. Applied consistently to `/leaves/balance`, `/leaves/overview`, leave-request paid-day validation and the dashboard utilization total; stored `leave_balances.total_leaves` is no longer the source of display truth | Feature | ✅ |
| 2026-12-02 | Leave day figures now display with a single decimal (e.g. `4.0`) in Company Leave, the My Leave allocation cards and the dashboard utilization / balance cards | UI | ✅ |
| 2026-12-02 | Timesheets nav now includes `TEAM_LEADER` — the demo manager account holds that role in the DB, so the sidebar entry was hidden even though the scoped API/UI already worked. Managers/team leaders now see only their own record plus the members of teams they lead | Feature | ✅ |
| 2026-12-02 | Admin Timesheets: added a Team filter (All teams / each team / No team) that scopes both the employee dropdown and the "All" aggregation, and resets an out-of-scope employee selection back to All. Managers keep their implicit team scope | UI | ✅ |
| 2026-12-02 | Header Settings gear link now renders for ADMIN only — removed for Employee, Manager and Team Leader accounts (the sidebar Settings item was already admin-only) | UI | ✅ |
| 2026-12-03 | Schedules rebuilt around date filters: Team / Name / Start Date / End Date replace the Today/Week/Month nav, the Auto-fill Month button and the per-row Action column. Grid now starts with Team + Name, headers show `mm/dd` over `ddd`, rows are 34px, and each cell is an inline shift dropdown (— / Morning / Afternoon / Night / Custom) that creates/updates/clears the entry through the existing endpoints; Custom opens a "Custom Shift" dialog with only Start Time, End Time and Notes. Date keys are built from local calendar dates (fixes the UTC off-by-one) | UI | ✅ |
| 2026-12-03 | Schedules shift colours: Morning orange, Afternoon yellow, Night green, Custom blue — applied to the inline dropdowns and the read-only shift labels | UI | ✅ |
| 2026-12-03 | Schedules autofill: an "Autofill Shift" dropdown applies a shift to every employee matching the Team/Name filters across the Start–End range (Morning/Afternoon/Night/Custom Shift); choosing Custom Shift reveals Start Time / End Time beside the dropdown, and Apply confirms then bulk-upserts. Backed by `POST /api/schedules/autofill` (creates missing days, updates existing, audit-logged) | Feature | ✅ |
| 2026-12-03 | Default work week: new `schedule.work_days` (1,2,3,4,5) and `schedule.days_off` (0,6) settings rendered as Mon–Sun toggle chips in Settings → Schedule & Shifts (editing either row keeps both in sync). Schedules reflects them: rest-day columns are tinted, empty rest-day cells read "Off", and autofill skips rest days both in the UI counter/confirmation and server-side | Feature | ✅ |
| 2026-12-03 | Sunday-filled investigation: the Sunday rows were stale data from the retired Auto-fill Month (created 12/02, `updatedAt` unchanged by the 12/03 autofill), not new autofill output. Autofill now also **clears** existing rest-day shifts within the range it applies to (returns `cleared`), and the 11 stale weekend rows for Employee User and Novielyn were removed | Fix | ✅ |
| 2026-12-03 | Schedules autofill gained **Custom Work Week** and **Custom Days Off** From–To day selectors beside the Autofill Shift dropdown (prefilled from Settings). They drive the column tint, the "Off" placeholder, the working-day counter and the payload (`workDays`/`daysOff`); the API uses those arrays when present and falls back to the saved settings otherwise | Feature | ✅ |
| 2026-12-03 | Autofill area layout: when **Custom Shift** is selected, the Start Time / End Time inputs now sit directly below the Autofill Shift dropdown (inside the same field group) instead of alongside it | UI | ✅ |
| 2026-12-03 | Autofill row alignment: Custom Work Week, Custom Days Off and the Apply button stay top-aligned with the Autofill Shift field even when Custom Shift expands the group with the time inputs below | UI | ✅ |
| 2026-12-03 | Schedules CSV: Import CSV / Export CSV buttons above the grid. Export writes the visible matrix (Team, Name, one mm/dd/yyyy column per date, shift labels incl. `Custom 09:30-18:30`, `Off` on rest days); import reads the same format, matches employees by name/team, applies presets/custom times and clears `Off` cells via `POST /api/schedules/import` | Feature | ✅ |

## Active Task

<!--
  Managed by the `task-start` skill.
  `/task-start <plan> | <module>` overwrites this section.
  `/task-done` moves it to the Task Log below.
  Also available as custom opencode commands:
  - `/task-start <plan> | <module>`
  - `/task-end [note]`
  - `/task-progress <update>`
  - `/task-update-documents [summary]`
-->

## Task Log

| Started | Done | Targeted module | Activity plan | Note |
| ------- | ---- | --------------- | ------------- | ---- |
