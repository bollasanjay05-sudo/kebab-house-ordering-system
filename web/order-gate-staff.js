;(()=>{
 const panel=node("section",null,"section"),head=node("div",null,"row"),label=node("div"),badge=node("strong","Checking…"),help=node("p","When closed, the menu stays visible. New orders and table reservations stop; existing orders can still be completed.","small");
 label.append(node("h2","Online ordering"),badge);head.append(label);panel.append(head,help);
 const buttonOpen=button("Open orders",()=>setGate(true),"secondary"),buttonClose=button("Close orders",()=>setGate(false),"danger"),actions=node("div",null,"actions");
 actions.append(buttonOpen,buttonClose);if(managing)panel.append(actions);
 $("paymentTotals").before(panel);
 let gate=null,loading=false;
 function repaint(){badge.textContent=gate?gate.open?"OPEN • accepting new orders":"CLOSED • new orders paused":"Ordering status unavailable";buttonOpen.disabled=loading||!gate||gate.open;buttonClose.disabled=loading||!gate||!gate.open}
 async function fetchGate(){if(loading)return;try{const r=await call("/api/staff/order-state");if(!r.ok)throw Error();gate=await r.json()}catch{gate=null}repaint()}
 async function setGate(open){if(!managing||!gate||loading||gate.open===open)return;if(!confirm(open?"Open ordering for customers now?":"Close ordering now? Existing orders will remain."))return;loading=true;repaint();try{const r=await call("/api/staff/order-state",{open,revision:gate.revision}),j=await r.json();if(!r.ok)throw Error(j.error||"Could not update order status");gate=j;status(open?"Online ordering opened.":"Online ordering closed; finish existing orders.")}catch(e){status(e.message);gate=null}finally{loading=false;await fetchGate()}}
 repaint();fetchGate();setInterval(()=>{if(!document.hidden)fetchGate()},10000);document.addEventListener("visibilitychange",()=>{if(!document.hidden)fetchGate()});
})();
