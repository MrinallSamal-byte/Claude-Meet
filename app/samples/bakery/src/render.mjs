import fs from 'node:fs';
import { label, prices } from './prices.mjs';

const read = (name) => fs.readFileSync(new URL(name, import.meta.url), 'utf8');

export function render() {
  const content = JSON.parse(read('content.json'));
  const menu = Object.keys(prices).map((name) => `  <li>${name}: ${label(name, content.currency)}</li>`).join('\n');
  const parts = { ...content, menu, style: read('style.css') };
  return read('page.html').replace(/{{(\w+)}}/g, (_, key) => {
    if (!(key in parts)) throw new Error(`Nothing to put in {{${key}}}`);
    return parts[key];
  });
}
