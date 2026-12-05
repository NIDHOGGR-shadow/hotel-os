import {copyFile, mkdir, readdir, rm} from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const output = new URL('dist/', root);
const publicAsset = /\.(?:html|css|js)$/;

// Browser assets live at the root. Vercel builds the API functions separately.
const files = await readdir(root, {withFileTypes: true});
await rm(output, {recursive: true, force: true});
await mkdir(output);
await Promise.all(files.filter(file => file.isFile() && publicAsset.test(file.name))
  .map(file => copyFile(new URL(file.name, root), new URL(file.name, output))));
