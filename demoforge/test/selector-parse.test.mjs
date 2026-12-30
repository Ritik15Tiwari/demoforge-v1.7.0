import assert from 'assert';
import { parseSelector as P, describeSelector as D } from '../selector.js';

const cases = [
  ['h1', 'h1'], ['.content p[2]', '.content p[#2]'], ['#main', '#main'],
  ['class="post entry body"', '.post.entry.body'], ["document.querySelectorAll('.card')[2]", '.card[#2]'],
  ['article p[-1]', 'article p[from end 1]'], ['h2, h3[2]', 'h2, or h3[#2]'],
];
for (const [input, expected] of cases) assert.strictEqual(D(P(input)), expected, input);
for (const bad of ['.', '.a #', 'p[0]', '']) assert.throws(() => P(bad), bad || '(empty)');
console.log('selector parser: all passed');
