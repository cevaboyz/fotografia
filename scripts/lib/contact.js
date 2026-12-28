// The address that people write to when they want to use a photograph.
// The programs that collect addresses read pages and repositories: this one is in neither. It comes from a secret of
// the repository, the page carries it as numbers, and the script puts it together when somebody presses the key (see
// `address` in site/assets/app.js). It is a courtesy to a mailbox, not a safe: whoever presses the key reads it.

const FIRST_KEY = 91;

/** The address as the page carries it: the first key, then one number for each character. */
export function veil(address) {
  let key = FIRST_KEY;
  const codes = Array.from(address, (letter) => letter.charCodeAt(0) ^ (key = (key * 31 + 7) & 0xff));
  return [FIRST_KEY, ...codes];
}

/** CONTACT_EMAIL, when it is set. A mistake stops the build: requests would be lost without anybody knowing. */
export function contactFrom(env = process.env) {
  const address = (env.CONTACT_EMAIL ?? '').trim();
  if (!address) return null;
  // Never repeat the value: the log of a public repository can be read by anybody.
  if (!/^[a-z0-9._+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(address)) {
    throw new Error('CONTACT_EMAIL non è un indirizzo email: controlla il secret (solo l’indirizzo, senza nome né virgolette).');
  }
  return veil(address);
}
