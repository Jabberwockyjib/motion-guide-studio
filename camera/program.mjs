// The program monitor composites the same frame ranges and layer order as export.
// One offscreen WebGL renderer is shared by all C++ shots, including transitions.
import {bake} from './path.mjs';
import {cameraEdit,endOf,hit,keyOf} from './tracks.mjs';

function enabled(tracks,kind){
    const solo=tracks.some(t=>t.kind===kind&&t.solo);
    return tracks.filter(t=>t.kind===kind&&!t.mute&&(!solo||t.solo));
}
const picture=(track,clip,source)=>({clip,source,key:track.id+':'+clip.at+':'+keyOf(clip)});

export function layersAt(tracks,frame){
    const layers=[];
    for(const track of enabled(tracks,'video')){
        const i=hit(track,frame);
        if(i<0)continue;
        const clip=track.clips[i],opacity=clip.opacity??1,elapsed=frame-clip.at;
        if(!opacity)continue;
        const transition=clip.transition||'cut';
        const mix=transition!=='cut'&&elapsed<clip.duration?(elapsed+1)/clip.duration:1;
        const prev=track.clips[i-1];
        // Continue past the outgoing trim into available handles. The source
        // sampler holds its last frame when there are no handles left.
        const outgoing=mix<1&&transition!=='dip'&&prev&&endOf(prev)===clip.at?
            picture(track,prev,prev.end+elapsed):null;
        if(opacity===1&&(mix===1||outgoing||transition==='dip'))layers.length=0;
        layers.push({incoming:picture(track,clip,clip.start+elapsed),outgoing,opacity,transition,mix});
    }
    return layers;
}

// The importer normalizes every sound to a 44-byte WAV header followed by
// stereo signed 16-bit LE PCM. Request one-second blocks instead of decoding
// entire long tracks in memory. AudioContext schedules them on a common clock.
const RATE=48000;
const sample=(frame,fps)=>Math.round(frame*RATE/fps);
export function createMixer(fps,report){
    const cache=new Map(),voices=new Map();
    let context,zero=null;
    function pcm(media,block){
        const key=media+'/'+block;
        if(!cache.has(key)){
            const first=44+block*RATE*4;
            const pending=fetch('audio/'+media,{headers:{Range:'bytes='+first+'-'+(first+RATE*4-1)}})
                .then(res=>{
                    if(res.status!==206)throw Error('Cannot read audio for this clip.');
                    return res.arrayBuffer();
                });
            cache.set(key,pending);
            if(cache.size>96)cache.delete(cache.keys().next().value);
            pending.catch(()=>cache.delete(key));
        }
        return cache.get(key);
    }
    function remove(id,voice){
        voice.source?.stop();
        voice.level?.disconnect();
        voices.delete(id);
    }
    function stop(){voices.forEach((v,id)=>remove(id,v));zero=null}
    function clear(){stop();cache.clear();context?.close();context=null}

    function schedule(id,voice,bytes,clip,block,pan){
        if(voices.get(id)!==voice)return;
        const base=block*RATE,start=sample(clip.start,fps),finish=sample(clip.end,fps);
        const from=Math.max(base,start),to=Math.min(base+bytes.byteLength/4,finish);
        if(to<=from)return;
        const wave=context.createBuffer(2,to-from,RATE),pcm=new DataView(bytes);
        const left=wave.getChannelData(0),right=wave.getChannelData(1);
        const attack=sample(clip.fadeIn||0,fps),release=sample(clip.fadeOut||0,fps);
        const l=Math.min(1,1-pan)/32768,r=Math.min(1,1+pan)/32768;
        for(let i=from;i<to;i++){
            const fade=(attack?Math.min(1,(i-start)/attack):1)*(release?Math.min(1,(finish-i)/release):1);
            left[i-from]=pcm.getInt16((i-base)*4,true)*l*fade;
            right[i-from]=pcm.getInt16((i-base)*4+2,true)*r*fade;
        }
        const when=zero+clip.at/fps+(from-start)/RATE;
        const now=context.currentTime,offset=Math.max(0,now-when);
        if(offset>=wave.duration)return;
        const source=voice.source=context.createBufferSource(),level=voice.level=context.createGain();
        level.gain.value=voice.gain;
        source.buffer=wave;
        source.connect(level).connect(context.destination);
        source.start(Math.max(now,when),offset);
    }

    function draw(tracks,master,frame,playing){
        const audio=enabled(tracks,'audio').filter(t=>t.clips.length);
        if(!playing||!audio.length)stop();
        if(!audio.length)return;
        if(playing){
            context??=new AudioContext();
            if(zero===null||Math.abs(context.currentTime-zero-frame/fps)>.12){
                stop();zero=context.currentTime-frame/fps;
                if(context.state!=='running')context.resume().catch(()=>report('Click Play to enable sound.'));
            }
        }
        // Keep scheduled samples until the audio clock reaches the end of
        // their block, even if the display callback runs a few frames early.
        const head=playing?Math.min(frame,Math.floor((context.currentTime-zero)*fps)):frame;
        const wanted=new Set(),ahead=frame+Math.ceil(fps*.35);
        for(const track of audio){
            for(const c of track.clips){
                if(c.at>ahead)break;
                if(head>=endOf(c))continue;
                const first=sample(c.start+Math.max(0,head-c.at),fps);
                const last=sample(Math.min(c.end,c.start+ahead-c.at+1),fps);
                const gain=master*(track.gain??1)*(c.gain??1),pan=track.pan||0;
                for(let b=Math.floor(first/RATE);b*RATE<last;b++){
                    const id=[track.id,c.media,c.at,c.start,c.end,c.fadeIn,c.fadeOut,pan,b].join(':');
                    wanted.add(id);
                    const voice=voices.get(id);
                    if(voice){
                        if(gain!==voice.gain){
                            voice.gain=gain;
                            voice.level?.gain.setTargetAtTime(gain,context.currentTime,.005);
                        }
                        continue;
                    }
                    const data=pcm(c.media,b);
                    if(!playing)continue; // prefetch while parked at an edit point
                    const next={gain};
                    voices.set(id,next);
                    data.then(bytes=>schedule(id,next,bytes,c,b,pan))
                        .catch(e=>{if(voices.get(id)===next)report(e.message)});
                }
            }
        }
        voices.forEach((v,id)=>{if(!wanted.has(id))remove(id,v)});
    }
    return {draw,stop,clear};
}

