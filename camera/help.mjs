// The center and walkthrough are local. The walkthrough observes the real
// selection and highlights controls without clicking them or editing a project.
const articles=[
    ['Save and reopen a project','folder files library organize prompt notes assets export movie backup',
     'Open <b>Projects → Overview</b>, name your project and choose <b>Save project</b>. The project brings the cut, camera paths, C++ sources, imported media, prompts and exports together.',
     'Under <b>Files</b>, choose <b>Add reference</b> for images, PDFs and scripts up to 32 MiB each, or <b>Show in Finder</b> to locate the saved folder. <b>Save a copy</b> creates another project for an alternate cut.',
     'Return through <b>Projects → Open</b> or run <code>Projects/&lt;name&gt;/Open Project.command</code> on your Mac. Open only trusted projects because they run local C++ code.'],
    ['Save and reuse prompts','organize production notes copy camera edit image video audio directions',
     'Open <b>Projects → Prompts</b>. Choose Camera, Edit, Video, Audio, Image or Note. Add a label such as “Shot 3 · Close-up”, enter your text and click <b>Add prompt</b>. Search by text, label or category and click <b>Copy</b> to reuse it.',
     'Directions sent to the Co-Director or prepared for another chat also appear in this draft. Choose <b>Save project</b> to keep them in the folder. Review your prompts before sharing the project.'],
    ['Use two cameras on the same shot','duplicate independent take alternate angle original copy lens split',
     'Select a live C++ clip on an unlocked track in <b>Sequence</b>. Click <b>Duplicate</b>. The copy starts with the current camera, including unsaved adjustments. Later clips on this track move forward. Other tracks keep their timing.',
     'With the copy selected, click <b>Edit camera</b> or double-click the copy. Set the lens or move the camera. Choose <b>Save take</b> to save the sequence with that camera, or use <b>Back to cut</b> to preview it before saving.',
     'Adding the shot again from Sources uses the film’s shared camera. For a new angle, duplicate a clip on the timeline instead.'],
    ['Link C++ films and add live shots','3d model geometry source scene files fps sequence',
     'Keep each film in <code>films/&lt;name&gt;/film.cpp</code>. Choose <b>Sequence → Sources → Link C++ film</b>, select a film with the same frame rate, then click <b>Link film</b>. Link only trusted films. Studio builds and runs their code locally.',
     'Choose a shot to preview it. Press <kbd>I</kbd> and <kbd>O</kbd> to mark the first and last frames. Click <b>+</b> beside the shot to add that range. Filter by film or choose <b>All</b>.',
     'Change geometry or animation in the C++ source. Keep the original revision for saved cuts. Use a video import for a film with a different frame rate.'],
    ['Direct a camera move','orbit pan dolly target keyframe interpolation curve easing zoom path',
     'Scrub to a frame in <b>Camera</b>. Pick <b>Orbit</b>, <b>Pan</b> or <b>Dolly</b> and drag the preview. In <b>Camera path</b>, drag the blue camera or amber target. Switch planes to change height or depth.',
     'Adjusting a control creates a keyframe. Move forward and make a second adjustment. Under <b>Interpolation</b>, set a curve for the shot or for the interval between two keys. Press <kbd>C</kbd> to compare with the scripted view.',
     '<b>Save path</b> keeps the active film’s camera changes. A duplicate stores its own settings in the sequence.'],
    ['Arrange clips and add transitions','cut trim edit tracks dissolve fade wipe reorder duration opacity ripple',
     'Select a track and use <b>+</b> beside a source to append. Drag clips into gaps or onto another clip on the same track to reorder. Hold Option to move without snapping. Drag an edge to trim. <b>Ripple</b> shifts later clips on that track after trims and deletions.',
     'Select the incoming clip. In <b>Inspector</b>, choose <b>Dissolve</b>, <b>Wipe</b> or <b>From black</b>. Set the duration in frames. At 24 fps, 12 frames lasts half a second. Use <b>Opacity</b> for a continuous blend with a lower layer.'],
    ['Import video and mix audio','movies fixed mp4 mov wav mp3 music sound waveform levels gain volume sync',
     'Under <b>Sources → Import</b>, choose local video or audio up to 10 minutes and 512 MiB per file. Imported video has a fixed camera. Adding video with sound places its audio on a separate track. Move or trim both parts together to keep them in sync.',
     'Select an audio clip for gain and fades. Select a track label for gain and stereo pan. Crossfade by overlapping sounds on separate tracks with opposite fades. <b>M</b> mutes, <b>S</b> solos and <b>Master</b> controls the mix.'],
    ['Ask a Co-Director for help','AI chat prompt Claude Code Codex CLI Antigravity ChatGPT manual privacy',
     'In <b>Co-Director</b>, lock poses you want to keep and describe a move. For example, “Keep the subject centered and move closer over the last second.” Choose <b>Suggest move</b> and compare the proposal with <kbd>C</kbd>.',
     'In <b>Sequence → Edit Co-Director</b>, ask for a cut or mix change. “Add an eight-frame dissolve on the second clip of V1. Leave audio alone.” Preview before applying or discarding.',
     'Claude Code and Codex CLI send your direction and camera or edit data to the selected provider. Account usage may apply. Studio leaves the actual footage and audio local. For a separate chat, use the copy and paste option to exchange a brief and JSON reply.'],
    ['Render a shot or the whole cut','output export MP4 movie delivery 1080p file audio',
     'Use <b>Render shot</b> for a silent MP4 of a camera move. Use <b>Render sequence</b> to export the edit with transitions and audible audio tracks as a 1080p movie. Mute all audio tracks for a silent guide.',
     'The preview shows the output path. Save your editable work separately so you can return to the live cameras and timeline.'],
    ['Rearrange windows and use shortcuts','hotkeys keys layout reset panels resize dock help keyboard',
     'Drag a panel handle to a panel edge to dock it or to the center to swap. Drag dividers to resize. Choose <b>Layout → Reset layout</b> to start over.',
     '<b>Both workspaces</b> · <kbd>Space</kbd> play or pause · <kbd>←</kbd> <kbd>→</kbd> step a frame · <kbd>⌘ Z</kbd> undo · <kbd>⇧ ⌘ Z</kbd> redo · <kbd>⌘ S</kbd> save the current path or sequence · <kbd>⇧ ⌘ S</kbd> Projects · <kbd>?</kbd> help',
     '<b>Camera</b> · <kbd>O</kbd> orbit · <kbd>P</kbd> pan · <kbd>D</kbd> dolly · <kbd>K</kbd> toggle key · <kbd>G</kbd> grid · <kbd>F</kbd> expand',
     '<b>Sequence</b> · <kbd>I</kbd> <kbd>O</kbd> mark range · <kbd>S</kbd> split · <kbd>⌘ D</kbd> duplicate · <kbd>Delete</kbd> remove'],
    ['Troubleshoot missing controls, media or sound','error fix issue disabled locked unavailable missing camera read only silent mismatch',
     '<b>Can’t edit a camera?</b> Select a live C++ clip on the timeline and unlock its track. Finish reviewing any proposal. A movie is fixed footage.',
     '<b>Read-only timeline?</b> Check the warning for missing media or a changed C++ source. Restore the matching files or reconnect the trusted revision with <b>Link C++ film</b>. Keep the saved cut while you recover its sources.',
     '<b>No sound?</b> Check audio clips, mute and solo buttons, gain and Master. Camera renders are silent. Use <b>Render sequence</b> for a mix.']
];

