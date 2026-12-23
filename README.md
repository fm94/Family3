# Rootline — family tree studio

Rootline turns names, dates and fragments of family memory into a beautifully drawn family tree. It is a self-hosted web app: one small Node.js server stores every project as a JSON file on your machine, and you edit it from any browser — Linux, macOS, Windows or an iPhone on the same network. Every change saves automatically, and the finished tree exports as a high-resolution **PNG**, a one-page **PDF poster** or a scalable **SVG**.

![Editor showing the 35-person demo family](docs/screenshots/editor.png)

## Highlights

- **Complex families, drawn automatically.** Remarriages, several partners, single parents, step-families, two family lines joined by a marriage and partner chains are laid out by a deterministic engine — no dragging cards into place. Every generation gets its own row: siblings stay side by side in order and partners stay next to each other. Tight families cluster around their own local centre instead of being pulled toward distant branches, so separate clusters can sit apart with empty space between them; a cross-family link only stretches when it truly connects far-apart branches. Where connectors cross, a small bridge arc makes the crossing obvious. A 35-person, four-generation demo is one click away.
- **Three layout modes.** Pick from the **Layout** menu above the tree at any time; the choice is remembered in the browser and exports use the active arrangement. **Generations** is the classic row chart described above. **Compact families** ignores generation rows: each parent block and its children are grouped into a wrapped family tile (children wrap into centred rows underneath when there are many), and tiles are packed together by their family connections. **Centered tree** also ignores generations and uses a deterministic force simulation with collision avoidance to arrange all blocks in one compact, centred, roughly poster-shaped composition.
- **Fold families to keep the diagram calm.** Every parent couple (or single parent) with children has a small **−** button sitting on its connector just below the cards. Click it and that family folds: its children (with their partners and everything below them) leave the diagram, the rest of the tree closes up and is laid out again. A **+N** pill in the same spot says how many people are hidden there and brings the branch back when clicked; **Show all** above the tree reopens every folded branch at once. Folded branches are saved with the project (and covered by Undo), so a tree opened later keeps only the families you left open. Picking a hidden person from search or the inspector unfolds their branch automatically. The fold buttons never appear in exports; exports show the branches currently open.
- **Trace any connection.** Click a person to highlight every link they belong to — from their parents, to a partner and to their children — or click any connector line to highlight just that link and ring the people at both ends; a slim chip names the couple (or parent and children). Click the background, press Esc, select another card or use the chip's close button to clear the highlight.
- **Fast, obvious editing.** Select a card (or right-click it, or tap its ••• button) and add a partner, child or parent. Add several children in one go by typing a name and choosing sex (female or male) for each; every child becomes an independent card you can edit separately. Type a first name, family name, sex and dates; mark someone deceased to colour their card rose, living cards are green. Link someone who is already in the tree instead of creating a duplicate.
- **Rich details.** Birth and death dates (ISO-like or free-form such as `abt. 1890`), places, occupation, notes and a photo that is resized in the browser and embedded in the tree.
- **Your work is saved — visibly and safely.** Auto-save runs under a second after each change, the status chip shows *Saved* or *Unsaved changes*, and every saved tree has a revision number. Editing the same tree in two tabs shows an explicit conflict dialog instead of silently overwriting one version. Before any overwrite or delete the server keeps a rolling copy of the previous revision under `DATA_DIR/.backups/`, so even a mistaken save can be recovered. Undo/redo covers 80 steps. An unsaved edit is flushed even if you press browser Back.
- **A real project library.** Create, rename, duplicate, delete, save a `.json` backup and import it again later. Projects are stored on your own server, so you can close the browser and continue weeks later from any device.
- **Ancestor fan chart for any person.** Open **Export → Ancestor fan chart**, search for any person in the tree, and Rootline traces their parents, grandparents and earlier ancestors up every branch until no more recorded parents remain. The keepsake fan puts Dad’s side in cool blues on the left and Mom’s side in warm terracotta on the right, with concentric generation rings, names and lifespan years, circular photos where a person has one, and dashed placeholders for missing parents. It exports as high-resolution **PNG**, one-page **PDF** or **SVG**; the generation limit defaults to every available ancestor, with an optional 1–8 generation cap.
- **Life timeline export.** Open **Export → Life timeline** and every person with a recorded birth and/or death year lines up on one shared year axis, ordered by birth year. A birth year and a death year become a rose bar; a living person with only a birth year gets a green line that runs up to the dashed **Today** line; a single recorded year becomes a marker — a **dot** for a birth and a **diamond** for a death. Names and years sit in two tidy columns, the axis picks its own tick step (with a repeated axis band every 24 rows so tall sheets stay readable) and stretches to include today whenever someone is ongoing, and the usual PNG / single-page PDF / SVG formats, resolution choices and poster typography apply.
- **Readable ancestor fans, even for old ancestors.** The ancestor fan chart rotates labels on thin outer wedges so they run along the radius (Dad’s side reads from the rim inwards, Mom’s side outwards — never upside down). When the full name would shrink too far in a narrow wedge it falls back to the given name alone, and the lifespan years join as a second radial line whenever they still fit, so eighth-generation ancestors keep their names instead of falling silent.
- **Print-quality exports.**
  - **PNG** at 1×, 2× or 3× resolution with a warm paper background.
  - **PDF poster** as a single large page at ~150 DPI, up to 200 inches.
  - **SVG vector** with fonts and photos embedded, limited only by your design tool.
  - Optional poster framing (family name, legend, export date and footer) and automatic adjustment when a tree exceeds a browser's canvas limit.
