import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { renderRequestDetailsPage, type RequestDetailItem } from '../src/server/request-details.js';

function makeItem(status: number): RequestDetailItem {
    return {
        index: 0,
        request: { method: 'GET', url: 'http://example.com/page', headers: [] },
        response: { content: { mimeType: 'text/html', text: '<html>cached</html>' } },
        responseStatus: status,
        contentType: 'text/html',
        isImage: false,
        isVideo: false,
        mediaData: '',
        displayText: '<html>cached</html>'
    };
}

function extractInlineScript(html: string): string {
    const match = html.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(match, 'request details page should contain its simulation script');
    return match[1];
}

test('request details simulation script is valid browser JavaScript', () => {
    const html = renderRequestDetailsPage('GET', '/page', [makeItem(200)]);
    assert.doesNotThrow(() => new vm.Script(extractInlineScript(html)));
});

test('304 details explain the unconditional replay behavior for recorded representation content', () => {
    const html = renderRequestDetailsPage('GET', '/page', [makeItem(304)]);
    assert.match(html, /unconditional replay serves this saved content as 200/);
});
