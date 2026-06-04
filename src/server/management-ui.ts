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
        <li title="Full Path: ${file.fullPath}">
            <span class="file-name">${file.basename}</span>
            ${file.isDeletable
                ? `<form action="/_manage/delete" method="post" style="display:inline;">
                       <input type="hidden" name="filename" value="${file.basename}" />
                       <button type="submit" class="delete" title="Delete this file">🗑️</button>
                   </form>`
                : `<span class="readonly" title="This file is from a read-only source.">(Read-only)</span>`
            }
        </li>
    `).join('');
}

function renderEndpointList(endpointList: ManagementUIViewModel['endpoints']): string {
    if (endpointList.length === 0) return '<li class="empty-state">No endpoints loaded.</li>';
    return endpointList.map(ep => `
        <li class="endpoint-item" data-search-term="${ep.method.toLowerCase()} ${ep.path.toLowerCase()}">
            <span class="method-badge method-${ep.method.toLowerCase()}">${ep.method}</span>
            ${ep.method === 'GET'
                ? `<a href="${ep.path}" target="_blank" class="endpoint-path" title="${ep.path}">${ep.path}</a>`
                : `<span class="endpoint-path" title="${ep.path}">${ep.path}</span>`
            }
            <span class="count-badge" title="This endpoint has ${ep.count} possible responses. Currently serving index ${ep.currentIndex}.">
                ${ep.currentIndex + 1} / ${ep.count}
            </span>
            <button class="view-details-btn" data-method="${ep.method}" data-path="${ep.path}" title="View request details">Details</button>
        </li>
    `).join('');
}

const STYLES = `
    :root {
        --bg-color: #f8f9fa; --panel-bg: #ffffff; --text-color: #212529; --border-color: #dee2e6;
        --primary: #007bff; --danger: #dc3545; --success: #28a745; --warning: #ffc107; --light-gray: #6c757d;
        --font-sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
        --font-mono: "SFMono-Regular", Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
    }
    html, body { height: 100%; margin: 0; overflow: auto; font-family: var(--font-sans); background-color: var(--bg-color); color: var(--text-color); }
    body { box-sizing: border-box; padding-bottom: 3em;}
    .container {
        max-width: 1400px;
        height: 100%;
        margin: 0 auto;
        padding: 2rem;
        box-sizing: border-box;
        display: grid;
        grid-template-rows: auto 1fr;
        grid-template-columns: 400px 1fr;
        gap: 2rem;
    }
    h1 { grid-column: 1 / -1; margin: 0 0 0.5rem 0; color: #343a40; }
    .sidebar { grid-row: 2 / 3; grid-column: 1 / 2; display: flex; flex-direction: column; gap: 2rem; min-height: 0; }
    .main-content { grid-row: 2 / 3; grid-column: 2 / 3; min-height: 0; }
    .panel { background: var(--panel-bg); padding: 1.5rem; border-radius: 8px; box-shadow: 0 4px 6px rgba(0,0,0,0.05); display: flex; flex-direction: column; }
    h2 { border-bottom: 1px solid var(--border-color); padding-bottom: 0.75rem; margin-top: 0; margin-bottom: 1rem; font-size: 1.25rem; }
    ul { list-style: none; padding: 0; margin: 0; }
    .file-list { overflow-y: auto; }
    .file-list li, .endpoint-item {
        display: flex; justify-content: space-between; align-items: center; padding: 0.75rem 1rem;
        border: 1px solid #e9ecef; border-radius: 5px; margin-bottom: 0.5rem; background-color: #fdfdfd;
    }
    .file-list li:hover { background-color: #f1f3f5; }
    .file-name {
        font-family: var(--font-mono); font-size: 0.9em; flex-grow: 1;
        min-width: 0;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .readonly { color: var(--light-gray); font-style: italic; font-size: 0.85em; }
    .empty-state { text-align: center; color: var(--light-gray); padding: 2rem; font-style: italic; }
    .upload-form { display: flex; gap: 0.5rem; margin-bottom: 1rem; }
    input[type="file"] { flex-grow: 1; border: 1px solid var(--border-color); border-radius: 4px; }
    input[type="file"]::file-selector-button { background-color: #e9ecef; border: none; padding: 0.5rem 0.75rem; border-right: 1px solid var(--border-color); cursor: pointer; }
    button, .btn {
        border: none; padding: 0.5rem 1rem; border-radius: 4px; cursor: pointer; transition: filter 0.2s; font-weight: 500;
        display: inline-flex; align-items: center; justify-content: center; gap: 0.5rem;
    }
    button:hover, .btn:hover { filter: brightness(0.9); }
    .btn-primary { background-color: var(--primary); color: white; }
    .btn-success { background-color: var(--success); color: white; }
    .btn-warning { background-color: var(--warning); color: #212529; }
    button.delete { background-color: transparent; color: var(--danger); font-size: 1.2rem; padding: 0.25rem; }
    .server-actions form { display: block; margin-bottom: 0.75rem; }
    .server-actions .btn { width: 100%; }
    .status-bar { font-size: 0.85em; color: var(--light-gray); margin-top: auto; padding-top: 1rem; text-align: center; }
    #endpoint-search { width: 100%; padding: 0.5rem 0.75rem; border: 1px solid var(--border-color); border-radius: 5px; margin-bottom: 1rem; font-size: 1em; box-sizing: border-box; }
    .endpoint-list-container { height: 100%; }
    .endpoint-list { flex-grow: 1; overflow-y: auto; padding-right: 10px; }
    .endpoint-item { gap: 1rem; }
    .endpoint-path {
        flex-grow: 1; font-family: var(--font-mono); color: #343a40;
        min-width: 0;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    a.endpoint-path { color: var(--primary); text-decoration: none; }
    a.endpoint-path:hover { text-decoration: underline; }
    .method-badge { font-weight: bold; color: white; padding: 0.2em 0.6em; border-radius: 4px; font-size: 0.8em; text-align: center; min-width: 60px; flex-shrink: 0; }
    .method-get { background-color: #007bff; } .method-post { background-color: #28a745; } .method-put { background-color: #ffc107; }
    .method-delete { background-color: #dc3545; } .method-patch { background-color: #17a2b8; } .method-options, .method-head { background-color: #6f42c1; }
    .count-badge { background-color: #e9ecef; color: var(--light-gray); padding: 0.2em 0.6em; border-radius: 10px; font-size: 0.8em; font-family: var(--font-mono); }
    .view-details-btn {
        background-color: var(--primary);
        color: white;
        border: none;
        padding: 0.3em 0.6em;
        border-radius: 4px;
        cursor: pointer;
        font-size: 0.8em;
        transition: filter 0.2s;
        flex-shrink: 0;
    }
    .view-details-btn:hover {
        filter: brightness(0.9);
    }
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

        document.addEventListener('click', (e) => {
            const target = e.target;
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
