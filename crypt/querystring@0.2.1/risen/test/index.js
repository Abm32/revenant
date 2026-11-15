'use strict';

// Smoke tests for the risen querystring package.
//
// The corpse's package.json referenced ./test/common-index.js and
// ./test/tap-index.js, but neither file (nor any test/ directory) shipped in
// the corpse, so there were no original tests to preserve. These tests assert
// the public surface documented in surface.json and autopsy.md. They use only
// the Node.js standard library (node:assert, node:test).

const assert = require('node:assert/strict');
const test = require('node:test');

const qs = require('../index.js');

test('exports four names; parse===decode and stringify===encode', () => {
  assert.equal(typeof qs.decode, 'function');
  assert.equal(typeof qs.parse, 'function');
  assert.equal(typeof qs.encode, 'function');
  assert.equal(typeof qs.stringify, 'function');
  assert.equal(qs.parse, qs.decode);
  assert.equal(qs.stringify, qs.encode);
  assert.equal(qs.decode.length, 4);
  assert.equal(qs.encode.length, 4);
});

test('subpath requires resolve to the same functions', () => {
  assert.equal(require('../decode.js'), qs.decode);
  assert.equal(require('../encode.js'), qs.encode);
});

test('decode: basic parsing', () => {
  assert.deepEqual(qs.decode('a=1&b=2'), { a: '1', b: '2' });
});

test('decode: repeated keys collapse to an array', () => {
  assert.deepEqual(qs.decode('a=1&a=2&a=3'), { a: ['1', '2', '3'] });
});

test('decode: + is treated as a space', () => {
  assert.deepEqual(qs.decode('a=b+c'), { a: 'b c' });
});

test('decode: segment with no "=" uses whole segment as key, "" as value', () => {
  assert.deepEqual(qs.decode('foo'), { foo: '' });
});

test('decode: non-string or empty input yields {}', () => {
  assert.deepEqual(qs.decode(''), {});
  assert.deepEqual(qs.decode(), {});
  assert.deepEqual(qs.decode(42), {});
});

test('decode: maxKeys limits parsed segments; <=0 removes the limit', () => {
  assert.deepEqual(qs.decode('a=1&b=2&c=3', null, null, { maxKeys: 2 }), {
    a: '1',
    b: '2',
  });
  assert.deepEqual(qs.decode('a=1&b=2&c=3', null, null, { maxKeys: 0 }), {
    a: '1',
    b: '2',
    c: '3',
  });
});

test('decode: malformed percent-encoding throws URIError', () => {
  assert.throws(() => qs.decode('a=%E0%A4%A'), URIError);
});

test('encode: basic serialization', () => {
  assert.equal(qs.encode({ a: '1', b: '2' }), 'a=1&b=2');
});

test('encode: array value emits one pair per element', () => {
  assert.equal(qs.encode({ a: ['1', '2'] }), 'a=1&a=2');
});

test('encode: booleans render as true/false', () => {
  assert.equal(qs.encode({ a: true, b: false }), 'a=true&b=false');
});

test('encode: non-finite numbers and non-scalars render as ""', () => {
  assert.equal(qs.encode({ a: Infinity }), 'a=');
  assert.equal(qs.encode({ a: {} }), 'a=');
});

test('encode: null obj is treated as undefined -> ""', () => {
  assert.equal(qs.encode(null), '');
});

test('encode: non-object with truthy name uses name=value', () => {
  assert.equal(qs.encode('v', null, null, 'k'), 'k=v');
});

test('encode: non-object with falsy name returns ""', () => {
  assert.equal(qs.encode('v'), '');
});

test('round-trips', () => {
  assert.deepEqual(qs.decode(qs.encode({ a: '1', b: 'two three' })), {
    a: '1',
    b: 'two three',
  });
});
