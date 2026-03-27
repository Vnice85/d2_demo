import React, { useState, useCallback, useEffect, useRef } from 'react';
import Editor, { Monaco } from '@monaco-editor/react';
import { Node, Edge, Connection, addEdge, applyNodeChanges, applyEdgeChanges, NodeChange, EdgeChange } from 'reactflow';
import { Layout, RefreshCw, Layers, Code2, Terminal as TerminalIcon, XCircle, Info } from 'lucide-react';
import { generateD2Layout, D2Layout, D2Error } from './services/d2Engine';
import FlowCanvas from './components/FlowCanvas';
import D2Node from './components/D2Node';
import AIChatbox from './components/AIChatbox';
import { motion, AnimatePresence } from 'motion/react';
import { Sparkles as SparklesIcon } from 'lucide-react';

const nodeTypes = { d2Node: D2Node };

const DEFAULT_DSL = `direction: right

User -> Azure_Front_Door: HTTPS

Azure_Front_Door -> App_Service: Next.js (NxCloud Core)

App_Service: {
  D2_Engine: {shape: package; label: "Wasm Render"}
  NextJS_API: {shape: rectangle; label: "App Logic"}
}

App_Service.NextJS_API -> Azure_OpenAI: "Prompt to DSL"
App_Service.NextJS_API -> Azure_SQL: "User Data & History"
App_Service.NextJS_API -> Blob_Storage: "Exported SVGs"

# Styles
App_Service: {style.fill: "#e1f5fe"}
Azure_OpenAI: {style.fill: "#ede7f6"; shape: hexagon}
Azure_SQL: {shape: cylinder}`;

// ── Resize hook ───────────────────────────────────────────────────────────────
function useResize(initialPx: number, min: number, max: number, direction: 'left' | 'right' = 'right') {
  const [size, setSize] = useState(initialPx);
  const dragging = useRef(false);
  const startX = useRef(0);
  const startSize = useRef(initialPx);

  const onMouseDown = useCallback((e: React.MouseEvent) => {
    dragging.current = true;
    startX.current = e.clientX;
    startSize.current = size;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }, [size]);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragging.current) return;
      const delta = direction === 'right'
        ? e.clientX - startX.current
        : startX.current - e.clientX;
      setSize(Math.max(min, Math.min(max, startSize.current + delta)));
    };
    const onUp = () => {
      dragging.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
  }, [min, max, direction]);

  return { size, onMouseDown };
}

// ── D2 keyword suggestions ────────────────────────────────────────────────────
const D2_KEYWORDS = [
  { label: 'direction', detail: 'direction: right | down | left | up' },
  { label: 'direction: right', insertText: 'direction: right' },
  { label: 'direction: down', insertText: 'direction: down' },
  { label: 'shape: rectangle', insertText: 'shape: rectangle' },
  { label: 'shape: cylinder', insertText: 'shape: cylinder' },
  { label: 'shape: hexagon', insertText: 'shape: hexagon' },
  { label: 'shape: package', insertText: 'shape: package' },
  { label: 'shape: oval', insertText: 'shape: oval' },
  { label: 'shape: diamond', insertText: 'shape: diamond' },
  { label: 'shape: parallelogram', insertText: 'shape: parallelogram' },
  { label: 'shape: document', insertText: 'shape: document' },
  { label: 'shape: queue', insertText: 'shape: queue' },
  { label: 'shape: page', insertText: 'shape: page' },
  { label: 'shape: stored_data', insertText: 'shape: stored_data' },
  { label: 'shape: person', insertText: 'shape: person' },
  { label: 'shape: cloud', insertText: 'shape: cloud' },
  { label: 'shape: callout', insertText: 'shape: callout' },
  { label: 'shape: step', insertText: 'shape: step' },
  { label: 'style.fill', insertText: 'style.fill: "#"', detail: 'Fill color' },
  { label: 'style.stroke', insertText: 'style.stroke: "#"', detail: 'Stroke color' },
  { label: 'style.opacity', insertText: 'style.opacity: 0.5', detail: '0.0 – 1.0' },
  { label: 'style.stroke-width', insertText: 'style.stroke-width: 2' },
  { label: 'style.stroke-dash', insertText: 'style.stroke-dash: 5' },
  { label: 'style.border-radius', insertText: 'style.border-radius: 8' },
  { label: 'style.shadow', insertText: 'style.shadow: true' },
  { label: 'style.font-size', insertText: 'style.font-size: 14' },
  { label: 'style.bold', insertText: 'style.bold: true' },
  { label: 'style.italic', insertText: 'style.italic: true' },
  { label: 'label', insertText: 'label: ""', detail: 'Display label' },
  { label: 'icon', insertText: 'icon: https://', detail: 'Icon URL' },
  { label: '-> (connection)', insertText: ' -> ', detail: 'Directed connection' },
  { label: '<-> (bidirectional)', insertText: ' <-> ', detail: 'Bidirectional connection' },
  { label: '<- (reverse)', insertText: ' <- ', detail: 'Reverse connection' },
];

