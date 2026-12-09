import {copyFile, cp, mkdir, readdir, rm} from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const output = new URL('dist/', root);
const publicAsset = /\.(?:html|css|js)$/;

// Browser assets live at the root. Vercel builds the API functions separately.
const files = await readdir(root, {withFileTypes: true});
await rm(output, {recursive: true, force: true});
await mkdir(output);
await Promise.all(files.filter(file => file.isFile() && publicAsset.test(file.name))
  .map(file => copyFile(new URL(file.name, root), new URL(file.name, output))));

await cp(new URL('reference-media/', root), new URL('reference-media/', output), {recursive:true});

// The browser decoder is shipped from the locked package, never a third-party CDN.
const decoder = new URL('node_modules/jsqr/', root);
await copyFile(new URL('dist/jsQR.js', decoder), new URL('receipt-qr-decoder.js', output));
await copyFile(new URL('LICENSE', decoder), new URL('receipt-qr-decoder.LICENSE.txt', output));
