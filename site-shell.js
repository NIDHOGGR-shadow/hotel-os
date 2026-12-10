/* Hotel OS — guest navigation and appearance, independent of payment state. */
(() => {
  'use strict';
  if (window.__hotelGuestShellLoaded) return;
  window.__hotelGuestShellLoaded = true;
  const ready = () => {
    const header = document.querySelector('#publicView .site-header, .masthead');
    if (!header) return;
    const host = document.getElementById('publicView') || document.body;
    const nav = header.querySelector('.nav');
    if (!nav) return;
    if (!document.querySelector('link[href="/site-shell.css"],link[href^="/site-shell.css?"]')) {
    const stylesheet = document.createElement('link');
    stylesheet.rel = 'stylesheet';
    stylesheet.href = '/site-shell.css';
    document.head.append(stylesheet);
    }

    const choices = [
      {key:'linen', title:'Linen', caption:'Warm and welcoming'},
      {key:'graphite', title:'Graphite', caption:'Contemporary and calm'},
      {key:'pearl', title:'Pearl', caption:'Light and minimal'}
    ];
    const storage = 'hotel-os-appearance';
    const stored = () => {try{return localStorage.getItem(storage)}catch{return null}};
    const setTheme = (value, save = true) => {
      const key = choices.some(c => c.key === value) ? value : 'graphite';
      document.documentElement.dataset.hotelTheme = key;
      document.querySelectorAll('button.hotel-theme-choice[data-hotel-theme]').forEach(b => {
        b.setAttribute('aria-pressed', String(b.dataset.hotelTheme === key));
      });
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', key === 'graphite' ? '#161615' : key === 'pearl' ? '#f4f6f7' : '#F9F7F3');
      if (save) try {localStorage.setItem(storage, key)} catch {}
    };
    setTheme(stored(), false);

    const routes = [
      {url:'/', label:'Home', icon:'⌂'},
      {url:'/rooms.html', label:'Rooms', icon:'▣'},
      {url:'/book.html', label:'Book Now', icon:'▤'},
      {url:'/dining.html', label:'Dining', icon:'♨'},
      {url:'/experiences.html', label:'Amenities'},
      {url:'/events.html', label:'Events'},
      {url:'/services.html', label:'Guest services'},
      {url:'/gallery.html', label:'Gallery'},
      {url:'/contact.html', label:'Contact'},
      {url:'/support.html', label:'Feedback & support'},
      {url:'/stay.html', label:'My Stay'},
      {url:'/receipts.html', label:'My receipts', icon:'▤'},
      {url:'/about.html', label:'About the hotel'},
      {url:'/offers.html', label:'Offers'},
      // Staff finance has its own restricted entry point, outside guest navigation.
    ];
    const currentPath = location.pathname === '/index.html' ? '/' : location.pathname === '/room-details.html' ? '/rooms.html' : location.pathname;
    const anchor = (item, klass) => {
      const a = document.createElement('a');
      a.href = item.url;
      a.className = klass;
      if(item.url==='/book.html')a.classList.add('hotel-book-action');
      const span = document.createElement('span');
      span.textContent = item.label;
      a.append(span);
      if (item.icon) {
        const symbol = document.createElement('span');
        symbol.className = 'hotel-route-icon';
        symbol.setAttribute('aria-hidden','true');
        symbol.textContent = item.icon;
        a.prepend(symbol);
      }
      if (currentPath === item.url) a.setAttribute('aria-current', 'page');
      return a;
    };
    const amenities = routes.find(item=>item.url==='/experiences.html');
    const desktopNav = nav.querySelector('.nav-links, .navlinks');
    if (desktopNav) {
      desktopNav.setAttribute('aria-label','Main guest navigation');
      const link=desktopNav.querySelector('a[href="/experiences.html"]');
      if(link){
        link.textContent=amenities.label;
        if(currentPath===amenities.url)link.setAttribute('aria-current','page');
      }else desktopNav.append(anchor(amenities,''));
    }
    if (desktopNav && !desktopNav.querySelector('a[href="/"]')) desktopNav.prepend(anchor(routes[0], ''));
    if (desktopNav && !desktopNav.querySelector('a[href="/stay.html"]')) {
      desktopNav.append(anchor(routes.find(r=>r.url==='/stay.html'),'hotel-desktop-stay'));
    }

    if (desktopNav && !desktopNav.querySelector('a[href="/receipts.html"]')) {
      desktopNav.append(anchor(routes.find(r=>r.url==='/receipts.html'),'hotel-desktop-receipts'));
    }

    // The existing hamburger and the bottom navigation's "More" control open one drawer.
    const veil = document.createElement('div');
    veil.className = 'hotel-mobile-veil';
    veil.hidden = true;
    const drawer = document.createElement('div');
    drawer.setAttribute('role','dialog');
    drawer.setAttribute('aria-modal','true');
    drawer.className = 'hotel-mobile-drawer';
    drawer.setAttribute('aria-label','Guest menu');
    drawer.id = 'hotelMobileDrawer';
    drawer.hidden = true;
    const drawerHead = document.createElement('div');
    drawerHead.className = 'hotel-drawer-head';
    const drawerTitle = document.createElement('strong');
    drawerTitle.textContent = 'Explore the hotel';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'hotel-close';
    close.textContent = '×';
    close.setAttribute('aria-label','Close menu');
    drawerHead.append(drawerTitle, close);
    drawer.append(drawerHead);
    routes.forEach(item => drawer.append(anchor(item, 'hotel-drawer-link')));
    const mobile = document.createElement('nav');
    mobile.className = 'hotel-bottom-nav';
    mobile.setAttribute('aria-label','Quick guest navigation');
    [...routes.slice(0,3),routes.find(item=>item.url==='/stay.html'),amenities].forEach(item => mobile.append(anchor(item, 'hotel-bottom-link')));
    const more = document.createElement('button');
    more.className = 'hotel-bottom-link hotel-more';
    more.type = 'button';
    more.setAttribute('aria-controls', drawer.id);
    more.setAttribute('aria-expanded','false');
    const moreIcon = document.createElement('span');
    moreIcon.className = 'hotel-route-icon';
    moreIcon.setAttribute('aria-hidden','true');
    moreIcon.textContent = '⋯';
    const moreText = document.createElement('span');
    moreText.textContent = 'More';
    more.append(moreIcon, moreText);
    mobile.append(more);
    host.append(veil, drawer, mobile);

    const hamburger = nav.querySelector('#mobileToggle, [data-menu]');
    if (hamburger) {
      hamburger.setAttribute('aria-controls',drawer.id);
      hamburger.setAttribute('aria-label','Open guest menu');
    }
    let lastOpener=more;
    let dismissPalette=()=>{};
    const newlyInert=new Set();
    function lockBackground(){
      // Inert siblings along the modal's ancestor chain, including any notice
      // outside the public view. Never unset a pre-existing inert state.
      for(let node=drawer;node&&node!==document.body;node=node.parentElement){
        for(const sibling of Array.from(node.parentElement?.children||[])){
          if(sibling===node||sibling===veil||sibling.inert)continue;
          sibling.inert=true;newlyInert.add(sibling);
        }
      }
    }
    function unlockBackground(){
      for(const node of newlyInert)node.inert=false;
      newlyInert.clear();
    }
    function restoreMenuFocus(){
      const visible=element=>element?.isConnected&&element.getClientRects?.().length>0&&!element.inert;
      const target=visible(lastOpener)?lastOpener:[hamburger,more,nav.querySelector('a[href="/book.html"]'),nav.querySelector('a[href]')].find(visible);
      target?.focus();
    }
    const openMenu = (trigger=more) => {
      lastOpener=trigger;
      dismissPalette();
      drawer.hidden = false;
      veil.hidden = false;
      more.setAttribute('aria-expanded','true');
      if (hamburger) {hamburger.setAttribute('aria-expanded','true');hamburger.setAttribute('aria-label','Close guest menu');}
      document.body.classList.add('hotel-drawer-open');
      close.focus();
      lockBackground();
    };
    const closeMenu = (restoreFocus=false) => {
      const wasOpen=!drawer.hidden;
      drawer.hidden = true;
      veil.hidden = true;
      unlockBackground();
      more.setAttribute('aria-expanded','false');
      if (hamburger) {hamburger.setAttribute('aria-expanded','false');hamburger.setAttribute('aria-label','Open guest menu');}
      document.body.classList.remove('hotel-drawer-open');
      if(restoreFocus&&wasOpen)restoreMenuFocus();
    };
    more.addEventListener('click', () => drawer.hidden ? openMenu(more) : closeMenu(true));
    close.addEventListener('click', () => closeMenu(true));
    veil.addEventListener('click', () => closeMenu(true));
    document.addEventListener('keydown', event => {
      if (drawer.hidden) return;
      if (event.key === 'Escape') {event.preventDefault();closeMenu(true);return;}
      if(event.key !== 'Tab') return;
      const focusable=Array.from(drawer.querySelectorAll('a[href],button:not([disabled])')).filter(node=>!node.hidden&&node.getClientRects().length>0);
      const first=focusable[0],last=focusable.at(-1);
      if(!first)return;
      if(event.shiftKey&&(document.activeElement===first||!drawer.contains(document.activeElement))){event.preventDefault();last.focus();}
      else if(!event.shiftKey&&(document.activeElement===last||!drawer.contains(document.activeElement))){event.preventDefault();first.focus();}
    });
    // Capture prevents the legacy menu from opening on top of the new drawer.
    if (hamburger) hamburger.addEventListener('click', event => {
      event.preventDefault();
      event.stopImmediatePropagation();
      drawer.hidden ? openMenu(hamburger) : closeMenu(true);
    }, true);

    const picker = document.createElement('div');
    picker.className = 'hotel-theme-picker';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'hotel-theme-toggle';
    toggle.setAttribute('aria-expanded','false');
    toggle.setAttribute('aria-controls','hotelThemePanel');
    toggle.setAttribute('aria-label','Change appearance');
    const dot = document.createElement('span');
    dot.className = 'hotel-theme-dot';
    dot.setAttribute('aria-hidden','true');
    const toggleLabel = document.createElement('span');
    toggleLabel.className = 'hotel-theme-label';
    toggleLabel.textContent = 'Appearance';
    toggle.append(dot, toggleLabel);
    const palette = document.createElement('section');
    palette.id = 'hotelThemePanel';
    palette.className = 'hotel-theme-panel';
    palette.hidden = true;
    palette.setAttribute('aria-label','Appearance choices');
    dismissPalette=()=>{palette.hidden=true;toggle.setAttribute('aria-expanded','false');};
    const heading = document.createElement('strong');
    heading.textContent = 'Choose your atmosphere';
    palette.append(heading);
    choices.forEach(choice => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'hotel-theme-choice';
      b.dataset.hotelTheme = choice.key;
      const swatch = document.createElement('span');
      swatch.className = 'hotel-swatch hotel-swatch-' + choice.key;
      swatch.setAttribute('aria-hidden','true');
      const text = document.createElement('span');
      const title = document.createElement('strong');
      title.textContent = choice.title;
      const desc = document.createElement('small');
      desc.textContent = choice.caption;
      text.append(title, desc);
      b.append(swatch, text);
      b.addEventListener('click', () => {setTheme(choice.key);palette.hidden = true;toggle.setAttribute('aria-expanded','false');toggle.focus()});
      palette.append(b);
    });
    picker.append(toggle, palette);
    const actions = nav.querySelector('.nav-actions');
    if (actions) actions.prepend(picker);
    else if (hamburger) hamburger.before(picker);
    else nav.append(picker);
    picker.before(anchor(amenities,'hotel-tablet-amenities'));
    toggle.addEventListener('click', () => {
      palette.hidden = !palette.hidden;
      toggle.setAttribute('aria-expanded',String(!palette.hidden));
    });
    document.addEventListener('click', e => {
      if (!picker.contains(e.target) && !palette.hidden) {
        palette.hidden = true;
        toggle.setAttribute('aria-expanded','false');
      }
    });
    document.addEventListener('keydown',event=>{
      if(event.key==='Escape'&&drawer.hidden&&!palette.hidden){event.preventDefault();palette.hidden=true;toggle.setAttribute('aria-expanded','false');toggle.focus();}
    });
    setTheme(document.documentElement.dataset.hotelTheme, false);
    const desktop = matchMedia('(min-width: 1101px)');
    const phone = matchMedia('(max-width: 600px)');
    const onBreakpointChange = () => closeMenu(true);
    if (desktop.addEventListener) desktop.addEventListener('change',onBreakpointChange);
    if (phone.addEventListener) phone.addEventListener('change',onBreakpointChange);
    if (desktop.matches) closeMenu();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',ready,{once:true});
  else ready();
})();

