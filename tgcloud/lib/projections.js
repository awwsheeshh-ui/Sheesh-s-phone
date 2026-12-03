import { db } from 'sdk';
import { and, eq, lt } from 'sdk/db';
import { normalizedSnapshots, noteItems, journalEntries, todoItems, todoLists, goalItems, goalTasks,
  shytLyfGoals, shytLyfHabits, shytLyfPlan, shytLyfCheckins, shytLyfJournal, shytLyfEvents,
  userBookmarks, userWidgets } from '../schema.js';
import { projectionData } from './projection-data.js';

const tables={noteItems,journalEntries,todoItems,todoLists,goalItems,goalTasks,shytLyfGoals,shytLyfHabits,
  shytLyfPlan,shytLyfCheckins,shytLyfJournal,shytLyfEvents,userBookmarks,userWidgets};

// The snapshot is authoritative. Manifests record expected counts after the
// batches succeed. Readers must check the current snapshot version and counts,
// since cleanup can race with an older backfill. A failed backfill is retried.
// Cleanup only removes versions older than this one, never a newer projection.
export async function projectSnapshot(feature, userId, version, snapshot) {
  if (!Number.isSafeInteger(version) || version < 0) return;
  const collections=projectionData(feature,snapshot);if(!collections)return;
  const where=and(eq(normalizedSnapshots.userId,userId),eq(normalizedSnapshots.feature,feature),eq(normalizedSnapshots.version,version));
  if(await db.select().from(normalizedSnapshots).where(where).get())return;
  for(const [name,items] of Object.entries(collections)){
    const table=tables[name];
    for(let start=0;start<items.length;start+=40){
      const rows=items.slice(start,start+40).map((item,index)=>{
        const position=start+index;
        const candidate=item && typeof item==='object' ? (item.id ?? item.date) : null;
        return {userId,version,position,itemId:String(candidate ?? position).slice(0,200),data:item && typeof item==='object' ? item : {value:item ?? null}};
      });
      await db.insert(table).values(rows).onConflictDoNothing({target:[table.userId,table.version,table.position]}).run();
    }
  }
  const counts=Object.fromEntries(Object.entries(collections).map(([name,items])=>[name,items.length]));
  await db.insert(normalizedSnapshots).values({userId,feature,version,counts,completedAt:Date.now()})
    .onConflictDoNothing({target:[normalizedSnapshots.userId,normalizedSnapshots.feature,normalizedSnapshots.version]}).run();
  for(const name of Object.keys(collections)){
    const table=tables[name];
    await db.delete(table).where(and(eq(table.userId,userId),lt(table.version,version))).run();
  }
  await db.delete(normalizedSnapshots).where(and(eq(normalizedSnapshots.userId,userId),eq(normalizedSnapshots.feature,feature),lt(normalizedSnapshots.version,version))).run();
}
export async function tryProjectSnapshot(feature,userId,version,snapshot){
  try{await projectSnapshot(feature,userId,version,snapshot)}catch(error){console.warn('Normalized backfill deferred for '+feature,error)}
}
