import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

// ─────────────────────────────────────────────
// 1. Input Schema (structured, not a raw string)
// ─────────────────────────────────────────────
const InputSchema = z.object({
  // UI selections
  color: z.enum(["HANMAC COLOR", "Process Blue", "None"]).default("None"),
  mood: z.enum(["Glassmorphism", "Matte", "None"]).default("None"),
  extra: z.enum(["Road Infra", "Background Elements", "None"]).default("None"),
  icon: z.enum(["Isometric Illustration", "3d reality", "2d flat", "None"]).default("None"),
  layout: z.enum(["AI_OPTIMAL", "None"]).default("AI_OPTIMAL"),

  // Layout Options from Phase 1
  panelCount: z.number().optional(),
  chosenStrategy: z.string().optional(),

  // Pixel calculator
  mmW: z.number().optional(),  // canvas width in mm
  mmH: z.number().optional(),  // canvas height in mm
  ppi: z.number().default(300),

  // Content & extras
  customRequest: z.string().max(2000).default(""),
  extractedContent: z.string().max(20000).default(""),
  sketchImage: z.string().optional(), // base64 sketch
  manuscriptImage: z.string().optional(), // 🚀 Added for visual manuscript analysis
  pdfData: z.string().optional(), // base64 PDF

  // Mode
  mode: z.enum(["image", "layout_json", "text", "extract_pdf", "vision_scan", "vision_manuscript", "content_analysis", "layout_blueprint"]).default("image"),
  textMode: z.enum(["original", "summary"]).default("original"),
  responseImage: z.string().optional(), // For vision analysis
  structure: z.any().optional(), // 🚀 Content graph structure
  layoutBlueprint: z.any().optional(), // 🚀 Layout design blueprint
});

// ─────────────────────────────────────────────
// 3. Global Model Configuration (Auto-Looping Fallback)
// ─────────────────────────────────────────────
const MASTER_MODEL_LIST = [
  "gemini-2.0-flash",
  "gemini-2.0-flash-lite",
  "gemini-1.5-pro",
  "gemini-1.5-flash"
];

const TEXT_MODEL_FALLBACK_LIST = [
  "gemini-2.5-flash",
  "gemini-2.0-flash",
  "gemini-2.0-flash-lite",
  "gemini-1.5-flash"
];

// 🚀 추가할 코드: 이미지 생성 전용 모델 리스트 (1.5 모델 제외)
const IMAGE_MODEL_LIST = [
  "gemini-3.1-flash-image-preview",
  "gemini-3-pro-image-preview",
  "gemini-2.5-flash-image",
  "gemini-2.5-flash-image-preview",
];


function mmToPx(mm: number, ppi: number): number {
  return Math.round((mm * ppi) / 25.4);
}

// ─────────────────────────────────────────────
// 3. Prompt Dictionary (now lives on the backend)
// ─────────────────────────────────────────────
const PROMPT_MAP = {
  color: {
    "HANMAC COLOR":
      "COLOR PALETTE — HANMAC Corporate Identity.\n" +
      "  Canvas background MUST BE STRICTLY PURE WHITE (#FFFFFF).\n" +
      "  Accents, Headers & Connectors: Emerald Green (#249473) and Deep Green (#123328).\n" +
      "  Supporting accents: Premium Earthy Brown (#C1A770, #897445).\n" +
      "  Highlight element: Vivid Orange (#CC5200) (sparingly).\n" +
      "  CRITICAL RULE: Force the UI to use this palette, but allow 3D objects to keep natural colors.",
    "Process Blue":
      "COLOR PALETTE — Multi-Tone Professional Blue.\n" +
      "  Canvas background MUST BE STRICTLY PURE WHITE (#FFFFFF).\n" +
      "  Colors: Cerulean Blue (#57A0CE), Steel Blue (#50769D), Teal Blue (#4C8A88), Muted Periwinkle (#7C7BB7).\n" +
      "  CRITICAL RULE: Force the UI to use this palette, but allow 3D objects to keep natural colors.",
    "None": "COLOR PALETTE: Balanced neutral corporate palette with a PURE WHITE background."
  },
  mood: {
    "Glassmorphism":
      "STYLE: Premium Glassmorphism — frosted glass panels with translucent depth, soft blur, light inner border glow, layered depth.",
    "Matte":
      "STYLE: Professional Matte Finish — clean flat surfaces, no reflections, sharp high-contrast edges.",
    "None": "STYLE: Minimalist clean layout."
  },
  icon: {
    "3d reality":
      "ICONOGRAPHY: High-detail 3D CGI product photos. PBR materials with realistic textures and studio lighting.",
    "Isometric Illustration":
      "ICONOGRAPHY: Clean, low-poly isometric 3D graphics. Smooth matte surfaces with professional vector-like clarity.",
    "2d flat":
      "ICONOGRAPHY: Minimalist 2D vector icons. Professional grid alignment and strictly colored with the CI accent color.",
    "None": "ICONOGRAPHY: Basic professional infographic symbols.",
  },
  layout: {
    "AI_OPTIMAL": "LAYOUT: Dynamic and intelligent layout based on the user's Sketch Pad coordinates. Create a custom composition that perfectly mirrors the sketch's geometry.",
    "None": "LAYOUT: Balanced symmetric distribution."
  },
  extra: {
    "Road Infra":
      "ADDITIONAL THEME: Integrate 3D civil engineering motifs — stylized bridges, tunnels, highway infrastructure as background elements.",
    "Background Elements": "",
    "None": "",
  },
};

