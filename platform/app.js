// RailRunner Platform — shipper booking, driver enrollment/load board, SOS, admin.
// Security: SS#/EIN last-4 only. Access rules are enforced in the database (RLS).
const CFG = window.RAILRUNNER_CONFIG || {};
const app = document.getElementById('app');
const nav = document.getElementById('nav');
let sb = null, user = null, profile = null, view = 'home';

const SIZES = ["20'", "40'", "40' High Cube", "45'", "45' High Cube", "53'"];
const STEPS = ['open','assigned','driver_on_way','arriving_yard','arrived_yard','on_train','traveling','arrived_destination_yard','off_train','picked_up','in_route','thirty_min_away','delivered'];
const STEP_LABEL = {open:'Open — waiting for driver',assigned:'Driver assigned',driver_on_way:'Driver is on the way',arriving_yard:'Arriving at rail yard',arrived_yard:'Arrived at yard',on_train:'On train',traveling:'Traveling to next rail yard',arrived_destination_yard:'Arrived at destination yard',off_train:'Off train — ready for final mile',picked_up:'Picked up',in_route:'In route',thirty_min_away:'30 minutes away',delivered:'Delivered',cancelled:'Cancelled'};

function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function money(c){return c==null?'To be confirmed':'$'+(c/100).toLocaleString(undefined,{minimumFractionDigits:2})}
function say(text,ok=true){const m=document.getElementById('msg');m.textContent=text;m.className='msg '+(ok?'ok':'err');window.scrollTo({top:0,behavior:'smooth'})}
function field(label,name,attrs='',req=false){return `<label>${label}${req?' <span class="req">*</span>':''}</label><input name="${name}" ${attrs} ${req?'required':''}>`}
function area(label,name,ph=''){return `<label>${label}</label><textarea name="${name}" placeholder="${esc(ph)}"></textarea>`}
function sel(label,name,opts,req=false){return `<label>${label}${req?' <span class="req">*</span>':''}</label><select name="${name}" ${req?'required':''}>${opts.map(o=>`<option value="${esc(o[0])}">${esc(o[1])}</option>`).join('')}</select>`}
function formData(form){const o={};new FormData(form).forEach((v,k)=>{o[k]=typeof v==='string'?v.trim():v});return o}
function clean(o){Object.keys(o).forEach(k=>{if(o[k]==='')o[k]=null});return o}
// Calls a Supabase Edge Function with the signed-in user's token. Stripe
// actions live in edge functions because the secret key never touches
// the browser or this repo.
async function callFn(name,body){
  const {data} = await sb.auth.getSession();
  const token = data.session?.access_token || CFG.supabaseAnonKey;
  const res = await fetch(`${CFG.supabaseUrl}/functions/v1/${name}`,{method:'POST',
    headers:{'Content-Type':'application/json','Authorization':'Bearer '+token,'apikey':CFG.supabaseAnonKey},
    body:JSON.stringify(body||{})});
  let j={}; try{j=await res.json()}catch(_){}
  if(!res.ok) throw new Error(j.error||('Request failed ('+res.status+')'));
  return j;
}

async function init(){
  if(!CFG.supabaseUrl || !CFG.supabaseAnonKey || CFG.supabaseUrl.includes('YOUR_')){
    app.innerHTML = `<h1>RailRunner Platform</h1><p class="sub">Shipper booking, driver enrollment, SOS rescue, and the owner backend are built. The secure backend connection is being finished — enrollment opens as soon as it is connected.</p>
    <div class="card"><h2>Join the waiting list</h2><p class="sub">Get early access to the 2027 launch.</p>
    <a class="btn" href="https://docs.google.com/forms/d/e/1FAIpQLSdplHXbjpLmO8WCdkA9VMXIoBzhjFSZf4a4hMb4bYxp9IVjWA/viewform">Join as a shipper</a>
    <a class="btn navy" href="https://docs.google.com/forms/d/e/1FAIpQLSf2YpbotkW-PEyWKfWMLvh47rwk2Ms316ldXMYIAbAK0NrUxA/viewform">Join as a driver</a></div>`;
    renderNav(); return;
  }
  sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey);
  const {data} = await sb.auth.getSession();
  user = data.session?.user || null;
  if(user) await loadProfile();
  sb.auth.onAuthStateChange(async (_e,session)=>{user=session?.user||null;profile=null;if(user)await loadProfile();render()});
  render();
}
async function loadProfile(){
  const {data} = await sb.from('profiles').select('*').eq('id',user.id).maybeSingle();
  profile = data || null;
}
function renderNav(){
  const items = [['home','Home'],['quote','Get a rate']];
  if(profile?.role==='shipper') items.push(['shipper','Book a load'],['myloads','My loads'],['plan','Plan & billing']);
  if(profile?.role==='driver') items.push(['board','Load board'],['myloads','My loads'],['sos','SOS'],['pay','My pay'],['plan','Plan & billing'],['credentials','My credentials']);
  if(profile?.role==='admin') items.push(['admin','Backend'],['board','Load board'],['sos','SOS']);
  if(!user) items.push(['login','Log in'],['join','Join']);
  else items.push(['logout','Log out']);
  nav.innerHTML = items.map(([v,l])=>`<button class="${view===v?'on':''}" onclick="go('${v}')">${l}</button>`).join('');
}
window.go = async v=>{
  if(v==='logout'){await sb.auth.signOut();user=null;profile=null;view='home';render();return}
  view=v;render();
};
function render(){
  renderNav();
  if(view==='login') return vLogin();
  if(view==='join') return vJoin();
  if(user && !profile) return vFinishProfile();
  if(view==='quote') return vQuote();
  if(view==='plan') return vPlan();
  if(view==='pay') return vPay();
  if(view==='shipper') return vShipper();
  if(view==='board') return vBoard();
  if(view==='myloads') return vMyLoads();
  if(view==='sos') return vSOS();
  if(view==='credentials') return vCredentials();
  if(view==='admin') return vAdmin();
  return vHome();
}
function vHome(){
  app.innerHTML = `<h1>Freight transportation made simple.</h1>
  <p class="sub">You provide the shipment. We handle the transportation — one all-in price, live tracking both sides can see, and SOS rescue standing behind every load. Launching 2027.</p>
  <div class="grid">
    <div class="card"><h2>Shippers</h2><p class="sub">Enroll your company, save your docks and entry rules, book a load in a few taps.</p>
    <button class="btn" onclick="go('${profile?.role==='shipper'?'shipper':'join'}')">Book a load</button></div>
    <div class="card"><h2>Drivers</h2><p class="sub">Enroll with your credentials, book loads off the board, SOS when you need rescue.</p>
    <button class="btn navy" onclick="go('${profile?.role==='driver'?'board':'join'}')">See loads</button></div>
    <div class="card"><h2>SOS Rescue</h2><p class="sub">Breakdown, out of service, out of time, or fatigued — a certified driver comes and completes the load.</p>
    <button class="btn red" onclick="go('${profile?'sos':'join'}')">● SOS</button></div>
    <div class="card"><h2>Get a rate</h2><p class="sub">One all-in price for your lane — pickup to delivery, everything in.</p>
    <button class="btn navy" onclick="go('quote')">Get my all-in rate</button></div>
  </div>`;
}
function vLogin(){
  app.innerHTML = `<h1>Log in</h1><div class="card" style="max-width:520px">
  <form id="f">${field('Email','email','type="email" autocomplete="email"',true)}
  ${field('Password','password','type="password" autocomplete="current-password"',true)}
  <button class="btn">Log in</button></form>
  <p class="mut">New here? <a href="#" onclick="go('join');return false">Join RailRunner</a></p></div>`;
  document.getElementById('f').onsubmit = async e=>{
    e.preventDefault();const d=formData(e.target);
    const {error} = await sb.auth.signInWithPassword(d);
    if(error) return say(error.message,false);
    say('Welcome back.');view='home';
  };
}
function vJoin(){
  app.innerHTML = `<h1>Join RailRunner</h1><p class="sub">One account. Pick your side — you finish your company or driver enrollment right after.</p>
  <div class="card" style="max-width:560px"><form id="f">
  ${sel('I am a','role',[['shipper','Shipper'],['driver','Driver']],true)}
  ${field('Full name','full_name','autocomplete="name"',true)}
  ${field('Email','email','type="email" autocomplete="email"',true)}
  ${field('Phone','phone','type="tel" autocomplete="tel"')}
  ${field('Password','password','type="password" autocomplete="new-password" minlength="8"',true)}
  <button class="btn">Create my account</button></form></div>`;
  document.getElementById('f').onsubmit = async e=>{
    e.preventDefault();const d=formData(e.target);
    const {data,error} = await sb.auth.signUp({email:d.email,password:d.password});
    if(error) return say(error.message,false);
    if(data.user){
      const {error:e2} = await sb.from('profiles').insert({id:data.user.id,role:d.role,full_name:d.full_name,email:d.email,phone:d.phone});
      if(e2 && !data.session) return say('Account created. Check your email to confirm, then log in to finish enrollment.');
      if(e2) return say(e2.message,false);
    }
    say(data.session?'Account created — finish your enrollment now.':'Account created. Check your email to confirm, then log in.');
    view = d.role==='driver' ? 'credentials' : 'shipper'; render();
  };
}
function vFinishProfile(){
  app.innerHTML = `<h1>Finish your account</h1><div class="card" style="max-width:560px"><form id="f">
  ${sel('I am a','role',[['shipper','Shipper'],['driver','Driver']],true)}
  ${field('Full name','full_name','',true)}${field('Phone','phone','type="tel"')}
  <button class="btn">Continue</button></form></div>`;
  document.getElementById('f').onsubmit = async e=>{
    e.preventDefault();const d=formData(e.target);
    const {error} = await sb.from('profiles').insert({id:user.id,role:d.role,full_name:d.full_name,email:user.email,phone:d.phone});
    if(error) return say(error.message,false);
    await loadProfile();view=d.role==='driver'?'credentials':'shipper';render();
  };
}

