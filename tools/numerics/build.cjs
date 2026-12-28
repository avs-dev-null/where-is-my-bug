const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const output = path.resolve(__dirname, '../../js/vendor');
const { metafile } = esbuild.buildSync({
  absWorkingDir: __dirname,
  stdin: { resolveDir: __dirname, contents: `
    export { default as erfc } from '@stdlib/math-base-special-erfc';
    export { default as gammainc } from '@stdlib/math-base-special-gammainc';
    export { Matrix, CholeskyDecomposition, SingularValueDecomposition } from 'ml-matrix';
  ` },
  globalName: 'PlannerNumerics', format: 'iife', platform: 'browser', target: 'es2020',
  bundle: true, minify: true, metafile: true, legalComments: 'eof',
  banner: { js: '/*! Bundled and minified with esbuild. See LICENSES.txt and tools/numerics/build.cjs. */' },
  outfile: path.join(output, 'numerics.min.js')
});

// Group identical license texts, keeping each package version and attribution.
const licenses = new Map();
const packages = new Set(Object.keys(metafile.inputs).map(file =>
  file.match(/^node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0]).filter(Boolean));
for (const dir of [...packages].sort()) {
  const root = path.resolve(__dirname, dir);
  const { name, version } = require(path.join(root, 'package.json'));
  for (const filename of ['LICENSE', 'NOTICE']) {
    const file = path.join(root, filename);
    if (filename === 'NOTICE' && !fs.existsSync(file)) continue;
    const text = fs.readFileSync(file, 'utf8').trim();
    if (!licenses.has(text)) licenses.set(text, []);
    licenses.get(text).push(name + '@' + version);
  }
}
fs.writeFileSync(path.join(output, 'LICENSES.txt'), [...licenses].map(([text, names]) =>
  names.join('\n') + '\n\n' + text + '\n').join('\n'));
