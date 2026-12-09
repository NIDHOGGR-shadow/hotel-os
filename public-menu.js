'use strict';
(()=>{
 const roots=[...document.querySelectorAll('[data-hotel-menu]')],venue=document.getElementById('venueMenu');
 if(venue&&!roots.includes(venue))roots.push(venue);
 const guest=window.HotelGuest,ui=window.HotelCatalogUI;if(!roots.length||!guest||!ui)return;
 const make=(tag,text,css)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(css)el.className=css;return el;};
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
 const safeItem=item=>item&&uuid.test(item.id||'')&&typeof item.name==='string'&&item.name.trim()&&typeof item.category==='string'&&item.category.trim()&&Number.isSafeInteger(item.priceMinor)&&item.priceMinor>0;
 let generation=0;
 const selections=new WeakMap();
 function render(data){
  if(!ui.validCatalog(data)||!Array.isArray(data.menu)||data.menu.length>200||data.menu.some(item=>!safeItem(item))||new Set(data.menu.map(item=>item.id.toLowerCase())).size!==data.menu.length)throw Error('Invalid menu');
  for(const root of roots){
   root.replaceChildren();
   if(!data.menu.length){root.append(make('p','Menu unavailable. Contact the hotel.','muted'));continue;}
   const categories=[...new Set(data.menu.map(item=>item.category))];
   const filters=make('div',undefined,'menu-filters'),list=make('div',undefined,'priced-menu-grid');
   filters.setAttribute('role','group');filters.setAttribute('aria-label','Menu categories');
   let selected=categories.includes(selections.get(root))?selections.get(root):null;
   function draw(){
    list.replaceChildren();
    for(const category of categories){
     if(selected!==null&&category!==selected)continue;
     const section=make('section',undefined,'priced-menu-section');section.append(make('h3',category));
     for(const item of data.menu.filter(item=>item.category===category)){
      const row=make('article',undefined,'priced-menu-item'),copy=make('div',undefined,'menu-item-copy');
      copy.append(make('h4',item.name));if(typeof item.description==='string'&&item.description.trim())copy.append(make('p',item.description));
      const url=ui.photoUrl(data,'menu-items',item.id,item.imageUrl)||(Array.isArray(item.gallery)?item.gallery.map(photo=>ui.photoUrl(data,'menu-items',item.id,photo?.url)).find(Boolean):null);
      if(url){const picture=make('img',undefined,'priced-menu-photo');picture.src=url;picture.alt=item.name;picture.loading='lazy';picture.decoding='async';picture.addEventListener('error',()=>{picture.remove();row.classList.add('menu-no-photo')},{once:true});row.append(picture);}
      else {const reference=window.HotelReferenceMedia?.dish(data,item.name);if(reference){const picture=make('img',undefined,'priced-menu-photo');picture.src=reference.url;picture.alt=reference.caption;picture.loading='lazy';picture.decoding='async';picture.addEventListener('error',()=>{picture.remove();row.classList.add('menu-no-photo');},{once:true});row.append(picture);copy.append(window.HotelReferenceMedia.credit(reference.id));}else row.classList.add('menu-no-photo');}
      const price=ui.money(item.priceMinor,data.currency);
      const buy=make('button','Order · '+price,'button menu-buy');buy.type='button';buy.setAttribute('aria-label','Order '+item.name+' for '+price);
      if(data.currency!=='NGN'){buy.disabled=true;buy.textContent=price+' · Contact to order';buy.setAttribute('aria-label',price+'; contact the hotel to order');}
      else buy.addEventListener('click',()=>{if(typeof window.HotelFood?.open==='function')window.HotelFood.open(item);else{buy.disabled=true;buy.textContent='Ordering unavailable';}});
      row.append(copy,buy);section.append(row);
     }
     list.append(section);
    }
   }
   const options=[{label:'All',value:null},...categories.map(category=>({label:category,value:category}))];
   for(const option of options){
    const button=make('button',option.label);button.type='button';button.setAttribute('aria-pressed',String(option.value===selected));
    button.addEventListener('click',()=>{selected=option.value;selections.set(root,selected);[...filters.children].forEach(child=>child.setAttribute('aria-pressed',String(child===button)));draw();});filters.append(button);
   }
   root.append(filters,list);draw();
  }
 }
 async function load(promise){
  const version=++generation;
  for(const root of roots){root.setAttribute('aria-busy','true');root.replaceChildren(make('p','Loading menu…','muted stay-signal'));}
  try{const data=await promise;if(version!==generation)return;render(data);}
  catch{if(version!==generation)return;for(const root of roots){const retry=make('button','Try again','button outline');retry.type='button';retry.addEventListener('click',()=>{if(!retry.disabled){retry.disabled=true;void load(guest.loadCatalog());}});const contact=make('a','Contact the hotel','button outline');contact.href='/contact.html';root.replaceChildren(make('p','The menu could not be loaded. No order has been placed.','note error'),retry,contact);}}
  finally{if(version===generation)for(const root of roots)root.setAttribute('aria-busy','false');}
 }
 void load(guest.catalog);
 window.addEventListener('hotel:catalog-updated',event=>{void load(Promise.resolve(event.detail));});
})();
