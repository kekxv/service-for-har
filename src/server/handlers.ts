/**
 * 请求处理器：上传、删除、重载、重置
 */

import http, { IncomingMessage, ServerResponse } from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import formidable from 'formidable';
import chalk from 'chalk';
import { convertSazToHar } from '../saz-converter.js';
import type { ReplayState } from '../types/har.types.js';
import { loadHarFiles, resolveHarFilePaths } from '../utils/har-loader.js';

/**
 * 最大上传文件大小（100 MB）
 * Bug fix (#6): 防止 DoS 攻击
 */
const MAX_FILE_SIZE = 100 * 1024 * 1024;

export interface HandlerContext {
    storageDir: string;
    harDataMap: Map<string, Map<string, ReplayState>>;
    loadedHarFiles: string[];
    sources: string[];
    onReload: (result: Awaited<ReturnType<typeof loadHarFiles>>) => void;
    onReset: () => void;
}

/**
 * 格式化时间戳（与原始代码一致）
 */
function getFormattedTimestamp(): string {
    const d = new Date();
    const pad = (n: number) => n.toString().padStart(2, '0');
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}` +
           `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

/**
 * 处理文件上传
 * 支持 .har 和 .saz 文件，自动转换 SAZ → HAR
 */
export async function handleUpload(
    req: IncomingMessage,
    res: ServerResponse,
    ctx: HandlerContext
): Promise<void> {
    const form = formidable({
        uploadDir: ctx.storageDir,
        keepExtensions: true,
        maxFileSize: MAX_FILE_SIZE,
        maxFiles: 1,
    });

    form.parse(req, async (err, fields, files) => {
        if (err) {
            console.error('[ERROR] Failed to parse upload:', err);
            res.writeHead(500).end('Upload failed.');
            return;
        }
        const uploadedFile = Array.isArray(files.harfile) ? files.harfile[0] : files.harfile;
        if (!uploadedFile || uploadedFile.size === 0) {
            console.warn('[WARN] Upload attempt with no file or empty file.');
            if (uploadedFile?.filepath) {
                await fs.unlink(uploadedFile.filepath).catch(() => {});
            }
            res.writeHead(400).end('No file or empty file uploaded.');
            return;
        }
        try {
            const originalName = uploadedFile.originalFilename || 'unknown.har';
            const fileExt = path.extname(originalName).toLowerCase();

            // 处理 SAZ 文件
            if (fileExt === '.saz') {
                await processSazUpload(uploadedFile.filepath, originalName, ctx);
            }
            // 处理 HAR 文件
            else if (fileExt === '.har') {
                await processHarUpload(uploadedFile.filepath, originalName, ctx);
            }
            // 不支持的文件类型
            else {
                console.warn(`[WARN] Upload attempt with unsupported file type: ${fileExt}`);
                if (uploadedFile.filepath) {
                    await fs.unlink(uploadedFile.filepath).catch(() => {});
                }
                res.writeHead(400).end('Unsupported file type. Only .har and .saz files are allowed.');
                return;
            }
        } catch (processError) {
            console.error('[ERROR] Failed to process uploaded file:', processError);
            if (uploadedFile?.filepath) {
                await fs.unlink(uploadedFile.filepath).catch(() => {});
            }
            res.writeHead(500).end('Failed to process uploaded file.');
            return;
        } finally {
            res.writeHead(302, { Location: '/_manage' });
            res.end();
        }
    });
}

