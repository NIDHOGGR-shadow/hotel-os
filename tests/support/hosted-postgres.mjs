// Test-only transport. Existing container-based CI remains compatible;
// the new hosted gate uses a socket-only native disposable PostgreSQL cluster.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {existsSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
const execute=promisify(execFile);
const native=process.env.HOTEL_TEST_PG_NATIVE==='1';
const container=process.env.HOTEL_TEST_PG_CONTAINER;
const temp=process.env.RUNNER_TEMP||'';
const socket=join(temp,'hotel-os-pg-socket');
if(process.env.GITHUB_ACTIONS!=='true')throw Error('Hosted disposable CI required');
if(native){
 if(process.env.GITHUB_REPOSITORY!=='NIDHOGGR-shadow/hotel-os'||!isAbsolute(temp)||!existsSync(join(socket,'.s.PGSQL.55432')))throw Error('Native isolated CI socket required');
}else if(!/^[a-f0-9]{12,64}$/.test(container||''))throw Error('Disposable CI PostgreSQL required');
export async function runAcceptanceSql(sql){
 const args=['-X','-qAt','-U','postgres','-d','hotel_os_ci','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-c',"set statement_timeout='20s'; set lock_timeout='10s'; "+sql];
 const opts={timeout:30000,maxBuffer:1024*1024};
 const {stdout}=native
  ?await execute('/usr/lib/postgresql/16/bin/psql',['-h',socket,'-p','55432',...args],{...opts,env:{PATH:process.env.PATH||'/usr/bin:/bin',LC_ALL:'C',PGCONNECT_TIMEOUT:'5'}})
  :await execute('docker',['exec','-i',container,'psql',...args],opts);
 return stdout.trim();
}
