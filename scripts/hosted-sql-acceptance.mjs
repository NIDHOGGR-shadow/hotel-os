import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {buildHostedSql} from './lib/hosted-sql-acceptance.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const manifest=JSON.parse(readFileSync(new URL('./hosted-sql-acceptance.json',import.meta.url),'utf8'));
const [command,suite,...extra]=process.argv.slice(2);
if(command==='list'&&!suite){console.log(Object.keys(manifest.suites).join('\n'));}
else if(command==='compile'&&suite&&!extra.length&&Object.hasOwn(manifest.suites,suite)){
 const sources=manifest.suites[suite].map(entry=>{
  const bytes=execFileSync('git',['show',entry.ref+':'+entry.path],{cwd:root,maxBuffer:2*1024*1024});
  const sha=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
  return {...entry,sha,content:bytes.toString('utf8')};
 });
 process.stdout.write(buildHostedSql(manifest,suite,sources).sql+'\n');
}else{console.error('Usage: node scripts/hosted-sql-acceptance.mjs list | compile <suite>');process.exitCode=2;}