const words=text=>text.toLowerCase().replace(/<[^>]+>/g,' ').replace(/[^a-z0-9+]+/g,' ').trim().split(/\s+/);
const index=articles.map(entry=>words(entry.join(' ')).join(' '));
export function findTopics(query){
    const terms=words(query);
    return articles.flatMap(([title],i)=>terms.every(term=>index[i].includes(term))?[title]:[]);
}

const icon=path=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+path+'"/></svg>';
const closeIcon=icon('M6 6l12 12M6 18 18 6');
const nextIcon=icon('M9 5l7 7-7 7');
const steps=['Choose a live shot','Duplicate the clip','Open the second camera','Try another lens','Shape the move','Watch the cut','Save the project'];
const shell=`
<dialog id="helpCenter" aria-labelledby="helpTitle">
  <div class="helpTop">
    <div class="helpRow"><h1 id="helpTitle">Help center</h1><button id="helpClose" aria-label="Close help">${closeIcon}</button></div>
    <label class="helpSearch">${icon('M17 17l5 5M19 11a8 8 0 1 1-16 0 8 8 0 1 1 16 0')}
      <input type="search" id="helpSearch" aria-label="Search help" placeholder="Search help for cameras, projects, audio…" autocomplete="off">
    </label>
  </div>
  <div id="helpBody">
    <section id="helpIntro">
      <h2>Cut to a second angle</h2>
      <p>Duplicate a live shot, try a new camera move and save your cut. Follow along in the editor or just read the steps.</p>
      <div class="helpRow"><button class="helpPrimary" id="helpStart"></button><button id="helpRestart">Restart</button><small>${steps.length} steps</small></div>
    </section>
    <h2 id="helpCount" role="status"></h2>
    <div id="helpTopics">${articles.map(([title,,...paragraphs])=>`<details><summary>${title}${nextIcon}</summary>
        ${paragraphs.map(text=>'<p>'+text+'</p>').join('')}</details>`).join('')}</div>
    <button id="helpClear">Show all topics</button>
  </div>
</dialog>
<section id="helpTour" role="region" aria-label="Second angle tutorial" hidden>
  <div class="helpRow">
    <button id="helpReturn">Help center</button><small id="helpProgress"></small>
    <button id="helpPause" title="Pause tutorial (Esc)" aria-label="Pause tutorial">${closeIcon}</button>
  </div>
  <div id="helpBar"></div>
  <div aria-live="polite" aria-atomic="true"><h2 id="helpStep"></h2><p id="helpCue"></p></div>
  <div class="helpRow"><button id="helpBack">Back</button><button id="helpLocate">Show me</button>
    <button id="helpNext" class="helpPrimary"></button></div>
</section>`;