- **Works on phones.** The editor becomes a full-screen inspector drawer on small screens, touch pan/zoom/pinch are supported, and the app can be added to an iPhone home screen.
- **French interface, English one click away.** Rootline ships in French: every screen, dialog, help tip, validation message, server error and exported sheet (tree poster, ancestor fan chart, life timeline) is written in French. The compact **FR / EN** switch in the library and editor headers changes the language instantly, remembers the choice in the browser (`localStorage`), updates `<html lang>` and the page title, and makes the API answer in the chosen language (`X-Rootline-Locale`). English stays available as the reference copy; the `ROOTLINE_LANG` variable sets which language the server uses when a request does not ask for one.

![Printed poster export of the demo family](docs/screenshots/poster.png)

## Quick start (Linux or macOS)

Requirements: **Node.js 20 or newer** and npm. There is no database and no external service to install.

```bash
npm ci
npm run build
npm start
```

Open <http://localhost:8787>. The server prints the local address and, if available, a network address such as `http://192.168.1.24:8787`.

By default Rootline listens on `0.0.0.0:8787`, so a phone on the same Wi-Fi can open the printed network address. Saved projects live in `./data/*.json`, and automatic rolling safety copies of earlier revisions live in `./data/.backups/<project-id>/` (last 20 per tree). Back up the whole `./data` folder (or use **Export backup** in the project menu) and you have backed up your family trees.

> Rootline has no user accounts. Anyone who can reach the server can open and edit its trees. Keep it on your home network, or put it behind a reverse proxy with authentication / a VPN before exposing it to the internet.

### Run it on a home server (systemd example)

```ini
# /etc/systemd/system/rootline.service
[Unit]
Description=Rootline family tree studio
After=network.target

[Service]
WorkingDirectory=/opt/rootline
ExecStart=/usr/bin/npm start
User=rootline
Restart=on-failure
Environment=NODE_ENV=production
Environment=PORT=8787
Environment=HOST=127.0.0.1
Environment=DATA_DIR=/var/lib/rootline

[Install]
WantedBy=multi-user.target
```

`sudo systemctl enable --now rootline` starts it. Create `/var/lib/rootline` owned by the `rootline` user, and adjust `/usr/bin/npm` if npm lives elsewhere (`which npm`). Behind a reverse proxy set `HOST=127.0.0.1` as above; a minimal Caddyfile gives HTTPS:

```caddyfile
tree.example.com {
    reverse_proxy 127.0.0.1:8787
}
```

HTTPS is worth it if you use the app away from home and want to install it on an iPhone home screen. A home VPN or Tailscale also works well.

### Run it on a MacBook

The same three commands work in Terminal: `npm ci`, `npm run build`, `npm start`. Other Macs, Linux machines and iPhones on the same Wi-Fi open `http://<your-mac-ip>:8787`. Keep the Mac awake (Energy settings) while you want the library reachable. For a persistent setup, run the same command from a `launchd` agent or a tool such as `pm2`.

### iPhone / iPad

