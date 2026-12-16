#!/usr/bin/env python3
"""Package Cofein. Direct packages default to a non-indexable preview."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('destination', type=Path)
parser.add_argument('--production', action='store_true', help='Publish the canonical www.cofeinclub.com site')
args = parser.parse_args()
root = Path(__file__).resolve().parent.parent
build = root / 'frontend/dist-cofein'
destination = args.destination.resolve()
if destination.exists():
    parser.error('Destination already exists; use a fresh release directory.')
if not (build / 'cofein-preview.html').is_file():
    parser.error('Run npm run build:cofein with the intended API configuration first.')
destination.mkdir(parents=True)
for directory in ('assets', 'cofein'):
    shutil.copytree(build / directory, destination / directory)

page = (build / 'cofein-preview.html').read_text()
headers = [{'key': 'X-Content-Type-Options', 'value': 'nosniff'}]
if args.production:
    canonical = 'https://www.cofeinclub.com/'
    restaurant = {
        '@context': 'https://schema.org', '@type': 'Restaurant', '@id': canonical + '#restaurant',
        'url': canonical, 'name': 'Cofein Coffee Bar & Diner', 'telephone': '+359893300305',
        'image': canonical + 'cofein/terrace-1280.webp', 'hasMenu': canonical + '#menu',
        'acceptsReservations': True,
        'address': {'@type': 'PostalAddress', 'streetAddress': 'ул. „Орфей“ 24',
                    'addressLocality': 'Пловдив', 'addressCountry': 'BG'},
        'openingHours': 'Mo-Su 07:30-23:00',
    }
    preview = '<meta name="robots" content="noindex, nofollow"'
    if page.count(preview) != 1:
        parser.error('Cofein preview robots directive is missing or ambiguous')
    page = page.replace(preview, '<meta name="robots" content="index, follow, max-image-preview:large"')
    page = page.replace('</head>', f'''<link rel="canonical" href="{canonical}" />
    <meta property="og:url" content="{canonical}" />
    <meta property="og:title" content="Cofein Coffee Bar &amp; Diner · Пловдив" />
    <meta property="og:image" content="{restaurant['image']}" />
    <script type="application/ld+json">{json.dumps(restaurant, ensure_ascii=False)}</script>
  </head>''')
    (destination / 'sitemap.xml').write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
        f'<url><loc>{canonical}</loc></url></urlset>\n')
    robots = f'User-agent: *\nAllow: /\nSitemap: {canonical}sitemap.xml\n'
else:
    robots = 'User-agent: *\nDisallow: /\n'
    headers.append({'key': 'X-Robots-Tag', 'value': 'noindex, nofollow, noarchive'})
(destination / 'index.html').write_text(page)
(destination / 'robots.txt').write_text(robots)
(destination / 'vercel.json').write_text(json.dumps({
    'version': 2, 'framework': None, 'buildCommand': '', 'installCommand': '', 'outputDirectory': '.',
    'rewrites': [{'source': '/cofein-preview.html', 'destination': '/index.html'}],
    'headers': [{'source': '/(.*)', 'headers': headers}],
}, indent=2) + '\n')
print(json.dumps({'directory': str(destination), 'files': [
    {'path': str(file.relative_to(destination)), 'bytes': file.stat().st_size,
     'sha256': hashlib.sha256(file.read_bytes()).hexdigest()}
    for file in sorted(destination.rglob('*')) if file.is_file()
]}, ensure_ascii=False, indent=2))