const BG_SOURCES = [
  "https://github.com/hyebong1986-create/IMG_DB_TEST/blob/main/BG_1.png?raw=true",
  "https://github.com/hyebong1986-create/IMG_DB_TEST/blob/main/BG_2.png?raw=true",
  "https://github.com/hyebong1986-create/IMG_DB_TEST/blob/main/BG_3.png?raw=true",
];

// ─────────────────────────────────────────────
// 4. Prompt Helpers & Assemblers
// ─────────────────────────────────────────────

/**
 * 🚀 구조 JSON과 레이아웃 설계도를 이미지 프롬프트용 텍스트로 변환하는 헬퍼
 */
function formatStructureForImagePrompt(structure: any, blueprint: any): string {
  const nodes = Array.isArray(structure?.nodes) ? structure.nodes : [];

  return nodes.map((node: any) => {
    return [
      `- Label: ${node.label}`, // 🚀 node.id(ABCD) 제거
      `  Content: ${node.content}`, // 🚀 Content 복구
      `  Role: ${node.role}`,   // 🚀 역할(핵심, 결과, 서포트 등) 전달
      `  Importance: ${node.importance}`, // 🚀 중요도 전달
      `  Visual Keyword: ${node.visual_keyword}`, // 🚀 아이콘 힌트 전달
      `  Semantic Placement: ${node.role === 'core' ? 'Central Hero' : 'Floating Satellite'}`
    ].join("\n");
  }).join("\n\n");
}


function buildImagePrompt(data: z.infer<typeof InputSchema>, canvasW: number, canvasH: number, expandedVisuals: string = "", structure: any = {}, blueprint: any = {}, bleedInstruction: string = ""): string {
  const colorStr = PROMPT_MAP.color[data.color] || PROMPT_MAP.color["None"];
  const moodStr = PROMPT_MAP.mood[data.mood] || PROMPT_MAP.mood["None"];
  const iconStr = PROMPT_MAP.icon[data.icon] || PROMPT_MAP.icon["None"];

  const structureText = formatStructureForImagePrompt(structure, blueprint);

  const BASE_GUIDE = `[BASE GUIDE]
ROLE: PRECISE INFORMATION ARCHITECT (Not an artist)

CRITICAL NEGATIVE RULES (MUST OBEY):
- NO ENGLISH LABELS: Do NOT write any English. No "Executive Design", no "Premium Proposal". ONLY use the Korean text provided in the [DATA STRUCTURE].
- NO HALLUCINATED TEXT: Do NOT invent titles or bullets. No A, B, C, D. No 01, 02.
- NO OMISSION: Every single word from 'Label' and 'Content' in the [DATA STRUCTURE] MUST be written clearly on the panels. Do NOT summarize.
- NO ICON CLUTTER: Use only ONE clear, high-quality icon per panel. Do NOT scatter small, messy icons everywhere.

AESTHETIC STANDARD:
- Style: Highly organized corporate report layout.
- Use wide, flat panels to ensure every word of the Korean manuscript is 100% legible.
${colorStr}
${moodStr}
${iconStr}`;

  const MODE_INSTRUCTION = data.sketchImage
    ? `[MODE: SKETCH_TO_IMAGE]\nMANDATORY: Strictly follow the sketch coordinates.\n${bleedInstruction}`
    : `[MODE: STRUCTURED_GRID_LAYOUT]\n${bleedInstruction}
CRITICAL LAYOUT INSTRUCTION:
- Organize panels symmetrically and logically based on the manuscript flow. 
- Avoid messy 3D overlaps that hide text. Prioritize a "Compact & Organized" feel.`;

  return `${BASE_GUIDE}\n\n${MODE_INSTRUCTION}\n\n[CONTENT BLOCK]\n[VISUAL SCENE EXPANSION]\n${expandedVisuals}\n\n[DATA STRUCTURE]\n${structureText}`;
}


