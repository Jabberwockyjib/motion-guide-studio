import assert from 'node:assert/strict';
import test from 'node:test';
import {createMixer,layersAt} from '../camera/program.mjs';

const base={id:'v1',kind:'video',clips:[{at:0,start:2,end:26,shot:1}]};
const angle={at:4,start:7,end:15,media:'angle',duration:4,transition:'dissolve'};
const overlay={id:'v2',kind:'video',clips:[angle]};

test('a transition with a gap uses the layer below and reaches full opacity on its last frame',()=>{
    const tracks=[base,overlay];
    const [a,b]=layersAt(tracks,5);
    assert.equal(a.incoming.source,7);
    assert.equal(b.outgoing,null);
    assert.equal(b.incoming.source,8);
    assert.equal(b.mix,.5);
    assert.deepEqual(layersAt(tracks,7).map(l=>l.mix),[1]);
    assert.equal(layersAt(tracks,12)[0].incoming.clip.shot,1);
    assert.deepEqual(layersAt(tracks,24),[]);
});

test('wipe uses moving handles, dip uses black, and opacity applies to the complete layer',()=>{
    const prev={at:0,start:6,end:10,shot:2};
    const above=(transition,opacity)=>({...overlay,clips:[prev,{...angle,transition,opacity}]});
    const [w]=layersAt([base,above('wipe',1)],5);
    assert.equal(w.outgoing.source,11);
    assert.equal(w.incoming.source,8);
    assert.equal(w.mix,.5);
    const [a,d]=layersAt([base,above('dip',.6)],4);
    assert.equal(a.incoming.clip.shot,1);
    assert.equal(d.outgoing,null);
    assert.equal(d.mix,.25);
    assert.equal(d.opacity,.6);
    assert.equal(layersAt([base,above('dip',1)],5).length,1);
    assert.equal(layersAt([base,above('cut',0)],9)[0].incoming.clip.shot,1);
});

test('mute wins over solo, and audio solo does not hide the video',()=>{
    const audio={id:'a1',kind:'audio',solo:true,clips:[]};
    assert.deepEqual(layersAt([base,{...overlay,solo:true,mute:true}],5),[]);
    assert.deepEqual(layersAt([base,{...overlay,mute:true},audio],5),layersAt([base],5));
    assert.deepEqual(layersAt([base,{...overlay,solo:true}],5),layersAt([overlay],5));
});

test('stereo mixer schedules source ranges together, respects levels and silences pending voices',async()=>{
    const savedFetch=globalThis.fetch,savedAudio=globalThis.AudioContext;
    const ranges=[],started=[],errors=[];
    const settle=()=>new Promise(resolve=>setImmediate(resolve));
    globalThis.fetch=async(url,{headers})=>{
        ranges.push([url,headers.Range]);
        const pcm=new Int16Array(48000*2).fill(16384);
        return {status:206,arrayBuffer:async()=>pcm.buffer};
    };
    globalThis.AudioContext=class{
        currentTime=0;
        state='running';
        createBuffer(n,size){
            const channels=[new Float32Array(size),new Float32Array(size)];
            return {duration:size/48000,getChannelData:i=>channels[i]};
        }
        createGain(){
            return {gain:{setTargetAtTime(value){this.value=value}},connect(){},disconnect(){}};
        }
        createBufferSource(){
            return {
                connect(level){this.level=level;return level},
                start(when,offset){this.when=when;this.offset=offset;started.push(this)},
                stop(){this.stopped=true}
            };
        }
        close(){}
    };
    const mixer=createMixer(24,e=>errors.push(e));
    const c={at:0,start:24,end:48,media:'sfx',gain:2,fadeIn:12,fadeOut:12};
    const a={id:'a1',kind:'audio',gain:.75,pan:.5,clips:[c]};
    const b={...a,id:'a2',pan:-1};
    try{
        mixer.draw([a,b],.5,0,false);
        await settle();
        assert.equal(started.length,0);
        mixer.draw([a,b],.5,0,true);
        await settle();
        assert.deepEqual(ranges,[['/audio/sfx','bytes=192044-384043']]);
        assert.deepEqual(started.map(s=>[s.when,s.offset]),[[0,0],[0,0]]);
        assert.equal(started[0].level.gain.value,.75);
        const level=(i,channel,at)=>started[i].buffer.getChannelData(channel)[at];
        assert.equal(level(0,0,0),0);
        assert.equal(level(0,0,12000),.125);
        assert.equal(level(0,1,36000),.25);
        assert.equal(level(1,1,24000),0);
        assert.equal(level(1,0,24000),.5);
        mixer.draw([{...a,solo:true},b],1,0,true);
        assert.equal(started[0].level.gain.value,1.5);
        assert.equal(started[1].stopped,true);
        mixer.draw([a,b],1,0,true);
        mixer.stop();
        await settle();
        assert.equal(started[0].stopped,true);
        assert.equal(started.length,2);
        assert.deepEqual(errors,[]);
    }finally{
        mixer.clear();
        globalThis.fetch=savedFetch;
        if(savedAudio)globalThis.AudioContext=savedAudio;
        else delete globalThis.AudioContext;
    }
});