/* ---------------- Shipper ---------------- */
async function vShipper(){
  if(profile?.role!=='shipper' && profile?.role!=='admin') return vJoin();
  const [{data:companies},{data:facs}] = await Promise.all([
    sb.from('shippers').select('*').eq('owner_id',user.id),
    sb.from('facilities').select('*').eq('owner_id',user.id).order('created_at')]);
  const facOpts = (facs||[]).map(f=>[f.id,`${f.name} — ${f.city}, ${f.state}`]);
  app.innerHTML = `<h1>Book a load</h1><p class="sub">Pickup, delivery, container, done. One all-in price, live tracking both sides can see.</p>
  ${!companies?.length?`<div class="card"><h2>1. Your company</h2><form id="company">
    <div class="grid"><div>${field('Company legal name','company_name','',true)}${field('DBA (if any)','dba')}
    ${field('EIN last 4 only','ein_last4','inputmode="numeric" maxlength="4" pattern="[0-9]{4}"')}${field('Industry','industry')}</div>
    <div>${field('Address','address')}${field('City','city')}${field('State','state')}${field('ZIP','zip')}</div>
    <div>${field('Contact name','contact_name')}${field('Contact email','contact_email','type="email"')}
    ${field('Contact phone','contact_phone','type="tel"')}${field('Billing email','billing_email','type="email"')}</div></div>
    <button class="btn">Save company</button></form></div>`:''}
  <div class="card"><h2>${companies?.length?'':'2. '}Pickup &amp; delivery locations</h2>
  <p class="sub">Save each location once — docks, entry directions, and rules go straight to the driver.</p>
  ${(facs||[]).map(f=>`<span class="badge">${esc(f.name)} · ${esc(f.city)}, ${esc(f.state)}${f.docks?` · ${f.docks} docks`:''}</span>`).join('')||'<p class="mut">No locations saved yet.</p>'}
  <form id="facility"><div class="grid">
    <div>${field('Location name','name','placeholder="Atlanta warehouse"',true)}
    ${sel('This location is for','kind',[['pickup','Pickup'],['delivery','Delivery'],['both','Pickup & delivery']],true)}
    ${field('Address','address','',true)}${field('City','city','',true)}${field('State','state','',true)}${field('ZIP','zip')}</div>
    <div>${field('Number of docks','docks','type="number" min="0"')}${field('Dock hours','hours','placeholder="Mon–Fri 7am–5pm"')}
    ${sel('Live load/unload or drop','live_or_drop',[['live','Live'],['drop','Drop'],['either','Either']])}
    ${field('Appointment rule','appointment','placeholder="Appointment required / first come"')}
    ${field('On-site contact','contact_name')}${field('Contact phone','contact_phone','type="tel"')}</div>
    <div>${area('Entry directions for drivers','entry_directions','Gate on the south side, check in with security…')}
    ${area('Rules at this location','rules','PPE required, no overnight parking…')}</div>
  </div><button class="btn navy">Save location</button></form></div>
  <div class="card"><h2>Book the load</h2><form id="load"><div class="grid">
    <div>${facOpts.length?sel('Pickup location','pickup_facility_id',facOpts,true):field('Pickup (city, state)','pickup_text','',true)}
    ${facOpts.length?sel('Delivery location','delivery_facility_id',facOpts,true):field('Delivery (city, state)','delivery_text','',true)}
    ${sel('Container size','container_size',SIZES.map(s=>[s,s]),true)}</div>
    <div>${field('What is it?','commodity')}${field('Weight (lbs)','weight_lbs','type="number" min="0"')}
    ${sel('Live or drop','live_or_drop',[['live','Live'],['drop','Drop']],true)}
    ${field('Ready for pickup','ready_at','type="datetime-local"')}</div>
    <div>${field('BOL number','bol')}${field('Container number (if known)','container_number')}
    ${field('Chassis number (if known)','chassis_number')}${field('Seal number (if known)','seal_number')}
    ${field('Receiver email (gets tracking updates)','receiver_email','type="email"')}</div>
  </div><button class="btn">Send load to RailRunner</button></form></div>`;
  const cf=document.getElementById('company');
  if(cf) cf.onsubmit=async e=>{e.preventDefault();const d=clean(formData(e.target));
    const {error}=await sb.from('shippers').insert({owner_id:user.id,...d});
    if(error)return say(error.message,false);say('Company saved.');render()};
  document.getElementById('facility').onsubmit=async e=>{e.preventDefault();const d=clean(formData(e.target));
    if(d.docks)d.docks=+d.docks;
    const {error}=await sb.from('facilities').insert({owner_id:user.id,shipper_id:companies?.[0]?.id||null,...d});
    if(error)return say(error.message,false);say('Location saved — drivers will see the docks, entry directions, and rules.');render()};
  document.getElementById('load').onsubmit=async e=>{e.preventDefault();const d=clean(formData(e.target));
    if(d.weight_lbs)d.weight_lbs=+d.weight_lbs;
    const pf=(facs||[]).find(f=>f.id===d.pickup_facility_id),df=(facs||[]).find(f=>f.id===d.delivery_facility_id);
    if(pf)d.pickup_text=`${pf.name}, ${pf.city}, ${pf.state}`;
    if(df)d.delivery_text=`${df.name}, ${df.city}, ${df.state}`;
    const {data,error}=await sb.from('loads').insert({owner_id:user.id,shipper_id:companies?.[0]?.id||null,...d}).select().single();
    if(error)return say(error.message,false);
    say(`Load booked: ${data.load_number} · Tracking ${data.tracking_number}. RailRunner confirms your all-in price.`);view='myloads';render()};
}

