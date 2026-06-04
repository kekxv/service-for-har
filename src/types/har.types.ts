/**
 * Shared HAR 类型定义
 * 供 server.ts 和 saz-converter.ts 共同使用
 */

export interface HarHeader {
    name: string;
    value: string;
}

export interface HarPostData {
    mimeType: string;
    text?: string;
    params?: Array<{ name: string; value: string }>;
    encoding?: 'base64' | string;
}

export interface HarContent {
    text?: string;
    encoding?: 'base64' | string;
    mimeType: string;
    size?: number;
}

export interface HarResponse {
    status: number;
    statusText: string;
    headers: HarHeader[];
    content: HarContent;
}

export interface HarRequest {
    method: string;
    url: string;
    headers: HarHeader[];
    postData?: HarPostData;
}

export interface HarEntry {
    request: HarRequest;
    response: HarResponse;
    // saz-converter.ts 特有的可选字段
    startedDateTime?: string;
    time?: number;
    cache?: Record<string, unknown>;
    timings?: Record<string, unknown>;
}

export interface HarLog {
    version?: string;
    creator?: { name: string; version: string };
    entries: HarEntry[];
}

export interface HarFile {
    log: HarLog;
}

/**
 * HAR 回放状态：同一 method+path 的多个条目及当前回放索引
 */
export interface ReplayState {
    entries: HarEntry[];
    currentIndex: number;
}
