// Pose units match bridge.cpp: eye xyz + target xyz (metres), lens (mm), roll (degrees).
export function valid(pose) {
  if (!Array.isArray(pose) || pose.length !== 8) return false;
  for (const value of pose) {
    if (!Number.isFinite(value) || Math.abs(value) > 1e7) return false;
  }
  const [x, y, z, tx, ty, tz, lens] = pose;
  const horizontal = Math.hypot(tx - x, tz - z);
  // The engine builds its right vector from forward × world up.
  return lens > 0 && lens <= 10000 && horizontal >= 1e-6 &&
    horizontal >= 1e-10 * Math.hypot(horizontal, ty - y);
}

// Keep these functions in sync with camera_studio.py for final renders.
const smooth = t => t * t * (3 - 2 * t);
const curves = {
  smooth,
  linear: t => t,
  gentle: t => (t + smooth(t)) / 2,
  smoother: t => t * t * t * (t * (t * 6 - 15) + 10),
  'ease-in': t => t * t,
  'ease-out': t => t * (2 - t),
};

function timing(name) {
  if (typeof name !== 'string' || !Object.hasOwn(curves, name))
    throw new RangeError('Unknown camera timing curve');
  return curves[name];
}

export function curve(ease = 'smooth', t) {
  return timing(ease)(t);
}

function record(value) {
  return value !== null && typeof value === 'object' &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

// Keys are absolute poses at shot-local frame numbers. Interpolate their offsets
// so that a lens adjustment, for example, preserves a moving subject or a cut.
// Leave invalid intermediate poses visible to the editor for validation.
export function bake(base, edit) {
  if (edit == null) return base;
  if (!record(edit) || Object.keys(edit).some(k => !['keys', 'ease', 'segments'].includes(k)))
    throw new TypeError('Expected a camera edit');
  if (!Object.keys(edit).length) return base;
  const {keys, ease = 'smooth', segments = {}} = edit;
  if (!record(keys) || !record(segments)) throw new TypeError('Expected camera keys and segments');
  const fallback = timing(ease);

  // JS enumerates canonical array indices in ascending numeric order.
  const points = Object.entries(keys).map(([id, pose]) => {
    const frame = Number(id);
    if (!Number.isInteger(frame) || String(frame) !== id || frame < 0 || frame >= base.length)
      throw new RangeError('Keyframe outside shot');
    if (!valid(pose)) throw new TypeError('Expected a valid camera pose per keyframe');
    const interpolate = Object.hasOwn(segments, id) ? timing(segments[id]) : fallback;
    return {frame, pose, interpolate, offset: pose.map((v, i) => v - base[frame][i])};
  });
  for (const id of Object.keys(segments)) {
    if (!Object.hasOwn(keys, id) || Number(id) === points.at(-1).frame)
      throw new RangeError('Each timing segment must start at a keyframe with another key after it');
  }
  if (!points.length) return base;

  let next = 0;
  return base.map((pose, frame) => {
    while (next < points.length && points[next].frame < frame) next++;
    const left = points[Math.max(0, next - 1)];
    const right = points[Math.min(next, points.length - 1)];
    if (frame === right.frame) return right.pose.slice();

    // Hold the closest offset before the first key and after the last.
    const t = left === right ? 0 : (frame - left.frame) / (right.frame - left.frame);
    const u = left.interpolate(t);
    return pose.map((value, i) => {
      const a = left.offset[i], b = right.offset[i];
      return a === 0 && b === 0 ? value : value + (a + (b - a) * u);
    });
  });
}
