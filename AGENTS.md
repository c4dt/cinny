# Trellis on Cinny: context for Claude

This is a fork of Cinny (https://github.com/cinnyapp/cinny, cloned 9 Dec 2026 at v5.0.2,
branch `trellis` off `dev`). Goal: Trellis's layout (compact space overview sidebar, topic
stack in the message pane) on top of Cinny's existing functionality (login, crypto, media,
composer, settings).

- Everything below the line is the AGENTS.md of the prototype (single-page HTML clients),
  frozen as it was on 10 Dec 2026. The prototype is retired; all development happens here.
  Its file paths (`overview/…`, `bench/…`, `lib/…`, `test/…`, `shapes/…`) no longer exist
  and its run instructions do not apply. Its design decisions still hold; ask before
  reversing any of them. The grouping defaults it tuned are final for now (no retuning).
- Its next step 6 calls Cinny "React + matrix-js-sdk". That is out of date: Cinny v5 has no
  matrix-js-sdk dependency and uses its own client layer in `src/client/` (sync, crypto,
  key backup, storage). So the prototype's SDK calls (`threadSupport: false`,
  `paginateEventTimeline`, the unlock flow) do not carry over; read `src/client/` and
  `src/app/features/room/thread-view/` to see how Cinny exposes timeline and thread events.
- Keep Trellis code in new files (suggested: `src/app/features/trellis/`) with as few edits
  to Cinny's own files as possible, so merging upstream `dev` stays cheap.
- Only three Trellis files may import from Cinny (`src/client/`, Cinny's hooks, atoms and
  components), all in `src/app/features/trellis/`: `cinny.ts` (messages, read receipt,
  prefs, compose target), `cinnyMessages.tsx` (renders one event with Cinny's `Message`
  components and wraps Cinny's composer; it follows `renderMatrixEvent()` in
  `thread-view/TimelineView.tsx`) and `cinnyOverview.tsx` (room list, routes, sidebar tab,
  account data). The rest of the Trellis code imports from those three, plus libraries
  (react, react-router, folds, jotai, vanilla-extract, focus-trap-react). After an upstream
  merge, type errors should then land in those three files.
