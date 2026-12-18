import { api, db, EndpointError } from 'sdk';
import { desc, eq, and } from 'sdk/db';
import { musicItems, musicPlaylists } from '../schema.js';
import { requireUser } from '../lib/auth.js';
import { loadSnapshot, saveSnapshot } from '../lib/versioned.js';
import { STORAGE_CHANNEL_ID, MUSIC_MAX_FILE_BYTES } from '../lib/config.js';

const PAGE_SIZE = 20;
const CHUNK_BYTES = 1024 * 1024;
const BASE64='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function normalizeBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (Array.isArray(value)) return Uint8Array.from(value);
  if (typeof value === 'string') {
    const raw=value.replace(/^data:[^,]+;base64,/,'').replace(/[^A-Za-z0-9+/=]/g,'');
    const out=[];let buffer=0,bits=0;
    for(const ch of raw){if(ch==='=')break;const n=BASE64.indexOf(ch);if(n<0)continue;buffer=(buffer<<6)|n;bits+=6;if(bits>=8){bits-=8;out.push((buffer>>bits)&255)}}
    return Uint8Array.from(out);
  }
  if (value?.data !== undefined) return normalizeBytes(value.data);
  if (value?.bytes !== undefined) return normalizeBytes(value.bytes);
  if (value?.content !== undefined) return normalizeBytes(value.content);
  if (value?.buffer instanceof ArrayBuffer) return new Uint8Array(value.buffer);
  throw new TypeError('Telegram returned an unsupported audio byte format');
}
function toBase64(bytes) {
  let out='';
  for(let i=0;i<bytes.length;i+=3){
    const a=bytes[i],hb=i+1<bytes.length,hc=i+2<bytes.length,b=hb?bytes[i+1]:0,c=hc?bytes[i+2]:0;
    out+=BASE64[a>>2]+BASE64[((a&3)<<4)|(b>>4)]+(hb?BASE64[((b&15)<<2)|(c>>6)]:'=')+(hc?BASE64[c&63]:'=');
  }
  return out;
}
function errorInfo(error, fallback) {
  return { code:String(error?.code||error?.error_code||'TELEGRAM_FILE_READ_FAILED').slice(0,80),
    message:String(error?.description||error?.message||error||fallback).slice(0,240) };
}

