#!/usr/bin/env python3
"""Read-only validation of the Cofein website menu and an optional saved API response."""
import argparse
from collections import defaultdict
from decimal import Decimal
import json
from pathlib import Path
import sys
import unicodedata

DATA = Path(__file__).resolve().parents[1] / 'frontend/src/apps/cofein/data'
PENDING = 'cold-drinks-ice-frappe'


def require(valid, reason):
    if not valid:
        raise ValueError(reason)


def read_rows(path):
    def unique_keys(pairs):
        values = dict(pairs)
        require(len(values) == len(pairs), f'{path.name}: duplicate JSON key')
        return values

    rows = json.loads(path.read_text(encoding='utf-8'), parse_float=Decimal, object_pairs_hook=unique_keys)
    require(isinstance(rows, list) and all(isinstance(row, dict) for row in rows),
            f'{path.name}: expected an array of objects')
    return rows


def field(row, key, location, allow_empty=False):
    value = row.get(key)
    require(isinstance(value, str) and (allow_empty or value.strip()), f'{location}: invalid {key}')
    return value.strip()


def money(value, location):
    require(type(value) in (int, Decimal) and value > 0 and
            Decimal(value).normalize().as_tuple().exponent >= -2, f'{location}: expected positive price in whole cents')
    return value


def unique(value, seen, location):
    require(value not in seen, f'{location}: duplicate {value}')
    seen.add(value)


def site_rows(root):
    allergens = set()
    for row in read_rows(root / 'menu-allergens.json'):
        key = row.get('id')
        require(type(key) is int and key > 0, 'invalid allergen id')
        unique(key, allergens, 'allergen id')
        field(row, 'label', f'allergen {key}')
    require(allergens, 'empty allergen glossary')

    rows, ids = [], set()
    for section, department in [('food', 'Kitchen'), ('drinks', 'Bar')]:
        categories = set()
        for category in read_rows(root / f'menu-{section}.json'):
            group = field(category, 'id', section)
            unique(group, categories, section)
            field(category, 'label', group)
            items = category.get('items')
            require(isinstance(items, list) and items, f'{group}: empty or invalid items')
            for item in items:
                require(isinstance(item, dict), f'{group}: expected an item object')
                key = field(item, 'id', group)
                unique(key, ids, 'site id')
                refs = item.get('allergenIds', [])
                require(isinstance(refs, list) and all(type(i) is int and i in allergens for i in refs)
                        and len(set(refs)) == len(refs), f'{key}: unknown, invalid or duplicate allergen')
                money(item.get('priceBgn'), f'{key} BGN')
                require('priceEur' in item, f'{key}: missing priceEur')
                price = item['priceEur']
                if price is None and key == PENDING:
                    print(f'PENDING {key}: EUR not supplied, no conversion or import')
                else:
                    money(price, f'{key} EUR')
                rows.append(dict(id=key, department=department, category=group, price=price,
                                 nameBg=field(item, 'name', key), weight=field(item, 'portion', key),
                                 descriptionBg=field(item, 'description', key, True)))
        require(categories, f'empty {section} menu')
    return rows


def api_rows(path):
    rows = read_rows(path)
    ids = set()
    for index, row in enumerate(rows):
        location = f'API row {index + 1}'
        if 'id' in row:
            require(type(row['id']) is int and row['id'] > 0, f'{location}: invalid id')
            unique(row['id'], ids, 'API id')
        for key in ('nameBg', 'weight', 'descriptionBg', 'department', 'category'):
            field(row, key, location, key in ('weight', 'descriptionBg'))
        require(type(row.get('isActive')) is bool, f'{location}: invalid isActive')
        money(row.get('price'), f'{location} EUR')
    return rows


def normalize(value):
    return ' '.join(unicodedata.normalize('NFKC', value).casefold().split())


def compare(site, api=None):
    # The API has numeric database IDs, not the public site's string IDs.
    # Resolve variants by name + description + portion, never by price or order.
    def by_name(rows):
        groups = defaultdict(list)
        for row in rows:
            groups[normalize(row['nameBg'])].append(row)
        return groups

    def variants(group):
        return {(normalize(r['descriptionBg']), normalize(r['weight'])): r for r in group}

    issues = []
    left, right = by_name(site), by_name(api or [])
    for name in sorted(left.keys() | right.keys()):
        local, remote = variants(left[name]), variants(right[name])
        if len(local) != len(left[name]) or len(remote) != len(right[name]):
            issues.append(f'AMBIGUOUS {name}: duplicate name, description and portion')
            continue
        if api is None:
            continue
        pairs = [(local.pop(k), remote.pop(k)) for k in sorted(local.keys() & remote.keys())]
        if len(local) == len(remote) == 1:
            pairs.append((local.popitem()[1], remote.popitem()[1]))
        if local and remote:
            issues.append(f'AMBIGUOUS {name}: multiple unmatched variants, review manually')
        else:
            issues.extend(f'MISSING {r["id"]} ({name})' for r in local.values() if r['price'] is not None)
            issues.extend(f'EXTRA {name} ({r["weight"]})' for r in remote.values() if r['isActive'])
        for source, target in pairs:
            key = source['id']
            if source['price'] is None:
                if target['isActive']:
                    issues.append(f'PENDING {key}: active in API at {target["price"]} EUR, verify manually')
                continue
            if not target['isActive']:
                issues.append(f'INACTIVE {key}')
            for prop in ('department', 'category', 'weight', 'descriptionBg', 'price'):
                old, new = source[prop], target[prop]
                equal = old == new if prop == 'price' else normalize(old) == normalize(new)
                if not equal:
                    issues.append(f'DRIFT {key} {prop}: website={old!s} API={new!s}')
    return issues


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--api-export', type=Path, help='local GET /api/v1/restaurants/cofein/menu response')
    parser.add_argument('--data-dir', type=Path, default=DATA, help='directory containing menu-*.json')
    options = parser.parse_args()
    try:
        site = site_rows(options.data_dir)
        print(f'Website: {len(site)} items, {sum(r["price"] is not None for r in site)} with EUR price')
        api = api_rows(options.api_export) if options.api_export else None
        issues = compare(site, api)
        if api is not None:
            print(f'API: {len(api)} rows. BGN and allergen data are website-only.')
        for issue in issues:
            print(issue)
        return int(bool(issues))
    except (OSError, ValueError) as error:
        print(f'ERROR: {error}', file=sys.stderr)
        return 2


if __name__ == '__main__':
    sys.exit(main())
