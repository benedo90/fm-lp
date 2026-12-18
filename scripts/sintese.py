"""Renderiza as quatro miniaturas originais do FM LP. Requer numpy, scipy e ffmpeg."""
import numpy as np, subprocess
from scipy.signal import butter, sosfilt, fftconvolve
from pathlib import Path
root=Path(__file__).resolve().parents[1]/'src'/'audio'
S=32000
for n,(duration,key,bpm) in enumerate([(112,50,60),(94,45,72),(126,53,54),(86,48,80)]):
    rng=np.random.default_rng(1990+n)
    k=S*duration
    t=np.arange(k)/S
    a=np.zeros((2,k))
    for side in range(2):
        air=sosfilt(butter(2,[120,440+n*310],btype='bandpass',fs=S,output='sos'),rng.normal(size=k))
        a[side]+=air*(.11+.04*np.sin(t*.6+side))
    def note(p,start,length,g,pan,slow=False):
        i=int(S*start)
        if i>=k:return
        u=t[:min(k-i,int(S*length))]
        f=440*2**((p-69)/12)
        phase=2*np.pi*f*u+.2*np.sin(2*np.pi*u*.38)
        if slow:
            wave=(np.sin(phase)+.68*np.sin(phase*1.003)+.22*np.sin(phase*2.001)+.07*np.sin(phase*3.001))*np.sin(np.pi*u/length)**1.6
        else:
            wave=(np.sin(phase+.42*np.exp(-u*4)*np.sin(phase*2))+.24*np.sin(phase*2.005)*np.exp(-u*1.7)+.09*np.sin(phase*4.01)*np.exp(-u*3))*np.exp(-u*(1.04-.14*n))*(1-np.exp(-u*23))*np.minimum(1,(length-u)*2)
        a[:,i:i+len(u)]+=wave[None,:]*np.array([[np.sqrt(1-pan)],[np.sqrt(pan)]])*g
    chords=[[0,7,14,16,21],[-5,2,11,14,19],[-3,4,12,16,19],[-8,4,9,14,19],[0,7,14,16,23],[-5,2,11,16,21]]
    beat=60/bpm
    for j in range(14):
        chord=chords[(j+n*2)%6]
        start=j*8*beat
        for z,p in enumerate(chord):
            note(key+p-12,start+.25*z,14*beat,.25 if z else .4,rng.uniform(.15,.85) if z else .5,True)
        for z,b in enumerate(([.3,2.5,3.5,6],[0,1.5,3,4,5.5,7],[.3,3,5.5],[0,1.25,3,4.75,7])[n]):
            p=chord[([2,1,3,0,4,3][z]+j%2)%len(chord)]
            note(key+p+(12 if p<8 else 0),start+b*beat+rng.uniform(0,.05),6,.23+rng.uniform(.0,.08),rng.uniform(.18,.82))
    for side in range(2):
        x=a[side].copy()
        for delay in range(1,5):
            off=int(S*beat*(.75+.012*side)*delay)
            a[side,off:]+=x[:-off]*.41**delay
        ir=sosfilt(butter(2,2700,fs=S,output='sos'),rng.normal(size=S*5))*np.exp(-t[:S*5]*1.25)
        a[side]+=fftconvolve(a[side],ir/np.linalg.norm(ir))[:k]*.72
    a*=np.minimum(1,t/.22)*np.minimum(1,(duration-t)/7)**2
    a=np.tanh(a*1.2)
    subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ar',str(S),'-ac','2','-i','-','-b:a','80k',str(root/f'{n}.mp3')],input=(a.T*.84/a.max()).astype('f').tobytes(),check=True)
