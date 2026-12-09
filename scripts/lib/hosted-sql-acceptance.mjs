// Composable hosted acceptance engine. No network, credentials or deployment by default.
export function sqlStatements(sql){
 if(typeof sql!=="string"||!sql.trim())throw Error("Empty SQL source");
 const out=[];let i=0,start=0,first=-1;
 while(i<sql.length){
  const c=sql[i],next=sql[i+1];
  if(/\s/.test(c)){i++;continue}
  if(c==="-"&&next==="-"){const j=sql.indexOf("\n",i+2);i=j<0?sql.length:j+1;continue}
  if(c==="/"&&next==="*"){let depth=1;i+=2;while(i<sql.length&&depth){if(sql.slice(i,i+2)==="/*"){depth++;i+=2}else if(sql.slice(i,i+2)==="*/"){depth--;i+=2}else i++}if(depth)throw Error("Unclosed SQL comment");continue}
  if(first<0)first=i;
  if(c==="'"||c==='"'){const escaped=c==="'"&&/[eE]/.test(sql[i-1]||"")&&!/[\w$]/.test(sql[i-2]||"");let closed=false;i++;while(i<sql.length){if(escaped&&sql[i]==="\\"){i+=2;continue}if(sql[i]===c){if(sql[i+1]===c){i+=2;continue}i++;closed=true;break}i++}if(!closed)throw Error("Unclosed SQL quote");continue}
  if(c==="$"&&!/[\w$]/.test(sql[i-1]||"")){const tag=sql.slice(i).match(/^\$(?:[a-zA-Z_][a-zA-Z_0-9]*)?\$/)?.[0];if(tag){const end=sql.indexOf(tag,i+tag.length);if(end<0)throw Error("Unclosed SQL dollar quote");i=end+tag.length;continue}}
  if(c===";"){if(first<i)out.push({sql:sql.slice(start,i+1),head:sql.slice(first,i).trim(),start,end:i+1});start=i+1;first=-1}
  i++;
 }
 if(first>=0)throw Error("SQL statement missing terminating semicolon");
 if(!out.length)throw Error("No executable SQL");
 return out;
}

export function transactionalBody(sql){
 const statements=sqlStatements(sql);
 const transaction=/^(?:begin\b|start\s+transaction\b|commit\b|end\b|rollback\b|abort\b|savepoint\b|release\b|prepare\s+transaction\b|set\s+(?:(?:local|session)\s+)?transaction\b)/i;
 let selected=statements;
 if(/^begin$/i.test(statements[0].head)&&/^commit$/i.test(statements.at(-1).head))selected=statements.slice(1,-1);
 if(!selected.length||selected.some(s=>transaction.test(s.head)||s.head.startsWith("\\")))throw Error("Unsupported transaction or client command in acceptance source");
 return selected.map(s=>s.sql).join("\n");
}

export function requireIsolation(manifest,project){
 if(!project||project.id!==manifest.project.id||project.name!==manifest.project.name||project.status!=="ACTIVE_HEALTHY")throw Error("Unapproved or unhealthy acceptance database");
}

export function isolationSql(manifest){
 const n=manifest.project.baselineMigrations;
 if(!Number.isSafeInteger(n)||n<1)throw Error("Invalid baseline");
 return `do $wk_isolation$ begin
 if (select count(*) from supabase_migrations.schema_migrations)<>${n}
 or exists(select 1 from public.properties)
 or exists(select 1 from auth.users)
 or exists(select 1 from storage.objects)
 or exists(select 1 from public.reservations)
 or exists(select 1 from public.notification_jobs)
 or to_regclass('hotel_private.notification_deliveries') is not null
 then raise exception 'Acceptance database baseline or cleanup mismatch';end if;
 end $wk_isolation$;`;
}

export function buildHostedSql(manifest,suiteId,sources){
 if(!/^[a-z][a-z0-9-]*$/.test(suiteId)||!Object.prototype.hasOwnProperty.call(manifest.suites,suiteId))throw Error("Unknown suite");
 const suite=manifest.suites[suiteId];
 if(!Array.isArray(sources)||sources.length!==suite.length)throw Error("Incomplete suite sources");
 const seen=new Set();let fixtures=0;
 const bodies=suite.map((entry,index)=>{
  const source=sources[index];
  if(!/^[a-f0-9]{40}$/.test(entry.ref)||!/^[a-f0-9]{40}$/.test(entry.sha)||!(/^(supabase\/(?:migrations|pending)|tests\/sql|docs\/qa\/sql)\/[a-zA-Z0-9_.-]+\.sql$/.test(entry.path)))throw Error("Unapproved source path or version");
  if(seen.has(entry.path))throw Error("Duplicate source path");seen.add(entry.path);
  if(!source||source.sha!==entry.sha||source.path!==entry.path||source.ref!==entry.ref)throw Error("Source integrity mismatch: "+entry.path);
  const body=transactionalBody(source.content);
  if(entry.kind==="fixture"){fixtures++;return body}
  if(entry.kind==="migration")return body;
  if(entry.kind==="cutover-setting")return "select set_config('hotel_qa.cutover_sql','"+body.replace(/'/g,"''")+"',true);";
  throw Error("Unknown source kind");
 });
 if(fixtures===0)throw Error("No fixtures");
 const check=isolationSql(manifest);
 const sql="begin;\nset local lock_timeout='5s';\nset local statement_timeout='90s';\nset local standard_conforming_strings=on;\n"+check+"\n"+bodies.join("\n\n")+"\nrollback;\n"+check+"\nselect '"+suiteId+"' as suite,'PASS' as result,"+fixtures+" as fixtures;";
 return {sql,fixtures};
}

export async function runHostedSuite(manifest,suiteId,adapter){
 requireIsolation(manifest,await adapter.identify());
 if(!Object.prototype.hasOwnProperty.call(manifest.suites,suiteId))throw Error("Unknown suite");
 const sources=await Promise.all(manifest.suites[suiteId].map(async entry=>({...await adapter.load(entry),path:entry.path,ref:entry.ref})));
 const batch=buildHostedSql(manifest,suiteId,sources);
 const rows=await adapter.execute(batch.sql);
 if(!Array.isArray(rows)||rows.length!==1||rows[0].suite!==suiteId||rows[0].result!=="PASS"||rows[0].fixtures!==batch.fixtures)throw Error("Missing or invalid database acceptance result");
 return rows[0];
}
