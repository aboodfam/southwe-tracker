export function dragTarget(centers: number[], y: number, from: number) {
  let to = from;
  while (to < centers.length - 1 && y >= centers[to + 1]) to++;
  while (to > 0 && y <= centers[to - 1]) to--;
  return to;
}

export function rowShift(index: number, from: number, to: number, distance: number) {
  if (index > from && index <= to) return -distance;
  if (index < from && index >= to) return distance;
  return 0;
}
