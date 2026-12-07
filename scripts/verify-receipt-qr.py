#!/usr/bin/env python3
"""Independently decode actual Node receipt images; no real payment or guest data."""
import base64
import hashlib
import json
from pathlib import Path
import subprocess
import uuid

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
refs = []
for kind in ("food", "hotel"):
    for index in range(32):
        seed = hashlib.sha256(f"hotel-os-qr-qa:{kind}:{index}".encode()).digest()[:16]
        u = uuid.UUID(bytes=seed, version=4)
        refs.append(f"{kind}-{u}")
        # Existing property-scoped version-8 references use a fixed variant nibble.
        h = u.hex
        refs.append(f"{kind}-{h[:8]}-{h[8:12]}-8{h[13:16]}-a{h[17:20]}-{h[20:32]}")
refs += ["hotel-00000000-0000-4000-8000-000000000001", "food-ffffffff-ffff-4fff-bfff-ffffffffffff"]
program = '''import {renderReceiptQr} from './server/receipt-qr.js';
let input=''; for await(const piece of process.stdin) input+=piece;
const refs=JSON.parse(input); const result=[];
for(const reference of refs) result.push(await renderReceiptQr(reference));
process.stdout.write(JSON.stringify(result));'''
result = subprocess.run(["node", "--input-type=module", "-e", program], cwd=ROOT,
                        input=json.dumps(refs), text=True, capture_output=True, check=True)
images = json.loads(result.stdout)
assert len(images) == len(refs)
failures = []
for ref, image in zip(refs, images):
    assert image.startswith("data:image/png;base64,")
    raw = base64.b64decode(image.split(",", 1)[1], validate=True)
    decoded_image = cv2.imdecode(np.frombuffer(raw, dtype=np.uint8), cv2.IMREAD_GRAYSCALE)
    assert decoded_image is not None and decoded_image.shape == (240, 240)
    decoded, points, _ = cv2.QRCodeDetector().detectAndDecode(decoded_image)
    if decoded != ref:
        failures.append((ref, decoded))
print(json.dumps({"encoder": "Hotel OS production Node renderer", "decoder": f"OpenCV {cv2.__version__}",
                  "tested": len(refs), "passed": len(refs) - len(failures), "failed": failures}, indent=2))
assert not failures, "Independent QR decoding failed"
