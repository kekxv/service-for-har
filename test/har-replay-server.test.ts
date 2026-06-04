import test from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { HarReplayServer } from '../src/server/har-replay-server.js';

function makeHar(method: string, url: string, status: number, statusText: string, body?: string): object {
    return {
        log: {
            version: '1.2',
            creator: { name: 'test', version: '1.0' },
            entries: [{
                request: { method, url, headers: [] },
                response: { status, statusText, headers: [], content: { mimeType: 'text/plain', text: body || '' } }
            }]
        }
    };
}

async function createTestHarDir(dir: string, files: Record<string, object>): Promise<void> {
    await fs.mkdir(dir, { recursive: true });
    for (const [name, json] of Object.entries(files)) {
        await fs.writeFile(path.join(dir, name), JSON.stringify(json), 'utf-8');
    }
}

function makeRequest(port: number, p: string, method: string = 'GET', body?: string): Promise<{ status: number; body: string; headers: http.IncomingHttpHeaders }> {
    return new Promise((resolve, reject) => {
        const req = http.request(`http://localhost:${port}${p}`, { method }, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk.toString());
            res.on('end', () => resolve({ status: res.statusCode || 0, body: data, headers: res.headers }));
        });
        req.on('error', reject);
        if (body) req.write(body);
        req.end();
    });
}

async function getAvailablePort(): Promise<number> {
    return new Promise((resolve, reject) => {
        const server = net.createServer();
        server.listen(0, '127.0.0.1', () => {
            const addr = server.address();
            const port = (addr as net.AddressInfo).port;
            server.close(() => resolve(port));
        });
        server.on('error', reject);
    });
}

async function startTestServer(sources: string[], storageDir: string): Promise<{ server: HarReplayServer; port: number }> {
    const port = await getAvailablePort();
    const server = new HarReplayServer(sources, storageDir, port);
    await server.start();
    return { server, port };
}

test.afterEach(async () => {
    await new Promise(r => setTimeout(r, 50));
});

test('Integration - Management UI serves HTML at /_manage', async (t) => {
    const dir = path.join(tmpdir(), 'mgmt-' + Date.now());
    const storageDir = path.join(tmpdir(), 'storage-' + Date.now());
    const { server, port } = await startTestServer([dir], storageDir);
    t.after(async () => server.close());

    const result = await makeRequest(port, '/_manage');
    assert.strictEqual(result.status, 200);
    assert.ok(result.body.includes('HAR Replay Server'));
});

test('Integration - GET request replay returns HAR response', async (t) => {
    const dir = path.join(tmpdir(), 'get-' + Date.now());
    await createTestHarDir(dir, {
        'test.har': makeHar('GET', 'http://example.com/api/hello', 200, 'OK', 'Hello from HAR')
    });

    const storageDir = path.join(tmpdir(), 'storage-' + Date.now());
    const { server, port } = await startTestServer([dir], storageDir);
    t.after(async () => server.close());

    const result = await makeRequest(port, '/api/hello');
    assert.strictEqual(result.status, 200);
    assert.strictEqual(result.body, 'Hello from HAR');
});

test('Integration - 404 for unmatched path', async (t) => {
    const dir = path.join(tmpdir(), '404-' + Date.now());
    await createTestHarDir(dir, {
        'test.har': makeHar('GET', 'http://example.com/existing', 200, 'OK', 'exists')
    });

    const storageDir = path.join(tmpdir(), 'storage-' + Date.now());
    const { server, port } = await startTestServer([dir], storageDir);
    t.after(async () => server.close());

    const result = await makeRequest(port, '/nonexistent');
    assert.strictEqual(result.status, 404);
});

test('Integration - Response with empty statusText does not crash (Bug #4)', async (t) => {
    const dir = path.join(tmpdir(), 'status-' + Date.now());
    await createTestHarDir(dir, {
        'test.har': {
            log: {
                entries: [{
                    request: { method: 'GET', url: 'http://example.com/empty-status', headers: [] },
                    response: { status: 200, statusText: '', headers: [], content: { mimeType: 'text/plain', text: 'no status text' } }
                }]
            }
        }
    });

    const storageDir = path.join(tmpdir(), 'storage-' + Date.now());
    const { server, port } = await startTestServer([dir], storageDir);
    t.after(async () => server.close());

    const result = await makeRequest(port, '/empty-status');
    assert.strictEqual(result.status, 200);
    assert.strictEqual(result.body, 'no status text');
});

