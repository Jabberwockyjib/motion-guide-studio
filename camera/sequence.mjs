// Sequence frames are zero based. A clip includes its start and excludes its end.
// The inspector shows the last visible frame so a user can set Out on a picture.
import {bake} from './path.mjs';

const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const length=c=>c.end-c.start;
export const duration=clips=>clips.reduce((n,c)=>n+length(c),0);

export function locate(clips,frame){
    let at=0;
    if(!Number.isInteger(frame)||frame<0)return null;
    for(const [index,clip] of clips.entries()){
        if(frame<at+length(clip))return {index,clip,at,source:clip.start+frame-at};
        at+=length(clip);
    }
    return null;
}

export function splitAt(clips,frame){
    const hit=locate(clips,frame);
    if(!hit||hit.at===frame)return clips;
    const {index,clip,source}=hit;
    return [...clips.slice(0,index),{...clip,end:source},{...clip,start:source},...clips.slice(index+1)];
}

export function trim(clip,edge,value,frames){
    if(!Number.isInteger(value))return clip;
    return edge==='start'?{...clip,start:clamp(value,0,clip.end-1)}
                         :{...clip,end:clamp(value,clip.start+1,frames)};
}

export function reorder(clips,from,to){
    if(!clips[from]||!clips[to]||from===to)return clips;
    const result=clips.slice();
    result.splice(to,0,...result.splice(from,1));
    return result;
}

// Maintain a minimum hit area even for single-frame clips in a long edit.
// Ruler, pointer scrubbing and playhead all use the same piecewise frame scale.
export function measure(clips,width){
    const scale=width/Math.max(1,duration(clips));
    let left=0,at=0;
    return clips.map(clip=>{
        const count=length(clip),w=Math.max(48,count*scale);
        const cell={left,at,count,w,px:w/count};
        left+=w;at+=count;
        return cell;
    });
}
export function frameAt(cells,x){
    const cell=cells.find(c=>x<c.left+c.w)||cells.at(-1);
    return cell?cell.at+clamp(Math.floor((x-cell.left)/cell.px),0,cell.count-1):0;
}

const icons={
    add:'M5 12h14M12 5v14', import:'M12 16V3m-5 5 5-5 5 5M4 14v6h16v-6',
    play:'M6 3v18l15-9Z',pause:'M6 4h4v16H6zM14 4h4v16h-4z',
    back:'M5 5v14M19 5 8 12l11 7Z',next:'M19 5v14M5 5l11 7-11 7Z',
    left:'M20 12H4m7-7-7 7 7 7',right:'M4 12h16m-7-7 7 7-7 7',
    undo:'M9 5 4 10l5 5M4 10h11a5 5 0 0 1 0 10h-3',redo:'M15 5l5 5-5 5m5-5H9a5 5 0 0 0 0 10h3',
    split:'M9 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM9 18a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM8 8l13 12M8 16 21 4',
    copy:'M3 4h12v12H3ZM9 16v5h12V9h-6',delete:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
    save:'M4 3h13l4 4v14H3V3ZM8 3v6h8V3M7 21v-8h10v8',
    film:'M3 4h18v16H3ZM7 4v16M17 4v16M3 9h4m-4 6h4M17 9h4m-4 6h4',
    zoomIn:'M17 17l5 5M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M6 10h8m-4-4v8',
    zoomOut:'M17 17l5 5M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M6 10h8'
};
const icon=id=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[id]+'"/></svg>';
function control(id,symbol,label,show=false){
    const caption=show?'<span>'+label+'</span>':'';
    return '<button type="button" id="seq'+id+'" title="'+label+'" aria-label="'+label+'">'+icon(symbol)+caption+'</button>';
}

