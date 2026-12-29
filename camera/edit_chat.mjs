// Each assistant has its own short thread in this tab. Only a deliberate send
// shares context. The manual workflow never invokes an assistant.
const markup=`
<div class="ec-row">
  <select id="editProvider" aria-label="Edit assistant">
    <option value="claude">Claude Code</option>
    <option value="codex">Codex CLI</option>
    <option value="manual">ChatGPT · copy &amp; paste</option>
  </select>
  <button id="editClear" title="Clear this assistant’s edit history">Clear</button>
</div>
<div id="editThread" role="log" aria-label="Recent edit conversation" aria-live="polite"></div>
<div id="editForm">
  <textarea id="editPrompt" rows="3" maxlength="2000" aria-label="Edit direction" placeholder="Ask about the cut or describe an edit…" spellcheck="true"></textarea>
  <div class="ec-row" id="editIdeas"><button>Dissolves</button><button>Fade audio</button></div>
</div>
<div id="editHandoff" hidden>
  <textarea id="editBrief" rows="2" aria-label="Edit brief" readonly></textarea>
  <div class="ec-row"><button id="editCopy">Copy edit brief</button><button id="editBack">Back</button></div>
  <textarea id="editReply" rows="3" maxlength="32000" aria-label="Paste edit reply" placeholder="Paste the JSON reply here" spellcheck="false"></textarea>
</div>
<div id="editReview" hidden>
  <h3>Previewing proposed edit</h3>
  <p id="editSummary"></p>
  <ul id="editChanges"></ul>
  <div class="ec-row"><button id="editApply" class="ec-action">Apply edit</button><button id="editDiscard">Discard</button></div>
</div>
<p id="editError" role="alert" hidden></p>
<button id="editSend" class="ec-action" title="Command or Control + Enter"></button>
<p id="editInfo"></p>`;

