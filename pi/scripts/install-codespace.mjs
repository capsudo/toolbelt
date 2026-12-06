import { lstatSync, mkdirSync, mkdtempSync, readlinkSync, renameSync, rmSync, symlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// link the shared pi extension without modifying project files.
export function installCodespace({ piDir, bundledExtension }) {
  const extensionDir = join(piDir, 'extensions');
  const extension = join(extensionDir, 'codespace-bridge.ts');
  const existing = lstatSync(extension, { throwIfNoEntry: false });
  if (existing) {
    const link = existing.isSymbolicLink() ? readlinkSync(extension) : '';
    if (link !== bundledExtension && !/^\/nix\/store\/[^/]+-codespace-bridge\.ts$/.test(link)) {
      throw new Error('Refusing to replace unmanaged extension ' + extension);
    }
  }

  mkdirSync(extensionDir, { recursive: true });
  const temp = mkdtempSync(join(extensionDir, '.toolbelt-'));
  try {
    const candidate = join(temp, 'codespace-bridge.ts');
    symlinkSync(bundledExtension, candidate);
    renameSync(candidate, extension);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [piDir, bundledExtension] = process.argv.slice(2);
  if (!piDir || !bundledExtension || process.argv.length !== 4) {
    throw new Error('Usage: node install-codespace.mjs PI_DIR BUNDLED_EXTENSION');
  }
  installCodespace({ piDir, bundledExtension });
}
