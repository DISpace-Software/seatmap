# Cofein menu verification

Run the following offline from the repository root with Python 3.9 or later.

```sh
python3 scripts/check-cofein-menu.py
python3 -B -m unittest discover -s scripts -p test_cofein_menu.py
python3 scripts/check-cofein-menu.py --api-export /path/to/cofein-menu.json
```

The optional file is the raw GET /api/v1/restaurants/cofein/menu array.
Use the Cofein export because the array does not identify its tenant. The
checker only reads files. It never imports, converts prices or makes requests.

Local checks cover section structure, unique IDs, prices and references into
the allergen glossary. Missing allergen annotations cannot establish absence
of allergens. The API has neither the glossary nor BGN prices. The one known
missing EUR price for `cold-drinks-ice-frappe` is reported. An active API
entry for this pending item requires review.

Site and database IDs are unrelated. Compare by normalized Bulgarian name,
then disambiguate variants by description and portion. A single remaining
pair under a name is checked for differences. Ambiguous groups require human
review. Check EUR, category, department, weight, description and availability.
Extra inactive API items are ignored. Renames can appear as missing and extra.

Exit codes are 0 for no detected differences, 1 for drift or ambiguity and
2 for invalid input. A local-only pass cannot establish API parity.
