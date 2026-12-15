import {useEffect,useState} from 'react';
import {io} from 'socket.io-client';
import {useAuthSession} from '@/store/auth-session';
import {LiveTrip,reconcileSnapshot,newerFix} from './operations';
import {API_URL} from './api';
export function useLiveTrips(routeId:string){
 const {session,invalidate}=useAuthSession(),token=session?.token;
 const [trips,setTrips]=useState<LiveTrip[]>([]),[connected,setConnected]=useState(false),[error,setError]=useState<string|null>(null),[now,setNow]=useState(()=>Date.now());
 const source=`${token}:${routeId}`;const [owner,setOwner]=useState(source);
 if(owner!==source){setOwner(source);setTrips([]);setConnected(false);setError(null);}
 useEffect(()=>{
  if(!token||!routeId)return;
  const api=API_URL;
  let active=true,version=0,requestId=0;
  const ended=new Set<string>(),controllers=new Set<AbortController>();
  async function load(){
   const id=++requestId,startVersion=version,controller=new AbortController();controllers.add(controller);
   try{const response=await fetch(`${api}/trips/active?routeId=${routeId}`,{signal:controller.signal,headers:{Authorization:`Bearer ${token}`}});
    if(response.status===401&&active)invalidate();
    if(!response.ok)throw new Error(response.status===401?'Session expired; sign in again':'Snapshot unavailable');
    const snapshot=await response.json();if(!Array.isArray(snapshot))throw new Error('Invalid snapshot');
    if(active&&id===requestId){setTrips(previous=>reconcileSnapshot(previous,snapshot,startVersion===version,ended));setError(null);}
   }catch(reason){if(active&&!controller.signal.aborted)setError(reason instanceof Error?reason.message:'Snapshot unavailable');}
   finally{controllers.delete(controller);}
  }
  const socket=io(`${api}/shuttle-stream`,{auth:{token},transports:['websocket','polling']});
  socket.on('connect',()=>{if(!active)return;setConnected(true);socket.timeout(5000).emit('joinRoute',routeId,(failure:Error|null,result:{status:string}|undefined)=>{if(!active)return;if(failure||result?.status!=='joined'){setConnected(false);setError('Route subscription unavailable');return;}void load();});});
  socket.on('disconnect',()=>{if(active)setConnected(false);});
  socket.on('connect_error',()=>{if(active){setConnected(false);setError('Live connection unavailable');}});
  socket.on('shuttle:locationUpdate',update=>{
   if(!active||update.routeId!==routeId||ended.has(update.tripId))return;version++;
   const next:LiveTrip={id:update.tripId,route_id:routeId,latitude:update.latitude,longitude:update.longitude,recorded_at:update.recordedAt};
   setTrips(previous=>{const old=previous.find(item=>item.id===next.id);return [...previous.filter(item=>item.id!==next.id),newerFix(old,{...old,...next})];});
  });
  socket.on('shuttle:statusUpdate',update=>{if(!active||update.routeId!==routeId)return;version++;if(update.status!=='active'){ended.add(update.tripId);setTrips(previous=>previous.filter(trip=>trip.id!==update.tripId));}void load();});
  void load();const timer=setInterval(()=>{setNow(Date.now());},5000),refresh=setInterval(()=>void load(),15000);
  return ()=>{active=false;controllers.forEach(controller=>controller.abort());clearInterval(timer);clearInterval(refresh);socket.disconnect();};
 },[token,routeId,invalidate]);
 return {trips,connected,error,now};
}
