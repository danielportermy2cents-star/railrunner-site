// RailRunner Platform — shipper booking, driver enrollment/load board, SOS, admin.
// Security: SS#/EIN last-4 only. Access rules are enforced in the database (RLS).
const CFG = window.RAILRUNNER_CONFIG || {};
const app = document.getElementById('app');
const nav = document.getElementById('nav');
const whoami = document.getElementById('whoami');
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
function grp(t){return `<h2 style="margin:20px 0 2px">${esc(t)}</h2>`}
function ta(label,name){return area(label,name)}
function formData(form){const o={};new FormData(form).forEach((v,k)=>{o[k]=typeof v==='string'?v.trim():v});return o}
function clean(o){Object.keys(o).forEach(k=>{if(o[k]==='')o[k]=null});return o}
// Form drafts (Daniel, Dec 21, 2026): typed values are stashed before any
// in-app navigation and restored on return, so Back/Next — or hopping to
// another screen and back — never erases what the user already entered.
let formDrafts={};
function stashForm(id){
  const f=document.getElementById(id); if(!f) return;
  const o={}; new FormData(f).forEach((v,k)=>{ if(typeof v==='string') o[k]=v; });
  formDrafts[id]=Object.assign({},formDrafts[id],o);
}
function applyDraft(id){
  const f=document.getElementById(id); if(!f||!formDrafts[id]) return;
  Object.entries(formDrafts[id]).forEach(([k,val])=>{
    const el=f.elements.namedItem(k);
    if(el && el.type!=='file') el.value=val;
  });
}
function clearDraft(id){ delete formDrafts[id]; }
// Validate only the fields in the visible step panel of a staged form.
function panelValid(panel){
  if(!panel) return true;
  const bad=[...panel.querySelectorAll('input,select,textarea')].find(el=>!el.disabled && !el.checkValidity());
  if(bad){ bad.focus(); if(bad.reportValidity) bad.reportValidity(); return false; }
  return true;
}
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
  // PWA: register the platform service worker (installable, full-screen).
  if('serviceWorker' in navigator){ navigator.serviceWorker.register('sw.js').catch(()=>{}); }
  if(!CFG.supabaseUrl || !CFG.supabaseAnonKey || CFG.supabaseUrl.includes('YOUR_')){
    app.innerHTML = `<h1>RailRunner Platform</h1><p class="sub">Shipper booking, driver enrollment, SOS rescue, and the owner backend are built. The secure backend connection is being finished — enrollment opens as soon as it is connected.</p>
    <div class="card"><h2>Join the waiting list</h2><p class="sub">Get early access to the 2027 launch.</p>
    <a class="btn" href="../join/shipper/">Join as a shipper</a>
    <a class="btn navy" href="../join/driver/">Join as a driver</a></div>`;
    renderNav(); return;
  }
  sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey);
  // Session FIRST (Daniel, Dec 21, 2026): if the user is already signed
  // in, they land on their role's home — never on the sign-in screen.
  const {data} = await sb.auth.getSession();
  user = data.session?.user || null;
  if(user) await loadProfile();
  if(user && profile) view = homeView();
  else if(location.hash==='#driver-join') view = 'joindrv';
  sb.auth.onAuthStateChange(async (_e,session)=>{user=session?.user||null;profile=null;if(user)await loadProfile();render()});
  render();
}
async function loadProfile(){
  const {data} = await sb.from('profiles').select('*').eq('id',user.id).maybeSingle();
  profile = data || null;
}
function roleLabel(r){return {shipper:'Shipper',driver:'Driver',admin:'Owner — Admin'}[r]||'Member'}
// Where a signed-in user belongs: their role's home screen.
function homeView(){
  if(profile?.role==='driver') return 'board';
  if(profile?.role==='shipper') return 'shipper';
  if(profile?.role==='admin') return 'admin';
  return 'home';
}
// Daniel's rule (Dec 21, 2026): once signed in, the user always SEES that
// they are signed in — name, role, and a Sign out button — so nobody
// mistakes the app for the sign-in screen and tries to sign in twice.
function renderWhoami(){
  if(!whoami) return;
  if(!user){ whoami.className='hidden'; whoami.innerHTML=''; return; }
  const name = profile?.full_name || user.email || 'RailRunner member';
  const role = profile ? roleLabel(profile.role) : 'Finish your account';
  const email = profile?.email || user.email || '';
  whoami.className = 'whoami';
  whoami.innerHTML = `<div>✅ <strong>You're signed in</strong> as ${esc(name)} <span class="badge gold">${esc(role)}</span>${email && email!==name ? ` <span class="wem">${esc(email)}</span>` : ''}</div>
  <button class="btn small ghost" onclick="go('logout')">Sign out</button>`;
}
// Back button (Daniel, Dec 28, 2026): every screen in the app gets a way
// back to the screen the user came from; Home always leaves to the main site.
let viewStack=[];
window.goBack = ()=>{ if(viewStack.length){ view = viewStack.pop(); render(); } else if(history.length>1){ history.back(); } else { location.href='../'; } };
function updateBackbar(){ const b=document.getElementById('backbar'); if(!b) return; if(view==='home') viewStack=[]; b.classList.remove('hidden'); }
function renderNav(){
  const items = [];
  if(profile?.role==='shipper') items.push(['shipper','Book a load'],['myloads','My loads'],['track','Live tracking'],['plan','Plan & billing']);
  if(profile?.role==='driver') items.push(['board','Load board'],['myloads','My loads'],['sos','SOS'],['pay','My pay'],['plan','Plan & billing'],['credentials','My credentials']);
  if(profile?.role==='admin') items.push(['admin','Backend'],['watch','Watch drivers'],['board','Load board'],['sos','SOS']);
  if(!user) items.push(['login','Log in'],['joinship','Join']);
  else items.push(['logout','Log out']);
  nav.innerHTML = `<button onclick="location.href='../'">Home</button>` + items.map(([v,l])=>`<button class="${view===v?'on':''}" onclick="go('${v}')">${l}</button>`).join('');
}
window.go = async v=>{
  if(v==='logout'){await sb.auth.signOut();user=null;profile=null;view='home';render();return}
  // Leaving a screen never throws away typed form entries.
  ['company','facility','load','q'].forEach(stashForm);
  if(typeof captureAppDraft==='function') captureAppDraft();
  if(v!==view) viewStack.push(view);
  view=v;render();
};
function render(){
  clearView();
  // A signed-in user NEVER sees the sign-in or join screens again — if
  // anything routes them there, send them to their role's home instead.
  if(user && (view==='login' || view==='join' || view==='joinship' || view==='appshort' || view==='appfull' || view==='appdone' || view==='joindrv' || view==='dappshort' || view==='dappfull' || view==='dappdone')) view = homeView();
  renderNav();
  renderWhoami();
  updateBackbar();
  if(user && !profile) return vFinishProfile();
  if(view==='login') return vLogin();
  if(view==='join') return vJoin();
  if(view==='joinship') return vJoinShip();
  if(view==='joindrv') return vJoinDrv();
  if(view==='dappshort') return vDriverShort();
  if(view==='dappfull') return vDriverFull();
  if(view==='dappdone') return vDAppDone();
  if(view==='appshort') return vAppShort();
  if(view==='appfull') return vAppFull();
  if(view==='appdone') return vAppDone();
  if(view==='quote') return vQuote();
  if(view==='plan') return vPlan();
  if(view==='pay') return vPay();
  if(view==='shipper') return vShipper();
  if(view==='board') return vBoard();
  if(view==='myloads') return vMyLoads();
  if(view==='track') return vTrack();
  if(view==='sos') return vSOS();
  if(view==='sosapply') return vSOSApply();
  if(view==='watch') return vWatch();
  if(view==='credentials') return vApply();
  if(view==='admin') return vAdmin();
  return vHome();
}
function vHome(){
  app.innerHTML = `<h1>Freight transportation made simple.</h1>
  <p class="sub">You provide the shipment. We handle the transportation — one all-in price, live tracking from pickup to delivery. Launching 2027.</p>
  <p class="sub">Join RailRunner — two ways in. Pick the one that fits where you are.</p>
  <div class="grid join2">
    <div class="card"><h2>Short application</h2><p class="sub">The quick way in. A few basics about your company and your freight — about two minutes.</p>
    <button class="btn" onclick="go('appshort')">Start short</button></div>
    <div class="card"><h2>Complete application</h2><p class="sub">The full shipper application — company, contacts, billing, shipping profile and references. Fill it out once and you're set up to ship.</p>
    <button class="btn" onclick="go('appfull')">Start complete</button></div>
  </div>`;
}
function vLogin(){
  app.innerHTML = `<h1>Log in</h1><div class="card" style="max-width:520px">
  <form id="f">${field('Email','email','type="email" autocomplete="email"',true)}
  ${field('Password','password','type="password" autocomplete="current-password"',true)}
  <button class="btn">Log in</button></form>
  <p class="mut">New here? <a href="#" onclick="go('joinship');return false">Join RailRunner</a></p></div>
  <div style="max-width:520px">${downloadAppHTML()}</div>`;
  document.getElementById('f').onsubmit = async e=>{
    e.preventDefault();const d=formData(e.target);
    const {error} = await sb.auth.signInWithPassword(d);
    if(error) return say(error.message,false);
    const {data} = await sb.auth.getSession();
    user = data.session?.user || user;
    await loadProfile();
    view = homeView();
    render();
    say(`Welcome back — you're signed in${profile?.full_name ? ' as '+profile.full_name : ''}.`);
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

/* -------- Join as a shipper: three options (Daniel, Dec 28, 2026) --------
   Waiting list (existing form page), short application, complete
   application. Short + complete save to shipper_applications. */
function vJoinShip(){
  app.innerHTML = `<h1>Join RailRunner</h1><p class="sub">Two ways in — pick the one that fits where you are.</p>
  <div class="grid join2">
    <div class="card"><h2>Short application</h2><p class="sub">The quick way in. A few basics about your company and your freight — about two minutes.</p>
    <button class="btn" onclick="go('appshort')">Start short</button></div>
    <div class="card"><h2>Complete application</h2><p class="sub">The full shipper application — company, contacts, billing, shipping profile and references. Fill it out once and you're set up to ship.</p>
    <button class="btn" onclick="go('appfull')">Start complete</button></div>
  </div>
  <p class="mut" style="margin-top:14px">Driving instead? <a href="#" onclick="go('joindrv');return false">Join as a driver</a></p>`;
}
let appKind='';
async function submitApp(kind, top, details){
  const {error} = await sb.from('shipper_applications').insert({kind, company_name:top.company_name||'', contact_name:top.contact_name||'', email:top.email||'', phone:top.phone||'', details});
  if(error) return say(error.message,false);
  appKind = kind; view='appdone'; render();
}
function vAppDone(){
  app.innerHTML = `<h1>Application received</h1><div class="card" style="max-width:560px">
  <p class="sub">Thanks — your ${appKind==='full'?'complete':'short'} shipper application is in. We review every application by hand and reply by email. RailRunner launches in 2027, and approved shippers get early access.</p>
  <button class="btn" onclick="go('quote')">Get a quote meanwhile</button>
  <button class="btn ghost" onclick="go('home')">Back to start</button></div>`;
}
function vAppShort(){
  app.innerHTML = `<h1>Short shipper application</h1><p class="sub">The basics — about two minutes. Rather get everything set up at once? <a href="#" onclick="go('appfull');return false">Use the complete application</a>.</p>
  <div class="card" style="max-width:560px"><form id="f">
  ${field('Company name','company_name','autocomplete="organization"',true)}
  ${field('Your name','contact_name','autocomplete="name"',true)}
  ${field('Email','email','type="email" autocomplete="email"',true)}
  ${field('Phone','phone','type="tel" autocomplete="tel"',true)}
  ${field('Company city','city')}
  ${field('State','state')}
  ${field('What do you ship?','commodity','',true)}
  ${sel('Loads per week','loads_week',[['1-5','1\u20135'],['6-20','6\u201320'],['21-50','21\u201350'],['50+','50+']])}
  ${field('Main lanes (for example Atlanta to Philadelphia)','lanes')}
  ${area('Anything else we should know?','notes')}
  <button class="btn">Send my application</button></form></div>`;
  document.getElementById('f').onsubmit = async e=>{
    e.preventDefault(); const d = formData(e.target);
    await submitApp('short', d, {city:d.city||'', state:d.state||'', commodity:d.commodity||'', loads_week:d.loads_week||'', lanes:d.lanes||'', notes:d.notes||''});
  };
}
function vAppFull(){
  app.innerHTML = `<h1>Complete shipper application</h1><p class="sub">The industry-standard application — fill it out once and your company is set up to ship with RailRunner.</p>
  <form id="f">
  <div class="card"><h2>Your company</h2>
  ${field('Legal company name','company_name','autocomplete="organization"',true)}
  ${field('DBA (if different)','dba')}
  ${sel('Business type','biz_type',[['Corporation','Corporation'],['LLC','LLC'],['Partnership','Partnership'],['Sole proprietor','Sole proprietor']])}
  ${field('EIN (last 4 digits)','ein_last4','maxlength="4" inputmode="numeric"')}
  ${field('Years in business','years','type="number" min="0"')}
  ${field('Street address','address','autocomplete="street-address"',true)}
  ${field('City','city','autocomplete="address-level2"',true)}
  ${field('State','state','autocomplete="address-level1"',true)}
  ${field('ZIP','zip','autocomplete="postal-code"',true)}
  ${field('Company phone','company_phone','type="tel"')}
  ${field('Website','website','placeholder="https://"')}
  </div>
  <div class="card"><h2>Contacts</h2>
  ${field('Primary contact name','contact_name','autocomplete="name"',true)}
  ${field('Title','title')}
  ${field('Email','email','type="email" autocomplete="email"',true)}
  ${field('Phone','phone','type="tel" autocomplete="tel"',true)}
  ${field('Billing contact name','billing_name')}
  ${field('Billing email (accounts payable)','billing_email','type="email"')}
  ${field('Billing address (if different)','billing_address')}
  </div>
  <div class="card"><h2>Your freight</h2>
  ${field('What do you ship?','commodity','',true)}
  ${sel('Loads per week','loads_week',[['1-5','1\u20135'],['6-20','6\u201320'],['21-50','21\u201350'],['50+','50+']],true)}
  <label>Container sizes you use</label>
  <div style="display:flex;gap:14px;flex-wrap:wrap;margin:4px 0 10px">${SIZES.map(z=>`<label style="display:flex;gap:6px;align-items:center;margin:0"><input type="checkbox" name="sizes" value="${esc(z)}" style="width:auto">${esc(z)}</label>`).join('')}</div>
  ${sel('Pickup style','pickup_pref',[['both','Live and drop'],['live','Live \u2014 driver waits'],['drop','Drop \u2014 pick up when ready']])}
  ${area('Main lanes','lanes','For example: Atlanta, GA to Philadelphia, PA \u2014 6 loads a week')}
  ${area('Shipping locations','locations','One per line: facility name and full address')}
  </div>
  <div class="card"><h2>References</h2>
  ${field('Bank name','bank_name')}
  ${field('Bank phone','bank_phone','type="tel"')}
  ${field('Trade reference 1 \u2014 company','ref1_name')}
  ${field('Trade reference 1 \u2014 contact and phone','ref1_contact')}
  ${field('Trade reference 2 \u2014 company','ref2_name')}
  ${field('Trade reference 2 \u2014 contact and phone','ref2_contact')}
  </div>
  <div class="card"><h2>Agreement</h2>
  <label style="display:flex;gap:9px;align-items:flex-start;margin:0 0 10px"><input type="checkbox" required style="width:auto;margin-top:5px"> <span>I confirm this information is accurate and I agree to be contacted about shipping with RailRunner. *</span></label>
  ${field('Type your full name as your signature','signature','autocomplete="name"',true)}
  ${field('Title','sig_title')}
  <button class="btn">Send my complete application</button></div>
  </form>`;
  document.getElementById('f').onsubmit = async e=>{
    e.preventDefault(); const d = formData(e.target);
    d.sizes = [...e.target.querySelectorAll('input[name="sizes"]:checked')].map(x=>x.value);
    await submitApp('full', d, d);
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
let bookStep=0;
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
  ${(facs||[]).map(f=>`<span class="badge">${esc(f.name)} · ${esc(f.city)}, ${esc(f.state)}${f.docks?` · ${f.docks} docks`:''}${f.lat!=null?' · 📍 on map':' · no map pin'}</span>`).join('')||'<p class="mut">No locations saved yet.</p>'}
  ${(facs||[]).filter(f=>f.lat==null).map(f=>`<div class="mut">📍 ${esc(f.name)} has no map pin yet — live tracking and arrival times need one. <button class="btn small ghost" onclick="pinFacility('${f.id}')">Pin it from its address</button></div>`).join('')}
  <form id="facility"><div class="grid">
    <div>${field('Location name','name','placeholder="Atlanta warehouse"',true)}
    ${sel('This location is for','kind',[['pickup','Pickup'],['delivery','Delivery'],['both','Pickup & delivery']],true)}
    ${field('Street address','address','',true)}${field('City','city','',true)}${field('State','state','',true)}${field('ZIP','zip','inputmode="numeric"',true)}
    ${field('Latitude (for live tracking)','lat','type="number" step="any" placeholder="33.749"')}
    ${field('Longitude','lng','type="number" step="any" placeholder="-84.388"')}
    <button type="button" class="btn small ghost" onclick="geocodeFac(this)">📍 Find on map from address</button></div>
    <div>${field('Number of docks','docks','type="number" min="0"')}${field('Dock hours','hours','placeholder="Mon–Fri 7am–5pm"')}
    ${sel('Live load/unload or drop','live_or_drop',[['live','Live'],['drop','Drop'],['either','Either']])}
    ${field('Appointment rule','appointment','placeholder="Appointment required / first come"')}
    ${field('On-site contact','contact_name')}${field('Contact phone','contact_phone','type="tel"')}</div>
    <div>${area('Entry directions for drivers','entry_directions','Gate on the south side, check in with security…')}
    ${area('Rules at this location','rules','PPE required, no overnight parking…')}</div>
  </div><button class="btn navy">Save location</button></form></div>
  <div class="card"><h2>Book the load</h2><form id="load">
  <div class="bookstep" data-step="0">
    <h3 style="color:var(--navy);margin:4px 0 6px">Step 1 of 2 — Pickup, delivery &amp; container</h3>
    <div>${facOpts.length?sel('Pickup location','pickup_facility_id',facOpts,true):field('Pickup address (street, city, state, ZIP)','pickup_text','placeholder="123 Peachtree Industrial Blvd, Atlanta, GA 30341"',true)}
    ${facOpts.length?sel('Delivery location','delivery_facility_id',facOpts,true):field('Delivery address (street, city, state, ZIP)','delivery_text','placeholder="456 Broad Street, Philadelphia, PA 19113"',true)}
    ${sel('Container size','container_size',SIZES.map(s=>[s,s]),true)}</div>
  </div>
  <div class="bookstep hidden" data-step="1">
    <h3 style="color:var(--navy);margin:4px 0 6px">Step 2 of 2 — Load details &amp; numbers</h3>
    <div class="grid">
    <div>${field('What is it?','commodity')}${field('Weight (lbs) — if you know it','weight_lbs','type="number" min="0" placeholder="e.g. 32000"')}
    ${sel('Live or drop','live_or_drop',[['live','Live'],['drop','Drop']],true)}
    ${field('Ready for pickup','ready_at','type="datetime-local"')}</div>
    <div>${field('BOL number','bol')}${field('Container number (if known)','container_number')}
    ${field('Chassis number (if known)','chassis_number')}${field('Seal number (if known)','seal_number')}
    ${field('Receiver email (gets tracking updates)','receiver_email','type="email"')}</div>
    </div>
  </div>
  <div class="stepnav"><button type="button" class="btn ghost" id="book-back">← Back</button><button type="button" class="btn" id="book-next">Next →</button><button class="btn hidden" id="book-submit">Send load to RailRunner</button></div>
  </form></div>`;
  applyDraft('company'); applyDraft('facility');
  const lf=document.getElementById('load');
  if(lf){
    applyDraft('load');
    const panels=lf.querySelectorAll('.bookstep');
    const bB=document.getElementById('book-back'),bN=document.getElementById('book-next'),bS=document.getElementById('book-submit');
    const showBook=()=>{ panels.forEach(p=>{ const on=+p.dataset.step===bookStep; p.classList.toggle('hidden',!on); p.querySelectorAll('input,select,textarea').forEach(el=>el.disabled=!on); });
      bB.classList.toggle('hidden',bookStep===0);
      bN.classList.toggle('hidden',bookStep===panels.length-1);
      bS.classList.toggle('hidden',bookStep!==panels.length-1); };
    lf._showBook=showBook;
    bB.onclick=()=>{ stashForm('load'); bookStep=Math.max(0,bookStep-1); showBook(); };
    bN.onclick=()=>{ if(!panelValid(lf.querySelector(`.bookstep[data-step="${bookStep}"]`))) return; stashForm('load'); bookStep=Math.min(panels.length-1,bookStep+1); showBook(); };
    showBook();
  }
  const cf=document.getElementById('company');
  if(cf) cf.onsubmit=async e=>{e.preventDefault();const d=clean(formData(e.target));
    const {error}=await sb.from('shippers').insert({owner_id:user.id,...d});
    if(error)return say(error.message,false);clearDraft('company');say('Company saved.');render()};
  document.getElementById('facility').onsubmit=async e=>{e.preventDefault();const d=clean(formData(e.target));
    if(d.docks)d.docks=+d.docks;
    if(d.lat!=null)d.lat=parseFloat(d.lat); if(d.lng!=null)d.lng=parseFloat(d.lng);
    if(d.lat!=null&&isNaN(d.lat))d.lat=null; if(d.lng!=null&&isNaN(d.lng))d.lng=null;
    const {error}=await sb.from('facilities').insert({owner_id:user.id,shipper_id:companies?.[0]?.id||null,...d});
    if(error)return say(error.message,false);clearDraft('facility');say('Location saved — drivers will see the docks, entry directions, and rules.');render()};
  document.getElementById('load').onsubmit=async e=>{e.preventDefault();
    // Enter key on step 1 advances instead of submitting half a booking.
    if(bookStep===0){ if(!panelValid(e.target.querySelector('.bookstep[data-step="0"]'))) return; stashForm('load'); bookStep=1; e.target._showBook?.(); return; }
    e.target.querySelectorAll('input,select,textarea').forEach(el=>el.disabled=false);
    const d=clean(formData(e.target));
    if(d.weight_lbs)d.weight_lbs=+d.weight_lbs;
    // Weight rule (Daniel, Dec 28, 2026): no weight given = 45,000 lbs, handled quietly.
    if(!d.weight_lbs){d.weight_lbs=45000;d.weight_assumed=true}else{d.weight_assumed=false}
    const pf=(facs||[]).find(f=>f.id===d.pickup_facility_id),df=(facs||[]).find(f=>f.id===d.delivery_facility_id);
    const facText=f=>[f.name,f.address,`${f.city}, ${f.state} ${f.zip||''}`.trim()].filter(Boolean).join(' — ');
    if(pf)d.pickup_text=facText(pf);
    if(df)d.delivery_text=facText(df);
    const {data,error}=await sb.from('loads').insert({owner_id:user.id,shipper_id:companies?.[0]?.id||null,...d}).select().single();
    if(error)return say(error.message,false);
    clearDraft('load'); bookStep=0;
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
  ${d.sos_certified?'<span class="badge red">SOS Certified</span>':''}
  ${d.rating_count?`<span class="badge green">★ ${Number(d.rating_avg).toFixed(1)} from ${d.rating_count} shipper rating${d.rating_count===1?'':'s'}</span>`:''}
  <span class="badge ${d.on_duty?'green':''}">${d.on_duty?'On duty':'Off duty'}</span></p>`:''}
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
  ${pf?`<br>Pickup: ${esc(pf.address)}, ${esc(pf.city)}, ${esc(pf.state)} ${esc(pf.zip||'')}${pf.docks?` · ${pf.docks} docks`:''}${pf.entry_directions?`<br>Entry: ${esc(pf.entry_directions)}`:''}${pf.rules?`<br>Rules: ${esc(pf.rules)}`:''}`:''}
  ${df?`<br>Delivery: ${esc(df.address)}, ${esc(df.city)}, ${esc(df.state)} ${esc(df.zip||'')}${df.docks?` · ${df.docks} docks`:''}${df.entry_directions?`<br>Entry: ${esc(df.entry_directions)}`:''}${df.rules?`<br>Rules: ${esc(df.rules)}`:''}`:''}</p>
  <div id="actions-${l.id}"></div><div id="docs-${l.id}"></div><div id="scan-${l.id}"></div><div id="pod-${l.id}"></div><div id="trackbox-${l.id}"></div><div id="chat-${l.id}"></div><div id="rate2-${l.id}"></div><div id="inv-${l.id}"></div></div>`;
}
async function facMap(ids){
  if(!ids.length)return{};
  const {data}=await sb.from('facilities').select('*').in('id',ids);
  return Object.fromEntries((data||[]).map(f=>[f.id,f]));
}
async function vBoard(){
  const d = profile?.role==='driver' ? await myDriver() : null;
  if(profile?.role==='driver' && !d){app.innerHTML=`<h1>Load board</h1><div class="card"><p class="sub">Enroll first, then loads open up.</p><button class="btn" onclick="go('credentials')">Start my driver application</button></div>`;return}
  if(profile?.role==='driver' && d && !isApproved(d)){
    app.innerHTML=`<h1>Load board</h1><div class="card"><h2>${d.status==='declined'?'Application declined':'Loads unlock after approval'}</h2>
    <p class="sub">${d.status==='declined'
      ?`Your driver application was declined${d.review_note?` — ${esc(d.review_note)}`:''}. Fix what's listed, then resubmit from your application.`
      :d.application_submitted_at
        ?'Your application is submitted and in the review queue. As soon as RailRunner approves it, open loads appear here and you can book.'
        :'Finish your driver application and submit it for review — loads appear here as soon as RailRunner approves it.'}</p>
    <button class="btn" onclick="go('credentials')">${d.application_submitted_at?'View my application':'Go to my application'}</button></div>`;
    return;
  }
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
  ${d?dutyCard(d):''}
  ${(loads||[]).length?'':'<div class="card"><p class="sub">No open loads right now. New loads land here the moment a shipper books.</p></div>'}
  <div id="loads"></div><div id="release-slot"></div>`;
  if(d) fillRelease(d);
  const box=document.getElementById('loads');
  for(const l of loads||[]){
    box.insertAdjacentHTML('beforeend',await loadCard(l,{driver:true,pay:payMap[l.id],facs}));
    if(d){const br=blockedReason(d),hl=hosLeft(d);
      document.getElementById('actions-'+l.id).innerHTML= br
        ? `<span class="badge red">⛔ Credential hold: ${esc(br)}</span>`
        : (hl!=null&&hl<HOS_LONG_LOAD_MIN)
        ? `<span class="badge gold">⏱ Rest first — under ${HOS_LONG_LOAD_MIN/60} hours left on your clock is not enough for a new load</span>`
        : `<button class="btn small" onclick="bookLoad('${l.id}')">Book this load</button>`;}
  }
}
/* Release requests (Daniel, Dec 28, 2026): a driver asks to be released
   from RailRunner; Daniel approves or denies in the backend. The gate is
   on the account — no app can block its own deletion on a driver's own
   phone, so leaving runs through this request instead. */
async function fillRelease(d){
  const slot=document.getElementById('release-slot'); if(!slot) return;
  if(d.released_at){ slot.innerHTML=`<div class="card"><h2>Released</h2>
    <p class="sub">You were released from RailRunner on ${new Date(d.released_at).toLocaleDateString()}. Thanks for driving with us.</p></div>`; return; }
  const {data:pending}=await sb.from('driver_release_requests').select('*')
    .eq('driver_id',d.id).eq('status','pending').order('created_at',{ascending:false}).limit(1).maybeSingle();
  if(pending){ slot.innerHTML=`<div class="card"><h2>Release requested</h2>
    <p class="sub">Your release request went in on ${new Date(pending.created_at).toLocaleDateString()} and is waiting on RailRunner. You'll hear by email once it's decided.</p></div>`; return; }
  slot.innerHTML=`<div class="card"><h2>Leaving RailRunner?</h2>
  <p class="sub">Drivers leave by release, not by deleting the app — send a release request and RailRunner signs off. Your record stays clean, and any pay you're owed still comes to you.</p>
  <label>Reason (optional)</label><textarea id="rel-reason" placeholder="For example: moving, new job, taking a break"></textarea>
  <button class="btn navy" onclick="requestRelease()">Request my release</button></div>`;
}
window.requestRelease=async()=>{
  const d=await myDriver(); if(!d) return say('Enroll as a driver first.',false);
  const reason=document.getElementById('rel-reason')?.value||'';
  const {error}=await sb.from('driver_release_requests').insert({driver_id:d.id, owner_id:user.id, reason});
  if(error) return say(error.message,false);
  say('Release request sent. RailRunner reviews it and replies by email.');
  render();
};

window.bookLoad=async id=>{
  const d=await myDriver();
  if(!d)return say('Enroll first.',false);
  if(!isApproved(d))return say('Your driver application is not approved yet — loads unlock as soon as RailRunner approves it.',false);
  if(d.status==='paused')return say('Your account is paused — check expired credentials.',false);
  const br=blockedReason(d);
  if(br)return say('You cannot book loads right now: '+br+'. Renew the credential in My credentials to get cleared.',false);
  if(d.hos_remaining_minutes!=null && d.hos_remaining_minutes<=0)return say('No hours on the clock — you cannot book until you have hours to complete the load.',false);
  const hl=hosLeft(d);
  if(hl!=null && hl<HOS_LONG_LOAD_MIN)return say('Rest first — under '+HOS_LONG_LOAD_MIN/60+' hours left on your clock is not enough to take a new load. If you are stuck on a load now, send an SOS and a certified driver will finish it.',false);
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
      el.innerHTML=`${next==='delivered'
        ?`<button class="btn small" onclick="focusPOD('${l.id}')">Complete delivery — proof of delivery</button>`
        :next?`<button class="btn small" onclick="advance('${l.id}','${next}')">${esc(STEP_LABEL[next])}</button>`:''}
      <button class="btn red small" onclick="go('sos')">● SOS on this load</button>`;
    }
    if(profile?.role==='shipper')
      el.innerHTML=`${l.status==='open'?`<button class="btn small" onclick="pickupNow('${l.id}')">Pick up — driver come get it</button>`:''}
      <button class="btn small ghost" onclick="rebookLoad('${l.id}')">↻ Rebook this lane</button>`;
    fillDocs(l.id);
    fillScan(l,d);
    fillExtras(l,{driver:d,rate:rateMap[l.id]});
  }
  // On-duty driver coming back to the page mid-load: resume sharing
  // (the browser may ask for location permission again — that's the tap).
  if(d&&d.on_duty&&TRK.watch==null&&!TRK.autoTried){
    const act=(loads||[]).find(l=>!['delivered','cancelled'].includes(l.status));
    if(act){ TRK.autoTried=true; startShare(act.id,null); }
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
/* SOS RESCUE PAY MODEL (Daniel, Dec 28, 2026 — supersedes the earlier
   percentage options): the rescue driver is paid for the leg from the
   rescue pickup to the drop-off, in time: miles / 60 = hours, at
   $150/hour, with a $150 MINIMUM. Add $75 when a chain pull-out is
   needed (can_move = pull_out). Add a fuel surcharge (working figure
   20% of the rescue pay — Daniel has not set the exact surcharge yet).
   The rescue pay comes OUT of the down driver's load pay; the down
   driver keeps the rest. The rescue driver does NOT inherit the whole
   load pay. When billing is built: at delivery, split driver_pay —
   rescue driver gets the computed rescue pay, down driver the rest. */
async function vSOS(){
  const d = profile?.role==='driver' ? await myDriver() : null;
  const {data:open}=await sb.from('sos_requests').select('*').in('status',['open','claimed','hooked']).order('created_at',{ascending:false});
  const {data:sosPays}=await sb.from('driver_pay').select('*');
  const sosPayMap=Object.fromEntries((sosPays||[]).map(p=>[p.load_id,p.amount_cents]));
  const {data:mine}=d?await sb.from('sos_requests').select('*').eq('driver_id',d.id).order('created_at',{ascending:false}):{data:[]};
  const active=(mine||[]).find(s=>['open','claimed','hooked'].includes(s.status));
  app.innerHTML=`<h1>SOS Rescue</h1>
  <p class="sub">One tap. Your name, truck, live location, load and BOL are stored automatically and sent only to the certified driver who accepts. Documents transfer final only when the rescue driver is hooked and ready to go — both drivers sign.</p>
  ${d&&d.sos_certified?`<div class="card"><h2>SOS rescues — your switch</h2>
    <p class="sub">${d.sos_on?'🟢 Your SOS is ON — drivers near you can see you as an available rescuer, and you can claim rescues.':'⚪ Your SOS is OFF — nobody sees you as a rescuer until you turn it on.'}</p>
    <button class="btn ${d.sos_on?'ghost':'navy'}" onclick="toggleSOS()">${d.sos_on?'Turn SOS off':'Turn SOS on — I can rescue'}</button></div>`
  :d&&isApproved(d)?`<div class="card"><h2>Become an SOS driver</h2>
    <p class="sub">SOS drivers rescue loads when a driver goes down — accident, breakdown, out of service, sick, or flat-out fatigued. You get paid for the rescue by the leg you run: the miles from the rescue pickup to the drop-off pay $150 an hour (60 miles = 1 hour), with a $150 minimum, plus $75 if you have to chain-pull the down truck out from under the load, plus a fuel surcharge. It comes out of the down driver's load pay — you earn for the leg you finish, not the whole load. Applying is free right now; the certification fee starts when the platform launches.</p>
    <button class="btn navy" onclick="go('sosapply')">Apply to be an SOS driver</button></div>`:''}
  ${d?'<div id="sos-nearby"></div>':''}
  ${d?`<div class="card"><h2>Your rescue record</h2>
    <p class="sub"><b>${d.rescues_done||0}</b> rescues performed · <b>${d.score||'—'}★</b> score · <b>${d.on_time_pct??'—'}%</b> on time · rescued ${d.times_rescued||0} times</p></div>
  <div class="card"><h2>🆘 Send SOS</h2><form id="sos">
    ${sel('1. What happened?','reason',[['breakdown','🔧 Breakdown'],['out_of_service','🚔 DOT out of service'],['sick','🤒 Sick'],['accident','💥 Accident'],['fatigued','😴 Fatigue / out of hours'],['weather','🌧️ Weather'],['tire','🛞 Tire / wheel'],['fuel_def','⛽ Out of fuel / DEF'],['locked_out','🔒 Locked out / keys'],['other','❓ Other']],true)}
    ${sel('2. Can your truck move from under the load on its own?','can_move',[['yes','✅ Yes — I can pull out'],['chains','⛓️ No — pull me out with chains'],['cannot','🚫 Truck cannot move at all']],true)}
    ${sel('3. Weather / road condition','weather',[['clear','☀️ Clear'],['rain','🌧️ Rain'],['ice_snow','❄️ Ice / snow'],['fog','🌫️ Fog'],['safe_shoulder','🛣️ Shoulder — safe'],['unsafe_traffic','⚠️ In traffic — unsafe']],true)}
    ${sel('4. How urgent is the load?','urgency',[['time_sensitive','🔴 Time-sensitive'],['today','🟡 Today'],['flexible','🟢 Flexible']],true)}
    ${field('Where are you? (GPS fills automatically)','location_text','placeholder="City, state, yard or mile marker"')}
    ${area('5. Conditions around you — anything the rescue driver should know','conditions','For example: I am near a bridge — I am on the shoulder — I have a flat tire — I am safe off the road')}
    <button class="btn red">🆘 SEND SOS NOW</button></form></div>`
  :'<div class="card"><p class="sub">Drivers send SOS from their account. Enroll to be covered.</p><button class="btn" onclick="go(\'join\')">Join as a driver</button></div>'}
  ${active?`<div class="card"><h2>Your active SOS — ${esc(active.status)}</h2>
    <p class="sub">${esc(active.reason.replaceAll('_',' '))} · ${esc(active.location_text||'GPS sent')}
    ${active.status==='claimed'?`<br>Rescue driver is coming. Everyone — you, rescue driver, shipper, receiver — can see the live location and countdown.`:''}
    ${active.status==='hooked'?`<br><b>Rescue hooked.</b> Sign below to finalize the BOL transfer.</p>
    <form id="sos-sign">${field('Type full name to sign — release the load','down_signature','required',true)}
    <button class="btn">📄 Transfer load + paperwork — sign to finalize</button></form>`:''}
    </p></div>`:''}
  <h2>Rescue board</h2>
  ${(open||[]).map(s=>`<div class="load"><h3>SOS — ${esc(s.reason.replaceAll('_',' '))} <span class="badge ${s.status==='open'?'red':'gold'}">${esc(s.status)}</span></h3>
    <p class="mut">${esc(s.location_text||'')} · ${new Date(s.created_at).toLocaleString()}
    ${s.can_move?`<br>Truck: ${esc(s.can_move.replaceAll('_',' '))} · Weather: ${esc((s.weather||'').replaceAll('_',' '))} · Urgency: ${esc((s.urgency||'').replaceAll('_',' '))}`:''}
    ${s.conditions?`<br>Conditions: ${esc(s.conditions)}`:''}
    ${s.status==='open'?`<br>💵 Rescue pay: $150/hour for the miles from pickup to drop-off (60 miles = 1 hour), $150 minimum, +$75 if a chain pull-out is needed, plus a fuel surcharge — paid out of the down driver's load pay.`:''}
    ${s.lat?`<br>📍 <a target="_blank" href="https://maps.google.com/?q=${s.lat},${s.lng}">Live location</a>`:''}
    ${s.eta_minutes&&s.status==='claimed'?`<br>🚑 Rescue driver ETA: about ${s.eta_minutes} min`:''}</p>
    ${d?.sos_certified && s.driver_id!==d.id && s.status==='open'?`<button class="btn small" onclick="claimSOS('${s.id}')">Claim this rescue</button>`:''}
    ${d && s.claimed_by_driver_id===d.id && (s.status==='claimed'||s.status==='hooked')?`<div class="trackbox"><strong>Live tracking for this rescue</strong>
      <div id="share-status-sos-${s.id}" class="mut">${TRK.watch!=null&&TRK.sosId===s.id?'📍 Sharing your live location now.':'Not sharing right now.'}</div>
      <button class="btn small navy" onclick="toggleShare(${s.load_id?`'${s.load_id}'`:'null'},'${s.id}')">${TRK.watch!=null&&TRK.sosId===s.id?'⏸ Stop sharing':'▶ Share my location'}</button>
      <span class="mut">The driver you're rescuing, the shipper, and RailRunner can see it — nobody else.</span></div>`:''}
    ${d && s.claimed_by_driver_id===d.id && s.status==='claimed'?`<button class="btn small" onclick="hookedSOS('${s.id}')">🔗 I'm hooked — ready to go</button>`:''}
    ${d && s.claimed_by_driver_id===d.id && s.status==='hooked'?`<form onsubmit="return rescueSign(event,'${s.id}')">${field('Type full name to sign — accept the load','rescue_signature','required',true)}<button class="btn small">📄 Accept the transfer — sign</button></form>`:''}
    </div>`).join('')||'<p class="mut">No open SOS calls.</p>'}
  ${(mine||[]).length?`<h2>My SOS calls</h2>${mine.map(s=>`<div class="load"><span class="badge ${s.status==='open'?'red':s.status==='claimed'?'gold':'green'}">${esc(s.status)}</span> ${esc(s.reason.replaceAll('_',' '))} — ${esc(s.location_text||'')}</div>`).join('')}`:''}`;
  if(d) fillSOSNearby(d);
  const f=document.getElementById('sos');
  if(f)f.onsubmit=async e=>{e.preventDefault();
    if(!isApproved(d))return say('SOS coverage turns on once your driver application is approved.',false);
    const o=clean(formData(e.target));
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
window.toggleSOS=async()=>{
  const d=await myDriver(); if(!d) return;
  const {error}=await sb.from('drivers').update({sos_on:!d.sos_on}).eq('id',d.id);
  if(error) return say(error.message,false);
  say(d.sos_on?'SOS off. You no longer show as an available rescuer.':'SOS on. Nearby drivers can see you, and you can claim rescues.');
  render();
};
async function fillSOSNearby(d){
  const slot=document.getElementById('sos-nearby'); if(!slot) return;
  const {data,error}=await sb.rpc('sos_nearby');
  if(error){ slot.innerHTML=''; return; }
  const others=(data||[]).filter(x=>x.driver_id!==d.id);
  const mine=(data||[]).find(x=>x.driver_id===d.id);
  const dist=x=> d.current_lat!=null&&x.lat!=null? Math.round(havKm(d.current_lat,d.current_lng,x.lat,x.lng)*0.621) : null;
  slot.innerHTML=`<div class="card"><h2>SOS drivers in your area</h2>
  <p class="sub">${others.length?`<b>${others.length}</b> SOS driver${others.length===1?'':'s'} on right now${mine?' — including you':''}. Like rideshare: these are certified drivers with SOS turned on, ready to rescue a load.`:'No other SOS drivers are on in your area right now. When certified drivers turn their SOS on, they show up here.'}</p>
  ${others.map(x=>{const mi=dist(x);return `<div class="load"><span class="badge red">SOS</span> <strong>${esc(x.legal_name)}</strong> <span class="mut">${mi!=null?`· about ${mi} mi away`:''} · ${x.rescues_done||0} rescues · last seen ${x.location_updated_at?new Date(x.location_updated_at).toLocaleTimeString():'—'}</span></div>`}).join('')}
  </div>`;
}
async function vSOSApply(){
  const d = profile?.role==='driver' ? await myDriver() : null;
  if(!d){ app.innerHTML='<h1>Become an SOS driver</h1><p class="sub">Drivers apply from their account.</p>'; return; }
  if(d.sos_certified){ app.innerHTML=`<h1>Become an SOS driver</h1><div class="card"><p class="sub">You are already SOS certified. Turn your SOS on from the SOS page and you're rescuing.</p><button class="btn" onclick="go('sos')">Go to SOS</button></div>`; return; }
  const {data:pending}=await sb.from('sos_applications').select('*').eq('driver_id',d.id).eq('status','pending').limit(1).maybeSingle();
  if(pending){ app.innerHTML=`<h1>Become an SOS driver</h1><div class="card"><h2>Application in</h2><p class="sub">Your SOS application went in on ${new Date(pending.created_at).toLocaleDateString()} and is being reviewed. We reply by email.</p><button class="btn ghost" onclick="go('sos')">Back to SOS</button></div>`; return; }
  app.innerHTML=`<h1>Become an SOS driver</h1>
  <p class="sub">The standard driver application, SOS edition — carrier, authority, insurance, and work history. Free to apply right now; the certification fee starts when the platform launches. SOS drivers also buy their rescue chains through RailRunner partners once certified.</p>
  <form id="sosapply-form"><div class="card">
  ${field('Carrier / company name','carrier_name','required',true)}
  ${field('US DOT number','dot_number','required',true)}
  ${field('MC number','mc_number')}
  ${field('Insurance company','insurance_company','required',true)}
  ${field('Insurance policy number','insurance_policy')}
  ${area('Work history — last 3 years','work_history','One per line: company, position, dates')}
  ${field('Equipment you run','equipment','placeholder="For example: 2021 Freightliner, intermodal, reefer"')}
  <label>Do you own heavy-duty rescue chains?</label>
  <select name="has_chains"><option value="no">No — I will get them through a RailRunner partner</option><option value="yes">Yes, I own a set</option></select>
  <label style="display:block;margin-top:10px"><input type="checkbox" required style="width:auto"> I certify this information is true and I agree to RailRunner's SOS rules: when I accept a rescue I go, and the paperwork transfers only when I'm hooked and both drivers sign.</label>
  ${field('Type your full legal name to sign','signature','required',true)}
  <button class="btn navy">Submit my SOS application</button>
  <button type="button" class="btn ghost" onclick="go('sos')">Back</button>
  </div></form>`;
  document.getElementById('sosapply-form').onsubmit=async e=>{ e.preventDefault();
    const o=clean(formData(e.target));
    const {error}=await sb.from('sos_applications').insert({driver_id:d.id, owner_id:user.id,
      carrier_name:o.carrier_name||'', dot_number:o.dot_number||'', mc_number:o.mc_number||'',
      insurance_company:o.insurance_company||'', insurance_policy:o.insurance_policy||'',
      work_history:o.work_history||'', equipment:o.equipment||'',
      has_chains:o.has_chains==='yes', signature:o.signature||''});
    if(error) return say(error.message,false);
    say('SOS application in. We review every application by hand and reply by email.');
    go('sos');
  };
}

window.claimSOS=async id=>{
  const d=await myDriver();
  if(!d?.sos_certified)return say('SOS rescues are for approved, SOS-certified drivers.',false);
  const br=blockedReason(d);
  if(br)return say('You cannot claim an SOS rescue right now: '+br+'. Renew the credential in My credentials to get cleared.',false);
  const claim=async(lat,lng)=>{
    const {error}=await sb.from('sos_requests')
      .update({claimed_by_driver_id:d.id,status:'claimed',claimed_at:new Date().toISOString(),rescue_lat:lat,rescue_lng:lng})
      .eq('id',id).eq('status','open');
    if(error)return say(error.message,false);
    const {data:s}=await sb.from('sos_requests').select('lat,lng').eq('id',id).maybeSingle();
    if(lat!=null&&s?.lat!=null){
      const mins=Math.max(1,Math.round(etaMinutes(havKm(lat,lng,s.lat,s.lng),null)));
      await sb.from('sos_requests').update({eta_minutes:mins}).eq('id',id);
    }
    say('Rescue claimed. Head to the driver — live location is on the board. Share your location from the rescue card so the driver and shipper can watch you coming. Documents transfer when you are hooked.');render();};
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
    if(TRK.loadId===s.load_id&&TRK.driver&&TRK.driver.id===s.driver_id) stopShare();
    say('Transfer complete. Load and BOL are now on you — deliver it. The rescue is counted on both drivers\' records.');}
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
  app.innerHTML=`<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Barlow:wght@400;500;600;700&family=Barlow+Semi+Condensed:wght@500;600;700&display=swap" rel="stylesheet">
  <style>
  #qwrap{font-family:'Barlow',sans-serif;color:#33475B}
  #qwrap h1{font-family:'Barlow Semi Condensed',sans-serif;color:#12222F}
  #qwrap .card{border-radius:18px;box-shadow:0 10px 30px rgba(10,37,64,.10);border-color:#DBE3EA}
  #qwrap label{color:#12222F;font-size:15px}
  #qwrap input,#qwrap select{border:1.5px solid #DBE3EA;border-radius:12px;padding:12px 14px;min-height:48px}
  #qwrap input:focus,#qwrap select:focus{border-color:#1668C4;outline:3px solid rgba(22,104,196,.35)}
  #qwrap .btn{background:#F26A1B;color:#fff;border-radius:14px}
  #qwrap .btn:hover{background:#D9540D}
  #qwrap .btn.navy{background:#0A2540;color:#fff}
  #qwrap .btn.ghost{background:#E8EEF4;border:0;color:#12222F}
  #qwrap .chip{background:#EEF3F8;border:1.5px solid #DBE3EA;color:#12222F;border-radius:999px;padding:9px 16px;font-weight:600;font-size:16px;cursor:pointer;font-family:'Barlow',sans-serif;min-height:44px}
  #qwrap .chip.on{background:#0A2540;border-color:#0A2540;color:#fff}
  #qwrap .msg.ok{background:#E2F4E9;color:#14703D}
  </style>
  <div id="qwrap"><h1>Get your all-in estimate</h1>
  <p class="sub">Full pickup address, full delivery address, container size, and date — you'll see an estimated all-in price right here, and your guaranteed quote will be sent to your email.</p>
  <div class="card" style="max-width:680px"><form id="q">
  <div class="grid">
    <div>${field('Pickup street address','origin_address','placeholder="123 Peachtree Industrial Blvd"',true)}${field('Pickup city','origin_city','placeholder="Atlanta"',true)}${field('Pickup state','origin_state','placeholder="GA"',true)}${field('Pickup ZIP','origin_zip','placeholder="30341" inputmode="numeric"',true)}</div>
    <div>${field('Delivery street address','dest_address','placeholder="456 Broad Street"',true)}${field('Delivery city','dest_city','placeholder="Philadelphia"',true)}${field('Delivery state','dest_state','placeholder="PA"',true)}${field('Delivery ZIP','dest_zip','placeholder="19113" inputmode="numeric"',true)}</div>
  </div>
  <label>Container size <span class="req">*</span></label>
  <div id="q-size-chips" style="display:flex;gap:9px;flex-wrap:wrap">${SIZES.map((s,i)=>`<button type="button" class="chip${i===0?' on':''}" data-size="${esc(s)}">${esc(s)}</button>`).join('')}</div>
  <input type="hidden" name="container_size" id="q-size" value="${esc(SIZES[0])}">
  <label>Live or drop?</label>
  <div id="q-pickup-chips" style="display:flex;gap:9px;flex-wrap:wrap">${[['live','Live — driver waits'],['drop','Drop — pick up when ready']].map(([v,t],i)=>`<button type="button" class="chip${i===0?' on':''}" data-pickup="${v}">${t}</button>`).join('')}</div>
  <input type="hidden" name="pickup_type" id="q-pickup" value="live">
  <p class="mut" id="q-pickup-note" style="margin:6px 0 0">Live load: the driver waits while the container is loaded.</p>
  ${field('Ship date','ship_date','type="date"')}
  ${field('Weight (lbs) — if you know it','weight_lbs','type="number" min="0" placeholder="e.g. 32000"')}
  <label>How often do you have this lane?</label>
  <select name="ship_frequency" id="q-freq"><option value="one_time">Single load</option><option value="weekly">Every week</option><option value="custom">Other — type in how often</option></select>
  <div id="q-freq-wrap" class="hidden" style="margin-top:8px">
    <div style="display:flex;gap:8px;align-items:center">
      <input name="ship_frequency_text" id="q-freq-text" placeholder="e.g. every three weeks, twice a month, three or four a month" style="flex:1">
      <button type="button" class="btn small ghost" id="q-freq-info" aria-label="More info" style="margin:0">ⓘ</button>
    </div>
    <p class="mut hidden" id="q-freq-note" style="margin:6px 0 0">Simply type in how often you run that lane — like every three weeks, twice a month, or three or four a month.</p>
  </div>
  ${profile?'':field('Your email (your guaranteed quote is sent here)','email','type="email"',true)}
  <button class="btn" style="width:100%;margin-top:16px">Get my estimate</button>
  </form><div id="qres"></div></div></div>`;
  applyDraft('q');
  const qSize=document.getElementById('q-size'),qChips=document.querySelectorAll('#q-size-chips .chip');
  if(qSize&&qChips.length){ const syncChips=()=>qChips.forEach(c=>c.classList.toggle('on',c.dataset.size===qSize.value)); qChips.forEach(c=>c.onclick=()=>{qSize.value=c.dataset.size;syncChips();}); syncChips(); }
  const qPickup=document.getElementById('q-pickup'),qPChips=document.querySelectorAll('#q-pickup-chips .chip'),qPNote=document.getElementById('q-pickup-note');
  const pickupNotes={live:'Live load: the driver waits while the container is loaded.',drop:"Drop: you have 48 hours to press the Pick up button to have the container picked up \u2014 after 48 hours, a fee will be charged."};
  if(qPickup&&qPChips.length){ const syncP=()=>{qPChips.forEach(c=>c.classList.toggle('on',c.dataset.pickup===qPickup.value)); if(qPNote){qPNote.textContent=pickupNotes[qPickup.value]||'';qPNote.style.color=qPickup.value==='drop'?'#1D9E57':'';qPNote.style.fontWeight=qPickup.value==='drop'?'700':'';}}; qPChips.forEach(c=>c.onclick=()=>{qPickup.value=c.dataset.pickup;syncP();}); syncP(); }
  const fq=document.getElementById('q-freq'),fqWrap=document.getElementById('q-freq-wrap'),fqInfo=document.getElementById('q-freq-info'),fqNote=document.getElementById('q-freq-note');
  if(fq&&fqWrap){ const syncFreq=()=>fqWrap.classList.toggle('hidden',fq.value!=='custom'); fq.onchange=syncFreq; syncFreq(); }
  if(fqInfo&&fqNote){ fqInfo.onclick=()=>fqNote.classList.toggle('hidden'); }
  document.getElementById('q').onsubmit=async e=>{
    e.preventDefault();
    const d=formData(e.target);const res=document.getElementById('qres');
    res.innerHTML='<p class="mut">Pricing your lane…</p>';
    // Weight rule (Daniel, Dec 28, 2026): no weight given = 45,000 lbs, handled quietly — no extra talk on the page.
    const wAssumed=!d.weight_lbs; const wLbs=wAssumed?45000:+d.weight_lbs;
    // Ship frequency (Daniel, Dec 28, 2026): single load, every week, or the shipper types in how often.
    const freqVal=d.ship_frequency==='custom'?(d.ship_frequency_text||'custom'):d.ship_frequency||null;
    const {data,error}=await sb.rpc('get_quote',{p_origin_city:d.origin_city,p_origin_state:d.origin_state,p_dest_city:d.dest_city,p_dest_state:d.dest_state,p_size:d.container_size});
    if(error){res.innerHTML=`<p class="msg err" style="display:block">We couldn't price that lane automatically. Email <a href="mailto:railrunner@my2cents.solutions">railrunner@my2cents.solutions</a> and we'll send your guaranteed quote.</p>`;return}
    if(data!=null){
      // Estimate model (Daniel, Dec 28, 2026): the on-screen number is an estimate; the guaranteed quote goes by email.
      // Save as a new request so it lands in the admin quote list as work to send — a weekly shipper is a recurring lead.
      const qEmail=profile?.email||d.email||'';
      await sb.from('quote_requests').insert({profile_id:user?.id||null,email:qEmail,origin_address:d.origin_address,origin_city:d.origin_city,origin_state:d.origin_state,origin_zip:d.origin_zip,dest_address:d.dest_address,dest_city:d.dest_city,dest_state:d.dest_state,dest_zip:d.dest_zip,container_size:d.container_size,ship_date:d.ship_date||null,weight_lbs:wLbs,weight_assumed:wAssumed,ship_frequency:freqVal,pickup_type:d.pickup_type||'live'});
      res.innerHTML=`<div class="msg ok">Your estimated all-in rate: <strong style="font-size:24px">${money(data)}</strong><br>One estimated price — pickup to delivery, everything in, with live tracking and SOS rescue standing behind the load.<br>Your guaranteed quote will be sent to ${esc(qEmail||'your email')}.
      ${profile?.role==='shipper'?' <button class="btn small navy" onclick="go(\'shipper\')">Book this lane</button>':''}</div>`;return}
    const email=profile?.email||d.email||'';
    const {error:e2}=await sb.from('quote_requests').insert({profile_id:user?.id||null,email,origin_address:d.origin_address,origin_city:d.origin_city,origin_state:d.origin_state,origin_zip:d.origin_zip,dest_address:d.dest_address,dest_city:d.dest_city,dest_state:d.dest_state,dest_zip:d.dest_zip,container_size:d.container_size,ship_date:d.ship_date||null,weight_lbs:wLbs,weight_assumed:wAssumed,ship_frequency:freqVal,pickup_type:d.pickup_type||'live'});
    res.innerHTML=e2
      ?`<p class="msg err" style="display:block">Something went wrong saving your request. Email <a href="mailto:railrunner@my2cents.solutions">railrunner@my2cents.solutions</a> with your lane and we'll price it.</p>`
      :`<div class="msg ok">We'll price this lane by hand and email your guaranteed quote to ${esc(email)} — the number we email is the number you pay.</div>`;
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
  <p class="sub">${audience==='driver'?'One plan keeps you on the platform: you stay visible, you see the other drivers, and SOS runs both ways — you can get rescued, and you can rescue.':'A RailRunner plan is how your company books loads, tracks them live, and gets support.'}</p>
  ${current?`<div class="card"><h2>Your plan</h2>
    <p><span class="badge gold">${esc(current.subscription_plans?.name||'Plan')}</span> <span class="badge">${esc(current.status.replace('_',' '))}</span></p>
    ${current.status==='pending_payment'?'<p class="mut">Billing is not turned on yet. RailRunner confirms your plan with you before any charge — nothing is charged today.</p>':''}</div>`:''}
  <div class="grid">${(plans||[]).map(p=>`<div class="card"><h2>${esc(p.name)}</h2>
    <p style="font-size:26px;font-weight:800;color:var(--navy);margin:4px 0">${p.price_cents===0?(audience==='driver'?'<span style="font-size:22px;font-weight:800;color:#C62828;text-decoration:line-through">$10.99</span> <span style="font-size:26px;font-weight:800;color:var(--green)">FREE</span><br><span class="badge red">Free for the first 50 drivers</span>':'<span style="font-size:22px">Free</span>'):p.price_cents!=null?money(p.price_cents)+' <span class="mut" style="font-size:15px;font-weight:600">/ month</span>':'<span style="font-size:19px">Priced by company size</span>'}</p>
    <p class="sub">${esc(p.features)}</p>
    <button class="btn" onclick="choosePlan('${p.id}')" ${current?.plan_id===p.id?'disabled':''}>${current?.plan_id===p.id?'Your plan':'Choose this plan'}</button></div>`).join('')||'<p class="mut">Plans are being set up — check back shortly.</p>'}</div>
  ${audience==='driver'?`<div class="card" style="margin-top:14px"><h2>How the price climbs</h2>
  <p><span class="badge red">You are here</span> <b>First 50 drivers — FREE</b> <span class="mut">($10.99 struck through — the first 50 ride free until regular pricing starts; then your price is $10.99/month, never $24.99, and you get an alert before it changes)</span></p>
  <p><b>Drivers 51–150 — $10.99/month</b> <span class="mut">locked at that price for as long as you stay</span></p>
  <p><b>After 150 drivers — $24.99/month</b> <span class="mut">for new drivers joining then</span></p></div>`:''}`;
}
window.choosePlan=async id=>{
  await sb.from('subscriptions').update({status:'cancelled',updated_at:new Date().toISOString()})
    .eq('profile_id',user.id).in('status',['pending_payment','active','trialing']);
  const {data:planRow}=await sb.from('subscription_plans').select('price_cents').eq('id',id).single();
  const isFree=!!planRow&&planRow.price_cents===0;
  const {data:sub,error}=await sb.from('subscriptions').insert({profile_id:user.id,plan_id:id,status:isFree?'active':'pending_payment',provider:isFree?'none':'stripe'}).select().single();
  if(error)return say(error.message,false);
  if(isFree){ say("You're in — the first 50 drivers ride free. Welcome to RailRunner."); render(); return; }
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
  window._pays=pays||[]; window._payLoadMap=loadMap;
  app.innerHTML=`<h1>My pay</h1>
  <p class="sub">Every delivered load releases a pay record here. Cash out anytime — instantly to your debit card, or free on the standard schedule.</p>
  ${!d.stripe_account_id?`<div class="card"><h2>Set up payouts first</h2>
    <p class="sub">RailRunner pays through Stripe. Set up your payout account once and your money can actually reach you.</p>
    <button class="btn" onclick="go('credentials')">Set up payouts in My credentials</button></div>`
  :!d.stripe_payouts_enabled?`<div class="card"><h2>Stripe setup not finished</h2>
    <p class="sub">Your payout account is started but Stripe still needs a few details before money can move.</p>
    <button class="btn" onclick="stripeOnboard()">Finish Stripe setup</button></div>`:''}
  ${payBreakdownHTML()}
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
  payGo('week');
}
/* ---------------- Driver pay breakdown: periods + drill-down ----------------
   Same behavior as the driver demo (Daniel, Dec 31, 2026): Day / Week /
   Month / Year buttons radiate light green one to the other; tap a month,
   week, or day to open it; every level's rows add up to the total above
   it. Computed from the driver's real driver_payments records, grouped
   by pay record date. */
let payState=null, payStack=[];
function payDayOf(iso){ const d=new Date(iso); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
function payAddDays(d,n){ const x=new Date(d); x.setDate(x.getDate()+n); return x; }
function payMondayOf(d){ const x=new Date(d); x.setDate(x.getDate()-((x.getDay()+6)%7)); return x; }
function payInRange(start,end){ return (window._pays||[]).filter(p=>{ const t=payDayOf(p.created_at); return t>=start && t<end; }); }
function paySumCents(list){ return list.reduce((s,p)=>s+(p.amount_cents||0),0); }
function payBreakdownHTML(){ return `<div class="card"><h2>💰 Pay breakdown</h2>
  <div class="payseg" id="payseg">
    <button data-p="day" onclick="payGo('day')">Day</button>
    <button data-p="week" onclick="payGo('week')">Week</button>
    <button data-p="month" onclick="payGo('month')">Month</button>
    <button data-p="year" onclick="payGo('year')">Year</button>
  </div>
  <div id="payview"></div></div>`; }
window.payGo=function(period){
  const now=new Date(); const today=new Date(now.getFullYear(),now.getMonth(),now.getDate());
  payStack=[];
  if(period==='day') payState={level:'day',start:today,end:payAddDays(today,1),label:'Today'};
  else if(period==='week'){ const m=payMondayOf(today); payState={level:'week',start:m,end:payAddDays(m,7),label:'This week'}; }
  else if(period==='month'){ payState={level:'month',start:new Date(today.getFullYear(),today.getMonth(),1),end:new Date(today.getFullYear(),today.getMonth()+1,1),label:'This month'}; }
  else { payState={level:'year',start:new Date(today.getFullYear(),0,1),end:new Date(today.getFullYear()+1,0,1),label:'This year'}; }
  renderPayBreakdown();
};
window.payDrill=function(level,startISO,endISO,label){
  payStack.push(payState);
  payState={level:level,start:new Date(startISO),end:new Date(endISO),label:label};
  renderPayBreakdown();
};
window.payBack=function(){ if(payStack.length){ payState=payStack.pop(); renderPayBreakdown(); } };
function renderPayBreakdown(){
  const el=document.getElementById('payview'); if(!el||!payState) return;
  document.querySelectorAll('#payseg button').forEach(b=>b.classList.toggle('active', b.dataset.p===payState.level));
  const level=payState.level, start=payState.start, end=payState.end, label=payState.label;
  const list=payInRange(start,end), total=paySumCents(list);
  const fmtD=d=>d.toLocaleDateString('en-US',{month:'short',day:'numeric'});
  let rows='';
  if(level==='day'){
    rows = list.length ? list.map(p=>{ const l=(window._payLoadMap||{})[p.load_id]; return `<div class="payrow"><div class="payrow-t"><strong>${esc(l?.load_number||'Load')}</strong><br><span class="mut">${l?esc(l.pickup_text)+' → '+esc(l.delivery_text):''}</span></div><span class="badge ${p.status==='paid'?'green':'gold'}">${esc(p.status)}</span><strong>${money(p.amount_cents)}</strong></div>`; }).join('')
      : '<p class="sub">No pay records on this day.</p>';
  } else {
    let subs=[];
    if(level==='week'){ for(let i=0;i<7;i++){ const s=payAddDays(start,i); subs.push({level:'day',start:s,end:payAddDays(s,1),label:s.toLocaleDateString('en-US',{weekday:'short'})+' · '+fmtD(s)}); } }
    else if(level==='month'){ let s=payMondayOf(start); while(s<end){ const we=payAddDays(s,7); subs.push({level:'week',start:new Date(Math.max(s,start)),end:new Date(Math.min(we,end)),label:'Week of '+fmtD(s)}); s=we; } }
    else if(level==='year'){ for(let m=0;m<12;m++){ subs.push({level:'month',start:new Date(start.getFullYear(),m,1),end:new Date(start.getFullYear(),m+1,1),label:new Date(start.getFullYear(),m,1).toLocaleDateString('en-US',{month:'long'})}); } }
    rows = subs.map(sp=>{ const sl=payInRange(sp.start,sp.end), st=paySumCents(sl); return `<div class="payrow tap" onclick="payDrill('${sp.level}','${sp.start.toISOString()}','${sp.end.toISOString()}','${sp.label}')"><div class="payrow-t"><strong>${sp.label}</strong><br><span class="mut">${sl.length} pay record${sl.length===1?'':'s'}</span></div><strong>${money(st)}</strong><span class="paychev">›</span></div>`; }).join('');
  }
  el.innerHTML=`${payStack.length?'<button class="btn small ghost" onclick="payBack()" style="margin:0 0 10px">‹ Back</button>':''}
  <div class="paytotal"><div class="paytotal-l">${esc(label)}</div><div class="paytotal-v">${money(total)}</div><div class="paytotal-n">${list.length} pay record${list.length===1?'':'s'} · by pay record date</div></div>
  <div style="margin-top:10px">${rows}</div>
  ${level!=='day'?'<p class="sub" style="margin-top:8px">Tap a row to open it — every level adds up to the total above it.</p>':''}`;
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

/* -------- Join as a driver: three options (Daniel, Dec 28, 2026) --------
   Waiting list (existing form page), short application, complete
   (industry-standard) application. Short + complete save to
   driver_applications. Account creation stays one tap away. */
function vJoinDrv(){
  app.innerHTML = `<h1>Join RailRunner — Drivers</h1><p class="sub">Two ways in — pick the one that fits where you are.</p>
  <div class="grid join2">
    <div class="card"><h2>Short application</h2><p class="sub">The quick way in. A few basics about you, your CDL and your experience — about two minutes.</p>
    <button class="btn lite" onclick="go('dappshort')">Start short</button></div>
    <div class="card"><h2>Complete application</h2><p class="sub">The full industry-standard driver application — license, experience, driving record and work history. Fill it out once and you're set up to drive.</p>
    <button class="btn lite" onclick="go('dappfull')">Start complete</button></div>
  </div>
  <p class="mut" style="margin-top:14px">Ready to create your account instead? <a href="#" onclick="go('join');return false">Create your driver account</a></p>`;
}
let dAppKind='';
async function submitDApp(kind, top, details){
  const {error} = await sb.from('driver_applications').insert({kind, full_name:top.full_name||'', email:top.email||'', phone:top.phone||'', details});
  if(error) return say(error.message,false);
  dAppKind = kind; view='dappdone'; render();
}
function vDAppDone(){
  app.innerHTML = `<h1>Application received</h1><div class="card" style="max-width:560px">
  <p>Thanks — your ${dAppKind==='full'?'complete':'short'} driver application is in. We review every application by hand and reply by email.</p>
  <p class="mut">RailRunner launches in 2027. Approved drivers get early access — and certified SOS drivers get trained first.</p>
  <button class="btn navy" onclick="go('home')">Back to start</button></div>`;
}
function vDriverShort(){
  app.innerHTML = `<h1>Short driver application</h1><p class="sub">About two minutes. We reply by email.</p>
  <div class="card" style="max-width:560px"><form id="f">
  ${field('Full name','full_name','autocomplete="name"',true)}
  ${field('Email','email','type="email" autocomplete="email"',true)}
  ${field('Phone','phone','type="tel" autocomplete="tel"',true)}
  ${field('City you run from','city')}
  ${field('State','state')}
  ${sel('CDL class','cdl_class',[['A','Class A'],['B','Class B'],['C','Class C']],true)}
  ${field('Endorsements (for example HazMat, Tanker)','endorsements')}
  ${sel('Years of CDL experience','years_exp',[['0-1','Under 1 year'],['1-3','1–3 years'],['3-5','3–5 years'],['5-10','5–10 years'],['10+','10+ years']],true)}
  ${sel('You are a','driver_type',[['owner_operator','Owner-operator — my own truck'],['company_driver','Company driver'],['leased_on','Owner-operator leased on to a carrier']],true)}
  ${field('Equipment you haul (for example containers, reefer, flatbed)','equipment')}
  ${field('Usual lanes (for example Atlanta to Philadelphia)','lanes')}
  ${sel('TWIC card','twic',[['yes','Yes'],['no','No']])}
  ${ta('Anything else we should know?','notes')}
  <button class="btn" style="width:100%">Send my application</button></form></div>`;
  document.getElementById('f').onsubmit = e=>{ e.preventDefault(); const d=formData(e.target);
    submitDApp('short', d, {city:d.city||'', state:d.state||'', cdl_class:d.cdl_class||'', endorsements:d.endorsements||'', years_exp:d.years_exp||'', driver_type:d.driver_type||'', equipment:d.equipment||'', lanes:d.lanes||'', twic:d.twic||'', notes:d.notes||''}); };
}
function vDriverFull(){
  const equip = ['Tractor-trailer (semi)','Intermodal containers','Reefer','Flatbed','Tanker','Straight truck','Step deck / heavy haul'];
  app.innerHTML = `<h1>Complete driver application</h1><p class="sub">The full industry-standard application. Fill it out once and you're set up to drive.</p>
  <div class="card" style="max-width:640px"><form id="f">
  ${grp('Personal information')}
  ${field('Full legal name','full_name','autocomplete="name"',true)}
  ${field('Date of birth','dob','type="date"',true)}
  ${field('Social Security number — LAST 4 digits only','ssn_last4','maxlength="4" inputmode="numeric"')}
  <p class="mut" style="margin:-4px 0 6px">Last 4 only — never type your full Social Security number here.</p>
  ${field('Street address','address','autocomplete="street-address"',true)}
  ${field('City','city',true)}
  ${field('State','state',true)}
  ${field('ZIP','zip',true)}
  ${field('Years at this address','years_at_address','type="number" min="0"')}
  ${field('Email','email','type="email" autocomplete="email"',true)}
  ${field('Phone','phone','type="tel" autocomplete="tel"',true)}
  ${field('Emergency contact name','emergency_name')}
  ${field('Emergency contact phone','emergency_phone','type="tel"')}
  ${grp('License')}
  ${field('CDL number','cdl_number',true)}
  ${field('CDL state','cdl_state',true)}
  ${sel('CDL class','cdl_class',[['A','Class A'],['B','Class B'],['C','Class C']],true)}
  ${field('Endorsements (for example HazMat, Tanker, Doubles)','endorsements')}
  ${field('CDL expiration date','cdl_exp','type="date"')}
  ${sel('TWIC card','twic',[['yes','Yes'],['no','No']])}
  ${sel('DOT medical card','medical',[['yes','Yes — current'],['no','No']])}
  ${field('Medical card expiration','medical_exp','type="date"')}
  ${sel('Has any license ever been denied, suspended or revoked?','license_action',[['no','No'],['yes','Yes']])}
  ${ta('If yes, explain','license_action_explain')}
  ${grp('Experience')}
  ${sel('Years of CDL experience','years_exp',[['0-1','Under 1 year'],['1-3','1–3 years'],['3-5','3–5 years'],['5-10','5–10 years'],['10+','10+ years']],true)}
  ${field('Approximate total miles driven','total_miles')}
  ${sel('You are a','driver_type',[['owner_operator','Owner-operator — my own truck'],['company_driver','Company driver'],['leased_on','Owner-operator leased on to a carrier']],true)}
  ${field('Your truck — year and make (owner-operators)','truck')}
  ${field('Current company / carrier','current_carrier')}
  <label>Equipment you have driven</label><div class="chkrow">${equip.map(x=>`<label><input type="checkbox" name="equip" value="${x}">${x}</label>`).join('')}</div>
  ${grp('Driving record — last 3 years')}
  ${ta('Accidents — dates and what happened, or write None','accidents')}
  ${ta('Traffic violations and convictions — dates and charges, or write None','violations')}
  ${sel('Ever had a DUI / DWI?','dui',[['no','No'],['yes','Yes']])}
  ${ta('If yes, explain','dui_explain')}
  ${grp('Employment history — last 3 years')}
  ${field('Employer 1 — company name','emp1_name')}
  ${field('Position','emp1_position')}
  ${field('From — to (dates)','emp1_dates')}
  ${field('Reason for leaving','emp1_reason')}
  ${field('Employer 2 — company name','emp2_name')}
  ${field('Position','emp2_position')}
  ${field('From — to (dates)','emp2_dates')}
  ${field('Reason for leaving','emp2_reason')}
  ${field('Employer 3 — company name','emp3_name')}
  ${field('Position','emp3_position')}
  ${field('From — to (dates)','emp3_dates')}
  ${field('Reason for leaving','emp3_reason')}
  ${grp('Agreement')}
  <label style="display:flex;gap:9px;align-items:flex-start"><input type="checkbox" required style="width:auto;margin-top:5px"><span>I confirm this information is accurate, and I authorize RailRunner to check my driving record (MVR) and background for driving work. <span class="req">*</span></span></label>
  ${field('Type your full name as your signature','signature','',true)}
  <button class="btn" style="width:100%;margin-top:14px">Send my complete application</button></form></div>`;
  document.getElementById('f').onsubmit = e=>{ e.preventDefault(); const d=formData(e.target);
    const details={...d, equip:[...e.target.querySelectorAll('input[name="equip"]:checked')].map(x=>x.value)};
    submitDApp('full', d, details); };
}

/* ---------------- Admin: launch features ---------------- */
async function adminExtras(){
  const el=document.getElementById('admin-extras'); if(!el) return;
  const [rc,qr,pl,su,pm,nt,pf,lm,dm,sa,da,rr,soa]=await Promise.all([
    sb.from('rate_cards').select('*').order('origin_city').order('container_size'),
    sb.from('quote_requests').select('*').order('created_at',{ascending:false}).limit(25),
    sb.from('subscription_plans').select('*').order('audience').order('sort'),
    sb.from('subscriptions').select('*,subscription_plans(name)').order('created_at',{ascending:false}).limit(50),
    sb.from('driver_payments').select('*').order('created_at',{ascending:false}).limit(50),
    sb.from('notifications').select('*').order('created_at',{ascending:false}).limit(25),
    sb.from('profiles').select('id,email,full_name,role'),
    sb.from('loads').select('id,load_number'),
    sb.from('drivers').select('id,legal_name'),
    sb.from('shipper_applications').select('*').order('created_at',{ascending:false}).limit(50),
    sb.from('driver_applications').select('*').order('created_at',{ascending:false}).limit(50),
    sb.from('driver_release_requests').select('*').order('created_at',{ascending:false}).limit(25),
    sb.from('sos_applications').select('*').order('created_at',{ascending:false}).limit(25)]);
  if(rc.error){el.innerHTML=`<div class="card"><h2>Launch features</h2>
    <p class="mut">The launch-features database update has not been applied yet. Run <strong>shippers/migrations/2026-12-21-launch-features.sql</strong> once in the Supabase SQL Editor to turn on the quote engine, notifications, plans, documents, credential checks, and pay records.</p></div>`;return}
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
    <span class="badge">${esc(q.container_size)}</span><span class="badge ${q.status==='new'?'gold':'green'}">${esc(q.status)}</span>${q.ship_frequency==='weekly'?'<span class="badge gold">Ships every week</span>':q.ship_frequency==='one_time'?'<span class="badge">Single load</span>':q.ship_frequency?`<span class="badge gold">Ships: ${esc(q.ship_frequency)}</span>`:''}${q.pickup_type==='drop'?'<span class="badge gold">Drop — pick up when ready</span>':q.pickup_type==='live'?'<span class="badge">Live — driver waits</span>':''}
    <p class="mut">${q.origin_address?`Pickup: ${esc(q.origin_address)}, ${esc(q.origin_city)}, ${esc(q.origin_state)} ${esc(q.origin_zip||'')}<br>`:''}${q.dest_address?`Delivery: ${esc(q.dest_address)}, ${esc(q.dest_city)}, ${esc(q.dest_state)} ${esc(q.dest_zip||'')}<br>`:''}${esc(q.email)}${q.ship_date?` · Ships ${esc(q.ship_date)}`:''}${q.weight_lbs?` · Weight ${Number(q.weight_lbs).toLocaleString()} lbs${q.weight_assumed?' (assumed max — none given)':''}`:''} · ${new Date(q.created_at).toLocaleString()}</p>
    ${q.status==='new'?`<button class="btn small" onclick="setQuoteStatus('${q.id}','priced')">Mark priced (rate emailed)</button>`:''}
    ${q.status!=='closed'?`<button class="btn small ghost" onclick="setQuoteStatus('${q.id}','closed')">Close</button>`:''}</div>`).join('')||'<p class="mut">No quote requests.</p>'}
  <h2>Shipper applications</h2>
  ${(sa&&sa.data||[]).map(a=>{const t=a.details||{};return `<div class="load"><strong>${esc(a.company_name)}</strong>
    <span class="badge ${a.kind==='full'?'gold':''}">${a.kind==='full'?'Complete application':'Short application'}</span><span class="badge ${a.status==='new'?'gold':a.status==='approved'?'green':''}">${esc(a.status)}</span>
    <p class="mut">${esc(a.contact_name)} · ${esc(a.email)} · ${esc(a.phone)}<br>${t.commodity?`Ships: ${esc(t.commodity)}`:''}${t.loads_week?` · ${esc(t.loads_week)} loads/week`:''}${t.city?` · ${esc(t.city)}${t.state?', '+esc(t.state):''}`:''}${t.address?`<br>${esc(t.address)}, ${esc(t.city||'')}, ${esc(t.state||'')} ${esc(t.zip||'')}`:''}${t.ein_last4?`<br>EIN last 4: ${esc(t.ein_last4)}`:''}${t.sizes&&t.sizes.length?` · Sizes: ${t.sizes.map(esc).join(', ')}`:''}${t.signature?`<br>Signed: ${esc(t.signature)}`:''} · ${new Date(a.created_at).toLocaleString()}</p>
    ${a.status==='new'?`<button class="btn small" onclick="setAppStatus('${a.id}','reviewed')">Mark reviewed</button>`:''}
    ${a.status!=='approved'?`<button class="btn small" onclick="setAppStatus('${a.id}','approved')">Approve</button>`:''}
    ${a.status!=='closed'?`<button class="btn small ghost" onclick="setAppStatus('${a.id}','closed')">Close</button>`:''}</div>`}).join('')||'<p class="mut">No shipper applications yet.</p>'}
  <h2>Driver applications</h2>
  ${(da&&da.data||[]).map(a=>{const t=a.details||{};return `<div class="load"><strong>${esc(a.full_name)}</strong>
    <span class="badge ${a.kind==='full'?'gold':''}">${a.kind==='full'?'Complete application':'Short application'}</span><span class="badge ${a.status==='new'?'gold':a.status==='approved'?'green':''}">${esc(a.status)}</span>
    <p class="mut">${esc(a.email)} · ${esc(a.phone)}${t.cdl_class?`<br>CDL Class ${esc(t.cdl_class)}`:''}${t.years_exp?` · ${esc(t.years_exp)} years experience`:''}${t.driver_type?` · ${esc(t.driver_type)}`:''}${t.city?`<br>${esc(t.city)}${t.state?', '+esc(t.state):''}`:''}${t.equipment?`<br>Equipment: ${esc(t.equipment)}`:''}${t.equip&&t.equip.length?`<br>Equipment: ${t.equip.map(esc).join(', ')}`:''}${t.endorsements?` · Endorsements: ${esc(t.endorsements)}`:''}${t.ssn_last4?`<br>SSN last 4: ${esc(t.ssn_last4)}`:''}${t.signature?`<br>Signed: ${esc(t.signature)}`:''} · ${new Date(a.created_at).toLocaleString()}</p>
    ${a.status==='new'?`<button class="btn small" onclick="setDAppStatus('${a.id}','reviewed')">Mark reviewed</button>`:''}
    ${a.status!=='approved'?`<button class="btn small" onclick="setDAppStatus('${a.id}','approved')">Approve</button>`:''}
    ${a.status!=='closed'?`<button class="btn small ghost" onclick="setDAppStatus('${a.id}','closed')">Close</button>`:''}</div>`}).join('')||'<p class="mut">No driver applications yet.</p>'}
  <h2>SOS driver applications</h2>
  ${(soa&&soa.data||[]).map(a=>`<div class="load"><strong>${esc(dName(a.driver_id))}</strong>
    <span class="badge ${a.status==='pending'?'gold':a.status==='approved'?'green':''}">${esc(a.status)}</span>
    <p class="mut">${esc(a.carrier_name)} · DOT ${esc(a.dot_number)}${a.mc_number?` · MC ${esc(a.mc_number)}`:''} · Insurance: ${esc(a.insurance_company)}${a.insurance_policy?` (${esc(a.insurance_policy)})`:''}<br>
    Equipment: ${esc(a.equipment||'—')} · Chains: ${a.has_chains?'owns a set':'will buy through a partner'} · Signed: ${esc(a.signature)}<br>
    Work history: ${esc(a.work_history||'—')}</p>
    ${a.status==='pending'?`<button class="btn small" onclick="setSOSApp('${a.id}','${a.driver_id}','approved')">Approve — certify SOS</button>
    <button class="btn small ghost" onclick="setSOSApp('${a.id}','${a.driver_id}','denied')">Deny</button>`:''}</div>`).join('')||'<p class="mut">No SOS applications.</p>'}
  <h2>Driver release requests</h2>
  ${(rr&&rr.data||[]).map(a=>`<div class="load"><strong>${esc(dName(a.driver_id))}</strong>
    <span class="badge ${a.status==='pending'?'gold':a.status==='approved'?'green':''}">${esc(a.status)}</span>
    <p class="mut">${a.reason?esc(a.reason)+' · ':''}Requested ${new Date(a.created_at).toLocaleString()}${a.decided_at?` · Decided ${new Date(a.decided_at).toLocaleString()}`:''}</p>
    ${a.status==='pending'?`<button class="btn small" onclick="setRelease('${a.id}','${a.driver_id}','approved')">Approve release</button>
    <button class="btn small ghost" onclick="setRelease('${a.id}','${a.driver_id}','denied')">Deny</button>`:''}</div>`).join('')||'<p class="mut">No release requests.</p>'}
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
  </table><p class="mut">Shipper prices are blank on purpose — set them by company size when you're ready.
  <p style="margin-top:10px"><button class="btn small navy" onclick="ladderStep('early')">Step 2 — first 50 full: turn on $10.99 Early</button>
  <button class="btn small" onclick="ladderStep('regular')">Step 3 — 150 drivers in: turn on $24.99, move the first 50 to $10.99 + alert them</button></p> Driver prices are Daniel's ladder: the first 50 drivers free, then $10.99/mo until 150 drivers, then $24.99/mo. Flip the active plan in this table as each step fills — the other two rows sit inactive, ready.</p></div>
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
window.setAppStatus=async(id,status)=>{
  const {error}=await sb.from('shipper_applications').update({status}).eq('id',id);
  if(error)return say(error.message,false);say('Application updated.');render();
};
window.setDAppStatus=async(id,status)=>{
  const {error}=await sb.from('driver_applications').update({status}).eq('id',id);
  if(error)return say(error.message,false);say('Application updated.');render();
};
window.ladderStep=async step=>{
  if(step==='regular'&&!confirm('Start regular pricing? New drivers will see $24.99. Every first-50 driver moves to the $10.99 Early plan and gets the alert email queued.'))return;
  if(step==='early'&&!confirm('First 50 full? The free plan turns off and new drivers see $10.99 Early. The first 50 keep riding free until regular pricing.'))return;
  const {data,error}=await sb.rpc(step==='early'?'start_early_pricing':'start_regular_pricing');
  if(error)return say(error.message,false);
  say(step==='early'?'Early pricing is on: new drivers see $10.99.':`Regular pricing is on: $24.99 for new drivers, and ${data} first-50 driver(s) moved to $10.99 with the alert queued.`);render();
};
window.setSOSApp=async(id,driverId,status)=>{
  const {error}=await sb.from('sos_applications').update({status,decided_at:new Date().toISOString()}).eq('id',id);
  if(error)return say(error.message,false);
  if(status==='approved'){
    const {error:e2}=await sb.from('drivers').update({sos_certified:true,status:'sos_certified'}).eq('id',driverId);
    if(e2)return say(e2.message,false);
  }
  say(status==='approved'?'Driver is now SOS certified.':'SOS application denied.');render();
};
window.setRelease=async(id,driverId,status)=>{
  const {error}=await sb.from('driver_release_requests').update({status,decided_at:new Date().toISOString()}).eq('id',id);
  if(error)return say(error.message,false);
  if(status==='approved'){
    const {error:e2}=await sb.from('drivers').update({released_at:new Date().toISOString(),on_duty:false}).eq('id',driverId);
    if(e2)return say(e2.message,false);
  }
  say(status==='approved'?'Driver released.':'Release denied.');render();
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
  <div id="dispatch"></div>
  <div id="appqueue"></div>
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
    fillScan(l,null);
    fillPod(l);
    fillChat(l.id);
  }
  adminExtras();
  fillDispatch();
  fillAppQueue();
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

/* =====================================================================
   PHASE 2 — live phone tracking, geofence, ETA, messages, POD,
   ratings, duty/HOS, shipper extras, admin dispatch.
   Location privacy: a driver's position is only ever written to
   driver_locations (RLS: that driver, the load's shipper, SOS parties
   on that load, admin) and only while the driver is sharing.
   ===================================================================== */
let viewTimer=null, liveMaps=[], dispatchMap=null;
const trackMaps={};
function clearView(){
  if(viewTimer){clearInterval(viewTimer);viewTimer=null}
  liveMaps.forEach(m=>{try{m.remove()}catch(_){}}); liveMaps=[];
  Object.keys(trackMaps).forEach(k=>delete trackMaps[k]);
  if(dispatchMap){try{dispatchMap.remove()}catch(_){}} dispatchMap=null;
  if(watchMap){try{watchMap.remove()}catch(_){}} watchMap=null;
  Object.keys(watchPins).forEach(k=>delete watchPins[k]);
}

/* ---------- geo math ---------- */
function havKm(lat1,lng1,lat2,lng2){
  const R=6371, dLa=(lat2-lat1)*Math.PI/180, dLo=(lng2-lng1)*Math.PI/180;
  const a=Math.sin(dLa/2)**2 + Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*Math.sin(dLo/2)**2;
  return 2*R*Math.asin(Math.sqrt(a));
}
// ETA in minutes. Uses the phone's live speed when the truck is moving,
// otherwise a conservative highway average.
function etaMinutes(distKm, speedKmh){
  const v=(speedKmh&&speedKmh>4)?speedKmh:65;
  return distKm/v*60;
}
function fmtDur(mins){
  if(mins==null||isNaN(mins)) return '—';
  mins=Math.round(mins);
  return mins<60 ? mins+' min' : Math.floor(mins/60)+'h '+(mins%60)+'m';
}

/* ---------- duty + hours of service ---------- */
const HOS_LONG_LOAD_MIN=240; // under 4 hours left = not offered new loads
function hosLeft(d){
  if(!d||d.hos_remaining_minutes==null) return null;
  if(!d.hos_set_at) return d.hos_remaining_minutes;
  const used=Math.floor((Date.now()-new Date(d.hos_set_at).getTime())/60000);
  return Math.max(0, d.hos_remaining_minutes-used);
}
function fmtHOS(mins){ return mins==null?'Not set':Math.floor(mins/60)+'h '+(mins%60)+'m'; }
function dutyCard(d){
  const hl=hosLeft(d);
  return `${downloadAppHTML()}<div class="card"><h2>Duty &amp; hours</h2>
  <p><span class="badge ${d.on_duty?'green':''}">${d.on_duty?'On duty':'Off duty'}</span>
  <span class="badge ${hl==null?'':hl<=60?'red':hl<HOS_LONG_LOAD_MIN?'gold':'green'}">Drive time left: ${fmtHOS(hl)}</span>
  ${d.rating_count?`<span class="badge">★ ${Number(d.rating_avg).toFixed(1)} (${d.rating_count} ratings)</span>`:''}</p>
  ${hl!=null&&hl<=60?`<p class="msg err" style="display:block">⚠️ Under an hour left on your clock. If you're on a load you can't finish, send an SOS — a certified driver will come and complete it while you rest.</p>`:''}
  ${hl!=null&&hl>60&&hl<HOS_LONG_LOAD_MIN?`<p class="mut">⚠️ Under ${HOS_LONG_LOAD_MIN/60} hours left — new loads are paused until you've rested and reset your clock. That's the fatigue rule: nobody runs on empty.</p>`:''}
  <button class="btn ${d.on_duty?'ghost':'navy'} small" onclick="toggleDuty()">${d.on_duty?'Go off duty':'Go on duty'}</button>
  <form onsubmit="return setHOS(event)" style="display:inline-block;margin-left:8px">
    <label style="display:inline;margin:0">Drive time left from your ELD (hours)</label>
    <input name="hours" type="number" step="0.25" min="0" max="14" placeholder="11" style="width:110px;display:inline-block">
    <button class="btn small">Set my hours</button></form>
  <p class="mut">Location sharing only runs while you're on duty and on a load, and only the people on that load can see it.</p></div>`;
}
window.toggleDuty=async()=>{
  const d=await myDriver(); if(!d) return;
  const nd=!d.on_duty;
  const {error}=await sb.from('drivers').update({on_duty:nd}).eq('id',d.id);
  if(error) return say(error.message,false);
  if(!nd) stopShare();
  say(nd?'You are on duty.':'You are off duty — location sharing is stopped.');
  render();
};
window.setHOS=async e=>{
  e.preventDefault();
  const hrs=parseFloat(e.target.hours.value);
  if(isNaN(hrs)) { say('Enter your remaining drive hours.',false); return false; }
  const d=await myDriver(); if(!d) return false;
  const {error}=await sb.from('drivers').update({hos_remaining_minutes:Math.round(hrs*60),hos_set_at:new Date().toISOString()}).eq('id',d.id);
  if(error){ say(error.message,false); return false; }
  say('Clock set: '+fmtHOS(Math.round(hrs*60))+' of drive time left.');
  render(); return false;
};

/* ---------- facility map pins (free OpenStreetMap lookup) ---------- */
window.geocodeFac=async btn=>{
  const f=btn.closest('form');
  const q=[f.address.value,f.city.value,f.state.value,f.zip.value].filter(Boolean).join(', ');
  if(!q) return say('Enter the address first.',false);
  const old=btn.textContent; btn.textContent='Finding…';
  try{
    const r=await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&q='+encodeURIComponent(q));
    const j=await r.json();
    if(j&&j[0]){ f.lat.value=j[0].lat; f.lng.value=j[0].lon; say('Map pin found — check the latitude and longitude, then save the location.'); }
    else say('That address was not found on the map. Enter latitude/longitude manually if you have them.',false);
  }catch(e){ say('Map lookup failed — enter latitude/longitude manually if you have them.',false); }
  btn.textContent=old;
};
window.pinFacility=async id=>{
  const {data:f}=await sb.from('facilities').select('*').eq('id',id).maybeSingle();
  if(!f) return;
  const q=[f.address,f.city,f.state,f.zip].filter(Boolean).join(', ');
  try{
    const r=await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&q='+encodeURIComponent(q));
    const j=await r.json();
    if(j&&j[0]){
      const {error}=await sb.from('facilities').update({lat:parseFloat(j[0].lat),lng:parseFloat(j[0].lon)}).eq('id',id);
      if(error) return say(error.message,false);
      say('Map pin saved for '+f.name+'.'); render();
    } else say('That address was not found on the map.',false);
  }catch(e){ say('Map lookup failed.',false); }
};

/* ---------- live location sharing (driver's phone) ---------- */
const TRK={watch:null,driver:null,loadId:null,sosId:null,load:null,facs:{},
  lastPos:null,lastSentAt:0,lastSentPos:null,lastEtaWrite:0,insidePickup:false,snooze:{},autoTried:false,
  batt:null,battPct:null,lastBattAlert:0,lastBattWrite:null};
const GEO_RADIUS_M=300;
window.toggleShare=async(loadId,sosId)=>{
  if(TRK.watch!=null&&TRK.loadId===loadId&&TRK.sosId===sosId){ stopShare(); say('Location sharing stopped.'); render(); return; }
  if(TRK.watch!=null) stopShare();
  await startShare(loadId,sosId);
};
async function startShare(loadId,sosId){
  const d=await myDriver();
  if(!d) return say('Enroll as a driver first.',false);
  if(!navigator.geolocation) return say('This phone or browser does not provide GPS location.',false);
  TRK.driver=d; TRK.loadId=loadId||null; TRK.sosId=sosId||null;
  TRK.insidePickup=false; TRK.lastSentAt=0; TRK.lastSentPos=null; TRK.load=null; TRK.facs={};
  if(!d.on_duty){ await sb.from('drivers').update({on_duty:true}).eq('id',d.id); d.on_duty=true; }
  if(TRK.loadId){
    const {data:l}=await sb.from('loads').select('*').eq('id',TRK.loadId).maybeSingle();
    TRK.load=l||null;
    if(l) TRK.facs=await facMap([l.pickup_facility_id,l.delivery_facility_id].filter(Boolean));
  }
  if(navigator.getBattery){ try{ TRK.batt=await navigator.getBattery();
    TRK.batt.addEventListener('levelchange',checkBattery);
    TRK.batt.addEventListener('chargingchange',checkBattery);
    checkBattery(); }catch(_){ TRK.batt=null; } }
  TRK.watch=navigator.geolocation.watchPosition(onPos,
    err=>{ say('Location problem: '+err.message+'. Check the phone\'s location permission for this site.',false); },
    {enableHighAccuracy:true,maximumAge:8000,timeout:20000});
  say('Sharing your live location. Keep this RailRunner page open on your phone while you\'re on the load — tracking pauses when the page closes.');
  render();
}
function stopShare(){
  if(TRK.watch!=null){ try{navigator.geolocation.clearWatch(TRK.watch)}catch(_){} TRK.watch=null; }
  TRK.loadId=null; TRK.sosId=null; TRK.load=null; hideGeoBanner();
}
function updateShareUI(c,note){
  const txt=note||`📍 Live — last sent ${new Date().toLocaleTimeString()}${c.accuracy?` · within ${Math.round(c.accuracy)} m`:''}${c.speed!=null&&c.speed>0.5?` · ${Math.round(c.speed*2.237)} mph`:''}`;
  ['share-status-'+TRK.loadId,'share-status-sos-'+TRK.sosId].forEach(id=>{
    const el=document.getElementById(id); if(el) el.textContent=txt;
  });
}
/* Low-battery guard (Daniel, Dec 28, 2026): under 30% and not charging,
   the driver gets told — charge phone, charge phone, charge phone — and
   the level rides to the drivers row so dispatch can see it coming. */
function checkBattery(){
  const b=TRK.batt; if(!b) return;
  const pct=Math.round(b.level*100); TRK.battPct=pct;
  const d=TRK.driver;
  if(d && TRK.lastBattWrite!==pct){ TRK.lastBattWrite=pct;
    sb.from('drivers').update({battery_pct:pct}).eq('id',d.id).then(()=>{}); }
  if(TRK.watch==null) return;
  if(pct<=30 && !b.charging){
    const now=Date.now();
    if(now-(TRK.lastBattAlert||0)>45*60000){ TRK.lastBattAlert=now;
      say('Charge phone, charge phone, charge phone — your battery is at '+pct+'%. Plug in now so your load stays tracked.', false);
    }
  }
}
async function onPos(pos){
  const c=pos.coords; TRK.lastPos=c; checkBattery();
  const now=Date.now();
  const moved=TRK.lastSentPos?havKm(TRK.lastSentPos.latitude,TRK.lastSentPos.longitude,c.latitude,c.longitude)*1000:99999;
  if(TRK.lastSentAt&&now-TRK.lastSentAt<20000&&moved<120){ updateShareUI(c); return; }
  TRK.lastSentAt=now; TRK.lastSentPos=c;
  const d=TRK.driver; if(!d) return;
  const {error}=await sb.from('driver_locations').insert({
    driver_id:d.id, load_id:TRK.loadId||null,
    lat:c.latitude, lng:c.longitude, speed:c.speed, heading:c.heading, accuracy:c.accuracy});
  if(error){ updateShareUI(c,'Location could not be sent — check your connection.'); return; }
  updateShareUI(c);
  if(TRK.loadId){ finalMileChecks(c); geofenceCheck(c); }
}
// Live ETA on the final mile; flips the load to "30 minutes away" the
// first moment the real ETA drops to 30 minutes.
async function finalMileChecks(c){
  const l=TRK.load; if(!l) return;
  const df=TRK.facs?.[l.delivery_facility_id];
  if(!df||df.lat==null) return;
  if(!['picked_up','in_route','thirty_min_away'].includes(l.status)) return;
  const dist=havKm(c.latitude,c.longitude,df.lat,df.lng);
  const mins=Math.round(etaMinutes(dist, c.speed!=null?c.speed*3.6:null));
  const now=Date.now();
  if(now-TRK.lastEtaWrite>60000||Math.abs((l.eta_minutes||0)-mins)>=2){
    TRK.lastEtaWrite=now; l.eta_minutes=mins;
    await sb.from('loads').update({eta_minutes:mins,eta_at:new Date().toISOString()}).eq('id',l.id);
  }
  if(l.status==='in_route'&&mins<=30){
    const {error}=await sb.from('loads').update({status:'thirty_min_away'}).eq('id',l.id).eq('status','in_route');
    if(!error){
      await sb.from('load_events').insert({load_id:l.id,step:'thirty_min_away',note:'Live ETA dropped to 30 minutes',created_by:user.id});
      l.status='thirty_min_away';
      say('You are 30 minutes out — the shipper and receiver have been updated.');
    }
  }
}
// Geofence prompts. Nothing changes silently: the driver always taps
// to confirm before a status moves.
function geofenceCheck(c){
  const l=TRK.load; if(!l||!TRK.facs) return;
  const pf=TRK.facs[l.pickup_facility_id], df=TRK.facs[l.delivery_facility_id];
  if(pf&&pf.lat!=null&&['assigned','driver_on_way','arriving_yard','arrived_yard'].includes(l.status)){
    const dp=havKm(c.latitude,c.longitude,pf.lat,pf.lng)*1000;
    if(dp<=GEO_RADIUS_M) TRK.insidePickup=true;
    else if(TRK.insidePickup&&dp>GEO_RADIUS_M+150){
      TRK.insidePickup=false;
      geoPrompt('pickup-'+l.id,'Looks like you left the pickup location with the load.','Mark picked up — in route',`geofenceDeparted('${l.id}')`);
    }
  }
  if(df&&df.lat!=null&&['in_route','thirty_min_away'].includes(l.status)){
    const dd=havKm(c.latitude,c.longitude,df.lat,df.lng)*1000;
    if(dd<=GEO_RADIUS_M)
      geoPrompt('dest-'+l.id,'You have arrived at the delivery location.','Complete the delivery',`geofenceArrived('${l.id}')`);
  }
}
function geoPrompt(key,text,btnLabel,onclick){
  if(TRK.snooze[key]&&TRK.snooze[key]>Date.now()) return;
  if(document.getElementById('geo-banner')) return;
  const div=document.createElement('div'); div.id='geo-banner';
  div.innerHTML=`<p>${esc(text)}</p><button class="btn small" onclick="${onclick}">${esc(btnLabel)}</button> <button class="btn small ghost" onclick="snoozeGeo('${key}')">Not yet</button>`;
  document.body.appendChild(div);
}
window.snoozeGeo=key=>{ TRK.snooze[key]=Date.now()+5*60000; hideGeoBanner(); };
function hideGeoBanner(){ document.getElementById('geo-banner')?.remove(); }
window.geofenceDeparted=async id=>{
  hideGeoBanner();
  const {error}=await sb.from('loads').update({status:'picked_up'}).eq('id',id);
  if(error) return say(error.message,false);
  await sb.from('load_events').insert({load_id:id,step:'picked_up',note:'Driver confirmed leaving pickup',created_by:user.id});
  const {error:e2}=await sb.from('loads').update({status:'in_route'}).eq('id',id);
  if(!e2) await sb.from('load_events').insert({load_id:id,step:'in_route',created_by:user.id});
  if(TRK.load&&TRK.load.id===id) TRK.load.status='in_route';
  say('Picked up and in route — the shipper and receiver can see it.');
  render();
};
window.geofenceArrived=id=>{ hideGeoBanner(); view='myloads'; render(); setTimeout(()=>focusPOD(id),400); };
window.focusPOD=id=>{
  const el=document.getElementById('pod-form-'+id);
  if(el) el.scrollIntoView({behavior:'smooth',block:'center'});
  else say('Open the delivery form on your load card in My loads.');
};

/* ---------- per-load extras: tracking box, POD, chat, rating, invoice ---------- */
async function fillExtras(l,ctx={}){
  fillTrackBox(l,ctx.driver||null);
  fillPod(l);
  fillChat(l.id);
  fillRating(l,ctx.driver||null);
  if(profile?.role==='shipper'&&l.status==='delivered') fillInvoice(l,ctx.rate);
}
function fillTrackBox(l,d){
  const el=document.getElementById('trackbox-'+l.id); if(!el) return;
  if(!d||l.assigned_driver_id!==d.id||l.status==='delivered'||l.status==='cancelled'){ el.innerHTML=''; return; }
  const sharing=TRK.watch!=null&&TRK.loadId===l.id;
  el.innerHTML=`<div class="trackbox"><strong>📍 Live tracking</strong>
  <div id="share-status-${l.id}" class="mut">${sharing?'Sharing your live location now.':'Not sharing right now.'}</div>
  <button class="btn small navy" onclick="toggleShare('${l.id}',null)">${sharing?'⏸ Stop sharing':'▶ Share my location'}</button>
  <div class="mut">Your phone sends your location while you are on this load. Only this load's shipper, the receiver, and RailRunner can see it — never other drivers, never the public. <strong>Keep this RailRunner page open on your phone while you're on the load</strong> — a web page can't keep sending once it's closed. Sharing stops when you tap stop, go off duty, or the load is delivered.</div></div>`;
}

/* ---------- proof of delivery ---------- */
const sigState={};
function wireSig(id){
  const cv=document.getElementById('sig-'+id); if(!cv) return;
  const ctx=cv.getContext('2d'); ctx.lineWidth=2; ctx.lineCap='round'; ctx.strokeStyle='#12222F';
  let down=false;
  const pt=e=>{ const r=cv.getBoundingClientRect();
    return [(e.clientX-r.left)*(cv.width/r.width),(e.clientY-r.top)*(cv.height/r.height)]; };
  cv.addEventListener('pointerdown',e=>{ down=true; sigState[id]=true; const [x,y]=pt(e); ctx.beginPath(); ctx.moveTo(x,y); try{cv.setPointerCapture(e.pointerId)}catch(_){} });
  cv.addEventListener('pointermove',e=>{ if(!down) return; const [x,y]=pt(e); ctx.lineTo(x,y); ctx.stroke(); });
  cv.addEventListener('pointerup',()=>{ down=false; });
  cv.addEventListener('pointercancel',()=>{ down=false; });
}
window.clearSig=id=>{
  const cv=document.getElementById('sig-'+id);
  if(cv) cv.getContext('2d').clearRect(0,0,cv.width,cv.height);
  sigState[id]=false;
};
async function fillPod(l){
  const el=document.getElementById('pod-'+l.id); if(!el) return;
  if(l.status==='delivered'){
    el.innerHTML=(l.pod_receiver_name||l.pod_at)
      ?`<div class="trackbox"><strong>✅ Proof of delivery</strong><div class="mut">Received by <strong>${esc(l.pod_receiver_name||'—')}</strong>${l.pod_signature?` · signed: ${esc(l.pod_signature)}`:''}${l.pod_at?` · ${new Date(l.pod_at).toLocaleString()}`:''}${l.pod_photo_path?` · <a href="#" onclick="viewDoc('${l.pod_photo_path}');return false">Delivery photo</a>`:''}</div></div>`
      :'';
    return;
  }
  const d=profile?.role==='driver'?await myDriver():null;
  if(d&&l.assigned_driver_id===d.id&&['in_route','thirty_min_away'].includes(l.status)){
    el.innerHTML=`<div class="trackbox"><strong>Proof of delivery</strong>
    <form id="pod-form-${l.id}" onsubmit="return podSubmit(event,'${l.id}')">
    ${field('Receiver name (who took the load)','pod_receiver','',true)}
    <label>Receiver signature — sign in the box, or type the name below</label>
    <canvas class="sigpad" id="sig-${l.id}" width="520" height="140"></canvas>
    <div><button type="button" class="btn small ghost" onclick="clearSig('${l.id}')">Clear signature</button></div>
    ${field("Or type the receiver's full name to sign",'pod_signature')}
    <label>Delivery photo</label><input type="file" name="pod_photo" accept="image/*">
    <button class="btn">Deliver — record proof of delivery</button></form></div>`;
    wireSig(l.id);
  } else el.innerHTML='';
}
window.podSubmit=async(e,loadId)=>{
  e.preventDefault(); const f=e.target;
  const recv=f.pod_receiver.value.trim(), typed=f.pod_signature.value.trim();
  const drawn=!!sigState[loadId];
  if(!recv){ say('Enter the receiver name.',false); return false; }
  if(!typed&&!drawn){ say('Get a signature — sign in the box or type the receiver\'s name.',false); return false; }
  let photoPath='';
  try{
    if(drawn){
      const cv=document.getElementById('sig-'+loadId);
      const blob=await new Promise(r=>cv.toBlob(r,'image/png'));
      if(blob){
        const p=`${loadId}/pod-signature-${Date.now()}.png`;
        const {error:ue}=await sb.storage.from('load-documents').upload(p,blob);
        if(!ue) await sb.from('load_documents').insert({load_id:loadId,uploader_id:user.id,file_name:'Receiver signature.png',file_path:p,doc_type:'pod'});
      }
    }
    const photo=f.pod_photo.files[0];
    if(photo){
      const p=`${loadId}/pod-photo-${Date.now()}-${photo.name.replace(/[^\w.\-]+/g,'_')}`;
      const {error:ue}=await sb.storage.from('load-documents').upload(p,photo);
      if(ue) throw new Error(ue.message);
      const {error:ie}=await sb.from('load_documents').insert({load_id:loadId,uploader_id:user.id,file_name:photo.name,file_path:p,doc_type:'pod'});
      if(ie) throw new Error(ie.message);
      photoPath=p;
    }
  }catch(err){ say(err.message,false); return false; }
  const {error}=await sb.from('loads').update({
    status:'delivered', pod_receiver_name:recv,
    pod_signature:typed||'Signed on screen (see Documents)',
    pod_at:new Date().toISOString(), pod_photo_path:photoPath}).eq('id',loadId);
  if(error){ say(error.message,false); return false; }
  await sb.from('load_events').insert({load_id:loadId,step:'delivered',note:'Delivered — POD recorded (receiver: '+recv+')',created_by:user.id});
  if(TRK.loadId===loadId) stopShare();
  say('Delivered. Proof of delivery is on the load for the shipper to see, and your pay record is released in My pay.');
  render(); return false;
};

/* ---------- per-load messaging ---------- */
async function fillChat(loadId){
  const el=document.getElementById('chat-'+loadId); if(!el) return;
  const {data,error}=await sb.from('messages').select('*').eq('load_id',loadId).order('created_at',{ascending:true}).limit(100);
  if(error){ el.innerHTML=''; return; }
  el.innerHTML=`<div class="trackbox"><strong>💬 Messages on this load</strong>
  <div class="chatbox" id="chatbox-${loadId}">${(data||[]).map(m=>`<div class="chatmsg ${m.sender_id===user.id?'mine':''}"><span class="who">${esc(m.sender_name||m.sender_role)} · ${esc(m.sender_role)} · ${new Date(m.created_at).toLocaleString()}</span><br>${esc(m.body)}</div>`).join('')||'<span class="mut">No messages yet. The shipper, the driver on this load, and RailRunner can talk here — nobody else can see this.</span>'}</div>
  <form onsubmit="return sendMsg(event,'${loadId}')"><input name="body" placeholder="Message about this load…" required maxlength="1000"><button class="btn small navy">Send</button></form></div>`;
  const box=document.getElementById('chatbox-'+loadId); if(box) box.scrollTop=box.scrollHeight;
}
window.sendMsg=async(e,loadId)=>{
  e.preventDefault();
  const body=e.target.body.value.trim(); if(!body) return false;
  const {error}=await sb.from('messages').insert({load_id:loadId,sender_id:user.id,sender_role:profile.role,sender_name:profile.full_name||profile.email,body});
  if(error){ say(error.message,false); return false; }
  fillChat(loadId); return false;
};

/* ---------- ratings ---------- */
async function fillRating(l,myD){
  const el=document.getElementById('rate2-'+l.id); if(!el) return;
  if(l.status!=='delivered'){ el.innerHTML=''; return; }
  const {data,error}=await sb.from('ratings').select('*').eq('load_id',l.id);
  if(error){ el.innerHTML=''; return; }
  const mine=(data||[]).find(r=>r.rater_id===user.id);
  const theirs=(data||[]).find(r=>r.rater_id!==user.id);
  const stars=n=>'★'.repeat(n)+'☆'.repeat(5-n);
  let html=`<div class="trackbox"><strong>⭐ Ratings</strong>`;
  if(theirs) html+=`<div class="mut">${theirs.rater_role==='shipper'?'Shipper':'Driver'} rating: <strong>${stars(theirs.stars)}</strong>${theirs.comment?` — “${esc(theirs.comment)}”`:''}</div>`;
  if(mine) html+=`<div class="mut">Your rating: <strong>${stars(mine.stars)}</strong>${mine.comment?` — “${esc(mine.comment)}”`:''}</div>`;
  const canRate=(profile?.role==='shipper'&&l.owner_id===user.id)||(myD&&l.assigned_driver_id===myD.id);
  if(!mine&&canRate){
    html+=`<form onsubmit="return rateLoad(event,'${l.id}','${profile.role}')">
    <div>${[1,2,3,4,5].map(n=>`<button type="button" class="starbtn" id="star-${l.id}-${n}" onclick="pickStars('${l.id}',${n})">☆</button>`).join('')}</div>
    <input type="hidden" name="stars" id="stars-${l.id}" value="0">
    ${area('Comment (optional)','comment','How did it go?')}
    <button class="btn small">Send rating</button></form>`;
  }
  el.innerHTML=html+'</div>';
}
window.pickStars=(loadId,n)=>{
  document.getElementById('stars-'+loadId).value=n;
  for(let i=1;i<=5;i++){ const b=document.getElementById(`star-${loadId}-${i}`);
    if(b){ b.textContent=i<=n?'★':'☆'; b.classList.toggle('on',i<=n); } }
};
window.rateLoad=async(e,loadId,role)=>{
  e.preventDefault(); const f=e.target; const n=+f.stars.value;
  if(!n){ say('Tap the stars first.',false); return false; }
  const {data:l}=await sb.from('loads').select('assigned_driver_id,shipper_id').eq('id',loadId).maybeSingle();
  if(!l){ say('Load not found.',false); return false; }
  const {error}=await sb.from('ratings').insert({load_id:loadId,rater_id:user.id,rater_role:role,
    driver_id:l.assigned_driver_id,shipper_id:l.shipper_id,stars:n,comment:f.comment.value.trim()});
  if(error){ say(error.message,false); return false; }
  say('Rating sent. Thank you.'); render(); return false;
};

/* ---------- shipper extras: rebook + invoice ---------- */
window.rebookLoad=async id=>{
  const {data:l,error}=await sb.from('loads').select('*').eq('id',id).maybeSingle();
  if(error||!l) return say('Could not load that booking.',false);
  const {data,error:e2}=await sb.from('loads').insert({
    owner_id:user.id, shipper_id:l.shipper_id,
    pickup_facility_id:l.pickup_facility_id, delivery_facility_id:l.delivery_facility_id,
    pickup_text:l.pickup_text, delivery_text:l.delivery_text,
    container_size:l.container_size, commodity:l.commodity, weight_lbs:l.weight_lbs,
    live_or_drop:l.live_or_drop, receiver_email:l.receiver_email||''}).select().single();
  if(e2) return say(e2.message,false);
  say(`Rebooked: ${data.load_number} · Tracking ${data.tracking_number}. Same lane, fresh load — RailRunner confirms your all-in price.`);
  render();
};
async function fillInvoice(l,rateCents){
  const el=document.getElementById('inv-'+l.id); if(!el) return;
  const {data:ev}=await sb.from('load_events').select('created_at').eq('load_id',l.id).eq('step','delivered').order('created_at',{ascending:false}).limit(1);
  const deliveredAt=ev?.[0]?.created_at||l.pod_at;
  el.innerHTML=`<div class="trackbox"><strong>🧾 Invoice / receipt</strong>
  <div class="mut">Load ${esc(l.load_number)} · Tracking ${esc(l.tracking_number)}<br>
  ${esc(l.pickup_text)} → ${esc(l.delivery_text)}<br>
  Booked ${new Date(l.created_at).toLocaleDateString()}${deliveredAt?` · Delivered ${new Date(deliveredAt).toLocaleDateString()}`:''}<br>
  All-in price: <strong>${money(rateCents)}</strong> — one price, pickup to delivery, everything in.
  ${l.pod_receiver_name?`<br>Proof of delivery: received by ${esc(l.pod_receiver_name)}${l.pod_photo_path?` · <a href="#" onclick="viewDoc('${l.pod_photo_path}');return false">photo</a>`:''}`:''}</div>
  <button class="btn small ghost" onclick="printInvoice('${l.id}')">Print / save invoice</button></div>`;
}
window.printInvoice=async id=>{
  const {data:l}=await sb.from('loads').select('*').eq('id',id).maybeSingle();
  if(!l) return;
  const {data:r}=await sb.from('load_rates').select('*').eq('load_id',id).maybeSingle();
  const w=window.open('','_blank');
  if(!w) return say('Allow pop-ups to print the invoice.',false);
  w.document.write(`<html><head><title>RailRunner invoice ${esc(l.load_number)}</title>
  <style>body{font-family:Arial,sans-serif;padding:32px;color:#12222F}h1{color:#0A2540}td{padding:6px 16px 6px 0}</style></head><body>
  <h1>RailRunner — Invoice</h1><p>Freight transportation made simple.</p>
  <table>
  <tr><td><strong>Load</strong></td><td>${esc(l.load_number)} (Tracking ${esc(l.tracking_number)})</td></tr>
  <tr><td><strong>Route</strong></td><td>${esc(l.pickup_text)} → ${esc(l.delivery_text)}</td></tr>
  <tr><td><strong>Container</strong></td><td>${esc(l.container_size)}${l.container_number?' · '+esc(l.container_number):''}</td></tr>
  <tr><td><strong>BOL</strong></td><td>${esc(l.bol||'—')}</td></tr>
  <tr><td><strong>Booked</strong></td><td>${new Date(l.created_at).toLocaleString()}</td></tr>
  ${l.pod_at?`<tr><td><strong>Delivered</strong></td><td>${new Date(l.pod_at).toLocaleString()} — received by ${esc(l.pod_receiver_name)}</td></tr>`:''}
  </table>
  <p style="font-size:18px"><strong>All-in price: ${money(r?.all_in_rate_cents)}</strong> — one price, pickup to delivery, everything in.</p>
  <p>Questions: railrunner@my2cents.solutions</p></body></html>`);
  w.document.close(); w.focus();
  setTimeout(()=>{ try{w.print()}catch(_){} },400);
};

/* ---------- shipper live tracking page ---------- */
async function vTrack(){
  if(profile?.role!=='shipper'&&profile?.role!=='admin'){
    app.innerHTML='<h1>Live tracking</h1><p class="sub">Shippers track their loads here, live from the driver\'s phone.</p>'; return;
  }
  let q=sb.from('loads').select('*').order('created_at',{ascending:false});
  if(profile.role==='shipper') q=q.eq('owner_id',user.id);
  const {data:loads,error}=await q;
  if(error) return say(error.message,false);
  const active=(loads||[]).filter(l=>!['delivered','cancelled'].includes(l.status));
  const recent=(loads||[]).filter(l=>l.status==='delivered').slice(0,3);
  const dIds=[...new Set(active.map(l=>l.assigned_driver_id).filter(Boolean))];
  let dpMap={};
  if(dIds.length){ const {data:dps}=await sb.from('driver_public').select('*').in('id',dIds);
    dpMap=Object.fromEntries((dps||[]).map(x=>[x.id,x])); }
  app.innerHTML=`<h1>Live tracking</h1>
  <p class="sub">Your driver's position, straight from their phone, with the arrival time counting down. Only you, your receiver (by email updates), and RailRunner can see a load's location.</p>
  ${active.length?'':'<div class="card"><p class="sub">No loads on the road right now.</p></div>'}
  ${active.map(l=>`<div class="load"><h3>${esc(l.load_number)} · ${esc(l.pickup_text)} → ${esc(l.delivery_text)}</h3>
    <span class="badge gold">${esc(STEP_LABEL[l.status]||l.status)}</span>
    ${l.assigned_driver_id&&dpMap[l.assigned_driver_id]?`<span class="badge">${esc(dpMap[l.assigned_driver_id].legal_name)}${dpMap[l.assigned_driver_id].rating_count?` · ★ ${Number(dpMap[l.assigned_driver_id].rating_avg).toFixed(1)}`:''}</span>`:''}
    <span class="mut" id="eta-${l.id}">${l.eta_minutes!=null?'ETA about '+fmtDur(l.eta_minutes):'ETA appears once the driver is rolling on the final mile.'}</span>
    <div style="margin:8px 0">${STEPS.filter(s=>s!=='open').map(s=>`<span class="badge ${STEPS.indexOf(s)<=STEPS.indexOf(l.status)?'gold':''}">${esc(STEP_LABEL[s])}</span>`).join('')}</div>
    <div class="map" id="map-${l.id}"></div>
    <div class="mut" id="pos-${l.id}">Waiting for the driver's location…</div>
    <div id="chat-${l.id}"></div></div>`).join('')}
  ${recent.length?`<h2>Delivered</h2>${recent.map(l=>`<div class="load"><span class="badge green">Delivered</span> <strong>${esc(l.load_number)}</strong> · ${esc(l.pickup_text)} → ${esc(l.delivery_text)}${l.pod_receiver_name?` · received by ${esc(l.pod_receiver_name)}`:''}</div>`).join('')}`:''}`;
  for(const l of active){ buildTrackMap(l); fillChat(l.id); }
  if(active.length) viewTimer=setInterval(()=>refreshTrack(active.map(l=>l.id)),15000);
}
function truckMarker(lat,lng,popup){
  return L.marker([lat,lng],{icon:L.divIcon({className:'',html:'<div class="truckpin">🚚</div>',iconSize:[30,30],iconAnchor:[15,15]})}).bindPopup(popup);
}
async function buildTrackMap(l){
  const el=document.getElementById('map-'+l.id); if(!el) return;
  const facs=await facMap([l.pickup_facility_id,l.delivery_facility_id].filter(Boolean));
  const df=facs[l.delivery_facility_id];
  const {data:pos}=await sb.from('driver_locations').select('*').eq('load_id',l.id).order('created_at',{ascending:false}).limit(1);
  const p=pos?.[0];
  if(!window.L){
    const posEl=document.getElementById('pos-'+l.id);
    if(posEl) posEl.innerHTML=p?`📍 Driver last reported ${new Date(p.created_at).toLocaleTimeString()} — <a target="_blank" href="https://maps.google.com/?q=${p.lat},${p.lng}">open in Maps</a>`:'The driver has not started sharing location yet.';
    return;
  }
  const center=p?[p.lat,p.lng]:(df&&df.lat!=null?[df.lat,df.lng]:[33.75,-84.39]);
  const m=L.map(el).setView(center,10);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap contributors'}).addTo(m);
  liveMaps.push(m);
  let truck=null, dest=null;
  if(p) truck=truckMarker(p.lat,p.lng,'Your driver — '+new Date(p.created_at).toLocaleTimeString()).addTo(m);
  if(df&&df.lat!=null) dest=L.marker([df.lat,df.lng],{icon:L.divIcon({className:'',html:'<div class="destpin">📍</div>',iconSize:[26,26],iconAnchor:[13,20]})}).addTo(m).bindPopup('Delivery: '+esc(df.name));
  if(truck&&dest&&p){ const line=L.polyline([[p.lat,p.lng],[df.lat,df.lng]],{color:'#0E3054',weight:3,dashArray:'6 8'}).addTo(m); m.fitBounds(line.getBounds().pad(0.25)); }
  trackMaps[l.id]={map:m,truck,df};
  updatePosLine(l.id,p,df);
}
function updatePosLine(loadId,p,df){
  const el=document.getElementById('pos-'+loadId); if(!el) return;
  if(!p){ el.textContent='The driver has not started sharing location yet — it starts when they tap Share my location on the load.'; return; }
  let t=`📍 Last location ${new Date(p.created_at).toLocaleTimeString()}${p.speed!=null&&p.speed>0.5?` · moving at ${Math.round(p.speed*2.237)} mph`:''}`;
  if(df&&df.lat!=null){
    const km=havKm(p.lat,p.lng,df.lat,df.lng);
    t+=` · ${km<1?Math.round(km*1000)+' m':km.toFixed(1)+' km'} from delivery`;
    const etaEl=document.getElementById('eta-'+loadId);
    if(etaEl) etaEl.textContent='ETA about '+fmtDur(Math.round(etaMinutes(km, p.speed!=null?p.speed*3.6:null)));
  }
  el.textContent=t;
}
async function refreshTrack(ids){
  for(const id of ids){
    const {data:pos}=await sb.from('driver_locations').select('*').eq('load_id',id).order('created_at',{ascending:false}).limit(1);
    const p=pos?.[0], tm=trackMaps[id];
    if(tm&&p){
      if(tm.truck) tm.truck.setLatLng([p.lat,p.lng]);
      else if(window.L){ tm.truck=truckMarker(p.lat,p.lng,'Your driver').addTo(tm.map); }
    }
    updatePosLine(id,p,tm?.df);
    const {data:l}=await sb.from('loads').select('eta_minutes').eq('id',id).maybeSingle();
    const etaEl=document.getElementById('eta-'+id);
    if(etaEl&&l&&l.eta_minutes!=null&&!(tm&&tm.df)) etaEl.textContent='ETA about '+fmtDur(l.eta_minutes);
  }
}

/* ---------- admin dispatch board ---------- */
async function fillDispatch(){
  const el=document.getElementById('dispatch'); if(!el) return;
  const [{data:drivers},{data:loads},{data:sos}]=await Promise.all([
    sb.from('drivers').select('*').order('legal_name'),
    sb.from('loads').select('*').not('status','in','("delivered","cancelled")').order('created_at',{ascending:false}),
    sb.from('sos_requests').select('*').in('status',['open','claimed','hooked']).order('created_at',{ascending:false})]);
  const dName=id=>(drivers||[]).find(x=>x.id===id)?.legal_name||'—';
  const byStatus={}; (loads||[]).forEach(l=>{ byStatus[l.status]=(byStatus[l.status]||0)+1; });
  const located=(drivers||[]).filter(d=>d.current_lat!=null&&d.location_updated_at&&(Date.now()-new Date(d.location_updated_at).getTime())<2*3600*1000);
  el.innerHTML=`<h2>Dispatch — live</h2>
  <div class="card"><div class="map" id="dispatch-map"></div>
  <p class="mut">${located.length} driver${located.length===1?'':'s'} reporting a position in the last 2 hours. Positions come from drivers' phones while they are on duty and on a load.</p>
  <div>${Object.entries(byStatus).map(([s,n])=>`<span class="badge gold">${esc(STEP_LABEL[s]||s)}: ${n}</span>`).join('')||'<span class="mut">No active loads.</span>'}</div></div>
  <div class="card scroll"><table><tr><th>Driver</th><th>Duty</th><th>Hours left</th><th>Credentials</th><th>Current load</th><th>Last location</th><th>Rating</th></tr>
  ${(drivers||[]).map(d=>{ const hl=hosLeft(d); const cur=(loads||[]).find(l=>l.assigned_driver_id===d.id); return `<tr>
    <td><strong>${esc(d.legal_name)}</strong></td>
    <td>${d.on_duty?'<span class="badge green">On duty</span>':'<span class="badge">Off duty</span>'}</td>
    <td>${hl==null?'Not set':fmtHOS(hl)+(hl<=60?' <span class="badge red">⚠️ low</span>':'')}</td>
    <td>${credFlags(d)||'<span class="mut">OK</span>'}</td>
    <td>${cur?esc(cur.load_number)+' · '+esc(STEP_LABEL[cur.status]||cur.status):'—'}</td>
    <td>${d.location_updated_at?new Date(d.location_updated_at).toLocaleTimeString():'—'}</td>
    <td>${d.rating_count?'★ '+Number(d.rating_avg).toFixed(1)+' ('+d.rating_count+')':'—'}</td></tr>`}).join('')||'<tr><td colspan="7">No drivers yet.</td></tr>'}
  </table></div>
  ${(sos||[]).length?`<div class="card"><h2>🚨 SOS right now</h2>${(sos||[]).map(s=>`<div class="load"><span class="badge red">${esc(s.status)}</span> <strong>${esc(s.reason.replaceAll('_',' '))}</strong> — ${esc(dName(s.driver_id))} at ${esc(s.location_text||'GPS sent')}${s.eta_minutes?` · rescue ETA ~${s.eta_minutes} min`:''}</div>`).join('')}</div>`:''}`;
  const mapEl=document.getElementById('dispatch-map');
  if(dispatchMap){ try{dispatchMap.remove()}catch(_){} dispatchMap=null; }
  if(mapEl&&window.L&&located.length){
    const m=L.map(mapEl).setView([located[0].current_lat,located[0].current_lng],8);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap contributors'}).addTo(m);
    dispatchMap=m;
    const pts=[];
    located.forEach(d=>{
      L.marker([d.current_lat,d.current_lng],{icon:L.divIcon({className:'',html:'<div class="truckpin">🚚</div>',iconSize:[30,30],iconAnchor:[15,15]})}).addTo(m)
        .bindPopup(esc(d.legal_name)+' — '+new Date(d.location_updated_at).toLocaleTimeString());
      pts.push([d.current_lat,d.current_lng]);
    });
    if(pts.length>1) m.fitBounds(pts);
  } else if(mapEl){ mapEl.style.display='none'; }
  if(view==='admin'){
    if(viewTimer) clearInterval(viewTimer);
    viewTimer=setInterval(()=>{ if(view==='admin') fillDispatch(); },30000);
  }
}

/* =====================================================================
   PHASE 2b — PWA install, Watch drivers (admin), driver application.
   ===================================================================== */
function isApproved(d){ return !!d&&['verified','sos_certified'].includes(d.status); }

/* ---------- PWA install prompt (drivers) ---------- */
let deferredPrompt=null;
window.addEventListener('beforeinstallprompt',e=>{
  e.preventDefault(); deferredPrompt=e;
  if(['board','credentials','myloads'].includes(view)) render();
});
window.addEventListener('appinstalled',()=>{
  deferredPrompt=null;
  try{ localStorage.setItem('rr_install_done','1'); }catch(_){}
  if(profile?.role==='driver') render();
});
function isStandalone(){
  return (window.matchMedia&&window.matchMedia('(display-mode: standalone)').matches)||window.navigator.standalone===true;
}
function isIOS(){ return /iphone|ipad|ipod/i.test(navigator.userAgent); }
function installDismissed(){
  try{ return localStorage.getItem('rr_install_dismissed')==='1'||localStorage.getItem('rr_install_done')==='1'; }
  catch(_){ return false; }
}
function installCardHTML(){
  if(profile?.role!=='driver'||isStandalone()||installDismissed()) return '';
  return `<div class="card" id="install-card"><h2>📲 Put RailRunner on your home screen</h2>
  <p class="sub">Install RailRunner like an app — it opens full-screen with its own icon, and your live location tracking for loads and SOS runs inside it. No app store, no download fee.</p>
  ${deferredPrompt?`<button class="btn" onclick="installApp()">Install RailRunner</button>`:''}
  ${isIOS()
    ?`<p><strong>On iPhone (Safari):</strong></p><p class="mut">1. Tap the <strong>Share</strong> button — the square with an arrow at the bottom of Safari.<br>2. Scroll and tap <strong>Add to Home Screen</strong>.<br>3. Tap <strong>Add</strong>. Then open RailRunner from your home screen icon.</p>`
    :`<p><strong>On Android (Chrome):</strong></p><p class="mut">${deferredPrompt?'Tap <strong>Install RailRunner</strong> above and confirm.':'1. Tap the browser menu (⋮) in the top corner.<br>2. Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.<br>3. Confirm — then open RailRunner from your home screen icon.'}</p>`}
  <button class="btn small ghost" onclick="dismissInstall()">Not now</button></div>`;
}
window.installApp=async()=>{
  if(!deferredPrompt) return;
  deferredPrompt.prompt();
  const r=await deferredPrompt.userChoice;
  if(r&&r.outcome==='accepted'){ try{ localStorage.setItem('rr_install_done','1'); }catch(_){} }
  deferredPrompt=null; render();
};
window.dismissInstall=()=>{ try{ localStorage.setItem('rr_install_dismissed','1'); }catch(_){} render(); };

/* ---------- Download the Driver App (PWA install, made easy) ---------- */
const DL_APP_URL='https://railrunner.my2cents.solutions/driver/';
function dlKind(){
  if(isStandalone()) return 'installed';
  const ua=navigator.userAgent||'';
  if(/iphone|ipad|ipod/i.test(ua)) return 'ios';
  if(/android/i.test(ua)) return 'android';
  return 'desktop';
}
function qrSVG(text){
  try{
    const qr=qrcode(0,'M'); qr.addData(text); qr.make();
    return qr.createSvgTag({cellSize:5,margin:10,scalable:true});
  }catch(e){
    try{ const qr=qrcode(0,'M'); qr.addData(text); qr.make(); return qr.createSvgTag(5,10); }
    catch(_){ return ''; }
  }
}
function downloadAppHTML(){
  if(isStandalone()) return '';
  const k=dlKind();
  const label=k==='ios'?' Download the Driver App'
    :k==='android'?'🤖 Download the Driver App'
    :'📲 Download the Driver App';
  return `<div class="card" id="dl-card"><h2>📲 Download the RailRunner Driver App</h2>
  <p class="sub"><strong>Free — no app store.</strong> Puts RailRunner on your home screen like a real app: your loads, live tracking, check-in scanning and SOS. Works on <strong>iPhone (Apple)</strong> and <strong>Android</strong> phones.</p>
  <button class="btn" style="font-size:18px;padding:15px 26px" onclick="dlMain()">${label}</button>
  <div id="dl-panel" style="margin-top:12px"></div></div>`;
}
window.dlMain=()=>{
  const k=dlKind(), p=document.getElementById('dl-panel');
  if(k==='android'){
    if(deferredPrompt){ installApp(); return; }
    if(p) p.innerHTML=`<p><strong>Almost there — Chrome needs two more taps:</strong></p>
    <div class="dl-step"><div class="dl-num">1</div><div>Tap the <strong>menu (⋮)</strong> at the top corner of Chrome.</div></div>
    <div class="dl-step"><div class="dl-num">2</div><div>Tap <strong>Install app</strong> (or <strong>Add to Home screen</strong>), then <strong>Install</strong> — RailRunner lands on your home screen.</div></div>`;
    return;
  }
  if(k==='ios'){ dlShowGuide(); return; }
  if(p) p.innerHTML=`<p><strong>You're on a computer — grab your phone:</strong></p>
  <div class="qrbox">${qrSVG(DL_APP_URL)}</div>
  <div class="dl-step"><div class="dl-num">1</div><div>Point your <strong>phone camera</strong> at the code.</div></div>
  <div class="dl-step"><div class="dl-num">2</div><div>Tap the <strong>RailRunner link</strong> that pops up.</div></div>
  <div class="dl-step"><div class="dl-num">3</div><div>On the page, tap <strong>Download the Driver App</strong> and follow the steps.</div></div>`;
};
function dlShowGuide(){
  let m=document.getElementById('dl-guide');
  if(!m){
    m=document.createElement('div');
    m.id='dl-guide'; m.className='modal-overlay hidden';
    m.innerHTML=`<div class="modal-card"><h3> Download the Driver App — iPhone</h3>
    <p class="mut">Apple doesn't allow one-tap web installs, so it's 3 quick taps in Safari:</p>
    <div class="dl-step"><div class="dl-num">1</div><div><span class="dl-ico">⬆️</span><br>Tap the <strong>Share</strong> button — the square with an arrow pointing up, at the bottom of Safari.</div></div>
    <div class="dl-step"><div class="dl-num">2</div><div><span class="dl-ico">➕</span><br>Scroll down and tap <strong>Add to Home Screen</strong>.</div></div>
    <div class="dl-step"><div class="dl-num">3</div><div><span class="dl-ico">✅</span><br>Tap <strong>Add</strong> in the top corner. RailRunner is now on your home screen — open it like any app.</div></div>
    <button class="btn" onclick="dlHideGuide()">Got it</button></div>`;
    document.body.appendChild(m);
  }
  m.classList.remove('hidden');
}
window.dlHideGuide=()=>{ document.getElementById('dl-guide')?.classList.add('hidden'); };

/* ---------- Yard check-in scanning (container / chassis / seal / BOL) ----------
   The driver scans each number with the phone camera inside the installed
   app — no extra download. Every scan is checked against the booked number
   and logged on the load (load_scans). A scan NEVER overwrites the booked
   numbers; a mismatch is only logged after the driver explicitly confirms. */
const SCAN_TYPES=[
  {key:'container',label:'Container number',field:'container_number',icon:'📦'},
  {key:'chassis',label:'Chassis number',field:'chassis_number',icon:'🚛'},
  {key:'seal',label:'Seal tag',field:'seal_number',icon:'🔒'},
  {key:'bol',label:'BOL barcode',field:'bol',icon:'🧾'},
];
const CHECKIN_STATUSES=['assigned','driver_on_way','arriving_yard','arrived_yard','off_train','picked_up'];
const scanLoads={};
let scanCtx=null, scanStream=null, scanH5=null, scanTimer=0, scanBusy=false;

function normScan(v){ return String(v??'').toUpperCase().replace(/[^A-Z0-9]/g,''); }
function scanType(key){ return SCAN_TYPES.find(t=>t.key===key)||SCAN_TYPES[0]; }

async function fillScan(l,myD){
  const el=document.getElementById('scan-'+l.id); if(!el) return;
  scanLoads[l.id]=l;
  const {data:scans,error}=await sb.from('load_scans').select('*').eq('load_id',l.id).order('created_at',{ascending:false});
  if(error){ el.innerHTML=''; return; }
  const list=scans||[];
  const mine=!!myD&&l.assigned_driver_id===myD.id;
  const canScan=mine&&CHECKIN_STATUSES.includes(l.status);
  const latest={}; list.forEach(s=>{ if(!latest[s.scan_type]) latest[s.scan_type]=s; });
  const badge=s=>!s?'<span class="badge">Not scanned yet</span>'
    :s.result==='match'?'<span class="badge green">✅ Match</span>'
    :s.result==='mismatch'?'<span class="badge red">⚠️ Mismatch — logged</span>'
    :s.result==='photo'?'<span class="badge gold">📷 Photo saved</span>'
    :'<span class="badge gold">Recorded</span>';
  if(canScan){
    el.innerHTML=`<div style="margin-top:10px;border-top:1px dashed var(--line);padding-top:10px">
    <strong style="color:var(--navy)">📷 Yard check-in — scan &amp; verify</strong>
    <div class="mut">Scan each number with your phone camera. It is checked against the booking on the spot — green means it matches. If a code won't scan, take the photo instead. Scans never change the booked numbers; RailRunner sees every scan and every mismatch.</div>
    ${SCAN_TYPES.map(t=>{ const b=(l[t.field]||'').trim(); const s=latest[t.key];
      return `<div class="scanrow"><div><strong>${t.icon} ${t.label}</strong><br>
      <span class="mut">On the booking: <strong>${b?esc(b):'— not given —'}</strong></span> ${badge(s)}</div>
      <div><button class="btn small scan-pulse" onclick="openScanner('${l.id}','${t.key}')">📷 Scan</button>
      <label class="btn small ghost" style="margin:8px 0 0">Photo<input type="file" accept="image/*" capture="environment" class="hidden" onchange="scanPhoto(this,'${l.id}','${t.key}')"></label></div></div>`; }).join('')}
    </div>`;
  } else if(list.length){
    el.innerHTML=`<div class="scanlog"><strong style="color:var(--navy)">📷 Check-in scans</strong>
    ${list.slice(0,8).map(s=>{ const t=scanType(s.scan_type);
      return `<div class="mut">${t.icon} ${t.label}: <strong>${s.scanned_value?esc(s.scanned_value):'photo'}</strong> ${badge(s)} · ${new Date(s.created_at).toLocaleString()}${s.photo_path?` · <a href="#" onclick="viewDoc('${s.photo_path}');return false">Photo</a>`:''}</div>`; }).join('')}
    </div>`;
  } else el.innerHTML='';
}
function scanModal(){
  let m=document.getElementById('scan-modal');
  if(m) return m;
  m=document.createElement('div');
  m.id='scan-modal'; m.className='modal-overlay hidden';
  m.innerHTML=`<div class="modal-card">
    <h3 id="scan-title">Scan</h3>
    <p class="mut" id="scan-booked"></p>
    <div id="scan-view"></div>
    <p id="scan-status" class="mut">Starting the camera…</p>
    <div id="scan-result"></div>
    <label>Can't scan it? Type the number here</label>
    <input id="scan-manual" autocomplete="off" autocapitalize="characters">
    <button class="btn small navy" onclick="scanManual()">Check typed number</button>
    <div style="margin-top:10px"><button class="btn small ghost" onclick="closeScanner()">Cancel</button></div>
  </div>`;
  document.body.appendChild(m);
  return m;
}
window.openScanner=async(loadId,typeKey)=>{
  const l=scanLoads[loadId]; if(!l) return;
  const t=scanType(typeKey);
  const d=await myDriver();
  scanCtx={loadId,type:typeKey,driverId:d?d.id:null,pending:null};
  scanBusy=false;
  const m=scanModal();
  document.getElementById('scan-title').textContent='Scan — '+t.label;
  const b=(l[t.field]||'').trim();
  document.getElementById('scan-booked').innerHTML=b
    ?`On the booking: <strong>${esc(b)}</strong>. The scan has to match it.`
    :'Nothing on the booking for this one — the scan will be recorded on the load.';
  document.getElementById('scan-result').innerHTML='';
  document.getElementById('scan-manual').value='';
  m.classList.remove('hidden');
  startScanCamera();
};
async function startScanCamera(){
  const view=document.getElementById('scan-view'), st=document.getElementById('scan-status');
  view.innerHTML='';
  view.classList.remove('native','h5');
  if('BarcodeDetector' in window&&navigator.mediaDevices&&navigator.mediaDevices.getUserMedia){
    try{
      let det=null;
      try{ det=new BarcodeDetector({formats:['qr_code','code_128','code_39','code_93','itf','ean_13','ean_8','upc_a','upc_e','data_matrix','pdf417','aztec']}); }
      catch(_){ det=new BarcodeDetector(); }
      scanStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'}});
      view.classList.add('native');
      const v=document.createElement('video');
      v.setAttribute('autoplay',''); v.setAttribute('playsinline',''); v.muted=true;
      v.srcObject=scanStream; view.appendChild(v);
      const guide=document.createElement('div');
      guide.className='scan-guide'; view.appendChild(guide);
      st.textContent='Point the camera at the barcode or QR code…';
      const tick=async()=>{
        if(!scanCtx||scanBusy) return;
        if(v.readyState>=2){
          try{
            const codes=await det.detect(v);
            if(codes&&codes.length&&codes[0].rawValue){ onScanValue(codes[0].rawValue); return; }
          }catch(_){}
        }
        scanTimer=setTimeout(tick,250);
      };
      tick();
      return;
    }catch(e){ /* camera refused or detector failed — try the library scanner */ }
  }
  if(window.Html5Qrcode){
    try{
      view.classList.add('h5');
      scanH5=new Html5Qrcode('scan-view');
      st.textContent='Point the camera at the barcode or QR code…';
      await scanH5.start({facingMode:'environment'},{fps:10,qrbox:{width:260,height:180}},
        txt=>{ if(!scanBusy) onScanValue(txt); },()=>{});
      return;
    }catch(e){ scanH5=null; }
  }
  st.textContent="This phone's browser can't scan codes here — type the number below, or close this and use the Photo button.";
}
function stopScanCamera(){
  if(scanTimer){ clearTimeout(scanTimer); scanTimer=0; }
  if(scanStream){ scanStream.getTracks().forEach(tr=>tr.stop()); scanStream=null; }
  if(scanH5){ const h=scanH5; scanH5=null; h.stop().catch(()=>{}); }
}
window.closeScanner=()=>{
  stopScanCamera(); scanCtx=null; scanBusy=false;
  document.getElementById('scan-modal')?.classList.add('hidden');
};
async function logScan(loadId,type,scanned,booked,result,photoPath){
  const {error}=await sb.from('load_scans').insert({
    load_id:loadId, driver_id:scanCtx?scanCtx.driverId:null, scan_type:type,
    scanned_value:scanned||null, booked_value:booked||null, result, photo_path:photoPath||null});
  if(error) say(error.message,false);
  return !error;
}
async function onScanValue(raw){
  if(!scanCtx||scanBusy) return;
  scanBusy=true;
  const {loadId,type}=scanCtx, l=scanLoads[loadId], t=scanType(type);
  const scanned=String(raw||'').trim();
  const booked=(l[t.field]||'').trim();
  const res=document.getElementById('scan-result'), st=document.getElementById('scan-status');
  if(!scanned){ scanBusy=false; return; }
  if(booked&&normScan(scanned)===normScan(booked)){
    stopScanCamera();
    if(await logScan(loadId,type,scanned,booked,'match',null)){
      res.innerHTML=`<p class="bigok">✅ Match! ${esc(scanned)}</p><p class="mut">That is the ${t.label.toLowerCase()} on the booking. Logged on the load.</p>`;
      st.textContent='';
      setTimeout(()=>{ closeScanner(); render(); },1100);
    } else scanBusy=false;
    return;
  }
  if(booked){
    stopScanCamera();
    scanCtx.pending={scanned,booked};
    res.innerHTML=`<p class="bigwarn">⚠️ Does not match the booking</p>
    <p class="mut">You scanned: <strong>${esc(scanned)}</strong><br>On the booking: <strong>${esc(booked)}</strong></p>
    <p class="mut">Check you are at the right container, chassis or tag. Retake the scan — or, if you are sure this is the right equipment, log it anyway. RailRunner will see the mismatch on the load.</p>
    <button class="btn small" onclick="scanRetake()">↩ Retake scan</button>
    <button class="btn small red" onclick="scanConfirmMismatch()">That's right — log it anyway</button>`;
    st.textContent='';
    return;
  }
  stopScanCamera();
  if(await logScan(loadId,type,scanned,booked,'recorded',null)){
    res.innerHTML=`<p class="bigok">Recorded: ${esc(scanned)}</p><p class="mut">The booking had no ${t.label.toLowerCase()} to check against, so this is now on the load record.</p>`;
    st.textContent='';
    setTimeout(()=>{ closeScanner(); render(); },1100);
  } else scanBusy=false;
}
window.scanRetake=()=>{
  if(!scanCtx) return;
  scanCtx.pending=null; scanBusy=false;
  document.getElementById('scan-result').innerHTML='';
  document.getElementById('scan-status').textContent='Point the camera at the barcode or QR code…';
  startScanCamera();
};
window.scanConfirmMismatch=async()=>{
  if(!scanCtx||!scanCtx.pending) return;
  const {loadId,type}=scanCtx, p=scanCtx.pending;
  if(await logScan(loadId,type,p.scanned,p.booked,'mismatch',null)){
    say('Mismatch logged on the load — RailRunner can see both numbers. Double-check the equipment before you roll.',false);
    closeScanner(); render();
  }
};
window.scanManual=()=>{
  const v=document.getElementById('scan-manual')?.value||'';
  if(!String(v).trim()) return say('Type the number first, then tap Check.',false);
  onScanValue(v);
};
window.scanPhoto=async(input,loadId,typeKey)=>{
  const file=input.files&&input.files[0]; if(!file) return;
  const l=scanLoads[loadId], t=scanType(typeKey);
  const path=`${loadId}/scan-${typeKey}-${Date.now()}.jpg`;
  const {error:ue}=await sb.storage.from('load-documents').upload(path,file);
  if(ue) return say(ue.message,false);
  const {error:ie}=await sb.from('load_documents').insert({load_id:loadId,uploader_id:user.id,file_name:`Check-in photo — ${t.label}`,file_path:path,doc_type:'photo'});
  if(ie) return say(ie.message,false);
  const d=await myDriver();
  const {error:se}=await sb.from('load_scans').insert({load_id:loadId,driver_id:d?d.id:null,scan_type:typeKey,scanned_value:null,booked_value:(l?.[t.field]||'')||null,result:'photo',photo_path:path});
  if(se) return say(se.message,false);
  say('Photo saved on the load — RailRunner and the shipper can see it with the load documents.');
  render();
};

/* ---------- Watch drivers — admin live map ---------- */
let watchMap=null, watchPosById={};
const watchPins={};
async function vWatch(){
  if(profile?.role!=='admin'){ app.innerHTML='<h1>Watch drivers</h1><p class="sub">Owner access only.</p>'; return; }
  app.innerHTML=`<h1>Watch drivers</h1>
  <p class="sub">Every on-duty driver, live from their phone. Pins move as positions stream in — this screen refreshes itself every 10 seconds. Only you can see it.</p>
  <div class="card"><div class="map big" id="watch-map"></div>
  <p class="mut" id="watch-updated">Loading positions…</p></div>
  <div id="watch-list"></div>`;
  await refreshWatch(true);
  viewTimer=setInterval(()=>{ if(view==='watch') refreshWatch(false); },10000);
}
function watchStatusOf(d,loadByDriver,sosByRescue){
  if(sosByRescue[d.id]) return {k:'sos',label:'SOS run'};
  if(loadByDriver[d.id]) return {k:'load',label:'On load '+loadByDriver[d.id].load_number};
  return {k:'free',label:'Available'};
}
function watchPinHTML(firstName,st){
  return `<div class="watchpin ${st.k}"><div class="wp-emoji">🚚</div><div class="wp-label">${esc(firstName)} · ${esc(st.label)}</div></div>`;
}
async function refreshWatch(first){
  const [{data:drivers},{data:loads},{data:sos}]=await Promise.all([
    sb.from('drivers').select('*').eq('on_duty',true),
    sb.from('loads').select('*').not('status','in','("delivered","cancelled")'),
    sb.from('sos_requests').select('*').in('status',['claimed','hooked'])]);
  if(view!=='watch') return;
  const loadByDriver={}, sosByRescue={};
  (loads||[]).forEach(l=>{ if(l.assigned_driver_id) loadByDriver[l.assigned_driver_id]=l; });
  (sos||[]).forEach(s=>{ if(s.claimed_by_driver_id) sosByRescue[s.claimed_by_driver_id]=s; });
  const facs=await facMap([...new Set((loads||[]).map(l=>l.delivery_facility_id).filter(Boolean))]);
  const onDuty=drivers||[];
  const located=onDuty.filter(d=>d.current_lat!=null&&d.current_lng!=null);
  watchPosById={}; located.forEach(d=>{ watchPosById[d.id]=[d.current_lat,d.current_lng]; });
  const mapEl=document.getElementById('watch-map');
  let m=watchMap;
  if(window.L&&mapEl&&!m){
    m=L.map(mapEl).setView([36.5,-89],5);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap contributors'}).addTo(m);
    watchMap=m; liveMaps.push(m);
  }
  const seen=new Set();
  for(const d of located){
    const st=watchStatusOf(d,loadByDriver,sosByRescue);
    const load=loadByDriver[d.id], s=sosByRescue[d.id];
    const df=load?facs[load.delivery_facility_id]:null;
    const pop=`<strong>${esc(d.legal_name)}</strong> — ${esc(st.label)}<br>`
      +(load?`${esc(load.load_number)} · ${esc(load.pickup_text)} → ${esc(load.delivery_text)}<br>Load status: ${esc(STEP_LABEL[load.status]||load.status)}${load.eta_minutes!=null?` · ETA ${fmtDur(load.eta_minutes)}`:''}<br>Destination: ${df?esc(df.name)+', '+esc(df.city)+', '+esc(df.state):esc(load.delivery_text)}<br>`:'')
      +(s?`Rescue: ${esc(s.reason.replaceAll('_',' '))} at ${esc(s.location_text||'GPS location')}${s.eta_minutes?` · rescue ETA ~${s.eta_minutes} min`:''}<br>`:'')
      +`Last update ${d.location_updated_at?new Date(d.location_updated_at).toLocaleTimeString():'—'}`;
    const key='drv-'+d.id; seen.add(key);
    if(m){
      const icon=L.divIcon({className:'',html:watchPinHTML(d.legal_name.split(' ')[0],st),iconSize:[130,46],iconAnchor:[65,42]});
      const rec=watchPins[key];
      if(rec){ rec.marker.setLatLng([d.current_lat,d.current_lng]); rec.marker.setIcon(icon); rec.marker.setPopupContent(pop); }
      else watchPins[key]={marker:L.marker([d.current_lat,d.current_lng],{icon}).addTo(m).bindPopup(pop)};
    }
    if(s&&s.lat!=null&&m){
      const tkey='sos-'+s.id; seen.add(tkey);
      const trec=watchPins[tkey];
      if(trec){ trec.marker.setLatLng([s.lat,s.lng]); if(trec.line) trec.line.setLatLngs([[d.current_lat,d.current_lng],[s.lat,s.lng]]); }
      else watchPins[tkey]={
        marker:L.marker([s.lat,s.lng],{icon:L.divIcon({className:'',html:'<div class="watchpin sos"><div class="wp-emoji">🆘</div><div class="wp-label">Driver down</div></div>',iconSize:[90,46],iconAnchor:[45,42]})}).addTo(m)
          .bindPopup(`<strong>Driver down</strong> — ${esc(s.reason.replaceAll('_',' '))}<br>${esc(s.location_text||'')}`),
        line:L.polyline([[d.current_lat,d.current_lng],[s.lat,s.lng]],{color:'#d92d20',weight:3,dashArray:'5 8'}).addTo(m)};
    }
  }
  Object.keys(watchPins).forEach(k=>{
    if(!seen.has(k)){ const r=watchPins[k];
      if(watchMap){ if(r.marker) watchMap.removeLayer(r.marker); if(r.line) watchMap.removeLayer(r.line); }
      delete watchPins[k]; }
  });
  if(m&&first&&located.length) m.setView([located[0].current_lat,located[0].current_lng],7);
  const updEl=document.getElementById('watch-updated');
  if(updEl) updEl.textContent=`${located.length} of ${onDuty.length} on-duty drivers reporting a position · updated ${new Date().toLocaleTimeString()} · refreshes every 10 seconds`;
  const listEl=document.getElementById('watch-list');
  if(listEl) listEl.innerHTML=onDuty.map(d=>{
    const st=watchStatusOf(d,loadByDriver,sosByRescue), load=loadByDriver[d.id];
    const darkMins=d.location_updated_at?Math.round((Date.now()-new Date(d.location_updated_at).getTime())/60000):null;
    const dark=!!load&&(darkMins==null||darkMins>30);
    return `<div class="load"><span class="badge ${st.k==='sos'?'red':st.k==='load'?'gold':'green'}">${esc(st.label)}</span>${dark?'<span class="badge red">NO SIGNAL — WENT DARK</span>':''}
    <strong>${esc(d.legal_name)}</strong>
    <span class="mut">${dark?`· on a load with no signal — last seen ${darkMins==null?'never':darkMins+' min ago'}${d.current_lat!=null?` at ${Number(d.current_lat).toFixed(3)}, ${Number(d.current_lng).toFixed(3)}`:''}`:d.current_lat!=null?`· last location ${d.location_updated_at?new Date(d.location_updated_at).toLocaleTimeString():'—'}`:'· on duty, no location yet — tracking starts when they open a load and tap Share my location'}${d.battery_pct!=null?` · Battery ${d.battery_pct}%${d.battery_pct<=30?' — LOW':''}`:''}${load?` · ${esc(load.pickup_text)} → ${esc(load.delivery_text)}`:''}</span>
    ${d.current_lat!=null?`<button class="btn small ghost" onclick="centerWatch('${d.id}')">Center on map</button>`:''}</div>`;
  }).join('')||'<p class="mut">No drivers on duty right now.</p>';
}
window.centerWatch=id=>{
  const p=watchPosById[id];
  if(p&&watchMap){ watchMap.setView(p,11); window.scrollTo({top:0,behavior:'smooth'}); }
};

/* ---------- driver application (step-by-step) ----------
   Replaces the old single-form enrollment (vCredentials below is kept
   in the file for reference but no longer routed). Steps save into the
   same drivers/trucks rows; documents go to the private
   driver-documents bucket; the agreement step records a typed
   signature + timestamp. Submitting puts the driver in the admin
   review queue — loads stay locked until an admin approves. */
const APP_STEPS=['Personal info','CDL & credentials','Authority & insurance','Truck & trailer','Documents','Payout setup','Agreement'];
const AGREEMENT_VERSION='v1-2026-12';
let appStep=0;
async function vApply(){
  if(profile?.role!=='driver'&&profile?.role!=='admin') return vJoin();
  const d=await myDriver();
  const {data:trucks}=await sb.from('trucks').select('*').eq('owner_id',user.id);
  let docs=[];
  if(d){ const {data:dd}=await sb.from('driver_documents').select('*').eq('driver_id',d.id).order('created_at'); docs=dd||[]; }
  const approved=isApproved(d);
  app.innerHTML=`<h1>${approved?'My credentials':'Driver application'}</h1>
  <p class="sub">${approved
    ?'You are approved to run loads. Keep your credentials, truck, documents, and payout setup current here.'
    :'Apply once, step by step. RailRunner reviews every application by hand — loads and SOS unlock as soon as yours is approved. Tax ID is <strong>last 4 only</strong>; the full number is only ever entered in Stripe\'s secure payout setup.'}</p>
  ${downloadAppHTML()}
  ${d?appBanner(d):`<div class="card"><p class="sub">Step 1 starts your application — your information saves as you go, so you can leave and come back.</p></div>`}
  ${d?credBanner(d):''}
  <div style="margin:14px 0">${APP_STEPS.map((s,i)=>`<button class="stepbadge ${i===appStep?'on':d&&i<appStep?'done':''}" onclick="appGo(${i})">${i+1}. ${s}</button>`).join('')}</div>
  <div id="appstep">${appStepHTML(d,trucks||[],docs)}</div>`;
  wireWizard(d);
}
function appBanner(d){
  if(d.status==='verified'||d.status==='sos_certified')
    return `<div class="card"><p><span class="badge green">✅ Approved</span> <span class="mut">You can see and take loads.${d.status==='sos_certified'?' You are also SOS certified.':''}</span></p></div>`;
  if(d.status==='paused')
    return `<div class="card"><p class="msg err" style="display:block">Your account is paused — check expired credentials below, renew them, and RailRunner will review.</p></div>`;
  if(d.status==='declined')
    return `<div class="card"><h2>Application declined</h2><p class="sub">${d.review_note?esc(d.review_note):'RailRunner declined this application.'}</p><p class="mut">Fix what's listed, update your steps, and submit again from the Agreement step — it goes back into the review queue.</p></div>`;
  if(d.application_submitted_at)
    return `<div class="card"><p><span class="badge gold">⏳ In review</span> <span class="mut">Submitted ${new Date(d.application_submitted_at).toLocaleString()}. RailRunner reviews by hand — loads unlock the moment you're approved. You can keep updating your information below.</span></p></div>`;
  return `<div class="card"><p><span class="badge gold">Application in progress</span> <span class="mut">Finish all 7 steps and submit from the Agreement step to enter the review queue.</span></p></div>`;
}
// Unsaved wizard typing lives here; it is captured before every step
// change so Back/Next (and the step badges) never lose an entry. Saved
// steps clear their keys — the database row is the source of truth then.
let appDraft={};
function captureAppDraft(){
  const f=document.getElementById('appform')||document.getElementById('truckform');
  if(!f) return;
  new FormData(f).forEach((val,k)=>{ if(typeof val==='string') appDraft[k]=val; });
}
function applyAppDraft(){
  const f=document.getElementById('appform')||document.getElementById('truckform');
  if(!f) return;
  Object.entries(appDraft).forEach(([k,val])=>{
    const el=f.elements.namedItem(k);
    if(el && el.type!=='file') el.value=val;
  });
}
window.appGo=n=>{ captureAppDraft(); appStep=Math.max(0,Math.min(APP_STEPS.length-1,n)); render(); };
function appStepHTML(d,trucks,docs){
  const v=k=>esc(appDraft[k] ?? d?.[k] ?? '');
  const back=appStep>0?`<button type="button" class="btn ghost" onclick="appGo(${appStep-1})">← Back</button>`:'';
  if(appStep===0) return `<div class="card"><h2>Step 1 — Personal info</h2><form id="appform"><div class="grid">
    <div>${field('Full legal name','legal_name',`value="${v('legal_name')}"`,true)}
    ${field('Home address','address',`value="${v('address')}"`,true)}
    ${field('City','city',`value="${v('city')}"`)}${field('State','state',`value="${v('state')}"`)}${field('ZIP','zip',`value="${v('zip')}"`)}</div>
    <div>${field('Phone','phone',`type="tel" value="${v('phone')}"`,true)}
    ${field('Email','email',`type="email" value="${v('email')||esc(user.email)}"`,true)}
    ${field('Years of experience','years_experience',`type="number" min="0" value="${v('years_experience')}"`)}</div>
    <div>${field('Home city','home_city',`value="${v('home_city')}"`)}${field('Home state','home_state',`value="${v('home_state')}"`)}</div>
    </div><div class="stepnav">${back}<button class="btn">Save &amp; Next →</button></div></form></div>`;
  if(appStep===1) return `<div class="card"><h2>Step 2 — CDL &amp; credentials</h2><form id="appform"><div class="grid">
    <div>${field('Driver license (CDL) number','license_number',`value="${v('license_number')}"`,true)}
    ${field('License state','license_state',`value="${v('license_state')}"`,true)}
    ${field('License class','license_class',`value="${v('license_class')||'A'}"`,true)}
    ${field('License expiration','license_exp',`type="date" value="${v('license_exp')}"`)}</div>
    <div>${field('TWIC number (can add later)','twic_number',`value="${v('twic_number')}"`)}
    ${field('TWIC expiration','twic_exp',`type="date" value="${v('twic_exp')}"`)}
    ${field('DOT medical card expiration','medical_exp',`type="date" value="${v('medical_exp')}"`)}</div>
    <div>${field('Endorsements','endorsements',`value="${v('endorsements')}" placeholder="Tanker, Hazmat…"`)}
    <p class="mut">Expired license, insurance, or TWIC locks you out of loads and SOS until it's renewed — the platform checks the dates on every booking.</p></div>
    </div><div class="stepnav">${back}<button class="btn">Save &amp; Next →</button></div></form></div>`;
  if(appStep===2) return `<div class="card"><h2>Step 3 — Authority &amp; insurance</h2><form id="appform"><div class="grid">
    <div>${field('USDOT number','dot_number',`value="${v('dot_number')}"`,true)}
    ${field('MC number','mc_number',`value="${v('mc_number')}"`,true)}
    ${field('BOC-3 agent','boc3_agent',`value="${v('boc3_agent')}"`)}</div>
    <div>${field('Insurance provider','insurance_provider',`value="${v('insurance_provider')}"`,true)}
    ${field('Insurance policy number','insurance_policy',`value="${v('insurance_policy')}"`)}
    ${field('Insurance type','insurance_type',`value="${v('insurance_type')}" placeholder="Auto liability / cargo"`)}
    ${field('Insurance expiration','insurance_exp',`type="date" value="${v('insurance_exp')}"`)}</div>
    <div>${sel('Tax ID type','tax_id_type',[['ein','EIN'],['ssn','SS#']],true)}
    ${field('Tax ID last 4 only','tax_id_last4',`inputmode="numeric" maxlength="4" pattern="[0-9]{4}" value="${v('tax_id_last4')}"`,true)}
    ${field('ELD provider','eld_provider',`value="${v('eld_provider')}"`)}
    ${field('Hours of service remaining (minutes)','hos_remaining_minutes',`type="number" min="0" value="${v('hos_remaining_minutes')}"`)}</div>
    </div><div class="stepnav">${back}<button class="btn">Save &amp; Next →</button></div></form></div>`;
  if(appStep===3) return `<div class="card"><h2>Step 4 — Truck &amp; trailer</h2>
    ${(trucks||[]).map(t=>`<span class="badge">${esc(t.year||'')} ${esc(t.make)} ${esc(t.model)}${t.miles?` · ${(+t.miles).toLocaleString()} mi`:''} · ${esc(t.status)}${t.trailer_type?` · trailer: ${esc(t.trailer_type)} ${esc(t.trailer_number||'')}`:''}</span>`).join('')||'<p class="mut">No truck saved yet.</p>'}
    <form id="truckform"><div class="grid">
    <div>${field('Make','make','')}${field('Model','model','')}${field('Year','year','type="number"')}</div>
    <div>${field('Miles','miles','type="number" min="0"')}${field('Unit number','unit_number')}${field('Plate','plate')}${field('Plate state','plate_state')}${field('VIN last 6','vin_last6','maxlength="6"')}</div>
    <div>${field('Trailer type','trailer_type','placeholder="Chassis / flatbed / van…"')}${field('Trailer / chassis number','trailer_number')}${field('Trailer plate','trailer_plate')}</div>
    </div><div class="stepnav">${back}<button class="btn navy">Save truck &amp; Next →</button></div></form>
    <p class="mut">No truck to add right now? <button class="btn small ghost" onclick="appGo(4)">Skip to documents</button></p></div>`;
  if(appStep===4){
    if(!d) return `<div class="card"><h2>Step 5 — Documents</h2><p class="sub">Save step 1 first so your documents attach to your application.</p><div class="stepnav">${back}</div></div>`;
    const rows=[['cdl','CDL (driver license)'],['insurance_card','Insurance card'],['twic','TWIC card'],['medical_card','DOT medical card']];
    return `<div class="card"><h2>Step 5 — Documents</h2>
    <p class="sub">Upload a clear photo or scan of each card. Only you and RailRunner can see these.</p>
    ${rows.map(([t,label])=>{ const have=(docs||[]).filter(x=>x.doc_type===t);
      return `<div style="margin:10px 0"><strong>${label}</strong>
      ${have.map(x=>`<div class="mut">📄 ${esc(x.file_name)} · ${new Date(x.created_at).toLocaleDateString()} <a href="#" onclick="viewDriverDoc('${x.file_path}');return false">View</a></div>`).join('')||'<div class="mut">Not uploaded yet.</div>'}
      <form class="docform" data-type="${t}"><input type="file" name="file" accept="image/*,.pdf" required> <button class="btn small navy">Upload</button></form></div>`; }).join('')}
    <div class="stepnav">${back}<button class="btn" onclick="appGo(5)">Next →</button></div></div>`;
  }
  if(appStep===5) return `<div class="card"><h2>Step 6 — Payout setup</h2>
    <p class="sub">RailRunner pays drivers through Stripe. Set up your payout account once — bank details go straight to Stripe, never to RailRunner — then every delivered load's pay can be cashed out anytime from My pay. You can finish this now or after approval, but pay can't be released until it's done.</p>
    ${!d?'<p class="mut">Save step 1 first, then set up payouts.</p>'
      :d.stripe_account_id&&d.stripe_payouts_enabled?`<p><span class="badge green">Payouts on</span> <span class="mut">Your Stripe account is connected.</span></p>`
      :d.stripe_account_id?`<p><span class="badge gold">Setup started</span> <span class="mut">Stripe still needs a few details before payouts can reach you.</span></p><button class="btn" onclick="stripeOnboard()">Finish Stripe setup</button>`
      :`<button class="btn" onclick="stripeOnboard()">Set up payouts with Stripe</button>`}
    <div class="stepnav">${back}<button class="btn" onclick="appGo(6)">Next →</button></div></div>`;
  // Step 6 — agreement & submit
  const missing=[];
  if(d){
    if(!d.legal_name) missing.push('legal name (step 1)');
    if(!d.license_number) missing.push('CDL number (step 2)');
    if(!d.dot_number) missing.push('USDOT number (step 3)');
    if(!d.mc_number) missing.push('MC number (step 3)');
    if(!d.insurance_provider) missing.push('insurance provider (step 3)');
    if(!d.tax_id_last4) missing.push('tax ID last 4 (step 3)');
  }
  return `<div class="card"><h2>Step 7 — Driver agreement &amp; submit</h2>
  ${!d?'<p class="sub">Save step 1 first.</p><div class="stepnav">'+back+'</div>'
    :d.application_submitted_at&&d.agreement_accepted_at
      ?`<p><span class="badge green">Agreement on file</span> <span class="mut">Signed by <strong>${esc(d.agreement_signature)}</strong> on ${new Date(d.agreement_accepted_at).toLocaleString()} · terms ${esc(d.agreement_version)}${d.application_submitted_at?` · application submitted ${new Date(d.application_submitted_at).toLocaleString()}`:''}</span></p>
        <p class="mut">Need to send it again after fixing something? Sign and submit below — it re-enters the review queue with a new timestamp.</p>
        ${agreementFormHTML(missing,back)}`
      :agreementFormHTML(missing,back)}
  </div>`;
}
function agreementFormHTML(missing,back){
  return `${missing.length?`<p class="msg err" style="display:block">Still missing: ${missing.map(esc).join(', ')}. Go back and save those steps first.</p>`:''}
  <div class="termsbox"><strong>RailRunner Driver Agreement — ${AGREEMENT_VERSION}</strong><br><br>
  1. <strong>Independent contractor.</strong> You run under your own authority (your USDOT/MC numbers) and are responsible for your truck, fuel, insurance, taxes, and compliance.<br>
  2. <strong>Credentials stay current.</strong> You keep your CDL, insurance, TWIC, and medical card valid and update the dates here when they renew. An expired credential pauses your account automatically.<br>
  3. <strong>Hours of service &amp; fatigue.</strong> You never drive past your legal hours. If you are fatigued or out of time, you send an SOS and a certified driver finishes the load — no penalty for protecting yourself and the freight.<br>
  4. <strong>Load care.</strong> You confirm BOL, container, chassis, and seal numbers at pickup, keep the load secure, and record proof of delivery (receiver name, signature, photo) at drop-off.<br>
  5. <strong>Location sharing.</strong> While you are on duty and on a load or SOS run, the RailRunner app shares your phone's location with that load's shipper, the receiver, and RailRunner dispatch — only for that load, and only while you are sharing. It stops when you go off duty or the load is delivered.<br>
  6. <strong>Pay.</strong> Driver pay for each load is shown before you book. Pay is released when delivery is confirmed and is paid through Stripe to your connected payout account; you choose instant or standard payout. RailRunner never sees your full bank or tax ID — tax ID on file here is last 4 only.<br>
  7. <strong>SOS certification</strong> is separate from approval and is granted by RailRunner after certification and chain inspection; SOS drivers use only approved chains from partner yards.<br>
  8. <strong>Conduct.</strong> No load is worth an unsafe act. RailRunner may pause or remove any driver for safety, fraud, or repeated service failures.<br>
  9. <strong>Changes.</strong> If these terms change, you will be asked to accept the new version before booking again.</div>
  <form id="agreeform">
  <label style="display:flex;gap:8px;align-items:flex-start;font-weight:600"><input type="checkbox" required style="width:auto;margin-top:4px"> I have read and agree to the RailRunner Driver Agreement (${AGREEMENT_VERSION}).</label>
  ${field('Type your full legal name to sign','agreement_signature','autocomplete="name"',true)}
  <div class="stepnav">${back}<button class="btn" ${missing.length?'disabled':''}>Sign &amp; submit my application</button></div></form>`;
}
function wireWizard(d){
  applyAppDraft();
  const f=document.getElementById('appform');
  if(f) f.onsubmit=e=>appSaveStep(e,d);
  const tf=document.getElementById('truckform');
  if(tf) tf.onsubmit=async e=>{
    e.preventDefault(); const o=clean(formData(e.target));
    ['year','miles'].forEach(k=>{ if(o[k]) o[k]=+o[k]; });
    if(o.make&&o.model){
      const {error}=await sb.from('trucks').insert({owner_id:user.id,driver_id:d?.id||null,...o});
      if(error) return say(error.message,false);
      Object.keys(o).forEach(k=>delete appDraft[k]);
      say('Truck saved.');
    }
    appStep=4; render();
  };
  document.querySelectorAll('.docform').forEach(form=>{
    form.onsubmit=e=>uploadDriverDoc(e,d,form.dataset.type);
  });
  const af=document.getElementById('agreeform');
  if(af) af.onsubmit=e=>appSubmit(e,d);
}
async function appSaveStep(e,d){
  e.preventDefault();
  const o=clean(formData(e.target));
  ['years_experience','hos_remaining_minutes'].forEach(k=>{ if(o[k]) o[k]=+o[k]; });
  const q=d?sb.from('drivers').update(o).eq('id',d.id):sb.from('drivers').insert({owner_id:user.id,...o});
  const {error}=await q;
  if(error) return say(error.message,false);
  Object.keys(o).forEach(k=>delete appDraft[k]);
  say('Saved.');
  appStep=Math.min(APP_STEPS.length-1,appStep+1);
  render();
}
window.uploadDriverDoc=async(e,d,type)=>{
  e.preventDefault();
  if(!d){ say('Save step 1 first.',false); return false; }
  const file=e.target.file.files[0]; if(!file) return false;
  const path=`${d.id}/${type}-${Date.now()}-${file.name.replace(/[^\w.\-]+/g,'_')}`;
  const {error}=await sb.storage.from('driver-documents').upload(path,file);
  if(error){ say(error.message,false); return false; }
  const {error:e2}=await sb.from('driver_documents').insert({driver_id:d.id,uploader_id:user.id,doc_type:type,file_name:file.name,file_path:path});
  if(e2){ say(e2.message,false); return false; }
  say('Document uploaded — RailRunner can see it in your review.');
  render(); return false;
};
window.viewDriverDoc=async path=>{
  const {data,error}=await sb.storage.from('driver-documents').createSignedUrl(path,3600);
  if(error) return say(error.message,false);
  window.open(data.signedUrl,'_blank');
};
async function appSubmit(e,d){
  e.preventDefault();
  if(!d) return say('Save step 1 first.',false);
  const sig=e.target.agreement_signature.value.trim();
  if(!sig) return say('Type your full legal name to sign.',false);
  const now=new Date().toISOString();
  const {error}=await sb.from('drivers').update({
    agreement_signature:sig, agreement_accepted_at:now,
    agreement_version:AGREEMENT_VERSION, application_submitted_at:now}).eq('id',d.id);
  if(error) return say(error.message,false);
  appDraft={};
  appStep=6;
  say('Application submitted. It is in the RailRunner review queue now — loads unlock as soon as you are approved.');
  render();
}

/* ---------- admin: driver application review queue ---------- */
async function fillAppQueue(){
  const el=document.getElementById('appqueue'); if(!el) return;
  const {data:apps,error}=await sb.from('drivers').select('*')
    .not('application_submitted_at','is',null).order('application_submitted_at',{ascending:false});
  if(error){ el.innerHTML=''; return; }
  const pending=(apps||[]).filter(a=>a.status==='enrolled'||(a.status==='declined'&&(!a.reviewed_at||a.application_submitted_at>a.reviewed_at)));
  const reviewed=(apps||[]).filter(a=>!pending.includes(a)).slice(0,5);
  let docsByDriver={};
  if((apps||[]).length){
    const {data:dd}=await sb.from('driver_documents').select('*').in('driver_id',(apps||[]).map(a=>a.id));
    (dd||[]).forEach(x=>{ (docsByDriver[x.driver_id]=docsByDriver[x.driver_id]||[]).push(x); });
  }
  const docLabel={cdl:'CDL',insurance_card:'Insurance card',twic:'TWIC',medical_card:'Medical card',other:'Document'};
  const card=a=>{
    const docs=docsByDriver[a.id]||[];
    return `<div class="load"><h3>${esc(a.legal_name)}</h3>
    <span class="badge ${a.status==='verified'||a.status==='sos_certified'?'green':a.status==='declined'?'red':'gold'}">${esc(a.status.replace('_',' '))}</span>
    <span class="badge">Submitted ${new Date(a.application_submitted_at).toLocaleString()}</span>
    <p class="mut">${esc(a.phone)} · ${esc(a.email)} · ${esc(a.city)}, ${esc(a.state)}<br>
    CDL ${esc(a.license_number)} (${esc(a.license_state)} ${esc(a.license_class)}) exp ${esc(a.license_exp||'—')} · DOT ${esc(a.dot_number)} · MC ${esc(a.mc_number)}<br>
    Insurance ${esc(a.insurance_provider)} exp ${esc(a.insurance_exp||'—')} · TWIC exp ${esc(a.twic_exp||'—')} · Tax ID ${esc(a.tax_id_type.toUpperCase())} ••${esc(a.tax_id_last4)}${credFlags(a)}
    <br>Agreement: ${a.agreement_accepted_at?`signed by <strong>${esc(a.agreement_signature)}</strong> · ${new Date(a.agreement_accepted_at).toLocaleString()} · ${esc(a.agreement_version)}`:'<span class="badge red">Not signed</span>'}
    <br>Documents: ${docs.length?docs.map(x=>`<a href="#" onclick="viewDriverDoc('${x.file_path}');return false">${esc(docLabel[x.doc_type]||'Document')}</a>`).join(' · '):'none uploaded'}</p>
    ${a.reviewed_at?`<p class="mut">Last review ${new Date(a.reviewed_at).toLocaleString()}${a.review_note?` — ${esc(a.review_note)}`:''}</p>`:''}
    <label>Note to driver (required to decline, optional to approve)</label>
    <input id="rev-note-${a.id}" value="${a.status==='declined'?esc(a.review_note||''):''}" placeholder="e.g. Insurance card photo is blurry — upload a clearer one">
    ${a.status!=='verified'&&a.status!=='sos_certified'?`<button class="btn small" onclick="adminReview('${a.id}','verified')">✅ Approve driver</button>`:''}
    ${a.status!=='declined'?`<button class="btn small ghost" onclick="adminReview('${a.id}','declined')">Decline</button>`:''}
    </div>`;
  };
  el.innerHTML=`<h2>Driver applications — review queue</h2>
  ${pending.length?pending.map(card).join(''):'<p class="mut">No applications waiting for review.</p>'}
  ${reviewed.length?`<h2>Recently reviewed</h2>${reviewed.map(card).join('')}`:''}`;
}
window.adminReview=async(id,decision)=>{
  const note=document.getElementById('rev-note-'+id)?.value.trim()||'';
  if(decision==='declined'&&!note) return say('Add a note telling the driver what to fix before declining.',false);
  const patch={status:decision,reviewed_at:new Date().toISOString(),reviewed_by:user.id,review_note:note};
  if(decision==='verified') patch.sos_certified=false;
  const {error}=await sb.from('drivers').update(patch).eq('id',id);
  if(error) return say(error.message,false);
  say(decision==='verified'
    ?'Driver approved. They can see and take loads now. SOS certification stays a separate step in the drivers table.'
    :'Application declined with your note. The driver sees it and can fix and resubmit.');
  render();
};

init();
