"""Run after compose.py. Compile players.cpp, then normalize and encode with FFmpeg."""
import os,json,subprocess as sp,re,shutil,sys
from pathlib import Path
f=os.environ.get('FFMPEG','ffmpeg')
root=Path('../frontwar-audio')
mp=root/'public/audio/music'
master=root/'masters'
for d in [mp,master]:d.mkdir(exist_ok=True,parents=True)
data=json.loads((mp/'tracks.json').read_text())
def ff(*args):return sp.run([f,'-hide_banner','-nostats','-y',*args],stderr=sp.PIPE,check=True).stderr.decode()
def stats(args):
 txt=ff(*args,'-af','ebur128=peak=true:framelog=verbose','-f','null','-')
 return [float(re.findall(k+r':\s+([0-9.-]+) ',txt)[-1]) for k in ['I','Peak','LRA']]
raw=['-f','f32le','-ar','44100','-ac','2','-i','session.raw']
results=[]
for it in data:
 name=it['file'][:-4]
 with open(name+'.seq','rb') as inp,open('session.raw','wb') as out:sp.run(['./players',str(it['duration'])],stdin=inp,stdout=out,check=True)
 loud,pk,spread=stats(raw)
 gain=min(-18-loud,-1.7-pk)
 wav=master/(name+'.wav')
 ff(*raw,'-af','volume='+str(gain)+'dB','-c:a','pcm_s24le',wav)
 dest=mp/it['file']
 ff('-i',wav,'-c:a','libmp3lame','-b:a','160k','-ar','44100','-ac','2','-metadata','title='+it['title'],'-metadata','album=FrontWar • The Atlas Room','-metadata','artist=FrontWar Studio Ensemble (procedural)','-metadata','track='+str(len(results)+1),dest)
 m=stats(['-i',dest])
 w=stats(['-i',wav])
 assert -19<=m[0]<=-17 and m[1]<=-1 and -19<=w[0]<=-17 and w[1]<=-1,(name,m,w)
 results.append([name,it['duration'],*m,*w])
 print(results[-1],flush=True)
(root/'measurements.csv').write_text('Track,Seconds,MP3 LUFS-I,MP3 dBTP,MP3 LRA,Master LUFS-I,Master dBTP,Master LRA\n'+''.join(','.join(map(str,row))+'\n' for row in results))
