/**
 * 请求匹配工具
 * 从 HarReplayServer 中提取的纯函数，用于匹配传入请求与 HAR 条目
 */

import { deepEqual } from 'node:assert';
import type { HarPostData } from '../types/har.types.js';

/**
 * 比较两个 URLSearchParams 是否等价（排序后比较）
 */
export function compareURLSearchParams(p1: URLSearchParams, p2: URLSearchParams): boolean {
    p1.sort();
    p2.sort();
    return p1.toString() === p2.toString();
}

/**
 * 比较两个 URL 的查询参数是否等价
 */
export function compareQueryParams(reqUrl: string, harUrlStr: string): boolean {
    const reqUrlObj = new URL(reqUrl, 'http://dummy.base');
    const harUrlObj = new URL(harUrlStr, 'http://dummy.base');
    return compareURLSearchParams(reqUrlObj.searchParams, harUrlObj.searchParams);
}

/**
 * 比较请求体与 HAR postData 是否匹配
 *
 * 支持：
 * - application/json: 解析后深比较
 * - application/x-www-form-urlencoded: 解析为 URLSearchParams 后比较
 * - 其他类型: 字符串精确比较
 *
 * Bug fix (#2): 使用 reqBody.length === 0 替代 !reqBody，
 * 明确空字符串处理，避免依赖 falsiness 的隐式转换。
 */
export function compareBody(reqBody: string | Buffer, harPostData?: HarPostData): boolean {
    const requestBytes = Buffer.isBuffer(reqBody) ? reqBody : Buffer.from(reqBody);
    const requestText = Buffer.isBuffer(reqBody) ? reqBody.toString('utf8') : reqBody;
    if (!harPostData || (typeof harPostData.text !== 'string' && !harPostData.params)) {
        return requestBytes.length === 0;
    }
    const harMimeType = harPostData.mimeType.split(';')[0].trim();
    const harBody = typeof harPostData.text === 'string'
        ? harPostData.text
        : new URLSearchParams(harPostData.params?.map(param => [param.name, param.value])).toString();

    if (harPostData.encoding === 'base64') {
        return requestBytes.equals(Buffer.from(harBody, 'base64'));
    }

    switch (harMimeType) {
        case 'application/json':
            try {
                deepEqual(JSON.parse(requestText || '{}'), JSON.parse(harBody || '{}'));
                return true;
            } catch {
                return false;
            }
        case 'application/x-www-form-urlencoded':
            return compareURLSearchParams(new URLSearchParams(requestText), new URLSearchParams(harBody));
        default:
            return requestText === harBody;
    }
}
