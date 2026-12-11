// F-183: schema numbers and migrations. SCHEMA is the version this build writes and understands.
// A step upgrades exactly one version (from -> from+1). Add a new step here and raise SCHEMA together; never edit an old step.
//   data(d)  pure: upgrades the JSON of a backup (data.household, data.expenses, ...) and returns the new object.
//   live(ctx) optional async: upgrades a live household in Firestore. ctx = {hid,hh}. It must be safe to run twice
//             (two phones can open the app at the same time, and a failed run is retried from the same step).
export const SCHEMA=1;
export const MIGRATIONS=[
  // Households and backups from before the schema number was kept have none. Version 1 is the first numbered layout; nothing else changed.
  {from:0,to:1,name:'Number the schema',data:d=>({...d,household:{...(d.household||{}),schema:1}})},
];
// Missing, negative, fractional or non-numeric values count as 0 (a layout from before numbering).
export const schemaOf=v=>Number.isInteger(v)&&v>=0?v:0;
// What it would take to bring `from` up to `to`. {ok,steps,newer,reason}. Never touches data.
export function planMigration(from,to=SCHEMA,steps=MIGRATIONS){
  const f=schemaOf(from);
  if(f>to)return {ok:false,newer:true,steps:[],reason:`This data is schema ${f} but this version of the app only knows schema ${to}. Update the app first.`};
  const out=[];
  for(let v=f;v<to;v++){const s=steps.find(x=>x.from===v&&x.to===v+1);if(!s)return {ok:false,newer:false,steps:out,reason:`No migration from schema ${v} to ${v+1}`};out.push(s);}
  return {ok:true,newer:false,steps:out};
}
// Upgrades a parsed backup ({app,schema,createdAt,counts,data}) to `to`. The input is not changed; the result is a new object.
// {ok,parsed,from,to,applied:[step names]} or {ok:false,newer,reason,from}.
export function migrateBackup(parsed,to=SCHEMA,steps=MIGRATIONS){
  const from=schemaOf(parsed?.schema),plan=planMigration(from,to,steps);
  if(!plan.ok)return {ok:false,newer:plan.newer,reason:plan.reason,from};
  let data=structuredClone(parsed.data||{});
  try{for(const s of plan.steps){const next=s.data?s.data(data):data;if(!next||typeof next!=='object')throw new Error('step returned nothing');data=next;}}
  catch(e){return {ok:false,newer:false,reason:`Could not upgrade this backup from schema ${from} to ${to}: ${e.message}`,from};}
  data={...data,household:{...(data.household||{}),schema:to}};
  return {ok:true,parsed:{...parsed,schema:to,data},from,to,applied:plan.steps.map(s=>s.name)};
}
// Runs a live household up to `to`, one step at a time. After each step `save(version)` records it, so a stop part-way
// resumes at the step that did not finish. {ok,from,to,applied} or {ok:false,newer,reason,done}.
export async function migrateLive({hid,hh},save,to=SCHEMA,steps=MIGRATIONS){
  const from=schemaOf(hh?.schema),plan=planMigration(from,to,steps);
  if(!plan.ok)return {ok:false,newer:plan.newer,reason:plan.reason,from,done:0};
  let done=0;
  try{for(const s of plan.steps){await s.live?.({hid,hh});await save(s.to);done++;}}
  catch(e){return {ok:false,newer:false,reason:`Upgrade stopped at schema ${from+done} to ${from+done+1} (${e.message}). Nothing was lost; try again.`,from,done};}
  return {ok:true,from,to,applied:plan.steps.map(s=>s.name)};
}
