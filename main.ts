import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildRadarModel, parseSnapshot, selfCheckBoard } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

function parseArgs(argv: string[]): { inputPath: string } {
  let inputPath = '/input/snapshot.json';
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--input' && i + 1 < argv.length) {
      inputPath = argv[++i];
    } else if (arg.startsWith('--input=')) {
      inputPath = arg.slice('--input='.length);
    }
  }
  return { inputPath };
}

function resolveSnapshotFile(inputPath: string): string {
  const abs = resolve(inputPath);
  if (existsSync(abs) && statSync(abs).isDirectory()) {
    return join(abs, 'snapshot.json');
  }
  return abs;
}

function copyTreeDeterministic(srcDir: string, dstDir: string): void {
  mkdirSync(dstDir, { recursive: true });
  const entries = readdirSync(srcDir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  );
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const srcPath = join(srcDir, entry.name);
    const dstPath = join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyTreeDeterministic(srcPath, dstPath);
    } else if (entry.isFile()) {
      cpSync(srcPath, dstPath, { dereference: false, preserveTimestamps: false });
    }
  }
}

function main(): void {
  const repoDir = import.meta.dirname ?? process.cwd();
  const { inputPath } = parseArgs(process.argv.slice(2));
  const snapshotFile = resolveSnapshotFile(inputPath);
  const outputDir = resolve(process.env.MAKEFUN_OUTPUT_DIR || '/output');

  const rawSnapshot = readFileSync(snapshotFile, 'utf8');
  const snapshot = parseSnapshot(rawSnapshot);
  const result = buildRadarModel(snapshot);
  selfCheckBoard(snapshot, result);

  mkdirSync(outputDir, { recursive: true });

  const boardPath = join(outputDir, 'board.json');
  writeFileSync(boardPath, JSON.stringify(result.board, null, 2) + '\n', 'utf8');

  const radarPayload = {
    as_of: result.as_of,
    source: result.source,
    floor_usd: result.floor_usd,
    counts: result.counts,
    model: result.model,
    watchlist: result.watchlist,
    rows: result.rows,
  };
  const dataJsPath = join(outputDir, 'data.js');
  writeFileSync(dataJsPath, `window.RADAR = ${JSON.stringify(radarPayload)};\n`, 'utf8');

  const srcDashboard = join(repoDir, 'dashboard');
  if (!existsSync(srcDashboard)) {
    throw new Error(`Missing dashboard/ directory at ${srcDashboard}`);
  }
  const dstDashboard = join(outputDir, 'dashboard');
  rmSync(dstDashboard, { recursive: true, force: true });
  copyTreeDeterministic(srcDashboard, dstDashboard);

  const srcScreenshots = join(repoDir, 'screenshots');
  if (!existsSync(srcScreenshots)) {
    throw new Error(`Missing screenshots/ directory at ${srcScreenshots}`);
  }
  const dstScreenshots = join(outputDir, 'screenshots');
  rmSync(dstScreenshots, { recursive: true, force: true });
  copyTreeDeterministic(srcScreenshots, dstScreenshots);

  const dossierBytes = buildDossier(outputDir, {
    text_max_bytes: 65536,
    screenshots: { max: 4, max_bytes: 524288 },
    dashboard: { max_files: 400, max_bytes: 4194304 },
  });
  const dossierPath = join(outputDir, 'dossier.json');
  writeFileSync(dossierPath, dossierBytes);

  const top = result.rows[0];
  console.log(
    [
      `TokenRadar built as_of=${result.as_of}`,
      `protocols=${result.counts.total_protocols} calibration=${result.counts.token_calibration_protocols} watchlist=${result.counts.watchlist_total} board_rows=${result.counts.board_rows}`,
      `market_median=${result.model.market_median.toFixed(6)} rank1=${top.slug} ($${top.implied_value_usd.toLocaleString('en-US')})`,
      `outputs: ${boardPath}, ${dataJsPath}, ${dossierPath}`,
    ].join(' | '),
  );
}

main();
