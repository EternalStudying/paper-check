const paths = {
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
