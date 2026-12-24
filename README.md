# Rootline — Family Tree Studio

A self-hosted family-tree web app with automatic layout, project saving, PNG/PDF/SVG export and printed ancestor fan charts.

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
