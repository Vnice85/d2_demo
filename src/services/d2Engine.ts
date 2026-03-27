import dagre from "@dagrejs/dagre";

export interface D2Node {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  icon?: string;
  parentId?: string;
  shape?: string;
  fill?: string;
  stroke?: string;
}

export interface D2Edge {
  id: string;
  source: string;
  target: string;
  label?: string;
}

export interface D2Layout {
  nodes: D2Node[];
  edges: D2Edge[];
}

export interface D2Error {
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
  message: string;
}

export interface D2ValidationResult {
  isValid: boolean;
  errors: D2Error[];
}

// ─── Internal types ───────────────────────────────────────────────────────────

interface ParsedNode {
  id: string;
  label: string;
  shape?: string;
  fill?: string;
  stroke?: string;
  icon?: string;
  parentId?: string;
}

interface ParsedEdge {
  source: string;
  target: string;
  label?: string;
}

interface ParsedD2 {
  direction: string;
  nodes: Map<string, ParsedNode>;
  edges: ParsedEdge[];
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function stripComments(src: string): string {
  // Remove # comments but preserve quoted strings
  return src
    .split("\n")
    .map((line) => {
      let inQuote = false;
      for (let i = 0; i < line.length; i++) {
        if (line[i] === '"') inQuote = !inQuote;
        if (line[i] === "#" && !inQuote) return line.slice(0, i);
      }
      return line;
    })
    .join("\n");
}

function unquote(s: string): string {
  return s.trim().replace(/^["']|["']$/g, "");
}

/** Find the index of the matching closing brace, starting after the opening { */
function findClosingBrace(src: string, openIdx: number): number {
  let depth = 1;
  let i = openIdx + 1;
  while (i < src.length && depth > 0) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") depth--;
    i++;
  }
  return i - 1; // index of the closing }
}

// ─── Parser ───────────────────────────────────────────────────────────────────

function ensureNode(id: string, parentId: string | null, result: ParsedD2): ParsedNode {
  if (!result.nodes.has(id)) {
    // Label: replace underscores with spaces for display
    result.nodes.set(id, {
      id,
      label: id.replace(/_/g, " "),
      parentId: parentId ?? undefined,
    });
  }
  const node = result.nodes.get(id)!;
  // Only set parentId if not already set (first declaration wins)
  if (parentId && !node.parentId) node.parentId = parentId;
  return node;
}

function applyProp(node: ParsedNode, key: string, value: string) {
  const k = key.trim().toLowerCase();
  // icon value is a URL — never strip meaningful content, just trim whitespace
  const v = k === "icon" ? value.trim().replace(/^["']|["']$/g, "") : unquote(value);
  if (k === "shape") node.shape = v;
  else if (k === "label") node.label = v;
  else if (k === "style.fill" || k === "fill") node.fill = v;
  else if (k === "style.stroke" || k === "stroke") node.stroke = v;
  else if (k === "icon") node.icon = v;
}

/**
 * Parse a props-only block body (semicolon or newline separated key:value pairs).
 * e.g. "shape: package; label: \"Wasm Render\""
 * or   "style.fill: \"#e1f5fe\""
 */
function parsePropsBlock(body: string, node: ParsedNode) {
  // Split by ; or newline
  const entries = body.split(/[;\n]/);
  for (const entry of entries) {
    // Use greedy match for value to capture full URLs
    const m = entry.match(/^\s*([^:]+?)\s*:\s*(.+)\s*$/);
    if (m) applyProp(node, m[1].trim(), m[2].trim());
  }
}

/**
 * Determine if a block body is props-only (no nested { } blocks and no -> connections).
 * A props-only block contains only key:value pairs.
 */
function isPropsOnlyBlock(body: string): boolean {
  // If it contains nested braces or arrows, it's a container block
  return !/{/.test(body) && !/(->|<->|<-)/.test(body);
}

/**
 * Resolve a dotted node path like "App_Service.NextJS_API" to its actual node id.
 * The last segment is the node id, the rest form the parent chain.
 * Returns { nodeId, parentId } where parentId is the immediate parent.
 */
function resolveDottedPath(
  path: string,
  contextParentId: string | null,
  result: ParsedD2
): { nodeId: string; parentId: string | null } {
  const parts = path.split(".");
  if (parts.length === 1) {
    return { nodeId: path, parentId: contextParentId };
  }
  // Ensure all ancestor nodes exist
  let currentParent: string | null = contextParentId;
  for (let i = 0; i < parts.length - 1; i++) {
    const ancestorId = parts.slice(0, i + 1).join(".");
    ensureNode(ancestorId, currentParent, result);
    currentParent = ancestorId;
  }
  return { nodeId: path, parentId: currentParent };
}

/**
 * Main recursive block parser.
 * @param src - the source text to parse (already comment-stripped)
 * @param contextParentId - the parent node id for nodes declared in this scope
 * @param result - accumulator
 */
function parseBlock(src: string, contextParentId: string | null, result: ParsedD2) {
  let i = 0;
  const len = src.length;

  while (i < len) {
    // Skip whitespace
    while (i < len && /\s/.test(src[i])) i++;
    if (i >= len) break;

    // Find end of current logical line (up to \n or {)
    const braceIdx = src.indexOf("{", i);
    const nlIdx = src.indexOf("\n", i);

    // Determine what comes first: a brace or a newline
    const hasBrace = braceIdx !== -1;
    const hasNl = nlIdx !== -1;

    // The "head" is the text before the next { or \n
    let headEnd: number;
    if (hasBrace && (!hasNl || braceIdx < nlIdx)) {
      headEnd = braceIdx;
    } else {
      headEnd = hasNl ? nlIdx : len;
    }

    const head = src.slice(i, headEnd).trim();

    // ── Case 1: Block statement (head + { body }) ──────────────────────────
    if (hasBrace && (!hasNl || braceIdx < nlIdx)) {
      const closeIdx = findClosingBrace(src, braceIdx);
      const body = src.slice(braceIdx + 1, closeIdx).trim();

      // Parse the head to get node id
      // head can be: "NodeId", "NodeId:", "NodeId: \"Label\""
      const headClean = head.replace(/:$/, "").trim();

      // Skip direction
      if (/^direction$/i.test(headClean)) {
        i = closeIdx + 1;
        continue;
      }

      // Dotted path: App_Service.NextJS_API { ... }
      const { nodeId, parentId } = resolveDottedPath(headClean, contextParentId, result);
      const node = ensureNode(nodeId, parentId, result);

      // Check for label in head: NodeId: "Label" {
      const labelInHead = head.match(/:\s*"([^"]+)"\s*$/);
      if (labelInHead) node.label = labelInHead[1];

      if (isPropsOnlyBlock(body)) {
        // Props block: apply key:value pairs to this node
        parsePropsBlock(body, node);
      } else {
        // Container block: recurse
        parseBlock(body, nodeId, result);
      }

      i = closeIdx + 1;
      continue;
    }

    // ── Case 2: Single line ────────────────────────────────────────────────
    i = headEnd + 1; // advance past the newline

    if (!head) continue;

    // Skip direction
    if (/^direction\s*:/i.test(head)) continue;

    // Connection: A -> B, A <- B, A <-> B  (with optional : "label")
    // Also handles dotted paths: App_Service.NextJS_API -> Azure_OpenAI
    const connRe = /^(.+?)\s*(->|<->|<-)\s*(.+?)(?:\s*:\s*"?([^"]*)"?)?\s*$/;
    const connMatch = head.match(connRe);
    if (connMatch) {
      const [, rawSrc, arrow, rawTgt, label] = connMatch;
      const srcPath = rawSrc.trim();
      const tgtPath = rawTgt.trim();

      // Resolve dotted paths — ensure nodes exist
      const { nodeId: srcId, parentId: srcParent } = resolveDottedPath(srcPath, contextParentId, result);
      const { nodeId: tgtId, parentId: tgtParent } = resolveDottedPath(tgtPath, contextParentId, result);
      ensureNode(srcId, srcParent, result);
      ensureNode(tgtId, tgtParent, result);

      const edgeLabel = label?.trim() || undefined;

      if (arrow === "<-") {
        result.edges.push({ source: tgtId, target: srcId, label: edgeLabel });
      } else {
        result.edges.push({ source: srcId, target: tgtId, label: edgeLabel });
        if (arrow === "<->") {
          result.edges.push({ source: tgtId, target: srcId });
        }
      }
      continue;
    }

    // Key:value prop at top level
    const kvMatch = head.match(/^([^:]+?)\s*:\s*(.+)$/s);
    if (kvMatch) {
      const [, rawKey, rawVal] = kvMatch;
      const key = rawKey.trim();
      const val = rawVal.trim();

      // Skip direction
      if (key.toLowerCase() === "direction") continue;

      // Dotted key like "style.fill" at top level inside a block — skip (handled by parsePropsBlock)
      if (key.includes(".") && contextParentId) {
        const node = result.nodes.get(contextParentId);
        if (node) applyProp(node, key, val);
        continue;
      }

      // Node with label: NodeId: "Label"
      if (!key.includes(".")) {
        const { nodeId, parentId } = resolveDottedPath(key, contextParentId, result);
        const node = ensureNode(nodeId, parentId, result);
        if (val.startsWith('"') || val.startsWith("'")) {
          node.label = unquote(val);
        } else {
          // Could be a prop like shape: cylinder at top level
          applyProp(node, key, val);
        }
      }
      continue;
    }

    // Bare node declaration
    if (head && !head.includes("->")) {
      const { nodeId, parentId } = resolveDottedPath(head, contextParentId, result);
      ensureNode(nodeId, parentId, result);
    }
  }
}

function parseD2(dsl: string): ParsedD2 {
  const result: ParsedD2 = { direction: "down", nodes: new Map(), edges: [] };

  const clean = stripComments(dsl);

  // Extract direction
  const dirMatch = clean.match(/^\s*direction\s*:\s*(\w+)/m);
  if (dirMatch) result.direction = dirMatch[1].toLowerCase();

  parseBlock(clean, null, result);
  return result;
}

// ─── Dagre Layout ─────────────────────────────────────────────────────────────

const NODE_W = 150;
const NODE_H = 80;
const CONTAINER_PADDING = 40;

function buildGraph(rankdir: string) {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir, nodesep: 60, ranksep: 80, marginx: 20, marginy: 20 });
  return g;
}

function directionToRankdir(dir: string): string {
  switch (dir) {
    case "right": return "LR";
    case "left":  return "RL";
    case "up":    return "BT";
    default:      return "TB";
  }
}

export function generateD2Layout(dsl: string): D2Layout {
  if (!dsl.trim()) return { nodes: [], edges: [] };

  const parsed = parseD2(dsl);
  const allNodes = Array.from(parsed.nodes.values());
  const rankdir = directionToRankdir(parsed.direction);

  // Group children by parent
  const byParent = new Map<string, ParsedNode[]>();
  for (const n of allNodes) {
    if (n.parentId) {
      if (!byParent.has(n.parentId)) byParent.set(n.parentId, []);
      byParent.get(n.parentId)!.push(n);
    }
  }

  const positions = new Map<string, { x: number; y: number; w: number; h: number }>();

  // Pass 1: layout children inside each container
  for (const [parentId, children] of byParent) {
    const g = buildGraph(rankdir);
    for (const child of children) {
      g.setNode(child.id, { width: NODE_W, height: NODE_H });
    }
    for (const edge of parsed.edges) {
      const srcIn = children.some((c) => c.id === edge.source);
      const tgtIn = children.some((c) => c.id === edge.target);
      if (srcIn && tgtIn) g.setEdge(edge.source, edge.target);
    }
    dagre.layout(g);

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const child of children) {
      const n = g.node(child.id);
      if (!n) continue;
      const x = n.x - NODE_W / 2;
      const y = n.y - NODE_H / 2;
      positions.set(child.id, { x, y, w: NODE_W, h: NODE_H });
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x + NODE_W);
      maxY = Math.max(maxY, y + NODE_H);
    }

