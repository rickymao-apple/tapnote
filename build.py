"""Bundle local sources, credits and licensed recordings into one portable HTML."""
import re, json, base64
from pathlib import Path

ROOT=Path(__file__).resolve().parent
def build():
    samples={}
    for file in sorted((ROOT/'samples').glob('*.mp3')):
        instr,key=file.stem.split('_')
        n=12*(1+int(key[-1]))+'C D EF G A B'.index(key[0])+int('s' in key)
        samples.setdefault(instr,{})[n]=base64.b64encode(file.read_bytes()).decode()
    def read(name):
        return (ROOT/'src'/name).read_text(encoding='utf8')
    scripts=[]
    for m in ['core','formats','sound','assist','storage','app']:
        s=re.sub(r'^import .*?$', '', read(m+'.mjs'),flags=re.M)
        scripts.append(re.sub(r'^export ', '', s,flags=re.M))
    code='const ICONS='+read('icons.json')+',SAMPLES='+json.dumps(samples)+';\n'+'\n'.join(scripts)
    credits='\n'.join((ROOT/f).read_text(encoding='utf8') for f in ['CREDITS.md','LICENSE','LUCIDE-LICENSE'])
    return read('shell.html').replace('/*THEME*/',read('studio.css')).replace('/*CREDITS*/',credits).replace('/*CODE*/',code)

if __name__=='__main__':
    (ROOT/'Tapnote.html').write_text(build(),encoding='utf8')
