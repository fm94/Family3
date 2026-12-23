import os from 'node:os';
import path from 'node:path';
import { createApp } from './app';
import { resolveLocale, setLocale } from '../src/shared/i18n';

// Optional .env file next to the project (all variables are optional).
try {
  (process as unknown as { loadEnvFile?: (file?: string) => void }).loadEnvFile?.();
} catch {
  // No .env file — defaults apply.
}

// The server answers in French by default; ROOTLINE_LANG=en (or fr) overrides it. Clients can
// still request another language per request with the X-Rootline-Locale header.
setLocale(resolveLocale(process.env.ROOTLINE_LANG, 'fr'));

const port = Number(process.env.PORT || 8787);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error(`Invalid PORT "${process.env.PORT}". Use a number between 1 and 65535.`);
  process.exit(1);
}
const host = process.env.HOST || '0.0.0.0';
const dataDir = path.resolve(process.cwd(), process.env.DATA_DIR || 'data');
const staticDir = path.resolve(process.cwd(), process.env.STATIC_DIR || 'dist');

const app = createApp({ dataDir, staticDir });
const server = app.listen(port, host, () => {
  console.log('');
  console.log('  Rootline — family tree studio');
  console.log('  ─────────────────────────────');
  console.log(`  Local:    http://localhost:${port}`);
  const addresses: string[] = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal) addresses.push(`http://${entry.address}:${port}`);
    }
  }
  for (const address of addresses) console.log(`  Network:  ${address}`);
  console.log(`  Projects: ${dataDir}`);
  console.log('');
});

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use. Set PORT to another number (for example: PORT=8788 npm start).`);
  } else if (error.code === 'EACCES') {
    console.error(`Not allowed to listen on port ${port}. Try a port above 1024.`);
  } else {
    console.error('Server error:', error);
  }
  process.exit(1);
});

let closing = false;
function shutdown(signal: string) {
  if (closing) return;
  closing = true;
  console.log(`\nReceived ${signal}. Saving nothing new — shutting down cleanly.`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
