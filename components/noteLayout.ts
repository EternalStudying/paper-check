type MeasuredNote = { y:number; height:number; expanded:boolean };

// 右侧批注用标题的中心对齐原句末尾。普通两行摘要约 104px。
const headingCenter = 26, previewHeight = 104, gap = 12;

/** 返回各批注相对正文的顶边。引线过于密集时返回 null，改用独立滚动的列表。 */
export function placeNotes(notes:MeasuredNote[], articleHeight:number, lineHeight:number) {
  // 始终按收起时的高度估算拥挤程度，展开一条详情不会触发布局切换。
  const step = previewHeight + gap;
  let stack = 0;
  for (const {y} of notes) {
    stack = Math.max(stack,y) + step;
    if (stack-y > step*6) return null;
  }

  // 从末尾向上排，最多借用原句上方三行的空白。
  const tops:number[] = [];
  let limit = articleHeight;
  for (let i=notes.length-1; i>=0; i--) {
    const {y,height,expanded} = notes[i];
    const ideal = y-headingCenter;
    const summary = expanded ? Math.min(height,previewHeight) : height;
    tops[i] = Math.max(ideal-3*lineHeight, Math.min(ideal,limit-summary-gap));
    limit = tops[i];
  }

  // 按真实高度向下推开相邻批注，确保展开和编辑时也不会重叠。
  let bottom = 22;
  return notes.map(({height},i) => {
    const top = Math.max(bottom,tops[i]);
    bottom = top + height + gap;
    return {top,end:top+headingCenter,bottom};
  });
}
