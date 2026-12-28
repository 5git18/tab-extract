/* LIVE in KOREA intro — 离线四声部分离
 * Pure JavaScript, no external code or models. All DSP uses source-rate
 * interleaved stereo. The same engine is used by the browser and the CLI.
 */
'use strict';
const STEREO = (() => {
  const order = ['lead','rhythm','drums','bass'];
  const inputs = ['guitar','drums','bass','voice','other','brass','mix'];
  const title = {lead:'主音吉他',rhythm:'节奏吉他',drums:'鼓组',bass:'贝斯',voice:'人声',
    guitar:'吉他',other:'其他',brass:'铜管',piano:'钢琴',mix:'原混音',band:'四轨合奏'};
  const files = {guitar:'intro吉他.wav',drums:'intro鼓组.wav',bass:'intro贝斯.wav',
    voice:'intro人声.wav',other:'intro其他.wav',brass:'intro萨克斯 & 铜管乐器.wav',mix:'intro.wav'};
  const labels = {lead:'01-lead-guitar',rhythm:'02-rhythm-guitar',drums:'03-drums',bass:'04-bass',band:'05-band-mix'};
  // CRC32 of each audio data chunk, excluding the RIFF metadata.
  const signatures = {guitar:0x8967514c,drums:0x5b7d9751,bass:0x71033585,voice:0x006dea08,
    other:0x8415684b,brass:0x680b1269,mix:0x7960cce0,piano:0x0e1e3e90};
  const refSamples=5629952, refRate=48000;
  const defaults=Object.freeze({cancel:78,voice:86,rescue:95,intro:93,spots:85});
  const crcTable = new Uint32Array(256);
  for(let i=0;i<256;i++){let c=i;for(let q=0;q<8;q++)c=(c>>>1)^((c&1)?0xedb88320:0);crcTable[i]=c}
  function crc32(bytes) {
    let c=-1;
    for(let i=0;i<bytes.length;i++)c=(c>>>8)^crcTable[(c^bytes[i])&255];
    return (c^-1)>>>0;
  }
  const clamp=(v,l=0,h=1)=>Math.max(l,Math.min(h,v));
  function smooth(x,a,b) {const t=clamp((x-a)/(b-a));return t*t*(3-2*t)}
  const band=(x,a,b,c,d)=>smooth(x,a,b)*(1-smooth(x,c,d));
  const db=x=>20*Math.log10(Math.max(1e-9,x));
  function normalizeParams(options) {
    const o={};
    for(const [k,v] of Object.entries(defaults)){
      const x=Number(options?.[k]??v);
      if(!Number.isFinite(x)||x<0||x>100)throw Error('处理强度应在 0 和 100 之间。');
      o[k]=x;
    }
    return o;
  }
  function parseWav(bytes,label='WAV',inspect=false) {
    const b=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
    const d=new DataView(b.buffer,b.byteOffset,b.byteLength);
    const bad=msg=>{throw Error(label+' · '+msg)};
    const id=i=>String.fromCharCode(b[i],b[i+1],b[i+2],b[i+3]);
    if(b.length<44||id(0)!=='RIFF'||id(8)!=='WAVE')bad('需要未压缩的双声道 WAV 文件。');
    let kind,channels,rate,bits,skip,offset,length;
    for(let at=12;at+8<=b.length;){
      const n=d.getUint32(at+4,true),key=id(at),p=at+8;
      if(p+n>b.length)bad('音频数据不完整，请重新选择文件。');
      if(key==='fmt '&&n>=16){
        kind=d.getUint16(p,true);channels=d.getUint16(p+2,true);rate=d.getUint32(p+4,true);
        skip=d.getUint16(p+12,true);bits=d.getUint16(p+14,true);
        if(kind===65534&&n>=40)kind=d.getUint16(p+24,true);
      }else if(key==='data'&&offset===undefined){offset=p;length=n}
      at=p+n+(n&1);
    }
    if(!offset||!length||!bits||!skip||length%skip)bad('缺少可用的音频数据。');
    if(channels!==2)bad('必须是双声道，不能用单声道复制左右。');
    if(rate<32000||rate>96000)bad('支持 32–96 kHz，项目原轨为 48 kHz。');
    if(skip!==bits/4||!(kind===1&&[16,24,32].includes(bits)||kind===3&&bits===32))bad('支持 PCM 16、24、32 位及 32 位浮点 WAV。');
    const n=length/skip;
    if(!Number.isSafeInteger(n)||n>15000000)bad('单轨过长，请选择项目原始分轨。');
    const hash=crc32(b.subarray(offset,offset+length));
    const known=Object.keys(signatures).find(k=>signatures[k]===hash&&n===refSamples&&rate===refRate);
    const rec={n,rate,bits,kind,hash:hash.toString(16).padStart(8,'0'),known:known||''};
    if(inspect)return rec;
    let x;
    if(kind===3&&(b.byteOffset+offset)%4===0&&new Uint8Array(new Uint32Array([1]).buffer)[0]===1){
      x=new Float32Array(b.buffer,b.byteOffset+offset,2*n);
    }else{
      x=new Float32Array(2*n);
      for(let i=0,p=offset;i<x.length;i++,p+=bits/8){
        x[i]=kind===3?d.getFloat32(p,true):bits===16?d.getInt16(p,true)/32768:
          bits===24?((b[p+2]<<24|b[p+1]<<16|b[p]<<8)>>8)/8388608:d.getInt32(p,true)/2147483648;
      }
    }
    if(kind===3)for(let i=0;i<x.length;i++)if(!Number.isFinite(x[i])||Math.abs(x[i])>64)bad('波形里有无效数值。');
    rec.x=x;return rec;
  }
  function check(input){
    for(const k of inputs.slice(0,3))if(!input[k])throw Error('还要选择'+title[k]+'轨。');
    const {rate,n}=input.guitar,seen=new Set();
    for(const k of inputs){
      const rec=input[k];if(!rec)continue;
      if(rec.known&&rec.known!==k)throw Error(title[k]+'栏读到了'+title[rec.known]+'，请按文件内容匹配。');
      if(rec.rate!==rate)throw Error(title[k]+'采样率不一致。请使用同一工程导出的原始 WAV。');
      if(rec.n!==n)throw Error(title[k]+'长度相差 '+Math.abs(rec.n-n)+' 帧，请换成同起点、等长的分轨。');
      if(seen.has(rec.hash))throw Error('重复音频。请检查'+title[k]+'和其他栏是否用了相同的文件。');
      seen.add(rec.hash);
    }
    const project=inputs.slice(0,3).every(k=>input[k].known===k);
    return {rate,n,project};
  }

  // Each complex transform carries L + i R. Recover the two separate complex
  // spectra via Hermitian symmetry, including DC/Nyquist and the last sample.
  class StereoFFT {
    constructor(N){
      this.n=N;this.re=new Float64Array(N);this.im=new Float64Array(N);
      this.rev=new Uint32Array(N);this.co=new Float64Array(N/2);this.si=new Float64Array(N/2);
      this.w=new Float64Array(N);
      for(let j=0;j<N;j++){
        this.rev[j]=(this.rev[j>>1]>>>1)|((j&1)?N>>1:0);
        this.w[j]=Math.sin(Math.PI*(j+.5)/N);
        if(j<N/2){this.co[j]=Math.cos(2*Math.PI*j/N);this.si[j]=-Math.sin(2*Math.PI*j/N)}
      }
    }
    fft(inv){
      const N=this.n,a=this.re,b=this.im,co=this.co,si=this.si;
      for(let size=2;size<=N;size*=2){
        const m=size>>1,step=N/size;
        for(let block=0;block<N;block+=size){
          for(let i=block,t=0;i<block+m;i++,t+=step){
            const c=co[t],s=inv?-si[t]:si[t],h=i+m;
            const v=a[h]*c-b[h]*s,w=a[h]*s+b[h]*c;
            a[h]=a[i]-v;b[h]=b[i]-w;a[i]+=v;b[i]+=w;
          }
        }
      }
    }
    read(x,base,z){
      const a=this.re,b=this.im,N=this.n,rev=this.rev,win=this.w;
      for(let j=0,k=2*base;j<N;j++,k+=2){
        const p=rev[j];if(k>=0&&k<x.length){a[p]=win[j]*x[k];b[p]=win[j]*x[k+1]}
        else{a[p]=0;b[p]=0}
      }
      this.fft(false);
      for(let i=0,k=0;i<=N/2;i++,k+=4){
        const q=(N-i)&(N-1);
        z[k]=(a[i]+a[q])*.5;z[k+1]=(b[i]-b[q])*.5;
        z[k+2]=(b[i]+b[q])*.5;z[k+3]=(a[q]-a[i])*.5;
      }
    }
    add(z,base,x){
      const a=this.re,b=this.im,N=this.n,rev=this.rev,win=this.w;
      for(let i=0,k=0;i<=N/2;i++,k+=4){
        const p=rev[i],q=rev[(N-i)&(N-1)];
        a[p]=z[k]-z[k+3];b[p]=z[k+1]+z[k+2];
        a[q]=z[k]+z[k+3];b[q]=-z[k+1]+z[k+2];
      }
      this.fft(true);
      // With 75% overlap the shifted sine windows squared sum to two.
      const mul=.5/N;
      for(let j=Math.max(0,-base),lim=Math.min(N,x.length/2-base);j<lim;j++){
        const k=(base+j)*2;
        x[k]+=a[j]*win[j]*mul;x[k+1]+=b[j]*win[j]*mul;
      }
    }
  }
  function pwr(z,k){return z[k]*z[k]+z[k+1]*z[k+1]+z[k+2]*z[k+2]+z[k+3]*z[k+3]}
  const near=(z,k,p)=>.25*(z[k>0?k-1:k]+2*z[k]+z[k+1<p?k+1:k]);
  function evaluate(tracks, frames, gain=1) {
    let max=0;const acc=Array.from({length:5},()=>[0,0,0,0,0]);
    const s=order.map(k=>tracks[k]);
    for(let j=0;j<frames*2;j+=2){
      let l=0,r=0;
      for(let h=0;h<=4;h++){
        const a=acc[h],x=(h===4?l:s[h][j]),y=(h===4?r:s[h][j+1]);
        a[0]+=x*x;a[1]+=y*y;a[2]+=x*y;
        if(Math.abs(x)>a[3])a[3]=Math.abs(x);if(Math.abs(y)>a[4])a[4]=Math.abs(y);
        l+=x;r+=y;
      }
    }
    const records={};
    [...order,'band'].forEach((k,i)=>{
      const [l,r,c,pl,pr]=acc[i];
      max=Math.max(max,pl,pr);
      records[k]={left:db(Math.sqrt(l/frames)*gain),right:db(Math.sqrt(r/frames)*gain),
        peak:db(Math.max(pl,pr)*gain),corr:c/Math.max(Math.sqrt(l*r),1e-30)};
    });
    if(!Number.isFinite(max))throw Error('运算溢出，请检查输入。');
    return {max,records};
  }
  function run(input,params={},progress=()=>{}){
    const {rate,n,project}=check(input);
    const opt=normalizeParams(params),apply=key=>project&&input[key]?.known===key;
    const N=rate>60000?8192:4096,H=N/4,bins=N/2+1;
    const fft=new StereoFFT(N),spec=()=>new Float64Array(bins*4),row=()=>new Float64Array(bins);
    const out={};for(const k of order)out[k]=new Float32Array(n*2);
    const G=spec(),D=spec(),B=spec(),V=spec(),O=spec(),Hn=spec(),A=spec();
    const targetG=opt.cancel/100,bleed=opt.voice/100,bass=project?opt.rescue/100:0;
    const ring=project?opt.intro/100:0,spot=project?opt.spots/100:0;
    const hasV=!!input.voice,recoverV=apply('voice'),hasO=apply('other'),hasHorn=apply('brass');
    const attenuation=row(),reassign=row(),previousVoice=row(),previousBass=row();
    const balance=row(),power=row(),lastPan=row(),lastPow=row();
    const voiceBand=row(),drumBand=row(),bassBand=row(),tonal=row(),soloLow=row(),soloHigh=row();
    const transients=row(),endBand=row(),crossLeft=row(),crossRight=row(),sidePower=row();
    const floor=(N/4096)**2*.010;
    for(let j=0;j<bins;j++){
      const f=j*rate/N;
      voiceBand[j]=band(f,142,360,5300,10800);
      drumBand[j]=band(f,230,510,3400,8800);
      bassBand[j]=band(f,181,410,2000,5100);
      tonal[j]=Math.max(band(f,312,334,365,386),band(f,424,449,479,505),
        .80*band(f,549,570,593,611),.85*band(f,593,612,642,665),band(f,666,688,716,736));
      soloLow[j]=band(f,38,72,205,278);
      soloHigh[j]=band(f,34,65,970,2100);
      transients[j]=band(f,480,940,4500,9200);
      endBand[j]=Math.max(band(f,680,740,918,990),.91*band(f,1430,1550,1860,1960),.55*band(f,2130,2250,2790,3000));
      // Real part of cross-channel covariance for the two stage positions.
      // Full-rank covariance leaves diffuse energy in both stereo channels.
      const low=smooth(f,94,260),hi=smooth(f,4800,10000);
      crossLeft[j]=(.221+.076*low-.145*hi)*targetG;
      crossRight[j]=(.210+.102*low-.060*band(f,490,555,640,714)-.16*hi)*targetG;
      sidePower[j]=.155+.042*(1-low)+.056*hi+.105*(1-targetG);
    }
    const frames=Math.ceil(n/H)+3;
    for(let m=0,base=-N+H;base<n;base+=H,m++){
      if(!(m%40))progress(m/frames);
      const t=(base+N/2)/rate;
      fft.read(input.guitar.x,base,G);fft.read(input.drums.x,base,D);fft.read(input.bass.x,base,B);
      if(hasV&&(bleed>0||bass>0))fft.read(input.voice.x,base,V);
      const open=ring*band(t,1.78,2.09,9.60,10.36);
      const solo=bass*band(t,87.93,88.15,95.52,95.71);
      const short=bass*band(t,15.83,15.94,17.34,17.45);
      const clap=spot*band(t,13.713,13.802,15.204,15.246);
      const tail=spot*smooth(t,116.706,116.96);
      const outcry=project?band(t,2.53,2.98,7.79,8.42):0;
      if(open&&hasO)fft.read(input.other.x,base,O);
      if(open&&hasHorn)fft.read(input.brass.x,base,Hn);
      // Reference tracks act primarily as evidence for attenuation. Never
      // subtract the isolated voice twice. Avoid relabeling bass as speech.
      for(let j=0,k=0;j<bins;j++,k+=4){
        const pg=pwr(G,k),pv=pwr(V,k),pd=pwr(D,k),pb=pwr(B,k);
        const vertical=2*(G[k]*G[k+2]+G[k+1]*G[k+3])/(pg+floor);
        const center=smooth(vertical,.44,.982);
        const cue=pv/(pv+.52*pg+.19*pd+.24*pb+floor);
        attenuation[j]=cue*(1-(recoverV?solo:0)*soloHigh[j]);
        let move=0;
        if(short){
          const coherent=Math.max(0,(G[k]*B[k]+G[k+1]*B[k+1]+G[k+2]*B[k+2]+G[k+3]*B[k+3])/Math.sqrt((pg+floor)*(pb+floor)));
          move+=short*.73*center*coherent*pb/(pb+.30*pg+floor)*(1-smooth(j*rate/N,244,460));
        }
        if(solo){
          const support=recoverV?pv/(pv+.016*pg+floor):.36;
          const align=recoverV?clamp((G[k]*V[k]+G[k+1]*V[k+1]+G[k+2]*V[k+2]+G[k+3]*V[k+3])/Math.sqrt((pg+floor)*(pv+floor))):.75;
          const harmonic=Math.max(0,soloHigh[j]-soloLow[j]);
          move+=solo*center*(.15+.85*support)*(.44+.56*align)*(.99*soloLow[j]+.44*support*harmonic);
        }
        reassign[j]=clamp(move);
      }
      for(let j=0,k=0;j<bins;j++,k+=4){
        const localV=.53*attenuation[j]+.47*near(attenuation,j,bins);
        const z=bleed*(.80*localV+.20*previousVoice[j]);previousVoice[j]=localV;
        const localB=.68*reassign[j]+.32*near(reassign,j,bins);
        const move=.89*localB+.11*previousBass[j];previousBass[j]=localB;
        const total=pwr(G,k)+floor;
        const center=clamp(2*(G[k]*G[k+2]+G[k+1]*G[k+3])/total);
        const cutTail=1-tail*endBand[j]*(.34+.65*center);
        const g=(1-z*voiceBand[j]*(.92+.07*outcry))*cutTail;
        const d=(1-z*drumBand[j]*.76)*(1-clap*transients[j]*.90);
        const b=1-z*bassBand[j]*.46;
        const ringWeight=open*tonal[j]*(1-.69*z);
        // Reclaim only the measured low instrumental line in this project's
        // voice track. No human track is mixed in outside this short passage.
        const v=(recoverV&&solo>0)?solo*soloHigh[j]*(.88+.12*soloLow[j]):0;
        for(let l=k;l<k+4;l++){
          const orig=G[l]*g;
          const shifted=orig*move;
          G[l]=orig-shifted+ringWeight*(O[l]+Hn[l]);
          B[l]=B[l]*b+shifted+v*V[l];
          D[l]*=d;
        }
        const pl=G[k]**2+G[k+1]**2,pr=G[k+2]**2+G[k+3]**2;
        power[j]=pl+pr;balance[j]=pr-pl;
      }
      // Joint time/frequency stereo Wiener split. Both guitars are estimated
      // from the complex stereo vector, never by cloning a mono difference.
      for(let j=0,k=0;j<bins;j++,k+=4){
        const left=.28*near(balance,j,bins)+.72*balance[j];
        const both=.28*near(power,j,bins)+.72*power[j];
        const pan=(left+.16*lastPan[j])/(both+.16*lastPow[j]+1e-10);
        lastPan[j]=left;lastPow[j]=both;
        const r=1/(1+Math.exp(-(3.7+2.35*targetG)*pan)),l=1-r;
        const v=sidePower[j],b=crossRight[j];
        const xx=l+r*v,yy=r+l*v,xy=l*crossLeft[j]+r*b;
        const inv=r/(xx*yy-xy*xy);
        const ll=inv*(v*yy-b*xy),lr=inv*(b*xx-v*xy);
        const rl=inv*(b*yy-xy),rr=inv*(xx-b*xy);
        for(let c=k;c<k+2;c++){
          const u=G[c],v0=G[c+2];
          const ml=ll*u+lr*v0,mr=rl*u+rr*v0;
          A[c]=ml;A[c+2]=mr;
          // Exact complementary estimate protects the original stage image.
          G[c]=u-ml;G[c+2]=v0-mr;
        }
      }
      fft.add(A,base,out.lead);fft.add(G,base,out.rhythm);
      fft.add(D,base,out.drums);fft.add(B,base,out.bass);
    }
    progress(1);
    const {max,records}=evaluate(out,n);
    const gain=Math.min(1,.891250938/Math.max(max,1e-12));
    if(gain<1){
      for(const k of order){const x=out[k];for(let i=0;i<x.length;i++)x[i]*=gain}
      for(const v of Object.values(records))for(const k of ['left','right','peak'])v[k]+=db(gain);
    }
    return {out,report:{n,rate,project,options:opt,gain,records,
      verified:inputs.filter(apply),voiceCue:hasV&&bleed>0,
      pickup:!!(bass&&recoverV),opening:!!(ring&&(hasHorn||hasO)),timedSpots:!!spot,
      frameSize:N,hop:H}};
  }
  const int24=x=>Math.max(-8388608,Math.min(8388607,Math.round(x*8388608)));
  function wav(out,key,rate){
    const [a,b,c,d]=order.map(k=>out[k]);const mix=key==='band',x=mix?a:out[key];
    const length=x.length*3,w=new Uint8Array(44+length),h=new DataView(w.buffer);
    const tag=(i,s)=>{for(let j=0;j<s.length;j++)w[i+j]=s.charCodeAt(j)};
    tag(0,'RIFF');h.setUint32(4,36+length,true);tag(8,'WAVEfmt ');
    h.setUint32(16,16,true);h.setUint16(20,1,true);h.setUint16(22,2,true);
    h.setUint32(24,rate,true);h.setUint32(28,rate*6,true);h.setUint16(32,6,true);h.setUint16(34,24,true);
    tag(36,'data');h.setUint32(40,length,true);
    for(let i=0,j=44;i<x.length;i++,j+=3){
      const t=mix?int24(a[i])+int24(b[i])+int24(c[i])+int24(d[i]):int24(x[i]);
      if(t>8388607||t< -8388608)throw Error('导出电平超出范围。');
      w[j]=t;w[j+1]=t>>>8;w[j+2]=t>>>16;
    }
    return w;
  }
  return {order,inputs,files,labels,title,defaults,crc32,parseWav,check,normalizeParams,run,evaluate,wav};
})();
if(typeof module!=='undefined' && module.exports)module.exports=STEREO;
