/**
 * 请求详情页 HTML 生成
 * 纯函数：method + path + entries → HTML 字符串
 */

import type { HarEntry } from '../types/har.types.js';
import { escapeHtml } from './management-ui.js';

export interface RequestDetailItem {
    index: number;
    request: { method: string; url: string; headers: Array<{ name: string; value: string }>; postData?: { mimeType: string; params?: Array<{ name: string; value: string }>; text?: string } };
    response: { content: { text?: string; encoding?: string; mimeType: string } };
    responseStatus: number;
    contentType: string;
    isImage: boolean;
    isVideo: boolean;
    mediaData: string;
    /** 用于展示的文本（base64 编码的内容已解码） */
    displayText: string;
}

/**
 * 从 HAR entries 构建详情页数据
 */
export function buildRequestDetails(entries: HarEntry[]): RequestDetailItem[] {
    return entries.map((entry, index) => {
        const contentType = entry.response.content?.mimeType || 'text/plain';
        const isImage = contentType.startsWith('image/');
        const isVideo = contentType.startsWith('video/');
        let mediaData = '';
        if ((isImage || isVideo) && entry.response.content?.text) {
            mediaData = entry.response.content.encoding === 'base64'
                ? entry.response.content.text
                : Buffer.from(entry.response.content.text).toString('base64');
        }

        return {
            index,
            request: entry.request,
            response: entry.response,
            responseStatus: entry.response.status,
            contentType,
            isImage,
            isVideo,
            mediaData,
            displayText: entry.response.content?.encoding === 'base64' && entry.response.content?.text
                ? Buffer.from(entry.response.content.text, 'base64').toString('utf-8')
                : (entry.response.content?.text ?? '')
        };
    });
}

/**
 * 渲染请求详情页 HTML
 */
