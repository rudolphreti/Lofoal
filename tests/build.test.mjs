import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, cp, readdir, readFile, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, parse } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { pages } from '../templates.ts';
import { albumTemplates } from '../album-templates.ts';

const images = [...pages, ...albumTemplates.map((template) => template.file)];
const entries = ['index.html', 'index-album.html'];

async function readGraph(dir) {
  const built = await readdir(join(dir, 'dist', 'assets'));
  const graph = new Map();
  for (const entry of entries) {
    const html = await readFile(join(dir, 'dist', entry), 'utf8');
    const script = html.match(/<script type="module"[^>]*src="\.\/(assets\/[^"]+)"/)?.[1];
    assert.ok(script, `${entry} loads a relative module under a Pages project path`);
    assert.ok(built.includes(parse(script).base));
    graph.set(entry, script);
  }
  for (const source of images) {
    const { name, ext } = parse(source);
    const file = built.find((candidate) => candidate.startsWith(`${name}-`) && candidate.endsWith(ext));
    assert.ok(file, `${source} has a versioned URL`);
    const original = await readFile(join(dir, source));
    assert.deepEqual(await readFile(join(dir, 'dist', 'assets', file)), original);
    assert.deepEqual(await readFile(join(dir, 'dist', source)), original);
    graph.set(source, file);
  }
  return graph;
}

test('builds both Pages entries and invalidates the production URL of a changed template', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'logbuch-build-'));
  const directory = new URL('../', import.meta.url);
  try {
    const files = await readdir(directory);
    const source = files.filter((file) => /\.(ts|tsx|html|css)$/.test(file));
    await mkdir(join(dir, 'klassenfotoalbum'));
    for (const file of ['package.json', ...source, ...images]) {
      await cp(new URL(file, directory), join(dir, file));
    }
    await symlink(fileURLToPath(new URL('node_modules', directory)), join(dir, 'node_modules'), 'junction');
    const vite = join(dir, 'node_modules', 'vite', 'bin', 'vite.js');
    const build = () => execFileSync(process.execPath, [vite, 'build', '--logLevel', 'error'], { cwd: dir });

    build();
    const original = await readGraph(dir);
    build();
    assert.deepEqual(await readGraph(dir), original, 'unchanged inputs keep stable URLs');

    const changed = join(dir, pages[0]);
    await writeFile(changed, Buffer.concat([await readFile(changed), Buffer.from('changed fixture')]));
    build();
    const updated = await readGraph(dir);
    assert.notEqual(updated.get(pages[0]), original.get(pages[0]));
    assert.notEqual(updated.get('index.html'), original.get('index.html'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
