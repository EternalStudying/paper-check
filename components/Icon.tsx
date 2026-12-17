const paths = {
  folder: "M3 19V5a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1ZM3 10h18",
  plus: "M5 12h14M12 5v14",
  back: "M20 12H4m7-7-7 7 7 7",
  prev: "m15 6-6 6 6 6",
  next: "m9 6 6 6-6 6",
  check: "m4 12 5 5L20 6",
  doc: "M6 3h8l5 5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM13 3v6h6M9 13h6m-6 4h4",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6",
  more: "M4 11a1 1 0 1 1 0 2 1 1 0 1 1 0-2m8 0a1 1 0 1 1 0 2 1 1 0 1 1 0-2m8 0a1 1 0 1 1 0 2 1 1 0 1 1 0-2",
  undo: "M4 5v6h6M4 11Q8 6 13 7a8 8 0 0 1 7 10",
  redo: "M20 5v6h-6m6 0q-4-5-9-4a8 8 0 0 0-7 10",
  expand: "M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6",
  reduce: "M4 10h6V4m4 0v6h6m0 4h-6v6m-4 0v-6H4",
  evidence: "M3 7a3 3 0 0 1 3-3h3v8H4q0 5 5 6L8 21q-5-1-5-8Zm11 0a3 3 0 0 1 3-3h3v8h-5q0 5 5 6l-1 3q-5-1-5-8Z",
  link: "m9 15 6-6M8 9l-3 3a5 5 0 0 0 7 7l3-3m1-1 3-3a5 5 0 0 0-7-7L9 8",
  outside: "M8 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4M13 3h8v8M21 3 10 14",
  history: "M4 10a8 8 0 1 1 1 7M3 5v6h6m3-4v5l3 2",
  warning: "M12 3a9 9 0 1 1 0 18 9 9 0 1 1 0-18Zm0 5v5m0 3v.1",
  code: "m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16",
  list: "M9 5h12M9 12h12M9 19h12M3 5l1 1 2-2m-3 8 1 1 2-2m-3 8 1 1 2-2",
  book: "M3 5q4-2 9 1 5-3 9-1v14q-4-2-9 1-5-3-9-1zM12 6v14",
  sample: "M15 3H4v14h1m3-10h12v14H8zM11 12h6m-6 4h4",
  upload: "M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5",
  download: "M12 3v13m-5-5 5 5 5-5M4 15v5h16v-5",
  local: "M3 4h18v13H3zM8 21h8m-4-4v4",
  ai: "M10 4q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9ZM19 2v6m-3-3h6",
  down: "m6 9 6 6 6-6",
  right: "M4 12h16m-6-6 6 6-6 6",
  up: "M12 20V4m-6 6 6-6 6 6",
  lock: "M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3m-4 4v3",
  close: "m6 6 12 12M18 6 6 18",
  clear: "M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7",
  edit: "m4 16 12-12q1-1 2 0l2 2q1 1 0 2L8 20l-5 1zM14 6l4 4",
};

export function Icon({name,size=18}:{name:keyof typeof paths;size?:number}) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]}/>
  </svg>;
}
