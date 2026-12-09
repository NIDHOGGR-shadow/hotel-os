// Default to Graphite; preserve the guest's explicit appearance before first paint.
(()=>{let theme='graphite';try{const saved=localStorage.getItem('hotel-os-appearance');if(['linen','graphite','pearl'].includes(saved))theme=saved}catch{}document.documentElement.dataset.hotelTheme=theme;})();
