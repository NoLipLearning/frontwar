"""FrontWar: Twelve pieces for the Atlas Room. Numerical parts use 1-based scale degrees.
No pre-existing music or recorded material is read by this script.
"""
import math, pathlib, json, struct, random
from collections import defaultdict
from pathlib import Path
base=Path('../frontwar-audio')
for directory in ['public/audio/music','midi','masters']:(base/directory).mkdir(parents=True,exist_ok=True)
S,C,H,K,O,T,B,Z,P,D,F,G,M=range(13)
# file, title, tonal centre, major, bpm, meter, bars, chord progressions for 3 sections,
# antecedent, answering phrase, contrasting material (positive degree, negative degree below), rhythmic profile
scores=[
('menu-theme','The Atlas Room',50,0,73,4,48,'1645 1365 4716 4251','6341 6245 3426 4755','1463 4265 1645 4511',
[1,3,2,5,4,3,2,1],[5,6,3,4,2,1,2,3],[3,5,7,6,5,3,2,4],0),
('peace-1','Shutters at First Light',53,1,70,4,64,'1634 2511 4612 4525','6364 1255 3426 4251','1436 2455 6342 4511',
[3,2,5,7,6,5,3,2,1],[5,3,2,4,6,3,2,1],[6,8,7,5,3,4,5,6],1),
('peace-2','The Mill and the Orchard',55,1,87,4,80,'1451 6255 3614 2511','6436 2345 1613 4255','1465 3625 4162 4511',
[5,6,5,3,2,4,3,1,2,3],[2,3,5,6,8,7,5,4,3],[6,4,5,7,6,3,1,2],2),
('peace-3','Dancing after Closing',51,1,84,3,100,'1541 6455 3164 2511','6325 6145 3462 4255','1645 3251 6412 4511',
[3,5,8,7,6,5,4,2],[5,4,3,6,5,3,2,1],[6,7,8,9,7,5,4,3],3),
('tension-1','A Lamp Left Burning',50,0,88,4,80,'1166 4255 1473 6255','4116 3355 6471 2455','1614 2365 4146 2555',
[1,2,5,4,3,2,3,1],[3,6,5,2,1,4,3,2],[5,6,8,7,4,5,2,3],4),
('tension-2','Unopened Telegrams',54,0,69,4,64,'1614 2535 6641 4255','3442 5761 2314 6575','1464 5136 2216 4555',
[5,6,2,3,1,2,4,3],[6,4,3,2,5,6,4,1],[2,4,7,6,5,8,7,4],5),
('tension-3','Lowering Sky',48,0,70,4,64,'1116 4145 1166 2455','4711 6245 3416 4725','1644 2516 4255 6655',
[1,2,3,5,4,6,5,2],[6,5,3,1,4,3,2,5],[3,5,6,8,7,6,4,2],6),
('war-1','Orders before Daybreak',48,0,104,4,96,'1465 1351 4763 4255','3614 7365 6144 2255','1415 6365 4476 4511',
[1,5,4,5,3,2,3,1],[5,3,6,5,4,2,1,2],[3,5,6,7,5,3,4,2],7),
('war-2','Across the Shale',52,0,121,4,112,'1164 2551 1763 4255','4716 4515 6342 4775','1645 3471 6155 4211',
[1,3,5,2,4,3,1,2,5],[6,5,2,3,4,1,3,2],[3,2,5,6,8,5,4,2],8),
('war-3','Frost on the Rails',49,0,67,4,64,'1164 2475 3164 5211','6471 3645 4216 4755','1714 2365 6414 2511',
[1,2,3,2,1,5,4,3],[3,4,2,5,4,1,2,1],[6,4,3,5,7,6,3,2],9),
('war-4','Names in the Margin',53,0,65,4,64,'1641 3255 4163 6251','3471 6645 3614 2455','1416 2365 4716 4511',
[5,3,2,1,3,4,2,1],[3,5,6,8,7,5,4,3],[6,5,7,4,3,2,5,1],10),
('peace-conference','The Last Signature',50,1,74,4,32,'1645 1365 4716 4251','6341 6245 3426 4755','1463 4265 1645 4511',
[1,3,2,5,4,3,2,1],[5,6,3,4,2,1,2,3],[3,5,7,6,5,3,2,4],11)]
# Timed shapes, with breaths. Positive values sound; negative values rest.
rhythms=[
[[3,1],[2,1,1],[2.5,.5,1],[3.5,-.5]],[[1,.5,.5,1.5,.5],[2,1,1],[1.5,.5,1,1],[2.5,-.5,1]],
[[-.5,.5,1,.5,.5,1],[1.5,.5,1,1],[.5,.5,.5,.5,1,.5,.5],[2,-1,1]],[[1.5,.5,1],[2,1],[1,.5,.5,1],[2.5,-.5]],
[[2,-1,1],[3,-1],[-1.5,.5,2],[2.5,-1.5]],[[2.5,.5,1],[-2,1.5,.5],[3.5,-.5],[-4]],
[[3,-1],[1,3],[2.5,1.5],[4]],[[1.5,.5,.75,.25,1],[2,1,.5,.5],[-.5,.5,1,1,1],[1.5,.5,1,-1]],
[[.5,.5,1,1.5,.5],[1,-.5,.5,1,1],[.75,.25,1,1.5,.5],[2,-.5,.5,1]],
[[2,1.5,.5],[1,-.5,.5,2],[3,.5,.5],[3,-1]],[[2.5,.5,1],[3,1],[1.5,.5,2],[3.5,-.5]],[[3,1],[2,2],[1,1,2],[3,-1]]]
pans=[-.35,.24,.12,-.17,.12,.2,.31,-.32,-.21,.18,-.28,.16,.12]
gm=[48,42,60,71,68,56,57,45,0,47,0,0,59]
channels=[0,1,2,3,4,5,6,7,8,10,9,9,11]
names=['Strings','Cellos','Horns','Clarinet','Oboe','Trumpet','Trombones','Pizzicato','Piano','Timpani','Field snare','Bass drum','Muted brass']
def vlq(x):
 out=[x&127]
 while x>127:
  x>>=7;out.insert(0,128|(x&127))
 return bytes(out)
