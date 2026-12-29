// Orthographic projections of the same frame, in metres. The map's zoom and
// pan are intentionally independent of the camera that records the shot.
const cyan='#64d9ed', gold='#f2b86f';
const planes = {top:[0,2], side:[2,1], front:[0,1]};
const axis='XYZ';
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));

export function surface(canvas) {
    const {width:w,height:h} = canvas.getBoundingClientRect();
    const scale=window.devicePixelRatio || 1;
    const ctx=canvas.getContext('2d');
    if (canvas.width!==Math.round(w*scale) || canvas.height!==Math.round(h*scale)) {
        canvas.width=Math.round(w*scale);
        canvas.height=Math.round(h*scale);
    }
    ctx.setTransform(scale,0,0,scale,0,0);
    ctx.clearRect(0,0,w,h);
    return {ctx,w,h};
}

export function pathMap(canvas, begin, change, end, seek) {
    let plane='side', view, input, drag, mesh, backdrop;
    let width, height, eye, goal, handles=[];
    function fit() {
        view=null;
        draw();
    }
    function scene(ctx, project, u, v) {
        // Sample the set, omitting sky, ground and background. Build the dim
        // silhouette only when the geometry or the projection changes.
        if (!mesh) return;
        if (!backdrop) {
            backdrop=document.createElement('canvas');
            backdrop.width=width; backdrop.height=height;
            const g=backdrop.getContext('2d');
            const data=new Float32Array(mesh,48), ids=new Uint32Array(mesh,48);
            const jump=11*Math.ceil(data.length/(11*12000));
            g.strokeStyle='#6891ad4a'; g.lineWidth=.65;
            g.fillStyle='#253441';g.beginPath();
            for(let i=0;i<data.length;i+=jump){
                const group=ids[i+7];
                if(!group || group===11) continue;
                const [x,y]=project(data[i+u],data[i+v]);
                if(x < -50 || x > width+50 || y < -50 || y > height+50) continue;
                const [b,c]=project(data[i+4+u],data[i+4+v]);
                const [d,e]=project(data[i+8+u],data[i+8+v]);
                if(Math.abs(x-b)+Math.abs(x-d)>width*.9) continue;
                g.moveTo(x,y);g.lineTo(b,c);g.lineTo(d,e);g.closePath();
            }
            g.fill();g.stroke();
        }
        ctx.drawImage(backdrop,0,0);
    }
    function draw() {
        if (!input || !canvas.clientWidth) return;
        const {ctx:g,w,h}=surface(canvas);
        if (width!==w || height!==h) view=null;
        width=w;height=h;
        const {poses,base,keys,index,original}=input;
        const [u,v]=planes[plane];
        if (!view) {
            const xs=[],ys=[];
            for(const p of poses) for(const j of [0,3]){
                xs.push(p[u+j]);ys.push(p[v+j]);
            }
            const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
            const scale=Math.max(.00001,Math.min(w*.78/Math.max(.05,x1-x0),(h-64)/Math.max(.05,y1-y0)));
            view={x:(x0+x1)/2,y:(y0+y1)/2,scale};backdrop=null;
        }
        const s=view.scale, ox=w/2-view.x*s, oy=h/2-4+view.y*s;
        const project=(x,y)=>[ox+x*s,oy-y*s];
        const xy=(p,j=0)=>project(p[u+j],p[v+j]);
        const unit=10**Math.floor(Math.log10(48/s));
        const step=[1,2,5,10].find(n=>n*unit*s>=45)*unit;
        const grid=step*s;
        g.lineWidth=1;
        for (let n=0;n<2;n++) {
            const off=n?oy:ox;
            for(let p=(off%grid+grid)%grid;p<(n?h:w);p+=grid){
                const a=Math.floor(p)+.5;
                g.strokeStyle=Math.abs(p-off)<.1?'#353e49':'#20272f';
                g.beginPath();g.moveTo(n?0:a,n?a:0);g.lineTo(n?w:a,n?a:h);g.stroke();
            }
        }
        scene(g,project,u,v);
        const current=poses[index];
        eye=xy(current);goal=xy(current,3);
        const [x,y]=eye,[tx,ty]=goal;
        const angle=Math.atan2(ty-y,tx-x);
        const half=Math.atan((plane==='top'?18:10.125)/Math.max(.1,current[6]));
        const length=Math.min(Math.hypot(tx-x,ty-y)*.92,h*.36/Math.tan(half),w*.48);
        g.save();g.translate(x,y);g.rotate(angle);
        const grad=g.createLinearGradient(0,0,length,0);
        grad.addColorStop(0,'#64d9ed32');grad.addColorStop(1,'#64d9ed05');
        g.fillStyle=grad;g.strokeStyle='#64d9ed55';
        g.beginPath();g.moveTo(length,-Math.tan(half)*length);g.lineTo(0,0);
        g.lineTo(length,Math.tan(half)*length);g.stroke();g.fill();g.restore();
        g.setLineDash([4,5]);g.strokeStyle='#c0d9de77';g.beginPath();
        g.moveTo(x,y);g.lineTo(tx,ty);g.stroke();g.setLineDash([]);
        function route(path,offset,color,thickness) {
            g.beginPath();g.lineWidth=thickness;g.strokeStyle=color;
            for(let i=0;i<path.length;i++){
                const point=xy(path[i],offset);
                if(!i || input.cuts.has(i)) g.moveTo(...point);
                else g.lineTo(...point);
            }
            g.stroke();
        }
        if(!original && keys.length){
            g.setLineDash([4,4]);route(base,0,'#8493a3',1.4);route(base,3,'#8493a3',1.4);g.setLineDash([]);
        }
        handles=[];
        for(const j of [0,3]){
            const color=j?gold:cyan;
            route(poses,j,color,2.2);
            for(const i of new Set([0,poses.length-1,...keys])){
                const [a,b]=xy(poses[i],j);
                if(i!==index)handles.push({point:[a,b],frame:i,j});
                g.save();g.translate(a,b);
                g.fillStyle='#14191f';g.strokeStyle=color;g.lineWidth=1.5;
                if(keys.includes(i)){
                    g.rotate(Math.PI/4);g.fillRect(-3,-3,6,6);g.strokeRect(-3,-3,6,6);
                } else {g.beginPath();g.arc(0,0,3.3,0,2*Math.PI);g.fill();g.stroke()}
                g.restore();
            }
        }
        g.save();g.translate(x,y);g.rotate(angle);
        g.fillStyle=cyan;g.strokeStyle='#0e151a';g.lineWidth=1.6;
        g.beginPath();g.moveTo(12,0);g.lineTo(-8,-8);g.lineTo(-5,0);g.lineTo(-8,8);
        g.closePath();g.fill();g.stroke();g.restore();
        g.strokeStyle=gold;g.fillStyle='#171b21';g.lineWidth=2;
        g.beginPath();g.arc(tx,ty,7,0,2*Math.PI);g.fill();g.stroke();
        g.fillStyle=gold;g.beginPath();g.arc(tx,ty,2.6,0,2*Math.PI);g.fill();
        g.font='10px Menlo, monospace';g.textAlign='right';g.fillStyle='#adb8c5';
        g.fillText(axis[u]+' / '+axis[v]+'     '+Number(step.toPrecision(3))+' m',w-15,h-10);
        g.lineWidth=1;g.strokeStyle='#8192a6';g.beginPath();
        g.moveTo(w-15-grid,h-26);g.lineTo(w-15-grid,h-21);g.lineTo(w-15,h-21);g.lineTo(w-15,h-26);g.stroke();
    }
    const dist=(e,pt)=>Math.hypot(e.offsetX-pt[0],e.offsetY-pt[1]);
    function hit(e){
        if(!eye || input.original || input.readOnly)return null;
        if(dist(e,goal)<=14 && (dist(e,goal)<dist(e,eye) || e.shiftKey))return {j:3};
        if(dist(e,eye)<=15)return {j:0};
        return handles.find(h=>dist(e,h.point)<9);
    }
    canvas.onpointerdown=e=>{
        if(!view || e.button!==0)return;
        const handle=hit(e);
        const j=handle?.j??-1;
        if(handle?.frame!==undefined)seek(handle.frame);
        begin();
        drag={x:e.clientX,y:e.clientY,j,pose:input.poses[input.index],view:{...view}};
        canvas.setPointerCapture(e.pointerId);
    };
    canvas.onpointermove=e=>{
        if(!drag){canvas.style.cursor=hit(e)?'move':'grab';return}
        if(e.clientX===drag.x && e.clientY===drag.y && !drag.moved)return;
        drag.moved=true;
        const [u,v]=planes[plane];
        const dx=(e.clientX-drag.x)/view.scale,dy=(e.clientY-drag.y)/view.scale;
        if(drag.j<0){
            view.x=drag.view.x-dx;view.y=drag.view.y+dy;backdrop=null;draw();return;
        }
        const p=drag.pose.slice();
        p[u+drag.j]+=dx;p[v+drag.j]-=dy;
        change(p);
    };
    canvas.onlostpointercapture=()=>{drag=null;end()};
    canvas.onwheel=e=>{
        e.preventDefault();
        if(!view || drag)return;
        const old=view.scale;
        view.scale=clamp(old*Math.exp(-e.deltaY*.0025),1e-6,1e6);
        view.x+=(e.offsetX-width/2)*(1/old-1/view.scale);
        view.y-=(e.offsetY-height/2+4)*(1/old-1/view.scale);
        backdrop=null;draw();
    };
    return {fit, draw, setPlane(next){plane=next;fit()},
        setMesh(data){mesh=data;backdrop=null},
        update(data){input=data;draw()}};
}
