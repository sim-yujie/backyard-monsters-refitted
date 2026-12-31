# Backyard Monsters Refitted — Server API Reference

This document describes the HTTP and WebSocket API exposed by `server/` (Bun + Koa +
TypeScript, PostgreSQL via MikroORM, Redis), for the purpose of building a new client
against it. Everything below was read directly from the code in `server/src/`; anything
that could not be confirmed from the code is marked `UNVERIFIED:`.

## 1. Overview

### Stack / request lifecycle

`server/src/server.ts` wires the Koa app: CORS + cache-control (`corsCacheControl`) →
`koa-bodyparser` → MikroORM request context → asset/request logging → static file / language
file serving → `ErrorInterceptor` → the router (`app.routes.ts`) → a separate chat WebSocket
server (`chat/chatServer.ts`, started in the same process, own port). Migrations run
automatically on boot outside of `ENV=production`.

### Request body format

`koa-bodyparser` is configured with `enableTypes: ["json", "form"]` and an 8 MB limit for
both. **Every route accepts either encoding**, and both reach a controller as the same flat
body. Query strings are used for GET routes.

**Form-urlencoded (`application/x-www-form-urlencoded`)** — what the archived Flash client
sends, via `URLLoader`/`URLVariables`. Every field is a string, so fields that hold structure
(`data`, `ids`, `traps`, `resources`, `buildingdata`, `buildinghealthdata`, `champion`,
`purchase`, `attackData`, `attackcost`, `monsterupdate`, `bookmarks`, `cellids`, `imonsters`
and friends) are **JSON-stringified into a single field**, and the zod schema (or the
controller) does `z.string().transform(JSON.parse)` on them. This is the contract the
schemas and services are written against and it has not changed.

**Native JSON (`application/json`)** — a structured field may be sent as the object or array
it is. `middleware/jsonBody.ts` (`jsonBodyCompat`, mounted directly after `koa-bodyparser`)
re-stringifies every **top-level** field of a JSON body whose value is an object or an array,
so what the router sees is identical to the form body above. A form body never enters that
middleware, so the Flash path is untouched. Two rules for a JSON client:

- **Scalars are passed through as sent.** Numbers are fine — the numeric body fields are
  declared `z.coerce.number()` — and booleans must not be stringified, because
  `POST /api/:apiVersion/player/settings` takes `shinyLocked: z.boolean()` and only a JSON
  body can satisfy it. `null` is left in place rather than becoming the string `"null"`.
  The id fields the schemas declare as plain `z.string()` — `baseid`, `basesaveid`,
  `attackid`, `userid` on `/base/load` — must still be **sent as strings**.
- **A field that is already a string stays a string**, so stringifying some fields yourself
  and not others is read the same way either way. Only the top level is converted, which is
  exactly as deep as a form body can go.

The two calls below are equivalent, and were verified against the dev server
(`PUT /api/:apiVersion/bm/yardplanner/layouts/:slot`):

```http
PUT /api/v1/bm/yardplanner/layouts/9
Content-Type: application/json
Authorization: Bearer <token>

{"name":"Main","data":{"version":2,"expansion":6,"nodes":[{"id":1,"t":1,"x":355,"y":375}]}}
```

```http
PUT /api/v1/bm/yardplanner/layouts/9
Content-Type: application/x-www-form-urlencoded
Authorization: Bearer <token>

name=Main&data=%7B%22version%22%3A2%2C%22expansion%22%3A6%2C%22nodes%22%3A%5B%7B%22id%22%3A1%2C%22t%22%3A1%2C%22x%22%3A355%2C%22y%22%3A375%7D%5D%7D
```

On the web client, `post()` in `web/src/api/http.ts` sends the form encoding and `postJson()`
(or `send(..., { json })`) sends the JSON one.

### Authentication

- **Player auth**: a Bearer JWT in the `Authorization` header (`Authorization: Bearer <token>`).
  - Minted by `POST /api/:apiVersion/player/getinfo` (the login route — see Auth table). Payload:
    `{ user: { email, discordId, sessionType } }`, signed with `process.env.SECRET_KEY`,
    expiry `process.env.SESSION_LIFETIME` (default `"30d"`).
  - `sessionType` is `"game"` or `"launcher"` (`enums/SessionType.ts`) and is tracked
    **independently** — a player can hold one valid game-client session and one valid
    launcher/website session at the same time, but logging in again with the same
    `sessionType` invalidates the previous token of that type.
  - The **only** currently-valid token for an account+sessionType is the one stored in Redis
    at `user-token:{sessionType}:{email}` (`middleware/auth.ts`, `controllers/auth/login.ts`).
    `verifyUserAuth` decodes the Bearer token, then requires it to **exactly match** what's in
    Redis — an older, structurally-valid JWT that has been superseded by a newer login is
    rejected even though it hasn't expired. There is no logout endpoint that clears this key;
    logging in again (or letting the token expire) is the only way a session ends.
  - In `ENV=local`, `verifyJwtToken` only **decodes** (does not verify the signature) — local/dev
    builds do not need a valid `SECRET_KEY` signature. In `ENV=production` it verifies the
    signature and, with `REQUIRE_DISCORD_VERIFICATION=true` (`config/AccountConfig.ts`, issue
    #213), checks `isDiscordAccountOldEnough` on the token's `discordId` (Discord account must be
    ≥ 7 days old; no `discordId` fails) to compute `meetsDiscordAgeCheck`. With the switch unset
    (the default) `meetsDiscordAgeCheck` is always `true`, so an account with no Discord can play.
  - `verifyUserAuth` also loads the `User` row fresh from Postgres by email and rejects if the
    user is missing or `banned`. It sets `ctx.authUser` (the `User` entity) and
    `ctx.meetsDiscordAgeCheck` for downstream controllers/middleware.
  - `verifyAccountStatus` (a second, separate middleware) requires `ctx.meetsDiscordAgeCheck`
    to be `true`, throwing `discordAgeErr()` otherwise. It gates every Map Room v3 route and
    most Map Room v2 write routes — i.e., linking and "aging" a Discord account is a
    prerequisite for playing on the map, presumably as an anti-multi-account/anti-bot measure.
    A couple of controllers (`setMapVersion`) enforce the same check manually inside the
    handler instead of via this middleware — same effective rule, different code path.
- **API-consumer auth**: a completely separate mechanism, `middleware/apiConsumer.ts`'s
  `verifyApiConsumer`. Requires an `X-API-Key` header matching an active row in the
  `api_consumer` Postgres table (validated keys are cached in Redis; revoking one clears the
  cache entry). Returns a plain `401 { error: "Missing or invalid API key" }` — not a
  `ClientSafeError` — specifically so it isn't rewritten to a 200 by `ErrorInterceptor` (which
  only exists to placate the Flash client; a non-Flash API consumer should see the real status
  code). Skipped entirely when `ENV=local`. Keys are managed with
  `bun run consumer:create|list|revoke` (`scripts/api-consumers.ts`). This gates three
  Map Room 2 bulk read endpoints meant for an external map-viewer (see the Map Room 2 table) —
  it has nothing to do with player accounts.

### Errors

All thrown errors that controllers want to surface use `ClientSafeError`
(`errors/errors.ts` exports one factory function per error, e.g. `authFailureErr()`,
`permissionErr()`, `allianceFullErr()`). A global `ErrorInterceptor` middleware
(`middleware/clientSafeError.ts`) wraps the whole router and catches everything:

