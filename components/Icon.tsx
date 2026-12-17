import {
  ArrowLeft, ArrowRight, ArrowUpRight, BookOpenText, BookMinus, Check, ChevronDown,
  ChevronLeft, ChevronRight, CircleAlert, ClipboardCheck, CopyPlus, Download, Ellipsis, FileCode2,
  FilePenLine, Files, FileText, FileUp, FolderOpen, Highlighter, History, LaptopMinimalCheck, Link2,
  ListChecks, ListTree, LoaderCircle, LockKeyhole, Maximize2, Minimize2, PenLine, Plus, Redo2, Search,
  Sparkles, Trash2, Undo2, X, RotateCcw, LibraryBig, ScanEye, Quote, Languages, TextSearch,
} from "lucide-react";

const icons = {
  folder: FolderOpen, plus: Plus, back: ArrowLeft, prev: ChevronLeft, next: ChevronRight,
  check: Check, doc: FileText, search: Search, more: Ellipsis, undo: Undo2, redo: Redo2,
  expand: Maximize2, reduce: Minimize2, loading: LoaderCircle, link: Link2, outside: ArrowUpRight,
  history: History, warning: CircleAlert, code: FileCode2, list: ListChecks, book: BookOpenText,
  sample: Files, upload: FileUp, download: Download, local: LaptopMinimalCheck, ai: Sparkles,
  down: ChevronDown, right: ArrowRight, lock: LockKeyhole, close: X,
  clear: Trash2, edit: PenLine, copy: CopyPlus, chapter: ListTree, review: Highlighter,
  manuscript: FilePenLine, sources: ClipboardCheck, withdraw: BookMinus,
  reset: RotateCcw, pdf: LibraryBig, preview: ScanEye, quote: Quote, translate: Languages, terms: TextSearch,
};

export type IconName = keyof typeof icons;

export function Icon({name,size=18}:{name:IconName;size?:number}) {
  const Glyph=icons[name];
  return <Glyph aria-hidden="true" data-icon={name} size={size} strokeWidth={1.75}/>;
}
