// 스택 순서대로 했을 때의 예상 시각과 자동 정리
export const DEFAULT_DUR = 30;
export const durOf = (t) => t.dur || DEFAULT_DUR;

/** 위에서부터 차례로 할 때 각 일의 시작·끝. late = 정해 둔 시각보다 늦어지는 분 */
export function schedule(tasks, startMin) {
  let cur = startMin;
  return tasks.map((t) => {
    const late = t.time != null && cur > t.time ? cur - t.time : 0;
    const start = t.time != null ? Math.max(cur, t.time) : cur;
    cur = start + durOf(t);
    return { id: t.id, start, end: cur, late };
  });
}

/** 시각이 정해진 일은 제시간에, 나머지는 빈 시간에 들어가는 것부터(중요한 일 먼저) 채움 */
export function arrange(tasks, startMin) {
  const fixed = tasks.filter((t) => t.time != null).sort((a, b) => a.time - b.time);
  const flex = tasks.filter((t) => t.time == null).sort((a, b) => !!b.star - !!a.star);
  const out = [];
  let cur = startMin;
  while (fixed.length || flex.length) {
    let next;
    if (!fixed.length) next = flex.shift();
    else {
      const i = flex.findIndex((t) => cur + durOf(t) <= fixed[0].time);
      next = i >= 0 ? flex.splice(i, 1)[0] : fixed.shift();
    }
    cur = Math.max(cur, next.time ?? 0) + durOf(next);
    out.push(next);
  }
  return out;
}

/** 시각이 정해진 새 일이 들어갈 자리 (스택 안의 순서) */
export function slotFor(time, tasks, startMin) {
  const i = schedule(tasks, startMin).findIndex((p, n) => (tasks[n].time ?? p.start) >= time);
  return i < 0 ? tasks.length : i;
}
