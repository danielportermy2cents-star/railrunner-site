const VAPID='BA5GOz34kY7__dby778OGnHG76EOVjGke9whdAumRYvxqECLOO3cg8LHoWQIhTiabnivPgRt-9pc2aiK7yMzfKY';
const SB='https://cytoicxxasnpnrndsuhh.supabase.co', KEY='sb_publishable_WMSAobjnt08WUZuUlqS4SA_--bT96ex';
function b64(s){const p='='.repeat((4-s.length%4)%4);const r=atob((s+p).replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(r,c=>c.charCodeAt(0))}
async function railRunnerNotify(btn){
 if(!('serviceWorker' in navigator)||!('PushManager' in window)){btn.textContent='Notifications not supported on this device';return}
 btn.textContent='Turning on…';
 const perm=await Notification.requestPermission();
 if(perm!=='granted'){btn.textContent='Notifications blocked — allow them in your browser settings';return}
 const reg=await navigator.serviceWorker.register('/sw.js');
 const sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64(VAPID)});
 const j=sub.toJSON();
 await fetch(SB+'/rest/v1/push_subscriptions',{method:'POST',headers:{apikey:KEY,Authorization:'Bearer '+KEY,'Content-Type':'application/json',Prefer:'resolution=merge-duplicates'},body:JSON.stringify({endpoint:j.endpoint,p256dh:j.keys.p256dh,auth:j.keys.auth,user_agent:navigator.userAgent})});
 btn.textContent='🔔 Notifications on — RailRunner can reach you';
 btn.disabled=true;
}
document.addEventListener('DOMContentLoaded',()=>{const b=document.getElementById('notify-btn');if(b)b.onclick=()=>railRunnerNotify(b).catch(()=>b.textContent='Could not turn on — try again')});
