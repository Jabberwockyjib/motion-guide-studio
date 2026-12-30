import assert from 'node:assert/strict';
import test from 'node:test';
import {bounds,cut,duplicate,endOf,hit,insert,keyOf,length,move,newTrack,ordered,range,retime,
        snap,split,swap,tail,total} from '../camera/tracks.mjs';

const video=()=>newTrack([],'video');
const shot=(at,start,end,id=1)=>({at,start,end,shot:id});
const starts=t=>t.clips.map(c=>c.at);
function sequence(){
    const t=video();
    t.clips=[shot(2,0,6),shot(12,10,30,2),shot(36,4,12,3)];
    return t;
}

test('the upper video layer displays first, audio stays in mixer order and new channels start neutral',()=>{
    const tracks=[];
    const a=newTrack(tracks,'audio'),base=newTrack(tracks,'video');
    const b=newTrack(tracks,'audio'),above=newTrack(tracks,'video');
    assert.deepEqual(ordered(tracks),[above,base,a,b]);
    assert.deepEqual(tracks.map(t=>t.id),['v1','v2','a1','a2']);
    assert.deepEqual([b.gain,b.pan,b.solo,b.mute,b.locked],[1,0,false,false,false]);
    assert.equal(total(tracks),0);
    const take=range({shot:3,frames:12}),sound=range({id:'wind',frames:22});
    assert.equal(keyOf(take),3);
    assert.equal(keyOf(sound),'wind');
    insert(base,{...take,at:0});
    insert(above,{...take,at:2});
    insert(a,{...sound,at:7});
    assert.equal(total(tracks),29);
    assert.equal(tail(b),0);
});

test('insertion returns the new selection, with exact cuts and no selection in gaps',()=>{
    const t=video();
    assert.equal(insert(t,shot(15,0,5)),0);
    assert.equal(insert(t,shot(1,8,12)),0);
    assert.equal(insert(t,shot(5,1,2)),1);
    assert.deepEqual(starts(t),[1,5,15]);
    assert.deepEqual([-1,0,1,4,5,6,14,15,19,20].map(f=>hit(t,f)),[-1,-1,0,0,1,-1,-1,2,2,-1]);
    for(const c of [shot(0,0,2),shot(5,4,6),shot(2,0,1),shot(4,0,13)])
        assert.throws(()=>insert(t,c),/overlap/);
    assert.deepEqual(starts(t),[1,5,15]);
});

test('invalid ranges, non-integer frames and empty splits are rejected',()=>{
    const t=sequence();
    for(const x of [-1,.5,NaN,Infinity]){
        assert.throws(()=>insert(video(),shot(x,0,20)));
        assert.throws(()=>insert(video(),shot(0,x,20)));
        assert.throws(()=>insert(video(),shot(0,0,x)));
        assert.throws(()=>retime(structuredClone(t),1,x,20,true));
        assert.throws(()=>retime(structuredClone(t),1,0,x,true));
    }
    for(const frame of [12,12.5,NaN,32])assert.throws(()=>split(structuredClone(t),1,frame));
    assert.throws(()=>insert(video(),shot(0,0,0)));
    assert.throws(()=>retime(t,1,12,11,true));
    // The left neighbor forces the earliest possible source frame to 6.
    assert.throws(()=>retime(t,1,0,4,false));
    assert.deepEqual(t,sequence());
});

test('ripple trims and removal preserve every preexisting gap on this lane',()=>{
    const t=sequence();
    retime(t,1,14,27,true);
    assert.deepEqual(starts(t),[2,12,29]);
    assert.equal(endOf(t.clips[1]),25);
    retime(t,1,4,30,true);
    assert.deepEqual(starts(t),[2,12,42]);
    cut(t,1,true);
    assert.deepEqual(starts(t),[2,16]);
    assert.equal(tail(t),24);
});