// ─────────────────────────────────────────────
// 5. Layout JSON Prompt (for smart text overlay)
// ─────────────────────────────────────────────
// ─────────────────────────────────────────────
// 5. Advanced Analysis & Blueprint Prompts
// ─────────────────────────────────────────────

function buildContentAnalysisPrompt(data: z.infer<typeof InputSchema>, textMode: "original" | "summary"): string {
  const manuscript = data.extractedContent || data.customRequest || "No content provided.";

  const modeInstruction = textMode === "original"
    ? `
[TEXT MODE: ORIGINAL]
- Preserve original item names, order, and meaning as much as possible.
- Do not invent new concepts.
- You may only shorten very long sentences for visual readability.
`
    : `
[TEXT MODE: SUMMARY]
- Compress the manuscript into concise infographic-ready Korean phrases.
- Preserve original meaning.
- Do not add new information.
`;

  return `
You are an expert Information Architect for high-end Korean infographics.

Your job is to analyze the manuscript and create a flexible structure.
Do NOT force fixed categories such as "business purpose", "background", "problem", "result".
The structure must adapt to the manuscript.

${modeInstruction}

[STEP 1: AUTO-DETECT CONTENT TYPE]
Choose ONE:
- process_flow
- system_components
- problem_solution
- comparison
- hierarchy
- network
- timeline
- mixed

[STEP 2: CREATE NODES]
Create 4 to 8 meaningful nodes.
Use labels based on the manuscript.
Do not create more than 9 nodes.

[STEP 3: CREATE RELATIONSHIPS]
Define how nodes relate to each other.
Every major node should connect to at least one other node unless it is an endpoint.

MANUSCRIPT:
${manuscript}

Return ONLY valid JSON:

{
  "content_type": "process_flow | system_components | problem_solution | comparison | hierarchy | network | timeline | mixed",
  "story_summary": "Korean one-sentence summary",
  "nodes": [
    {
      "id": "A",
      "label": "Korean node title",
      "content": "Korean content, 1-2 short sentences",
      "role": "entry | core | support | process | decision | output | risk | result | maintenance",
      "importance": "high | medium | low",
      "visual_keyword": "visual keyword",
      "connects_to": ["B"]
    }
  ],
  "relationships": [
    {
      "from": "A",
      "to": "B",
      "type": "leads_to | supports | enables | prevents | compares_with | monitors | results_in",
      "label": "Korean relationship label"
    }
  ]
}
`;
}

function buildLayoutBlueprintPrompt(data: z.infer<typeof InputSchema>, structure: any): string {
  return `
You are a senior infographic layout director.
Your task is to design a high-density, professional spatial layout based on the manuscript's logical structure.

[CONTENT STRUCTURE]
${JSON.stringify(structure, null, 2)}

[LAYOUT STRATEGY]
- Choose the most efficient layout type (flow_diagram, hub_and_spoke, comparison_matrix, etc.) that best represents the manuscript's meaning.

[FOCAL NODE LOGIC: STRATEGIC PLACEMENT]
- Determine the focal node's position based on the manuscript's logical structure:
  * Top: If the data follows a hierarchy or top-down organizational structure.
  * Left: If the data is a process, timeline, or starts from a specific entry point.
  * Center: Only if the data describes a core concept with radiating relationships (Hub & Spoke).
  * Right/Bottom: If the node represents a final result or destination.
- The size and placement must prioritize "Reading Flow" and "Information Hierarchy" over purely aesthetic symmetry.

[SPATIAL EFFICIENCY RULE (READABILITY FIRST)]
- Do NOT force curves, bends, or 'S' patterns for the sake of variety.
- Select the most readable format—Horizontal, Vertical, or Grid—according to the natural flow of information.
- Straight alignments (90-degree paths) are highly encouraged for professional, clean report-style aesthetics.

[ROLE-BASED PLACEMENT]
- entry: Start of reading flow.
- core: Logical focal point (Size 1.5x).
- result/output: Logical endpoint.
- support/risk: Adjacent satellite positions.

[CONNECTOR STYLE]
- Use sleek, minimal connectors only where relationship clarity is needed. Avoid cluttering the canvas with unnecessary arrows.

[COMPACT & ORGANIZED]
- Fill the canvas densely. Minimize wasted empty space through strict alignment, not by stretching elements.

Return ONLY valid JSON:
{
  "layout_type": "...",
  "composition": { "focal_node": "...", "reading_direction": "...", "visual_metaphor": "...", "canvas_strategy": "..." },
  "spatial_logic": { "entry_zone": "...", "core_zone": "...", "flow_pattern": "linear | curved | radial | grid | split" },
  "placements": [ { "node_id": "...", "zone": "...", "size": "...", "shape": "...", "visual_role": "..." } ],
  "connectors": [ { "from": "...", "to": "...", "style": "...", "direction": "..." } ],
  "design_notes": ["..."]
}
`;
}