export function renderRequestDetailsPage(
    method: string,
    reqPath: string,
    items: RequestDetailItem[]
): string {
    const safeSimulationData = buildSimulationData(items)
        .replace(/</g, '\\u003c')
        .replace(/>/g, '\\u003e')
        .replace(new RegExp("\\u2028", "g"), '\\u2028')
        .replace(new RegExp("\\u2029", "g"), '\\u2029');

    return `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <title>Request Details - ${escapeHtml(method)} ${escapeHtml(reqPath)}</title>
    <style>
        :root {
            --bg-color: #f0f2f5; --panel-bg: #ffffff; --text-color: #1a1a2e; --text-secondary: #6b7280;
            --border-color: #e5e7eb;
            --primary: #3b82f6; --primary-hover: #2563eb;
            --danger: #ef4444; --success: #10b981; --warning: #f59e0b; --light-gray: #9ca3af;
            --shadow-sm: 0 1px 3px rgba(0,0,0,0.06), 0 1px 2px rgba(0,0,0,0.04);
            --shadow-md: 0 4px 6px rgba(0,0,0,0.04), 0 2px 4px rgba(0,0,0,0.03);
            --radius-sm: 6px; --radius-md: 10px; --radius-lg: 12px;
            --font-sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
            --font-mono: "SFMono-Regular", Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
        }
        body { font-family: var(--font-sans); background: linear-gradient(135deg, #f0f2f5 0%, #e8ecf1 100%); color: var(--text-color); margin: 0; padding: 20px; min-height: 100vh; }
        .container { max-width: 1200px; margin: 0 auto; }
        h1 { color: var(--text-color); margin-bottom: 1rem; font-size: 1.4rem; font-weight: 700; letter-spacing: -0.025em; overflow-wrap: anywhere; }
        .back-link { display: inline-flex; align-items: center; gap: 0.3rem; margin-bottom: 1.25rem; color: var(--primary); text-decoration: none; font-weight: 500; font-size: 0.9em; padding: 0.4rem 0.7rem; border-radius: var(--radius-sm); transition: background-color 0.15s ease; }
        .back-link:hover { text-decoration: none; background-color: rgba(59,130,246,0.08); }
        .request-card { background: var(--panel-bg); border-radius: var(--radius-lg); box-shadow: var(--shadow-md); padding: 24px; margin-bottom: 20px; border: 1px solid var(--border-color); transition: box-shadow 0.2s ease; }
        .request-card:hover { box-shadow: var(--shadow-sm), 0 0 0 1px rgba(59,130,246,0.15); }
        h2 { margin-top: 0; font-size: 1.15rem; font-weight: 600; border-bottom: 2px solid var(--border-color); padding-bottom: 12px; color: var(--text-color); }
        h3 { font-size: 0.95rem; font-weight: 600; margin: 18px 0 8px; color: var(--text-secondary); }
        h4 { font-size: 0.875rem; font-weight: 600; margin: 12px 0 6px; color: var(--text-secondary); }
        .header-list, .param-list, .post-data { background: #f8f9fa; border-radius: var(--radius-sm); padding: 12px; font-family: var(--font-mono); font-size: 0.85em; max-height: 300px; overflow-y: auto; border: 1px solid var(--border-color); }
        .post-data { white-space: pre-wrap; overflow-wrap: anywhere; }
        .media-content { max-width: 100%; max-height: 500px; border: 1px solid var(--border-color); border-radius: var(--radius-sm); margin-top: 10px; }
        .empty { color: var(--light-gray); font-style: italic; }
        .simulate-btn { background: linear-gradient(135deg, var(--success), #059669); color: white; border: none; padding: 10px 20px; border-radius: var(--radius-sm); cursor: pointer; font-size: 0.875em; font-weight: 600; margin-top: 18px; transition: filter 0.15s ease, transform 0.1s ease; }
        .simulate-btn:hover { filter: brightness(0.92); }
        .simulate-btn:disabled { background: var(--light-gray); cursor: not-allowed; filter: none; }
        .response-container { margin-top: 18px; padding: 14px; background: #f8f9fa; border-radius: var(--radius-sm); display: none; border: 1px solid var(--border-color); }
        .response-content { font-family: var(--font-mono); font-size: 0.85em; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 400px; overflow-y: auto; }
        .content-type-badge { display: inline-block; padding: 3px 8px; border-radius: 9999px; font-size: 0.75em; font-weight: 600; margin-left: 10px; background: linear-gradient(135deg, #f3f4f6, #e5e7eb); color: var(--text-secondary); border: 1px solid #e5e7eb; }
        .request-url { font-family: var(--font-mono); font-size: 0.85em; color: var(--text-secondary); background: #f8f9fa; padding: 8px 12px; border-radius: var(--radius-sm); border: 1px solid var(--border-color); overflow-wrap: anywhere; margin-top: 6px; }
    </style>
</head>
<body>
    <div class="container">
        <a href="/_manage" class="back-link">← Back to Management</a>
        <h1>Request Details: ${escapeHtml(method)} ${escapeHtml(reqPath)}</h1>
        <div class="request-list">
            ${items.map(item => renderRequestCard(item)).join('')}
        </div>
    </div>

    <script>
        const simulationData = ${safeSimulationData};
        document.addEventListener('click', async (e) => {
            if (!(e.target instanceof HTMLElement) || !e.target.classList.contains('simulate-btn')) return;

            const btn = e.target;
            const requestIndex = parseInt(btn.getAttribute('data-request-index'), 10);
            const requestData = simulationData[requestIndex];

            const responseContainer = document.getElementById('response-' + requestIndex);
            const responseContent = document.getElementById('response-content-' + requestIndex);

            btn.disabled = true;
            btn.textContent = 'Requesting...';
            if (responseContainer) responseContainer.style.display = 'block';
            if (responseContent) responseContent.textContent = 'Sending request...';

            try {
                const urlObj = new URL(requestData.url, 'http://dummy.base');
                const pathWithQuery = urlObj.pathname + urlObj.search;

                const requestOptions = { method: requestData.method, headers: {}, body: undefined };

                if (requestData.headers) {
                    requestData.headers.forEach((header) => {
                        if (!['host', 'connection', 'content-length', 'transfer-encoding'].includes(header.name.toLowerCase())) {
                            requestOptions.headers[header.name] = header.value;
                        }
                    });
                }

                if (requestData.postData && requestData.postData.text) {
                    requestOptions.body = requestData.postData.text;
                }

                const response = await fetch(pathWithQuery, requestOptions);
                const statusText = response.statusText || 'Unknown';

                let responseText = 'Status: ' + response.status + ' ' + statusText + '\\n\\n';
                responseText += 'Headers:\\n';
                response.headers.forEach((value, key) => {
                    responseText += key + ': ' + value + '\\n';
                });
                responseText += '\\nBody:\\n';

                try {
                    const body = await response.text();
                    responseText += body;
                } catch (err) {
                    responseText += 'Could not read response body: ' + (err instanceof Error ? err.message : String(err));
                }
                if (responseContent) responseContent.textContent = responseText;

            } catch (error) {
                console.error('Simulation failed:', error);
                if (responseContent) responseContent.textContent = 'Request failed: ' + (error instanceof Error ? error.message : String(error));
            } finally {
                btn.disabled = false;
                btn.textContent = 'Simulate Request';
            }
        });
    </script>
</body>
</html>`;
}

