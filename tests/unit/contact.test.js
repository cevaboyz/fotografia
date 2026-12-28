// The address for requests: in the page only as numbers, in the log never, and a mistake is noticed at once.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { loadConfig } from '../../scripts/lib/config.js';
import { contactFrom, veil } from '../../scripts/lib/contact.js';
import { buildSite } from '../../scripts/lib/site.js';

const ADDRESS = 'prova.foto+sito@posta.example.com';
let config;
let tmp;
before(async () => {
  config = await loadConfig();
  tmp = await mkdtemp(path.join(os.tmpdir(), 'contatto-'));
});
after(() => rm(tmp, { recursive: true, force: true }));

async function pages(name, contact) {
  const outDir = path.join(tmp, name);
  await buildSite({ outDir, variant: 'pages', config, mediaBaseUrl: null, share: null, year: '2026', contact });
  return Promise.all(['index.html', 'en/index.html'].map((page) => readFile(path.join(outDir, page), 'utf8')));
}
const carried = (html) => JSON.parse(/id="gallery-config">([\s\S]*?)<\/script>/.exec(html)[1]).contact;

test('the address is optional, and a mistake stops the build without repeating it', () => {
  assert.equal(contactFrom({}), null);
  assert.equal(contactFrom({ CONTACT_EMAIL: '  ' }), null); // what a workflow passes when the secret is not there
  assert.deepEqual(contactFrom({ CONTACT_EMAIL: ` ${ADDRESS}\n` }), veil(ADDRESS)); // pasted with a line break
  for (const wrong of [
    'prova',
    'prova@dominio',
    '"Nome" <nome@example.com>',
    'nome@example.com?bcc=altri@example.com',
    'a@b@example.com',
  ]) {
    assert.throws(
      () => contactFrom({ CONTACT_EMAIL: wrong }),
      (error) => /CONTACT_EMAIL/.test(error.message) && !error.message.includes(wrong),
    );
  }
});

test('the pages carry the address as numbers, never in clear, and always the same ones', async () => {
  const contact = veil(ADDRESS);
  for (const html of await pages('con', contact)) {
    assert.deepEqual(carried(html), contact);
    assert.ok(!html.includes('posta.example.com') && !html.includes('mailto:'));
  }
  // The same address gives the same page: otherwise every deploy would upload the site again.
  assert.deepEqual(veil(ADDRESS), contact);
  assert.ok(contact.every((code) => Number.isInteger(code) && code >= 0 && code <= 255));
});

test('without an address both pages lead to the contacts of the site, in their own language', async () => {
  const [it, en] = await pages('senza', null);
  assert.equal(carried(it), undefined);
  assert.equal(it.match(new RegExp(`href="${config.site.origin}/#contact" data-write`, 'g')).length, 2);
  assert.equal(en.match(new RegExp(`href="${config.site.origin}/en/#contact" data-write`, 'g')).length, 2);
});
