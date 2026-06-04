#!/usr/bin/env node

import { HarReplayServer } from './server/har-replay-server.js';

// ===== CLI 参数解析 =====

interface ParsedArgs {
    port?: number;
    storagePath?: string;
    sources: string[];
}

/**
 * 增强版 CLI 参数解析
 * 支持格式：
 *   --port=3000    --port 3000    -p 3000
 *   --path=/dir    --path /dir    -s /dir
 */
function parseArgv(): ParsedArgs {
    const args = process.argv.slice(2);
    let port: number | undefined;
    let storagePath: string | undefined;
    const sources: string[] = [];

    for (let i = 0; i < args.length; i++) {
        const arg = args[i];

        // --port=3000
        if (arg.startsWith('--port=')) {
            const val = arg.split('=').slice(1).join('=');
            if (!val || val.trim() === '') {
                console.warn('[WARN] --port value is empty, ignored.');
            } else {
                const p = parseInt(val, 10);
                if (isNaN(p) || p < 1 || p > 65535) {
                    console.warn(`[WARN] Invalid port number: ${val}. Must be 1-65535. Ignored.`);
                } else {
                    port = p;
                }
            }
        }
        // --port 3000 / -p 3000
        else if (arg === '--port' || arg === '-p') {
            const next = args[++i];
            if (!next || next.startsWith('-')) {
                console.warn(`[WARN] ${arg} requires a value (1-65535), ignored.`);
                i--; // back up
            } else {
                const p = parseInt(next, 10);
                if (isNaN(p) || p < 1 || p > 65535) {
                    console.warn(`[WARN] Invalid port number: ${next}. Must be 1-65535. Ignored.`);
                } else {
                    port = p;
                }
            }
        }
        // --path=/dir
        else if (arg.startsWith('--path=')) {
            const val = arg.split('=').slice(1).join('=');
            if (!val || val.trim() === '') {
                console.warn('[WARN] --path value is empty, ignored.');
            } else {
                storagePath = val;
            }
        }
        // --path /dir / -s /dir
        else if (arg === '--path' || arg === '-s') {
            const next = args[++i];
            if (!next || next.startsWith('-')) {
                console.warn(`[WARN] ${arg} requires a value, ignored.`);
                i--; // back up
            } else {
                storagePath = next;
            }
        }
        // 位置参数（路径）
        else {
            sources.push(arg);
        }
    }

    return { port, storagePath, sources };
}

// ===== 解析与启动 =====

const parsed = parseArgv();

// 端口优先级: CLI > 环境变量 PORT > 默认 3000
const port = parsed.port ?? (process.env.PORT ? parseInt(process.env.PORT, 10) : 3000);

// 存储路径优先级: CLI > 环境变量 STORAGE_PATH > 默认 ./har_storage
const storageDir = parsed.storagePath ?? process.env.STORAGE_PATH ?? './har_storage';

const sources = parsed.sources;

if (sources.length === 0) {
    console.log('Usage: service-for-har [path-to-har-file | path-to-directory] ... [--port PORT | -p PORT] [--path DIR | -s DIR]');
    console.log('No initial paths provided. Server will start with an empty set, manage files via UI.');
}

const server = new HarReplayServer(sources, storageDir, port);
server.start();
