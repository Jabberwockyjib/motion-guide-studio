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

// Keys are absolute poses at shot-local frame numbers. Interpolate their offsets
// so that a lens adjustment, for example, preserves a moving subject or a cut.
// Leave invalid intermediate poses visible to the editor for validation.
export function bake(base, edit) {
  const keys = Object.entries(edit?.keys ?? {});
  if (!keys.length) return base;

  // JS enumerates canonical array indices in ascending numeric order.
  const points = keys.map(([id, pose]) => {
    const frame = Number(id);
    if (!Number.isInteger(frame) || String(frame) !== id || frame < 0 || frame >= base.length)
      throw new RangeError('Keyframe outside shot');
    if (!Array.isArray(pose) || pose.length !== 8)
      throw new TypeError('Expected eight camera values per keyframe');
    return {frame, pose, offset: pose.map((v, i) => v - base[frame][i])};
  });

  let next = 0;
  return base.map((pose, frame) => {
    while (next < points.length && points[next].frame < frame) next++;
    const left = points[Math.max(0, next - 1)];
    const right = points[Math.min(next, points.length - 1)];
    if (frame === right.frame) return right.pose.slice();

    // Hold the closest offset before the first key and after the last.
    const t = left === right ? 0 : (frame - left.frame) / (right.frame - left.frame);
    const u = edit.ease === 'linear' ? t : t * t * (3 - 2 * t);
    return pose.map((value, i) => {
      const a = left.offset[i], b = right.offset[i];
      return a === 0 && b === 0 ? value : value + (a + (b - a) * u);
    });
  });
}
