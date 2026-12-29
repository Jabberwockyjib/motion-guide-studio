// WebGL2 counterpart of engine/preview.metal. An instance is one packed
// engine/api.hpp Triangle, so scrubbing needs no JS mesh conversion.
const vertexSource = `#version 300 es
precision highp float;
precision highp int;
layout(location=0) in vec2 corner;
layout(location=1) in vec3 a;
layout(location=2) in uint paint;
layout(location=3) in vec3 b;
layout(location=4) in uint groupId;
layout(location=5) in vec3 c;
uniform mat3 basis; // columns: right, up, forward
uniform vec3 eye, sun;
uniform float lens;
uniform int passId;
flat out vec3 rgb;
flat out uint ground;
out float altitude;

const float nearZ = 0.035;
const vec2 center = vec2(1.0/1920.0, -1.0/1080.0);
vec3 shadow(vec3 p) {
    return p - sun*(p.y/sun.y) + vec3(0, 0.004, 0);
}
bool behind(vec3 p) {
    return dot(p-eye, basis[2]) < nearZ;
}
void main() {
    vec2 scale = vec2(1, 16.0/9.0)*(lens/18.0);
    if (passId == 0) {
        vec2 clip = corner*4.0 - 1.0;
        gl_Position = vec4(clip, 0, 1);
        altitude = basis[2].y + dot((clip-center)/scale, vec2(basis[0].y, basis[1].y));
        return;
    }
    vec3 p = corner.x > 0.0 ? b : (corner.y > 0.0 ? c : a);
    if (passId == 1) {
        if (groupId <= 1u || groupId == 10u || groupId == 11u || groupId == 13u ||
            a.y > 9.0 || a.y < 0.015 || behind(shadow(a)) || behind(shadow(b)) || behind(shadow(c))) {
            gl_Position = vec4(0,0,0,-1);
            return;
        }
        p = shadow(p);
        rgb = vec3(74,73,76);
        ground = 1u;
    } else {
        ground = groupId == 0u ? 1u : 0u;
        rgb = vec3((paint>>16)&255u, (paint>>8)&255u, paint&255u);
        if (paint < 0x1000000u) {
            vec3 n = cross(b-a,c-a);
            n /= max(length(n), 1e-10);
            if (dot(n, a-eye) > 0.0) n = -n;
            rgb = rgb*(0.52 + 0.14*n.y + 0.47*max(0.0,dot(n,sun))) + vec3(3,5,8);
        }
    }
    vec3 d = (p-eye)*basis;
    // Reversed depth with an infinite far plane. WebGL clip Z is [-w,w].
    gl_Position = vec4(d.xy*scale + center*d.z, 2.0*nearZ-d.z, d.z);
}`;

const fragmentSource = `#version 300 es
precision highp float;
precision highp int;
uniform vec3 horizon, zenith;
uniform float farFog;
uniform int passId;
flat in vec3 rgb;
flat in uint ground;
in float altitude;
out vec4 pixel;
void main() {
    vec3 color;
    if (passId == 0) {
        color = mix(horizon, zenith, clamp(altitude*1.8,0.0,1.0));
    } else {
        float haze = 1.0/(1.0 + farFog*gl_FragCoord.w);
        haze *= haze*(2.0-haze);
        if (ground != 0u) haze = min(1.7*haze, 1.0);
        color = mix(rgb, horizon, haze);
    }
    pixel = vec4(floor(color)/255.0, 1);
}`;

function makeProgram(gl) {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
        gl.deleteShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
            const error = gl.getShaderInfoLog(shader);
            gl.deleteProgram(program);
            throw new Error('Preview shader failed: ' + error);
        }
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        const error = gl.getProgramInfoLog(program);
        gl.deleteProgram(program);
        throw new Error('Preview program failed: ' + error);
    }
    return program;
}

