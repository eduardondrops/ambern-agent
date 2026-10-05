import {AppError} from './core.ts';
import type {CalendarStorage} from './google-calendar.ts';
// Scan without pulling every conversation replay into a single DO memory allocation.
export async function* storageEntries<T>(storage:CalendarStorage,prefix:string){
 if(!storage.list)throw new AppError('deletion_not_available',503);
 let startAfter:string|undefined;
 for(;;){const page=await storage.list<T>({prefix,limit:128,...(startAfter?{startAfter}:{})});for(const pair of page)yield pair;if(page.size<128)return;const next=[...page.keys()].at(-1);if(next===startAfter)throw new AppError('storage_scan_failed',503);startAfter=next;}
}
