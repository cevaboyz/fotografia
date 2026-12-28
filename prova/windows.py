"""TEMPORARY, never in main: types the commands of the instructions into real Windows consoles, as a person would.

Every key made here is thrown away, and no private part is ever printed: only what is true or false about it.
"""
import base64
import pathlib
import queue
import re
import subprocess
import sys
import threading
import time

import pyte
from winpty import PtyProcess

HOME = pathlib.Path.home()
KEY, PUB = HOME / 'chiave-galleria', HOME / 'chiave-galleria.pub'
PROMPT = re.compile(r'^(PS )?[A-Za-z]:\\[^>]*>\s*$')
results = []


def check(name, ok, note=''):
    results.append((name, bool(ok)))
    print(f"{'ok   ' if ok else 'NO   '} {name}{'  ' + note if note else ''}", flush=True)


class Window:
    def __init__(self, command, rows=60, columns=118):
        self.screen = pyte.Screen(columns, rows)
        self.stream = pyte.Stream(self.screen)
        self.pty = PtyProcess.spawn(command, cwd=str(HOME), dimensions=(rows, columns))
        self.screen.write_process_input = lambda data: self.pty.write(data)  # answers "where is the cursor?"
        self.chunks = queue.Queue()
        threading.Thread(target=self._read, daemon=True).start()

    def _read(self):
        try:
            while True:
                self.chunks.put(self.pty.read(4096))
        except (EOFError, ConnectionError, OSError):
            self.chunks.put(None)

    def drain(self, quiet=0.8, limit=60):
        """Feeds the screen until nothing has come for a while."""
        end, last = time.time() + limit, time.time()
        while time.time() < end:
            try:
                chunk = self.chunks.get(timeout=0.1)
                if chunk is None:
                    return
                self.stream.feed(chunk)
                last = time.time()
            except queue.Empty:
                if time.time() - last > quiet:
                    return

    def lines(self):
        rows = [line.rstrip() for line in self.screen.display]
        while rows and not rows[-1]:
            rows.pop()
        return rows

    def wait(self, pattern, limit=60):
        end = time.time() + limit
        while time.time() < end:
            self.drain(0.4, 5)
            rows = self.lines()
            if rows and re.search(pattern, rows[-1]):
                return True
        return False

    def ready(self, limit=60):
        return self.wait(PROMPT.pattern, limit)

    def type(self, text):
        self.pty.write(text + '\r')

    def run(self, text, limit=60):
        self.type(text)
        time.sleep(0.5)
        return self.ready(limit)

    def clear(self):
        self.run('cls')

    def close(self):
        self.pty.terminate(force=True)


def clipboard():
    out = subprocess.run(
        ['powershell', '-NoProfile', '-Command',
         '$t = Get-Clipboard -Raw; if ($null -ne $t) { [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($t)) }'],
        capture_output=True, text=True, timeout=60).stdout.strip()
    return base64.b64decode(out).decode('utf-16-le') if out else ''


def describe(text):
    crlf, lf = text.count('\r\n'), text.count('\n')
    first = repr(text[:1]) if text and not text.startswith(('-', 's')) else 'no'
    return f"righe={lf} CRLF={crlf} finisce-a-capo={text.endswith(chr(10))} segno-iniziale={first}"


def same(copied, file):
    return copied.replace('\r\n', '\n').strip('\n') == file.read_text('ascii').replace('\r\n', '\n').strip('\n')


def usable(copied):
    """What a browser field sends (LF), then what the gallery's delivery writes to a file: does ssh read that key?"""
    secret = copied.replace('\r\n', '\n')
    target = HOME / 'arrivata'
    target.write_bytes((secret + '\n').replace('\r', '').encode('utf-8'))
    try:
        got = subprocess.run(['ssh-keygen', '-y', '-P', '', '-f', str(target)], capture_output=True, text=True, timeout=60)
        return got.returncode == 0 and got.stdout.split()[:2] == PUB.read_text('ascii').split()[:2]
    finally:
        target.unlink()


def clean():
    for file in (KEY, PUB):
        file.unlink(missing_ok=True)