1. Open `http://<server-ip>:8787` in Safari (or your HTTPS address).
2. Tap **Share → Add to Home Screen**. Rootline ships a home-screen icon, standalone manifest and safe-area aware layout.

<p align="center"><img src="docs/screenshots/mobile.png" width="300" alt="Rootline on an iPhone showing a selected person and the detail drawer"></p>

## Using Rootline

### Create and edit a tree

1. On the library page choose **New family tree**, give it a name, and start from the empty canvas.
2. Press **Add the first person** (or **Add person** afterwards). Only a given name is required; everything else can follow later.
3. Click any card to open the **inspector** on the right (a full-screen drawer on phones). Quick actions at the top add a **Partner**, **Child** or **Parent**.
   - **Child** opens a list where you can add several children at once: type each child's name, pick **Female** or **Male**, and press **Add another child** for more rows. The other parent is preselected from the person's partner (choose *No second parent* for a single-parent family); each child can be edited separately afterwards.
   - A person can have up to two parents. Adding a third is disabled.
4. Right-click a card (desktop) or tap its **•••** corner button for the same actions plus **Edit details**, **Centre on this person** and **Delete person**.
5. In the add dialog, switch from **Create new person** to **Link existing person** to connect someone already in the tree — for example a second parent, a partner introduced from another branch, or a child whose card exists already. Rootline filters out choices that would be invalid (the person themselves, a current partner, an ancestor/descendant or someone who already has two parents).
6. Edit anything in the inspector: names, sex (female or male), living/deceased status, dates, places, occupation, notes and photo. Marking someone living again clears death details.
7. In the inspector’s relationship sections you can open a relative, **Unlink** a partner or child, or **Delete person**. Deleting a partner keeps the children attached to the remaining parent; unlinking a child keeps the child in the tree without parents.

The canvas pans by dragging and zooms with the mouse wheel, trackpad, pinch gesture or the bottom-left controls. `Fit` returns to the whole tree; `100%` returns to actual size around the selection. The minimap in the bottom-right corner shows where you are in a large tree.

### Saving and working across tabs

There is no Save button to forget. A short debounce after your last keystroke writes the queued change to your server; the chip under the tree name shows what is happening:

| Status | Meaning |
| --- | --- |
| `Saving…` | A request is in flight. |
| `Saved 11:42 PM` | Everything is on disk. |
| `Unsaved changes · Save now` | A change is queued; click or press Ctrl/⌘ S to save immediately. |
| `Save failed · Retry` | The server was unreachable; your work is still in the tab. Retry saves it. |
| `Save conflict` | Another tab or browser saved a newer revision. Nothing is overwritten until you choose. |

A save conflict opens a dialog with the other version’s time and revision and three choices: **Load the newer version** (discard this tab’s unsaved edits), **Overwrite with mine** (force-save this tab) or **Save mine as a copy** (keep both as two projects and jump to the new copy). Navigation inside the app, links, browser Back and reloads never drop queued edits: the editor saves before leaving and warns on browser close if the server is unreachable.

### Library, backups and transferring trees

The library is the page at `/`. Each card shows an auto-generated preview, people/generations counts and when the tree was last edited.

- **••• → Rename / Duplicate / Delete** manage projects. Duplicates are fully independent and named `(copy)`, `(copy 2)` and so on.
- **••• → Export backup (.json)** downloads the complete project file. **Import `.json` backup** on the library page loads such a file as a new project through full schema validation. Imported files never overwrite an existing tree and get fresh IDs and revision 1.
- On disk, each project is `DATA_DIR/<project-id>.json`, written atomically. Before every save, rename or delete the server copies the previous revision to `DATA_DIR/.backups/<project-id>/rev-<n>-<timestamp>.json` (the newest 20 are kept), so you can restore an earlier version by copying a backup file back into `DATA_DIR` with a new name/id or importing it from the library. To move everything, copy the `DATA_DIR` folder while the server is stopped, or copy files into `DATA_DIR` while it is stopped.
- Projects are intentionally plain JSON: names, people and unions are easy to archive or inspect. Limits per tree are generous: up to 3,000 people, 4,000 unions and 1.5 MB of photo data per person.

### Exporting images and PDFs

Press **Export** in the top bar (enabled once the tree has at least one person):

