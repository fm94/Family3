# Rootline — Family Tree Studio

A self-hosted family-tree web app with automatic layout, project saving, PNG/PDF/SVG export and printed ancestor fan charts.

![Rootline editor](docs/screenshots/editor.png)

## Screenshots

![Family tree poster export](docs/screenshots/poster.png)

| Ancestor fan chart | Life timeline |
| --- | --- |
| ![Ancestor fan chart](docs/screenshots/fan.png) | ![Life timeline](docs/screenshots/timeline.png) |

| Project library | Export dialog |
| --- | --- |
| ![Project library](docs/screenshots/library.png) | ![Export dialog](docs/screenshots/export.png) |

<img src="docs/screenshots/mobile.png" width="280" alt="Mobile view" />

## Requirements

- Node.js 20 or newer
- npm

## Start

```bash
npm install
npm run build
npm start
```

Open <http://localhost:8787>.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8787` | HTTP port |
| `HOST` | `0.0.0.0` | Network interface to listen on |
| `DATA_DIR` | `./data` | Where projects and backups are saved |

Saved projects live as JSON files in `DATA_DIR` and are not tracked in git.

## Development

```bash
npm run dev
```

## Tests

```bash
npm test
npm run test:e2e
```