/* ---------------- Driver ---------------- */
async function myDriver(){
  const {data}=await sb.from('drivers').select('*').eq('owner_id',user.id).maybeSingle();
  return data;
}
async function vCredentials(){
  if(profile?.role!=='driver' && profile?.role!=='admin') return vJoin();
  const d = await myDriver();
  const {data:trucks}=await sb.from('trucks').select('*').eq('owner_id',user.id);
  const v=(k)=>esc(d?.[k]??'');
  app.innerHTML=`<h1>Driver enrollment</h1>
  <p class="sub">Basics are required. TWIC, medical card, and the rest can be added later — you can enroll with some info missing.
  Tax ID is <strong>last 4 only</strong> here; the full number is only ever entered in a secure tax portal at payout.</p>
  ${d?`<p><span class="badge gold">Status: ${esc(d.status.replace('_',' '))}</span>
  ${d.sos_certified?'<span class="badge red">SOS Certified</span>':''}</p>`:''}
  ${d?credBanner(d):''}
  <div class="card"><form id="driver"><div class="grid">
    <div><h2>You</h2>
    ${field('Full legal name','legal_name',`value="${v('legal_name')}"`,true)}
    ${field('Home address','address',`value="${v('address')}"`,true)}
    ${field('City','city',`value="${v('city')}"`)}${field('State','state',`value="${v('state')}"`)}${field('ZIP','zip',`value="${v('zip')}"`)}
    ${field('Phone','phone',`type="tel" value="${v('phone')}"`,true)}
    ${field('Email','email',`type="email" value="${v('email')||esc(user.email)}"`,true)}
    ${field('Years of experience','years_experience',`type="number" min="0" value="${v('years_experience')}"`)}
    ${field('Home city','home_city',`value="${v('home_city')}"`)}${field('Home state','home_state',`value="${v('home_state')}"`)}</div>
    <div><h2>Credentials</h2>
    ${field('Driver license number','license_number',`value="${v('license_number')}"`,true)}
    ${field('License state','license_state',`value="${v('license_state')}"`,true)}
    ${field('License class','license_class',`value="${v('license_class')||'A'}"`,true)}
    ${field('License expiration','license_exp',`type="date" value="${v('license_exp')}"`)}
    ${field('TWIC number (can add later)','twic_number',`value="${v('twic_number')}"`)}
    ${field('TWIC expiration','twic_exp',`type="date" value="${v('twic_exp')}"`)}
    ${field('DOT medical card expiration','medical_exp',`type="date" value="${v('medical_exp')}"`)}
    ${field('Endorsements','endorsements',`value="${v('endorsements')}" placeholder="Tanker, Hazmat…"`)}
    ${field('ELD provider','eld_provider',`value="${v('eld_provider')}"`)}</div>
    <div><h2>Authority &amp; insurance</h2>
    ${field('USDOT number','dot_number',`value="${v('dot_number')}"`,true)}
    ${field('MC number','mc_number',`value="${v('mc_number')}"`,true)}
    ${field('BOC-3 agent','boc3_agent',`value="${v('boc3_agent')}"`)}
    ${field('Insurance provider','insurance_provider',`value="${v('insurance_provider')}"`,true)}
    ${field('Insurance policy number','insurance_policy',`value="${v('insurance_policy')}"`)}
    ${field('Insurance type','insurance_type',`value="${v('insurance_type')}" placeholder="Auto liability / cargo"`)}
    ${field('Insurance expiration','insurance_exp',`type="date" value="${v('insurance_exp')}"`)}
    ${sel('Tax ID type','tax_id_type',[['ein','EIN'],['ssn','SS#']],true)}
    ${field('Tax ID last 4 only','tax_id_last4',`inputmode="numeric" maxlength="4" pattern="[0-9]{4}" value="${v('tax_id_last4')}"`,true)}
    ${field('Hours of service remaining (minutes)','hos_remaining_minutes',`type="number" min="0" value="${v('hos_remaining_minutes')}"`)}</div>
  </div><button class="btn">${d?'Save my credentials':'Enroll as a driver'}</button></form></div>
  <div class="card"><h2>My truck</h2>
  ${(trucks||[]).map(t=>`<span class="badge">${esc(t.year||'')} ${esc(t.make)} ${esc(t.model)}${t.miles?` · ${(+t.miles).toLocaleString()} mi`:''} · ${esc(t.status)}</span>`).join('')||'<p class="mut">No truck saved yet.</p>'}
  <form id="truck"><div class="grid">
    <div>${field('Make','make','',true)}${field('Model','model','',true)}${field('Year','year','type="number"')}</div>
    <div>${field('Miles','miles','type="number" min="0"')}${field('Unit number','unit_number')}${field('Plate','plate')}</div>
    <div>${field('Plate state','plate_state')}${field('VIN last 6','vin_last6','maxlength="6"')}</div>
  </div><button class="btn navy">Save truck</button></form></div>
  ${d?`<div class="card"><h2>Get paid — Stripe payouts</h2>
  ${d.stripe_account_id&&d.stripe_payouts_enabled?`<p><span class="badge green">Payouts on</span> <span class="mut">Your Stripe account is connected. Delivered loads release pay to it, and you cash out anytime from My pay — instantly or free on the standard schedule.</span></p>`
    :d.stripe_account_id?`<p><span class="badge gold">Setup started</span> <span class="mut">Stripe still needs a few details before payouts can reach you.</span></p><button class="btn" onclick="stripeOnboard()">Finish Stripe setup</button>`
    :`<p class="sub">RailRunner pays drivers through Stripe. Set up your payout account once — bank details go straight to Stripe, never to RailRunner — then every delivered load's pay can be cashed out anytime.</p><button class="btn" onclick="stripeOnboard()">Set up payouts with Stripe</button>`}
  </div>`:''}`;
  document.getElementById('driver').onsubmit=async e=>{e.preventDefault();const o=clean(formData(e.target));
    ['years_experience','hos_remaining_minutes'].forEach(k=>{if(o[k])o[k]=+o[k]});
    const q=d?sb.from('drivers').update(o).eq('id',d.id):sb.from('drivers').insert({owner_id:user.id,...o});
    const {error}=await q;if(error)return say(error.message,false);
    say(d?'Credentials saved.':'Enrolled. RailRunner verifies your authority and insurance, then you are cleared to book.');render()};
  document.getElementById('truck').onsubmit=async e=>{e.preventDefault();const o=clean(formData(e.target));
    ['year','miles'].forEach(k=>{if(o[k])o[k]=+o[k]});
    const {error}=await sb.from('trucks').insert({owner_id:user.id,driver_id:d?.id||null,...o});
    if(error)return say(error.message,false);say('Truck saved.');render()};
}
async function loadCard(l,{driver=false,pay=null,rate=null,facs={}}={}){
  const pf=facs[l.pickup_facility_id],df=facs[l.delivery_facility_id];
  return `<div class="load"><h3>${esc(l.load_number||'Load')} · ${esc(l.pickup_text)} → ${esc(l.delivery_text)}</h3>
  <span class="badge gold">${esc(STEP_LABEL[l.status]||l.status)}</span>
  <span class="badge">${esc(l.container_size)}</span><span class="badge">${l.live_or_drop==='drop'?'Drop':'Live'}</span>
  ${l.commodity?`<span class="badge">${esc(l.commodity)}</span>`:''}
  <p class="mut">Tracking ${esc(l.tracking_number||'—')} · BOL ${esc(l.bol||'—')} · Container ${esc(l.container_number||'—')} · Chassis ${esc(l.chassis_number||'—')} · Seal ${esc(l.seal_number||'—')}
  ${l.ready_at?`<br>Ready: ${new Date(l.ready_at).toLocaleString()}`:''}
  ${driver?`<br>Driver pay: <strong>${money(pay)}</strong>`:`<br>All-in price: <strong>${money(rate)}</strong>`}
  ${pf?`<br>Pickup: ${esc(pf.address)}, ${esc(pf.city)}, ${esc(pf.state)}${pf.docks?` · ${pf.docks} docks`:''}${pf.entry_directions?`<br>Entry: ${esc(pf.entry_directions)}`:''}${pf.rules?`<br>Rules: ${esc(pf.rules)}`:''}`:''}
  ${df?`<br>Delivery: ${esc(df.address)}, ${esc(df.city)}, ${esc(df.state)}${df.docks?` · ${df.docks} docks`:''}${df.entry_directions?`<br>Entry: ${esc(df.entry_directions)}`:''}${df.rules?`<br>Rules: ${esc(df.rules)}`:''}`:''}</p>
  <div id="actions-${l.id}"></div><div id="docs-${l.id}"></div></div>`;
}
async function facMap(ids){
  if(!ids.length)return{};
  const {data}=await sb.from('facilities').select('*').in('id',ids);
  return Object.fromEntries((data||[]).map(f=>[f.id,f]));
}
async function vBoard(){
  const d = profile?.role==='driver' ? await myDriver() : null;
  if(profile?.role==='driver' && !d){app.innerHTML=`<h1>Load board</h1><div class="card"><p class="sub">Enroll first, then loads open up.</p><button class="btn" onclick="go('credentials')">Enroll as a driver</button></div>`;return}
  const {data:loads,error}=await sb.from('loads').select('*').eq('status','open').order('created_at',{ascending:false});
  if(error)return say(error.message,false);
  const {data:pays}=await sb.from('driver_pay').select('*');
  const payMap=Object.fromEntries((pays||[]).map(p=>[p.load_id,p.amount_cents]));
  const facs=await facMap([...new Set((loads||[]).flatMap(l=>[l.pickup_facility_id,l.delivery_facility_id]).filter(Boolean))]);
  app.innerHTML=`<h1>Load board</h1>
  ${d?`<p><span class="badge gold">${esc(d.status.replace('_',' '))}</span>
  ${d.hos_remaining_minutes!=null?`<span class="badge">Hours left: ${Math.floor(d.hos_remaining_minutes/60)}h ${d.hos_remaining_minutes%60}m</span>`:''}
  <button class="btn red small" onclick="go('sos')">● SOS</button></p>`:''}
  ${d&&blockedReason(d)?`<div class="card"><p class="msg err" style="display:block">⛔ Credential hold: ${esc(blockedReason(d))}. Renew it in My credentials to book loads and claim SOS rescues again.</p></div>`:''}
  ${(loads||[]).length?'':'<div class="card"><p class="sub">No open loads right now. New loads land here the moment a shipper books.</p></div>'}
  <div id="loads"></div>`;
  const box=document.getElementById('loads');
  for(const l of loads||[]){
    box.insertAdjacentHTML('beforeend',await loadCard(l,{driver:true,pay:payMap[l.id],facs}));
    if(d){const br=blockedReason(d);
      document.getElementById('actions-'+l.id).innerHTML= br
        ? `<span class="badge red">⛔ Credential hold: ${esc(br)}</span>`
        : `<button class="btn small" onclick="bookLoad('${l.id}')">Book this load</button>`;}
  }
}
window.bookLoad=async id=>{
  const d=await myDriver();
  if(!d)return say('Enroll first.',false);
  if(d.status==='paused')return say('Your account is paused — check expired credentials.',false);
  const br=blockedReason(d);
  if(br)return say('You cannot book loads right now: '+br+'. Renew the credential in My credentials to get cleared.',false);
  if(d.hos_remaining_minutes!=null && d.hos_remaining_minutes<=0)return say('No hours on the clock — you cannot book until you have hours to complete the load.',false);
  const {error}=await sb.from('loads').update({assigned_driver_id:d.id,status:'assigned'}).eq('id',id).eq('status','open');
  if(error)return say(error.message,false);
  await sb.from('load_events').insert({load_id:id,step:'assigned',note:'Driver booked the load',created_by:user.id});
  say('Load booked. It is yours — see My loads.');view='myloads';render();
};
async function vMyLoads(){
  const d = profile?.role==='driver' ? await myDriver() : null;
  let q=sb.from('loads').select('*').order('created_at',{ascending:false});
  if(profile?.role==='shipper')q=q.eq('owner_id',user.id);
  else if(d)q=q.eq('assigned_driver_id',d.id);
  const {data:loads,error}=await q;
  if(error)return say(error.message,false);
  const {data:pays}=await sb.from('driver_pay').select('*');
  const payMap=Object.fromEntries((pays||[]).map(p=>[p.load_id,p.amount_cents]));
  const {data:rates}=await sb.from('load_rates').select('*');
  const rateMap=Object.fromEntries((rates||[]).map(r=>[r.load_id,r.all_in_rate_cents]));
  const facs=await facMap([...new Set((loads||[]).flatMap(l=>[l.pickup_facility_id,l.delivery_facility_id]).filter(Boolean))]);
  app.innerHTML=`<h1>My loads</h1>${(loads||[]).length?'':'<div class="card"><p class="sub">Nothing here yet.</p></div>'}<div id="loads"></div>`;
  const box=document.getElementById('loads');
  for(const l of loads||[]){
    box.insertAdjacentHTML('beforeend',await loadCard(l,{driver:!!d,pay:payMap[l.id],rate:rateMap[l.id],facs}));
    const el=document.getElementById('actions-'+l.id);
    if(d && l.status!=='delivered' && l.status!=='cancelled'){
      const i=STEPS.indexOf(l.status),next=STEPS[i+1];
      el.innerHTML=`${next?`<button class="btn small" onclick="advance('${l.id}','${next}')">${esc(STEP_LABEL[next])}</button>`:''}
      <button class="btn red small" onclick="go('sos')">● SOS on this load</button>`;
    }
    if(profile?.role==='shipper' && l.status==='open')
      el.innerHTML=`<button class="btn small" onclick="pickupNow('${l.id}')">Pick up — driver come get it</button>`;
    fillDocs(l.id);
  }
}
window.advance=async(id,step)=>{
  const {error}=await sb.from('loads').update({status:step}).eq('id',id);
  if(error)return say(error.message,false);
  await sb.from('load_events').insert({load_id:id,step,created_by:user.id});
  say(STEP_LABEL[step]+' — shipper and receiver can see it.');render();
};
window.pickupNow=async id=>{
  await sb.from('load_events').insert({load_id:id,step:'pickup_requested',note:'Shipper pressed Pick up',created_by:user.id});
  say('Pick up sent. A driver is being dispatched.');
};
async function vSOS(){
  const d = profile?.role==='driver' ? await myDriver() : null;
  const {data:open}=await sb.from('sos_requests').select('*').in('status',['open','claimed','hooked']).order('created_at',{ascending:false});
  const {data:mine}=d?await sb.from('sos_requests').select('*').eq('driver_id',d.id).order('created_at',{ascending:false}):{data:[]};
  const active=(mine||[]).find(s=>['open','claimed','hooked'].includes(s.status));
  app.innerHTML=`<h1>SOS Rescue</h1>
  <p class="sub">One tap. Your name, truck, live location, load and BOL are stored automatically and sent only to the certified driver who accepts. Documents transfer final only when the rescue driver is hooked and ready to go — both drivers sign.</p>
  ${d?`<div class="card"><h2>Your rescue record</h2>
    <p class="sub"><b>${d.rescues_done||0}</b> rescues performed · <b>${d.score||'—'}★</b> score · <b>${d.on_time_pct??'—'}%</b> on time · rescued ${d.times_rescued||0} times</p></div>
  <div class="card"><h2>🆘 Send SOS</h2><form id="sos">
    ${sel('1. What happened?','reason',[['breakdown','🔧 Breakdown'],['out_of_service','🚔 DOT out of service'],['sick','🤒 Sick'],['accident','💥 Accident'],['fatigued','😴 Fatigue / out of hours'],['weather','🌧️ Weather'],['tire','🛞 Tire / wheel'],['fuel_def','⛽ Out of fuel / DEF'],['locked_out','🔒 Locked out / keys'],['other','❓ Other']],true)}
    ${sel('2. Can your truck move from under the load on its own?','can_move',[['yes','✅ Yes — I can pull out'],['chains','⛓️ No — pull me out with chains'],['cannot','🚫 Truck cannot move at all']],true)}
    ${sel('3. Weather / road condition','weather',[['clear','☀️ Clear'],['rain','🌧️ Rain'],['ice_snow','❄️ Ice / snow'],['fog','🌫️ Fog'],['safe_shoulder','🛣️ Shoulder — safe'],['unsafe_traffic','⚠️ In traffic — unsafe']],true)}
    ${sel('4. How urgent is the load?','urgency',[['time_sensitive','🔴 Time-sensitive'],['today','🟡 Today'],['flexible','🟢 Flexible']],true)}
    ${field('Where are you? (GPS fills automatically)','location_text','placeholder="City, state, yard or mile marker"')}
    <button class="btn red">🆘 SEND SOS NOW</button></form></div>`
  :'<div class="card"><p class="sub">Drivers send SOS from their account. Enroll to be covered.</p><button class="btn" onclick="go(\'join\')">Join as a driver</button></div>'}
  ${active?`<div class="card"><h2>Your active SOS — ${esc(active.status)}</h2>
    <p class="sub">${esc(active.reason.replaceAll('_',' '))} · ${esc(active.location_text||'GPS sent')}
    ${active.status==='claimed'?`<br>Rescue driver is coming. Everyone — you, rescue driver, shipper, receiver — can see the live location and countdown.`:''}
    ${active.status==='hooked'?`<br><b>Rescue hooked.</b> Sign below to finalize the BOL transfer.</p>
    <form id="sos-sign">${field('Type full name to sign — release the load','down_signature','required',true)}
    <button class="btn">✅ Sign + finalize transfer</button></form>`:''}
    </p></div>`:''}
  <h2>Rescue board</h2>
  ${(open||[]).map(s=>`<div class="load"><h3>SOS — ${esc(s.reason.replaceAll('_',' '))} <span class="badge ${s.status==='open'?'red':'gold'}">${esc(s.status)}</span></h3>
    <p class="mut">${esc(s.location_text||'')} · ${new Date(s.created_at).toLocaleString()}
    ${s.can_move?`<br>Truck: ${esc(s.can_move.replaceAll('_',' '))} · Weather: ${esc((s.weather||'').replaceAll('_',' '))} · Urgency: ${esc((s.urgency||'').replaceAll('_',' '))}`:''}
    ${s.lat?`<br>📍 <a target="_blank" href="https://maps.google.com/?q=${s.lat},${s.lng}">Live location</a>`:''}</p>
    ${d?.sos_certified && s.driver_id!==d.id && s.status==='open'?`<button class="btn small" onclick="claimSOS('${s.id}')">Claim this rescue</button>`:''}
    ${d && s.claimed_by_driver_id===d.id && s.status==='claimed'?`<button class="btn small" onclick="hookedSOS('${s.id}')">🔗 I'm hooked — ready to go</button>`:''}
    ${d && s.claimed_by_driver_id===d.id && s.status==='hooked'?`<form onsubmit="return rescueSign(event,'${s.id}')">${field('Type full name to sign — accept the load','rescue_signature','required',true)}<button class="btn small">✅ Sign + accept transfer</button></form>`:''}
    </div>`).join('')||'<p class="mut">No open SOS calls.</p>'}
  ${(mine||[]).length?`<h2>My SOS calls</h2>${mine.map(s=>`<div class="load"><span class="badge ${s.status==='open'?'red':s.status==='claimed'?'gold':'green'}">${esc(s.status)}</span> ${esc(s.reason.replaceAll('_',' '))} — ${esc(s.location_text||'')}</div>`).join('')}`:''}`;
  const f=document.getElementById('sos');
  if(f)f.onsubmit=async e=>{e.preventDefault();const o=clean(formData(e.target));
    const {data:myLoad}=await sb.from('loads').select('id').eq('assigned_driver_id',d.id)
      .not('status','in','("delivered","cancelled")').order('created_at',{ascending:false}).limit(1).maybeSingle();
    const send=async(lat,lng)=>{
      const {error}=await sb.from('sos_requests').insert({driver_id:d.id,load_id:myLoad?.id||null,lat,lng,...o});
      if(error)return say(error.message,false);
      say('SOS sent. Certified drivers nearby are being alerted — help is coming.');render();};
    if(navigator.geolocation){navigator.geolocation.getCurrentPosition(
      pos=>send(pos.coords.latitude,pos.coords.longitude),
      ()=>send(null,null),{timeout:6000});}
    else send(null,null);};
  const sf=document.getElementById('sos-sign');
  if(sf)sf.onsubmit=async e=>{e.preventDefault();const o=formData(e.target);
    const {error}=await sb.from('sos_requests').update({down_signature:o.down_signature}).eq('id',active.id);
    if(error)return say(error.message,false);
    say('Signed. Transfer finalizes when the rescue driver signs.');render();};
}
window.claimSOS=async id=>{
  const d=await myDriver();
  const br=blockedReason(d);
  if(br)return say('You cannot claim an SOS rescue right now: '+br+'. Renew the credential in My credentials to get cleared.',false);
  const claim=async(lat,lng)=>{
    const {error}=await sb.from('sos_requests')
      .update({claimed_by_driver_id:d.id,status:'claimed',claimed_at:new Date().toISOString(),rescue_lat:lat,rescue_lng:lng})
      .eq('id',id).eq('status','open');
    if(error)return say(error.message,false);
    say('Rescue claimed. Head to the driver — live location is on the board. Documents transfer when you are hooked.');render();};
  if(navigator.geolocation){navigator.geolocation.getCurrentPosition(
    pos=>claim(pos.coords.latitude,pos.coords.longitude),()=>claim(null,null),{timeout:6000});}
  else claim(null,null);
};
window.hookedSOS=async id=>{
  const {error}=await sb.from('sos_requests')
    .update({status:'hooked',hooked_at:new Date().toISOString()}).eq('id',id).eq('status','claimed');
  if(error)return say(error.message,false);
  say('Hooked. Both drivers sign now to finalize the BOL transfer.');render();
};
window.rescueSign=async(e,id)=>{e.preventDefault();const o=formData(e.target);
  const {data:s}=await sb.from('sos_requests').select('*').eq('id',id).maybeSingle();
  const patch={rescue_signature:o.rescue_signature};
  if(s?.down_signature){patch.status='transferred';patch.transferred_at=new Date().toISOString();}
  const {error}=await sb.from('sos_requests').update(patch).eq('id',id);
  if(error){say(error.message,false);return false;}
  if(patch.status==='transferred' && s?.load_id){
    await sb.from('loads').update({assigned_driver_id:s.claimed_by_driver_id}).eq('id',s.load_id);
    say('Transfer complete. Load and BOL are now on you — deliver it.');}
  else say('Signed. Waiting on the down driver signature to finalize.');
  render();return false;};

