/**
 * HAR 回放服务器主类
 * 整合所有模块：类型、工具、UI、处理器
 */

import http, { IncomingMessage, ServerResponse } from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import chalk from 'chalk';
import type { HarEntry, ReplayState } from '../types/har.types.js';
import { compareBody, compareQueryParams } from '../utils/request-matcher.js';
import { loadHarFiles, printLoadSummary } from '../utils/har-loader.js';
import { escapeHtml, buildManagementViewModel, renderManagementPage } from './management-ui.js';
import { buildRequestDetails, renderRequestDetailsPage } from './request-details.js';
import { handleUpload, handleDelete, handleReload, handleReset } from './handlers.js';

// 常量：带 body 的 HTTP 方法
const METHODS_WITH_BODY = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const MAX_REPLAY_BODY_SIZE = 100 * 1024 * 1024;

class RequestBodyTooLargeError extends Error {
    constructor() {
        super(`Request body exceeds ${MAX_REPLAY_BODY_SIZE} bytes.`);
        this.name = 'RequestBodyTooLargeError';
    }
}

export class HarReplayServer {
    private port: number;
    private sources: string[];
    private storageDir: string;
    private harDataMap: Map<string, Map<string, ReplayState>> = new Map();
    private loadedHarFiles: string[] = [];
    private lastReloadTimestamp: Date | null = null;
    private server: http.Server | null = null;

    constructor(initialSources: string[], storageDir: string = './har_storage', port: number = 3000) {
        this.port = port;
        this.storageDir = path.resolve(storageDir);
        this.sources = [...initialSources.map(s => path.resolve(s)), this.storageDir];
    }

    /**
     * 根据路径扩展名和方法选择 chalk 颜色函数
     * Bug fix (#7): 原名为 colorizeUrlPath，但实际使用了 method 参数，
     * 现重命名为 colorizeRequestLine 更准确。
     */
    private colorizeRequestLine(method: string, urlPath: string): string {
        const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.ico', '.bmp']);
        const DOC_EXTS = new Set(['.html', '.htm']);
        const SCRIPT_EXTS = new Set(['.js', '.css']);
        const FONT_EXTS = new Set(['.woff', '.woff2', '.ttf', '.eot']);
        const ext = urlPath.includes('.') ? '.' + urlPath.split('.').pop()?.toLowerCase() : '';
        if (METHODS_WITH_BODY.has(method) || (method === 'GET' && ext === '')) return chalk.green(urlPath);
        if (IMAGE_EXTS.has(ext)) return chalk.magenta(urlPath);
        if (DOC_EXTS.has(ext)) return chalk.blue(urlPath);
        if (SCRIPT_EXTS.has(ext)) return chalk.cyan(urlPath);
        if (FONT_EXTS.has(ext)) return chalk.yellow(urlPath);
        if (method === 'GET') return chalk.green(urlPath);
        return urlPath;
    }

    /**
     * 加载所有 HAR 文件
     */
    public async loadHars(): Promise<void> {
        const result = await loadHarFiles(this.sources);
        this.harDataMap.clear();
        for (const [method, pathMap] of result.harDataMap.entries()) {
            this.harDataMap.set(method, pathMap);
        }
        this.loadedHarFiles = result.loadedFiles;
        this.lastReloadTimestamp = new Date();
        printLoadSummary(result);
    }

    /**
     * 启动服务器
     */
    public async start(): Promise<void> {
        await fs.mkdir(this.storageDir, { recursive: true });
        await this.loadHars();

        this.server = http.createServer(this.requestHandler);
        this.server.listen(this.port, () => {
            console.log(`🚀 HAR Replay Server is running on http://localhost:${this.port}`);
            console.log(`✅ Management UI is available at http://localhost:${this.port}/_manage`);
            console.log(`   HAR files will be saved to: ${this.storageDir}`);
        }).on('error', (err) => {
            console.error('[FATAL] Failed to start server:', err);
        });
    }

    /**
     * 关闭服务器
     */
    public close(): Promise<void> {
        return new Promise((resolve) => {
            if (this.server) {
                this.server.close(() => resolve());
            } else {
                resolve();
            }
        });
    }

    // ===== 请求处理 =====

    private requestHandler = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
        // Bug fix (#8): 处理可能不存在的 Host header
        const host = req.headers.host || 'localhost';
        const url = new URL(req.url || '/', `http://${host}`);
        const method = req.method?.toUpperCase() || 'GET';

