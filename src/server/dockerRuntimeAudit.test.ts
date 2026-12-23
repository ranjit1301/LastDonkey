import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');

function extractModuleSpecifiers(source: string): string[] {
  const stripped = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

  const specifiers: string[] = [];
  // Fresh RegExp instances per call prevent shared lastIndex corruption during recursive traversal
  const staticFromRe =
    /^\s*(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]\s*;?/gm;
  for (const match of stripped.matchAll(staticFromRe)) {
    const spec = match[1];
    if (spec) specifiers.push(spec);
  }

  const dynamicImportRe = /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const match of stripped.matchAll(dynamicImportRe)) {
    const spec = match[1];
    if (spec) specifiers.push(spec);
  }

  return specifiers;
}

function collectTransitiveServerImports(entryRelPath: string): {
  localFiles: Set<string>;
  externalPackages: Set<string>;
  extensionlessRelativeImports: Array<{ from: string; specifier: string }>;
} {
  const localFiles = new Set<string>();
  const externalPackages = new Set<string>();
  const extensionlessRelativeImports: Array<{ from: string; specifier: string }> = [];

  const visit = (absPath: string) => {
    const normalizedRel = path.relative(REPO_ROOT, absPath).split(path.sep).join('/');
    if (localFiles.has(normalizedRel)) return;
    localFiles.add(normalizedRel);

    const source = fs.readFileSync(absPath, 'utf8');
    const specifiers = extractModuleSpecifiers(source);

    for (const specifier of specifiers) {
      if (specifier.startsWith('.')) {
        if (
          !specifier.endsWith('.ts') &&
          !specifier.endsWith('.js') &&
          !specifier.endsWith('.json')
        ) {
          extensionlessRelativeImports.push({ from: normalizedRel, specifier });
        }
        const resolvedBase = path.resolve(path.dirname(absPath), specifier);
        const candidates = [
          resolvedBase,
          `${resolvedBase}.ts`,
          path.join(resolvedBase, 'index.ts'),
        ];
        const target = candidates.find((c) => fs.existsSync(c) && fs.statSync(c).isFile());
        assert.ok(
          target,
          `Unresolved relative server import "${specifier}" from "${normalizedRel}"`
        );
        visit(target);
      } else if (!specifier.startsWith('node:')) {
        const pkgName = specifier.startsWith('@')
          ? specifier.split('/').slice(0, 2).join('/')
          : specifier.split('/')[0];
        externalPackages.add(pkgName);
      }
    }
  };

  visit(path.resolve(REPO_ROOT, entryRelPath));
  return { localFiles, externalPackages, extensionlessRelativeImports };
}

function parseRunnerCopySources(dockerfileContent: string): string[] {
  const runnerStageIdx = dockerfileContent.search(/FROM\s+\S+\s+AS\s+runner/i);
  assert.ok(runnerStageIdx >= 0, 'Dockerfile must define a "runner" stage');
  const runnerStage = dockerfileContent.slice(runnerStageIdx);

  const copiedPaths: string[] = [];
  const copyRe = /^COPY\s+.*--from=builder\s+(?:--chown=\S+\s+)?\/app\/(\S+)\s+(\S+)/gm;
  for (const match of runnerStage.matchAll(copyRe)) {
    copiedPaths.push(match[1].replace(/\/+$/, ''));
  }
  return copiedPaths;
}

describe('Docker Production Runtime Dependency Audit', () => {
  it('copies every direct and transitive local file imported by server.ts into the Docker runner stage', () => {
    const dockerfile = fs.readFileSync(path.join(REPO_ROOT, 'Dockerfile'), 'utf8');
    const copiedSources = parseRunnerCopySources(dockerfile);
    const { localFiles, extensionlessRelativeImports } = collectTransitiveServerImports('server.ts');

    assert.equal(
      extensionlessRelativeImports.length,
      0,
      `Node 22 native TypeScript requires explicit .ts extensions on relative imports: ${JSON.stringify(extensionlessRelativeImports)}`
    );

    assert.equal(
      localFiles.has('src/lib/tableEmojis.ts'),
      true,
      'Audit must include src/lib/tableEmojis.ts in transitive server graph'
    );
    assert.ok(
      localFiles.size >= 15,
      `Expected complete transitive server graph (>=15 files), got ${localFiles.size}`
    );

    const missingFromDocker: string[] = [];
    for (const relFile of localFiles) {
      const covered = copiedSources.some(
        (copied) => relFile === copied || relFile.startsWith(`${copied}/`)
      );
      if (!covered) {
        missingFromDocker.push(relFile);
      }
    }

    assert.deepEqual(
      missingFromDocker,
      [],
      `Dockerfile runner stage is missing required server runtime files: ${missingFromDocker.join(', ')}`
    );
  });

  it('declares every external package imported by server.ts in package.json production dependencies', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
    };
    const prodDeps = new Set(Object.keys(pkg.dependencies ?? {}));
    const { externalPackages } = collectTransitiveServerImports('server.ts');

    assert.equal(externalPackages.has('express'), true);
    assert.equal(externalPackages.has('ws'), true);
    assert.equal(externalPackages.has('@libsql/client'), true);

    const missingProdDeps = Array.from(externalPackages).filter((name) => !prodDeps.has(name));
    assert.deepEqual(
      missingProdDeps,
      [],
      `Server imports packages missing from package.json dependencies (omitted by npm ci --omit=dev): ${missingProdDeps.join(', ')}`
    );
  });

  it('keeps package-lock.json in sync with package.json including sharp and optional platform binaries', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const lock = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package-lock.json'), 'utf8')) as {
      lockfileVersion?: number;
      packages?: Record<
        string,
        {
          version?: string;
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
          optionalDependencies?: Record<string, string>;
        }
      >;
    };

    assert.equal(lock.lockfileVersion, 3, 'Expected lockfileVersion 3 for npm 10 / Node 22');
    const rootEntry = lock.packages?.[''];
    assert.ok(rootEntry, 'Expected root package entry in package-lock.json');
    assert.deepEqual(
      rootEntry.dependencies,
      pkg.dependencies,
      'package-lock.json root dependencies are out of sync with package.json'
    );
    assert.deepEqual(
      rootEntry.devDependencies,
      pkg.devDependencies,
      'package-lock.json root devDependencies are out of sync with package.json'
    );

    const sharpEntry = lock.packages?.['node_modules/sharp'];
    assert.ok(sharpEntry?.version, 'Expected node_modules/sharp in package-lock.json');
    assert.equal(sharpEntry.version, '0.35.6');

    const allDeclared = {
      ...(pkg.dependencies ?? {}),
      ...(pkg.devDependencies ?? {}),
    };
    const missingLocked = Object.keys(allDeclared).filter(
      (name) => !lock.packages?.[`node_modules/${name}`]
    );
    assert.deepEqual(
      missingLocked,
      [],
      `Packages missing from package-lock.json: ${missingLocked.join(', ')}`
    );

    for (const optName of Object.keys(sharpEntry.optionalDependencies ?? {})) {
      assert.ok(
        lock.packages?.[`node_modules/${optName}`],
        `Missing sharp optional platform package in lockfile: ${optName}`
      );
    }

    const dockerfile = fs.readFileSync(path.join(REPO_ROOT, 'Dockerfile'), 'utf8');
    assert.ok(dockerfile.includes('RUN npm ci --no-audit --no-fund'));
    assert.ok(dockerfile.includes('RUN npm ci --omit=dev --no-audit --no-fund'));
  });
});
