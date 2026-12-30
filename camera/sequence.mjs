// Sequence frames are zero based. A clip includes its start and excludes its end.
// The inspector shows the last visible frame so a user can set Out on a picture.
import {bounds,cut,duplicate,endOf,hit,insert,keyOf,move,newTrack,ordered,range,retime,snap,split,swap,tail,total} from './tracks.mjs';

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
    camera:'M3 5h12v14H3zM15 10l6-4v12l-6-4z',
    layout:'M3 4h18v16H3ZM9 4v16M9 14h12', sound:'M3 10v4m4-8v12m5-15v18m5-14v10m4-8v6',
    lock:'M5 10h14v11H5ZM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
    spark:'M10 3c1.3 7 2.6 8.4 9 10-6.4 1.5-7.7 3-9 9-1.4-6-2.7-7.5-9-9 6.3-1.6 7.6-3 9-10ZM19 2v6m-3-3h6',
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
<dialog id="seqFilms" aria-labelledby="seqFilmsTitle">
  <h1 id="seqFilmsTitle">Link a C++ film</h1>
  <p>Choose a local film to add its live shots. Linking builds and runs its C++ code on this Mac.</p>
  <label>Film <select id="seqChoice" aria-label="C++ film"></select></label>
  <p id="seqLinkNote" role="status"></p>
  <div><button id="seqCancel">Cancel</button><button id="seqConnect">Link film</button></div>
</dialog>
<section id="seqBin" class="seq-bin">
  <div class="bar seq-bar"><h2>Sources</h2><span class="grow"></span>${control('Import','import','Import',true)}
  <input id="seqFile" type="file" accept=".mov,.mp4,.m4v,.webm,.wav,.mp3,.m4a,.aac,.flac,.ogg,.aif,.aiff" multiple hidden></div>
  <div id="seqLibrary">
    <button id="seqLink" class="outlined">${icon('add')}Link C++ film</button>
    <select id="seqFilter" aria-label="Filter sources" hidden><option value="">All</option></select>
  </div>
  <div id="seqSources"></div>
  <div class="seq-bar"><button id="seqAll" class="outlined">${icon('add')}Add all shots</button></div>
</section>
<section id="seqMonitor" class="seq-monitor">
  <div class="bar seq-bar"><small id="seqMode"></small><h2 id="seqTitle"></h2><span class="grow"></span>
      <button id="seqReturn">Timeline</button><small id="seqSourceFrame"></small></div>
  <div class="seq-screen">
    <canvas id="seqCanvas" aria-label="Sequence preview"></canvas>
    <p id="seqMessage">Loading sequence…</p>
  </div>
  <input type="range" value="0" min="0" max="0" id="seqSeek" aria-label="Preview frame">
  <div class="seq-bar seq-transport"><time id="seqTime"></time><span class="grow"></span>
      ${control('Prev','back','Previous clip')}${control('Play','play','Play')}${control('Next','next','Next clip')}
      <span class="grow"></span><time id="seqTotal"></time></div>
</section>
<section id="seqInspector" class="seq-inspect">
  <div class="bar seq-bar"><h2 id="seqInspect">Inspector</h2><span class="grow"></span><button id="seqCamera" hidden>${icon('camera')}Edit camera</button></div>
  <div class="seq-info">
   <div id="seqRange">
    <strong id="seqName"></strong><small id="seqOwner"></small>
    <div class="seq-duration"><small id="seqLength"></small><button id="seqReset">Full length</button></div>
    <div class="seq-trims">
      <label for="seqIn">In</label><input type="number" min="0" step="1" id="seqIn">
      <button id="seqMarkIn" title="Set In at playhead (I)">Set In</button>
      <label for="seqOut">Out</label><input type="number" min="0" step="1" id="seqOut">
      <button id="seqMarkOut" title="Set Out at playhead (O)">Set Out</button>
    </div>
    <button id="seqAdd" class="outlined">${icon('add')}Add to timeline</button>
    <button id="seqAtHead" class="outlined">Place at playhead</button>
    <button id="seqSound" class="outlined">Add audio only</button>
    <div id="seqProperties"></div>
   </div>
   <div id="seqChannel"></div>
   <p id="seqHint"></p>
  </div>
</section>
<section id="seqAssistant">
  <div class="bar seq-bar">${icon('spark')}<h2>Edit Co-Director</h2></div>
  <div id="seqChat"></div>
</section>
<section id="seqTimeline" class="seq-edit">
  <div class="bar seq-bar seq-tools">
    <h2>Timeline</h2><small id="seqStats"></small><i></i>
    <button id="seqVideoTrack">${icon('add')}Video</button><button id="seqAudioTrack">${icon('add')}Audio</button>
    <i></i>${control('Split','split','Split',true)}${control('Copy','copy','Duplicate',true)}${control('Delete','delete','Delete',true)}
    ${control('Left','left','Move left')}${control('Right','right','Move right')}
    <button id="seqRipple" aria-pressed="true" title="Shift later clips on this track after trimming or deleting">Ripple</button>
    <span class="grow"></span>
    <label id="seqMasterLabel">Master <input id="seqMaster" type="range" min="0" max="200" step="1"><output></output></label>
    <i></i>${control('OutZoom','zoomOut','Zoom out')}${control('InZoom','zoomIn','Zoom in')}
  </div>
  <div id="seqScroll">
    <div id="seqTrack" tabindex="0" role="group" aria-label="Sequence tracks">
      <div id="seqRuler"></div><div id="seqClips"></div><div id="seqHead"></div><div id="seqDrop" hidden></div>
    </div>
  </div>
</section>`;

const header=`<div id="seqActions">
  <span id="seqStatus" role="status"></span>
  <div id="seqArrange" hidden>
    <button id="seqLayoutButton" aria-expanded="false" aria-controls="seqLayoutOptions">${icon('layout')}Layout</button>
    <div id="seqLayoutOptions" hidden>
      <button id="seqSideBySide">Wide monitor</button>
      <button id="seqResetLayout">Reset layout</button>
      <p>Drag a header to dock at an edge or swap panels in the center. Drag a divider to resize.</p>
    </div>
  </div>
  ${control('Undo','undo','Undo')}${control('Redo','redo','Redo')}
  ${control('Save','save','Save sequence',true)}${control('Render','film','Render sequence',true)}
