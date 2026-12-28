"""TEMPORARY, never in main: Windows PowerShell on a console that was already in UTF-8 when it started, where an invisible
mark (BOM) could come before the key. With and without what the gallery's delivery takes away."""
import sys

sys.argv = ['utf8']
source = open('prova/windows.py', encoding='utf-8').read().split("\nprint(subprocess.run(\n")[0]
exec(compile(source, 'windows.py', 'exec'))

clean()
window = Window('cmd.exe')
window.ready()
window.run('chcp 65001')
window.run('powershell.exe -NoLogo -NoProfile', 90)
window.type('ssh-keygen -t ed25519 -C "arrivo foto" -f chiave-galleria')
window.wait('passphrase'); window.type(''); window.wait('again'); window.type(''); window.ready()
window.run('type chiave-galleria.pub | clip')
print('pubblica:', describe(clipboard()))
window.run('type chiave-galleria | clip')
copied = clipboard()
print('privata:', describe(copied), 'comincia con BOM:', copied.startswith('\ufeff'))
print('come arriva ora: funziona =', usable(copied))
print('togliendo il segno: funziona =', usable(copied.lstrip('\ufeff')))
window.close()
clean()