// Never send someone to the shared film controls when they mean to edit a copy.
export function tutorialCue(step,{sequence,live,selected,copied,hasTake,editing,directing,locked}){
    if(step===6)return ['#projectsOpen','Open Projects → Overview. Name your project and choose Save project. Return later through Projects → Open.'];
    if(step===5)return sequence
        ? ['#seqPlay','Scrub to just before the cut between the two clips. Click Play to check the framing. Save sequence keeps the independent camera with your cut.']
        : ['#sequenceTab','Choose Sequence or Back to cut to preview both angles. Your camera adjustments appear immediately.'];
    const firstLive='.seq-source:not([hidden]):has(.seq-film-name) .seq-plus';
    const pick=live?'.seq-live':firstLive;
    if(step===0){
        if(!sequence)return ['#sequenceTab','Open Sequence to find a live shot. You decide which edits to make. The tutorial only points out the tools.'];
        if(!live)return [pick,'Click + beside a C++ shot in Sources to add it to your timeline. Imported video has a fixed camera.'];
        return [selected?'.seq-live.selected':pick,'Choose a C++ clip on an unlocked video track. Use one already in the cut or add another with + in Sources.'];
    }
    if(sequence&&locked)return ['.seq-lane.chosen .seq-strip','Choose an unlocked track or click the track’s lock to unlock it before editing.'];
    if(step===1){
        if(!sequence||!selected)return [sequence?pick:'#sequenceTab','Select a live clip on the Sequence timeline, then click Duplicate. Your copy gets its own camera.'];
        return ['#seqCopy','Click Duplicate. The copy starts with the current camera path. Later clips shift on this track only.'];
    }
    const openCopy=!sequence?'#sequenceTab':copied?'#seqCamera':hasTake?'.seq-live.seq-take':selected?'#seqCopy':pick;
    if(step===2){
        if(editing&&!sequence)return ['#cameraFilm','You’re in a separate take. You can change this camera without changing the source shot. Choose Next to start framing.'];
        if(copied&&sequence)return [openCopy,'Choose Edit camera in Inspector or double-click the selected copy. Camera opens at the matching frame, including any trim.'];
        return [openCopy,'Select your duplicate on the Sequence timeline and choose Edit camera. Use the copy to keep the source camera unchanged.'];
    }
    if(editing&&directing)return ['#cameraTab','Choose Camera to adjust this take by hand. Finish reviewing any proposal first.'];
    if(!editing||sequence)return [openCopy,step===3
        ? 'Open the duplicate’s camera before trying a different focal length. Changing the lens will add a keyframe to the copy.'
        : 'In the duplicate’s camera, scrub forward and drag the blue camera or gold target to create a second keyframe.'];
    return step===3
        ? ['#lenses','Try a different focal length, such as 50 mm. The copy gets a keyframe at this frame. The original shot keeps its own lens.']
        : ['#map','Scrub forward a few frames. Drag the blue camera or gold target in Camera path. Click Play to watch the move.'];
}

