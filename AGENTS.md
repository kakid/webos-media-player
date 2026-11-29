# AGENTS.md

Guidance for AI coding agents working on **Deck**, a poster-wall media browser
for LG webOS TVs (React + TypeScript + Vite). Read [README.md](README.md) for the
product overview and the TV setup; this file covers what you need to change code
safely.

## Commands

Run from the repo root. The folder name contains `&`, which breaks npm's Windows
`.bin` shims and `npx`, so the scripts call tools through `node node_modules/...`.
Keep it that way and never add scripts that rely on `npx` or bare binaries.

| Task | Command |
| --- | --- |
| Install | `npm install` |
| Dev server (http://localhost:5173) | `npm run dev` |
| Unit tests (Vitest) | `npm test` |
| Single test file | `node node_modules/vitest/vitest.mjs run src/sources/jellyfin.test.ts` |
| Type-check (app + node configs) | `npm run typecheck` |
| Production build (type-checks first) | `npm run build` |
| Demo build for GitHub Pages (`dist-demo/`) | `npm run build:demo` |
| Full Pages site: landing page + demo (`_site/`) | `npm run build:site` |
| Launcher icons | `npm run icons` |
| Package / install / launch on TV | `npm run webos:deploy` (needs `ares-*` CLI and a paired TV) |

Before you call a change done, run `npm run typecheck` and `npm test`.
Run `npm run build` too when you touch `vite.config.ts`, imports or build
settings. Never run the `webos:*` scripts unless asked: they need a physical TV.

## Stack

- React 19, TypeScript (strict, `noUnusedLocals`/`noUnusedParameters`), Vite, Vitest.
- State: `zustand`. Persistence: IndexedDB through `idb`. Routing: `react-router-dom`
  with **hash routing**.
- Focus: `@noriginmedia/norigin-spatial-navigation` v3 (5-way remote navigation).
- No UI framework (no Enact/Sandstone). Styles live in `src/styles/global.css`.

## Layout

```
src/
  platform/    webOS bridge (Luna via PalmServiceBridge), remote keys, Back-key
               stack, Magic Remote pointer, on-screen keyboard, useFocusable wrapper
  sources/     media backends implementing MediaSourceAdapter + registry
  metadata/    filename parser, TMDB client
  library/     IndexedDB (db.ts), indexer (scan → parse → scrape), stores,
               pure grouping/view selectors, settings
  components/  Poster, Shelf, TabRail, FilterBar, virtualisation, focus memory
  screens/     Home, Library, Details, Player, Search, Settings
  demo/        GitHub Pages demo only: sample catalogue, poster art, seeding
public/        appinfo.json + icons, copied to the package root
scripts/       icon generator, ares-* wrapper (device from WEBOS_DEVICE),
               Pages site assembly
site/          GitHub Pages landing page and its screenshots
```

`src/demo/` is imported only behind `import.meta.env.VITE_DEMO`, so the TV build
drops it. Never import it from anywhere else.

## Hard platform constraints

These come from the TV, not from style preferences. Breaking them produces code
that works in desktop Chrome and fails on the TV.

- **Engine target is Chromium 87 (webOS 22).** `build.target` is `chrome87` and
  `tsconfig` targets ES2019 with ES2020 libs. Do not use `Array.prototype.at`,
  `Object.hasOwn`, `structuredClone`, `Array.prototype.findLast`, CSS `:has()`,
  container queries or other post-Chromium-87 APIs without a fallback.
- **The app loads from `file://`.** Keep `base: './'`, relative asset paths and
  hash routing.
- **No sockets.** A webOS web app cannot speak SMB/NFS or raw UDP/TCP. Network
  access is HTTP `fetch` or Luna service calls only.
- **CORS.** Many DLNA servers send no CORS headers. The `/__relay`, `/__ssdp` and
  `/__sweep` middlewares in `vite.config.ts` exist only for dev/preview and are
  **never part of a build**. Do not make production code depend on them. Keep
  their private-network checks so the relay can't become an open proxy or a port
  scanner.
- **Low-power SoC and ~180 MB of memory** (`requiredMemory` in `appinfo.json`).
  Lists must stay virtualised (`components/virtual.ts`; the grid pages in batches
  of 80). Avoid mounting hundreds of focusables, layout thrash and heavy
  per-keypress work.
- **USB indexing via Luna is often refused on retail firmware.** Fail with a clear
  message and never assume it works.

## Code conventions

- **Focus:** import `useFocusable` from `src/platform/focus.ts`, **never** directly
  from norigin. The wrapper adds Magic Remote hover support.
- **Back key:** use `useBackHandler` / `setBackFallback` from
  `src/platform/back.ts`. Do not add your own `keydown` listeners for Back.
- **Remote keys:** use the `RemoteKey` constants in `src/platform/keys.ts`, not raw
  key codes.
- **Text inputs:** use the `Field` component in `src/components/ui.tsx`, which
  drives `openKeyboard`/`closeKeyboard` in `src/platform/keyboard.ts`. An input must
  not take DOM focus just because spatial focus moved past it, because webOS then
  raises the on-screen keyboard.
- **UI primitives:** reuse `Button`, `Chip`, `Option`, `Toggle`, `Field` from
  `src/components/ui.tsx` before creating new focusable widgets.
- **Navigation geometry:** the nav rail must never change the size or position of
  its focusable items (only decoration may expand). Spatial navigation compares
  bounding boxes.
- **Platform calls:** go through `src/platform/webos.ts` and degrade to a no-op
  when `isWebOS()` is false, so the app still runs in a desktop browser.
- **New media source:** implement `MediaSourceAdapter` (`test`, async-generator
  `scan`, `resolvePlaybackUrl`, optional `reportProgress`) in `src/sources/`, add
  its config to the `SourceConfig` union in `src/sources/types.ts`, and register it
  in `src/sources/registry.ts`. `scan()` should yield batches and honour the
  `AbortSignal`.
- **Grouping logic:** keep selectors in `library/grouping.ts` pure (no React, no
  I/O) so they stay unit-testable. React wiring belongs in `library/view.ts`.
- **Errors shown to users** should be plain-language and actionable (for example
  "user name or password is incorrect", "server sends no CORS headers").
- Comments explain *why* (platform quirks, TV limits), not *what*. Match the tone
  of the existing JSDoc headers.

## Persistence: do not break existing installs

- The settings key `novaos.settings.v1` (localStorage) and the IndexedDB database
  `novaos-library` (version 1) are already on users' TVs. Don't rename them.
  Schema changes need a version bump and an `upgrade()` migration in
  `library/db.ts`, or a new settings key with a migration from the old one.
- App id `com.deck.player` and `appinfo.json` fields affect installs. Change
  them only when asked. Keep `appinfo.json` `version` in sync with `package.json`.

## Testing

- Vitest, test files next to the source as `*.test.ts`.
- IndexedDB is faked with `import 'fake-indexeddb/auto'`. Stub `fetch` and
  `localStorage` with `vi.stubGlobal`. Mock the source registry with `vi.mock`
  (see `library/indexer.test.ts`).
- Add focused tests for new parsing, grouping, source-protocol, Back-key or network
  logic. UI components have no test harness. Verify focus and remote behaviour
  manually in the dev server: arrows = D-pad, Enter = OK, Escape/Backspace = Back.

## Security and secrets

- `.env` (git-ignored) holds `VITE_TMDB_API_KEY`. It is **compiled into the
  bundle**, so treat it as public. Never print, log, commit or paste its value, and
  never read `.env` into your context. Use `.env.example` for documentation.
- Jellyfin passwords and tokens live in user settings. Never log them and never
  include them in error messages.
- Treat everything from media servers (DLNA XML, Jellyfin JSON, file names, TMDB
  responses) as untrusted. Don't inject it as HTML and validate it before use.
- Don't add runtime dependencies without asking. Every byte ships to the TV, and
  each new package must work on Chromium 87.

## Boundaries

- Don't edit generated or build output: `dist/`, `dist-demo/`, `_site/`, `out/`, `*.ipk`, `node_modules/`.
- Don't use `--dangerously-*` or auto-approve modes, and don't run anything that
  talks to the TV (`ares-*`) unless asked.
- Keep diffs focused. Update `README.md` when behaviour, commands or supported
  platforms change.