        // 管理页面路由
        if (url.pathname.startsWith('/_manage')) {
            return this.handleManagementRequest(req, res, method, url, host);
        }

        // HAR 回放请求
        return this.replayRequest(req, res, method, url.pathname);
    };

    private async handleManagementRequest(
        req: IncomingMessage,
        res: ServerResponse,
        method: string,
        url: URL,
        host: string
    ): Promise<void> {
        if (method === 'GET' && url.pathname === '/_manage') {
            return this.serveManagementUi(res);
        }
        if (method === 'GET' && url.pathname === '/_manage/request-details') {
            return this.serveRequestDetails(req, res);
        }
        if (method === 'POST') {
            switch (url.pathname) {
                case '/_manage/upload':
                    return handleUpload(req, res, this.buildHandlerContext());
                case '/_manage/delete':
                    return handleDelete(req, res, this.buildHandlerContext());
                case '/_manage/reload':
                    await this.reloadAllHars();
                    res.writeHead(302, { Location: '/_manage?status=reloaded' }).end();
                    return;
                case '/_manage/reset':
                    handleReset(this.buildHandlerContext());
                    res.writeHead(302, { Location: '/_manage?status=reset' }).end();
                    return;
            }
        }
        // 未知管理路由，返回 404
        res.writeHead(404).end('Not found');
    }

    private serveManagementUi(res: ServerResponse): void {
        const model = buildManagementViewModel({
            storageDir: this.storageDir,
            loadedHarFiles: this.loadedHarFiles,
            harDataMap: this.harDataMap,
            lastReloadTimestamp: this.lastReloadTimestamp
        });
        const html = renderManagementPage(model);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
    }

    private async serveRequestDetails(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
        const method = url.searchParams.get('method') || '';
        const reqPath = url.searchParams.get('path') || '';

        const replayState = this.harDataMap.get(method)?.get(reqPath);
        if (!replayState || replayState.entries.length === 0) {
            res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end('<h2>No request data found for ' + escapeHtml(method) + ' ' + escapeHtml(reqPath) + '</h2>');
            return;
        }

        const items = buildRequestDetails(replayState.entries);
        const html = renderRequestDetailsPage(method, reqPath, items);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
    }

    // ===== HAR 回放 =====

    private async replayRequest(
        req: IncomingMessage,
        res: ServerResponse,
        method: string,
        urlPath: string
    ): Promise<void> {
        try {
            console.log(`[REQUEST] Received: ${method} ${this.colorizeRequestLine(method, urlPath)}`);
            const replayState = this.harDataMap.get(method)?.get(urlPath);
            if (!replayState || replayState.entries.length === 0) {
                console.warn(`[NO MATCH] No candidate found for path: ${method} ${urlPath}`);
                if (!res.headersSent) res.writeHead(404);
                if (!res.writableEnded) res.end(`No entry found for path: ${method} ${urlPath}`);
                return;
            }

            let priorityMatch: HarEntry | null = null;
            if (METHODS_WITH_BODY.has(method)) {
                const reqBody = await this.readRequestBody(req);
                for (const entry of replayState.entries) {
                    if (compareBody(reqBody, entry.request.postData)) {
                        priorityMatch = entry;
                        break;
                    }
                }
            } else {
                // 对于 GET 请求，尝试查询参数匹配
                const reqUrl = req.url || '/';
                for (const entry of replayState.entries) {
                    if (compareQueryParams(reqUrl, entry.request.url)) {
                        priorityMatch = entry;
                        break;
                    }
                }
            }

            if (priorityMatch) {
                console.log(chalk.green('[MATCH] Found a priority match.'));
                this.sendResponse(res, priorityMatch, req);
                return;
            }

            // Fallback: 循环回放
            const { entries, currentIndex } = replayState;
            const fallbackEntry = entries[currentIndex];
            console.log(`[MATCH] No priority match. Using fallback cycle: serving response ${chalk.yellow(currentIndex + 1)} of ${entries.length}`);
            replayState.currentIndex = (currentIndex + 1) % entries.length;
            this.sendResponse(res, fallbackEntry, req);
        } catch (error) {
            if (error instanceof RequestBodyTooLargeError) {
                if (!res.headersSent) res.writeHead(413);
                if (!res.writableEnded) res.end('Payload Too Large');
                return;
            }
            console.error(chalk.red('[FATAL REPLAY ERROR]'), error);
            if (!res.headersSent) res.writeHead(500);
            if (!res.writableEnded) res.end('Internal Server Error');
        }
    }

    /**
     * 发送 HAR 响应
     *
     * Bug fix (#4): statusText 可能为 undefined，使用 || '' 避免 crash
     */
    private sendResponse(res: ServerResponse, entry: HarEntry | null | undefined, req: IncomingMessage): void {
        if (!entry?.response) {
            if (!res.headersSent) res.writeHead(500);
            if (!res.writableEnded) res.end('Internal Server Error: Malformed HAR entry data.');
            return;
        }
        const { response } = entry;
        let status = response.status;
        let statusText = response.statusText || '';
        const savedBody = response.content?.text;
        if (status === 304 && savedBody && req.method?.toUpperCase() === 'GET') {
            if (this.requestMatchesResponseValidators(req, response.headers)) {
                statusText = response.statusText || 'Not Modified';
            } else {
                status = 200;
                statusText = 'OK';
            }
        }
        const headers: http.OutgoingHttpHeaders = {};
        response.headers
            .filter(h => !['content-encoding', 'transfer-encoding', 'connection', 'content-length'].includes(h.name.toLowerCase()))
            .forEach(h => { headers[h.name] = h.value; });

        if (status === 200 && !Object.keys(headers).some(name => name.toLowerCase() === 'content-type') && response.content?.mimeType) {
            headers['Content-Type'] = response.content.mimeType;
        }

        // Bug fix (#4): statusText fallback to empty string
        res.writeHead(status, statusText, headers);

        if (response.content?.text) {
            const body = response.content.encoding === 'base64'
                ? Buffer.from(response.content.text, 'base64')
                : response.content.text;
            res.end(body);
        } else {
            res.end();
        }
    }

    private requestMatchesResponseValidators(req: IncomingMessage, headers: HarEntry['response']['headers']): boolean {
        const responseHeader = (name: string) => headers.find(header => header.name.toLowerCase() === name)?.value;
        const ifNoneMatch = req.headers['if-none-match'];
        const etag = responseHeader('etag');
        if (ifNoneMatch !== undefined) {
            const candidates = (Array.isArray(ifNoneMatch) ? ifNoneMatch.join(',') : ifNoneMatch).split(',').map(value => value.trim());
            if (candidates.includes('*')) return true;
            if (!etag) return false;
            const weak = (value: string) => value.replace(/^W\//i, '');
            return candidates.some(candidate => weak(candidate) === weak(etag));
        }

        const ifModifiedSince = req.headers['if-modified-since'];
        const lastModified = responseHeader('last-modified');
        if (ifModifiedSince && lastModified) {
            const requestedAt = Date.parse(ifModifiedSince);
            const modifiedAt = Date.parse(lastModified);
            return Number.isFinite(requestedAt) && Number.isFinite(modifiedAt) && modifiedAt <= requestedAt;
        }
        return false;
    }

    private readRequestBody(req: IncomingMessage): Promise<Buffer> {
        return new Promise((resolve, reject) => {
            const contentLength = Number(req.headers['content-length']);
            if (Number.isFinite(contentLength) && contentLength > MAX_REPLAY_BODY_SIZE) {
                req.resume();
                reject(new RequestBodyTooLargeError());
                return;
            }

            const chunks: Buffer[] = [];
            let bodySize = 0;
            let tooLarge = false;
            req.on('data', chunk => {
                if (tooLarge) return;
                const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
                bodySize += bytes.length;
                if (bodySize > MAX_REPLAY_BODY_SIZE) {
                    tooLarge = true;
                    chunks.length = 0;
                    req.resume();
                    reject(new RequestBodyTooLargeError());
                    return;
                }
                chunks.push(bytes);
            });
            req.on('end', () => {
                if (!tooLarge) resolve(Buffer.concat(chunks, bodySize));
            });
            req.on('error', err => reject(err));
        });
    }

    // ===== 内部辅助 =====

    private buildHandlerContext() {
        return {
            storageDir: this.storageDir,
            harDataMap: this.harDataMap,
            loadedHarFiles: this.loadedHarFiles,
            sources: this.sources,
            onReload: (result: Awaited<ReturnType<typeof loadHarFiles>>) => {
                this.loadedHarFiles = result.loadedFiles;
                this.lastReloadTimestamp = new Date();
                printLoadSummary(result);
            },
            onReset: () => {}
        };
    }

    private async reloadAllHars(): Promise<void> {
        console.log(chalk.blue('\n[RELOAD] Reloading all HAR files due to a change...'));
        await handleReload(this.buildHandlerContext());
    }
}
