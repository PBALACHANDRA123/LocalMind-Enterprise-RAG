// Local first-stage cosine retrieval and token-overlap reranking.
export function rank(vectors,question,docs){
 const terms=s=>new Set(s.toLowerCase().match(/[a-z0-9]+/g)||[]);
 const q=terms(question);
 return docs.map(({id,text},i)=>{
   const cosine=vectors[0].reduce((sum,v,j)=>sum+v*vectors[i+1][j],0);
   const words=terms(text);
   const lexical=[...q].filter(w=>words.has(w)).length/Math.max(q.size,1);
   return {source:id,passage:text,cosine,score:0.8*cosine+0.2*lexical};
 }).filter(x=>x.cosine>=0.25).sort((a,b)=>b.score-a.score).slice(0,3);
}
let encoder;
export async function search({question,documents}){
 if(typeof question!=='string'||!question.trim()||question.length>500||!Array.isArray(documents)||!documents.length||documents.length>50||
    new Set(documents.map(d=>d?.id)).size!==documents.length||
    !documents.every(d=>typeof d?.text==='string'&&d.text.trim()&&d.text.length<=1000&&typeof d.id==='string'&&d.id.trim()))
   throw Error('Use a question and 1–50 distinct named passages up to 1,000 characters each.');
 const {pipeline,env}=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2');
 env.allowLocalModels=false;
 encoder??=await pipeline('feature-extraction','Xenova/all-MiniLM-L6-v2',{device:'wasm',dtype:'q8',revision:'751bff37182d3f1213fa05d7196b954e230abad9'});
 const vectors=[];
 for(const text of [question,...documents.map(d=>d.text)]){
  const v=await encoder(text,{pooling:'mean',normalize:true});
  vectors.push(v.tolist()[0]);
 }
 return {evidence:rank(vectors,question,documents)};
}
