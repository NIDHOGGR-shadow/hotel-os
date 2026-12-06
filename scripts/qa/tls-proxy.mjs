import https from 'node:https';
import http from 'node:http';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
const dir=process.argv[2];
if(!dir?.includes('/hotel-os-qa.'))throw new Error('Disposable runner directory required');
const alias='hotel-os-ci.supabase.co';
https.createServer({key:readFileSync(join(dir,'server.key')),cert:readFileSync(join(dir,'server.crt'))},(req,res)=>{
  if(req.headers.host!==alias||!req.url?.startsWith('/')||req.url.startsWith('//')){res.writeHead(400).end();return;}
  const headers={...req.headers,host:'127.0.0.1:54321','x-forwarded-proto':'https'};
  delete headers.connection;
  const up=http.request({hostname:'127.0.0.1',port:54321,path:req.url,method:req.method,headers,timeout:20000},r=>{
    res.writeHead(r.statusCode||502,r.headers);r.pipe(res);
  });
  up.on('timeout',()=>up.destroy());
  up.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end();});
  req.pipe(up);
}).listen(443,'127.0.0.1',()=>console.log('Loopback TLS ready'));
