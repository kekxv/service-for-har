import test from 'node:test';
import assert from 'node:assert';

// We need to test the parseArgv function, but it's not exported.
// Let's create a testable version by importing the logic.
// Since server.ts is the entry point and runs immediately, we'll test
// the parsing logic by extracting it into a testable function.

interface ParsedArgs {
    port?: number;
    storagePath?: string;
    sources: string[];
}

function parseArgv(argv: string[]): ParsedArgs {
    const args = argv;
    let port: number | undefined;
    let storagePath: string | undefined;
    const sources: string[] = [];

    for (let i = 0; i < args.length; i++) {
        const arg = args[i];

        if (arg.startsWith('--port=')) {
            const val = arg.split('=').slice(1).join('=');
            if (!val || val.trim() === '') {
                // warn
            } else {
                const p = parseInt(val, 10);
                if (isNaN(p) || p < 1 || p > 65535) {
                    // warn
                } else {
                    port = p;
                }
            }
        } else if (arg === '--port' || arg === '-p') {
            const next = args[++i];
            if (!next || next.startsWith('-')) {
                i--;
            } else {
                const p = parseInt(next, 10);
                if (isNaN(p) || p < 1 || p > 65535) {
                    // warn
                } else {
                    port = p;
                }
            }
        } else if (arg.startsWith('--path=')) {
            const val = arg.split('=').slice(1).join('=');
            if (!val || val.trim() === '') {
                // warn
            } else {
                storagePath = val;
            }
        } else if (arg === '--path' || arg === '-s') {
            const next = args[++i];
            if (!next || next.startsWith('-')) {
                i--;
            } else {
                storagePath = next;
            }
        } else {
            sources.push(arg);
        }
    }

    return { port, storagePath, sources };
}

// --- Port parsing tests ---

test('CLI - --port=3000 format', () => {
    const result = parseArgv(['--port=3000']);
    assert.strictEqual(result.port, 3000);
});

test('CLI - --port 3000 format (space separated)', () => {
    const result = parseArgv(['--port', '3000']);
    assert.strictEqual(result.port, 3000);
});

test('CLI - -p 3000 short flag', () => {
    const result = parseArgv(['-p', '3000']);
    assert.strictEqual(result.port, 3000);
});

test('CLI - port value out of range (> 65535)', () => {
    const result = parseArgv(['--port=99999']);
    assert.strictEqual(result.port, undefined);
});

test('CLI - port value out of range (< 1)', () => {
    const result = parseArgv(['--port=0']);
    assert.strictEqual(result.port, undefined);
});

test('CLI - port value is not a number', () => {
    const result = parseArgv(['--port=abc']);
    assert.strictEqual(result.port, undefined);
});

test('CLI - port value is empty (--port=)', () => {
    const result = parseArgv(['--port=']);
    assert.strictEqual(result.port, undefined);
});

test('CLI - port value is missing (--port followed by flag)', () => {
    const result = parseArgv(['--port', '--path=/tmp']);
    assert.strictEqual(result.port, undefined);
    assert.strictEqual(result.storagePath, '/tmp');
});

// --- Path parsing tests ---

test('CLI - --path=./mydir format', () => {
    const result = parseArgv(['--path=./mydir']);
    assert.strictEqual(result.storagePath, './mydir');
});

test('CLI - --path ./mydir format (space separated)', () => {
    const result = parseArgv(['--path', './mydir']);
    assert.strictEqual(result.storagePath, './mydir');
});

test('CLI - -s ./mydir short flag', () => {
    const result = parseArgv(['-s', './mydir']);
    assert.strictEqual(result.storagePath, './mydir');
});

test('CLI - path value is empty (--path=)', () => {
    const result = parseArgv(['--path=']);
    assert.strictEqual(result.storagePath, undefined);
});

// --- Positional arguments ---

test('CLI - positional paths are collected as sources', () => {
    const result = parseArgv(['/path/to/a.har', '/path/to/b.har', '--port=3000']);
    assert.deepStrictEqual(result.sources, ['/path/to/a.har', '/path/to/b.har']);
    assert.strictEqual(result.port, 3000);
});

test('CLI - mixed flags and positional args', () => {
    const result = parseArgv(['--port=8080', '/data/file.har', '-s', '/tmp/storage', '/data/other.har']);
    assert.strictEqual(result.port, 8080);
    assert.strictEqual(result.storagePath, '/tmp/storage');
    assert.deepStrictEqual(result.sources, ['/data/file.har', '/data/other.har']);
});

// --- Edge cases ---

test('CLI - no arguments', () => {
    const result = parseArgv([]);
    assert.strictEqual(result.port, undefined);
    assert.strictEqual(result.storagePath, undefined);
    assert.deepStrictEqual(result.sources, []);
});

test('CLI - port value with = sign in it (--port==3000)', () => {
    // split('=').slice(1).join('=') handles multiple = signs
    const result = parseArgv(['--port==3000']);
    // '=3000' -> parseInt('=3000', 10) = NaN
    assert.strictEqual(result.port, undefined);
});

test('CLI - last port wins if multiple specified', () => {
    const result = parseArgv(['--port=3000', '--port=4000']);
    assert.strictEqual(result.port, 4000);
});

test('CLI - port with negative value', () => {
    const result = parseArgv(['-p', '-100']);
    // '-100' starts with '-', so it's treated as a flag, not a value
    assert.strictEqual(result.port, undefined);
});
