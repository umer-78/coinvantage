// Bundles the 3D world (js/world/) with the parts of three.js it uses into one
// file, js/world/world.min.js, which is what the page loads. three.js used to
// come from a CDN whole, in a dozen files and about 420 KB compressed; the
// bundle is about 165 KB, comes with the site and works offline.
//
//   npm install && node tools/build-world.mjs
//
// Run it after changing anything in js/world/. The file starts with a hash of
// its sources, which tests/world.test.mjs compares, so a forgotten build fails.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const SOURCES = ['glsl.js', 'mapping.js', 'market.js', 'world.js'];
export const OUT = join(ROOT, 'js/world/world.min.js');

/** What the bundle was built from: the world's own files and the pinned three.js. */
export function sourceHash() {
  const h = createHash('sha256').update(JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).devDependencies.three);
  for (const f of SOURCES) h.update(readFileSync(join(ROOT, 'js/world', f)));
  return h.digest('hex').slice(0, 24);
}

/**
 * three.js names its objects with ids made from Math.random(). Nothing here
 * depends on them being unguessable, but they are ids all the same, so the
 * bundle draws them from the browser's secure generator.
 */
const secureIds = {
  name: 'three-secure-ids',
  setup(build) {
    build.onLoad({ filter: /three\.core\.js$/ }, ({ path }) => {
      const code = readFileSync(path, 'utf8');
      const contents = code.replace(/const (d[0-3]) = Math\.random\(\) \* 0xffffffff \| 0;/g, 'const $1 = crypto.getRandomValues( new Uint32Array( 1 ) )[ 0 ] | 0;');
      if (contents === code) throw new Error('three.js changed how it makes ids: update three-secure-ids');
      return { contents, loader: 'js' };
    });
  },
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { build } = await import('esbuild');
  const r = await build({
    entryPoints: [join(ROOT, 'js/world/world.js')],
    bundle: true, minify: true, format: 'esm', target: 'es2022', write: false, legalComments: 'eof',
    // the app's own modules stay the app's: the world reads the same market data the pages do
    external: ['../api/market.js', '../format.js'],
    plugins: [secureIds],
    banner: { js: `// Built from js/world/*.js by tools/build-world.mjs: do not edit. Sources ${sourceHash()}` },
  });
  writeFileSync(OUT, r.outputFiles[0].text);
  console.log(`js/world/world.min.js: ${(r.outputFiles[0].contents.length / 1024).toFixed(0)} KB`);
}
