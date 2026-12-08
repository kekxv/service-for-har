/**
 * 管理页面 UI 生成
 * 纯函数：view model → HTML 字符串
 */

import path from 'node:path';
import type { ReplayState } from '../types/har.types.js';

export interface ManagementUIViewModel {
    files: Array<{ basename: string; fullPath: string; isDeletable: boolean }>;
    endpoints: Array<{ method: string; path: string; count: number; currentIndex: number }>;
    lastReload: string;
}

export interface ManagementUIOptions {
    storageDir: string;
    loadedHarFiles: string[];
    harDataMap: Map<string, Map<string, ReplayState>>;
    lastReloadTimestamp: Date | null;
}

/**
 * 转义 HTML 特殊字符
 */
export function escapeHtml(text: string | undefined | null): string {
    if (text === undefined || text === null) return '';
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

/**
 * 从服务器状态构建 view model
 */
export function buildManagementViewModel(opts: ManagementUIOptions): ManagementUIViewModel {
    const files = opts.loadedHarFiles.map(file => {
        const basename = path.basename(file);
        const isDeletable = path.dirname(file) === opts.storageDir;
        return { basename, fullPath: file, isDeletable };
    }).sort((a, b) => a.basename.localeCompare(b.basename));

    const endpoints: { method: string; path: string; count: number; currentIndex: number }[] = [];
    for (const [method, pathMap] of opts.harDataMap.entries()) {
        for (const [urlPath, state] of pathMap.entries()) {
            endpoints.push({ method, path: urlPath, count: state.entries.length, currentIndex: state.currentIndex });
        }
    }
    endpoints.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));

    const lastReload = opts.lastReloadTimestamp ? opts.lastReloadTimestamp.toLocaleString() : 'N/A';

    return { files, endpoints, lastReload };
}

function renderFileList(fileList: ManagementUIViewModel['files']): string {
    if (fileList.length === 0) return '<li class="empty-state">No HAR files loaded.</li>';
    return fileList.map(file => `
        <li title="Full Path: ${escapeHtml(file.fullPath)}">
            <span class="file-name">${escapeHtml(file.basename)}</span>
            ${file.isDeletable
                ? `<form action="/_manage/delete" method="post" style="display:inline;">
                       <input type="hidden" name="filename" value="${escapeHtml(file.basename)}" />
                       <button type="submit" class="delete" title="Delete this file">🗑️</button>
                   </form>`
                : `<span class="readonly" title="This file is from a read-only source.">(Read-only)</span>`
            }
        </li>
    `).join('');
}

function renderEndpointList(endpointList: ManagementUIViewModel['endpoints']): string {
    if (endpointList.length === 0) return '<li class="empty-state">No endpoints loaded.</li>';
    return endpointList.map(ep => {
        const path = ep.path;
        const escapedPath = escapeHtml(path);
        const isDataUrl = /^data:/i.test(path);
        // data: URLs need JS blob conversion; mark them for the click handler
        const isUnsafe = /^(?:javascript:|file:|vbscript:)/i.test(path);
        const pathHtml = ep.method === 'GET' && !isUnsafe
            ? `<a href="${escapedPath}" target="_blank" class="endpoint-path${isDataUrl ? ' data-url-link' : ''}" data-blob-url="${isDataUrl ? '1' : ''}" title="${escapedPath}">${escapedPath}</a>`
            : `<span class="endpoint-path" title="${escapedPath}">${escapedPath}</span>`;

        return `
        <li class="endpoint-item" data-search-term="${escapeHtml(ep.method.toLowerCase() + ' ' + path.toLowerCase())}">
            <span class="method-badge method-${escapeHtml(ep.method.toLowerCase())}">${escapeHtml(ep.method)}</span>
            ${pathHtml}
            <span class="count-badge" title="This endpoint has ${ep.count} possible responses. Currently serving index ${ep.currentIndex}.">
                ${ep.currentIndex + 1} / ${ep.count}
            </span>
            <button class="view-details-btn" data-method="${escapeHtml(ep.method)}" data-path="${escapeHtml(path)}" title="View request details">Details</button>
        </li>`;
    }).join('');
}