/* ---------------- Credential health (expiry enforcement) ---------------- */
function credState(exp){
  if(!exp) return {k:'missing',label:'Not on file'};
  const today=new Date(); today.setHours(0,0,0,0);
  const days=Math.round((new Date(exp+'T00:00:00')-today)/86400000);
  if(days<0) return {k:'expired',label:'Expired '+exp};
  if(days<=30) return {k:'warn',label:'Expires in '+days+' day'+(days===1?'':'s')+' ('+exp+')'};
  return {k:'ok',label:'Good through '+exp};
}
function credList(d){
  return [['Driver license',d.license_exp],['Insurance',d.insurance_exp],['TWIC',d.twic_exp],['DOT medical card',d.medical_exp]]
    .map(([name,e])=>({name,...credState(e)}));
}
// Mirrors the database guard: expired license / insurance / TWIC blocks
// booking loads and claiming SOS rescues until the date is renewed.
function blockedReason(d){
  if(!d) return '';
  const bad=credList(d).filter(c=>c.k==='expired'&&c.name!=='DOT medical card');
  return bad.length?bad.map(c=>c.name+' '+c.label.toLowerCase()).join('; '):'';
}
function credBadge(c){
  const cls=c.k==='expired'?'red':c.k==='warn'?'gold':c.k==='ok'?'green':'';
  return `<span class="badge ${cls}">${esc(c.name)}: ${esc(c.label)}</span>`;
}
function credBanner(d){
  const list=credList(d), br=blockedReason(d);
  return `<div class="card"><h2>Credential status</h2><p>${list.map(credBadge).join(' ')}</p>
  ${br?`<p class="msg err" style="display:block">⛔ You cannot accept loads or SOS rescues right now: ${esc(br)}. Renew the credential and update its date here to get cleared.</p>`
      :list.some(c=>c.k==='warn')?`<p class="mut">⚠️ A credential expires within 30 days — renew soon so you are not blocked while on a load.</p>`:''}</div>`;
}
function credFlags(d){
  const list=credList(d), bad=list.filter(c=>c.k==='expired'), warn=list.filter(c=>c.k==='warn');
  return (bad.length?`<br><span class="badge red">⛔ ${bad.map(c=>c.name+' expired').join(', ')}</span>`:'')
       + (warn.length?`<br><span class="badge gold">⚠️ ${warn.map(c=>c.name).join(', ')} expiring ≤30 days</span>`:'');
}