function renderRequestCard(item: RequestDetailItem): string {
    return `
        <div class="request-card">
            <h2>Request #${item.index + 1} (Response Status: ${item.responseStatus})</h2>
            <div class="request-url"><strong>URL:</strong> ${escapeHtml(item.request.url)}</div>
            <h3>Headers</h3>
            <div class="header-list">${item.request.headers.map(h => `<div><strong>${escapeHtml(h.name)}:</strong> ${escapeHtml(h.value)}</div>`).join('') || '<div class="empty">No headers</div>'}</div>

            ${item.request.postData ? `
                <h3>Post Data</h3>
                <div><strong>MIME Type:</strong> ${escapeHtml(item.request.postData.mimeType)}</div>
                ${item.request.postData.params ? `
                    <h4>Parameters</h4>
                    <div class="param-list">${item.request.postData.params.map(p => `<div><strong>${escapeHtml(p.name)}:</strong> ${escapeHtml(p.value)}</div>`).join('') || '<div class="empty">No parameters</div>'}</div>
                ` : ''}
                ${item.request.postData.text ? `
                    <h4>Body Content</h4>
                    <pre class="post-data">${escapeHtml(item.request.postData.text)}</pre>
                ` : ''}
            ` : ''}

            <h3>${item.responseStatus === 304 && item.response.content.text ? 'Recorded Representation Content (unconditional replay serves this saved content as 200)' : 'Response Content'} <span class="content-type-badge">${escapeHtml(item.contentType)}</span></h3>
            ${item.isImage ? `
                <img src="data:${item.contentType};base64,${item.mediaData}" class="media-content" alt="Response Image" />
            ` : item.isVideo ? `
                <video controls class="media-content"><source src="data:${item.contentType};base64,${item.mediaData}" type="${item.contentType}"></video>
            ` : `
                <pre class="post-data">${escapeHtml(item.displayText) || '<span class="empty">No response content</span>'}</pre>
            `}

            <button class="simulate-btn" data-request-index="${item.index}">Simulate Request</button>
            <div class="response-container" id="response-${item.index}">
                <div class="response-content" id="response-content-${item.index}"></div>
            </div>
        </div>
    `;
}

/**
 * 构建模拟请求数据（用于前端 JS）
 */
function buildSimulationData(items: RequestDetailItem[]): string {
    const simulationData = items.map(item => item.request);
    return JSON.stringify(simulationData);
}
