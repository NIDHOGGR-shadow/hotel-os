#!/usr/bin/env bash
set -euo pipefail
umask 077
test "$GITHUB_ACTIONS" = true
test "$RUNNER_ENVIRONMENT" = github-hosted
test "$GITHUB_REPOSITORY" = NIDHOGGR-shadow/hotel-os
test "$GITHUB_REF" = refs/heads/qa/reusable-cloud-20261206
test "$GITHUB_RUN_ATTEMPT" = 1
work="$RUNNER_TEMP/hotel-os-v410-private"
mkdir -m 700 "$work"
mkdir -m 700 "$work/candidate" "$work/kit" "$work/logs"
# Relay validates GitHub-signed workflow identity. Never print source or token.
node --input-type=module - "$work/kit" <<'NODE'
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
const dir=process.argv[2];
const url=new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL);
url.searchParams.set('audience','hotel-os-v410-private-qa-20261206');
const issue=await fetch(url,{headers:{Authorization:'Bearer '+process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN},signal:AbortSignal.timeout(20000)});
if(!issue.ok)throw Error('OIDC issue HTTP '+issue.status);
const token=(await issue.json()).value;
if(typeof token!=='string')throw Error('OIDC response missing');
for(const file of ['source.patch','adopt-cloud-qa.sh','day-close-regression.patch']){
  const endpoint=new URL('https://uxjpfcgllbsgnrzxiowb.supabase.co/functions/v1/hotel-os-v410-private-qa');
  endpoint.searchParams.set('file',file);
  const response=await fetch(endpoint,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(60000),redirect:'error'});
  if(!response.ok)throw Error('Private source transfer '+file+' HTTP '+response.status);
  await writeFile(join(dir,file),new Uint8Array(await response.arrayBuffer()),{mode:0o600,flag:'wx'});
}
NODE
cd "$work/kit"
printf '%s  %s\n' c5db0dfdce796e930aa8e2eb3e142c3f2c9cfcd7c05ee089757d3980089957ac source.patch 0d64a669f57498133b203fb136e2f6f8ed79dd7b34c4f46213b20db00b5ea151 adopt-cloud-qa.sh 24b43d1edc5a92aed0ea8e176b11a2cc2b8e842534c12524c9f2a3259bd4bd82 day-close-regression.patch | sha256sum -c -
test "$(wc -c < source.patch)" = 2059642
cd "$work/candidate"
git init --quiet
git remote add origin https://github.com/NIDHOGGR-shadow/hotel-os.git
git fetch --quiet --no-tags --depth=1 origin a8ea7fbe9914afdd4ec018401d31e8752625ad09 b4ed2212f1071b4b34ae4fe5062d47cce34d98ac >"$work/logs/fetch.log" 2>&1 || { echo "::error::Pinned Git objects could not be retrieved"; exit 1; }
git checkout --quiet --detach a8ea7fbe9914afdd4ec018401d31e8752625ad09
git apply --check --index "$work/kit/source.patch" >"$work/logs/apply-check.log" 2>&1 || { echo "::error::Exact original candidate patch does not apply"; exit 1; }
git apply --index "$work/kit/source.patch" >"$work/logs/apply.log" 2>&1
test "$(git write-tree)" = 628818e6903d8ba26a8802fd92a0b127d22ff46a
printf 'Original v4.10 candidate tree: %s\n' "$(git write-tree)"
if ! bash "$work/kit/adopt-cloud-qa.sh" >"$work/logs/adoption.log" 2>&1; then
  grep -E '^error:|^Refusing|^Exact v4.10|^Unexpected|^Unstaged|^Untracked' "$work/logs/adoption.log" | cut -c1-200 | head -10 || true
  echo "::error::Original adoption kit failed"
  exit 1
fi
grep -E '^Original candidate tree:|^QA-adopted tree:' "$work/logs/adoption.log"
# Bind the harness to the staged candidate tree, not the workflow commit.
python3 - <<'PY'
from pathlib import Path
p=Path('scripts/qa/cloud-stack.sh')
s=p.read_text()
old='test "$(git rev-parse HEAD)" = "$GITHUB_SHA"'
assert s.count(old)==1
p.write_text(s.replace(old,'test "$(git write-tree)" = "$HOTEL_QA_EXPECTED_TREE"\ngit diff --quiet --'))
p=Path('scripts/qa/cloud-acceptance.mjs')
s=p.read_text()
old='commit:process.env.GITHUB_SHA'
assert s.count(old)==1
p.write_text(s.replace(old,'workflowCommit:process.env.GITHUB_SHA,sourceTree:process.env.HOTEL_QA_EXPECTED_TREE'))
PY
git add -- scripts/qa/cloud-stack.sh scripts/qa/cloud-acceptance.mjs
test -z "$(git ls-files --unmerged)"
git diff --quiet --
printf '%s\n' "$(git write-tree)" > "$work/test-tree"
printf 'Final test tree (candidate + QA-only overlay): %s\n' "$(cat "$work/test-tree")"
echo 'EXACT_KIT_APPLIED=PASS'
