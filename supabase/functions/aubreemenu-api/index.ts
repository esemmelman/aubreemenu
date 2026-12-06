const headers = {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Content-Type':'application/json','Cache-Control':'no-store'};
const encoder = new TextEncoder();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const menusTable = 'aubreemenu_menus_v1';
const sessionsTable = 'aubreemenu_admin_sessions_v1';
const tokenFormat = /^[0-9a-f]{64}$/;
class DatabaseError extends Error {
 constructor(readonly code: string | undefined) { super('Database request failed'); }
}
const hex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer), b=>b.toString(16).padStart(2,'0')).join('');
const digest = async (value: string) => hex(await crypto.subtle.digest('SHA-256',encoder.encode(value)));
const randomHex = () => hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
async function hashPasscode(passcode: string, salt: string) {
 const material=await crypto.subtle.importKey('raw',encoder.encode(passcode),'PBKDF2',false,['deriveBits']);
 return hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:encoder.encode(salt),iterations:210000,hash:'SHA-256'},material,256));
}
async function db(path: string, method='GET', body?: unknown) {
 const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
 const response=await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/${path}`,{method,headers:{apikey:key,Authorization:`Bearer ${key}`,'Content-Type':'application/json',Prefer:'return=representation'},body:body===undefined?undefined:JSON.stringify(body)});
 if(!response.ok) {
  const error=await response.json().catch(()=>null);
  throw new DatabaseError(error?.code);
 }
 return response.status===204?null:await response.json();
}
Deno.serve(async req=>{
 const reply=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers});
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 try{
  const raw=await req.text();if(raw.length>48000)return reply({error:'Request too large'},413);
  let body;try{body=JSON.parse(raw)}catch{return reply({error:'Invalid request'},400)}
  if(!body || typeof body!=='object')return reply({error:'Invalid request'},400);
  const {action}=body;
  if(action==='list')return reply(await db('aubreemenu_items_v1?select=id,subject,name,url&order=name.asc'));
  if(action==='listMenus'){
   return reply(await db(`${menusTable}?select=id,name,items:aubreemenu_items_v1(id,name,url)&parent_menu_id=is.null&order=sort_order.asc.nullslast,position.asc&items.order=sort_order.asc.nullslast,name.asc,id.asc`));
  }
  if(action==='listMenuTree'){
   return reply(await db(`${menusTable}?select=id,name,parentId:parent_menu_id,sortOrder:sort_order,items:aubreemenu_items_v1(id,name,url,sortOrder:sort_order)&order=sort_order.asc.nullslast,position.asc&items.order=sort_order.asc.nullslast,name.asc,id.asc`));
  }
  if(!['login','resume','add','update','delete','changePasscode','addMenu','renameMenu','deleteMenu','reorder'].includes(action))return reply({error:'Unknown action'},400);
  const useSession=action!=='login'&&(action==='resume'||body.sessionToken!==undefined);
  let sessionHash: string | null=null;
  let rateKey: string | undefined;
  if(useSession){
   if(typeof body.sessionToken!=='string'||!tokenFormat.test(body.sessionToken)){
    return reply({error:'Admin session expired. Enter your passcode again.'},401);
   }
   sessionHash=await digest(body.sessionToken);
  }else{
   if(typeof body.passcode!=='string'||!body.passcode||body.passcode.length>100)return reply({error:'Admin passcode required'},401);
   const ip=req.headers.get('x-forwarded-for')?.split(',')[0].trim()||'unknown';
   rateKey=await digest(`aubreemenu:${ip}`);
   if(!await db('rpc/aubreemenu_check_rate_v1','POST',{p_key:rateKey}))return reply({error:'Too many attempts. Please wait 15 minutes.'},429);
  }
  const [config]=await db('aubreemenu_admin_v1?id=eq.1&select=salt,hash');
  if(!config)throw Error('Admin is not configured');
  if(sessionHash){
   const [session]=await db(`${sessionsTable}?token_hash=eq.${sessionHash}&select=credential_salt,expires_at`);
   if(!session||session.credential_salt!==config.salt||!(Date.parse(session.expires_at)>Date.now())){
    return reply({error:'Admin session expired. Enter your passcode again.'},401);
   }
  }else{
   const hash=await hashPasscode(body.passcode,config.salt);
   let difference=hash.length^config.hash.length;for(let i=0;i<hash.length;i++)difference|=hash.charCodeAt(i)^config.hash.charCodeAt(i);
   if(difference)return reply({error:'Incorrect passcode.'},401);
   await db(`aubreemenu_attempts_v1?key=eq.${rateKey}`,'DELETE');
  }
  if(action==='login'){
   const sessionToken=randomHex();
   await db(`${sessionsTable}?expires_at=lt.now`,'DELETE');
   await db(sessionsTable,'POST',{token_hash:await digest(sessionToken),credential_salt:config.salt});
   return reply({ok:true,sessionToken});
  }
  if(action==='resume')return reply({ok:true});
  if(action==='reorder'){
   const {menuId,ids}=body;
   if((menuId!==null&&(typeof menuId!=='string'||!uuid.test(menuId)))
      ||!Array.isArray(ids)||ids.length<2||ids.length>1000
      ||ids.some(id=>typeof id!=='string'||!uuid.test(id))){
    return reply({error:'Invalid menu order.'},400);
   }
   const saved=await db('rpc/aubreemenu_reorder_v1','POST',{p_menu_id:menuId,p_ids:ids});
   return saved?reply({ok:true}):reply({error:'The menu contents changed. Reload the page and try again.'},409);
  }
  if(action==='changePasscode'){
   const {newPasscode}=body;
   if(typeof newPasscode!=='string'||!newPasscode.trim()||newPasscode.length>100)return reply({error:'Enter a new passcode of 1 to 100 characters.'},400);
   if(await hashPasscode(newPasscode,config.salt)===config.hash)return reply({error:'Enter a different new passcode.'},400);
   const salt=randomHex();
   const newHash=await hashPasscode(newPasscode,salt);
   const changed=await db('rpc/aubreemenu_rotate_passcode_v1','POST',{
    p_old_hash:config.hash,p_salt:salt,p_hash:newHash,p_session_hash:sessionHash
   });
   return changed?reply({ok:true}):reply({error:'The passcode changed. Use the current passcode and try again.'},409);
  }
  if(action!=='add'&&action!=='addMenu'&&(typeof body.id!=='string'||!uuid.test(body.id)))return reply({error:'Invalid selection.'},400);
  if(action==='deleteMenu'){
   const rows=await db(`${menusTable}?id=eq.${body.id}`,'DELETE');
   return rows.length?reply({ok:true}):reply({error:'Menu no longer exists. Refresh the menus.'},404);
  }
  const name=typeof body.name==='string'?body.name.trim():'';
  if(action==='addMenu'||action==='renameMenu'){
   if(!name||name.length>160)return reply({error:'Enter a menu name of 1 to 160 characters.'},400);
   const parentId=body.parentId??null;
   if(action==='addMenu'&&parentId!==null&&(typeof parentId!=='string'||!uuid.test(parentId)))return reply({error:'Invalid parent menu.'},400);
   const rows=action==='addMenu'
    ?await db(menusTable,'POST',{name,parent_menu_id:parentId})
    :await db(`${menusTable}?id=eq.${body.id}`,'PATCH',{name});
   return rows.length?reply(rows[0]):reply({error:'Menu no longer exists. Refresh the menus.'},404);
  }
  if(action==='delete'){const rows=await db(`aubreemenu_items_v1?id=eq.${body.id}`,'DELETE');return rows.length?reply({ok:true}):reply({error:'Item no longer exists. Refresh the menus.'},404)}
  const url=typeof body.url==='string'?body.url.trim():'';
  let validUrl=false;try{validUrl=['http:','https:'].includes(new URL(url).protocol)&&! /\s/.test(url)}catch{}
  if(!name||name.length>160||!validUrl||url.length>2048)return reply({error:'Enter a name and a valid http:// or https:// URL.'},400);
  let subject=body.subject;
  if(body.menuId!==undefined){
   if(typeof body.menuId!=='string'||!uuid.test(body.menuId))return reply({error:'Invalid menu.'},400);
   const [menu]=await db(`${menusTable}?id=eq.${body.menuId}&select=name`);
   subject=menu?.name;
  }
  if(typeof subject!=='string'||!subject||subject.length>160)return reply({error:'Select an existing menu.'},400);
  const row={subject,name,url};
  const rows=await db(action==='add'?'aubreemenu_items_v1':`aubreemenu_items_v1?id=eq.${body.id}`,action==='add'?'POST':'PATCH',row);
  return rows.length?reply(rows[0]):reply({error:'Item no longer exists. Refresh the menus.'},404);
 }catch(error){
  if(error instanceof DatabaseError&&error.code==='23505')return reply({error:'That menu name is already in use.'},409);
  if(error instanceof DatabaseError&&error.code==='23503')return reply({error:'The menu changed. Refresh the menus and try again.'},409);
  console.error(error instanceof Error?error.message:'Request failed');
  return reply({error:'Unable to complete the request. Please try again.'},500);
 }
});
