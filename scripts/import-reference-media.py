"""Import the exact reviewed media artifact. No runtime downloads or stock publication
to any property's Storage records. Only licensed, selected reference media."""
import hashlib, html, json, pathlib, re, sys, zipfile

archive=pathlib.Path(sys.argv[1])
expected="d1f42a2d0254d6d125a9e4c9ffc885b929d89edaaf9bcff5302d61f8ecd99481"
if hashlib.sha256(archive.read_bytes()).hexdigest()!=expected:
    raise SystemExit("Wrong media artifact")
root=pathlib.Path("reference-media")
root.mkdir(exist_ok=True)
selected={"lobby-welcome","bungalow-bedroom-1","bungalow-bedroom-2","bungalow-bathroom","bungalow-balcony","california-room-a-1","california-room-a-2","california-room-b-1","california-room-b-2","suite-living-room-1","suite-living-room-2","nigerian-jollof-chicken","grilled-fish","fried-rice-and-chicken","grilled-chicken","breakfast","breakfast-table","chocolate-cake","orange-juice"}
def esc(value):
    return html.escape(str(value),quote=True)
with zipfile.ZipFile(archive) as z:
    raw=z.read("manifest.json")
    if hashlib.sha256(raw).hexdigest()!="0bf7237d560872e1c8dafaaf726e008fb8cca566d62886205d0395e4a395a1b6":
        raise SystemExit("Wrong media manifest")
    data=json.loads(raw)
    rows=[]
    for a in data["items"]:
        if a["id"] not in selected: continue
        if a["status"]!="downloaded" or not re.fullmatch(r"[a-z0-9-]+",a["id"]) or not a["license_url"].startswith("https://creativecommons.org/"):
            raise SystemExit("Ineligible media")
        blob=z.read(a["file"])
        if hashlib.sha256(blob).hexdigest()!=a["sha256"] or len(blob)!=a["size"]:
            raise SystemExit("Media hash mismatch")
        suffix=".mp4" if a["kind"]=="video" else ".webp"
        file=a["id"]+suffix
        (root/file).write_bytes(blob)
        rows.append({**a,"localFile":file})
    if {r["id"] for r in rows}!=selected or len(rows)!=len(selected):
        raise SystemExit("Selected files missing or duplicated")
    poster=z.read("Welcome Videos/lobby-welcome.preview.jpg")
    if hashlib.sha256(poster).hexdigest()!="9f7a8d22b57aec5f26d0459ba4dd574cd4450e168c9bbcec0ee44ffbdfcc6646":
        raise SystemExit("Wrong poster")
    (root/"lobby-welcome.jpg").write_bytes(poster)
    (root/"manifest.json").write_text(json.dumps({"artifactSha256":expected,"posterSha256":hashlib.sha256(poster).hexdigest(),"items":rows},indent=2,ensure_ascii=False)+"\n")
    cards=[]
    for a in rows:
        ident=esc(a["id"]);file=esc(a["localFile"]);label=esc(a["description"] or a["title"])
        image='<video controls playsinline preload="none" poster="lobby-welcome.jpg" src="'+file+'"></video>' if a["kind"]=="video" else '<img loading="lazy" src="'+file+'" alt="'+label+'">'
        cards.append('<article id="'+ident+'">'+image+'<h2>'+esc(a["id"].replace("-"," ").capitalize())+'</h2><p>'+label+'</p><p>'+esc(a["author"])+' · <a href="'+esc(a["license_url"])+'">'+esc(a["license"])+'</a> · <a href="'+esc(a["source"])+'">Original source</a></p><p>'+esc(a["modifications"])+'</p><a href="'+file+'" download>Download media</a></article>')
    (root/"credits.html").write_text('''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Illustrative media credits | Hotel OS</title><style>*{box-sizing:border-box}body{margin:0;background:#f6f3ee;color:#29241f;font:15px/1.55 system-ui,sans-serif}main{max-width:1120px;margin:auto;padding:32px 20px 64px}h1{font:400 42px Georgia,serif;margin:20px 0}h2{font:400 23px Georgia,serif;margin:14px 0 6px}a{color:#735133;text-underline-offset:3px}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,270px),1fr));gap:22px}article{border:1px solid #ded4c6;padding:14px;border-radius:8px;overflow-wrap:anywhere}img,video{display:block;width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:5px}p{margin:6px 0 12px}</style></head><body><main><a href="/">Return to hotel</a><h1>Illustrative media &amp; credits</h1><p>These independently sourced photographs and videos are reference imagery, not photographs of this hotel's actual accommodation, dishes or services. Confirm the real facilities with the hotel. Actual property photos are published by its owner. For reuse, retain the individual attribution and license; modified share-alike media remain under their original license.</p><section>'''+''.join(cards)+'''</section></main></body></html>''')
print("Imported",len(rows),"verified licensed media files plus poster")
