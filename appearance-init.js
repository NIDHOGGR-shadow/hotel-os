// Apply the persisted guest theme before the first paint.
(()=>{let theme=window.matchMedia('(prefers-color-scheme: dark)').matches?'graphite':'linen';try{const saved=localStorage.getItem('hotel-os-appearance');if(['linen','graphite','pearl'].includes(saved))theme=saved}catch{}document.documentElement.dataset.hotelTheme=theme;})();
