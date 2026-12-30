// A project saves the live cut and all visible source cameras together.
// Only prompt text is collected. Briefs, replies and assistant histories stay out.
const markup=`<dialog id="projectDialog" aria-labelledby="projectTitle">
<div class="book-bar"><h1 id="projectTitle">Projects</h1><span class="grow"></span>
<button id="bookClose" aria-label="Close projects"><svg viewBox="0 0 24 24"><path d="m5 5 14 14M19 5 5 19"/></svg></button></div>
<nav aria-label="Project views" id="bookNav">
<button data-page="Overview">Overview</button><button data-page="Prompts">Prompts</button>
<button data-page="Files">Files</button><button data-page="Open">Open</button></nav>
<div class="book-main">
<section id="bookOverview">
<label for="bookName">Project name</label>
<input maxlength="64" id="bookName" placeholder="Name this project" autocomplete="off">
<p id="bookIntro"></p>
<div id="bookCounts"></div>
<div class="book-line"><h2>Live C++ films</h2><span class="grow"></span><small id="bookRate"></small></div>
<div id="bookSources"></div>
</section>
<section id="bookPrompts" hidden>
<div class="book-line"><select aria-label="Prompt category" id="bookKind">
<option>Camera</option><option>Edit</option><option>Video</option><option>Audio</option><option>Image</option><option>Note</option>
</select><input id="bookLabel" aria-label="Prompt label" maxlength="128" placeholder="Shot or label (optional)"></div>
<textarea rows="3" id="bookText" maxlength="10000" aria-label="Prompt or note" placeholder="Write a direction, production note or generation prompt…"></textarea>
<div class="book-line"><p>Sent directions and prepared prompts appear here. Save project to keep them locally.</p>
<button class="outlined" id="bookAdd">Add prompt</button></div>
<input type="search" id="bookSearch" aria-label="Search prompts" placeholder="Search by text, shot or category">
<div id="bookNotes"></div>
</section>
<section id="bookFiles" hidden>
<div class="book-line"><h2>Project files</h2><span class="grow"></span><button id="bookFolder" class="outlined">Show in Finder</button></div>
<p id="bookPath"></p>
<div id="bookReference" class="book-line"><p>Keep reference images, scripts and PDFs here. Use Sequence → Import for video and audio.</p>
<input type="file" id="bookPick" accept=".jpg,.jpeg,.png,.webp,.heic,.pdf,.txt,.md" multiple hidden>
<button id="bookUpload" class="outlined">Add reference</button></div>
<div id="bookAssets"></div></section>
<section id="bookOpen" hidden>
<h2>Saved projects</h2><p>Open a trusted project to run its C++ films here. You can also double-click Open Project.command in its folder.</p>
<div id="bookList"></div></section>
</div>
<div id="bookMessage" role="status" hidden></div>
<div class="book-bar book-footer"><small id="bookState"></small><span class="grow"></span>
<button id="bookCopy">Save a copy</button><button id="bookSave">Save project</button></div>
</dialog>`;

function element(tag,text,cls=''){
    const node=document.createElement(tag);node.className=cls;node.textContent=text;return node;
}
function button(text,action){
    const b=element('button',text,'outlined');b.onclick=action;return b;
}
const size=bytes=>bytes<1048576?Math.ceil(bytes/1024)+' KB':(bytes/1048576).toFixed(1)+' MB';

