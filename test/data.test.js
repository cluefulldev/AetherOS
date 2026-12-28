import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, narrow, perName, readCell, readTable } from '../public/data.js';
import { cleanTab } from '../lib/tabs.js';

test('sums skip empty cells and words', () => {
  const v = [4, '', 'x', null, '6', 2];
  assert.deepEqual(['last', 'sum', 'average', 'highest', 'lowest', 'count'].map((h) => calculate(v, h)), [2, 12, 4, 6, 2, 6]);
  assert.equal(calculate(['x'], 'sum'), undefined);
});
test('typed and pasted cells', () => {
  assert.deepEqual(['$1,200', '-$3.5', '45%', '0.5', '.5', '007', '2026-01-01', '1,2', '', '-', '12345678901234567890'].map(readCell), [1200, -3.5, 45, .5, .5, '007', '2026-01-01', '1,2', '', '-', '12345678901234567890']);
  assert.deepEqual(readTable('Day\tUsers\r\nMon\t1,200\r\n\r\n'), [['Day', 'Users'], ['Mon', 1200]]);
  assert.deepEqual(readTable('Name,Sum\n"A, ""b""\nc",5'), [['Name', 'Sum'], ['A, "b"\nc', 5]]);
});
test('a data set is checked, and other widgets may use it', () => {
  const tab = (more) => cleanTab({ name: 'T', blocks: [{ type: 'data', id: 'users', columns: [{ label: 'Day', show: 'c1' }, { label: 'Users', show: 'c2' }], rows: [{ c1: 'Mon', c2: 5, bad: 1 }], ...more }, { type: 'number', label: 'Users', show: 'users', y: 'c2', calc: 'sum', trend: true }] }, 4747);
  assert.deepEqual(tab().blocks[0].rows, [{ c1: 'Mon', c2: 5 }]);
  assert.throws(() => tab({ id: 'other' }), /"users" is used/);
  assert.throws(() => tab({ rows: [5] }), /rows/);
  assert.throws(() => tab({ columns: [{ label: 'A', show: 'a.b' }] }), /columns/);
  assert.throws(() => cleanTab({ name: 'T', actions: { a: { own: 'socialDays' } }, blocks: [{ type: 'number', label: 'x', show: 'a', calc: 'eval' }] }, 4747), /calc/);
});
test('a widget shows only the rows it asks for, in its order', () => {
  const rows = [{ n: 'b', v: 10, d: '2027-01-02' }, { n: 'a', v: 9, d: '' }, { n: 'C', v: '', d: '2026-12-31' }], get = (r, k) => r[k], names = (b) => narrow(rows, b, get).map((r) => r.n).join('');
  assert.equal(names({ sort: { show: 'v' } }), 'abC');
  assert.equal(names({ sort: { show: 'v', down: true }, most: 2 }), 'ba');
  assert.equal(names({ only: [{ show: 'v', how: 'more', value: '9' }] }), 'b');
  assert.equal(names({ only: [{ show: 'd', how: 'less', value: '2027-01-01' }] }), 'C');
  assert.deepEqual(['is', 'not', 'has'].map((how) => names({ only: [{ show: 'n', how, value: 'c' }] })), ['C', 'ba', 'C']);
  assert.deepEqual([names({ only: [{ show: 'd', how: 'empty' }] }), names({ only: [{ show: 'v', how: 'filled' }] }), names({ only: [{ show: 'v', how: 'is', value: '' }] })], ['a', 'ba', 'baC']);
  assert.deepEqual(perName([['May', 1], ['June', 4], ['May', 2]], 'sum'), [['May', 3], ['June', 4]]);
  const tab = (b) => cleanTab({ name: 'T', actions: { rows: { own: 'src_1a2b3c4d' } }, blocks: [{ type: 'table', show: 'rows', columns: [{ label: 'A', show: 'c1' }], ...b }] }, 4747);
  assert.equal(tab({ only: [{ show: 'c1', how: 'is', value: 'x' }], most: 3 }).blocks[0].most, 3);
  for (const bad of [{ only: [{ show: 'c1', how: 'eval' }] }, { most: 0 }, { sort: 'c1' }]) assert.throws(() => tab(bad));
});
