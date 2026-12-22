import ast, sys, json
p=sys.argv[1]; mapping=json.load(open(sys.argv[2],encoding='utf-8'))
src=open(p,encoding='utf-8').read()
lines=src.split('\n')
targets=[]
for n in ast.walk(ast.parse(src)):
    if isinstance(n,ast.Call) and isinstance(n.func,ast.Name) and n.func.id=='st' and len(n.args)==8:
        targets.append((n.args[-1].end_lineno,n.args[-1].end_col_offset,ast.literal_eval(n.args[-1])))
byline={}
missing=[]
for ln,col,txt in targets:
    if txt not in mapping: missing.append(txt); continue
    byline.setdefault(ln,[]).append((col,mapping[txt]))
if missing:
    print("MISSING:",json.dumps(sorted(set(missing)),ensure_ascii=False,indent=0)); sys.exit(2)
for ln in sorted(byline,reverse=True):
    b=lines[ln-1].encode('utf-8')
    for col,en in sorted(byline[ln],reverse=True):
        b=b[:col]+(", "+'"'+en+'"').encode('utf-8')+b[col:]
    lines[ln-1]=b.decode('utf-8')
open(p,'w',encoding='utf-8').write('\n'.join(lines))
print("fixed",len(targets))
