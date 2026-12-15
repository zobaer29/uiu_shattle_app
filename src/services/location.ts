import * as Location from 'expo-location';
import {useEffect,useState} from 'react';
import {createLocationLease,Position} from './operations';
const leases=new Map<string,ReturnType<typeof createLocationLease>>();
export function useSharedLocation(identity:string|undefined,driver=false){
 const [state,setState]=useState<{owner:string|undefined;position:Position|null;error:string|null}>({owner:undefined,position:null,error:null});
 useEffect(()=>{
  if(!identity)return;
  const key=`${driver?'driver':'student'}:${identity}`;
  let lease=leases.get(key);
  if(!lease){lease=createLocationLease({
   permission:async()=>(await Location.requestForegroundPermissionsAsync()).status==='granted',
   enabled:()=>Location.hasServicesEnabledAsync(),
   watch:(next,error)=>Location.watchPositionAsync({accuracy:Location.Accuracy.High,timeInterval:driver?4000:5000,distanceInterval:driver?5:10},next,error),
  });leases.set(key,lease);}
  return lease.subscribe((position,error)=>setState({owner:identity,position,error}));
 },[identity,driver]);
 return {...(state.owner===identity?state:{position:null,error:null}),retry:()=>{if(identity)leases.get(`${driver?'driver':'student'}:${identity}`)?.retry();}};
}
