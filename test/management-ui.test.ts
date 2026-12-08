import test from 'node:test';
import assert from 'node:assert/strict';
import { renderManagementPage, type ManagementUIViewModel } from '../src/server/management-ui.js';

test('management page escapes filenames and endpoint paths in HTML attributes and text', () => {
    const model: ManagementUIViewModel = {
        files: [{ basename: 'evil" onmouseover="alert(1).har', fullPath: '/data/evil"><script>alert(1)</script>.har', isDeletable: true }],
        endpoints: [{ method: 'GET', path: 'data:text/html,x" onmouseover="alert(1)', count: 1, currentIndex: 0 }],
        lastReload: 'now'
    };
    const html = renderManagementPage(model);
    assert.ok(html.includes('evil&quot; onmouseover=&quot;alert(1).har'));
    assert.ok(html.includes('/data/evil&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;.har'));
    assert.ok(html.includes('data-path="data:text/html,x&quot; onmouseover=&quot;alert(1)"'));
    assert.ok(!html.includes('data-path="data:text/html,x" onmouseover='));
});
