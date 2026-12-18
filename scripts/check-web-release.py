#!/usr/bin/env python3
"""Check the packaged routes and target metadata, not the Vite source templates."""
import argparse
import json
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path


class Head(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.canonical = []
        self.robots = []
        self.json_ld = []
        self.in_json = False
        self.feed(path.read_text(encoding="utf-8"))

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if tag == 'meta' and values.get('name') == 'robots':
            self.robots.append(values['content'].lower())
        if tag == 'link' and values.get('rel') == 'canonical':
            self.canonical.append(values['href'])
        if tag == 'script':
            self.in_json = values.get('type') == 'application/ld+json'

    def handle_data(self, data):
        if self.in_json:
            self.json_ld.append(json.loads(data))

    def handle_endtag(self, tag):
        if tag == 'script':
            self.in_json = False


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('target', choices=['casa', 'admin', 'cofein'])
parser.add_argument('--production', action='store_true')
args = parser.parse_args()
out = Path(__file__).resolve().parents[1] / '.vercel' / 'output'
static = out / 'static'
routes = json.loads((out / 'config.json').read_text())['routes']
release = json.loads((static / 'release.json').read_text())
assert release['application'] == args.target
assert release['production'] == args.production
assert not release['dirty'], 'Verify must run from committed web sources'
page = Head(static / 'index.html')
robots = (static / 'robots.txt').read_text().splitlines()
tags = [value.lower() for route in routes if route.get('src') in ('/(.*)', '/.*')
        for key, value in route.get('headers', {}).items()
        if key.lower() == 'x-robots-tag']
if args.target == 'casa':
    private = next(r['headers'] for r in routes if 'reservation-confirm' in r.get('src', ''))
    assert 'no-store' in private['Cache-Control'] and 'noindex' in private['X-Robots-Tag']
models = list(static.glob('assets/lunch-ocr-*/bul.traineddata.gz'))
if args.target == 'admin':
    assert len(models) == 1, 'One local OCR model is required'
    for name in ('worker.min.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-lstm.wasm.js', 'licenses.txt'):
        assert (models[0].parent / name).is_file()
else:
    assert not list(static.glob('assets/lunch-ocr-*')), 'Staff OCR is only for the admin site'
if args.target == 'admin' or not args.production:
    assert 'Disallow: /' in robots and any('noindex' in value for value in tags)
    if args.target == 'cofein':
        assert any('noindex' in value for value in page.robots) and not page.canonical
    elif args.target == 'admin':
        for module in ('InventoryModule', 'MarketingModule', 'MaintenanceModule'):
            assert list(static.glob(f'assets/{module}-*.js')), f'{module} should load on demand'
        assert any('/admin' in r.get('src', '') and r.get('dest') == '/index.html' for r in routes)
    elif args.target == 'casa':
        for name in ('index', 'menu', 'reservation', 'privacy'):
            path = static / (name + '.html')
            assert 'data-preview="true"' in path.read_text()
            assert any('noindex' in value for value in Head(path).robots)
    assert not (static / 'sitemap.xml').exists()
else:
    url = 'https://www.cofeinclub.com/' if args.target == 'cofein' else 'https://casadifratelli.bg/'
    assert page.canonical == [url]
    assert page.robots and all('noindex' not in value for value in page.robots + tags)
    assert 'Disallow: /' not in robots and 'Sitemap: ' + url + 'sitemap.xml' in robots
    sitemap = ET.parse(static / 'sitemap.xml')
    assert url in [node.text for node in sitemap.findall('.//{*}loc')]
    assert any(data.get('@type') == 'Restaurant' and data.get('url') == url for data in page.json_ld)
    assert not list(static.glob('assets/AdminPage-*.js'))
    if args.target == 'casa':
        for name in ('reservation', 'menu', 'privacy'):
            assert Head(static / (name + '.html')).canonical == [url + name]
            assert any(r.get('src') == '/' + name and r.get('dest') == '/' + name + '.html' for r in routes)
        assert routes[0].get('headers', {}).get('Location') == 'https://admin.seatmap.bg/r/casa-di-fratelli/admin'
print('Verified', args.target, 'production' if args.production else 'preview')