function registerD2Language(monaco: Monaco) {
  monaco.languages.register({ id: 'd2' });

  monaco.languages.setMonarchTokensProvider('d2', {
    tokenizer: {
      root: [
        [/#.*$/, 'comment'],
        [/"[^"]*"/, 'string'],
        [/\b(direction|shape|label|icon|style)\b/, 'keyword'],
        [/(->|<->|<-)/, 'keyword.operator'],
        [/\b(right|down|left|up|rectangle|cylinder|hexagon|package|oval|diamond|cloud|person|queue|page|document|stored_data|parallelogram|callout|step)\b/, 'type'],
        [/[{}]/, 'delimiter.bracket'],
        [/:/, 'delimiter'],
        [/[a-zA-Z_][\w.]*/, 'identifier'],
        [/#[0-9a-fA-F]{3,8}/, 'number.hex'],
      ],
    },
  });

  monaco.languages.registerCompletionItemProvider('d2', {
    triggerCharacters: [' ', ':', '.', '\n'],
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position);
      const lineContent = model.getLineContent(position.lineNumber);
      const range = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };

      const items = D2_KEYWORDS.map((kw) => ({
        label: kw.label,
        kind: monaco.languages.CompletionItemKind.Keyword,
        insertText: kw.insertText ?? kw.label,
        detail: (kw as any).detail ?? '',
        range,
      }));

      // Also suggest existing node ids from the document
      const text = model.getValue();
      const nodeIds = [...text.matchAll(/^([A-Za-z_][\w.]*)\s*(?::|{|->|$)/gm)]
        .map((m) => m[1])
        .filter((id) => id !== 'direction' && id !== 'shape' && id !== 'style' && id !== 'label');
      const unique = [...new Set(nodeIds)];
      unique.forEach((id) => {
        items.push({
          label: id,
          kind: monaco.languages.CompletionItemKind.Variable,
          insertText: id,
          detail: 'Node ID',
          range,
        });
      });

      return { suggestions: items };
    },
  });

  // Hover provider for D2 keywords
  monaco.languages.registerHoverProvider('d2', {
    provideHover(model, position) {
      const word = model.getWordAtPosition(position);
      if (!word) return null;
      const docs: Record<string, string> = {
        direction: 'Sets layout direction: `right`, `down`, `left`, `up`',
        shape: 'Node shape: `rectangle`, `cylinder`, `hexagon`, `package`, `oval`, `diamond`, `cloud`, `person`...',
        style: 'Style block: `fill`, `stroke`, `opacity`, `stroke-width`, `border-radius`, `shadow`, `font-size`, `bold`, `italic`',
        label: 'Display label for the node',
        icon: 'URL of an icon to display inside the node',
      };
      const doc = docs[word.word];
      if (!doc) return null;
      return { contents: [{ value: `**D2** — \`${word.word}\`\n\n${doc}` }] };
    },
  });
}

