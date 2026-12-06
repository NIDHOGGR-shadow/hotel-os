import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import {lookup} from 'node:dns/promises';
import {execFileSync} from 'node:child_process';
import {cp,mkdtemp,readdir,readFile,writeFile,rm,stat} from 'node:fs/promises';
import {join,extname} from 'node:path';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';
import {chromium} from 'playwright';

const root=process.cwd(),alias='https://hotel-os-ci.supabase.co';
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
assert.equal(process.env.GITHUB_REPOSITORY,'NIDHOGGR-shadow/hotel-os');
assert.equal((await lookup(new URL(alias).hostname)).address,'127.0.0.1');
const statusPath=process.env.HOTEL_QA_STACK_STATUS;
assert.ok(statusPath?.startsWith(process.env.RUNNER_TEMP+'/hotel-os-qa.'));
const status=JSON.parse(await readFile(statusPath,'utf8'));
const db=new URL(status.DB_URL),api=new URL(status.API_URL);
assert.ok(['127.0.0.1','localhost'].includes(db.hostname));
assert.equal(db.port,'54322');
assert.ok(['127.0.0.1','localhost'].includes(api.hostname));
assert.equal(api.port,'54321');
const anon=status.ANON_KEY,service=status.SERVICE_ROLE_KEY;
assert.ok(typeof anon==='string'&&anon.length>50&&typeof service==='string'&&service.length>50);
const id=()=>randomUUID();
const property=id(),otherProperty=id(),roomType=id(),otherRoomType=id(),room=id(),otherRoom=id();
const realFetch=globalThis.fetch;
let appOrigin='';
globalThis.fetch=(input,options)=>{
  const u=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url);
  if(u.origin!==alias&&u.origin!==appOrigin)throw new Error('QA external network blocked');
  return realFetch(input,options);
};
for(const key of Object.keys(process.env)){
  if(/PAYSTACK|STRIPE|RESEND|TWILIO|SUPABASE|VERCEL_TOKEN|HOTEL_.*KEY/i.test(key))delete process.env[key];
}
Object.assign(process.env,{SUPABASE_URL:alias,SUPABASE_ANON_KEY:anon,SUPABASE_SERVICE_ROLE_KEY:service,
  HOTEL_PROPERTY_ID:property,HOTEL_PAYMENTS_ENABLED:'false',HOTEL_STRIPE_CHECKOUT_ENABLED:'false',
  HOTEL_REFUNDS_ENABLED:'false',HOTEL_REAL_PROPERTY_VERIFIED:'false',VERCEL_ENV:'preview'});

async function json(url,options={}){
  const response=await fetch(url,{...options,signal:AbortSignal.timeout(20000)});
  return {status:response.status,body:await response.json().catch(()=>null)};
}
const authHeaders=(key,token=key)=>({apikey:key,Authorization:'Bearer '+token,'Content-Type':'application/json'});
const actors={};
for(const role of ['owner','manager','front_desk','outsider']){
  const email=role+'-'+id()+'@example.com',password=randomBytes(24).toString('base64url');
  const r=await json(alias+'/auth/v1/admin/users',{method:'POST',headers:authHeaders(service),body:JSON.stringify({email,password,email_confirm:true})});
  assert.ok(r.status===200||r.status===201,'Auth Admin createUser '+role+' HTTP '+r.status);
  assert.match(r.body?.id||'',/^[a-f0-9-]{36}$/);
  actors[role]={email,password,id:r.body.id};
}
function psql(sql){
  execFileSync('psql',['-X','-q','-v','ON_ERROR_STOP=1','-c',sql],{env:{...process.env,
    PGHOST:db.hostname,PGPORT:db.port,PGUSER:decodeURIComponent(db.username),PGPASSWORD:decodeURIComponent(db.password),
    PGDATABASE:decodeURIComponent(db.pathname.slice(1))},stdio:['ignore','pipe','pipe']});
}
psql("begin; insert into public.properties(id,name) values ('"+property+"','QA Hotel A'),('"+otherProperty+"','QA Hotel B');"+
  "insert into public.staff_memberships(property_id,user_id,role) values "+['owner','manager','front_desk'].map(role=>"('"+property+"','"+actors[role].id+"','"+role+"')").join(',')+",('"+otherProperty+"','"+actors.outsider.id+"','owner');"+
  "insert into public.property_features(property_id,feature) values ('"+property+"','reservations'),('"+property+"','reporting'),('"+otherProperty+"','reservations');"+
  "insert into public.room_types(id,property_id,name,capacity,nightly_rate_minor) values ('"+roomType+"','"+property+"','QA Queen',2,4500000),('"+otherRoomType+"','"+otherProperty+"','QA Private',2,6000000);"+
  "insert into public.rooms(id,property_id,room_type_id,room_number) values ('"+room+"','"+property+"','"+roomType+"','101'),('"+otherRoom+"','"+otherProperty+"','"+otherRoomType+"','201'); commit;");

