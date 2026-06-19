# Axe CSV → JSON Converter

Chrome extension that converts axe Auditor CSV exports into a JSON file that uses the
**json-2 (axe DevTools)** format, populated with **json-1 (axe Auditor)** quality content
(full descriptions, full help text, all screenshots) and an issue count taken from the CSV.

## Install

1. Open `chrome://extensions`
2. Toggle **Developer mode** on (top right)
3. Click **Load unpacked**
4. Select this folder: `axe-csv-converter`

## Use

1. Click the extension icon to open the popup
2. **Choose CSV file** — pick your axe Auditor CSV export
3. The popup shows the parsed issue count and impact breakdown
4. Click **Export JSON** — a file `axe-issues-<timestamp>.json` is downloaded

## What the output contains

- **Top-level structure** — json-2 (axe DevTools): `url`, `extensionVersion`, `axeVersion`,
  `standard`, `testingStartDate/EndDate`, `issueSummary`, `igtSummary`, `failedRules`,
  `source`, `testDetails`, `allIssues`.
- **Per-issue** — json-2 keys (`issueId`, `ruleId`, `description`, `help`, `helpUrl`,
  `impact`, `selector`, `summary`, `tags`, `igt`, `testName`, `shareURL`, `createdAt`,
  `foundBy`, `testUrl`, `axeVersion`, `testPageTitle`, `screenshotURL`, `elementLabel`)
  populated with the named fields from the CSV (json-1 quality).
- **Full help text** — the complete `Recommended to fix` column from the CSV is written
  into the `help` field. Nothing is truncated.
- **All screenshots** — every URL in the CSV `Screenshots` column is preserved in the
  `screenshotURL` array (json-2 originally stores one; this converter stores all).
- **Counts** — `allIssues.length` matches CSV row count; `issueSummary` and `failedRules`
  are computed from CSV data.

## Registered templates

Both reference templates ship with the extension under `templates/`:

- `templates/json-1-template.json` — naming, strings, full help, screenshot array shape
- `templates/json-2-template.json` — output format / structure

The popup loads both via `chrome.runtime.getURL` on open and uses values from
json-1 (e.g. standard, source/product info, platform, AT) when filling defaults
in the json-2 envelope.

## Files

```
axe-csv-converter/
  manifest.json
  popup.html
  popup.css
  popup.js
  templates/
    json-1-template.json
    json-2-template.json
  README.md
```
