// Realtime carries a viewer-specific invalidation only. Always re-fetch through
// the authenticated RPC, including after a reconnect or a tab becomes visible.
export function watchExpenses(client,actor,refresh,status) {
  let channel,closed=false,connected=false,timer,poll;
  const schedule=()=>{
    if(closed || document.hidden) return;
    clearTimeout(timer);
    timer=setTimeout(()=>{if(!closed) refresh();},180);
  };
  function mode(live) {
    if(closed) return;
    connected=live;
    clearInterval(poll);
    poll=setInterval(schedule,live?60000:12000);
    status(!navigator.onLine?'offline':live?'live':'periodic');
  }
  function wake(){
    if(document.hidden) return;
    if(!navigator.onLine) status('offline');
    else {mode(connected);schedule();}
  }
  mode(false);
  if(client.channel) {
    try {
      channel=client.channel('expense-view-'+crypto.randomUUID())
        .on('postgres_changes',{event:'*',schema:'public',table:'expense_refresh',filter:'viewer=eq.'+actor},schedule);
      channel.subscribe(state=>{
        mode(state==='SUBSCRIBED');
        if(state==='SUBSCRIBED') schedule();
      });
    } catch {mode(false);}
  }
  document.addEventListener('visibilitychange',wake);
  window.addEventListener('online',wake);
  window.addEventListener('offline',wake);
  return ()=>{
    closed=true;
    document.removeEventListener('visibilitychange',wake);
    window.removeEventListener('online',wake);
    window.removeEventListener('offline',wake);
    clearTimeout(timer);
    clearInterval(poll);
    if(channel) client.removeChannel(channel);
  };
}
