import assert from 'node:assert/strict';
import test from 'node:test';
import {duration,locate,splitAt,trim,reorder,measure,frameAt} from '../camera/sequence.mjs';

const a=Object.freeze({shot:1,start:10,end:40});
const b=Object.freeze({media:'01'.repeat(16),start:2,end:17});
const c=Object.freeze({shot:1,start:90,end:91});
const clips=Object.freeze([a,b,c]);

test('program frame positions resolve across non-contiguous cuts and repeated shots',()=>{
    assert.equal(duration([]),0);
    assert.equal(duration(clips),46);
    assert.deepEqual(locate(clips,0),{index:0,clip:a,at:0,source:10});
    assert.deepEqual(locate(clips,29),{index:0,clip:a,at:0,source:39});
    assert.deepEqual(locate(clips,30),{index:1,clip:b,at:30,source:2});
    assert.deepEqual(locate(clips,44),{index:1,clip:b,at:30,source:16});
    assert.deepEqual(locate(clips,45),{index:2,clip:c,at:45,source:90});
    for(const n of [-1,1.5,46,47])assert.equal(locate(clips,n),null);
    assert.equal(locate([],0),null);
});

test('a split preserves every source frame including both sides of an edit',()=>{
    for(let pos=0;pos<duration(clips);pos++){
        const result=splitAt(clips,pos);
        assert.equal(duration(result),duration(clips));
        assert.equal(result.length,[0,30,45].includes(pos)?3:4);
        assert.equal(locate(result,pos).at,pos);
        for(let f=0;f<duration(clips);f++){
            const {clip,source}=locate(result,f),original=locate(clips,f);
            assert.equal(clip.shot??clip.media,original.clip.shot??original.clip.media);
            assert.equal(source,original.source);
        }
    }
    assert.equal(splitAt(clips,46),clips);
    assert.deepEqual(splitAt(clips,43).slice(1,3),[{...b,end:15},{...b,start:15}]);
});

test('trim clamps to source bounds, keeps at least one frame and preserves originals',()=>{
    assert.deepEqual(trim(a,'start',-12,48),{...a,start:0});
    assert.deepEqual(trim(a,'start',42,48),{...a,start:39});
    assert.deepEqual(trim(a,'end',88,48),{...a,end:48});
    assert.deepEqual(trim(a,'end',0,48),{...a,end:11});
    assert.equal(trim(a,'end',NaN,48),a);
    assert.deepEqual(trim(c,'start',90,91),c);
    assert.deepEqual(trim(b,'end',12,20),{...b,end:12});
    assert.equal(duration([trim(a,'end',23,48),b,c]),29);
});

test('reordering moves a clip and ripples all others without changing their cuts',()=>{
    assert.deepEqual(reorder(clips,2,0),[c,a,b]);
    assert.deepEqual(reorder(clips,0,2),[b,c,a]);
    assert.deepEqual(reorder(clips,1,2),[a,c,b]);
    assert.equal(reorder(clips,0,-1),clips);
    assert.equal(reorder(clips,1,3),clips);
    assert.equal(reorder(clips,0,0),clips);
    assert.equal(duration(reorder(clips,2,1)),46);
});

test('zoom and minimum clip width preserve frame-accurate pointer scrubbing',()=>{
    for(const width of [92,722,1936,4032]){
        const cells=measure(clips,width);
        assert.ok(cells.every(cell=>cell.w>=48));
        for(let f=0;f<duration(clips);f++){
            const cell=cells[locate(clips,f).index];
            assert.equal(frameAt(cells,cell.left+(f-cell.at+.5)*cell.px),f);
        }
        assert.equal(frameAt(cells,-10),0);
        assert.equal(frameAt(cells,cells[1].left),30);
        assert.equal(frameAt(cells,cells[2].left),45);
        assert.equal(frameAt(cells,1e6),45);
    }
    assert.deepEqual(measure([],100),[]);
    assert.equal(frameAt([],11),0);
});