function buildLayoutPrompt(data: z.infer<typeof InputSchema>, textMode: "original" | "summary"): string {
  // Legacy support or fallback
  return buildContentAnalysisPrompt(data, textMode);
}
// ─────────────────────────────────────────────
// 6. Robust JSON Utilities (Fallback & Retry)
// ─────────────────────────────────────────────

async function callTextJsonWithFallback(apiKey: string, prompt: string, label: string) {
  const errors: string[] = [];

  for (const model of TEXT_MODEL_FALLBACK_LIST) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 30000);

        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: {
              responseMimeType: "application/json",
              temperature: 0.2
            }
          })
        });

        clearTimeout(timeoutId);

        if (!res.ok) {
          const e = await res.json().catch(() => ({}));
          const message = `${res.status}: ${e.error?.message ?? res.statusText}`;

          if (res.status === 503 || res.status === 429 || res.status >= 500) {
            await new Promise(r => setTimeout(r, 800 * attempt));
            throw new Error(message);
          }
          throw new Error(message);
        }

        const json = await res.json();
        const text = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "";

        if (!text.trim()) throw new Error("empty response");

        console.log(`[Server] ✅ ${label} success with ${model}, attempt ${attempt}`);
        return { text, model, error: null };

      } catch (err) {
        const msg = err instanceof Error
          ? (err.name === "AbortError" ? "timeout" : err.message)
          : String(err);

        console.warn(`[Server] ⚠️ ${label} failed: ${model}, attempt ${attempt}: ${msg}`);
        errors.push(`${model} attempt ${attempt}: ${msg}`);

        await new Promise(r => setTimeout(r, 500 * attempt));
      }
    }
  }

  return {
    text: "",
    model: null,
    error: `${label} failed after fallback: ${errors.join(" | ")}`
  };
}

function makeFallbackStructure(data: any) {
  const raw = data.extractedContent || data.customRequest || "입력 원고";
  const lines = raw
    .replace(/^\[원고 텍스트\]:\s*/gi, "")
    .split(/\n+/)
    .map((v: string) => v.trim())
    .filter(Boolean)
    .slice(0, 6);

  const nodes = (lines.length ? lines : ["핵심 내용"]).map((line: string, idx: number) => ({
    id: String.fromCharCode(65 + idx),
    label: line.slice(0, 18),
    content: line.slice(0, 80),
    role: idx === 0 ? "entry" : idx === lines.length - 1 ? "result" : "process",
    importance: idx === 0 ? "high" : "medium",
    visual_keyword: "infographic icon",
    connects_to: idx < lines.length - 1 ? [String.fromCharCode(65 + idx + 1)] : []
  }));

  return {
    content_type: "mixed",
    story_summary: "입력 원고를 기반으로 핵심 내용을 흐름형으로 구조화",
    nodes,
    relationships: nodes.slice(0, -1).map((node: any, idx: number) => ({
      from: node.id,
      to: String.fromCharCode(65 + idx + 1),
      type: "leads_to",
      label: "다음 단계"
    }))
  };
}