const template=`
<section class="seq-bin">
  <div class="seq-bar"><h2>Sources</h2><span class="grow"></span>${control('Import','import','Import',true)}
  <input id="seqFile" type="file" accept=".mov,.mp4,.m4v,.webm" multiple hidden></div>
  <div id="seqSources"></div>
  <div class="seq-bar"><button id="seqAll" class="outlined">${icon('add')}Add all shots</button></div>
</section>
<section class="seq-monitor">
  <div class="seq-bar"><small id="seqMode"></small><h2 id="seqTitle"></h2><span class="grow"></span>
      <button id="seqReturn">Back to timeline</button><small id="seqSourceFrame"></small></div>
  <div class="seq-screen">
    <canvas id="seqCanvas" aria-label="Sequence preview"></canvas>
    <video id="seqVideo" playsinline muted hidden></video>
    <p id="seqMessage">Loading sequence…</p>
  </div>
  <input type="range" value="0" min="0" max="0" id="seqSeek" aria-label="Preview frame">
  <div class="seq-bar seq-transport"><time id="seqTime"></time><span class="grow"></span>
      ${control('Prev','back','Previous clip')}${control('Play','play','Play')}${control('Next','next','Next clip')}
      <span class="grow"></span><time id="seqTotal"></time></div>
</section>
<section class="seq-inspect">
  <div class="seq-bar"><h2 id="seqInspect">Source range</h2><span class="grow"></span><button id="seqReset">Full length</button></div>
  <div class="seq-info">
    <strong id="seqName"></strong><small id="seqLength"></small>
    <div class="seq-trims">
      <label for="seqIn">In</label><input type="number" min="0" step="1" id="seqIn">
      <button id="seqMarkIn" title="Set In at playhead (I)">Set In</button>
      <label for="seqOut">Out</label><input type="number" min="0" step="1" id="seqOut">
      <button id="seqMarkOut" title="Set Out at playhead (O)">Set Out</button>
    </div>
    <button id="seqAdd" class="outlined">${icon('add')}Add to timeline</button>
    <p id="seqHint"></p>
  </div>
</section>
<section class="seq-edit">
  <div class="seq-bar seq-actions">
    <h2>Timeline</h2><small id="seqStats"></small><span class="grow"></span>
    <span id="seqStatus" role="status"></span>${control('Save','save','Save sequence',true)}
    ${control('Render','film','Render sequence',true)}
  </div>
  <div class="seq-bar seq-tools">
    ${control('Undo','undo','Undo')}${control('Redo','redo','Redo')}<i></i>
    ${control('Split','split','Split',true)}${control('Copy','copy','Duplicate',true)}${control('Delete','delete','Delete',true)}
    <i></i>${control('Left','left','Move left')}${control('Right','right','Move right')}<span class="grow"></span>
    ${control('OutZoom','zoomOut','Zoom out')}${control('InZoom','zoomIn','Zoom in')}
  </div>
  <div id="seqScroll">
    <div id="seqTrack" tabindex="0" role="slider" aria-label="Sequence frame" aria-valuemin="0">
      <div id="seqRuler"></div><div id="seqClips"></div><div id="seqHead"></div><div id="seqDrop" hidden></div>
    </div>
    <button id="seqEmpty">${icon('add')}Add the selected source to begin</button>
  </div>
</section>`;

const pad=n=>String(n).padStart(2,'0');
const keyOf=clip=>clip.shot??clip.media;
const fullRange=src=>({...src.shot?{shot:src.shot}:{media:src.id},start:0,end:src.frames});

