import React,{useEffect,useMemo,useRef,useState} from 'react';
import {useParams} from 'react-router-dom';
import {useQuery} from '@tanstack/react-query';
import SessionEditor from './SessionEditor';
import DirectoryFilters from '../components/common/DirectoryFilters';
import {secureRequest} from '../../services/secureRequest';
import {getCurrentUserId} from '../../lib/token';
import {phtTime,phtInput,phtInstant} from '../../utils/attendanceTime';
import {attendanceMarks,attendanceStatuses,attendanceLabel,classRecordRows,classRecordCounts,filterClassRecordRows,studentName,type AttendanceMark,type RecordStatus} from '../../utils/classRecordRows';

type RosterRow=ReturnType<typeof classRecordRows>[number];
const tones:Record<string,string>={present:'border-emerald-200 bg-emerald-50 text-emerald-800',late:'border-amber-200 bg-amber-50 text-amber-800',absent:'border-rose-200 bg-rose-50 text-rose-800',excused:'border-sky-200 bg-sky-50 text-sky-800',pending:'border-amber-200 bg-amber-50 text-amber-800',not_recorded:'border-slate-200 bg-slate-50 text-slate-700',rejected:'border-rose-200 bg-rose-50 text-rose-800'};
const validTime=(value?:string|null)=>!!value&&Number.isFinite(Date.parse(value));
const displayTime=(value?:string|null)=>validTime(value)?phtTime(value):'—';
const inputTime=(value?:string|null)=>validTime(value)?phtInput(value):'';
const savedInstant=(input:string,original?:string|null)=>validTime(original)&&input===inputTime(original)?new Date(original!).toISOString():phtInstant(input);

