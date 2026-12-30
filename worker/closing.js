const closingTasks={
 garbage:{name:"Garbage box outside",recurrence:"Every Monday",weekday:1},
 oil:{name:"Change cooking oil",recurrence:"Every 4 days",days:4},
 cleaning:{name:"General cleaning",recurrence:"Every Sunday",weekday:0}
};
const closingDateShift=(date,days)=>new Date(Date.parse(date+"T00:00:00Z")+days*86400000).toISOString().slice(0,10);
const closingWeekday=date=>new Date(date+"T00:00:00Z").getUTCDay();
const closingNextWeekday=(date,weekday,includeToday=false)=>closingDateShift(date,(weekday-closingWeekday(date)+7)%7||(includeToday?0:7));
const closingValidDate=date=>typeof date==="string"&&/^20\d\d-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/.test(date)&&Number.isFinite(Date.parse(date+"T00:00:00Z"))&&new Date(date+"T00:00:00Z").toISOString().slice(0,10)===date;
const closingValidTime=time=>typeof time==="string"&&/^([01]\d|2[0-3]):[0-5]\d$/.test(time);
async function closingInit(env,today,existing){
 for(const [id,t] of Object.entries(closingTasks)){
  if(existing.some(r=>r.task_id===id))continue;
  const due=t.weekday===undefined?null:closingNextWeekday(today,t.weekday,true);
  await env.DB.prepare("INSERT OR IGNORE INTO closing_task_state(task_id,next_due) VALUES(?,?)").bind(id,due).run();
 }
}
function closingWindow(config,now){
 if(!closingValidTime(config.close_time))return null;
 const today=rigaDate(now),p=rigaParts(now,{hour:"2-digit",minute:"2-digit",hourCycle:"h23"}),minute=+p.hour*60 + +p.minute;
 const close=+config.close_time.slice(0,2)*60 + +config.close_time.slice(3,5);
 // Check the previous/current/next local calendar day's closing time, including midnight.
 // Window runs from configured lead until 2 hours after scheduled close.
 for(const offset of [-1,0,1]){
  const delta=minute-(close+offset*1440);
  if(delta>=-config.lead_minutes&&delta<=120)return closingDateShift(today,offset);
 }
 return null;
}
async function closingSnapshot(env,now){
 const today=rigaDate(now),config=await env.DB.prepare("SELECT close_time,lead_minutes,revision FROM closing_reminder_config WHERE id=1").first();
 if(!config)throw new Error("Closing config unavailable");
 let rows=(await env.DB.prepare("SELECT * FROM closing_task_state ORDER BY task_id").all()).results||[];
 if(rows.length<3){await closingInit(env,today,rows);rows=(await env.DB.prepare("SELECT * FROM closing_task_state ORDER BY task_id").all()).results||[]}
 const window_day=closingWindow(config,now),dueBy=window_day>today?window_day:today;
 return {today,config,window_day,window_key:window_day?window_day+"-"+config.close_time+"-"+config.lead_minutes:null,
 tasks:rows.map(r=>({...r,...closingTasks[r.task_id],due:r.next_due!==null&&r.next_due<=dueBy,overdue:r.next_due!==null&&r.next_due<today}))};
}
async function closingRoutes(request,env,url){
 const p=url.pathname,method=request.method;
 if(!["/api/staff/closing","/api/staff/closing/config","/api/staff/closing/oil-date","/api/staff/closing/action"].includes(p))return null;
 try{
  if(!await manager(request,env))return bad("Staff access required",403);
  if(method==="POST"&&request.headers.get("origin")!==url.origin)return bad("Invalid origin",403);
  const now=Date.now(),snapshot=await closingSnapshot(env,now);
  if(p==="/api/staff/closing"&&method==="GET")return json(snapshot);
  if(method!=="POST")return bad("Method not allowed",405);
  const v=await readJSON(request);
  if(!Number.isSafeInteger(v.expected_revision)||v.expected_revision<0)return bad("Refresh checklist first");
  if(p==="/api/staff/closing/config"){
   if(!closingValidTime(v.close_time)||!Number.isInteger(v.lead_minutes)||v.lead_minutes<5||v.lead_minutes>180)return bad("Enter closing time and a lead of 5–180 minutes");
   const result=await env.DB.prepare("UPDATE closing_reminder_config SET close_time=?,lead_minutes=?,revision=revision+1 WHERE id=1 AND revision=?").bind(v.close_time,v.lead_minutes,v.expected_revision).run();
   if(!result.meta?.changes)return bad("Settings changed; refresh first",409);
   return json(await closingSnapshot(env,now));
  }
  const action=p==="/api/staff/closing/oil-date"?"schedule":v.action;
  const id=action==="schedule"?"oil":v.task_id;
  if(!Object.hasOwn(closingTasks,id)||!["schedule","done","not_done"].includes(action))return bad("Invalid checklist action");
  if(action==="schedule"&&p!=="/api/staff/closing/oil-date")return bad("Invalid checklist action");
  const task=snapshot.tasks.find(t=>t.task_id===id);
  if(task.revision!==v.expected_revision)return bad("Checklist changed; refresh first",409);
  let next=task.next_due;
  if(action==="schedule"){
   if(task.next_due!==null)return bad("Oil schedule is already configured",409);
   if(!closingValidDate(v.first_due))return bad("Enter the actual first oil-change due date");
   next=v.first_due;
  }else{
   if(!task.due)return bad("Task is not due yet",409);
   if(action==="not_done"&&task.last_attempt_status==="not_done"&&task.last_attempt_date===snapshot.today)return bad("Not done already recorded today; task remains pending",409);
   if(action==="done"){
    const recurrence=closingTasks[id];
    // Oil is four days after actual completion; weekly dates remain their fixed weekdays.
    const base=task.next_due>snapshot.today?task.next_due:snapshot.today;
    next=recurrence.days?closingDateShift(snapshot.today,recurrence.days):closingNextWeekday(base,recurrence.weekday);
   }
  }
  const result=await env.DB.prepare("INSERT INTO closing_task_events(event_id,task_id,expected_revision,action,due_before,due_after,local_date,happened_at) SELECT ?,task_id,revision,?,next_due,?,?,? FROM closing_task_state WHERE task_id=? AND revision=?").bind(crypto.randomUUID(),action,next,snapshot.today,now,id,v.expected_revision).run();
  if(!result.meta?.changes)return bad("Checklist changed; refresh first",409);
  return json(await closingSnapshot(env,now));
 }catch(e){if(e instanceof SyntaxError||e?.message==="Invalid body")return bad("Invalid request body");console.error("Closing checklist unavailable");return bad("Closing checklist unavailable",503)}
}