function makeFallbackBlueprint(structure: any) {
  const nodes = Array.isArray(structure?.nodes) ? structure.nodes : [];

  return {
    layout_type: "flow_diagram",
    composition: {
      focal_node: nodes[0]?.id || "A",
      reading_direction: "left_to_right",
      visual_metaphor: "curved process flow",
      canvas_strategy: "wide horizontal board"
    },
    spatial_logic: {
      entry_zone: "upper_left",
      core_zone: "center",
      support_zone: "surrounding",
      result_zone: "lower_right",
      risk_zone: "lower_left",
      maintenance_zone: "bottom",
      flow_pattern: "curved"
    },
    placements: nodes.map((node: any, idx: number) => ({
      node_id: node.id,
      zone: idx === 0 ? "upper_left" : idx === nodes.length - 1 ? "lower_right" : (idx === Math.floor(nodes.length / 2) ? "center" : "center"),
      size: (idx === Math.floor(nodes.length / 2) || (idx === 0 && nodes.length < 3)) ? "large" : (idx < 3 ? "medium" : "small"),
      shape: idx === Math.floor(nodes.length / 2) ? "circle" : "rounded_panel",
      visual_role: idx === Math.floor(nodes.length / 2) ? "main_focal" : (idx === 0 ? "starting_point" : "process_step")
    })),
    connectors: nodes.slice(0, -1).map((node: any, idx: number) => ({
      from: node.id,
      to: nodes[idx + 1].id,
      style: idx === 0 ? "thick_arrow" : "curved_arrow",
      label: "",
      direction: idx % 2 === 0 ? "right" : "down"
    })),
    design_notes: [
      "중심 노드(center)를 크게 강조함",
      "S자형 곡선 흐름을 적용하여 시선 유도",
      "관계의 중요도에 따라 화살표 두께 차별화",
      "화살표 위에 '연결' 같은 텍스트를 절대 쓰지 마세요."
    ]
  };
}