/* ---------------- Quote engine ---------------- */
async function vQuote(){
  app.innerHTML=`<h1>Get your all-in rate</h1>
  <p class="sub">Pickup city, delivery city, container size, and date — one all-in price for the whole move. That's the price: no surprises at the end.</p>
  <div class="card" style="max-width:680px"><form id="q">
  <div class="grid">
    <div>${field('Pickup city','origin_city','placeholder="Atlanta"',true)}${field('Pickup state','origin_state','placeholder="GA"',true)}</div>
    <div>${field('Delivery city','dest_city','placeholder="Philadelphia"',true)}${field('Delivery state','dest_state','placeholder="PA"',true)}</div>
  </div>
  ${sel('Container size','container_size',SIZES.map(s=>[s,s]),true)}
  ${field('Ship date','ship_date','type="date"')}
  ${profile?'':field('Your email (we send the rate here)','email','type="email"',true)}
  <button class="btn">Get my all-in rate</button></form><div id="qres"></div></div>`;
  document.getElementById('q').onsubmit=async e=>{
    e.preventDefault();const d=formData(e.target);const res=document.getElementById('qres');
    res.innerHTML='<p class="mut">Pricing your lane…</p>';
    const {data,error}=await sb.rpc('get_quote',{p_origin_city:d.origin_city,p_origin_state:d.origin_state,p_dest_city:d.dest_city,p_dest_state:d.dest_state,p_size:d.container_size});
    if(error){res.innerHTML=`<p class="msg err" style="display:block">We couldn't price that lane automatically. Email <a href="mailto:railrunner@my2cents.solutions">railrunner@my2cents.solutions</a> and we'll send your all-in rate.</p>`;return}
    if(data!=null){
      res.innerHTML=`<div class="msg ok">Your all-in rate: <strong style="font-size:24px">${money(data)}</strong><br>One price — pickup to delivery, everything in, with live tracking and SOS rescue standing behind the load.
      ${profile?.role==='shipper'?' <button class="btn small navy" onclick="go(\'shipper\')">Book this lane</button>':''}</div>`;return}
    const email=profile?.email||d.email||'';
    const {error:e2}=await sb.from('quote_requests').insert({profile_id:user?.id||null,email,origin_city:d.origin_city,origin_state:d.origin_state,dest_city:d.dest_city,dest_state:d.dest_state,container_size:d.container_size,ship_date:d.ship_date||null});
    res.innerHTML=e2
      ?`<p class="msg err" style="display:block">Something went wrong saving your request. Email <a href="mailto:railrunner@my2cents.solutions">railrunner@my2cents.solutions</a> with your lane and we'll price it.</p>`
      :`<div class="msg ok">We'll price this lane and email your all-in rate to ${esc(email)}. RailRunner prices new lanes by hand so the number is real.</div>`;
  };
}

/* ---------------- Plans & billing ---------------- */
async function vPlan(){
  if(!profile) return vJoin();
  const audience=profile.role==='driver'?'driver':'shipper';
  const [{data:plans},{data:subs}] = await Promise.all([
    sb.from('subscription_plans').select('*').eq('audience',audience).eq('active',true).order('sort'),
    sb.from('subscriptions').select('*,subscription_plans(name)').eq('profile_id',user.id).order('created_at',{ascending:false})]);
  const current=(subs||[]).find(s=>['active','trialing','pending_payment'].includes(s.status));
  app.innerHTML=`<h1>Plan &amp; billing</h1>
  <p class="sub">${audience==='driver'?'A RailRunner plan keeps you on the load board with SOS rescue coverage.':'A RailRunner plan is how your company books loads, tracks them live, and gets support.'}</p>
  ${current?`<div class="card"><h2>Your plan</h2>
    <p><span class="badge gold">${esc(current.subscription_plans?.name||'Plan')}</span> <span class="badge">${esc(current.status.replace('_',' '))}</span></p>
    ${current.status==='pending_payment'?'<p class="mut">Billing is not turned on yet. RailRunner confirms your plan with you before any charge — nothing is charged today.</p>':''}</div>`:''}
  <div class="grid">${(plans||[]).map(p=>`<div class="card"><h2>${esc(p.name)}</h2>
    <p style="font-size:26px;font-weight:800;color:var(--navy);margin:4px 0">${p.price_cents!=null?money(p.price_cents)+' <span class="mut" style="font-size:15px;font-weight:600">/ month</span>':'<span style="font-size:19px">Priced by company size</span>'}</p>
    <p class="sub">${esc(p.features)}</p>
    <button class="btn" onclick="choosePlan('${p.id}')" ${current?.plan_id===p.id?'disabled':''}>${current?.plan_id===p.id?'Your plan':'Choose this plan'}</button></div>`).join('')||'<p class="mut">Plans are being set up — check back shortly.</p>'}</div>`;
}
window.choosePlan=async id=>{
  await sb.from('subscriptions').update({status:'cancelled',updated_at:new Date().toISOString()})
    .eq('profile_id',user.id).in('status',['pending_payment','active','trialing']);
  const {data:sub,error}=await sb.from('subscriptions').insert({profile_id:user.id,plan_id:id,status:'pending_payment',provider:'stripe'}).select().single();
  if(error)return say(error.message,false);
  try{
    const j=await callFn('stripe-checkout',{plan_id:id,subscription_id:sub.id});
    if(j.url){location.href=j.url;return}
  }catch(e){/* Stripe not connected yet — the plan choice stays saved as pending. */}
  say('Plan saved. Billing turns on once Stripe is connected — RailRunner confirms your plan with you before any charge. Nothing is charged today.');render();
};

