import {handleStripeCheckout} from '../server/stripe-checkout.js';
import {handleStripePaymentStatus} from '../server/stripe-payment-status.js';
import {handleStripeWebhook} from '../server/stripe-webhook.js';

// Keep Stripe's raw webhook bytes intact for signature verification. Checkout
// parses its own bounded JSON body, and the status action is read-only.
export const config={api:{bodyParser:false}};

export default async function handler(req,res){
 const action=req.query?.action;
 if(action==='checkout')return handleStripeCheckout(req,res);
 if(action==='status')return handleStripePaymentStatus(req,res);
 if(action==='webhook')return handleStripeWebhook(req,res);
 res.setHeader('Allow','GET, POST');
 res.setHeader('Cache-Control','no-store');
 return res.status(404).json({error:'Unknown Stripe action.'});
}