const STYLES = `
    :root {
        --bg-color: #f0f2f5; --panel-bg: #ffffff; --text-color: #1a1a2e; --text-secondary: #6b7280;
        --border-color: #e5e7eb; --primary: #3b82f6; --primary-hover: #2563eb;
        --danger: #ef4444; --success: #10b981; --warning: #f59e0b; --light-gray: #9ca3af;
        --shadow-sm: 0 1px 3px rgba(0,0,0,0.06), 0 1px 2px rgba(0,0,0,0.04);
        --shadow-md: 0 4px 6px rgba(0,0,0,0.04), 0 2px 4px rgba(0,0,0,0.03);
        --shadow-lg: 0 10px 25px rgba(0,0,0,0.06), 0 4px 10px rgba(0,0,0,0.04);
        --radius-sm: 6px; --radius-md: 10px; --radius-lg: 12px;
        --font-sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
        --font-mono: "SFMono-Regular", Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
    }
    html, body { height: 100%; margin: 0; font-family: var(--font-sans); background-color: var(--bg-color); color: var(--text-color); }
    body { box-sizing: border-box; padding-bottom: 3em; background: linear-gradient(135deg, #f0f2f5 0%, #e8ecf1 100%); }
    .container {
        max-width: 1500px;
        height: 100%;
        margin: 0 auto;
        padding: 2rem;
        box-sizing: border-box;
        display: grid;
        grid-template-rows: auto 1fr;
        grid-template-columns: 380px 1fr;
        gap: 1.5rem;
    }
    h1 { grid-column: 1 / -1; margin: 0 0 1rem 0; color: var(--text-color); font-size: 1.75rem; font-weight: 700; letter-spacing: -0.025em; }
    .sidebar { grid-row: 2 / 3; grid-column: 1 / 2; display: flex; flex-direction: column; gap: 1.5rem; min-height: 0; }
    .main-content { grid-row: 2 / 3; grid-column: 2 / 3; min-width: 0; min-height: 0; }
    .panel { background: var(--panel-bg); padding: 1.5rem; border-radius: var(--radius-lg); box-shadow: var(--shadow-md); display: flex; flex-direction: column; border: 1px solid var(--border-color); min-width: 0; }
    h2 { border-bottom: 2px solid var(--border-color); padding-bottom: 0.75rem; margin-top: 0; margin-bottom: 1rem; font-size: 1.15rem; font-weight: 600; color: var(--text-color); }
    ul { list-style: none; padding: 0; margin: 0; }
    .file-list { overflow-y: auto; }
    .file-list li, .endpoint-item {
        display: flex; align-items: center; padding: 0.7rem 0.9rem;
        border: 1px solid var(--border-color); border-radius: var(--radius-sm); margin-bottom: 0.4rem;
        background-color: #fafbfc; transition: box-shadow 0.2s ease, transform 0.2s ease, background-color 0.15s ease;
    }
    .file-list li:hover, .endpoint-item:hover { background-color: #f0f4ff; box-shadow: 0 2px 8px rgba(59,130,246,0.1); transform: translateY(-1px); }
    .file-name {
        font-family: var(--font-mono); font-size: 0.875em; flex-grow: 1;
        min-width: 0;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        color: var(--text-color);
    }
    .readonly { color: var(--light-gray); font-style: italic; font-size: 0.8em; margin-left: 0.5rem; }
    .empty-state { text-align: center; color: var(--light-gray); padding: 2rem; font-style: italic; }
    .upload-form { display: flex; gap: 0.5rem; margin-bottom: 1rem; }
    input[type="file"] { flex-grow: 1; border: 1px dashed var(--border-color); border-radius: var(--radius-sm); padding: 0.4rem; background: #fafbfc; }
    input[type="file"]::file-selector-button { background-color: var(--primary); color: white; border: none; padding: 0.45rem 0.85rem; border-radius: var(--radius-sm); cursor: pointer; font-weight: 500; font-size: 0.85em; transition: background-color 0.15s ease; }
    input[type="file"]::file-selector-button:hover { background-color: var(--primary-hover); }
    button, .btn {
        border: none; padding: 0.5rem 1rem; border-radius: var(--radius-sm); cursor: pointer;
        transition: background-color 0.15s ease, filter 0.15s ease, transform 0.1s ease; font-weight: 500; font-size: 0.875em;
        display: inline-flex; align-items: center; justify-content: center; gap: 0.4rem;
    }
    button:hover, .btn:hover { filter: brightness(0.92); }
    button:active { transform: scale(0.97); }
    .btn-primary { background-color: var(--primary); color: white; }
    .btn-success { background-color: var(--success); color: white; }
    .btn-warning { background-color: var(--warning); color: #1a1a2e; }
    button.delete { background-color: transparent; color: var(--danger); font-size: 1.1rem; padding: 0.25rem; border-radius: 50%; }
    button.delete:hover { background-color: rgba(239,68,68,0.1); }
    .server-actions form { display: block; margin-bottom: 0.6rem; }
    .server-actions .btn { width: 100%; padding: 0.65rem 1rem; font-size: 0.9em; border-radius: var(--radius-sm); }
    .status-bar { font-size: 0.8em; color: var(--text-secondary); margin-top: auto; padding-top: 1rem; text-align: center; background: #f8f9fa; border-radius: var(--radius-sm); padding: 0.75rem; }
    #endpoint-search {
        width: 100%; padding: 0.6rem 0.75rem 0.6rem 2.5rem;
        border: 1.5px solid var(--border-color); border-radius: var(--radius-md);
        margin-bottom: 1rem; font-size: 0.9em; box-sizing: border-box;
        background-color: #fafbfc;
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='%239ca3af' viewBox='0 0 16 16'%3E%3Cpath d='M11.742 10.344a6.5 6.5 0 1 0-1.397 1.398h-.001l3.85 3.85a1 1 0 0 0 1.415-1.414l-3.85-3.85zm-5.242.656a5 5 0 1 1 0-10 5 5 0 0 1 0 10z'/%3E%3C/svg%3E");
        background-repeat: no-repeat;
        background-position: 0.75rem center;
        transition: border-color 0.15s ease, box-shadow 0.15s ease;
    }
    #endpoint-search:focus { outline: none; border-color: var(--primary); box-shadow: 0 0 0 3px rgba(59,130,246,0.15); background-color: #fff; }
    .endpoint-list-container { height: 100%; display: flex; flex-direction: column; min-width: 0; }
    .endpoint-list-container > h2 { flex-shrink: 0; }
    .endpoint-list { flex-grow: 1; overflow-y: auto; overflow-x: hidden; padding-right: 6px; }
    .endpoint-list::-webkit-scrollbar { width: 6px; }
    .endpoint-list::-webkit-scrollbar-track { background: transparent; }
    .endpoint-list::-webkit-scrollbar-thumb { background: #d1d5db; border-radius: 3px; }
    .endpoint-list::-webkit-scrollbar-thumb:hover { background: #9ca3af; }
    .endpoint-item { gap: 0.75rem; min-width: 0; overflow: hidden; }
    .endpoint-path {
        display: block; flex: 1 1 0%; font-family: var(--font-mono); color: var(--text-secondary);
        min-width: 0;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        font-size: 0.875em;
        line-height: 1.5;
    }
    a.endpoint-path { color: var(--primary); text-decoration: none; font-weight: 500; }
    a.endpoint-path:hover { text-decoration: underline; }
    .method-badge {
        font-weight: 700; color: white; padding: 0.25em 0.55em; border-radius: 4px;
        font-size: 0.75em; text-align: center; min-width: 60px; flex-shrink: 0;
        letter-spacing: 0.03em; text-transform: uppercase;
    }
    .method-get { background: linear-gradient(135deg, #3b82f6, #2563eb); }
    .method-post { background: linear-gradient(135deg, #10b981, #059669); }
    .method-put { background: linear-gradient(135deg, #f59e0b, #d97706); }
    .method-delete { background: linear-gradient(135deg, #ef4444, #dc2626); }
    .method-patch { background: linear-gradient(135deg, #06b6d4, #0891b2); }
    .method-options, .method-head { background: linear-gradient(135deg, #8b5cf6, #7c3aed); }
    .method-connect { background: linear-gradient(135deg, #475569, #334155); }
    .count-badge {
        background: linear-gradient(135deg, #f3f4f6, #e5e7eb); color: var(--text-secondary);
        padding: 0.25em 0.55em; border-radius: 9999px; font-size: 0.75em;
        font-family: var(--font-mono); flex-shrink: 0; font-weight: 500;
        border: 1px solid #e5e7eb;
    }
    .view-details-btn {
        background: transparent; color: var(--primary);
        border: 1.5px solid var(--primary);
        padding: 0.3em 0.65em; border-radius: var(--radius-sm);
        cursor: pointer; font-size: 0.75em; font-weight: 600;
        transition: background-color 0.15s ease, color 0.15s ease;
        flex-shrink: 0; white-space: nowrap;
    }
    .view-details-btn:hover { background-color: var(--primary); color: white; filter: none; }
`;

