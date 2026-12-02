import {API_URL} from './api';
import {getToken} from '../lib/token';

export type IdentityStatus = 'pending'|'approved'|'rejected';
export interface IdentityRequest {
  id:number; version:number; status:IdentityStatus;
  method:'student_id'|'valid_id'|'faculty_attestation';
  note?:string|null; review_notes?:string|null; submitted_at?:string|null; reviewed_at?:string|null;
  has_document:boolean;
  student:{id:number;student_id:string;full_name:string;course?:string;section?:string};
}
export const identityMethodLabel = (method:string) => ({student_id:'Student ID',valid_id:'Other valid ID',faculty_attestation:'No ID · verify in person'}[method] || method);

async function identityResponse(path:string,options:RequestInit={},asDocument=false) {
  const token=getToken();
  if(!token)throw new Error('Sign in again to review identities.');
  const controller=new AbortController();
  const abort=()=>controller.abort();options.signal?.addEventListener('abort',abort,{once:true});
  if(options.signal?.aborted)controller.abort();
  const timeout=setTimeout(abort,15000);
  try{
    let response:Response;
    try{response=await fetch(`${API_URL}${path}`,{...options,signal:controller.signal,cache:'no-store',headers:{Accept:'application/json',Authorization:`Bearer ${token}`,...options.headers}});}
    catch(error){if(options.signal?.aborted)throw error;throw new Error('Could not reach the server. Check your connection and refresh the list before retrying.');}
    if(getToken()!==token)throw new Error('Account changed. Reopen identity verification on the correct account.');
    if(!response.ok){const body=await response.json().catch(()=>({}));throw new Error(Object.values(body.errors??{}).flat().join(' ')||body.message||'Could not complete this identity request.');}
    const data=await (asDocument?response.blob():response.json());
    if(getToken()!==token)throw new Error('Account changed. Reopen identity verification on the correct account.');
    return data;
  }finally{clearTimeout(timeout);options.signal?.removeEventListener('abort',abort);}
}
export async function listIdentityRequests(status:string,search:string,page:number,signal?:AbortSignal):Promise<{data:IdentityRequest[];meta:{current_page:number;last_page:number;total:number}}> {
  const params=new URLSearchParams({search,page:String(page)});if(status!=='all')params.set('status',status);
  return identityResponse(`/identity-verifications?${params}`,{signal});
}
export async function reviewIdentityRequest(request:IdentityRequest,decision:'approved'|'rejected',reason:string,confirmed:boolean) {
  if(reason.trim().length<3)throw new Error('Enter a reason with at least three characters.');
  if(decision==='approved'&&!confirmed)throw new Error('Confirm that you verified the student’s identity before approving.');
  return identityResponse(`/identity-verifications/${request.id}/review`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({version:request.version,decision,reason:reason.trim(),identity_confirmed:confirmed})});
}
export async function identityDocument(id:number,signal?:AbortSignal):Promise<Blob> {
  const token=getToken();
  const blob:Blob=await identityResponse(`/identity-verifications/${id}/document`,{signal},true);
  if(getToken()!==token)throw new Error('Account changed. Reopen identity verification on the correct account.');
  if(!['image/jpeg','image/png','application/pdf'].includes(blob.type.split(';')[0]))throw new Error('This ID document cannot be previewed.');
  return blob;
}