/* ---------------- Driver pay ---------------- */
async function vPay(){
  const d = profile?.role==='driver' ? await myDriver() : null;
  if(!d){app.innerHTML=`<h1>My pay</h1><div class="card"><p class="sub">Enroll as a driver first — pay for every delivered load shows here.</p><button class="btn" onclick="go('credentials')">Enroll as a driver</button></div>`;return}
  const {data:pays,error}=await sb.from('driver_payments').select('*').eq('driver_id',d.id).order('created_at',{ascending:false});
  if(error)return say(error.message,false);
  const ids=[...new Set((pays||[]).map(p=>p.load_id))];
  let loadMap={};
  if(ids.length){const {data:ls}=await sb.from('loads').select('id,load_number,pickup_text,delivery_text').in('id',ids);
    loadMap=Object.fromEntries((ls||[]).map(l=>[l.id,l]));}
  app.innerHTML=`<h1>My pay</h1>
  <p class="sub">Every delivered load releases a pay record here. Cash out anytime — instantly to your debit card, or free on the standard schedule.</p>
  ${!d.stripe_account_id?`<div class="card"><h2>Set up payouts first</h2>
    <p class="sub">RailRunner pays through Stripe. Set up your payout account once and your money can actually reach you.</p>
    <button class="btn" onclick="go('credentials')">Set up payouts in My credentials</button></div>`
  :!d.stripe_payouts_enabled?`<div class="card"><h2>Stripe setup not finished</h2>
    <p class="sub">Your payout account is started but Stripe still needs a few details before money can move.</p>
    <button class="btn" onclick="stripeOnboard()">Finish Stripe setup</button></div>`:''}
  ${(pays||[]).map(p=>{const l=loadMap[p.load_id];return `<div class="load"><h3>${esc(l?.load_number||'Load')} ${l?`· ${esc(l.pickup_text)} → ${esc(l.delivery_text)}`:''}</h3>
    <span class="badge ${p.status==='paid'?'green':'gold'}">${esc(p.status)}</span>
    <strong>${money(p.amount_cents)}</strong>
    <span class="mut"> · Recorded ${new Date(p.created_at).toLocaleDateString()}${p.paid_at?` · Paid ${new Date(p.paid_at).toLocaleDateString()}`:''}</span>
    ${p.status==='paid'?'<br><span class="badge green">Paid out</span>'
      :p.payout_status==='available'?`<br><span class="badge green">Available to cash out</span><br>
        <button class="btn small" onclick="cashOut('${p.id}','instant')">⚡ Cash out now — Instant Payout</button>
        <button class="btn small ghost" onclick="cashOut('${p.id}','standard')">Standard payout (free)</button>
        <br><span class="mut">Instant Payout lands on your debit card in minutes — Stripe's Instant Payout fee applies. Standard payout is free and lands in your bank in 2–5 business days.</span>`
      :p.payout_status==='payout_pending'?`<br><span class="badge gold">Payout on its way</span> <span class="mut">(${esc(p.payout_method||'standard')}${p.payout_method==='instant'?' — minutes to your debit card':' — 2–5 business days to your bank'})</span>`
      :p.payout_status==='failed'?'<br><span class="badge red">Payout failed</span> <span class="mut">Check your Stripe payout details, then try again or contact RailRunner.</span>'
      :''}</div>`}).join('')
    ||'<div class="card"><p class="sub">No pay records yet. Deliver a load and the record appears here automatically, ready to cash out.</p></div>'}`;
}
window.stripeOnboard=async()=>{
  say('Opening Stripe setup…');
  try{
    const j=await callFn('stripe-connect-onboard',{});
    if(j.url){location.href=j.url;return}
    say(j.message||'Stripe payouts are already on for your account.');render();
  }catch(e){
    say('Stripe payouts turn on once RailRunner connects its Stripe account. Your pay records stay tracked here in the meantime.',false);
  }
};
window.cashOut=async(id,method)=>{
  say(method==='instant'?'Starting your Instant Payout…':'Starting your standard payout…');
  try{
    const j=await callFn('stripe-payout',{payment_id:id,method});
    say(j.message||'Payout started.');render();
  }catch(e){
    say('Payouts turn on once RailRunner connects its Stripe account — your money stays recorded here as available until then.',false);
  }
};

/* ---------------- Load documents (BOL / paperwork) ---------------- */
async function fillDocs(loadId){
  const el=document.getElementById('docs-'+loadId); if(!el) return;
  const {data:docs,error}=await sb.from('load_documents').select('*').eq('load_id',loadId).order('created_at',{ascending:false});
  if(error){el.innerHTML='';return}
  el.innerHTML=`<div style="margin-top:10px;border-top:1px dashed var(--line);padding-top:10px">
  <strong style="color:var(--navy)">Documents</strong>
  ${(docs||[]).map(x=>`<div class="mut">📄 ${esc(x.file_name)} <span class="badge">${esc(x.doc_type)}</span> <a href="#" onclick="viewDoc('${x.file_path}');return false">View</a></div>`).join('')||'<div class="mut">No documents yet — upload the BOL or paperwork for this load.</div>'}
  <form onsubmit="return uploadDoc(event,'${loadId}')">
    <input type="file" name="file" accept="image/*,.pdf" required style="margin-top:6px">
    <select name="doc_type" style="max-width:170px;display:inline-block;width:auto"><option value="bol">BOL</option><option value="paperwork">Paperwork</option><option value="photo">Photo</option><option value="other">Other</option></select>
    <button class="btn small navy">Upload</button></form></div>`;
}
window.uploadDoc=async(e,loadId)=>{
  e.preventDefault();const f=e.target;const file=f.file.files[0];if(!file)return false;
  const path=`${loadId}/${Date.now()}-${file.name.replace(/[^\w.\-]+/g,'_')}`;
  const {error}=await sb.storage.from('load-documents').upload(path,file);
  if(error){say(error.message,false);return false}
  const {error:e2}=await sb.from('load_documents').insert({load_id:loadId,uploader_id:user.id,file_name:file.name,file_path:path,doc_type:f.doc_type.value,size_bytes:file.size});
  if(e2){say(e2.message,false);return false}
  say('Document uploaded — the shipper, the driver on this load, and RailRunner can see it.');
  fillDocs(loadId);return false;
};
window.viewDoc=async path=>{
  const {data,error}=await sb.storage.from('load-documents').createSignedUrl(path,3600);
  if(error)return say(error.message,false);
  window.open(data.signedUrl,'_blank');
};

