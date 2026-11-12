'use strict';

// Behavioural test suite for the risen querystring package.
//
// The corpse's package.json referenced a test/ directory, but no tests
// shipped in the tarball (see autopsy.md "Missing test suite"). There was
// therefore no original test to preserve. These tests are derived directly
// from the EARS behaviour statements in autopsy.md and exercise the public
// surface from surface.json. They use only the Node.js standard library.

const test = require('node:test');
const assert = require('node:assert/strict');
const qs = require('../index.js');

test('exports: four names, correct aliasing', () => {
  assert.equal(typeof qs.decode, 'function');
  assert.equal(typeof qs.parse, 'function');
  assert.equal(typeof qs.encode, 'function');
  assert.equal(typeof qs.stringify, 'function');
  assert.equal(qs.decode, qs.parse);
  assert.equal(qs.encode, qs.stringify);
});

test('decode: basic pair', () => {
  assert.deepEqual(qs.decode('a=1&b=2'), { a: '1', b: '2' });
});

test('decode: non-string or empty returns {}', () => {
  assert.deepEqual(qs.decode(''), {});
  assert.deepEqual(qs.decode(undefined), {});
  assert.deepEqual(qs.decode(null), {});
  assert.deepEqual(qs.decode(42), {});
});

test('decode: "+" becomes space', () => {
  assert.deepEqual(qs.decode('a=b+c'), { a: 'b c' });
});

test('decode: key without eq maps to empty string', () => {
  assert.deepEqual(qs.decode('a'), { a: '' });
});

test('decode: percent decoding of key and value', () => {
  assert.deepEqual(qs.decode('a%20b=c%26d'), { 'a b': 'c&d' });
});

test('decode: duplicate keys collapse to array', () => {
  assert.deepEqual(qs.decode('a=1&a=2'), { a: ['1', '2'] });
  assert.deepEqual(qs.decode('a=1&a=2&a=3'), { a: ['1', '2', '3'] });
});

test('decode: custom sep and eq', () => {
  assert.deepEqual(qs.decode('a:1;b:2', ';', ':'), { a: '1', b: '2' });
});

test('decode: maxKeys limits pairs', () => {
  assert.deepEqual(qs.decode('a=1&b=2&c=3', '&', '=', { maxKeys: 2 }), {
    a: '1',
    b: '2',
  });
});

test('decode: maxKeys <= 0 removes the limit', () => {
  const parts = [];
  for (let i = 0; i < 1500; i++) parts.push('k' + i + '=' + i);
  const result = qs.decode(parts.join('&'), '&', '=', { maxKeys: 0 });
  assert.equal(Object.keys(result).length, 1500);
});

test('decode: default maxKeys of 1000 caps large input', () => {
  const parts = [];
  for (let i = 0; i < 1500; i++) parts.push('k' + i + '=' + i);
  const result = qs.decode(parts.join('&'));
  assert.equal(Object.keys(result).length, 1000);
});

test('decode: overridden hasOwnProperty is handled', () => {
  const result = qs.decode('hasOwnProperty=x&hasOwnProperty=y');
  assert.deepEqual(result.hasOwnProperty, ['x', 'y']);
});

test('decode: malformed percent sequence throws URIError', () => {
  assert.throws(() => qs.decode('a=%E0%A4%A'), URIError);
});

test('encode: basic object', () => {
  assert.equal(qs.encode({ a: '1', b: '2' }), 'a=1&b=2');
});

test('encode: null obj with no name returns empty string', () => {
  assert.equal(qs.encode(null), '');
});

test('encode: array value emits repeated pairs', () => {
  assert.equal(qs.encode({ a: ['1', '2'] }), 'a=1&a=2');
});

test('encode: booleans and numbers', () => {
  assert.equal(qs.encode({ a: true, b: false, c: 5 }), 'a=true&b=false&c=5');
});

test('encode: non-finite number becomes empty value', () => {
  assert.equal(qs.encode({ a: Infinity }), 'a=');
  assert.equal(qs.encode({ a: NaN }), 'a=');
});

test('encode: other types coerce to empty value', () => {
  assert.equal(qs.encode({ a: undefined, b: {} }), 'a=&b=');
});

test('encode: custom sep and eq', () => {
  assert.equal(qs.encode({ a: '1', b: '2' }, ';', ':'), 'a:1;b:2');
});

test('encode: non-object with truthy name', () => {
  assert.equal(qs.encode('v', '&', '=', 'n'), 'n=v');
});

test('encode: non-object with falsy name returns empty string', () => {
  assert.equal(qs.encode('v'), '');
});

test('roundtrip: decode(encode(x)) for simple objects', () => {
  const obj = { name: 'a b', x: '1', y: '2' };
  assert.deepEqual(qs.decode(qs.encode(obj)), obj);
});
