<p align="center">
  <img src="public/largeIcon.png" width="130" height="130" alt="Deck app icon" />
</p>

<h1 align="center">Deck</h1>

<p align="center">
  <strong>Your media, on display.</strong><br />
  Movies and shows from Jellyfin, DLNA or USB, on a remote-friendly poster wall.
</p>

<p align="center">
  <a href="https://kakid.github.io/webos-media-player/"><strong>▶ Live demo</strong></a>
</p>

<p align="center">
  <img src="site/screenshots/home.jpg" width="820" alt="Deck home screen: a Continue watching shelf above rows of posters" />
</p>

<p align="center">
  <img alt="webOS TV 22+" src="https://img.shields.io/badge/webOS%20TV-22%2B-A50034" />
  <img alt="React 19" src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white" />
  <img alt="Vite" src="https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white" />
</p>

---

A poster-wall media browser for LG webOS TVs, in the spirit of Nova Video Player:
movie/series grouping, TMDB metadata, season/episode navigation and a
remote-friendly player.

Built as a plain web app (React + TypeScript + Vite) with spatial navigation, so it
packages into a `.ipk` and runs on the TV, but also runs in a desktop browser with
hot reload while you develop.

---

## 1. What works today

| Area | Status |
| --- | --- |
| Poster wall, shelves, focus/scale animation | ✅ |
| Movie details: backdrop, logo, cast, runtime, certification, multiple versions | ✅ |
| Series details: seasons, episode list with stills, resume, "play next unwatched" | ✅ |
| Grouping by type / genre / decade, sorting, unwatched + resolution filters | ✅ |
| Search across the whole library | ✅ |
| Filename parser (title, year, SxxExx, 1x02, `104`, tech flags) | ✅ |
| TMDB scraping with request batching, throttling and caching | ✅ |
| Jellyfin / Emby source (metadata + artwork come from the server) | ✅ |
| DLNA / UPnP source (ContentDirectory browse) | ✅ |
| USB source via Luna media indexer | ⚠️ best-effort, see below |
| Resume, watched state, progress written back to Jellyfin | ✅ |
| Audio/subtitle track switching | ⚠️ depends on what the TV exposes |
| About screen: version, license, open-source notices, credits | ✅ |

---

## 2. The one constraint that shapes everything

**A webOS web app cannot speak SMB or NFS.** There is no socket API, so the Windows
share that Nova reads on Android TV is simply unreachable from JavaScript.

Practical consequences:

- **Jellyfin/Emby is the best experience.** It is a plain HTTP REST API, it already
  scraped your metadata, it sends permissive CORS headers, and it can transcode when
  the TV cannot decode a file.
- **DLNA works** for browsing and direct playback, but many DLNA servers send no CORS
  headers. If the connection test fails with a network error while the URL is
  correct in a normal browser, CORS is the reason.
- **USB is the weak spot.** Retail firmware restricts `com.webos.service.mediaindexer`
  to LG's own apps. The adapter tries it and tells you plainly if the TV refuses.
  If you need USB content, the reliable route is to share the drive from a PC/NAS
  over DLNA or Jellyfin.

If you currently have files on a NAS/PC share, installing Jellyfin on that machine and
pointing it at the same folders is by far the shortest path to a Nova-like experience.

---

## 3. Getting started

### Prerequisites

- Node.js 20.19+ or 22.12+ (required by Vite 7)
- A TMDB API key (free): https://www.themoviedb.org/settings/api — "API Key (v3 auth)".
  Needed by whoever *builds* the app, not by whoever watches it.

### Install and run in a browser

```bash
npm install
npm run icons     # generates the webOS launcher icons
npm run dev       # http://localhost:5173
npm test          # unit tests (Vitest, IndexedDB faked in memory)
```

Use the arrow keys and Enter as a stand-in for the remote; Escape, or Backspace
outside a text field, acts as Back.

> **Note on this workspace path:** the folder name contains `&`, which breaks npm's
> Windows `.bin` shims and `npx`. If `npm run dev` fails, call the tools directly:
> `node node_modules/vite/bin/vite.js`. Moving the project to a path without `&`
> makes the normal scripts work.

### Configure

Open **Settings** in the app and:

