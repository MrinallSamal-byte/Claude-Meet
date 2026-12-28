import assert from 'node:assert';
import test from 'node:test';
import { deliveryFee } from '../src/delivery.mjs';
import { label } from '../src/prices.mjs';
import { render } from '../src/render.mjs';

test('the page shows every part', () => {
  const html = render();
  assert.match(html, /<h1>.+<\/h1>/);
  assert.match(html, /Order now/);
  assert.doesNotMatch(html, /{{/);
});
test('sourdough price', () => assert.equal(label('sourdough'), '₹249'));
test('delivery inside the area costs 40', () => assert.equal(deliveryFee(3), 40));
test('no delivery outside the area', () => assert.equal(deliveryFee(12), null));