// ── Find line of a node id in DSL ─────────────────────────────────────────────
function findNodeLine(dsl: string, nodeId: string): number {
  const lines = dsl.split('\n');
  // Try exact match: "NodeId" or "NodeId:" or "NodeId {" at start of line
  // Also handle dotted: "App_Service.NextJS_API"
  const escapedId = nodeId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^\\s*${escapedId}\\s*(?::|{|->|$)`);
  for (let i = 0; i < lines.length; i++) {
    if (re.test(lines[i])) return i + 1;
  }
  // Fallback: search for last segment of dotted id
  const lastSegment = nodeId.split('.').pop()!;
  const re2 = new RegExp(`\\b${lastSegment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
  for (let i = 0; i < lines.length; i++) {
    if (re2.test(lines[i])) return i + 1;
  }
  return 1;
}

// ── App ───────────────────────────────────────────────────────────────────────
export default function App() {
  const [dsl, setDsl] = useState(DEFAULT_DSL);
  const [nodes, setNodes] = useState<Node[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [syntaxErrors, setSyntaxErrors] = useState<D2Error[]>([]);
  const [activeTab, setActiveTab] = useState<'problems' | 'terminal'>('problems');
  const [showChat, setShowChat] = useState(false);

  const editorRef = useRef<any>(null);
  const monacoRef = useRef<Monaco | null>(null);
  const lastRenderedDsl = useRef<string>('');

  // Resize: editor pane width, chat pane width
  const editorResize = useResize(420, 200, 900, 'right');
  const chatResize = useResize(320, 200, 600, 'left');

  const onNodesChange = useCallback((changes: NodeChange[]) => setNodes((nds) => applyNodeChanges(changes, nds)), []);
  const onEdgesChange = useCallback((changes: EdgeChange[]) => setEdges((eds) => applyEdgeChanges(changes, eds)), []);
  const onConnect = useCallback((params: Connection) => setEdges((eds) => addEdge(params, eds)), []);

  const handleEditorDidMount = (editor: any, monaco: Monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;
    registerD2Language(monaco);
  };

  const [terminalLogs, setTerminalLogs] = useState<{ time: string; msg: string; type: 'info' | 'error' | 'success' }[]>([]);
  const addLog = (msg: string, type: 'info' | 'error' | 'success' = 'info') => {
    const time = new Date().toLocaleTimeString();
    setTerminalLogs((prev) => [{ time, msg, type }, ...prev].slice(0, 50));
  };

  const localValidate = (content: string): D2Error[] => {
    const errors: D2Error[] = [];
    const lines = content.split('\n');
    const braceStack: { line: number; col: number }[] = [];
    lines.forEach((line, idx) => {
      const ln = idx + 1;
      let inQuote = false;
      let quoteCount = 0;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"' && (i === 0 || line[i - 1] !== '\\')) { inQuote = !inQuote; quoteCount++; }
        if (inQuote) continue;
        if (ch === '{') braceStack.push({ line: ln, col: i + 1 });
        else if (ch === '}') {
          if (braceStack.length === 0) errors.push({ line: ln, column: i + 1, endLine: ln, endColumn: i + 2, message: "Unexpected '}'" });
          else braceStack.pop();
        }
      }
      if (quoteCount % 2 !== 0) errors.push({ line: ln, column: 1, endLine: ln, endColumn: line.length + 1, message: 'Unclosed string quote' });
    });
    braceStack.forEach((p) => errors.push({ line: p.line, column: p.col, endLine: p.line, endColumn: p.col + 1, message: "Unclosed '{'" }));
    return errors;
  };

  const renderLayout = (content: string) => {
    if (content === lastRenderedDsl.current) return;
    setIsLoading(true);
    setError(null);
    try {
      const layout: D2Layout = generateD2Layout(content);
      const flowNodes: Node[] = layout.nodes.map((n) => ({
        id: n.id,
        type: 'd2Node',
        data: { label: n.label, icon: n.icon, shape: n.shape, fill: n.fill, stroke: n.stroke, parentId: n.parentId, isParent: layout.nodes.some((c) => c.parentId === n.id) },
        position: { x: n.x, y: n.y },
        parentNode: n.parentId,
        extent: n.parentId ? 'parent' : undefined,
        style: { width: n.width, height: n.height },
      }));
      const flowEdges: Edge[] = layout.edges.map((e) => ({
        id: e.id, source: e.source, target: e.target, label: e.label, animated: true,
        labelStyle: { fill: '#64748b', fontWeight: 600, fontSize: 10 },
        labelBgPadding: [4, 2] as [number, number],
        labelBgBorderRadius: 4,
        labelBgStyle: { fill: '#ffffff', fillOpacity: 0.7 },
      }));
      setNodes(flowNodes);
      setEdges(flowEdges);
      lastRenderedDsl.current = content;
      addLog('Layout generated', 'success');
    } catch (err: any) {
      setError(`Failed to generate layout: ${err.message || 'Unknown error'}`);
      addLog(`Layout failed: ${err.message}`, 'error');
    }
    setIsLoading(false);
  };

  const validateAndRender = (content: string) => {
    if (!content.trim()) { setSyntaxErrors([]); return; }
    const errors = localValidate(content);
    setSyntaxErrors(errors);
    if (monacoRef.current && editorRef.current) {
      monacoRef.current.editor.setModelMarkers(editorRef.current.getModel(), 'd2',
        errors.map((e) => ({ startLineNumber: e.line, startColumn: e.column, endLineNumber: e.endLine, endColumn: e.endColumn, message: e.message, severity: monacoRef.current!.MarkerSeverity.Error }))
      );
    }
    if (errors.length === 0) renderLayout(content);
    else addLog(`${errors.length} syntax error(s)`, 'error');
  };

  useEffect(() => {
    setSyntaxErrors(localValidate(dsl));
    const t = setTimeout(() => validateAndRender(dsl), 800);
    return () => clearTimeout(t);
  }, [dsl]);

  // ── Feature 1: click node → jump to editor ──────────────────────────────────
  const handleNodeClick = useCallback((nodeId: string) => {
    if (!editorRef.current) return;
    const line = findNodeLine(dsl, nodeId);
    editorRef.current.revealLineInCenter(line);
    editorRef.current.setSelection({ startLineNumber: line, startColumn: 1, endLineNumber: line, endColumn: 999 });
    editorRef.current.focus();
  }, [dsl]);

  const jumpToError = (err: D2Error) => {
    if (!editorRef.current) return;
    editorRef.current.revealLineInCenter(err.line);
    editorRef.current.setSelection({ startLineNumber: err.line, startColumn: err.column, endLineNumber: err.endLine, endColumn: err.endColumn });
    editorRef.current.focus();
  };

  const handleSync = () => { lastRenderedDsl.current = ''; addLog('Manual sync', 'info'); validateAndRender(dsl); };

  return (
    <div className="flex flex-col h-screen bg-white font-sans text-slate-900 overflow-hidden">
      {/* Header */}
      <header className="h-14 border-b border-slate-200 flex items-center justify-between px-6 bg-white z-10 shadow-sm shrink-0">
        <div className="flex items-center gap-3">
          <div className="bg-blue-600 p-1.5 rounded-lg"><Layout className="text-white w-4 h-4" /></div>
          <div>
            <h1 className="text-md font-bold tracking-tight">D2 Architect Flow</h1>
            <p className="text-[10px] text-slate-500 font-medium uppercase tracking-wider">Real-time Visual Engine</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 px-3 py-1 bg-slate-50 rounded-full border border-slate-100">
            <div className={`w-2 h-2 rounded-full ${isLoading ? 'bg-amber-400 animate-pulse' : 'bg-emerald-400'}`} />
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">{isLoading ? 'Syncing' : 'Live'}</span>
          </div>
          <button onClick={() => setShowChat(!showChat)}
            className={`flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-bold transition-all shadow-lg ${showChat ? 'bg-blue-600 text-white shadow-blue-500/20' : 'bg-white text-slate-600 hover:bg-slate-50 border border-slate-200'}`}>
            <SparklesIcon className={`w-3.5 h-3.5 ${showChat ? 'animate-pulse' : ''}`} />
            AI Assistant
          </button>
          <button onClick={handleSync} disabled={isLoading}
            className="flex items-center gap-2 border border-slate-200 hover:bg-slate-50 px-4 py-1.5 rounded-full text-xs font-semibold transition-all disabled:opacity-50">
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            Sync
          </button>
        </div>
      </header>

      {/* Main */}
      <main className="flex-1 flex overflow-hidden">

        {/* ── Editor Pane ── */}
        <div className="flex flex-col bg-slate-50 border-r border-slate-200 shrink-0" style={{ width: editorResize.size }}>
          <div className="p-3 border-b border-slate-200 flex items-center justify-between bg-white shrink-0">
            <div className="flex items-center gap-2">
              <Code2 className="w-4 h-4 text-blue-600" />
              <span className="text-xs font-bold text-slate-700">D2 DSL Editor</span>
            </div>
            <span className="text-[10px] text-slate-400 font-mono">UTF-8</span>
          </div>
          <div className="flex-1 relative overflow-hidden">
            <Editor
              height="100%"
              defaultLanguage="d2"
              theme="vs-light"
              value={dsl}
              onMount={handleEditorDidMount}
              onChange={(v) => setDsl(v || '')}
              options={{
                minimap: { enabled: false },
                fontSize: 13,
                lineNumbers: 'on',
                scrollBeyondLastLine: false,
                automaticLayout: true,
                padding: { top: 12 },
                fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
                renderLineHighlight: 'all',
                cursorBlinking: 'smooth',
                smoothScrolling: true,
                suggestOnTriggerCharacters: true,
                quickSuggestions: { other: true, comments: false, strings: false },
                wordBasedSuggestions: 'off',
                parameterHints: { enabled: true },
              }}
            />
          </div>
          {/* Problems / Terminal */}
          <div className="h-56 border-t border-slate-200 bg-white flex flex-col shrink-0">
            <div className="flex items-center bg-slate-50 border-b border-slate-200 px-2 shrink-0">
              <button onClick={() => setActiveTab('problems')}
                className={`px-4 py-2 text-[11px] font-bold uppercase tracking-wider transition-all border-b-2 ${activeTab === 'problems' ? 'border-blue-600 text-slate-900' : 'border-transparent text-slate-400 hover:text-slate-600'}`}>
                Problems {syntaxErrors.length > 0 && <span className="ml-1 bg-red-500 text-white px-1.5 rounded-full text-[9px]">{syntaxErrors.length}</span>}
              </button>
              <button onClick={() => setActiveTab('terminal')}
                className={`px-4 py-2 text-[11px] font-bold uppercase tracking-wider transition-all border-b-2 ${activeTab === 'terminal' ? 'border-blue-600 text-slate-900' : 'border-transparent text-slate-400 hover:text-slate-600'}`}>
                Terminal
              </button>
            </div>
            <div className="flex-1 overflow-y-auto font-mono text-xs">
              {activeTab === 'problems' ? (
                syntaxErrors.length === 0
                  ? <div className="p-8 flex flex-col items-center justify-center text-slate-300 gap-2"><Info className="w-8 h-8 opacity-20" /><p className="text-[10px] uppercase tracking-widest font-bold">No problems</p></div>
                  : syntaxErrors.map((err, idx) => (
                    <button key={idx} onClick={() => jumpToError(err)}
                      className="w-full text-left px-4 py-2 hover:bg-red-50/30 border-b border-slate-50 flex items-start gap-3 transition-colors">
                      <XCircle className="w-3.5 h-3.5 text-red-500 mt-0.5 shrink-0" />
                      <div><div className="flex gap-2 mb-0.5"><span className="text-[10px] text-slate-400">[{err.line},{err.column}]</span><span className="text-[10px] font-bold text-red-600/70">Error</span></div>
                        <p className="text-[11px] text-slate-700">{err.message}</p></div>
                    </button>
                  ))
              ) : (
                <div className="p-4 bg-slate-900 text-slate-300 h-full overflow-y-auto">
                  <div className="flex items-center gap-2 mb-2 text-emerald-400"><TerminalIcon className="w-3 h-3" /><span className="text-[10px] font-bold uppercase tracking-widest">D2-Engine v2.0</span></div>
                  <div className="space-y-1 text-[11px]">
                    {terminalLogs.length === 0
                      ? <p className="text-slate-500">[{new Date().toLocaleTimeString()}] Watching diagram.d2...</p>
                      : terminalLogs.map((log, i) => (
                        <p key={i} className={log.type === 'error' ? 'text-red-400' : log.type === 'success' ? 'text-emerald-400' : 'text-slate-500'}>[{log.time}] {log.msg}</p>
                      ))}
                    <div className="flex gap-1 animate-pulse pt-2"><span className="text-emerald-500">$</span><div className="w-2 h-4 bg-slate-500" /></div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ── Resize handle: editor ── */}
        <div
          onMouseDown={editorResize.onMouseDown}
          className="w-1 hover:w-1.5 bg-slate-200 hover:bg-blue-400 cursor-col-resize transition-all shrink-0 active:bg-blue-500"
          title="Drag to resize editor"
        />

        {/* ── Canvas Pane ── */}
        <div className="flex-1 relative flex flex-col bg-slate-100 min-w-0">
          <div className="p-3 border-b border-slate-200 flex items-center gap-2 bg-white shrink-0">
            <Layers className="w-4 h-4 text-blue-600" />
            <span className="text-xs font-bold text-slate-700">Visual Canvas</span>
            <span className="text-[10px] text-slate-400 ml-2">Click a node to jump to its code</span>
          </div>
          <div className="flex-1 relative">
            <AnimatePresence mode="wait">
              {isLoading && (
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                  className="absolute inset-0 flex items-center justify-center z-20 bg-white/30 backdrop-blur-[2px]">
                  <div className="bg-white px-6 py-4 rounded-2xl shadow-2xl flex items-center gap-3 border border-slate-100">
                    <RefreshCw className="w-5 h-5 text-blue-600 animate-spin" />
                    <span className="text-sm font-bold text-slate-700">Syncing...</span>
                  </div>
                </motion.div>
              )}
              {error && (
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                  className="absolute inset-0 flex items-center justify-center z-20 bg-white/50 backdrop-blur-sm">
                  <div className="bg-white border border-red-100 text-red-600 px-6 py-4 rounded-2xl shadow-2xl flex flex-col items-center gap-3 max-w-xs text-center">
                    <XCircle className="w-8 h-8" />
                    <div><p className="font-bold text-sm">Render Error</p><p className="text-[11px] opacity-70 mt-1">{error}</p></div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
            <FlowCanvas nodes={nodes} edges={edges} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect} nodeTypes={nodeTypes} onNodeClick={handleNodeClick} />
          </div>
        </div>

        {/* ── AI Chatbox ── */}
        <AnimatePresence>
          {showChat && (
            <motion.div initial={{ x: 400, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 400, opacity: 0 }}
              transition={{ type: 'spring', damping: 25, stiffness: 200 }}
              className="flex shrink-0 z-30" style={{ width: chatResize.size }}>
              {/* Resize handle: chat (drag from left edge) */}
              <div
                onMouseDown={chatResize.onMouseDown}
                className="w-1 hover:w-1.5 bg-slate-200 hover:bg-blue-400 cursor-col-resize transition-all shrink-0 active:bg-blue-500"
                title="Drag to resize chat"
              />
              <div className="flex-1 overflow-hidden">
                <AIChatbox currentDsl={dsl} onDslGenerated={(newDsl) => { setDsl(newDsl); addLog('DSL updated by AI', 'success'); }} />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Footer */}
      <footer className="h-8 border-t border-slate-200 bg-white flex items-center px-6 justify-between text-[9px] text-slate-400 font-mono uppercase tracking-widest shrink-0">
        <div className="flex gap-6">
          <div className="flex items-center gap-1.5">
            <div className={`w-1.5 h-1.5 rounded-full ${syntaxErrors.length > 0 ? 'bg-red-500' : 'bg-emerald-500'}`} />
            <span>Syntax: {syntaxErrors.length > 0 ? 'Invalid' : 'Valid'}</span>
          </div>
          <span>Nodes: {nodes.length}</span>
          <span>Edges: {edges.length}</span>
        </div>
        <span>Gemini Flash</span>
      </footer>
    </div>
  );
}
