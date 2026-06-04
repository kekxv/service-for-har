/**
 * HAR 文件加载工具
 * 从 HarReplayServer 中提取的纯函数，负责 HAR 文件发现、读取、解析和 harDataMap 构建
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { HarEntry, ReplayState } from '../types/har.types.js';

export interface HarLoaderResult {
    harDataMap: Map<string, Map<string, ReplayState>>;
    loadedFiles: string[];
}

/**
 * 解析一组源路径，返回所有找到的 .har 文件路径
 */
export async function resolveHarFilePaths(sources: string[]): Promise<string[]> {
    const resolvedFiles: Set<string> = new Set();
    for (const sourcePath of sources) {
        try {
            const stats = await fs.stat(sourcePath);
            if (stats.isDirectory()) {
                const filesInDir = await fs.readdir(sourcePath);
                for (const file of filesInDir) {
                    if (file.toLowerCase().endsWith('.har')) {
                        resolvedFiles.add(path.join(sourcePath, file));
                    }
                }
            } else if (stats.isFile() && sourcePath.toLowerCase().endsWith('.har')) {
                resolvedFiles.add(sourcePath);
            }
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
                console.warn(`[WARN] Could not access path: ${sourcePath}. It will be ignored.`);
            }
        }
    }
    return Array.from(resolvedFiles);
}

/**
 * 处理单个 HAR 文件，将其条目添加到 harDataMap
 *
 * Bug fixes:
 * #1: 包裹 URL 解析在 try-catch 中，跳过格式错误的条目
 * #3: 添加 method 空值检查
 */
export async function processSingleHarFile(
    harFilePath: string,
    harDataMap: Map<string, Map<string, ReplayState>>
): Promise<void> {
    try {
        let fileContent = await fs.readFile(harFilePath, 'utf-8');
        // Strip BOM if present
        if (fileContent.charCodeAt(0) === 0xFEFF) {
            fileContent = fileContent.slice(1);
        }
        const harJson = JSON.parse(fileContent);
        if (!harJson.log || !harJson.log.entries) {
            console.warn(`[WARN] Invalid HAR format in file: ${harFilePath}.`);
            return;
        }
        for (const entry of harJson.log.entries as HarEntry[]) {
            // 基本校验
            if (!entry?.request?.url || !entry.response) continue;

            // Bug fix (#3): method 空值检查
            const method = entry.request.method;
            if (!method) continue;
            const upperMethod = method.toUpperCase();

            // Bug fix (#1): URL 解析包裹在 try-catch 中
            let urlPath: string;
            try {
                const urlObject = new URL(entry.request.url, 'http://dummy.base');
                // Preserve data: and javascript: URLs as-is; pathname strips the scheme
                if (urlObject.protocol === 'data:' || urlObject.protocol === 'javascript:') {
                    urlPath = entry.request.url;
                } else {
                    urlPath = urlObject.pathname;
                }
            } catch {
                console.warn(`[WARN] Skipping entry with malformed URL: ${entry.request.url} in ${harFilePath}`);
                continue;
            }

            let pathMap = harDataMap.get(upperMethod);
            if (!pathMap) {
                pathMap = new Map<string, ReplayState>();
                harDataMap.set(upperMethod, pathMap);
            }
            let state = pathMap.get(urlPath);
            if (!state) {
                state = { entries: [], currentIndex: 0 };
                pathMap.set(urlPath, state);
            }
            state.entries.push(entry);
        }
    } catch (error) {
        console.error(`[ERROR] Failed to load or parse HAR file: ${harFilePath}`, error);
    }
}

/**
 * 加载所有 HAR 文件并返回结果
 */
export async function loadHarFiles(
    sources: string[]
): Promise<HarLoaderResult> {
    const harDataMap: Map<string, Map<string, ReplayState>> = new Map();
    const loadedFiles = await resolveHarFilePaths(sources);

    if (loadedFiles.length === 0) {
        console.warn('[WARN] No .har files found in the specified paths. Server is running without mock data.');
    }
    for (const filePath of loadedFiles) {
        await processSingleHarFile(filePath, harDataMap);
    }

    return { harDataMap, loadedFiles };
}

/**
 * 打印加载摘要
 */
export function printLoadSummary(result: HarLoaderResult): void {
    let totalEntries = 0;
    for (const pathMap of result.harDataMap.values()) {
        for (const state of pathMap.values()) {
            totalEntries += state.entries.length;
        }
    }
    console.log(`[INFO] Total ${totalEntries} entries loaded from ${result.loadedFiles.length} file(s).`);
}
