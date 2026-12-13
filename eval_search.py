import json
from engine import evaluate
docs=[dict(id=str(i),text=f"Warehouse WH{i} assigns package PK{i} to bay B{i}.") for i in range(100)]
hits=0
for i in range(100):
    for q in [f"bay for WH{i}", f"locate PK{i}"]:
        results=evaluate(dict(documents=docs,question=q))["evidence"]
        hits+=int(any(hit["source"]==str(i) for hit in results))
        assert all(docs[int(r["source"])]["text"]==r["passage"] for r in results)
print(json.dumps(dict(synthetic_identifier_queries=200,documents=100,recall_at_3=hits/200)))
