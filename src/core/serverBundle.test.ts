import assert from 'node:assert/strict';
import { builtinModules } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';

/**
 * The Docker runner stage installs only `dependencies` (`npm ci --omit=dev`) and runs
 * `node dist/server.mjs`, which is bundled with `--packages=external`. Any package that the
 * bundle imports statically must therefore be a production dependency, or the container
 * crashes at startup with ERR_MODULE_NOT_FOUND. Dev-only tooling (playwright-core, vite)
 * may only be reached through dynamic `import()` guarded by a non-production check.
 */
function packageNameOf(specifier: string): string {
  if (specifier.startsWith('@')) return specifier.split('/').slice(0, 2).join('/');
  return specifier.split('/')[0];
}

test('production server bundle only statically imports production dependencies', async () => {
  const root = process.cwd();
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const prodDeps = new Set(Object.keys(pkg.dependencies || {}));
  const builtins = new Set(builtinModules.flatMap((m) => [m, `node:${m}`]));

  const result = await build({
    entryPoints: [path.join(root, 'server.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    packages: 'external',
    write: false,
    metafile: true,
    outfile: path.join(root, 'dist', 'server.test-bundle.mjs'),
    logLevel: 'silent',
  });

  const staticExternal = new Set<string>();
  for (const output of Object.values(result.metafile.outputs)) {
    for (const imp of output.imports) {
      if (imp.external && imp.kind === 'import-statement') staticExternal.add(imp.path);
    }
  }

  const missing = [...staticExternal]
    .filter((spec) => !builtins.has(spec) && !builtins.has(spec.split('/')[0]))
    .map(packageNameOf)
    .filter((name) => !prodDeps.has(name));

  assert.deepEqual(
    [...new Set(missing)],
    [],
    'These packages are imported at startup but are not production dependencies'
  );
});
