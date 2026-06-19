// Axe CSV → JSON converter
// Output: pure json-1 (axe-auditor) format so axe Auditor's restore/import accepts
// every Method type (Manual, Automated, IGT) along with all screenshots.

const $ = (id) => document.getElementById(id);
const csvFile = $('csvFile');
const exportBtn = $('exportBtn');
const status = $('status');
const fileName = $('fileName');
const templateStatus = $('templateStatus');

let parsedRows = [];
let templates = { t1: null, t2: null };

// ---------- Template loading (registered inside the extension) ----------
async function loadTemplates() {
  try {
    const [t1, t2] = await Promise.all([
      fetch(chrome.runtime.getURL('templates/json-1-template.json')).then(r => r.json()),
      fetch(chrome.runtime.getURL('templates/json-2-template.json')).then(r => r.json())
    ]);
    templates.t1 = t1;
    templates.t2 = t2;
    templateStatus.textContent = 'Templates loaded ✓';
  } catch (e) {
    templateStatus.textContent = 'Templates failed to load: ' + e.message;
  }
}
loadTemplates();

// ---------- CSV parser (handles quoted fields, embedded newlines, BOM) ----------
function parseCSV(text) {
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const rows = [];
  let row = [];
  let field = '';
  let i = 0;
  let inQuotes = false;
  while (i < text.length) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQuotes = false; i++; continue;
      }
      field += c; i++;
    } else {
      if (c === '"') { inQuotes = true; i++; continue; }
      if (c === ',') { row.push(field); field = ''; i++; continue; }
      if (c === '\r') { i++; continue; }
      if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
      field += c; i++;
    }
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

function csvToObjects(csvText) {
  const rows = parseCSV(csvText);
  if (!rows.length) return [];
  const headers = rows[0].map(h => h.trim());
  return rows.slice(1)
    .filter(r => r.some(c => (c ?? '').trim() !== ''))
    .map(r => {
      const o = {};
      headers.forEach((h, i) => { o[h] = r[i] ?? ''; });
      return o;
    });
}

// ---------- Helpers ----------
function extractScreenshots(s) {
  if (!s) return [];
  const matches = [...s.matchAll(/https?:\/\/\S+/g)].map(m => m[0].replace(/[,;)\]]+$/, ''));
  return [...new Set(matches)];
}

function splitElements(value, splitterRegex) {
  if (!value) return [];
  return value
    .split(splitterRegex)
    .map(s => s.trim())
    .filter(Boolean);
}

function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });
}

// CSV writes dates as "05/04/26 at 10:29 am" (MM/DD/YY at hh:mm am/pm).
// Auditor expects ISO 8601, e.g. "2026-05-04T04:59:17.858Z".
function toIso(s) {
  if (!s) return new Date().toISOString();
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return s; // already ISO — pass through
  const m = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})\s+at\s+(\d{1,2}):(\d{2})\s*(am|pm)/i);
  if (!m) {
    const d = new Date(s);
    return isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
  }
  let [, mm, dd, yy, hh, mi, ampm] = m;
  let year = parseInt(yy, 10);
  if (year < 100) year += year < 50 ? 2000 : 1900;
  let hour = parseInt(hh, 10);
  if (ampm.toLowerCase() === 'pm' && hour !== 12) hour += 12;
  if (ampm.toLowerCase() === 'am' && hour === 12) hour = 0;
  const d = new Date(Date.UTC(year, parseInt(mm, 10) - 1, parseInt(dd, 10), hour, parseInt(mi, 10), 0));
  return d.toISOString();
}

// json-1's `id` is the last UUID segment of the issueUrl. Use it when available so
// re-imports map back to the same issue records; fall back to a fresh UUID otherwise.
function deriveIdFromUrl(issueUrl) {
  if (!issueUrl) return uuid();
  const m = issueUrl.match(/\/issue\/([0-9a-f-]{8,})/i);
  return (m && m[1]) || uuid();
}

// json-1's `method` is capitalized (Manual / Automated / IGT) and `isManual` is the
// only method flag — always present, true for Manual, false for everything else.
function normalizeMethod(raw) {
  const v = (raw || '').trim().toLowerCase();
  if (v === 'manual') return 'Manual';
  if (v === 'automated') return 'Automated';
  if (v === 'igt') return 'IGT';
  return raw || '';
}

// json-1's `impact` is capitalized: Critical / Serious / Moderate / Minor.
function normalizeImpact(raw) {
  const v = (raw || '').trim();
  if (!v) return '';
  return v.charAt(0).toUpperCase() + v.slice(1).toLowerCase();
}