def whole_journey(name, command):
    print(f'\n=================== {name}', flush=True)
    clean()
    window = Window(command)
    check(f'{name}: si apre e aspetta un comando', window.ready(90))
    print('prima riga:', window.lines()[-1] if window.lines() else '(vuoto)')
    window.clear()

    window.type('ssh-keygen -t ed25519 -C "arrivo foto" -f chiave-galleria')
    first = window.wait(r'passphrase', 60)
    window.type('')
    second = window.wait(r'again', 60)
    window.type('')
    done = window.ready()
    print('--- schermo dopo il passo 1')
    print('\n'.join(window.lines()))
    print('---')
    check(f'{name}: due domande, due volte Invio', first and second and done)
    check(f'{name}: i due file ci sono', KEY.exists() and PUB.exists())
    if not (KEY.exists() and PUB.exists()):
        window.close()
        return
    check(f'{name}: il nome della chiave è quello', PUB.read_text('ascii').strip().endswith(' arrivo foto'))
    raw = KEY.read_bytes()
    print('file della chiave: righe', raw.count(b'\n'), 'CRLF', raw.count(b'\r\n'), 'finisce a capo', raw.endswith(b'\n'))

    window.clear()
    window.run('type chiave-galleria.pub | clip')
    quiet = [row for row in window.lines() if row and not PROMPT.search(row) and 'type chiave' not in row]
    public = clipboard()
    check(f'{name}: la parte pubblica negli appunti è quella', same(public, PUB) and public.startswith('ssh-ed25519 '), describe(public))
    check(f'{name}: non risponde nulla', not quiet, repr(quiet) if quiet else '')

    window.run('type chiave-galleria | clip')
    private = clipboard()
    check(f'{name}: la parte privata negli appunti è quella', same(private, KEY) and private.startswith('-----BEGIN OPENSSH'), describe(private))
    check(f'{name}: la chiave incollata funziona', usable(private))

    # A second try, with the files still there.
    window.clear()
    window.type('ssh-keygen -t ed25519 -C "arrivo foto" -f chiave-galleria')
    asks = window.wait(r'Overwrite|y/n', 60)
    before = PUB.read_text('ascii')
    window.type('y')
    again = window.wait(r'passphrase', 60)
    window.type('')
    window.wait(r'again', 60)
    window.type('')
    window.ready()
    print('--- schermo del secondo tentativo')
    print('\n'.join(window.lines()[:12]))
    print('---')
    check(f'{name}: chiede Overwrite, e con y la rifà', asks and again and PUB.read_text('ascii') != before)

    if name != 'Prompt dei comandi':
        window.run('Get-Content chiave-galleria | Set-Clipboard')
        other = clipboard()
        check(f'{name}: (alternativa) Set-Clipboard', same(other, KEY) and usable(other), describe(other))
    # A PC set to UTF-8: a mark at the beginning would spoil the key without being seen.
    window.run('chcp 65001')
    window.run('type chiave-galleria | clip')
    utf8 = clipboard()
    print('con UTF-8 (chcp 65001):', describe(utf8), 'funziona:', usable(utf8), flush=True)

    window.clear()
    window.run('del chiave-galleria, chiave-galleria.pub')
    print('--- schermo dopo del')
    print('\n'.join(window.lines()))
    print('---')
    check(f'{name}: i due file non ci sono più', not KEY.exists() and not PUB.exists())
    window.close()
    clean()


print(subprocess.run(
    ['powershell', '-NoProfile', '-Command',
     '$v = Get-ItemProperty "HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion"; "$($v.ProductName) $($v.DisplayVersion) build $($v.CurrentBuild)"; "PowerShell " + $PSVersionTable.PSVersion; (Get-Command ssh-keygen -All).Source; "utf8 di sistema: " + [Text.Encoding]::Default.CodePage'],
    capture_output=True, text=True).stdout)
print(subprocess.run(['ssh', '-V'], capture_output=True, text=True).stderr)

whole_journey('Windows PowerShell', 'powershell.exe -NoLogo -NoProfile')
whole_journey('PowerShell 7', 'pwsh.exe -NoLogo -NoProfile')
whole_journey('Prompt dei comandi', 'cmd.exe')

bad = [name for name, ok in results if not ok]
print(f'\n{len(results) - len(bad)} controlli riusciti su {len(results)}')
sys.exit(1 if bad else 0)
