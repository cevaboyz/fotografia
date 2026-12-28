/* eslint-disable */
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
const dir = 'dist-demo/site-pages/assets/';
const file = dir + readdirSync(dir).find((name) => /^styles.*\.css$/.test(name));
const good = readFileSync(file, 'utf8');
const rule = /\n {2}\.roll__cur \{\n {4}animation: none;\n {2}\}\n/;
if (!rule.test(good)) throw new Error('regola non trovata');
const run = (name) => {
  const args = [
    'playwright',
    'test',
    '--project',
    'mobile',
    '--retries',
    '0',
    '--repeat-each',
    '40',
    '--reporter=line',
    '-g',
    'legend covers neither',
  ];
  const out = spawnSync('npx', args, { encoding: 'utf8' }).stdout;
  console.log(
    `PROVA ${name}: ${(out.match(/\d+ (?:passed|failed)/g) ?? []).join(', ')}; ${(out.match(/legend over \w+|getAnimations|Expected: 0/g) ?? []).length} segnalazioni`,
  );
  const why = [...new Set((out.match(/Error: (?:it|en).*|"legend over \w+"|Received: +\d+/g) ?? []).map((line) => line.trim()))];
  console.log(`   ${why.slice(0, 8).join(' | ')}`);
};
run('con la correzione');
// as it was: without the rule, and without the line of the test that asks for it
writeFileSync(file, good.replace(rule, '\n'));
const spec = 'tests/e2e/gallery.spec.js';
writeFileSync(
  spec,
  readFileSync(spec, 'utf8').replace(
    / +expect\(await title\(page\)\.evaluate\(\(words\) => words\.getAnimations\(\)\.length\)\)\.toBe\(0\);\n/,
    '',
  ),
);
run("com'era prima");