const SCRIPTS = `
    document.addEventListener('DOMContentLoaded', () => {
        const searchInput = document.getElementById('endpoint-search');
        if (searchInput) {
            searchInput.addEventListener('input', (e) => {
                const searchTerm = e.target.value.toLowerCase().trim();
                const endpoints = document.querySelectorAll('.endpoint-item');
                endpoints.forEach(item => {
                    const itemTerm = item.getAttribute('data-search-term') || '';
                    if (itemTerm.includes(searchTerm)) {
                        item.style.display = 'flex';
                    } else {
                        item.style.display = 'none';
                    }
                });
            });
        }

        /** Convert a data: URL to a Blob URL and open it in a new tab. */
        function openDataUrlInNewTab(dataUrl) {
            try {
                // Parse data URL: data:[<mediatype>][;base64],<data>
                const commaIdx = dataUrl.indexOf(',');
                if (commaIdx === -1) return false;
                const header = dataUrl.slice(0, commaIdx);
                const rawData = dataUrl.slice(commaIdx + 1);

                // Determine MIME type
                let mimeType = 'application/octet-stream';
                const mimeMatch = header.match(/^data:([^;,]+)/);
                if (mimeMatch) mimeType = mimeMatch[1];

                // Decode data
                let bytes;
                if (header.includes(';base64')) {
                    const binStr = atob(rawData);
                    bytes = new Uint8Array(binStr.length);
                    for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
                } else {
                    const decoded = decodeURIComponent(rawData);
                    bytes = new Uint8Array(new TextEncoder().encode(decoded));
                }

                // Create Blob URL and open
                const blob = new Blob([bytes], { type: mimeType });
                const blobUrl = URL.createObjectURL(blob);
                window.open(blobUrl, '_blank');

                // Clean up blob URL after a delay
                setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
                return true;
            } catch (e) {
                console.error('Failed to open data: URL as blob:', e);
                return false;
            }
        }

        document.addEventListener('click', (e) => {
            const target = e.target;

            // Handle data: URL links (convert to blob to bypass browser block)
            if (target.classList.contains('data-url-link')) {
                e.preventDefault();
                const href = target.getAttribute('href');
                if (href && href.startsWith('data:')) {
                    openDataUrlInNewTab(href);
                }
                return;
            }

            if (target.classList.contains('view-details-btn')) {
                const method = target.getAttribute('data-method');
                const path = target.getAttribute('data-path');
                if (method && path) {
                    window.open('/_manage/request-details?method=' + encodeURIComponent(method) + '&path=' + encodeURIComponent(path), '_blank');
                }
            }
        });
    });
`;

