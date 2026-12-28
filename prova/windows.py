"""TEMPORARY, never in main: types the commands of the instructions into real Windows consoles, as a person would.

Every key made here is thrown away, and no private part is ever printed: only what is true or false about it.
"""
import base64
import os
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
# The commands are the ones written in the instructions, read from there: what is tried is what a person will copy.
BLOCKS = re.findall(r'```powershell\n(.*?)```', pathlib.Path('arrivo/README.md').read_text('utf-8'), re.S)
CREATE, PUBLIC, PRIVATE, DELETE = [' '.join(block.split()) for block in BLOCKS]
PROMPT = re.compile(r'^(PS )?[A-Za-z]:\\[^>]*>\s*$')
results = []


def check(name, ok, note=''):
    results.append((name, bool(ok)))
    print(f"{'ok   ' if ok else 'NO   '} {name}{'  ' + note if note else ''}", flush=True)
    return bool(ok)


class Window:
    def __init__(self, command, rows=60, columns=118, cwd=HOME, env=None):
        self.screen = pyte.Screen(columns, rows)
        self.stream = pyte.Stream(self.screen)
        self.pty = PtyProcess.spawn(command, cwd=str(cwd), dimensions=(rows, columns), env=env)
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


def journey(name, command, cwd=HOME, home=HOME, utf8=False):
    """The whole of the instructions, in one window."""
    global KEY, PUB
    print(f'\n=================== {name}', flush=True)
    home.mkdir(parents=True, exist_ok=True)
    KEY, PUB = home / 'chiave-galleria', home / 'chiave-galleria.pub'
    for file in (KEY, PUB):
        file.unlink(missing_ok=True)
    env = {**os.environ, 'USERPROFILE': str(home), 'HOMEDRIVE': home.drive, 'HOMEPATH': str(home)[2:]}
    window = Window('cmd.exe' if utf8 else command, cwd=cwd, env=env)
    window.ready(90)
    if utf8:
        window.run('chcp 65001')
        window.run(command, 90)
    print('prima riga:', window.lines()[-1])
    window.clear()

    window.type(CREATE)
    first = window.wait(r'passphrase', 60)
    window.type('')
    second = window.wait(r'again', 60)
    window.type('')
    done = window.ready()
    print('--- schermo dopo il passo 1')
    print('\n'.join(window.lines()[:9]))
    print('---')
    if not check(f'{name}: due domande, due volte Invio, i due file ci sono', first and second and done and KEY.exists() and PUB.exists()):
        window.close()
        return

    window.clear()
    window.run(PUBLIC)
    copied = clipboard()
    check(f'{name}: passo 2, negli appunti la parte pubblica', same(copied, PUB) and copied.startswith('ssh-ed25519 '), describe(copied))
    window.run(PRIVATE)
    copied = clipboard()
    check(f'{name}: passo 3, negli appunti la parte privata', same(copied, KEY) and copied.startswith('-----BEGIN OPENSSH'), describe(copied))
    check(f'{name}: la chiave, com\'è incollata, funziona', usable(copied))
    said = [row for row in window.lines() if row and '| Set-Clipboard' not in row and not PROMPT.search(row)]
    check(f'{name}: i passi 2 e 3 non rispondono nulla', not said, repr(said) if said else '')

    window.clear()
    window.type(CREATE)
    asks = window.wait(r'y/n', 60)
    before = PUB.read_text('ascii')
    window.type('y')
    window.wait(r'passphrase', 60)
    window.type('')
    window.wait(r'again', 60)
    window.type('')
    window.ready()
    check(f'{name}: con i file già lì chiede Overwrite, e con y la rifà', asks and PUB.read_text('ascii') != before)

    window.clear()
    window.run(DELETE)
    said = [row for row in window.lines() if row and 'Remove-Item' not in row and not PROMPT.search(row)]
    check(f'{name}: passo 5, i due file non ci sono più e non risponde nulla', not KEY.exists() and not PUB.exists() and not said, repr(said) if said else '')
    window.close()


for line in (CREATE, PUBLIC, PRIVATE, DELETE):
    print('comando:', line)
five, seven = 'powershell.exe -NoLogo -NoProfile', 'pwsh.exe -NoLogo -NoProfile'
system = pathlib.Path(os.environ['SystemRoot']) / 'System32'
spaced = HOME / 'prova' / 'Nome Cognomè'
journey('Windows PowerShell', five)
journey('PowerShell 7', seven)
journey('Windows PowerShell, aperto in System32', five, cwd=system)
journey('Windows PowerShell, PC in UTF-8', five, utf8=True)
journey('PowerShell 7, PC in UTF-8', seven, utf8=True)
journey('Windows PowerShell, cartella con spazio e accento', five, home=spaced)
journey('PowerShell 7, cartella con spazio e accento', seven, home=spaced)

bad = [name for name, ok in results if not ok]
print(f'\n{len(results) - len(bad)} controlli riusciti su {len(results)}')
sys.exit(1 if bad else 0)
