import test from 'node:test';
import assert from 'node:assert';
import { compareURLSearchParams, compareQueryParams, compareBody } from '../src/utils/request-matcher.js';
import type { HarPostData } from '../src/types/har.types.js';

// --- compareURLSearchParams tests ---

test('compareURLSearchParams - identical params', () => {
    const p1 = new URLSearchParams('a=1&b=2');
    const p2 = new URLSearchParams('a=1&b=2');
    assert.strictEqual(compareURLSearchParams(p1, p2), true);
});

test('compareURLSearchParams - different order', () => {
    const p1 = new URLSearchParams('a=1&b=2');
    const p2 = new URLSearchParams('b=2&a=1');
    assert.strictEqual(compareURLSearchParams(p1, p2), true);
});

test('compareURLSearchParams - different values', () => {
    const p1 = new URLSearchParams('a=1&b=2');
    const p2 = new URLSearchParams('a=1&b=3');
    assert.strictEqual(compareURLSearchParams(p1, p2), false);
});

test('compareURLSearchParams - empty params', () => {
    const p1 = new URLSearchParams('');
    const p2 = new URLSearchParams('');
    assert.strictEqual(compareURLSearchParams(p1, p2), true);
});

test('compareURLSearchParams - duplicate keys', () => {
    const p1 = new URLSearchParams('a=1&a=2');
    const p2 = new URLSearchParams('a=2&a=1');
    assert.strictEqual(compareURLSearchParams(p1, p2), false);
});

// --- compareQueryParams tests ---

test('compareQueryParams - same params different order', () => {
    assert.strictEqual(compareQueryParams('http://example.com?a=1&b=2', 'http://example.com?b=2&a=1'), true);
});

test('compareQueryParams - different params', () => {
    assert.strictEqual(compareQueryParams('http://example.com?a=1', 'http://example.com?a=2'), false);
});

test('compareQueryParams - no params on either side', () => {
    assert.strictEqual(compareQueryParams('http://example.com/', 'http://example.com/'), true);
});

test('compareQueryParams - one has params, one does not', () => {
    assert.strictEqual(compareQueryParams('http://example.com/?a=1', 'http://example.com/'), false);
});

// --- compareBody tests ---

test('compareBody - JSON matching', () => {
    const harPostData: HarPostData = { mimeType: 'application/json', text: '{"a":1,"b":2}' };
    assert.strictEqual(compareBody('{"b":2,"a":1}', harPostData), true);
});

test('compareBody - JSON different whitespace', () => {
    const harPostData: HarPostData = { mimeType: 'application/json', text: '{ "a" : 1 }' };
    assert.strictEqual(compareBody('{"a":1}', harPostData), true);
});

test('compareBody - JSON mismatched', () => {
    const harPostData: HarPostData = { mimeType: 'application/json', text: '{"a":1}' };
    assert.strictEqual(compareBody('{"a":2}', harPostData), false);
});

test('compareBody - JSON invalid request body', () => {
    const harPostData: HarPostData = { mimeType: 'application/json', text: '{"a":1}' };
    assert.strictEqual(compareBody('not json', harPostData), false);
});

test('compareBody - form-urlencoded matching', () => {
    const harPostData: HarPostData = { mimeType: 'application/x-www-form-urlencoded', text: 'name=foo&age=20' };
    assert.strictEqual(compareBody('age=20&name=foo', harPostData), true);
});

test('compareBody - form-urlencoded mismatch', () => {
    const harPostData: HarPostData = { mimeType: 'application/x-www-form-urlencoded', text: 'name=foo' };
    assert.strictEqual(compareBody('name=bar', harPostData), false);
});

test('compareBody - plain text matching', () => {
    const harPostData: HarPostData = { mimeType: 'text/plain', text: 'hello world' };
    assert.strictEqual(compareBody('hello world', harPostData), true);
});

test('compareBody - plain text mismatch', () => {
    const harPostData: HarPostData = { mimeType: 'text/plain', text: 'hello world' };
    assert.strictEqual(compareBody('hello there', harPostData), false);
});

test('compareBody - harPostData undefined, empty reqBody', () => {
    assert.strictEqual(compareBody('', undefined), true);
});

test('compareBody - harPostData undefined, non-empty reqBody', () => {
    assert.strictEqual(compareBody('some body', undefined), false);
});

test('compareBody - harPostData.text is not a string (null)', () => {
    const harPostData = { mimeType: 'text/plain' } as unknown as HarPostData;
    assert.strictEqual(compareBody('', harPostData), true);
    assert.strictEqual(compareBody('not empty', harPostData), false);
});

test('compareBody - both bodies empty', () => {
    const harPostData: HarPostData = { mimeType: 'text/plain', text: '' };
    assert.strictEqual(compareBody('', harPostData), true);
});

test('compareBody - harPostData.text is empty string, reqBody non-empty', () => {
    const harPostData: HarPostData = { mimeType: 'text/plain', text: '' };
    assert.strictEqual(compareBody('hello', harPostData), false);
});

test('compareBody - mimeType with charset suffix', () => {
    const harPostData: HarPostData = { mimeType: 'application/json; charset=utf-8', text: '{"a":1}' };
    assert.strictEqual(compareBody('{"a":1}', harPostData), true);
});

test('compareBody - SAZ form params match a non-empty request body', () => {
    const harPostData: HarPostData = {
        mimeType: 'application/x-www-form-urlencoded',
        params: [{ name: 'name', value: 'Jane Doe' }, { name: 'token', value: 'a=b' }]
    };
    assert.strictEqual(compareBody('token=a%3Db&name=Jane+Doe', harPostData), true);
});

test('compareBody - base64 HAR bodies match raw binary request bytes', () => {
    const body = Buffer.from([0, 255, 65, 128]);
    const harPostData: HarPostData = {
        mimeType: 'application/octet-stream',
        text: body.toString('base64'),
        encoding: 'base64'
    };
    assert.strictEqual(compareBody(body, harPostData), true);
});
