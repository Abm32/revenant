'use strict';

// Resurrection guard tests for the risen `querystring` package.
//
// The original corpse shipped no `test/` directory (its package.json referenced
// ./test/common-index.js and ./test/tap-index.js, but those files were absent
// from the published snapshot, per autopsy.md). These tests were written by the
// Necromancer to lock in the behaviour documented in autopsy.md and to prove the
// substr -> slice modernization is behaviour-preserving. They do not replace any
// pre-existing test (none existed) and none have been weakened.

const test = require('node:test');
const assert = require('node:assert/strict');

const qs = require('../index.js');

test('index exposes decode/parse/encode/stringify', () => {
  assert.equal(typeof qs.decode, 'function');
  assert.equal(typeof qs.parse, 'function');
  assert.equal(typeof qs.encode, 'function');
  assert.equal(typeof qs.stringify, 'function');
  assert.equal(qs.decode, qs.parse, 'decode and parse are the same function');
  assert.equal(qs.encode, qs.stringify, 'encode and stringify are the same function');
});

test('exported functions keep arity 4', () => {
  assert.equal(qs.decode.length, 4);
  assert.equal(qs.encode.length, 4);
});

test('decode: non-string or empty -> {}', () => {
  assert.deepEqual(qs.decode(), {});
  assert.deepEqual(qs.decode(''), {});
  assert.deepEqual(qs.decode(123), {});
  assert.deepEqual(qs.decode(null), {});
});

test('decode: basic pairs', () => {
  assert.deepEqual(qs.decode('foo=bar&baz=qux'), { foo: 'bar', baz: 'qux' });
});

test('decode: + becomes space', () => {
  assert.deepEqual(qs.decode('a=b+c'), { a: 'b c' });
  assert.deepEqual(qs.decode('a+b=c'), { 'a b': 'c' });
});

test('decode: missing eq -> key with empty value', () => {
  assert.deepEqual(qs.decode('foo'), { foo: '' });
});

test('decode: splits only at first eq occurrence', () => {
  assert.deepEqual(qs.decode('a=b=c'), { a: 'b=c' });
});

test('decode: repeated keys collapse into arrays', () => {
  assert.deepEqual(qs.decode('a=1&a=2'), { a: ['1', '2'] });
  assert.deepEqual(qs.decode('a=1&a=2&a=3'), { a: ['1', '2', '3'] });
});

test('decode: custom sep and eq', () => {
  assert.deepEqual(qs.decode('a:1;b:2', ';', ':'), { a: '1', b: '2' });
});

test('decode: maxKeys limits pairs', () => {
  assert.deepEqual(qs.decode('a=1&b=2&c=3', '&', '=', { maxKeys: 2 }), { a: '1', b: '2' });
});

test('decode: maxKeys <= 0 means unlimited', () => {
  const parts = [];
  for (let i = 0; i < 1500; i++) parts.push('k' + i + '=' + i);
  const out = qs.decode(parts.join('&'), '&', '=', { maxKeys: 0 });
  assert.equal(Object.keys(out).length, 1500);
});

test('decode: default limit is 1000 keys', () => {
  const parts = [];
  for (let i = 0; i < 1500; i++) parts.push('k' + i + '=' + i);
  const out = qs.decode(parts.join('&'));
  assert.equal(Object.keys(out).length, 1000);
});

test('decode: shadowed hasOwnProperty key behaves correctly', () => {
  assert.deepEqual(qs.decode('hasOwnProperty=x'), { hasOwnProperty: 'x' });
});

test('decode: malformed percent-encoding throws URIError', () => {
  assert.throws(() => qs.decode('%E0%A4%A=x'), URIError);
});

test('encode: basic object', () => {
  assert.equal(qs.encode({ foo: 'bar', baz: 'qux' }), 'foo=bar&baz=qux');
});

test('encode: null obj -> empty string', () => {
  assert.equal(qs.encode(null), '');
});

test('encode: array value emits repeated keys', () => {
  assert.equal(qs.encode({ a: ['1', '2'] }), 'a=1&a=2');
});

test('encode: primitives coerced per spec', () => {
  assert.equal(qs.encode({ b: true, n: 5, bad: NaN, u: undefined }), 'b=true&n=5&bad=&u=');
});

test('encode: custom sep and eq', () => {
  assert.equal(qs.encode({ a: '1', b: '2' }, ';', ':'), 'a:1;b:2');
});

test('encode: non-object with falsy name -> empty string', () => {
  assert.equal(qs.encode('hello'), '');
});

test('encode: non-object with truthy name -> single pair', () => {
  assert.equal(qs.encode('hello', '&', '=', 'greeting'), 'greeting=hello');
});

test('encode: values are percent-encoded', () => {
  assert.equal(qs.encode({ 'a b': 'c&d' }), 'a%20b=c%26d');
});

test('round-trip: decode(encode(x)) preserves string maps', () => {
  const original = { foo: 'bar baz', qux: 'a&b=c' };
  assert.deepEqual(qs.decode(qs.encode(original)), original);
});

test('__proto__ key does not pollute prototype (matches corpse)', () => {
  const out = qs.decode('__proto__=polluted');
  assert.deepEqual(out, {});
  assert.equal(({}).polluted, undefined);
  assert.equal(Object.getPrototypeOf(out), Object.prototype);
});