export default function ClassRecord({classId}:{classId?:number}){
  const params=useParams(),id=classId??Number(params.id),userId=getCurrentUserId();
  const [sessionPage,setSessionPage]=useState(1),[session,setSession]=useState('');
  const [course,setCourse]=useState(''),[section,setSection]=useState('');
  const [search,setSearch]=useState(''),[statusFilter,setStatusFilter]=useState<RecordStatus>('all');
  const [student,setStudent]=useState(''),[mark,setMark]=useState<AttendanceMark>('present');
  const [timeIn,setTimeIn]=useState(''),[timeOut,setTimeOut]=useState(''),[review,setReview]=useState('approved'),[reason,setReason]=useState('');
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[saveError,setSaveError]=useState('');
  const lock=useRef(false),editorRef=useRef<HTMLFormElement>(null);
  const query=useQuery({queryKey:['class-record',userId,id,course,section,sessionPage],enabled:Number.isFinite(id)&&id>0,queryFn:()=>secureRequest(`/classes/${id}/record?course=${encodeURIComponent(course)}&section=${encodeURIComponent(section)}&session_page=${sessionPage}`),refetchInterval:30000});
  const data=query.data?.data,sessionId=Number(session||data?.sessions?.[0]?.id);
  const current=data?.sessions?.find((item:any)=>Number(item.id)===sessionId);
  const roster=useMemo(()=>current?classRecordRows(data?.students??[],current.logs??[]):[],[data?.students,current]);
  const counts=useMemo(()=>classRecordCounts(roster),[roster]);
  const visibleRows=useMemo(()=>filterClassRecordRows(roster,search,statusFilter),[roster,search,statusFilter]);
  const selected=roster.find(row=>String(row.student.id)===student);
  const context=JSON.stringify([userId,id,sessionId,course,section]);
  const contextRef=useRef(context);contextRef.current=context;
  useEffect(()=>{setSession('');setSessionPage(1);setSearch('');setStatusFilter('all');},[id]);
  useEffect(()=>{setStudent('');setTimeIn('');setTimeOut('');setReason('');setMessage('');setSaveError('');},[context]);
  function selectStudent(row:RosterRow,nextMark?:AttendanceMark){
    const selectedMark=nextMark??row.mark??'present';
    setStudent(String(row.student.id));setMark(selectedMark);
    setTimeIn(['absent','excused'].includes(selectedMark)?'':inputTime(row.log?.check_in_at));
    setTimeOut(['absent','excused'].includes(selectedMark)?'':inputTime(row.log?.check_out_at));
    setReview('approved');setReason('');setMessage('');setSaveError('');
    editorRef.current?.scrollIntoView({behavior:'smooth',block:'start'});
  }
  async function save(event:React.FormEvent){
    event.preventDefault();if(lock.current)return;setMessage('');setSaveError('');
    if(!current||!selected){setSaveError('Choose an enrolled student and an attendance session.');return;}
    if(reason.trim().length<3){setSaveError('Enter a reason with at least three characters.');return;}
    if(['present','late'].includes(mark)&&!timeIn){setSaveError('Enter the actual time-in for a Present or Late record.');return;}
    const operationContext=context;lock.current=true;setBusy(true);
    try{
      await secureRequest(`/attendance/sessions/${sessionId}/manual`,'POST',{student_id:Number(student),status:mark,check_in_at:timeIn?savedInstant(timeIn,selected.log?.check_in_at):null,check_out_at:timeOut?savedInstant(timeOut,selected.log?.check_out_at):null,review_status:review,reason:reason.trim()});
      if(contextRef.current!==operationContext)return;
      setMessage('Attendance saved. The class record and credited hours have been updated.');setReason('');await query.refetch();
    }catch(error:any){if(contextRef.current===operationContext)setSaveError(error?.message||'Attendance could not be saved. Try again.');}
    finally{lock.current=false;setBusy(false);}
  }
  function exportCsv(){
    const rows=[['Student ID','Name','Course','Section','Time in (PHT)','Time out (PHT)','Attendance','Review','Hours'],...visibleRows.map(({student:s,log,status})=>[s.student_id,studentName(s),s.course,s.section,displayTime(log?.check_in_at),displayTime(log?.check_out_at),attendanceLabel(status),log?.review_status??'No submission',log?.review_status==='approved'&&log?.check_in_at&&log?.check_out_at?(log.credited_hours??0):0])];
    const content=rows.map(row=>row.map(value=>'"'+String(value??'').replace(/^[=+@-]/,"'").replaceAll('"','""')+'"').join(',')).join('\r\n');
    const url=URL.createObjectURL(new Blob([content],{type:'text/csv'})),link=document.createElement('a');link.href=url;link.download=`class-${id}-session-${sessionId}-attendance.csv`;link.click();URL.revokeObjectURL(url);
  }
  return <section className="space-y-5 rounded-xl border bg-white p-4 sm:p-6">
    <div><h2 className="text-xl font-bold">Class record · {data?.class?.name??'Attendance'}</h2><p className="mt-1 text-sm text-slate-600">Search your class roster, review attendance, and record corrections with a reason.</p></div>
    <DirectoryFilters course={course} section={section} onCourse={setCourse} onSection={setSection}/>
    {query.isLoading&&<p role="status" className="rounded-lg bg-slate-50 p-4">Loading students and attendance sessions…</p>}
    {query.error&&<div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-rose-800">{(query.error as Error).message}<button type="button" className="btn ml-2" onClick={()=>query.refetch()}>Retry</button></div>}
    {data&&<>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="min-w-0 flex-1 text-sm font-medium">Attendance session<select className="input mt-1 w-full" value={current?String(sessionId):''} disabled={busy} onChange={event=>setSession(event.target.value)}><option value="">Choose session</option>{data.sessions.map((item:any)=><option key={item.id} value={item.id}>#{item.id} · {item.description||item.component||'Attendance'} · {displayTime(item.scheduled_start||item.start_time)}</option>)}</select></label>
        <button type="button" className="btn btn-secondary" disabled={query.isFetching} onClick={()=>query.refetch()}>{query.isFetching?'Refreshing…':'Refresh'}</button>
        <button type="button" className="btn btn-secondary" disabled={!current} onClick={exportCsv}>Export filtered CSV</button>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm"><button type="button" className="btn btn-secondary" disabled={busy||sessionPage<=1} onClick={()=>{setSession('');setSessionPage(page=>page-1)}}>Newer sessions</button><span>Session history page {sessionPage} of {data.session_meta?.last_page??1}</span><button type="button" className="btn btn-secondary" disabled={busy||sessionPage>=(data.session_meta?.last_page??1)} onClick={()=>{setSession('');setSessionPage(page=>page+1)}}>Older sessions</button></div>
      {current&&<div className="rounded-lg bg-slate-50 p-3 text-sm"><span className="font-semibold">{current.description||'Attendance session'}</span><div>{displayTime(current.scheduled_start||current.start_time)} → {displayTime(current.scheduled_end||current.end_time)} · Philippine time</div></div>}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{attendanceMarks.map(status=><button type="button" key={status} aria-pressed={statusFilter===status} className={`rounded-xl border p-4 text-left ${tones[status]} ${statusFilter===status?'ring-2 ring-slate-500':''}`} onClick={()=>setStatusFilter(value=>value===status?'all':status)}><span className="block text-2xl font-bold">{counts[status]}</span><span>{attendanceLabel(status)}</span></button>)}</div>
      <div className="space-y-3 rounded-xl border p-4">
        <label className="block text-sm font-medium">Search student name or student ID<input type="search" className="input mt-1 w-full" placeholder="Search name or student ID" value={search} onChange={event=>setSearch(event.target.value)}/></label>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Attendance status filters">{attendanceStatuses.map(status=><button key={status} type="button" aria-pressed={statusFilter===status} className={`btn btn-sm ${statusFilter===status?'btn-primary':'btn-secondary'}`} onClick={()=>setStatusFilter(status)}>{attendanceLabel(status)} · {counts[status]}</button>)}</div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600"><p role="status">{visibleRows.length} of {roster.length} enrolled students shown{query.isFetching?' · Updating…':''}</p>{(search||statusFilter!=='all')&&<button type="button" className="underline" onClick={()=>{setSearch('');setStatusFilter('all')}}>Clear search and status filter</button>}</div>
      </div>
      {!current?<p className="rounded-lg bg-slate-50 p-4">No attendance session is available on this page.</p>:visibleRows.length===0?<p className="rounded-lg bg-slate-50 p-4">{roster.length===0?'No enrolled students match the course and section filters.':'No students match your search and attendance filter.'}</p>:<div className="grid gap-3 xl:grid-cols-2">{visibleRows.map(row=>{
        const {student:s,log,status}=row,name=studentName(s)||s.student_id;
        const initials=[s.user?.first_name?.[0],s.user?.last_name?.[0]].filter(Boolean).join('')||'—';
        return <article key={s.id} className={`space-y-3 rounded-xl border p-4 ${student===String(s.id)?'ring-2 ring-indigo-400':''}`}>
          <div className="flex items-start gap-3"><div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-semibold" aria-hidden="true">{initials}</div><div className="min-w-0 flex-1"><h3 className="break-words font-semibold">{name}</h3><p className="text-sm text-slate-600">{s.student_id}</p><p className="text-xs text-slate-500">{s.course||'—'} · Section {s.section||'—'}</p></div><span className={`rounded-full border px-2 py-1 text-xs font-semibold ${tones[status]}`}>{attendanceLabel(status)}</span></div>
          <dl className="grid grid-cols-2 gap-2 text-xs"><div><dt className="text-slate-500">Time-in · PHT</dt><dd>{displayTime(log?.check_in_at)}</dd></div><div><dt className="text-slate-500">Time-out · PHT</dt><dd>{displayTime(log?.check_out_at)}</dd></div></dl>
          {status==='pending'&&<p className="text-xs text-amber-800">A submission is waiting for faculty review. No approved hours yet.</p>}
          {status==='rejected'&&<p className="text-xs text-rose-800">This submission was rejected. No approved credit.</p>}
          {log&&<p className="text-xs text-slate-600">Credited hours: {log.review_status==='approved'&&log.check_in_at&&log.check_out_at?(log.credited_hours??0):0}{log.check_in_at&&!log.check_out_at?' · Waiting for time-out':''}</p>}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label={`Record attendance for ${name}`}>{attendanceMarks.map(value=><button key={value} type="button" disabled={busy} className={`rounded-lg border px-2 py-2 text-sm font-medium ${row.mark===value?tones[value]:'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`} onClick={()=>selectStudent(row,value)}>{attendanceLabel(value)}</button>)}</div>
          <button type="button" disabled={busy} className="text-sm font-medium text-indigo-700 underline" onClick={()=>selectStudent(row)}>{log?'Review / correct record':'Enter attendance details'}</button>
        </article>;
      })}</div>}
      <p className="text-sm text-slate-600">Unmarked means no attendance record. Students are not automatically marked absent. Choose a mark, enter the actual times when required, and save with a reason.</p>
      <form ref={editorRef} onSubmit={save} className="scroll-mt-6 space-y-4 rounded-xl border bg-slate-50 p-4">
        <div><h3 className="font-semibold">{selected?`Attendance for ${studentName(selected.student)||selected.student.student_id}`:'Manual attendance / correction'}</h3><p className="text-sm text-slate-600">Selecting a mark above opens these details. The record changes only when you save.</p></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium">Student<select className="input mt-1 w-full" required disabled={busy||!current} value={student} onChange={event=>{const row=roster.find(item=>String(item.student.id)===event.target.value);if(row)selectStudent(row);else setStudent('')}}><option value="">Select an enrolled student</option>{roster.map(row=><option key={row.student.id} value={row.student.id}>{row.student.student_id} · {studentName(row.student)}</option>)}</select></label>
          <label className="text-sm font-medium">Attendance mark<select className="input mt-1 w-full" value={mark} disabled={busy} onChange={event=>{const value=event.target.value as AttendanceMark;setMark(value);if(['absent','excused'].includes(value)){setTimeIn('');setTimeOut('')}}}>{attendanceMarks.map(value=><option key={value} value={value}>{attendanceLabel(value)}</option>)}</select></label>
          <label className="text-sm font-medium">Actual time-in · PHT<input type="datetime-local" className="input mt-1 w-full" disabled={busy||['absent','excused'].includes(mark)} required={['present','late'].includes(mark)} value={timeIn} onChange={event=>setTimeIn(event.target.value)}/></label>
          <label className="text-sm font-medium">Actual time-out · PHT<input type="datetime-local" className="input mt-1 w-full" disabled={busy||['absent','excused'].includes(mark)} min={timeIn||undefined} value={timeOut} onChange={event=>setTimeOut(event.target.value)}/></label>
          <label className="text-sm font-medium">Review decision<select className="input mt-1 w-full" value={review} disabled={busy} onChange={event=>setReview(event.target.value)}><option value="approved">Approve record</option><option value="rejected">Reject / no credit</option></select></label>
          <label className="text-sm font-medium">Reason for this entry or correction<input className="input mt-1 w-full" required minLength={3} maxLength={500} disabled={busy} value={reason} placeholder="Explain this attendance entry" onChange={event=>setReason(event.target.value)}/></label>
        </div>
        <p className="text-sm text-slate-600">Credited hours use approved elapsed time within the scheduled session. A missing time-out or pending/rejected record does not earn new credit.</p>
        {saveError&&<p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-rose-800">{saveError}</p>}
        {message&&<p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-emerald-800">{message}</p>}
        <button className="btn btn-primary" disabled={busy||!current||!student}>{busy?'Saving attendance…':'Save attendance'}</button>
      </form>
      <SessionEditor key={sessionId} session={current} onSaved={()=>{void query.refetch()}}/>
    </>}
  </section>;
}
