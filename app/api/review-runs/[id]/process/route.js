import { requireReviewAccess } from '../../../../../lib/review-auth.mjs';
import{publicReviewRun}from'../../../../../lib/review-result-pages.mjs';
export const runtime='nodejs';
export const maxDuration=1200;

import{processRun}from'../../../../../lib/review-run-engine.mjs';
import{runStoreMode}from'../../../../../lib/review-run-store.mjs';
import{publicRunRateLimit}from'../../../../../lib/public-run-rate-limit.mjs';

export async function POST(req,{params}){
  const denied = requireReviewAccess(req);
  if (denied) return denied;
  const limited=publicRunRateLimit(req,{label:'review-run-process',limit:600,windowMs:15*60*1000});if(limited)return limited;
  try{const{id}=await params;return Response.json({run:publicReviewRun(await processRun(req,id)),store:runStoreMode()},{headers:{'cache-control':'no-store'}})}
  catch(error){return Response.json({error:error.message||'Could not process run.'},{status:500,headers:{'cache-control':'no-store'}})}
}
