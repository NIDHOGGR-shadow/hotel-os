import {handleGuestStay} from '../server/guest-stay.js';
import {handleFood,handleFoodReceipt,handleFoodProgress} from '../server/food-purchases.js';
import {handlePublicAvailability} from '../server/public-booking.js';
import {handlePublicCatalog} from '../server/public-catalog.js';
import {handleGuestEnquiries} from '../server/guest-enquiries.js';
export default async function handler(req,res){
 const service=req.query?.service;
 if(service==='health'){
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  if(req.method!=='GET'){
   res.setHeader('Allow','GET');
   return res.status(405).json({error:'Method not allowed'});
  }
  return res.status(200).json({service:'hotel-os',status:'online'});
 }
 if(service==='food')return handleFood(req,res);
 if(service==='food-progress')return handleFoodProgress(req,res);
 if(service==='food-receipt')return handleFoodReceipt(req,res);
 if(service==='catalog')return handlePublicCatalog(req,res);
 if(service==='guest-stay')return handleGuestStay(req,res);
 if(service==='enquiries')return handleGuestEnquiries(req,res);
 if(service!==undefined)return res.status(400).json({error:'Unknown public service'});
 return handlePublicAvailability(req,res);
}
