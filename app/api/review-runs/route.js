import { requireReviewAccess } from '../../../lib/review-auth.mjs';
import{reviewCountLimit}from'../../../lib/review-limits.mjs';
export const runtime='nodejs';
export const maxDuration=180;

import{checkRunStore,createRun,listRuns,runStoreMode}from'../../../lib/review-run-store.mjs';
import{publicRunRateLimit}from'../../../lib/public-run-rate-limit.mjs';

function clean(value,max=1000){return String(value||'').replace(/\s+/g,' ').trim().slice(0,max)}
function mode(value){return value==='source_rewrite'?'source_rewrite':'pdp_only'}
function inputFrom(body){
  const reviewCount=Number(body.reviewCount),targetAverage=Number(body.targetAverage||4.7);
  if(!Number.isInteger(reviewCount)||reviewCount<5||reviewCount>reviewCountLimit(mode(body.mode)==='source_rewrite'))throw Error(`Review count must be 5–${reviewCountLimit(mode(body.mode)==='source_rewrite')}.`);
  if(!(targetAverage>=1&&targetAverage<=5))throw Error('Target average must be 1–5.');
  const productUrl=clean(body.productUrl,1000),productTitle=clean(body.productTitle,240),productDescription=clean(body.productDescription,9000);
  if(!productUrl&&(!productTitle||!productDescription))throw Error('Provide a product URL or product title/context.');
  return{productUrl,amazonListingUrl:clean(body.amazonListingUrl,1000),productTitle,productDescription,mode:mode(body.mode),reviewCount,targetAverage,referenceBudget:body.referenceBudget||'balanced',references:Array.isArray(body.references)?body.references:undefined};
}
export async function GET(req){
  const denied = requireReviewAccess(req);
  if (denied) return denied;
  try{if(new URL(req.url).searchParams.get('storeOnly')==='1')return Response.json({store:await checkRunStore()},{headers:{'cache-control':'no-store'}});const runs=(await listRuns(100)).filter(run=>!run.input_json?.catalogRun).slice(0,75);return Response.json({runs:runs.map(({input_json,result_json,...summary})=>summary),store:runStoreMode()},{headers:{'cache-control':'no-store'}})}
  catch(error){return Response.json({error:error.message||'Could not list runs.'},{status:500,headers:{'cache-control':'no-store'}})}
}
export async function POST(req){
  const denied = requireReviewAccess(req);
  if (denied) return denied;
  const limited=publicRunRateLimit(req,{label:'review-run-create',limit:30,windowMs:15*60*1000});if(limited)return limited;
  try{const body=await req.json(),run=await createRun(inputFrom(body));return Response.json({run,store:runStoreMode()},{headers:{'cache-control':'no-store'}})}
  catch(error){return Response.json({error:error.message||'Could not create run.'},{status:400,headers:{'cache-control':'no-store'}})}
}