def block(events):
 t=0; track=bytearray()
 for when,data in sorted(events):
  track.extend(vlq(when-t)+data);t=when
 track.extend(b'\0\xff\x2f\x00')
 return b'MTrk'+struct.pack('>I',len(track))+track
def export_midi(key,bpm,meter,events):
 tracks=defaultdict(list)
 for ins,note,t,d,v,pan in events:
  ch=channels[ins]; note={F:38,G:36}.get(ins,note)
  b=round(t*bpm*8);z=round((t+d)*bpm*8)
  tracks[ins].append([b,z,note,min(115,int(12+v**.68*93))])
 song=b'MThd'+struct.pack('>IHHH',6,1,len(tracks)+1,480)+block([(0,b'\xff\x51\x03'+round(60e6/bpm).to_bytes(3,'big')),(0,bytes([255,88,4,meter,2,24,8]))])
 for ins,part in sorted(tracks.items()):
  ch=channels[ins]; name=names[ins].encode()
  ev=[]; upcoming={}
  for b,z,note,velocity in sorted(part,reverse=True):
   z=min(z,upcoming.get(note,z))
   if z>b:
    ev.extend([(b,bytes([144+ch,note,velocity])),(z,bytes([128+ch,note,0]))])
   upcoming[note]=b
  ev.append((0,bytes([255,3,len(name)])+name))
  if ch!=9:ev.extend([(0,bytes([192+ch,gm[ins]])),(0,bytes([176+ch,10,int(64+62*pans[ins])]))])
  song+=block(ev)
 (base/'midi'/(key+'.mid')).write_bytes(song)