const runtime=await mkdtemp(join(root,'.qa-runtime-'));
let server,browser;
const results=[];
async function check(name,fn){
  try{await fn();results.push({name,result:'PASS'});console.log('PASS '+name);}
  catch(error){results.push({name,result:'FAIL'});console.log('FAIL '+name+' ('+error.name+'): '+String(error.message||'').replace(/[A-Za-z0-9_-]{40,}/g,'[redacted]').slice(0,240));}
}
async function compile(dir){
  for(const f of await readdir(dir,{withFileTypes:true})){
    const p=join(dir,f.name);
    if(f.isDirectory())await compile(p);
    else if(f.name.endsWith('.ts')&&!f.name.endsWith('.d.ts')){
      const src=await readFile(p,'utf8');
      await writeFile(p.slice(0,-3)+'.js',ts.transpileModule(src,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText);
    }
  }
}
try{
  for(const dir of ['api','server'])await cp(join(root,dir),join(runtime,dir),{recursive:true});
  await compile(runtime);
  const vercel=JSON.parse(await readFile(join(root,'vercel.json'),'utf8'));
  const rewrite=new Map((vercel.rewrites||[]).filter(r=>!r.source.includes(':')).map(r=>[r.source,r.destination]));
  const assets=await stat(join(root,'dist')).then(s=>s.isDirectory()).catch(()=>false)?join(root,'dist'):root;
  const allowed=new Set(['/api/operations','/api/admin-reconciliation','/api/public-availability']);
  server=createServer(async(req,res)=>{
    try{
      const u=new URL(req.url,'http://127.0.0.1'),destination=rewrite.get(u.pathname);
      if(destination){const target=new URL(destination,'http://127.0.0.1');u.pathname=target.pathname;for(const [k,v] of target.searchParams)u.searchParams.set(k,v);}
      if(u.pathname.startsWith('/api/')){
        if(!allowed.has(u.pathname)||!['GET','POST'].includes(req.method)||req.method==='POST'&&u.pathname!=='/api/operations'){res.writeHead(403).end();return;}
        const handler=(await import(pathToFileURL(join(runtime,u.pathname.slice(1)+'.js')).href)).default;
        let raw='';for await(const part of req){raw+=part;if(raw.length>16000){res.writeHead(413).end();return;}}
        const query={};for(const [k,v] of u.searchParams)query[k]=v;
        const wrapped={status(code){res.statusCode=code;return wrapped;},setHeader(name,value){res.setHeader(name,value);return wrapped;},
          json(value){res.setHeader('Content-Type','application/json');res.end(JSON.stringify(value));}};
        await handler({method:req.method,headers:req.headers,query,body:raw||undefined},wrapped);
        if(!res.writableEnded)res.end();return;
      }
      const name=u.pathname==='/'?'index.html':u.pathname.slice(1);
      if(!/^[a-zA-Z0-9_-]+\.(html|js|css)$/.test(name)){res.writeHead(404).end();return;}
      const type={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8'}[extname(name)];
      const body=await readFile(join(assets,name));
      res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'});res.end(body);
    }catch{if(!res.headersSent)res.writeHead(500);res.end();}
  });
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
  appOrigin='http://127.0.0.1:'+server.address().port;
  process.env.HOTEL_PUBLIC_BASE_URL=appOrigin;
  const login=async actor=>{
    const r=await json(alias+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:anon,'Content-Type':'application/json'},body:JSON.stringify({email:actor.email,password:actor.password})});
    assert.equal(r.status,200,'Real password sign-in failed');assert.equal(r.body.user.id,actor.id);
    assert.ok(r.body.access_token&&r.body.refresh_token);return r.body;
  };
  const resource=(prop,token)=>json(appOrigin+'/api/operations?resource=room_types&property_id='+prop,{headers:token?{Authorization:'Bearer '+token}:{}});
  const directory=(prop,token)=>json(appOrigin+'/api/operations?action=list_staff_access',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({p_property:prop})});
  await check('Anonymous operations denied',async()=>assert.equal((await resource(property)).status,401));
  await check('Invalid bearer denied',async()=>assert.equal((await resource(property,'invalid-token')).status,401));
  await check('Wrong password rejected by real Auth',async()=>{
    const r=await json(alias+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:anon,'Content-Type':'application/json'},body:JSON.stringify({email:actors.owner.email,password:'wrong-password'})});
    assert.ok(r.status===400||r.status===401);assert.ok(!r.body?.access_token);
  });
  await check('Owner password session and tenant isolation',async()=>{
    const t=await login(actors.owner),r=await resource(property,t.access_token);
    assert.equal(r.status,200);assert.deepEqual(r.body.data.map(x=>x.id),[roomType]);
    const cross=await resource(otherProperty,t.access_token);assert.equal(cross.status,200);assert.deepEqual(cross.body.data,[]);
  });
  await check('Owner directory returns exactly the correct real accounts and roles',async()=>{
    const t=await login(actors.owner),r=await directory(property,t.access_token);
    assert.equal(r.status,200);
    assert.deepEqual(r.body.data.map(x=>({user_id:x.user_id,email:x.email,role:x.role,active:x.active})).sort((a,b)=>a.role.localeCompare(b.role)),
      ['owner','manager','front_desk'].map(role=>({user_id:actors[role].id,email:actors[role].email,role,active:true})).sort((a,b)=>a.role.localeCompare(b.role)));
  });
  await check('Owner directory denies another property',async()=>{
    const t=await login(actors.owner);assert.equal((await directory(otherProperty,t.access_token)).status,403);
  });
  for(const role of ['manager','front_desk','outsider']){
    await check(role+' cannot invoke the first property owner directory',async()=>{
      const t=await login(actors[role]);assert.equal((await directory(property,t.access_token)).status,403);
    });
  }
  await check('Real guest-facing catalog is property scoped',async()=>{
    const r=await json(appOrigin+'/api/public-catalog');assert.equal(r.status,200);
    assert.deepEqual(r.body.roomTypes.map(x=>x.id),[roomType]);
  });
  browser=await chromium.launch({headless:true});
  async function newContext(width=390){
    const ctx=await browser.newContext({viewport:{width,height:900}});
    await ctx.route('**/*',route=>{
      const u=new URL(route.request().url());
      if(u.origin===appOrigin||u.origin===alias||u.protocol==='data:')return route.continue();
      return route.abort('blockedbyclient');
    });
    return ctx;
  }
  for(const width of [390,834,1440]){
    for(const pageName of ['manage.html','rooms.html']){
      await check('Responsive '+pageName+' at '+width+'px',async()=>{
        const ctx=await newContext(width);try{
          const page=await ctx.newPage(),response=await page.goto(appOrigin+'/'+pageName);
          assert.equal(response.status(),200);
          if(pageName==='manage.html'){await page.locator('#loginForm').waitFor({state:'visible'});assert.ok(await page.locator('#loginButton').isEnabled());}
          assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));
        }finally{await ctx.close();}
      });
    }
  }
  for(const role of ['owner','manager','front_desk','outsider']){
    await check('Actual browser sign-in: '+role,async()=>{
      const ctx=await newContext(834);
      try{
        const page=await ctx.newPage();await page.goto(appOrigin+'/manage.html');
        await page.locator('#loginForm').waitFor({state:'visible'});
        await page.locator('#loginEmail').fill(actors[role].email);
        await page.locator('#loginPassword').fill(actors[role].password);
        const auth=page.waitForResponse(r=>r.url().startsWith(alias+'/auth/v1/token?')&&r.request().method()==='POST',{timeout:30000});
        await page.locator('#loginButton').click();assert.equal((await auth).status(),200);
        if(role==='outsider'){
          await page.locator('#loginStatus').filter({hasText:/not been granted|no access|not authorized/i}).waitFor({timeout:30000});
          assert.equal(await page.evaluate(()=>sessionStorage.getItem('hotel-os-staff-session')),null);return;
        }
        const view=role==='front_desk'?'#staffWorkspace':'#dashboardSection';
        await page.locator(view).waitFor({state:'visible',timeout:30000});
        assert.ok(await page.evaluate(()=>Boolean(sessionStorage.getItem('hotel-os-staff-session'))));
        if(role!=='front_desk'){
          await page.reload();await page.locator(view).waitFor({state:'visible',timeout:30000});
          const tab=page.locator('[data-tab="staff"]');
          await check('Owner-only staff tab visibility for '+role,async()=>{
            assert.equal(await tab.isVisible(),role==='owner');
          });
          if(role==='owner'){
            await check('Owner opens real staff directory and sees the correct three staff accounts',async()=>{
              await tab.click({timeout:10000});
              assert.equal(await tab.getAttribute('aria-selected'),'true');
              await page.locator('#staffTab').waitFor({state:'visible',timeout:10000});
              await page.locator('#staffMembersStatus').filter({hasText:/Staff access loaded/i}).waitFor({timeout:15000});
              const members=page.locator('#staffMembersList');
              for(const member of ['owner','manager','front_desk']){
                await members.getByText(actors[member].email,{exact:true}).waitFor({state:'visible',timeout:5000});
              }
              assert.ok(!(await members.innerText()).includes(actors.outsider.email),'Cross-property account exposed');
            });
          }
        }
        await page.locator(role==='front_desk'?'#staffLogoutButton':'#logoutButton').click();
        await page.locator('#loginForm').waitFor({state:'visible',timeout:30000});
        assert.equal(await page.evaluate(()=>sessionStorage.getItem('hotel-os-staff-session')),null);
      }finally{await ctx.close();}
    });
  }
}finally{
  if(browser)await browser.close();
  if(server)await new Promise(ok=>server.close(ok));
  await rm(runtime,{recursive:true,force:true});
}
const failed=results.filter(x=>x.result==='FAIL').length;
console.log(JSON.stringify({suite:'real-cloud-auth-api-browser',passed:results.length-failed,failed,total:results.length,commit:process.env.GITHUB_SHA}));
if(process.env.GITHUB_STEP_SUMMARY)await writeFile(process.env.GITHUB_STEP_SUMMARY,'\n## Real Supabase and browser acceptance\n\n'+results.map(r=>r.result+' '+r.name).join('\n\n')+'\n',{flag:'a'});
assert.equal(failed,0,'Cloud acceptance failed; investigate named cases.');
