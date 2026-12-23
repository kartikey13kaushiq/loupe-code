import test from 'node:test';
import assert from 'node:assert/strict';
import { renderMd, parseSections } from '../src/ui/md.js';
import { relabel } from '../src/ui/view.js';

test('AI text cannot inject markup', () => {
  for (const s of ['<img src=x onerror=alert(1)>', '`<script>`', '**<b onclick=x>**', '[x](javascript:alert(1))', 'a".py:3 onclick="x']) {
    assert.ok(!/<(img|script|b |a )/i.test(renderMd(s, { total: 9 })), s);
    assert.ok(!/<[^>]+\sonclick/.test(renderMd(s, { total: 9 })), s);
  }
});
test('line references point to the right file', () => {
  assert.match(renderMd('see L3-5', { total: 9 }), /data-line="3" data-to="5"/);
  assert.match(renderMd('see L30', { total: 9 }), /badref/);
  for (const s of ['Shop.java L9', 'Shop.java:9', 'a/Shop.java, L9']) { const h = renderMd(s, { total: 5 }); assert.match(h, /data-file="(a\/)?Shop\.java" data-at="9"/, h); assert.ok(!/data-line|badref/.test(h), h); }
  assert.equal(renderMd('It calls (Shop.java (L9)).', { total: 5 }).replace(/<[^>]+>/g, ''), 'It calls (Shop.java:9).');
  assert.ok(!/data-line/.test(renderMd('see L3')));
  assert.match(renderMd('`L4`', { total: 9 }), /data-line="4"/);
});
test('lists, half-written answers and answers without headings', () => {
  assert.match(renderMd('1. a\n2. b\n\n- c'), /<ol><li>a<\/li><li>b<\/li><\/ol><ul><li>c<\/li><\/ul>/);
  assert.deepEqual(parseSections('## In short\nHi\n## Wat'), { 'in short': 'Hi' });
  assert.deepEqual(parseSections('Just text'), { 'in short': 'Just text' });
});
test('plain words replace box text without touching the shape', () => {
  assert.equal(relabel('flowchart TD\n  N1{{"a &gt; b?"}}\n  N2["x"]\n  N1 -->|"yes"| N2', { N1: `Is a "big" #1 user's?` }), 'flowchart TD\n  N1{{"Is a &quot;big&quot; &num;1 user\'s?"}}\n  N2["x"]\n  N1 -->|"yes"| N2');
});