// A linked film can have the same shot and frame numbers as the host. Use
// film-specific URLs as cache keys, and share requests for repeated layers.
export function createSceneSampler({request,getSource,getEdits,getLinkedEdits}){
    const paths=new Map(),meshes=new Map();
    let bytes=0;
    // Share the native path and mesh across takes, including both sides of a
    // dissolve. Edits are immutable timeline snapshots. Undo can replace the
    // edit on the very same take ID, so cache its poses by edit object.
    function path(url,clip){
        if(!paths.has(url)){
            const source={rows:request(url),angles:new WeakMap()};
            paths.set(url,source);
            source.rows.catch(()=>{if(paths.get(url)===source)paths.delete(url)});
        }
        const {rows,angles}=paths.get(url),edit=cameraEdit(clip,getEdits,getLinkedEdits);
        if(!edit)return rows;
        if(!angles.has(edit)){
            const pending=rows.then(base=>bake(base,edit));
            angles.set(edit,pending);
            pending.catch(()=>{if(angles.get(edit)===pending)angles.delete(edit)});
        }
        return angles.get(edit);
    }
    function geometry(url){
        if(!meshes.has(url)){
            const pending=request(url,{},true);
            meshes.set(url,pending);
            pending.then(buffer=>{
                if(meshes.get(url)!==pending)return;
                meshes.set(url,buffer);bytes+=buffer.byteLength;
                for(const [key,entry] of meshes){
                    if(bytes<=64*1024*1024||meshes.size<=1)break;
                    if(entry.byteLength===undefined)continue;
                    bytes-=entry.byteLength;meshes.delete(key);
                }
            },()=>{if(meshes.get(url)===pending)meshes.delete(url)});
        }
        return meshes.get(url);
    }
    async function sample({clip,source}){
        const shot=getSource(clip);
        if(!shot||shot.shot!==clip.shot||shot.film!==clip.film||
            (clip.film&&shot.source!==clip.source))throw Error('Check the linked C++ shot and its source revision.');
        const at=Math.min(source,shot.frames-1);
        const prefix=clip.film?'films/'+encodeURIComponent(clip.film)+'/':'';
        const [poses,mesh]=await Promise.all([
            path(prefix+'path/'+clip.shot,clip),geometry(prefix+'mesh/'+(shot.first+at))
        ]);
        return {pose:poses[at],mesh};
    }
    return {sample,clear(){meshes.clear();paths.clear();bytes=0}};
}

