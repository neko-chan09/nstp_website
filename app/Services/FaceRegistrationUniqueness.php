<?php
namespace App\Services;
use App\Models\FaceEmbedding;
use Illuminate\Support\Facades\{DB,Log};
use Illuminate\Http\Exceptions\HttpResponseException;
class FaceRegistrationUniqueness {
 public function lock():void{if(!DB::table('face_registration_guards')->where('id',1)->lockForUpdate()->first())throw new \RuntimeException('Face registration guard is unavailable.');}
 /** Median of corresponding poses: at least two independent pose pairs must meet the threshold. */
 public static function poseScore(array $scores):float{sort($scores,SORT_NUMERIC);return $scores[1];}
 public function linkedToAnother(int $studentId,array $poses):bool {
  $matching=app(FaceMatchingService::class);$threshold=(float)config('face.duplicate_threshold',.75);
  if(!is_finite($threshold)||$threshold<.5||$threshold>1)throw new \RuntimeException('Invalid duplicate face threshold.');
  // Old crops are not comparable with corrected captures. Never silently bypass their uniqueness checks.
  if(FaceEmbedding::where('student_id','!=',$studentId)->where('pipeline_version','!=','aligned-v3')->exists())throw new HttpResponseException(response()->json(['code'=>'FACE_PIPELINE_REVIEW_REQUIRED','message'=>'The office must review older face registrations before new registrations can be checked reliably. No registration was deleted.'],409));
  $normalized=[];foreach(['front','left','right'] as $pose){if(!isset($poses[$pose])||!is_array($poses[$pose])||!FaceMatchingService::validVector($poses[$pose]))throw new \InvalidArgumentException('Invalid registration capture.');$normalized[$pose]=$matching->l2Normalize($poses[$pose]);}
  $groups=FaceEmbedding::where('student_id','!=',$studentId)->orderBy('student_id')->get()->groupBy('student_id');
  $duplicate=false;$attemptId=(string)\Illuminate\Support\Str::uuid();$best=null;$anyExact=false;
  foreach($groups as $owner=>$rows){$stored=[];foreach($rows as $row){$reference=$row->embedding;if(!is_array($reference)||!FaceMatchingService::validVector($reference))continue;$stored[$row->pose]=$matching->l2Normalize($reference);}
   if(count(array_intersect(['front','left','right'],array_keys($stored)))!==3)throw new HttpResponseException(response()->json(['code'=>'FACE_TEMPLATE_REVIEW_REQUIRED','message'=>'The office must review an incomplete face registration before another face can be registered.'],409));
   $scores=[];$exact=false;
   foreach(['front','left','right'] as $pose){$probe=$normalized[$pose];$scores[]=$matching->cosineSimilarity($probe,$stored[$pose]);foreach($stored as $reference)if($matching->cosineSimilarity($probe,$reference)>=.999999)$exact=true;}
   // Front stays anchored. Resolve side-label reversal with a one-to-one left/right assignment.
   $swapped=[$scores[0],$matching->cosineSimilarity($normalized['left'],$stored['right']),$matching->cosineSimilarity($normalized['right'],$stored['left'])];
   $sideOrder='same';if(self::poseScore($swapped)>self::poseScore($scores)){$scores=$swapped;$sideOrder='swapped';}
   $score=self::poseScore($scores);$blocked=$exact||$score>=$threshold;$duplicate=$duplicate||$blocked;$anyExact=$anyExact||$exact;if($best===null||$score>$best['score'])$best=['front'=>$scores[0],'left'=>$scores[1],'right'=>$scores[2],'score'=>$score];
   // Restricted server logs contain scores and account references only, never face images or embeddings.
   if(config('face.log_registration_comparisons',false))Log::info('face.registration_comparison',['attempt_id'=>$attemptId,'claimant_id'=>$studentId,'reference_id'=>$owner,'pipeline_version'=>'aligned-v3','side_order'=>$sideOrder,'front'=>$scores[0],'left'=>$scores[1],'right'=>$scores[2],'score'=>$score,'threshold'=>$threshold,'exact'=>$exact,'blocked'=>$blocked]);
  }
  if($best!==null)Log::info('face.registration_decision',array_merge($best,['attempt_id'=>$attemptId,'claimant_id'=>$studentId,'pipeline_version'=>'aligned-v3','reference_count'=>$groups->count(),'exact'=>$anyExact,'threshold'=>$threshold,'blocked'=>$duplicate]));
  return $duplicate;
 }
}
