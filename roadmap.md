# Roadmap

Bank scoring method (brief of 2026-12-16):
- [x] Database: companies, scale sets, control catalog with links, save_control, new save_risk and history, sample data
- [x] Scoring library with the bank's method, worked-example tests, legacy scoring for old snapshots
- [x] Risk form: valuation by company scale, shared controls (add, link, unlink, edit)
- [x] Heat map, dashboard and matrix with the company's grid, colours and filters
- [x] Controls page (catalog, filters, linked risks, CSV)
- [x] Admin: Metodología tab, Empresas catalog, company per management unit
- [x] History: new snapshots, "Método anterior" for old ones, scale-set change log
- [x] Checks in the running app against the brief's "Done when" list

Import the bank's matrix (brief of 2026-12-17):
- [x] Database: saved coverage on links, original data on risks, mappings, import log, import / undo / use-calculation, bank impact descriptions
- [x] File reader for the four sheets with tests; "Importar matriz" tab; comparison report; undo
- [x] Risk page: original matrix data, saved coverage with "Usar el cálculo"; Controls filter and "Usar el cálculo en todos"
- [x] Dashboard: departments with risks only, "Mostrar todos"
- [x] Check in the running app with made-up files, then with the bank's workbook (MATRIZ DE RIESGOS AL OCTUBRE2026.xlsx) in a temporary organization
- [x] Catalog import of the bank's procedures file failed with a time limit: fixed

Import December 18 workbook:
- [x] Equal multiple procedures, including other departments, with audited save/import/undo
- [x] UTF-8 workbook CSV files, supplementary procedure sheets, and unmatched-name review
- [x] Regression tests and browser check: multi-procedure save, origin department, history, matrix and CSV
- [x] Imported 664 risks / 555 controls / 1,027 valid control links into each of Banco Andino (ejemplo), BANCO TEST and Banco 123; verified their matrices in the browser and removed the isolated test organization
- [ ] Six remaining organizations: waiting for permission to grant temporary administrator access (user skipped; keep access unchanged)
- [ ] Unmatched catalog names and missing risk/control codes: waiting for the bank's reviewed matches; original data is preserved