- A `ClientSafeError` not caught anywhere else is turned into
  `{ error: <message-or-undefined>, errorDetails: { error, status, data, message,
  internalInfo? } }`. `internalInfo` is the wrapped error's stack, sent only when
  `ENV` is not `production` (issue #213); a production server logs it and leaves it out.
- A request body that fails its route's zod schema (every route parses with `Schema.parse`)
  is a **400**, `invalidRequestErr`: `error` is `"Invalid request: <field>: <zod message>"`
  and `errorDetails.data` is `{ reason: "invalidRequest", field }`, the first issue's path
  (issue #224). It is logged as a warning, not an error. The few controllers that wrap their
  whole body in a `try` (`sendMessage`, `getMessageThread`, `getCells`, `infernoSave`) let a
  `ZodError` through to it.
- Any other thrown value (a bug, a DB error, etc.) is wrapped into a generic
  `ClientSafeError` with the message `"Something went wrong, please contact support."`,
  status 500, and `isClientFriendly: true`; the original error is logged server-side only.
- **HTTP status code quirk, load-bearing for a new client**: each `ClientSafeError` has an
  `isClientFriendly` flag.
  - If `isClientFriendly` is **true**, the response's `error` field is `undefined` and the
    **real** HTTP status (401/403/404/409/etc.) is sent.
  - If `isClientFriendly` is **false**, the response's `error` field is set to the message,
    **and the HTTP status is forced to 200 (`Status.OK`)** regardless of the error's declared
    status. This exists (per the code comment, "bad to accommodate for the client") because
    the Flash client mishandles certain non-200 responses for ordinary game-flow conditions.
    Errors constructed with `isClientFriendly: false` are exactly the "this is a normal game
    outcome, not a real HTTP error" set: `baseUnderAttackErr`, `baseProtectedErr`,
    `userOnlineErr`, `takeoverCellErr`, `truceActiveErr`, `mapRoomDisabledErr`,
    `economySaveRejectedErr` (a rejected `/base/save` under the economy audit — see "Economy
    save validation" under Base / Yard) and `attackNotBoundErr` (an attack save from someone
    other than the attacker, or after the attack ran out — see "Attack session binding").
  - **A new client must therefore check the response body's `error` field, not just the HTTP
    status code**, to detect all failure cases — a 200 response can still mean "the request
    failed," and the message to show the player is in `error` (when present) or
    `errorDetails.message` (always present).
- Independently of `ClientSafeError`, some controllers (e.g. `login` success path, `sendMessage`
  soft-failures) put an `error: 0` (success) or `error: 1` (soft failure, still HTTP 200) field
  directly in a normal `200` response body — this is a second, older convention layered on top
  of the `ClientSafeError` one and is **not** related to the interceptor. Treat `error !== 0`
  in a 200 body as a failure too.

### API versioning vs. Map Room version (two unrelated things with "version" in the name)

- **`:apiVersion` URL param / `apiVersion` middleware** (`middleware/apiVersioning.ts`): this is
  a **client build gate**, unrelated to the game's Map Room. Many routes are mounted at
  `/api/:apiVersion/...`. The middleware compares the `:apiVersion` path segment against a
  version manifest (`config/VersionManifestConfig.ts`, fetched once at boot from
  `${CDN_URL}/versionManifest.json`, e.g. producing strings like `"v1.6.1-beta"`). If the
  manifest was loaded (`USE_VERSION_MANAGEMENT=enabled`) and the segment doesn't match either
  the desktop or Android version, the request is rejected with `400`. When version management
  is disabled (the default/dev case), any value in the URL segment is accepted. (The Flash
  client's `POST /init`, which made the same check, was removed in beta 9.)
- **`setMapVersion`** (`controllers/maproom/setMapVersion.ts`, routed at both
  `/worldmapv2/setmapversion` and `/worldmapv3/setmapversion`): this is an ordinary
  authenticated controller, not middleware, that switches **which Map Room a player's save is
  on** — `MapRoomVersion.NONE|V1|V2|V3` (`enums/MapRoom.ts`). It has nothing to do with the
  `:apiVersion` client-build check. See the Map Room 2/3 endpoint tables for its exact
  behavior per target version.

---

## 2. Endpoint reference

### Auth

All routes below are mounted under `/api/:apiVersion/player/...` or `/api/:apiVersion/...`
and pass through the `apiVersion` middleware **except** where noted.

| Method | Path | Middleware | Request fields | Response (`ctx.body`) | Description |
|---|---|---|---|---|---|
| POST | `/api/:apiVersion/player/getinfo` | apiVersion, loginLimiter (30/5min prod, 30/min dev), logRequest | `UserLoginSchema`: `email?` (trimmed, lowercased), `password?` (≥8 chars, ≥1 special char), `token?` (a previously issued JWT, for token-based re-login), `sessionType` (`"game"` \| `"launcher"`, default `"game"`) | `{ error: 0, userId, ...filteredUser, version: 128, token, mapversion: 2, mailversion: 1, soundversion: 1, languageversion: 8, sendinvite: 1, app_id: "", tpid: "", currency_url: "", language: "en", settings: {} }` — `filteredUser` is the `User` entity's `@FrontendKey` fields (see Data Models) | **Login.** Either `token` (validated against the Redis-stored current token) or `email`+`password` (bcrypt-compared) must succeed. Throws `emailPasswordErr()` (409) on bad credentials, `userPermaBannedErr()` (403) if banned, `discordVerifyErr()` (401) if `ENV=production`, `REQUIRE_DISCORD_VERIFICATION=true` and the account has no verified Discord link (unset by default: no Discord needed, issue #213; a verified account's `discordId` still goes in the token). On success mints and stores a new JWT (see Overview), fires an async Discord avatar refresh. Several response fields (`mapversion`, `mailversion`, `version`, etc.) are hardcoded constants, not derived from the account — comment in source: "TODO: add remaining keys that the client expects." |
| POST | `/api/:apiVersion/player/register` | apiVersion, registerLimiter (3/hour prod, 3/min dev), logRequest | `UserRegistrationSchema`: `username` (2–12 chars, `[a-zA-Z0-9_]`, not a reserved name such as admin, moderator, support, bymr: `RESERVED_USERNAME_WORDS`/`_FRAGMENTS`), `email`, `password` (required; same rules as login), `turnstileToken?` (the sign-up form's Cloudflare Turnstile token), `termsAccepted?` (boolean, or `"true"`/`"false"`), `sandboxStart?` (same; the dev-only test yard box, issue #217). Limits, patterns, reserved names and messages come from the shared account rules (`server/src/game-rules/account/`, copied from `web/src/game/account/rules/`), which the web sign-up form also checks (issue #213) | `{ user: filteredUser }` | Creates an account; the yard is built on the first `/base/load`, and no token is minted, so the web client signs in next. In order: the schema; the chat/alliance `bad-words` filter on the username (`services/user/usernameFilter.ts`; underscores, digits and case changes count as word breaks); then, when the server has `TURNSTILE_SECRET_KEY`, the Turnstile token is checked with Cloudflare's `siteverify` (`services/auth/turnstile.ts`; skipped entirely without the key, which the server logs at boot) before the username/email lookup. `termsAccepted: true` stamps `user.terms_accepted_at`. `sandboxStart: true` sets `user.sandbox_start` only while `devConfig.devSandbox` is on (`DEV_SANDBOX=true` and not `ENV=production`); otherwise it is ignored and stored false (issue #217). Refusals are all `ClientSafeError`s: a broken rule, reserved name or filtered word is `invalidAccountErr` (400, `data: { reason: "invalidAccount", field }`, the first broken rule's message); a missing, spent or refused Turnstile token `botCheckFailedErr()` (400, `reason: "botCheckFailed"`); Cloudflare unreachable or the secret wrong `botCheckUnavailableErr()` (503, `reason: "botCheckUnavailable"`); a username taken **in any case** is `usernameUniqueErr()` (409, `reason: "usernameTaken"`); a taken email `emailUniqueErr()` (409, `reason: "emailTaken"`), including when two sign-ups race for the same one. Rate limited: 429 `{ error }`. |
| POST | `/api/:apiVersion/player/forgotPassword` | apiVersion only (no rate limiter, no logRequest) | `{ email }` | `200 { message }` on success; `400 { message }` on any failure (this controller catches internally rather than using `ClientSafeError`) | Emails a reset link containing a 20-minute JWT (`{user:{email}}`), stored on `user.resetToken`, using the HTML template at `public/templates/forgot-password.html` and `WEB_URL` env var. |
| POST | `/api/:apiVersion/player/reset-password` | **none** — no `apiVersion`, no `logRequest` middleware applied on this route despite the URL shape | `{ password, token }` | `200 { message }` on success; `401 { message }` if the token is expired (`TokenExpiredError`); otherwise throws `authFailureErr()` (401) via the global interceptor | Verifies the emailed JWT, requires `token === user.resetToken` (single-use), hashes and sets the new password, clears `resetToken`. |
| GET | `/api/:apiVersion/player/signupoptions` | apiVersion | none | `{ sandboxStart }` (boolean) | What the sign-up form may offer (issue #217). `sandboxStart` is `devConfig.devSandbox`: true when the server runs with `DEV_SANDBOX=true` and not `ENV=production`. The web sign-up form then shows an unticked "Start with the test yard (dev)" box, which sends `sandboxStart: true` on register. No sign-in needed. |
| GET | `/api/:apiVersion/supportedLangs` | apiVersion, logRequest | none | Raw array, not wrapped: `["English","French","Spanish","Portuguese"]` | Static list of supported language *names* (not codes). The actual translation JSON is served separately as static files at `/gamestage/assets/<code>.json` via `middleware/processLanguageFile.ts` (cached in-process except in `ENV=local`). |
| GET | `/api/:apiVersion/player/account` | apiVersion, verifyUserAuth | none | `{ error: 0, userId, username, email, pic_square, discord_verified, canChangeUsername, nextChangeAt, settings: { shinyLocked } }` | Returns the caller's own account summary. `nextChangeAt` is `null` when the username-change cooldown has elapsed. |
| POST | `/api/:apiVersion/player/changeusername` | apiVersion, verifyUserAuth, changeUsernameLimiter (5/hour), logRequest | `ChangeUsernameSchema`: `{ username }` (same rules as registration, reserved names included) | `{ error: 0, username, nextChangeAt }` | Renames the account, subject to a **6-month cooldown** (`services/user/renameUser.ts`, `USERNAME_CHANGE_COOLDOWN_MONTHS`). A broken rule, reserved name or a name the word filter catches is `invalidAccountErr` (400, `field: "username"`) before anything else (issue #213). Throws `usernameCooldownErr(nextChangeAt)` (409) if still cooling down, `usernameUniqueErr()` (409) if another account holds it in any case (a player may change the case of their own name). The rename is transactional and also updates `save.name` on every yard the user owns, `alliance.leader_name` if they lead one, and renames any `World` still labelled after their old username. A running game client keeps the old name cached until restarted. |
| POST | `/api/:apiVersion/player/settings` | apiVersion, verifyUserAuth, logRequest | `UpdateSettingsSchema`: `{ shinyLocked: boolean }` | `{ error: 0, settings: { shinyLocked } }` | Sets the account-wide "no-shiny" toggle. When locked, `credits` (shiny) is reported as `0` everywhere (`visibleCredits`) and any purchase/attack cost that would spend shiny throws `shinyLockedErr()` (403) instead. |
| POST | `/api/:apiVersion/player/avatar` | apiVersion, verifyUserAuth, logRequest | `SetAvatarSchema`: `{ avatar: string }` | `{ error: 0, pic_square }` | Sets the player's avatar (issue #175) to one of the twelve critters in `game-data/avatars.ts`, stored in `pic_square` as its web-client path (`/avatars/<id>.webp`). Anything off that allow-list throws `unknownAvatarErr()` (400, `data.reason: "unknownAvatar"`) and writes nothing. The login's daily Discord refresh (`fetchDiscordAvatar`) leaves a picked critter in place. |
| GET | `/api/:apiVersion/player/sound` | apiVersion, verifyUserAuth | none | `{ error: 0, sound: { music, effects } }` | The music and effects switches (beta.5, `services/sound/soundSettings.ts`), saved with the main yard in `stats.other` under Flash's own keys (`mutemusic`, `mute`; 1 = off, 0 = on). A switch never set reads as on, except music while the guided start is still to run or running (Flash muted the music on a brand-new yard, `SOUNDS.TutorialStopMusic`). No main yard yet: `{ music: false, effects: true }`. |
| POST | `/api/:apiVersion/player/sound` | apiVersion, verifyUserAuth, logRequest | `UpdateSoundSchema`: `{ music?: boolean, effects?: boolean }`, at least one, nothing else (JSON booleans) | `{ error: 0, sound: { music, effects } }` | Sets one or both switches on the caller's main yard under a row lock; every other stat is kept. No main yard: `baseNotFoundErr()` (404). |

### Base / Yard

Mounted at `/base/...` — **no** `/api/:apiVersion` prefix and **no** `apiVersion` middleware
on any of these five routes.

| Method | Path | Middleware | Request fields | Response (`ctx.body`) | Description |
|---|---|---|---|---|---|
| POST | `/base/load` | verifyUserAuth, logRequest | `BaseLoadSchema`: `type` (a `BaseMode` value — see below), `userid` (accepted but unused by the handler), `baseid`, `mapversion?` (coerced number; **not trusted** since #165: every rule follows the Map Room the caller's own main save records, `Save.mapversion` (`services/maproom/playerMapVersion.ts`; not the world's, which Map Room 1 accounts sit on too); the request's value only asks for the Map Room 1 tribe setup on a build load, which also needs the caller to be on Map Room 1), `attackData?` (JSON string → `{champions?, monsters?}`), `attackcost?` (JSON string → `{resources?: number[], shiny?: number}`) | See "Base load/save response envelope" below | **The main "open a base" call.** `type` selects a mode handler: `build` (own yard, editable; on the caller's own main yard it first runs the yard catch-up and writes it — see "Yard actions"), `view`/`wmview` (someone else's yard, read-only), `attack`/`wmattack` (start an attack — runs every refusal first: protection, an attack already running, the defender being online, a truce, then range; only once all of them pass does it mint an `attackid`, lock the defender and log the attack, so a refused attack writes nothing but the out-of-range report entry. The target has to belong to the caller's Map Room (#165): on Map Room 1 a Map Room 1 main yard (`mapversion` 1, as its neighbour list offers) or one of its own tribes; on Map Rooms 2 and 3 a base on the caller's world, and a Map Room 2 camp with no save row yet only by this world's base id for its cell. That camp's save row is made only after the range check passes), and Inferno equivalents `ibuild`/`iview`/`iattack`/`iwmattack`/`iwmview`/`idescent`. `attack`/`wmattack`/`iattack`/`iwmattack` require `ctx.meetsDiscordAgeCheck` (else `discordAgeErr()` 401) unless the target is a scripted MR1 tribe. Also used for Map Room 1's `/api/:apiVersion/bm/base/load` (identical controller, different mount). |
| POST | `/base/save` | verifyUserAuth, logRequest | `BaseSaveSchema` (`baseid`, `basesaveid`→number, plus a long list of optional JSON-string fields — `purchase`, `champion`/`attackerchampion`, `buildingdata`, `buildinghealthdata`, `monsterupdate`, `attackloot`, `resources`, `monsters`, `attackcreatures`, `attackersiege`, `over`→number, `destroyed`→number, `tick`→number (the web client's battle clock, issue #23, C3), `left`→boolean (`"1"` when the player left the attack screen; only the attack report reads it), `attackid`) **and** every raw body key matching `Save.saveKeys` (own base) or `Save.attackSaveKeys` (attack) is separately JSON-parsed onto the entity — see "Save write keys" below | `{ error: 0, basesaveid, ...filteredSave, ...(takeoverData && { takeover: takeoverData }), ...(grant && { takeovergrant }) }` | **The main "close/checkpoint a base" call.** Throws `permissionErr()` (403) if the caller neither owns the base nor is saving a base that carries a non-zero `attackid`. **An owner save of the caller's `main` yard or `outpost` is refused** with `ownerSaveRetiredErr()` (409, `reason: "ownerSaveRetired"`) before anything else runs, unless `OWNER_SAVE_MODE=allow` — see "Owner saves retired" below; attack saves are unaffected, so in practice this route now carries attack results only. An attack save must additionally be the result of *this caller's* attack, or it is refused with `attackNotBoundErr()` — see "Attack session binding" below. A save whose `basesaveid` names no row (and whose `baseid` is no Map Room 1, Descent or Moloch tribe) is refused with `baseGoneErr(cause)` (410, `reason: "baseGone"`, `cause` `noBasesaveid`, `replaced` or `gone`) and logged at WARN (`event: "save-base-gone"`, with `liveAttack` when the caller's own attack session on that row was still open); `/base/updatesaved` answers the same way when it has nothing to show (`cause: "notShown"` or `"gone"`). A wild camp past its 12 hours is not regrown by a view or an auto-attack while an attack session or checkpoint is on its row (`services/maproom/campInPlay.ts`). Runs `scripts/anticheat/anticheat.ts`'s `validateSave` before applying anything. On `over` (attack finished) with damage ≥ 90%, triggers MR3 structure takeover (`takeoverCellMR3`) or destroys an MR3 tribe cell, and grants the defender fresh damage protection, except that a Map Room 2 player outpost left at ≥ 90% gives the attacker a one-time takeover grant instead, answered as `takeovergrant` (see "Takeover grants"). `protected` and `locked` are never taken from the client (issue #182). Advances building timers to "now" using the pre-save health snapshot. **Non-attack owner saves of an `outpost` or `main` yard, which reach this far only under `OWNER_SAVE_MODE=allow`, are also run through the economy audit** before any key is applied — see "Economy save validation" below; controlled by `ECONOMY_SAVE_VALIDATION` (`off`/`log`/`reject`, default `reject` since issue #43). |
| POST | `/base/updatesaved` | verifyUserAuth, logRequest | inline schema: `type`, `version`, `lastupdate`, `baseid`, `mapversion`→number | `{ error: 0, flags, ...filteredSave, credits, ...(alliancedata && {alliancedata}) }` | **Polling heartbeat**, called by the client roughly every 30 seconds while a base screen is open, to refresh timers/resources without a full `/base/load`. Does not accept any save data from the client — read-only refresh. |
| POST | `/base/migratetofriend` | verifyUserAuth, verifyAccountStatus, logRequest | `{ threadid, shiny?, price? }` (a positive `shiny` pays in Shiny; `price`: the share the player was shown, in the way they pay) | `{ error: 0, coords: [x, y] }`; soft refusal `{ error: 1, message, reason, retryat?, price? }` | Accepts the thread's invitation to move (#205, Flash's `MapRoom.as:263`): the caller's main yard moves onto the inviter's Map Room 2 outpost, which is deleted (cell and save) with its buildings and housed monsters, and leaves the inviter's `outposts`; the caller's own outposts stay theirs and their old home cell goes wild. 404 `mailboxErr()` when the thread has no invitation, 403 `permissionErr()` unless it is addressed to the caller, 409 `inviteClosedErr()` once it is answered, withdrawn, lapsed (7 days) or void (the outpost no longer the inviter's). Checked again under locks on both main yards (in `basesaveid` order) and then the outpost, in one transaction: the caller on Map Room 2 in the outpost's world (`notMapRoom2`, `otherWorld`), not in their relocation cooldown (`coolingDown`, with `retryat`), with a home cell (`noHomeCell`), neither yard under attack (`underAttack`), and able to pay their share (`notEnoughResources`, `notEnoughShiny`, `shinyLocked`): 15,000,000 of each resource or 750 Shiny (`game-rules/maproom/movePrice.ts`). When that is more than `price`, `priceChanged` with the new `price`; a lower one is simply charged, so a page left open from Beta 13 to patch 13.7 (1% more for every outpost) pays today's. Then the inviter pays the same share the way they chose when sending (`hostpayment`), at most the `hostprice` kept then, else `hostCantPay`. One with no `hostpayment` (before beta 7) is paid by the caller alone: 10,000,000 of each resource or 1,200 Shiny. Alliances no longer matter (beta 7, design v5 §12). A soft refusal writes and charges nothing and leaves the invitation open. On success the 24-hour relocation cooldown starts and the inviter gets an `inviteaccepted` notice. Rules: `services/mail/inviteRules.ts`. |
| POST | `/base/rejectmigratetofriend` | verifyUserAuth, verifyAccountStatus, logRequest | `{ threadid }` | `{ error: 0 }` | Declines the thread's invitation to move (#205, Flash's `MapRoom.as:337`), with the same 404/403/409 as accepting; the inviter keeps the outpost and gets an `invitedeclined` notice. |
| POST | `/base/migrate` | verifyUserAuth, verifyAccountStatus, logRequest | `MigrateBaseSchema`: `type` (`BaseType`), `baseid`, `shiny?` (positive: pays in Shiny), `price?` (as the player was shown, in the way they pay), `resources?` (ignored) | Three shapes depending on branch: cooldown active → `{ error: 0, cantMoveTill, currenttime }`; `type="random"` (empire overrun) → `{ error: 0 }`; normal migrate-to-outpost → `{ error: 0, coords: [x, y] }` | Relocates the player's home base. A 24-hour cooldown (`userSave.cantmovetill`) applies after any migration. `type="random"` leaves and rejoins a Map Room 2 world at a new random location, free, only for a player on Map Room 2 (`reason` `notMapRoom2` otherwise, issue #190), on Flash's lost-main-base gate (`BASE.as:2340-2341`, `randomRelocateRefusal`): the main yard, caught up to now as a load would, is below 10% of its health (every building but traps and walls), the player is in no alliance and owns no outposts, and no attack on the main yard is running; otherwise `relocateRefusedErr` with `reason` `notMapRoom2`, `yardStanding`, `inAlliance`, `hasOutposts` or `underAttack` (HTTP 200, `error` set). Otherwise it swaps the home cell onto one of the **caller's own Map Room 2 outposts** in their world, deletes that outpost's cell and save, and charges the server's price: 30,000,000 of each resource or 1,500 Shiny (`game-rules/maproom/movePrice.ts`, shared with the web client). A player with a free move (patch 13.1: `save.freemoveuntil`, unix seconds, given by its migration to everyone then on Map Room 2 and sent to the owner on their own yard loads, null when there is none) pays nothing and does not wait for the cooldown; the move sets it to null and starts the cooldown. The outposts' income is paid up to now first. When the price is more than the posted `price`, `movePriceChangedErr` with `reason` `priceChanged` and the new `price` in `data`, nothing charged; a lower one, or a page that names none, is charged today's price. Refused, as HTTP 200 with `error` set and `reason` in `data`, when the outpost is not found, in another world, not an outpost, not the caller's, when it or the main yard is under attack (`underAttack`), or when the caller cannot pay (`notEnoughResources`, `notEnoughShiny`, `shinyLocked`); the main yard's row is locked first, then the outpost's (WP7). All writes run in one transaction under a lock on the main yard row. |
| POST | `/base/checkpoint` | verifyUserAuth | `AttackCheckpointSchema` | `{ error: 0, stored, tick? }` | The web client's running record of an attack, so one left without a save is finished by the server rather than undone. See "Leaving an attack: checkpoints and finalisation" below (issue #138). |
| POST | `/base/leave` | verifyUserAuth | `{ basesaveid (0 for a yard with no row), baseid?, attackid }` | `{ error: 0, left }` | The attack page has left an attack it has no result to save for: with nothing dropped the yard is free again at once, with something dropped the attack lands from its last checkpoint. Only the caller's own attack, and only the one named; anything else answers `left: false`. Not a real action for presence. (`services/base/ownAttacks.ts`.) |

**Base load/save response envelope.** Both `/base/load` and `/base/save` (and `/base/updatesaved`)
spread the full set of `@FrontendKey`-decorated fields from the `Save` entity (see Data
Models §Save) into the top level of the response, via `mapSaveData`/`buildSaveData`
(`services/base/mapSaveData.ts`). On top of the raw save fields, `/base/load` additionally
adds: `relationship` (`EnumBaseRelationship`), `canattack` (bool, from `canAttack()`), `flags`
(the full feature-flag object — see §5 Game data), `worldsize: [800, 800]`, `error: 0`,
`id` (= `basesaveid`), `storeitems` (the **entire** store catalog, verbatim — see §5),
`tutorialstage`, `currenttime`, `pic_square` (base owner's avatar), `chatservers` (a 1-element
array with `CHAT_WS_HOST`), and — only when the caller owns the base — `chatenabled: 1`,
`chattoken`, `chatchannel`, `alliancedata` (see §Alliance and §Chat), and, outside
Inferno, `playerlevel` (the player's level from their main save, as the yard routes send it; #192). A `build` load of the caller's own main yard, or of one of their Map Room 2
outposts, adds `completed`: what its catch-up finished, in the yard routes' shape (see "The owner's `/base/load`" under "Yard actions"). With the new Inferno switched on (`INFERNO_ENABLED`), a `build` load of the caller's own main yard also adds `infernostate`: the `GET /bm/inferno/state` answer without `error`, plus `raised` (the cave level Moloch's emergence just went up to on this load, or null) and `raid` (Moloch's raid for that level, or null; see "Moloch's emergence" under "The new Inferno (beta.5)"). Map Room 3 build/attack adds a `player.buffs` / `attackingplayer.buffs` /
`defendingplayer.buffs` object keyed by small numeric buff-type ids (`2`=resource rate,
`10`=resource capacity, `1`=defender damage reduction %, `5`/`6`=stronghold attacker/defender
damage bonus %). `idescent` mode additionally overwrites `resources` with the player's
`iresources` and filters `wmstatus` down to descent-tribe ids 201–213.

**`BaseMode` values** (`enums/Base.ts`): `build`, `attack`, `wmattack` (wild-monster attack),
`view`, `help`, `ibuild`, `iattack`, `iwmattack`, `idescent`, `iview`, `ihelp`, `wmview`,
`iwmview`, `"0"` (default/unset).

**Save write keys** (`enums/SaveKeys.ts` / `Save.saveKeys` / `Save.attackSaveKeys` in
`database/models/save.model.ts`). On a normal (non-attack) save, the server iterates
`Save.saveKeys` (`buildingdata`, `buildingkeydata`, `researchdata`, `stats`, `rewards`,
`tutorialstage`, `aiattacks`, `monsters`, `resources`, `iresources`, `lockerdata`, `events`,
`inventory`, `monsterbaiter`, `mushrooms`, `monsterupdate`, `buildinghealthdata`, `frontpage`,
`academy`, `loot`, `storedata`, `coords`, `quests`, `player`, `krallen`, `siege`,
`buildingresources`, `attackloot`, `lootreport`, `attackersiege`, `updates`, `effects`,
`homebase`, `outposts`, `wmstatus`, `chatservers`, `achieved`, `attacks`, `gifts`,
`sentinvites`, `sentgifts`, `fbpromos`, plus the scalar fields `level`, `catapult`, `flinger`,
`destroyed`, `damage`, `locked`, `protected`, `champion`, `over`, `usemap`, `basevalue`,
`empirevalue`, `points`) and, for each one present in the raw request body, either runs a
dedicated handler or falls back to `JSON.parse`-and-assign:

| Key | Handler (`controllers/base/save/handlers/`) | Behavior |
|---|---|---|
| `resources` | `resourceHandler.ts` (`resourcesHandler`) | Adds the client's `{r1..r4, r1max..r4max}` delta onto the stored pool (`updateResources`). When the owner is saving from an **outpost** session, the `rNmax` fields are dropped (`skipCapacity`) — capacity is a property of the main yard's buildings, not the outpost's. |
| `iresources` | same handler, `key: SaveKeys.IRESOURCES` | Same, but writes the Inferno resource pool. |
| `academy` | `academyHandler.ts` | Parses `{[monsterKey]: {level}}`, clamps every `level` to a maximum of `6`. |
| `buildingdata` | `buildingDataHandler.ts` (attack only; non-attack just assigns directly) | On an **attack** save, non-trap buildings are never modified by the client payload — they're always taken from the DB. The only legitimate change is removing a triggered trap (`t===24` TRAP or `t===117` HEAVY_TRAP): if the client's submission no longer includes that trap's key, it's dropped from the defender's `buildingdata`. On a Map Room 1 or 2 attack the fired traps are the server's replay's, not the save's (issue #23, C3, see "The battle is the server's" below); only a Map Room 3 attack still reads them from the save. The save that ends the attack also empties a fallen Monster Bunker's garrison (`m`, issue #130, `services/base/combat/bunkerGarrison.ts`), as Flash's `Export` leaves a bunker at zero health empty (`BUILDING22.as:683-700`): the bunkers the server's replay brought down, whatever the save reports. Each bunker the battle fought with (the session's `defenderForces`, issue #195) then holds what the replay left it: its survivors back in, its dead gone, a fallen bunker only the defenders that were out (`garrisonsAfterBattle`). A Housing the replay brought down takes its housed monsters with it (issue #160), see "A fallen Housing's monsters" below. |
| `champion` | `championHandler.ts` (attack only) | Map Room 3 only: `hp` can be lowered by an attack, and only if the reported `hp` is less than the stored value (`Math.min`) — every other champion field is server-authoritative. On a Map Room 1 or 2 attack each defender's champion that came out of its Champion Cage (a basic champion and a Krallen can both defend, issue #310) takes the health the server's replay left it, never more than it had, 0 if it died, and heals from there (issue #195, `services/base/combat/defenderChampion.ts`). It defends at the health it has healed to by the attack load, not the health stored at the owner's last visit (`servedDefenderForces`, `championsHealedTo`), and every save that moves the defender's `savetime` heals the caged champions up to it first (`healChampions`, `services/yard/catchUpChampions.ts`), so no healing is lost; every other champion and field stays as stored. The save's `champion` is only compared (`attack-replay-mismatch` field `champion`). On the save that ends an attack, the **attacker's** own champions come from `attackerchampion` the same way (issue #23, C1, `services/base/combat/attackerRow.ts`): only `hp`, only downwards, and only for a champion the fling log flung; level, feeding and status stay as stored. |
| `attackersiege` | `attackerRow.ts` `siegeAfterAttack` (attack only) | Never written as sent (issue #23, C1). On the save that ends the attack, the attacker's stored `siege` stock less one per `siege` event in the fling log; nothing without a usable log. |
| `points` / `basevalue` | inline | `baseSave.points = value.toString()` / `.basevalue = value.toString()` — stored as strings. |
| `buildingresources` | ignored | Server-owned since outposts WP4 (`services/maproom/v2/autobank.ts`): never written from an owner or an attack save. |
| everything else | inline | `JSON.parse(value)` if possible, else stored as the raw string. |

On an **attack** save (`Save.attackSaveKeys`: `destroyed`, `damage`, `champion`, `over`,
`buildingdata`, `buildinghealthdata`, `buildingresources`, `attackreport`, `attackersiege`; the
defender's `monsters` is not among them since issue #23, C2, so an attack save never writes a
yard's housing, and a Map Room 1 tribe keeps its stored or template monsters the same way),
additional attacker-side effects run: `monsterupdate` →
`monsterUpdateHandler.ts`. An MR3 object keyed by creature id is written as sent. An MR2
array of cells is **never written** (issue #103, `docs/design/yard-buildings.md` §4.6): only the
save carrying `over` acts on it, holding the final lock. It catches each of the attacker's own
yards named in it up to now (monsters only, scoped to the caller's `saveuserid`) and subtracts
the monsters that were flung. With a `flinglog` the count is the log's, taken first yard first,
and no yard gives more than it housed at attack entry (`entryHoused`, see "Attack session
binding"). Without a log the count is `clamp(entryHoused − sent, 0, entryHoused)` per yard. A
sent count can never add a monster, and production during the attack is kept. An outpost
that flung loses its protection, as before. An earlier save of the same attack does nothing
with it: every save repeats the whole log, so the final one settles the attack once (the same
rule `finaliseAttack.ts` uses). `attackcreatures` (Flash Map Room 1's whole-army blob) overwrites
the attacker's own `monsters` only when the attack session carries no `entryHoused`, which means
never on an MR2 or MR1 attack (issue #132: an MR1 attack's `entryHoused` holds the main yard
only, and its army settles through `monsterupdate` like an MR2 attack's). `attackloot` →
`attackLootHandler.ts` credits the attacker's resource pool; the resource bombs in the web
client's `flinglog` are then charged to the attacker at the shared rules' bomb costs, floored at 0,
by the save that ends the attack only (issue #90, `services/base/combat/bombSpend.ts`; priced
against the pool the attack load recorded in the session, `attackerResources`, since issue #23,
C3, and against the stored pool for a session without one; a bomb the attacker could not have fired is logged
or, under `COMBAT_SAVE_VALIDATION=reject` (the default since issue #201), refuses the save with reason `bombSpend`; a Flash save
carries no log and nets its bomb spend into `attackloot` instead); `resources` (the defender's
reported delta) → `defenderLootHandler.ts` **only ever subtracts** from the defender/outpost
pool (any positive value in the client's delta is ignored — an attacker cannot top up a base by
lying about the delta), capped at 10,000,000 per resource type per save, and clamped to not go
below 0.

Purchases (`purchase: [itemKey, quantity]`, non-attack saves only) go through
`purchaseHandler.ts`: looks up `storeItems[itemKey]` for its duration (`du`), stacks the
purchased quantity onto `save.storedata[itemKey].q`, sets/refreshes an expiry
(`storedata[itemKey].e = now + du`) for items with a duration, stacks damage-protection time
(`PRO1`/`PRO2`/`PRO3` extend `save.protected`), and calls `updateCredits` to charge or credit
shiny (throws `shinyLockedErr()` 403 if the account is shiny-locked and the item isn't a shiny
*gain* per `game-data/store/purchaseKeys.ts`'s `isShinyGain`).

### Owner saves retired

An owner `/base/save` writes `Save.saveKeys` onto the row close to verbatim — `storedata`,
`buildingdata`, `champion` and the rest — which is how the Flash client banked everything it did
in its own yard. There is no Flash client any more, and the web client never sends an owner save:
its yard changes go through the server-authoritative action routes (Yard Planner, and the yard
action routes of `docs/design/yard-buildings.md`), and its only `/base/save` is the attack result
(`web/src/api/base.ts`, `saveAttack`). So an owner save of a **main** yard (issue #101,
`docs/design/yard-buildings.md` T1) or an **outpost** (outposts plan WP0b) is refused, controlled
by `OWNER_SAVE_MODE`:

- **`refuse`** (default; also what an absent or unknown value means, with a startup warning) —
  the save is refused right after the ownership check, before the attack binding, `validateSave`,
  the economy audit and any write, so the stored row is untouched. One `owner-save-refused` line
  is logged with the caller.
- **`allow`** — the save is applied as before. For debugging only.

The rule is `services/base/ownerSave.ts`'s `isRetiredOwnerSave`: the caller owns the row and the
row's `type` is `main` or `outpost`. Not refused, in either mode: attack saves (the caller is not
the owner, including the resource-bomb charge of issue #90), Inferno yards and Map Room 1 tribe
saves. The Inferno save route
(`/api/:apiVersion/bm/base/save`) applies the same check, because it writes whatever row
`basesaveid` names — the caller's main yard included.

**Refusal shape.** A real HTTP **409** (`isClientFriendly: true`; there is no Flash client left
to need the 200 rewrite):

```json
{
  "error": "Your yard is saved by the server now; this save was not applied. Reload your yard.",
  "errorDetails": {
    "status": 409,
    "data": { "reason": "ownerSaveRetired" },
    "message": "Your yard is saved by the server now; this save was not applied. Reload your yard."
  }
}
```

### Attack session binding

A non-zero `attackid` on a base says only that *somebody* is attacking it. On its own that is
not permission to write to the row, so `/base/save` also requires the save to come from the
account the server recorded when the attack began (`services/base/attackSession.ts`).

**Minting.** A successful `/base/load` with `type=attack` or `type=wmattack` mints the random
`attackid` onto the defender's row and, in the same step, writes a session to Redis under
`attack-session:<basesaveid>` holding `attackerid:attackid:startedat`
(`controllers/base/load/modes/baseModeAttack.ts`). For a Map Room 2 or Map Room 1 attack the
session is stored as JSON `{ attackerid, attackid, startedat, entryHoused }` instead. `entryHoused`
is what each of the attacker's own yards housed at entry, keyed by base id (on Map Room 1, the
main yard only: outposts do not fling there). The parser reads both forms.
Before minting, once every refusal has passed, the load catches both armies up
(`services/yard/armies.ts`, issue #103). The defender's main yard gets the full locked catch-up
its owner's load would give it (a defending outpost: its monsters). The attacker's main yard
gets the same, or is only measured while someone is attacking it. Every attacker outpost
inside the range rule's sweep box around the target gets its monsters caught up and written.
The defender's pool takes in its Map Room 2 outpost income first (outposts WP4, issue #179): a
defending outpost's owner is autobanked under their main row's lock before the catch-up, a
defending main yard inside its locked catch-up, so the `defenderResources` snapshot holds it.
The session also keeps the defence the battle is fought against, `defenderForces` (issue #195,
`services/base/combat/defenderForces.ts`, the shared rules' `defenderForcesOf`): each Monster
Bunker's garrison off the caught-up `buildingdata`, the academy levels its monsters fight at
(the row's own, or its owner's main yard's for an outpost), and the champion at home in its
Champion Cage (the first with `status` 0 and health left). The load serves the same object to
the client as `defenderforces`, and the save and the finaliser replay the battle against the
session's copy, so all three fight one defence. A session minted before it existed replays with
no defence, as its client fought none.
It also freezes the attacker's champions' learned brains, `championBrains` (issue #219,
`brainsOf` in `services/base/attackSession.ts`; the rule is the shared `brain.ts`): each kept
champion's `b` that is not all zeros, made safe and keyed by type, read after the load has landed
any attack the attacker left. The load serves them as `attackerbrains`; the client stamps each
flung champion's log entry with its type's (`champion.b`), and every replay (`fightableLog`, or
`withFrozenBrains` when there is no roster) replaces whatever `b` the log carries with the
session's copy, or removes it when there is none. So the battle is fought with the brains as they
were at launch, whatever the log or the live save says by the time it is replayed.
It freezes the attacker's academy levels the same way, `attackerAcademy` (issue #201), read after
the load's catch-up has finished any training, and serves them as `attackeracademy`; the client
fights at those levels rather than its own-yard load's, which a training finishing in between can
make stale. (Sessions stored while the old alliance power-up Declare War ran also carry
`declareWar`, its longer countdown; the power-ups are removed and nothing writes it now.) Every
replay (save, finaliser, Map Room 1 tribe) uses the session's copies, so a training finishing
mid-attack cannot make an honest save disagree. A session minted before them falls back to the attacker's row at save time.
Only a successful one: every refusal,
range included, is decided before the first write, so an attack the server turns down leaves no
`attackid`, no lock, no attack log and no session key (issue #26). The key's TTL is 480 seconds; the window it
authorises is **420 seconds**, the same `ATTACK_TIMEOUT` `isAttackActive` uses, so a defender
that is free to be attacked by somebody else can no longer be written to by the previous
attacker. The extra 60 seconds of key lifetime exist only so a late save is logged as `expired`
rather than as a base with no attack at all. A Map Room 1 tribe has no stored row, so its
session is keyed by attacker and tribe instead — see "Map Room 1 tribe attacks" below. A Descent
yard (201-213) has none either: its session is keyed by the attacker alone,
`attack-session:descent:<userid>` — see "Moloch's Descent" under "The new Inferno (beta.5)".

#### Map Room 1 tribe attacks

Every player has their own copy of the four Map Room 1 tribes (their `Maproom.tribedata`), so a
tribe attack has no defender row and no `basesaveid`. It is bound the same way all the same
(issue #161; before, a `/base/save` naming a tribe base credited `attackloot` and overwrote the
army with no attack behind it):

- **Load** (`wmattack`, `mapversion: 1`, a tribe base id). Refused with 409
  `mr1TribeRefusedErr` before anything is written (`services/maproom/v1/mr1TribeAttack.ts`) when
  the caller's main save is not on map version 1 (`reason: "notMapRoom1"`), the base is not one
  of the four tribes their map shows now (`"notYourTribe"`: another Town Hall tier's), or it is
  wrecked and has not respawned (`"tribeDestroyed"`, with `respawnAt`). A wrecked tribe whose ten
  minutes are up is stood back up there. A successful load mints the session under
  `attack-session:mr1:<userid>:<tribe baseid>` (`mr1TribeSession.ts`), same format, TTL and
  420-second window.
- **Save** (`/base/save`, `baseid` = the tribe, `basesaveid` `"0"`). The session is checked with
  `checkAttackBinding` (same reasons as below) before anything is written. A save without `over`
  writes nothing. The save carrying
  `over` takes `attack-final:mr1:<userid>:<baseid>` (a copy racing it is refused with
  `reason: "finalising"`) and replays the battle as a Map Room 2 save does (issue #23, C4, see
  "The battle is the server's" below): the fightable log to the save's `tick`, over the tribe as
  the load served it (the template's buildings and pool, the health it has kept), fought as the
  engine's `"tribe"` kind, in a worker. The tribe's `tribeHealthData`, `damage` and `destroyed`
  (and the `wmstatus` flag) come from that replay, `destroyed` by the camp threshold the web
  client applies to a tribe (90% damage), and so does the loot; the save's copies are only
  compared (`attack-replay-mismatch`). A final save with no usable log writes no battle and
  credits no loot. A replay past its 5 s deadline lands nothing yet: the save is answered
  `attackResultPendingErr` (`reason: "replayTimeout"`) and the session is kept for a resent save
  while its window lasts (the web client sends it once more after 4 seconds); with none, the
  finaliser lands the attack from its last checkpoint (see "Leaving an attack" below). It then applies the attacker's side — the army (the flung monsters leave the
  main yard's housing through `monsterupdate` and the fling log, capped by the session's
  `entryHoused`, exactly as an MR2 attack settles; `attackcreatures` is ignored and only the
  main yard's `monsterupdate` entry is read), `attackerchampion`, `attackersiege`,
  the bombs in `flinglog` (issue #90), and the loot — then ends the session, so a copy sent again
  as the page closes lands nothing more. A final save that comes after its attack landed (a copy
  of a save whose answer was lost, or a phone that slept through the fight and woke to play it
  on) is answered `200` as saved, with `alreadysaved: 1`, the tribe as it now stands and the
  landing's own `lootcredited` (kept per tribe for a day, `mr1TribeSession.ts`
  `recordMR1TribeLanded`); one whose window has closed with its checkpoint not yet landed lands it
  first, as the sweep would. A final save while another copy or the finaliser holds the tribe's
  final lock is answered `replayTimeout`, so the client sends it again shortly. The loot credited is the replay's gain through
  `creditableMR1Loot` (`mr1TribeRules.ts`): each resource whole and non-negative, and everything
  taken from that tribe since it last respawned (`tribedata[].looted`) at most its pool — its
  `resources` plus its harvesters' `st` — times `LOOT_GAIN_RATIO` (1.6, the low-level bonus).
  The client checkpoints a tribe attack as it does any other (`basesaveid` 0 and the tribe's
  `baseid`), so one left without this save lands from its last checkpoint (see "Leaving an attack:
  checkpoints and finalisation" below).

**Checking.** On an attack save — the caller is not the owner and the row's `attackid` is
non-zero — the session is read back and checked before `validateSave`, before the economy audit
and before any key is applied, so a refusal leaves the stored row byte-for-byte untouched. The
rule is pure and lives in `checkAttackBinding`:

| Order | Condition | `errorDetails.data.reason` |
|---|---|---|
| 1 | No session stored for this `basesaveid` | `no-session` |
| 2 | `now - startedat >= 420` | `expired` |
| 3 | The session's `attackerid` is not the authenticated caller's `userid` | `wrong-attacker` |
| 4 | The session's `attackid` is not the one now on the row, or not the one the client sent | `stale-attack` |

The binding is derived from the authenticated user, not from anything new the client sends: the
archived Flash client cannot be taught new fields. It does already send `attackid` on every
non-build save (`client/scripts/BASE.as:3264`), and that value is compared when it is present
and non-zero, but only as a consistency check — a value the client holds authorises nothing.

**Refusal shape.** `attackNotBoundErr()` is `isClientFriendly: false`, so like the economy
refusal it comes back as **HTTP 200** with `error` set — the only failure shape the Flash client
turns into a readable message rather than five silent retries. The intended status travels in
`errorDetails.status` as `403`, and the reason in `errorDetails.data.reason`:

```json
{
  "error": "This attack is no longer yours to save. Reload your yard.",
  "errorDetails": {
    "error": "This attack is no longer yours to save. Reload your yard.",
    "status": 403,
    "data": { "reason": "wrong-attacker" },
    "message": "This attack is no longer yours to save. Reload your yard."
  }
}
```

Every refusal writes one `attack-binding-refused` line to the log with the caller, the recorded
attacker and the reason.

**Ending.** A save carrying `over` clears the row's `attackid` and deletes the session key, so
the base is immediately free rather than carrying a key that authorises nothing until it times
out.

**Once.** A save carrying `over` first takes a Redis lock, `attack-final:<basesaveid>` (`SET NX`,
30 seconds), and releases it when it is done (issue #138). The server finishing an abandoned attack
takes the same lock (below), and each ends the session before letting go, so of two that race —
the web client's final save and the copy of it sent as the page closes, or a save and the server's
finalisation — exactly one lands. The loser is answered `replayTimeout` if it arrives while the
lock is held (patch 10.2; was `attackNotBoundErr("finalising")`), and once the row is free it is
answered with the landing (`alreadysaved`, see "A late final save" below) or refused by the
binding check / `permissionErr` as before.

**Replays run in a worker** (issue #23, C5, `services/base/combat/replayRunner.ts`): the save's loot
replay and the finaliser's replay each run in a Bun worker of their own, so the event loop stays
free while the battle is worked out. The save waits 5 s: past that it answers
`attackResultPendingErr` (503 in `errorDetails.status`, `reason: "replayTimeout"`) having written
nothing, and the attack is left to the finaliser, which lands it from the checkpoint on the
attacker's next load or once the window closes. The finaliser waits 20 s and, past that, leaves
the checkpoint for its next pass.

**The battle is the server's** (issue #23, C3, `services/base/combat/battle.ts`). The save that
ends a Map Room 1 or 2 attack (its session carries a roster) replays the fightable log (only what
the attacker housed at entry, and only the bombs its pool at attack start could pay for) to the
client's `tick`, never past the attack's longest end (a save without one is replayed to that end).
From that one run it writes the defender's `buildinghealthdata`, `damage` (whole, at most 100),
`destroyed`, the traps that fired and the bunkers that fell, the loot, and the `attackreport`
(issue #23, C6): built from the log and the replay by the shared rules' `report.ts`, in exactly
the words the web client uses (monster names, bomb names, the result line), so an honest client's
report and the server's are the same text. Its "Left the attack" line is there when the save
carries `left: "1"` (the web client sends it, on the final save and its keepalive copy, when the
player left the attack screen; a client's word that changes nothing but that line); the
finaliser's report always has it. A line says when the defending champion fell (issue #195). The save's own copies
of these are never written. Where they differ from the replay (by field: `damage`, `destroyed`,
`buildinghealthdata`, `firedTraps`, `attackloot`, the attacker's own row, `attackerchampion`
for a flung champion's health and `attackersiege`, and the defender's caged champion's health,
`champion`, issue #195), `COMBAT_SAVE_VALIDATION` decides what it
costs (issue #23, C7, `services/base/combat/saveBattle.ts`): `off` nothing; `log` one
`attack-replay-mismatch` warning and one `Report` row; `reject` (the default since issue #201;
`log` is the way back) the same, then the save is refused with `attackReplayRejectedErr` (409,
`reason: "replayMismatch"`, `fields`, "The server replayed this battle and got a different result,
so it did not take this save.") before anything is written, so a Map Room 2 attack is left to the finaliser, which lands the server's own result
from the checkpoint, and so is a Map Room 1 tribe attack (from its own checkpoint). A Descent save is the exception
(owner, 12 Nov 2026): the same warning and `Report` row, but no refusal; the attack lands with the server's own full
battle, and the answer's `descent` block carries `overruled: true`. The defender's `monsters` is not
compared (C2 ignores it). An `attackersiege` difference alone is logged but never refused
(`LOG_ONLY_FIELDS`, issue #201): the server writes its own siege figure, and the attacker's stock
can honestly move during an attack (bought in another tab after the map loaded). An honest web client fought the same battle with the same engine and the same inputs (the
session's `attackerAcademy` and `declareWar`, above), so its
save writes exactly the figures it showed and is never flagged (`combat/honestSaves.test.ts` replays
40 saves the real web client built; `battle.test.ts` checks both on
the golden replay fixtures, at every point a client can stop, main yards and tribes). The takeover grant
and damage protection read the replay's damage. A save that does not end the attack writes none
of these keys, and a save with no usable log writes no battle at all. A Map Room 3 attack has no
roster to replay and still writes the client's figures.

### Leaving an attack: checkpoints and finalisation (issue #138)

Leaving the web client's attack screen (a reload, a closed tab, browser Back, in-app navigation, a
sign-out) ends the battle at that moment, with its results standing. The client sends its final
save as a keepalive request as the page goes (`web/src/game/attack/plugins/end.ts`). A hidden tab
(another tab, a minimised browser, a locked phone) is not leaving and ends nothing. So that an
attack whose save never arrives (a killed browser, a hidden page the browser or phone discards, a
lost connection) is not undone, the client also checkpoints it:

| Method | Path | Middleware | Request fields | Response |
|---|---|---|---|---|
| POST | `/base/checkpoint` | verifyUserAuth | `AttackCheckpointSchema`: `basesaveid` (0 for a yard with no row, below), `baseid?` (that yard's base id), `attackid?`, `tick` (battle ticks reached), `flinglog` (JSON string, the §3.10 fling log so far), `sources` (JSON string array of the attacker's cell base ids, in the order a fling spends them) | `{ error: 0, stored: true, tick }`, or `{ error: 0, stored: false }` for a log with no events (#79) |

Sent after every drop, bomb and siege weapon, every 5 seconds while the battle runs, and once
more when the page is hidden. Bound
exactly like the attack save (same `checkAttackBinding`). A checkpoint may only extend the one
held: same seed, every stored event unchanged and in place, a clock that has not gone back; else
`attackCheckpointRefusedErr` (409, `reason`: `malformed`, `rewound` or `reseeded`; `ahead` for a
clock further on than the time since the attack began allows at 2x). It writes no
game state: the latest checkpoint is kept in Redis under `attack-checkpoint:<basesaveid>`, indexed
by the set `attack-checkpoints` (`services/base/attackCheckpoint.ts`, `attackCheckpointStore.ts`).
Each checkpoint also keeps a copy of what the attack load recorded in the session (`entryHoused`,
`defenderResources`, `attackerResources`, `attackerlevel`, `defenderForces`, `championBrains`,
`attackerAcademy`, `declareWar`), because the session key is gone 60 seconds after the window
and an attack is often finalised later than that.

**Finalisation** (`services/base/finaliseAttack.ts`) finishes an attack from its checkpoint: the
log is replayed with the shared engine (`combat/abandonedAttack.ts`) up to
the checkpoint's tick, where the attacker was last seen (owner, 28 Dec 2026; this reverses patch
10.2). Only a Repeat attack (`checkpoint.fightOn`) is fought on to the battle's natural end, with
only the log's own flings, bombs and abilities, capped at `MAX_CHECKPOINT_TICK`. The result is
written as an `over` save would write it — flung monsters taken out of the listed cells
(each caught up to now first, monsters only, so production during the attack stays; first cell
first, the same subtraction the attack save uses, `services/yard/attackRoster.ts`), bombs charged against the pool the attack began with (`combat/bombSpend.ts`), loot credited (by the final save's own rule, below), the
attacker's champion health and siege stock, the defender's health, damage, `destroyed`, fired traps,
resource loss and report, damage protection, `attackid` cleared, session ended. It runs, under the
same final lock:

- at the top of `/base/load` for `build` and every attack mode, for every attack the caller left
  without a save, window or not, before any row is read;
- at the top of an `attack`/`wmattack` load, for the target row's previous attack if its window has
  closed; and at the top of a `build` load, for attacks on the caller's own yard whose window has
  closed;
- from a sweep every 60 seconds (`startAttackFinaliser`, `server.ts`), for every attack whose
  window has closed.

The final save and the finalisation discard the checkpoint, so each attack is written once.

**A final save put off** (28 Dec 2026, `services/base/deferredSave.ts`). When a final save's replay
passes its deadline, or its worker does not load, the save is answered `replayTimeout` and its own
log and tick become the attack's checkpoint, marked `saved` (`ended` or `left`), under the final lock
it holds. It must extend the checkpoint held, name the attack still open and not be `ahead` of the
clock as it arrived; otherwise the old checkpoint stays. A Repeat attack's is never touched. The same
save sent again lands as ever; one sent after the finaliser landed it is answered `alreadysaved` with
`landedbattle.saved: 1`, and the page does not say it came too late.

**Given up** (owner, 28 Dec 2026). A replay that fails is tried again at the next sweep. Two minutes
past the window (`LANDING_HOLD_SECONDS`, `landingOverdue`) the attack is given up in one
transaction: the monsters, bombs and siege weapons its log flung are spent, `attackid` is cleared
and the defender's yard keeps everything. So no yard waits longer than that.

**One attack at a time** (owner, 28 Dec 2026; `startOnceLanded`, `services/base/ownAttacks.ts`).
Every attack start, on any kind of yard, by hand or a Repeat, first lands what the player left. If
one of their attacks has still not landed it is refused `ownAttackLandingErr` (409, `reason:
"lastAttackLanding"`), and nothing is written. A short lock, `attack-starting:<userid>`, stops two
tabs from starting at once.

**A late final save** (patch 10.2, `services/base/landedResult.ts`, `lateYardSave.ts`). A final
save that comes after its attack has landed (a phone that slept through the fight and woke to play
it on, or a copy of a save whose answer was lost) is answered `200` as saved, `alreadysaved: 1`,
with what the landing answered, never refused "no longer yours to save". It also carries
`landedbattle` when the server landed or gave up the attack itself: the damage, loot and losses that
counted, which the page shows in place of its own (`services/base/landedBattle.ts`, kept a day). Every landing keeps its
answer under `attack-landed-result:<kind>:<attackerid>:<yard>` (one key per attacker and yard, the
next landing replacing it; `yard` for a row's `basesaveid`, `inferno-player` likewise, `descent`,
`inferno-tribe`, `event` for a yard's `baseid`; Map Room 1 keeps its own, above): a day for a
landing from a checkpoint or on a yard with no row, 15 minutes for a Map Room 2 save landed by hand
(only its own copy needs it). On a row the answer is `lootcredited`, `destroyed` and a destroyed
player outpost's `takeovergrant`, with the yard as any visitor sees it now; the Inferno player
yard's is its `player` block; a Descent's `descent`, a Moloch tribe's `tribe`, an event yard's
`eventyard` and `lootcredited`. The save must name the attack that landed (`attackid`; on a row
always), and is checked only once its binding refused it (`no-session`, `expired`, a row's
`wrong-attacker`/`stale-attack`, a rowless `landed`) or its row's `attackid` is already 0. One whose
window has closed with its checkpoint not yet landed lands it first, exactly as the sweep would. A
final save while another copy or the finaliser holds the attack's final lock is answered
`replayTimeout` (was `finalising`).

**Yards with no row** (owner, 2 Nov 2026: leaving a battle must never undo it). A Map Room 1
tribe, a Descent yard (201-213) and a Moloch tribe of the Inferno map have no defender row: every
player fights their own copy, and the attack's session is keyed by attacker and yard
(`mr1TribeSession.ts`, `descentSession.ts`, `infernoTribeSession.ts`). Their checkpoints carry
`basesaveid` 0 and the yard's `baseid`, are bound to the caller's own session for that yard (any
other `baseid` is refused `permissionErr`; a Descent yard or Moloch tribe also while the Inferno
is off), and are kept under `attack-checkpoint:<kind>:<userid>:<baseid>` (kind `mr1`, `descent`
or `inferno-tribe`) beside the Flinger payload the start served, indexed by the set
`attack-checkpoints:rowless` (`services/base/rowlessCheckpoint.ts`). A checkpoint stored just as
the save landed the attack (its session gone when read back) is dropped again and refused
`no-session`, so it cannot land the attack a second time. The finaliser
(`services/base/finaliseRowlessAttack.ts`) lands such an attack through the kind's own landing
(`scaledMR1Tribes.ts`, `descentLanding.ts`, `infernoTribeLanding.ts`), the same code the final
save runs: the battle up to the checkpoint's tick, as on a row above,
the monsters flung spent, the damage and loot, the Descent's or the tribe's progress, a yard won
only if that battle won it. An Inferno player attack is closed the same way
(`infernoPlayerFinalise.ts`). It runs at the top of the attacker's `/base/load` (`build` and every attack mode),
`/bm/inferno/load` and `/bm/inferno/attack/start`, window or not, and from the 60-second sweep once
the window has closed; under the kind's final lock (`attack-final:mr1:<userid>:<baseid>`,
`attack-final:descent:<userid>`, `attack-final:inferno-tribe:<userid>`). A replay that fails 3
times lands with no battle (the flung monsters and bombs still spent); one that cannot land after
3 more is dropped. Inferno kinds wait while the Inferno is off. An attack left before its first
checkpoint reached the server lands nothing, as on Map Room 2.

These yards have no row whose `attackid` could clear in the landing's own database write, and
ending the session and dropping the checkpoint are Redis steps after that write. So every landing
(final save or finaliser) first sets `attack-landed:<kind>:<userid>:<baseid>:<attackid>:<startedat>`
with NX (kept 8 days; `landRowlessOnce`). A mark already set means the attack has landed: its
leftover session and checkpoint are cleared, a resent final save is answered with the landing
(`alreadysaved`, above) or refused `landed` when none is kept, and the
finaliser logs `attack-finalise-already-landed` and lands nothing. The mark is removed again if the
database write itself fails, so the attack can still land; a crash between the mark and the
write's commit lands nothing (never twice).

The web client pauses new drops while the server is behind (`web/src/game/attack/plugins/checkpoint.ts`):
once a drop has gone 10 seconds without a confirmed checkpoint holding it, new drops, bombs and
siege weapons are refused ("Reconnecting…") until one is confirmed. A failed checkpoint is tried
again after 2 seconds, and one that hangs is given up after 7.

**Champion brains** (issue #219, `services/base/combat/championBrain.ts`). Whatever lands an
attack (the `over` save, a Map Room 1 tribe's `over` save, or the finaliser, which also lands
auto-attacks) runs its replay with the engine's `learn` option. That records a lesson for each
champion the attacker flung: what set its picks apart from the alternatives it had, the damage it
dealt against what it could have dealt, and the health it kept. `championsAfterLessons` then
updates each one's `b` (weights) and `bs` (attack count and each Mode's running baseline) by the
Mode the log flung it in, under the final lock, so once per attack. A defending champion has no
lesson. `b` and `bs` are the server's alone: `ChampionSchema` drops both from every champion list
a client sends, and no path writes a sent list wholesale any more: an owner save ignores its
`champion`, and an Inferno tribe attack takes only lower health for a flung champion, as Map Room 1
and 2 do (`championsAfterAttack`). Krallen is made and raised only by the Krallen Hunt's reward
(`services/events/krallenReward.ts`).

The loot is the final save's (issues #163, #165), and so is the replay: the same `battleReplayInput`
(issue #23, C3), to the checkpoint's tick. The replay fights over the pool the attack load
served (`defenderResources`), at the level it served (`attackerlevel`), with only what the attacker
housed at entry and could fling (`fightableLog`). Its result then goes through `attackLootOf` as an
honest client's save would. So leaving an attack credits exactly what finishing it at the same tick
would: never more than the served pool gives, and the same however the stored pool moved during
the attack (an outpost owner's autobank, another attack). The defender's loss lands on the pool as
it stands, never below zero. A checkpoint without that record (one written before it existed)
credits nothing, as a save without a roster would not; its damage still lands. A bunker the finaliser's replay brought down by the checkpoint's tick loses its garrison, as the final
save's does (issue #130); each bunker it fought with holds what the replay left it, and the caged
champion keeps the health the replay left it, as on the final save (issue #195). A Housing it
brought down takes its housed monsters with it, as on the final save (issue #160).

**A fallen Housing's monsters** (issue #160, `services/base/combat/housingLoss.ts`). Flash put each
housed monster in a random living Housing and killed those in a Housing that was destroyed
(`BUILDING15.as:93-104`), then culled what no longer fit (`HOUSING.as:161-199`). When an attack
lands (the final save, or the finaliser), on a Map Room 1 or 2 main yard or a Map Room 2 outpost
(each its own `monsters.housed`; Map Room 3 and Inferno are unchanged), the server does it without
the dice: each Housing the replay brought down takes its share of every stack, `fallen ÷ standing`
rounded per type to the nearest, halves up (4 Housings, 1 fallen: 10 Pokeys lose 3, 1 Octo-ooze
loses 0). A Housing counts when built and standing as the battle began: one under construction,
or one already at 0 health when the attack began (it held nothing, as Flash housed monsters only in
living Housings; possible on an outpost, whose buildings are not caught up at attack entry), counts
on neither side. What is left is then culled one of every type per pass (`cullHousing`) until
it fits the Housings still standing (health above 0) at their current level (a Housing mid-upgrade
at its old one), Housing Expansion included while it runs; academy levels and the expansion are
the outpost owner's main yard's. Nothing else is touched (bunker garrisons, the champion, hatchery
queues, monsters away) and nothing is refunded. With no Housing fallen nothing at all is applied
at landing, not even the overflow cull; the defender's next load's own cull (`catchUpMonsters.ts`
step 3) still handles every other drop in capacity. The defender's stored `attackreport` gets
one line before its result, e.g. "A Housing fell: 3 Pokeys and 1 Octo-ooze were lost." (the share
and the overflow together, in `report.ts`'s monster names; left out when nothing was lost), and an
outpost owner's attack notice ends ", and N housed monsters were lost." The attacker's end panel is
unchanged.

**The Inferno.** The Flash Inferno's own save route (`/api/:apiVersion/bm/base/save`) is gone
(Inferno WP 7.1). The new Inferno's attacks mint their sessions in `POST /bm/inferno/attack/start`
and land through `/base/save` (see "The new Inferno (beta.5)" below).

### Economy save validation

Every non-attack owner save of a `main` or `outpost` yard is audited against the building cost
table before any key is applied (a `main` one only reaches the audit under
`OWNER_SAVE_MODE=allow` — see "Owner saves retired"), controlled by the `ECONOMY_SAVE_VALIDATION` environment
variable (`off` | `log` | `reject`, default `reject` since issue #43: the audit only sees what
`OWNER_SAVE_MODE=allow` lets through, and no honest client sends an owner save). The rule set, the reference-yard method
(advancing the stored countdowns to "now" before comparing, so a countdown that merely ticked is
never a violation) and the rollout plan are in
[`docs/design/economy-save-validation.md`](design/economy-save-validation.md).

- **`off`** — today's behaviour: nothing is audited, nothing is derived.
- **`log`** — the audit runs and every violation is written as a structured `logger.warn` line
  plus one `Report` row (`services/base/reportManager.ts`'s `logReport`), but nothing the player
  sees changes: `resources.r1max..r4max`, `basevalue` and `points` are still stored exactly as
  the client sent them, and the save always succeeds.
- **`reject`** — the same audit, but a save carrying an *enforced* violation is refused (see
  below), and `resources.r1max..r4max` / `basevalue` are overwritten with the server-derived
  values instead of the client's.

Attack saves, Inferno saves and Map Room 1 tribe saves are never audited.

**Rejection shape.** A rejected save is still an HTTP **200** with `error` set — the same
`isClientFriendly: false` convention as the other six cases in §1 "Errors" — because that is the
one failure shape the archived Flash client can show the player; a real `409` would instead
trigger its silent-retry path. A client should check `errorDetails.data.violations` the same way
it already checks `error`/`errorDetails.message` for every other soft failure:

```json
{
  "error": "This save does not add up (resourceBudget). Reload your yard.",
  "errorDetails": {
    "status": 409,
    "message": "This save does not add up (resourceBudget). Reload your yard.",
    "data": {
      "violations": [
        {
          "rule": "resourceBudget",
          "detail": { "resource": "r1", "delta": 1000000000, "budget": 43200 },
          "enforced": true
        }
      ],
      "elapsed": 61
    }
  }
}
```

A malformed save (`buildingdata` not a map of `{ t, id }` objects, or `points`/`basevalue`/
`resources` not numeric) is instead a real `400` in every mode, since only a broken client sends
one — the request is rejected before an audit verdict exists at all.

**Rule names.** Every violation the audit can record. "Enforced" means it rejects the save in
`reject` mode; a recorded-only rule is always written to the log and the `Report` row but never
rejects, in any mode:

| Rule | Enforced? | Meaning |
|---|---|---|
| `typeChanged` | Yes | A building changed type other than the legacy Stone→Wooden Block (18→17) rewrite. |
| `unknownType` | Yes | A new building has no row in the cost table. |
| `unpaidBuild` | Yes | A new, finished building has no free finish, voucher or inventory source explaining it. |
| `levelJumped` | Yes | A building's level rose by more than the ladder walk allows, or a `cB` building reports a level past 1. |
| `levelDropped` | Yes | A building's level fell. |
| `unpaidUpgrade` | Yes | A level step finished with no countdown, free finish or `IU` voucher. |
| `upgradeBlocked` | Yes | A new countdown started on a building the yard cannot upgrade yet — town hall, prerequisites, busy or damaged, the same detail keys the Yard Planner batch routes use. |
| `countdownJumped` | Yes | A countdown shrank faster than elapsed time with no speed-up voucher to explain the gap. |
| `countdownTooLong` | Yes | A countdown started above `costs[level].time` (scaled by the Sharper Tools multiplier). |
| `capReached` | Yes | More buildings of a type than `quantity[townHallLevel]` allows. |
| `voucherShort` | Yes | An `IB`/`IU`/`BRTOPUP` voucher is smaller than the price it needs to cover. |
| `negativePool` | Yes | The resource delta would take a pool below zero. |
| `resourceBudget` | Yes for `r1`/`r2`; recorded-only for `r3`/`r4` | A positive resource delta exceeds what harvesting, outpost income, refunds and top-ups can explain. `r3`/`r4` (putty/goo) are recorded only, because monster and academy accounting — which also returns putty/goo — is out of scope for this audit. |
| `bufferJumped` | Yes | A harvester's buffered amount is above what it could have produced since the last save. |
| `overCap` | Yes | A positive delta carries a pool from at/below the derived storage cap to above it. |
| `capMismatch` | No (recorded-only) | The client's `rNmax` differs from the server-derived cap. Can't reject, because `reject` mode overwrites `rNmax` instead of comparing it. |
| `basevalueMismatch` | No (recorded-only) | The client's `basevalue` differs from the server-derived value, for the same reason. |
| `pointsJumped` | Yes | `points` grew by more than banking, completions and outpost income allow, or shrank. |
| `unpaidFortify` | Yes | A fortification step appeared in a save, or `fort` rose with no running step about to finish. Fortifying is `POST /bm/yard/fortify`, never a save. |

### Map Room 1 / Inferno

**What is left of the Flash Inferno is refused for good** (Inferno WP 7.1, `refuseOldInferno` in `services/inferno/infernoGate.ts`): every Inferno load mode (`ibuild`, `iattack`, `iwmattack`, `idescent`, `iview`, `ihelp`, `iwmview`) on `/base/load`, `/api/:apiVersion/bm/base/load` and `/api/:apiVersion/bm/base/updatesaved`, `/base/save` naming an Inferno yard or Inferno tribe row (other than the new Inferno's landings, which are routed before this check), and `/api/:apiVersion/bm/neighbours/get` with `type: "inferno"` answer `403` with `reason: "infernoClosed"` (`infernoClosedErr()`) before anything is read or written. The Flash Inferno's own routes, `/api/:apiVersion/bm/base/save` and `/api/:apiVersion/bm/base/infernomonsters`, and the `legacyRoutesOpen` switch are deleted. The new Inferno is `/bm/inferno/*` (see "The new Inferno (beta.5)" below).

| Method | Path | Middleware | Request fields | Response (`ctx.body`) | Description |
|---|---|---|---|---|---|
| POST | `/api/:apiVersion/bm/getnewmap` | apiVersion, verifyUserAuth, logRequest | none | If the user's home cell is on Map Room 3: `{ newmap: true, mapheaderurl, width: 500, height: 500 }`; else `{ newmap: false }` | Tells the client at startup whether to use the legacy (non-grid) map UI or the MR3 grid UI. |
| POST | `/api/:apiVersion/bm/base/load` | apiVersion, verifyUserAuth, logRequest | same as `/base/load` | same as `/base/load` | Identical controller to `/base/load`, mounted under the MR1 API prefix. |
| POST | `/api/:apiVersion/bm/base/updatesaved` | verifyUserAuth, logRequest | same inline schema as `/base/updatesaved` | same shape as `/base/updatesaved` | Same controller as `/base/updatesaved`. |
| POST | `/api/:apiVersion/bm/neighbours/get` | apiVersion, verifyUserAuth, logRequest | `{ type?: string }` (`"inferno"` is refused, `403 infernoClosed`; anything else is the MR1 overworld pool) | `{ error: 0, wmbases: [], bases: NeighbourData[] }` (`wmbases` always empty, kept for legacy compatibility); if the caller has no `save` at all: `{ error: 0, bases: [] }` (no `wmbases` key) | Returns a cached PvP matchmaking list of opponents (`Maproom.neighbors` / `InfernoMaproom.neighbors`, re-rolled every ~2 weeks once ≥10 candidates are found, else retried every 30 min). MR1/Inferno has **no coordinate grid** at all — there is no per-cell or viewport endpoint; browsing opponents means picking from this cached list. |
| GET | `/api/:apiVersion/bm/maproom1` | apiVersion, verifyUserAuth (no `logRequest`: re-read while the map is open) | none | `{ error: 0, now, level, protectedUntil, tribes: MapRoom1Tribe[4], neighbours: NeighbourData[] }` — see "Map Room 1 read" below | The web client's Map Room 1 screen in one read (issue #132). 409 `reason: "notMapRoom1"` once the player's main save is on Map Room 2. |
| POST | `/api/:apiVersion/bm/presence` | apiVersion, verifyUserAuth (no `logRequest`: every 30 s) | optional `{ where: "yard" \| "other", planner: boolean }` (#226): where the player is, and whether the Yard Planner is open; kept 120 s as `raid-screen:<userid>`. A body in any other shape counts as none | `{ error: 0, now, lastAction, attack?: { by, ends }, raid?: RaidView }` (#275, `services/user/presenceAnswer.ts`): the server clock, the last real action (unix s, 0 when none in the last 10 min), an attack running on the main yard (attacker's name, latest end), and the open wild monster raid (see "Wild monster raids") | The web client's presence ping (#242, `controllers/maproom/presence.ts`): refreshes `last-seen:main:<userid>` (120 s), the presence mark of the online rule (`services/user/online.ts`, #271: online also needs a real action in the last 10 min). Sent every 30 s while the tab is visible and the player is on any game screen past sign-in (yards, maps, attack, Baiter, Watch); writes no save, and reads the main save's `attackid`/`attacks` only while an attack session exists on it. Flash refreshed the same key with its `updatesaved` poll. Not a real action. A ping saying `{ where: "yard", planner: false }` may also open a wild monster raid that is due (`raidOnPing`); a ping with no body never does, and a raid check that fails is logged and never fails the ping. |
| POST | `/api/:apiVersion/bm/presence/stay` | apiVersion, verifyUserAuth, logRequest | none | as `bm/presence`, with `lastAction` = now | The "Stay protected?" prompt's tap (#275): refreshes the presence mark and is on the real-action list (`services/user/realActions.ts`), so the player is online again for 10 minutes. |


#### Map Room 1 read

`GET /api/:apiVersion/bm/maproom1` (`controllers/maproom/getMapRoom1.ts`, pure shape
`services/maproom/v1/mapRoom1View.ts`) answers everything the web client's Map Room 1 screen
shows. It does what Flash's map did on open — the build-mode load with `mapversion: 1` plus
`bm/neighbours/get` — so it writes: tribes wrecked at least ten minutes ago are stood back up,
the four current tribes are merged into the save's `wmstatus`, and the neighbour list is
re-searched when its cache has run out (same cache rules as `bm/neighbours/get`).

```jsonc
{
  "error": 0,
  "now": 1790000000,          // server unix seconds, to count respawnAt / protection down
  "level": 12,                // the player's base level
  "protectedUntil": 0,        // when the player's own damage protection ends; 0 without any
  "tribes": [                 // always 4: Legionnaire, Kozu, Abunakki, Dreadnaut
    {
      "baseid": "3",          // for wmview / wmattack with mapversion: 1
      "tribe": "Legionnaire",
      "tier": "TH3",          // NEW (Town Hall 1-2) | TH3 | TH4 | TH5 | HIGH (6+)
      "level": 11,            // pin level: player level -1, 0, +1, +2 (min 1)
      "destroyed": 1,
      "damage": 95,           // last attack's damage % this tribe life; 0 when fresh
      "respawnAt": 1790000420 // unix seconds a wrecked tribe is back; 0 when standing
    }
  ],
  "neighbours": [ /* the `bases` of bm/neighbours/get, plus protectedUntil on each */ ],
  "practice": {               // only while this player's guided-start practice camp is open (#227)
    "baseid": "1",            // Flash's tutorial camp id; wmview / wmattack with mapversion: 1
    "name": "Practice camp",
    "level": 1,
    "destroyed": 0,
    "damage": 0,              // last attack's damage %, 0 when fresh
    "step": "pick-camp"       // the guide's macro step (open-map, pick-camp, attack, attack-result, ...)
  }
}
```

Every account faces its Town Hall's tier among the four tribes (issue #132). Base 1, Flash's
tutorial camp, is now the new-player guided start's private practice camp (issue #227,
`docs/design/tutorial.md` §5): it is listed as `practice` and attackable only by the one player
whose `onboarding.camp` is open (`services/maproom/v1/practiceCamp.ts`; anyone else's attack
load is refused `notYourTribe`), is kept in their `Maproom.tribedata` but never respawns and gets
no `wmstatus` entry, and is removed when they win or skip.
Every neighbour entry (here and in `bm/neighbours/get`) carries `protectedUntil`, the unix
second its damage protection ends, 0 without any. Refused with a real 409
`{ error, errorDetails: { data: { reason: "notMapRoom1" } } }` when the player's main save is
not on map version 1.

### The new Inferno (beta.5)

The Inferno the web game is building (`docs/design/inferno.md`), separate from the closed Flash
routes above. Every route is behind `infernoConfig.enabled` (`server/src/config/InfernoConfig.ts`,
env `INFERNO_ENABLED`, off unless `on`/`true`): switched off, each answers `403` with
`reason: "infernoOff"` (`infernoOffErr()`, `requireInfernoEnabled` in
`services/inferno/infernoGate.ts`) before anything is read. The player's progress is the
server-only table `inferno_progress` (see §3).

**The Inferno's next part** (beta 12, owner 18 Dec 2026, desk inferno-hide1) has a switch of its
own, `infernoConfig.next` (env `INFERNO_NEXT`, off unless `on`/`true`), sent to the page as
`flags.infernoNext` (1/0) on every `/base/load` and on `POST /bm/inferno/load`. Off (the default,
as beta 12 ships): the Inferno table stops at Under Hall 6 and Block 3 (`propsFor("inferno")` is
`INFERNO_COSTS_BEFORE_NEXT`, so every upgrade, Shiny, wall, planner and catch-up path refuses Under
Hall 7 and Block 4), the Inferno has no fortify ladder (no Brimstone runes), a level 6 Compound
holds 1,820 (`housingBunkerCapacity()`) and the one-time CPD6 Housing Expansion is not granted,
the Inferno load sends no `pit`, Moloch's pit raid is never offered (his Inferno raids come at
Under Hall 3+ as before), and `GET /bm/inferno/pit` and a `kind: "pit"` attack start answer `403`
`reason: "infernoNextOff"` (`requireInfernoNext`). On: all of beta 12's Inferno.

| Method | Path | Middleware | Request fields | Response (`ctx.body`) | Description |
|---|---|---|---|---|---|
| GET | `/api/:apiVersion/bm/inferno/state` | apiVersion, verifyUserAuth, verifyAccountStatus | none | `{ error: 0, now, cave: { shown, level, maxLevel: 5 }, emergence: { lastAt, nextAt, done }, descent: { level, destroyed: 0\|1[13], passed }, hasYard, korathUnlocked, korathNotice, underHall }` (unix seconds; `nextAt` 0 = any time, null once all five raids are done) | How far the player is on the way into the Inferno (`controllers/inferno/infernoState.ts`). `cave.shown`: Town Hall 5 or a cave already above level 0, once the tutorial is over (Flash: stage above 200). `descent.level` is Flash's counter, 1 + yards beaten, 14 once passed. `korathUnlocked` (WP 5.1, owner I10): the player owns an Inferno yard, so the Champion Cage raises Korath. `korathNotice`: Korath unlocked and the player not yet told (`POST /bm/inferno/korath/seen` clears it). `underHall` (WP 6.1): the Under Hall level of the player's Inferno yard as last saved, 0 before the Descent is passed (not read then) or with no Inferno yard; the main yard's build menu counts its Inferno buildings by it (see "Inferno buildings in the main yard" under "Yard actions"). Read-only. |
| POST | `/api/:apiVersion/bm/inferno/korath/seen` | apiVersion, verifyUserAuth, verifyAccountStatus, logRequest | none | `{ error: 0 }` | The player has been shown "Korath unlocked" (WP 5.2, `controllers/inferno/infernoState.ts`, `services/inferno/korath.ts`): writes `inferno_progress.korath_notice_at` once (and `korath_unlocked_at` if an older row lacks it), so `korathNotice` turns false. Nothing changes before Korath is unlocked or once already told; the answer is the same either way. `403` `infernoOff`. |
| POST | `/api/:apiVersion/bm/inferno/attack/start` | apiVersion, verifyUserAuth, verifyAccountStatus, logRequest | `{ kind: "descent", baseid: "201"-"213" }` | `{ error: 0, kind: "descent", yardkind: "inferno", attackid, descentyard, level, base, defenderforces, attackerbrains, attackeracademy, attackerranks?, flingercapacity, descentloot }` | Starts a Descent attack (`controllers/inferno/descentAttack.ts`, WP 1.11): see "Moloch's Descent" below. Refused with `409` `infernoAttackRefusedErr` (`reason`: `kindNotReady` for any other `kind`, `caveClosed` below cave level 5, `descentPassed`, `notDescentBase`, `notNextBase` with `next` = the yard that can be attacked) before anything is written. |
| POST | `/api/:apiVersion/bm/inferno/view` | apiVersion, verifyUserAuth, verifyAccountStatus | `{ baseid }` (another player's Inferno yard) | the yard's save fields masked as any look at someone else's yard (`viewMask.ts`: no traps, art levels, health re-measured on the Inferno table) plus `{ error: 0, currenttime, level, ownername }` | Inferno WP 3.4 (`controllers/inferno/infernoView.ts`): Flash's read-only `iview` from the Inferno map; writes nothing; no replays. `409 notInfernoPlayer` for anything but another real player's live Inferno yard, `409 targetUnderAttack` while it is attacked. |
| POST | `/api/:apiVersion/bm/inferno/load` | apiVersion, verifyUserAuth, verifyAccountStatus | none (own yard only; no base id is read) | the Inferno yard's save fields (as `/base/load` filters them: `buildingdata`, `buildinghealthdata`, …) plus `{ error: 0, id, baseid, currenttime, credits, resources: { r1, r2, r3, r4, r1max, r2max, r3max, r4max } }` | Loads the caller's Inferno yard (`controllers/inferno/infernoLoad.ts`, `services/inferno/infernoLoad.ts`, WP 1.14). Under the yard row's lock the harvesters catch up from `savetime` (else `createtime`) to now at the Inferno table's rates (`catchUpHarvesters` with kind `inferno`): each fills its own buffer `st` and stops when full, as in Flash; nothing goes into the purse until it is banked (WP 1.16). Skipped while the yard is attacked. `resources` is the purse, the main save's `iresources` (Bone, Coal, Sulfur, Magma), answered as stored (Descent loot can sit above the cap), with one cap for all four: 10,000 plus each finished Resource Pod's Inferno capacity, times the Inferno yard's own Improved Packing Skills (its `storedata.BIP`, as Flash reads the loaded yard's store data, `BASE.as:1082`; `BASE.as:4705-4828`). `credits` is the shared Shiny. Refused with `409` `reason: "noInfernoYard"` when the main save names no Inferno yard of the caller's (none is made here; the 13th Descent win makes it). |
| POST | `/api/:apiVersion/bm/inferno/transfer` | apiVersion, verifyUserAuth, verifyAccountStatus, logRequest | `monsters` (JSON `{ "IC1": 4 }`: whole counts of 1 or more) | the main yard's state, as every yard action answers (see "Yard actions"), with `report: { moved, compound, housed, used, capacity }` | Brings Inferno monsters up from the Inferno yard's Compound into the main yard's Housing (WP 2.5, `controllers/inferno/transfer.ts`, `services/inferno/transfer.ts`; Flash's `INFERNOPORTAL.AscendMonsters`). A main-yard yard action: the main row is locked and caught up, then the Inferno yard's. Free and one way. Refusals: `400` `notInferno { monster }` for an id that is not an Inferno monster; `409` `notEnough { monster, have, need }` when the Compound holds fewer; `409` `noRoom { used, capacity }` when the main yard's Housing (above 10 health, the Housing Expansion counted) cannot take them; `409` `noInfernoYard`; `409` `mapRoom3`; `409` `underAttack` (either yard); `403` `infernoOff`; `409` `notInOutpost` / `notInInferno` when sent with an outpost's or the Inferno yard's `baseid`. |

**The login tip** (beta 13, `services/loginTip/loginTip.ts`): now and then, after login, a small
window suggests one useful thing. The owner's build-mode load of their own main yard carries
`logintip`, the kinds that may show now (`locker`, `academy`, `lab`, `hatchery`, `upgrade`); left
out when none may: one was on the screen in the last 30 minutes, the player ticked "Don't remind me again today" in
the last 24 hours, below level 10, in the guided start,
or on a quiet login. The kind shown longest ago comes first, and the client takes the first
it has something to suggest for. The routes take verifyUserAuth and share 10 calls a minute:

- `POST /bm/login-tip/claim { page }` → `{ error: 0, kinds }`: the page (a random name it gave
  itself) is about to open one. Checks again on a fresh read and holds the player's lease for 60
  seconds, so of two devices at once one gets kinds and the other `[]`. Saves nothing.
- `POST /bm/login-tip/shown { kind }` → `{ error: 0, marked }`: it has been drawn. Writes
  `save.logintip` by the server's clock, once in 30 minutes; `marked` false when it already had.
- `POST /bm/login-tip/quiet` → `{ error: 0 }`: closed with "Don't remind me again today" ticked. No
  tip for 24 hours, on any device (`save.logintip.quiet`).

**Inferno player attacks** (Inferno S3, `docs/design/inferno.md` §2.7). `attack/start` with
`{ kind: "player", baseid }` starts one on another player's Inferno yard (`playerAttack.ts`) and
keeps its session under `attack-session:inferno-player:<basesaveid>` until the attack lands or is
closed. The client's `/base/checkpoint` for it is bound to that session and kept under
`attack-checkpoint:inferno-player:<basesaveid>`, never seen by the surface finaliser. The
`/base/save` with `over` lands it (`infernoPlayerLanding.ts`, answering `player: { damage, loot,
lootcredited, total, housedlost }`). An attack left without that save is closed by the server
(`infernoPlayerFinalise.ts`; owner rule, 27 Oct) on the attacker's next `/base/load` or
`/bm/inferno/load`, before their next `attack/start` of any kind, on the defender's Inferno load or
an attack start on the yard once the 420 s window has closed, and by a minute sweep: it lands from
the last checkpoint through the same landing (flung monsters spent, that moment's damage and loot,
protection, revenge). With no battle the server can fight (no checkpoint, none usable, or a final
save with its fling log left out), an attack past a 10 s grace lands as having used its whole army
(every monster committed at the start spent, no damage or loot, protection, revenge, notice); one
left inside the grace only clears the yard's `attackid`. A replay that fails 3 times is given up the
same way. Either way the session ends, so the same attack can be neither saved nor started again.
One attack per yard: `attack/start` is refused `targetUnderAttack` while the yard's last attack is
open or could not be closed, the session is minted with SET NX, and a load closes only the caller's
own attacks and the expired one on their own yard. The attacker banks no more loot than the
defender's purse gave up at landing (plus Flash's low-level bonus). Each landing leaves the
defender an `infernoattacked` notice ("Bramble attacked your Inferno yard. It was left 30%
damaged. 1,200 Bone were looted."), shown once in the away notice (kind `infernoAttacked`) and
kept in the mailbox with the attacker named for Add friend.

**Moloch's emergence** (`services/inferno/emergence.ts`, `emergenceOnLoad.ts`; plan §2.2). The
server decides, on the owner's `build` load of their main yard (`baseLoad.ts`, right after the
open wild raid is cancelled), whether the next of the cave's five raids is due. In order, it is
not when: the switch is off (`off`), the yard is not the main yard (`notMainYard`), the cave is
not showing (`noCave`: below Town Hall 5 or the tutorial not over), all five are done (`done`),
12 hours have not passed since the last (`tooSoon`), an attack is running on the yard
(`underAttack`), a wild monster raid is open (`raidOpen`), or, from the second raid on, the yard is
at 10% of its full health or less (`damaged`; Flash `isBaseReadyForAttack`, checked with the 12
hours in `SetupPortal`, `INFERNO_EMERGENCE_EVENT.as:98`). When due, the cave goes up one level in
one statement (`raiseEmergence`: two loads at once raise it once; a lost race is `race`), the load
answers `infernostate.raised` with the new level and logs `inferno-emergence`. While the cave shows
and fewer than five raids are done, wild monster raids are held back (see "Wild monster raids").

**Moloch's raids** (`services/inferno/emergenceRaid.ts`; plan §2.3, WP 1.9). Right after the raise
the load opens Moloch's raid for the new level as an ordinary open raid (Redis `wild-raid:<userid>`)
with `tribe: "moloch"`, in its warning and due at once (`attackAt` = now: Flash's warning screen
has only "Engage Attack"), and answers it as `infernostate.raid`: the raid view the raid routes
answer (`id`, `phase`, `tribe`, `monsters`, `attackAt`, `warned`) plus `groups`, Flash's groups in
order (`[{ monster, count }]`, one warning-screen card each; raid 1 has two Spurtz groups). The army
is Flash's (`INFERNO_PORTAL_ATTACK.as`, scaled by the player's level), every wave from bearing 186
with Flash's raid strength 0.4-0.9 by empire points (`WMATTACK.as:729-753`). The game starts it with
`/raid/start` and lands it with `/raid/finish`, as a wild raid. By the owner's I14/R5 it differs from a
wild raid in this: bought protection neither cancels its warning nor its start; landing pays no
Shiny and no goal credit (`raidsSurvived`), and the wild raids' timetable (`lastattack`,
`nextAttack`, `sessionsSinceLastAttack`, `lastOpenedAt`) is left as it was (only the fight lock,
`lastRaidId` and `recent` change); and the cave's level was written before the raid opened, so the
stage counts whether the yard holds or falls, or the player quits (a fight left unfinished is
cancelled as any raid's is, and a Moloch warning still open on the next load is called off). On
the **first** raise only, a yard at 10% health or less gets the level with no raid (`raid: null`;
Flash saved the level, then skipped the attack, `UpgradePortal`, `:172-176`).

**Moloch's Descent** (`services/inferno/descent.ts`, `descentSession.ts`, `descentLanding.ts`;
plan §2.4, WP 1.11-1.12). Thirteen Moloch yards, base ids 201-213, each player fighting their own
copy (`game-data/tribes/inferno/molochTribes.ts`), one after the other: only the next unbeaten yard
can be attacked, once the cave is at level 5.
- **Start** (`POST /bm/inferno/attack/start`, above). The main yard's armies are caught up as for a
  Map Room 1 attack (the Descent is fought from the main yard only), and a session is written to
  Redis under `attack-session:descent:<userid>`: `{ baseid, flingerCapacity, session }`, the
  session being the usual one (`attackerid`, `attackid`, `startedat`, `entryHoused`,
  `defenderForces`, champion brains, academy levels and ranks, Declare War), with the same
  420-second window. The yard is served as an **Inferno yard** (`yardkind: "inferno"`: the
  Inferno building table, its Housing Bunkers filled from the yard's `monsters`), with the damage
  it kept from earlier attacks. `flingercapacity` is what one fling may carry: the surface
  Flinger's payload at the attacker's own Flinger level, 0 with none, +25% under Declare War.
  `descentyard` is the yard's number, 1-13, for the client's fight (`AttackSessionOptions.descentYard`: the burn from yard 7); `level` is Flash's counter; `descentloot` the Inferno purse, the report's running total.
- **Landing** is the ordinary `/base/save` naming the Descent yard (`baseid` 201-213, no
  `basesaveid`). It must be bound to that session as an attack save is (`attackNotBoundErr`:
  `no-session` also for a session on another yard, `wrong-attacker`, `expired`, `stale-attack`,
  and `replayTimeout` for a second copy while the first lands; a late copy of a landed attack is
  answered with its landing, see "A late final save"). A save without `over` writes nothing.
  The save with `over` lands once, under the lock `attack-final:descent:<userid>`, and ends the
  session. The server replays the fling log, cut to what a Descent attack can do (no catapult
  bombs, no siege, each fling within `flingercapacity`), over the yard as an Inferno yard with
  the session's defence and the yard's number (base id less 200: from yard 7 surface monsters burn, WP 1.21). The save's own `damage`, `destroyed`, health and `attackloot` are only
  compared (`attack-replay-mismatch`). A replay past its deadline answers `replayTimeout` and lands
  nothing yet; the session is kept for a resent save. An attack with no final save lands from its
  last checkpoint (see "Yards with no row" under "Leaving an attack").
- **What lands.** The flung monsters leave the main yard's housing. The replay's loot, capped by
  what the yard holds less what it gave before, goes into the main save's `iresources` (the
  Inferno purse) with **no** storage cap (Flash). Damage of 90% or more beats the yard; less keeps
  its health and what it gave in `inferno_progress.descent_yards`, so the next attack goes on from
  there (Flash stored a tribe yard between attacks, plan §2.4). The best damage per yard only
  rises. The 13th win passes the Descent (counter 14, `descent_passed_at`) and makes the
  player's Inferno yard (`services/inferno/infernoYard.ts`: a new `inferno` save with Flash's
  start layout — Under Hall, Bone and Coal harvesters at level 1, two level 3 silos — named by
  the main save's `baseid_inferno` and `inferno_progress.inferno_baseid`; never a second one).
  Achievements 18 "Into the Depths" (counter 1, any first attack) and 19 "Rock Bottom" (counter
  14) hear the counter after every Descent attack, won or lost; both are offered only while the
  switch is on (`availableAchievements`).
- **Answer**: the yard as the fight left it (the attack-load shape) plus
  `descent: { won, damage, level, loot, total, captured, infernobaseid }` (`damage` the server's,
  0-100; `loot` this attack's credit; `total` the purse after it; `infernobaseid` once captured).

### Map Room 2

An 800×800 grid per `World`; terrain for cells that have never held activity is generated
live from a noise function seeded by the world's uuid, and is not persisted.

| Method | Path | Middleware | Request fields | Response (`ctx.body`) | Description |
|---|---|---|---|---|---|
| POST | `/worldmapv2/getarea` | verifyUserAuth, verifyAccountStatus (+Discord age check), getAreaLimiter (120/min/user), logRequest | `{ x, y }` (coerced ints, 0–799), `sendresources?` (coerced number, default 0) | `{ error: 0, x, y, data: { [x]: { [y]: CellPayload } }, alliancedata, sv, ...(sendresources===1 && { resources, credits }) }` for an **11×11** block (`x..x+10`, `y..y+10`); `{ error: 0, x, y, data: {}, alliancedata: [] }` (still `200`, no `resources`/`credits` even if requested, no `sv`) if the caller has no Map Room 2 placement | The core "pan the map" call. Throws `mapRoomDisabledErr()` (404, rewritten to 200 by the interceptor since it's `isClientFriendly:false`) if MR2 is disabled server-wide. **No placement** — no `Save` row yet (before the account's first `/base/load`) or a `Save` whose `worldid` is still null (Town Hall < 6, or not yet through `setmapversion`) — returns the clean empty response above instead of throwing (`services/maproom/v2/emptyAreaResponse.ts`), mirroring `/worldmapv3/getcells`'s `{ celldata: [] }` for the same case; the route used to crash with a 500 here (issue #35), which the web client's `ZoneStore` retried forever with backoff since it treats any thrown error as transient. **Fog of war (issue #330):** a cell the caller's sight (`/worldmapv2/sight` below) does not cover comes back as nothing but `{ fog: 1 }` — no owner, alliance, terrain or resource field survives on it, and when every cell in the requested block is hidden the `world_map_cell` query (and the owners/online/truces/invites lookups that follow it) is skipped entirely. `alliancedata` is built only from alliances actually visible on the block (the caller's own, plus any visible cell's owner's) — never one seen only on a hidden cell. `sv` is a short fingerprint of the caller's current sight (`sightBuilder.ts`'s `sightVersionOf`); it changes whenever a sight circle or revealed cell does, so the client can tell a cached zone apart from one it should refetch without diffing the whole sight itself. See "MR2 cell payload" below for `CellPayload` field meanings. |
| GET | `/worldmapv2/terrain` | **verifyApiConsumer (X-API-Key)**, terrainLimiter (10/min/consumer), logRequest | Query: `worldid` (uuid, required) | `application/octet-stream`, exactly 640,000 bytes — one unsigned byte of terrain height per cell, indexed `x*800+y`. Brotli/gzip negotiated, strong `ETag`, `Cache-Control: public, max-age=3600`-style immutable caching, 304 on matching `If-None-Match` | **API-consumer only**, not for the game client — built for an external map-viewer. Full terrain height map for one MR2 world. Carries no base data, so the fog of war shutoff below does not apply to it. |
| GET | `/worldmapv2/snapshot` | ~~**verifyApiConsumer**, snapshotLimiter (10/min/consumer), logRequest~~ none — **always refused** | ~~Query: `worldid` (uuid, required)~~ none read | ~~JSON occupancy overlay: generated at most once every 5 minutes per world; players, cells `[x,y,base_type,uid,baseid,empirevalue,flinger,catapult,damage,protectedUntil,destroyed][]`~~ `bulkFeedDisabledErr()` (404, `isClientFriendly: false`), always, whatever the query carries | **Switched off while Map Room 2's fog of war is on (issue #330, owner decision).** This used to serve every occupied cell in an MR2 world in one request — exactly the whole-world base feed fog of war exists to stop — so it, and any other bulk whole-world base feed for API consumers, goes dark while the fog is on. The old implementation is deleted from the controller; the builder it called (`worldSnapshot.ts`) is left in place in case a per-caller, sight-scoped feed is ever wanted back. |
| POST | `/worldmapv2/sight` | verifyUserAuth, verifyAccountStatus, sightLimiter (30/min/user), logRequest | none | `{ error: 0, sv, sources: SightSource[], revealed: RevealedCell[] }` | **New, issue #330.** The caller's whole fog of war sight at once — every sight circle (`{ x, y, reach }`, their own flingers' and their alliance's union, Declare War's bonus already folded in) and every always-visible cell (`{ x, y }`: their own bases, and the bases of anyone who has ever attacked them) — so the client can draw the fog edge and the minimap without walking it zone by zone, and skip a zone outside it with no `getarea` call at all. Everything here is already visible to the caller through `getarea` too; nothing is leaked that a zone request over the same ground would not already show. **Known gap, flagged for a later issue:** the design's suggested shape additionally tags each source `own`/`ally` and each revealed cell with its owner's `uid`, for the minimap's two-tint drawing — `sightService.ts`'s `getPlayerSight` does not track that split yet (it only ever needed the merged lists for the visibility test itself), so neither tag is in this response today. Neither tag is security-relevant on its own (everything here is already visible either way), so adding the split later changes nothing about what is or is not revealed. |
| GET | `/worldmapv2/alliances` | **verifyApiConsumer**, alliancesLimiter (10/min/consumer), logRequest | none | JSON directory of every MR2 alliance across all worlds: membership, leader, and hostile(-1)/friendly(1) relationship flags | **API-consumer only.** Lets an external map viewer color/label territory by alliance without per-alliance calls. |
| POST | `/worldmapv2/setmapversion` | verifyUserAuth, logRequest (Discord-age check done manually in the controller) | `{ version }` (string→`MapRoomVersion`: 0=NONE, 1=V1, 2=V2, 3=V3) | `{ error: 0, id, baseurl, ...filteredSave }` | Switches the player's Map Room version. The move to Map Room 2 is one way (owner, 2026-09-30): a save already on `mapversion=2` asking for `NONE` or `V1` gets `409 { reason: "mapRoom2Final" }` and nothing is written. `NONE`: leaves the current world, drops to `mapversion=1`. `V2`: requires Town Hall ≥ 6 (unless already `mr2upgraded`) and no alliance; joins a random MR2 world under 2500 players or creates one. `V3`: same TH6 gate; calls the MR3 world-join flow. Shared controller with the MR3 routes below. |
| POST | `/worldmapv2/takeoverCell` | verifyUserAuth, verifyAccountStatus, logRequest | `TakeoverCellSchema`: `{ baseid, resources?: JSON, shiny?→number }` | `{ error: 0 }` | Converts a ≥90%-damaged Map Room 2 cell in the caller's world into the caller's outpost: charges the server's price (`takeoverCost.ts`; a positive `shiny` picks Shiny, the posted amounts are ignored), evicts any previous owner, grants a 12h protection window. Eligibility is `services/maproom/v2/takeoverRules.ts` (issue #182): never a main yard or the caller's own cell; a **wild camp** follows Flash (anyone in range, destroyed, not regenerated 12 h after its last save, not protected, not locked by someone else, no attack running); a **player outpost** can be taken only by the attacker holding its one-time takeover grant (see "Takeover grants" below), which the takeover spends; and the caller must be under 3,500 outposts. Range is `validateRange`. Checks and writes run in one transaction with the caller's main yard, the target and the previous owner's main yard locked. Refused with `takeoverRefusedErr(reason)` (HTTP 200, `error` set, `reason` in `data`). |
| POST | `/worldmapv2/takeoverquote` | verifyUserAuth, verifyAccountStatus, takeoverQuoteLimiter (60/min per user), logRequest | `{ baseid }` | `{ error: 0, baseid, kind?: "camp" \| "outpost", eligible, reason, resources?, shiny?, adjacent?, grantExpiresAt?, affordable?: { resources, shiny }, shinyLocked?, now }` | What taking a Map Room 2 cell over would cost the caller and whether `takeoverCell` would allow it now (issue #82). Runs `takeoverRules.ts` on the same rows, unlocked, then the range rule (`rangeCheckV2`, reported as `outOfRange` instead of thrown), and prices with `quoteTakeover`. `reason` is null when eligible, else a `TakeoverRefusal` or `outOfRange`; payment is answered per way in `affordable`, never as a reason. `grantExpiresAt` is set only on a player outpost while the caller holds its takeover grant; a player outpost without one answers `noTakeoverChance`. A wild camp never attacked has no cell row: it is priced from the coordinates in its id and answers `notDestroyed`. An id that is not a cell of the caller's world, or is water, answers `eligible: false, reason: "notFound"` with no price. Always HTTP 200. `now` is server seconds, for countdowns. |
| POST | `/worldmapv2/declinetakeover` | verifyUserAuth, verifyAccountStatus, logRequest | `{ baseid }` | `{ error: 0, protectedUntil }` | The attacker turns down their one-time takeover grant on an outpost (issue #182): the grant ends and the outpost's 8 hours of damage protection start now. Only the grant's holder, and only while it runs; otherwise `takeoverRefusedErr("noTakeoverChance")`. |
| POST | `/worldmapv2/autoattackplan` | verifyUserAuth, verifyAccountStatus, autoAttackPlanLimiter (120/min per user), logRequest | `{ baseid }` | `{ error: 0, baseid, plan: PlanSummary \| null, missing: PlanShortfall[], outOfRange, underAttack, damage }` | What a Map Room 2 camp's Repeat attack would repeat (issue #221, see "Auto-attack" below) and what the caller lacks for it. Reads only. `PlanSummary` is `{ tribe, level, recordedOn: { baseid, x, y }, recordedAt, monsters, champions: [{ t, l, pl? }], bombs, siege }`, the champions at the level they would fight at now; `PlanShortfall` is `{ kind: "monster", id, need, have }`, `{ kind: "champion", t, reason: "none" \| "hurt" \| "away" }` or `{ kind: "bomb", id, reason: "catapult" \| "cost" \| "unknown" }`. Refused with `autoAttackRefusedErr("notMapRoom2" \| "notACamp")`. |
| POST | `/worldmapv2/autoattack` | verifyUserAuth, verifyAccountStatus (+Discord age check in the controller), autoAttackLimiter (10/min per user), logRequest | `{ baseid }` | `{ error: 0, baseid, tribe, level, damageBefore, damageAfter, damageAdded, conquered, destroyed, loot, lootLeft, flung, champions: [{ t, hp }], bombs, report, plan: PlanSummary }` | Repeats the caller's last hand-played attack on a camp of the same tribe and level, resolved at once (issue #221). `loot` is what landed in the caller's pool, `lootLeft` what their storage left behind; `conquered` is `damageAfter >= 90`. Refusals, before anything is written: `autoAttackRefusedErr(reason)` with `reason` `notMapRoom2`, `notACamp`, `noPlan`, `missing` (with `missing: PlanShortfall[]`), `inFlight` (one at a time per player), `busy` (no replay worker free within 5 s, status 503) or `failed`; `baseUnderAttackErr()` when someone else is attacking the camp; the range error of `validateRange`. `attackResultPendingErr()` (reason `replayTimeout`) when the replay ran past its deadline: the attack then lands from its checkpoint. |
| GET | `/worldmapv2/autoattackreplay` | verifyUserAuth, verifyAccountStatus, autoAttackPlanLimiter | none | `{ error: 0, replay: { baseid, name, load, seed, events, tick, levels, declareWar } \| null }` | The caller's last auto-attack's battle, kept an hour, for Watch (issue #221): `load` is the camp as the battle found it, shaped as an attack load over the pool the attack was served; `events` the log it fought; `tick` the tick it ran to. |
| POST | `/worldmapv2/transferassets` | verifyUserAuth, verifyAccountStatus, logRequest | `{ frombaseid, tobaseid, moved: JSON { id: count } }` — the counts moved (the web client, #196); or Flash's `monsters: JSON [sourceMonsters, targetMonsters]`, two complete replacement blobs, read as the counts they move | `{ error: 0 }`; `{ error: 1 }` with a 400/403 status if a `baseid` doesn't resolve or the two bases have different owners; `permissionErr()` (403) if either base isn't the caller's; `monsterTransferRejectedErr()` (200 + `error`) if a transfer rule refuses | Moves a monster garrison between two of the caller's own bases (main yard ↔ outpost). Both yards' monsters are first caught up to now (issue #103). Since issue #27 the two blobs are validated against those caught-up rows before anything is written (see "Monster transfer rules" below). An accepted transfer applies the counts to the two caught-up `housed` rosters as a delta (#196), so a monster that hatched on either yard since the player's map read stays where it is; the hatchery state (`h`, `hcc`, `saved`, …) stays the server's. A transfer involving an outpost is refused (`rule: "world"`) unless both yards' map cells are on the same world, and any transfer is refused (`rule: "underAttack"`) while either yard has an attack running; the check and the write run in one transaction with the main yard's row locked first, then the two yards (outposts plan WP0). |
| POST | `/api/:apiVersion/player/savebookmarks` | apiVersion, verifyUserAuth, verifyAccountStatus, logRequest | `{ bookmarks: JSON string }` (no zod schema) | `{ error: 0 }` | Persists the player's map bookmark list onto `user.bookmarks`. |

**MR2 cell payload.** `b` (base_type, `MapRoomCell`): `1`=wild monster camp, `2`=own/other
player's main yard, `3`=captured outpost. Cells with terrain height `i ≤ 99` (`Terrain.WATER3`)
are plain water and carry only `{ i }`. A user cell additionally carries: `uid`, `bid`
(baseid), `aid` (owner's alliance id), `n` (owner's username), `l` (calculated level), `v`
(empirevalue), `f`/`c` (flinger/catapult level), `dm`/`d` (damage % / destroyed flag, `d=1` once
`dm≥90`), `lo` (locked — forced `1` while the owner is online or under active attack, `0` on the
viewer's own cell), `p` (protection active), `pe` (when that protection ends, unix seconds; only while `p` is 1, #187), `t` (truce **expiry unix timestamp** with that
owner, absent for the viewer's own cell), `mine` (1 for the caller's own cell), `pic_square`,
`pi` (always `0` — UNVERIFIED: unused placeholder), `fr` (always `0` — UNVERIFIED: unused
placeholder). `r` (the owner's live `resources` object) and `m` (the owner's `monsters`
object, `{}` if unset) are included **only when `mine` is 1**. `m` is the stored blob
caught up to the request in memory: production, the HCC refund and the cull, at the owner's
academy levels (issue #103, `services/yard/armies.ts` `monstersForMap`). Nothing is written, and
the next write catches up from the same snapshot, so the two agree. Before the revamp branch every
cell carried them, which exposed every player's resource and monster counts to anyone panning the
map; the Flash client only ever read them for the viewer's own cell (`userCell.ts`). A wild-monster
cell carries only `{ uid: 0, b, i, bid, n (tribe name, purely `(x+y) % 4`-derived — not random
per-world), l (tribe level), dm, d }` — no `r`/`m`/ownership fields, since it is unowned until
captured. A cell outside the caller's fog of war sight (issue #330) carries none of the above:
just `{ fog: 1 }`, whatever it would otherwise have held.

**Takeover grants** (`services/maproom/v2/takeoverGrant.ts`, issue #182, the owner's rule for
player outposts). When the save that ends an attack (or the server finishing an abandoned one,
`finaliseAttack.ts`) leaves a **player outpost** at 90% damage or more, the usual damage protection
is not started. The attacker gets a one-time grant instead: 10 minutes, kept in Redis under
`takeover-grant:<basesaveid>`, and the outpost's `protected` is set to the grant's end plus 8
hours. That one value keeps everyone else off the outpost while the grant runs (the attack load
and the takeover rules refuse a protected yard), and becomes the normal 8 hours when the grant
ends unused, with nothing to apply later. Only the holder may take the outpost over, once
(`takeoverCell` spends the grant; the new owner gets 12 h). `declinetakeover` ends it early and
starts the 8 hours then. The final `/base/save` answers with
`takeovergrant: { baseid, expiresAt, resources, shiny, adjacent }`, where `resources` (of each of
r1..r4) and `shiny` are the price `takeoverCell` will charge (`takeoverOffer.ts`). 25-89% damage
is unchanged (8 h, no grant). Wild camps have no grant: anyone in range may take a destroyed camp
until it regenerates, 12 h after its last save.

**Auto-attack** (`services/base/autoAttack/`, issue #221; owner decisions of 2026-10-01). A
Map Room 2 wild camp's yard is a fixture per tribe and level, so the server keeps, per player,
tribe (`wmid`) and level, the last attack the player played **by hand** on such a camp, as it
fought it: `bym.attack_plan`, written when a hand-played camp attack lands, from the final
`/base/save` or the finaliser (`attackPlanStore.ts`), never by an auto-attack. The plan is the
fightable log less its siege weapons (which are not repeated; retreats are kept), and the tick the
battle was fought to, so a repeat ends or retreats where the hand-played attack did. The stored
`plan` column is `{ v: 1, tick, events, siege? }`; `slot` is `last` today, room for named plans.
`/worldmapv2/autoattack` refuses anything but a Map Room 2 wild camp on the caller's world (never a
Map Room 1 tribe, a player's yard or outpost, Map Room 3 or the Inferno), and refuses unless every
monster (in the yards that can fling at the camp), the champion (owned, with health, not away) and
every bomb (Catapult level, affordable) is there: no partial attacks. It then goes through the same
doors as an attack by hand: `baseModeAttack` mints the attack and its session, the server stores a
checkpoint from the plan under a fresh seed (the champion at its current level and power level),
and the finaliser lands it holding the attack's final lock (`landCheckpointedAttack`), so a server
that stops in between leaves a checkpoint the sweep lands exactly once. One auto-attack runs at a
time per player (`auto-attack:<userid>`, Redis), and an auto-attack waits for one of
`max(1, cores - 1)` replay-worker slots (`reserveReplaySlot`); saves and the finaliser never wait.
`ATTACK_FINALISER_SWEEP=off` turns the minute sweep off on a server that shares its database with
another (a second dev server).

**Monster transfer rules** (`services/monsters/transferRules.ts`, `planMonsterTransfer`, issues
#27 and #196). Flash's `transferassets` posted a *replacement* `monsters` blob for each yard, so
before the revamp branch a hand-made request could hand the destination a copy of the source's
army and leave the source untouched — monster duplication in one request — and writing the posted
rosters whole later dropped any monster that hatched between the map read and the transfer. A
transfer is now the counts moved (`moved`; a Flash request's are the destination's gain over its
roster now, `movedFromBlobs`, which can move fewer than picked, never more), applied onto both
caught-up rosters, so it can neither create nor lose a monster. Four rules run after the ownership
check, in this order, and the first one to refuse names itself in `data.rule`:

| `rule` | What it refuses | Refusal `data` |
|---|---|---|
| `endpoints` | A yard sending to itself, an endpoint that is not a main yard or an outpost, or a main-to-main move — the client only offers the flow to a player holding at least one outpost | `baseid`, or `from`/`to` base types |
| `quantities` | A count that is not a non-negative whole number, counts that are not an object, or nothing to move | `monsters` (the offending ids) |
| `holdings` | Sending more of a type than the source houses now | `monster`, `claimed`, `held` |
| `capacity` | The destination's resulting roster, whatever it houses now plus what moved, not fitting its Monster Housing | `used`, `capacity` |

Capacity is derived from the destination's own `buildingdata` — every type-15 Monster Housing that
has finished building and is above 10 health, at its stored level, against the Map Room 2 capacity
table `[200, 260, 320, 380, 450, 540]` (`GLOBAL.as:682`), times 1.25 while `EXH`/`EXHI` is running
in `storedata`. The client-written `space` field on the `monsters` blob is **not** trusted for
this. Monster Bunkers and champions are separate pools and add nothing. Housing space per monster
(`cStorage`) is read at the caller's Monster Academy level, which only changes the answer for `C1`.

Both yards are caught up before the rules read them (`catchUpTransferYards`), and the map shows
own rosters caught up the same way, so `holdings` is checked against the caught-up `housed` alone:
a monster still in a hatchery is not housed anywhere and cannot be moved (#131). The production
allowance the rules used to add, for the Flash map's local hatchery ticks, is gone.

Refusals use `monsterTransferRejectedErr()`, which is `isClientFriendly: false` — HTTP **200** with
`error` set to a readable sentence fragment. That is the only shape the Flash client shows the
player: `transferSuccessful` branches on `param1.error == 0` and otherwise prints
`msg_err_transfer` ("There was a problem with the transfer:") with `param1.error` appended
(`MapRoom.as:735-792`). The intended `409` travels in `errorDetails.status`.

### Map Room 3

A 500×500 grid per `World`, precomputed/cached (`getGeneratedCells()`) rather than generated
live. A player's home cell is always ringed by 6 hexagonal defender cells; resource/stronghold
structures likewise carry their own defender rings.

| Method | Path | Middleware | Request fields | Response (`ctx.body`) | Description |
|---|---|---|---|---|---|
| GET/POST | `/worldmapv3/initworldmap` | verifyUserAuth, verifyAccountStatus, logRequest | none | `{ error: 0, celldata: CellData[] }` | Returns **every** cell the caller owns (home yard, outposts, captured defenders) up front when the map opens, so the client has full data for owned structures outside the current viewport before any `getcells` call. |
| POST | `/worldmapv3/getcells` | verifyUserAuth, verifyAccountStatus, getCellsLimiter (60/min/user), logRequest | `CellSchema`: `{ cellids?: JSON string → number[] }`, 1-based ids computed by the client as `y*500+x+1`; capped at 4250 ids/request (plain `400` string error, not zod, if exceeded) | No save/worldid/cellids: `{ celldata: [] }`; otherwise `{ celldata: CellData[], alliancedata }` — a **flat** array, each entry carrying its own `x`/`y` | Fetches specific cells by id (cell-list panning rather than viewport-rectangle panning). Auto-expands the request to include each cell's hex "defender" siblings and parent structure; lazily deletes destroyed outpost cells/saves once `TRIBE_REGEN_TIME` (3 days) has elapsed so the position regenerates. |
| GET | `/worldmapv3/relocate` | verifyUserAuth, verifyAccountStatus, logRequest | none | `{ error: 0, mapheaderurl }` | Leaves the current MR3 world and rejoins a random one under 1000 players (or creates one), placing the player's home yard + 6 defender outposts at a new free sector. |
| GET | `/worldmapv3/getfriendinfo` | verifyUserAuth, verifyAccountStatus | none | `{ error: 0, friends: [] }` (hardcoded) | Stub for a "relocate near a friend" picker — not implemented; always returns an empty list. |
| GET/POST | `/worldmapv3/setmapversion` | verifyUserAuth, verifyAccountStatus, logRequest | `{ version }` | Same as the MR2 `setmapversion` route (shared controller) | The `V3` branch calls the MR3 world-join flow instead of the MR2 one. |

**MR3 cell payload.** Formatting is dispatched by `services/maproom/v3/createCellData.ts`: a
DB cell with `uid > 0` (any real player-owned cell) → the "player cell" shape `{ uid, b, bid,
n, tid: 0, x, y, i, l, fbid: "", pl: 0, r, dm, lo, fr: 0, p, d, t, rel, aid, pic_square }`
(here `t` is a **0/1 truce flag**, not a timestamp like MR2; `rel` is an
`EnumBaseRelationship` code); a `STRONGHOLD`/`RESOURCE`/`FORTIFICATION` cell → the "wild
monster" shape `{ uid: 0, bid, n, tid, x, y, i, l, r, dm, d, b, rel: ENEMY }` (`tid` = tribe
index, coordinate-derived); an `OUTPOST`-type generated tribe cell → `{ uid: 0, b: 100 (EMPTY),
bid, n, tid, x, y, i, l, rel: ENEMY, dm, d }`; anything else (border/plain terrain) →
`{ x, y, i }` only.

### Alliance

Mounted at `/alliance/...`, `verifyUserAuth` + `logRequest` on every route, plus a per-route
rate limiter on a few of them (see `app.routes.ts`: `searchAlliancesLimiter` 30/min,
`allianceJoinRequestLimiter` 10/min, `allianceInviteLimiter` 20/min, and
`allianceCreateEditLimiter` 10/hour counting `createalliance` and `editalliance` together,
`429 { error, reason: "rateLimited" }`; issue #323).

| Method | Path | Request fields | Response (`ctx.body`) | Description |
|---|---|---|---|---|
| POST | `/createalliance` | `CreateAllianceSchema`: `alliance_name`, `alliance_image` (1–41), `alliance_desc` (1–255 chars) | `{ error: 0, alliance: {alliance_id, name, image, description, leader, world_id} }` | Creates an alliance in the caller's current world with them as leader. Throws `alreadyInAllianceErr()` (409) if already affiliated, `allianceNoWorldErr()` (403) with no world, `allianceNameTakenErr()` (409) on a duplicate name, `allianceNameTooShortErr`/`TooLongErr`/`BannedErr` (400) or `allianceDescriptionBannedErr()` (400) from the name/profanity filter (min 3 / max 30 chars, must start with a letter/digit, checked via the `bad-words` filter — the zod schema alone is not sufficient, this check happens after). |
| POST | `/editalliance` | `EditAllianceSchema`: `alliance_image` (1–41), `alliance_desc` (1–255) | `{ error: 0, alliance: {...} }` (same shape as create) | **Leader only** (`requireAllianceLeader` → `permissionErr()` 403). The name is immutable — not accepted by this endpoint at all. |
| POST | `/leavealliance` | none | `{ error: 0 }` | Leaves the caller's alliance. A **leader** may only leave once no other members remain (`leaderMustTransferErr()` 403 otherwise — must promote someone first). The last member leaving **disbands** the alliance (row deleted) rather than leaving it leaderless. Always calls `disconnectAllianceChat(userId)` to evict the user from their alliance's live chat channel. |
| GET | `/myalliance` | none | Unaffiliated: `{ error: 0, alliance: null }`. Otherwise: `{ error: 0, alliance: {alliance_id, name, image, description, rank (global_rank), avg_level, leader_name, number_of_members, online_members} }` | Summary for the "My Alliance" tab. `rank` is standing across the whole map version (not just the alliance's own world). `avg_level` is the rounded average base level of members with a main yard. `online_members` counts members with a recent `last-seen:main:{userid}` Redis key (see §Data models note below). |
| GET | `/myalliancemembers` | none | `{ error: 0, members: AllianceMember[] }` | Full roster for the Members tab — see "Alliance member shape" below. Requires membership (`requireAllianceMember` → `permissionErr()` 403 if unaffiliated). |
| GET | `/getsuggestedmembers` | none | `{ error: 0, members: AllianceMember[] }` (max 50) | **Leader only.** Unaffiliated players on the same Map Room version, sorted by most recently active (`save.savetime DESC`), excluding anyone with a pending invite/request already open with this alliance. |
| POST | `/searchalliances` | `SearchAlliancesSchema`: `search?` (≤30 chars, `ILIKE` substring match), `page` (int, default 0), `world` (stringbool — `"true"`/`"false"` as a string, not a real boolean; see schema comment on why) | `{ error: 0, alliances: [{alliance_id, name, image, members, leader_name, leader_baseid, rank, relationship, ep}], pageSize: 10, totalResults }` | Browse tab, paginated 10/page. `world: true` scopes to the caller's own world; `false` scopes to every world on the caller's Map Room version (never across versions). Sorted by empire points descending. `rank` is `world_rank` or `global_rank` depending on the scope. `relationship` defaults to `AllianceStance.NEUTRAL` (`0`) when the caller's alliance has no flag set for that target. |
| POST | `/requestjoin` | `RequestJoinSchema`: `alliance_id` (positive int) | `{ error: 0 }` | Browse tab's "Request to Join." Throws `mustLeaveAllianceErr()` (409) if already in an alliance, `permissionErr()` (403) if the target alliance doesn't exist, `allianceNoWorldErr()`/`unknownWorldErr()` if the caller has no resolvable world, `joinMapVersionErr()` (403) if the target alliance is on a different Map Room version. Creates a `pending` `AllianceInvite` (`type: "request"`) — lands in the leader's Invites tab. Throws `requestPendingErr()` (409) on a duplicate, `allianceFullErr()` (409) if the alliance is at `MAX_ALLIANCE_MEMBERS` (50). |
| POST | `/inviteuser` | `InviteUserSchema`: `userid` (positive int) | `{ error: 0 }` | Suggested tab / map popup. **Leader only** (`inviteLeaderOnlyErr()` 403 — checked *after* confirming the caller is at least a member, so a non-member gets `permissionErr()` first). Throws `permissionErr()` if the target user doesn't exist, `userAlreadyInAllianceErr()` (409) if already affiliated, `inviteMapVersionErr(username)` (403) if the target has no world or is on a different Map Room version. Creates a `pending` `AllianceInvite` (`type: "invite"`); `invitePendingErr()` (409) on a duplicate, `allianceFullErr()` (409) if full. |
| POST | `/changeinvitestatus` | `ChangeInviteStatusSchema`: `invite_id` (positive int), `status`: `"accepted"` \| `"declined"` (never `"pending"`) | `{ error: 0, ...(joined && {alliancedata}) }` | Answers a row in the Invites tab. Only the side being asked may answer: an `invite` is the invited player's to accept/decline; a `request` is the leader's. Throws `permissionErr()` (403) if the row doesn't exist or the caller isn't the one being asked, `inviteNotPendingErr()` (409) if already resolved, `mustLeaveAllianceToAcceptErr()`/`userAlreadyInAllianceErr()` (409) if the relevant player already joined something else in the meantime. Accepting runs inside a transaction with a row lock on the alliance to prevent overfilling past 50 members concurrently. `alliancedata` (the same shape embedded in base-load — see below) is only included when this specific answer caused **the caller** to join (accepting an invite sent to them), not when a leader admits someone else. |
| GET | `/getmessages` | none | `{ error: 0, messages: InviteMessage[] }` | The Invites tab inbox: `{invite_id, type, status, alliance_name, alliance_image, leader_name, invited_by_name, user_id, user_name, user_pic_square, base_id, update_at_formatted (MM/DD/YYYY)}[]`, newest first. One inbox shows both directions — invites/requests waiting on the caller to answer, and the resolved outcomes of ones they sent. |
| POST | `/deletemessages` | `DeleteMessagesSchema`: `invite_ids` — a **comma-separated string** (Flash form-post artifact) transformed to `number[]`, max 100 ids | `{ error: 0, deleted: <count> }` | Clears selected Invites-tab rows, scoped to the caller's own inbox (ids outside it simply match nothing — no error). A still-`pending` row is **declined**, not deleted (the other party is owed an outcome notice); already-resolved rows are hard-deleted. |
| POST | `/kickmember` | `MemberActionSchema`: `userid` (positive int) | `{ error: 0 }` | **Leader only.** Throws `cannotKickErr()` (403) for self-kick or a `userid` that isn't actually a member of the caller's alliance. |
| POST | `/promotemember` | `MemberActionSchema`: `userid` | `{ error: 0 }` | **Leader only.** Hands leadership to `userid` and demotes the caller to member in the same transaction (an alliance always has exactly one leader) — this is the only way a leader with members remaining can eventually leave. Throws `cannotPromoteErr()` (403) for self-promote or a non-member target. |
| POST | `/changerelationship` | `ChangeRelationshipSchema`: `target_alliance_id` (positive int), `relationship`: `-1` (hostile) \| `0` (neutral) \| `1` (friendly) — coerced int piped through the `AllianceStance` enum | `{ error: 0 }` | **Leader only**, Browse tab. One-directional and private — only changes how the caller's alliance sees the target; the target is never notified, and nothing server-side restricts attacking based on it (advisory only — the client warns before attacking an ally). Throws `cannotChangeRelationshipErr()` (403) for self-target, an unknown target, or a target on a different Map Room version. Setting `NEUTRAL` deletes the stored row rather than writing a zero (neutral = absence of a flag). |

**Alliance member shape** (`AllianceMember`, used by `myalliancemembers` and
`getsuggestedmembers`): `{ user_id, display_name, pic_square, base_id, level (calculated from
points/basevalue), points (empire points), last_attacker (name, or "" if none), is_leader,
status: { online (has a recent last-seen key), damage_protection (save.protected > now) } }`.
`myalliancemembers` sorts by `points` descending; `getsuggestedmembers` sorts by most-recently
active.

**The `alliancedata` object** embedded in `/base/load`, `/base/updatesaved`, and returned by
`changeinvitestatus` on a successful self-join, is built by
`services/alliance/allianceData.ts`'s `getAllianceData(user)`:
`{ alliance_id, name, image, is_leader, relationships: Record<targetAllianceId, AllianceStance> }`
— a much smaller object than `/alliance/myalliance`'s response (no member count/rank/avg
level; those are only fetched for the dedicated Alliance UI, to keep the base-load hot path
cheap). A separate, unrelated `alliancedata` shape — `AllianceRosterEntry[]`
(`{alliance_id, name, image, relationships: {}}`, one per alliance referenced in a chunk of
cells) — is what `getAllianceRoster()` builds for the Map Room `getarea`/`getcells` responses;
its `relationships` field is always empty (`{}`), unlike the base-load version's populated map.

**Power-up run/recharge model** (`config/AllianceConfig.ts`'s `POWERUP_RULES`, backing the
`AlliancePowerup` table): Armament (`ap_armament`) runs 12h, recharges 7 days, costs 20
Shiny/hour to rush; Conquest (`ap_conquest`) runs 6h, recharges 5 days, 20 Shiny/hour;
Declare War (`ap_declarewar`) runs 12h, recharges 7 days, 20 Shiny/hour. A power-up an
alliance has never triggered starts **charging from the moment it's first read**, not from
the alliance's creation date.

**Text filtering**: alliance name and description both go through the `bad-words` npm
package's profanity filter (`services/alliance/textFilter.ts`), independent of and in addition
to the zod length/type validation — a syntactically valid but profane name/description is
rejected with a dedicated error, not a generic 400.

### Mail / Threads

Mounted at `/api/:apiVersion/player/...`, `apiVersion` + `verifyUserAuth` + `logRequest` on
every route.

| Method | Path | Request fields | Response (`ctx.body`) | Description |
|---|---|---|---|---|
| GET | `/getmessagetargets` | none | `{ targets: {} }` if no threads, else `{ targets: { [userid]: { friend: 0, mapver: 2, first_name, last_name?, pic_square? } } }` | Everyone the caller has an existing thread with. `friend` is hardcoded `0` and `mapver` hardcoded `2` — no actual per-user lookup for either. The game's own sender, `userid` 0, has no user row; when the caller has one of its threads it is listed as `first_name: "Backyard Monsters"` (`services/mail/systemSender.ts`). |
| GET | `/getmessagethreads` | none | `{ error: 0, threads: { [threadid]: FilteredMessage } }` | One entry per thread (its last message, `@FrontendKey`-filtered), keyed by `threadid`. Threads with a blocked counterpart or no `lastMessage` are filtered out. `userid` on each entry is rewritten to always be "the other party." `messageid` is the **array index**, not a stable id. Each entry carries the thread's `trucestate`, and (#203) `truceexpire`, unix seconds, when the thread has a truce that ends: an accepted truce's `expires_at`, or the moment a waiting request lapses (`created_at` + 7 days), or for a rejected one when its proposer may ask again; absent for none. |
| POST | `/getmessagethread` | `{ threadid: string→number }` | `{ error: 0, thread: { [messageid]: FilteredMessage } }` | Every message in a thread the caller participates in (silently `{}` if not a participant — no explicit ownership error). Marks the caller's unread messages read and recomputes `save.unreadmessages`. `messageid` is again just the array index. |
| POST | `/sendmessage` | `{ subject, type: MessageType, message (1–580 chars), targetid: string→number, threadid: string→number (0 = new), targetbaseid: string, baseid?: string }` | Success `{ error: 0, messageid: 0, threadid }` (note: `messageid` is hardcoded `0`); soft failure (still 200) `{ error: 1 }` or `{ error: 1, message }` | **General-purpose send, and where truce request/accept/reject live**, piggybacked on `type`: `"trucerequest"` creates a `Truce` row and links it to the thread (409 `truceExistsErr()` while the pair has a live truce: a request still waiting, or an accepted truce not yet expired, #203), or softly `{ error: 1, message, retryat }` when the recipient rejected the caller's last request under 2 days ago, the message saying when they may ask again; `"truceaccept"`/`"trucereject"` resolve the thread's linked truce (404 `mailboxErr()` if the thread has none; 403 `permissionErr()` if the caller isn't the recipient; 409 `truceClosedErr()` once it is answered or has lapsed, 7 days after it was sent; accept sets a 7-day expiry (#203; it was 14), reject sets `expires_at` 2 days on, the proposer's wait). These refusals go out as themselves (#203); any other failure is still the generic 404 `mailboxErr()`. The rules live in `services/mail/truceRules.ts`. `"migraterequest"` (#205) invites the recipient to move their main yard onto the caller's outpost `baseid`: it must be one of the caller's own Map Room 2 outposts, and the recipient another player on Map Room 2 in the outpost's world (in an alliance or not, beta 7), else the soft refusal `{ error: 1, message, reason }` (`notYourOutpost`, `self`, `notMapRoom2`, `otherWorld`) with nothing written. `hostpayment` is how the caller pays their share, `resources` (when left out) or `shiny`, and `hostprice` the share they were shown (15,000,000 of each resource or 750 Shiny), checked now and charged only on accept: `priceChanged` with the new `price` when it is more by now, `notEnoughResources`, `notEnoughShiny`, `shinyLocked`; 409 `inviteExistsErr()` while that outpost already has an invitation waiting. The message itself is the invitation: it stores `baseid`, `worldid`, `coords`, `hostpayment`, `hostprice` (the most the caller will be charged) and `migratestate` `requested`. `"migraterevoke"` withdraws the thread's latest invitation (403 `permissionErr()` unless the caller sent it; 409 `inviteClosedErr()` once it is answered, withdrawn, lapsed or void) and is stored as a message in the thread. The rules live in `services/mail/inviteRules.ts`. `type` is gated by `devConfig.allowedMessageType`; disabled types return `{error:1, message:"Message type disabled on server"}` without persisting. Message/subject run through a profanity filter. Blocking is checked both directions. `targetbaseid` is required by the schema and never read. |
| — | (game notices) | — | — | **Outpost notices** (outposts WP8, #187): when a Map Room 2 outpost's attack ends (the final save, or the server finishing an abandoned attack) and when a player outpost is taken over, its **owner** gets one message in a thread of its own from `userid` **0** (the game), `messagetype` `"outpostattacked"` or `"outposttaken"`, with `coords` and `baseid`, unread, and their `save.unreadmessages` recounted. The attacker and anyone else get nothing. The owner's next main-yard `/base/load` returns the unshown ones in `completed` and marks them read. `userid` 0 is no user (no foreign key on `thread`/`message` user ids, so no migration): `getmessagethreads`/`getmessagethread` list and read these threads as any other, a reply through `sendmessage` finds no recipient and returns `{ error: 1 }` without writing, and `reportmessagethread` will not block it. |
| — | (invitations to move) | — | — | **Invitations to move** (#205): `getmessagethreads` gives a thread with an invitation its latest one's `migratestate` and `migrateexpire` (when it lapses, unix seconds, 7 days after it was sent); `getmessagethread` gives both on each `migraterequest` message, with the outpost's cell in `coords`. `migratestate` is `requested`, `accepted`, `rejected`, `revoked`, `expired` (unanswered for 7 days, read and never written) or `void` (the outpost is no longer its sender's: read, and also written by a takeover, the owner's own move onto it, or the owner leaving the world). The game tells the sender of an answer with a notice from `userid` 0: `inviteaccepted` or `invitedeclined`, with the outpost's `coords`. The answers are `POST /base/migratetofriend` and `/base/rejectmigratetofriend` (World Map). |
| GET | `/conversations` | none | `{ error: 0, conversations: [{ userid, thread, name, pic, photo, level, deleted, mod, gm, seen, last, lasttype, mine, time, unread, waiting, alliance }] }` | **The chat's Messages tab** (beta 13, `services/mail/conversations.ts`): one row per other player, all their threads together, newest first, at most 200. The game team (-1) has a row per thread (`thread`); the game's notices (0) one row, without the attack notices. Blocked players are left out. |
| POST | `/conversation` | `{ with, thread?, before? }` | `{ error: 0, conversation: { with, me, messages, more, replythread, trucethread, blocked, answerable } }` | One conversation, the newest 60 messages oldest first, `before` a message id for older ones. The first page marks it read. Every row has the signed-in player on one side: another pair's reads as empty. Messages are the mail routes' own, with `id`, `first`, `current` (its thread's latest request) and a request's state as it is now. 404 when nobody is there. Sending and answering stay with `sendmessage`, `requesttruce`, `/base/migratetofriend` and the rest. |
| GET | `/attacks` | none | `{ error: 0, attacks: [{ id, type, time, subject, text, stats, cell, attacker, replay, revenge }] }` | **See all attacks** on the Notice Board (beta 13, `services/mail/attackNotices.ts`): the player's own attack notices of the last 14 days, at most 100. `replay` is a defence id this server can play, else null; `revenge` says which map to open (`mr2` with the cell, `mr1` or `inferno` with the base id), only when that map's attack rules allow it. |
| POST | `/requesttruce` | `{ baseid, message (1–580 chars) }` | `{ error: 0, threadid }` (`threadid` since #203); soft failure `{ error: 1, message: "Cannot send message to this user" }` across a block | A **second, independent** way to start a truce, keyed by `baseid` (the web map's cell panel, #203) rather than an existing thread. Resolves the target via `Save.baseid`, which has to be a player's main yard or outpost (404 `mailboxErr()` otherwise, a wild camp included). Always creates a **new** thread (never reuses an existing one, unlike the `sendmessage` path). Blocking is checked both directions, the message runs through the profanity filter (both since #203), and the same live-truce guard (409) and 2-day wait after a rejection (the soft refusal) as above apply. |
| POST | `/reportmessage` | `{ message: id }` | `{ error: 0, stored }` | **Reports one private message** (beta 13, `services/mail/messageReports.ts`) into the same report list as chat lines, with the same limit (10 per 15 min, counted together). Only the player it was written to can report it: any other id, their own message or a game notice is 404. The words, time and sender are read by the server; the case keeps the message and at most 7 lines before and 2 after it, copied at that moment. `stored` is false when they had reported it already. |
| POST | `/reportmessagethread` | `{ threadid: string→number, reason: string }` | `{ error: 0 }` | Adds the other thread participant's userid to the caller's `blockedUsers`. `reason` is accepted but **never stored anywhere** — no `Report` row is created despite the name. No check that the caller is actually a participant of the given thread. Idempotent (no-op if already blocked). Never blocks the game's sender, `userid` 0 (a no-op, `{ error: 0 }`). |

**The web client's mailbox (#193)** calls these routes unchanged, through `web/src/api/mail.ts`:
`getmessagethreads` and `getmessagetargets` when the mailbox opens and after each send or
block, `getmessagethread` when a thread opens (which marks it read), `sendmessage` with
`type: "message"` and `targetbaseid: "0"` (required, unused), and `reportmessagethread` for
Block player (`reason: "block"`, as Flash sent). A `{ error: 1, message }` send is shown
under the text box as it comes. Truces (#203): `sendmessage` with `trucerequest` from a
thread's "Propose truce", `truceaccept`/`trucereject` from a request's Accept and Reject, and
`requesttruce` from another player's cell panel on the map. Its Mail badge reads
`unreadmessages` from `/base/load` (a message count) until the mailbox has fetched the list,
then counts unread threads. See `docs/design/mailbox.md`.

### Notifications (the yard's bell, #257)

Mounted at `/api/:apiVersion/bm/notifications`, `apiVersion` + `verifyUserAuth` on every route
(`logRequest` on the two writes). Table `bym.notification` (migration
`20261004_CreateNotificationTable`); rules in `services/notifications/notifications.ts`. Every
query names the caller, so no route reads or marks another player's rows.

| Method | Path | Request fields | Response (`ctx.body`) | Description |
|---|---|---|---|---|
| GET | `/notifications` | none | `{ error: 0, notifications: [{ id, kind, baseid, at, read, jobs }], unread }` | The caller's notifications, newest first: at most 20, none older than 7 days. `kind` `jobs` is one kind of job a yard answer's catch-up finished; `away` is everything an own-yard `/base/load` finished (hatches and the outpost / yard-attack notices included). `jobs` holds those `completed` entries as they were; `baseid` is the outpost they finished on, null for the main yard; `at` unix seconds. |
| GET | `/notifications/unread` | none | `{ error: 0, unread }` | The unread count. |
| POST | `/notifications/read` | `{ id: string→number }` | `{ error: 0, unread }`; 400 `{ error, reason: "badRequest" }` without a positive id | Marks one of the caller's notifications read; another player's id or a read one changes nothing. |
| POST | `/notifications/readall` | none | `{ error: 0, unread }` | Marks all of the caller's notifications read. |

**Where they are written.** After every successful yard action (`yardRoute`, once its
transaction has committed): one `jobs` row per kind of job its catch-up finished, hatches left
out. On the owner's build-mode `/base/load` of their main yard or a Map Room 2 outpost: one
`away` row with all of its `completed`. Each write prunes the player to their newest 20 and
drops anything older than 7 days. Both answers carry the unread count as `notifications`, so the
client never polls. A failure there (the table missing, say) is logged and leaves the count
out; the yard answer is unchanged.

### Achievements (issue #204)

The player's own list and the pop-ups' `seen` are yard actions (`achievements/state`,
`achievements/seen`, under "Yard actions"). The record is `save.achievements`, a server-only
column on the main save (`services/achievements/state.ts`; `/base/save` cannot write it).
Yard action answers and the owner's build-mode `/base/load` carry `achievements: [{ id, name,
shiny, backfill? }]` when paid unlocks are not yet shown. Shiny and bell lines are paid only
while `ACHIEVEMENT_REWARDS` is on (`config/AchievementConfig.ts`, default on; `off` pauses them);
while it is off unlocks are stored owed and no answer shows them as earned.

| Method | Path | Middleware | Request fields | Response | Description |
|---|---|---|---|---|---|

### Wild monster raids (#226)

Wild monsters raid the player's own main yard (`docs/design/wild-raids.md`; rules in
`services/raids/`, routes in `controllers/raid/raid.ts`). The **presence ping** opens a raid:
when its body says `{ where: "yard", planner: false }`, the player is online (a ping in the last
60 s and a real action in the last 10 min), and the raid is due (level 9+, 4 build-mode visits,
its time come, nothing damaged or repairing, no attack running, and Moloch's emergence not
under way: with the new Inferno on, from Town Hall 5 until its five raids are done, `emergenceHoldsRaids`,
Flash `WMATTACK.as:327`), the server plans the army and
answers it as `raid` in its **warning** (Redis `wild-raid:<userid>`, 5 minutes plus a grace). The
routes below are the player's answers to it. All are `POST /api/:apiVersion/bm/raid/...`,
`apiVersion` + `verifyUserAuth` + `logRequest`, and real actions (`services/user/realActions.ts`).

`RaidView` is `{ id, phase: "warning" | "fighting", tribe, monsters: { [monsterId]: count },
attackAt, warned: 0 | 1, startedAt?, finishFrom?, threat?, sides?, champion?: { t, l } }` (unix
seconds). It never carries the fight's outcome. Beta 10 (`docs/design/wild-raids.md` "Beta 10
threat"): `threat` is the threat the raid was planned at (absent for the Trojan Horse, Moloch and
raids planned before beta 10), `sides` how many directions it lands from when more than one, and
`champion` the wild champion it brings (type 1-4, level 1-6). A threat-raised raid's `events` land
over time (`t` > 0, several bearings), may carry `champion: { t, l, pl, leave }` on a wave of no
monsters, and end with a wave `{ monsters: {}, retreat: true }` that sends every raider still on
the yard home; the client plays them with `raidSpawnsUntil = raidSpawnsUntilOf(events)`, as the
server fought them.

Moloch's emergence raid (`tribe: "moloch"`) is opened by the main-yard load, not the ping, and is
fought through these same routes; the ping answers it while it is open. Its rules (no Shiny, the
timetable untouched, bought protection ignored) are under "Moloch's raids" in "The new Inferno
(beta.5)".

| Path | Request fields | Response (`ctx.body`) | Description |
|---|---|---|---|
| `/raid/engage` | `{ id }` | `{ error: 0, raid }` | "Engage now": `attackAt` becomes now. Refused `noRaid`, `notWarning`. |
| `/raid/prepare` | `{ id }` | `{ error: 0, raid }` | "Prepare defences": `warned: 1`, the top bar counts down to `attackAt` (5 minutes from the warning). Refused `noRaid`, `notWarning`. |
| `/raid/start` | `{ id }` | `{ error: 0, raid, fight: { seed, events, hitLimit, tick, seconds, yard: { buildingdata, buildinghealthdata, resources }, defence } }` | The fight. Under the main yard's row lock the yard is caught up (repairs, harvesters, autobank) and frozen, and the server fights it once in the replay worker (`raidFight.ts`, the same battle as `replayRaid`, 20 s deadline). The outcome stays with the open raid in Redis; the client is handed the seed, the raid's landing events, its hit limit, the yard as the fight found it and the player's bunkers, academy levels and caged champion (`defence`), so it plays the very same fight. `tick` is where the server's fight ended, `seconds` its length at 1x. The yard is locked (`aiattacks.fight = { id, until }` on the save) until the fight's length plus 2 minutes. Refused `notYet` (with `attackAt`), `underAttack` (an attack is running: the raid waits), `notWarning` (already started, also on a retried start: the client reloads, which cancels it), `busy` (503, the worker ran out of time; the raid stays in its warning), `noRaid`. |
| `/raid/finish` | `{ id }` | `{ error: 0, result: { id, tribe, at, defended, health, stolen: { r1..r4 }, shiny, damaged: [buildingId], housedLost, threat?, nextThreat? } }` (`threat`/`nextThreat`, beta 10: the threat this wild raid came at and the next one's; absent for the Trojan Horse and Moloch) | The fight is over on the client. The raid is taken out of Redis exactly once (`GETDEL`) and its outcome landed on the caught-up yard under the row lock (`raidLanding.ts`): fired traps gone (kept in `firedtraps`), bunkers and the caged champion as the fight left them, health into `buildinghealthdata` and each `hp`, the stored `damage`, housed monsters lost with a fallen Housing, `rE: 1` on every damaged building (they repair from here), the bank and each harvester's unbanked `st` robbed of what the raiders took (never below 0), +10 Shiny and `onboarding.counters.raidsSurvived + 1` (goal N1, "survive a tribe attack") when `health` (what is left of the yard over the buildings an attack's damage percentage counts) is 0.9 or more, and the schedule started again from the fight's start (`recent` keeps the raid). The yard lock is lifted. Refused `tooEarly` (with `readyAt`: sooner than the fight at 2x, minus 5 s; the raid stays open), `cancelled` (no presence ping in the last 120 s, so the game was closed during the fight: nothing lands, the yard is unlocked and the raid is still due next visit), `notFighting`, `noRaid`. A finish for a raid that already landed answers what it landed (from `recent`; `damaged` empty, `housedLost` 0) and changes nothing. |
| `/raid/frequency` | `{ preference: "more" \| "same" \| "less" }` | `{ error: 0, preference: 1 \| 0 \| -1, nextAttack }` | The frequency popup's choice: the next raid 2, 3 or 4 days after the last, and the army's size and hits with it. Refused `badRequest`. |
| `/raid/dev/due` | optional `{ threat }` | `{ error: 0, nextAttack }` | **DEV only**, mounted on a local server alone (`devCheckEnabled`): the next raid is due now (sessions and time), at `threat` when given (beta 10). The yard must still be whole, level 9+, and the ping must say `yard`, Planner closed. |

**Errors** are `raidRefusedErr(reason)` (`errors/errors.ts`): the real status (`400` for
`badRequest`, `503` for `busy`, `409` for the rest; `isClientFriendly`, so `error` is undefined)
with the reason in `errorDetails.data.reason`, plus `attackAt` or `readyAt` where named above.
`notMainYard` answers a caller with no main yard.

**The yard lock.** While `aiattacks.fight` holds (`services/raids/raidLock.ts`), every yard action
is refused `409 raidInProgress` and an attack load on the yard is refused as
`baseUnderAttackErr`. It lapses by itself at `until`, and is lifted by the finish, by a finish
that finds the raid cancelled, and by the owner's next build-mode `/base/load`, which also cancels
a raid being fought (and a warning when the game had been closed).

### Attack Logs

| Method | Path | Middleware | Request fields | Response | Description |
|---|---|---|---|---|---|
| GET | `/api/:apiVersion/attacklogs` | verifyUserAuth (no `apiVersion` check, no `logRequest`) | Query `filter?`: `AttackLogFilter` (`myattacks`, `peopleattackingme`; anything else, including `both`, behaves as "both") | `{ attackLogs: AttackLogs[] }` (raw entity rows, not `@FrontendKey`-filtered) | Up to 50 most recent rows, `attacktime DESC`, cached in Redis 30 minutes per user+filter. Rows are written exactly once, by `services/base/createAttackLog.ts` when an attack **starts** (called from `baseModeAttack.ts`) — `loot: {}` and `attackreport: {}` are hardcoded at creation and confirmed **never updated anywhere else** in the codebase (only `createAttackLog.ts` ever writes an `AttackLogs` row). A new client should not expect these two fields to ever be populated; they exist on the model but are currently dead columns. |

### Events

| Method | Path | Middleware | Request fields | Response | Description |
|---|---|---|---|---|---|
| GET | `/api/:apiVersion/events/wmi` | apiVersion, logRequest (no auth) | Query `type`: `"wmi1"` \| `"wmi2"` (required) | Success: `{ start, end, extension }` (unix seconds); failure: `400 {error:"Missing required event parameters"}` or `400 {error:"Invalid invasion event"}` | Returns the schedule window for a Wild Monster Invasion event. WMI1/WMI2 alternate by calendar-month parity, always start the 10th of the month, run 7 days; `extension` is currently computed equal to `end` (adds 0 days). `devConfig.wmi{1,2}StartNowOverride` can force an immediate start for testing. Per-user wave progress/reset logic (`invasionUtils.ts`) exists but is not part of this endpoint's response. |

### Bug reports

| Method | Path | Middleware | Request fields | Response | Description |
|---|---|---|---|---|---|
| POST | `/api/:apiVersion/bugreport` | apiVersion, verifyUserAuth, bugReportLimiter (10/h per user; no logRequest, the body carries pictures) | JSON: `message` (3-2000 chars, required), `gameVersion`, `screen`, `device` (`"phone"`/`"computer"`), `userAgent`, `screenSize`, `errors` (array of strings; last 20 kept, 1000 chars each), `screenshot` (`data:image/jpeg\|png\|webp;base64,...`, at most 1.5 MB decoded), `picture` (same, at most 3 MB) | `200 { error: 0, id, message }`; `400` `invalidBugReport` naming the `field`; `429` `bugReportLimit` (5 in 24 h per account) | The web client's "Report a bug" form (`controllers/bugReports/submitBugReport.ts`). Saved in `bym.bug_report`, then emailed in the background to `BUG_REPORT_EMAIL` with the pictures attached and Reply-To the account's email; a failed email, or no `BUG_REPORT_EMAIL` set (then nothing is emailed), leaves the row with `emailed_at` null. With `DEV_SANDBOX=true` the email goes to the server log. Metadata fields are clipped, never refused; pictures are checked by their first bytes. |
| POST | `/api/:apiVersion/bugreport/guest` | apiVersion, bugReportLimiter (10/h per IP) | As above, plus `email` (required, for the reply) and `turnstileToken` | As above; `400 botCheckFailed`, `503 botCheckUnavailable`; `429 bugReportLimit` is 5 in 24 h per IP (kept only as a keyed hash) | The login screen's form, signed out. The Turnstile token is checked (when `TURNSTILE_SECRET_KEY` is set) before anything is counted or saved. |

### Browser errors and the owner's dashboard

| Method | Path | Middleware | Request fields | Response | Description |
|---|---|---|---|---|---|
| POST | `/api/:apiVersion/clienterrors` | apiVersion, verifyUserAuth, clientErrorLimiter (20/h per user; no logRequest) | JSON: `errors` (array of `{ kind, message, place, stack, count }`, first 10 read), `gameVersion`, `screen`; nothing is refused for its shape | `{ error: 0, kept }` | The web client's own error sender. Cleaned, grouped by kind and kept 30 days with the account number |
| POST | `/api/:apiVersion/clienterrors/guest` | apiVersion, clientErrorLimiter (20/h per IP) | As above | As above | The same from the login screen; nothing about the sender is kept |
| POST | `/api/:apiVersion/clienttiming` | apiVersion, verifyUserAuth, clientTimingLimiter (4/min per user) | JSON: `record` (one Map Room 2 open timing, `schemas/ClientTimingSchema.ts`; strict: unknown fields, long text, too many keys or out-of-range numbers are a 400), `gameVersion` (optional, 32 chars) | `{ error: 0 }`; 400 `{ reason: "invalidRequest" }` | The web client sends at most two a page load. One log line each, message `mr2-open-timing`, in `logs/bymr-*.jsonl`; no table (`docs/deploy.md`, "How to read Map Room 2 opening times") |
| GET/POST | `/api/:apiVersion/admin/...` | apiVersion, adminOnly (sign-in + `ADMIN_USER_IDS`; everyone else gets a plain 404) | | | The owner's dashboard: see `docs/design/admin-dashboard-api.md` |

### Leaderboards

| Method | Path | Middleware | Request fields | Response | Description |
|---|---|---|---|---|---|
| GET | `/api/:apiVersion/worlds` | publicReadLimiter (30/min/IP, **no auth**) | none | `{ worlds: World[] }` — every row of the `World` entity (see Data Models), verbatim, cached in Redis 24h under `availableWorlds`, invalidated whenever a world is created or renamed | Public. This is the same cached list `worldid` is validated against everywhere else (leaderboards, alliance world/map-version lookups) — a new client can treat it as the canonical world directory. |
| GET | `/api/:apiVersion/leaderboards` | publicReadLimiter (**no auth**) | Query `worldid` (required), `mapversion` (required numeric, must be MR2 or MR3) | `{ leaderboard: MR2Leaderboard[] \| MR3Leaderboard[] }`; `400` errors for missing params / unsupported version / unknown world | **MR2**: top 100 by outpost count (`{username, pic_square, discord_tag, outpost_count}`). **MR3**: top 25 by stronghold+outpost count (`{username, discord_tag, pic_square, stronghold_count, outpost_count}`). Both cached 2 hours in Redis. |
| GET | `/api/:apiVersion/leaderboards/fame` | session, leaderboardLimiter | none | `{ startsAt, endsAt, top: FameBoardRow[], you: FameBoardRow \| null }` | Beta 13 "Most helpful": top 100 by fame received this UTC calendar month; ties go to who reached the number first. A row is `{rank, userId, name, pic, photo, fame}`; never who gave it or why. |
| POST | `/api/:apiVersion/bm/profile/:userid/fame` | session | `reason`: `battle` \| `taught` \| `trade` \| `mate` | `{ fame, giveFame }`; `400` bad reason, `404` no such player, `409` refused with `{ error, reason, giveFame }` | Gives this week's one fame (`services/fame/fame.ts`). Level 20+, not to oneself, not the same player within 28 days, not across a block, not to an account that signed in from the same network and browser on the same day (`samePlace`). The giver and reason are told to the receiver alone (their bell). |

### Yard Planner

Two generations of routes share one storage column, `save.savetemplate`. The four `layouts`
routes are the version 2 API the web client uses; `gettemplates` and `savetemplate` are the
Flash client's and are deprecated. A layout saved through either is visible through both —
version 1 rows are converted to version 2 on read and never rewritten in place, and version 2
rows are converted back down for `gettemplates`.

`savetemplate` never rides along on `/base/load`, the `/base/save` reply or any other shaped
save, the owner's own included (it is not a `@FrontendKey` on `Save`): a player's layouts and trap
spots never reach another account, and an own-yard load is not weighed down by up to ~260 KB of
layouts nothing reads there. Only the routes in this section read or write them.

`firedtraps` (the used traps, drawn only in the owner's own yard and armed again from there) does ride along, but only to the yard's owner: anyone else (view, help, attack,
an Inferno attack's save) gets `[]` (`services/base/mapSaveData.ts`). Nor does anyone else get
`buildinghealthdata` entries for buildings the yard does not list: the zero a fired trap leaves would
name it. The next catch-up drops that zero from the row.

A **layout** is `{ slot, name, version: 2, expansion, updatedAt, nodes }`. `expansion` is the
`storedata.ENL.q` the layout was drawn for (0-6) and `updatedAt` is unix seconds. A **node** is
`{ id, t, x, y, l?, fort? }`: the building id from `buildingdata`, its type, and its
origin in yard units. `l` and `fort` are advisory — Apply never writes them. Older clients also
sent `plan: { level, order }`, a planned upgrade; since 2026-11-03 the server strips it on save
and Apply ignores it (owner: "There shouldnt be a way to queue upgrades at once"). Every account gets 10 slots, enforced server-side
(`docs/design/yard-planner-redesign.md` §8, decision Q2).

The `layouts` routes answer a rejection with the error status and the detail flattened next to
`error` (`{ error: "...", unplaced: [...] }`), not under `errorDetails` as the rest of the API
does. Validation lives in `server/src/services/yardplanner/validateLayout.ts` and the footprint
table it measures against is `server/src/game-data/buildingFootprints.ts`.

The two **batch** routes below (`walls/upgrade`, `traps/rearm`) are the only places in this API where the server decides what something costs
instead of adding a delta the client worked out. Prices come from
`server/src/game-data/buildingCosts.ts`, generated from the Flash props table and byte-identical
to the copy the web client shows them from; the rules live in `services/yardplanner/wallUpgrade.ts`
and `trapRearm.ts`. Both award empire points the way the Flash client's
`Upgraded()`/`Constructed()` do and answer a rejection in the same flattened shape. The two batch
routes are all-or-nothing: `400` means the request names something wrong (`unknown`, `notWalls`,
`alreadyAtLevel`, `busy`, `damaged`, `level`, `notTraps`, `notBuildable`, `offGrid`, `outOfBounds`,
`overlapping`); `409` means the yard cannot do it yet (`shortfall`, `townHall`, `requirements`,
`capReached`). Apply's upgrade walk is **partial by design** and reports the same conditions
instead of refusing the request.

**Outposts (issue #184).** `apply`, `walls/upgrade` and `traps/rearm` take an optional `baseid`:
absent (or `0`, or the main yard's own) acts on the main yard exactly as before; the `baseid` of one
of the caller's Map Room 2 outposts acts on that outpost the way the yard actions do (see
"Outposts" under "Yard actions"): one transaction, the main row locked first and the outpost row
second, the outpost caught up to now, its own buildings moved, upgraded or added, priced from the
outpost table (walls stop at level 5; 25 Booby Traps and 5 Heavy Traps at most; one worker for
Apply's walk; the core is the hall), and every charge and point taken from and given to the main
yard. `resources` in the answer is the main pool. `403 { reason: "notYourYard" }` for a `baseid`
that is not one of the caller's own outposts, `409 underAttack` while either yard is attacked.
Saving, loading or deleting a layout (`layouts`, `gettemplates`, `savetemplate`, `deletetemplate`)
with an outpost's `baseid` is refused `409 { reason: "notInOutpost" }`: Flash's planner could not
save or load templates in an outpost (`BasePlanner.as:41`).

| Method | Path | Middleware | Request fields | Response | Description |
|---|---|---|---|---|---|
| GET | `/api/:apiVersion/bm/yardplanner/layouts` | apiVersion, verifyUserAuth, logRequest | none | `{ error: 0, slots: 10, layouts: Layout[] }` | Every saved layout, ordered by slot, converted to version 2. Slots with nothing in them are simply absent from the array. |
| PUT | `/api/:apiVersion/bm/yardplanner/layouts/:slot` | apiVersion, verifyUserAuth, logRequest | `name` (trimmed, 1-20 chars), `data` (JSON string of `{ version: 2, expansion, nodes }`) | `{ error: 0, layout }` | Overwrites one slot. Rejects with `400` for a slot outside 0-9, a name outside 1-20 characters, unreadable or non-version-2 data, more than 1200 nodes, a node id the caller's `buildingdata` does not have or has at a different type, a duplicate id, a position outside the plot for the layout's own `expansion`, or two footprints that overlap. Decorations are held to the plot too (#128, owner decision 2026-09-29), except one at exactly the spot the caller's `buildingdata` has it, which may stay outside (the Flash planner's 3240 x 2600 decoration area put some there). Mushrooms are ignored here. A node's `plan` (older clients) is dropped, never stored or checked. |
| DELETE | `/api/:apiVersion/bm/yardplanner/layouts/:slot` | apiVersion, verifyUserAuth, logRequest | none | `{ error: 0 }` | Empties one slot. Deleting an empty slot succeeds. `400` if the slot is outside 0-9. |
| POST | `/api/:apiVersion/bm/yardplanner/apply` | apiVersion, verifyUserAuth, logRequest | `data` (JSON string, same shape as PUT) | `{ error: 0, moved: number, stored: number[], placed: number[], buildingdata, buildinghealthdata, researchdata, resources, upgrades: null }` | **Server-authoritative**: the server moves the buildings, where the Flash client moved them itself and let an ordinary `/base/save` carry the result (`client/scripts/BASE.as:5025-5041`). Runs the same node checks as PUT, then three more: positions are measured against the caller's **current** `storedata.ENL.q` rather than the layout's `expansion`; mushrooms never block (#263): any mushroom a node lands on pops up on a random free spot (frame and list index kept; one with no room left goes) before the save is written, and the answer carries `mushrooms`; and every non-decoration, non-mushroom building in `buildingdata` must appear in `nodes`, else `409 { error, unplaced: [ids] }` with no auto-place (decision Q4). On success it writes only `X` and `Y` on the listed buildings, brings every countdown in the yard forward to now before moving `savetime`, and returns the updated `buildingdata`. Buildings under construction, upgrading or fortifying may be moved. **Decoration storage** (#128, as `BasePlanner.as:113-122` did): every decoration the layout leaves out goes into storage as a recycle puts it (`stored` lists their ids; `researchdata["b<type>"]` up, a totem's level kept, its `buildinghealthdata` entry dropped), and then each entry of the optional `fromStorage: [{ t, x, y }]` in `data` comes out of storage as a new finished decoration (`placed` lists the new ids, above every id the save had): a decoration type, inside the plot (no exception), clear of every node and of each other (a mushroom moves, as above), else `400` with `fromStorageNotDecoration`, `fromStorageOutOfBounds`, `fromStorageOverlapping` or `fromStorageNotInStorage` (indices into `fromStorage`); on an outpost `400` "Decorations go in your main yard.". A slot save ignores `fromStorage`. No resource or level is ever touched and `upgrades` is always `null`. Until 2026-11-03 `startUpgrades=1` also started the nodes' planned upgrades, one job per building on as many buildings as there were free workers; that was removed (owner: "There shouldnt be a way to queue upgrades at once"), so an older client that still sends `startUpgrades` and `plan` gets its moves only. |
| POST | `/api/:apiVersion/bm/yardplanner/walls/upgrade` | apiVersion, verifyUserAuth, logRequest | `ids` (JSON string, `number[]`), `level` | `{ error: 0, upgraded, level, cost, resources, buildingdata }` | Raises every listed wall (type 17, or legacy 18) to `level` at once, charging `costs[k]` for each step server-side and completing instantly under the 300-second free-finish rule (decision Q1). All-or-nothing: `400` for unknown, non-wall, busy or damaged ids or a bad level; `409 { shortfall }`, `{ townHall }`, `{ requirements }` for state. Countdowns are advanced to now before `savetime` moves. |
| POST | `/api/:apiVersion/bm/yardplanner/traps/rearm` | apiVersion, verifyUserAuth, logRequest | `traps` (JSON string, `{ t, x, y }[]`) | `{ error: 0, placed, ids, cost, resources, buildingdata, firedtraps }` | Builds a Booby Trap (24) or Heavy Trap (117) at each position, charging `costs[0]`, capped by `quantity[townHallLevel]`, checked against the plot and every building; a mushroom on a trap's spot moves to free ground (#263) and the answer carries `mushrooms`. **Kept only for pages open since before Beta 13** (`/yard/traps/arm` replaces it): a position that names a used trap arms that trap under its own id, any other builds a new one. Runs under the main row's lock, refused during an attack. |
| GET | `/api/:apiVersion/bm/yardplanner/gettemplates` | apiVersion, verifyUserAuth, logRequest | none | `{ error: 0, ...entries }` | **Deprecated**, the Flash client's route. Keeps its original quirk: the array is spread into the body, so the client receives a numeric-string-keyed object, not a JSON array under a named key. Each entry is `{ slotid, name, data }` with `data` a JSON **string** of an index-keyed `{x, y, id, type}` object, because the client runs `JSON.parse` on it. Layouts written by the new client are converted down to this shape on the way out. |
| POST | `/api/:apiVersion/bm/yardplanner/savetemplate` | apiVersion, verifyUserAuth, logRequest | `{ slotid: number, name: string, data: string }` | `{ error: 0, ...entries }` (same spread-array quirk) | **Deprecated**, the Flash client's route. Now rejects `400` for a `slotid` outside 0-9 or a `data` payload over 64 KB, where before the request body was spread into the column unchecked. Everything else is taken as best it can be — the name is trimmed and clipped to 20 characters, unreadable nodes are dropped — because a Flash client cannot show a validation message from here. The nodes are converted to version 2 and stored alongside anything the new client wrote, with `expansion: 0` since a version 1 body never said which plot it was drawn for. |
| POST | `/api/:apiVersion/bm/yardplanner/deletetemplate` | apiVersion, verifyUserAuth, logRequest | `{ slotid: number }` | `{ error: 0 }` | **Deprecated** alias for `DELETE /layouts/:slot`. This is the route `BasePlannerService.clearSlot:64-67` has always called and the server never implemented, so until now a slot could only be overwritten, never emptied. |

### Yard actions

`POST /api/:apiVersion/bm/yard/<action>` — the server-authoritative yard routes
(`docs/design/yard-buildings.md` §2.1, decision D2). The web client never sends a whole-yard
save: it names an action, and the server loads the save, finishes whatever timers ended, checks
the rules, charges, writes once and returns the new state. Routes are registered in
`server/src/controllers/yard/index.ts` (append-only) and all run through one wrapper,
`yardRoute(action)` (`controllers/yard/yardRoute.ts`, the Koa binding of `runYardAction` in `controllers/yard/yardAction.ts`, where the route types live). Every route is mounted behind
`apiVersion`, `verifyUserAuth` and `logRequest`. Bodies are form fields (or the equivalent flat
JSON), parsed by the route's zod schema in `server/src/schemas/YardSchemas.ts`.

**What every request does, in order.**

1. Parse the body with the route's schema. Failure: `400 { reason: "badRequest", issues: [{ path, message }] }`.
2. Open a transaction and re-read the caller's `user.save` with `SELECT … FOR UPDATE`, so two
   requests for the same player run one after the other and the second sees what the first
   wrote. `409 notMainYard` if the caller has no save yet or it is not their own main yard;
   `409 underAttack` while `isAttackActive` says an attack is running; `409 raidInProgress` while
   a wild monster raid is being fought on the main yard (`aiattacks.fight`, see "Wild monster
   raids"). A `baseid` naming one of
   the caller's outposts acts on that outpost instead (see "Outposts" below).
3. **Catch-up** (`services/yard/catchUp.ts`, `catchUpYard(save, now)`): advance the yard from
   `savetime` to `now`, clamped to 30 days; a `savetime` of 0 (never saved) replays nothing.
   Phase 1 (`catchUpBuildings.ts`): every `cB`/`cU`/`cF` countdown is brought forward by
   `advanceBuildingTimers` (paused while the building is damaged or repairing, as before); each
   one that reaches zero completes and **awards its points once** — an upgrade
   `floor((time + r1 + r2 + r3 + r4) / 3)` of the step it finished, a build
   `floor(time / 2 + (r1 + r2 + r3 + r4) / 10)` of `costs[0]` (+100 for a Town Hall), a fortify
   0 on a main yard and `floor((time + r1 + r2 + r3 + r4) / 3)` of the step on an outpost
   (`Fortified()`, `BFOUNDATION.as:2485-2503`); `flinger`/`catapult` are re-derived; `storedata` entries whose `e` has passed are removed.
   Phase 2, locker (`catchUpLocker.ts`, run before the buildings step so an Overdrive that ran
   out in the window is still counted): the running surface unlock (`lockerdata[id].t == 1`) has
   `e` reduced by 4 × the seconds of the window inside `storedata.CLOD`'s `s`..`e` (the countdown
   runs 5x, as the original's `e -= 4` per tick); once `e` has passed it becomes `{ t: 2 }` and
   `academy[id]` is created as `{ level: 1 }` if absent.
   Phase 3, repairs (`catchUpRepairs.ts`, issue #113, run **before** the buildings step): every
   building with `rE` set heals `ceil(max / min(3600, repairTime[l−1]))` health a second
   (`repairTime` per type in `server/src/game-data/repairTimes.ts`, generated by
   `web/tools/gen-repair-times.mjs`; a building under construction reads `repairTime[0]`), so no
   repair takes more than an hour. One short of full has `hp` and `buildinghealthdata[id]` raised;
   one that reaches full has `hp`, `rE` and the `buildinghealthdata` entry removed at that second,
   and its paused `cU`/`cB`/`cF` (the first running, as `advanceBuildingTimers` reads them) gets the
   seconds it was paused for added, so the buildings step runs it on from the repair's end. A
   damaged building without `rE` stays as it is; `rE` on a building at full health is dropped.
   Phase 2, monsters (`catchUpMonsters.ts`, issue #103, after the buildings step), with the window split at
   every hatchery, Housing and HCC build or upgrade that finished inside it:
   - **HCC finished**: every hatchery's own queue is emptied and refunded in goo at the level each
     stack was paid at, capped at the storage cap. The monster in production stays.
   - **Production** (`production.ts`, `simulateProduction`) runs from `monsters.saved`:
     - A hatchery works when built, not upgrading and at ≥ 50% health.
     - Each monster takes `cTime` at its academy level in whole seconds, divided by the `HOD*`
       power while one runs.
     - A finished monster moves into housing if it fits. Otherwise the hatchery stalls, with
       nothing lost or refunded.
     - A built HCC with health > 10 hands its queue out in `hid` order.
   - **Cull**: while the army does not fit the housing still standing, one of every type is
     removed per pass, with no refund.
   - **Write**: `saved`, `space`, `hcount`, `hstage` and `overdrivepower`/`overdrivetime` are
     written, and the hatchery/HCC building fields `rPS`/`rCP`/`rIP`/`mq` are dropped.
     `monsters.h[i]` is `[monster, countdown, queue, paidLevel]` (`["", 0, queue]` when idle),
     and queue stacks are `[id, count, paidLevel]`. An old two-element stack reads as paid at
     the current academy level.
   A Map Room 3 blob is left alone.
   Before all of that, a migration (`mapRoom.ts` `migrateYard`, §2.5 and §5.7 of the design):
   a Map Room above level 2 is written back to 2 (a running upgrade past 2 dropped); a save with
   `mr2upgraded` gets a level 2 Map Room (one still being built is left until it stands); a save
   on Map Room 2 (`mr2upgraded` or `mapversion` 2) with no Map Room at all gets one, level 2 and
   finished, with the next building id, on the free spot nearest the middle of the plot (the build
   route's placement rule: inside the plot, clear of buildings and mushrooms; nothing when the plot
   has no room), reported as a `mapRoomAdded` job. (Until
   beta 14 every Radio Tower, type 113, was also removed and refunded; it now stays,
   `docs/design/radio-tower.md`.)
   Phase 3, harvesters (`catchUpHarvesters.ts`, issue #109, after the monsters step; arithmetic in
   `services/base/economy/production.ts`, shared with the economy audit): every Twig Snapper,
   Pebble Shiner, Putty Squisher and Goo Factory fills its buffer `st` cycle by cycle — `produce[l−1]`
   per `cycleTime + ceil(cycleTime × (4 − 4 × health / max))` seconds, up to `capacity[l−1]`, where
   it stops — and nothing is banked. `cP` is the seconds left of the running cycle (absent, with
   `pr: 0`, once full; an idle harvester with room starts a fresh cycle). Nothing while a
   `cB`/`cU`/`cF` runs (one that finished in the window produces from that moment at its new
   level) or below half health; a repair that finished in the window splits it: the health the
   harvester had at the start until the repair's end, full health after; the Production Overdrive
   (`storedata.POD`) doubles `produce` until its `e`. Phase 3, mushrooms (`catchUpMushrooms.ts`, issue #114, last): one grows per 17,280 s
   since `mushrooms.s` (first, any mushroom a building stands on moves to a random free spot, #263), at most 10 per catch-up and 10 in the yard (a yard already above 10 keeps them and grows none), each on a random free spot in
   the plot; whenever a whole period has passed `s` becomes `now` (a yard with no `s` counts as
   overdue). Nothing is reported for them. Phase 4, academy (`catchUpTraining.ts`, issue #116,
   after the mushrooms): a surface `academy[id].time` at or below 583,200 (162 h) is a legacy
   remainder and becomes `time + savetime` once; the legacy id `C100` becomes `C12` in `academy`
   and in an academy's `upg`; every training whose `time` has passed finishes — `level + 1` (never
   past the catalogue's top), `time`/`duration` removed, the Monster Academy's `upg` naming it
   removed — and is reported as a `train` job (`detail: { level, academy }`); an academy whose
   `upg` names a monster that is not training loses the stale `upg`. Phase 5, champions
   (`catchUpChampions.ts`, issue #123): every champion with `status` 0 heals
   `int(max × 5 / healtime)` per whole 5-second period of the clock, up to full (the food bonus
   counts); found past `ft + 24 h` it starves, exactly as the original (D11, owner ruling
   2026-09-28; `ChampionBase.as:1062-1109`): below level 6 one feed lost (not below 0), at level 6
   one food-bonus rank lost (not below 0) and health down to the new full; either way `ft` restarts
   at `now + 23 h`. At most one loss per catch-up, however long the player was away (no back-fill).
   Each starving that cost something is reported as a `starve` job; frozen and juiced champions do
   nothing.
   `savetime` becomes `now`. Idempotent: a second
   catch-up at the same `now` changes nothing.
   Then, outside the pure catch-up: a yard left with a level 2 Map Room that is not on Map Room 2
   yet (`mr2upgraded` false, `mapversion` not 3) joins a world as `setmapversion` version 2 does
   (pending alliance invites cleared, `joinOrCreateWorld`, the Map Room 1 row dropped; skipped
   when the save already has a `worldid`), and `mr2upgraded = true`, `mapversion = 2`
   (`services/yard/mapRoom.ts` `joinMapRoom2`). This runs in the same transaction for every yard
   action and for the owner's `/base/load`.
4. Run the route's rules against the caught-up save.
5. Apply the result: Shiny (`409 shinyLocked` for an account with Shiny locked, `409 credits
   { have, need }` if short), resources (`409 shortfall { r1..r4 }`), then the new save slices,
   the debit, any credit clamped to the storage cap (a pool already over the cap is never
   reduced; `services/yard/credit.ts`, `creditResources`, the one clamp every server credit takes —
   the route refunds, banking and the catch-up's HCC queue refund, issue #110), points, and `flinger`/`catapult` again. One flush, commit.
6. Answer `200 { error: 0, ...YardState, completed, report, playerlevel }`. `playerlevel` is the
   player's level (`calculateBaseLevel(points, basevalue)` of the main save, the level the map shows;
   #192), read after the action, on an outpost too. Caveat: only the Flash client's saves ever
   wrote `basevalue` (Flash's `CalcBaseValue`, the building value it saved as a high-water mark);
   nothing in the revamp recomputes it, so today the level rises only with the `points` finished
   jobs award.

A refused request rolls the whole transaction back, catch-up included, so it writes nothing.

#### Outposts (`baseid`, issue #184)

Every yard route takes an optional `baseid`. Absent, `0` or the main yard's own `baseid`, the
request acts on the caller's main yard exactly as described above. The `baseid` of one of the
caller's Map Room 2 outposts (the id `/base/load` and `Save.outposts` use) acts on that outpost:

- **Who.** The outpost must be listed in the main yard's `outposts`, owned by the caller
  (`userid` and `saveuserid`), in the main yard's world, and not a Map Room 3 structure, else
  `403 { reason: "notYourYard" }`. A `baseid` that is not a whole number is `400 badRequest`.
- **Locks.** The main row is locked first and the outpost row second (the order every route that
  touches both keeps), so a request on an outpost and one on the main yard or another outpost run
  one after the other and cannot spend the one pool twice. `409 underAttack` while either row is
  being attacked.
- **One pool.** The outpost has no resources of its own (`client/scripts/BASE.as:4776-4825`):
  every charge, refund, Shiny spend and point lands on the main row, and credits are clamped to the
  main yard's cap (`services/yard/poolView.ts`). The answer's `YardState` says so (above).
- **Catch-up.** An outpost's catch-up (`catchUpOutpost`) runs, in order: the core (type 112,
  level 1, at (0, -50), the next free id) into an outpost with no buildings at all
  (`client/scripts/BASE.as:1605-1614`), then repairs, building countdowns (points priced from the
  outpost table), hatcheries and housing, and `damage` following the repairs down. No starter
  base, Map Room, Locker, Academy, Lab, mushrooms, champions or harvester buffers: those are the
  main yard's or the player's, and an outpost's harvesters are autobanked. Map Room 2 is never
  joined from an outpost. The owner's build-mode `/base/load` of an own outpost runs the same
  catch-up, locked the same way, and answers with `completed`.
- **Rules.** Everything is priced and capped from the outpost table
  (`OUTPOST_YARD_PROPS.as`, `propsFor("outpost")`): limits are `quantity[1]` (the core never
  leaves level 1: at most 4 of each harvester, cannon and sniper; 2 hatcheries, bunkers, lasers,
  teslas and flaks; 1 flinger, housing, juicer, HCC, planner and railgun; 100 walls; 25 Booby
  Traps and 5 Heavy Traps), the build menu is those 20 types, the Juicer, Hatchery and Bunker need
  a Housing and the HCC two Hatcheries, the core is the hall (`409 townHall` says "core"), and the
  core cannot be upgraded (`409 maxLevel`, "The outpost can not be upgraded."). **One worker**,
  whatever `BEW` says (`client/scripts/QUEUE.as:31-52`).
- **Routes.** Allowed: `state`, `build`, `build/cancel`, `build/instant`, `upgrade`, `upgrade/cancel`,
  `upgrade/instant`, `speedup` (a fortification too), `fortify`, `fortify/cancel`, `repair`,
  `repair/instant`, `hatchery/*`, `juice`, `bunker/*` and `shop/buy`, which sells an outpost only
  `BST`, `HOD`, `HOD2`, `HOD3`, `EXH` and `POD` (`client/scripts/STORE.as:198-199`; anything else is
  `400 notForSale`), bought into the outpost's own `storedata`. Refused `409 { reason:
  "notInOutpost" }`, before the catch-up, so nothing is written: `recycle` ("You cannot Recycle
  buildings in Outposts."), `bank` ("Outposts bank automatically (Auto-Banking)."), and `locker/*`,
  `academy/*`, `lab/*`, `siege/*`, `champion/*` and `mushroom/pick` ("That cannot be done in an outpost."), and
  `decor/place` ("Decorations go in your main yard.").
  Cancelling an upgrade or a fortification is allowed, as in Flash. Cancelling a construction
  (`build/cancel`) is allowed too, though Flash refused it (owner, 21 Dec 2026): the outpost-table
  build price goes back to the main pool, clamped to its cap, as an outpost upgrade's does.
- **Old rows.** The first time a process catches an outpost up at load it logs (and changes
  nothing) where the row breaks the outpost props: unknown or blocked types, more of a type than
  allowed, levels above the outpost ladder, no core or more than one.
- **Starter Kits** (outposts WP9, #188): `POST /bm/yard/starterkit { baseid, kit: 1-3, pay:
  "resources" | "shiny", topUp? }` replaces every building but the core with one of the three
  layouts of `client/scripts/popup_prefab.as` (`GetBuildings`, `:278-311`; data in
  `game-data/starterKits.ts`, generated by `web/tools/gen-starter-kits.mjs`), less the Ultra Kit's
  Yard Planner, which an outpost no longer builds (owner decision 2026-09-30; the kit prices are
  unchanged). The core moves to the
  kit's spot, healed, keeping any higher fortification; the kit's buildings get fresh ids and the
  kit's fortifications. Paid with Shiny (Regular 420, Mega 800, Ultra 1,500) they are finished at
  once. Paid with resources (Regular 12M/12M/6M twigs/pebbles/putty, Mega 50M/50M/25M, Ultra
  200M/200M/100M, never goo, from the main pool) each is a prefab: `l = prefab`, `cB = cL` = every
  step up to that level from the outpost table, and `prefab` set, which **holds no worker**
  (`busyWorkers`) and finishes at its level on catch-up (`BFOUNDATION.as:3054-3066`,
  `:3155-3159`). A short pool pays what it holds and the rest is `topUp` Shiny,
  `ceil(sqrt(short / 2) ^ 0.75)` (`:147-226`); without a matching `topUp` it is `409 shortfall {
  shortfall, topUp }`. Refused `409 notOutpost` on a main yard, and `409 monsters { monsters:
  { housing, capacity, inBunkers, inProduction } }` while the outpost holds monsters the new yard
  cannot keep (housed monsters over the kit's finished Housing, none at all while a resource-paid
  Housing still builds, or any in a Bunker, hatchery or the HCC): "Move the monsters out of this
  outpost first". `report { kit, pay, placed, removed, cost, shiny, doneBy }`.

#### The Inferno yard (`baseid`, `docs/design/inferno.md` §5, WP 1.15)

The `baseid` of the caller's own Inferno yard (the main save's `baseid_inferno`) acts on that yard:

- **Who.** Only while the new Inferno is switched on (`INFERNO_ENABLED`), else
  `403 { reason: "infernoOff" }`. The row must be an Inferno yard (`type` `inferno`) and the
  caller's, else `403 notYourYard`; a `baseid` naming someone else's Inferno yard is
  `403 notYourYard` too.
- **Locks.** The main row first, then the Inferno row, as for an outpost. `409 underAttack` while
  either is being attacked.
- **The purse.** `resources` is the main save's `iresources` (Bone, Coal, Sulfur, Magma): every
  build, upgrade, cancel and recycle charges or refunds it (`BASE.Fund(..., isInfernoBuilding)`,
  `BFOUNDATION.as:2557`); the surface pool is never touched. Refunds are clamped to the Inferno
  cap: 10,000 plus each finished Resource Pod (type 6) at the Inferno capacities, times the
  Inferno yard's own Improved Packing Skills (its own `storedata.BIP`, as Flash reads the loaded
  yard's store data), no outposts. The answer's `caps` is that figure. Shiny is the player's,
  shared with the surface. Points, `storedata`, the Locker, Academy and monsters are the Inferno
  row's own.
- **Catch-up.** `catchUpInferno`: repairs, building countdowns, the harvesters at the Inferno
  rates (`INFERNOYARDPROPS.as`), then the damage the attacks left, from `savetime` (else
  `createtime`) to now; nothing is banked. Repairs heal at the Inferno table's `repairTime`
  (`INFERNO_REPAIR_TIMES`, capped at one hour as on the surface: a Housing Bunker heals in
  100-600 s, an Inferno Cannon in 360 s up to the hour, where the main table, which lacks both,
  would give the one-hour default). No Map Room 2, no
  outpost income, and nothing built in the Inferno counts for an achievement.
- **Rules.** Priced, limited and gated from the Inferno table (`INFERNOYARDPROPS.as`): the build
  menu is the 16 Inferno types (`400 notBuildable` for anything else), the Under Hall (type 14)
  is the hall (`409 townHall`: "You need an Under Hall before you can build anything.", "Upgrade
  your Under Hall to level N to build more."), the Under Hall cannot be recycled
  (`409 isTownHall`), and **one free worker** (`QUEUE.as:31-41`) plus up to four bought in the
  Inferno shop (WP 1.17, below). Footprints are the Inferno's: the Under Hall 160 x 160 (`BUILDING14.as:18`) and the
  Academy 80 x 80 (`BUILDING26.as:22`). The plot grows with the Inferno shop's More Yardage,
  `storedata.ENLI.q` (`STORE.as:2346-2365`). A Housing Bunker (128) whose housed monsters would
  not fit in the bunkers left is refused `409 housingFull` (`HOUSINGBUNKER.as:69-76`).
- **Routes.** Allowed: `state`, `build`, `build/cancel`, `upgrade`, `upgrade/cancel`, `recycle`
  and `move` (WP 1.15); `bank`, `repair`, `repair/instant`, `speedup`, `upgrade/instant`,
  `build/instant`, `fortify` and `fortify/cancel` (WP 1.16); `shop/buy` (WP 1.17). Every other
  route is refused `409 { reason: "notInInferno" }` ("That cannot be done in the Inferno."),
  before the catch-up, so nothing is written, until a later work package checks it against Flash. The Yard Planner routes refuse the Inferno `baseid` the same way, so trap
  re-arm and the batch wall upgrade are not offered there (Flash has no planner in the Inferno).
- **WP 1.16 rules.** `bank` puts Bone, Coal, Sulfur and Magma into the purse up to the Inferno cap
  (the rest stays in the buffers) and the points onto the Inferno row; Flash sets the tutorial to
  its end stage there (`BASE.as:1072-1074`), so banking pays half its amount in points, and it
  does not count toward the surface's bank goals BK1-BK4 (the Inferno's quests are WP 4.1). The
  Shiny finishes (`speedup`, `upgrade/instant`, `build/instant`) are paid from the player's Shiny
  and award the Inferno table's points (an Inferno Cannon or Housing Bunker has no main row).
  Event free speed-ups (`FREESP2`/`FREESP3`) are read from the Inferno row's own `storedata`, so
  there are none in the Inferno. Walls (17) and traps (24) are built finished, from Under Hall 2,
  paid from the purse; with no planner in the Inferno, a wall takes `upgrade` and
  `upgrade/instant` itself (`useBatchRoute` is the surface's refusal only), its step finishing at
  once. Nothing fortifies in the Inferno (`INFERNOYARDPROPS.as` has no `can_fortify`): `fortify`
  answers `400 notFortifiable` and `fortify/cancel` `409 notFortifying`.
- **WP 1.17, workers and the shop.** `shop/buy` sells Flash's Inferno store (`STORE.as:210`) plus
  extra workers: `BEW` (owner decision I3; Flash sold none there) 250 / 500 / 1,000 / 2,000, four
  at most, so five workers (`409 soldOut` after); `ENLI` More Yardage 50 / 100 / 150 / 200 / 250;
  `BIP` Improved Packing Skills (the Inferno cap); `BLK2I` Granite and `BLK3I` Forged Steel Blocks,
  priced and applied as `BLK2` / `BLK3` (3 / 6 Shiny per Block per level), behind Under Hall 3 / 4
  (`409 townHall { have, need }`); `HODI` / `HOD2I` / `HOD3I` Hatchery Overdrive 4x / 6x / 10x, 30 /
  50 / 100, one hour, one at a time; `EXHI` Housing Expansion, 375, 24 hours; `TODI` Tower
  Overdrive, 600, 24 hours, restarted when bought again, which the Inferno yard's towers defend
  with; `PRO1` / `PRO2` / `PRO3` damage protection, protecting the Inferno yard (its own
  `protected`). Anything else there is `400 notForSale` (the speed-ups and `FIX` are the `speedup`
  and `repair/instant` routes'; the resource packs `BR11I`..`BR43I` are dropped, as on the
  surface), and the Inferno-only codes are `400 notForSale` on the main yard and outposts. Every
  purchase lands in the Inferno row's own `storedata` (its own ladders: the main yard's workers and
  packing do not count there, nor its purchases on the main yard's), and is paid from the player's
  Shiny, shared with the surface.

#### Inferno buildings in the main yard (`docs/design/inferno.md` §2.9, WP 6.1)

The Quake Tower (129), Magma Tower (132), Siege Factory (133) and Siege Lab (134) on the **main
yard** (`services/yard/surfaceInferno.ts`; Flash `BASE.isInfernoBuilding` less the two Spurtz
Cannons, which this project leaves out). `build`, `build/cancel`, `build/instant`, `upgrade`,
`upgrade/cancel`, `upgrade/instant` and `recycle` treat them so:

- **The Descent.** Building one before the Descent is passed (or with the new Inferno switched
  off) is refused `409 { reason: "infernoLocked" }` ("You must capture an Inferno base before you
  can construct Inferno buildings in your Main Yard.", Flash `inferno_building_requirement`).
  Upgrades do not check it (Flash `CanUpgrade` reads only the step's `re`).
- **The Under Hall.** The hall that counts is the player's Inferno Under Hall, not the Town Hall:
  the level of the Under Hall in their Inferno yard's row as last saved (`readUnderHall`), 0 with
  no Inferno yard. `quantity[]` is read at that level, and every step's `re` holds the Under Hall
  entry `[999, 1, 1]`, met by that level. None at all, or an entry it does not reach, is
  `409 { reason: "underHall", underHall: { have, need } }` ("Under Hall Level N required."). The
  Siege Factory's `re` also holds the Siege Lab (`409 requirements`, as any `re`).
- **The purse.** They cost Bone, Coal, Sulfur and Magma from the main save's `iresources`
  (`BASE.Charge`/`BASE.Fund` with the Inferno flag), not the surface pool. Too little is
  `409 { reason: "shortfall", shortfall: { r1..r4 }, purse: "inferno" }` ("You do not have enough
  Inferno resources for that."): `r1..r4` there are Bone, Coal, Sulfur, Magma. Cancels and
  recycling give back to the purse up to its caps (the rest is lost; `recycle`'s `lost` says how
  much). The instant routes price in Shiny from the same cost rows, as for any building.
- **Answers.** The `report` of `build`, `build/cancel`, `upgrade`, `upgrade/cancel` and `recycle`
  for these types adds `purse: { r1, r2, r3, r4, caps: { r1, r2, r3, r4 } }`, the purse after the
  action, and the answer's slices add `iresources`. Other buildings' reports are unchanged.
- **Not covered.** Fortify is unchanged for these types; the Yard Planner cannot see the Under
  Hall, so its Apply skips them.

**Errors** use the Yard Planner's flat shape, not the global `errorDetails` envelope: the real
HTTP status and `{ error: "<message for the player>", reason: "<key>", ...detail }`. `400` means
the client sent something malformed; `409` means the yard refuses right now. Reasons so far:
`badRequest`, `notMainYard`, `underAttack`, `raidInProgress`, `shinyLocked`, `credits`, `shortfall`, and for
outposts `notYourYard` (`403`) and `notInOutpost`; each route
lists its own (so far `notRunning`, `damaged`, `mapRoom`, `itemRefused`, `useBatchRoute`, `busy`,
`townHall`, `maxLevel`, `requirements`, `notForSale`, `alreadyActive`, `soldOut`,
`alreadyUnlocked`, `unlockRunning`, `noLocker`, `lockerLevel`, `notUnlocking`, `locked`,
`noHatchery`, `useHcc`, `noHcc`, `noSlot`, `nothingToFinish`, `housingFull`, `mapRoom3`,
`moved`, `workers`, `noAcademy`, `academyBusy`, `academyLevel`, `training`, `notTraining`, `notDamaged`, `isTownHall`,
`championInCage`, `championsFrozen`, `researching`, `hatcheryBusy`, `unlocking`, `noJuicer`, `inferno`, `notEnough`, `noBunker`,
`notBunkerable`, `notBuyable`, `bunkerFull`, `notInBunker`, `notRaisable`, `noCage`, `frozen`,
`noChampion`, `notHungry`, `fullBuff`, `fullHealth`, `nameRefused`, `noChamber`, `injured`, `hungry`,
`notFrozen`, `notFortifiable`, `maxFortify`, `notFortifying`). Anything that is not a refusal (a bug, a database error) still goes to the global
`ErrorInterceptor` as a `500`.

**`YardState`** (`services/yard/yardState.ts`) — **frozen**: fields may be added by agreement,
never renamed or removed. The save slices keep their `/base/load` names and shapes so the client
merges them into the response it already holds.

```ts
{
  savetime: number,              // unix s; equals currenttime after the catch-up
  currenttime: number,           // server clock, unix s
  resources: { r1, r2, r3, r4 }, // save.resources as stored (legacy r*max keys pass through)
  credits: number,               // Shiny; 0 while the account has Shiny locked, as /base/load
  caps: { r1, r2, r3, r4 },      // storage cap (storageCap), one figure repeated per key
  workers: { total, busy },      // total = min(5, 1 + storedata.BEW.q), 1 on an outpost; busy = running cB/cU/cF
  protected,                     // damage protection expiry, unix s, as /base/load sends it (0 or past: none)
  buildingdata, buildinghealthdata, storedata,
  monsters, lockerdata, academy, champion, mushrooms, researchdata,
  onboarding,                    // the account's tutorial summary, see below (issue #227)
}                                // null columns come out as {} (champion as [])
```

**`onboarding`** (added by agreement, issue #227; `services/onboarding/summary.ts`) is the
new-player tutorial's summary of the account's `save.onboarding`, read from the **main** row after
the action (an outpost's answer carries the main yard's). The own yard's build-mode `/base/load`
(main yard or outpost, not Inferno) carries the same object as `onboarding`. The column itself
never leaves the server.

```ts
{
  guide: {
    state: "pending" | "active" | "done" | "skipped" | "legacy",
    step?: string,                 // the macro step while pending or active
    building?: number,             // the building the guide paid for and has not finished yet
  },
  camp: "none" | "open" | "removed", // the private practice camp
  goalsReady: number,              // goals ready to claim (0 while a Goals baseline is pending)
  tips: { [screen: string]: number }, // screens whose tips were seen, unix s
}
```

**Goals counters** (issue #227) move only on server events, inside the routes that perform them:
`mushroom/pick` (`mushrooms`, and `goldMushrooms` on a golden roll), `bank` (`bestBank`, the most
one request banked, all resources together), `juice` and `bunker/remove` when juiced (`juiced`),
`goals/baiter-run` (`baiterRuns`, which no goal reads since #226 WP5), `raid/finish` when the yard
held at 90% or more (`raidsSurvived`, goal N1), and the Map Room 1 tribe save when the server's
replay first destroys a tribe (`tribes.<name>`; base `"1"` counts as Legionnaire), written in its own
short transaction under the attacker's row lock.

Every yard route's `run` also gets `em`, the request's transaction, for a route that must change
another table in the same commit (the practice camp's `Maproom` row); `YardSlices` takes
`onboarding`, written whole through `updateOnboarding` (`services/onboarding/state.ts`).

On an outpost `resources`, `credits`, `caps`, `lockerdata` and `academy` are the main yard's (the
pool the outpost spends from, and the main yard's caps: its silos plus 2,000,000 per outpost), as
`/base/load` serves an outpost; everything else is the outpost's own.

**`completed`** lists what the catch-up finished during this request, oldest first. Every entry
is `{ kind, id, t, at, detail }`, `at` being the unix second the job ended:

```ts
{ kind: "build" | "upgrade" | "fortify", id: number /* building id */, t: number /* type */,
  at: number, detail: { from: number, level: number, fort?: number, points: number } }
{ kind: "storeItem", id: string /* e.g. "BST" */, t: null, at: number /* its e */, detail: {} }
{ kind: "unlock", id: string /* e.g. "C5" */, t: null, at: number /* Overdrive counted */, detail: {} }
{ kind: "hatch", id: string /* monster */, t: null, at: number /* the last one */, detail: { count } }
{ kind: "cull", id: string /* monster */, t: null, at: number, detail: { count } }
{ kind: "queueRefund", id: number /* HCC building id */, t: 16, at: number,
  detail: { goo: number /* credited, after the cap */, monsters: { [id]: count } } }
{ kind: "radioRemoved", id: number /* building id it had */, t: 113, at: number /* now */,
  detail: { refund: { r1, r2, r3, r4 } /* credited, after the cap */ } } /* only in old rows */
{ kind: "mapRoomAdded", id: number /* the new building's id */, t: 11, at: number /* now */,
  detail: { level: 2, x: number, y: number /* its footprint origin */ } }
{ kind: "starterBase", id: number /* the Town Hall's id */, t: 14, at: number /* now */,
  detail: { buildings: { id, t, x, y, level }[] /* Town Hall first */,
            resources: { r1, r2, r3, r4 } /* credited, after the cap */ } }
{ kind: "repair", id: number /* building id */, t: number /* type */, at: number /* full health */,
  detail: { from: number /* health at the start of the window */, max: number } }
{ kind: "starve", id: string /* "G1".."G5" */, t: null, at: number /* now: when the loss was taken */,
  detail: { level: number, feeds: number, foodBonus: number /* after the loss */ } }
```

Later phases add kinds (`train`, …) with the same five keys.

**`report`** is the route's own result (`null` for `state`).

| Method | Path | Request fields | `report` | Description |
|---|---|---|---|---|
| POST | `/api/:apiVersion/bm/yard/state` | none (every route also takes `baseid`, see "Outposts") | `null` | Catches the caller's main yard (or the outpost `baseid` names) up, writes it, and returns it. The client calls it a second after one of its own countdowns reaches zero and when the tab becomes visible again (`docs/design/yard-buildings.md` §2.4). |
| POST | `/api/:apiVersion/bm/yard/upgrade` | `id` (building id, coerced non-negative int) | `{ id, from, to, seconds, cost: { r1..r4 } }` | Takes one building one level up (the building panel's **Upgrade**). Every step starts, however short (#137): `cU = floor(time × bst)` (`bst` 0.8 while Sharper Tools `storedata.BST.e` is in the future, else 1) and `cL` = the same figure (the job's length, for progress bars, #136), `costs[level]` charged, one worker held, `seconds` = that countdown, points awarded later by whatever completes it (the catch-up, or a speed-up). A step of 300 s or less (in practice the harvesters' level 1 → 2) is no exception: nothing finishes for free on its own; the player presses **Finish free**, `speedup` `SP1`, which is allowed while 300 s or less remain. Rules, checked in this order (the first failure answers): `400 badRequest` if the yard has no building with that id; `400 useBatchRoute { id }` for a wall or trap (types 17, 18, 24, 117 — they use `bm/yardplanner/walls/upgrade` and `traps/rearm`); `400 badRequest` for a building with no upgrade ladder (decorations, mushrooms); `409 busy` (a `cB`, `cU` or `cF` running, or a Monster Lab researching); `409 training { monster }` (a Monster Academy, type 26, whose `upg` names the monster it is training: the original's `acad_err_cantupgrade`, `client/scripts/BUILDING26.as:85-91`, #145); `409 damaged` (`hp` set or an entry in `buildinghealthdata`); `409 townHall { have: 0, need: 1 }` (no Town Hall); `409 maxLevel { level, max }`; the step's `re` prerequisites — `409 townHall { have, need }` when a Town Hall level is missing, else `409 requirements [[type, count, level]]` listing the unmet ones; `409 shortfall { r1..r4 }`; `409 workers { total, busy }` with every worker busy. The rules are `planOneUpgrade` (`server/src/services/yardplanner/startUpgrades.ts`; `services/yard/upgrade.ts` adds the refusals). The Map Room (type 11) is upgraded here too: its level is the map version, capped at 2 by the cost table, and its one step (L1 → L2, no resources, 345,600 s) needs Town Hall 6 (`409 townHall { have, need: 6 }` below it); once it reaches level 2 the server joins the yard to a Map Room 2 world (see step 3 above; decision D16). `upgrade/instant` and `speedup` refuse the Map Room with `409 mapRoom`. |
| POST | `/api/:apiVersion/bm/yard/upgrade/cancel` | `id` (building id) | `{ id, refund: { r1..r4 } }` | Cancels a running upgrade (the panel's **Cancel upgrade**): `cU` and `cL` removed, level unchanged, progress lost, and the step's full price `costs[level]` credited (`cancelRefund`), each resource clamped to the storage cap; `refund` is what actually came back after that clamp. Shiny spent on the job is not refunded. `400 badRequest` if the yard has no building with that id; `409 notUpgrading` if no `cU` is running (including an upgrade the request's own catch-up just finished). |
| POST | `/api/:apiVersion/bm/yard/speedup` | `id` (building id), `item` = `SP1`\|`SP2`\|`SP3`\|`SP4` | `{ id, item, credits, remaining, finished }` — `credits` is the Shiny charged, `remaining` the seconds left afterwards (0 when finished), `finished` the job as a `completed` entry or `null` | Takes time off a running build (`cB`) or upgrade (`cU`): `SP1` finishes, free, only at ≤ 300 s left; `SP2` −1 h for 20, only at ≥ 1 h; `SP3` −2 h for 40, only at ≥ 2 h; `SP4` finishes for `timeCost(remaining)`, only at > 300 s (`client/scripts/STORE.as:1071-1082`). A countdown taken to 0 finishes on the spot exactly as the catch-up would finish it: level (or `prefab`), points, `flinger`/`catapult`. Refusals in order: `400 badRequest` (unknown id), `409 notRunning` (no `cB`/`cU`; a fortify does not count), `409 damaged` (damaged or repairing: the countdown is paused, and the original spent a speed-up on the repair instead), `409 mapRoom` (its L1→L2 step joins a world on completion, §5.7), `409 itemRefused { item, remaining }`, then `shinyLocked`/`credits`. `SP1` spends nothing, so a Shiny-locked account may use it. |
| POST | `/api/:apiVersion/bm/yard/upgrade/instant` | `id` | `{ id, from, to, credits, points }` — `credits` is the Shiny charged | Raises a building one level now: no resources charged, no worker held, the step's points awarded, `flinger`/`catapult` re-derived (`BFOUNDATION.DoInstantUpgrade`, `client/scripts/BFOUNDATION.as:2130-2140`). Price `int((ceil(sqrt((r1 + r2 + r3) / 2)^0.75) + timeCost(time)) × 0.95)` over `costs[level]`, goo not counted, time before Sharper Tools. Gates in order — the `upgrade` route's (`planOneUpgrade`, `server/src/services/yardplanner/startUpgrades.ts`) minus its last two, resources and a free worker: `400 badRequest` (unknown id), `400 useBatchRoute` (wall or trap), `409 mapRoom`, `400 badRequest` (decoration, mushroom or anything with no ladder), `409 busy` (`cB`/`cU`/`cF`), `409 training { monster }` (an Academy training, #145), `409 damaged` (`hp` set or an entry in `buildinghealthdata`), `409 townHall { have: 0, need: 1 }` (no Town Hall), `409 maxLevel { level, max }`, `409 townHall { have, need }` or `409 requirements [[type, count, level]]` for `costs[level].re`, then `shinyLocked`/`credits`. |
| POST | `/api/:apiVersion/bm/yard/shop/buy` | `item` (store code) | `{ item, credits, q, endsAt }` — `credits` is the Shiny charged, `q` the count now held, `endsAt` the expiry (unix s) of a timed item or `null` | Buys a General Store item for Shiny. Only allowlisted codes are sold (Phase 1: `BEW` extra worker, 250 / 500 / 1,000 / 2,000, four at most; `BST` Sharper Tools, 225, seven days; Phase 2: `CLOD` Monster Locker Overdrive, 60, four hours, sold only while an unlock runs, else `409 notUnlocking`; `HOD` / `HOD2` / `HOD3` Hatchery Overdrive 4x / 6x / 10x, 30 / 50 / 100, one hour, one stage at a time — any of the three still running is `409 alreadyActive { item, endsAt }` naming it; `EXH` Housing Expansion, 375, 24 hours, housing counts 1.25x; Phase 6, the Shop screen: `BIP` Improved Packing Skills, 50 / 100 / … / 500, ten at most, each +10% on every storage cap; `ENL` More Yardage, 50 / 100 / … / 300, six at most, each 10% more plot; `POD` Production Overdrive, 200, 12 hours, harvesters produce twice as fast; `PRO1` / `PRO2` / `PRO3` damage protection, 32 / 250 / 1,100, 24 hours / 7 days / 28 days, main yard only: never `alreadyActive` — `protected` becomes `max(protected, now) + du`, adding on top of any protection left, new-player and post-attack protection included, and `storedata[item]` is `{ q, s: now, e: protected }` with `endsAt` the new end (any other `PRO*` entry is dropped, its time being inside the new end); attacking anyone still ends it, and drops the `PRO*` entry with it (`damageProtection.ts`, issue #200), so no "Protection ended" notice fires later for a protection the attack already ended); anything else is `400 notForSale`, including Shiny decorations (bought through `decor/buy` since beta 6), and the dropped resource packs (`BR11`–`BR43`), `MUSK` and `HAMS`; the Inferno's own items (`ENLI`, `BLK2I`, `BLK3I`, `HODI`, `HOD2I`, `HOD3I`, `EXHI`, `TODI`) are sold only on the Inferno yard's `baseid` (Inferno WP 1.17, see the Inferno yard section). The price is always the store table's (`game-data/store/storeItems.ts`); any price field the client sends is ignored. Written as the original wrote it (`client/scripts/STORE.as:2169-2182`): `storedata[item].q + 1`, and for a timed item `{ q: 1, s: now, e: now + du }` (the catch-up removes it once `e` passes, and it can then be bought again). Refusals: `409 alreadyActive { endsAt }` (a timed item still running), `409 soldOut { have, max }` (every tier bought), then `shinyLocked`/`credits`. Wall upgrades (beta.4): `BLK2` / `BLK3` / `BLK4` / `BLK5` raise every Block (type 17; a legacy type 18 row counts as level 2 and is written back as 17) below level 2 / 3 / 4 / 5 to it, for 3 / 6 / 10 / 15 Shiny per Block per level climbed (a Block still being built counts as level 1); a Block below the tier first finishes its running build or upgrade, every level awards its points, and each raised Block is healed (its `hp`, `rE` and `buildinghealthdata` entry go); Blocks already at the tier are untouched. The report adds `tier`, `blocks` (how many were raised) and `points`; `q` is 0. Refusals: `409 townHall { have, need }` (main yard: Town Hall 3 / 4 / 5 / 6; outposts have no gate and sell all four), `409 nothingToUpgrade { tier }`, then `shinyLocked`/`credits`. Later phases add items to the allowlist in `controllers/yard/shopBuy.ts`. |
| POST | `/api/:apiVersion/bm/yard/locker/start` | `monster` (roster id, e.g. `C5`) | `{ monster, endsAt, cost: { r3 } }` — `endsAt` before any Overdrive | Starts unlocking a monster in the Monster Locker (`CREATURELOCKER.Start`, `client/scripts/CREATURELOCKER.as:961-1025`): the catalogue's full putty price (`server/src/game-data/monsterCatalogue.ts` `resource`) charged now, `lockerdata[monster] = { t: 1, s: now, e: now + time }`. Completion is the catch-up's. Refusals in order: `400 badRequest` (not an obtainable surface monster: not in the catalogue, blocked — only C18, spawned by Slimeattikus — or not a `C` id; C16, C17 and C19 are obtainable, decision D7); `409 alreadyUnlocked { monster }` (already in `lockerdata`); `409 unlockRunning { monster }` (one unlock at a time — names the running one, including when it is this monster; an Inferno `IC…` entry does not count); `409 noLocker` (no Monster Locker, type 8, or it is still being built); `409 lockerLevel { have, need }` (the highest finished locker's level, counting one mid-upgrade at its current level, below the monster's `level`); then `409 shortfall { r3 }`. |
| POST | `/api/:apiVersion/bm/yard/locker/cancel` | none | `{ monster, refund: { r3 } }` — what actually came back after the cap | Cancels the running unlock (`CREATURELOCKER.Cancel`, `:1027-1035`): the entry is removed and the full putty price credited, clamped to the storage cap. Shiny spent on an Overdrive is not refunded. `409 notUnlocking` if none is running (including one the request's own catch-up just finished). |
| POST | `/api/:apiVersion/bm/yard/locker/finish` | none | `{ monster, credits }` — Shiny charged | Finishes the running unlock now for `timeCost(e − now)` (free at ≤ 300 s; `e` already has any Overdrive taken off by the catch-up): `{ t: 2 }` and `academy[monster] ??= { level: 1 }`. `409 notUnlocking`, then `shinyLocked`/`credits`. |
| POST | `/api/:apiVersion/bm/yard/locker/instant` | `monster` | `{ monster, credits }` — Shiny charged | Unlocks a monster at once for `timeCost(time) + ceil(sqrt(resource / 2)^0.75)` Shiny and **no putty** (`CREATURELOCKERPOPUP.InstantUnlock`, `client/scripts/CREATURELOCKERPOPUP.as:326-331`, `:365-443`): `{ t: 2 }` and `academy[monster] ??= { level: 1 }`. The `start` refusals except putty, then `shinyLocked`/`credits`. |
| POST | `/api/:apiVersion/bm/yard/hatchery/add` | `hatchery` (a hatchery's building id, or `hcc`), `monster` (roster id), `count` (1..400) | `{ hatchery, monster, added, requested, stoppedBy, cost: { r4 } }` — `stoppedBy` is `null` (all added), `"queue"` (no stack room) or `"goo"` | Queues up to `count` monsters in **one** request and one write (issue #31); partial by design. Monsters go in one at a time as the original's clicks did: the goo for the next one is tested first (`hatchCost(monster, academy level)` from the monster catalogue), then the stack rule. A hatchery's own queue (`monsters.h[i][2]`) puts the monster into its **first** non-full stack of that monster, else a new stack while it has fewer than `1 + level` (`client/scripts/HATCHERYPOPUP.as:234-292`; a hatchery still being built is level 0 unless it is a prefab, so one stack); the HCC's shared queue (`monsters.hcc`) does the same with 7 stacks or more (owner, 30 Dec 2026; the original filled only its last stack, `HATCHERYCCPOPUP.as:302-350`, and a preset still does, to keep its order). Stacks hold 20 and are `[id, count, paidLevel]`: a stack merges only with one paid at the same academy level. After each one an idle hatchery starts the head of its queue (so an idle level 3 hatchery takes 81: one in production, four stacks of 20), or with an HCC the idle hatcheries that can work (built, at least half health) take from the shared queue in `hid` order. The goo for what went in is charged; `added: 0` writes nothing. A damaged or unbuilt hatchery still accepts queue changes. Refusals: `400 badRequest` (not an obtainable monster, as the locker reads it); `409 locked { monster }` (`lockerdata[monster].t` is not 2); `409 noHcc` (`hcc` without a finished Hatchery Control Centre); `409 noHatchery { id }` (no hatchery, type 13, with that id); `409 useHcc { id }` (a hatchery named once an HCC has finished building: its queue replaces theirs). |
| POST | `/api/:apiVersion/bm/yard/hatchery/remove` | `hatchery`, `slot` (0 = the monster in production, n ≥ 1 = the n-th queue stack), `count` (≥ 1 or `all`; default 1), `stacks` (optional JSON `[[monster, count], …]`) | `{ hatchery, slot, monster, removed, monsters?, refund: { r4 } }` — `monsters` counts each kind when more than one came out; `refund` is what actually came back after the cap | Takes monsters out for the goo **paid** (the stack's paid level, not today's price; decision §10 Q2), credited and clamped to the storage cap. `stacks` is a hold that ran on into the stacks sliding into `slot`: how many to take of each from there on, in place of `count`; it ends at a stack that holds another monster. Slot 0 removes `count` monsters in production one after another (`all` is one), each starting the next: from the hatchery's own queue, or with an HCC from the shared queue (`HATCHERYPOPUP.as:300-326`, `HATCHERYCCPOPUP.as:405-459`). With an HCC, `hcc` names the shared stacks and a hatchery id names only its slot 0 (the × on its tile); a hatchery's slot ≥ 1 is then `409 useHcc`. `409 noSlot { slot }` for an empty slot, plus the target refusals of `add`. |
| POST | `/api/:apiVersion/bm/yard/hatchery/clear` | `hatchery` (a hatchery id, or `hcc`) | `{ hatchery, removed: { [monster]: count }, refund: { r4 } }` — `refund` is what actually came back after the cap | Clear all: empties every waiting stack of the queue in one write, refunding each stack at its paid level exactly as `remove` `count=all` on each would; the monsters in production keep hatching. With an HCC, `hcc` names the shared queue and a hatchery id is `409 useHcc`. `409 emptyQueue` when nothing waits, plus the target refusals of `add`. |
| POST | `/api/:apiVersion/bm/yard/mushroom/pick` | `id` (the mushroom's index in `mushrooms.l`, coerced non-negative int), `x?`, `y?` (where the client saw it, yard units) | `{ id, x, y, golden, shiny }` — `shiny` is 0, 3 or 8 | Picks one yard mushroom (`docs/design/yard-buildings.md` §5.6, D14). `mushrooms` is stored as the Flash client stored it, `{ l: [[frame, X, Y], ...], s }`, and a mushroom's id is its place in `l`. The mushroom is removed at once and the server rolls the reward: golden one time in four, then 8 Shiny one time in three and 3 Shiny otherwise (`client/scripts/MUSHROOMS.as:224`, `:236-241`); the Shiny is credited even on a Shiny-locked account. A free worker is needed but not held (the original's job lasted seconds). Refusals: `400 badRequest` (no mushroom at that index); `409 moved { id, at: { x, y } }` (`x`/`y` given and the mushroom at that index stands elsewhere: the client's list is stale); `409 workers { total, busy }`. |
| POST | `/api/:apiVersion/bm/yard/hatchery/finish` | `hatchery` (or `hcc`: every working hatchery plus the shared queue) | `{ hatchery, housed: { id: n }, credits, finishedAll }` — `credits` is the Shiny charged; `finishedAll` false when housing ran out first | Houses what fits now for `timeCost(total, false) × 4` Shiny (`BUILDING13.as:268-413`, `BUILDING16.as:96-237`), `total` = what was left on each monster in production that is housed (0 for one already waiting for housing) + the hatch time of each queued monster housed, at today's academy levels. A hatchery: its monster in production first (if it does not fit, nothing does), then its queue from the head, whole stacks then as many of the next as fit; the next queued monster then starts from a full countdown. `hcc`: each working hatchery's monster in production in `hid` order, then the shared queue the same way; idle hatcheries then take the next. Free housing is `deriveHousingCapacity` (built Housing above 10 health, 1.25x while `EXH` runs) less the army. Refusals: the target refusals of `add` (with an HCC only `hcc`); `409 busy { id }` (hatchery still being built); `409 damaged { id }` (hatchery below half health, or an HCC at 10 health or less); `409 nothingToFinish`; `409 housingFull { free }` when nothing fits; then `shinyLocked`/`credits`. |
| POST | `/api/:apiVersion/bm/yard/bank` | `ids` (a JSON array of harvester building ids) **or** `all=1` — exactly one | `{ banked: { r1..r4 }, byBuilding: { [id]: { resource, amount } }, leftInBuffers: { r1..r4 }, skipped: [{ id, reason }], points }` | Moves what harvesters hold into the pool (issue #109; `docs/design/yard-buildings.md` §5.1, D12): a tap on one harvester sends its id, the HUD's **Collect all** sends `all=1`. Per harvester in id order (`BRESOURCE.Bank`, `client/scripts/BRESOURCE.as:441-467`): it offers `min(st, capacity)`; what fits under the storage cap is credited, and what does not **stays in its buffer** (`leftInBuffers`; the original lost it, §10 Q3); points = the amount banked, halved and rounded up from tutorial stage 200 on (outside production the tutorial is skipped, which counts as 205); a buffer left below its capacity that was idle starts a fresh cycle (`pr: 1`, `cP` = one cycle). `all` takes every harvester that is built, has no `cB`/`cU`/`cF` running, is at full health and holds something (the original's Bank all, `client/scripts/BUILDINGINFO.as:458-466`). `ids` banks each named harvester that is built and has no countdown running, damaged or not; one that is busy or empty is listed in `skipped` (`busy`/`empty`) rather than refusing the rest. Refusals: `400 badRequest` for a malformed body (neither or both fields, `ids` not a non-empty JSON array of ids) or an id that is not a harvester in the yard. |
| POST | `/api/:apiVersion/bm/yard/build` | `type` (building type), `x`, `y` (the footprint's origin in yard units, integers) | `{ id, t, x, y, seconds, finished, cost: { r1..r4 }, points }` | Places a new building from the build menu (issue #111; `docs/design/yard-buildings.md` §5.3). Buildable types (`BUILDABLE_TYPES`, `server/src/services/yard/build.ts`): the harvesters and Silo (1-4, 6), Flinger, Yard Planner, Map Room, General Store, Baiter, Catapult (5, 10, 11, 12, 19, 51), the monster buildings (8, 9, 13, 15, 16, 26, 114, 116, 119) and the defences (17, 20-25, 115, 117, 118); not the Town Hall, the legacy Stone Block, the Radio (D15), in an outpost not the Yard Planner (`OUTPOST_BUILDABLE_TYPES`; owner decision 2026-09-30: outposts get no Blueprint view, the planner's layout mode needs no building, and a Yard Planner an outpost already has stays and does nothing), any Inferno type (D19), the Map Room 3 structures or decorations. The new building gets the next id (one above every id in `buildingdata` and `buildinghealthdata`), `X`/`Y`, no `l`, and `cB = floor(time × bst)` with `cL` the same figure; `costs[0]` is charged and a worker held; the catch-up finishes it at level 1 with `floor(time / 2 + (r1 + r2 + r3 + r4) / 10)` points (+100 for a Town Hall). A wall or trap (17, 24, 117) is written finished at level 1 with those points at once and holds no worker (D13); `finished` says which, `points` is what was awarded now. Refusals in order: `400 notBuildable { type }`; `409 townHall { have, need }` (no hall, or `quantity[hall]` is 0; `need` the first hall that allows one); `409 limit { have, allowed, next }` (already as many as `quantity[hall]` allows, those under construction included; `next` is the hall level that allows more, or `null`); `costs[0].re` — `409 townHall { have, need }` or `409 requirements [[type, count, level]]` (a prerequisite under construction counts as level 0); `409 shortfall { r1..r4 }`; `409 placement { placement: "outOfBounds" }` (the footprint must end inside the plot for `storedata.ENL.q`), or `{ placement: "overlap", with: id }` (a mushroom never blocks, #263: the wrapper moves any mushroom the new building stands on to a random free spot before it writes, and the answer's `mushrooms` shows where); `409 workers { total, busy }` (not for walls and traps). **The guided start's paid build** (issue #227): while the account's guide is `active` at `build-<type>` for this `type` (`build-sniper` 21, `build-housing` 15, `build-maproom` 11, `build-flinger` 5) on the main yard and the guide has not paid for it yet, the same gates run against the yard topped up to the cost, the debit is `min(held, cost)` per resource, the shortfall is recorded as `onboarding.grants["fund:<type>"]` with the new id, and the guide moves to `finish-<type>`, in the same commit (`services/onboarding/guidedStart.ts`, `planGuidedBuild`). |
| POST | `/api/:apiVersion/bm/yard/build/cancel` | `id` (building id) | `{ id, t, refund: { r1..r4 } }` — what actually came back after the cap | Takes down a building still under construction (the panel's **Cancel build**): it is removed from `buildingdata` (and its `buildinghealthdata` entry, if any) and its full build price `costs[0]` credited, clamped to the storage cap. Shiny spent speeding it up is not refunded. `400 badRequest` for an unknown id; `409 notBuilding` if no `cB` is running (including a build the request's own catch-up just finished). `409 guideBuilding { id }` for a building the guided start paid for, while the guide runs (issue #227). |
| POST | `/api/:apiVersion/bm/yard/build/instant` | `type`, `x`, `y` | `{ id, t, x, y, credits, points }` — `credits` is the Shiny charged | Places a new building finished at level 1 for `int((ceil(sqrt((r1 + r2 + r3) / 2)^0.75) + timeCost(time)) × 0.95)` Shiny over `costs[0]` (`BFOUNDATION.InstantBuildCost`, `client/scripts/BFOUNDATION.as:2085-2098`), no resources charged, no worker held, the build's points awarded now. The `build` refusals except `shortfall` and `workers`, then `shinyLocked`/`credits`. |
| POST | `/api/:apiVersion/bm/yard/academy/train` | `monster` (roster id), `academy?` (a Monster Academy's building id; absent takes the lowest-level idle one that can train the monster, the lower id on a tie, issue #180) | `{ monster, academy, to, endsAt, cost: { r3 } }` | Trains a monster one level at a Monster Academy (`ACADEMY.StartMonsterUpgrade`, `client/scripts/ACADEMY.as:54-131`): the catalogue's `trainingCosts[level − 1]` putty charged now, `academy[monster] = { …, level, time: now + seconds, duration: seconds }`, and the academy's `buildingdata[id].upg = monster` (one academy, one monster: two academies are two slots). Completion is the catch-up's. Refusals: `400 badRequest` (not an obtainable surface monster, or `academy` not in the yard or not a Monster Academy, type 26); with `academy`: `409 busy { id }` (being built, upgraded or fortified — the original has no Open button then), `409 damaged { id }`, `409 academyBusy { id, monster }`; without it `409 noAcademy` (no finished one) first; then `409 training { monster, endsAt }`, `409 locked { monster }` (`lockerdata[monster].t` is not 2), `409 maxLevel { monster, level }` (5 for C15, 6 for the rest); without `academy`, the first academy's `busy`/`damaged`/`academyBusy` when none is idle; `409 academyLevel { have, need }` (level N → N+1 needs an academy at level N); then `409 shortfall`. |
| POST | `/api/:apiVersion/bm/yard/academy/cancel` | `monster` | `{ monster, refund: { r3 } }` — what actually came back after the cap | Cancels a training (`ACADEMY.CancelMonsterUpgrade`, `:133-146`): `time`/`duration` removed, the academy's `upg` removed, the step's full putty price credited, clamped to the storage cap. `409 notTraining { monster }` (including one the request's own catch-up just finished). |
| POST | `/api/:apiVersion/bm/yard/academy/finish` | `monster` | `{ monster, level, credits }` — the new level, Shiny charged | Finishes a training now for `timeCost(time − now)` (the generic `SP4`, `ACADEMYPOPUP.as:435-438`; free at ≤ 300 s): as the catch-up's completion. `409 notTraining`, then `shinyLocked`/`credits`. |
| POST | `/api/:apiVersion/bm/yard/academy/instant` | `monster`, `academy?` | `{ monster, level, credits }` | Trains one level at once for `timeCost(seconds) + ceil(sqrt(putty / 2)^0.75)` Shiny and **no putty** (`ITR`, `ACADEMYPOPUP.as:129-137`, `:365-424`); the academy is not taken. The `train` refusals except putty, then `shinyLocked`/`credits`. |
| POST | `/api/:apiVersion/bm/yard/repair` | `ids` (a JSON array of building ids) **or** `all=1` — exactly one | `{ started: number[], skipped: [{ id, reason: "notDamaged" \| "repairing" }], doneBy }` — `doneBy` is the unix second by which every repair now running is done | Starts repairs (issue #113; `docs/design/yard-buildings.md` §5.5): sets `rE: 1` on each damaged building (health below the level's maximum, read from `buildinghealthdata` then `hp`). Free, no worker (`BFOUNDATION.Repair`, `client/scripts/BFOUNDATION.as:2017-2022`); the catch-up heals it. `all=1` takes every damaged building not already repairing (the post-attack banner's **Repair all**, `client/scripts/BASE.as:2064-2081`); `ids` takes each named one that is damaged and not repairing and lists the rest in `skipped`. Refusals: `400 badRequest` for a malformed body or an id not in the yard; `409 notDamaged { skipped }` when nothing was started. |
| POST | `/api/:apiVersion/bm/yard/repair/instant` | none | `{ repaired: number[], credits }` — `credits` is the Shiny charged | **Repair now** (`FIX`): every damaged building, repairing or not, to full health at once (`hp`, `rE` and the `buildinghealthdata` entry removed; a paused countdown runs again from now) for `timeCost(sum of the repair seconds over 300) + 10 × how many of those`, each building's seconds `int((max − health) / rate)` (`client/scripts/STORE.as:381-395`, `:2149-2161`; the original's Repair Now started a repair on everything damaged before pricing, `BASE.as:2082-2096`). Repairs of 300 s or less are neither charged nor counted, so the price can be 0. Refusals: `409 notDamaged`, then `shinyLocked`/`credits`. |
| POST | `/api/:apiVersion/bm/yard/recycle` | `id` (building id) | `{ id, t, refund: { r1..r4 }, lost: { r1..r4 }, stored: { type, count } \| null, culled: { [monster]: count } }` — `refund` is what came back after the cap, `lost` what the cap turned away | Takes a building off the yard (issue #112; `docs/design/yard-buildings.md` §5.4). An ordinary building refunds half of every level's cost paid, floored per resource (`refundOf`; `BFOUNDATION.RecycleCost`, `client/scripts/BFOUNDATION.as:2625-2666`), credited under the storage cap the yard has **without** the building (so a Storage Silo's refund meets the smaller cap). A decoration refunds nothing and goes into storage, `researchdata["b<type>"] + 1` (the two Wild Monster totems, 121 and 131, also keep `researchdata["bl<type>"]` = their level); a taunt, a gift sign or a used trap comes off for nothing. The building leaves `buildingdata` and `buildinghealthdata`. Recycling Monster Housing that leaves the army without room runs the overflow cull at once (one of every type per pass, no refund) and writes `monsters.housed` and `space`; the original refused such a recycle instead (`BUILDING15.as:45-52`). Refusals in order: `400 badRequest` (malformed or unknown id); `409 isTownHall`; `409 mapRoom` (its level is the map version, D16); `409 busy` (`cB`/`cU`/`cF` running — a build is cancelled, not recycled); `409 championInCage` (Champion Cage, type 114, while a champion has status 0); `409 championsFrozen` (Champion Chamber, type 119, with a non-empty `fz` or a champion with status 1); `409 researching` (Monster Lab, type 116, with `upg` or `upt` in the future); `409 training` (Monster Academy, type 26, with `upg`, or any `academy[id].time` in the future when the yard has one academy); `409 hatcheryBusy` (a Hatchery with a monster in production or queued, or an HCC with a queue — take them out first, which refunds them); `409 unlocking` (the Monster Locker while an unlock runs — cancel it first). Every refusal carries `{ id }`. |
| POST | `/api/:apiVersion/bm/yard/decor/place` | `type` (a decoration type), `x`, `y` (footprint origin, yard units) | `{ id, t, x, y, level, left }` — `left` is how many of the type stay in storage | Puts a decoration from storage on the yard (`docs/design/yard-buildings.md` §8.3, #128): `researchdata["b<type>"]` down by one (the key removed at 0, and a totem's `bl<type>` with it), a new building with the next id, finished at once — a Wild Monster totem (121, 131) at its stored `bl` level, anything else level 1. Free, no worker, no points, no Town Hall limit (the stored count is the limit); owner decisions 2026-09-29. Refusals: `400 notDecoration { type }`; `409 notInStorage { type }`; `409 placement` as `build` has it (`outOfBounds` — inside the plot for `storedata.ENL.q`, like every building — or `overlap { with }`; a mushroom moves out of the way, #263). Main yard only: `409 notInOutpost`. |
| POST | `/api/:apiVersion/bm/yard/decor/buy` | `type` (a decoration type), `x`, `y` (footprint origin, yard units) | `{ id, t, x, y, level, left, credits }` — `credits` is the Shiny charged | Buys a decoration for Shiny and puts it on the yard (owner decision 2026-11-04, `docs/design/yard-buildings.md` §8.3 decision 8): sold are the 73 decorations Flash's Decorations tab sold (not `block`ed), at the store table's `BUILDING<type>.c[0]` (`game-data/store/decorationsForSale.ts`); any price the client sends is ignored. A new building with the next id, level 1, finished at once; no worker, no points, no limit (Flash's `quantity: [0]`). The Shiny is taken by the wrapper after the spot is checked, so a refused spot charges nothing. One already in storage is placed from there instead, free (`credits: 0`, `left` as `decor/place`). Refusals, in order: `400 notDecoration { type }`; `400 notForSale { type }` (a `block`ed or price-0 decoration: 58, 59, 67, 69, 70, 110, 111, 120, 121, 131, 135, or 122–126); `409 placement` as `decor/place`; then `409 shinyLocked` and `409 credits { credits: { have, need } }`. Main yard only: `409 notInOutpost`; the Inferno yard `409 notInInferno`. |
| POST | `/api/:apiVersion/bm/yard/traps/arm` | `ids` (JSON array of building ids, 1 to 200) | `{ armed: [id], cost: { r1..r4 }, points }` | Arms used traps (`firedtraps`) on their spot under their own ids, at the full build price each and with the build's points. All or nothing: `409 shortfall` arms none. An id that is no longer used is skipped and not charged; none left is `409 notUsed`. Main yard, outposts and the Inferno yard; refused `409 underAttack` as every yard action. `build`, `move` and `recycle` count a used trap as a building: it keeps its place in the limit and its ground, moves, and recycles for what an armed one gives (`services/yard/armTraps.ts`). |
| POST | `/api/:apiVersion/bm/yard/move` | `id` (building id), `x`, `y` (the footprint's new origin, yard units, -4000..4000) | `{ id, x, y }` | Moves one building (`BFOUNDATION.StartMove` / `StopMoveB`, `client/scripts/BFOUNDATION.as:2760-2800`; WP 1.15). Only `X` and `Y` change: free, no worker, no countdown touched; a building still being built or upgraded may move (Flash never checked). The new spot takes `build`'s placement rule in the yard's own footprints, leaving the building itself out: `409 placement` (`outOfBounds` or `overlap { with }`; a mushroom moves out of the way, #263). Refusals: `400 badRequest` (malformed or unknown id); `409 immobile { id }` for a building Flash never lets move (`isImmobile`: the Trojan Horse 27, the Inferno cave 127 and the Map Room 3 structures 138-140, `BUILDINGINFO.as:269`). Main yard, outposts and the Inferno yard. |
| POST | `/api/:apiVersion/bm/yard/tips/seen` | `screen` (a screen id: `yard`, `build`, `building`, `repair`, `mail`, `monsters-unlock`, `monsters-hatch`, `monsters-housing`, `monsters-train`, `monsters-lab`, `shop`, `planner`, `mr1`, `mr2`, `attack`, `baiter`, `champion`, `outposts`, `goals`) | `{ screen, changed }` — `changed` is false when the screen was already seen | Remembers that a screen's tips were seen or skipped (issue #227, `docs/design/tutorial.md` §7.1; `services/onboarding/tips.ts`): `onboarding.tips[screen] = now`, the first time only, so the answer's `onboarding.tips` has it. `planner` is the Yard Planner help card's "seen" flag. Grants nothing. Refusals: `400 badRequest` (unknown screen). Main yard only: `409 notInOutpost`; the client never sends a `baseid`, from any screen. |
| POST | `/api/:apiVersion/bm/yard/juice` | `monsters` (a JSON object of counts, e.g. `{"C2": 20, "C5": 3}`; 1 to 40 ids, each a whole count ≥ 1) | `{ juiced: { id: n }, goo, lost, rate }` — `goo` is what landed after the cap, `lost` what the cap swallowed, `rate` the Juicer's | Juices housed monsters in the Monster Juicer (§7.3, issue #122): each gives `ceil(cResource × rate)` goo, `cResource` its hatch cost at its academy level and `rate` 0.6 / 0.8 / 1.0 at Juicer level 1 / 2 / 3 (`client/scripts/BUILDING9.as:54-67`), credited clamped to the goo cap; the monsters leave `monsters.housed` for good. The Juicer (type 9) must be built, not upgrading, and above half health. Refusals, in order: `409 mapRoom3`; per id `409 inferno` (an `IC` id) or `400 badRequest` (not a monster); `409 noJuicer`; `409 busy` (still being built, or upgrading); `409 damaged` (at half health or below); `409 notEnough { monster, have, need }`. |
| POST | `/api/:apiVersion/bm/yard/bunker/fill` | `bunker` (a Monster Bunker's building id), `monsters` (a JSON object of counts, as `juice`), `source` = `housing`\|`buy` | `{ bunker, source, added: { id: n }, cost: { r3 }, credits, used, capacity }` — `cost` the putty charged (`housing`), `credits` the Shiny (`buy`), `used`/`capacity` the bunker's space afterwards | Puts monsters in a Monster Bunker (type 22, §7.1, issue #120). Its contents live on its own building entry, `buildingdata[id].m = { monsterId: count }` (`client/scripts/BUILDING22.as:665-700`); its room is 380 / 450 / 540 / 660 / 800 by level (Map Room 2, `GLOBAL.as:683`), in `cStorage` at each monster's academy level, checked against what is inside plus the whole selection. `housing`: the monsters leave `monsters.housed` for `floor(cResource × 0.5 × n)` putty per type (`MONSTERBUNKERPOPUP.as:464-476`). `buy`: Shiny per monster C2 2, C5 16, C6 5, C7 8, C8 12, C10 14, C11 24, C12 65, C13 24, C17 17 (`:30-46`), the monster unlocked. Only C1–C13 and C17 go in. Refusals, in order: `409 mapRoom3`; `409 noBunker { id }`; `409 busy` (still being built); per id `400 badRequest` (not a monster) or `409 notBunkerable { monster }`; `buy`: `409 notBuyable { monster }`, `409 locked { monster }`; `housing`: `409 notEnough { monster, have, need }`; `409 bunkerFull { capacity, used, need }`; then the wrapper's `shortfall` / `shinyLocked` / `credits`. |
| POST | `/api/:apiVersion/bm/yard/bunker/remove` | `bunker`, `monster` (roster id), `count` (≥ 1 or `all`; default 1; more than the bunker holds takes what it holds) | `{ bunker, monster, removed, juiced, goo, lost }` — `juiced` true when a Juicer turned them into goo, `goo` what landed after the cap, `lost` what the cap swallowed | Takes monsters out of a bunker for good (D11: never back to housing, nothing refunded). With a working Juicer they are juiced at its rate, exactly as `juice`; otherwise they are simply deleted (`MONSTERBUNKERPOPUP.as:698-745`). Refusals: `409 noBunker { id }`; `409 mapRoom3`; `400 badRequest` (not a monster); `409 notInBunker { monster }`. |
| POST | `/api/:apiVersion/bm/yard/lab/start` | `monster` (roster id; one of the ten with a Lab ability) | `{ monster, rank, lab, endsAt, cost: { r3 } }` | Researches a monster's next Lab rank (`MONSTERLAB.StartMonsterPowerup`, `client/scripts/MONSTERLAB.as:315-325`): the rank's putty (`LAB_ABILITIES`, `:77-188`) charged now, and the Lab's own entry gets `upg = monster`, `upt = now + seconds` (absolute), `upl = rank`. One Lab, one research at a time. Completion is the catch-up's (`academy[monster].powerup = upl`, the three fields removed; `completed` kind `research`, `detail: { rank, lab }`). Refusals: `400 badRequest` (no Lab ability); `409 noLab`; `409 busy { id }` (being built, upgraded or fortified), `409 damaged { id }`, `409 labBusy { id, monster }`; then `CanPowerup` (`:269-313`): `409 locked { monster }`, `409 maxRank { monster, rank }`, `409 labLevel { have, need }` (rank N needs Lab level N), `409 monsterLevel { monster, have, need }` (rank N needs the monster at academy level N + 1); then `409 shortfall`. While a research runs the Lab cannot be upgraded (`409 busy`, `MONSTERLAB.as:241-247`) or recycled (`409 researching`). |
| POST | `/api/:apiVersion/bm/yard/lab/cancel` | none | `{ monster, rank, refund: { r3 } }` — what actually came back after the cap | Cancels the research (`MONSTERLAB.CancelMonsterPowerupB`, `:379-388`): the Lab's `upg`/`upt`/`upl` removed, the rank's full putty price credited, clamped to the storage cap. `409 noLab`, `409 notResearching` (including one the request's own catch-up just finished). |
| POST | `/api/:apiVersion/bm/yard/lab/finish` | none | `{ monster, rank, credits }` | Finishes the research now for `timeCost(upt − now)` (the generic `SP4` on the Lab, `MONSTERLABPOPUP.as:429-432`, `STORE.as:377-378`; free at ≤ 300 s): as the catch-up's completion. `409 noLab`, `409 notResearching`, then `shinyLocked`/`credits`. |
| POST | `/api/:apiVersion/bm/yard/lab/instant` | `monster` | `{ monster, rank, credits }` | Researches the next rank at once for `timeCost(seconds, no free minutes) + ceil(sqrt(putty / 2)^0.75)` Shiny and **no putty** (`IPU`, `MONSTERLAB.GetShinyCost`, `:69-73`, `:390-431`); the Lab is not taken. The `start` refusals except putty (so not while the Lab researches), then `shinyLocked`/`credits`. |
| POST | `/api/:apiVersion/bm/yard/champion/raise` | `type` (1..5; 1 Gorgo, 2 Drull, 3 Fomor are raisable, and 4 Korath once the player owns an Inferno yard with the new Inferno on, WP 5.1) | `{ champion }` — the new champion | Puts a level-1 champion at full health in the Champion Cage at once (type 114, §7.2, issue #123; no eggs: owner 2026-10-28), free: `status` 0, `ft` = now + its feed time. A juiced champion of the same type (from before juicing was turned off) is replaced. An egg an older save still holds (`status` 3) is hatched by the catch-up at once: `status` 0, `ft` = min(hatch time, now) + its feed time, and a completed job `{ kind: "championHatch", id: "G<n>" }`; until then feed / evolve / heal / rename / freeze, thawing a basic champion and recycling the cage give `409 eggInCage`. Refusals, in order: `409 notRaisable { type }` (Krallen, D17; Korath before the player owns an Inferno yard, or while the new Inferno is off, owner I10); `409 noCage`; `409 busy` (cage still being built); `409 championInCage`; `409 eggInCage { type, hatchAt }`; `409 frozen { type }` (that champion is in the Chamber). |
| POST | `/api/:apiVersion/bm/yard/champion/cancel-egg` | none | — | Gone with the eggs (owner 2026-10-28): always `410 eggsRemoved`. |
| POST | `/api/:apiVersion/bm/yard/champion/feed` | `mode` = `monsters`\|`shiny` | `{ champion, mode, eaten: { id: n }, credits, evolved }` | Feeds the champion in the cage (`CHAMPIONCAGE.FeedGuardian`, `:682-877`). Below level 6: only once hungry (`ft` < now); eats the level's Map Room 2 recipe from `monsters.housed` (e.g. Gorgo L1 15 × C2, `CHAMPIONCAGE.as:539-565`) or costs the level's `feedShiny`; `fd` + 1 and, at the level's `feedCount` (3/6/9/12/15), evolves: next level, `fd` 0, full health. Level 6: raises the food bonus `fb` one rank (max 3) and adds its bonus health; Shiny price is the next rank's `bonusFeedShiny`, doubled while not hungry. Either way `ft` = now + 23 h. Refusals: `409 noCage` / `busy`; `409 noChampion`; `409 notHungry { feedTime }`; `409 fullBuff` (level 6, not hungry, rank 3, Shiny); `409 mapRoom3`; `409 notEnough { monster, have, need }`; then the wrapper's `shinyLocked` / `credits`. |
| POST | `/api/:apiVersion/bm/yard/champion/evolve` | none | `{ champion, credits }` | Evolves the champion one level now for `feedShiny × 2 × (feedCount − fd)` Shiny (`CHAMPIONCAGEPOPUP.as:1208-1238`; the `evolveShiny` table is never read): `fd` 0, full health, `ft` = now + 23 h. Refusals: `409 noCage` / `busy`; `409 noChampion`; `409 maxLevel`; wrapper `shinyLocked` / `credits`. |
| POST | `/api/:apiVersion/bm/yard/champion/heal` | none | `{ champion, credits }` | Heals to full now for `timeCost(missing / max × healtime, false)` (`ChampionBase.as:1237-1241`); full health counts the food bonus. Refusals: `409 noCage` / `busy`; `409 noChampion`; `409 fullHealth`; wrapper `shinyLocked` / `credits`. |
| POST | `/api/:apiVersion/bm/yard/champion/rename` | `name` (trimmed, 1–20 characters) | `{ champion }` | Sets `nm`. Refusals: `400 badRequest` (empty or too long); `409 nameRefused` (profanity filter); `409 noChampion`. |
| POST | `/api/:apiVersion/bm/yard/champion/stance` | `type` (1–5), `stance` (`offensive`, `hybrid` or `defensive`) | `{ champion }` | Sets `s`, the Mode that champion last attacked in (issue #220), on the first kept (not juiced) entry of that type: caged, frozen or Krallen. Only the army panel's default for the next attack; each fling carries its own Mode in the log (`champion.s`), and a log without one fights as Hybrid. Refusals: `400 badRequest` (unknown Mode); `409 noChampion`. |
| POST | `/api/:apiVersion/bm/yard/champion/juice` | none | — | Champions can no longer be juiced (owner 2026-10-28): always `409 juiceDisabled`, and nothing is written. (Flash put the champion into the Juicer for good, `status` 2, no goo.) |
| POST | `/api/:apiVersion/bm/yard/champion/freeze` | none | `{ champion }` | Moves the champion in the cage into the Champion Chamber (type 119, §7.2, issue #125; `CHAMPIONCHAMBER.FreezeGuardian`, `:103-141`): `status` 1 and `ft` made relative (`ft − now`), so it neither heals nor starves while frozen; the chamber's `fz` is rewritten as the JSON string of every frozen entry. Free. Refusals, in order: `409 noChamber`; `409 busy` (chamber still being built); `409 eggInCage` (an egg cannot be frozen); `409 noChampion`; `409 injured { hp, max }`; `409 hungry { feedTime }`. |
| POST | `/api/:apiVersion/bm/yard/fortify` | `id` (building id) | `{ id, from, to, seconds, cost: { r1..r4 } }` — the fortification it was at and will reach, the countdown written | Issue #184, home yards too: starts the next step of the yard's fortify ladder: on an outpost the core (112) or a cannon, sniper, laser, tesla, flak or railgun tower, on a home yard the Storage Silo, Town Hall or those same towers (Town Hall 5 to 8 for F1 to F4), F1 to F4 (`BFOUNDATION.Fortify`, `BASE.CanFortify`). Charges the step to the main pool up front and writes `cF = floor(time × bst)`, which holds the worker; the catch-up raises `fort` by one and awards `Fortified()`'s points. `400 notFortifiable` for a building with no ladder (walls, harvesters, housing, bunker, ...), then `409` `busy`, `damaged`, `townHall`, `maxFortify { fort, max }` ("This building is fully fortified."), `requirements`, `shortfall`, `workers`. `speedup` works on a running fortification. |
| POST | `/api/:apiVersion/bm/yard/fortify/cancel` | `id` (building id) | `{ id, refund: { r1..r4 } }` — what actually came back after the cap | Stops a running fortification and refunds the step's full price to the main pool, clamped to the storage cap (`FortifyCancelC`); the fortification stays where it was. `409 notFortifying` when no `cF` runs. |
| POST | `/api/:apiVersion/bm/yard/champion/thaw` | `type` (1..5) | `{ champion }` | Brings a frozen champion back to the cage (`ThawGuardian`, `:143-221`): `status` 0, `ft + now`; `fz` rewritten. Free. Refusals, in order: `409 noChamber` / `busy`; `409 damaged { id }` (the chamber); `409 noCage` / `busy`; `409 championInCage` (freeze that one first); `409 eggInCage` (cancel the egg first; not for Krallen); `409 notFrozen { type }`. |
| POST | `/api/:apiVersion/bm/yard/goals/state` | none | `{ goals: [{ id, order, name, description, reward: { r1..r4 }, monsters?: { id, name, count }, status: "open" \| "ready" \| "claimed", baseline?: true, progress?: { have, need }, room?: boolean }] }` — every goal the player can see, in Flash's order; `progress` on an open counting goal, `room` on a ready goal with monsters | The Goals list (issue #227, `docs/design/tutorial.md` §6; `services/goals/`). A save whose `onboarding.goalsBaseline` is `"pending"` (every save from before Goals) first gets its baseline: each goal it already meets is marked `claimed: "baseline"`, no reward. Then every goal met now is marked `done` (sticky: a recycled building keeps its goal). A goal is hidden until its prereq is claimed; WM1-WM4 are hidden on Map Room 2 and 3. Main yard only (`409 notInOutpost`). |
| POST | `/api/:apiVersion/bm/yard/goals/claim` | `id` (a goal id, e.g. `T1`) | `{ id, credited: { r1..r4 }, overflow: { r1..r4 }, monsters?: { id, count }, points }` — `credited` is what landed after the storage cap, `overflow` what was lost | Pays one goal under the row lock: the condition is re-checked from save data and server counters, the reward goes through the capped credit (the excess is lost, decision Q2), monster rewards go into `monsters.housed`, empire points `ceil(value / 50)` as Flash (`QUESTS.as:1816`; `value` the listed reward plus each monster's hatch cost), and `claimed` is written in the same transaction. Refusals: `400 unknownGoal`; `409 alreadyClaimed` (the baseline's too); `409 goalHidden`; `409 notMet`; `409 mapRoom3` (monster rewards); `409 housing { monster, count, need, free }` (Housing must take every monster). Main yard only. |
| POST | `/api/:apiVersion/bm/yard/goals/baiter-start` | none | `{ token }` | Issues a one-use token for a Wild Monster Baiter practice run, kept in Redis for 15 minutes (`goals:baiter-run:<userid>`, one per player). The Baiter scene asks for it as a run starts. Refusal: `409 noBaiter` (no finished Baiter, type 19). Main yard only. |
| POST | `/api/:apiVersion/bm/yard/goals/baiter-run` | `token` | `{ baiterRuns }` | Records a finished Baiter run (goal N1 counted these until #226 WP5; it now counts `raidsSurvived`): spends the token (once), at least 5 s after it was issued, with a finished Baiter standing; then `onboarding.counters.baiterRuns + 1`. The run itself is never sent; the scene calls this only when the run really ends (yard flattened, army spent or clock out; not a stop). Refusals: `409 noRun` (no such token for this player, or spent); `409 tooSoon`; `409 noBaiter`. Main yard only. |
| POST | `/api/:apiVersion/bm/yard/guide/advance` | `from` (the step being left) | `{ step }`: the step moved to, or `done` | The guided start (issue #227, `docs/design/tutorial.md` §8.3; `controllers/yard/guideActions.ts`, rules `services/onboarding/guidedStart.ts`). Moves the guide on from a step that grants nothing: `welcome` (`pending` to `active`), `collect`, `raid` (a finished Sniper Tower stands; sets `raidSeen`), `open-map` and `pick-camp` (the camp is open), `attack` and `attack-result` (reads the practice camp's `Maproom` entry: destroyed, it is removed and the step is `home-goals`; not, the step is `attack-result`), `home-goals`, `finish-now`, `protection` (`done`, `protected = max(protected, now + 7 days)`, `tutorialstage` 205). `409 wrongStep { step, asked }` unless `from` is the stored step and one of those; `409 notYet` when its check fails; `409 guideClosed` once the guide is `done`, `skipped` or `legacy`. Refused on an outpost. |
| POST | `/api/:apiVersion/bm/yard/guide/finish` | `id` (building id) | `{ id, t, finished, points, step }` | The free Finish now at `finish-<type>`: only the building recorded in `grants["fund:<type>"]`, only its construction (`cB`), finished through the catch-up's own completion with Shiny 0 (for the level 1 Map Room, the one-off exception to D16). A construction that ran out by itself is recorded without finishing anything (`finished: false`). Records `finish:<type>`; after the Flinger it also opens the practice camp (`camp.state` `open`, a fresh `tribedata` entry `"1"`). `409 wrongStep`, `409 alreadyGranted`, `409 notGuideBuilding { id }`, `409 guideClosed`. Refused on an outpost. |
| POST | `/api/:apiVersion/bm/yard/guide/army` | none | `{ added, housed, retry, step }` | Housed Pokeys (`C1`) topped up to 15, never above, one entry in `grants.army`. At `pokeys` it is Bob's gift (once; step `build-maproom`); at `attack-result` with the camp not destroyed it is the free retry: the camp's health, `destroyed` and `damage` reset (its `looted` kept) and the step goes back to `pick-camp`. `409 alreadyGranted`, `409 notYet` (the camp was beaten), `409 wrongStep`, `409 guideClosed`. Refused on an outpost. |
| POST | `/api/:apiVersion/bm/yard/guide/skip` | none | `{ state: "skipped" }` | Ends the guide for good while `pending` or `active`: `skipped`, `tutorialstage` 205, `protected = max(protected, now + 7 days)`, the practice camp removed if open. Anything already granted stays. `409 guideClosed` after. Refused on an outpost. |
| POST | `/api/:apiVersion/bm/yard/achievements/state` | none | `{ achievements: [{ id, name, description, shiny, status: "locked" \| "earned", at?, progress: { value, target, parts?: [{ label, value, target }] } }], earned, total, shinyEarned, fresh: [{ id, name, shiny, backfill? }] }` — every available entry in Flash's order (16 today); `at` (unix seconds) on an earned one; `progress.value` is capped at `target` and reads full once earned; entries 4 and 5 (champions) count the champions met and list them in `parts` (Gorgo, Drull, Fomor); `fresh` is the paid unlocks not yet shown | The achievements screen (issue #204, `docs/design/achievements.md` §9.1; `controllers/yard/achievementsActions.ts`, `services/achievements/view.ts`). Built after the wrapper has evaluated the record, so a save never worked out answers with its backfill. While `ACHIEVEMENT_REWARDS` is off (the default) an unlock is stored owed (`unpaid`): it reads `locked`, counts towards neither `earned` nor `shinyEarned`, and is not in `fresh`. Works on an outpost (`baseid`): the record is the account's, on the main row. Not a real action (`services/user/realActions.ts`). |
| POST | `/api/:apiVersion/bm/yard/achievements/seen` | `ids` (JSON array of achievement numbers, at most 64) | `{ seen: number[] }` — the ids it marked | The client showed these unlocks' pop-ups: each paid, unseen unlock named is marked `seen`, so no later answer carries it. An id not earned, already seen or still owed is ignored. Refusal: `400` (`ids` missing or not a list of positive whole numbers). Works on an outpost. Not a real action. |
| POST | `/api/:apiVersion/bm/yard/siege/lab/start` | `weapon` (`decoy`, `vacuum` or `jars`), optional `topUp` (Shiny) | `{ site, weapon, building, endsAt, cost: { r1..r4 }, credits, siege, purse }` | Inferno WP 6.3. Researches a siege weapon's next level, 1 to 10, in the Siege Lab (134; Flash's Chaos Lab, `com/monsters/siege/SiegeLab.as`, `SiegeBuildingPopup.as:467-512`). Paid from the main yard's **Inferno purse** (`iresources`), not the surface pool: every resource must be held at the unrounded cost, and the floored cost is taken (`BASE.Charge`). The Lab's entry gets `unlockingWeapons = { [weapon]: endsAt }` (unix seconds). One weapon at a time. Every siege answer carries `siege` (all three weapons, `{ level, quantity }`) and `purse` (`r1..r4` and `caps`). Refusals, in order: `400 badRequest` (not a weapon); `409 noSiegeLab` (none, or still being built), `409 busy { id }` (upgrading or fortifying), `409 damaged { id }` (under half health); `409 labBusy { weapon }` (this weapon), `409 maxLevel { weapon, level }`, `409 labBusy { weapon }` (another weapon), `409 labLevel { have, need }` (level N needs a level N Lab). Short of a resource: `409 capacity { need, caps }` when a cap is below the cost (`msg_morepodsunlock`), else `409 shortfall { shortfall, topUp }`; sending that `topUp` buys the shortfall for `ceil(sqrt(sum / 2)^0.75)` Shiny (`BRAU`) and the short resources end at 0. Flash's own top-up filled every resource to its cap (a NaN); the server buys only the shortfall. Completion is the catch-up's (`completed` kind `siege`, `t: 134`, `detail: { building, level, quantity }`); a job is paused over any window its building spends destroyed (0 health, not repairing), as Flash ticks it only `if (!_destroyed)`. While it researches the Lab cannot be upgraded or recycled (`409 siegeBusy { hold, weapon }`, `hold` `unlocking` or `upgrading`). Main yard only. |
| POST | `/api/:apiVersion/bm/yard/siege/lab/cancel` | none | `{ site, weapon, refund: { r1..r4 }, siege, purse }` — what actually came back after the caps | Cancels the research (`CancelUpgradingWeapon`): the job removed, the cost at the weapon's current level funded back floored, up to each `rNmax`, never lowering a resource already over its cap (`BASE.Fund`). Shiny paid for a shortfall is not returned. `409 notBusy` (including a job the request's own catch-up just finished). |
| POST | `/api/:apiVersion/bm/yard/siege/lab/finish` | none | `{ site, weapon, credits, siege, purse }` | Finishes the research now for `timeCost(endsAt − now)` Shiny (free at ≤ 300 s, `getInstantUpgradeCost`), as the catch-up's completion. `409 notBusy`, then `shinyLocked`/`credits`. |
| POST | `/api/:apiVersion/bm/yard/siege/lab/instant` | `weapon` | `{ site, weapon, credits, siege, purse }` | Researches the next level at once for `GetInstantBuyCost(cost)` = `timeCost(time) + ceil(sqrt((r1 + r2 + r3 + r4) / 2)^0.75)` Shiny and **no resources** (`IBSW`, `STORE.as:155-185`); the Lab is not taken. The `start` refusals except the resources (so not while the Lab researches), then `shinyLocked`/`credits`. Decoy level 1: 80 + 63 = 143. |
| POST | `/api/:apiVersion/bm/yard/siege/factory/start` | `weapon`, optional `topUp` | as `siege/lab/start` | Makes one weapon of a researched type at its level in the Siege Factory (133; `SiegeFactory.as`, `SiegeBuildingPopup.as:514-551`), at its `buildCosts`, paid as `siege/lab/start`. Done, the weapon's `quantity` is 1 until an attack uses it. The Factory makes or holds one weapon at a time across all three. Refusals: `400 badRequest`; `409 noSiegeFactory`, `409 busy { id }`, `409 damaged { id }`; `409 locked { weapon }` (level 0), `409 factoryBusy { weapon }` (this one being made), `409 holding { weapon }` (this one made), `409 factoryBusy { weapon }` (another being made), `409 holding { weapon }` (another made and unused, `msg_oneweapon`); then `capacity`/`shortfall` as the Lab. Completion `completed` kind `siege`, `t: 133`. While it makes or holds a weapon the Factory cannot be upgraded or recycled (`409 siegeBusy { hold, weapon }`, `hold` `building` or `holding`). |
| POST | `/api/:apiVersion/bm/yard/siege/factory/cancel` | none | as `siege/lab/cancel` | Cancels the weapon being made, its build cost back as `siege/lab/cancel`. `409 notBusy`. |
| POST | `/api/:apiVersion/bm/yard/siege/factory/finish` | none | as `siege/lab/finish` | Finishes the weapon now for `timeCost(endsAt − now)` Shiny. `409 notBusy`, then `shinyLocked`/`credits`. |
| POST | `/api/:apiVersion/bm/yard/siege/factory/instant` | `weapon` | as `siege/lab/instant` | Makes one weapon at once for `GetInstantBuyCost(build cost)` Shiny, no resources. The `start` refusals except the resources, then `shinyLocked`/`credits`. |

**Shiny prices** are all worked out on the server by `services/yard/shiny.ts`, never taken from
the client (`docs/design/yard-buildings.md` §2.6). `timeCost(t)` is the original
`STORE.GetTimeCost` (`client/scripts/STORE.as:162-171`): `min(ceil(t × 20 / 3600), int(sqrt(t × 0.8)))`,
free at ≤ 300 s (the hatchery, Lab and healing variants pay for every second). Examples: 1 h → 20,
24 h → 262. Shiny is never refunded, and a spend never takes the balance below 0 (`409 credits`).

**The owner's `/base/load`.** A `build` load of the caller's own main yard runs the same locked
catch-up and writes it before answering (skipped while the yard is under attack, which the load
already refuses). So a plain yard load now writes the save row: `savetime` always (it moves to
now), plus `buildingdata` when a countdown ran, `points` when one completed, `flinger`/`catapult`
when they were stale, and `storedata` when a buff expired (MikroORM writes only the columns that
changed, plus the `lastupdateAt` timestamp). Any owner load of any base also re-derives
`flinger`/`catapult`. The three Yard Planner write routes re-derive them too.

That load's answer carries `completed`: the jobs its catch-up finished, oldest first, in exactly
the shape of a yard action's `completed` above (`[]` when nothing finished, or when the catch-up
was skipped because the yard is under attack). Because the load wrote them, the client's first
`POST /bm/yard/state` finds nothing new, so this list is the only record of what finished while
the player was away; the web client shows it as one "While you were away: …" notice (issue #135).
The owner's **main** yard load also appends, after the jobs, any unshown **outpost notices**
(outposts WP8, #187): `{ kind: "outpostAttacked" | "outpostTaken", id: <outpost baseid>, t: null,
at, detail: { text, x, y } }`, where `text` is the whole sentence ("Bramble attacked your outpost
at (243, 206). It was left 63% damaged. 1,234 Twigs were looted."; when a fallen Housing cost
the outpost housed monsters, "It was left 63% damaged. 1,234 Twigs were looted, and 4 housed
monsters were lost.", issue #160). They are mailbox messages
(below) handed back once and marked read as they are (`services/maproom/v2/outpostNotices.ts`).
Any such load counts, including the map screen's (it loads the own yard to find the home cell), so
the client keeps each list until the yard screen shows it.
A `build` load of one of the caller's own Map Room 2 outposts does the same for the outpost
(outposts WP3, issue #184): the main row locked first, then the outpost's, its catch-up written,
the core placed when it is empty, and `completed` sent; it is skipped (and the row answered as it
is) while either yard is under attack or when the outpost is not listed in the main yard's
`outposts`. No other load (another mode, somebody else's base, Inferno) sends `completed`.

**Outpost income (autobank, outposts WP4, issue #185).** A Map Room 2 player's outposts pay into
the main pool on the server (`services/maproom/v2/autobank.ts`, Flash's
`AutoBankManager.as`): per outpost, per 10 s tick, `max(int(produce[l − 1] × 125 / h), 1)` summed
over its harvesters (types 1-4) with health above 0, `h` the cell's `terrainHeight` (100 when
missing), an upgrading harvester at its next level, one under construction at 1. Every whole tick
since `buildingresources.t` is paid, at most two days' worth, doubled up to the end of the main
yard's Production Overdrive (`POD`), credited under the main storage cap (overflow lost), plus
`ceil(0.375 × credited)` points; `t` moves to the end of the last tick paid and the column is
rewritten as `{ t, b<baseid>: { r1..r4 } }` for the current outposts. No `t` on record pays nothing
and starts the clock. It runs under the main row's lock in the owner's build load (main yard or
outpost), in every yard action before `run` (so `state` pays), and in an attack load before the
loot snapshot (see the attack section); nothing is added to `completed`.

### Misc

| Method | Path | Middleware | Description |
|---|---|---|---|
| GET | `/connection` | none | Heartbeat: `200`, no body. Polled by every connected client roughly every 30 seconds — treat a failure here as "server unreachable," not a game-logic error. |

---

## 3. Data models

All entities are in `server/src/database/models/`, decorated with MikroORM's
`@Entity`/`@Property`. Fields marked `@FrontendKey` in the source are the ones actually
returned to clients via `FilterFrontendKeys()` (used for `User` in auth responses and `Save`
in base load/save responses) — fields without that decorator exist in Postgres but are never
sent over the wire as-is.

### `User` (table `user`)

| Field | Type | Frontend? | Meaning |
|---|---|---|---|
| `userid` | number, PK, autoincrement | yes | Account id. |
| `save` | one-to-one → `Save`, nullable | — | The account's main-yard save. |
| `infernosave` | one-to-one → `Save`, nullable | — | The account's Inferno-yard save. |
| `username` | string, unique | yes | Display name. |
| `username_changed_at` | Date, nullable | yes | Drives the 6-month rename cooldown. |
| `terms_accepted_at` | Date, nullable | — | When the player agreed to the Terms and Privacy Policy and confirmed they are 16+, on the web sign-up form (`termsAccepted` on register, issue #213). Null for older accounts and clients that do not send it. Migration `20261001_AddTermsAcceptedAtToUser`. |
| `sandbox_start` | boolean, default false | — | The player ticked the dev-only "Start with the test yard (dev)" box at sign-up (`sandboxStart` on register, issue #217). Read once, when the first main yard is built (`getDefaultBaseData`): true and `DEV_SANDBOX` on gives the maxed sandbox yard (`utils/sandbox/overworldYard.ts`), anything else the normal starter base. Never true on a production server. Migration `20261001_AddSandboxStartToUser`. |
| `banned` | boolean, default false | — | Blocks login and `verifyUserAuth`. |
| `shiny_locked` | boolean, default false | — | No-shiny mode toggle (`/player/settings`). |
| `email` | string, unique | yes | Login identity. |
| `password` | string | — | bcrypt hash. |
| `discord_verified` | boolean, default false | — | Gates login in `ENV=production` when `REQUIRE_DISCORD_VERIFICATION=true`. |
| `discord_id` | string, nullable, indexed | — | Linked Discord account id; used for the "≥7 days old" age check. |
| `discord_tag` | string, nullable | — | Cached Discord tag, shown on leaderboards. |
| `discord_avatar_checked_at` | Date, nullable | — | Throttles avatar refresh. |
| `last_name` | string, default "" | yes | Never set by any writer reviewed (no registration/settings field for it) but read by `/player/getmessagetargets`, which includes it alongside `username`/`pic_square` for each mail target — likely a Facebook-era display-name field the client can still render if populated by other means (e.g. a migration from the original game). |
| `resetToken` | string, default "" | — | Current password-reset JWT (single-use). |
| `pic_square` | string, nullable | yes | Avatar: a picked critter's web-client path (`/avatars/<id>.webp`, set by `/player/avatar`, issue #175), or the older placeholder / Discord avatar URL. |
| `timeplayed` | number, default 0 | yes | Cumulative play time. |
| `stats` | jsonb, nullable | yes | Opaque per-account stats blob (also used for WMI wave progress — see `invasionUtils.ts`). |
| `friendcount` / `sessioncount` / `addtime` / `sendgift` / `sendinvite` | number | yes | Legacy Flash/Facebook social counters; mostly unused server-side beyond being echoed back. |
| `bookmarks` | jsonb, nullable | yes | Map bookmark list (`/player/savebookmarks`). |
| `blockedUsers` | jsonb, `number[]` | — | Userids the account has blocked (via `reportmessagethread` or block UI). |
| `alliance_id` | number, nullable, indexed | — | Current alliance, if any. |
| `alliance_role` | string (`AllianceRole`), nullable | — | `"leader"` or `"member"`. |

### `Save` (table `save`) — the base/yard record

This is the largest entity and represents **one yard** (main base, Inferno base, MR2/MR3
outpost, or a materialized wild-monster/tribe cell) — `type` (`BaseType`: `main`, `outpost`,
`tribe`, `inferno`, `iwm`, plus transient `random`/`get`/`set` values used only as request
discriminators) distinguishes which. Almost every field is `@FrontendKey` (sent to clients via
`mapSaveData`/`buildSaveData`); a handful of scalars are the row's own bookkeeping.

Key relations: `cell` (one-to-one → `WorldMapCell`, for MR2/MR3 — absent for MR1/Inferno
saves), `userid`/`saveuserid` (owning `User.userid` — `userid` is the *base's* nominal owner,
`saveuserid` is who it's billed/credited to; they differ for the special-case tribe/outpost
rows). Identifying fields: `basesaveid` (PK), `baseid` (string, the map-visible id used in
most other endpoints), `homebaseid` (numeric form of the owner's main `baseid`), `worldid`
(the `World.uuid` this yard belongs to, MR2/MR3 only), `wmid` (an `EnumYardType` value for
MR3 structures: outpost/resource/stronghold/fortification).

Scalar gameplay fields (selected — see the full list in `save.model.ts`): `credits` (shiny;
DB-constrained ≥0), `points`/`basevalue` (strings; combined by `calculateEmpirePoints`/
`calculateBaseLevel` into a level via `game-data/stats/experiencePoints.ts`'s 56-entry XP
table), `level`, `damage`, `destroyed`, `locked`, `protected` (unix timestamp until which the
base cannot be attacked), `cantmovetill` (migration cooldown), `attackid` (nonzero while under
active attack — a random 1–99999 id minted per attack), `mapversion` (`MapRoomVersion`),
`mr2upgraded` (bool, unlocks/keeps MR2 access independent of current `mapversion`),
`champion` (`ChampionData[]`: `{t, hp, l, ft, fd, fb, pl, status, nm?}` — champion type,
health, evolution level, feed time/count, food-bonus level, power level, status
0=active/1=frozen/2=juiced, optional name).

JSON blob columns (`jsonb`, mostly typed `JsonObject = Record<string, any>` at the DB layer —
their internal shape is defined by convention between client and specific handlers, not by
the DB schema):

| Column | Confirmed shape / contents |
|---|---|
| `resources`, `iresources` | `{ r1, r2, r3, r4, r1max, r2max, r3max, r4max }` — the four resource pools + their capacities. `iresources` is the Inferno-side pool. |
| `buildingdata` | `Record<buildingId, { x, y, t (type), id, l? (level), fort?, cB?/cU?/cF? (countdown build/upgrade/fortify), cL? (length in seconds of the running build or upgrade as it was started, after Sharper Tools: written with `cU` by `bm/yard/upgrade` and Apply, left alone by the catch-up and by speed-ups, removed when the job finishes or is cancelled; absent on jobs started before #136 and on any job not started by the server, where a client falls back to the cost table's time), hp? (only present when damaged), rE? (repairing flag), prefab? }>` — every building on the yard. |
| `buildinghealthdata` | `Record<buildingId, number>` — current HP, only for buildings below full health (or `0` for a fired trap). |
| `firedtraps` | `{ t, X, Y, at, id }[]`: the **used traps** (Beta 13), traps that went off and stand on their spot until armed again, newest last, at most 200. `buildingDataHandler.ts` moves a trap here from `buildingdata` as it fires, with its building id; `/yard/traps/arm` moves it back. Kept out of `buildingdata` so no battle, replay or visitor ever meets one; the owner's own rules (limit, placement, ids, move, recycle, layouts) add them through `withUsedTraps` (`services/yardplanner/firedTraps.ts`). Every catch-up drops entries the yard has no place for (covered, doubled, past the limit: newest stay) and gives an id to older entries without one. Not in `Save.saveKeys`, so a client cannot write it; sent only to the owner, on `/base/load` and in every yard answer. |
| `buildingkeydata` | Initialized to `{}` in every scaffolded base template (all MR2/MR3/Inferno tribe/outpost templates and the dev sandbox yards) and on the `Save` entity default; no code path in the server was found that ever writes a non-empty value or reads this field back. Effectively a dead/reserved column server-side today — a new client should not expect meaningful data here, but should still round-trip whatever it receives since `baseSave.ts`'s default JSON-parse-and-assign would persist a non-empty value the client sends. |
| `academy` | `Record<monsterKey, { level }>`, level clamped 0–6 by the server. |
| `storedata` | `Record<itemKey, { q (quantity owned/active), e? (expiry unix time, for duration-limited items) }>` — active/owned store purchases. |
| `attacks` | `AttackDetails[]`: `{ fbid, name, pic_square?, friend, count, starttime, seen }` — recent-attackers list shown on the base (capped to the last 2 entries once it exceeds 3). |
| `outposts` | `[x, y, baseid][]` tuples — every MR2 outpost the player owns. |
| `homebase` | `[x, y]` (as strings) — the player's home cell coordinates. |
| `wmstatus` | `number[][]` — per-tribe status tuples (tribe id first element) for MR1 wild-monster tribes the player has interacted with. |
| `champion` | see above. |
| `onboarding` | The new-player tutorial's record (issue #227, `services/onboarding/state.ts`, `docs/design/tutorial.md` §8): `{ v: 1, guide: { state, step?, startedAt?, endedAt? }, grants: { "fund:<type>": { r1..r4, id, at }, "finish:<type>": { id, at }, army: [{ added, at }] }, raidSeen?, camp: { state, openedAt?, removedAt? }, goals: { [id]: { done?, claimed?: number \| "baseline" } }, goalsBaseline?: "pending" \| number, counters: { mushrooms, goldMushrooms, bestBank, juiced, baiterRuns, raidsSurvived, tribes: { legionnaire, kozu, abunakki, dreadnaut } }, tips: { [screen]: unixSeconds } }`. Main saves only; `NULL` reads as `legacy`. **Server-only**: not a `@FrontendKey` and in neither `saveKeys` nor `attackSaveKeys`, so no load sends it as stored (the owner gets the summary above) and `/base/save` can never write it. Migration `20261002_AddOnboardingToSave` gives every existing main save `{"v":1,"guide":{"state":"legacy"},"raidSeen":1,"goalsBaseline":"pending"}`; a new main save starts `{"v":1,"guide":{"state":"pending"}}` while `GUIDED_START` is on (default: on everywhere but production). Yard routes, each owned by one tutorial package: `guide/advance`, `guide/finish`, `guide/army`, `guide/skip` (`controllers/yard/guide.ts`, see "Yard actions"; the guide's paid build is `/bm/yard/build` itself), `goals/state`, `goals/claim` and the Baiter-run record (`goals.ts`), `tips/seen` (`tips.ts`); see the design doc §8.3. |
| `quests`, `player`, `krallen`, `siege`, `rewards`, `researchdata`, `lockerdata`, `events`, `inventory`, `monsterbaiter`, `loot`, `attackloot`, `lootreport`, `attackersiege`, `buildingresources`, `mushrooms`, `frontpage`, `effects`, `achieved`, `gifts`, `sentinvites`, `sentgifts`, `fbpromos`, `updates`, `stats`, `aiattacks`, `monsters`, `coords`, `savetemplate` | Opaque JSON, format owned by the Flash client / specific handlers; not exhaustively typed server-side (`JsonObject`). Confirmed specific uses: `rewards` holds unlockable-event flags keyed by reward id (see `getDefaultBaseData.ts`); `buildingresources` holds a `t` (last auto-bank timestamp) plus per-outpost `b{baseid}` rates; on Map Room 2 it is the server's alone (`services/maproom/v2/autobank.ts`: `t` is when outpost income was paid up to, each `b{baseid}` is `{r1..r4}` per 10 s tick) and Map Room 3 uses only `t`; `savetemplate` is the yard-planner template array (`/bm/yardplanner/*`); `monsters` is the owned-monster roster (shape branches by MR2 vs MR3 in `monsterUpdateHandler.ts`), and its MR2 `housed` counts are the one part of it the server reads rather than stores blindly — `/worldmapv2/transferassets` validates them against the other yard's and against derived housing capacity (see "Monster transfer rules" above), while `space`, `h`, `hid`, `hstage` and `hcc` stay opaque. Everything else in this row is passed through opaquely by the server (read, stored, and echoed back without validation) — a new client must reproduce the Flash client's exact shape for whichever of these it needs to write to, since the server does not document or enforce one. |

`Save.saveKeys` / `Save.attackSaveKeys` (static arrays on the entity) enumerate exactly which
of the above the save endpoint will accept from the client in which context — see the Base
Save table above.

When `ECONOMY_SAVE_VALIDATION=reject`, `resources.r1max..r4max` and `basevalue` on a `main`/
`outpost` owner save are computed server-side by the economy audit rather than stored as the
client sent them — see "Economy save validation" under Base / Yard.

### `World` (table `world`)

`uuid` (PK), `name`, `playerCount`, `map_version` (2 or 3 — which grid system this world
uses), `createdAt`/`lastupdateAt`. One-to-many → `WorldMapCell` (orphan-removed with the
world).

### `WorldMapCell` (table `world_map_cell`)

`cellid` (PK), `baseid` (indexed), `map_version`, `uid` (owner's userid, indexed), `x`/`y`,
`base_type` (`MapRoomCell` for MR2 / `EnumYardType` for MR3), `terrainHeight`, `destroyed_at`
(nullable — set when an MR3 tribe cell is destroyed and pending regen). Many-to-one → `World`.
One-to-one → `Save` (`mappedBy: "cell"`) — the occupant, if any.

### `Maproom` / `InfernoMaproom` (tables `maproom` / `maproom_inferno`)

Identical shape, one per user (`userid` PK), for MR1 overworld vs. Inferno respectively:
`tribedata` (`TribeData[]`: `{baseid, tribeHealthData: Record<buildingId, hp>, monsters?,
destroyed?, destroyedAt?}` — per-tribe combat state), `neighbors` (`NeighbourData[]` — the
cached opponent-matchmaking list returned by `/bm/neighbours/get`, see its many optional
fields in `types/NeighbourData.ts`), `neighborsLastCalculated`.

### `Alliance` (table `alliance`)

`id` (PK), `name`, `image` (icon index 1–41), `description`, `leader_userid` (indexed),
`leader_name` (denormalized, kept in sync by `renameUser`), `world_id`, `map_version`,
`created_at`. One-to-one → `AllianceStats` (a DB view, not a stored column).

### `AllianceStats` (view `alliance_stats`, `alliancestats.view.ts`)

Computed, not stored: `member_count`, `empire_points` (sum of every member's main-save
`points+basevalue`), `world_rank`, `global_rank` (both via SQL `rank()` window functions,
partitioned by `world_id` and `map_version` respectively).

### `AllianceInvite` (table `alliance_invite`)

`id` (PK), `alliance_id`, `user_id`, `type` (`AllianceInviteType`: `invite` — leader invited a
player — or `request` — player asked to join), `status` (`AllianceInviteStatus`: `pending` →
`accepted`/`declined`), `created_at`/`updated_at`. Indexed by `(alliance_id, status)` and
`(user_id, status)`.

### `AllianceMessage` (table `alliance_message`)

`id` (PK, bigint), `alliance_id`, `author` (→ `User`), `targetAlliance` (→ `Alliance`,
nullable — set for relationship-change events), `messageType` (`AllianceMessageType`:
`message`, `joined`, `left`, `kicked`, `promoted`, `created`, `relationship`,
`powerup_activated`, `powerup_purchase`), `body`, `created_at`. This is the alliance chat
feed / activity log combined into one table.

### `AlliancePowerup` (table `alliance_powerup`, composite PK `[alliance_id, powerup]`)

`powerup` (`AlliancePowerupType`: `ap_armament`, `ap_conquest`, `ap_declarewar` — values chosen
to match the Flash client's `POWERUPS.as` keys exactly), `active` (bool), `end_time` (unix —
either "runs until" while active, or "ready again at" while recharging), `updated_at`. Rules
(run time, recharge time, hourly Shiny cost) live in code, not the DB —
`config/AllianceConfig.ts`'s `POWERUP_RULES`.

### `AllianceRelationship` (table `alliance_relationship`, composite PK on both alliance FKs)

`alliance`/`targetAlliance` (→ `Alliance`, both primary), `relationship` (`AllianceStance`:
`-1` hostile, `0` neutral, `1` friendly), `updated_at`.

### `ApiConsumer` (table `api_consumer`)

`id`, `name`, `key_prefix` (shown when listing keys), `key_hash` (unique — the actual secret is
never stored), `created_at`, `last_used_at`, `revoked_at`. Backs `verifyApiConsumer`.

### `AttackLogs` (table `attack_logs`)

`id`, `attacker_userid`/`attacker_username`/`attacker_pic_square`,
`defender_userid`/`defender_username`/`defender_pic_square`, `type`, `x`/`y` (nullable),
`loot` (jsonb), `attackreport` (jsonb), `attacktime`. Indexed on `(attacker_userid,
attacktime)` and `(defender_userid, attacktime)` for the two `/attacklogs` filter modes.

### `InfernoProgress` (table `inferno_progress`, PK `userid`)

`emergence_level` (0-5), `emergence_last_at`, `descent_destroyed` / `descent_best` (jsonb arrays,
13 yards: 1 once beaten / best damage 0-100), `descent_yards` (jsonb `{ "201": { health, looted } }`:
what an unbeaten Descent yard kept from its last attack; migration
`20261026_AddDescentYardsToInfernoProgress`), `descent_passed_at`, `inferno_baseid`,
`korath_unlocked_at`, `korath_notice_at`, `popups_seen` (jsonb `{ key: unix seconds }`),
`created_at`, `updated_at`. One row per player, made the first time something is written; no row
reads as nothing done. Server-only (`services/inferno/infernoProgress.ts`); the foreign key to
`user` cascades. Migration `20261025_CreateInfernoProgressTable`.

### `JobRun` (table `job_run`, composite PK `[job, period]`)

`ran_at`. A generic "has scheduled job X already run for period Y" marker, used by
cron-style scripts (e.g. `scripts/monthly-shiny.ts`) to avoid double-running.

### `Message` (table `message`)

`id` (uuid PK), `messageid`/`unread`/`messagecount` (all `persist: false` — computed at read
time, never stored), `threadid` (indexed), `updatetime`, `userid`, `targetid`, `messagetype`
(a `MessageType` string), `userUnread`/`targetUnread` (the two participants' independent
unread flags), `message` (≤580 chars), `subject`, `reportid` (default `"0"`, legacy — see
Mail table, never actually set to anything else in the code reviewed), `truceid`/`trucestate`
(nullable, set when `messagetype` is a truce message), `migratestate` (nullable; on a
`migraterequest`, where the invitation to move stands, #205), `hostpayment`/`hostprice` (nullable; what
an invitation's sender agreed to pay, `hostprice` never sent to the page), `coords` (nullable `number[]`; a
notice's cell, or an invitation's outpost), `worldid`/`baseid` (nullable; an invitation's
outpost), `createdAt`.
`selectUnread(userid)` picks `userUnread` or `targetUnread` depending on which side `userid`
is.

### `Thread` (table `thread`)

`id` (uuid PK), `threadid` (unique, numeric, what routes actually key on), `userid`,
`targetid`, `lastMessage` (one-to-one → `Message`), `messagecount`, `truce_id` (nullable),
`trucestate` (`TruceStatus`, nullable), `createdAt`. Indexed `(userid, threadid)` and
`(targetid, threadid)`.

### `Truce` (table `truce`)

`id`, `initiator_userid`, `recipient_userid`, `status` (`TruceStatus`: `requested` → `accepted`
| `rejected`), `expires_at` (unix, nullable — set on accept, 7 days out since #203, 14 before), `created_at`.
Indexed `(initiator_userid, status)` and `(recipient_userid, status)` (duplicate-truce checks
scan both). A `rejected` row's `expires_at` is when its initiator may ask the same recipient again, 2 days after the rejection (#203); the recipient may ask at once. A `requested` row lapses 7 days after `created_at` (#203): it can no longer be
answered and no longer blocks a new request. Nothing rewrites the row; every reader applies
the lapse (`services/mail/truceRules.ts`). An accepted, unexpired truce refuses the attack
load both ways on every base of the pair (`truceActiveErr`, `baseModeAttack.ts`), and the
Map Room 2 cells carry its expiry as `t`.

### `Report` (table `report`)

`userid` (PK), `username` (unique), `discord_tag`, `report` (jsonb — accumulated report
detail), `banReason` (jsonb), `violations`, `attackViolations`, `createdAt`/`lastupdateAt`.
**Not** written by `/player/reportmessagethread` (which only touches `User.blockedUsers`) —
this table's writer is elsewhere (anti-cheat / moderation tooling), outside the files read for
this document.

---

## 4. Chat

WebSocket chat is a **separate service** from the HTTP API: same Bun process, different TCP
port, plain JSON-over-WebSocket protocol (no library — raw `Bun.serve({ websocket })`).

### Discovery & handshake

A client never derives the chat host itself — it comes from an HTTP base-load/base-save
response:

```
chatservers: [process.env.CHAT_WS_HOST]           // always present
chatenabled: 1, chattoken, chatchannel             // only when the caller owns the base
```

- `chattoken` is minted by `getOrCreateChatToken(userId)` (`chat/chatChannels.ts`): a
  `crypto.randomUUID()` stored in Redis at `chat-token:{userId}` with a **24-hour TTL**,
  reused (not rotated) on repeated calls while still valid.
- `chatchannel` is `getChatChannel(mapversion)` → one of `chat:mr1-global` / `chat:mr2-global`
  / `chat:mr3-global` (`config/ChatConfig.ts`'s `CHANNELS`), or `chat:inferno-global` for
  Inferno.
- The WebSocket upgrade itself requires no headers/query params — any request is upgraded.
  Authentication happens over the wire: the client's **first message** must be
  `{ type: "auth", userId, token }` (using `chattoken`/the account's `userid`); every other
  message type is rejected with `{ type: "error", code: "not_authenticated" }` until auth
  succeeds. After `auth_ok`, the client sends `{ type: "join", channel: chatchannel }` (the
  exact string handed out over HTTP) to enter global chat, or `{ type: "join", channel:
  "alliance" }` (a fixed alias — the server resolves it to the caller's real alliance
  channel server-side; a client cannot join another alliance's channel by guessing an id).

### Wire protocol (`chat/chatProtocol.ts`)

Client → server (`ClientMessageType`): `auth {userId, token}`, `join {channel}`,
`say {channel, message}`, `leave {channel}`, `getignore {}`, `ignore {targetId}`,
`unignore {targetId}`, `pin {channel, id}` and `unpin {channel, id}` (the Alliance room only, below), `updatename {}` (accepted but a no-op — display names are
server-computed, not client-settable), `ping {}` (also currently a no-op, no pong reply).

Server → client (`ServerMessageType`): `auth_ok {userId, displayName}`,
`auth_fail {reason: "invalid_token" | "user_not_found"}`,
`joined {channel, history: HistoryEntry[]}` (the Alliance room adds `pinned: {rev, pin}` and `mayPin`),
`pinned {channel, rev, pin}`, `pin_rights {channel, may}`,
`message {channel, messageType, userId, displayName, picSquare, allianceImage, body, ts}`,
`user_enter {channel, userId, displayName}`, `user_exit {channel, userId}`,
`ignore_list {list: [{target, displayname}]}`,
`error {code: invalid_json | already_authenticated | rate_limited | not_authenticated |
invalid_channel | not_in_channel | server_error}`.

`messageType` on a `message`/`HistoryEntry` reuses `AllianceMessageType` (`message`, `joined`,
`left`, `kicked`, `promoted`, `created`, `relationship`, `powerup_activated`,
`powerup_purchase`) — ordinary chat lines are always `"message"`; the other values are
alliance-feed "shouts" delivered through the same channel and envelope, distinguishable only
by this field.

### Socket size and login limits (issue #323)

Numbers in `config/SpamLimitConfig.ts` (`CHAT_SOCKET_LIMITS`). A message over **4 KB** closes
the connection (Bun's `maxPayloadLength`, close code 1009); before `auth_ok` the cap is
**512 bytes**, also closing with 1009. A connection that has not logged in within **10 s** is
closed with 1008.

### `say` rate limiting and filtering

Enforced per-connection, in-process (not Redis, so it resets per socket, not per account across
chat-server instances): a `say` is rejected with `{ type: "error", code: "rate_limited" }` if
sent less than **500ms** after the connection's previous `say`. The message body is then
truncated to **200 characters** (an emoji or a picture code such as `:catangry:` counts as
two, at most 250 stored, never cut in half: `services/chat/emojiText.ts`) and passed through the `bad-words` npm package's profanity
filter; if filtering leaves nothing (the whole message was blocked words), the message is
**silently dropped** — no `message` is broadcast and no error is sent back, so a client should
not assume every accepted `say` produces a visible chat line. An alliance-channel `say`
(each one a Postgres write) is also capped at **300 an hour per player** (`SPAM_LIMITS.allianceChat`,
counted per account in-process, so reconnecting does not reset it), answered with the same
`rate_limited` error. `join`/`leave`/`ignore`/`unignore` have no rate limit.

### Rooms / channels

Global channel keys are the fixed strings above; alliance channels are
`chat:alliance:{allianceId}` (never accepted as a literal from the client — only reachable via
the `"alliance"` alias, resolved server-side from the caller's DB `alliance_id`). Joining is
idempotent per client; the server subscribes to the underlying Redis pub/sub channel only for
the first local member and unsubscribes when the last one leaves, so message delivery works
across multiple server processes.

### Identity

The socket is anonymous until `auth` succeeds; the server re-checks the token against Redis
(exact string match, not a signature) and loads the user fresh from Postgres (rejecting
banned/missing accounts). Display name is always server-computed as `` `[${level}] ${username}` ``
(level from `calculateBaseLevel`) — never trusted from the client. Only one live connection per
`userId` is allowed; authenticating a second time closes the first socket and evicts it from
its channels.

### History

Global channels: Redis list, capped at the 100 most recent messages, **30-day TTL** refreshed
on every push. Alliance channels: Postgres (`AllianceMessage` table), capped at the 50 most
recent rows per alliance (older rows deleted), durable (no TTL). Delivered automatically in the
`joined` message's `history` field.

### The Alliance room's pinned message (beta 14)

One message at a time, any member's, pinned and unpinned by the Leader and Officers
(`AllianceAction.PIN_MESSAGE`). `chat/chatPins.ts` takes the frames, `services/alliance/alliancePin.ts`
decides under the alliance's lock. `id` is the line's id in the history (`alliance_message.id`; the
room's automatic lines carry none and cannot be pinned). `bym.alliance_pin` keeps a copy of the
words, so the pin outlives the line in the rolling history; it goes when the alliance disbands,
when its author is banned or their account deleted, and stays when its author or pinner leaves.
A change is published to the room as `pinned`; `rev` goes up with each, and a client keeps the
higher. An unpin names the pin it takes off, so it never removes a newer one. A refusal is
`{ type: "error", code: "pin_refused", reason: "rights" | "gone" | "tooFast" | "muted" }`; pins and
unpins share a limit of 30 an hour per player (`SPAM_LIMITS.alliancePin`). A pin by someone the
viewer has ignored is hidden by the client, as their lines are. `pin_rights` follows a rank change.

### Ignore list

Redis set per user (`chat-ignore:{userId}`) of ignored target userids, managed by
`getignore`/`ignore`/`unignore`. **Not enforced server-side** on message delivery — the server
only ever reads/writes the set on explicit request; a client must filter incoming messages
against its own `ignore_list` itself.

### Shouts

Alliance join/leave/kick/promote/create and power-up events are persisted as `AllianceMessage`
rows and simultaneously published live to the alliance's channel using the ordinary `message`
envelope (distinguished only by `messageType`), so a connected client sees them in real time
without a page reload.

### Transport / process layout

`chat/chatServer.ts` (started by `server.ts`'s `startChatServer()`, before the HTTP app starts
listening) runs, in the same Bun process: (1) a legacy Flash **socket-policy** TCP server on
port `843` (answers `<policy-file-request/>` for the SWF client's cross-domain-socket
handshake); (2) the actual chat WebSocket listener on `process.env.CHAT_WS_PORT`
(`idleTimeout: 120`s). Cross-process fan-out uses a dedicated Redis pub/sub connection
(`chat/chatTransport.ts`); in-memory state (`chat/chatState.ts`) tracks only which userIds are
connected to which channels on *this* process and is lost on restart (clients must
reconnect/re-auth/re-join — history and the ignore list survive in Redis/Postgres). A small
control channel (`chat/chatControl.ts`, `chat:control`) lets the HTTP/API process tell the
chat process to force-evict a user from their alliance channel the moment they're kicked —
currently the only cross-process moderation command implemented.

---

## 5. Game data

`server/src/game-data/` holds two categories of data: things served to the client verbatim
over the API, and internal tables the server uses to validate or generate content, which the
client is expected to already know (from its own compiled assets).

| File / group | Holds | Used by | Served to client? |
|---|---|---|---|
| `flags.ts` | ~70 feature-flag/config values (`getFlags()`) — platform switches, feature toggles (`maproom`, `maproom2`, `chat`, `krallen`, `subscriptions`, `leaderboard`, …), tuning numbers (`savedelay`, `empire_value_limit`), legacy promo timestamp windows, plus spread-in Wild Monster Invasion phase flags | `baseLoad.ts`, `updateSaved.ts` | **Yes** — the `flags` key in every base load/save/updatesaved response; some fields (`discordOldEnough`, `maproom2`, `mr2upgraded`) are overwritten per-request by the controller. A new client must read this live, not hardcode it. |
| `getDefaultBaseData.ts` | Initial `Save` fields for a brand-new base/Inferno base; the main yard is the starter base, or the maxed sandbox yard when the account has `sandbox_start` and `DEV_SANDBOX` is on (issue #217) | `Save.createMainSave`/`createInfernoSave` | Indirect — shapes the first `/base/load` response for a new account, not returned as its own endpoint. |
| `stats/championStats.ts`, `stats/monsterStats.ts` (+ `mr3MonsterStats`), `stats/experiencePoints.ts`, `stats/monsterKeys.ts` | Full champion/monster balance tables (health/damage/speed/training cost curves per level), the 56-entry level→XP threshold table, and plain id-list enumerations | `services/maproom/validateAttack.ts` (anti-cheat: compares client-submitted attack stats against these authoritative values), `calculateBaseLevel.ts`, `infernoModeBuild.ts` | **No.** Never placed in a response body — purely server-side validation/lookup. A new client must source equivalent balance numbers itself (from decompiled client assets) both to render UI and to submit attack payloads the server's anti-cheat will accept. |
| `store/storeItems.ts` | ~153 store item records: `{ t (title), d (description), du (duration seconds, 0=permanent), c (cost per tier, number[]), i (inactive flag), a (active flag) }` | `purchaseHandler.ts`, `services/base/updateCredits.ts`, **and `baseLoad.ts`** | **Yes** — `baseLoad.ts` includes `storeitems: storeItems` verbatim in every `/base/load` response. A new client can and should treat the store catalog as server-authoritative and fetch it live. |
| `store/purchaseKeys.ts` | Classification tables for non-store purchase codes and quest/mushroom shiny-reward amounts | `updateCredits.ts`, `purchaseHandler.ts` | **No.** Internal economy classification only. |
| `tribes/v1/*`, `tribes/v2/*`, `tribes/v3/*` (defenders/resources/strongholds/outposts), `tribes/inferno/molochTribes.ts` | Complete hand-built base layouts (full `buildingdata` etc., in the same shape as a real player `Save`) for every wild-monster tribe/tier, per map-room version | `services/maproom/{v1,v2,v3,inferno}/*TribeSave*.ts`, various load-mode controllers | **Indirectly yes, never as a bulk dump.** Each template is materialized into a real `Save` row and served through the ordinary `/base/load` (or attack) response for that specific cell, exactly like a player base — there is no "get all tribe data" endpoint. A new client does not need to port these large files to get layouts (it can request them per-cell like any base), but still needs its own building-type/level→visual asset mapping either way. |

**Conclusions for a new client:** two things are genuinely authoritative-and-fetchable —
`storeItems` (via `/base/load`'s `storeitems` key) and `flags` (via `flags` in
load/save/updatesaved) — don't hardcode either. Everything under `stats/` (champion/monster
balance numbers, XP thresholds) is validation-only and never transmitted; a new client needs
its own copy of equivalent numbers from the original client's assets, both for UI and because
`validateAttack.ts` will reject an attack payload whose reported stats don't match the
server's copy of these tables. The `tribes/**` templates don't need to be ported at all — they
surface automatically through the normal base-load flow per cell.

---

## 6. Notes for a new client

- **Two sessions per account, not one.** `sessionType` (`"game"` vs `"launcher"`) means a
  browser client should probably identify as `"game"` and can hold its own session
  independent of any existing launcher/website login — but logging in twice with the same
  `sessionType` invalidates the earlier token of that type immediately (no multi-device support
  within one session type).
- **A 200 response can still be a failure.** Because of the `isClientFriendly` inversion in
  `ErrorInterceptor` (see §1 Overview), always check the body's `error` field (and
  `errorDetails.message`) rather than trusting the HTTP status code alone, especially for
  gameplay outcomes like "base under attack," "under protection," "player online," "truce
  active" — these are all forced to HTTP 200.
- **JSON-in-a-string fields are pervasive, not legacy cruft to clean up.** Zod schemas across
  the codebase expect `resources`, `buildingdata`, `champion`, `purchase`, `attackData`,
  `bookmarks`, `monsterupdate`, etc. as JSON **strings**, and that is still the shape every
  controller and service works with. Since issue #28 a client sending `application/json` may
  pass them as native objects and arrays — `middleware/jsonBody.ts` does the stringifying at
  the edge — but nothing downstream of that middleware was changed, so a form-encoded client
  must keep double-encoding them (see §1, "Request body format").
- **Polling, not push, for base state.** `/base/updatesaved` is a client-driven ~30s poll while
  a base screen is open; there is no server-push equivalent for base/resource state (only chat
  is push-based, over its own WebSocket). `GET /connection` is a similar ~30s heartbeat with no
  payload.
- **Two independent "map/build version" concepts.** Don't conflate the `:apiVersion` URL
  segment (a client-build gate, only enforced when `USE_VERSION_MANAGEMENT=enabled`) with a
  player's Map Room version (`mapversion` on `Save`, switched via `setMapVersion`). Also note
  `apiVersion` is only actually attached as middleware on some routes — several routes that
  include `:apiVersion` in their path (e.g. `reset-password`) don't validate it at all, and
  `/base/*` routes don't even have the segment.
- **A Discord link with a 7-day age requirement gates most of the map.** `verifyAccountStatus`
  (or the equivalent manual check) blocks Map Room v2/v3 movement/attack actions until
  `meetsDiscordAgeCheck` is true. A new client needs a UI path for "link Discord and wait" as a
  precondition for full map access, separate from ordinary login.
- **Rate limits are per-route, keyed by user where authenticated and by IP where not**
  (`middleware/rateLimiters.ts`); prefixes matter internally but from a client's perspective
  the practical numbers are: login 30/5 min (prod), register 3/hour, username change 5/hour,
  MR2 `getarea` 120/min, MR3 `getcells` 60/min, alliance search 30/min, alliance invite 20/min,
  alliance join-request 10/min, public leaderboard/world reads 30/min (unauthenticated, by IP),
  debug logging 120/min (by IP). All return `429` with a plain `{ error: "..." }` body (not the
  `ClientSafeError` envelope). Spam limits (issue #323, `config/SpamLimitConfig.ts`
  `SPAM_LIMITS`, per player per hour): mail 30 (`sendmessage` other than a truce request),
  truce requests 20 (`requesttruce` and `sendmessage` `trucerequest` together), thread reports
  20, alliance create/edit 10 together, alliance chat lines 300. The mail ones answer
  `429 { error, message, reason: "rateLimited" }`, `message` being what the web mailbox shows.
- **Flash-specific artifacts to be aware of, not necessarily reproduce:** the socket-policy
  TCP server on port 843 exists purely for the SWF's cross-domain-socket requirement and is
  irrelevant to a web/WebSocket client. `AlliancePowerupType` values (`ap_armament`,
  `ap_conquest`, `ap_declarewar`) are literal strings copied from the Flash client's
  `POWERUPS.as` and must match exactly if any code branches on them. The yard-planner
  endpoints spread an array into a numeric-keyed object rather than returning a JSON array —
  a new client's parser needs to handle that shape, not assume `Array.isArray`. `login`'s
  response embeds several hardcoded protocol-version-looking fields (`version: 128`,
  `mapversion: 2`, `mailversion: 1`, `soundversion: 1`, `languageversion: 8`) that appear to be
  vestigial Flash/AS3 protocol constants rather than meaningful data — the source comment
  itself calls the response incomplete ("TODO: add remaining keys that the client expects").
- **Anti-cheat runs on every base save** (`scripts/anticheat/anticheat.ts`'s `validateSave`,
  invoked from `baseSave.ts` before any field is applied) — not detailed in this document since
  it wasn't in the requested scope, but a new client's save payloads will be checked against it
  the same as the original client's.
