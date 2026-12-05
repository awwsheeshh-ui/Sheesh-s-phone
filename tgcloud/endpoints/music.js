import { api, db, EndpointError } from 'sdk';
import { desc, eq, and } from 'sdk/db';
import { musicItems } from '../schema.js';
import { STORAGE_CHANNEL_ID, MUSIC_MAX_FILE_BYTES } from '../lib/config.js';

const BASE64='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function toBase64(bytes){let out='';for(let i=0;i<bytes.length;i+=3){const a=bytes[i],hb=i+1<bytes.length,hc=i+2<bytes.length,b=hb?bytes[i+1]:0,c=hc?bytes[i+2]:0;out+=BASE64[a>>2]+BASE64[((a&3)<<4)|(b>>4)]+(hb?BASE64[((b&15)<<2)|(c>>6)]:'=')+(hc?BASE64[c&63]:'=')}return out}
export default async function(input,ctx){
 const user=ctx?.initData?.user;
 if(!user||!Number.isSafeInteger(user.id)||user.id<=0)throw new EndpointError('Open Shytphone from Telegram to access your Music library.');
 const offset=Number.isSafeInteger(input?.offset)&&input.offset>=0?Math.min(input.offset,100000):0;
 const rows=await db.select().from(musicItems).where(and(eq(musicItems.channelId,STORAGE_CHANNEL_ID),eq(musicItems.userId,user.id))).orderBy(desc(musicItems.createdAt),desc(musicItems.id)).limit(4).offset(offset).all();
 const loaded=await Promise.all(rows.map(async row=>{try{const bytes=await api.getFileContent(row.fileId);if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>MUSIC_MAX_FILE_BYTES)throw new Error('Telegram returned empty, oversized or invalid audio bytes');return {id:row.id,title:row.title||row.fileName||'Untitled track',artist:row.artist||'',duration:row.duration||0,mimeType:row.mimeType||'audio/mpeg',fileName:row.fileName||'',dataUrl:'data:'+(row.mimeType||'audio/mpeg')+';base64,'+toBase64(bytes),date:row.createdAt}}catch(error){console.warn('Music track could not be loaded',row.id,error);return null}}));
 const items=loaded.filter(Boolean);return {items,count:items.length,indexedCount:rows.length,nextOffset:rows.length===4?offset+rows.length:null,failedCount:rows.length-items.length};
}
