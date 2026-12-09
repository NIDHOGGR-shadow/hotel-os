'use strict';
// Product images are public; write permission is enforced by Supabase Storage RLS and the
// property-scoped hotel_set_catalog_image RPC, never by client-side role checks alone.
(()=>{
  const MIME_EXT={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'};
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const pathPattern=/^[0-9a-f-]{36}\/(?:room-types|menu-items)\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(?:jpg|jpeg|png|webp)$/i;
  function url(path){
    if(!config?.supabaseUrl||!config?.propertyId||typeof path!=='string'||!pathPattern.test(path)||
       !path.startsWith(config.propertyId+'/'))return null;
    return config.supabaseUrl+'/storage/v1/object/public/hotel-media/'+path.split('/').map(encodeURIComponent).join('/');
  }
  const uploadLimit=5*1024*1024, sourceLimit=25*1024*1024;
  async function checkSource(file,maxBytes){
    if(!(file instanceof File)||!MIME_EXT[file.type])throw Error('Select a JPG, PNG or WebP image.');
    if(file.size===0||file.size>maxBytes)throw Error(maxBytes===uploadLimit?'Image must be smaller than 5 MB.':'Select an image smaller than 25 MB.');
    // Check file magic bytes, not only the browser-supplied MIME type or extension.
    const b=new Uint8Array(await file.slice(0,12).arrayBuffer());
    const isJpeg=b[0]===0xff&&b[1]===0xd8&&b[2]===0xff;
    const isPng=b[0]===0x89&&b[1]===0x50&&b[2]===0x4e&&b[3]===0x47&&b[4]===0x0d&&b[5]===0x0a;
    const isWebp=b[0]===0x52&&b[1]===0x49&&b[2]===0x46&&b[3]===0x46&&b[8]===0x57&&b[9]===0x45&&b[10]===0x42&&b[11]===0x50;
    if(!((file.type==='image/jpeg'&&isJpeg)||(file.type==='image/png'&&isPng)||(file.type==='image/webp'&&isWebp))){
      throw Error('The selected file is not a valid image of that type.');
    }
    return MIME_EXT[file.type];
  }
  const checkImage=file=>checkSource(file,uploadLimit);
  // Only high-resolution uploads above the storage limit are resized. Retain small
  // originals, including transparent logos. Nothing is uploaded until authorization
  // and file magic have been checked again.
  async function prepareImage(file){
    await checkSource(file,sourceLimit);
    if(file.size<=uploadLimit)return {file,ext:await checkImage(file)};
    if(typeof createImageBitmap!=='function')throw Error('This browser cannot resize the photo. Select a smaller image.');
    let bitmap;
    try{
      bitmap=await createImageBitmap(file);
      if(!bitmap.width||!bitmap.height||bitmap.width*bitmap.height>50000000)throw Error('Photo dimensions are too large. Select a smaller image.');
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{alpha:true});
      if(!ctx)throw Error('Image resizing is unavailable.');
      for(const edge of [2400,1800,1400]){
        const scale=Math.min(1,edge/Math.max(bitmap.width,bitmap.height));
        canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
        ctx.clearRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
        for(const quality of [0.9,0.8,0.7]){
          const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',quality));
          if(!blob||!MIME_EXT[blob.type]||blob.size>uploadLimit||blob.size===0)continue;
          const prepared=new File([blob],'hotel-photo.'+MIME_EXT[blob.type],{type:blob.type});
          const ext=await checkImage(prepared);
          return {file:prepared,ext};
        }
      }
      throw Error('Photo could not be resized below 5 MB. Select a smaller image.');
    }catch(error){if(error?.message&&/^(Photo |Image resizing)/.test(error.message))throw error;throw Error('Could not read or resize this image. Select a valid smaller photo.');}
    finally{bitmap?.close();}
  }
  async function upload(file,kind,itemId,gallery=false,caption=''){
    if(!file)return null;
    if(!session||!['owner','manager'].includes(currentRole))throw Error('Only an owner or manager can upload catalog photos.');
    if(!['room-types','menu-items'].includes(kind)||!uuid.test(itemId)||!uuid.test(config?.propertyId||''))throw Error('Invalid image destination.');
    const scope=staffScope();
    const ready=await prepareImage(file);
    if(!staffCurrent(scope)||!['owner','manager'].includes(scope.role))throw Error('Staff session changed. Sign in again.');
    const token=await withToken();
    if(!staffCurrent(scope))throw Error('Staff session changed. Sign in again.');
    const path=scope.property+'/'+kind+'/'+itemId+'/'+crypto.randomUUID()+'.'+ready.ext;
    const response=await fetch(config.supabaseUrl+'/storage/v1/object/hotel-media/'+path,{
      method:'POST',headers:{
        apikey:config.anonKey,Authorization:'Bearer '+token,
        'Content-Type':ready.file.type,'cache-control':'3600','x-upsert':'false'
      },body:ready.file,signal:AbortSignal.timeout(30000)
    });
    if(!response.ok){
      if(response.status===403||response.status===401)throw Error('Photo upload was refused. Check your staff access and try again.');
      throw Error('Could not upload the photo. Please try again.');
    }
    if(!staffCurrent(scope))throw Error('Staff session changed before the photo could be assigned.');
    if(gallery){const result=await operations('manage_catalog_photo',{p_property:scope.property,p_kind:kind,p_entity:itemId,p_action:'add',p_path:path,p_caption:caption});if(!uuid.test(result?.data||''))throw Error('Photo was uploaded, but gallery assignment was not confirmed. Reload before retrying.');}
    else await operations('set_catalog_image',{p_property:scope.property,p_kind:kind,p_entity:itemId,p_path:path});
    if(!staffCurrent(scope))throw Error('Staff session changed after upload. Reload the saved records.');
    return url(path);
  }
  window.HotelMedia=Object.freeze({upload,url,checkImage,prepareImage});
})();