/**
 * 渲染管理页面 HTML
 */
export function renderManagementPage(model: ManagementUIViewModel): string {
    return `
<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>HAR Replay Server</title>
<style>
    ${STYLES}
</style>
</head>
<body>
<div class="container">
    <h1>HAR Replay Server</h1>
    <div class="sidebar">
        <div class="panel">
            <h2>File Management</h2>
            <form action="/_manage/upload" method="post" enctype="multipart/form-data" class="upload-form">
                <input type="file" name="harfile" accept=".har,.saz" required />
                <button type="submit" class="btn btn-primary">Upload</button>
            </form>
            <ul class="file-list">${renderFileList(model.files)}</ul>
        </div>
        <div class="panel">
            <h2>Server Actions</h2>
            <div class="server-actions">
                <form action="/_manage/reload" method="post">
                    <button type="submit" class="btn btn-success">🔄 Reload All HARs</button>
                </form>
                <form action="/_manage/reset" method="post">
                    <button type="submit" class="btn btn-warning">⏪ Reset All Cycles</button>
                </form>
            </div>
            <p class="status-bar">Last reload: ${model.lastReload}</p>
        </div>
    </div>
    <div class="main-content panel endpoint-list-container">
        <h2>Loaded Endpoints (${model.endpoints.length})</h2>
        <input type="text" id="endpoint-search" placeholder="Search by method or path (e.g., 'get /api/users')...">
        <ul class="endpoint-list">${renderEndpointList(model.endpoints)}</ul>
    </div>
</div>
<script>
    ${SCRIPTS}
</script>
</body>
</html>`;
}