// ─────────────────────────────────────────────
// 7. Main Server Function
// ─────────────────────────────────────────────
export const generateInfographic = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => InputSchema.parse(input))
  .handler(async ({ data }) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return { text: "", image: null as string | null, error: "GEMINI_API_KEY is not configured." };
      }

      // 🚀 Sequential Text Model Fallback (Auto-Looping)
      let activeTextModel = "gemini-1.5-flash"; // Absolute baseline
      for (const tModel of MASTER_MODEL_LIST) {
        try {
          const checkUrl = `https://generativelanguage.googleapis.com/v1beta/models/${tModel}?key=${apiKey}`;
          const checkRes = await fetch(checkUrl);
          if (checkRes.ok) {
            activeTextModel = tModel;
            break;
          }
        } catch { }
      }
      const TEXT_MODEL_ID = activeTextModel;

      // ── Pixel calculation with Safety Cap ──
      const MAX_RES = 2500;
      let canvasW = data.mmW ? mmToPx(data.mmW, data.ppi) : 1920;
      let canvasH = data.mmH ? mmToPx(data.mmH, data.ppi) : 1080;

      if (canvasW > MAX_RES || canvasH > MAX_RES) {
        console.warn(`[Server] Resolution too high (${canvasW}x${canvasH}). Capping to ${MAX_RES}px for stability.`);
        const ratio = canvasW / canvasH;
        if (canvasW > canvasH) {
          canvasW = MAX_RES;
          canvasH = Math.round(MAX_RES / ratio);
        } else {
          canvasH = MAX_RES;
          canvasW = Math.round(MAX_RES * ratio);
        }
      }

      console.log(`[Server] Final Canvas: ${canvasW} × ${canvasH} px (${data.mmW ?? "N/A"}mm × ${data.mmH ?? "N/A"}mm @ ${data.ppi}ppi)`);

      // ── Mode: extract_pdf ──
      if (data.mode === "extract_pdf") {
        if (!data.pdfData) return { text: "", image: null, error: "No PDF data provided." };
        try {
          const base64 = data.pdfData.split(",")[1] || data.pdfData;

          const fallbackModels = [TEXT_MODEL_ID, "gemini-1.5-pro", "gemini-2.0-flash-exp", "gemini-1.5-flash"];
          let extractedText = "";
          let lastError = "";

          for (const model of fallbackModels) {
            console.log(`[Server] Trying PDF extraction with model: ${model}`);
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

            try {
              const res = await fetch(url, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  contents: [{
                    role: "user",
                    parts: [
                      { text: "이 PDF 문서의 모든 텍스트를 추출해 줘. 요약하지 말고 있는 그대로 출력해. 만약 이미지로 된 PDF라면 OCR을 수행해서 텍스트를 읽어줘." },
                      { inline_data: { mime_type: "application/pdf", data: base64 } }
                    ]
                  }]
                })
              });

              if (!res.ok) {
                const e = await res.json().catch(() => ({}));
                throw new Error(e.error?.message ?? res.statusText);
              }

              const json = await res.json();
              extractedText = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "";

              if (extractedText.trim()) {
                console.log(`[Server] ✅ PDF extraction successful with ${model}`);
                break; // Success! Exit loop.
              }
            } catch (err) {
              lastError = err instanceof Error ? err.message : String(err);
              console.warn(`[Server] ⚠️ ${model} PDF 추출 실패: ${lastError}`);
            }
          }

          if (!extractedText.trim()) {
            throw new Error(lastError || "텍스트를 추출할 수 없는 이미지형 PDF이거나 빈 문서입니다. 직접 텍스트를 입력해 주세요.");
          }

          return { text: extractedText, image: null, error: null, canvasW, canvasH };
        } catch (e) {
          console.error("[Server] PDF Parse Error:", e);
          return { text: "", image: null, error: `PDF 추출 실패: ${e instanceof Error ? e.message : "알 수 없는 오류"}` };
        }
      }

      // ── Mode: vision_manuscript — extract text and recommend template from draft ──
      if (data.mode === "vision_manuscript") {
        if (!data.manuscriptImage) return { text: "", image: null, error: "분석할 이미지가 없습니다." };

        const visionUrl = `https://generativelanguage.googleapis.com/v1beta/models/${TEXT_MODEL_ID}:generateContent?key=${apiKey}`;
        const visionPrompt = `
          Analyze this draft image provided by a planner. 
          1. Extract all text content and organize it into a logical manuscript.
          2. Identify the visual structure (e.g., Horizontal flow, Hierarchical blocks, Radial convergence, etc.).
          
          Return the result as a structured text including the [Extracted Manuscript].
        `;

        const b64Data = data.manuscriptImage.split(",")[1] || data.manuscriptImage;
        const res = await fetch(visionUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{
              parts: [
                { text: visionPrompt },
                { inline_data: { mime_type: "image/png", data: b64Data } }
              ]
            }]
          }),
        });

        if (!res.ok) return { text: "", image: null, error: `Vision analysis failed: ${res.status}` };
        const json = await res.json();
        return { text: json.candidates?.[0]?.content?.parts?.[0]?.text ?? "", image: null, error: null, canvasW, canvasH };
      }

      // ── Mode: layout_json — generate text overlay JSON ──
      if (data.mode === "layout_json") {
        const layoutPrompt = buildLayoutPrompt(data, data.textMode);
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${TEXT_MODEL_ID}:generateContent?key=${apiKey}`;

        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 30000);

        const parts: any[] = [{ text: layoutPrompt }];
        if (data.sketchImage) {
          const mimeType = data.sketchImage.split(";")[0].split(":")[1] || "image/png";
          const base64Data = data.sketchImage.split(",")[1];
          parts.push({
            inline_data: { mime_type: mimeType, data: base64Data }
          });
        }

        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: ctrl.signal,
          body: JSON.stringify({
            contents: [{ role: "user", parts }],
            generationConfig: {
              responseMimeType: "application/json",
              temperature: 0.3,
            },
          }),
        });
        clearTimeout(tid);

        if (!res.ok) {
          const e = await res.json().catch(() => ({}));
          return { text: "", image: null, error: `Layout JSON failed: ${e.error?.message ?? res.status}` };
        }
        const json = await res.json();
        const text = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
        console.log(`[Server Phase2] raw text (first 400): ${text.substring(0, 400)}`);
        return { text, image: null, error: null, canvasW, canvasH };
      }

      /* 
      // ── Mode: vision_scan — DISABLED (Direct rendering enabled) ──
      if (data.mode === "vision_scan") {
        return { text: "[]", image: null, error: null, canvasW, canvasH };
      }
      */

      // ── Mode: text (legacy) ──
      if (data.mode === "text") {
        const prompt = buildLayoutPrompt(data, data.textMode);
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${TEXT_MODEL_ID}:generateContent?key=${apiKey}`;
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }] }),
        });
        if (!res.ok) return { text: "", image: null, error: `Text mode failed: ${res.status}` };
        const json = await res.json();
        return { text: json.candidates?.[0]?.content?.parts?.[0]?.text ?? "", image: null, error: null };
      }

      // ── Step 2.5: Visual Expansion (Intelligence Step) ──
      let expandedVisuals = "";
      if (data.extractedContent || data.customRequest) {
        try {
          const textUrl = `https://generativelanguage.googleapis.com/v1beta/models/${TEXT_MODEL_ID}:generateContent?key=${apiKey}`;
          const visualExpansionPrompt = `
            Manuscript: "${data.extractedContent || data.customRequest}"
            Task: Suggest restrained corporate infographic visuals for this content.
            Describe up to 3 concrete objects/icons, panel composition hints, lighting, and material.
            Do not add new facts, disasters, flames, smoke, or chaotic scenes.
            Output only the visual description in English.
          `;

          const expansionRes = await fetch(textUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: visualExpansionPrompt }] }] })
          });
          const json = await expansionRes.json();
          expandedVisuals = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
          console.log(`[Server] ✨ Visual Expansion: ${expandedVisuals.substring(0, 200)}...`);
        } catch (e) {
          console.warn("[Server] Visual expansion failed, using defaults.");
        }
      }

      // ── Step 2.6: Summarization & Content Structuring for Image Engine (JSON based) ──
      let structure = data.structure || null;
      let layoutBlueprint = data.layoutBlueprint || null;

      // New Pipeline Modes
      if (data.mode === "content_analysis") {
        const prompt = buildContentAnalysisPrompt(data, data.textMode);
        const result = await callTextJsonWithFallback(apiKey, prompt, "content_analysis");

        if (result.text) {
          return { text: result.text, image: null, error: null, canvasW, canvasH };
        }

        // 🚀 최종 Fallback
        return {
          text: JSON.stringify(makeFallbackStructure(data)),
          image: null,
          error: "구조 분석 서버가 일시적으로 불안정하여 기본 구조로 계속 진행합니다.",
          canvasW,
          canvasH
        };
      }

      if (data.mode === "layout_blueprint") {
        if (!data.structure) throw new Error("No content structure provided for layout blueprint.");
        const prompt = buildLayoutBlueprintPrompt(data, data.structure);
        const result = await callTextJsonWithFallback(apiKey, prompt, "layout_blueprint");

        if (result.text) {
          return { text: result.text, image: null, error: null, canvasW, canvasH };
        }

        // 🚀 최종 Fallback
        return {
          text: JSON.stringify(makeFallbackBlueprint(data.structure)),
          image: null,
          error: "레이아웃 설계 서버가 일시적으로 불안정하여 기본 레이아웃으로 계속 진행합니다.",
          canvasW,
          canvasH
        };
      }

      // Legacy fallback for image mode if structure isn't provided
      if (data.mode === "image" && !structure) {
        try {
          const layoutUrl = `https://generativelanguage.googleapis.com/v1beta/models/${TEXT_MODEL_ID}:generateContent?key=${apiKey}`;
          const layoutPrompt = buildContentAnalysisPrompt(data, data.textMode);
          const lRes = await fetch(layoutUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ role: "user", parts: [{ text: layoutPrompt }] }],
              generationConfig: { responseMimeType: "application/json" }
            })
          });
          const lJson = await lRes.json();
          const rawText = (lJson.candidates?.[0]?.content?.parts?.[0]?.text ?? "").trim();
          try { structure = JSON.parse(rawText); } catch {
            const m = rawText.match(/\{[\s\S]*\}/);
            if (m) structure = JSON.parse(m[0]);
          }
        } catch (e) { console.warn("[Server] Legacy structure generation failed."); }
      }

      // 1. 캔버스 비율 및 API 매칭 비율 설정
      const targetRatio = canvasW / canvasH;
      let apiAspectRatio = "1:1";
      let apiRatioValue = 1.0;

      if (targetRatio >= 1.3) { apiAspectRatio = "16:9"; apiRatioValue = 16 / 9; }
      else if (targetRatio <= 0.75) { apiAspectRatio = "9:16"; apiRatioValue = 9 / 16; }
      else if (targetRatio >= 1.1) { apiAspectRatio = "4:3"; apiRatioValue = 4 / 3; }
      else if (targetRatio <= 0.9) { apiAspectRatio = "3:4"; apiRatioValue = 3 / 4; }

      // 2. 잘려나갈 영역(Bleed) 동적 계산
      let bleedInstruction = "";

      // 오차 범위 2% 이상일 때만 크롭 지시어 발동
      if (targetRatio > apiRatioValue + 0.02) {
        // 타겟이 API 규격보다 더 넓음 (예: 170x80) -> 위아래가 잘림
        const scaledHeight = canvasW / apiRatioValue;
        const cropPercent = Math.ceil(((scaledHeight - canvasH) / scaledHeight / 2) * 100);

        bleedInstruction = `[CRITICAL BLEED MARGIN]: The top ${cropPercent}% and bottom ${cropPercent}% of the canvas will be CROPPED OUT. DO NOT place any text, icons, or critical nodes in the top/bottom edges. Keep all important content safely in the vertical center.`;
        console.log(`[Server] 비율 보정: 가로형 와이드. 상하 ${cropPercent}% 크롭 예상`);

      } else if (targetRatio < apiRatioValue - 0.02) {
        // 타겟이 API 규격보다 더 좁고 김 (예: 200x280) -> 양옆이 잘림
        const scaledWidth = canvasH * apiRatioValue;
        const cropPercent = Math.ceil(((scaledWidth - canvasW) / scaledWidth / 2) * 100);

        bleedInstruction = `[CRITICAL BLEED MARGIN]: The left ${cropPercent}% and right ${cropPercent}% of the canvas will be CROPPED OUT. DO NOT place any text, icons, or critical nodes in the extreme left/right edges. Keep all important content safely in the horizontal center.`;
        console.log(`[Server] 비율 보정: 세로형 포스터. 좌우 ${cropPercent}% 크롭 예상`);
      }

      // 🚀 프롬프트 맨 앞에 비율 강제 지시어 추가
      const ratioInstruction = `[CRITICAL CANVAS RULE: You MUST draw this image in a ${apiAspectRatio} aspect ratio format. Distribute elements widely.]\n`;
      const finalPrompt = ratioInstruction + buildImagePrompt(data, canvasW, canvasH, expandedVisuals, structure, layoutBlueprint, bleedInstruction);

      const imgModels = IMAGE_MODEL_LIST;
      const errors: string[] = [];

      for (const model of imgModels) {
        try {
          console.log(`[Server] Trying image model: ${model}...`);
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

          const parts: any[] = [{ text: finalPrompt }];
          if (data.sketchImage) {
            const mimeType = data.sketchImage.split(";")[0].split(":")[1] || "image/png";
            const base64Data = data.sketchImage.split(",")[1] || data.sketchImage;
            parts.push({ inline_data: { mime_type: mimeType, data: base64Data } });
          }

          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 45000);

          const res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({
              contents: [{ role: "user", parts }],
              generationConfig: {
                responseModalities: ["IMAGE"],
                imageConfig: {
                  aspectRatio: apiAspectRatio
                }
              },
            }),
          });
          clearTimeout(timeoutId);

          if (!res.ok) {
            const e = await res.json().catch(() => ({}));
            throw new Error(`${res.status}: ${e.error?.message ?? "Unknown"}`);
          }

          const json = await res.json();
          const imgPart = json.candidates?.[0]?.content?.parts?.find(
            (p: any) => p.inlineData || p.inline_data
          );

          if (!imgPart) throw new Error("No image in response");

          const mimeType = imgPart.inlineData?.mimeType || imgPart.inline_data?.mime_type || "image/png";
          const imgData = imgPart.inlineData?.data || imgPart.inline_data?.data;
          const image = `data:${mimeType};base64,${imgData}`;

          console.log(`[Server] ✅ Image generated with: ${model} (${canvasW}×${canvasH}px)`);
          return { text: "", image, error: null, canvasW, canvasH };

        } catch (err) {
          const msg = err instanceof Error
            ? (err.name === "AbortError" ? `timeout (45s)` : err.message)
            : String(err);
          console.error(`[Server] ❌ ${model}: ${msg}`);
          errors.push(`${model}: ${msg}`);
        }
      }

      const cleanErrors = errors.join(' | ');
      const isModalityError = errors.some(e => e.toLowerCase().includes("modalities") || e.includes("400"));

      return {
        text: "",
        image: null,
        error: isModalityError
          ? `이미지 생성 권한 오류: 현재 사용 중인 API 키 또는 지역에서 AI 이미지 생성이 제한되어 있습니다. Google AI Studio에서 'Imagen' 권한을 확인해 주세요. (${cleanErrors})`
          : `AI 디자인 엔진 연결 실패: 모델 연결에 실패했습니다. API 키 상태를 확인해 주세요. (${cleanErrors})`,
        canvasW, canvasH
      };

    } catch (criticalError) {
      console.error("[Server] Critical failure:", criticalError);
      return {
        text: "", image: null,
        error: `서버 오류: ${criticalError instanceof Error ? criticalError.message : "알 수 없는 오류"}`,
      };
    }
  });