/* ---------------- Admin: launch features ---------------- */
async function adminExtras(){
  const el=document.getElementById('admin-extras'); if(!el) return;
  const [rc,qr,pl,su,pm,nt,pf,lm,dm]=await Promise.all([
    sb.from('rate_cards').select('*').order('origin_city').order('container_size'),
    sb.from('quote_requests').select('*').order('created_at',{ascending:false}).limit(25),
    sb.from('subscription_plans').select('*').order('audience').order('sort'),
    sb.from('subscriptions').select('*,subscription_plans(name)').order('created_at',{ascending:false}).limit(50),
    sb.from('driver_payments').select('*').order('created_at',{ascending:false}).limit(50),
    sb.from('notifications').select('*').order('created_at',{ascending:false}).limit(25),
    sb.from('profiles').select('id,email,full_name,role'),
    sb.from('loads').select('id,load_number'),
    sb.from('drivers').select('id,legal_name')]);
  if(rc.error){el.innerHTML=`<div class="card"><h2>Launch features</h2>
    <p class="mut">The launch-features database update has not been applied yet. Run <strong>platform/migrations/2026-12-21-launch-features.sql</strong> once in the Supabase SQL Editor to turn on the quote engine, notifications, plans, documents, credential checks, and pay records.</p></div>`;return}
  const emailOf=id=>(pf.data||[]).find(p=>p.id===id)?.email||'—';
  const loadNo=id=>(lm.data||[]).find(l=>l.id===id)?.load_number||'—';
  const dName=id=>(dm.data||[]).find(x=>x.id===id)?.legal_name||'—';
  const dl=v=>v==null?'':(v/100);
  const total=r=>money(r.rail_charge_cents+r.insurance_cents+r.fuel_cents+Math.round(r.driver_hours*r.driver_rate_cents)+r.booking_cents);
  const num=(id,val,step='0.01')=>`<input id="${id}" type="number" step="${step}" value="${val}" style="padding:7px">`;
  el.innerHTML=`
  <h2>Quote engine — rate cards</h2>
  <p class="sub">Shippers only ever see the single all-in total. Components stay here. Cards marked <span class="badge red">Needs real rates</span> are holding starting numbers — enter the real rail charge, insurance, fuel, driver hours and booking cost before quoting customers on that lane.</p>
  <div class="card scroll"><table>
  <tr><th>Lane</th><th>Size</th><th>Rail $</th><th>Ins. $</th><th>Fuel $</th><th>Driver hrs</th><th>Driver $/hr</th><th>Booking $</th><th>All-in total</th><th>On</th><th></th></tr>
  ${(rc.data||[]).map(r=>`<tr>
    <td><input id="rc-origin-${r.id}" value="${esc(r.origin_city)}" style="padding:7px"><input id="rc-ostate-${r.id}" value="${esc(r.origin_state)}" style="padding:7px;width:52px">
    → <input id="rc-dest-${r.id}" value="${esc(r.dest_city)}" style="padding:7px"><input id="rc-dstate-${r.id}" value="${esc(r.dest_state)}" style="padding:7px;width:52px">
    ${r.needs_rates?'<br><span class="badge red">Needs real rates</span>':''}</td>
    <td><select id="rc-size-${r.id}" style="padding:7px">${SIZES.map(s=>`<option ${s===r.container_size?'selected':''}>${s}</option>`).join('')}</select></td>
    <td>${num('rc-rail-'+r.id,dl(r.rail_charge_cents))}</td><td>${num('rc-ins-'+r.id,dl(r.insurance_cents))}</td>
    <td>${num('rc-fuel-'+r.id,dl(r.fuel_cents))}</td><td>${num('rc-hours-'+r.id,r.driver_hours,'0.25')}</td>
    <td>${num('rc-drate-'+r.id,dl(r.driver_rate_cents))}</td><td>${num('rc-book-'+r.id,dl(r.booking_cents))}</td>
    <td><strong>${total(r)}</strong></td>
    <td><input id="rc-active-${r.id}" type="checkbox" ${r.active?'checked':''} style="width:auto">
    <label style="margin:4px 0;font-size:12px">Needs rates <input id="rc-needs-${r.id}" type="checkbox" ${r.needs_rates?'checked':''} style="width:auto"></label></td>
    <td><button class="btn small" onclick="saveRateCard('${r.id}')">Save</button></td></tr>`).join('')||'<tr><td colspan="11">No rate cards yet.</td></tr>'}
  </table>
  <form onsubmit="return addRateCard(event)"><div class="grid">
    <div>${field('Origin city','origin_city','',true)}${field('Origin state','origin_state')}</div>
    <div>${field('Destination city','dest_city','',true)}${field('Destination state','dest_state')}</div>
    <div>${sel('Container size','container_size',SIZES.map(s=>[s,s]),true)}</div>
  </div><button class="btn navy small">Add lane</button></form></div>
  <h2>Quote requests (lanes with no rate card)</h2>
  ${(qr.data||[]).map(q=>`<div class="load"><strong>${esc(q.origin_city)}, ${esc(q.origin_state)} → ${esc(q.dest_city)}, ${esc(q.dest_state)}</strong>
    <span class="badge">${esc(q.container_size)}</span><span class="badge ${q.status==='new'?'gold':'green'}">${esc(q.status)}</span>
    <p class="mut">${esc(q.email)}${q.ship_date?` · Ships ${esc(q.ship_date)}`:''} · ${new Date(q.created_at).toLocaleString()}</p>
    ${q.status==='new'?`<button class="btn small" onclick="setQuoteStatus('${q.id}','priced')">Mark priced (rate emailed)</button>`:''}
    ${q.status!=='closed'?`<button class="btn small ghost" onclick="setQuoteStatus('${q.id}','closed')">Close</button>`:''}</div>`).join('')||'<p class="mut">No quote requests.</p>'}
  <h2>Driver pay records</h2>
  ${(pm.data||[]).map(p=>`<div class="load"><strong>${esc(loadNo(p.load_id))}</strong> · ${esc(dName(p.driver_id))}
    <span class="badge ${p.status==='paid'?'green':'gold'}">${esc(p.status)}</span>
    <span class="badge">${esc(p.payout_status||'awaiting release')}${p.payout_method?` · ${esc(p.payout_method)}`:''}</span>
    ${p.stripe_payout_id?`<span class="mut">Stripe payout ${esc(p.stripe_payout_id)}</span>`:''}
    <label>Amount ($)</label><input id="pm-amt-${p.id}" type="number" step="0.01" value="${dl(p.amount_cents)}" style="max-width:160px">
    <button class="btn small" onclick="setPayAmount('${p.id}')">Save amount</button>
    ${p.status!=='paid'?`<button class="btn small navy" onclick="markPaid('${p.id}')">Mark paid</button>`:`<span class="mut">Paid ${p.paid_at?new Date(p.paid_at).toLocaleDateString():''}</span>`}</div>`).join('')||'<p class="mut">No pay records yet — they are created automatically when a load is delivered.</p>'}
  <h2>Subscription plans</h2><div class="card scroll"><table>
  <tr><th>Plan</th><th>Who</th><th>Price $/mo</th><th>Features</th><th>Stripe price ID</th><th>On</th><th></th></tr>
  ${(pl.data||[]).map(p=>`<tr><td><strong>${esc(p.name)}</strong>${p.size_tier?` <span class="badge">${esc(p.size_tier)}</span>`:''}</td>
    <td>${esc(p.audience)}</td>
    <td><input id="plan-price-${p.id}" type="number" step="0.01" value="${dl(p.price_cents)}" placeholder="Not set" style="padding:7px"></td>
    <td><input id="plan-feat-${p.id}" value="${esc(p.features)}" style="padding:7px"></td>
    <td><input id="plan-stripe-${p.id}" value="${esc(p.stripe_price_id||'')}" placeholder="price_…" style="padding:7px"></td>
    <td><input id="plan-active-${p.id}" type="checkbox" ${p.active?'checked':''} style="width:auto"></td>
    <td><button class="btn small" onclick="savePlan('${p.id}')">Save</button></td></tr>`).join('')}
  </table><p class="mut">Shipper prices are blank on purpose — set them by company size when you're ready. Driver prices are Daniel's: Basic $39/mo, Priority $79/mo.</p></div>
  <h2>Subscriptions</h2>
  ${(su.data||[]).map(s=>`<div class="load"><strong>${esc(emailOf(s.profile_id))}</strong> — ${esc(s.subscription_plans?.name||'Plan')}
    <span class="badge ${s.status==='active'?'green':'gold'}">${esc(s.status.replace('_',' '))}</span>
    ${s.status!=='active'?`<button class="btn small" onclick="setSubStatus('${s.id}','active')">Mark active</button>`:''}
    ${s.status!=='cancelled'?`<button class="btn small ghost" onclick="setSubStatus('${s.id}','cancelled')">Cancel</button>`:''}</div>`).join('')||'<p class="mut">No subscriptions yet.</p>'}
  <h2>Notification queue</h2>
  <p class="sub">One record per tracking update, per person. Queued records send automatically once the email sender is connected (see supabase/functions/README.md).</p>
  <div class="card scroll"><table><tr><th>When</th><th>To</th><th>Role</th><th>Subject</th><th>Status</th></tr>
  ${(nt.data||[]).map(n=>`<tr><td>${new Date(n.created_at).toLocaleString()}</td><td>${esc(n.recipient_email)}</td><td>${esc(n.recipient_role)}</td><td>${esc(n.subject)}</td>
    <td><span class="badge ${n.status==='sent'?'green':n.status==='failed'?'red':'gold'}">${esc(n.status)}</span>${n.error?`<br><span class="mut">${esc(n.error)}</span>`:''}</td></tr>`).join('')||'<tr><td colspan="5">No notifications yet.</td></tr>'}
  </table></div>`;
}
window.saveRateCard=async id=>{
  const g=n=>document.getElementById(`rc-${n}-${id}`).value;
  const cents=n=>{const v=parseFloat(g(n));return isNaN(v)?0:Math.round(v*100)};
  const {error}=await sb.from('rate_cards').update({
    origin_city:g('origin'),origin_state:g('ostate'),dest_city:g('dest'),dest_state:g('dstate'),container_size:g('size'),
    rail_charge_cents:cents('rail'),insurance_cents:cents('ins'),fuel_cents:cents('fuel'),
    driver_hours:parseFloat(g('hours'))||0,driver_rate_cents:cents('drate'),booking_cents:cents('book'),
    needs_rates:document.getElementById(`rc-needs-${id}`).checked,
    active:document.getElementById(`rc-active-${id}`).checked,
    updated_at:new Date().toISOString()}).eq('id',id);
  if(error)return say(error.message,false);
  say('Rate card saved. Shippers see only the all-in total for the lane.');render();
};
window.addRateCard=async e=>{
  e.preventDefault();const d=formData(e.target);
  const {error}=await sb.from('rate_cards').insert({origin_city:d.origin_city,origin_state:d.origin_state||'',dest_city:d.dest_city,dest_state:d.dest_state||'',container_size:d.container_size,needs_rates:true});
  if(error){say(error.message,false);return false}
  say('Lane added — now enter its rates.');render();return false;
};
window.setQuoteStatus=async(id,status)=>{
  const {error}=await sb.from('quote_requests').update({status}).eq('id',id);
  if(error)return say(error.message,false);say('Quote request updated.');render();
};
window.setPayAmount=async id=>{
  const v=parseFloat(document.getElementById('pm-amt-'+id).value);
  if(isNaN(v))return say('Enter an amount first.',false);
  const {error}=await sb.from('driver_payments').update({amount_cents:Math.round(v*100)}).eq('id',id);
  if(error)return say(error.message,false);say('Pay amount saved.');render();
};
window.markPaid=async id=>{
  const {error}=await sb.from('driver_payments').update({status:'paid',payout_status:'paid_out',paid_at:new Date().toISOString()}).eq('id',id);
  if(error)return say(error.message,false);say('Marked paid.');render();
};
window.savePlan=async id=>{
  const v=document.getElementById('plan-price-'+id).value;
  const {error}=await sb.from('subscription_plans').update({
    price_cents:v===''?null:Math.round(parseFloat(v)*100),
    stripe_price_id:document.getElementById('plan-stripe-'+id).value.trim(),
    features:document.getElementById('plan-feat-'+id).value,
    active:document.getElementById('plan-active-'+id).checked,
    updated_at:new Date().toISOString()}).eq('id',id);
  if(error)return say(error.message,false);say('Plan saved.');render();
};
window.setSubStatus=async(id,status)=>{
  const {error}=await sb.from('subscriptions').update({status,updated_at:new Date().toISOString()}).eq('id',id);
  if(error)return say(error.message,false);say('Subscription updated.');render();
};

