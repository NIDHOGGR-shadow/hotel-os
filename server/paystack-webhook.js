import {recordFoodPayment,foodConfig} from './food-purchases.js';
import {validatePaystackSignature} from './payment-integrity.js';
import {verifyWebhookCharge,settleRoomCharge} from './payment-settlement.js';
export {validatePaystackSignature};
import {sendBookingReceipt} from './booking-email.js';
import {testProductForTransaction} from './test-purchase.js';
import {supabaseAdminConfig,supabaseAdminHeaders} from './supabase-admin.js';
import {markNotificationSent} from './notification-outbox.js';

const MAX_BODY_BYTES = 128 * 1024;
const REFERENCE = /^[A-Za-z0-9.=-]{1,120}$/;

function header(req, name) {
  const value = req.headers?.[name] ?? req.headers?.[name.toLowerCase()];
  return value;
}
async function rawBodyOf(req) {
  const chunks = [];
  let count = 0;
  for await (const chunk of req) {
    const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    count += data.length;
    if (count > MAX_BODY_BYTES) throw new Error('BODY_TOO_LARGE');
    chunks.push(data);
  }
  return Buffer.concat(chunks);
}

function respond(res, code, payload) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.status(code).json(payload);
}



export async function handlePaystackWebhook(req, res, env = process.env, request = fetch, now = Date.now()) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return respond(res, 405, {error: 'Method not allowed'});
  }
  if (!env.PAYSTACK_SECRET_KEY && !env.PAYSTACK_WEBHOOK_SECRET)
    return respond(res, 503, {error: 'Paystack webhook not configured'});
  let rawBody;
  try {rawBody = await rawBodyOf(req);}
  catch {return respond(res, 413, {error: 'Webhook payload too large'});}
  const headers = {
    'paystack-signature': header(req, 'paystack-signature'),
    'x-paystack-signature': header(req, 'x-paystack-signature')
  };
  if (!validatePaystackSignature(rawBody, headers, env, now))
    return respond(res, 401, {error: 'Invalid webhook signature'});
  let event;
  try {event = JSON.parse(rawBody.toString('utf8'));}
  catch {return respond(res, 400, {error: 'Invalid webhook JSON'});}
  if (!event || typeof event !== 'object' || typeof event.event !== 'string')
    return respond(res, 400, {error: 'Invalid webhook event'});
  if (event.event !== 'charge.success') return respond(res, 200, {received: true, processed: false});
  const payment = event.data;
  if (!payment || typeof payment.reference !== 'string' || !REFERENCE.test(payment.reference))
    return respond(res, 422, {error: 'Invalid payment reference'});
  if (!env.PAYSTACK_SECRET_KEY)
    return respond(res, 503, {error: 'Paystack verification not configured'});
  const admin = supabaseAdminConfig(env);
  if (!admin) return respond(res, 503, {error: 'Payment record storage not configured'});
  const base=admin.url;
  try {
    const dbHeaders=supabaseAdminHeaders(admin);
    const verified=await verifyWebhookCharge(payment,env,base,dbHeaders,request);
    if(verified.status!==200)return respond(res,verified.status,{error:verified.error});
    const row=verified.charge,confirmed=verified.transaction;
    // Only our own hotel-UUID payment references are eligible for a room booking.
    // Other Paystack charges still get recorded, but cannot create a hotel reservation.
    let bookingStatus = 'not_a_hotel_checkout';
    if(/^food-[a-f0-9-]{36}$/.test(confirmed.reference)){
      const db=foodConfig(env);
      if(!db||!env.PAYSTACK_SECRET_KEY.startsWith('sk_live_')||confirmed.domain!=='live')return respond(res,422,{error:'Invalid food payment mode'});
      const settlement=await recordFoodPayment(db,row,request);
      if(settlement.state!=='settled')return respond(res,409,{received:true,recorded:false,foodPayment:false,foodStatus:settlement.state});
      return respond(res,200,{received:true,recorded:true,foodPayment:true});
    }
    if (/^hotel-[a-f0-9-]{36}$/.test(confirmed.reference)) {
      const settled=await settleRoomCharge(row,env,base,dbHeaders,request);
      if(settled.status!==200)return respond(res,settled.status,{error:settled.error});
      bookingStatus=settled.bookingStatus;
    }
    const isValidDemo=/^hoteldemo-[a-f0-9-]{36}$/.test(confirmed.reference) &&
      env.PAYSTACK_SECRET_KEY.startsWith('sk_test_') && confirmed.domain==='test' &&
      confirmed.currency==='NGN' &&
      !!testProductForTransaction(confirmed.metadata,confirmed.amount);
    // Never email an unconfirmed room. Demo emails are unmistakably labelled
    // as test-only and never claim to reserve a property.
    let emailStatus='not_applicable';
    if((bookingStatus==='confirmed'&&row.environment==='live') || isValidDemo) {
      emailStatus=await sendBookingReceipt({
        reference:confirmed.reference,amountMinor:confirmed.amount,
        to:confirmed.customer?.email,isDemo:isValidDemo
      },env,request);
      if(bookingStatus==='confirmed'&&row.environment==='live'&&emailStatus==='accepted')
        await markNotificationSent(confirmed.reference,{env,request});
    }
    return respond(res, 200, {received: true, recorded: true, bookingStatus, emailStatus});
  } catch {
    return respond(res, 503, {error: 'Unable to process webhook'});
  }
}
