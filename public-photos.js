'use strict';
(() => {
  const hero = document.getElementById('publishedHeroPhoto');
  const dining = document.getElementById('dining');
  const diningPhoto = document.getElementById('publishedDiningPhoto');
  const diningCredit = document.getElementById('diningMediaCredit');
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
  // Prefer published property media. Reference media is available only under the explicit generic-site flag.
  function photosFor(data, kind, entries, includeReferences=false) {
    if (!ui.validCatalog(data) || !Array.isArray(entries)) return [];
    const result = [], seen = new Set();
    for (const item of entries) {
      if (!uuid.test(item?.id || '') || typeof item.name !== 'string' || !item.name.trim()) continue;
      let hasActual=false;
      const candidates = [{url:item.imageUrl, caption:item.name}, ...(Array.isArray(item.gallery) ? item.gallery : [])];
      for (const candidate of candidates) {
        const url=ui.photoUrl(data,kind,item.id,candidate?.url);
        if(!url)continue;hasActual=true;
        if(seen.has(url))continue;
        seen.add(url);
        const caption = typeof candidate.caption === 'string' && candidate.caption.trim() ? candidate.caption.trim().slice(0,120) : item.name;
        result.push({url, caption, itemName:item.name, kind});
      }
      if(includeReferences&&!hasActual){
        const refs=window.HotelReferenceMedia;
        const options=kind==='room-types'?(refs?.roomSet(data,item.name)||[]):[refs?.dish(data,item.name)].filter(Boolean);
        for(const ref of options){if(seen.has(ref.url))continue;seen.add(ref.url);result.push({...ref,reference:true,itemName:item.name,kind});}
      }
    }
    return result;
  }
  const canShowDining=(data,profile)=>!Object.hasOwn(data||{},'publicProfile')||profile?.listedServices.includes('dining')===true||window.HotelPropertyUI?.menuVisible?.(data)===true;
  const clearImage = image => {
    if (!image) return;
    image.onload = null;
    image.onerror = null;
    image.hidden = true;
    ui.clearPhoto(image);
    image.alt = '';
  };
  function setImage(image, photo, priority=false) {
    if (!image) return;
    if(photo&&ui.photoSource(image)===photo.url)return;
    clearImage(image);
    if (!photo) return;
    image.alt = photo.caption;
    // Reserve the media panel before loading, rather than revealing it after decode.
    image.hidden=false;
    image.onerror = () => { if (ui.photoSource(image) === photo.url) clearImage(image); };
    ui.loadPhoto(image,photo.url,{priority});
  }
  function renderHome(data) {
    const profile=window.HotelPropertyUI?.profile(data);
    setImage(hero, profile?.heroUrl?{url:profile.heroUrl,caption:profile.name}:photosFor(data, 'room-types', data?.roomTypes)[0],true);
    if (dining && diningPhoto) {
      // Published menu data proves a menu exists; it does not prove other amenities.
      dining.hidden = !canShowDining(data,profile) || !uuid.test(data?.propertyId || '') || !Array.isArray(data?.menu) || !data.menu.some(item =>
        uuid.test(item?.id || '') && typeof item.name === 'string' && item.name.trim() &&
        Number.isSafeInteger(item.priceMinor) && item.priceMinor > 0);
      const photo=dining.hidden?null:(photosFor(data,'menu-items',data.menu)[0]||photosFor(data,'menu-items',data.menu,true).find(x=>x.reference));
      if(diningCredit){diningCredit.hidden=!photo?.reference;if(photo?.reference)diningCredit.href='/reference-media/credits.html#'+encodeURIComponent(photo.id);}
      setImage(diningPhoto,photo);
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
    gallery.replaceChildren(el('p', 'Loading photos…', 'muted'));
    try {
      const data = await promise;
      if (version !== generation) return;
      if (!ui.validCatalog(data)) throw Error('Invalid catalog');
      const profile=window.HotelPropertyUI?.profile(data);
      const photos = [...(profile?.heroUrl?[{url:profile.heroUrl,caption:profile.name}]:[]),...photosFor(data, 'room-types', data.roomTypes,true), ...(canShowDining(data,profile)?photosFor(data, 'menu-items', data.menu,true):[])];
      const uniquePhotos=[...new Map(photos.map(photo=>[photo.url,photo])).values()];
      gallery.replaceChildren();
      if (!uniquePhotos.length) {
        gallery.append(el('p', 'No photographs are available yet.', 'muted'), contactLink());
        return;
      }
      for (const photo of uniquePhotos) {
        if(photo.reference){const example=window.HotelReferenceMedia.figure(photo,true);example.querySelector('figcaption')?.prepend(document.createTextNode(photo.itemName+' · '));gallery.append(example);continue;}
        const figure = el('figure');
        figure.append(ui.photoPreview(photo.url,photo.caption),el('figcaption',photo.caption));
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
