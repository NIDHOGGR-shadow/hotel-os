'use strict';
(()=>{
 const key='hotel-os-staff-appearance';
 const choices=['system','light','dark'];
 let choice='system';try{const saved=localStorage.getItem(key);if(choices.includes(saved))choice=saved;}catch{}
 const media=window.matchMedia('(prefers-color-scheme: dark)');
 function apply(){document.documentElement.dataset.staffTheme=choice==='system'?(media.matches?'dark':'light'):choice;}
 apply();media.addEventListener('change',()=>{if(choice==='system')apply();});
 function ready(){
  const select=document.getElementById('staffAppearance');if(!select)return;
  select.value=choice;
  select.addEventListener('change',()=>{if(!choices.includes(select.value))return;choice=select.value;try{localStorage.setItem(key,choice);}catch{}apply();});
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ready,{once:true});else ready();
})();
