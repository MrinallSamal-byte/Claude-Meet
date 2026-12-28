import fs from 'node:fs';
import { render } from './src/render.mjs';

fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/index.html', render());
console.log('dist/index.html written');
