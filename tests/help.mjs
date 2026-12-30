import assert from 'node:assert/strict';
import test from 'node:test';
import {findTopics,positionGuide,tutorialCue} from '../camera/help.mjs';

test('Help searches headings, synonyms and body text without treating C++ as a regular expression',()=>{
    const all=findTopics('');
    assert.ok(all.length>=8);
    for(const query of ['C++    3D','audio prompts','MP4','duplicate lens','shift','shortcuts','unavailable','Claude Code']){
        assert.ok(findTopics(query).length>0,query);
    }
    assert.equal(findTopics('C++ fps').length,1);
    assert.ok(findTopics('Save PROJECT').includes('Save and reopen a project'));
    assert.deepEqual(findTopics('no-such-source'),[]);
});

test('walkthrough follows a live selection into the independent camera and back to the cut',()=>{
    const selected={sequence:true,live:true,selected:true};
    const copy={...selected,copied:true,hasTake:true};
    const editing={editing:true};
    const target=(step,state)=>tutorialCue(step,state)[0];
    assert.equal(target(0,{}),'#sequenceTab');
    assert.match(target(0,{sequence:true}),/seq-plus/);
    assert.equal(target(1,selected),'#seqCopy');
    assert.match(target(1,{...selected,locked:true}),/seq-strip/);
    assert.equal(target(2,copy),'#seqCamera');
    assert.equal(target(2,{...selected,hasTake:true}),'.seq-live.seq-take');
    assert.equal(target(2,editing),'#cameraFilm');
    assert.equal(target(3,{...editing,directing:true}),'#cameraTab');
    assert.equal(target(3,editing),'#lenses');
    assert.equal(target(4,editing),'#map');
    assert.equal(target(5,editing),'#sequenceTab');
    assert.equal(target(5,copy),'#seqPlay');
    assert.equal(target(6,copy),'#projectsOpen');
    for(const step of [2,3,4]){
        for(const state of [{},selected,{sequence:true},{directing:true}]){
            assert.doesNotMatch(target(step,state),/^#(lenses|map|seqCamera)$/);
        }
    }
});

test('tutorial stays on screen and leaves the indicated tool clear',()=>{
    for(const [width,height,box] of [
        [1120,640,{left:5,right:88,top:75,bottom:96}],
        [1200,920,{left:910,right:1190,top:300,bottom:350}],
        [390,650,{left:110,right:182,top:287,bottom:326}],
        [390,730,{left:0,right:390,top:530,bottom:728}],
        [300,410,{left:120,right:246,top:1,bottom:42}]
    ]){
        const w=Math.min(width-16,304),h=190;
        const [x,y]=positionGuide(box,w,h,width,height);
        assert.ok(x>=8&&x+w<=width-8&&y>=8&&y+h<=height-8);
        assert.ok(x>=box.right||x+w<=box.left||y>=box.bottom||y+h<=box.top);
    }
});
