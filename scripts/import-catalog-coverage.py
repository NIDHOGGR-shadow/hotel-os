"""Merge only completely retrieved, attributed source files into reference media."""
import hashlib, html, json, pathlib, re
from PIL import Image
root=pathlib.Path("reference-media")
evidence=pathlib.Path("hotel-media-evidence")
manifest_path=root/"manifest.json"
manifest=json.loads(manifest_path.read_text())
requested=json.loads(pathlib.Path("docs/media/coverage-candidates-20261210.json").read_text())
expected={r["id"]:r for r in requested}
report=json.loads((evidence/"manifest.json").read_text())
rows=report["items"]
if len(rows)!=len(expected) or {r["id"] for r in rows}!=set(expected) or report["blocked"]:raise SystemExit("Missing source media")
if set(expected)&{r["id"] for r in manifest["items"]}:raise SystemExit("Existing reference media must not be replaced")
cards=[]
def esc(x):return html.escape(str(x),quote=True)
for r in rows:
    i=r["id"]
    if not re.fullmatch(r"[a-z0-9-]+",i) or r["title"]!=expected[i]["title"] or r["status"]!="downloaded" or not r["author"] or not r["license_url"].startswith("https://creativecommons.org/"):raise SystemExit("Invalid media provenance")
    source=evidence/r["file"]
    data=source.read_bytes()
    if hashlib.sha256(data).hexdigest()!=r["sha256"]:raise SystemExit("Media hash mismatch")
    with Image.open(source) as im:
        im.load()
        if im.format!="WEBP" or im.size!=(r["width"],r["height"]):raise SystemExit("Invalid optimized media")
    file=i+".webp"
    (root/file).write_bytes(data)
    r={**r,"localFile":file}
    manifest["items"].append(r)
    cards.append('<article id="'+esc(i)+'"><img loading="lazy" src="'+esc(file)+'" alt="'+esc(expected[i]["caption"])+'"><h2>'+esc(expected[i]["caption"])+'</h2><p>'+esc(r["description"] or r["title"])+'</p><p>'+esc(r["author"])+' · <a href="'+esc(r["license_url"])+'">'+esc(r["license"])+'</a> · <a href="'+esc(r["source"])+'">Original source</a></p><p>'+esc(r["modifications"])+'</p><a href="'+esc(file)+'" download>Download media</a></article>')
manifest_path.write_text(json.dumps(manifest,indent=2,ensure_ascii=False)+"\n")
credits=root/"credits.html"
page=credits.read_text()
end="</section></main></body></html>"
if page.count(end)!=1:raise SystemExit("Unexpected credits page")
credits.write_text(page.replace(end,"".join(cards)+end))
print("IMPORTED",len(rows),"licensed real photographs")
