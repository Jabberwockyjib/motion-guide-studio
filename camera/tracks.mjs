// Track time and source ranges are integer frames with exclusive ends.
// Operations mutate an isolated draft. The caller commits it as one history step.
export const clamp=(x,low,high)=>Math.min(high,Math.max(low,x));
export const length=c=>c.end-c.start;
export const endOf=c=>c.at+length(c);
export const tail=t=>t.clips.length?endOf(t.clips.at(-1)):0;
export const total=tracks=>Math.max(0,...tracks.map(tail));
export const ordered=tracks=>[...tracks.filter(t=>t.kind==='video').reverse(),...tracks.filter(t=>t.kind==='audio')];
// Shot numbers are local to their film. Imported media IDs are opaque hex strings.
export const keyOf=c=>c.film ? c.film+':'+c.shot : c.shot??c.media??c.id;
// A null take edit explicitly keeps the scripted motion, even if the source
// camera is changed later. Other clips continue following their film's path.
export function cameraEdit(c,getEdits,getLinkedEdits){
    if(c.take)return c.take.edit;
    const edits=c.film?getLinkedEdits()[c.film]:getEdits();
    if(!edits)throw Error('Missing camera settings for a linked film.');
    return edits[c.shot]??null;
}
function newTake(edit){
    return {id:crypto.randomUUID().replaceAll('-',''),edit:structuredClone(edit)};
}
export function duplicate(t,i,getEdits,getLinkedEdits){
    const clips=writable(t).clips,c=clips[i];
    if(!c)throw Error('Select a clip to duplicate.');
    const item={...c,at:endOf(c)};
    if(c.shot)item.take=newTake(cameraEdit(c,getEdits,getLinkedEdits));
    for(const other of clips.slice(i+1))other.at+=length(c);
    clips.splice(i+1,0,item);
    return item;
}
export function range(s){
    const ref=s.shot ? {shot:s.shot} : {media:s.id};
    if(s.film)Object.assign(ref,{film:s.film,source:s.source});
    return {...ref,start:0,end:s.frames};
}
export const hit=(t,f)=>t.clips.findIndex(c=>c.at<=f&&endOf(c)>f);
export function newTrack(tracks,kind){
    if(tracks.length>=32)throw Error('The timeline already has 32 tracks.');
    let n=1;
    while(tracks.some(t=>t.id===kind[0]+n))n++;
    const t={id:kind[0]+n,kind,name:(kind==='audio'?'Audio ':'Video ')+n,
        gain:1,pan:0,mute:false,solo:false,locked:false,clips:[]};
    const a=tracks.findIndex(t=>t.kind==='audio');
    tracks.splice(kind==='video'&&a>=0?a:tracks.length,0,t);
    return t;
}
export function writable(t){
    if(!t||t.locked)throw Error('Unlock the track first.');
    return t;
}
export function insert(t,c){
    writable(t);
    if(![c.at,c.start,c.end].every(Number.isInteger)||c.at<0||c.end<=c.start||c.start<0)throw Error('Invalid frame range.');
    if(t.clips.some(o=>o.at<endOf(c)&&endOf(o)>c.at))throw Error('Clips overlap. Choose a gap or another track.');
    t.clips.push(c);
    t.clips.sort((a,b)=>a.at-b.at);
    return t.clips.indexOf(c);
}
export function move(t,index,to,at){
    if(t.kind!==to.kind)throw Error('Choose a matching track type.');
    const [c]=writable(t).clips.splice(index,1);
    return insert(to,{...c,at});
}
export function swap(t,i,j){
    const a=writable(t).clips;
    if(!a[i]||!a[j]||i===j)return;
    const gaps=a.map((c,k)=>c.at-(k?endOf(a[k-1]):0));
    a.splice(j,0,...a.splice(i,1));
    a.forEach((c,k)=>{c.at=gaps[k]+(k?endOf(a[k-1]):0)});
}
export function fit(c){
    for(const field of ['fadeIn','fadeOut','duration']){
        if(field in c)c[field]=Math.min(c[field],length(c));
    }
    return c;
}
export function split(t,i,frame){
    const c=writable(t).clips[i];
    if(!c||!Number.isInteger(frame)||frame<=c.at||frame>=endOf(c))throw Error('Place the playhead inside a clip.');
    const at=c.start+frame-c.at, a=fit({...c,end:at}),b=fit({...c,start:at,at:frame});
    if(c.take)b.take=newTake(c.take.edit);
    delete a.fadeOut;
    delete b.fadeIn;delete b.transition;delete b.duration;
    t.clips.splice(i,1,a,b);
}
export function retime(t,i,start,end,ripple){
    if(![start,end].every(Number.isInteger)||start<0||end<=start)throw Error("Invalid frame range.");
    const a=writable(t).clips,c=a[i];
    // With ripple off, trimming the head leaves surviving frames in sync.
    if(!ripple){
        const left=i?endOf(a[i-1]):0;
        start=Math.max(start,c.start+left-c.at);
        if(end<=start)throw Error("Invalid frame range.");
        c.at+=start-c.start;
    }
    const delta=(end-start)-length(c);
    if(ripple)for(const next of a.slice(i+1))next.at+=delta;
    else if(a[i+1]&&endOf(c)+delta>a[i+1].at)throw Error('Trim the next clip or enable Ripple first.');
    fit(Object.assign(c,{start,end}));
}
export function cut(t,i,ripple){
    const [c]=writable(t).clips.splice(i,1);
    if(ripple)for(const next of t.clips.slice(i))next.at-=length(c);
}
export function bounds(tracks,fps){
    if(tracks.reduce((n,t)=>n+t.clips.length,0)>500)throw Error('The timeline supports up to 500 clips.');
    if(total(tracks)>600*fps)throw Error('Keep the sequence within 10 minutes.');
}
// Snap starts and ends to nearby edits without scaling short clips differently.
export function snap(t,at,n,px,frame,ignore){
    let result=at,best=7;
    for(const edge of [0,frame,...t.clips.filter(c=>c!==ignore).flatMap(c=>[c.at,endOf(c)])]){
        for(const f of [edge,edge-n]){
            const distance=Math.abs(f-at)*px;
            if(f>=0&&distance<best){result=f;best=distance}
        }
    }
    return result;
}
