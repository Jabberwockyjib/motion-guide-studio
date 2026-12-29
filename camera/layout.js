// A split is horizontal (x) or vertical (y). Only proportions and panel IDs
// are saved. Content stays mounted so moving a pane keeps its live canvas.
const cameraNames={rail:'Shots', picture:'Preview', transport:'Timeline', pathPanel:'Camera path', inspector:'Camera'};
const limits={rail:[164,120],picture:[290,180],transport:[292,94],pathPanel:[286,154],inspector:[246,186]};
const cutNames={seqBin:'Sources',seqMonitor:'Program',seqInspector:'Inspector',seqAssistant:'Edit Co-Director',seqTimeline:'Edit timeline'};
Object.assign(limits,{seqBin:[178,135],seqMonitor:[290,205],seqInspector:[214,150],seqAssistant:[238,210],seqTimeline:[316,168]});
const gap=6;
const split=(axis,ratio,a,b)=>({axis,ratio,a,b});
const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));

export function defaultLayout(w,h,beside=false){
    w=Math.max(800,w);h=Math.max(480,h);
    const left=clamp(w*.165,180,265),right=clamp(w*.21,270,340);
    const upper=h-gap-clamp(h*.27,170,360);
    const center=beside
        ? split('y',1-98/(h-gap),split('x',.56,'picture','pathPanel'),'transport')
        : split('y',upper/(h-gap),split('y',1-98/(upper-gap),'picture','transport'),'pathPanel');
    return split('x',left/(w-gap),'rail',split('x',1-right/(w-left-2*gap),center,'inspector'));
}

export function sequenceLayout(w,h,stack=false){
    if(w<772){
        // Keep the chat beside the monitor when the editor is in a side pane.
        const lower=w<430?split('y',.4,'seqBin','seqInspector'):split('x',.44,'seqBin','seqInspector');
        if(w>=540&&!stack){
            return split('y',.39,split('x',.62,'seqMonitor','seqAssistant'),
                split('y',.58,'seqTimeline',lower));
        }
        return split('y',.24,'seqMonitor',split('y',.34,'seqTimeline',
            split('y',w<430?.61:.5,lower,'seqAssistant')));
    }
    // The stack preset trades space in the bin for a wider program monitor.
    const bin=clamp(w*.16,202,300),info=clamp(w*.16,228,300),chat=clamp(w*.20,264,360);
    const upper=h-gap-clamp(h*.382,246,460);
    const row=(left,width,right)=>split('x',clamp(width,.1,.9),left,right);
    const rest=w-bin-gap*2;
    const picture=stack||w<1170?'seqMonitor':row('seqMonitor',1-info/(rest-chat-gap),'seqInspector');
    const left=stack||w<1170?split('y',.43,'seqBin','seqInspector'):'seqBin';
    return split('y',clamp(upper/(h-gap),.12,.9),row(left,bin/(w-gap),
        row(picture,1-chat/rest,'seqAssistant')),'seqTimeline');
}

export function movePanel(tree,from,to,edge){
    if(from===to)return tree;
    function visit(node){
        if(typeof node==='string'){
            if(edge==='center')return node===from?to:node===to?from:node;
            if(node===from)return null;
            if(node!==to)return node;
            const axis=edge==='left'||edge==='right'?'x':'y';
            const fraction=from==='transport' && axis==='y' ? .22 : ['picture','seqMonitor'].includes(from) ? .6 : .42;
            return edge==='left'||edge==='top'
                ? split(axis,fraction,from,to) : split(axis,1-fraction,to,from);
        }
        const a=visit(node.a),b=visit(node.b);
        return a && b ? {...node,a,b} : a||b;
    }
    return visit(tree);
}

// Measure both child minimums before allocating pixels. A small window can
// temporarily use the responsive view without flattening a saved workspace.
export function arrange(tree,w,h){
    const panels={},dividers=[],sizes=new Map();
    function measure(node){
        if(typeof node==='string')return limits[node];
        const [aw,ah]=measure(node.a),[bw,bh]=measure(node.b);
        const size=node.axis==='x'?[aw+gap+bw,Math.max(ah,bh)]:[Math.max(aw,bw),ah+gap+bh];
        sizes.set(node,size);
        return size;
    }
    function place(node,x,y,w,h){
        if(typeof node==='string'){panels[node]={x,y,w,h};return}
        const horizontal=node.axis==='x',i=horizontal?0:1;
        const available=(horizontal?w:h)-gap;
        const min=(sizes.get(node.a)||limits[node.a])[i];
        const max=available-(sizes.get(node.b)||limits[node.b])[i];
        const size=clamp(Math.round(available*node.ratio),min,max);
        const rect=horizontal?{x:x+size,y,w:gap,h}:{x,y:y+size,w,h:gap};
        dividers.push({node,rect,min,max,size,available});
        if(horizontal){
            place(node.a,x,y,size,h);
            place(node.b,x+size+gap,y,available-size,h);
        }else{
            place(node.a,x,y,w,size);
            place(node.b,x,y+size+gap,w,available-size);
        }
    }
    const [minWidth,minHeight]=measure(tree);
    if(w<minWidth||h<minHeight)return null;
    place(tree,0,0,w,h);
    return {panels,dividers};
}

