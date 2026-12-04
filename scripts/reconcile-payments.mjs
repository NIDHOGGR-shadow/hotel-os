import {supabaseAdminConfig,supabaseAdminHeaders} from '../server/supabase-admin.js';
import {scanMerchantPage,scanPropertyPage} from '../server/reconciliation-batch.js';

async function main(){
 const [mode,a,b,c,...extra]=process.argv.slice(2);
 if(extra.length||!['merchant','property'].includes(mode))throw Error('Usage: reconcile-payments.mjs property room|food [cursor] OR merchant FROM_UTC TO_UTC [page]');
 const db=supabaseAdminConfig(process.env);
 if(!db)throw Error('Reconciliation storage is not configured');
 const context={base:db.url,headers:supabaseAdminHeaders(db),property:(process.env.HOTEL_PROPERTY_ID||'').toLowerCase(),env:process.env};
 const result=mode==='merchant'
  ?await scanMerchantPage({...context,from:a,to:b,page:c===undefined?1:Number(c)})
  :await scanPropertyPage({...context,kind:a,cursor:b??null});
 process.stdout.write(JSON.stringify({...result,observedAt:new Date().toISOString()},null,2)+'\n');
 if(result.summary.attentionCount>0)process.exitCode=2;
}
main().catch(()=>{process.stderr.write('Reconciliation page could not be verified. Check configuration, input window and provider availability. No financial writes were attempted.\n');process.exitCode=1;});