- Cinny files edited for Trellis (keep this list complete; each edit carries a `trellis`
  comment, so `git grep -n "trellis \*/\|// trellis" -- src ':!src/app/features/trellis'`
  finds them):
  - `src/app/features/room/RoomView.tsx`: the box around `<RoomTimeline>` is replaced by
    `<TrellisPane>` (opening and closing tag), and Cinny's composer is only shown when
    `useTrellisCompose()` says `'room'` (one import, one hook line, one condition).
  - `src/app/pages/Router.tsx`: one import and one line, `trellisRoute(...)`, before the
    Home route. It adds `/trellis/` and `/trellis/<room>/`.
  - `src/app/pages/client/SidebarNav.tsx`: one import and `<TrellisTab />` above the Home
    tab.
  - Landing on `/trellis/` instead of `/home/` (one import of `getTrellisPath` from
    `features/trellis/paths` and the `getHomePath()` call replaced, each):
    `src/app/pages/AccountSelector.tsx` (account card, account switch),
    `src/app/pages/auth/login/loginUtil.ts`, `src/app/pages/auth/login/PasswordLoginForm.tsx`,
    `src/app/pages/auth/register/registerUtil.ts`. The Home tab still opens `/home/`.
  - `src/app/pages/client/space/Space.tsx` (Cinny's view of a space): one import,
    `useTrellisOwnRooms(...)` around `useSpaceJoinedHierarchy(spaceId)` (the room list
    keeps only the space's own rooms) and `<TrellisSpaceNav>` just above the "Rooms"
    category: "Parent spaces" and "Sub-spaces" with headings like "Rooms", each only if
    there are any; a row opens that space. All in `cinnyOverview.tsx`.
  - `src/app/features/lobby/Lobby.tsx`: one import, and the hero is wrapped in a `<div>`
    that takes over `heroSectionRef` (its height is where the lobby's list starts) and
    also holds `<TrellisLobbySpaces>`: "Parent Spaces" and "Sub Spaces" just above
    "Rooms", as cards like the rooms' (Cinny's `RoomItemCard`: avatar, name, members,
    topic, arrow to open). `useTrellisLobbySections(...)` (one more line, after
    `useSpaceHierarchy`, whose result is renamed `allSections`) drops the lobby's own
    sections of joined sub-spaces, so their rooms are not listed; a sub-space's rooms are
    managed in its own lobby. A direct sub-space not yet joined keeps its section (it is
    joined there).
  - `src/app/pages/client/sidebar/SpaceTabs.tsx`: one import, and both `<SpaceTab` call
    sites read `<TrellisSpaceTab tab={SpaceTab}` (the same tab, followed by the icons of
    its sub-spaces while they are unfolded). Unread badge of a space icon and of a closed
    folder (owner's request, 16 Dec 2026): Cinny's child rooms are renamed `ownRooms` and
    passed through `useTrellisSpaceRooms(...)`, which adds the rooms and DMs filed under
    the space or its sub-spaces with "Show in spaces" (pure part: `filedRooms()` in
    `sidebarModel.ts`), and the total goes through `useTrellisSpaceTotal(...)`: a DM with
    notifications turns the badge green like a mention. Cinny's "Mark as read" on the icon
    covers the filed rooms too. Sub-space icons do the same (`useSpaceUnread()`).
  - `src/app/features/settings/Settings.tsx`: one import, `TrellisPage` at the end of the
    `SettingsPages` enum, a "Trellis" menu item after "General", and one render line for
    `TrellisSettingsPage` (in `cinnyOverview.tsx`; its controls are in
    `BudgetSettings.tsx`, the pure helpers in `budget.ts`).
  - `src/app/pages/client/AutoDiscovery.tsx`: one import and three lines. The signed-in
    lookup of `/.well-known/matrix/client` asks the homeserver's own address first
    (`homeserverWellKnown()` in `discovery.ts`, no Cinny imports) and only then the server
    name of the user id, as Cinny does. Reason: `epfl.ch` redirects twice without CORS
    headers, so the browser blocked the lookup and logged an error on every start. On a
    homeserver without the file at its own address the console shows one 404 instead.
- Do not edit `RoomTimeline.tsx`, `thread-view/TimelineView.tsx`, `Message.tsx`,
  `src/client/*`, `src/app/state/settings.ts` or `package.json` for Trellis: upstream
  changes them often.
- Remotes: `upstream` is cinnyapp/cinny (push disabled). `dev` mirrors `upstream/dev`;
  Trellis work happens on `trellis`. Updating from upstream:
  ```
  git fetch upstream
  git switch dev && git merge --ff-only upstream/dev
  git switch trellis && git merge dev
  npm ci && npm run build && devbox run check
  ```
  Merge, do not rebase. Install with `npm ci`, not `npm install`, so `package-lock.json`
  stays as upstream has it.
- Checks: `devbox run check` runs the Trellis tests (`node --test`, no test framework;
  test files are `*.test.mjs` next to the code) and then eslint, prettier and the type
  check for the Trellis folder only. Upstream's own code does not pass `npm run typecheck`
  or `npm run lint` (at v5.0.2: 17 type errors, 1 eslint error, 27 unformatted files, none
  in Trellis files); upstream's CI only runs `npm run build`. So do not use those two as a
  gate, and do not fix upstream's findings here.
- Browser check, all in `trellis-e2e/`: `devbox run synapse` starts a local Synapse
  (`start-synapse.sh`; the first run installs it into `trellis-e2e/.venv-synapse` and
  creates the server in `trellis-e2e/.synapse`, users alice, bob, carol / pass1234 on port
  8008). With `devbox run start` running too, `devbox run e2e` installs `playwright-core`
  (own `package.json` there, so the root one stays as upstream has it) and runs
  `check.mjs`: it seeds a room, a space, a DM (`seed.mjs`), signs in as alice in Chrome and
  checks the landing page, the overview, the read receipt and the topic stack (`APP=<address>`
  if the dev server is not on port 8080). Run it after an upstream
  merge. The console errors about URL previews and key backup come from the test server,
  not from Trellis. Start afresh: `kill $(cat trellis-e2e/.synapse/homeserver.pid)` and
  delete `trellis-e2e/.synapse`.
- State on 10 Dec 2026: all five steps of the plan are in.
  - Topic stack and writing: the open topic has its own composer (Cinny's `RoomInput` with
    a thread id, one editor per topic, so drafts are per topic); what is written there is a
    thread reply to the topic's first message. "+ New topic" hides it and shows Cinny's
    composer below the pane, which posts a plain message; its event id goes to localStorage
    `mxov.starts.<user id>`.
  - Overview sidebar at `/trellis/` (the first tab in Cinny's icon sidebar):
    `sidebarModel.ts` is the port of the prototype's `model()` and `pick()`, with one
    change: spaces that contain each other in a circle are still shown. Row menu: pin, "Show
    in spaces". Space menu: move up, down, to top.
  - Icon bar and overview are linked (owner's choice, 13 Dec 2026): the top-level spaces
    follow the order of Cinny's icon bar (account data `in.cinny.spaces`, read and written
    by `useSidebarOrder()` in `cinnyOverview.tsx`), and the space menu's moves write that
    order, so both columns always agree and the lines never cross (a space in a folder
    moves with its folder). `prefs.order` now only orders sub-spaces and spaces not in the
    bar. Each top-level section has a rail in its color and a very faint underlay of it
    (`underlayColor()`, 10 %) (`SPACE_COLORS` in `links.ts`, 9
    pastel, clearly different hues, given by position so neighbours always differ; Cinny's own
    `colorMXID` was dropped: only 8 colors, several close blues and greens, and neighbours
    could match), and `SpaceLinks.tsx` rings each space's icon in its color (`ringCss()`,
    a stylesheet present only on `/trellis/`; folders get no ring) and draws a faint curve
    from the icon (`data-id`, set by Cinny's `SpaceTabs`) to the section, only while both ends are
    in view. Pure helpers in `links.ts`. No Cinny file edited for this.
  - Clicks on a space icon (owner's request, 14 Dec 2026): the first click goes to the
    overview, scrolls the space into view, opens its first unread room (DMs, rooms, then
    sub-spaces, as listed; `firstUnread()` in `sidebarModel.ts`; collapsed sections on the
    way are opened; with nothing unread it only scrolls) and unfolds the space's sub-spaces
    as smaller icons below it in the icon bar. The list is scrolled so that the section's
    header is level with the clicked icon, as far as the list can scroll (best effort: no
    empty room is added above or below the list; `alignWithIcon()` in
    `TrellisOverview.tsx`). After scrolling, the section flashes in the
    space's color for 0.5 s (`FLASH_MS`, `flashColor()`; for a sub-space its header). The next click on the same icon opens
    Cinny's view of that space alone; after that, or after a click anywhere else, the
    count starts afresh. Sub-space icons work the same way (first click: the sub-space in
    the overview, and its own sub-spaces unfold; second: Cinny's view of it). Only one
    top-level space is unfolded at a time, with one rectangle around its icon and those of
    its sub-spaces (in the space's color on the overview, `boxCss()` in `links.ts`); the
    icon inside has no ring of its own. Rings and rectangle are in full color only while
    some of the space's section is in view in the overview, else faded over 0.6 s
    (`FADE_MS`, `fadedColor()`,
    measured in `SpaceLinks.tsx`). `useSpaceIconClicks()` in `cinnyOverview.tsx`
    (mounted by `TrellisTab`, so it works from every page) catches the click on the
    document before React sees it and hands the space id to the overview
    (`useSpaceFocus()`); the icons are `[data-id]` (Cinny's) and `[data-sub-space]`
    (`SubSpaceTab`). Folder icons are left alone. The overview's space menu also has
    "Open space" (Cinny's view of that space or sub-space).
  - Prefs are in localStorage `mxov.prefs.<user id>` and synced with account data
    `app.matrix-overview.prefs` (what the account holds wins when it changes; local changes
    are written back after 1.5 s).
  - Room budget (top, min, fall, dm): Settings → Trellis, sliders limited by
    `BUDGET_LIMITS` in `budget.ts`; `loadPrefs()` clamps stored values to those limits.
  - Not ported: dragging spaces to reorder them, the topic sliders (the values can only be
    changed in account data for now), the "why" switch, sample mode, the "Open in Element"
    link.
  - Read receipt (14 Dec 2026): `useMarkRoomRead()` in `cinny.ts` sends its own receipt
    without a thread id (it covers the main timeline and all threads) instead of using
    Cinny's `useMarkAsRead()`. Cinny's always carries `thread_id: "main"`, which the server
    refuses (400) when the room's newest event is a thread reply, as it mostly is with
    topic replies; the room then looked read here and unread on every other sign-in.
  - Messages outside the topic's thread (owner's request, 17 Dec 2026). A topic's thread
    is its first message plus the thread replies to it (`topicThread()` in `topics.ts`).
    Grouping also puts other messages into the topic: timing guesses, plain replies, and
    other threads whose first message was guessed in. Pure helpers at the end of
    `topics.ts`: `isOutside()`, `hasThread()`, `outsideReason()`, `replyThread()`,
    `removable()`.
    - Mark: each outside message has a faint dashed line on the left, and the first of a
      run has a note with the reason below it (nothing appears on hover; owner's request).
      The note starts "Not in this thread: …" in a topic that has a thread (someone
      answered in it). A topic of loose messages only has no thread yet (`hasThread()`);
      there, every message after the first is marked and the note starts "Merged into
      this topic: …" (owner's request, 19 Dec 2026: other clients show such messages
      apart, and Trellis gave no reason for the merge).
    - "Remove from topic" is a small ✕ in the gap between the dashed line and the message
      (`GutterButton`; red on hover, tooltip). It adds the message's id to `mxov.starts.<user id>`, the list "+ New topic" uses, so grouping
      starts a topic there. `start` now comes before the plain-reply rule in `place()`,
      after the thread rule: a thread reply leaves with its thread's first message. The
      first message of a topic started this way (or with "+ New topic") shows ↶ (undo) in
      the same place on hover. Still on this device only; room account data
      is next step 4.
    - Writing (owner's request, 18 Dec 2026): what is typed in the topic's composer goes
      to the topic's latest message (`latestThread()`): into the topic's thread if that
      message is in it, else into the thread that message is in, or a new thread on it.
      Clients without Trellis so show the answer under the message it answers, whether
      that message was merged by timing or by a plain reply. In a room of more than two,
      a line above the composer ("Send to …") offers the topic's thread instead: Alt+↑ /
      Alt+↓ in the composer, or a click. The line names the keys ("switch with Alt+↑ /
      Alt+↓") and its tooltips say what other clients show for each choice. In a
      conversation of two (`useIsTwoPersonRoom()`) there is no choice. The target follows
      new messages only while nothing is typed.
    - One topic: a loose message that gets a thread would become a topic of its own
      (`rootNew`). So when the user writes to such a thread, the message's id is stored
      with the id of the message before it (localStorage `mxov.joins.<user id>`, latest
      500, this device only; `joinFor()`), and `place()` keeps a message with `join` in
      that message's topic (after `start`, before the reply rule; kind `join`). ✕ still
      removes it.
    - Reply (Cinny's button on one message): the answer goes to the thread that message
      is in, or a new thread on it, until it is sent or cancelled; then the composer is
      back where it was. `useMessageRenderer()` has its own reply handler instead of
      Cinny's `useReplyClickHandler()` and returns `sendThread`, `replying`, `sendTo()`
      and `follow()`. `TopicComposer` passes `sendThread` to Cinny's `RoomInput`, which
      stays mounted: when its thread changes it stores the text as the old thread's draft
      and empties the editor in an effect clean-up, so the renderer fetches the text from
      that draft in an effect of its own, afterwards. (Remounting `RoomInput` with a key
      does not work: the old one's clean-up empties the shared editor after the new one
      has loaded its draft.)
  - Known gaps: a message being sent shows only once the server has it (the stack does not
    render Cinny's `OutboxView`); Cinny's own links to a room (search,
    notifications, its Home/Direct/Space lists) open it in Cinny's layout, not beside the
    overview, though the pane there is the topic stack too; a room listed in two sections
    is marked as open in both.
- `topics.ts` is the port of the prototype's `lib/topics.js` (same output on 7,776 parameter
  sets over the sample conversations, 10 Dec 2026). It is now the copy to change; unlike
  the prototype's `group()`, it returns `{topics, Tused}` and does not modify its input.
- Use git here, not jj. Node version comes from `devbox.json` (matches `.node-version`).
- Licence is AGPL-3.0-only.

---

# Trellis (Matrix client experiments): context for Claude

This folder continues a claude.ai conversation (December 2026). The tool is called **Trellis** (named 9 Dec 2026) and lives in
`~/Root/Tools/trellis` (moved from `~/tmp/matrix`). File names, localStorage keys (`mxov.*`) and the account data type
`app.matrix-overview.prefs` keep their old names so stored settings survive; new sign-ins show as device "Trellis". The owner is unhappy
with Element and is designing a Matrix client interface around a compact space
overview and Zulip-style topics. Read this file first; it carries the decisions made
so far. Ask before reversing any of them.

## The problem with Element (owner's words, summarised)

- Threads open in a right-hand column, which squeezes the other columns, especially with
  space + sub-space + room open.
- Some DMs only show under "Home"; they can't be filed into the sub-space they belong to.
- Likes Zulip's topic model, but wants an overview across many spaces.

## Part 1: the overview sidebar (`overview/matrix-overview.html`)

One HTML page, no build. Since 9 Dec 2026 it runs on **matrix-js-sdk** (the same
`bench/sdk.js` bundle, loaded with `import('../bench/sdk.js')`) with Rust crypto: one client,
one sync loop, drives both the sidebar and the message pane. (Two sync loops on one device
would steal each other's to-device room keys, which is why the old plain-`fetch` loop was
removed rather than kept beside the SDK.) Must be served over http (ES modules, SSO).
Current design, as requested by the owner:

- Compact sidebar, one row per entry, modelled on Radicle's channel list: space = section
  header in caps with a collapse caret; sub-spaces always shown as indented sub-headers.
- Message pane on the right: the room's **topic stack** (decision 3 below): one
  row per topic (title, unread count, message count, people, last activity), exactly one
  topic open (the latest unless another is clicked), "… N older topics", and a
  Topics / Timeline toggle in the header. "Open in Element" link stays.
- **Writing** (since 9 Dec 2026, `send()`): the open topic has a composer (Enter sends,
  Shift+Enter new line). A message written there is a **thread reply** to the topic's first
  message (`m.thread`, `is_falling_back: true`, fallback `m.in_reply_to` = last message of
  that thread). ↩ on a message answers it: same thread, `m.in_reply_to` = that message,
  `is_falling_back: false`; if the message is in (or the root of) another thread, that
  thread is used. "+ New topic" posts a plain message; its event id is remembered in
  localStorage `mxov.starts` (not synced) and passed to `group()` as `m.start`, so timing
  cannot glue it to the previous topic. The Timeline view has ↩ and a new-topic box.
  Plain `m.text` only (no markdown, no mentions, no media). The relation is built by hand
  because the client runs with `threadSupport: false`. Drafts are kept per room + topic in
  memory; a failed send puts the text back. Works in sample mode too (local only).
- **Editing** (since 9 Dec 2026, `edit()`): ✎ on one of the user's own messages puts its
  plain text in the composer ("Editing your message", Save, Escape or ✕ cancels; the topic
  draft comes back afterwards). Saving sends an `m.replace` with `m.new_content` (plain
  `m.text`, so formatting of the original is lost). Empty or unchanged text only ends the
  edit. `collect()` applies an edit only if it comes from the message's author, marks the
  message "(edited)", and reads `m.relates_to` from the original event (the SDK folds an
  edit into `getContent()`, which has no relation). Works in sample mode too (local only).
- **Message bodies**: `formatted_body` (`org.matrix.custom.html`) is shown as HTML after
  **DOMPurify** (`lib/purify.js`, config `PCFG`: Matrix tag list, only `href`, only
  http/https/mailto, `<mx-reply>` dropped); plain bodies get their URLs turned
  into links. Every link gets `target="_blank" rel="noopener noreferrer"`. Grouping and
  titles still use the plain `body`.
- **Images** (owner's request, 9 Dec 2026; before that none were shown): `m.image`,
  stickers and `<img src="mxc://…">` in formatted bodies are fetched with the access token
  (`/_matrix/client/v1/media/…`, thumbnail 800x600 with fallback to the full file, legacy
  `/_matrix/media/v3` as second try) and shown from a `blob:` URL; files from encrypted
  rooms are checked (SHA-256) and decrypted in the page (AES-CTR, WebCrypto). Only raster
  images recognised by their first bytes (`sniff()`: PNG, JPEG, GIF, WebP, AVIF, BMP) are
  shown, never SVG, because a blob opened in a tab runs on this origin. Loading is lazy
  (IntersectionObserver, `hydrate()`). Images **from the internet** load directly, with
  `referrerpolicy="no-referrer"`: `<img src="https://…">` in formatted bodies, and up to 4
  links to image files (png, jpg, gif, webp, avif) per message, shown below the text. The
  other site sees the user's address; there is no switch for it yet. Other media (video,
  audio, files) are still not shown.
- Unread per topic = messages after the user's read receipt (`room.getEventReadUpTo`),
  frozen at the moment the room was opened (`S.upTo`), so the marks stay while it is open.
- **Read receipts** (owner's request, 9 Dec 2026; before that the page sent none):
  `markRead()` posts `/read_markers` with `m.read` (public, unthreaded, so it covers
  threads) and `m.fully_read` for the room's latest event when a room is opened, and for
  messages arriving while it is open and the page is visible.
- **Room budget**: the first space in the order shows `top` rooms (default 8); each next
  space keeps `fall` % (default 80 %), never below `min` (2). Sub-spaces get 60 % of their
  parent. Within a section the **n most used** rooms are picked (decayed visit count,
  half-life 7 days, ties by last activity) and then shown **alphabetically**.
- **DMs above rooms** in every section, picked by recent activity (limited by `dm`,
  default 4, same falloff) and shown **alphabetically** like rooms. A top "Direct messages" section holds DMs not in any space;
  "Other rooms" at the bottom holds rooms in no space.
- **Unread in the sidebar** (9 Dec 2026): the number is the server's notification count
  (`getUnreadNotificationCount`). A room with 0 notifications but a message from someone
  else after the user's read receipt (`hasUnread()`, looks only at the events loaded so
  far) gets a **dot**, like Element (owner's choice, 9 Dec 2026: rooms set to mentions
  only looked read). Dot rooms count as unread for "always visible".
- "… N more" row (one line, shows hidden unread total) expands in place.
- Pins: a pinned room is always visible. So is every room or DM **with unread messages**
  (owner's request, 9 Dec 2026; before that they were only counted on the "… more" row);
  once opened it falls back behind "… more" unless it is within the budget. Any room/DM can be shown in one or more extra
  spaces/sub-spaces ("Show in spaces" checkboxes) — private, local mapping.
- Spaces ordered manually: drag top-level headers, or ⋯ menu Move up/down/top.
- Settings (gear): login (server address first, then "Login with SSO" or "Login with user
  account"; the latter reveals user name + password / access token), unlock with Security Key or
  Security Phrase, budget sliders, **topic sliders** (the owner wants these kept in
  settings, not in the room view), open-in URL.
- Prefs are stored in localStorage `mxov.prefs` and synced to account data type
  `app.matrix-overview.prefs` (keys: order, pins, extra, rvisits, visits, collapsed,
  budget, base, custom, topics). `topics` = grouping parameters + depth, view, why. `dmMap` is an old key migrated into `extra`.
- **Unlock state** (since 9 Dec 2026, `checkUnlocked()` / `showUnlock()`): the Security
  Key is asked once per sign-in and **not stored** (owner's decision, 9 Dec 2026: the TODO
  item "store the security key locally" is solved by reusing the crypto store). At startup
  the page asks the crypto store whether it holds the backup key
  (`getSessionBackupPrivateKey()`; without a server backup: this device is cross-signing
  verified). If so, the key field and button are hidden, "Enter Security Key again" brings
  them back, and the backup is re-enabled after the first sync. Messages that still fail
  then read "N could not be decrypted" in the room header.
- SSO: `/login/sso/redirect?redirectUrl=…`, then `m.login.token`.
- Session (hs, token, me, device) in localStorage `mxov.session` only if "Stay signed in"
  is ticked. Crypto store uses its own IndexedDB prefix `mxov` (`cryptoDatabasePrefix`) so
  it does not collide with the bench's device on the same origin; a fresh sign-in drops the
  old store first, and Disconnect reloads the page (the store can only be deleted once its
  connection is closed).
- Sample mode (not signed in) has sample conversations for Climbing club › general and
  Anna Keller, so the topic stack can be tried without an account.

## Part 2: topics (`bench/topic-bench.html`)

### Decisions (agreed with the owner)

1. **Topic grouping is private** to the user (later: store in room account data, synced
   across the user's devices). Not shared with others.
2. **Grouping = explicit links first, then a time + people score.** No Bayesian classifier
   (topics are open-ended → clustering, not classification; chat messages are short and
   multilingual DE/EN). Text similarity (small multilingual embedding model in the
   browser) is a possible later layer; an LLM only optional later.
3. **Display = topic stack** in the message pane: older topics as one-line rows (title,
   people, count, last activity, unread), latest topic open at the bottom with the
   composer; clicking a row opens it and closes the previous one; "… N older topics".
   A timeline view (chronological with topic stripes) is a secondary toggle.
4. **Encrypted rooms are needed early** (most DMs are encrypted) → the bench already uses
   matrix-js-sdk with Rust crypto and restores the key backup with the Security Key.
5. Titles: no LLM for now. First message, cleaned (strip reply fallback `> ` lines,
   markdown, collapse whitespace); if it has < 5 words use the first message with ≥ 5
   words; cut at ~60 chars on a word boundary. Manual rename planned.

### Grouping algorithm (`group()` in `lib/topics.js`, shared by overview, bench and `test/analyze-shape.mjs`)

For each message in time order:

1. `m.relates_to.rel_type == m.thread` → topic of the thread root.
2. `m.in_reply_to` → topic of the replied-to message, unless it is older than `rD` days
   (default 7) → new topic ("continues" link planned).
3. Loose message → score every recent topic:
   `fit = 0.5^(gap/T) + (sender already in topic ? wP : 0) + (mentions a participant, or topic's last message mentioned the sender ? wM : 0)`
   Time, same-person and "was just addressed" only count while `gap <= 10 T`. Naming a
   participant (structured mention, or any word >= 3 chars of their display name as a whole
   word, so first names match) counts within 10 T; beyond that, up to `mW` hours, only
   naming the person who spoke **last** in the topic counts (answering an open question
   hours later with "@Name ..." / "Hi Name"). Ties go to the most recent topic.
   A loose message that is a **thread root** (`rootNew`, default on) gets no time or
   same-person score: it starts a topic unless it names the topic's last speaker.
   Join the best topic if `fit >= th`, else start a new topic.
   Defaults (fitted Dec 2026 on six hand-sorted real rooms, see below): T 5 min, wP 0.25,
   wM 0.40, th 0.30, mW 8 h, rootNew on. In effect: plain timing joins within ~9 min, same
   person within ~20 min. T = 0 means auto (3 x median loose gap, clamped 5-120 min); auto
   was the old default and over-merges threaded rooms (few loose messages -> T hits 2 h).
   Edits (`m.replace`) update the original's body; reactions/redactions ignored.
   Every message carries a `why` label shown in the UI. Known failure modes (visible in the
   sample data): a reply 20 min later just above T splits off; a later message on the same
   subject with no link/people overlap ("Ticino update…") starts a new topic → that's what
   text similarity would fix.

Planned: when the user writes in a topic, send it as a Matrix **thread reply** to the
topic's first message, so the structure becomes explicit for everyone (Element shows a
thread). Corrections: move message, split, merge, rename, resolve — stored privately and
usable to tune weights.

### Tuning result (9 Dec 2026)

Six rooms (~1080 messages: office chat, 4-person dev room, EPFL IT chat, weekly picks, two
Co-op Cloud rooms) were exported with text and sorted by hand by Claude (labels in
`shapes/*.labels.json`, not reviewed by the owner yet). Mean pairwise F1: old defaults
0.67, owner's hand-set sliders (T 35, wP .15, wM .45) 0.78, new defaults 0.84; best
grid point 0.86 needs mention-alone joins switched off, which breaks the owner's MSC4140
example (answer 7 h later), so it was not taken. T and th trade off against each other
(only the resulting windows matter). Tried and dropped: "sender was addressed anywhere in
the topic" reaching back hours (no gain). Remaining errors are topic switches within 1-5
minutes and answers after 10-60 minutes with no name or link: timing cannot separate
those, so the next gain has to come from text similarity (next step 5).

### Bench technicals

- `bench/sdk.js` is matrix-js-sdk bundled with esbuild from `bench/sdk-entry.js`
  (`npm install && npm run build`). The crypto WASM is loaded from `./pkg/…wasm` relative to
  sdk.js (`new URL(..., import.meta.url)`), so keep `pkg/` next to `sdk.js`.
- Client created with `threadSupport: false` so thread events stay in the main timeline
  (flat list for grouping).
- `lib/purify.js` is DOMPurify bundled from `lib/purify-entry.js` by the same `npm run build`. `initRustCrypto()` uses IndexedDB; the session (hs, token, user,
  device) is in localStorage `mxbench.session` so the device and its crypto store persist.
- Unlock flow: `decodeRecoveryKey` → `getSecretStorageKey` callback →
  `bootstrapCrossSigning({})` (also verifies the new device) →
  `loadSessionBackupPrivateKeyFromSecretStorage()` → `checkKeyBackupAndEnable()` →
  `restoreKeyBackup()`. The key is held in memory only during unlock.
- History: `paginateEventTimeline` backwards in steps of 100 until `depth` messages.
- Read-only; signs in as device "Topic test bench"; Disconnect logs the device out.

### Tested so far

In the cloud session, against a local Synapse (`test/start-synapse.sh` + `npm run seed`):
fresh device logs in, sees "still encrypted", unlocks with the recovery key printed by the
seed script, decrypts the encrypted DM and group room, threads and replies link correctly.
NOT yet tested: the owner's real homeserver (it uses SSO), and grouping on real timing
(seeded messages are all within one minute; Synapse can't backdate).

## How to run

```
npm install              # only needed to rebuild sdk.js or run the seed script
npm run serve            # python3 -m http.server 8000
# overview: http://localhost:8000/overview/matrix-overview.html
# bench:    http://localhost:8000/bench/topic-bench.html
```

With devbox (`devbox.json`: nodejs + python): `devbox run serve` (binds 127.0.0.1:8000),
`devbox run build`, `devbox run seed`, `devbox run synapse`, `devbox run analyze`.

Tuning on real rooms: the bench's "Export shape (no text)" button downloads
`shape-<dm|room>-<n>-<id>.json` (timestamps, numbered senders, reply/thread links as
indices, mention/name-hit flags, body length; never text, names or room ids). Put the
files in `shapes/` (git-ignored); `test/analyze-shape.mjs` runs the shared `group()` over a T / th / wP / wM sweep and prints gap statistics.
"Export with text" (`text-….json`, also into `shapes/`) adds bodies and display names; the
owner only uses it on non-sensitive rooms. Claude reads it with
`node test/analyze-shape.mjs --dump <file>`, sorts the messages into topics by hand, writes
`<file minus .json>.labels.json` (`{"labels":[topic number per message, null = skip]}`), and
the script then scores a parameter grid against those labels (pairwise F1).

Browser tests (headless Chrome through `playwright-core`, needs `npm install` and the page
server running): `devbox run smoke` covers both pages in sample mode; `RK=<recovery key>
node test/live.mjs` signs in to the local Synapse as alice, unlocks, reads the encrypted
rooms, checks the two seeded images and the read receipt, sends a topic reply, an answer, an edit and a new topic (and checks their relations
on the server), reloads (key not asked again), syncs a setting and disconnects. Both passed
on 9 Dec 2026. The live test needs a **fresh** server (delete `/tmp/synapse-test`, then
`devbox run synapse` and `devbox run seed`): seeding an already seeded server adds a
second "Project chat" and replaces the key backup, so the old room no longer decrypts. It
leaves three messages behind.

Local encrypted test server (`devbox run synapse` does the install into `.venv-synapse`): `pip install matrix-synapse`, `test/start-synapse.sh`,
`npm run seed` (prints room ids and the recovery key), then connect the bench to
`http://127.0.0.1:8008` as alice / pass1234.

## Next steps (agreed order)

1. Owner tries the bench on 2–3 real rooms (busy group, quiet group, DM); tune defaults
   from what feels right and from the stats line.
2. DONE (9 Dec 2026): topic stack with read-only messages in the overview's message pane,
   overview moved onto matrix-js-sdk. Not yet tried by the owner on the real homeserver.
3. DONE (9 Dec 2026): composing in the overview: reply in topic = thread reply, answer to
   one message, new topic = new root message, editing own messages. Tested on the local
   Synapse only.
4. Corrections (move/split/merge/rename/resolve), stored privately in room account data.
5. Text similarity layer if busy rooms stay tangled.
6. Longer term: move into a Cinny fork (React + matrix-js-sdk, already handles E2EE,
   verification, media) rather than growing a client from scratch.

## Background: alternative clients considered

Element (new room list with filters, "Sections" since July 2026), Cinny (space-oriented
sidebar, threads), Commet, SchildiChat / SchildiChat Next, Nheko, Fractal, NeoChat,
gomuks, iamb, Mactrix (native macOS). None does topic grouping; Element Web/Desktop has
the best thread support.

## Conventions

- Pages are single HTML files with inline CSS/JS, no framework (exceptions: the shared
  grouping module `lib/topics.js`, the SDK bundle `bench/sdk.js` and the sanitizer bundle
  `lib/purify.js`); light and dark themes via
  `light-dark()`; escape all server-provided strings (`esc()`); localStorage access wrapped
  in try/catch.
- Never store the Security Key. Never send messages from the bench. The overview sends only what the
  user types in a composer, plus read receipts for the room that is open. Never put a literal
  `</script>` in the inline script (split the string). HTML from the server goes through
  `bodyHTML()` (DOMPurify), never straight into `innerHTML`.