test('with ripple off, remaining source frames stay in sync and trims respect both neighbors',()=>{
    const t=sequence();
    const offset=()=>t.clips[1].at-t.clips[1].start;
    retime(t,1,15,25,false);
    assert.equal(offset(),2);
    assert.deepEqual(starts(t),[2,17,36]);
    retime(t,1,0,34,false);
    assert.equal(offset(),2);
    assert.equal(t.clips[1].start,6);
    assert.equal(t.clips[1].at,endOf(t.clips[0]));
    assert.equal(endOf(t.clips[1]),t.clips[2].at);
    assert.throws(()=>retime(structuredClone(t),1,6,35,false),/Ripple/);
    cut(t,1,false);
    assert.deepEqual(starts(t),[2,36]);
    const first=video();
    first.clips=[shot(4,10,20)];
    retime(first,0,0,20,false);
    assert.deepEqual(first.clips,[shot(0,6,20)]);
});

test('every possible split preserves the source mapping and trims the transition to the left half',()=>{
    const c={...shot(5,12,36),transition:'wipe',duration:8,opacity:.65};
    for(let frame=c.at+1;frame<endOf(c);frame++){
        const t=video();
        insert(t,{...c});
        split(t,0,frame);
        const [a,b]=t.clips;
        assert.equal(endOf(a),b.at);
        assert.equal(a.end,b.start);
        assert.equal(a.duration,Math.min(8,length(a)));
        assert.equal(a.transition,'wipe');
        assert.equal(b.transition,undefined);
        assert.equal(b.duration,undefined);
        assert.equal(tail(t),endOf(c));
        for(let f=c.at;f<endOf(c);f++){
            const part=t.clips[hit(t,f)];
            assert.equal(part.opacity,.65);
            assert.equal(part.start+f-part.at,c.start+f-c.at);
        }
    }
});

test('audio splits preserve gain and pan while keeping fades at the outside edges',()=>{
    const t=newTrack([],'audio');
    t.pan=-.4;
    insert(t,{media:'air',at:12,start:6,end:26,gain:.8,fadeIn:11,fadeOut:14});
    split(t,0,20);
    assert.deepEqual(t.clips,[
        {media:'air',at:12,start:6,end:14,gain:.8,fadeIn:8},
        {media:'air',at:20,start:14,end:26,gain:.8,fadeOut:12}
    ]);
    retime(t,1,14,18,false);
    assert.equal(t.clips[1].fadeOut,4);
    assert.equal(t.pan,-.4);
});

test('reordering preserves gaps between slots and moving to a new layer keeps the source trim',()=>{
    const t=sequence(),above=video();
    swap(t,2,0);
    assert.deepEqual(t.clips,[shot(2,4,12,3),shot(14,0,6),shot(24,10,30,2)]);
    assert.equal(tail(t),44);
    swap(t,0,2);
    assert.deepEqual(t,sequence());
    insert(above,shot(0,0,5));
    assert.equal(move(t,1,above,5),1);
    assert.deepEqual(above.clips[1],shot(5,10,30,2));
    assert.deepEqual(starts(t),[2,36]);
    assert.equal(move(above,0,above,25),1);
    assert.deepEqual(starts(above),[5,25]);
    assert.throws(()=>move(t,0,newTrack([],'audio'),0),/matching/);
});

test('locked tracks reject changes including drag in either direction',()=>{
    const t=sequence();
    t.locked=true;
    const before=structuredClone(t);
    for(const action of [
        ()=>insert(t,shot(50,0,4)),()=>move(t,1,video(),0),()=>move(sequence(),0,t,45),
        ()=>split(t,0,3),()=>retime(t,0,0,5,true),()=>cut(t,1,true),()=>swap(t,1,2)
    ])assert.throws(action,/Unlock/);
    assert.deepEqual(t,before);
});

test('snapping aligns either edge to clips, zero or playhead within a zoom-dependent radius',()=>{
    const t=video();
    t.clips=[shot(20,0,10),shot(60,0,10)];
    const drag=(at,px=2,ignore)=>snap(t,at,6,px,45,ignore);
    assert.equal(drag(2),0);
    assert.equal(drag(18),20);
    assert.equal(drag(25),24);
    assert.equal(drag(40),39);
    assert.equal(drag(47),45);
    assert.equal(drag(53),54);
    assert.equal(drag(18,4),18);
    assert.equal(drag(18,2,t.clips[0]),18);
});

