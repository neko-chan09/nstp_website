import React,{useEffect,useRef,useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {useAuth} from '../hooks/useAuth';
import {identityDocument,identityMethodLabel,listIdentityRequests,reviewIdentityRequest,type IdentityRequest} from '../../services/identityVerification';

export default function IdentityReviews(){
  const {user}=useAuth();
  const [status,setStatus]=useState('pending'),[search,setSearch]=useState(''),[debounced,setDebounced]=useState(''),[page,setPage]=useState(1);
  const [selected,setSelected]=useState<IdentityRequest|null>(null),[reason,setReason]=useState(''),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
  const [preview,setPreview]=useState<{url:string;type:string}|null>(null),[loadingDocument,setLoadingDocument]=useState(false);
  const submitLock=useRef(false),previewRequest=useRef<AbortController|null>(null),generation=useRef(0);
  useEffect(()=>{const timer=setTimeout(()=>{setDebounced(search.trim());setPage(1);},250);return()=>clearTimeout(timer)},[search]);
  const query=useQuery({queryKey:['identity-reviews',user?.id,status,debounced,page],queryFn:({signal})=>listIdentityRequests(status,debounced,page,signal),enabled:!!user?.id,refetchInterval:30000,retry:false,gcTime:0});
  useEffect(()=>{generation.current++;previewRequest.current?.abort();setSelected(null);setPreview(null);setMessage('');setError('');},[user?.id]);
  useEffect(()=>()=>{generation.current++;previewRequest.current?.abort()},[]);
  useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview.url)},[preview]);
  function open(row:IdentityRequest){generation.current++;previewRequest.current?.abort();setPreview(null);setSelected(row);setReason('');setConfirmed(false);setError('');setMessage('');setLoadingDocument(false);}
  function close(){if(busy)return;generation.current++;previewRequest.current?.abort();setPreview(null);setSelected(null);setLoadingDocument(false);}
  async function showDocument(){if(!selected||loadingDocument)return;const requestGeneration=generation.current;const controller=new AbortController();previewRequest.current?.abort();previewRequest.current=controller;setLoadingDocument(true);setError('');try{const blob=await identityDocument(selected.id,controller.signal);if(requestGeneration!==generation.current||controller.signal.aborted)return;setPreview({url:URL.createObjectURL(blob),type:blob.type.split(';')[0]});}catch(e){if(!controller.signal.aborted&&requestGeneration===generation.current)setError((e as Error).message)}finally{if(requestGeneration===generation.current)setLoadingDocument(false)}}
  async function decide(decision:'approved'|'rejected'){
    if(!selected||submitLock.current)return;
    submitLock.current=true;setBusy(true);setError('');const requestGeneration=generation.current;
    try{await reviewIdentityRequest(selected,decision,reason,confirmed);if(requestGeneration!==generation.current)return;setSelected(null);setPreview(null);setMessage(decision==='approved'?'Identity approved. The student can now register their face.':'Request rejected. The student can read your reason and submit again.');await query.refetch();}
    catch(e){if(requestGeneration===generation.current)setError((e as Error).message)}finally{submitLock.current=false;setBusy(false)}
  }
  const rows=query.data?.data??[];
  return <section className="space-y-5">
    <header><h1 className="text-2xl font-bold text-slate-900">Identity verification</h1><p className="text-slate-600 mt-1">Review identity before new face registration. {user?.role==='faculty'?'Only students in your active assigned classes are shown.':'Review student ID evidence or faculty verification requests.'}</p></header>
    <div className="bg-white border rounded-xl p-4 flex flex-wrap items-end gap-3">
      <label className="flex-1 min-w-56">Search student<input className="input w-full mt-1" placeholder="Name or student ID" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      <label>Status<select className="input block mt-1" value={status} onChange={e=>{setStatus(e.target.value);setPage(1)}}><option value="pending">Pending approval</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="all">All requests</option></select></label>
      <button className="btn btn-secondary" onClick={()=>query.refetch()} disabled={query.isFetching}>Refresh</button>
    </div>
    {message&&<p role="status" className="rounded-lg bg-emerald-50 text-emerald-800 p-3">{message}</p>}
    {query.error&&<p role="alert" className="bg-red-50 text-red-800 p-3 rounded-lg">{(query.error as Error).message}</p>}
    <div className="bg-white border rounded-xl overflow-x-auto"><table className="w-full text-left"><thead className="bg-slate-900 text-white"><tr>{['Student','ID / section','Verification option','Status','Action'].map(v=><th key={v} className="p-3">{v}</th>)}</tr></thead><tbody>
      {query.isLoading?<tr><td colSpan={5} className="p-6">Loading identity requests…</td></tr>:rows.map(row=><tr key={row.id} className="border-b"><td className="p-3 font-medium">{row.student.full_name}</td><td className="p-3">{row.student.student_id}<div className="text-sm text-slate-500">{row.student.course} · {row.student.section||'No section'}</div></td><td className="p-3">{identityMethodLabel(row.method)}</td><td className="p-3 capitalize">{row.status}</td><td className="p-3"><button className="btn btn-secondary" onClick={()=>open(row)}>{row.status==='pending'?'Review':'View decision'}</button></td></tr>)}
      {!query.isLoading&&!rows.length&&!query.error&&<tr><td colSpan={5} className="p-6 text-slate-600">No identity requests match these filters.</td></tr>}
    </tbody></table></div>
    <div className="flex justify-between items-center"><span>{query.data?.meta.total??0} requests · Page {page} of {query.data?.meta.last_page??1}</span><div className="flex gap-2"><button className="btn btn-secondary" disabled={page<=1||query.isFetching} onClick={()=>setPage(p=>p-1)}>Previous</button><button className="btn btn-secondary" disabled={!query.data||page>=query.data.meta.last_page||query.isFetching} onClick={()=>setPage(p=>p+1)}>Next</button></div></div>
    {selected&&<div className="fixed inset-0 z-50 bg-black/50 p-4 flex items-center justify-center" role="dialog" aria-modal="true" aria-labelledby="identity-review-title"><section className="bg-white rounded-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto p-5 space-y-4">
      <header className="flex justify-between items-start"><div><h2 id="identity-review-title" className="text-xl font-bold">{selected.student.full_name}</h2><p>{selected.student.student_id} · {identityMethodLabel(selected.method)}</p></div><button aria-label="Close identity review" className="btn btn-secondary" disabled={busy} onClick={close}>Close</button></header>
      {selected.note&&<p className="p-3 rounded bg-slate-50">Student note: {selected.note}</p>}
      {selected.method==='faculty_attestation'?<p className="bg-amber-50 text-amber-900 p-3 rounded">No ID was provided. Meet the student and verify their identity against your class roster before approving.</p>:<p className="text-slate-600">Check that the ID belongs to this student. Uploading an ID alone does not approve registration.</p>}
      {selected.has_document&&<button className="btn btn-secondary" onClick={showDocument} disabled={loadingDocument}>{loadingDocument?'Loading private ID…':'View submitted ID'}</button>}
      {preview&&<div className="border rounded-lg p-3">{preview.type.startsWith('image/')?<img src={preview.url} alt="Submitted identity document" className="max-h-96 mx-auto object-contain"/>:<iframe title="Submitted identity document" className="w-full h-96" src={preview.url}/>}<a className="underline block mt-2" href={preview.url} download={`identity-${selected.student.student_id}.${preview.type==='application/pdf'?'pdf':preview.type==='image/png'?'png':'jpg'}`}>Download for review</a></div>}
      {selected.status==='pending'?<>
        <label className="flex gap-2 items-start"><input type="checkbox" className="mt-1" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/><span>I have verified that this person is the student named above, using their ID or an in-person check.</span></label>
        <label className="block">Review reason<textarea className="input block w-full mt-1" rows={3} maxLength={500} value={reason} disabled={busy} onChange={e=>setReason(e.target.value)} placeholder="Explain your identity check or why the request is rejected"/></label>
        <div className="flex gap-3"><button className="btn btn-primary" disabled={busy||!confirmed||reason.trim().length<3} onClick={()=>decide('approved')}>{busy?'Saving…':'Approve identity'}</button><button className="btn btn-secondary" disabled={busy||reason.trim().length<3} onClick={()=>decide('rejected')}>Reject request</button></div>
      </>:<p className="bg-slate-50 rounded p-3">Decision: <strong className="capitalize">{selected.status}</strong><br/>{selected.review_notes||'No review note provided.'}</p>}
      {error&&<p role="alert" className="bg-red-50 text-red-800 rounded p-3">{error}</p>}
    </section></div>}
  </section>;
}
