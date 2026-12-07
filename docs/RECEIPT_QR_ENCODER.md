# Receipt QR encoder and verification

Hotel OS now bundles the unmodified QRCode for JavaScript matrix engine from qrcode-terminal 0.12.0 (GitHub tree `90f66cf5c6b10bcb4358df96a9580f9eb383307b`), with its original license, MIT text and upstream Git blob manifest under `server/vendor/qrcode-terminal-0.12.0/`. This replaces the unavailable node-qrcode 1.5.4 runtime dependency. The renderer writes a 240x240 grayscale PNG using native Node zlib CRC32 and compression, with integer-sized modules, medium error correction and a quiet zone of at least four modules. The application requires Node >=22.2.0 (CI uses 22.16.0).

Payloads remain the canonical opaque `hotel-` or `food-` UUID references. This preserves previously issued receipts and payment attempt recovery. Current checkout references are property-scoped hashes of high-entropy client UUIDv4 attempt IDs; legacy room receipts use random UUIDs. The QR does not contain customer details, amount, credentials or an assertion of payment. References are identifiers, not authentication credentials: someone can copy or construct a QR. Staff authentication, property and role scoping, provider and ledger verification, explicit attendance confirmation and database uniqueness remain necessary. No new encrypted/signed or separately stored 256-bit receipt-token scheme is introduced. There is no new database migration, secret or external QR API in this increment.

The vendored engine is intentionally restricted to the existing short ASCII reference syntax. Do not extend it to arbitrary text/Unicode or larger data without reviewing the library and adding interoperability tests. Preserve the vendored source bytes and licenses; update provenance and independently decode fixtures for any upstream upgrade. The repository runtime requires no registry install for QR generation. TypeScript remains a pinned development dependency and still requires a cache or registry for fresh development installs. Do not rely on this change to make all development dependencies available offline.

Verification:

- `npm test` (production smoke disabled unless separately authorized).
- `npm run build` and `npm run typecheck`.
- `python -m pip install -r scripts/requirements-qr-verification.txt` into an isolated QA environment if the decoder is not present, then `python scripts/verify-receipt-qr.py`. This invokes the real Node renderer and independently decodes 130 deterministic synthetic references with OpenCV; no provider calls. The isolated CI workflow includes this gate.
- Test actual physical Android/iOS scanning separately. Existing browser capability fallback, database attendance tests, Stripe verification limitation and production acceptance requirements remain unchanged.

No production database, deployment, provider transaction or account secrets are needed to generate and verify these test images.