test('track, clip and duration limits accept their exact boundary',()=>{
    const tracks=[];
    for(let i=0;i<32;i++)newTrack(tracks,'video');
    assert.throws(()=>newTrack(tracks,'audio'),/32 tracks/);
    const t=tracks[0];
    for(let i=0;i<500;i++)insert(t,shot(i,0,1));
    t.clips[499].at=24*600-1;
    bounds(tracks,24);
    assert.throws(()=>bounds(tracks,23),/10 minutes/);
    insert(tracks[1],shot(0,0,1));
    assert.throws(()=>bounds(tracks,24),/500 clips/);
});

test('linked clips keep their film and revision through trims, splits and moves',()=>{
    const tracks=[],v1=newTrack(tracks,'video'),v2=newTrack(tracks,'video');
    const link={film:'coast',shot:1,source:'a'.repeat(64)};
    const src={...link,name:'View',frames:20,first:48};
    assert.equal(keyOf(src),'coast:1');
    assert.equal(keyOf({shot:1}),1);
    assert.equal(keyOf({id:'asset'}),'asset');
    assert.deepEqual(range(src),{...link,start:0,end:20});
    insert(v1,{...range(src),at:0});
    retime(v1,0,2,16,true);
    split(v1,0,6);
    move(v1,1,v2,8);
    assert.deepEqual(v1.clips,[{...link,at:0,start:2,end:8}]);
    assert.deepEqual(v2.clips,[{...link,at:8,start:8,end:16}]);
});

test('duplicate snapshots current live edits, including independent copies of a copy',()=>{
    const t=sequence(),original=structuredClone(t.clips[0]);
    const host={1:{keys:{0:[1,0,0,0,0,0,24,0]},segments:{0:'gentle'}}};
    const copy=duplicate(t,0,()=>host);
    assert.deepEqual(starts(t),[2,8,18,42]);
    assert.deepEqual(t.clips[0],original);
    assert.deepEqual(copy,{...original,at:8,take:{id:copy.take.id,edit:host[1]}});
    assert.match(copy.take.id,/^[0-9a-f]{32}$/);
    copy.take.edit.keys[0][6]=35;
    host[1].segments[0]='smoother';
    const third=duplicate(t,1,()=>host);
    assert.notEqual(copy.take.id,third.take.id);
    assert.deepEqual(third.take.edit,copy.take.edit);
    third.take.edit.keys[0][6]=85;
    assert.equal(host[1].keys[0][6],24);
    assert.equal(copy.take.edit.keys[0][6],35);
    assert.equal(third.take.edit.segments[0],'gentle');
    assert.equal(keyOf(third),1);
});

test('linked shot duplicate, split and move retain source identity with distinct camera takes',()=>{
    const source={...shot(0,2,12),film:'coast',source:'a'.repeat(64)};
    const base=video(),upper=video();
    base.clips.push(source);
    const linked={coast:{1:{keys:{2:[1,1,1,0,0,0,42,0]}}}};
    const copy=duplicate(base,0,()=>({}),()=>linked);
    linked.coast[1].keys[2][6]=36;
    assert.equal(copy.take.edit.keys[2][6],42);
    split(base,1,13);
    const left=base.clips[1],right=base.clips[2];
    assert.equal(left.take.id,copy.take.id);
    assert.notEqual(left.take.id,right.take.id);
    assert.deepEqual(left.take.edit,right.take.edit);
    right.take.edit.keys[2][6]=70;
    assert.equal(left.take.edit.keys[2][6],42);
    move(base,2,upper,0);
    assert.equal(upper.clips[0].take.id,right.take.id);
    assert.equal(keyOf(upper.clips[0]),'coast:1');
    assert.equal(upper.clips[0].source,source.source);
    assert.equal(upper.clips[0].take.edit.keys[2][6],70);
});

test('pristine take stays scripted, fixed media stays fixed and locked clips reject duplication',()=>{
    const t=video();
    t.clips=[shot(0,3,8),{at:5,start:1,end:4,media:'video'}];
    const copy=duplicate(t,0,()=>({}));
    assert.equal(copy.take.edit,null);
    assert.equal(duplicate(t,1,()=>({1:{keys:{}}})).take.edit,null);
    assert.deepEqual(duplicate(t,3),{at:18,start:1,end:4,media:'video'});
    t.locked=true;
    assert.throws(()=>duplicate(t,1),/Unlock/);
    assert.equal(t.clips.length,5);
});
