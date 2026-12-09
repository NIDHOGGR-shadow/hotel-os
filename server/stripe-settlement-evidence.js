// Preserve independently verified capture evidence even when inventory or
// finance settlement cannot confirm a reservation. No booking is created here.
export async function preserveStripeReviewEvidence({base,headers,property,stored,evidence,request=fetch}){
 if(!stored||stored.reference!==evidence.reference||stored.property_id!==property||
    stored.payment_provider!=='stripe'||stored.provider_session_id!==evidence.stripe_checkout_session_id||
    stored.amount_minor!==evidence.amount_minor||stored.currency!==evidence.currency)throw Error('Invalid Stripe evidence scope');
 const result=await request(base+'/rest/v1/stripe_verified_charges?on_conflict=reference',{
  method:'POST',headers:{...headers,Prefer:'resolution=ignore-duplicates,return=minimal'},
  body:JSON.stringify(evidence),signal:AbortSignal.timeout(10000),redirect:'error'
 });
 if(!result.ok)throw Error('Stripe capture evidence unavailable');
 const lookup=await request(base+'/rest/v1/stripe_verified_charges?reference=eq.'+encodeURIComponent(evidence.reference)+
  '&select=reference,stripe_checkout_session_id,stripe_payment_intent_id,amount_minor,currency,environment,paid_at&limit=2',{
  method:'GET',headers,signal:AbortSignal.timeout(10000),redirect:'error'
 });
 if(!lookup.ok)throw Error('Stripe capture evidence not readable');
 const rows=await lookup.json(),row=Array.isArray(rows)&&rows.length===1?rows[0]:null;
 // Historical timestamps are immutable. The charge identity still must match.
 if(!row||['reference','stripe_checkout_session_id','stripe_payment_intent_id','amount_minor','currency','environment'].some(key=>row[key]!==evidence[key])||
    typeof row.paid_at!=='string'||!Number.isFinite(Date.parse(row.paid_at)))throw Error('Conflicting Stripe capture evidence');
 return row;
}

// Never confirm a newly captured transaction that is already adjusted or
// whose current adjustment flags cannot be established.
export function stripeCaptureIsUnadjusted(session){
 const charge=session?.payment_intent?.latest_charge;
 return charge?.amount_refunded===0&&charge.refunded===false&&charge.disputed===false;
}
export async function flagStripeCaptureForReview(ctx){
 const {base,headers,property,stored,evidence,request=fetch}=ctx;
 await preserveStripeReviewEvidence(ctx);
 if(stored.status==='verified')return;
 const query=new URLSearchParams({reference:'eq.'+evidence.reference,property_id:'eq.'+property,payment_provider:'eq.stripe',
  provider_session_id:'eq.'+evidence.stripe_checkout_session_id,status:'in.(pending,initialized,failed,expired,manual_review)'});
 const result=await request(base+'/rest/v1/hotel_checkout_sessions?'+query,{method:'PATCH',headers:{...headers,Prefer:'return=minimal'},
  body:JSON.stringify({status:'manual_review'}),signal:AbortSignal.timeout(10000),redirect:'error'});
 if(!result.ok)throw Error('Stripe payment review state unavailable');
}


const REVIEWABLE_STATES=new Set(['pending','initialized','failed','expired','manual_review']);
const RECOVERY_SELECT='reference,property_id,payment_provider,status,amount_minor,currency,provider_session_id';
function matchesRecovery(row,property,capture){
 return !!row&&row.reference===capture.reference&&row.property_id===property&&row.payment_provider==='stripe'&&
  row.amount_minor===capture.amount_minor&&row.currency===capture.currency;
}
export async function readStripeRoomRecovery({base,headers,property,reference,request=fetch}){
 const query=new URLSearchParams({reference:'eq.'+reference,property_id:'eq.'+property,payment_provider:'eq.stripe',select:RECOVERY_SELECT,limit:'2'});
 const response=await request(base+'/rest/v1/hotel_checkout_sessions?'+query,{method:'GET',headers,signal:AbortSignal.timeout(10000),redirect:'error'});
 if(!response.ok)throw Error('Stripe checkout recovery unavailable');
 const rows=await response.json();
 if(!Array.isArray(rows)||rows.length>1||rows.some(row=>!row||typeof row!=='object'||Array.isArray(row)))throw Error('Ambiguous recovery record');
 return rows[0]??null;
}

// Used by the signed webhook and by authenticated finance recovery. A missing
// binding never authorizes booking confirmation. If the compare-and-set loses
// a race, accept only the exact session already bound in manual review.
export async function recoverStripeRoomEvidence({base,headers,property,stored,evidence,request=fetch}){
 if(!matchesRecovery(stored,property,evidence)||!REVIEWABLE_STATES.has(stored.status)||
    !/^cs_(test|live)_[A-Za-z0-9]+$/.test(evidence.stripe_checkout_session_id||'')||
    (stored.provider_session_id!==null&&stored.provider_session_id!==evidence.stripe_checkout_session_id))
  throw Error('Invalid Stripe recovery scope');
 let row=stored;
 if(stored.provider_session_id===null){
  const query=new URLSearchParams({reference:'eq.'+stored.reference,property_id:'eq.'+property,payment_provider:'eq.stripe',
   provider_session_id:'is.null',status:'in.(pending,initialized,failed,expired,manual_review)',
   amount_minor:'eq.'+evidence.amount_minor,currency:'eq.'+evidence.currency,select:RECOVERY_SELECT});
  const binding=await request(base+'/rest/v1/hotel_checkout_sessions?'+query,{
   method:'PATCH',headers:{...headers,Prefer:'return=representation'},
   body:JSON.stringify({provider_session_id:evidence.stripe_checkout_session_id,status:'manual_review'}),
   signal:AbortSignal.timeout(10000),redirect:'error'
  });
  if(!binding.ok)throw Error('Stripe recovery binding unavailable');
  const rows=await binding.json();
  if(!Array.isArray(rows)||rows.length>1)throw Error('Ambiguous recovery binding');
  row=rows[0]??await readStripeRoomRecovery({base,headers,property,reference:stored.reference,request});
 }
 if(!matchesRecovery(row,property,evidence)||row.provider_session_id!==evidence.stripe_checkout_session_id||row.status!=='manual_review')
  throw Error('Stripe recovery binding changed; retry verification');
 const ledger=await preserveStripeReviewEvidence({base,headers,property,stored:row,evidence,request});
 return {row,ledger};
}