| Format | What you get |
| --- | --- |
| **PNG image** | A raster of the entire tree at 1×, 2× or 3×. The 35-person demo at 2× is 8,248 × 2,176 px. Warm paper background, ideal for sharing, slides or printing. |
| **PDF poster** | One large landscape or portrait page containing the whole tree at about 150 DPI. The demo poster is 55.0 × 14.5 in. Print it with “fit to page” for A4/Letter or send the single page to a poster printer. |
| **SVG vector** | Resolution-independent output with embedded fonts and photos (the demo is 4,124 × 1,088 units). Opens in browsers, Inkscape, Illustrator, Affinity and Figma; useful for very large trees or further editing. |

**Poster framing** adds the family name, a small legend (living / deceased / female / male), the export date and a footer to any format; switch it off for a bare tree with just the paper background.

### Ancestor fan charts

The **Ancestor fan chart** tab in the Export dialog draws a completely different keepsake from the same tree. Search by name (or keep the currently selected person), pick any person in the tree as the focus, and Rootline walks up their parents, grandparents and earlier ancestors recursively:

- **Dad’s side** sits on the left half of the 180° fan in cool blue tones; **Mom’s side** sits on the right in warm terracotta tones. Each generation is a concentric ring, splitting into twice as many wedges per step (2 parents, 4 grandparents, 8 great-grandparents, and so on).
- Every recorded ancestor shows their name and lifespan years; circular portraits are drawn when the person has a photo and the wedge is large enough.
- Missing parents of a recorded person appear as soft dashed **Not recorded** placeholders; branches with no recorded ancestors are left blank rather than inventing further generations.
- Tracing stops automatically at the deepest recorded branch, respecting cycles and duplicate ancestors. **Generations** defaults to **All ancestors** (up to 9 rings) and can be limited to 1–8 rings.
- The fan has its own paper/dotted poster design with title, side legend and footer. At 1× it is **2,400 × 1,720 units**; a 2× PNG is **4,800 × 3,440 px**; PDF is one landscape page at print quality; SVG keeps every arc and label as vectors.
- People without recorded parents still export a centred medallion with a hint to add parents; the chart grows automatically as more ancestors are added.
- Labels on thin outer rings are **rotated to run along the radius** — the left (paternal) half reads from the rim inwards, the right (maternal) half outwards, so nothing is ever upside down. When the full name would have to shrink too far in a narrow wedge, Rootline falls back to the **given name alone**; the lifespan years join as a second radial line whenever they still fit. Eighth- and ninth-generation ancestors therefore keep their names instead of falling silent.

### Life timelines

The **Life timeline** tab turns every dated person into one row on a shared year axis:

- Only people with a usable birth and/or death year appear (years are read from full dates and loose text such as `abt. 1890`); undated people are skipped and the dialog says how many of the tree's people are shown.
- Rows are ordered by birth year (death year when no birth is known, then by name, then id), so the sheet reads as a life-cohort cascade from the oldest ancestor down to the newest child.
- A birth year and a death year become a rounded rose **bar** from birth to death; a birth and a death in the same year stays a birth dot, and a very short life still gets a bar at least 10 units wide.
- Living people with only a birth year get an **ongoing** green line from birth up to the Today line — its fill fades out at the open end, and the axis stretches to include today when needed. Deceased people with only a birth year stay a **dot**. A person with only a death year gets a **diamond**, so a single known date is never ambiguous: dot = born, diamond = died, bar = lifespan. Dots and diamonds are green for living people and rose for deceased ones.
- The legend shows a shape row (Lifespan, Ongoing, Birth only, Death only) above a colour row (Living, Deceased), and the subtitle counts lifespans, ongoing lines and single dates.
- Each row shows the name, the years (`1887 – 1942`, `b. 1902`, `† 1951`) right-aligned in their own column, and the mark on the axis; alternating zebra bands keep long rows easy to track.
- The axis picks a tidy step (1, 2, 5, 10, 25, 50, 100, … years) so at most twelve labels appear, rounds out to whole steps, draws century lines slightly stronger, and repeats the axis band every 24 rows so tall sheets stay readable. A dashed **Today** line marks the present when it falls inside the range — always, whenever someone has an ongoing line.
- The sheet is **2,400 units wide** and grows with the number of dated people (34 units per row, 28 per repeated axis band); PNG, one-page PDF and SVG work exactly as for the fan chart, with the same header, legend, paper texture, footer, raster-limit retry and resolution choices. With no dated people the dialog disables the export and says what to add, and the sheet itself renders a friendly empty state.

