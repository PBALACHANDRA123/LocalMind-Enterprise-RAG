"""Local, single-user search over trusted text documents."""
from pathlib import Path
import argparse, json
from engine import evaluate

def passages(path):
    path = Path(path)
    if path.stat().st_size > 10000000:
        raise ValueError("10 MB per file maximum")
    suffix = path.suffix.lower()
    if suffix == ".pdf":
        import pymupdf
        with pymupdf.open(path) as pdf:
            for page in pdf:
                yield page.number+1, page.get_text()
    elif suffix == ".docx":
        import docx
        yield 1, "\n".join(p.text for p in docx.Document(path).paragraphs)
    elif suffix == ".txt":
        yield 1, path.read_text(encoding="utf-8")
    else:
        raise ValueError("Choose PDF, DOCX or TXT")

def search(question, paths):
    documents = []
    for index,path in enumerate(paths,1):
        for page,text in passages(path):
            for start in range(0,len(text),900):
                chunk = text[start:start+1000]
                if chunk.strip():
                    identifier = f"{index}:{Path(path).name}:p{page}:char{start}"
                    documents.append(dict(id=identifier,text=chunk))
                    if len(documents)>100:
                        raise ValueError("Select fewer files (100 chunks maximum)")
    if not documents:
        raise ValueError("No readable text. Scans require OCR.")
    return evaluate(dict(question=question,documents=documents))

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("question")
    parser.add_argument("files",nargs="+")
    args=parser.parse_args()
    print(json.dumps(search(args.question,args.files),ensure_ascii=False,indent=2))
