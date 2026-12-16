#!/usr/bin/env python3
"""Build one web target into Vercel Build Output API v3, locally or in CI.

Only public frontend configuration enters the build. Dependencies must first be
installed with `npm --prefix frontend ci`. No credentials or deployment actions.
"""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parent.parent

def build(target, production=False):
    if production and os.environ.get("VERCEL_ENV") not in (None, "production"):
        raise SystemExit("Cannot create a production package in a preview environment")
    dirty = bool(subprocess.check_output(
        ['git', 'status', '--porcelain', '--untracked-files=normal', '--', 'frontend', 'scripts'], cwd=ROOT))
    if production and dirty:
        raise SystemExit("Production packages require committed web sources and build scripts")
    env = os.environ.copy()
    api = env.get('SEATMAP_PUBLIC_API_URL', 'https://casa-di-fratelli-api.onrender.com')
    if not api.startswith('https://'):
        raise SystemExit('Release API URL must use HTTPS')
    env.update(VITE_API_BASE_URL=api, VITE_COFEIN_API_BASE_URL=api,
               VITE_COFEIN_BOOKINGS_ENABLED='true')
    script = {'casa': 'build', 'cofein': 'build:cofein', 'admin': 'build:admin'}[target]
    subprocess.run(['npm', '--prefix', str(ROOT / 'frontend'), 'run', script], env=env, check=True)
    output = ROOT / '.vercel/output'
    if output.exists():
        shutil.rmtree(output)
    output.mkdir(parents=True)
    static = output / 'static'
    with tempfile.TemporaryDirectory(prefix='seatmap-package-') as temporary:
        package = Path(temporary) / 'release'
        if target == 'casa':
            shutil.copytree(ROOT / 'frontend/dist', static, ignore=shutil.ignore_patterns(
                'admin-role-*.jpeg', 'admin-push-sw.js', 'admin.webmanifest', 'cofein'))
            if list((static / 'assets').glob('AdminPage-*.js')):
                raise SystemExit('Public site must not contain the staff application')
            # Give crawlers and share previews the correct canonical on direct entry, before JS.
            base = 'https://casadifratelli.bg/'
            html = (static / 'index.html').read_text()
            if not production:
                html = html.replace('<html lang="bg"', '<html data-preview="true" lang="bg"')
                html = html.replace('content="index, follow, max-image-preview:large"',
                                    'content="noindex, nofollow, noarchive"')
                (static / 'index.html').write_text(html)
                (static / 'robots.txt').write_text('User-agent: *\nDisallow: /\n')
                (static / 'sitemap.xml').unlink(missing_ok=True)
            for path, label in [('menu', 'Меню'), ('reservation', 'Резервация'), ('privacy', 'Поверителност')]:
                page = html.replace('href="' + base + '"', 'href="' + base + path + '"')
                page = page.replace('property="og:url" content="' + base + '"',
                                    'property="og:url" content="' + base + path + '"')
                page = page.replace('<title>Casa di Fratelli |', '<title>' + label + ' | Casa di Fratelli |')
                (static / (path + '.html')).write_text(page)
            settings = json.loads((ROOT / 'frontend/vercel.json').read_text())
        else:
            packager = 'package-cofein-site.py' if target == 'cofein' else 'package-shared-admin.py'
            command = ['python3', str(ROOT / 'scripts' / packager), str(package)]
            if target == 'cofein' and production:
                command.append('--production')
            subprocess.run(command, stdout=subprocess.DEVNULL, check=True)
            settings = json.loads((package / 'vercel.json').read_text())
            (package / 'vercel.json').unlink()
            shutil.copytree(package, static)
    routes = []
    if target == 'casa':
        routes.append({'src': '/admin(?:/.*)?', 'status': 307,
                       'headers': {'Location': 'https://admin.seatmap.bg/r/casa-di-fratelli/admin'}})
        if not production:
            routes.append({'src': '/(.*)', 'headers': {'X-Robots-Tag': 'noindex, nofollow, noarchive'}, 'continue': True})
        routes.append({'src': '/(?:reservation-confirm|feedback)/?', 'headers': {
            'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Cache-Control': 'private, no-store',
            'Referrer-Policy': 'no-referrer'}, 'continue': True})
    for entry in settings.get('headers', []):
        routes.append({'src': entry['source'], 'headers': {h['key']: h['value'] for h in entry['headers']}, 'continue': True})
    routes.append({'handle': 'filesystem'})
    if target == 'casa':
        for path in ('menu', 'reservation', 'privacy'):
            routes.append({'src': '/' + path, 'dest': '/' + path + '.html'})
        routes.append({'src': '/.*', 'dest': '/index.html'})
    elif target == 'admin':
        routes.append({'src': '/r/[^/]+/admin(?:/.*)?', 'dest': '/index.html'})
    else:
        routes.append({'src': '/cofein-preview.html', 'dest': '/index.html'})
    (output / 'config.json').write_text(json.dumps({'version': 3, 'routes': routes}, indent=2) + '\n')
    commit = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
    (static / 'release.json').write_text(json.dumps({'application': target, 'commit': commit, 'api': api, 'dirty': dirty, 'production': production}, indent=2) + '\n')
    assert (static / 'index.html').is_file()
    assert list((static / 'assets').glob('*.js'))
    print(f'Release ready: {target}, commit {commit}, {output}')

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('target', choices=['casa', 'cofein', 'admin'])
    parser.add_argument('--production', action='store_true', help='Use production metadata for a clean release')
    args = parser.parse_args()
    build(args.target, args.production or os.environ.get('VERCEL_ENV') == 'production')