export function setupEditChat({root,project,post,notify,snapshot,preview,discard,apply,onState}){
    root.classList.add('edit-chat');
    root.innerHTML=markup;
    const el=id=>root.querySelector('#edit'+id);
    const provider=el('Provider'),prompt=el('Prompt'),thread=el('Thread');
    const conversations={claude:[],codex:[],manual:[]};
    const history=()=>conversations[provider.value];
    let pending=false, handoff=null, candidate=null;
    for(const option of provider.options){
        if(option.value!=='manual'&&!project.providers[option.value]){
            option.disabled=true;
            option.textContent+=' (not found)';
        }
    }
    provider.value=project.providers.claude?'claude':project.providers.codex?'codex':'manual';

    function showError(message=''){
        el('Error').textContent=message;
        el('Error').hidden=!message;
    }
    function renderThread(){
        const messages=[];
        for(const {user,assistant,decision} of history()){
            const question=document.createElement('p'),answer=document.createElement('p');
            question.textContent=user;
            answer.textContent=assistant;
            messages.push(question,answer);
            if(decision!=='answer'){
                const note=document.createElement('small');
                note.textContent=decision==='applied'?'Applied':'Discarded';
                messages.push(note);
            }
        }
        thread.replaceChildren(...messages);
        thread.scrollTop=thread.scrollHeight;
    }
    function sync(){
        const manual=provider.value==='manual';
        provider.disabled=pending||!!handoff||!!candidate;
        el('Clear').disabled=provider.disabled||!history().length;
        thread.hidden=!!candidate||!!handoff||!history().length;
        el('Form').hidden=!!candidate||!!handoff;
        el('Form').inert=pending;
        el('Ideas').hidden=history().length>0;
        el('Handoff').hidden=!handoff||!!candidate;
        el('Handoff').inert=pending;
        el('Review').hidden=!candidate;
        el('Send').hidden=!!candidate;
        el('Send').disabled=pending;
        el('Send').textContent=pending?'Working…':handoff?'Preview reply':manual?'Prepare brief':'Send';
        el('Info').textContent=candidate?'Review in the monitor. Apply adds one undo step.':
            handoff?'Send the brief to your chat, then paste its reply above.':
            manual?'Copy a brief to ChatGPT or another assistant. No automatic sharing.':
            'Sends edit settings, timing and up to four recent exchanges to '+provider.selectedOptions[0].label+
            '. No media or filenames. Account usage may apply.';
    }
    function update(){
        sync();
        onState?.();
    }
    function clearHandoff(){
        handoff=null;
        el('Brief').value=el('Reply').value='';
    }
    function remember(user,assistant,decision){
        history().push({user,assistant,decision});
        if(history().length>4)history().shift();
        renderThread();
        prompt.value='';
        clearHandoff();
    }
    function finish(keep){
        if(!candidate)return;
        const {user,summary}=candidate;
        candidate=null;
        if(keep)apply();else discard();
        remember(user,summary,keep?'applied':'discarded');
        update();
        notify(keep?'Edit applied. Save the sequence to keep it.':'Edit discarded.');
    }
    function checkCut(data){
        const {tracks,master}=snapshot();
        if(master!==data.master||JSON.stringify(data.tracks)!==JSON.stringify(tracks))
            throw Error('The cut changed. Prepare a fresh brief for this version.');
    }
    async function send(){
        if(pending||candidate)return;
        showError();
        try{
            const data=handoff||{...snapshot(),prompt:prompt.value.trim(),provider:provider.value,history:history()};
            if(!data.prompt)throw Error('Ask a question or describe an edit first.');
            if(handoff){
                checkCut(data);
                if(!el('Reply').value.trim())throw Error('Paste the assistant’s JSON reply first.');
            }
            pending=true;update();
            if(!handoff&&data.provider==='manual'){
                const brief=await post('edit/brief',data);
                handoff=data;
                el('Brief').value=brief.prompt;
                el('Reply').value='';
                return;
            }
            const result=handoff?await post('edit/import',{...data,reply:el('Reply').value}):await post('edit',data);
            checkCut(data);
            if(!result.changes.length){
                remember(data.prompt,result.summary,'answer');
                return;
            }
            el('Summary').textContent=result.summary;
            el('Changes').replaceChildren(...result.changes.map(change=>{
                const item=document.createElement('li');
                item.textContent=change;
                return item;
            }));
            candidate={user:data.prompt,summary:result.summary};
            preview({tracks:result.tracks,master:result.master});
        }catch(e){
            candidate=null;
            showError(e.message);
        }finally{
            pending=false;update();
            if(!el('Error').hidden)el('Error').scrollIntoView({block:'nearest'});
            else if(candidate||handoff)root.scrollTop=0;
            else thread.scrollTop=thread.scrollHeight;
        }
    }

    provider.onchange=()=>{showError();renderThread();sync()};
    el('Clear').onclick=()=>{history().length=0;showError();renderThread();sync()};
    const examples=[
        'Add a short dissolve at each adjacent video cut. Keep the timing.',
        'Fade in the first and fade out the last clip on each audio track over half a second.'
    ];
    Array.from(el('Ideas').children).forEach((button,i)=>button.onclick=()=>{
        prompt.value=examples[i];prompt.focus();showError();
    });
    el('Copy').onclick=async()=>{
        try{await navigator.clipboard.writeText(el('Brief').value);notify('Edit brief copied.')}
        catch{el('Brief').select();notify('Copy the selected brief with Command-C or Control-C.')}
    };
    el('Back').onclick=()=>{clearHandoff();showError();sync();prompt.focus()};
    el('Send').onclick=send;
    el('Apply').onclick=()=>finish(true);
    el('Discard').onclick=()=>finish(false);
    for(const box of [prompt,el('Reply')]){
        box.oninput=()=>showError();
        box.onkeydown=e=>{
            if(!e.isComposing&&e.key==='Enter'&&(e.metaKey||e.ctrlKey)){
                e.preventDefault();send();
            }
        };
    }
    sync();
    return {busy:()=>pending,reviewing:()=>!!candidate,sync};
}
