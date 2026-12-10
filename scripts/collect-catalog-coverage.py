"""Download explicitly selected, redistributable Commons reference media.
No publication to property catalog, no secrets, no scraping restricted stock sites."""
import hashlib, html, json, pathlib, re, subprocess, tempfile, time
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen
from PIL import Image, ImageOps, ImageDraw
from datetime import datetime, timezone

root=pathlib.Path("hotel-media-evidence")
root.mkdir(exist_ok=True)
items=json.loads(pathlib.Path("docs/media/coverage-candidates-20261210.json").read_text())
agent="Worthkind-Hotel-OS-MediaReview/1.0 (https://github.com/NIDHOGGR-shadow/hotel-os)"
Image.MAX_IMAGE_PIXELS=80_000_000
def open_url(url, host):
    u=urlsplit(url)
    if u.scheme!="https" or u.hostname!=host or u.username or u.password or u.port:
        raise ValueError("Unexpected source URL")
    global throttled
    if throttled: raise RuntimeError("Source rate limit reached; remaining requests stopped")
    try:
        r=urlopen(Request(url,headers={"User-Agent":agent}),timeout=60)
        if urlsplit(r.geturl()).hostname!=host: r.close(); raise ValueError("Unexpected redirect")
        return r
    except HTTPError as exc:
        if exc.code==429:
            throttled=True
            raise RuntimeError("Source rate limit reached; no further requests (Retry-After: "+str(exc.headers.get("Retry-After","unspecified"))+")") from exc
        raise
throttled=False
def textvalue(meta,key):
    return html.unescape(re.sub(r"<[^>]+>","",meta.get(key,{}).get("value",""))).strip()
def normalize(s):
    return s.replace("_"," ").casefold()
def batch_metadata():
    url="https://commons.wikimedia.org/w/api.php?"+urlencode(dict(action="query",titles="|".join(x["title"] for x in items),prop="imageinfo",iiprop="url|mime|size|sha1|extmetadata",format="json",formatversion="2",iiextmetadatafilter="Artist|Credit|LicenseShortName|LicenseUrl|UsageTerms|Restrictions|Attribution|ImageDescription"))
    with open_url(url,"commons.wikimedia.org") as r: response=json.load(r)
    return {normalize(p["title"]):p["imageinfo"][0] for p in response.get("query",{}).get("pages",[]) if p.get("imageinfo")}
def metadata(item):
    info=metadata_by_title.get(normalize(item["title"]))
    if not info: raise ValueError("Source file unavailable")
    meta=info["extmetadata"]
    license_url=textvalue(meta,"LicenseUrl").replace("http://","https://")
    if not re.fullmatch(r"https://creativecommons\.org/(?:licenses/(?:by|by-sa)/(?:2\.0|2\.5|3\.0|4\.0)(?:/[a-z-]+)?|publicdomain/zero/1\.0)/?(?:deed(?:\.[a-z-]+)?)?",license_url):
        raise ValueError("License not automatically eligible: "+textvalue(meta,"LicenseShortName"))
    author=textvalue(meta,"Artist") or textvalue(meta,"Attribution")
    if not author and "/zero/" not in license_url: raise ValueError("Missing attribution")
    desc=urlsplit(info["descriptionurl"])
    if desc.scheme!="https" or desc.hostname!="commons.wikimedia.org": raise ValueError("Invalid attribution page")
    return info,dict(author=author,license=textvalue(meta,"LicenseShortName"),license_url=license_url,source=info["descriptionurl"],original_url=info["url"],original_width=info.get("width"),original_height=info.get("height"),source_sha1=info.get("sha1"),restrictions=textvalue(meta,"Restrictions"),description=textvalue(meta,"ImageDescription")[:300])
def download(url,path,maxbytes):
    with open_url(url,"upload.wikimedia.org") as r, path.open("wb") as f:
        total=0
        while True:
            b=r.read(1024*1024)
            if not b:break
            total+=len(b)
            if total>maxbytes:raise ValueError("Source exceeds size limit")
            f.write(b)
    if not total:raise ValueError("Empty source")
def probe(path):
    p=subprocess.run(["ffprobe","-v","error","-show_streams","-show_format","-of","json",str(path)],check=True,capture_output=True,text=True,timeout=25)
    return json.loads(p.stdout)
