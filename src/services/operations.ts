export type Fix={latitude:number;longitude:number;accuracy:number|null};
export type Position={coords:Fix};
type Subscription={remove:()=>void};
type Adapter={permission:()=>Promise<boolean>;enabled:()=>Promise<boolean>;watch:(next:(p:Position)=>void,error:(reason:string)=>void)=>Promise<Subscription>};
// A single asynchronous watcher lease per identity, shared by map and uploader.
export function createLocationLease(adapter:Adapter) {
 const listeners=new Set<(position:Position|null,error:string|null)=>void>();
 let subscription:Subscription|null=null, pending:Promise<void>|null=null;
 let position:Position|null=null,error:string|null=null,generation=0;
 const publish=()=>listeners.forEach(listener=>listener(position,error));
 function start(){
  if(pending||subscription||!listeners.size)return;
  const version=++generation;
  pending=(async()=>{
   try{
    if(!await adapter.permission())throw new Error('Location permission denied');
    if(version!==generation||!listeners.size)return;
    if(!await adapter.enabled())throw new Error('GPS services are disabled');
    if(version!==generation||!listeners.size)return;
    const next=await adapter.watch(value=>{if(version===generation){position=value;error=null;publish();}},reason=>{if(version===generation){error=reason;publish();}});
    if(version!==generation||!listeners.size)next.remove();else subscription=next;
   }catch(reason){if(version===generation){error=reason instanceof Error?reason.message:'GPS unavailable';publish();}}
  })().finally(()=>{pending=null;if(version!==generation)start();});
 }
 return {retry(){generation++;subscription?.remove();subscription=null;position=null;error=null;publish();start();},subscribe(listener:(position:Position|null,error:string|null)=>void){
  listeners.add(listener);listener(position,error);start();
  return ()=>{listeners.delete(listener);if(!listeners.size){generation++;subscription?.remove();subscription=null;position=null;error=null;}};
 }};
}
export type LiveTrip={id:string;route_id:string;route_name?:string;latitude:string|number|null;longitude:string|number|null;recorded_at:string|null;direction?:string};
export function newerFix<T extends LiveTrip>(old:T|undefined,next:T):T {
 return old&&(Date.parse(old.recorded_at??'')||-Infinity)>(Date.parse(next.recorded_at??'')||-Infinity)?{...next,latitude:old.latitude,longitude:old.longitude,recorded_at:old.recorded_at}:next;
}
export function mergeSnapshot(previous:LiveTrip[],snapshot:LiveTrip[]){
 return snapshot.map(next=>newerFix(previous.find(old=>old.id===next.id),next));
}
export function gpsState(trip:LiveTrip,connected:boolean,now=Date.now()) {
 if(!connected)return 'disconnected';
 if(trip.latitude===null||trip.longitude===null||!Number.isFinite(Date.parse(trip.recorded_at??'')))return 'unavailable';
 return now-Date.parse(trip.recorded_at!)>30000?'stale':'live';
}
export function recoverTrip(value:unknown,driverId:string):{id:string}|null{
 if(value===null)return null;
 if(typeof value!=='object'||!value||!('id'in value)||typeof value.id!=='string'||!('driver_id'in value)||value.driver_id!==driverId||!('status'in value)||value.status!=='active')throw new Error('Invalid server trip state');
 const trip=value as Record<string,unknown>;
 if(!['outbound','return'].includes(String(trip.direction))||!Number.isInteger(trip.capacity)||Number(trip.capacity)<1||Number(trip.capacity)>1000||!Number.isInteger(trip.occupancy_version)||Number(trip.occupancy_version)<0||
   (trip.passenger_count!==null&&(!Number.isInteger(trip.passenger_count)||Number(trip.passenger_count)<0||Number(trip.passenger_count)>Number(trip.capacity))))throw new Error('Invalid server trip state');
 return value as {id:string};
}

export function reconcileSnapshot(previous:LiveTrip[],snapshot:LiveTrip[],unchanged:boolean,ended:Set<string>){
 const next=mergeSnapshot(previous,snapshot.filter(trip=>!ended.has(trip.id)));
 return unchanged?next:[...next,...previous.filter(trip=>!ended.has(trip.id)&&!next.some(item=>item.id===trip.id))];
}