The whole-tree export, the ancestor fan and the life timeline all render locally in your browser; nothing leaves your server. The export dialog shows the actual pixel or page size before you start. If a very large tree would exceed the browser’s safe raster size, Rootline automatically reduces the effective scale (shown in the dialog) rather than failing; SVG is unlimited. iPhone/iPad have a smaller canvas limit and the dialog tells you when that applies.

### Keyboard shortcuts (desktop)

| Keys | Action |
| --- | --- |
| `Enter` in the tree title | Rename the tree |
| `F` | Fit the whole tree on screen |
| `+` / `−` | Zoom in / out |
| `?` or `/` | Open the “How Rootline works” help |
| `Ctrl/⌘ + S` | Save now |
| `Ctrl/⌘ + Z` | Undo |
| `Ctrl/⌘ + Shift + Z` or `Ctrl/⌘ + Y` | Redo |
| `Esc` | Close menus, search, dialogs and pickers |
| Right-click a card; `Tab` / `Enter` on controls | Open card actions; full keyboard navigation |

![Library page with saved family trees](docs/screenshots/library.png)

## Configuration

Copy `.env.example` to `.env` to override defaults; environment variables also work directly.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8787` | Port for the production server (UI + API). |
| `HOST` | `0.0.0.0` | Interface to bind. Use `127.0.0.1` behind a local reverse proxy, or `0.0.0.0` to allow phones/other computers on the LAN. |
| `DATA_DIR` | `./data` | Folder for saved project JSON files. Relative to the working directory. |
| `STATIC_DIR` | `./dist` | Built web assets served by the production server. |
| `API_PORT` | `PORT` during dev | Port of the API server that the Vite dev server proxies to. |
| `ROOTLINE_LANG` | `fr` | Default language of API replies (`fr` or `en`). Browsers override it per request with the `X-Rootline-Locale` header (the app sends its active language automatically). |

## Development

```bash
npm install
npm run dev
```

`npm run dev` starts the API with live reload on `http://127.0.0.1:8787` and Vite on <http://localhost:5173> (accessible on your LAN too). Open the Vite URL; requests to `/api` are proxied to the API port.

| Command | What it does |
| --- | --- |
| `npm run dev` | API + Vite dev server with HMR. |
| `npm run build` | Type-check (`tsc --noEmit`), build the client (`dist/`) and bundle the server (`dist-server/`). |
| `npm start` | Run the production server from `dist-server/index.js`, serving `dist/`. |
| `npm test` | Vitest unit + API integration tests (model, dates, validation, layout, renderer, fan chart, timeline, i18n catalogues/plural rules, export planner, HTTP API). |
| `npm run test:e2e` | Build, then run Playwright on desktop (1440×900) and an iPhone 13 viewport. Starts its own server on port 8790 with a temporary data directory. |
| `npm run test:all` | `npm test` followed by `npm run test:e2e`. |

Playwright needs its Chromium browser once: `npx playwright install chromium`.

### How it is put together

```
src/
  shared/          pure TypeScript shared by browser and server
    types.ts       Person, Union, FamilyProject, summaries
    ops.ts         all edits (add/link/update/delete/unlink) with cycle & co-parent checks
    validate.ts    strict project validation & normalisation for API and imports
    generations.ts union-find partner groups + longest-path generation levels
    layout.ts      three layout modes (generation rows, compact family tiles, centered force layout), connectors and crossing bridges
    render.ts      single SVG renderer: editor cards, connectors, poster chrome
    fanChart.ts    ancestor fan data builder + 180° fan SVG renderer (sides, portraits, rotated labels, dashed slots)
    timeline.ts    life-timeline data builder + year-axis SVG sheet renderer (bars, ongoing lines, birth dots, death diamonds, repeated axis)
    exportPlan.ts  pixel/page dimensions, DPI, raster limits and adjustment
    i18n/          typed message layer: index.ts (t, tp, locale store), messages/*.en.ts + *.fr.ts per area
    demo.ts        the 35-person Marchetti–Novák demo family
  components/      TreeCanvas, Inspector, AddRelationModal, ExportModal, SearchBox, MiniPreview, LanguageSwitch, dialogs…
  pages/           LibraryPage, EditorPage
  lib/             API client, editor store (undo/redo, autosave, conflict state), photo resize, locale hook (useI18n)
server/
  app.ts           Express API: list/create/get/update/rename/duplicate/delete/import, static SPA fallback
  store.ts         atomic JSON files in DATA_DIR, optimistic concurrency via revision
tests/
  unit/            ops, generations, layout invariants, renderer, fan chart, timeline, i18n, validation, dates, export plans
  server/          API contract, conflicts, rolling backups, import, path-safety, damaged-file handling
  e2e/             Playwright flows: build/edit/save/reload, library lifecycle, link highlighting, layout modes, folding families, tree, fan & timeline exports, conflicts, French default & language switch
```

