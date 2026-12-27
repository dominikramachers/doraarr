#!/usr/bin/env python3
"""Prüft in echtem Docker, dass ein Managarr-Update auch den Updater erneuert und ein kaputter Updater zurückgesetzt wird.

Läuft mit einer lokalen Registry und deploy/compose.example.yml. Belegt die Ports 5000, 8420 und 8421,
deshalb nur auf einem Wegwerf-Rechner (z. B. GitHub-Runner) starten.
"""
import json
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
REPO = 'localhost:5000/managarr'
TOKEN = 'test-token-0123456789abcdef'


def sh(cmd, cwd=ROOT):
    print('+', cmd, flush=True)
    subprocess.run(cmd, shell=True, check=True, cwd=cwd)


def inspect(name):
    r = subprocess.run(['docker', 'inspect', name], capture_output=True, text=True)
    return json.loads(r.stdout)[0] if r.returncode == 0 else None


def healthy(name, tag):
    i = inspect(name)
    return bool(i) and i['Config']['Image'] == f'{REPO}:{tag}' and i['State'].get('Health', {}).get('Status') == 'healthy'


def wait(what, check, seconds):
    end = time.time() + seconds
    while time.time() < end:
        if check():
            print('OK:', what, flush=True)
            return
        time.sleep(5)
    raise SystemExit('FEHLER: ' + what)


def version(port):
    with urllib.request.urlopen(f'http://127.0.0.1:{port}/healthz', timeout=5) as r:
        return json.load(r)['version']


def update(tag):
    req = urllib.request.Request('http://127.0.0.1:8421/update', data=json.dumps({'tag': tag}).encode(), headers={'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=10) as r:
        assert r.status == 202, r.status


def helper_exit():
    i = inspect('managarr-updater-helper')
    return i['State']['ExitCode'] if i and i['State']['Status'] == 'exited' else None


def main():
    work = pathlib.Path(tempfile.mkdtemp())
    sh('docker run -d --name test-registry -p 5000:5000 registry:2')
    for v in ('1.0.0', '1.0.1'):
        sh(f'docker build -q --build-arg VERSION={v} -t {REPO}:{v} .')
    # 1.0.2: Die Oberfläche startet, der neue Updater beendet sich sofort
    broken = work / 'broken'
    broken.mkdir()
    (broken / 'Dockerfile').write_text(
        f'FROM {REPO}:1.0.1\nUSER root\n'
        "RUN sed -i '1i if (!process.argv.includes(\"--replace-updater\")) process.exit(1);' apps/server/dist/updater.js\n"
        'ENV APP_VERSION=1.0.2\nUSER 1000:1000\n'
    )
    sh(f'docker build -q -t {REPO}:1.0.2 {broken}')
    for v in ('1.0.0', '1.0.1', '1.0.2'):
        sh(f'docker push -q {REPO}:{v}')

    compose = (ROOT / 'deploy/compose.example.yml').read_text()
    compose = compose.replace('ghcr.io/dominikramachers/managarr', REPO).replace('/jellyfin/media:', './media:')
    (work / 'compose.yml').write_text(compose)
    gid = os.stat('/var/run/docker.sock').st_gid
    (work / '.env').write_text(f'MANAGARR_TAG=1.0.0\nDOCKER_GID={gid}\nUPDATER_TOKEN={TOKEN}\nALLOWED_IMAGE={REPO}\n')
    (work / 'data').mkdir()
    (work / 'media').mkdir()
    sh('sudo chown 1000:1000 data', work)
    try:
        sh('docker compose up -d', work)
        wait('Ausgangsstand 1.0.0', lambda: healthy('managarr', '1.0.0') and healthy('managarr-updater', '1.0.0'), 180)

        update('1.0.1')
        wait('Managarr läuft mit 1.0.1', lambda: healthy('managarr', '1.0.1'), 240)
        wait('Updater läuft mit 1.0.1', lambda: healthy('managarr-updater', '1.0.1'), 240)
        assert version(8420) == '1.0.1' and version(8421) == '1.0.1'
        wait('Hilfscontainer ist wieder weg', lambda: inspect('managarr-updater-helper') is None, 240)
        assert inspect('managarr-old') is None and inspect('managarr-updater-old') is None
        sh('docker compose ps', work)

        update('1.0.2')
        wait('Managarr läuft mit 1.0.2', lambda: healthy('managarr', '1.0.2'), 240)
        wait('Hilfscontainer meldet den Fehlschlag', lambda: helper_exit() == 1, 300)
        wait('Alter Updater 1.0.1 läuft wieder', lambda: healthy('managarr-updater', '1.0.1'), 180)
        assert version(8421) == '1.0.1'
        assert inspect('managarr-updater-old') is None
        print('Updater-Test bestanden')
    except BaseException:
        for c in ('managarr', 'managarr-updater', 'managarr-updater-helper'):
            subprocess.run(f'echo "--- {c}"; docker logs --tail 60 {c}', shell=True)
        raise
    finally:
        subprocess.run('docker compose down; docker rm -f managarr-updater-helper test-registry', shell=True, cwd=work)
        subprocess.run(['sudo', 'rm', '-rf', str(work)])


if __name__ == '__main__':
    sys.exit(main())