/* ---------------- Admin ---------------- */
async function vAdmin(){
  if(profile?.role!=='admin'){app.innerHTML='<h1>Backend</h1><p class="sub">Owner access only.</p>';return}
  const [sh,dr,tr,lo,sos,rt,py]=await Promise.all([
    sb.from('shippers').select('*').order('created_at',{ascending:false}),
    sb.from('drivers').select('*').order('created_at',{ascending:false}),
    sb.from('trucks').select('*').order('created_at',{ascending:false}),
    sb.from('loads').select('*').order('created_at',{ascending:false}),
    sb.from('sos_requests').select('*').order('created_at',{ascending:false}),
    sb.from('load_rates').select('*'),
    sb.from('driver_pay').select('*')]);
  const rateMap=Object.fromEntries((rt.data||[]).map(r=>[r.load_id,r.all_in_rate_cents]));
  const payMap=Object.fromEntries((py.data||[]).map(p=>[p.load_id,p.amount_cents]));
  const drivers=dr.data||[],loads=lo.data||[],sosRows=sos.data||[];
  const dName=id=>drivers.find(x=>x.id===id)?.legal_name||'—';
  app.innerHTML=`<h1>Your backend</h1><p class="sub">Every shipper, driver, truck, load, and SOS on the platform.</p>
  <div class="stats">
    <div class="stat"><b>${(sh.data||[]).length}</b>Shippers</div>
    <div class="stat"><b>${drivers.length}</b>Drivers</div>
    <div class="stat"><b>${(tr.data||[]).length}</b>Trucks</div>
    <div class="stat"><b>${loads.filter(l=>l.status!=='delivered'&&l.status!=='cancelled').length}</b>Active loads</div>
    <div class="stat"><b>${sosRows.filter(s=>s.status==='open').length}</b>Open SOS</div>
  </div>
  <h2>Drivers &amp; credentials</h2><div class="card scroll"><table>
  <tr><th>Driver</th><th>Status</th><th>License</th><th>TWIC</th><th>DOT / MC</th><th>Insurance</th><th>Tax ID</th><th>Experience</th><th>Action</th></tr>
  ${drivers.map(d=>`<tr><td><strong>${esc(d.legal_name)}</strong><br>${esc(d.phone)}<br>${esc(d.email)}<br>${esc(d.city)}, ${esc(d.state)}</td>
    <td><span class="badge ${d.sos_certified?'red':'gold'}">${esc(d.status.replace('_',' '))}</span>${credFlags(d)}</td>
    <td>${esc(d.license_number)} (${esc(d.license_state)} ${esc(d.license_class)})<br>exp ${esc(d.license_exp||'—')}</td>
    <td>${esc(d.twic_number||'—')}<br>exp ${esc(d.twic_exp||'—')}</td>
    <td>DOT ${esc(d.dot_number)}<br>MC ${esc(d.mc_number)}<br>BOC-3 ${esc(d.boc3_agent||'—')}</td>
    <td>${esc(d.insurance_provider)}<br>${esc(d.insurance_policy)}<br>exp ${esc(d.insurance_exp||'—')}</td>
    <td>${esc(d.tax_id_type.toUpperCase())} ••${esc(d.tax_id_last4)}</td>
    <td>${d.years_experience??'—'} yrs</td>
    <td>${['enrolled','verified','sos_certified','paused'].map(s=>`<button class="btn small ${d.status===s?'':'ghost'}" onclick="setDriver('${d.id}','${s}')">${s.replace('_',' ')}</button>`).join('')}</td></tr>`).join('')||'<tr><td colspan="9">No drivers enrolled yet.</td></tr>'}
  </table></div>
  <h2>Every truck</h2><div class="card scroll"><table>
  <tr><th>Truck</th><th>Driver</th><th>Miles</th><th>Plate</th><th>Status</th><th>Location</th></tr>
  ${(tr.data||[]).map(t=>{const d=drivers.find(x=>x.id===t.driver_id);return `<tr>
    <td>${esc(t.year||'')} ${esc(t.make)} ${esc(t.model)} ${t.unit_number?'#'+esc(t.unit_number):''}</td>
    <td>${esc(dName(t.driver_id))}</td><td>${t.miles?(+t.miles).toLocaleString():'—'}</td>
    <td>${esc(t.plate)} ${esc(t.plate_state)}</td><td>${esc(t.status)}</td>
    <td>${d?.location_sharing&&d.current_lat?`${d.current_lat.toFixed(3)}, ${d.current_lng.toFixed(3)}`:'Not sharing'}</td></tr>`}).join('')||'<tr><td colspan="6">No trucks yet.</td></tr>'}
  </table></div>
  <h2>Loads</h2><div id="aloads"></div>
  <h2>SOS calls</h2>
  ${sosRows.map(s=>`<div class="load"><span class="badge ${s.status==='open'?'red':s.status==='claimed'?'gold':'green'}">${esc(s.status)}</span>
    <strong>${esc(s.reason.replaceAll('_',' '))}</strong> — ${esc(dName(s.driver_id))} at ${esc(s.location_text)}
    ${s.claimed_by_driver_id?`<br><span class="mut">Rescue: ${esc(dName(s.claimed_by_driver_id))}</span>`:''}
    ${s.status!=='resolved'?`<br><button class="btn small" onclick="resolveSOS('${s.id}')">Mark resolved</button>`:''}</div>`).join('')||'<p class="mut">No SOS calls.</p>'}
  <div id="admin-extras"></div>
  <h2>Shippers</h2><div class="card scroll"><table>
  <tr><th>Company</th><th>Contact</th><th>Address</th><th>Status</th></tr>
  ${(sh.data||[]).map(s=>`<tr><td><strong>${esc(s.company_name)}</strong>${s.dba?`<br>${esc(s.dba)}`:''}</td>
    <td>${esc(s.contact_name)}<br>${esc(s.contact_email)}<br>${esc(s.contact_phone)}</td>
    <td>${esc(s.address)}, ${esc(s.city)}, ${esc(s.state)} ${esc(s.zip)}</td><td>${esc(s.status)}</td></tr>`).join('')||'<tr><td colspan="4">No shippers yet.</td></tr>'}
  </table></div>`;
  const box=document.getElementById('aloads');
  for(const l of loads){
    box.insertAdjacentHTML('beforeend',await loadCard(l,{rate:rateMap[l.id]}));
    document.getElementById('actions-'+l.id).innerHTML=`
      <span class="mut">Driver: ${esc(dName(l.assigned_driver_id))} · Driver pay: ${money(payMap[l.id])}</span><br>
      <label>All-in rate ($)</label><input id="rate-${l.id}" type="number" step="0.01" value="${rateMap[l.id]?rateMap[l.id]/100:''}">
      <label>Driver pay ($)</label><input id="pay-${l.id}" type="number" step="0.01" value="${payMap[l.id]?payMap[l.id]/100:''}">
      <button class="btn small" onclick="setRates('${l.id}')">Save rates</button>`;
    fillDocs(l.id);
  }
  adminExtras();
}
window.setDriver=async(id,status)=>{
  const {error}=await sb.from('drivers').update({status,sos_certified:status==='sos_certified'}).eq('id',id);
  if(error)return say(error.message,false);say('Driver status updated.');render();
};
window.setRates=async id=>{
  const rate=parseFloat(document.getElementById('rate-'+id).value);
  const pay=parseFloat(document.getElementById('pay-'+id).value);
  if(!isNaN(rate)){const {error}=await sb.from('load_rates').upsert({load_id:id,all_in_rate_cents:Math.round(rate*100)});
    if(error)return say(error.message,false)}
  if(!isNaN(pay)){const {error}=await sb.from('driver_pay').upsert({load_id:id,amount_cents:Math.round(pay*100)});
    if(error)return say(error.message,false)}
  say('Rates saved. Shipper sees the all-in price; driver sees their pay.');render();
};
window.resolveSOS=async id=>{
  const {error}=await sb.from('sos_requests').update({status:'resolved',resolved_at:new Date().toISOString()}).eq('id',id);
  if(error)return say(error.message,false);say('SOS resolved.');render();
};

init();
