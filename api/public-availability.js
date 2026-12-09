import {handleGuestStay} from '../server/guest-stay.js';
import {handleFolioPayment} from '../server/folio-payments.js';
import {handleStayIdentity} from '../server/stay-identity.js';
import {handleFood,handleFoodReceipt,handleFoodProgress} from '../server/food-purchases.js';
import {handlePublicAvailability} from '../server/public-booking.js';
import {handlePublicCatalog} from '../server/public-catalog.js';
import {handleGuestEnquiries} from '../server/guest-enquiries.js';
import handleMarketingConfig from '../server/marketing-config.js';
export default async function handler(req,res){
 const service=req.query?.service;
 if(service==='marketing-config')return handleMarketingConfig(req,res);
 if(service==='food')return handleFood(req,res);
 if(service==='food-progress')return handleFoodProgress(req,res);
 if(service==='food-receipt')return handleFoodReceipt(req,res);
 if(service==='catalog')return handlePublicCatalog(req,res);
 if(service==='guest-stay')return handleGuestStay(req,res);
 if(service==='folio-payment')return handleFolioPayment(req,res);
 if(service==='stay-identity')return handleStayIdentity(req,res);
 if(service==='enquiries')return handleGuestEnquiries(req,res);
 if(service!==undefined)return res.status(400).json({error:'Unknown public service'});
 return handlePublicAvailability(req,res);
}
