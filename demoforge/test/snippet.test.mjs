import assert from 'assert';
import { buildSnippet, extractTag, templateFromEnv, DEFAULT_TEMPLATE } from '../snippet.js';

const A = `<div id = "my-widget-123"></div><script async src="https://cdn.example.com/my-widget-123/widget.js"></script>`;
const B = A.replaceAll('my-widget-123', 'my-widget-124');

// the generated code is exactly the structure that was given, with only the name changed
const norm = (h) => h.replace(/id\s*=\s*"/, 'id="');
assert.strictEqual(buildSnippet(DEFAULT_TEMPLATE, 'my-widget-123'), norm(A));
assert.strictEqual(buildSnippet(DEFAULT_TEMPLATE, 'my-widget-124'), norm(B));
assert.strictEqual((buildSnippet(DEFAULT_TEMPLATE, 'abc-9').match(/abc-9/g) || []).length, 2, 'name used in both the id and the script url');

// whatever the person pastes, the tag comes out
for (const input of ['my-widget-123', '  my-widget-123  ', A, 'https://cdn.example.com/my-widget-123/widget.js', 'https://cdn.example.com/my-widget-123/widget.js', `<div id='my-widget-123'></div>`])
  assert.strictEqual(extractTag(input), 'my-widget-123', input.slice(0, 40));
assert.strictEqual(extractTag(''), '');

// bad input is rejected, and cannot inject markup
for (const bad of ['a', 'has space', 'x"></div><script>alert(1)</script>', '../../etc', 'my widget', '-start', '<div>']) assert.throws(() => buildSnippet(DEFAULT_TEMPLATE, bad), /not a valid tag name/, bad);

// custom template from .env
assert.strictEqual(templateFromEnv(''), DEFAULT_TEMPLATE);
assert.strictEqual(templateFromEnv('no placeholder'), DEFAULT_TEMPLATE);
assert.strictEqual(buildSnippet(templateFromEnv('<x-player id="{{TAG}}"></x-player>'), 'p1'), '<x-player id="p1"></x-player>');
console.log('snippet tests passed');