1. **Add source** → Jellyfin / DLNA / USB, fill in the fields, press **Test connection**.
2. Press **Scan library**.

Metadata needs no setup: the TMDB key is baked in when the app is built (see below),
and **Settings › Metadata** only asks for a language. Viewers who prefer their own
TMDB account can add a key under **Metadata › Advanced**.

Scanning streams results, so posters start appearing before it finishes. Metadata
fetching runs afterwards and is grouped per title, so a 12-episode season costs one
series lookup rather than twelve.

Before building, put your key in a `.env` file at the repo root (git-ignored):

```
VITE_TMDB_API_KEY=your_key_here
```

It is compiled into the bundle, so treat it as public: use a key you are willing to
rotate, and never commit `.env`.

### Continuous integration

[.github/workflows/build.yml](.github/workflows/build.yml) type-checks, tests and
builds every push and pull request, then packages the `.ipk` with `ares-package` and
uploads it as the `deck-ipk` workflow artifact, ready to sideload. To bake a TMDB key
into that package, add it as the `TMDB_API_KEY` repository secret; without it (and on
pull requests from forks) the build has no key.

### Demo site (GitHub Pages)

The [live demo](https://kakid.github.io/webos-media-player/) is the real app plus a
landing page, published by [.github/workflows/pages.yml](.github/workflows/pages.yml)
on every push to `main`.

```bash
npm run build:demo   # the app in demo mode → dist-demo/
npm run build:site   # build:demo + landing page from site/ → _site/
```

Demo mode (`vite --mode demo`, settings in [.env.demo](.env.demo)) seeds the library
on first launch with the Blender open movies, streamed from Wikimedia Commons
(CC BY / CC BY-SA, credited on the landing page and on each details screen). It never
bakes in a TMDB key, even if your `.env` has one. The catalogue lives in
`src/demo/` and is left out of the regular build entirely; bump `SEED_VERSION` in
`src/demo/seed.ts` when you change it so returning visitors get the new one.

To enable publishing once: **Settings › Pages › Build and deployment › Source:
GitHub Actions**. GitHub Pages on a private repository needs a paid plan.

---

## 4. Putting it on the TV

### 4.1 Enable Developer Mode on the TV

1. Create an account at https://developer.lge.com.
2. On the TV, open **LG Content Store** and install the **Developer Mode** app.
3. Launch it, sign in with that account, toggle **Dev Mode Status** to on. The TV reboots.
4. Launch Developer Mode again and turn on **Key Server**. Note the 6-character
   passphrase shown bottom-left, and the TV's IP address.

> Dev Mode expires. Press **EXTEND** in the app periodically, or your sideloaded apps
> get uninstalled.

### 4.2 Install the CLI on your PC

```bash
npm install -g @webos-tools/cli
```

(The older `@webosose/ares-cli` also works.)

### 4.3 Pair the TV

```bash
ares-setup-device
# choose "add"
#   Device Name:  tv
#   IP address:   <your TV's IP>
#   Port:         9922
#   ssh user:     prisoner
#   (leave the password empty)

ares-novacom --device tv --getkey     # enter the passphrase from the TV
ares-device --system-info --device tv # should print modelName / sdkVersion
```

### 4.4 Build, package, install

```bash
npm run webos:deploy
```

That runs the build, packages `dist/` into `out/com.deck.player_0.6.0_all.ipk`,
installs it and launches it. Individual steps are also available:

```bash
npm run build
npm run webos:package
npm run webos:install
npm run webos:launch
npm run webos:inspect   # remote Chrome DevTools against the TV
```

`public/appinfo.json` is copied to the package root by Vite, so app metadata and
icons live alongside the source.

The launcher icons (`public/icon.png` 80×80 and `public/largeIcon.png` 130×130) are
drawn by [scripts/gen-icons.mjs](scripts/gen-icons.mjs) without any image library:
a fanned stack of poster cards above the "Deck" name. To change colours or layout,
edit the constants at the top of the drawing code and run `npm run icons`. The side
menu's logo (`BrandMark` in `src/components/TabRail.tsx`) mirrors the card stack
as an SVG, so keep the two in sync.

---

## 5. Remote control map

| Key | Library screens | Player |
| --- | --- | --- |
| Arrows | Move focus | Left/Right seek, any key shows the OSD |
| OK | Open / activate | Play / pause |
| Back | Up one level (exits the app at Home) | Save position and leave |
| ▶ / ⏸ / ⏹ | – | Play / pause / stop |
| ⏪ / ⏩ | – | Seek |
| 🟡 Yellow | – | Audio & subtitle tracks |

Seeks are accumulated while you hold the key and committed 600 ms after you stop, so
jumping a few minutes is one gesture rather than a dozen reloads.

---

## 6. How it is put together

```
src/
  platform/      webOS bridge (Luna/PalmServiceBridge), remote key codes,
                 Magic Remote pointer, on-screen keyboard sessions
  sources/       pluggable backends: jellyfin.ts, dlna.ts, usb.ts + registry
  metadata/      filename.ts (Nova-style parser), tmdb.ts (search + details)
  library/       db.ts (IndexedDB), indexer.ts (scan→parse→scrape), store.ts,
                 grouping.ts (pure selectors for every grid/shelf), settings.ts
  components/    Poster, Shelf/Grid, Sidebar, focusable UI primitives
  screens/       Home, Library, Details, Player, Search, Settings
```

**Adding a source** means implementing `MediaSourceAdapter` in `src/sources/types.ts`
(a `test()`, an async-generator `scan()` and `resolvePlaybackUrl()`) and registering it
in `src/sources/registry.ts`. Nothing else needs to change.

A few decisions worth knowing about:

- **Spatial navigation over Enact/Sandstone.** Sandstone's widgets fight against a
  custom poster wall. `@noriginmedia/norigin-spatial-navigation` v3 gives 5-way focus
  handling with full freedom over the markup, and is wired up through the
  `layoutAdapter` API so shelf scrolling never desynchronises focus geometry.
- **The nav rail never changes the geometry of its items.** Spatial navigation
  compares bounding boxes; an expanding sidebar that overlaps the content makes
  "right" look like "left" and traps focus. Only the decoration expands.
- **The grid renders in pages of 80.** Mounting a few thousand focusable nodes makes
  a TV SoC crawl; more are added as focus approaches the end.
- **Text fields ask for the on-screen keyboard.** webOS raises it the moment an
  `<input>` takes DOM focus and gives apps no way to suppress it, so simply arrowing
  past a field used to bury the screen under a keyboard you had to walk out of. Fields
  navigate as buttons instead: OK hands DOM focus to the input, OK or Back hands it
  straight back, and `platform/keyboard.ts` returns 5-way focus to the field when the
  TV reports the keyboard is gone.
- **No ES2020+ built-ins.** The build targets `chrome87`, matching webOS 22 — the
  oldest platform this project supports. `Array.prototype.at` needs Chromium 92, so
  it stays off-limits; everything else up to ES2021 is fair game.
- **License notices are collected at build time.** `aboutInfo()` in
  [vite.config.ts](vite.config.ts) walks the runtime dependencies in `node_modules`
  and bakes their versions and license texts into the bundle, next to the app's own
  version (from `package.json`) and [LICENSE](LICENSE). **Settings › About** shows
  them, so adding a dependency needs no manual credit.

LG maps platform versions to engines as follows, so adjust `build.target` in
[vite.config.ts](vite.config.ts) if you need to reach older sets:

| webOS TV | Year | Chromium |
| --- | --- | --- |
| 26 | 2026 | 132 |
| 25 | 2025 | 120 |
| 24 | 2024 | 108 |
| 23 | 2023 | 94 |
| 22 | 2022 | 87 ← current target |
| 6.x | 2021 | 79 |
| 5.x | 2020 | 68 |
| 4.x | 2018–19 | 53 |

Check yours under **Settings → General → TV Information → webOS TV version**.

---

## 7. Ideas for the next iterations

- External `.srt` sidecar loading (fetch, convert to VTT, attach as a `<track>`)
- Trakt / Jellyfin two-way watched-state sync
- Manual "identify / fix match" dialog when the scraper guesses wrong
- Collections shelf driven by TMDB recommendations
- A tiny Node relay for SMB shares and CORS-less DLNA servers, if USB stays blocked

---

## License

[MIT](LICENSE) © 2026 Rachid ALLIA