data=[]
for key,title,root,major,bpm,meter,bars,aa,bb,cc,main,ans,bridge,i in scores:
 rng=random.Random(1936+i);events=[]
 period=60/bpm;duration=round(bars*meter*period+5.6,3)
 mood=['menu','peace','peace','peace','tension','tension','tension','war','war','war','war','end'][i]
 data.append(dict(file=key+'.mp3',title=title,mood=mood,bpm=bpm,meter=str(meter)+'/4',duration=duration,license='Original AI-assisted composition and procedural performance for FrontWar. No third-party recordings or samples. See provenance.txt.'))
 scale=[0,2,4,5,7,9,11] if major else [0,2,3,5,7,8,10]
 def pc(d):return root+scale[(d-1)%7]+12*((d-1)//7)
 def reg(n,low):return (n-low)%12+low
 def near(n,target):return reg(n,target-6)
 def note(ins,n,at,dur,vel,pan=None):
  t=.21+(bar*meter+at)*period+rng.uniform(-.014,.014)+.037*math.sin((bar*meter+at)*math.pi/(meter*4))
  if ins not in (F,G,D):t+=.008*math.sin(bar*1.34+ins)
  events.append((ins,int(n),max(0,t),dur*period,vel*gain*rng.uniform(.948,1.045),pans[ins] if pan is None else pan))
 def roll(at,dur,level):
  count=int(14*period*dur)
  for j in range(count):note(F,38,at+dur*j/count,.1,level*(.39+.6*j/count)*(.76 if j%2 else 1))
 sequence=[aa,aa,bb,aa,bb,bb,cc]
 if bars==32:sequence=[aa,cc]
 elif bars==48:sequence=[aa,bb,cc]
 elif bars==64:sequence=[aa,bb,aa,cc]
 elif bars==80:sequence=[aa,aa,bb,aa,cc]
 elif bars==96:sequence=[aa,aa,bb,bb,aa,cc]
 elif bars==100:sequence=[aa,bb,aa,bb,aa,cc,'4511']
 prog=''.join(sequence).replace(' ','')
 assert len(prog)==bars
 prev=[50,57,64];lastss=0
 for bar in range(bars):
  idx=bar%16;sect=bar//16;pos=bar/bars
  cadence=bar==bars-1
  cross=sequence[sect]==bb
  dramatic=mood in ('tension','war')
  gain=(.62+.24*math.sin(pos*math.pi)+.13*math.sin((bar%8+.5)*math.pi/8))*(.68 if bar<4 else 1)
  if i==6:gain*=.53+pos*.94
  if i==10:gain*=.86
  if cadence:gain*=.83
  degree=int(prog[bar]);r=pc(degree)
  third=pc(degree+2);fifth=pc(degree+4)
  if degree==5 and not major:third=r+4
  if i==0 and bar>bars-3:third=r+4
  chord=[r,third,fifth];bass=reg(r,34 if i!=3 else 36)
  def ar(j):return reg(r,45)+chord[j%3]-r+12*(j//3)
  # Smooth string divisi. Keep common tones and avoid crossing parts.
  voicings=[]
  import itertools
  for inv in itertools.permutations(chord):
   low=reg(inv[0],45)
   for x in (low,low+12):
    y=reg(inv[1],x+3);z=reg(inv[2],y+3)
    if z<=73:voicings.append([x,y,z])
  voicing=min(voicings,key=lambda w:sum(abs(a-b) for a,b in zip(prev,w))+.5*sum(abs(a-b) for a,b in zip([51,58,65],w)))
  prev=voicing
  # Frame the last chord, leaving a true hall decay.
  if cadence:
   for j,n in enumerate(voicing):note(S,n,0,meter+.36,.29 if i!=6 else .52,[-.35,.06,-.52][j])
   note(C,bass,0,meter+.1,.57)
   if i not in (1,2,5):note(H,reg(r,56),0,meter-.15,.42)
   if i in (1,2,11):note(P,reg(r,66),.06,meter,.65)
   if i in (4,5,6):note(S,reg(r+1,60),0,meter,.17)
   if i in (7,8,9):note(D,bass,0,1,.72)
   continue
  peak=bar%8 in (4,5,6);solo=idx<4 and sect in (1,3)
  pads=[.33,.22,.15,.34,.18,.28,.17+pos*.20,.2,.18,.28,.33,.32][i]
  if (i in (2,4,8) and idx<4) or (i==6 and bar<8):pads=0
  if pads:
   for j,n in enumerate(voicing):
    if solo and j==1 or (i==1 and bar<4 and j>0):continue
    note(S,n,0,meter+.04,pads*(1 if j!=2 else .8),[-.36,.03,-.52][j])
  if i in (4,5,6) and (idx%4<3 or i==5):note(S,reg(r+14 if degree!=5 else r+13,60),.05,meter-.08,.115)
  if i not in (2,4,8):note(C,bass,0,meter-.02 if i!=3 else 1.38,.39 if i!=9 else .62)
  if i==0:
   note(B,reg(third,44),0,3.7,.29)
   if not solo:note(H,reg(fifth,49),0,3.53,.26)
   if idx==14:roll(1,2.96,.26)
   if idx%4==0 and bar:note(D,bass,0,1,.32)
  if i==1:
   pattern=([0,2,4,3,1,2,4,2],[0,1,2,4,3,2,1,2],[0,2,3,4,5,4,3,2])[sect%3]
   for j,a in enumerate(pattern):
    if j%2 and (bar%4==3 or bar<4):continue
    note(P,ar(a)-(12 if j==0 else 0),j*.5,1.37,.52 if j==0 else .26)
  if i==2:
   for j in range(4):
    note(Z,bass if j%2==0 else reg(fifth,39),j,.48,.63 if not j%2 else .36,.24)
    note(Z,voicing[(j+sect)%3],j+.5,.38,.4)
   if peak:note(K,reg(fifth,53),0,3.4,.14)
  if i==3:
   note(Z,bass,0,.9,.65,.19)
   for j in [1,2]:
    for a in voicing[1:]:note(P,a,j,.59,.35 if j==1 else .28)
   if cross:note(C,reg(fifth,46),2,.83,.33)
  if i==4:
   for j,a in enumerate([0,0,2,0,1,0,2,1]):
    note(C,ar(a)-12,j*.5,.39,.56 if j%4==0 else .34)
   if idx<12:
    note(D,bass,0,.42,.59);note(D,bass,.58,.36,.31)
   if bar%2:note(Z,reg(third,60),3.5,.25,.31)
  if i==5:
   for j in range(4):
    note(Z,reg(fifth,54),j,.27,.33 if j%2==0 else .19)
    if cross:note(P,reg(third,63),j+.5,.34,.14)
  if i==6:
   note(G,36,0,.47,.44)
   if pos>.31:note(G,36,2.5,.4,.26)
   if pos>.59:
    for j,n in enumerate(voicing[:2]):note(B,n,0,3.9,.3*pos)
   if peak and pos>.68:roll(2,1.88,.24)
  if i==7:
   for j in [0,2]:
    note(D,bass,j,.5,.45)
    note(B,reg(r if j==0 else fifth,41),j,.64,.41)
   if not solo:
    for a in [0,1,1.75,2,3,3.5,3.75]:note(F,38,a,.12,.36 if a in (1,3) else .22)
    if idx%4==3:roll(3,.87,.24)
   for a in [1,3]:note(S,reg(third,51),a,.55,.31)
  if i==8:
   for j,a in enumerate(([0,2,0,1,0,2,3,2],[0,0,2,3,0,2,1,0])[idx%2]):
    note(C,ar(a)-12,.5*j,.376,.59 if j%4==0 else .42)
   for a in ([0,1.5,3] if idx%2==0 else [0,2.5]):
    note(D,bass,a,.5,.49)
    if not solo and bar>=4:
     note(B,reg(r,44),a,.41,.45)
     note(H,reg(third,51),a,.4,.32)
   if bar%4==3:roll(3,.94,.32)
  if i==9:
   note(G,36,0,.48,.51);note(G,36,2,.45,.29)
   if bar%4==3:roll(3,.94,.13)
   if not solo:note(B,reg(fifth,42),0,2.82,.32)
  if i==10 and (bar%4==3 or cross):
   note(P,reg(r,48),0,2.1,.27);note(P,reg(third,56),.06,2.13,.24)
  if i==11 and idx%4==0:note(P,reg(third,60),0,3.3,.29)
  # Return the material with different instrumentation and answer lengths.
  inst=[H,P,K,H,M,O,B,H,T,B,T,H][i]
  if cross:inst=[O,K,O,K,H,O,H,T,H,H,O,O][i]
  if solo and i in (1,3,8,9):inst=[K,O,O,O,H,K,H,T,M,M,H,H][i]
  if bar<2 and i in (1,2,4,5,6,7,8,9,10):continue
  if (i==6 and bar<16 and bar%4!=2) or (i==4 and bar%8 in (0,1)):continue
  if idx%4==0 or not lastss:cursor=0
  motif=bridge if cross else (main if idx%8<4 else ans)
  pattern=rhythms[i][idx%4]
  if (sect%2 and idx%4==1 and i not in (5,6)) or (bar==bars-2):pattern=[meter-1.5,.5,1]
  at=0
  for j,dur in enumerate(pattern):
   if dur>0:
    low={B:43,H:52,T:57,O:60,K:56,M:53,P:61}[inst]
    n=pc(motif[cursor%len(motif)])+12
    while n<low:n+=12
    while n>low+17:n-=12
    if j==0 or dur>=1.5:
     choices=[k for k in range(low,low+18) if (k%12) in [m%12 for m in chord]]
     n=min(choices,key=lambda k:abs(k-n)+.13*abs(k-lastss))
    if degree==5 and not major and n%12==(root+10)%12:n+=1
    if bar==bars-2 and j==2:n=reg(root-1,low)
    cursor+=1;lastss=n
    level=[.55,.78,.54,.56,.39,.39,.41,.61,.48,.51,.43,.53][i]
    note(inst,n,at,dur*(.84 if i in (2,7,8) else .97),level*(1.04 if at==0 else .91))
    if peak and pos>.39 and i in (0,7,8,11):note(S,n+12 if n<61 else n,at,dur*.93,.16)
   at+=abs(dur)
 events.sort(key=lambda e:e[2])
 export_midi(key,bpm,meter,events)
 Path(key+'.seq').write_text(''.join(' '.join(map(str,e))+'\n' for e in events))
 print(key,duration,len(events))
(base/'public/audio/music/tracks.json').write_text(json.dumps(data,indent=2)+'\n')