/* Shared guest iconography. Does not participate in checkout or access decisions. */
(()=>{
 if(typeof document.createElementNS!=='function'||typeof window.addEventListener!=='function')return;
 const paths={"home":"M3 10 12 3l9 7v10H3z M9 20v-7h6v7","bed":"M3 18V7m18 11V7M3 14h18M3 11h6v3m0-3h12v3","calendar":"M4 5h16v16H4z M8 3v4m8-4v4M4 10h16m5 5h6","dining":"M5 3v8m3-8v8M2 3v6a3 3 0 0 0 6 0M5 11v10m12-18c-3 2-4 6-4 10h4m0-10v18","compass":"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z m4 5-2 6-6 2 2-6z","sparkles":"M12 2l2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z","image":"M3 4h18v16H3z M8 8h.01 M3 17l5-5 4 4 3-3 6 5","mail":"M3 5h18v14H3z M3 6l9 7 9-7","phone":"M6 3h4l2 5-3 2c1 3 3 5 6 6l2-3 4 2v4c0 1-1 2-2 2C10 21 3 14 3 6c0-2 1-3 3-3z","whatsapp":"M3 12a9 9 0 1 1 4 7.5L3 21l1.5-4A9 9 0 0 1 3 12z M8 7c-2 0-2 3 0 6s5 5 7 4l2-2-3-2-1 1c-2-1-3-2-4-4l1-1-2-2z","receipt":"M5 3h14v18l-3-2-4 2-4-2-3 2z M8 8h8m-8 4h8m-8 4h5","user":"M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M4 21v-2a8 8 0 0 1 16 0v2","users":"M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M2 21v-2a7 7 0 0 1 14 0v2m2-17a4 4 0 0 1 0 7m1 3a6 6 0 0 1 3 7","info":"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 11v6m0-10h.01","tag":"M3 3h8l10 10-8 8L3 11z M7 7h.01","help":"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M9 9a3 3 0 0 1 6 0c0 2-3 2-3 5m0 3h.01","more":"M5 12h.01m7 0h.01m7 0h.01","grid":"M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z","box":"M3 7l9-4 9 4v13H3z M3 7l9 4 9-4m-9 4v9","globe":"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M3 12h18M12 3c5 5 5 13 0 18-5-5-5-13 0-18","up":"M12 20V4m-6 6 6-6 6 6","refresh":"M20 7v5h-5M4 17v-5h5M6 6a8 8 0 0 1 13 3M18 18a8 8 0 0 1-13-3","lock":"M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3"};
 Object.assign(paths,{
  fitness:'M2 10v4m3-7v10c0 1 1 2 2 2s2-1 2-2V7c0-1-1-2-2-2S5 6 5 7zm4 5h6m0-5v10c0 1 1 2 2 2s2-1 2-2V7c0-1-1-2-2-2s-2 1-2 2zm7 3v4M2 12h3m14 0h3',
  spa:'M12 20c-5-1-9-5-9-11 4 0 7 2 9 6 2-4 5-6 9-6 0 6-4 10-9 11zm-4-8c0-3 2-6 4-8 2 2 4 5 4 8',
  beauty:'M8 14V7l5-4 3 2v9m-8-4h8M7 14h10v7H7z',
  recreation:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M5.6 5.6l12.8 12.8M5.6 18.4 18.4 5.6M3 12a9 9 0 0 0 9-9m0 18a9 9 0 0 1 9-9',
  shopping:'M5 8h14l2 13H3z M8 9V7a4 4 0 0 1 8 0v2'
 });
 const routes={'/':'home','/rooms.html':'bed','/book.html':'calendar','/dining.html':'dining','/experiences.html':'compass','/events.html':'calendar','/services.html':'sparkles','/gallery.html':'image','/contact.html':'mail','/support.html':'help','/stay.html':'user','/receipts.html':'receipt','/about.html':'info','/offers.html':'tag','#top':'up'};
 const svg=name=>{const s=document.createElementNS('http://www.w3.org/2000/svg','svg');for(const [k,v] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false',class:'hotel-ui-icon'}))s.setAttribute(k,v);const p=document.createElementNS('http://www.w3.org/2000/svg','path');p.setAttribute('d',paths[name]);s.append(p);return s;};
 window.HotelGuestIcons=Object.freeze({create:name=>Object.hasOwn(paths,name)?svg(name):null});
 function routeKey(href){if(!href)return null;if(href==='#top')return href;return href.startsWith('/')?href.split(/[?#]/)[0]:null;}
 function decorate(el,name){if(!name||el.querySelector('.hotel-ui-icon'))return;const old=el.querySelector('.hotel-route-icon');if(old)old.replaceChildren(svg(name));else el.prepend(svg(name));el.classList.add('hotel-icon-link');}
 function contactActions(profile){
  const p=profile||{email:'samuelirenikase@gmail.com',phone:'+2348067050658'};
  const who=profile?'Hotel':'Worthkind';
  const phone=typeof p.phone==='string'?p.phone.replace(/[^+0-9]/g,''):'';
  const email=typeof p.email==='string'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)?p.email:'';
  const result=[];
  if(/^\+[1-9][0-9]{6,14}$/.test(phone))result.push(['whatsapp','https://wa.me/'+phone.slice(1),'Message '+who+' on WhatsApp']);
  if(email)result.push(['mail','mailto:'+email,'Email '+who]);
  if(/^\+?[0-9]{7,15}$/.test(phone))result.push(['phone','tel:'+phone,'Call '+who]);
  return result;
 }
 function group(compact=false){const n=document.createElement('div');n.className='hotel-contact-icons'+(compact?' hotel-contact-compact':'');n.setAttribute('role','group');n.setAttribute('aria-label','Contact');return n;}
 function fill(n,profile,compact=false){n.replaceChildren();for(const [icon,href,label] of contactActions(profile)){if(compact&&icon==='phone')continue;const a=document.createElement('a');a.href=href;a.title=label;a.setAttribute('aria-label',label);a.append(svg(icon));n.append(a);}n.hidden=!n.children.length;}
 function ready(){
  const header=document.querySelector('#publicView .site-header,body[data-guest-layout] .masthead');if(!header)return;
  const nav=header.querySelector('.nav'),groups=[];
  if(nav){const top=group(true),theme=nav.querySelector('.hotel-theme-picker');if(theme)theme.before(top);else nav.append(top);groups.push([top,true]);}
  for(const footer of document.querySelectorAll('#publicView footer,body[data-guest-layout] footer')){const n=group();(footer.querySelector('.footer-main>div:first-child,.foot-grid>div:first-child')||footer).append(n);groups.push([n,false]);}
  function update(){const profile=window.HotelPropertyUI?.current||null;for(const [n,compact] of groups)fill(n,profile,compact);for(const node of document.querySelectorAll('[data-property-contact]')){node.replaceChildren();if(profile?.address){const p=document.createElement('p');p.textContent=profile.address;node.append(p);}const n=group();fill(n,profile);node.append(n);}}
  window.addEventListener('hotel:property-updated',update);window.addEventListener('hotel:property-unavailable',update);update();
  for(const el of document.querySelectorAll('.nav-links a,.navlinks a,.hotel-tablet-amenities,.hotel-drawer-link,.hotel-bottom-link,footer a,.home-explore-links a,.guest-hero-actions a,.stay-quick-links a,main a.button[href],main a.btn[href]')){if(el.classList.contains('brand')||el.closest('.hotel-contact-icons'))continue;decorate(el,el.classList.contains('hotel-more')?'more':routes[routeKey(el.getAttribute('href'))]);}
  for(const link of document.querySelectorAll('.amenity-links a[data-amenity-icon]'))decorate(link,link.dataset.amenityIcon);
  const summary=document.querySelector('.receipt-help summary');if(summary)decorate(summary,'info');
  const fieldIcons={arrival:'calendar',departure:'calendar',guests:'users'};
  for(const label of document.querySelectorAll('#availabilityForm label[for]')){const name=fieldIcons[label.htmlFor];if(name){const icon=svg(name);icon.classList.add('hotel-field-icon');label.prepend(icon);}}
  const homeFields=[...document.querySelectorAll('#publicView .bookbar .bookfield>span')];homeFields.forEach((field,index)=>{field.setAttribute('aria-hidden','true');field.replaceChildren(svg(index===2?'users':'calendar'));});
  const actionIcons={recoverButton:'receipt',payButton:'lock',checkoutReadinessRetry:'refresh',refreshPublicProfile:'refresh'};
  for(const [key,name] of Object.entries(actionIcons)){const el=document.getElementById(key);if(el&&Object.hasOwn(paths,name))decorate(el,name);}

 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ready,{once:true});else ready();
})();
