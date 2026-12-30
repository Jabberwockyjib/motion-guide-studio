import {createPreview} from './preview.js';
import {bake, curve, valid} from './path.mjs';
import {pathMap, surface} from './map.js';

const $=id=>document.getElementById(id);
const icons={
    spark:'M10 3c1.3 7 2.6 8.4 9 10-6.4 1.5-7.7 3-9 9-1.4-6-2.7-7.5-9-9 6.3-1.6 7.6-3 9-10ZM19 2v6m-3-3h6',
    sequence:'M2 5h8v6H2zM13 5h9v6h-9zM2 14h13v5H2zM18 14h4v5h-4z',
    check:'m4 12 5 5L20 6',copy:'M8 8h13v13H8zM4 16H3V3h13v1',
    lock:'M5 10h14v11H5ZM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
    markIn:'M8 4H4v16h4m2-8h11m-7-4-4 4 4 4',markOut:'M16 4h4v16h-4M3 12h11m-4-4 4 4-4 4',
    layout:'M3 4h18v16H3ZM9 4v16M9 14h12',beside:'M3 4h18v16H3ZM12 4v16',
    menu:'M3 5h18M3 12h18M3 19h18', close:'M5 5l14 14M5 19L19 5',
    help:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 4 2.9c-1 .4-1 1-1 2M12 17h.01',
    undo:'M9 5 4 10l5 5M4 10h11a5 5 0 0 1 0 10h-3',
    redo:'M15 5l5 5-5 5m5-5H9a5 5 0 0 0 0 10h3',
    save:'M4 3h13l4 4v14H3V3ZM8 3v6h8V3M7 21v-8h10v8',
    film:'M2 5h14v14H2zM16 10l6-4v12l-6-4', reel:'M3 4h18v16H3ZM7 4v16M17 4v16M3 9h4m-4 6h4M17 9h4m-4 6h4',
    down:'m6 9 6 6 6-6', compare:'M3 5h18v14H3ZM12 2v20M6 9h3m-3 3h3m-3 3h3',
    grid:'M3 3h18v18H3ZM9 3v18M15 3v18M3 9h18M3 15h18', expand:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
    fit:'M8 4H4v4m0 8v4h4m8 0h4v-4m0-8V4h-4M8 8h8v8H8Z',reset:'M4 11a8 8 0 1 1 2 7M4 4v7h7',
    play:'M6 3v18l15-9Z',pause:'M6 4h4v16H6zM14 4h4v16h-4z',
    prevKey:'M3 5v14M13 5l7 7-7 7-7-7Z',nextKey:'M21 5v14M11 5l7 7-7 7-7-7Z',
    prev:'M5 5v14m14-14L8 12l11 7Z',next:'M19 5v14M5 5l11 7-11 7Z',
    orbit:'M21 11.5a9 5 0 1 1-18 0 9 5 0 1 1 18 0M12 21a5 9 0 1 1 0-18 5 9 0 0 1 0 18',
    pan:'M2 12h20M12 2v20M5 9l-3 3 3 3m14-6 3 3-3 3M9 5l3-3 3 3m-6 14 3 3 3-3',
    dolly:'M5 19 19 5M12 5h7v7M5 12v7h7',
    addKey:'M12 2l10 10-10 10L2 12ZM8 12h8m-4-4v8',
    delKey:'M12 2l10 10-10 10L2 12ZM8 12h8'
};
const svg=name=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+icons[name]+'"/></svg>';
document.querySelectorAll('[data-icon]').forEach(b=>b.insertAdjacentHTML('afterbegin',svg(b.dataset.icon)));
const two=v=>String(v).padStart(2,'0');
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const button=(label,action)=>{const b=document.createElement('button');b.textContent=label;b.onclick=action;return b};
let projects;
async function post(url,data){
    const result=await request(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    if(result.bookUpdate&&home?.project.workspace?.revision===result.bookUpdate.previous)
        home.project.workspace.revision=result.bookUpdate.revision;
    if(data.prompt&&/(^|\/)(director|edit)(\/brief)?$/.test(url)){
        projects?.remember(url.startsWith('edit')?'Edit':'Camera',data.prompt,
            url.startsWith('edit')?'Frame '+data.frame:project.film+' / '+data.shot+(active.take?' · '+active.take.label:''));
    }
    return result;
}
async function request(url,opts={},binary=false){
    const r=await fetch('api/'+url,opts);
    if(!r.ok) throw Error((await r.json().catch(()=>({}))).error || 'Camera Studio is unavailable. Restart the launcher.');
    return binary?r.arrayBuffer():r.json();
}
let notice;
function notify(message,error=false){
    clearTimeout(notice);$('toast').textContent=message;$('toast').hidden=false;
    notice=setTimeout(()=>$('toast').hidden=true,error?9000:3500);
}
let project,shot,base,poses,frame=0,cuts,preview,original=false,mode='orbit',playing=false;
let home,active,edits,pending,invalid=-1,loading=false,saving=false,rendering=false;
const films=new Map();
let loaded=-1,fetching=false,version=0,lastWheel=0;
const cache=new Map();
let bytes=0;
let director,sequence,proposal=null,workspace='camera';
const frozen=()=>!!director?.frozen;
const readOnly=()=>original||frozen()||workspace==='sequence';
const currentEdit=()=>proposal?.edit||edits[shot.shot];
const map=pathMap($('map'),begin,change,end,seek);
const keyIndices=()=>Object.keys(currentEdit()?.keys || {}).map(Number);
const dirty=(owner=active)=>!!owner&&JSON.stringify(owner.project.edits)!==owner.saved;
const unsaved=()=>!!active?.take&&dirty()||Array.from(films.values()).some(dirty);
const cameraPost=(url,data)=>post(active.prefix+url,data);
const displayed=()=>original?base:proposal?.poses||poses;
const focus=()=>displayed()[frame];
const title=s=>s.name.replace(/^\d+\s+/,'');
const clock=f=>[Math.floor(f/(60*project.fps)),Math.floor(f/project.fps)%60,f%project.fps].map(two).join(':');

// Each source film owns one set of edits. Independent takes use the same
// native geometry and base path, but never enter the film save map.
let posterQueue=Promise.resolve();
const posterRequests=new AbortController();
window.addEventListener('pagehide',()=>posterRequests.abort());
function registerFilm(info){
    const known=films.get(info.film);
    if(known){
        if(known.project.source!==info.source)throw Error('Film changed. Restart Camera Studio.');
        return known;
    }
    const entry={
        project:info, prefix:home?'films/'+encodeURIComponent(info.film)+'/':'',
        saved:JSON.stringify(info.edits),undo:[],redo:[],rail:new Map(),paths:new Map(),
        selected:info.selected||1,frame:0
    };
    for(const s of info.shots){
        const b=button('',()=>select(s,0,entry));
        b.className='shot';
        const thumb=document.createElement('span'),n=document.createElement('b');
        thumb.className='thumb';n.textContent=two(s.shot);
        thumb.append(n);
        const text=document.createElement('div'),label=document.createElement('strong'),time=document.createElement('time');
        label.textContent=title(s);time.textContent=Number((s.frames/info.fps).toFixed(2))+' s';
        text.append(label,time);b.append(thumb,text);
        b.classList.toggle('changed',!!info.edits[s.shot]);entry.rail.set(s.shot,b);
    }
    films.set(info.film,entry);
    const option=new Option(info.film,info.film);
    entry.option=option;$('cameraFilm').add(option);
    $('cameraFilm').hidden=films.size<2;
    if(home)queuePosters(entry);
    return entry;
}
const takeHistory=new Map();
function takeEntry(source,s,take,label){
    const edits=take.edit?{[s.shot]:structuredClone(take.edit)}:{};
    const saved=JSON.stringify(edits);
    // Timeline Undo may have restored an older camera for this same ID.
    let history=takeHistory.get(take.id);
    if(history?.saved!==saved)history={saved,undo:[],redo:[]};
    takeHistory.delete(take.id);
    takeHistory.set(take.id,history);
    if(takeHistory.size>24)takeHistory.delete(takeHistory.keys().next().value);
    const option=new Option('', 'take:'+take.id);
    const original=source.rail.get(s.shot),b=original.cloneNode(true);
    const canvas=b.querySelector('canvas');
    if(canvas)canvas.getContext('2d').drawImage(original.querySelector('canvas'),0,0);
    b.querySelector('time').textContent='Independent camera';
    const entry={...source,...history,take:{id:take.id,label},option,
        project:{...source.project,edits},rail:new Map([[s.shot,b]])};
    b.onclick=()=>select(s,0,entry);
    return entry;
}
function flushTake(){
    if(!active?.take||workspace==='sequence'||!dirty())return;
    if(invalid>=0)throw Error('Correct the camera aim before leaving this take.');
    sequence.setTake(active.take.id,edits[shot.shot]);
    active.saved=JSON.stringify(edits);
    takeHistory.get(active.take.id).saved=active.saved;
}
function activate(entry){
    if(active&&shot){active.selected=shot.shot;active.frame=frame}
    if(active?.take)active.option.remove();
    if(entry.take)$('cameraFilm').add(entry.option);
    active=entry;project=entry.project;edits=project.edits;
    cache.clear();bytes=0;loaded=-1;
    $('shots').replaceChildren(...entry.rail.values());
    $('cameraFilm').value=entry.option.value;
    $('cameraFilm').hidden=films.size<2&&!entry.take;
    $('cameraFilm').title=entry.take?'Independent camera · '+project.film:'Camera film · '+project.film;
    $('film').textContent=project.title||project.film;
    $('filename').textContent=entry.take?'the sequence, leaving the source camera unchanged':project.plan;
    $('save').lastChild.textContent=entry.take?'Save take':'Save path';
    $('save').title=entry.take?'Save this camera and the sequence (⌘ S)':'Save '+project.film+' camera path (⌘ S)';
    $('reset').lastChild.textContent=entry.take?'Reset take':'Reset shot';
    $('more').hidden=!!entry.take;
    $('shotCount').textContent=(entry.take?entry.take.label:project.shots.length)+'   ·   '+project.fps+' fps';
}
const getShotThumb=(film,n)=>films.get(film||home.project.film)?.rail.get(n)?.querySelector('.thumb');
function queuePosters(entry){
    posterQueue=posterQueue.then(()=>posters(entry)).catch(error=>console.warn('Film posters unavailable',error.message));
}
// Use an existing poster when available. Otherwise draw a small native
// scene sample, one shot at a time, even if the active camera has changed.
async function posters({project,rail,paths,prefix}){
    const tile=document.createElement('canvas');
    tile.width=192;tile.height=108;
    let renderer;
    const {signal}=posterRequests;
    for(const s of project.shots){
        if(signal.aborted)break;
        const thumb=rail.get(s.shot).querySelector('.thumb');
        try{
            const response=await fetch('api/'+prefix+'still/'+s.shot,{priority:'low',signal});
            if(response.status===200){
                const url=URL.createObjectURL(await response.blob());
                const image=new Image();image.alt='';
                image.onload=image.onerror=()=>URL.revokeObjectURL(url);
                image.src=url;thumb.prepend(image);continue;
            }
            renderer??=createPreview(tile);
            const path=paths.get(s.shot)||await request(prefix+'path/'+s.shot,{signal});
            paths.set(s.shot,path);
            const local=Math.floor(s.frames*.4);
            renderer.setGeometry(await request(prefix+'mesh/'+(s.first+local),{signal},true));
            renderer.draw(path[local]);
            const poster=tile.cloneNode();
            poster.getContext('2d').drawImage(tile,0,0);
            thumb.prepend(poster);
        }catch(error){if(!signal.aborted)console.warn('Shot poster unavailable',s.shot,error.message)}
    }
    renderer?.dispose();
}
async function select(next,at=0,entry=active){
    if(frozen())return;
    stop();end();document.body.classList.remove('railOpen');
    const token=++version;loading=true;
    $('loading').textContent='Loading geometry…';$('loading').hidden=false;
    if(shot)syncState();
    $('controls').inert=true;
    const {rail,paths,prefix}=entry;
    try{
        const data=paths.get(next.shot)||await request(prefix+'path/'+next.shot);
        if(token!==version)return;
        paths.set(next.shot,data);
        if(active!==entry){
            flushTake();
            activate(entry);
        }
        shot=next;base=data;frame=at;original=false;loaded=-1;loading=false;
        map.setMesh(null);
        // Internal cuts can switch coordinate systems within a single shot.
        cuts=new Set((project.cuts?.[shot.shot]||[]).filter(f=>Number.isInteger(f)&&f>0&&f<base.length));
        for(const [id,b] of rail){
            b.classList.toggle('active',id===shot.shot);
            if(id===shot.shot)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current');
        }
        rail.get(shot.shot).scrollIntoView({block:'nearest'});
        $('number').textContent=two(shot.shot);$('title').textContent=title(shot);
        $('timeline').setAttribute('aria-valuemax',base.length-1);
        recalculate();syncFrame();
        // Prefer the side elevation unless it conceals horizontal movement.
        const spread=i=>Math.max(...poses.map(p=>p[i]))-Math.min(...poses.map(p=>p[i]));
        const plane=spread(0)>2*Math.max(spread(1),spread(2))?'front':'side';
        document.querySelector('[data-plane='+plane+']').click();
    }catch(e){
        if(token!==version)return;
        loading=false;$('cameraFilm').value=active.option.value;
        $('loading').textContent=e.message;notify(e.message,true);
        if(shot){syncState();syncFrame();$('loading').hidden=true}
    }
}
function recalculate(){
    poses=bake(base,edits[shot.shot]);
    invalid=poses.findIndex(p=>!valid(p));
    active.rail.get(shot.shot).classList.toggle('changed',!!edits[shot.shot]);
    syncState();
}
function syncState(){
    const {undo,redo}=active;
    $('cameraFilm').disabled=loading||frozen()||rendering||invalid>=0;
    const changed=dirty()||!!active.take&&sequence.dirty();
    document.body.classList.toggle('editingTake',!!active.take&&workspace!=='sequence');
    const label=(changed?'• ':'')+(active.take?active.take.label+' · ':'')+project.film;
    if(active.option.text!==label)active.option.text=label;
    $('undo').disabled=!undo.length||loading||frozen();
    $('redo').disabled=!redo.length||loading||frozen();
    $('save').disabled=saving||invalid>=0||loading||frozen()||!!active.take&&!changed;
    $('render').disabled=$('more').disabled=rendering||invalid>=0||loading||readOnly();
    $('full').disabled=$('render').disabled||!!active.take;
    $('reset').disabled=!edits[shot.shot]||readOnly();
    $('compare').setAttribute('aria-pressed',original);$('badge').hidden=!original;
    $('compare').disabled=frozen();
    $('controls').inert=readOnly();
    $('shots').inert=frozen();
    $('director').inert=original||loading;
    for(const b of $('workspaces').children)b.disabled=loading||frozen()||rendering;
    $('directorTab').disabled||=invalid>=0;
    $('sequenceTab').disabled||=invalid>=0;
    $('backToCut').disabled=$('sequenceTab').disabled;
    $('status').classList.toggle('dirty',changed || invalid>=0);
    $('status').textContent=director?.reviewing?'Review proposal':frozen()?'Asking assistant…':invalid>=0?'Invalid aim at frame '+invalid:rendering?'Rendering locally…':saving?'Saving…':changed?'Unsaved edits':active.take?'Take saved':project.revision?'Path saved':'C++ path';
}
function syncFrame(){
    if(!base || loading)return;
    $('clock').textContent=clock(frame);
    $('frames').textContent='F '+frame+' / '+(base.length-1);
    $('timeline').setAttribute('aria-valuenow',frame);
    $('prev').disabled=!frame;$('next').disabled=frame===base.length-1;
    const keys=keyIndices();
    $('backKey').disabled=!frame;$('nextKey').disabled=frame===base.length-1;
    syncTiming(keys);
    $('keyCount').textContent=keys.length;
    const keyed=keys.includes(frame);
    $('key').innerHTML=svg(keyed?'delKey':'addKey')+(keyed?'Remove keyframe':'Add keyframe');
    const chips=keys.map(i=>{
        const b=button('F '+i,()=>seek(i));b.classList.toggle('active',i===frame);return b;
    });
    $('keylist').replaceChildren(...chips);
    const p=focus();
    numbers.forEach((el,i)=>{
        if(el!==document.activeElement) el.value=Number(p[i].toFixed(3));
    });
    for(const [i,slider] of [[6,$('lens')],[7,$('roll')]]){
        slider.value=p[i];slider.style.setProperty('--p',(slider.value-slider.min)/(slider.max-slider.min)*100+'%');
    }
    for(const b of $('lenses').children)b.classList.toggle('active',Number(b.textContent)===p[6]);
    director?.sync();drawTimeline();refreshMap();getMesh();
}
function refreshMap(){
    if(base)map.update({poses:displayed(),base:proposal?poses:base,keys:original?[]:keyIndices(),index:frame,original,readOnly:readOnly(),cuts});
}
function resize(){
    if(workspace==='sequence')return;
    const c=$('viewer'),scale=Math.min(2,window.devicePixelRatio||1);
    c.width=Math.round(c.clientWidth*scale);c.height=Math.round(c.clientHeight*scale);
    if(base){preview.draw(focus());map.draw();drawTimeline()}
}
// Keep only a bounded set of recent frames. Coalesce seeks while the native
// sampler works so dragging the scrubber never queues a film's worth of requests.
async function getMesh(){
    const owner=active,absolute=shot.first+frame;
    if(loaded===absolute){preview.draw(focus());return}
    if(cache.has(absolute)){
        const data=cache.get(absolute);
        cache.delete(absolute);cache.set(absolute,data);
        setMesh(data,absolute);return;
    }
    if(fetching)return;
    fetching=true;
    let failed=false;
    try{
        const data=await request(owner.prefix+'mesh/'+absolute,{},true);
        if(owner!==active)return;
        cache.set(absolute,data);bytes+=data.byteLength;
        while(bytes>112*1024*1024 && cache.size>1){
            const first=cache.keys().next().value;
            bytes-=cache.get(first).byteLength;cache.delete(first);
        }
        if(!loading && (shot.first+frame===absolute || (playing && absolute>=shot.first && absolute<shot.first+base.length))){
            setMesh(data,absolute);
        }
    }catch(e){
        if(owner!==active)return;
        failed=true;stop();notify(e.message,true);$('loading').textContent=e.message;$('loading').hidden=false;
    }
    finally{
        fetching=false;
        if(!failed && !loading && loaded!==shot.first+frame)getMesh();
    }
}
function setMesh(data,absolute){
    preview.setGeometry(data);loaded=absolute;preview.draw(displayed()[absolute-shot.first]);
    map.setMesh(data);refreshMap();$('loading').hidden=true;
}
function drawTimeline(){
    const {ctx:g,w,h}=surface($('timeline'));
    if(!w)return;
    const n=base.length, fps=project.fps;
    const x=i=>7+(w-14)*i/Math.max(1,n-1);
    const track=Math.max(12,h-31);
    g.fillStyle='#292e35';g.fillRect(7,25,w-14,track);
    g.fillStyle='#284852';g.fillRect(7,25,x(frame)-7,track);
    const stride=Math.max(1,Math.ceil(n/fps/(w/60)));
    g.font='10px Menlo, monospace';g.textBaseline='top';
    for(let i=0;i<n;i+=Math.max(1,Math.round(fps*stride/4))){
        const major=i%(stride*fps)===0;
        g.fillStyle='#57616c';g.fillRect(x(i),major?14:18,1,major?8:4);
        if(major && x(i)<w-26){g.fillStyle='#a5aebe';g.fillText(i/fps+'s',x(i),0)}
    }
    for(const i of cuts){g.fillStyle='#b5a57c';g.fillRect(x(i),25,1,track)}
    if(!original && !$('interval').hidden){
        const start=Number($('segment').dataset.start);
        const end=keyIndices().find(k=>k>start);
        g.fillStyle='#64d9ed99';g.fillRect(x(start),25,x(end)-x(start),2);
    }
    for(const i of keyIndices()){
        g.save();g.translate(x(i),25+track/2);g.rotate(Math.PI/4);
        g.fillStyle=i===frame?'#fff':'#64d9ed';g.fillRect(-4,-4,8,8);g.restore();
    }
    if(workspace==='director' && director?.range){
        const {start,end}=director.range;
        g.fillStyle='#c8b1ff';g.fillRect(x(start),h-4,Math.max(2,x(end)-x(start)),2);
        for(const i of director.locked){
            g.fillStyle='#f2b86f';g.fillRect(x(i)-2,25,4,track);
        }
    }
    const f=x(frame);g.fillStyle='#64d9ed';g.fillRect(f-1,14,2,h-14);
    g.beginPath();g.moveTo(f-5,12);g.lineTo(f+5,12);g.lineTo(f+5,18);g.lineTo(f,23);g.lineTo(f-5,18);g.fill();
}
function seek(f){if(!base||loading)return;stop();frame=clamp(f,0,base.length-1);syncFrame()}
function scrub(e){
    if(!base || loading)return;
    const length=$('timeline').clientWidth-14;
    const f=(e.offsetX-7)/length*(base.length-1);
    const near=e.offsetY>22?keyIndices().find(i=>Math.abs(i-f)*length/(base.length-1)<6):undefined;
    seek(near??Math.round(f));
}
$('timeline').onpointerdown=e=>{$('timeline').setPointerCapture(e.pointerId);scrub(e)};
$('timeline').onpointermove=e=>{if($('timeline').hasPointerCapture(e.pointerId))scrub(e)};
let animation;
function stop(){
    playing=false;cancelAnimationFrame(animation);
    $('play').innerHTML=svg('play');$('play').setAttribute('aria-label','Play');
}
function togglePlay(until=base?.length-1){
    if(loading||!base)return;
    if(playing){stop();return}
    if(frame===base.length-1)seek(0);
    const begin=performance.now(),from=frame;
    playing=true;$('play').innerHTML=svg('pause');$('play').setAttribute('aria-label','Pause');
    function step(now){
        if(!playing)return;
        const f=Math.min(until,from+Math.floor((now-begin)*project.fps/1000));
        if(frame!==f){frame=f;syncFrame()}
        if(frame>=until)stop();else animation=requestAnimationFrame(step);
    }
    animation=requestAnimationFrame(step);
}
$('play').onclick=()=>togglePlay();
$('prev').onclick=()=>seek(frame-1);$('next').onclick=()=>seek(frame+1);
$('backKey').onclick=()=>seek(keyIndices().reverse().find(i=>i<frame)??0);
$('nextKey').onclick=()=>seek(keyIndices().find(i=>i>frame)??base.length-1);

function snapshot(){return {shot,frame,edit:structuredClone(edits[shot.shot])}}
function begin(){
    stop();
    if(!pending && shot && !loading && !readOnly())pending=snapshot();
}
function end(){
    if(!pending)return;
    if(JSON.stringify(pending.edit)!==JSON.stringify(edits[pending.shot.shot])){
        const {undo,redo}=active;
        undo.push(pending);if(undo.length>150)undo.shift();redo.length=0;
    }
    pending=null;syncState();
}
function change(pose){
    if(loading || readOnly() || !shot)return;
    if(!valid(pose)){notify('Keep the camera away from its target and use a positive lens.',true);return}
    const n=shot.shot;
    const edit=edits[n]??={ease:$('ease').value,keys:{}};
    if(!Object.keys(edit.keys).length){
        const anchors=new Set([0,base.length-1]);
        // The operating insert cuts to two other sets. Protect each segment
        // from changes on the far side of a cut, including its last frame.
        for(const cut of cuts){anchors.add(cut-1);anchors.add(cut)}
        for(const i of anchors)edit.keys[i]=base[i].slice();
    }
    // Splitting a move keeps its chosen timing on both halves.
    if(edit.segments && !edit.keys[frame]){
        const keys=keyIndices(),start=keys.filter(i=>i<frame).at(-1);
        if(edit.segments[start] && frame<keys.at(-1))edit.segments[frame]=edit.segments[start];
    }
    edit.keys[frame]=pose.slice();
    recalculate();syncFrame();
}
function one(action){
    if(!shot||readOnly()||loading)return;
    begin();action();recalculate();syncFrame();end();
}
function toggleKey(){
    one(()=>{
        const edit=edits[shot.shot];
        if(!edit?.keys[frame])change(focus());
        else{
            delete edit.keys[frame];
            const remaining=keyIndices();
            if(edit.segments){
                delete edit.segments[frame];
                delete edit.segments[remaining.at(-1)];
                if(!Object.keys(edit.segments).length)delete edit.segments;
            }
            if(!remaining.length)delete edits[shot.shot];
        }
    });
}
async function restore(from,to){
    end();if(!from.length || loading)return;
    const item=from.pop(),id=item.shot.shot;
    to.push({...item,edit:structuredClone(edits[id])});
    if(item.edit)edits[id]=item.edit;else delete edits[id];
    await select(item.shot,item.frame);
}
$('undo').onclick=()=>restore(active.undo,active.redo);$('redo').onclick=()=>restore(active.redo,active.undo);
$('key').onclick=toggleKey;
$('reset').onclick=()=>{one(()=>delete edits[shot.shot]);map.fit()};
const timingStyles={
    smooth:['Smooth','Ease into and out of the move.'],
    gentle:['Gentle','Soften the start and finish while keeping some speed.'],
    linear:['Linear','Apply the camera adjustment at a steady rate.'],
    'ease-in':['Ease In','Start slowly and accelerate into the next key.'],
    'ease-out':['Ease Out','Start quickly and slow to a stop at the next key.'],
    smoother:['Smoother','Linger at both ends with more speed in the middle.']
};
function setupTiming(legacy){
    $('segment').add(new Option('Use shot',''));
    for(const [id,[label]] of Object.entries(timingStyles)){
        if(legacy && !['smooth','linear'].includes(id))continue;
        for(const el of [$('ease'),$('segment')])el.add(new Option(label,id));
    }
}
function drawCurve(el,name){
    if(el.dataset.curve===name)return;
    const points=Array.from({length:31},(_,i)=>[1+i,18-16*curve(name,i/30)]);
    el.setAttribute('d','M'+points.join(' L'));
    el.dataset.curve=name;
}
function syncTiming(keys){
    const edit=currentEdit(),style=edit?.ease||'smooth';
    $('ease').value=style;
    drawCurve($('shotCurve'),style);
    // At a key, edit the outgoing move. The last key shows the incoming one.
    let i=keys.findIndex(k=>k>frame);
    if(i<0 && frame===keys.at(-1))i=keys.length-1;
    const range=i>0 && 'layout' in home.project && keys[i]-keys[i-1]>1;
    $('interval').hidden=!range;
    let active=style;
    if(range){
        const start=keys[i-1],override=edit.segments?.[start];
        $('spanFrames').textContent='F '+start+' → '+keys[i];
        $('segment').dataset.start=start;
        $('segment').value=override||'';
        $('segment').classList.toggle('override',!!override);
        active=override||style;
        drawCurve($('segmentCurve'),active);
    }
    $('curveHint').textContent=timingStyles[active][1];
}
$('segment').onchange=()=>one(()=>{
    const edit=edits[shot.shot],start=$('segment').dataset.start;
    if(!edit || $('interval').hidden)return;
    const segments=edit.segments??={};
    if($('segment').value)segments[start]=$('segment').value;
    else delete segments[start];
    if(!Object.keys(segments).length)delete edit.segments;
});
$('ease').onchange=()=>one(()=>{
    const e=edits[shot.shot]??={keys:{},ease:'smooth'};
    e.ease=$('ease').value;
});
$('compare').onclick=()=>{
    if(!base || loading)return;
    if(frozen())return;
    end();original=!original;syncState();syncFrame();map.fit();
};
$('grid').onclick=()=>{$('thirds').hidden=!$('thirds').hidden;$('grid').setAttribute('aria-pressed',!$('thirds').hidden)};
$('expand').onclick=()=>document.body.classList.toggle('wide');
$('fit').onclick=map.fit;
for(const b of $('planes').children)b.onclick=()=>{
    for(const el of b.parentNode.children)el.classList.toggle('active',el===b);
    map.setPlane(b.dataset.plane);
};
let badgeTimer;
const modeKeys=new Map();
for(const b of $('modes').children){
    modeKeys.set(b.getAttribute('aria-keyshortcuts').toLowerCase(),b);
    b.onclick=()=>{
        if(readOnly()||drag)return;
        mode=b.dataset.mode;
        for(const el of $('modes').children){
            el.classList.toggle('active',el===b);
            el.setAttribute('aria-pressed',el===b);
        }
        $('hint').textContent='Drag the preview to '+mode+'. Scroll to dolly.';
        viewer.dataset.mode=mode;
        clearTimeout(badgeTimer);
        $('modeBadge').textContent=mode[0].toUpperCase()+mode.slice(1);
        $('modeBadge').hidden=false;
        badgeTimer=setTimeout(()=>$('modeBadge').hidden=true,900);
    };
}

function setChannel(i,value){
    if(!Number.isFinite(value))return;
    const pose=focus().slice();pose[i]=value;change(pose);
}
function numeric(i,field){
    field.onchange=()=>{one(()=>setChannel(i,field.valueAsNumber));field.value=Number(focus()[i].toFixed(3))};
    field.onkeydown=e=>{if(e.key==='Enter')field.blur()};
    return field;
}
const numbers=[];
for(let i=0;i<6;i++){
    const box=document.createElement('label'),label=document.createElement('small'),field=document.createElement('input');
    const name='XYZ'[i%3];label.textContent=name;label.title='Drag to adjust '+name;
    box.className='field';field.type='number';field.step='.01';
    field.setAttribute('aria-label',(i<3?'Position ':'Target ')+name);
    box.append(label,field);$(i<3?'eye':'target').append(box);
    numbers.push(numeric(i,field));
    let anchor;
    label.onpointerdown=e=>{
        e.preventDefault();begin();anchor={x:e.clientX,value:focus()[i]};
        label.setPointerCapture(e.pointerId);
    };
    label.onpointermove=e=>{if(anchor)setChannel(i,anchor.value+(e.clientX-anchor.x)*(e.shiftKey?.1:.01))};
    label.onlostpointercapture=()=>{anchor=null;end()};
}
numbers.push(numeric(6,$('mm')),numeric(7,$('deg')));
for(const [i,slider] of [[6,$('lens')],[7,$('roll')]]){
    slider.oninput=()=>{begin();setChannel(i,slider.valueAsNumber)};
    slider.onchange=slider.onpointercancel=slider.onblur=end;
}
for(const b of $('lenses').children)b.onclick=()=>one(()=>setChannel(6,Number(b.textContent)));

// Move in the camera's own coordinate frame, including the current roll.
function move(p,type,dx,dy){
    const point=p.slice(3,6),d=point.map((v,i)=>p[i]-v);
    const len=Math.hypot(...d),r=Math.hypot(d[0],d[2]);
    const out=p.slice();
    if(type==='orbit'){
        const yaw=Math.atan2(d[0],d[2])-dx*Math.PI*2;
        const pitch=clamp(Math.asin(d[1]/len)+dy*Math.PI,-1.564,1.564);
        out[0]=point[0]+len*Math.sin(yaw)*Math.cos(pitch);
        out[1]=point[1]+len*Math.sin(pitch);
        out[2]=point[2]+len*Math.cos(yaw)*Math.cos(pitch);
    }else if(type==='pan'){
        const roll=p[7]*Math.PI/180,c=Math.cos(roll),s=Math.sin(roll);
        const right=[d[2]/r,0,-d[0]/r],up=[-d[0]*d[1]/(r*len),r/len,-d[2]*d[1]/(r*len)];
        for(let i=0;i<3;i++){
            const delta=len/p[6]*(-36*dx*(right[i]*c+up[i]*s)+20.25*dy*(up[i]*c-right[i]*s));
            out[i]+=delta;out[i+3]+=delta;
        }
    }else{
        const scale=Math.exp(clamp(dy*2.4,-5,5));
        for(let i=0;i<3;i++)out[i]=point[i]+d[i]*scale;
    }
    change(out);
}
const viewer=$('viewer');
let drag;
viewer.onpointerdown=e=>{
    if(!shot || loading || readOnly() || e.button!==0)return;
    begin();drag={pose:focus(),x:e.clientX,y:e.clientY,mode:e.shiftKey?'pan':mode};
    viewer.setPointerCapture(e.pointerId);
};
viewer.onpointermove=e=>{
    if(drag)move(drag.pose,drag.mode,(e.clientX-drag.x)/viewer.clientWidth,(e.clientY-drag.y)/viewer.clientHeight);
};
viewer.onlostpointercapture=()=>{drag=null;end()};
viewer.onwheel=e=>{
    if(!shot || loading || readOnly() || drag)return;
    e.preventDefault();begin();move(focus(),'dolly',0,e.deltaY*.00065);
    clearTimeout(lastWheel);lastWheel=setTimeout(end,180);
};

async function save(){
    if(frozen()||saving || !shot || loading || invalid>=0)return;
    end();saving=true;syncState();
    const owner=active,snapshot=JSON.stringify(edits);
    try{
        if(owner.take){
            flushTake();
            await sequence.save();
            return;
        }
        const reply=await cameraPost('save',{edits,revision:project.revision});
        owner.saved=snapshot;owner.project.revision=reply.revision;
        owner.option.text=(dirty(owner)?'• ':'')+owner.project.film;
        notify('Saved '+owner.project.plan);
    }catch(e){notify(e.message,true)}
    finally{saving=false;syncState();if(workspace==='sequence')sequence.open()}
}
async function render(full){
    if(rendering || !shot || invalid>=0 || loading || readOnly() || full&&active.take)return;
    stop();end();rendering=true;syncState();
    $('render').textContent='Rendering…';
    try{
        const result=await cameraPost('render',{edits,shot:full?null:shot.shot});
        showResult(result);
    }catch(e){notify(e.message,true)}
    finally{rendering=false;$('render').innerHTML=svg('film')+'Render shot';syncState()}
}
function showResult(result){
    $('file').href=result.url;$('file').textContent=result.path;
    $('result').querySelector('h1').textContent=workspace==='sequence'?'Sequence export':'Local camera take';
    const video=$('result').querySelector('video');video.src=result.url;
    $('result').showModal();$('result').onclose=()=>video.pause();
}
$('save').onclick=save;$('render').onclick=()=>render(false);$('full').onclick=()=>render(true);
document.addEventListener('click',e=>{
    $('options').hidden=!$('more').contains(e.target) || !$('options').hidden;
    $('more').setAttribute('aria-expanded',!$('options').hidden);
});
$('menu').onclick=()=>{document.body.classList.remove('wide');document.body.classList.toggle('railOpen')};
$('closeRail').onclick=()=>document.body.classList.remove('railOpen');
$('help').onclick=()=>{stop();$('tips').showModal()};
window.onbeforeunload=e=>{if(!projects?.leaving()&&(unsaved()||frozen()||sequence?.dirty()||projects?.dirty())){e.preventDefault();e.returnValue=true}};
window.addEventListener('keydown',e=>{
    if(workspace==='sequence'||e.defaultPrevented||e.isComposing||e.altKey||document.querySelector('dialog[open]')||!base||loading)return;
    const key=e.key.toLowerCase();
    if((e.metaKey||e.ctrlKey) && key==='s'){e.preventDefault();document.activeElement.blur();save();return}
    if(e.target.matches('input,select,textarea')||e.target.isContentEditable)return;
    if(e.metaKey||e.ctrlKey){
        if(key==='z'){e.preventDefault();$(e.shiftKey?'redo':'undo').click()}
        return;
    }
    if(key==='c' && director?.reviewing){e.preventDefault();director.toggle();return}
    if(modeKeys.has(key)){
        if(!e.repeat && !readOnly() && !drag){e.preventDefault();modeKeys.get(key).click()}
        return;
    }
    if(key==='escape'){
        document.body.classList.remove('wide','railOpen');$('options').hidden=true;
        if(original)$('compare').click();
    }
    const action={' ':'play',arrowleft:'prev',arrowright:'next',g:'grid',c:'compare',f:'expand',k:'key'}[key];
    if(action){e.preventDefault();$(action).click()}
});

$('cameraFilm').onchange=()=>{
    const entry=films.get($('cameraFilm').value);
    if(!entry)return;
    select(entry.project.shots[entry.selected-1],entry.frame,entry);
};
function editCamera(target){switchWorkspace('camera',target)}
$('backToCut').onclick=()=>switchWorkspace('sequence');
function switchWorkspace(next,target){
    if(next===workspace||frozen()||loading||!shot)return;
    stop();end();
    let view;
    if(workspace==='sequence'){
        // Camera and Co-Director tabs also honor a selected duplicate. Never
        // reopen the detached editor for a deleted, locked or reverted take.
        target??=sequence.cameraTarget();
        if(target?.blocked)return notify(target.blocked,true);
        if(target){
            const source=films.get(target.film),s=source?.project.shots[target.shot-1];
            if(!s||s.shot!==target.shot)return notify('Choose a live C++ shot first.',true);
            const entry=target.take?takeEntry(source,s,target.take,target.label):source;
            view=[s,clamp(target.at,0,s.frames-1),entry];
            $('backToCut').hidden=false;
        }else if(active.take){
            view=[shot,frame,films.get(project.film)];
            notify('Opened the source camera. Select an unlocked live clip to edit its take.');
        }
        sequence.close();
    }
    if(next==='sequence'){
        try{flushTake()}catch(e){notify(e.message,true);return}
    }
    workspace=next;original=false;
    const cutting=next==='sequence',directing=next==='director';
    const banner=cutting?home.project:project;
    $('film').textContent=(cutting&&banner.workspace?.name)||banner.title||banner.film;
    document.body.classList.remove('wide','railOpen');
    document.body.classList.toggle('cutting',cutting);
    document.body.classList.toggle('directing',directing);
    for(const b of $('workspaces').children){
        b.classList.toggle('active',b.id===next+'Tab');
        b.setAttribute('aria-pressed',b.id===next+'Tab');
    }
    $('director').hidden=!directing;
    $('controls').hidden=directing;
    $('panelTitle').textContent=directing?'AI Co-Director':'Camera';
    $('reset').hidden=directing;
    document.querySelector('main').hidden=cutting;
    $('studioActions').hidden=cutting;
    $('cutRoom').hidden=!cutting;
    syncState();
    if(cutting)sequence.open();
    else if(view)select(...view).then(resize);
    else{syncFrame();resize()}
}
async function setupWorkspaces(){
    for(const name of ['director','sequence','edit_chat','projects','help']){
        const css=document.createElement('link');
        css.rel='stylesheet';css.href=name+'.css';document.head.append(css);
    }
    const [{setupDirector},{setupSequence}]=await Promise.all([import('./director.mjs'),import('./sequence.mjs')]);
    sequence=await setupSequence({
        root:$('cutRoom'),project,request,post,notify,showResult,registerFilm,editCamera,getShotThumb,
        getEdits:()=>home.project.edits,pathDirty:film=>dirty(films.get(film)),
        getLinkedEdits:()=>Object.fromEntries([...films].filter(([,f])=>f!==home).map(([id,f])=>[id,f.project.edits]))
    });
    director=setupDirector({
        project,post:cameraPost,notify,seek,stop,
        context:()=>({film:project.film,take:active.take?.id,id:shot.shot,frame,pose:focus(),poses,base,edit:edits[shot.shot]}),
        redraw:()=>{syncState();director?.sync();drawTimeline()},
        play:(start,end)=>{seek(start);if(start<end)togglePlay(end)},
        review:take=>{proposal=take;syncState();syncFrame();map.fit()},
        apply:edit=>{one(()=>{edits[shot.shot]=edit});map.fit()}
    });
    for(const tab of $('workspaces').children){
        tab.onclick=()=>switchWorkspace(tab.id.slice(0,-3));
    }
    $('workspaces').hidden=false;
    if(project.projects){
        const [{setupProjects},{setupHelp}]=await Promise.all([import('./projects.mjs'),import('./help.mjs')]);
        for(const info of project.workspaceFilms)registerFilm(info);
        projects=setupProjects({
            book:project.workspace,films,request,post,notify,sequence,
            pause:()=>{stop();end();sequence.stop()},
            busy:()=>frozen()||loading||saving||rendering||invalid>=0||sequence.busy(),
            changed:()=>unsaved()||sequence.dirty(),
            flush:flushTake,refresh:()=>{syncState();if(workspace==='sequence')sequence.open()},
            beforeLeave:()=>posterRequests.abort(),mode:()=>active.take?'sequence':workspace
        });
        $('helpOpen').hidden=false;
        $('helpOpen').addEventListener('click',()=>{stop();sequence.stop()});
        setupHelp();
    }
}
async function init(){
    try{
        preview=createPreview(viewer);
        home=registerFilm(await request('project'));
        activate(home);
        document.title=project.film+' · Camera Studio';
        const legacy=!('layout' in project);
        setupTiming(legacy);
        if(legacy)notify('Reopen Camera Studio.command to enable panel layouts and new timing curves.',true);
        else{
            const {setupLayout}=await import('./layout.js');
            setupLayout(project.layout,layout=>post('layout',{layout}),notify);
        }
        if(project.providers && project.multitrack){
            try{
                await setupWorkspaces();
                if(!project.library)notify('Reopen Camera Studio.command to link shots from other C++ films.',true);
            }
            catch(error){notify('Could not start the additional workspaces. '+error.message,true)}
        }else if(!legacy)notify('Reopen Camera Studio.command to use Co-Director and Sequence.',true);
        const observer=new ResizeObserver(resize);
        for(const el of [viewer,$('timeline'),$('map')])observer.observe(el);
        await select(project.shots[project.selected-1]);
        queuePosters(home);
        function route(){
            if(!sequence)return;
            if(['#sequence','#tutorial'].includes(location.hash))switchWorkspace('sequence');
            if(location.hash==='#tutorial'&&projects&&!document.querySelector('dialog[open]')){
                $('helpOpen').click();$('helpRestart').click();
                history.replaceState(null,'','#sequence');
            }
        }
        window.addEventListener('hashchange',route);route();
    }catch(e){
        $('loading').textContent=e.message;$('title').textContent='Unable to open preview';
    }
}
init();