    const cw = maxX - minX + CONTAINER_PADDING * 2;
    const ch = maxY - minY + CONTAINER_PADDING * 2;

    // Make children positions relative to container (with padding offset)
    for (const child of children) {
      const pos = positions.get(child.id)!;
      pos.x = pos.x - minX + CONTAINER_PADDING;
      pos.y = pos.y - minY + CONTAINER_PADDING;
    }

    positions.set(parentId, { x: 0, y: 0, w: cw, h: ch });
  }

  // Pass 2: layout top-level nodes
  const topLevel = allNodes.filter((n) => !n.parentId);
  const topG = buildGraph(rankdir);

  for (const node of topLevel) {
    const size = positions.get(node.id);
    topG.setNode(node.id, { width: size?.w ?? NODE_W, height: size?.h ?? NODE_H });
  }

  // Add edges between top-level nodes (resolve children to their top-level parent)
  function topLevelId(nodeId: string): string {
    const node = parsed.nodes.get(nodeId);
    if (!node?.parentId) return nodeId;
    return topLevelId(node.parentId);
  }

  const edgeSet = new Set<string>();
  for (const edge of parsed.edges) {
    const src = topLevelId(edge.source);
    const tgt = topLevelId(edge.target);
    if (src === tgt) continue;
    if (!topG.hasNode(src) || !topG.hasNode(tgt)) continue;
    const key = `${src}→${tgt}`;
    if (!edgeSet.has(key)) {
      edgeSet.add(key);
      topG.setEdge(src, tgt);
    }
  }

  dagre.layout(topG);

  for (const node of topLevel) {
    const n = topG.node(node.id);
    if (!n) continue;
    const w = n.width ?? NODE_W;
    const h = n.height ?? NODE_H;
    positions.set(node.id, { x: n.x - w / 2, y: n.y - h / 2, w, h });
  }

  // Build output — only include nodes that have positions (valid nodes)
  const layoutNodes: D2Node[] = allNodes
    .filter((node) => positions.has(node.id))
    .map((node) => {
      const pos = positions.get(node.id)!;
      return {
        id: node.id,
        label: node.label,
        x: pos.x,
        y: pos.y,
        width: pos.w,
        height: pos.h,
        shape: node.shape,
        fill: node.fill,
        stroke: node.stroke,
        icon: node.icon,
        parentId: node.parentId,
      };
    });

  const layoutEdges: D2Edge[] = parsed.edges
    .filter((e) => parsed.nodes.has(e.source) && parsed.nodes.has(e.target))
    .map((e, i) => ({
      id: `e${i}-${e.source}-${e.target}`,
      source: e.source,
      target: e.target,
      label: e.label,
    }));

  return { nodes: layoutNodes, edges: layoutEdges };
}

// ─── Validation (local only) ──────────────────────────────────────────────────

export async function validateD2Syntax(_dsl: string): Promise<D2ValidationResult> {
  return { isValid: true, errors: [] };
}
