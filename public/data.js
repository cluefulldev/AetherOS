// Small sums on lists of numbers, and reading a table somebody pasted. No page needed, so the tests can use it.
export const CALC = { last: 'Newest', sum: 'Total', average: 'Average', highest: 'Highest', lowest: 'Lowest', count: 'How many rows' };
const blank = (x) => x === undefined || x === null || x === '' || typeof x === 'boolean';
export const numbers = (values) => values.filter((x) => !blank(x)).map(Number).filter(Number.isFinite);
export function calculate(values, how) {
  const n = numbers(values);
  if (how === 'count') return values.length;
  if (!n.length) return undefined;
  const sum = n.reduce((a, b) => a + b, 0);
  return { sum, average: Math.round(sum / n.length * 100) / 100, highest: n.reduce((a, b) => Math.max(a, b)), lowest: n.reduce((a, b) => Math.min(a, b)) }[how] ?? n.at(-1);
}
// The rows a widget shows: only those that fit, in its order, and at most so many. get(row, path) reads one value.
export const HOW = { is: 'is', not: 'is not', has: 'contains', more: 'is more than or after', less: 'is less than or before', filled: 'is filled in', empty: 'is empty' };
const compare = (a, b) => typeof a === 'number' && !blank(b) && Number.isFinite(Number(b)) ? a - Number(b) : String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
const fits = (x, { how, value }) => {
  const empty = x === undefined || x === null || x === '';
  if (how === 'filled' || how === 'empty') return empty === (how === 'empty');
  if (value === undefined || value === '') return true; // not finished yet
  if (how === 'not') return empty || compare(x, value) !== 0;
  if (empty) return false;
  return how === 'has' ? String(x).toLowerCase().includes(String(value).toLowerCase()) : { is: (n) => n === 0, more: (n) => n > 0, less: (n) => n < 0 }[how](compare(x, value));
};
export function narrow(rows, { only, sort, most }, get) {
  if (!Array.isArray(rows)) return rows;
  let list = only?.length ? rows.filter((r) => only.every((o) => fits(get(r, o.show), o))) : rows;
  if (sort) list = list.toSorted((a, b) => { const [x, y] = [get(a, sort.show), get(b, sort.show)]; return blank(x) - blank(y) || (blank(x) ? 0 : compare(x, y) * (sort.down ? -1 : 1)); });
  return most ? list.slice(0, most) : list;
}
// One value for each name: [['May', 1], ['May', 2]] becomes [['May', 3]].
export function perName(pairs, how) {
  const all = new Map();
  for (const [name, value] of pairs) all.has(name) ? all.get(name).push(value) : all.set(name, [value]);
  return [...all].map(([name, values]) => [name, calculate(values, how)]);
}
// "$1,200" and "45%" become numbers. "007" and phone numbers stay as they were typed.
export function readCell(text) {
  const s = String(text).trim(), n = s.replace(/^(-?)\$/, '$1').replace(/%$/, '');
  return /^-?(0|[1-9]\d*|[1-9]\d{0,2}(,\d{3})+)?(\.\d+)?$/.test(n) && /\d/.test(n) && n.replace(/\D/g, '').length < 16 ? Number(n.replaceAll(',', '')) : s.slice(0, 500);
}
// Text from a spreadsheet (tabs) or a CSV file (commas or semicolons, with quotes) as rows of cells.
export function readTable(text) {
  const first = text.split(/\r?\n/, 1)[0], cut = first.includes('\t') ? '\t' : first.includes(';') && !first.includes(',') ? ';' : ',';
  const rows = [[]];
  let cell = '', quoted = false;
  const s = text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) { if (c !== '"') cell += c; else if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"' && !cell) quoted = true;
    else if (c === cut || c === '\n') { rows.at(-1).push(cell); cell = ''; if (c === '\n') rows.push([]); }
    else cell += c;
  }
  rows.at(-1).push(cell);
  return rows.filter((r) => r.some((x) => x.trim())).map((r) => r.map(readCell));
}