// Same Y-up convention and positive roll as production::sample in film.hpp.
function cameraBasis([cx, cy, cz, tx, ty, tz, lens, degrees]) {
    const x = tx-cx, y = ty-cy, z = tz-cz;
    const length = Math.hypot(x,y,z), horizontal = Math.hypot(x,z);
    if (!(length > 1e-10 && horizontal > length*1e-10 && lens > 0)) return null;
    const fx = x/length, fy = y/length, fz = z/length;
    const cos = Math.cos(degrees*Math.PI/180), sin = Math.sin(degrees*Math.PI/180);
    const rx = -z/horizontal, rz = x/horizontal;
    const ux = -rz*fy, uy = horizontal/length, uz = rx*fy;
    return [rx*cos+ux*sin, uy*sin, rz*cos+uz*sin,
            ux*cos-rx*sin, uy*cos, uz*cos-rz*sin, fx, fy, fz];
}

export function createPreview(canvas) {
    const gl = canvas.getContext('webgl2', {alpha:false, antialias:true, depth:true});
    if (!gl) throw new Error('3D preview requires WebGL 2. Enable hardware acceleration in your browser.');
    let program, corners, triangles, uniforms, count, shadows, geometry, pose;

    function init() {
        program = makeProgram(gl);
        gl.useProgram(program);
        uniforms = {};
        for (const name of ['basis','eye','sun','lens','passId','horizon','zenith','farFog']) {
            uniforms[name] = gl.getUniformLocation(program, name);
        }
        corners = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, corners);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0,0, 1,0, 0,1]), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        triangles = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, triangles);
        for (const [index, offset] of [[1,0],[2,12],[3,16],[4,28],[5,32]]) {
            gl.enableVertexAttribArray(index);
            if (index % 2) gl.vertexAttribPointer(index, 3, gl.FLOAT, false, 44, offset);
            else gl.vertexAttribIPointer(index, 1, gl.UNSIGNED_INT, 44, offset);
            gl.vertexAttribDivisor(index, 1);
        }
        gl.clearDepth(0);
        gl.depthFunc(gl.GREATER);
        if (geometry) setGeometry(geometry);
        if (pose) draw(pose);
    }

    function setGeometry(buffer) {
        if (buffer.byteLength < 48 || (buffer.byteLength-48)%44) throw new Error('Incomplete preview frame.');
        geometry = buffer;
        count = (buffer.byteLength-48)/44;
        const env = new Float32Array(buffer, 0, 12);
        shadows = env[3] > 0 && env[1] > 0;
        gl.uniform3fv(uniforms.sun, env.subarray(0,3));
        gl.uniform3fv(uniforms.horizon, env.subarray(4,7));
        gl.uniform1f(uniforms.farFog, env[7]);
        gl.uniform3fv(uniforms.zenith, env.subarray(8,11));
        // Even an empty scene needs one instance for the full-screen sky.
        gl.bufferData(gl.ARRAY_BUFFER, count ? new Uint8Array(buffer,48) : 44, gl.STREAM_DRAW);
    }

    function draw(next) {
        if (!geometry || next?.length !== 8 || !next.every(Number.isFinite)) return false;
        const basis = cameraBasis(next);
        if (!basis) return false;
        pose = Array.from(next);
        gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
        gl.uniformMatrix3fv(uniforms.basis, false, basis);
        gl.uniform3f(uniforms.eye, pose[0], pose[1], pose[2]);
        gl.uniform1f(uniforms.lens, pose[6]);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.disable(gl.DEPTH_TEST);
        gl.uniform1i(uniforms.passId, 0);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 3, 1);
        gl.enable(gl.DEPTH_TEST);
        if (shadows) {
            gl.uniform1i(uniforms.passId, 1);
            gl.drawArraysInstanced(gl.TRIANGLES, 0, 3, count);
        }
        gl.uniform1i(uniforms.passId, 2);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 3, count);
        return !gl.isContextLost();
    }

    const lost = event => event.preventDefault();
    function dispose() {
        canvas.removeEventListener('webglcontextlost', lost);
        canvas.removeEventListener('webglcontextrestored', init);
        gl.deleteProgram(program);
        gl.deleteBuffer(triangles);
        gl.deleteBuffer(corners);
        geometry = pose = null;
    }
    init();
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', init);
    return {setGeometry, draw, dispose};
}