</div>`;
const pad=n=>String(n).padStart(2,'0');
const percent=v=>Math.round(v*100)+'%';
const balance=v=>v?(v>0?'R ':'L ')+Math.round(100*Math.abs(v)):'C';
const element=(tag,cls,text)=>{
    const node=document.createElement(tag);
    if(cls)node.className=cls;
    if(text!==undefined)node.textContent=text;
    return node;
};

export async function setupSequence({root,project,request,post,notify,getEdits,showResult,
                                     registerFilm,editCamera,getLinkedEdits=()=>({}),getShotThumb,pathDirty=()=>false}){
    const [{createProgram},{setupEditChat},{setupLayout}]=await Promise.all([
        import('./program.mjs'),import('./edit_chat.mjs'),import('./layout.js')]);
    root.innerHTML=template;
    document.querySelector('header').insertAdjacentHTML('beforeend',header);
    const $=name=>document.getElementById('seq'+name);
    const fps=project.fps;
    const clock=f=>[Math.floor(f/60/fps),Math.floor(f/fps)%60,f%fps].map(pad).join(':');
    const sources=new Map(),marks=new Map(),takeNames=new Map(),undo=[],redo=[];
    let active=false,ready=false,opening=false,saving=false,rendering=false,warning='',revision='',saved='';
    let data={tracks:[],master:1},tid,index=-1,frame=0,watch=null,sourceFrame=0,zoom=1,px=1,gutter=0;
    let animation=0,gesture,review,chat,ripple=true,importing=false,returnPoint;
    const monitor=createProgram({canvas:$('Canvas'),project,request,getEdits,notify,
        getLinkedEdits,getSource:clip=>sources.get(keyOf(clip))});
    const state=()=>review||audition||data;
    const current=()=>state().tracks.find(t=>t.id===tid);
    const selected=()=>current()?.clips[index];
    const source=c=>sources.get(keyOf(c));
    const dirty=()=>ready&&(!!review||JSON.stringify(data)!==saved);
    const frozen=()=>!!warning||!!review||!!chat?.busy()||!!chat?.reviewing();
    const snapshot=()=>({tracks:data.tracks,master:data.master,frame,track:tid,index});
    const report=e=>notify(e.message||'Sequence edit failed.',true);
    const durationNow=()=>watch===null?total(state().tracks):sources.get(watch).frames;
    const message=text=>{$('Message').textContent=text;$('Message').hidden=!text};
    const head=()=>watch===null?frame:sourceFrame;
    const onlySource=s=>{
        const tracks=[];
        const add=kind=>newTrack(tracks,kind).clips.push({...range(s),at:0});
        if(s.kind!=='audio')add('video');
        if(s.audio||s.kind==='audio')add('audio');
        return tracks;
    };
    setupLayout(project.sequenceLayout,(layout,compact)=>post('timeline/layout',{layout,compact}),notify,true,project.sequenceCompact);
    chat=setupEditChat({root:$('Chat'),project,post,notify,snapshot:()=>structuredClone(snapshot()),
        onState:()=>{if(ready)status()},
        preview:next=>{
            stop();returnPoint={tid,index,frame,watch,sourceFrame};
            review=next;watch=null;sync();
        },
        discard:()=>{
            stop();review=null;({tid,index,frame,watch,sourceFrame}=returnPoint);
            sync();
        },
        apply:()=>{const next=review;review=null;commit(next,tid,index,frame)}
    });

    function stop(){
        cancelAnimationFrame(animation);animation=0;
        monitor.stop();$('Play').innerHTML=icon('play');$('Play').setAttribute('aria-label','Play');
    }
    function fill(input){
        const span=input.max-input.min;
        input.style.setProperty('--p',percent(span?(input.value-input.min)/span:0));
    }
    function display(){
        if(!active||!ready)return;
        const src=sources.get(watch),n=durationNow(),pos=head();
        const tracks=src?src.preview:state().tracks;
        $('Seek').max=Math.max(0,n-1);$('Seek').value=pos;fill($('Seek'));
        $('Time').textContent=clock(pos);$('Total').textContent=clock(n);
        $('Mode').textContent=src?'Source':review?'Proposal':'Program';
        $('Return').hidden=!src;
        const top=src?null:ordered(tracks).find(t=>t.kind==='video'&&!t.mute&&hit(t,frame)>=0&&
            (!tracks.some(v=>v.kind==='video'&&v.solo)||t.solo));
        const c=top?.clips[hit(top,frame)];
        $('Title').textContent=src?.name||(c?source(c).name+(c.take?' · '+takeNames.get(c.take.id):''):project.title);
        $('SourceFrame').textContent='F '+pos;
        $('Play').disabled=$('Seek').disabled=!n;
        $('Head').hidden=!n||!!src;$('Head').style.left=(gutter+frame*px)+'px';
        const scroller=$('Scroll');
        if(animation&&!src&&(frame*px<scroller.scrollLeft||gutter+frame*px>=scroller.scrollLeft+scroller.clientWidth-4))
            scroller.scrollLeft=frame*px;
        message(warning||(!n?'Choose a source and press + to start your edit.':src?.kind==='audio'?'Audio preview':''));
        monitor.draw(tracks,src?1:state().master,pos,!!animation);
        $('Split').disabled=frozen()||!!src||!!current()?.locked||hit(current(),frame)<0||current()?.clips[hit(current(),frame)]?.at===frame;
    }
    function seek(value){
        stop();
        const n=clamp(value,0,Math.max(0,durationNow()-1));
        if(watch===null){frame=n;const i=hit(current(),n);if(i!==index){index=i;selectUI()}}
        else sourceFrame=n;
        display();
    }
    function play(){
        if(animation){stop();display();return}
        const n=durationNow();
        if(!n)return;
        if(head()===n-1)seek(0);
        const start=performance.now(),origin=head();
        const tick=()=>{
            const pos=origin+Math.floor((performance.now()-start)*fps/1000);
            if(animation&&pos===head()){animation=requestAnimationFrame(tick);return}
            if(watch===null)frame=Math.min(pos,n-1);else sourceFrame=Math.min(pos,n-1);
            if(pos>=n)stop();else animation=requestAnimationFrame(tick);
            display();
        };
        $('Play').innerHTML=icon('pause');$('Play').setAttribute('aria-label','Pause');
        tick();
    }
    function restore(s){
        data={tracks:s.tracks,master:s.master};tid=s.track;index=s.index;frame=s.frame;watch=null;
        stop();sync();
        const row=$('Clips').querySelector('.chosen'),area=$('Scroll');
        if(row){
            const top=row.offsetTop-$('Ruler').offsetHeight,bottom=row.offsetTop+row.offsetHeight;
            if(top<area.scrollTop)area.scrollTop=top;
            else if(bottom>area.scrollTop+area.clientHeight)area.scrollTop=bottom-area.clientHeight;
            if(frame*px<area.scrollLeft||frame*px+gutter>area.scrollLeft+area.clientWidth)
                area.scrollLeft=frame*px-(area.clientWidth-gutter)/2;
        }
    }
    function record(next){
        bounds(next.tracks,fps);
        if(JSON.stringify(next)!==JSON.stringify(data)){
            undo.push(snapshot());if(undo.length>100)undo.shift();redo.length=0;
        }
    }
    function commit(next,track=tid,i=index,pos=frame,live=false){
        record(next);
        if(live){data=next;sync()}else restore({...next,track,index:i,frame:pos});
    }
    function change(fn){
        if(frozen()||!ready)return;
        const next=structuredClone(data);
        try{
            const t=next.tracks.find(t=>t.id===tid);
            const [id,i,pos]=fn(t,t?.clips[index],next)||[];
            commit(next,id,i,pos);
        }catch(e){report(e);sync()}
    }
    function history(from,to){
        if(frozen()||!from.length)return;
        to.push(snapshot());restore(from.pop());
    }
    function sync(){
        if(!ready)return;
        if(!current()){tid=state().tracks[0].id;index=-1}
        if(!selected())index=-1;
        frame=clamp(frame,0,Math.max(0,total(state().tracks)-1));
        drawTracks();selectUI();display();
    }
    function selectUI(){
        for(const s of sources.values())s.row.classList.toggle('active',s===sources.get(watch));
        for(const lane of $('Clips').children){
            lane.classList.toggle('chosen',lane.dataset.track===tid);
            lane.querySelectorAll('.seq-clip').forEach((el,i)=>el.classList.toggle('selected',watch===null&&lane.dataset.track===tid&&index===i));
        }
        inspect();status();chat.sync();
    }
    function status(){
        const locked=frozen(),t=current(),disabled=locked||t?.locked||watch!==null||!selected();
        $('Status').textContent=warning?'Read only':saving?'Saving…':review?'Previewing edit':chat.busy()?'Asking…':dirty()?'Unsaved':revision?'Saved':'';
        $('Status').classList.toggle('dirty',dirty()||!!warning);
        $('Save').disabled=locked||saving||!!warning||!dirty();
        $('Render').disabled=locked||!total(state().tracks)||rendering;
        $('Render').querySelector('span').textContent=rendering?'Rendering…':'Render sequence';
        $('Undo').disabled=locked||!undo.length;$('Redo').disabled=locked||!redo.length;
        $('Import').disabled=locked||importing;
        $('Link').disabled=importing||!!chat.busy()||!!review;
        $('Camera').disabled=locked||rendering||!!(watch===null&&t?.locked);
        for(const button of root.querySelectorAll('.seq-direct'))button.disabled=locked||rendering;
        for(const id of ['VideoTrack','AudioTrack','Master','All'])$(id).disabled=locked;
        for(const id of ['Copy','Delete'])$(id).disabled=disabled;
        $('Copy').title=selected()?.shot?'Duplicate with an independent camera (⌘ D)':'Duplicate (⌘ D)';
        $('Left').disabled=disabled||index<=0;$('Right').disabled=disabled||index>=t.clips.length-1;
        $('Master').value=state().master*100;fill($('Master'));
        $('MasterLabel').querySelector('output').textContent=percent(state().master);
        $('Inspector').querySelector('.seq-info').inert=locked;
        root.classList.toggle('previewing',!!review);
        $('Split').disabled=locked||watch!==null||t.locked||hit(t,frame)<0||t.clips[hit(t,frame)]?.at===frame;
        $('Chat').inert=importing||!!warning;
        for(const b of root.querySelectorAll('.seq-plus,.seq-strip button[data-action]')){
            b.disabled=locked||!!b.closest('.locked')&&b.dataset.action!=='locked';
        }
    }
    function poster(src,holder){
        const thumb=document.createElement('canvas');
        thumb.width=144;thumb.height=81;
        const draw=image=>{
            if(!image)return;
            try{thumb.getContext('2d').drawImage(image,0,0,144,81);holder.replaceChildren(thumb);if(ready&&active&&!gesture)drawTracks()}
            catch{/* use the film icon until the image has loaded */}
        };
        holder.innerHTML=icon('film');
        if(src.kind==='audio'){holder.innerHTML=icon('sound');return}
        if(src.shot){
            const cell=getShotThumb?getShotThumb(src.film||project.film,src.shot):
                document.querySelectorAll('#shots .thumb')[src.shot-1];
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
            movie.src='media/'+src.id;
        }
    }
    function addSource(src){
        const key=keyOf(src);
        if(sources.has(key))return;
        sources.set(key,src);marks.set(key,range(src));src.preview=onlySource(src);
        const row=document.createElement('div');row.className='seq-source';
        row.innerHTML='<button class="seq-pick"><span></span><div><strong></strong><small></small></div></button><button class="seq-plus">'+icon('add')+'</button>';
        const pick=row.firstElementChild,plus=row.lastElementChild;
        poster(src,pick.firstElementChild);
        pick.querySelector('strong').textContent=src.name;
        pick.querySelector('small').textContent=(src.shot?'C++ '+pad(src.shot):src.kind==='audio'?'Audio':src.audio?'Video + audio':'Video')+' · '+clock(src.frames);
        if(src.shot){
            pick.querySelector('div').prepend(element('span','seq-film-name',src.film||project.film));
        }
        pick.title='Preview '+(src.shot?(src.film||project.film)+' / ':'')+src.name;
        pick.onclick=()=>choose(key);
        plus.title='Add '+src.name+' to timeline';plus.setAttribute('aria-label',plus.title);
        plus.onclick=()=>append([marks.get(key)]);
        src.row=row;src.poster=pick.firstElementChild;$('Sources').append(row);
    }
    const films=new Set([project.film]);
    $('Library').hidden=!project.library;
    $('Filter').add(new Option(project.film,project.film));
    function attach(info){
        if(films.has(info.film))return;
        registerFilm(info);
        films.add(info.film);
        $('Filter').add(new Option(info.film,info.film));
        $('Filter').hidden=false;
        for(const shot of info.shots)addSource({...shot,film:info.film,source:info.source});
    }
    function visibleShots(){
        return [...sources.values()].filter(src=>src.shot&&!src.row.hidden);
    }
    function filter(){
        const name=$('Filter').value;
        for(const s of sources.values())s.row.hidden=!!name&&(!s.shot||(s.film||project.film)!==name);
        $('All').title='Append all visible C++ shots in order';
        const n=visibleShots().length;
        $('All').textContent=films.size>1?'Add '+n+' C++ shot'+(n===1?'':'s'):'Add all shots';
        $('Sources').scrollTop=0;
    }
    $('Filter').onchange=filter;
    $('Cancel').onclick=()=>$('Films').close();
    $('Link').onclick=async()=>{
        stop();
        const field=$('Choice');
        field.replaceChildren();$('Connect').disabled=true;
        $('LinkNote').textContent='Looking for local films…';$('Films').showModal();
        try{
            const result=await request('films');
            for(const name of result.films)if(!films.has(name))field.add(new Option(name,name));
            field.disabled=$('Connect').disabled=!field.length;
            $('LinkNote').textContent=field.length?
                'Choose a trusted '+fps+' fps project from films/<name>/film.cpp.':
                'No more films found. Add another films/<name>/film.cpp to this checkout.';
        }catch(e){$('LinkNote').textContent=e.message}
    };
    $('Connect').onclick=async()=>{
        const name=$('Choice').value;
        if(!name)return;
        $('Connect').disabled=$('Choice').disabled=$('Cancel').disabled=true;
        $('Films').oncancel=e=>e.preventDefault();
        $('LinkNote').textContent='Building '+name+' and loading its cameras…';
        try{
            const info=await post('films/link',{film:name});
            attach(info);
            $('Films').close();
            if(warning){
                // A copied timeline may need to reconnect local source revisions.
                // Never replace an editable in-memory cut with a disk read.
                ready=false;await open();
            }
            $('Filter').value=info.film;filter();
            if(!warning)notify('Linked '+info.film+' · '+info.shots.length+' live C++ shot'+(info.shots.length===1?'':'s'));
        }catch(e){$('LinkNote').textContent=e.message}
        finally{
            $('Films').oncancel=null;
            $('Connect').disabled=$('Choice').disabled=$('Cancel').disabled=false;
        }
    };
    function cameraTarget(){
        if(!ready)return null;
        const c=watch===null?selected():marks.get(watch);
        if(!c?.shot)return null;
        if(frozen()||rendering||watch===null&&current().locked){
            if(c.take)return {blocked:current().locked?'Unlock the track to edit this camera.':'Finish the current edit or render first.'};
            return null;
        }
        const at=watch!==null?sourceFrame:clamp(c.start+frame-c.at,c.start,c.end-1);
        return {film:c.film||project.film,shot:c.shot,at,take:c.take,label:takeNames.get(c.take?.id)};
    }
    function direct(){
        const target=cameraTarget();
        if(!target||!editCamera)return;
        stop();editCamera(target);
    }
    $('Camera').onclick=direct;
    // Commit a Camera visit as one timeline edit. The local Camera undo
    // stack holds individual key changes; timeline history owns the cut.
    function setTake(id,edit){
        if(active||!ready||frozen())throw Error('Return to the timeline and reopen this take.');
        const next=structuredClone(data);
        const track=next.tracks.find(t=>t.clips.some(c=>c.take?.id===id));
        if(!track||track.locked)throw Error('Select an unlocked camera take.');
        const c=track.clips.find(c=>c.take?.id===id);
        c.take.edit=structuredClone(edit??null);
        record(next);
        data=next;
    }
    function choose(key){
        stop();watch=key;sourceFrame=marks.get(key).start;sync();
    }
    // Imported picture and sound remain independently editable. Put paired
    // sound on a free lane at the exact same frame, never over existing audio.
    function append(items,atHead=false,audioOnly=false){
        change((t,c,next)=>{
            const tracks=next.tracks;
            const kind=audioOnly||source(items[0]).kind==='audio'?'audio':'video';
            const target=t.kind===kind?t:tracks.find(v=>v.kind===kind&&!v.locked)||newTrack(tracks,kind);
            let at=atHead?frame:tail(target),first=at,i;
            for(const item of items){
                const clip={...item,at};
                const placed=insert(target,clip);
                if(i===undefined)i=placed;
                if(kind==='video'&&source(item).audio){
                    const free=tracks.find(a=>a.kind==='audio'&&!a.locked&&a.clips.every(x=>x.at>=endOf(clip)||endOf(x)<=at));
                    insert(free||newTrack(tracks,'audio'),{...clip});
                }
                at=endOf(clip);
            }
            return [target.id,i,first];
        });
    }
    function changeRange(edge,value){
        const item=watch===null?selected():marks.get(watch);
        if(frozen()||!item)return;
        const n=source(item).frames;
        const next=edge?trim(item,edge,value,n):range(source(item));
        if(watch!==null){
            marks.set(watch,next);sourceFrame=edge==='end'?next.end-1:next.start;stop();sync();
        }else change(t=>{
            retime(t,index,next.start,next.end,ripple);
            const clip=t.clips[index];
            return [tid,index,edge==='end'?endOf(clip)-1:clip.at];
        });
    }
    function mark(edge){
        const c=watch===null?selected():marks.get(watch);
        if(!c)return;
        const f=watch!==null?sourceFrame:c.start+frame-c.at;
        if(watch===null&&(frame<c.at||frame>=endOf(c)))return notify('Place the playhead in the selected clip.');
        changeRange(edge,f+(edge==='end'?1:0));
    }
    function line(parent,title,input){
        const label=element('label','seq-field');
        label.append(element('span','',title),input);parent.append(label);
        input.setAttribute('aria-label',title);
        return label;
    }
    function number(parent,label,v,min,max,fn){
        const input=element('input');input.type='number';input.min=min;input.max=max;input.value=v;
        input.onchange=()=>{const n=input.valueAsNumber;if(Number.isInteger(n))fn(clamp(n,min,max));else input.value=v};
        line(parent,label,input);
    }
    function menu(parent,title,v,entries,fn){
        const select=element('select');
        for(const [value,label] of entries)select.add(new Option(label,value));
        select.value=v;select.onchange=()=>fn(select.value);
        line(parent,title,select);
    }
    // Audition faders in real time, then commit one undo entry on release.
    let audition;
    function fader(input,output,write,format=percent){
        fill(input);
        input.oninput=()=>{
            fill(input);
            if(frozen())return;
            const v=input.valueAsNumber/100;output.textContent=format(v);
            audition=structuredClone(data);write(audition,v);display();
        };
        input.onchange=()=>{
            if(!audition)return;
            const next=audition;audition=null;
            if(!frozen())commit(next,tid,index,frame,true);
        };
    }
    function slider(parent,title,value,max,field,clip=false){
        const input=element('input'),output=element('output');
        const format=field==='pan'?balance:percent;
        input.type='range';input.min=field==='pan'?-100:0;input.max=max;input.step=1;
        input.value=Math.round(value*100);output.textContent=format(value);
        const label=line(parent,title,input);
        label.classList.add('seq-fader');label.append(output);
        fader(input,output,(draft,v)=>{
            const t=draft.tracks.find(a=>a.id===tid);
            (clip?t.clips[index]:t)[field]=v;
        },format);
    }
    function inspect(){
        const t=current(),c=watch===null?selected():marks.get(watch),p=$('Properties'),bus=$('Channel');
        const locked=t.locked&&watch===null;
        $('Range').hidden=!c;$('Reset').hidden=!c;
        $('Camera').hidden=!c?.shot||!editCamera;
        $('Owner').classList.toggle('take',!!c?.take);
        $('Camera').title=c?.shot?'Open '+(c.film||project.film)+' · shot '+c.shot+' at the playhead':'';
        $('Add').hidden=$('AtHead').hidden=watch===null;
        $('Sound').hidden=watch===null||sources.get(watch)?.kind==='audio'||!sources.get(watch)?.audio;
        $('Inspect').textContent=watch===null?'Inspector':'Source range';
        p.replaceChildren();bus.replaceChildren();
        if(c){
            const s=source(c);
            $('Name').textContent=s.name;
            const film=c.film||project.film,unsaved=c.shot&&!c.take&&pathDirty(film);
            const audio=(t.kind==='audio'&&watch===null)||s.kind==='audio';
            $('Owner').textContent=c.take?takeNames.get(c.take.id)+' · Independent camera · '+film+' / '+pad(c.shot):
                c.shot?'Live C++ · '+film+' / '+pad(c.shot)+(unsaved?' · Path unsaved':''):
                audio?'Audio file':'Video file · Fixed camera';
            $('Owner').classList.toggle('dirty',!!unsaved);
            $('Length').textContent=length(c)+' frames · '+clock(length(c));
            $('In').value=c.start;$('Out').value=c.end-1;
            $('In').max=c.end-1;$('Out').min=c.start;$('Out').max=s.frames-1;
            for(const k of ['Reset','In','Out','MarkIn','MarkOut'])$(k).disabled=locked;
        }
        if(watch!==null){
            $('Hint').textContent='Append to the selected track or place at the timeline playhead.'+(source(c).audio&&source(c).kind==='video'?' Sound goes on a separate track.':'');
            return;
        }
        if(c){
            const reposition=(id,at)=>change((from,clip,next)=>{
                const to=next.tracks.find(a=>a.id===id);
                return [id,move(from,index,to,at),at];
            });
            number(p,'Position',c.at,0,600*fps-length(c),v=>reposition(tid,v));
            const choices=ordered(state().tracks).filter(a=>a.kind===t.kind&&(a===t||!a.locked));
            if(choices.length>1)menu(p,'Track',tid,choices.map(a=>[a.id,a.name]),v=>reposition(v,c.at));
            if(t.kind==='video'){
                menu(p,'Transition',c.transition||'cut',[['cut','Cut'],['dissolve','Dissolve'],['wipe','Wipe →'],['dip','From black']],v=>change((a,clip)=>{
                    clip.transition=v;clip.duration=v==='cut'?0:Math.min(length(c),c.duration||Math.ceil(fps/2));
                    return [tid,index,c.at];
                }));
                if(c.duration)number(p,'Frames',c.duration,1,length(c),v=>change((a,clip)=>{clip.duration=v}));
                slider(p,'Opacity',c.opacity??1,100,'opacity',true);
            }else{
                slider(p,'Clip gain',c.gain??1,200,'gain',true);
                for(const [field,name] of [['fadeIn','Fade in · fr'],['fadeOut','Fade out · fr']])
                    number(p,name,c[field]||0,0,length(c),v=>change((a,clip)=>{clip[field]=v}));
            }
        }
        const name=element('input');name.type='text';name.value=t.name;name.maxLength=64;
        name.onchange=()=>change(a=>{a.name=name.value.trim()||a.name});
        line(bus,tid.toUpperCase(),name);
        if(t.kind==='audio'){
            slider(bus,'Track gain',t.gain,200,'gain');
            slider(bus,'Pan',t.pan,100,'pan');
        }
        if(!t.clips.length&&state().tracks.length>1){
            const remove=element('button','outlined','Remove empty track');
            remove.onclick=()=>change((a,c,d)=>{d.tracks=d.tracks.filter(v=>a!==v);return [d.tracks[0].id,-1]});
            bus.append(remove);
        }
        for(const el of [...bus.children,...p.children])el.inert=locked;
        $('Hint').textContent=locked?'Track locked. Click the lock in the timeline to edit.':
            c?.take?'Save sequence keeps this camera with the clip.':
            c?.shot?'Duplicate for an independent camera.':
            c?(t.kind==='audio'?'Fade lengths are in frames.':''):'Select a clip or add a source to this track.';
    }
    $('In').onchange=e=>changeRange('start',e.target.valueAsNumber);
    $('Out').onchange=e=>changeRange('end',e.target.valueAsNumber+1);
    $('MarkIn').onclick=()=>mark('start');$('MarkOut').onclick=()=>mark('end');
    $('Reset').onclick=()=>changeRange();
    $('Add').onclick=()=>append([marks.get(watch)]);
    $('AtHead').onclick=()=>append([marks.get(watch)],true);
    $('Sound').onclick=()=>append([marks.get(watch)],true,true);
    $('All').onclick=()=>append(visibleShots().map(range));
    fader($('Master'),$('MasterLabel').querySelector('output'),(d,v)=>{d.master=v});
    $('Return').onclick=()=>{watch=null;stop();sync()};
    $('Seek').oninput=e=>seek(e.target.valueAsNumber);
    $('Play').onclick=play;
    function jump(next){
        if(watch!==null)return seek(next?durationNow()-1:0);
        const points=state().tracks.flatMap(t=>t.clips.map(c=>c.at));
        seek(next?Math.min(total(state().tracks)-1,...points.filter(x=>x>frame)):Math.max(0,...points.filter(x=>x<frame)));
    }
    $('Prev').onclick=()=>jump(false);$('Next').onclick=()=>jump(true);
    $('Undo').onclick=()=>history(undo,redo);$('Redo').onclick=()=>history(redo,undo);
    $('Ripple').onclick=()=>{ripple=!ripple;$('Ripple').setAttribute('aria-pressed',ripple)};
    for(const kind of ['Video','Audio'])$(kind+'Track').onclick=()=>change((t,c,next)=>[newTrack(next.tracks,kind.toLowerCase()).id,-1]);
    $('Split').onclick=()=>change(t=>{const i=hit(t,frame);split(t,i,frame);return [tid,i+1]});
    $('Delete').onclick=()=>change(t=>{cut(t,index,ripple);return [tid,Math.min(index,t.clips.length-1)]});
    $('Copy').onclick=()=>change(t=>{
        const item=duplicate(t,index,getEdits,getLinkedEdits);
        return [tid,index+1,item.at];
    });
    function reorderTo(i){change(t=>{swap(t,index,i);return [tid,i,t.clips[i].at]})}
    $('Left').onclick=()=>reorderTo(index-1);$('Right').onclick=()=>reorderTo(index+1);

    function wave(c,src,width){
        const canvas=element('canvas','seq-wave'),ctx=canvas.getContext('2d');
        const bins=src.peaks||[],w=canvas.width=Math.min(2048,Math.ceil(width)),h=canvas.height=58;
        const max=Math.max(.01,...bins);
        ctx.fillStyle='#90ddcb';
        for(let x=0;x<w;x+=3){
            const f=x/w*length(c);
            const peak=bins[Math.floor((c.start+f)*bins.length/src.frames)]||0;
            const fade=Math.min(1,f/(c.fadeIn||.001))*Math.min(1,(length(c)-f)/(c.fadeOut||.001));
            const y=Math.max(1,Math.min(h,h*fade*peak/max*(c.gain??1)));
            ctx.fillRect(x,(h-y)/2,2,y);
        }
        return canvas;
    }
    function block(c,t,i){
        const s=source(c),w=length(c)*px;
        const el=element('div','seq-clip'+(c.media?' seq-movie':''));
        el.dataset.index=i;el.style.left=(gutter+c.at*px)+'px';el.style.width=w+'px';
        el.classList.toggle('selected',watch===null&&t.id===tid&&index===i);
        el.title=s.name+' · '+clock(c.at)+' – '+clock(endOf(c))+' · '+length(c)+' frames';
        if(t.kind==='audio')el.append(wave(c,s,w));
        else if(w>=110){
            const pic=s.poster.querySelector('canvas');
            if(pic){
                const copy=pic.cloneNode();copy.getContext('2d').drawImage(pic,0,0);el.append(copy);
            }
        }
        const detail=element('div');
        detail.append(element('strong','',s.name),element('small','',c.duration?c.transition+' · '+c.duration+'f':clock(length(c))));
        if(c.shot){
            el.classList.add('seq-live');
            el.title=(c.film||project.film)+' / '+el.title+' · Double-click to edit camera';
            if(!c.duration)detail.lastChild.textContent='C++ · '+(c.film||project.film);
            if(c.take){
                const label=takeNames.get(c.take.id);
                el.classList.add('seq-take');
                el.title=label+' · Independent camera · '+el.title;
                detail.lastChild.textContent=label+(c.duration?' · '+c.transition:' · '+(c.film||project.film));
            }
            if(!t.locked&&editCamera&&w>=130){
                const link=element('button','seq-direct');
                link.innerHTML=icon('camera');
                link.title='Edit camera · '+(c.film||project.film)+' / '+s.name+(c.take?' · '+takeNames.get(c.take.id):'');
                link.setAttribute('aria-label',link.title);
                link.disabled=frozen()||rendering;
                link.onclick=()=>{select(t.id,i,frame>=c.at&&frame<endOf(c)?frame:c.at);direct()};
                el.append(link);
            }
        }
        el.append(detail);
        if(c.duration){
            const transition=element('b');transition.style.width=percent(c.duration/length(c));el.append(transition);
        }
        if(w>=21)for(const edge of ['start','end']){
            const handle=element('i');handle.dataset.edge=edge;el.append(handle);
        }
        return el;
    }
    function strip(t){
        const side=element('div','seq-strip');
        const label=element('button','seq-label',t.id.toUpperCase());
        label.title=t.name;label.onclick=()=>select(t.id,-1);
        side.append(label);
        for(const [action,text] of [['mute','M'],['solo','S'],['locked','']]){
            const b=element('button','',text);
            if(!text)b.innerHTML=icon('lock');
            b.dataset.action=action;b.title=({mute:'Mute',solo:'Solo',locked:'Lock'})[action]+' '+t.name;
            b.setAttribute('aria-label',b.title);b.setAttribute('aria-pressed',t[action]);
            b.disabled=frozen()||(t.locked&&action!=='locked');
            b.onclick=()=>{
                if(frozen()||t.locked&&action!=='locked')return;
                const next=structuredClone(data);
                next.tracks.find(v=>v.id===t.id)[action]=!t[action];
                commit(next,t.id,t.id===tid?index:hit(t,frame),frame,true);
            };
            side.append(b);
        }
        const name=element('span','',t.name+(t.kind==='audio'?'  ·  '+percent(t.gain):''));
        side.append(name);
        return side;
    }
    function drawTracks(){
        const scroller=$('Scroll'),n=total(state().tracks),tracks=ordered(state().tracks);
        gutter=parseInt(getComputedStyle(scroller).getPropertyValue('--strip'))||140;
        const span=Math.max(n,fps*2),width=Math.max(1,scroller.clientWidth-gutter-4)*zoom;
        px=width/span;
        $('Track').style.width=(width+gutter)+'px';
        $('Stats').textContent=clock(n)+' · '+fps+' fps';
        $('OutZoom').disabled=zoom<=1;$('InZoom').disabled=zoom>=64;
        const step=Math.max(1,Math.ceil(75/px)),ticks=[];
        const stride=step>=fps?Math.ceil(step/fps)*fps:step;
        for(let k=0;k<span;k+=stride){
            if(k*px+64>width)break;
            const tick=element('span','',clock(k));tick.style.left=(gutter+k*px+4)+'px';ticks.push(tick);
        }
        $('Ruler').replaceChildren(element('b','',fps+' FPS'),...ticks);
        // Number the angles of each source in cut order. The stable take ID,
        // never the display number, owns the camera across moves and trims.
        takeNames.clear();
        const counts=new Map();
        for(const c of tracks.flatMap(t=>t.clips).filter(c=>c.take).sort((a,b)=>a.at-b.at)){
            const key=keyOf(c),n=(counts.get(key)||1)+1;
            counts.set(key,n);takeNames.set(c.take.id,'Take '+n);
        }
        const rows=[];
        for(const t of tracks){
            const row=element('div','seq-lane '+t.kind);row.dataset.track=t.id;
            row.classList.toggle('chosen',t.id===tid);
            row.classList.toggle('silent',t.mute||!t.solo&&tracks.some(v=>v.kind===t.kind&&v.solo));
            row.classList.toggle('locked',t.locked);
            row.append(strip(t),...t.clips.map((c,i)=>block(c,t,i)));
            rows.push(row);
        }
        $('Clips').replaceChildren(...rows);
        $('Head').style.left=(gutter+frame*px)+'px';
    }
    function zoomBy(factor){
        const area=$('Scroll'),before=px*frame-area.scrollLeft;
        zoom=clamp(zoom*factor,1,64);drawTracks();
        area.scrollLeft=frame*px-clamp(before,0,area.clientWidth-gutter);
    }
    $('InZoom').onclick=()=>zoomBy(2);$('OutZoom').onclick=()=>zoomBy(.5);
    function select(id,i,pos=frame){
        stop();watch=null;tid=id;index=i;frame=pos;selectUI();display();
    }
    const track=$('Track');
    const point=e=>Math.floor((e.clientX-track.getBoundingClientRect().left-gutter)/px);
    const position=e=>clamp(point(e),0,Math.max(0,total(state().tracks)-1));
    track.ondblclick=e=>{
        // Pointer capture redirects click events to the track during a drag.
        const target=document.elementFromPoint(e.clientX,e.clientY);
        if(target?.closest('.seq-live')&&!target.closest('[data-edge],button'))direct();
    };
    track.onpointerdown=e=>{
        if(!ready||gesture||e.button!==0||!e.isPrimary||e.target.closest('button'))return;
        const clip=e.target.closest('.seq-clip'),lane=e.target.closest('.seq-lane');
        const id=lane?.dataset.track||tid,t=state().tracks.find(v=>v.id===id);
        const before=frame,pos=position(e),i=clip?Number(clip.dataset.index):hit(t,pos);
        e.preventDefault();track.focus({preventScroll:true});track.setPointerCapture(e.pointerId);
        if(e.target.closest('.seq-strip')){select(id,-1);track.releasePointerCapture(e.pointerId);return}
        if(clip)select(id,i,clamp(pos,t.clips[i].at,endOf(t.clips[i])-1));
        else select(id,i,pos);
        gesture={pointer:e.pointerId,clip:!t.locked&&!frozen()?clip:null,edge:e.target.dataset.edge,
            x:e.clientX,y:e.clientY,origin:point(e),before};
    };
    track.onpointermove=e=>{
        const g=gesture;
        if(!g||g.pointer!==e.pointerId)return;
        if(!g.clip){seek(position(e));return}
        if(!g.moving&&Math.hypot(e.clientX-g.x,e.clientY-g.y)<4)return;
        if(frozen())return finish(true);
        g.moving=true;g.clip.classList.add('seq-moving');
        const t=current(),c=selected(),delta=point(e)-g.origin;
        const ghost=$('Drop');
        const lane=document.elementFromPoint(e.clientX,e.clientY)?.closest('.seq-lane');
        const target=state().tracks.find(v=>v.id===lane?.dataset.track);
        let at=c.at,n=length(c);
        g.next=null;g.error='';
        try{
            const next=structuredClone(data),from=next.tracks.find(v=>v.id===tid);
            let id=tid,i=index,pos=c.at;
            if(g.edge){
                let {start,end}=c;
                if(g.edge==='start')start=clamp(start+delta,0,end-1);
                else end=clamp(end+delta,start+1,source(c).frames);
                retime(from,index,start,end,ripple);
                at=pos=from.clips[index].at;n=length(from.clips[index]);
                if(g.edge==='end')pos=at+n-1;
            }else{
                if(!target)throw Error('Drop on a track.');
                const to=next.tracks.find(v=>v.id===target.id);
                at=Math.max(0,c.at+delta);
                if(!e.altKey)at=snap(target,at,n,px,g.before,c);
                id=to.id;
                const over=hit(target,point(e));
                if(id===tid&&over!==-1&&over!==index){
                    swap(from,index,over);i=over;at=from.clips[i].at;
                }else i=move(from,index,to,at);
                pos=at;
            }
            bounds(next.tracks,fps);
            g.next={next,id,i,pos};
        }catch(error){g.error=error.message}
        const row=g.edge||!lane?g.clip.parentElement:lane;
        ghost.hidden=false;ghost.style.left=(gutter+at*px)+'px';ghost.style.width=Math.max(3,n*px)+'px';
        ghost.style.top=(row.offsetTop+2)+'px';ghost.style.height=(row.clientHeight-4)+'px';
        ghost.classList.toggle('blocked',!g.next);ghost.textContent=g.next?clock(at)+' · '+n+'f':'×';
    };
    function finish(cancel){
        const g=gesture;if(!g)return;
        gesture=null;$('Drop').hidden=true;g.clip?.classList.remove('seq-moving');
        if(track.hasPointerCapture(g.pointer))track.releasePointerCapture(g.pointer);
        if(cancel||frozen())return;
        if(g.next)commit(g.next.next,g.next.id,g.next.i,g.next.pos);
        else if(g.error)notify(g.error,true);
    }
    track.onpointerup=e=>{if(gesture?.pointer===e.pointerId)finish(false)};
    track.onpointercancel=track.onlostpointercapture=e=>{if(gesture?.pointer===e.pointerId)finish(true)};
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
        if(e.target.matches('input,select,textarea,.divider,.grip')||e.target.isContentEditable){
            if(key==='enter'&&e.target.matches('input'))e.target.blur();
            return;
        }
        const action=e.metaKey||e.ctrlKey?{z:e.shiftKey?'Redo':'Undo',d:'Copy'}[key]:
            {' ':'Play',i:'MarkIn',o:'MarkOut',s:'Split',delete:'Delete',backspace:'Delete'}[key];
        if(action){e.preventDefault();if(!e.repeat)$(action).click()}
        else if(!e.metaKey&&!e.ctrlKey&&(key==='arrowleft'||key==='arrowright')){
            e.preventDefault();seek((watch===null?frame:sourceFrame)+(key==='arrowleft'?-1:1));
        }
    });
    function markSaved(value,sequence=data){
        if(!ready)return;
        revision=value;saved=JSON.stringify(sequence);
        status();
    }
    async function save(){
        if(!ready||frozen()||saving)return false;
        if(!dirty())return true;
        const sequence=data;
        try{
            saving=true;status();
            const result=await post('timeline/save',{...sequence,revision});
            markSaved(result.revision,sequence);
            notify([...films].some(f=>pathDirty(f))?'Sequence and takes saved. Save source camera changes separately.':'Sequence and camera takes saved.');
            return true;
        }catch(e){report(e);return false}
        finally{saving=false;status()}
    }
    $('Save').onclick=save;
    $('Render').title='Export a 1080p MP4 with current camera edits and the sequence mix';
    $('Render').onclick=async()=>{
        try{
            stop();rendering=true;status();
            const result=await post('timeline/render',{...data,edits:getEdits(),linkedEdits:getLinkedEdits()});
            showResult(result);
        }catch(e){report(e)}
        finally{rendering=false;status()}
    };
    $('Import').title='Import local video or audio · up to 10 min and 512 MiB';
    $('Import').onclick=()=>$('File').click();
    $('File').onchange=async()=>{
        const files=[...$('File').files];
        $('File').value='';
        stop();importing=true;status();
        for(const [i,file] of files.entries()){
            $('Import').querySelector('span').textContent='Importing '+(i+1)+'/'+files.length;
            try{
                if(file.size>512*1024*1024)throw Error('Choose a file up to 512 MiB.');
                const response=await fetch('api/sequence/import',{method:'POST',
                    headers:{'Content-Type':'application/octet-stream','X-Filename':encodeURIComponent(file.name)},body:file});
                const item=await response.json();
                if(!response.ok)throw Error(item.error||'Could not import media.');
                addSource(item);$('Filter').value='';filter();
                if(active){choose(item.id);$('Sources').scrollTop=$('Sources').scrollHeight}
            }catch(e){report(e)}
        }
        importing=false;status();$('Import').querySelector('span').textContent='Import';
    };
    new ResizeObserver(()=>{if(active&&ready&&!gesture)drawTracks()}).observe($('Scroll'));
    async function open(){
        active=true;
        if(ready){sync();return}
        if(opening)return;
        try{
            opening=true;root.inert=true;$('Actions').inert=true;
            const result=await request('timeline');
            revision=result.revision;warning=result.warning||'';
            if(warning)notify(warning,true);
            for(const s of project.shots)addSource({...s});
            for(const film of result.films||[])attach(film);
            for(const s of result.media)addSource({...s});
            filter();
            const {tracks,master}=result;
            saved=JSON.stringify({tracks,master});
            ready=true;root.inert=false;$('Actions').inert=false;
            const last=project.workspace?.selection;
            const track=tracks.find(t=>t.id===last?.track)||tracks[0];
            const at=clamp(Number.isInteger(last?.frame)?last.frame:0,0,Math.max(0,total(tracks)-1));
            const i=Number.isInteger(last?.index)&&track.clips[last.index]?last.index:hit(track,at);
            restore({tracks,master,track:track.id,index:i,frame:at});
        }catch(e){message('Cannot load sequence. Reopen Sequence to retry.');report(e)}
        finally{opening=false}
    }
    function close(){finish(true);stop();active=false;monitor.invalidate()}
    return {open,close,dirty,stop,save,markSaved,setTake,cameraTarget,
        snapshot:()=>ready?structuredClone({...snapshot(),revision}):null,
        busy:()=>!!(opening||importing||saving||rendering||gesture||audition||$('Films').open||frozen())
    };
}
