"""Restore only the reviewed, hash-pinned asset set from the exact hosted evidence."""
import hashlib,json,pathlib,sys,zipfile,re
archive=pathlib.Path(sys.argv[1])
if hashlib.sha256(archive.read_bytes()).hexdigest()!="0ac4283457c619e5b6bac92a901958e12db53879bcdd3b82b0751636c940560b":raise SystemExit("Unexpected artifact")
root=pathlib.Path("reference-media")
ids={r["id"] for r in json.loads(pathlib.Path("docs/media/coverage-candidates-20261210.json").read_text())}
with zipfile.ZipFile(archive) as z:
    raw=z.read("reference-media/manifest.json")
    if hashlib.sha256(raw).hexdigest()!="a4e6270328fd3436aa1856e7b5fc39b6a047c0470f2c558bab9655eafb7f385b":raise SystemExit("Unexpected manifest")
    manifest=json.loads(raw)
    old=json.loads((root/"manifest.json").read_text())
    before={r["id"]:r for r in old["items"]}
    after={r["id"]:r for r in manifest["items"]}
    if len(after)!=32 or set(after)!=(set(before)|ids):raise SystemExit("Incorrect asset set")
    for ident,row in before.items():
        if row!=after[ident]:raise SystemExit("Original metadata changed")
        if hashlib.sha256((root/row["localFile"]).read_bytes()).hexdigest()!=row["sha256"]:raise SystemExit("Original file changed")
    for ident in ids:
        row=after[ident];name=ident+".webp"
        if not re.fullmatch(r"[a-z0-9-]+",ident) or row["localFile"]!=name or not row["author"]:raise SystemExit("Unexpected media")
        data=z.read("reference-media/"+name)
        if hashlib.sha256(data).hexdigest()!=row["sha256"]:raise SystemExit("Unexpected file hash")
        (root/name).write_bytes(data)
    credits=z.read("reference-media/credits.html")
    if hashlib.sha256(credits).hexdigest()!="ee7bbeefc154efe7d455a9f26d6cd02fcca8e938cc894797233bd71a8f416be8":raise SystemExit("Unexpected credits")
    (root/"manifest.json").write_bytes(raw)
    (root/"credits.html").write_bytes(credits)
print("Restored",len(ids),"reviewed files without contacting external media sites")
