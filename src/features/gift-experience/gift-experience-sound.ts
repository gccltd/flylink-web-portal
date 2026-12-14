// Nova gift sound engine, ported verbatim from the standalone source
// (sound.js): all notes and the stereo room are synthesized locally
// with WebAudio — no audio assets. Default muted: nothing is created
// or played until the user explicitly enables sound (enable(true)
// from a user gesture), matching the Nova source. dispose() stops
// playback and closes the context so unmount leaves nothing behind.

import type { NovaGiftThemeId } from "./gift-experience-config";

export type GiftExperienceSound = {
  /** Enable/disable. Returns the resulting state (false when WebAudio is unavailable). */
  enable(on: boolean): boolean;
  /** Play the opening cue for a theme. No-op while muted. */
  play(theme?: NovaGiftThemeId): void;
  stop(): void;
  readonly enabled: boolean;
  dispose(): void;
};

export function createGiftExperienceSound(): GiftExperienceSound {

  const cache = new WeakMap();
  const scores = {
    tech: { hz:293.665, motif:[0,7,14,16,19,26], partial:2.015, bell:.23, instrument:'ice', sweep:1, room:.57 },
    pink: { hz:349.228, motif:[4,7,12,19,21,24], partial:3.965, bell:.145, instrument:'wood', sweep:1.21, room:.44 },
    gold: { hz:220, motif:[0,4,11,16,19,23], partial:2.735, bell:.19, instrument:'silk', sweep:.72, room:.52 }
  };
  let ctx: AudioContext | undefined;
  let active: { bus: GainNode; inputs: Set<AudioScheduledSourceNode>; timer: ReturnType<typeof setTimeout> } | undefined;
  let enabled = false;
  function prepare(ac: AudioContext) {
    if (cache.has(ac)) return cache.get(ac);
    let seed=74123;
    const random=(): number => (seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2147483648-1;
    const rate=ac.sampleRate;
    const air=ac.createBuffer(1,Math.ceil(rate*1.4),rate);
    const noise=air.getChannelData(0);
    for(let i=0;i<noise.length;i++) noise[i]=random();

    // A few shaped early reflections, then a diffuse, progressively darker tail.
    const ir=ac.createBuffer(2,Math.ceil(rate*1.35),rate);
    for(let side=0;side<2;side++) {
      const data=ir.getChannelData(side);
      let lp=0, bass=0;
      for(let i=Math.round(rate*.036);i<data.length;i++){
        const t=i/rate-.036;
        lp+=(random()-lp)*(.58/(1+3*t));
        bass+=(lp-bass)*.034;
        data[i]=(lp-bass)*Math.min(1,t*55)*Math.exp(-5.6*t)*.024;
      }
      [.018,.042,.068,.096,.135].forEach((delay,i)=>{
        data[Math.round(rate*(delay+(side?i%2?-1:1:0)*.0065))]+=(i%2?-1:1)*.32/(1+i*.7);
      });
    }
    const wave=(h: number[])=>ac.createPeriodicWave(new Float32Array(h.length+1),Float32Array.from([0,...h]));
    const waves={
      wood:wave([1,.045,.14,.055,.025,.014]),
      silk:wave([1,.54,.22,.14,.084,.045,.028,.025,.01]),
      ice:wave([1,.12,.035,.08,.009]),
      pad:wave([1,.28,.1,.036]),
      body:wave([1,.42,.26,.08,.08,.03])
    };
    const bank={air,ir,waves};cache.set(ac,bank);return bank;
  }

  function render(ac: AudioContext, theme: NovaGiftThemeId = 'tech', offset = 0) {
    const cfg=scores[theme] || scores.tech;
    const {air,ir,waves}=prepare(ac), inputs=new Set<AudioScheduledSourceNode>();
    const start=Math.max(offset,ac.currentTime);
    const pitch=(n: number)=>cfg.hz*2**(n/12);
    const dry=ac.createGain(), wet=ac.createGain(), bus=ac.createGain();
    const room=ac.createConvolver(), damping=ac.createBiquadFilter();
    room.normalize=false;room.buffer=ir;
    damping.type='lowpass';damping.frequency.value=5100;
    wet.gain.value=cfg.room;
    dry.connect(bus);dry.connect(damping).connect(room).connect(wet).connect(bus);
    bus.gain.value=.84;
    bus.gain.setValueAtTime(.84,start+4.04);
    bus.gain.linearRampToValueAtTime(0,start+4.65);
    bus.connect(ac.destination);

    // Sustain has a short body followed by a longer exponential release.
    let index=0;
    function voice(at: number, len: number, attack: number, level: number, pan: number, hz: number, tone = 'sine', endHz = hz, toPan = pan, knee = .42) {
      const t=start+at, isAir=tone==='air';
      const src: AudioBufferSourceNode | OscillatorNode = isAir ? ac.createBufferSource() : ac.createOscillator();
      const osc: BiquadFilterNode | OscillatorNode = isAir ? ac.createBiquadFilter() : (src as OscillatorNode);
      if(isAir){
        (src as AudioBufferSourceNode).buffer=air;(src as AudioBufferSourceNode).loop=true;(osc as BiquadFilterNode).type='bandpass';(osc as BiquadFilterNode).Q.value=.77;src.connect(osc);
      } else if(waves[tone as keyof typeof waves]) (src as OscillatorNode).setPeriodicWave(waves[tone as keyof typeof waves]);
      else (src as OscillatorNode).type=tone as OscillatorType;
      osc.frequency.setValueAtTime(hz,t);
      if(hz!==endHz)osc.frequency.exponentialRampToValueAtTime(endHz,t+len*(isAir?.86:.49));
      const amp=ac.createGain();
      amp.gain.setValueAtTime(0,t);
      amp.gain.linearRampToValueAtTime(level,t+attack);
      amp.gain.exponentialRampToValueAtTime(level*.22,t+attack+(len-attack)*knee);
      amp.gain.exponentialRampToValueAtTime(.000005,t+len);
      osc.connect(amp);
      if(ac.createStereoPanner){
        const stereo=ac.createStereoPanner();
        stereo.pan.setValueAtTime(pan,t);
        if(toPan!==pan)stereo.pan.linearRampToValueAtTime(toPan,t+len*.83);
        amp.connect(stereo).connect(dry);
      }else amp.connect(dry);
      inputs.add(src);
      src.onended=()=>inputs.delete(src);
      if(isAir)(src as AudioBufferSourceNode).start(t,(++index*.317)%1);else src.start(t);
      src.stop(t+len+.01);
    }
    function gust(at: number, length: number, attack: number, gain: number, pan: number, low: number, high: number, across: number){
      voice(at,length,attack,gain,pan,low*cfg.sweep,'air',high*cfg.sweep,across,.54);
    }
    function note(at: number, key: number, duration: number, level: number, pan: number){
      const hz=pitch(key);
      const soft=theme==='gold'?.012:.005;
      voice(at,duration,soft,level,pan,hz,cfg.instrument);
      voice(at+.001,duration*.41,.003,level*cfg.bell,pan,hz*cfg.partial);
      voice(at+.012,duration*.94,soft+.015,level*.26,-pan,hz*.997);
    }
    function chord(at: number, tones: number[], len: number, attack: number, vol: number){
      tones.forEach((key: number, i: number)=>{
        const hz=pitch(key), p=i%2?.57:-.57;
        const gain=vol/(1+i*.17);
        voice(at+i*.018,len,attack,gain,p,hz*1.002,'pad',hz,p,.55);
        voice(at+i*.018+.011,len*.94,attack*1.31,gain*.83,-p,hz*.996,'pad',hz*.999,-p,.55);
      });
    }
    // A short pulse pulls the air inward. Brass latch with two staggered contacts.
    voice(.001,.24,.007,.085,0,180,'body',90);
    voice(.032,.83,.638,.108,0,pitch(-29),'pad',pitch(-12));
    gust(.018,.82,.647,.139,-.89,260,3250,0);
    gust(.042,.77,.622,.12,.86,430,4470,0);
    [0,7,12].forEach((key: number, i: number)=>voice(.11+i*.102,.72-i*.096,.54-i*.105,.04-i*.005,.42*(i-1),pitch(key)));
    [.642,.714].forEach((at: number, i: number)=>{
      const p=i?.15:-.2;
      gust(at,.064,.002,.18,p,3410,930,p);
      voice(at,.108,.002,.089,p,i?590:435,'body',i?354:221);
      voice(at,.109,.002,.026,p,i?1803:1542);
    });

    // Lid release, an octave of low body for small speakers, then a wide glint.
    voice(.85,.66,.015,.29,0,137,'body',pitch(-24));
    voice(.855,.213,.002,.164,0,263,'sine',64);
    gust(.84,.412,.024,.31,0,1810,278,.61);
    gust(.842,.61,.053,.16,-.08,3380,680,-.91);
    gust(.861,.59,.102,.125,.14,2100,4250,.89);
    note(.867,0,1.09,.159,-.12);
    note(.911,7,1.06,.099,.26);
    chord(.881,[-12,-5,2],1.53,.16,.074);
    [19,26,31].forEach((key: number, i: number)=>voice(.955+.054*i,.54,.01,.026-i*.003,.68-i*.72,pitch(key)));

    // The card rises on six distinct notes. The stereo sweep crosses at the flip.
    gust(1.16,.53,.193,.113,-.6,360,3380,.32);
    cfg.motif.forEach((key: number, i: number)=>note([1.34,1.495,1.654,1.785,1.901,2.125][i],
      key,i<3?.836:.71,[.126,.102,.085,.072,.064,.046][i],-.62+i*.24));
    gust(1.77,.49,.246,.248,.92,2530,399,-.88);
    gust(1.887,.29,.14,.17,-.57,643,5120,.86);
    voice(2.007,.287,.016,.12,0,192,'body',78);
    chord(2.06,[-5,2,7],1.04,.335,.052);
    gust(2.241,.576,.413,.14,-.78,374,5240,.51);

    // Resolve and let the last glints decay naturally into the room.
    voice(2.664,.797,.019,.17,0,pitch(-21),'body',pitch(-24));
    chord(2.651,[-12,-5,4,7],1.42,.082,.087);
    note(2.68,12,1.29,.132,.06);
    note(2.724,19,1.077,.068,.38);
    note(2.793,24,.952,.044,-.35);
    gust(2.648,.68,.077,.117,-.93,6240,1860,.86);
    [26,31,28,24].forEach((key: number, i: number)=>voice(2.86+i*.098,.61,.009,.029-i*.005,-.77+.47*i,pitch(key)));
    return {bus,inputs};
  }
  function stop(){
    if(!active || !ctx)return;
    const {bus,inputs,timer}=active;
    active=undefined;clearTimeout(timer);
    const now=ctx.currentTime;
    bus.gain.cancelScheduledValues(now);
    bus.gain.setTargetAtTime(0,now,.006);
    for(const src of inputs)src.stop(now+.04);
    setTimeout(()=>bus.disconnect(),85);
  }
  function enable(on: boolean){
    if(!on){enabled=false;stop();return false}
    try{
      if(!ctx||ctx.state==='closed')ctx=new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      if(ctx.state!=='running')ctx.resume().catch(()=>{});
      prepare(ctx);enabled=true;return true;
    }catch{enabled=false;return false}
  }
  function play(theme: NovaGiftThemeId = 'tech'){
    if(!enabled || !ctx)return;
    stop();
    if(!enable(true) || !ctx)return;
    const cue=render(ctx,theme,ctx.currentTime+.012);
    const entry={...cue,timer:undefined as unknown as ReturnType<typeof setTimeout>};
    active=entry;
    entry.timer=setTimeout(()=>{
      cue.bus.disconnect();
      if(active===entry)active=undefined;
    },4900);
  }

  return {
    enable,
    play,
    stop,
    get enabled() { return enabled; },
    dispose() {
      stop();
      enabled = false;
      if (ctx && ctx.state !== "closed") void ctx.close().catch(() => {});
      ctx = undefined;
    },
  };
}
