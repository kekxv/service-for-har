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

function makeRequest(port: number, p: string, method: string = 'GET', body?: string | Buffer): Promise<{ status: number; body: string; headers: http.IncomingHttpHeaders }> {
    return new Promise((resolve, reject) => {
        const req = http.request(`http://localhost:${port}${p}`, { method }, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk.toString());
            res.on('end', () => resolve({ status: res.statusCode || 0, body: data, headers: res.headers }));
        });
        req.on('error', reject);
        if (body !== undefined) req.write(body);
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

test('Integration - unconditional GET recovers a recorded 304 representation', async (t) => {
    const dir = await fs.mkdtemp(path.join(tmpdir(), 'cached-replay-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    await createTestHarDir(dir, {
        'cached.har': { log: { entries: [{
            request: { method: 'GET', url: 'http://example.com/view/index.html', headers: [] },
            response: {
                status: 304, statusText: 'Not Modified',
                headers: [{ name: 'Last-Modified', value: 'Mon, 23 Nov 2026 09:44:40 GMT' }],
                content: { mimeType: 'text/html', encoding: 'base64', text: Buffer.from('<html>cached</html>').toString('base64') }
            }
        }] } }
    });
    const { server, port } = await startTestServer([dir], path.join(dir, 'storage'));
    t.after(() => server.close());
    const result = await makeRequest(port, '/view/index.html');
    assert.strictEqual(result.status, 200);
    assert.strictEqual(result.body, '<html>cached</html>');
    assert.strictEqual(result.headers['content-type'], 'text/html');
    assert.strictEqual(result.headers['last-modified'], 'Mon, 23 Nov 2026 09:44:40 GMT');

    const conditional = await new Promise<{ status: number; body: string }>((resolve, reject) => {
        http.get(`http://localhost:${port}/view/index.html`, {
            headers: { 'If-Modified-Since': 'Mon, 23 Nov 2026 09:44:40 GMT' }
        }, res => {
            let body = '';
            res.on('data', chunk => body += chunk);
            res.on('end', () => resolve({ status: res.statusCode!, body }));
        }).on('error', reject);
    });
    assert.strictEqual(conditional.status, 304);
    assert.strictEqual(conditional.body, '');
});

test('Integration - 304 without a saved representation remains bodyless', async (t) => {
    const dir = await fs.mkdtemp(path.join(tmpdir(), 'empty-304-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    await createTestHarDir(dir, { 'cached.har': makeHar('GET', 'http://example.com/cached', 304, 'Not Modified') });
    const { server, port } = await startTestServer([dir], path.join(dir, 'storage'));
    t.after(() => server.close());
    const result = await makeRequest(port, '/cached');
    assert.strictEqual(result.status, 304);
    assert.strictEqual(result.body, '');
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

test('Integration - binary request bodies match base64 HAR postData without UTF-8 corruption', async (t) => {
    const dir = await fs.mkdtemp(path.join(tmpdir(), 'binary-body-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    const body = Buffer.from([0, 255, 65, 128]);
    await createTestHarDir(dir, {
        'binary.har': {
            log: { entries: [
                {
                    request: { method: 'POST', url: 'http://example.com/binary', headers: [], postData: { mimeType: 'application/octet-stream', text: 'fallback' } },
                    response: { status: 200, statusText: 'OK', headers: [], content: { mimeType: 'text/plain', text: 'fallback' } }
                },
                {
                    request: { method: 'POST', url: 'http://example.com/binary', headers: [], postData: { mimeType: 'application/octet-stream', text: body.toString('base64'), encoding: 'base64' } },
                    response: { status: 200, statusText: 'OK', headers: [], content: { mimeType: 'text/plain', text: 'binary matched' } }
                }
            ] }
        }
    });
    const { server, port } = await startTestServer([dir], path.join(dir, 'storage'));
    t.after(() => server.close());

    const result = await makeRequest(port, '/binary', 'POST', body);
    assert.strictEqual(result.body, 'binary matched');
});

test('Integration - oversized replay request bodies are rejected with 413', async (t) => {
    const dir = await fs.mkdtemp(path.join(tmpdir(), 'large-body-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    await createTestHarDir(dir, { 'large.har': makeHar('POST', 'http://example.com/large', 200, 'OK', 'unused') });
    const { server, port } = await startTestServer([dir], path.join(dir, 'storage'));
    t.after(() => server.close());

    const response = await new Promise<string>((resolve, reject) => {
        const socket = net.connect(port, '127.0.0.1', () => {
            socket.write(`POST /large HTTP/1.1\r\nHost: localhost:${port}\r\nContent-Length: 104857601\r\nConnection: close\r\n\r\n`);
        });
        let data = '';
        socket.setEncoding('utf8');
        socket.on('data', chunk => data += chunk);
        socket.on('end', () => resolve(data));
        socket.on('error', reject);
    });
    assert.match(response, /^HTTP\/1\.1 413/);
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

test('Integration - unsupported upload returns one 400 response without redirecting', async (t) => {
    const storageDir = await fs.mkdtemp(path.join(tmpdir(), 'storage-upload-invalid-'));
    const { server, port } = await startTestServer([], storageDir);
    t.after(async () => {
        await server.close();
        await fs.rm(storageDir, { recursive: true, force: true });
    });

    const boundary = '----har-upload-test';
    const body = Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="harfile"; filename="notes.txt"\r\nContent-Type: text/plain\r\n\r\nnot a HAR file\r\n--${boundary}--\r\n`
    );
    const result = await new Promise<{ status: number; location?: string }>((resolve, reject) => {
        const req = http.request(`http://localhost:${port}/_manage/upload`, {
            method: 'POST',
            headers: {
                'Content-Type': `multipart/form-data; boundary=${boundary}`,
                'Content-Length': body.length
            }
        }, res => {
            res.resume();
            res.on('end', () => resolve({ status: res.statusCode || 0, location: res.headers.location }));
        });
        req.on('error', reject);
        req.end(body);
    });
    assert.strictEqual(result.status, 400);
    assert.strictEqual(result.location, undefined);
});