async function processSazUpload(
    filePath: string,
    originalName: string,
    ctx: HandlerContext
): Promise<void> {
    const baseName = originalName.replace(/\.saz$/i, '');
    const sanitizedName = baseName.replace(/[\\/:\"*?<>|]/g, '_');
    const timestamp = getFormattedTimestamp();
    const randomChars = crypto.randomBytes(3).toString('hex');
    const sazName = `${timestamp}_${sanitizedName}_${randomChars}.saz`;
    const sazPath = path.join(ctx.storageDir, sazName);

    // 保存原始 SAZ 文件
    await fs.rename(filePath, sazPath);
    console.log(chalk.green(`[UPLOAD] Saved new SAZ file as: ${sazName}`));

    // 转换为 HAR 文件
    const harName = `${timestamp}_${sanitizedName}_${randomChars}.har`;
    const harPath = path.join(ctx.storageDir, harName);

    try {
        // 先尝试 UTF-8 编码
        await convertSazToHar(sazPath, harPath);
        console.log(chalk.green(`[CONVERT] Converted SAZ to HAR: ${harName}`));

        // 删除原始 SAZ 文件
        await fs.unlink(sazPath).catch(() => {});
    } catch (utf8Error) {
        console.warn('[WARN] UTF-8 conversion failed, trying GBK encoding:', (utf8Error as Error).message);
        try {
            await convertSazToHar(sazPath, harPath, 'gbk');
            console.log(chalk.green(`[CONVERT] Converted SAZ to HAR with GBK encoding: ${harName}`));

            // 删除原始 SAZ 文件
            await fs.unlink(sazPath).catch(() => {});
        } catch (gbkError) {
            console.error('[ERROR] Both UTF-8 and GBK conversion failed:', gbkError);
            // 如果转换失败，删除上传的 SAZ 文件
            await fs.unlink(sazPath).catch(() => {});
            throw gbkError;
        }
    }

    // 重新加载 HAR 文件
    await reloadAndNotify(ctx);
}

async function processHarUpload(
    filePath: string,
    originalName: string,
    ctx: HandlerContext
): Promise<void> {
    const baseName = originalName.replace(/\.har$/i, '');
    const sanitizedName = baseName.replace(/[\\/:\"*?<>|]/g, '_');
    const timestamp = getFormattedTimestamp();
    const randomChars = crypto.randomBytes(3).toString('hex');
    const newName = `${timestamp}_${sanitizedName}_${randomChars}.har`;
    const newPath = path.join(ctx.storageDir, newName);
    await fs.rename(filePath, newPath);
    console.log(chalk.green(`[UPLOAD] Saved new file as: ${newName}`));
    await reloadAndNotify(ctx);
}

/**
 * 处理文件删除
 */
export async function handleDelete(
    req: IncomingMessage,
    res: ServerResponse,
    ctx: HandlerContext
): Promise<void> {
    const body = await readRequestBody(req);
    const params = new URLSearchParams(body);
    const filename = params.get('filename');
    if (!filename) {
        res.writeHead(400).end('Filename not provided.');
        return;
    }
    const filePath = path.join(ctx.storageDir, filename);
    if (path.dirname(filePath) !== ctx.storageDir || !ctx.loadedHarFiles.includes(filePath)) {
        console.warn(chalk.yellow(`[SECURITY] Attempted to delete an invalid or non-managed file: ${filename}`));
        res.writeHead(403).end('Forbidden.');
        return;
    }
    try {
        await fs.unlink(filePath);
        console.log(chalk.red(`[DELETE] Deleted file: ${filename}`));
        await reloadAndNotify(ctx);
    } catch (deleteError) {
        console.error(`[ERROR] Failed to delete file ${filename}:`, deleteError);
    } finally {
        res.writeHead(302, { Location: '/_manage' });
        res.end();
    }
}

/**
 * 处理全部重载
 */
export async function handleReload(ctx: HandlerContext): Promise<void> {
    console.log(chalk.blue('\n[RELOAD] Reloading all HAR files due to a change...'));
    await reloadAndNotify(ctx);
}

/**
 * 处理重置所有回放周期
 */
export function handleReset(ctx: HandlerContext): void {
    console.log(chalk.blue('[RESET] Resetting all replay cycles to index 0.'));
    let resetCount = 0;
    for (const pathMap of ctx.harDataMap.values()) {
        for (const state of pathMap.values()) {
            if (state.currentIndex !== 0) {
                state.currentIndex = 0;
                resetCount++;
            }
        }
    }
    console.log(chalk.green(`[RESET] Completed. ${resetCount} endpoint cycles were reset.`));
}

/**
 * 重新加载所有 HAR 文件并更新上下文
 */
async function reloadAndNotify(ctx: HandlerContext): Promise<void> {
    const result = await loadHarFiles(ctx.sources);
    ctx.harDataMap.clear();
    for (const [method, pathMap] of result.harDataMap.entries()) {
        ctx.harDataMap.set(method, pathMap);
    }
    ctx.loadedHarFiles = result.loadedFiles;
    ctx.onReload(result);
}

/**
 * 读取请求体
 */
function readRequestBody(req: IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
        let body = '';
        req.on('data', chunk => body += chunk.toString());
        req.on('end', () => resolve(body));
        req.on('error', err => reject(err));
    });
}