test('Integration - Request handles any host correctly (Bug #8)', async (t) => {
    const dir = path.join(tmpdir(), 'host-' + Date.now());
    await createTestHarDir(dir, {
        'test.har': makeHar('GET', 'http://example.com/no-host', 200, 'OK', 'works')
    });

    const storageDir = path.join(tmpdir(), 'storage-' + Date.now());
    const { server, port } = await startTestServer([dir], storageDir);
    t.after(async () => server.close());

    const result = await makeRequest(port, '/no-host');
    assert.strictEqual(result.status, 200);
    assert.strictEqual(result.body, 'works');
});

test('Integration - Cycle fallback for multiple responses', async (t) => {
    const dir = path.join(tmpdir(), 'cycle-' + Date.now());
    await createTestHarDir(dir, {
        'test.har': {
            log: {
                entries: [
                    {
                        request: { method: 'GET', url: 'http://example.com/cycle?a=1', headers: [] },
                        response: { status: 200, statusText: 'OK', headers: [], content: { mimeType: 'text/plain', text: 'response-1' } }
                    },
                    {
                        request: { method: 'GET', url: 'http://example.com/cycle?b=2', headers: [] },
                        response: { status: 200, statusText: 'OK', headers: [], content: { mimeType: 'text/plain', text: 'response-2' } }
                    }
                ]
            }
        }
    });

    const storageDir = path.join(tmpdir(), 'storage-' + Date.now());
    const { server, port } = await startTestServer([dir], storageDir);
    t.after(async () => server.close());

    const r1 = await makeRequest(port, '/cycle');
    assert.strictEqual(r1.body, 'response-1');

    const r2 = await makeRequest(port, '/cycle');
    assert.strictEqual(r2.body, 'response-2');

    const r3 = await makeRequest(port, '/cycle');
    assert.strictEqual(r3.body, 'response-1');
});

test('Integration - POST request with body matching', async (t) => {
    const dir = path.join(tmpdir(), 'post-' + Date.now());
    await createTestHarDir(dir, {
        'test.har': {
            log: {
                entries: [{
                    request: {
                        method: 'POST',
                        url: 'http://example.com/api/data',
                        headers: [{ name: 'Content-Type', value: 'application/json' }],
                        postData: { mimeType: 'application/json', text: '{"action":"save"}' }
                    },
                    response: { status: 201, statusText: 'Created', headers: [], content: { mimeType: 'application/json', text: '{"id":1}' } }
                }]
            }
        }
    });

    const storageDir = path.join(tmpdir(), 'storage-' + Date.now());
    const { server, port } = await startTestServer([dir], storageDir);
    t.after(async () => server.close());

    const result = await makeRequest(port, '/api/data', 'POST', '{"action":"save"}');
    assert.strictEqual(result.status, 201);
    assert.strictEqual(result.body, '{"id":1}');
});

test('Integration - Upload HAR to storageDir, reload, and replay', async (t) => {
    // Covers: upload → save to storageDir → reload → discover → replay
    // This is the exact bug that was missed before (storageDir was not in sources).
    const storageDir = path.join(tmpdir(), 'storage-upload-' + Date.now());
    await fs.mkdir(storageDir, { recursive: true });

    // Start with empty sources
    const { server, port } = await startTestServer([], storageDir);
    t.after(async () => server.close());

    // Verify empty state
    const result0 = await makeRequest(port, '/_manage');
    assert.strictEqual(result0.status, 200);
    assert.ok(result0.body.includes('No HAR files loaded'));

    // Simulate upload by writing HAR file directly to storageDir
    const harContent = JSON.stringify(makeHar('GET', 'http://example.com/uploaded', 200, 'OK', 'from upload'));
    await fs.writeFile(path.join(storageDir, 'uploaded.har'), harContent, 'utf-8');

    // Trigger reload via POST /_manage/reload
    await new Promise<void>((resolve) => {
        const req = http.request(`http://localhost:${port}/_manage/reload`, { method: 'POST' }, (res) => {
            // Follow redirect or not, we just need the reload to be triggered
            res.resume();
            res.on('end', () => resolve());
            res.on('error', () => resolve());
        });
        req.on('error', () => resolve());
        req.end();
    });

    // Wait for reload to complete
    await new Promise(r => setTimeout(r, 100));

    // Now the uploaded HAR should be replayable
    const result = await makeRequest(port, '/uploaded');
    assert.strictEqual(result.status, 200);
    assert.strictEqual(result.body, 'from upload');
});
