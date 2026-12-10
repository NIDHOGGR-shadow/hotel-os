import {supportsRoomCurrency} from './room-currency.js';

export function marketPricingEnabled(env) {
 return env.HOTEL_ROOM_MARKET_PRICING==='true';
}

export function validRoomMarket(value) {
 return typeof value==='string'&&(value==='INTL'||/^[A-Z]{2}$/.test(value));
}

export function detectedRoomCountry(req,env) {
 if(env.VERCEL!=='1'&&!['production','preview','development'].includes(env.VERCEL_ENV))return null;
 const country=req.headers?.['x-vercel-ip-country'];
 return typeof country==='string'&&/^[A-Z]{2}$/.test(country)?country:null;
}

export function marketQuoteParams(body) {
 if(!validRoomMarket(body.quotedMarket)||!supportsRoomCurrency(body.quotedCurrency))return null;
 return {p_market:body.quotedMarket,p_quoted_currency:body.quotedCurrency};
}

export function validMarketCatalog(value) {
 if(!value||!validRoomMarket(value.market)||!supportsRoomCurrency(value.currency)||
    !Array.isArray(value.options)||value.options.length>678||
    !value.rates||typeof value.rates!=='object'||Array.isArray(value.rates))return false;
 const seen=new Set();
 for(const option of value.options){
  if(!option||!validRoomMarket(option.market)||!supportsRoomCurrency(option.currency)||seen.has(option.market))return false;
  seen.add(option.market);
 }
 return value.options.some(option=>option.market===value.market&&option.currency===value.currency);
}
