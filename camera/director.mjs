// The editor owns the camera. A candidate only supplies a second read-only
// preview until Apply move hands a complete shot edit back to the undo stack.
import {bake, valid} from './path.mjs';

const $=id=>document.getElementById(id);
const ideas=[
    'Ease closer to the subject in the first half. Settle into the existing framing by the end.',
    'Make a subtle arc around the subject, keeping it centered and the horizon level.',
    'Begin close to the subject, then rise and pull back for a wide reveal. Keep the move smooth.'
];
const coords=p=>p.map(x=>Number(x.toFixed(2))).join('   ');

export function setupDirector({project,post,notify,context,redraw,seek,play,stop,review,apply}){
    let prefs, shot, busy=false, candidate, showAI=false, handoff;
    const byShot=new Map();
    const selector=$('dirProvider'),form=$('dirForm'),panel=$('director');
    const providers=project.providers;
    for(const el of selector.options){
        if(el.value!=='manual'&&!providers[el.value]){
            el.disabled=true;
            el.textContent+=' (not found)';
        }
    }
    selector.value=providers.claude?'claude':providers.codex?'codex':'manual';

    function showError(message){
        $('dirError').textContent=message;
        $('dirError').hidden=!message;
    }
    function controls(){
        const manual=selector.value==='manual', assistant=selector.selectedOptions[0].label;
        $('review').hidden=!candidate;
        form.hidden=!!candidate||!!handoff;
        form.inert=busy;
        $('dirFooter').hidden=!!candidate;
        $('handoff').hidden=!handoff;
        $('handoff').inert=busy;
        $('suggest').disabled=busy;
        $('suggest').classList.toggle('waiting',busy);
        $('suggest').lastChild.textContent=busy?'Working…':handoff?'Preview reply':manual?'Prepare brief':'Suggest move';
        $('dirInfo').textContent=busy?'You can scrub or play the shot while you wait.':
            manual?'Copy the brief into your IDE, then paste the reply here. No automatic send.':
            'Sends your direction, shot details and camera samples to '+assistant+'. No footage or code. Account usage may apply.';
    }
    function drawLocks(){
        const chips=Array.from(prefs.locked).sort((a,b)=>a-b).map(i=>{
            const b=document.createElement('button');
            b.textContent='F '+i+'  ×';b.title='Unlock frame '+i;
            b.setAttribute('aria-label',b.title);
            b.onclick=()=>{prefs.locked.delete(i);drawLocks()};
            return b;
        });
        $('locks').replaceChildren(...chips);
        redraw();
    }
    function sync(){
        const {film,take,id,frame,pose,base,edit}=context();
        const key=film+'/'+id+'/'+(take||'');
        if(key!==shot){
            shot=key;handoff=null;
            $('reply').value='';$('brief').value='';
            const last=base.length-1;
            if(!byShot.has(key))byShot.set(key,{locked:new Set(last>1?[0,last]:[]),start:0,end:last,text:''});
            prefs=byShot.get(key);
            $('dirIn').max=$('dirOut').max=last;
            $('dirIn').value=prefs.start;$('dirOut').value=prefs.end;
            $('direction').value=prefs.text;
            showError('');controls();drawLocks();panel.scrollTop=0;
        }
        if(panel.hidden)return;
        $('dirFrame').textContent='Shot '+String(id).padStart(2,'0')+'  /  F '+frame;
        $('dirLens').textContent=Number(pose[6].toFixed(1))+' mm  ·  '+Number(pose[7].toFixed(1))+'°';
        $('dirXYZ').textContent=coords(pose.slice(0,3));
        $('dirAim').textContent=coords(pose.slice(3,6));
        $('lockFrame').lastChild.textContent=(prefs.locked.has(frame)?'Unlock':'Lock')+' frame '+frame;
        $('lockKeys').disabled=!Object.keys(edit?.keys||{}).length;
    }
    function setRange(start,end){
        prefs.start=start;prefs.end=end;
        $('dirIn').value=start;$('dirOut').value=end;
        redraw();
    }
    function readRange(){
        const start=$('dirIn').valueAsNumber,end=$('dirOut').valueAsNumber;
        if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end>=context().base.length||end<start)
            throw Error('Enter an ordered frame range within this shot.');
        return {start,end};
    }
    function payload(){
        const {frame,id,edit}=context();
        const range=readRange();
        const prompt=$('direction').value.trim();
        if(!prompt)throw Error('Describe a camera move or choose an idea first.');
        return {...range,shot:id,frame,edit:edit||null,provider:selector.value,prompt,locked:[...prefs.locked]};
    }
    function compare(useAI){
        if(!candidate)return;
        showAI=useAI;
        for(const [id,active] of [['takeMine',!useAI],['takeAI',useAI]]){
            $(id).setAttribute('aria-pressed',active);$(id).classList.toggle('active',active);
        }
        review(useAI?candidate:null);
    }
    function stage(reply,data){
        const {base,poses}=context();
        const path=bake(base,reply.edit);
        if(!path.every(valid))throw Error('This move has an invalid camera position.');
        const changes=[];
        for(let i=0;i<base.length;i++){
            const changed=path[i].some((x,k)=>Math.abs(x-poses[i][k])>1e-7);
            if(!changed)continue;
            if(i<data.start||i>data.end||prefs.locked.has(i))
                throw Error('The suggestion changed a protected frame. Your move was kept.');
            changes.push(i);
        }
        if(!changes.length)throw Error('The proposal matches your camera. Try a more specific direction.');
        candidate={edit:reply.edit,poses:path,start:data.start,end:data.end};
        $('takeName').textContent='Proposed move';
        $('takeNote').textContent=reply.summary;
        const highlights=Object.keys(reply.edit.keys).map(Number).filter(i=>changes.includes(i));
        const markers=highlights.length?highlights:[changes[Math.floor(changes.length/2)]];
        $('takeKeys').replaceChildren(...markers.slice(0,16).map(i=>{
            const b=document.createElement('button');b.textContent='F '+i;b.onclick=()=>seek(i);return b;
        }));
        $('takeSwitch').hidden=false;
        stop();compare(true);
        // Don't land the comparison on an unchanged, locked endpoint.
        if(!changes.includes(context().frame))seek(markers[Math.floor((markers.length-1)/2)]);
        panel.scrollTop=0;
    }
    function finish(keep){
        if(!candidate)return;
        const edit=candidate.edit;
        candidate=null;handoff=null;
        $('takeSwitch').hidden=true;
        $('reply').value='';$('brief').value='';
        controls();stop();review(null);
        if(keep)apply(edit);
        notify(keep?(context().take?'Move applied. Save take to keep it.':'Move applied. Save path to keep it.'):
            'Proposal discarded. Your camera is unchanged.');
    }
    async function suggest(){
        if(busy||candidate)return;
        showError('');stop();
        try{
            const data=handoff||payload();
            if(handoff&&JSON.stringify(context().edit||null)!==JSON.stringify(data.edit))
                throw Error('The camera changed. Prepare a new brief before previewing.');
            busy=true;controls();redraw();
            if(handoff){
                const reply=await post('director/import',{...data,reply:$('reply').value});
                stage(reply,data);
            }else if(data.provider==='manual'){
                const brief=await post('director/brief',data);
                handoff=structuredClone(data);$('brief').value=brief.prompt;
                $('reply').value='';panel.scrollTop=0;
            }else{
                stage(await post('director',data),data);
            }
        }catch(e){showError(e.message)}
        finally{
            busy=false;controls();redraw();
            if(!$('dirError').hidden)$('dirError').scrollIntoView({block:'nearest'});
        }
    }
    $('direction').oninput=()=>{prefs.text=$('direction').value;showError('')};
    Array.from($('ideas').children).forEach((b,i)=>b.onclick=()=>{
        const text=$('direction');
        text.value=prefs.text=ideas[i];text.focus();showError('');
    });
    $('direction').onkeydown=e=>{
        if((e.metaKey||e.ctrlKey)&&e.key==='Enter'){e.preventDefault();suggest()}
    };
    $('dirIn').onchange=$('dirOut').onchange=()=>{
        try{const {start,end}=readRange();setRange(start,end);showError('')}
        catch(e){showError(e.message)}
    };
    $('setIn').onclick=()=>setRange(context().frame,Math.max(prefs.end,context().frame));
    $('setOut').onclick=()=>setRange(Math.min(prefs.start,context().frame),context().frame);
    $('allFrames').onclick=()=>setRange(0,context().base.length-1);
    $('lockFrame').onclick=()=>{
        const i=context().frame;
        if(prefs.locked.has(i))prefs.locked.delete(i);else prefs.locked.add(i);
        drawLocks();
    };
    $('lockKeys').onclick=()=>{
        for(const id of Object.keys(context().edit?.keys||{}))prefs.locked.add(Number(id));
        drawLocks();
    };
    selector.onchange=()=>{showError('');controls()};
    $('copyBrief').onclick=async()=>{
        try{await navigator.clipboard.writeText($('brief').value);notify('Camera brief copied.')}
        catch{ $('brief').select();notify('Press ⌘ C to copy the selected brief.') }
    };
    $('backToBrief').onclick=()=>{handoff=null;showError('');controls()};
    $('suggest').onclick=suggest;
    $('takeMine').onclick=()=>compare(false);
    $('takeAI').onclick=()=>compare(true);
    $('playTake').onclick=()=>play(candidate.start,candidate.end);
    $('accept').onclick=()=>finish(true);
    $('reject').onclick=()=>finish(false);
    return {
        sync, toggle:()=>compare(!showAI),
        get reviewing(){return !!candidate},
        get frozen(){return busy||!!candidate},
        get locked(){return prefs?.locked},
        get range(){return prefs}
    };
}
