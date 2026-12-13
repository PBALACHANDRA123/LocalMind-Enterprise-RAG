import assert from 'node:assert/strict';
import {rank,search} from './semantic.mjs';
const docs=[{id:'a',text:'weekly report'},{id:'b',text:'paid leave'}];
assert.equal(rank([[1,0],[.8,.6],[.75,.66]],'leave',docs)[0].source,'b');
assert.deepEqual(rank([[1,0],[0,1],[0,1]],'leave',docs),[]);
await assert.rejects(search({question:'leave',documents:[docs[0],docs[0]]}));
console.log('PASS lexical rerank, below-threshold abstention, duplicate source rejection');
