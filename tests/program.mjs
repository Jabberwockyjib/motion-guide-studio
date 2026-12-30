import assert from 'node:assert/strict';
import test from 'node:test';
import {createMixer,createSceneSampler,layersAt} from '../camera/program.mjs';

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
        assert.deepEqual(ranges,[['audio/sfx','bytes=192044-384043']]);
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

test('same-numbered shots and frames in different films keep their own poses and geometry',async()=>{
    const host={shot:1,at:0,start:0,end:8};
    const a={...host,film:'coast',source:'a'.repeat(64)};
    const b={...host,film:'alpine',source:'b'.repeat(64)};
    const commands=[];
    const request=async(url,opts,binary)=>{
        commands.push(url);
        if(binary)return new TextEncoder().encode(url).buffer;
        return Array.from({length:8},(_,f)=>[f,0,8,f,0,0,35,0]);
    };
    const keys=lens=>({1:{keys:{0:[0,0,8,0,0,0,lens,0]}}});
    const edits={coast:keys(70),alpine:keys(85)};
    const sampler=createSceneSampler({request,getEdits:()=>keys(24),getLinkedEdits:()=>edits,
        getSource:c=>({...({coast:a,alpine:b}[c.film]||host),first:10,frames:8})});
    const sample=clip=>sampler.sample({clip,source:3});
    const results=await Promise.all([host,a,b,a].map(sample));
    assert.deepEqual(results.map(s=>s.pose[6]),[24,70,85,70]);
    const path=s=>new TextDecoder().decode(s.mesh);
    assert.deepEqual(results.map(path),['mesh/13','films/coast/mesh/13','films/alpine/mesh/13','films/coast/mesh/13']);
    assert.equal(commands.length,6);
    for(const clip of [a,b,host])await sample(clip);
    assert.equal(commands.length,6);
    const tracks=[{id:'v1',kind:'video',clips:[a,{...b,at:8,transition:'dissolve',duration:3}]}];
    const [layer]=layersAt(tracks,9);
    assert.notEqual(layer.incoming.key,layer.outgoing.key);
    assert.equal(path(await sampler.sample(layer.outgoing)),'films/coast/mesh/17');
    assert.equal(path(await sampler.sample(layer.incoming)),'films/alpine/mesh/11');
    await assert.rejects(sample({...a,source:'c'.repeat(64)}),/revision/);
    edits.coast=keys(30);
    sampler.clear();
    assert.equal((await sample(a)).pose[6],30);
    assert.equal((await sample(b)).pose[6],85);
});

test('switching back from Camera drops pending samples and retries a failed geometry request',async()=>{
    const clip={shot:1,film:'coast',source:'a'.repeat(64)};
    let calls=0,release;
    const old=new Promise(resolve=>{release=resolve});
    const frame={clip,source:0};
    const sampler=createSceneSampler({
        getSource:()=>({...clip,first:0,frames:1}),
        getLinkedEdits:()=>({coast:{}}),
        request:async(url,opts,binary)=>{
            if(!binary)return [[0,0,8,0,0,0,35,0]];
            if(++calls===1)return old;
            if(calls===2)throw Error('Loading geometry');
            return Uint8Array.of(9).buffer;
        }
    });
    const previous=sampler.sample(frame);
    sampler.clear();
    await assert.rejects(sampler.sample(frame),/Loading geometry/);
    const current=await sampler.sample(frame);
    release(Uint8Array.of(1).buffer);
    await previous;
    assert.equal(new Uint8Array(current.mesh)[0],9);
    assert.equal((await sampler.sample(frame)).mesh,current.mesh);
    assert.equal(calls,3);
});

test('takes share native samples while independent camera poses follow history and dissolve handles',async()=>{
    const calls=[];
    const edit=mm=>({keys:{0:[1,1,1,0,0,0,mm,0]}});
    const original={at:0,start:0,end:3,film:'coast',source:'a'.repeat(64),shot:1};
    const copy={...original,at:3,start:3,end:7,duration:3,transition:'dissolve',
        take:{id:'1'.repeat(32),edit:edit(65)}};
    const sampler=createSceneSampler({
        getSource:()=>({...original,first:20,frames:7}),
        getLinkedEdits:()=>({coast:{1:edit(28)}}),
        request:async(url,options,binary)=>{
            calls.push(url);
            return binary?new ArrayBuffer(4):Array.from({length:7},()=>[1,1,1,0,0,0,35,0]);
        }
    });
    const [{outgoing,incoming}]=layersAt([{id:'v1',kind:'video',clips:[original,copy]}],4);
    const lens=async p=>(await sampler.sample(p)).pose[6];
    assert.deepEqual(await Promise.all([lens(outgoing),lens(incoming)]),[28,65]);
    const restore=edit=>lens({...incoming,clip:{...copy,take:{id:copy.take.id,edit}}});
    assert.equal(await restore(null),35);
    assert.equal(await restore(edit(80)),80);
    assert.equal(await lens(incoming),65);
    assert.equal(await lens(outgoing),28);
    assert.deepEqual(calls,['films/coast/path/1','films/coast/mesh/24']);
});