function position(el,{x,y,w,h}){
    Object.assign(el.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'});
}


export function setupLayout(saved,save,notify,sequence=false,compact=null){
    const names=sequence?cutNames:cameraNames;
    const describe=node=>typeof node==='string'?names[node]:describe(node.a)+', '+describe(node.b);
    const $=id=>document.getElementById(id);
    const main=sequence?$('cutRoom'):document.querySelector('main'),ids=Object.keys(names);
    const tool=id=>$(sequence?'seq'+id[0].toUpperCase()+id.slice(1):id);
    const height=()=>Math.max(main.clientHeight,!sequence?0:
        main.clientWidth<430?1350:main.clientWidth<540?1110:main.clientWidth<772?820:0);
    const preset=beside=>(sequence?sequenceLayout:defaultLayout)(main.clientWidth,height(),beside);
    const layout=tree=>arrange(tree,main.clientWidth,height());
    const overlay=document.createElement('div');
    overlay.className='dropPreview';overlay.hidden=true;main.append(overlay);
    const layouts=[saved,compact];
    let size=0,tree,state,drag,selected,suppressClick,queue=Promise.resolve();
    const bars=[];
    function persist(value){
        layouts[size]=value;
        const snapshot=structuredClone(value),small=size===1;
        queue=queue.then(()=>save(snapshot,small)).catch(()=>notify('Could not save layout. Check the local server.',true));
    }
    function refresh(){
        const desktop=main.clientWidth>=(sequence?316:900)&&!document.body.classList.contains('wide');
        if(!drag)size=sequence&&main.clientWidth<772?1:0;
        const custom=layouts[size];
        if((!desktop||!main.clientHeight)&&drag){finish(false);return}
        if(!drag)tree=custom||preset(false);
        state=desktop && layout(tree);
        if(desktop && !state && custom && !drag){
            tree=preset(false);
            state=layout(tree);
        }
        tool('arrange').hidden=!state;
        tool('sideBySide').disabled=!layout(preset(true));
        if(sequence)tool('sideBySide').hidden=main.clientWidth<540;
        main.classList.toggle('docked',!!state);
        if(!state){
            menu(false);
            for(const id of ids)$(id).removeAttribute('style');
            pick(null);
            return;
        }
        if(!sequence&&document.body.classList.contains('railOpen'))document.body.classList.remove('railOpen');
        for(const id of ids)position($(id),state.panels[id]);
        state.dividers.forEach(({node,rect,min,max,size},i)=>{
            const bar=bars[i],vertical=node.axis==='x';
            position(bar,rect);
            bar.setAttribute('aria-orientation',vertical?'vertical':'horizontal');
            bar.setAttribute('aria-label','Resize '+describe(node.a)+' and '+describe(node.b));
            bar.setAttribute('aria-valuemin',min);
            bar.setAttribute('aria-valuemax',max);
            bar.setAttribute('aria-valuenow',size);
            bar.setAttribute('aria-valuetext',size+' pixels');
        });
    }
    function pick(id){
        selected=id;
        for(const name of ids){
            $(name).classList.toggle('picked',name===id);
            $(name).querySelector('.grip').setAttribute('aria-pressed',name===id);
        }
    }
    function commit(next){
        pick(null);
        if(next && !layout(next)){notify('Widen the window to fit this layout.');refresh();return}
        persist(next);refresh();
    }
    function target(x,y){
        const box=main.getBoundingClientRect();
        x+=main.scrollLeft-box.left;y+=main.scrollTop-box.top;
        for(const [id,r] of Object.entries(state.panels)){
            if(id===drag.id)continue;
            const u=(x-r.x)/r.w,v=(y-r.y)/r.h;
            if(u<0||u>1||v<0||v>1)continue;
            const d=[u,1-u,v,1-v],near=Math.min(...d);
            const edge=near<.24?['left','right','top','bottom'][d.indexOf(near)]:'center';
            const next=movePanel(tree,drag.id,id,edge);
            const result=layout(next);
            const verb={center:'Swap with',left:'Left of',right:'Right of',top:'Above',bottom:'Below'};
            position(overlay,result?.panels[drag.id]||r);
            overlay.textContent=result?verb[edge]+' '+names[id]:'Needs more space';
            overlay.classList.toggle('blocked',!result);
            overlay.hidden=false;
            return result?next:null;
        }
        overlay.hidden=true;
        return null;
    }
    function start(e,el,details){
        if(!state||drag||e.button!==0||!e.isPrimary)return;
        if(details.divider){
            e.preventDefault();
            el.focus({preventScroll:true});
        }
        el.setPointerCapture(e.pointerId);
        drag={...details,el,pointer:e.pointerId,x:e.clientX,y:e.clientY};
        if(details.divider)el.classList.add('resizing');
    }
    function move(e){
        if(!drag||drag.pointer!==e.pointerId||!state)return;
        const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
        if(drag.divider){
            const {node,min,max,size,available}=drag.divider;
            node.ratio=clamp(size+(node.axis==='x'?dx:dy),min,max)/available;
            refresh();
        }else if(drag.moved||Math.hypot(dx,dy)>4){
            drag.moved=true;
            pick(drag.id);
            main.classList.add('moving');
            drag.next=target(e.clientX,e.clientY);
        }
    }
    function finish(accept){
        if(!drag)return;
        const last=drag;drag=null;
        suppressClick=last.moved||!accept;
        last.el.classList.remove('resizing');
        if(last.el.hasPointerCapture(last.pointer))last.el.releasePointerCapture(last.pointer);
        main.classList.remove('moving');overlay.hidden=true;
        if(last.divider){
            if(!accept)last.divider.node.ratio=last.ratio;
            else if(last.divider.node.ratio!==last.ratio)persist(tree);
        }else if(last.moved){
            pick(null);
            if(accept && last.next){commit(last.next);return}
        }
        refresh();
    }
    for(const id of ids){
        const pane=$(id),header=pane.querySelector('.bar');
        pane.classList.add('pane');
        const grip=document.createElement('button');
        grip.className='grip';grip.setAttribute('aria-label','Move '+names[id]);
        grip.setAttribute('aria-pressed','false');
        grip.title='Drag to dock or click two handles to swap';
        header.prepend(grip);
        header.onpointerdown=e=>{
            suppressClick=false;
            if(!e.target.closest('button,select,input,a,label'))start(e,header,{id});
            else if(grip.contains(e.target))start(e,grip,{id});
        };
        grip.onclick=e=>{
            if(suppressClick&&e.detail)return;
            if(selected&&selected!==id)commit(movePanel(tree,selected,id,'center'));
            else pick(selected?null:id);
        };
    }
    for(let i=0;i<ids.length-1;i++){
        const bar=document.createElement('div');
        bar.className='divider';bar.tabIndex=0;bar.setAttribute('role','separator');
        bar.title='Drag or use arrow keys to resize · Double-click to balance';
        bar.onpointerdown=e=>{
            const divider=state.dividers[i];
            start(e,bar,{divider,ratio:divider.node.ratio});
        };
        bar.ondblclick=()=>{state.dividers[i].node.ratio=.5;commit(tree)};
        bar.onkeydown=e=>{
            const {node,min,max,size,available}=state.dividers[i];
            const keys=node.axis==='x'?['ArrowLeft','ArrowRight']:['ArrowUp','ArrowDown'];
            if(!keys.includes(e.key))return;
            e.preventDefault();
            e.stopPropagation();
            const step=e.shiftKey?40:10;
            node.ratio=clamp(size+(e.key===keys[0]?-step:step),min,max)/available;
            commit(tree);
        };
        bars.push(bar);main.append(bar);
    }
    main.addEventListener('pointermove',move);
    main.addEventListener('pointerup',e=>{if(drag?.pointer===e.pointerId)finish(true)});
    main.addEventListener('pointercancel',e=>{if(drag?.pointer===e.pointerId)finish(false)});
    main.addEventListener('lostpointercapture',e=>{if(drag?.pointer===e.pointerId)finish(false)});
    window.addEventListener('blur',()=>finish(false));
    function menu(open){
        tool('layoutOptions').hidden=!open;
        tool('layoutButton').setAttribute('aria-expanded',open);
    }
    tool('layoutButton').onclick=()=>menu(tool('layoutOptions').hidden);
    tool('sideBySide').onclick=()=>commit(preset(true));
    tool('resetLayout').onclick=()=>commit(null);
    document.addEventListener('click',e=>{
        if(!tool('layoutButton').contains(e.target))menu(false);
        if(selected&&!e.target.closest('.grip'))pick(null);
    });
    document.addEventListener('keydown',e=>{
        if(main.hidden)return;
        if(e.key==='Escape' && (selected||drag||!tool('layoutOptions').hidden)){
            finish(false);pick(null);menu(false);e.preventDefault();
        }else if(drag || (e.key===' '&&e.target.closest('.grip,#arrange,#seqArrange')))e.stopPropagation();
    });
    // Switching to stacked panels changes the height of main itself. Apply
    // that change outside the observer delivery that detected the new width.
    new ResizeObserver(()=>requestAnimationFrame(refresh)).observe(main);
    new MutationObserver(refresh).observe(document.body,{attributes:true,attributeFilter:['class']});
    refresh();
}
