import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Start every end-to-end run with an empty project library. */
export default function globalSetup(): void {
  const dataDir = path.join(os.tmpdir(), 'rootline-e2e-data');
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.mkdirSync(dataDir, { recursive: true });
}
