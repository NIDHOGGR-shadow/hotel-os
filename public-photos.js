'use strict';
(() => {
  const hero = document.getElementById('publishedHeroPhoto');
  const dining = document.getElementById('dining');
  const diningPhoto = document.getElementById('publishedDiningPhoto');
  const gallery = document.getElementById('propertyGallery');
  const ui=window.HotelCatalogUI;
  if ((!hero && !gallery)||!ui) return;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const el = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  // Consume only the public catalog's property-scoped media, never static stock photos.
  function photosFor(data, kind, entries) {
    if (!ui.validCatalog(data) || !Array.isArray(entries)) return [];
    const result = [], seen = new Set();
    for (const item of entries) {
      if (!uuid.test(item?.id || '') || typeof item.name !== 'string' || !item.name.trim()) continue;
      const candidates = [{url:item.imageUrl, caption:item.name}, ...(Array.isArray(item.gallery) ? item.gallery : [])];
      for (const candidate of candidates) {
        const url=ui.photoUrl(data,kind,item.id,candidate?.url);
        if(!url||seen.has(url))continue;
        seen.add(url);
        const caption = typeof candidate.caption === 'string' && candidate.caption.trim() ? candidate.caption.trim().slice(0,120) : item.name;
        result.push({url, caption, itemName:item.name, kind});
      }
    }
    return result;
  }
  const clearImage = image => {
    if (!image) return;
    image.onload = null;
    image.onerror = null;
    image.hidden = true;
    image.removeAttribute('src');
    image.alt = '';
  };
  function setImage(image, photo) {
    if (!image) return;
    clearImage(image);
    if (!photo) return;
    image.alt = photo.caption;
    image.onload = () => { if (image.getAttribute('src') === photo.url) image.hidden = false; };
    image.onerror = () => { if (image.getAttribute('src') === photo.url) clearImage(image); };
    image.src = photo.url;
  }
  function renderHome(data) {
    const profile=window.HotelPropertyUI?.profile(data);
    setImage(hero, profile?.heroUrl?{url:profile.heroUrl,caption:profile.name}:photosFor(data, 'room-types', data?.roomTypes)[0]);
    if (dining && diningPhoto) {
      // Published menu data proves a menu exists; it does not prove other amenities.
      dining.hidden = (Object.hasOwn(data||{},'publicProfile')&&!profile?.listedServices.includes('dining')) || !uuid.test(data?.propertyId || '') || !Array.isArray(data?.menu) || !data.menu.some(item =>
        uuid.test(item?.id || '') && typeof item.name === 'string' && item.name.trim() &&
        Number.isSafeInteger(item.priceMinor) && item.priceMinor > 0);
      setImage(diningPhoto, dining.hidden ? null : photosFor(data, 'menu-items', data.menu)[0]);
    }
  }
  if (hero) {
    window.addEventListener('hotel:catalog-updated', event => renderHome(event.detail));
    window.addEventListener('hotel:catalog-unavailable', () => renderHome(null));
  }
  if (!gallery) return;
  let generation = 0;
  const guest = window.HotelGuest;
  function contactLink() {
    const a = el('a', 'Contact the hotel', 'button outline');
    a.href = '/contact.html';
    return a;
  }
  async function load(promise) {
    const version = ++generation;
    gallery.setAttribute('aria-busy', 'true');
    gallery.replaceChildren(el('p', 'Loading published photographs…', 'muted'));
    try {
      const data = await promise;
      if (version !== generation) return;
      if (!ui.validCatalog(data)) throw Error('Invalid catalog');
      const profile=window.HotelPropertyUI?.profile(data);
      const photos = [...(profile?.heroUrl?[{url:profile.heroUrl,caption:profile.name}]:[]),...photosFor(data, 'room-types', data.roomTypes), ...((!Object.hasOwn(data,'publicProfile')||profile?.listedServices.includes('dining'))?photosFor(data, 'menu-items', data.menu):[])];
      const uniquePhotos=[...new Map(photos.map(photo=>[photo.url,photo])).values()];
      gallery.replaceChildren();
      if (!uniquePhotos.length) {
        gallery.append(el('p', 'No photographs have been published in the room or menu catalog yet.', 'muted'), contactLink());
        return;
      }
      for (const photo of uniquePhotos) {
        const figure = el('figure');
        const img = el('img');
        img.alt = photo.caption;
        img.loading = 'lazy';
        img.decoding = 'async';
        img.addEventListener('error', () => {img.replaceWith(el('p', 'Photo unavailable', 'room-detail-no-photo'));}, {once:true});
        const label = el('figcaption', photo.caption);
        figure.append(img, label);
        img.src = photo.url;
        gallery.append(figure);
      }
    } catch {
      if (version !== generation) return;
      const retry = el('button', 'Try again', 'button outline');
      retry.type = 'button';
      retry.addEventListener('click', () => {
        if (retry.disabled) return;
        retry.disabled = true;
        void load(guest?.loadCatalog?.() ?? Promise.reject(Error('Catalog unavailable')));
      });
      gallery.replaceChildren(el('p', 'Photographs could not be loaded. Please try again.', 'note error'), retry, contactLink());
    } finally {
      if (version === generation) gallery.setAttribute('aria-busy', 'false');
    }
  }
  void load(guest?.catalog ?? Promise.reject(Error('Catalog unavailable')));
})();