def run(item):
    row=dict(item,status="blocked",publication="Reference only. Not verified media of the customer's property.")
    try:
        info, attribution=metadata(item);row.update(attribution)
        folder=root/item["category"];folder.mkdir(exist_ok=True)
        stem=folder/item["id"]
        with tempfile.TemporaryDirectory() as tmp:
            temp=pathlib.Path(tmp)/"original"
            if item["kind"]=="image":
                if info["mime"] not in ("image/jpeg","image/png","image/webp") or max(info.get("width",0),info.get("height",0))<1400: raise ValueError("Not a high-resolution photograph")
                download(info["url"],temp,45*1024*1024)
                with Image.open(temp) as im:
                    im=ImageOps.exif_transpose(im).convert("RGB")
                    im.thumbnail((1800,1800) if item["category"]=="Room Sets" else (1400,1400),Image.Resampling.LANCZOS)
                    out=stem.with_suffix(".webp");im.save(out,"WEBP",quality=85,method=4)
                with Image.open(out) as im:im.load();row.update(width=im.width,height=im.height)
                row["modifications"]="EXIF orientation applied; proportional resize and WebP encoding."
                preview=stem.with_suffix(".preview.jpg")
                with Image.open(out) as im:im.thumbnail((560,360));im.convert("RGB").save(preview,quality=85)
            else:
                if info["mime"] not in ("video/webm","video/ogg","video/mp4") or min(info.get("width",0),info.get("height",0))<720:raise ValueError("Footage below HD or not a supported video")
                download(info["url"],temp,420*1024*1024)
                original=probe(temp);duration=float(original["format"]["duration"])
                if duration<3:raise ValueError("Clip too short")
                length=min(8,duration);start=min(4,max(0,(duration-length)/2))
                if duration>30:start=min(duration-length, duration*0.22)
                out=stem.with_suffix(".mp4")
                subprocess.run(["ffmpeg","-v","error","-ss",str(start),"-i",str(temp),"-t",str(length),"-map","0:v:0","-an","-vf","scale=w=1280:h=720:force_original_aspect_ratio=decrease:force_divisible_by=2","-c:v","libx264","-preset","fast","-crf","23","-pix_fmt","yuv420p","-movflags","+faststart","-y",str(out)],check=True,timeout=90)
                result=probe(out);video=next(s for s in result["streams"] if s["codec_type"]=="video")
                row.update(width=video["width"],height=video["height"],duration=float(result["format"]["duration"]),original_duration=duration,clip_start=start,modifications="Trimmed excerpt, resized within 1280x720, muted, H.264 MP4 encoding.")
                preview=stem.with_suffix(".preview.jpg")
                subprocess.run(["ffmpeg","-v","error","-ss",str(min(2,length/2)),"-i",str(out),"-frames:v","1","-y",str(preview)],check=True,timeout=30)
        row.update(status="downloaded",file=out.relative_to(root).as_posix(),preview=preview.relative_to(root).as_posix(),size=out.stat().st_size,sha256=hashlib.sha256(out.read_bytes()).hexdigest())
        print("DOWNLOADED",item["category"],item["id"],row["size"],flush=True)
    except Exception as e:
        for suffix in (".webp",".mp4",".preview.jpg"):
            if "stem" in locals():stem.with_suffix(suffix).unlink(missing_ok=True)
        row["error"]=str(e)[:500]
        print("BLOCKED",item["id"],row["error"],flush=True)
    return row
try:
    metadata_by_title=batch_metadata()
except Exception as exc:
    print("METADATA ERROR",str(exc),flush=True)
    metadata_by_title={}
rows=[]
for item in items:
    if throttled:
        rows.append(dict(item,status="blocked",error="Source rate limit reached; no further requests"))
        continue
    rows.append(run(item))
    time.sleep(5)
seen=set()
for r in rows:
    if r["status"]=="downloaded":
        if r["sha256"] in seen:
            for k in ("file","preview"):(root/r[k]).unlink(missing_ok=True)
            r.update(status="blocked",error="Duplicate media content")
        else:seen.add(r["sha256"])
for category in dict.fromkeys(i["category"] for i in items):
    group=[r for r in rows if r["category"]==category]
    sheet=Image.new("RGB",(960,240*((len(group)+2)//3)), "#f7f5f2")
    draw=ImageDraw.Draw(sheet)
    for i,r in enumerate(group):
        x=(i%3)*320;y=(i//3)*240
        if r["status"]=="downloaded":
            with Image.open(root/r["preview"]) as im:
                im.thumbnail((304,202),Image.Resampling.LANCZOS)
                sheet.paste(im,(x+(320-im.width)//2,y+4))
        else:draw.text((x+12,y+86),"Unavailable",fill="#8b2f1b")
        draw.text((x+8,y+208),r["id"],fill="#221d19")
    sheet.save(root/(category.replace(" ","-")+".jpg"),quality=90)
    # Retain the real video poster and contact-sheet evidence.
    for r in group:
        if r["status"]=="downloaded" and r["kind"]=="image":(root/r["preview"]).unlink(missing_ok=True);r.pop("preview",None)
report={"retrieved_at":datetime.now(timezone.utc).isoformat(),"requested":len(items),"downloaded":sum(r["status"]=="downloaded" for r in rows),"blocked":sum(r["status"]!="downloaded" for r in rows),"items":rows}
(root/"manifest.json").write_text(json.dumps(report,indent=2,ensure_ascii=False))
lines=["# Hotel OS hospitality media reference collection","","Copyright permission is not proof of model, property or trademark releases. These photographs and videos depict other properties/dishes and must not be presented as a hotel client's real inventory. Visual suitability and third-party rights require review. License and source are per asset. CC BY-SA adaptations remain under the original share-alike license.","","## Files"]
for r in rows:
    lines.extend(["",r["category"]+" / "+r["id"]+" — "+r["status"],r["source"]])
    if r["status"]=="downloaded":lines.extend([r["file"],"Author: "+r["author"],"License: "+r["license"]+" "+r["license_url"],"Changes: "+r["modifications"]])
    else:lines.append("Reason: "+r["error"])
(root/"README.md").write_text("\n".join(lines)+"\n")
print("MEDIA SUMMARY",json.dumps({k:v for k,v in report.items() if k!="items"}),flush=True)
if report["blocked"]:raise SystemExit(1)
