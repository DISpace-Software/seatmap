import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

CHECK = Path(__file__).with_name('check-cofein-menu.py')


class CofeinMenuTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.food = [dict(id='sandwich1', name='Сандвич', description='A', portion='250 г',
                          priceEur=3.50, priceBgn=6.85, allergenIds=[1]),
                     dict(id='sandwich2', name='Сандвич', description='B', portion='250 г',
                          priceEur=4, priceBgn=7.82)]
        self.drinks = [dict(id='cold-drinks-ice-frappe', name='АЙС ФРАПЕ', description='',
                            portion='350 ml', priceEur=None, priceBgn=4.89)]
        self.api = [dict(id=i, nameBg=row['name'], weight=row['portion'], descriptionBg=row['description'],
                         price=row['priceEur'], department='Kitchen', category='snacks', isActive=True)
                    for i, row in enumerate(self.food, 1)]

    def check(self, code, *messages, export=True):
        files = {
            'menu-food.json': [dict(id='snacks', label='Snacks', items=self.food)],
            'menu-drinks.json': [dict(id='cold', label='Cold', items=self.drinks)],
            'menu-allergens.json': [dict(id=1, label='зърнени')],
            'api.json': self.api,
        }
        for name, value in files.items():
            (self.root / name).write_text(json.dumps(value), encoding='utf-8')
        args = [sys.executable, str(CHECK), '--data-dir', str(self.root)]
        if export:
            args.extend(['--api-export', str(self.root / 'api.json')])
        run = subprocess.run(args, text=True, capture_output=True)
        output = run.stdout + run.stderr
        self.assertEqual(run.returncode, code, output)
        for message in messages:
            self.assertIn(message, output)
        self.assertEqual({name: json.loads((self.root / name).read_text()) for name in files}, files)

    def test_repeated_names_matched_by_variant_not_order(self):
        self.api.reverse()
        self.check(0, 'PENDING cold-drinks-ice-frappe', '2 with EUR price')

    def test_changed_price_portion_category_and_inactive(self):
        self.api[0].update(price=3.51, weight='300 г', category='other', isActive=False)
        self.check(1, 'INACTIVE sandwich1', 'sandwich1 price', 'sandwich1 weight', 'sandwich1 category')

    def test_extra_missing_pending(self):
        self.api.pop()
        self.api.append(dict(self.api[0], id=7, nameBg='Сок'))
        self.api.append(dict(self.api[0], id=8, nameBg='АЙС ФРАПЕ'))
        self.check(1, 'MISSING sandwich2', 'EXTRA сок', 'active in API')

    def test_ambiguous_and_duplicate_ids(self):
        self.api[1]['descriptionBg'] = 'A'
        self.check(1, 'AMBIGUOUS')
        self.api[1]['id'] = 1
        self.check(2, 'duplicate')
        self.food[0]['id'] = 'sandwich2'
        self.check(2, 'duplicate', export=False)

    def test_bad_allergens_and_prices(self):
        for ids in ([2], [1, 1], [True], '1'):
            self.food[0]['allergenIds'] = ids
            self.check(2, 'allergen', export=False)
        self.food[0]['allergenIds'] = [1]
        for price in (0, None, -1, True, 1.111, '1.50'):
            self.food[0]['priceEur'] = price
            self.check(2, 'sandwich1 EUR', export=False)

    def test_invalid_export(self):
        del self.api[0]['isActive']
        self.check(2, 'invalid isActive')
        self.api = dict(items=self.api)
        self.check(2, 'array of objects')


if __name__ == '__main__':
    unittest.main()
