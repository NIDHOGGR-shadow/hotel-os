// The merchant deploys a settlement currency for new online room quotes.
export function roomCurrency(env) {
 return env.HOTEL_ROOM_CURRENCY ?? 'NGN';
}

export function supportsRoomCurrency(currency) {
 return currency === 'NGN' || currency === 'USD';
}