// ---------- Build a single issue (pure json-1 / axe-auditor shape) ----------
function buildIssue(row) {
  const screenshots = extractScreenshots(row['Screenshots']);
  const tagsArr = (row['Standards'] || '')
    .split(',').map(t => t.trim()).filter(Boolean);

  const sourceArr = splitElements(
    row['Source Code'] || '',
    /(?:element\s*\d+\s*:\s*)?<!--\s*\*+\s*ELEMENT\s+\d+\s*\*+\s*-->/i
  );
  const selectorArr = splitElements(
    row['Selector'] || '',
    /element\s*\d+\s*:\s*/i
  );

  const method = normalizeMethod(row['Method']);
  const issueUrl = row['Issue URL'] || '';
  const issueIdNum = parseInt(row['Issue ID'], 10);
  const ruleIdRaw = (row['Rule Id'] || '').trim();

  // json-1 issue object — exact key order/shape matches axe-auditor exports.
  return {
    id: deriveIdFromUrl(issueUrl),
    issue_source: row['Issue Source'] || 'axe Auditor',
    issueId: Number.isFinite(issueIdNum) ? issueIdNum : (row['Issue ID'] || ''),
    ruleId: null,
    issue_rule: ruleIdRaw || null,
    description: row['Description'] || '',
    help: row['Recommended to fix'] || '',     // FULL fix text (Rule/How To Fix/Reference/Background)
    helpUrl: row['More Info'] || null,
    impact: normalizeImpact(row['Impact']),
    summary: row['Summary'] || '',             // short headline
    type: row['Issue Type'] || 'Accessibility',
    method,                                    // "Manual" | "Automated" | "IGT"
    status: (row['Issue Status'] || '').trim().toLowerCase() || 'open',
    tags: tagsArr.length ? tagsArr : null,
    createdAt: toIso(row['Date Created']),
    unitName: row['Test Unit'] || '',
    testUrl: row['URL'] || '',
    unitType: row['Unit Type'] || 'Page',
    groupname: row['Group Name'] || null,
    foundBy: row['User'] || row['Flagged By'] || '',
    lastUpdatedBy: row['User'] || '',
    checkpoint: row['Checkpoint'] || '',
    source: sourceArr,
    selector: selectorArr,
    needsReview: null,
    isExperimental: false,
    isManual: method === 'Manual',             // ALWAYS present — json-1's only method flag
    screenshotUrl: screenshots,                // lowercase u — array of ALL URLs
    issueUrl
  };
}

// ---------- Build the json-1 envelope ----------
function buildOutput(issues) {
  const t1 = templates.t1 || {};
  const td = (t1.testDetails) || {};
  const first = issues[0] || {};

  return {
    source: {
      productName: 'axe-auditor',
      productComponentName: 'axe-auditor',
      productVersion: (t1.source && t1.source.productVersion) || '2.29.0'
    },
    testDetails: {
      testId: uuid(),
      engine: 'axe-core',
      bestPracticesEnabled: true,
      experimentalEnabled: false,
      product: td.product || 'Desktop Web',
      release: td.release || 'Retest/New Assessment',
      platform: td.platform || 'Windows/Chrome',
      environment: td.environment || 'Production',
      digitalAssetType: td.digitalAssetType || 'desktop',
      assistiveTechnology: td.assistiveTechnology || 'NVDA',
      axeVersion: td.axeVersion || '4.11.1',
      testCaseName: first.unitName || td.testCaseName || '',
      testRunName: td.testRunName || '',
      startDate: first.createdAt || new Date().toISOString(),
      endDate: null,
      standard: td.standard || 'WCAG 2.2 Level AA'
    },
    allIssues: issues
  };
}

// ---------- Helpers used by the UI ----------
function impactKeyForCount(impact) {
  return (impact || '').trim().toLowerCase();
}

// ---------- File handlers ----------
csvFile.addEventListener('change', async (ev) => {
  const file = ev.target.files && ev.target.files[0];
  if (!file) return;
  fileName.textContent = file.name;
  status.classList.remove('error', 'success');

  try {
    const text = await file.text();
    parsedRows = csvToObjects(text);
    if (!parsedRows.length) {
      status.textContent = 'No issues found in CSV.';
      status.classList.add('error');
      exportBtn.disabled = true;
      return;
    }
    const methodCounts = parsedRows.reduce((acc, r) => {
      const k = (r['Method'] || 'unknown').trim() || 'unknown';
      acc[k] = (acc[k] || 0) + 1;
      return acc;
    }, {});
    const impactCounts = parsedRows.reduce((acc, r) => {
      const k = impactKeyForCount(r['Impact']) || 'unknown';
      acc[k] = (acc[k] || 0) + 1;
      return acc;
    }, {});
    const methodLine = Object.entries(methodCounts).map(([k, v]) => `${k}: ${v}`).join(' · ');
    const impactLine = Object.entries(impactCounts).map(([k, v]) => `${k}: ${v}`).join(' · ');
    status.textContent = `Parsed ${parsedRows.length} issue(s).\nMethod — ${methodLine}\nImpact — ${impactLine}`;
    status.classList.add('success');
    exportBtn.disabled = false;
  } catch (e) {
    status.textContent = 'Error reading CSV: ' + e.message;
    status.classList.add('error');
    exportBtn.disabled = true;
  }
});

exportBtn.addEventListener('click', () => {
  if (!parsedRows.length) return;
  try {
    const issues = parsedRows.map(buildIssue);
    const output = buildOutput(issues);
    const json = JSON.stringify(output, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    a.download = `axe-issues-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);

    status.textContent = `Exported ${issues.length} issue(s) → ${a.download}`;
    status.classList.remove('error');
    status.classList.add('success');
  } catch (e) {
    status.textContent = 'Export failed: ' + e.message;
    status.classList.remove('success');
    status.classList.add('error');
  }
});