A few design decisions that matter:

- **Readable generation rows, not wrapped shelves.** People joined by a partner union form a rigid block (partners sit side by side with a fixed gap, and a two-partner block is oriented so each partner sits toward their own parents' side). Parent→child edges form a DAG; the longest path fixes each block's true generation level, and a least-squares pass over partner groups keeps spouses on their family's correct level. Rows are ordered family-first: for every parent block, its children appear consecutively in the order they were entered, with a shared child placed in its primary parent's run. Blocks with no parents in the tree above (in-law couples, single roots) are seated next to the family their child married into without splitting a sibling group, then — once the horizontal solver shows where their own descendants pull them — moved in the row order to that ideal slot and the solver runs again; a large in-law family therefore sits above its own children instead of wedging itself between another couple and that couple's child. Horizontal positions start from a constrained 1-D solver with a Huber-style local objective (short family links pull quadratically, very long ones linearly, solved by iteratively reweighted FISTA) so tight clusters stay close and blocks in a row never overlap. A second pass then enforces parent-centred children as hard conditions via cyclic projections with the row order: every parent block is centred exactly over the midpoint of its outer local children's own cards — or exactly over an only child's card, so a single-child link drops straight down (spouses in the child's block never pull the parent sideways) — while empty space is allowed between families. Two-partner blocks are oriented before this centring pass so the solved positions use the final left/right card placement. A child shared with another family is owned by the row run it sits in; the other parent keeps a long complex connection instead of dragging the parent away from its local children. Unions that list the same partners — children recorded in separate union entries — are coalesced into one family, so a couple gets a single stem, one bus and one fold button rather than a connector per record (a child sitting with another family still gets its own drop on the shared bus). The 35-person, four-generation demo is 4,132 × 898 px.
- **Compact and centered modes reuse the same renderer.** Non-generation modes build the same rigid partner blocks, then either group each parent with its childless child blocks into wrapped family tiles (`buildCompactTile` / `placeCompactBlocks`) packed by a graph-nearest packing, or run a deterministic force simulation with rectangle collision and subtle axis balancing (`placeCenteredBlocks`). Their connectors use orthogonal candidate lanes with A* fallback and the same crossing bridges, and every mode feeds the identical card renderer, selection/highlight logic and export pipeline.
- **Marriage lines, child buses and crossing bridges.** Partners who sit side by side are joined by a horizontal line between the facing card edges at mid-height. Below a parent block, each union gets a free horizontal bus lane in the gap above the next generation: one stem drops from the marriage centre, the bus spans the children, and a short drop enters the top-centre of each child's card. Bus lanes are ordered to avoid crossings, while descendants more than one generation down use an orthogonal A* route with 12 px clearance and line-overlap penalties. Couples without children show just the marriage line. Whenever a horizontal run still has to cross another connector, it jumps over the crossing line with a small semicircular bridge, so it is always clear which line continues where.
- **Everything is deterministic**, so refreshes and exports never reshuffle the tree or its connectors.
- **Life timelines share the fan chart's export pipeline.** `buildTimeline` filters people with a parsed year, sorts by birth (then death, then name) and picks the axis step; `renderTimelineSvg` draws the rows, the lifespan bars, ongoing lines to today, birth dots and death diamonds on the year grid, the repeated axis bands and the "Today" marker as self-contained SVG (today defaults to the export time and can be injected for deterministic tests). `exportTimeline` and `exportFanChart` both go through `exportRenderedSheet` (font embedding, SVG passthrough, canvas raster with automatic shrink on failure, single-page PDF), so a new sheet type only has to produce SVG and its logical size.
- **Ancestor fan charts are a separate, deterministic renderer.** `buildAncestorFan` builds a binary slot map from parent unions: slot `k*2` is a father and `k*2+1` a mother, so the left half naturally holds paternal ancestors and the right half maternal ones; single parents land on their matching side, and a per-branch ancestor set stops malformed cycles. Missing parents of known people stay `null` and render as dashed wedges while deeper empty branches stay blank. `renderFanChartSvg` draws the 180° wedges, fit-to-wedge labels — horizontal on wide rings, rotated along the radius (with a given-name fallback) on slivers narrower than 9° or 85 % of the ring — portrait circles (clipped with `<clipPath>`), medallion and poster chrome as self-contained SVG, which `exportFanChart` rasterises through the same font-embedding, canvas-limit retry and PDF pipeline as the tree.
- **One renderer for editor and export.** `renderTreeSvg` and `renderExportSvg` build the same cards from the layout. The editor adds invisible connector hit areas, the link highlight and endpoint rings, the person selection ring and the ••• menu; export leaves those out, adds poster framing and embeds the same web fonts.
- **One small typed message catalogue drives the whole interface.** `src/shared/i18n/index.ts` exposes `t(key, params)` and `tp(pluralKey, count, params)`; messages live in flat dotted-key fragments under `src/shared/i18n/messages/<area>.{en,fr}.ts` and the French catalogue is typed as `Record<keyof typeof en, string>`, so a missing or extra translation is a compile error (a unit test also checks key parity, `{placeholder}` parity, duplicate keys and `_one`/`_other` plural pairs). The default locale of the shared code is English so pure functions and unit tests are deterministic; `initLocale()` in `src/lib/locale.ts` boots the browser app in French (or the stored `rootline-locale`), React components subscribe through `useI18n()`, and the SVG renderers read the active locale at render time so exported posters, fans and timelines follow the interface language. The API client sends `X-Rootline-Locale`; the Express app switches the locale per request (default `ROOTLINE_LANG` or `fr` in production) and restores it afterwards. French typography is respected in the catalogue (typographic apostrophes, « guillemets », no-break spaces before `:` `;` `!` `?`).
- **Optimistic concurrency on the server.** Every project has a `revision`; `PUT /api/projects/:id` requires `baseRevision` and returns `409` with the current server copy when stale. The UI turns that into the three-way conflict dialog. Writes use a temporary file + rename so a crash cannot leave a half-written tree.
- **No framework on the server, no database.** Express 5 plus JSON files. The entire app is a single Node process, which makes it easy to run on a laptop, a Raspberry Pi or a small VPS.