export function setupSequence({root,project,request,post,notify,getEdits,showResult}){
    root.innerHTML=template;
    const $=name=>root.querySelector('#seq'+name);
    const fps=project.fps,canvas=$('Canvas'),video=$('Video');
    const clock=f=>[Math.floor(f/60/fps),Math.floor(f/fps)%60,f%fps].map(pad).join(':');
    let active=false,ready=false,opening=false,saving=false,rendering=false,warning='',revision='',saved='[]';
    let clips=[],frame=0,watch=null,sourceFrame=0,cells=[],zoom=1,gesture,animation;
    const sources=new Map(),marks=new Map(),undo=[],redo=[],poses=new Map(),meshes=new Map();
    const dirty=()=>JSON.stringify(clips)!==saved;
    const snapshot=()=>({clips,frame});
    const current=()=>watch!==null?{index:-1,source:sourceFrame,clip:marks.get(watch)}:locate(clips,frame);
    const source=clip=>sources.get(keyOf(clip));
    const report=e=>notify(e.message||'The sequence operation failed.',true);
    const message=text=>{$('Message').textContent=text;$('Message').hidden=!text};

    // Only one geometry request is active. While scrubbing, the newest request
    // supersedes earlier ones. A frame may be skipped in playback, never on export.
    let pending,busy=false,renderer,memory=0,epoch=0;
    async function sample(){
        if(busy)return;
        busy=true;
        while(pending && active){
            const {shot,local,version}=pending;pending=null;
            try{
                if(!renderer){
                    const {createPreview}=await import('./preview.js');
                    renderer=createPreview(canvas);
                }
                if(!poses.has(shot)){
                    const path=await request('path/'+shot);
                    if(!active || version!==epoch)continue;
                    poses.set(shot,bake(path,getEdits()[shot]));
                }
                const absolute=sources.get(shot).first+local;
                let mesh=meshes.get(absolute);
                if(!mesh){
                    mesh=await request('mesh/'+absolute,{},true);
                    if(!active || version!==epoch)continue;
                    meshes.set(absolute,mesh);memory+=mesh.byteLength;
                    while(memory>64*1024*1024 && meshes.size>1){
                        const oldest=meshes.keys().next().value;
                        memory-=meshes.get(oldest).byteLength;meshes.delete(oldest);
                    }
                }
                if(!active || version!==epoch || current()?.clip.shot!==shot || (pending&&!animation))continue;
                renderer.setGeometry(mesh);
                if(!renderer.draw(poses.get(shot)[local]))throw Error('Check the camera aim in the shot editor.');
                message('');
            }catch(e){
                if(active && version===epoch && current()?.clip.shot===shot){stop();message(e.message)}
            }
        }
        busy=false;
    }
    function syncVideo(){
        const hit=current();
        if(!active || !hit?.clip.media || !video.readyState)return;
        const seconds=(hit.source+.25)/fps;
        if(!animation || (!video.seeking&&Math.abs(video.currentTime-seconds)>.1))video.currentTime=seconds;
        if(animation && video.paused)video.play().catch(()=>{});
    }
    video.onloadedmetadata=syncVideo;
    video.onerror=()=>{if(active&&!video.hidden){stop();message('Cannot preview this video in this browser.')}};
    function preview({clip,source:local}){
        video.hidden=!clip.media;canvas.hidden=!clip.shot;
        if(clip.media){
            pending=null;
            if(video.dataset.id!==clip.media){
                video.dataset.id=clip.media;video.src='/media/'+clip.media;
            }
            message('');syncVideo();
        }else{
            video.pause();
            const scale=Math.min(window.devicePixelRatio||1,2);
            const w=Math.round(canvas.clientWidth*scale),h=Math.round(canvas.clientHeight*scale);
            if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
            pending={shot:clip.shot,local,version:epoch};sample();
        }
    }
    function poster(src,holder){
        const thumb=document.createElement('canvas');
        thumb.width=144;thumb.height=81;
        const draw=image=>{
            if(!image)return;
            try{thumb.getContext('2d').drawImage(image,0,0,144,81);holder.replaceChildren(thumb)}
            catch{/* use the film icon until the image has loaded */}
        };
        holder.innerHTML=icon('film');
        if(src.shot){
            const cell=document.querySelectorAll('#shots .thumb')[src.shot-1];
            const read=()=>{
                const img=cell?.querySelector('canvas,img');
                if(img?.complete===false)img.addEventListener('load',()=>draw(img),{once:true});
                else draw(img);
                return !!img;
            };
            if(cell&&!read()){
                const observer=new MutationObserver(()=>{if(read())observer.disconnect()});
                observer.observe(cell,{childList:true});
            }
        }else{
            const movie=document.createElement('video');
            movie.muted=true;movie.playsInline=true;movie.preload='metadata';
            movie.onloadedmetadata=()=>{movie.currentTime=.25/fps};
            movie.onseeked=()=>{draw(movie);movie.removeAttribute('src');movie.load()};
            movie.src='/media/'+src.id;
        }
    }
    function addSource(src){
        const key=src.shot??src.id;
        if(sources.has(key))return;
        sources.set(key,src);marks.set(key,fullRange(src));
        const row=document.createElement('div');row.className='seq-source';
        row.innerHTML='<button class="seq-pick"><span></span><div><strong></strong><small></small></div></button><button class="seq-plus">'+icon('add')+'</button>';
        const pick=row.firstElementChild,plus=row.lastElementChild;
        poster(src,pick.firstElementChild);
        pick.querySelector('strong').textContent=src.name;
        pick.querySelector('small').textContent=(src.shot?'Shot '+pad(src.shot):'Video')+' · '+clock(src.frames);
        pick.title='Preview '+src.name;
        pick.onclick=()=>choose(key);
        plus.title='Add '+src.name+' to timeline';plus.setAttribute('aria-label',plus.title);
        plus.onclick=()=>append([marks.get(key)]);
        src.row=row;$('Sources').append(row);
    }
    function choose(key){
        stop();watch=key;sourceFrame=marks.get(key).start;sync();
    }
    function status(){
        $('Status').textContent=warning?'Read only':saving?'Saving…':dirty()?'Unsaved':revision?'Saved':'';
        $('Status').classList.toggle('dirty',dirty()||!!warning);
        $('Save').disabled=!ready || saving || !!warning || !dirty();
        $('Render').disabled=!ready || !clips.length || rendering;
        $('Render').querySelector('span').textContent=rendering?'Rendering…':'Render sequence';
        $('Undo').disabled=!undo.length;
        $('Redo').disabled=!redo.length;
    }

    function drawTrack(){
        const area=$('Scroll'),total=duration(clips);
        cells=measure(clips,Math.max(1,area.clientWidth-24)*zoom);
        const width=cells.length?cells.at(-1).left+cells.at(-1).w:0;
        $('Track').style.width=width+'px';
        $('Track').hidden=!total;$('Empty').hidden=!!total;
        $('Track').setAttribute('aria-valuemax',Math.max(0,total-1));
        $('Stats').textContent=clips.length+(clips.length===1?' clip':' clips')+' · '+clock(total)+' · '+fps+' fps';
        $('InZoom').disabled=!total||zoom>=16;$('OutZoom').disabled=!total||zoom<=1;
        const ticks=[],blocks=[];
        let last=-100;
        for(const [i,{w,left,at,count,px}] of cells.entries()){
            const step=Math.max(1,Math.ceil(78/(fps*px)))*fps;
            for(let k=at;k<at+count;k+=step){
                const x=left+(k-at)*px;
                if(x-last<72 || x+59>width)continue;
                const tick=document.createElement('span');
                tick.style.left=x+'px';tick.textContent=clock(k);
                ticks.push(tick);last=x;
            }
            const clip=clips[i],src=source(clip),block=document.createElement('div');
            block.className='seq-clip';block.dataset.index=i;block.style.width=w+'px';
            block.classList.toggle('seq-movie',!!clip.media);
            block.title=src.name+' · F '+clip.start+'–'+(clip.end-1);
            block.innerHTML='<i data-edge="start" title="Trim In"></i><div><strong></strong><small></small></div><i data-edge="end" title="Trim Out"></i>';
            block.querySelector('strong').textContent=pad(i+1)+'  '+src.name;
            block.querySelector('small').textContent=clock(count);
            const image=src.row.querySelector('canvas');
            if(image && w>=172){
                const copy=image.cloneNode();copy.getContext('2d').drawImage(image,0,0);
                block.children[1].before(copy);
            }
            blocks.push(block);
        }
        $('Ruler').replaceChildren(...ticks);
        $('Clips').replaceChildren(...blocks);
        status();sync();
    }
    let inspected,highlight;
    function sync(){
        if(!active||!ready)return;
        const hit=current(),{clip,index,source:local}=hit,src=source(clip);
        const browsing=watch!==null,pos=browsing?local:frame,total=browsing?src.frames:duration(clips);
        if(inspected!==clip||highlight!==index){
            inspected=clip;highlight=index;
            for(const [key,s] of sources)s.row.classList.toggle('active',key===keyOf(clip));
            $('Mode').textContent=browsing?'Source':'Program';
            $('Title').textContent=src.name;
            $('Return').hidden=!browsing||!clips.length;
            $('Inspect').textContent=browsing?'Source range':'Clip '+pad(index+1);
            $('Name').textContent=src.name;
            $('Add').hidden=!browsing;
            $('Hint').textContent=browsing?'Mark the first and last frames, then add the range to your cut.':'Drag the clip to move it. Drag either edge to trim. Other clips follow automatically.';
            $('Length').textContent=clock(length(clip))+' · '+length(clip)+' frames';
            $('In').value=clip.start;$('In').max=clip.end-1;
            $('Out').value=clip.end-1;$('Out').min=clip.start;$('Out').max=src.frames-1;
            $('Reset').disabled=clip.start===0&&clip.end===src.frames;
            $('Copy').disabled=$('Delete').disabled=browsing;
            $('Left').disabled=browsing||index===0;
            $('Right').disabled=browsing||index===clips.length-1;
            $('Prev').disabled=browsing||index===0;
            $('Next').disabled=browsing||index===clips.length-1;
        }
        for(const block of $('Clips').children)block.classList.toggle('selected',Number(block.dataset.index)===index);
        $('Seek').max=total-1;$('Seek').value=pos;
        $('Seek').style.setProperty('--p',pos*100/Math.max(1,total-1)+'%');
        $('Split').disabled=browsing||hit.at===pos;
        $('Time').textContent=clock(pos);$('Total').textContent=clock(total);
        $('SourceFrame').textContent='F '+local+' / '+(src.frames-1);
        $('Head').hidden=browsing;
        if(!browsing){
            const cell=cells[index],x=cell.left+(frame-cell.at)*cell.px;
            $('Track').setAttribute('aria-valuenow',frame);
            $('Head').style.left=x+'px';
            const area=$('Scroll');
            if(!gesture && (x<area.scrollLeft||x+24>area.scrollLeft+area.clientWidth))area.scrollLeft=x-area.clientWidth*.3;
        }
        preview(hit);
    }

    function stop(){
        cancelAnimationFrame(animation);animation=null;video.pause();
        $('Play').innerHTML=icon('play');$('Play').title='Play';$('Play').setAttribute('aria-label','Play');
    }
    function play(){
        if(animation){stop();sync();return}
        const browsing=watch!==null,range=current().clip;
        const end=browsing?range.end:duration(clips);
        if(browsing && (sourceFrame>=end-1 || sourceFrame<range.start))sourceFrame=range.start;
        if(!browsing && frame>=end-1)frame=0;
        const start=browsing?sourceFrame:frame,begin=performance.now();
        $('Play').innerHTML=icon('pause');$('Play').title='Pause';$('Play').setAttribute('aria-label','Pause');
        function advance(now){
            const next=Math.min(end-1,start+Math.floor((now-begin)*fps/1000));
            if(next>=(end-1)){stop()}else animation=requestAnimationFrame(advance);
            if(next===(browsing?sourceFrame:frame)&&animation)return;
            if(browsing)sourceFrame=next;else frame=next;
            sync();
        }
        animation=requestAnimationFrame(advance);sync();
    }
    function seek(next,timeline=false){
        stop();
        if(timeline)watch=null;
        if(watch===null)frame=clamp(next,0,duration(clips)-1);
        else sourceFrame=clamp(next,0,sources.get(watch).frames-1);
        sync();
    }
    function change(next,pos){
        if(next.length>500){notify('A timeline can contain up to 500 clips.',true);return}
        stop();
        if(JSON.stringify(next)!==JSON.stringify(clips)){
            undo.push(snapshot());if(undo.length>100)undo.shift();
            redo.length=0;
        }
        restore({clips:next,frame:pos});
    }
    function restore(state){
        clips=state.clips;frame=clamp(state.frame,0,Math.max(0,duration(clips)-1));
        watch=clips.length?null:sources.keys().next().value;
        if(watch!==null)sourceFrame=marks.get(watch).start;
        inspected=null;drawTrack();
    }
    function step(from,to){
        if(!from.length)return;
        stop();to.push(snapshot());restore(from.pop());
    }
    function append(items){change([...clips,...items],duration(clips))}
    function move(from,to){
        const next=reorder(clips,from,to);
        if(next!==clips)change(next,duration(next.slice(0,to)));
    }
    function editRange(next,edge){
        const hit=current(),pos=edge==='end'?next.end-1:next.start;
        if(watch!==null){
            marks.set(watch,next);inspected=null;seek(pos);
        }else{
            const items=clips.slice();items[hit.index]=next;
            change(items,hit.at+pos-next.start);
        }
    }
    function setTrim(edge,value){
        const {clip}=current();
        const next=trim(clip,edge,value,source(clip).frames);
        editRange(next,edge);
    }
    $('Prev').onclick=()=>seek(cells[current().index-1].at,true);
    $('Next').onclick=()=>seek(cells[current().index+1].at,true);
    $('Seek').oninput=e=>seek(e.target.valueAsNumber);
    $('Play').onclick=play;
    $('Return').onclick=()=>seek(frame,true);
    $('Reset').onclick=()=>editRange(fullRange(source(current().clip)),'start');
    $('In').onchange=e=>setTrim('start',e.target.valueAsNumber);
    $('Out').onchange=e=>setTrim('end',e.target.valueAsNumber+1);
    $('MarkIn').onclick=()=>setTrim('start',current().source);
    $('MarkOut').onclick=()=>setTrim('end',current().source+1);
    $('All').onclick=()=>append(project.shots.map(fullRange));
    $('Add').onclick=$('Empty').onclick=()=>append([current().clip]);
    $('Split').onclick=()=>change(splitAt(clips,frame),frame);
    $('Copy').onclick=()=>{
        const {index,clip,at}=current(),items=clips.slice();
        items.splice(index+1,0,{...clip});change(items,at+length(clip));
    };
    $('Delete').onclick=()=>{
        const {index,at}=current(),items=clips.slice();
        items.splice(index,1);change(items,at);
    };
    $('Left').onclick=()=>move(current().index,current().index-1);
    $('Right').onclick=()=>move(current().index,current().index+1);
    $('Undo').onclick=()=>step(undo,redo);
    $('Redo').onclick=()=>step(redo,undo);
    $('InZoom').onclick=()=>{zoom=Math.min(16,zoom*2);drawTrack()};
    $('OutZoom').onclick=()=>{zoom=Math.max(1,zoom/2);drawTrack()};

    // A pointer gesture is one undoable edit. Preserve the original pixels per
    // frame throughout a trim so that rescaling the track cannot cause a jump.
    const track=$('Track');
    const localX=e=>e.clientX-track.getBoundingClientRect().left;
    track.onpointerdown=e=>{
        if(e.button!==0||!e.isPrimary||!clips.length||gesture)return;
        e.preventDefault();stop();track.focus({preventScroll:true});track.setPointerCapture(e.pointerId);
        const x=localX(e),block=e.target.closest('.seq-clip'),index=block?Number(block.dataset.index):-1;
        gesture={id:e.pointerId,x,index,edge:e.target.dataset.edge,base:snapshot(),cell:cells[index],watch};
        if(!gesture.edge)seek(frameAt(cells,x),true);
    };
    track.onpointermove=e=>{
        if(!gesture || e.pointerId!==gesture.id)return;
        const {x,index,edge,cell,base}=gesture,point=localX(e),dx=point-x;
        if(index<0){seek(frameAt(cells,point),true);return}
        if(edge){
            const orig=base.clips[index],next=trim(orig,edge,orig[edge]+Math.round(dx/cell.px),source(orig).frames);
            clips=base.clips.slice();clips[index]=next;
            frame=cell.at+(edge==='start'?0:length(next)-1);watch=null;
            drawTrack();return;
        }
        if(Math.abs(dx)<4 && !gesture.moved)return;
        gesture.moved=true;
        const target=cells.findIndex(c=>point<c.left+c.w);
        gesture.to=target<0?cells.length-1:target;
        const slot=gesture.to+(gesture.to>index?1:0);
        $('Clips').children[index].classList.add('seq-moving');
        $('Drop').hidden=false;
        $('Drop').style.left=(cells[slot]?.left??track.clientWidth)+'px';
    };
    function finish(cancel){
        if(!gesture)return;
        const {id,base,edge,index,to,watch:previous}=gesture;
        gesture=null;
        if(track.hasPointerCapture(id))track.releasePointerCapture(id);
        $('Drop').hidden=true;
        if(index>=0)$('Clips').children[index].classList.remove('seq-moving');
        if(cancel){
            clips=base.clips;frame=base.frame;watch=previous;drawTrack();
        }else if(edge){
            const next=clips,pos=frame;
            clips=base.clips;frame=base.frame;change(next,pos);
        }else if(to!==undefined)move(index,to);
    }
    track.onpointerup=e=>{if(e.pointerId===gesture?.id)finish(false)};
    track.onpointercancel=track.onlostpointercapture=e=>{if(e.pointerId===gesture?.id)finish(true)};
    window.addEventListener('keydown',e=>{
        if(!active || !ready || e.defaultPrevented || e.altKey || e.isComposing || document.querySelector('dialog[open]'))return;
        const key=e.key.toLowerCase();
        if(gesture){if(key==='escape')finish(true);return}
        if((e.metaKey||e.ctrlKey) && key==='s'){
            e.preventDefault();
            document.activeElement.blur();
            if(!e.repeat)$('Save').click();
            return;
        }
        if(e.target.matches('input[type=number],select,textarea')||e.target.isContentEditable){
            if(key==='enter')e.target.blur();
            return;
        }
        const action=e.metaKey||e.ctrlKey?{z:e.shiftKey?'Redo':'Undo'}[key]:
            {' ':'Play',i:'MarkIn',o:'MarkOut',s:'Split',delete:'Delete',backspace:'Delete'}[key];
        if(action){e.preventDefault();if(!e.repeat)$(action).click()}
        else if(!e.metaKey&&!e.ctrlKey&&(key==='arrowleft'||key==='arrowright')){
            e.preventDefault();seek((watch===null?frame:sourceFrame)+(key==='arrowleft'?-1:1));
        }
    });
    $('Save').onclick=async()=>{
        const sequence=clips;
        try{
            saving=true;status();
            const result=await post('sequence/save',{clips:sequence,revision});
            revision=result.revision;saved=JSON.stringify(sequence);
            notify('Sequence saved. Save camera changes separately in Camera.');
        }catch(e){report(e)}
        finally{saving=false;status()}
    };
    $('Render').title='Export a silent 1080p MP4 with current camera edits';
    $('Render').onclick=async()=>{
        try{
            stop();rendering=true;status();
            const result=await post('sequence/render',{clips,edits:getEdits()});
            showResult(result);
        }catch(e){report(e)}
        finally{rendering=false;status()}
    };
    $('Import').title='Import silent video locally · MP4, MOV, M4V or WebM · up to 10 min and 512 MiB';
    $('Import').onclick=()=>$('File').click();
    $('File').onchange=async()=>{
        const files=[...$('File').files];
        $('File').value='';
        stop();$('Import').disabled=true;
        for(const [i,file] of files.entries()){
            $('Import').querySelector('span').textContent='Importing '+(i+1)+'/'+files.length;
            try{
                if(file.size>512*1024*1024)throw Error('Choose a video up to 512 MiB.');
                const response=await fetch('/api/sequence/import',{method:'POST',
                    headers:{'Content-Type':'application/octet-stream','X-Filename':encodeURIComponent(file.name)},body:file});
                const item=await response.json();
                if(!response.ok)throw Error(item.error||'Could not import video.');
                addSource(item);
                if(active){choose(item.id);$('Sources').scrollTop=$('Sources').scrollHeight}
            }catch(e){report(e)}
        }
        $('Import').disabled=false;$('Import').querySelector('span').textContent='Import';
    };
    new ResizeObserver(()=>{if(active&&ready)drawTrack()}).observe(root);
    async function open(){
        active=true;poses.clear();
        if(ready){drawTrack();return}
        if(opening)return;
        try{
            opening=true;root.inert=true;
            const data=await request('sequence');
            revision=data.revision;warning=data.warning||'';
            if(warning)notify(warning,true);
            for(const src of [...project.shots,...data.media])addSource({...src});
            saved=JSON.stringify(data.clips);
            ready=true;root.inert=false;
            restore({clips:data.clips,frame:0});
        }catch(e){message('Cannot load sequence. Reopen Sequence to retry.');report(e)}
        finally{opening=false}
    }
    function close(){
        finish(true);stop();active=false;epoch++;
        pending=null;meshes.clear();memory=0;
    }
    return {open,close,dirty};
}
