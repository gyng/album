// Spherical k-means groups the original embeddings, independently of the view.
export const clusterVectors = (vectors: readonly (readonly number[])[], k: number): number[][] => {
  if (!vectors.length || k < 1) return [];
  const normalise = (v: readonly number[]) => {
    const norm = Math.hypot(...v) || 1;
    return v.map((x) => x / norm);
  };
  const rows = vectors.map(normalise);
  const dot = (a: readonly number[], b: readonly number[]) => {
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += a[i]! * (b[i] ?? 0);
    return sum;
  };
  const distances = new Float64Array(rows.length).fill(Infinity);
  let centres = [rows[0]!];
  while (centres.length < Math.min(k, rows.length)) {
    let candidate = 0,
      distance = -1;
    const latest = centres[centres.length - 1]!;
    rows.forEach((row, index) => {
      const nearest = Math.min(distances[index]!, 1 - dot(row, latest));
      distances[index] = nearest;
      if (nearest > distance) {
        distance = nearest;
        candidate = index;
      }
    });
    if (distance < 1e-8) break;
    centres.push(rows[candidate]!);
  }
  let members: number[][] = [];
  const assignments = new Int32Array(rows.length).fill(-1);
  for (let step = 0; step < 16; step++) {
    let changed = false;
    members = centres.map(() => []);
    rows.forEach((row, index) => {
      let best = 0,
        similarity = -Infinity;
      centres.forEach((centre, group) => {
        const score = dot(row, centre);
        if (score > similarity) {
          best = group;
          similarity = score;
        }
      });
      if (assignments[index] !== best) changed = true;
      assignments[index] = best;
      members[best]!.push(index);
    });
    if (!changed) break;
    centres = centres.map((centre, group) =>
      members[group]!.length
        ? normalise(
            centre.map((_x, dimension) =>
              members[group]!.reduce((sum, index) => sum + rows[index]![dimension]!, 0),
            ),
          )
        : centre,
    );
  }
  return members.filter((group) => group.length);
};