### API in brief

All endpoints return JSON. `GET /api/health` returns `{ ok: true }`.

| Method & path | Purpose |
| --- | --- |
| `GET /api/projects` | List summaries (counts, generations, preview data) newest-edited first. |
| `POST /api/projects` | Create an empty tree (`{ name, description? }`) or the demo (`{ template: "demo" }`). |
| `GET /api/projects/:id` | Read a full project. |
| `PUT /api/projects/:id` | Save `{ project, baseRevision, force? }`; `409` with `{ code: "conflict", current }` on a stale revision unless `force: true`. |
| `PATCH /api/projects/:id` | Rename `{ name }`. |
| `POST /api/projects/:id/duplicate` | Copy a project as a new independent tree. |
| `DELETE /api/projects/:id` | Delete a project. |
| `POST /api/projects/import` | Import `{ project }` from a backup as a new project. |

![Export dialog](docs/screenshots/export.png)

## Troubleshooting

- **Port already in use** — start with another port: `PORT=8788 npm start`.
- **Phone cannot connect** — both devices must be on the same network, use the network address printed by the server (not `localhost`), and allow Node through the computer’s firewall. Some guest/company Wi‑Fi networks block device-to-device traffic.
- **`npm start` says the web UI has not been built** — run `npm run build` first (it produces `dist/` and `dist-server/`).
- **Large export adjusted down** — browser canvases have pixel limits (phones especially). Use 2× on desktop, export SVG for unlimited size, or hide framing to trim the canvas slightly.
- **A conflict dialog appeared** — another tab or browser saved the same tree first. Pick which version to keep; *Save mine as a copy* keeps both.

Rootline is self-contained and stores everything locally — your family stories stay on your server.