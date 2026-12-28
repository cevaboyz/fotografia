"""TEMPORARY, never in main: what an Italian Windows 11 really shows, to draw it as it is. Nothing here is a real key."""
import base64
import ctypes
import io
import subprocess
import time

import mss
from PIL import Image

user32 = ctypes.windll.user32
WIN, V, ESC, ENTER, UP = 0x5B, 0x56, 0x1B, 0x0D, 2


def press(*codes):
    for code in codes:
        user32.keybd_event(code, 0, 0, 0)
        time.sleep(0.05)
    for code in reversed(codes):
        user32.keybd_event(code, 0, UP, 0)
        time.sleep(0.05)


def write(text):
    for letter in text:
        press(user32.VkKeyScanW(ord(letter)) & 0xFF)


def shot(name, wait=3.0):
    time.sleep(wait)
    try:
        with mss.mss() as screen:
            raw = screen.grab(screen.monitors[1])
        image = Image.frombytes('RGB', raw.size, raw.bgra, 'raw', 'BGRX')
        image.thumbnail((1280, 960))
        buffer = io.BytesIO()
        image.convert('P', palette=Image.Palette.ADAPTIVE, colors=64).save(buffer, 'PNG', optimize=True)
        data = base64.b64encode(buffer.getvalue()).decode()
        print(f'@@INIZIO {name} {raw.size}')
        for start in range(0, len(data), 3000):
            print('@@' + data[start:start + 3000])
        print(f'@@FINE {name}', flush=True)
    except Exception as error:  # noqa: BLE001
        print(f'@@NIENTE {name}: {error!r}', flush=True)


def shell(command):
    return subprocess.run(command, shell=True, capture_output=True, text=True, timeout=120)


def powershell(command):
    return subprocess.run(['powershell', '-NoProfile', '-Command', command], capture_output=True, text=True, timeout=60)


def history(on):
    shell(rf'reg add HKCU\Software\Microsoft\Clipboard /v EnableClipboardHistory /t REG_DWORD /d {int(on)} /f')


print(powershell('Get-Process | Where-Object MainWindowTitle | Select-Object Name, MainWindowTitle | Format-Table -AutoSize | Out-String').stdout)
# The first sign-in page of a new machine covers everything: it is closed without answering it.
for name in ('WWAHost', 'UserOOBEBroker', 'CloudExperienceHostBroker', 'ServerManager'):
    shell(f'taskkill /f /im {name}.exe')
time.sleep(4)
if 'explorer.exe' not in shell('tasklist').stdout.lower():
    subprocess.Popen('explorer.exe')
    time.sleep(8)
shot('scrivania', 1)
history(False)
powershell('start ms-settings:clipboard')
shot('impostazioni-spenta', 10)
history(True)
time.sleep(2)
for text in ('CHIAVE_GALLERIA', 'ssh-ed25519 AAAA arrivo foto', '-----BEGIN (prova)-----'):
    powershell(f"Set-Clipboard '{text}'")
    time.sleep(1.5)
shell('taskkill /im SystemSettings.exe /f')
powershell('start ms-settings:clipboard')
shot('impostazioni-accesa', 8)
shell('taskkill /im SystemSettings.exe /f')
press(WIN, V)
shot('appunti-accesa', 5)
press(ESC)
press(WIN)
time.sleep(3)
write('powershell')
shot('ricerca', 6)
press(ENTER)
shot('finestra', 8)
print(shell('tasklist | findstr /i "explorer SystemSettings TextInputHost SearchHost StartMenu powershell WindowsTerminal conhost"').stdout)