export function setupProjects({book,films,request,post,notify,sequence,pause,busy,changed,flush,refresh,beforeLeave,mode}){
    document.body.insertAdjacentHTML('beforeend',markup);
    const $=id=>document.getElementById('book'+id);
    const open=document.getElementById('projectsOpen'), dialog=document.getElementById('projectDialog');
    const home=films.values().next().value.project;
    const notes=book?.prompts||[];
    let baseline=JSON.stringify(notes),copy=!book,working=false,leaving=false,files=[],recent=[],page='Overview';
    const dirty=()=>JSON.stringify(notes)!==baseline||!!$('Text').value.trim();
    const line=(a,b)=>{
        const row=element('div','','book-row');
        row.append(element('strong',a),element('small',b));return row;
    };
    function status(msg='',error=false){
        $('Message').textContent=msg;$('Message').hidden=!msg;$('Message').classList.toggle('error',error);
    }
    function update(){
        $('State').textContent=working?'Working…':changed()||dirty()?'Unsaved changes':book?'Saved locally':'Local session';
        $('State').classList.toggle('changed',dirty()||changed());
        open.classList.toggle('notes',dirty());
        $('Copy').hidden=!book;
        $('Copy').textContent=copy?'Cancel copy':'Save a copy';
        $('Save').textContent=copy&&book?'Save copy':'Save project';
        $('Name').readOnly=!copy;
        $('Intro').textContent=copy?'Save and open a new folder with its own copies of the C++ films, cameras, timeline, media, prompts and exports.':
            'Save the cut, all source cameras, independent takes and prompts together. Imported media and exports stay in this folder.';
        const clips=sequence.snapshot()?.tracks.flatMap(t=>t.clips);
        const counts=[[films.size,'C++ films'],[clips?.length??'–','Clips'],[notes.length,'Prompts'],
            [files.filter(f=>f.kind!=='export').length,'Files'],[files.filter(f=>f.kind==='export').length,'Exports']];
        $('Counts').replaceChildren(...counts.map(([number,label])=>{
            const box=element('div','');box.append(element('b',number),element('span',label));return box;
        }));
    }
    function displaySources(){
        $('Rate').textContent=home.fps+' fps';
        $('Sources').replaceChildren();
        for(const {project:p} of films.values()){
            const count=p.shots.length;
            const row=line(p.film,count+' shot'+(count===1?'':'s'));
            row.prepend(element('span',p.film===home.film?'Main':'Linked','book-tag'));
            $('Sources').append(row);
        }
    }
    function showNotes(){
        $('Notes').replaceChildren();
        const query=$('Search').value.trim().toLowerCase();
        for(const [index,item] of notes.entries()){
            if(![item.kind,item.label,item.text].join(' ').toLowerCase().includes(query))continue;
            const block=element('article','','book-note'),row=element('div','','book-line');
            row.append(element('span',item.kind,'book-tag'),element('strong',item.label),element('span','','grow'),
                button('Copy',async()=>{
                    try{await navigator.clipboard.writeText(item.text);status('Copied to clipboard.')}
                    catch{status('Select the text below and press ⌘ C.',true)}
                }),button('Edit',()=>{
                    if($('Text').value.trim())return status('Add your current draft before editing a different prompt.',true);
                    $('Text').value=item.text;$('Label').value=item.label;$('Kind').value=item.kind;
                    notes.splice(index,1);showNotes();update();$('Text').focus();
                    status('Edit the text above, then click Add prompt or Save project.');
                }),button('Remove',()=>{
                    notes.splice(index,1);showNotes();update();
                    status('Removed from this draft. Save project to keep the change.');
                    $('Message').append(button('Undo',()=>{notes.splice(index,0,item);status();showNotes();update()}));
                }));
            block.append(row,element('p',item.text));$('Notes').append(block);
        }
        if(!$('Notes').childElementCount)$('Notes').append(element('p',query?'No matching prompts.':'Your prompts and production notes will appear here.'));
    }
    function remember(kind,text,label=''){
        const item={kind,label:label.slice(0,128),text:text.trim()};
        if(!item.text)return;
        if(!notes.some(n=>n.kind===item.kind&&n.label===item.label&&n.text===item.text))notes.unshift(item);
        showNotes();update();
    }
    function add(){
        if(!$('Text').value.trim()){$('Text').focus();return}
        remember($('Kind').value,$('Text').value,$('Label').value.trim());
        $('Text').value=$('Label').value=$('Search').value='';
        showNotes();update();status('Added to the draft. Save project to keep it.');
    }
    function listFiles(){
        $('Path').textContent=book?book.folder:'Save project to collect these files in one folder.';
        $('Folder').hidden=$('Reference').hidden=!book;
        const list=$('Assets');list.replaceChildren();
        list.append(element('h3','C++ sources'));
        for(const name of films.keys())list.append(line('films/'+name+'/film.cpp','Live'));
        for(const [kind,title] of [['reference','References'],['video','Video'],['audio','Audio'],['export','Rendered movies']]){
            const group=files.filter(f=>f.kind===kind);
            if(!group.length)continue;
            list.append(element('h3',title));
            for(const item of group){
                const row=line(item.name,item.size!==undefined?size(item.size):(item.frames/home.fps).toFixed(1)+' s');
                const link=element('a','Play');link.href=item.url;link.target='_blank';link.rel='noopener';
                if(item.url)row.append(link);list.append(row);
            }
        }
        if(!files.length)list.append(element('p','Use Import in Sequence for video and audio. Your renders will appear here too.'));
    }
    function show(pageName){
        page=pageName;status();
        for(const b of $('Nav').children){
            const selected=b.dataset.page===page;
            b.setAttribute('aria-pressed',String(selected));$(b.dataset.page).hidden=!selected;
        }
        dialog.querySelector('.book-main').scrollTop=0;
        if(page==='Prompts')showNotes();
        if(page==='Files')listFiles();
        if(page==='Open'){
            $('List').replaceChildren();
            if(!recent.length)$('List').append(element('p','No projects saved yet. Give this cut a name in Overview.'));
            for(const item of recent){
                const row=line(item.name,new Date(item.updated*1000).toLocaleDateString());
                row.prepend(element('span',item.count+' C++','book-tag'));
                if(item.id===book?.id)row.append(element('small','Current'));
                else row.append(button('Open',()=>run(async()=>{
                    if(changed()||dirty())throw Error('Save your changes before switching projects.');
                    const next=await post('projects/open',{id:item.id});
                    navigate(next.url,'sequence');
                })));
                $('List').append(row);
            }
        }
        update();
    }
    async function run(fn){
        if(working)return;
        if(busy())return status('Finish the current edit, preview or render before switching or saving.',true);
        working=true;dialog.inert=true;status('Working locally…');
        try{await fn()}
        catch(e){status(e.message,true)}
        finally{working=false;dialog.inert=false;update()}
    }
    function navigate(url,where){
        leaving=true;beforeLeave();location.assign(url+(where==='sequence'?'#sequence':''));
    }
    function save(){
        if(!($('Name').value.trim())){show('Overview');$('Name').focus();status('Give this project a name.',true);return}
        run(async()=>{
            if($('Text').value.trim())add();
            flush();
            const cameras=Object.fromEntries(Array.from(films,([id,{project:p}])=>[id,{edits:p.edits,revision:p.revision}]));
            const result=await post('projects/save',{name:$('Name').value.trim(),id:copy?null:book.id,
                revision:book?.revision,cameras,cut:sequence.snapshot(),prompts:notes});
            if(result.url){navigate(result.url,mode());return}
            book.revision=result.revision;baseline=JSON.stringify(notes);
            for(const [id,owner] of films){
                owner.saved=JSON.stringify(owner.project.edits);owner.project.revision=result.cameras[id];
                owner.option.text=id;
            }
            sequence.markSaved(result.timeline);refresh();update();dialog.close();notify('Saved project · '+book.name);
        });
    }
    async function launch(){
        if(dialog.open)return;
        pause();copy=!book;$('Name').value=book?.name||$('Name').value||home.film;
        show('Overview');displaySources();dialog.showModal();
        if(copy)$('Name').select();
        try{
            ({files,recent}=await request('projects'));update();
            if(page==='Open'||page==='Files')show(page);
        }catch(e){status(e.message,true)}
    }
    open.hidden=false;open.onclick=launch;
    if(book){
        document.title=book.name+' · Camera Studio';
        open.querySelector('span').textContent='Projects';
        open.title='Projects · '+book.name+' (⇧ ⌘ S)';
        open.classList.add('named');
    }
    for(const b of $('Nav').children)b.onclick=()=>show(b.dataset.page);
    $('Close').onclick=()=>dialog.close();
    dialog.oncancel=e=>{if(working)e.preventDefault()};
    $('Save').onclick=save;
    $('Name').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)save()};
    $('Copy').onclick=()=>{
        copy=!copy;show('Overview');$('Name').value=copy?book.name+' copy':book.name;
        if(copy)$('Name').select();
    };
    $('Add').onclick=add;$('Search').oninput=showNotes;$('Text').oninput=update;
    $('Upload').onclick=()=>$('Pick').click();
    $('Pick').onchange=()=>run(async()=>{
        const list=[...$('Pick').files];$('Pick').value='';
        try{
            for(const file of list){
                if(file.size>32*1024*1024)throw Error('Choose reference files up to 32 MiB each.');
                await request('projects/reference',{method:'POST',headers:{'Content-Type':'application/octet-stream',
                    'X-Filename':encodeURIComponent(file.name)},body:file});
            }
            status('Saved to References.');
        }finally{
            ({files,recent}=await request('projects'));listFiles();
        }
    });
    $('Folder').onclick=()=>run(async()=>{await post('projects/folder',{});status()});
    window.addEventListener('keydown',event=>{
        if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'&&(dialog.open||event.shiftKey)){
            event.preventDefault();event.stopPropagation();
            if(!event.repeat){if(dialog.open)save();else if(!document.querySelector('dialog[open]'))launch()}
        }
    },true);
    window.addEventListener('pageshow',()=>{leaving=false});
    return {dirty,remember,leaving:()=>leaving};
}
