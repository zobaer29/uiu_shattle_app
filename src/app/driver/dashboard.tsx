import { useAuthSession } from '@/store/auth-session';
import { useSharedLocation } from '@/services/location';
import { recoverTrip } from '@/services/operations';
import { useCallback,useEffect,useState,useRef } from 'react';
import { useDispatch } from 'react-redux';
import { AppState,Pressable,ScrollView,StyleSheet,View,TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { clearTrip,setTrip } from '@/store/trip-session';
import { API_URL } from '@/services/api';
type Assignment={id:string;route_id:string;bus_id:string;route_name:string;registration_number:string;direction:'outbound'|'return';capacity:number};
type Trip={id:string;driver_id:string;route_name:string;direction:string;capacity:number;passenger_count:number|null;occupancy_version:number};
export default function DriverDashboard(){
 const {session,signOut,invalidate}=useAuthSession(),dispatch=useDispatch();
 const token=session?.token,driverId=session?.user.id;
 const api=API_URL;
 const [assignments,setAssignments]=useState<Assignment[]>([]),[selected,setSelected]=useState('');
 const [trip,setCurrent]=useState<Trip|null>(null),[verified,setVerified]=useState(false);
 const [message,setMessage]=useState('Checking server trip state…'),[submitting,setSubmitting]=useState(false);
 const sequence=useRef(0),mounted=useRef(true);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 const [verifiedToken,setVerifiedToken]=useState<string|undefined>();
 const authorized=verified&&verifiedToken===token;
 const [count,setCount]=useState(''),[foreground,setForeground]=useState(AppState.currentState==='active');
 const sync=useCallback(async(signal?:AbortSignal)=>{
  if(!token||!driverId)return;
  const request=++sequence.current;
  const controller=new AbortController();
  const abort=()=>controller.abort();signal?.addEventListener('abort',abort,{once:true});
  if(signal?.aborted)controller.abort();
  const timeout=setTimeout(abort,8000);
  try{
   const [current,available]=await Promise.all([fetch(`${api}/trips/current`,{signal:controller.signal,headers:{Authorization:`Bearer ${token}`}}),fetch(`${api}/assignments`,{signal:controller.signal,headers:{Authorization:`Bearer ${token}`}})]);
   if(current.status===401||available.status===401)invalidate();
   if(!current.ok||!available.ok)throw new Error(current.status===401?'Session expired; sign in again':'Unable to verify trip; tracking paused. Retry.');
   const value=(await current.json()).trip,items=await available.json();
   recoverTrip(value,driverId);
   if(signal?.aborted||!mounted.current||request!==sequence.current)return;
   setCurrent(value);setAssignments(items);setVerifiedToken(token);setVerified(true);
   if(value)dispatch(setTrip(value.id));else dispatch(clearTrip());
   return true;
  }catch(error){if(signal?.aborted||!mounted.current||request!==sequence.current)return;setVerified(false);setCurrent(null);dispatch(clearTrip());setMessage(controller.signal.aborted?'Recovery timed out; tracking paused. Retry.':error instanceof Error?error.message:'Recovery failed');}
  finally{clearTimeout(timeout);signal?.removeEventListener('abort',abort);}
 },[api,token,driverId,dispatch,invalidate]);
 useEffect(()=>{
  const controller=new AbortController();let pending=false;
  const load=()=>{if(pending)return;pending=true;void sync(controller.signal).finally(()=>{pending=false;});};
  load();const timer=setInterval(load,10000);
  const listener=AppState.addEventListener('change',state=>{setForeground(state==='active');if(state==='active'){setVerified(false);load();}});
  return ()=>{controller.abort();clearInterval(timer);listener.remove();};
 },[sync]);
 const {position,error,retry:retryGps}=useSharedLocation(authorized&&foreground&&trip&&token?driverId:undefined,true);
 const trackedTripId=trip?.id;
 useEffect(()=>{
  if(!position||!trackedTripId||!authorized||!token)return;
  const controller=new AbortController();let active=true;
  const {latitude,longitude,accuracy}=position.coords;
  fetch(`${api}/trips/${trackedTripId}/location`,{method:'POST',signal:controller.signal,headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({latitude,longitude,...(accuracy!==null&&accuracy>=0?{accuracyMeters:accuracy}:{})})})
   .then(response=>{if(!active)return;if(!response.ok){setMessage('Location rejected; checking server state');if(response.status===401||response.status===403){setVerified(false);void sync();}}else setMessage('GPS update delivered');})
   .catch(()=>{if(active)setMessage('Network unavailable; GPS update was not delivered');});
  return ()=>{active=false;controller.abort();};
 },[position,trackedTripId,authorized,token,api,sync]);
 async function action(path:string,method:string,body?:object){
  if(submitting)return;setSubmitting(true);
  try{const response=await fetch(`${api}${path}`,{method,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
   if(!response.ok){const result=await response.json();if(response.status===409)await sync();throw new Error(typeof result.message==='string'?result.message:'Request rejected');}
   if(!mounted.current)return;if(await sync())setMessage('Saved');
  }catch(error){setMessage(error instanceof Error?error.message:'Request failed');}finally{setSubmitting(false);}
 }
 const assignment=assignments.find(item=>item.id===selected);
 return <ThemedView style={styles.container}><ScrollView contentContainerStyle={styles.content}><SafeAreaView>
  <View style={styles.header}><ThemedText type="subtitle">Driver service</ThemedText><Pressable onPress={()=>void signOut().catch(()=>setMessage('Logout failed; retry'))}><ThemedText>Logout</ThemedText></Pressable></View>
  <View style={styles.card}><ThemedText>{authorized?'Server state verified':'Tracking paused until server verification'}</ThemedText><Pressable onPress={()=>void sync()}><ThemedText>Refresh / retry recovery</ThemedText></Pressable>
   {trip?<><ThemedText>{trip.route_name} · {trip.direction==='return'?'Inbound / return':'Outbound'}</ThemedText><Pressable disabled={submitting} onPress={()=>void action(`/trips/${trip.id}/end`,'PUT')}><ThemedText>End trip</ThemedText></Pressable><Pressable disabled={submitting} onPress={()=>void action(`/trips/${trip.id}/cancel`,'PUT')}><ThemedText>Cancel trip</ThemedText></Pressable></>:<>
    {assignments.map(item=><Pressable key={item.id} onPress={()=>setSelected(item.id)}><ThemedText>{selected===item.id?'● ':'○ '}{item.route_name} · {item.registration_number} · {item.direction==='return'?'Inbound / return':'Outbound'}</ThemedText></Pressable>)}
    {!assignments.length&&<ThemedText>No assignment available. Contact transport administration.</ThemedText>}
    <Pressable disabled={!authorized||!assignment||submitting} onPress={()=>assignment&&void action('/trips','POST',{driverId,routeId:assignment.route_id,busId:assignment.bus_id,direction:assignment.direction})}><ThemedText>Start selected assignment</ThemedText></Pressable>
   </>}
   <ThemedText style={styles.message}>{error??message}</ThemedText>{error&&<Pressable onPress={retryGps}><ThemedText>Retry GPS permission / service</ThemedText></Pressable>}
  </View>
  {trip&&<View style={styles.card}><ThemedText>PASSENGER COUNT</ThemedText><ThemedText style={styles.occupancy}>{trip.passenger_count??'Unknown'} / {trip.capacity}</ThemedText><TextInput accessibilityLabel="Actual passenger count" keyboardType="number-pad" value={count} onChangeText={setCount} style={{color:'white',padding:12,borderWidth:1,borderColor:'#777'}}/><Pressable disabled={submitting||!/^\d+$/.test(count)||Number(count)>trip.capacity} onPress={()=>void action(`/trips/${trip.id}/occupancy`,'POST',{passengerCount:Number(count),expectedVersion:trip.occupancy_version})}><ThemedText>Save actual count</ThemedText></Pressable><ThemedText>Absolute count entered by driver; refresh after a conflicting update.</ThemedText></View>}
 </SafeAreaView></ScrollView></ThemedView>;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0D0E12' },
  content: { padding: 20 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 },
  eyebrow: { color: '#FF6500', fontSize: 11, letterSpacing: 1.5 },
  logout: { color: '#FF9A8B' },
  card: { padding: 20, marginBottom: 16, borderRadius: 18, backgroundColor: '#18202C' },
  label: { color: '#9B9A9D', fontSize: 11, letterSpacing: 1.2 },
  muted: { color: '#B9BDC7', marginTop: 8 },
  occupancy: { color: '#FFFFFF', fontSize: 36, fontWeight: '700', marginTop: 12 },
  button: { marginTop: 20, padding: 14, alignItems: 'center', borderRadius: 10, backgroundColor: '#FF6500' },
  buttonText: { color: '#FFFFFF', fontWeight: '700' },
  disabledButton: { opacity: 0.55 },
  message: { color: '#B9BDC7', marginTop: 12 },
  cancelButton: { marginTop: 12, padding: 12, alignItems: 'center', borderRadius: 10, borderWidth: 1, borderColor: '#B84C4C' },
  cancelText: { color: '#FF9A8B', fontWeight: '700' },
});
