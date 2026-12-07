'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const form = $('heroBooking');
  const arrival = $('checkIn');
  const departure = $('checkOut');
  const guests = $('guestCount');
  const status = $('toast');
  const hamburger = $('mobileToggle');
  const menu = $('mobileMenu');

  // Calendar dates, rather than elapsed milliseconds, preserve the date
  // selected by the guest. Published hotel-local dates take precedence.
  function formatDate(date) {
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
  }
  function plusDays(date, days) {
    const next = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + days, 12));
    return formatDate(next);
  }
  function parseDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const date = new Date(value + 'T12:00:00Z');
    return Number.isFinite(date.getTime()) && formatDate(date) === value ? date : null;
  }
  function today() { return window.HotelPropertyUI?.today() || formatDate(new Date()); }
  function message(text) {
    if (!status) return;
    status.textContent = text;
    status.hidden = !text;
  }
  function updateDates() {
    const now = parseDate(today());
    arrival.min = today();
    const start = parseDate(arrival.value);
    departure.min = plusDays(start && arrival.value >= arrival.min ? start : now, 1);
    if (start && arrival.value >= arrival.min && departure.value && departure.value < departure.min) {
      departure.value = departure.min;
    }
  }
  if (form && arrival && departure && guests) {
    const now = parseDate(today());
    const autoArrival=!arrival.value,autoDeparture=!departure.value;
    if (autoArrival) arrival.value = plusDays(now, 1);
    if (autoDeparture) departure.value = plusDays(now, 3);
    const initialArrival=arrival.value,initialDeparture=departure.value;
    let edited=false;
    window.addEventListener('hotel:property-updated',()=>{
      const local=parseDate(today());
      if(!edited&&autoArrival&&arrival.value===initialArrival)arrival.value=plusDays(local,1);
      if(!edited&&autoDeparture&&departure.value===initialDeparture)departure.value=plusDays(local,3);
      updateDates();
    });
    window.addEventListener('hotel:property-unavailable',updateDates);
    updateDates();
    arrival.addEventListener('change', () => { edited=true;message(''); updateDates(); });
    departure.addEventListener('change', () => {edited=true;message('');});
    guests.addEventListener('change', () => message(''));
    form.addEventListener('submit', event => {
      event.preventDefault();
      // Recheck today at submission so an overnight open page cannot forward
      // a stale arrival date. Never allocate a room or quote a price here.
      const start = arrival.value, end = departure.value;
      const count = Number(guests.value);
      if (!parseDate(start) || !parseDate(end) || start < today() || end <= start) {
        message('Please select valid check-in and check-out dates.');
        (start < today() || !parseDate(start) ? arrival : departure).focus();
        return;
      }
      if ((Date.parse(end+'T00:00:00Z')-Date.parse(start+'T00:00:00Z'))/86400000>30) {message('Choose a stay of up to 30 nights. Contact the hotel for a longer stay.');departure.focus();return;}
      if (!Number.isInteger(count) || count < 1 || count > 8) {
        message('Please choose a valid number of guests.');
        guests.focus();
        return;
      }
      message('');
      location.assign('/book.html?' + new URLSearchParams({ checkIn: start, checkOut: end, guests: String(count) }));
    });
    window.addEventListener('pageshow', updateDates);
  }
  // The shared site shell captures this button when its drawer is available.
  // This fallback remains a real navigation menu if that script fails to load.
  if (hamburger && menu) {
    hamburger.addEventListener('click', () => {
      menu.hidden = !menu.hidden;
      hamburger.setAttribute('aria-expanded', String(!menu.hidden));
    });
    menu.addEventListener('click', event => {
      if (!event.target.closest('a[href]')) return;
      menu.hidden = true;
      hamburger.setAttribute('aria-expanded', 'false');
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !menu.hidden) {
        menu.hidden = true;
        hamburger.setAttribute('aria-expanded', 'false');
        hamburger.focus();
      }
    });
  }
})();