export default async function(input,ctx){
  const userId = await requireUser(ctx);

  if(input?.action==='playlists'){
    const snapshot=await loadSnapshot(musicPlaylists,userId);
    return {playlists:Array.isArray(snapshot.data)?snapshot.data:[],revision:snapshot.revision};
  }
  if(input?.action==='savePlaylists'){
    if(!Array.isArray(input.playlists)||input.playlists.length>100||!Number.isSafeInteger(input.revision)||input.revision<0)throw new EndpointError('Invalid playlist data.');
    const playlists=input.playlists.map(p=>{
      if(!p||typeof p.id!=='string'||p.id.length>80||typeof p.name!=='string'||!p.name.trim()||p.name.length>80||!Array.isArray(p.trackIds)||p.trackIds.length>500)throw new EndpointError('A playlist has invalid details.');
      const ids=[...new Set(p.trackIds.map(Number))];
      if(ids.some(id=>!Number.isSafeInteger(id)||id<=0))throw new EndpointError('A playlist contains an invalid track.');
      return {id:p.id,name:p.name.trim(),trackIds:ids,createdAt:Number.isSafeInteger(p.createdAt)?p.createdAt:Date.now(),
        // Music Pro fields (all optional; older clients simply omit them and old rows load unchanged)
        updatedAt:Number.isSafeInteger(p.updatedAt)?p.updatedAt:undefined,
        description:typeof p.description==='string'?p.description.slice(0,300):'',
        pinned:p.pinned===true,
        color:Number.isFinite(p.color)?p.color:undefined,
        hasCover:p.hasCover===true};
    });
    const allIds=[...new Set(playlists.flatMap(p=>p.trackIds))];
    if(allIds.length){
      const owned=await db.select({id:musicItems.id}).from(musicItems).where(and(eq(musicItems.userId,userId),eq(musicItems.channelId,STORAGE_CHANNEL_ID))).all();
      const allowed=new Set(owned.map(row=>Number(row.id)));
      if(allIds.some(id=>!allowed.has(id)))throw new EndpointError('A playlist references a song outside your private Music library.');
    }
    const result=await saveSnapshot(musicPlaylists,userId,playlists,input.revision);
    return {...result,count:playlists.length};
  }
  if(input?.action==='chunk'){
    const trackId=Number(input.trackId),offset=Number(input.offset);
    if(!Number.isSafeInteger(trackId)||trackId<=0||!Number.isSafeInteger(offset)||offset<0)throw new EndpointError('Invalid audio chunk request.');
    const row=await db.select().from(musicItems).where(and(eq(musicItems.id,trackId),eq(musicItems.userId,userId),eq(musicItems.channelId,STORAGE_CHANNEL_ID))).get();
    if(!row)return {error:{code:'TRACK_NOT_FOUND',message:'This track is not in your Music library.'}};
    try{
      const bytes=normalizeBytes(await api.getFileContent(row.fileId));
      if(!bytes.length)return {error:{code:'EMPTY_AUDIO_FILE',message:'Telegram returned an empty audio file.'}};
      if(bytes.length>MUSIC_MAX_FILE_BYTES)return {error:{code:'TRACK_TOO_LARGE',message:'This audio file exceeds the 8 MB Music limit.'}};
      if(offset>=bytes.length)return {error:{code:'INVALID_CHUNK_OFFSET',message:'Requested audio chunk is outside the file.'}};
      const end=Math.min(bytes.length,offset+CHUNK_BYTES),chunk=bytes.subarray(offset,end);
      return {ok:true,trackId,totalBytes:bytes.length,offset,nextOffset:end<bytes.length?end:null,mimeType:row.mimeType||'audio/mpeg',chunkBase64:toBase64(chunk)};
    }catch(error){
      const info=errorInfo(error,'Could not read audio from Telegram');
      console.error('Music chunk read failed', {trackId,rowId:row.id,code:info.code,message:info.message});
      return {error:{code:info.code,message:info.message,stage:'telegram_file_download'}};
    }
  }
  let rows;
  try{
    rows=await db.select().from(musicItems)
      .where(and(eq(musicItems.channelId,STORAGE_CHANNEL_ID),eq(musicItems.userId,userId)))
      .orderBy(desc(musicItems.createdAt),desc(musicItems.id))
      .limit(PAGE_SIZE).offset(Number.isSafeInteger(input?.offset)&&input.offset>=0?Math.min(input.offset,100000):0).all();
  }catch(error){
    const info=errorInfo(error,'Could not read the Music database');
    console.error('Music database query failed',info);
    return {items:[],nextOffset:null,diagnostic:{code:'MUSIC_DATABASE_READ_FAILED',...info,stage:'database_query'}};
  }
  let storage={status:'not_checked',isAdmin:false,error:null};
  try{
    const bot=await api.getMe();
    const member=await api.getChatMember({chat_id:STORAGE_CHANNEL_ID,user_id:bot.id});
    storage={status:String(member?.status||'unknown'),isAdmin:member?.status==='administrator'||member?.status==='creator',error:null};
  }catch(error){
    const info=errorInfo(error,'Could not inspect the Telegram storage channel');
    storage={status:'check_failed',isAdmin:false,error:info.message};
  }
  const items=rows.map(row=>({id:row.id,title:row.title||row.fileName||'Untitled track',artist:row.artist||'',duration:row.duration||0,mimeType:row.mimeType||'audio/mpeg',fileName:row.fileName||'',fileSize:row.fileSize||0,date:row.createdAt}));
  return {items,count:items.length,indexedCount:rows.length,nextOffset:rows.length===PAGE_SIZE?((Number(input?.offset)||0)+rows.length):null,storage,
    diagnostic:{code:'MUSIC_LIBRARY_READY',stage:'database_query',indexedTracks:items.length,storageStatus:storage.status,storageAdmin:storage.isAdmin,storageError:storage.error}};
}
