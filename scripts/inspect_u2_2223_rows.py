import importlib.util, sys, re
spec = importlib.util.spec_from_file_location("c", "/home/z/my-project/scripts/count_dotted_lines_2425.py")
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
import fitz
from pathlib import Path

def dump(sess, qnum):
    unit = "U1" if sess.startswith("wph11-") else "U2"
    qp = Path(f"/home/z/my-project/pipeline/sources/IAL/physics/{unit}/{sess.split('-',1)[1]}/qp.pdf")
    doc = fitz.open(qp)
    flat=[]
    for pno in range(len(doc)):
        for r in m.rows_of(doc[pno]):
            flat.append((pno,r))
    # find question start
    start=None
    for i,(pno,r) in enumerate(flat):
        if r["x0"]<=50 and m.bold(r) and r["y0"]<=770:
            mm=m.QNUM_RE.match(r["text"])
            if mm and int(mm.group(1) or mm.group(2))==qnum:
                start=i; break
    end=None
    for i in range(start+1,len(flat)):
        mm=m.TOTAL_RE.search(flat[i][1]["text"])
        if mm and int(mm.group(1))==qnum:
            end=i; break
    print(f"### {sess} Q{qnum}: flat {start}..{end}")
    for i in range(start, min(end+1,start+200)):
        pno,r=flat[i]
        kind,detail=m.classify(r)
        print(f"  p{pno+1:02d} y={r['y0']:6.1f} x0={r['x0']:5.1f} x1={r['x1']:5.1f} {kind:6s} {detail[:30]:30s} {r['text'][:95]!r}")

if __name__=="__main__":
    dump(sys.argv[1], int(sys.argv[2]))
