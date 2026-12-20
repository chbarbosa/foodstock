const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const code = fs.readFileSync(path.join(__dirname, '..', 'spa-rewrite.js'), 'utf8');
const context = vm.createContext({});
vm.runInContext(code, context);

test('frontend navigation is rewritten to the SPA entry document', () => {
    for (const method of ['GET', 'HEAD']) {
        const request = { method, uri: '/dashboard' };
        assert.equal(context.handler({ request }).uri, '/index.html');
    }
});

test('static assets and other HTTP methods retain their URI', () => {
    for (const request of [
        { method: 'GET', uri: '/assets/app.js' },
        { method: 'POST', uri: '/dashboard' },
    ]) {
        const originalUri = request.uri;
        assert.equal(context.handler({ request }).uri, originalUri);
    }
});
