from pathlib import Path
import json,hashlib
root=Path('../frontwar-audio')
folder=root/'public/audio/music'
tracks=json.loads((folder/'tracks.json').read_text())
assert len(tracks)==12
digest=[]
for item in tracks:
 path=folder/item['file']
 data=path.read_bytes()
 head=0
 if data[:3]==b'ID3':
  head=10+sum((data[9-j]&127)<<(7*j) for j in range(4))
 count=0
 while head+4<=len(data):
  hdr=int.from_bytes(data[head:head+4],'big')
  assert hdr>>21==2047 and (hdr>>17)&15==13 # MPEG-1, Layer III
  assert (hdr>>12)&15==10 and (hdr>>10)&3==0 and (hdr>>6)&3!=3 # 160 kbps, 44.1 kHz, stereo
  head+=144*160000//44100+((hdr>>9)&1)
  count+=1
 assert head==len(data)
 assert abs(count*1152/44100-item['duration'])<.12
 wav=root/'masters'/(path.stem+'.wav')
 b=wav.read_bytes()
 assert b[:4]==b'RIFF' and b[8:12]==b'WAVE'
 offset=b.index(b'fmt ')+8
 import struct
 code,ch,sr,speed,align,bits=struct.unpack('<HHIIHH',b[offset:offset+16])
 assert (ch,sr,speed,align,bits)==(2,44100,264600,6,24)
 assert abs(len(b)/264600-item['duration'])<.1
 assert (root/'midi'/(path.stem+'.mid')).read_bytes()[:4]==b'MThd'
 for file in [path,wav,root/'midi'/(path.stem+'.mid')]:
  digest.append(hashlib.sha256(file.read_bytes()).hexdigest()+'  '+str(file.relative_to(root)))
 print(path.stem,count)
(root/'SHA256SUMS').write_text('\n'.join(digest)+'\n')