export function createProgram({canvas,project,request,getEdits,getSource,getLinkedEdits,notify}){
    const fps=project.fps,width=canvas.width=1280,height=canvas.height=720;
    const screen=canvas.getContext('2d',{alpha:false});
    const layer=canvas.cloneNode(),flat=layer.getContext('2d'),scene=canvas.cloneNode();
    const sampler=createSceneSampler({request,getEdits,getLinkedEdits,
        getSource:getSource??(clip=>project.shots.find(s=>s.shot===clip.shot))});
    const videos=new Map(),errors=new Set();
    let renderer,epoch=0,current,pending,busy=false;
    function report(message){
        if(!errors.has(message)){errors.add(message);notify(message,true)}
    }
    const sound=createMixer(fps,report);

    function align(slot){
        const {video,source,playing}=slot;
        if(!video.readyState)return;
        const last=Math.round(video.duration*fps)-1;
        const target=(Math.min(last,source)+.25)/fps;
        const live=playing&&source<last;
        if(!live)video.pause();
        const tolerance=live&&!video.paused ? .1 : .001;
        if(Math.abs(video.currentTime-target)>tolerance&&(!live||!video.seeking)){
            video.currentTime=target;
        }
        if(live&&video.paused){
            video.play().catch(error=>{
                if(slot.playing&&error.name!=='AbortError')report('Video playback unavailable in this browser.');
            });
        }
    }
    function loadMovie(p,playing){
        let slot=videos.get(p.key);
        if(!slot){
            const video=document.createElement('video');
            slot={video};
            video.muted=true;video.playsInline=true;video.preload='auto';
            video.onloadedmetadata=()=>align(slot);
            video.onloadeddata=video.onseeked=()=>{if(current&&!current.playing)paint(current)};
            video.onerror=()=>report('Cannot preview this video in this browser.');
            video.src='media/'+p.clip.media;
            videos.set(p.key,slot);
        }
        slot.playing=playing;slot.source=p.source;p.video=slot.video;
        align(slot);
    }
    function release(slot,key){
        const v=slot.video;
        slot.playing=false;
        v.onloadedmetadata=v.onloadeddata=v.onseeked=v.onerror=null;
        v.pause();v.removeAttribute('src');v.load();videos.delete(key);
    }
    async function loadScene(p,version){
        if(!renderer){
            const {createPreview}=await import('./preview.js');
            if(version!==epoch)return;
            renderer??=createPreview(scene);
        }
        Object.assign(p,await sampler.sample(p));
    }
    function stamp(p){
        if(p.video)flat.drawImage(p.video,0,0,width,height);
        else{
            renderer.setGeometry(p.mesh);
            if(!renderer.draw(p.pose))throw Error('Check the camera aim in the shot editor.');
            flat.drawImage(scene,0,0);
        }
    }
    function composite(plan){
        if(plan.pictures.some(p=>p.video&&(p.video.readyState<2||(!plan.playing&&p.video.seeking))))return;
        screen.globalAlpha=1;screen.fillStyle='black';screen.fillRect(0,0,width,height);
        for(const {incoming,outgoing,mix,opacity,transition} of plan.layers){
            flat.clearRect(0,0,width,height);
            if(outgoing)stamp(outgoing);
            else if(transition==='dip'){flat.fillStyle='black';flat.fillRect(0,0,width,height)}
            flat.save();
            try{
                if(transition==='wipe'){
                    flat.beginPath();flat.rect(0,0,Math.round(width*mix),height);flat.clip();
                }else flat.globalAlpha=mix;
                stamp(incoming);
            }finally{flat.restore()}
            screen.globalAlpha=opacity;screen.drawImage(layer,0,0);
        }
    }

    // Coalesce rapid scrubs into one pending frame. In playback, present
    // completed geometry even when a newer frame on the same shot is waiting.
    async function paint(next){
        pending=next;
        if(busy)return;
        busy=true;
        while(pending){
            const plan=pending,version=epoch;pending=null;
            try{
                const guides=plan.pictures.filter(p=>p.clip.shot);
                if(guides.length)await Promise.all(guides.map(p=>loadScene(p,version)));
                if(version!==epoch||!current)continue;
                if(current!==plan&&(!current.playing||current.key!==plan.key))continue;
                composite(plan);
            }catch(e){if(current&&version===epoch)report(e.message)}
        }
        busy=false;
    }
    function draw(tracks,master,frame,playing){
        try{sound.draw(tracks,master,frame,playing)}catch(e){sound.stop();report(e.message)}
        const layers=layersAt(tracks,frame);
        const pictures=layers.flatMap(l=>l.outgoing?[l.outgoing,l.incoming]:[l.incoming]);
        const wanted=new Set();
        for(const p of pictures){
            if(!p.clip.media)continue;
            loadMovie(p,playing);wanted.add(p.key);
        }
        // Prime one upcoming cut per lane so playback needn't wait for a
        // decoder seek just as the first transition frame is due.
        if(playing){
            for(const t of enabled(tracks,'video')){
                const c=t.clips.find(c=>c.media&&c.at>frame&&c.at<=frame+fps/3);
                if(!c)continue;
                const p=picture(t,c,c.start);
                loadMovie(p,false);wanted.add(p.key);
            }
        }
        videos.forEach((slot,key)=>{if(!wanted.has(key))release(slot,key)});
        current={layers,pictures,playing,key:pictures.map(p=>p.key).join('/')};
        paint(current);
    }
    function stop(){
        current=pending=null;
        sound.stop();
        for(const slot of videos.values()){slot.playing=false;slot.video.pause()}
    }
    function invalidate(){
        stop();epoch++;
        videos.forEach(release);
        sound.clear();sampler.clear();errors.clear();
        renderer?.dispose();renderer=null;
    }
    return {draw,stop,invalidate};
}
