import test from 'node:test';
import assert from 'node:assert';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { loadHarFiles, processSingleHarFile, resolveHarFilePaths } from '../src/utils/har-loader.js';
import type { ReplayState } from '../src/types/har.types.js';

function makeHar(method: string, url: string, status: number, body?: string): object {
    return {
        log: {
            version: '1.2',
            creator: { name: 'test', version: '1.0' },
            entries: [{
                request: {
                    method,
                    url,
                    headers: [],
                    ...(body ? { postData: { mimeType: 'text/plain', text: body } } : {})
                },
                response: {
                    status,
                    statusText: 'OK',
                    headers: [],
                    content: { mimeType: 'text/plain', text: body || '' }
                }
            }]
        }
    };
}

async function writeTempHar(filename: string, json: object, dir: string): Promise<string> {
    const filePath = path.join(dir, filename);
    await fs.writeFile(filePath, JSON.stringify(json), 'utf-8');
    return filePath;
}

// --- resolveHarFilePaths tests ---

test('resolveHarFilePaths - directory with .har files', async () => {
    const dir = path.join(tmpdir(), 'har-test-dir-1');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'a.har'), '{}');
    await fs.writeFile(path.join(dir, 'b.har'), '{}');
    await fs.writeFile(path.join(dir, 'c.txt'), 'not har');

    const files = await resolveHarFilePaths([dir]);
    assert.strictEqual(files.length, 2);
    assert.ok(files.some(f => f.endsWith('a.har')));
    assert.ok(files.some(f => f.endsWith('b.har')));

    await fs.rm(dir, { recursive: true, force: true });
});

test('resolveHarFilePaths - single .har file path', async () => {
    const dir = path.join(tmpdir(), 'har-test-dir-2');
    await fs.mkdir(dir, { recursive: true });
    const filePath = path.join(dir, 'single.har');
    await fs.writeFile(filePath, '{}');

    const files = await resolveHarFilePaths([filePath]);
    assert.deepStrictEqual(files, [filePath]);

    await fs.rm(dir, { recursive: true, force: true });
});

test('resolveHarFilePaths - non-existent path is silently ignored', async () => {
    const files = await resolveHarFilePaths(['/non/existent/path']);
    assert.deepStrictEqual(files, []);
});

test('resolveHarFilePaths - empty sources', async () => {
    const files = await resolveHarFilePaths([]);
    assert.deepStrictEqual(files, []);
});

// --- loadHarFiles tests ---

test('loadHarFiles - valid HAR file', async () => {
    const dir = path.join(tmpdir(), 'har-test-load-1');
    await fs.mkdir(dir, { recursive: true });
    await writeTempHar('test.har', makeHar('GET', 'http://example.com/api', 200, 'hello'), dir);

    const result = await loadHarFiles([dir]);
    assert.strictEqual(result.loadedFiles.length, 1);
    assert.ok(result.harDataMap.has('GET'));
    assert.ok(result.harDataMap.get('GET')!.has('/api'));

    await fs.rm(dir, { recursive: true, force: true });
});

test('loadHarFiles - multiple HAR files', async () => {
    const dir = path.join(tmpdir(), 'har-test-load-2');
    await fs.mkdir(dir, { recursive: true });
    await writeTempHar('a.har', makeHar('GET', 'http://example.com/api', 200, 'a'), dir);
    await writeTempHar('b.har', makeHar('POST', 'http://example.com/api', 201, 'b'), dir);

    const result = await loadHarFiles([dir]);
    assert.strictEqual(result.loadedFiles.length, 2);
    assert.ok(result.harDataMap.has('GET'));
    assert.ok(result.harDataMap.has('POST'));

    await fs.rm(dir, { recursive: true, force: true });
});

// --- Bug fix regression tests ---

test('loadHarFiles - malformed URL is skipped gracefully (Bug #1)', async () => {
    const dir = path.join(tmpdir(), 'har-test-bug1');
    await fs.mkdir(dir, { recursive: true });

    // HAR with one malformed URL entry
    const badHar = {
        log: {
            entries: [{
                request: { method: 'GET', url: '://not a valid url', headers: [] },
                response: { status: 200, statusText: 'OK', headers: [], content: { mimeType: 'text/plain', text: '' } }
            }, {
                request: { method: 'GET', url: 'http://example.com/valid', headers: [] },
                response: { status: 200, statusText: 'OK', headers: [], content: { mimeType: 'text/plain', text: '' } }
            }]
        }
    };
    await writeTempHar('bad.har', badHar, dir);

    // Should not throw
    const result = await loadHarFiles([dir]);
    // The malformed URL entry should be skipped, the valid one should be loaded
    assert.ok(result.harDataMap.has('GET'));
    assert.strictEqual(result.harDataMap.get('GET')!.get('/valid')?.entries.length, 1);

    await fs.rm(dir, { recursive: true, force: true });
});

test('loadHarFiles - missing method is skipped gracefully (Bug #3)', async () => {
    const dir = path.join(tmpdir(), 'har-test-bug3');
    await fs.mkdir(dir, { recursive: true });

    const badHar = {
        log: {
            entries: [{
                request: { url: 'http://example.com/nomethod', headers: [] },
                response: { status: 200, statusText: 'OK', headers: [], content: { mimeType: 'text/plain', text: '' } }
            }, {
                request: { method: 'GET', url: 'http://example.com/hasmethod', headers: [] },
                response: { status: 200, statusText: 'OK', headers: [], content: { mimeType: 'text/plain', text: '' } }
            }]
        }
    };
    await writeTempHar('nomethod.har', badHar, dir);

    const result = await loadHarFiles([dir]);
    // The entry without method should be skipped
    assert.ok(result.harDataMap.has('GET'));
    assert.strictEqual(result.harDataMap.get('GET')!.get('/hasmethod')?.entries.length, 1);

    await fs.rm(dir, { recursive: true, force: true });
});

test('loadHarFiles - BOM-prefixed HAR file', async () => {
    const dir = path.join(tmpdir(), 'har-test-bom');
    await fs.mkdir(dir, { recursive: true });

    const harJson = makeHar('GET', 'http://example.com/bom', 200, 'bom');
    const bomContent = '﻿' + JSON.stringify(harJson);
    await fs.writeFile(path.join(dir, 'bom.har'), bomContent, 'utf-8');

    const result = await loadHarFiles([dir]);
    assert.ok(result.harDataMap.has('GET'));
    assert.ok(result.harDataMap.get('GET')!.has('/bom'));

    await fs.rm(dir, { recursive: true, force: true });
});

test('loadHarFiles - invalid JSON', async () => {
    const dir = path.join(tmpdir(), 'har-test-invalid');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'bad.har'), 'not json at all', 'utf-8');

    // Should not throw
    const result = await loadHarFiles([dir]);
    assert.strictEqual(result.loadedFiles.length, 1);
    assert.strictEqual(result.harDataMap.size, 0);

    await fs.rm(dir, { recursive: true, force: true });
});

test('loadHarFiles - no .har files', async () => {
    const dir = path.join(tmpdir(), 'har-test-empty');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'readme.txt'), 'nothing here', 'utf-8');

    const result = await loadHarFiles([dir]);
    assert.strictEqual(result.loadedFiles.length, 0);
    assert.strictEqual(result.harDataMap.size, 0);

    await fs.rm(dir, { recursive: true, force: true });
});
