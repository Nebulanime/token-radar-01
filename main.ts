import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRadar, parseSnapshot, renderDataJs, validateBoard } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const ROOT_DIR = fileURLToPath(new URL('.', import.meta.url));
const DOSSIER_TEXT_CAP = 65_536;
const DOSSIER_SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const DOSSIER_DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };
const SAFE_ASSET_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function readCliFlag(flag: string, fallback: string): string {
  const idx = process.argv.indexOf(`--${flag}`);
  if (idx >= 0 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1]!;
  }
  const prefix = `--${flag}=`;
  const eqArg = process.argv.find((entry) => entry.startsWith(prefix));
  return eqArg !== undefined ? eqArg.slice(prefix.length) : fallback;
}

function resolveSnapshotPath(inputSpec: string): string {
  return inputSpec.endsWith('.json') ? inputSpec : join(inputSpec, 'snapshot.json');
}

function mirrorDirectory(sourceDir: string, targetDir: string): string[] {
  if (!existsSync(sourceDir)) return [];
  mkdirSync(targetDir, { recursive: true });
  const names = readdirSync(sourceDir).sort();
  const copied: string[] = [];
  for (const name of names) {
    if (name.startsWith('.')) continue;
    const srcPath = join(sourceDir, name);
    if (!statSync(srcPath).isFile()) continue;
    copyFileSync(srcPath, join(targetDir, name));
    copied.push(name);
  }
  return copied;
}

function run(): void {
  const inputPath = resolveSnapshotPath(readCliFlag('input', '/input/snapshot.json'));
  if (!existsSync(inputPath)) {
    process.stderr.write(`Error: snapshot file not found at ${inputPath}\n`);
    process.exit(2);
  }

  const outputDir = readCliFlag('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
  const snapshot = parseSnapshot(readFileSync(inputPath, 'utf8'));
  const { board, radar } = buildRadar(snapshot);
  const errorMsg = validateBoard(board, snapshot);
  if (errorMsg !== null) {
    process.stderr.write(`Error: board validation failed: ${errorMsg}\n`);
    process.exit(1);
  }

  mkdirSync(outputDir, { recursive: true });

  const boardPath = join(outputDir, 'board.json');
  const dataPath = join(outputDir, 'data.js');
  writeFileSync(boardPath, `${JSON.stringify({ rows: board })}\n`, 'utf8');
  writeFileSync(dataPath, renderDataJs(radar), 'utf8');

  const dashFiles = mirrorDirectory(join(ROOT_DIR, 'dashboard'), join(outputDir, 'dashboard'));
  if (!dashFiles.includes('index.html')) {
    process.stderr.write('Error: dashboard/index.html is missing\n');
    process.exit(1);
  }

  const shotFiles = mirrorDirectory(join(ROOT_DIR, 'screenshots'), join(outputDir, 'screenshots'));
  if (shotFiles.length < 3 || shotFiles.length > 4) {
    process.stderr.write(`Error: screenshots/ must contain 3 to 4 images, found ${shotFiles.length}\n`);
    process.exit(1);
  }
  for (const fileName of shotFiles) {
    if (!SAFE_ASSET_NAME.test(fileName)) {
      process.stderr.write(`Error: invalid screenshot filename: ${fileName}\n`);
      process.exit(1);
    }
  }

  const dossierPath = join(outputDir, 'dossier.json');
  const dossierJson = buildDossier(outputDir, {
    text_max_bytes: DOSSIER_TEXT_CAP,
    screenshots: DOSSIER_SCREENSHOT_CAPS,
    dashboard: DOSSIER_DASHBOARD_CAPS,
  });
  writeFileSync(dossierPath, dossierJson);

  process.stdout.write(
    `token-radar: ${snapshot.protocols.length} protocols | ${snapshot.watchlist.length} watchlist | ${board.length} board rows (${radar.below_floor_count} below floor) | ${radar.live_token_total} live excluded | market median ${radar.market_median.toFixed(4)}\n` +
      `token-radar: outputs written to ${boardPath}, ${dataPath}, ${join(outputDir, 'dashboard')} (${dashFiles.length} files), ${join(outputDir, 'screenshots')} (${shotFiles.length} images), ${dossierPath}\n`,
  );
}

run();