// Prefer a side placement beside the control. Fall back above or below it in
// narrow workspaces. A wide target like the shot map may fill most of a pane.
export function positionGuide(box,w,h,width,height){
    const gap=12;
    const left=x=>Math.max(8,Math.min(x,width-w-8));
    const top=y=>Math.max(8,Math.min(Math.max(62,y),height-h-8));
    const x=left((box.left+box.right-w)/2),y=top((box.top+box.bottom-h)/2);
    if(box.right+gap+w+8<=width)return [left(box.right+gap),y];
    if(box.left-gap-w>=8)return [left(box.left-gap-w),y];
    return [x,top(box.top>height-box.bottom?box.top-h-gap:box.bottom+gap)];
}

export function setupHelp(){
    const $=id=>document.getElementById(id);
    const open=$('helpOpen');
    if(!open||$('helpCenter'))return;
    document.body.insertAdjacentHTML('beforeend',shell);
    const center=$('helpCenter'),tour=$('helpTour'),search=$('helpSearch');
    const rows=[...$('helpTopics').children];
    const last=steps.length-1;
    let step=null,target,pending,locate=false;
    const active=()=>!tour.hidden;
    function filter(){
        const q=search.value.trim(),matches=findTopics(q);
        $('helpIntro').hidden=!!q;
        $('helpCount').textContent=!q?'Browse topics':!matches.length?'No matching topics. Try a shorter search.':
            matches.length+' matching topic'+(matches.length===1?'':'s');
        $('helpClear').hidden=!!matches.length;
        rows.forEach((row,i)=>{
            row.hidden=!matches.includes(articles[i][0]);
            row.open=!!q&&!row.hidden&&matches.length===1;
        });
        $('helpBody').scrollTop=0;
    }
    function clear(){search.value='';filter();search.focus()}
    search.oninput=filter;
    $('helpClear').onclick=clear;
    $('helpClose').onclick=()=>center.close();
    open.setAttribute('aria-haspopup','dialog');
    open.setAttribute('aria-controls',center.id);
    open.setAttribute('aria-keyshortcuts','?');
    // Some earlier Studio headers include a camera-only tips button.
    if($('help'))$('help').hidden=true;
    function help(){
        pause();
        $('helpStart').textContent=step===null?'Start tutorial':'Resume tutorial';
        $('helpRestart').hidden=step===null;
        center.showModal();
        clear();
    }
    open.onclick=help;
    $('helpReturn').onclick=()=>open.click();
    $('helpStart').onclick=()=>start(step??0);
    $('helpRestart').onclick=()=>start(0);
    function pause(){
        tour.hidden=true;
        target?.classList.remove('helpFocus');
        target=null;
        watcher.disconnect();resizer.disconnect();
        window.removeEventListener('scroll',schedule,true);
        window.removeEventListener('resize',schedule);
    }
    function start(at){
        center.close();
        tour.hidden=false;
        // Subscribe only while teaching. Observe selection and panel changes,
        // never frame ticks or the high-volume drawing and playback updates.
        const attrs={attributes:true,attributeFilter:['class','hidden','disabled']};
        watcher.observe(document.body,attrs);
        for(const id of ['seqCopy','seqCamera','seqClips','seqSources']){
            const el=$(id);
            if(el)watcher.observe(el,{...attrs,childList:true,subtree:true});
        }
        resizer.observe(tour);
        window.addEventListener('scroll',schedule,true);
        window.addEventListener('resize',schedule);
        show(at);
        $('helpNext').focus({preventScroll:true});
    }
    function show(at){
        step=at;
        $('helpProgress').textContent=(at+1)+' / '+steps.length;
        $('helpBar').style.setProperty('--complete',100*(at+1)/steps.length+'%');
        $('helpStep').textContent=steps[at];
        $('helpBack').disabled=at===0;
        $('helpNext').textContent=at===last?'Done':'Next';
        locate=true;schedule();
    }
    function schedule(){
        if(!active()||pending)return;
        pending=requestAnimationFrame(()=>{
            pending=null;
            if(active())draw();
        });
    }
    const watcher=new MutationObserver(schedule),resizer=new ResizeObserver(schedule);
    function draw(){
        const classes=document.body.classList;
        const query=s=>document.querySelector(s);
        const selection=query('.seq-live.selected');
        let [selector,cue]=tutorialCue(step,{
            sequence:classes.contains('cutting'),editing:classes.contains('editingTake'),
            directing:classes.contains('directing'),live:!!query('.seq-live'),
            selected:!!selection,locked:!!selection?.closest('.locked'),copied:selection?.classList.contains('seq-take'),
            hasTake:!!query('.seq-live.seq-take')
        });
        if(classes.contains('wide')&&['#map','#lenses'].includes(selector)){
            selector='#expand';cue='Leave the expanded preview to see the camera controls. Press F or click the highlighted button.';
        }
        let next=query(selector);
        if(!next?.getClientRects().length)next=query('.cutting #seqBin')||$('workspaces');
        if(target!==next){
            if(target)resizer.unobserve(target);
            target?.classList.remove('helpFocus');
            target=next;
            if(target){
                resizer.observe(target);
                target.classList.add('helpFocus');
            }
        }
        if($('helpCue').textContent!==cue){
            $('helpCue').textContent=cue;
            locate=true;
        }
        $('helpLocate').hidden=!target;
        if(locate&&target){
            target.scrollIntoView({block:'nearest',inline:'nearest'});
            locate=false;
        }
        const box=target?.getBoundingClientRect()||{left:0,top:0,right:0,bottom:0};
        const [x,y]=positionGuide(box,tour.offsetWidth,tour.offsetHeight,innerWidth,innerHeight);
        tour.style.left=Math.round(x)+'px';tour.style.top=Math.round(y)+'px';
    }
    $('helpLocate').onclick=()=>{locate=true;schedule()};
    $('helpPause').onclick=pause;
    $('helpBack').onclick=()=>show(step-1);
    $('helpNext').onclick=()=>{
        if(step===last){step=null;pause();open.focus({preventScroll:true})}
        else show(step+1);
    };
    // Respond to deliberate editor actions, including the Duplicate shortcut.
    document.addEventListener('click',event=>{
        if(!active())return;
        if(step<=1&&event.target.closest('#seqCopy')&&document.querySelector('.seq-take.selected'))show(2);
        if(step===last&&event.target.closest('#projectsOpen')){step=null;pause()}
    });
    window.addEventListener('keydown',event=>{
        if(event.metaKey||event.ctrlKey||event.altKey||event.isComposing||event.defaultPrevented||
           event.target.isContentEditable||event.target.matches?.('input,select,textarea')||
           document.querySelector('dialog[open]'))return;
        if(event.key==='?'){event.preventDefault();open.click()}
        else if(event.key==='Escape'&&active()){event.preventDefault();pause()}
    },true);
    // Space should activate a focused tutorial button without playing the cut.
    tour.addEventListener('keydown',e=>{if(e.key===' ')e.stopPropagation()});
}
