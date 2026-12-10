"""BM25 passage retrieval with exact source attribution."""
from collections import Counter
import math
import re

def tokens(text):
    return re.findall(r"[a-z0-9]+", text.lower())

def evaluate(payload):
    if not isinstance(payload, dict):
        raise ValueError("Expected an object")
    question, documents = payload["question"], payload["documents"]
    if not isinstance(question, str) or not 1 <= len(question) <= 500:
        raise ValueError("Question must have 1–500 characters")
    if not isinstance(documents, list) or not 1 <= len(documents) <= 100:
        raise ValueError("Provide 1–100 documents")
    passages = {}
    for document in documents:
        identifier, text = document["id"], document["text"]
        if not isinstance(identifier, str) or not identifier or identifier in passages:
            raise ValueError("Provide unique document IDs")
        if not isinstance(text, str) or not 1 <= len(text) <= 10000:
            raise ValueError("Passages must contain 1–10000 characters")
        passages[identifier] = (text, Counter(tokens(text)))
    average = sum(sum(terms.values()) for _, terms in passages.values()) / len(passages)
    if not average:
        return {"evidence": []}
    query = set(tokens(question)) - {"a", "is", "our", "the", "what"}
    hits = []
    for term in sorted(query):
        matches = sum(term in terms for _, terms in passages.values())
        hits.append((term, math.log1p((len(passages) - matches + .5) / (matches + .5))))
    ranked = []
    for identifier, (text, terms) in passages.items():
        normalization = 1.2 * (.25 + .75 * sum(terms.values()) / average)
        score = sum(idf * terms[term] * 2.2 / (terms[term] + normalization) for term, idf in hits)
        if score > 0:
            ranked.append((-score, identifier, text))
    return {"evidence": [{"source": identifier, "passage": text} for _, identifier, text in sorted(ranked)[:3]]}
