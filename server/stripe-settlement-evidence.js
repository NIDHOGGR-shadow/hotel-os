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
