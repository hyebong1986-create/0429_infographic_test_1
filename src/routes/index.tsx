import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { generateInfographic } from "@/server/generate";
import { removeBackground } from "@imgly/background-removal";
// pdfjs-dist is now dynamically imported to avoid SSR issues

export const Route = createFileRoute("/")({
  component: Index,
});

type DesignComponent = {
  id: string;
  text: string;
  x: number;
  y: number;
  fontSize: number;
  color: string;
  fontWeight: string;
  containerType: "box" | "bubble" | "line" | "table" | "none";
  icon?: string;
  width?: number;
  height?: number;
  importance?: "Hero" | "Sub" | "Detail";
  rows?: string[][]; // For table type
  description?: string;
  keyInsight?: string;
};

type ToggleGroupKey =
  | "color"
  | "mood"
  | "extra"
  | "icon"
  | "layout";

const OPTIONS: Record<
  ToggleGroupKey,
  { label: string; value: string }[]
> = {
  color: [
    { label: "HANMAC COLOR", value: "HANMAC COLOR" },
    { label: "Process Blue", value: "Process Blue" },
    { label: "해당없음", value: "None" },
  ],
  mood: [
    { label: "매트 스타일", value: "Matte" },
    { label: "글라스모피즘", value: "Glassmorphism" },
    { label: "해당없음", value: "None" },
  ],
  extra: [
    { label: "도로인프라", value: "Road Infra" },
    { label: "배경요소", value: "Background Elements" },
    { label: "선택없음", value: "None" },
  ],
  icon: [
    { label: "Isometric Illustration", value: "Isometric Illustration" },
    { label: "3d reality", value: "3d reality" },
    { label: "2d flat", value: "2d flat" },
    { label: "해당없음", value: "None" },
  ],
  layout: [
    { label: "✨ AI 매직 매칭 (자동)", value: "AI_OPTIMAL" },
  ],
};

// PROMPT_DICT removed — all prompt logic is now handled in src/server/generate.ts

function cleanJson(text: string): string {
  return text
    .replace(/```json\s*/gi, "")
    .replace(/```\s*/g, "")
    .trim();
}

function Index() {
  const [selections, setSelections] = useState<Record<ToggleGroupKey, string>>({
    color: "HANMAC COLOR",
    mood: "Glassmorphism",
    extra: "None",
    icon: "Isometric Illustration",
    layout: "AI_OPTIMAL",
  });

  const [customRequest, setCustomRequest] = useState("");
  const [extractedContent, setExtractedContent] = useState("");
  const [fileStatus, setFileStatus] = useState("");

  const [mmW, setMmW] = useState<string>("");
  const [mmH, setMmH] = useState<string>("");
  const [ppi, setPpi] = useState<string>("300");
  const addDesignComponent = () => {
    const newItem: DesignComponent = {
      id: `comp-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      text: "새로운 내용",
      x: 50,
      y: 50,
      fontSize: 20,
      color: "#333333",
      fontWeight: "bold",
      containerType: "box",
      icon: "✨"
    };
    setDesignComponents(prev => [...prev, newItem]);
  };

  const [designComponents, setDesignComponents] = useState<DesignComponent[]>([]);
  const [editorHistory, setEditorHistory] = useState<DesignComponent[][]>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);
  const historyIndexRef = useRef(-1);

  useEffect(() => {
    historyIndexRef.current = historyIndex;
  }, [historyIndex]);

  const updateComponents = (newComponents: typeof designComponents | ((prev: typeof designComponents) => typeof designComponents)) => {
    setDesignComponents(prev => {
      const next = typeof newComponents === "function" ? newComponents(prev) : newComponents;

      setEditorHistory(prevHistory => {
        const last = prevHistory[historyIndexRef.current];
        if (last === next) return prevHistory; // 중복 기록 방지

        const nextHistory = [...prevHistory.slice(0, historyIndexRef.current + 1), next];
        setHistoryIndex(nextHistory.length - 1);
        return nextHistory;
      });
      return next;
    });
  };

  const handleUndo = () => {
    if (historyIndex > 0) {
      const newIndex = historyIndex - 1;
      setHistoryIndex(newIndex);
      setDesignComponents(editorHistory[newIndex]);
    }
  };

  const handleRedo = () => {
    if (historyIndex < editorHistory.length - 1) {
      const newIndex = historyIndex + 1;
      setHistoryIndex(newIndex);
      setDesignComponents(editorHistory[newIndex]);
    }
  };

  const handleReset = () => {
    if (editorHistory.length > 0) {
      setHistoryIndex(0);
      setDesignComponents(editorHistory[0]);
    }
  };

  const [assembledPrompt, setAssembledPrompt] = useState("");
  const [responseText, setResponseText] = useState("");
  const [responseImage, setResponseImage] = useState<string | null>(null);
  const [history, setHistory] = useState<{ text: string; image: string | null }[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingStatus, setLoadingStatus] = useState("");
  const [mode, setMode] = useState<"text" | "image">("image");
  const [textMode, setTextMode] = useState<"original" | "summary">("original");
  const [isSketchPadOpen, setIsSketchPadOpen] = useState(false);
  const [sketchImage, setSketchImage] = useState<string | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Gemini-style file management
  const [pastedFiles, setPastedFiles] = useState<{ id: string; url: string; name?: string; isPdf?: boolean }[]>([]);
  const [isDragging, setIsDragging] = useState(false);

  const removeFile = (id: string) => {
    setPastedFiles(prev => {
      const filtered = prev.filter(f => f.id !== id);
      return filtered;
    });
  };

  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);

  const handleMouseDown = (e: React.MouseEvent, id: string) => {
    setDraggedId(id);
    setDragStart({ x: e.clientX, y: e.clientY });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!draggedId || !previewContainerRef.current) return;

    const rect = previewContainerRef.current.getBoundingClientRect();
    const xPercent = ((e.clientX - rect.left) / rect.width) * 100;
    const yPercent = ((e.clientY - rect.top) / rect.height) * 100;

    setDesignComponents(prev => prev.map(c =>
      c.id === draggedId ? { ...c, x: Math.max(0, Math.min(100, xPercent)), y: Math.max(0, Math.min(100, yPercent)) } : c
    ));
  };

  const handleMouseUp = () => {
    if (draggedId) {
      updateComponents(prev => prev); // 최종 드래그 상태를 히스토리에 기록
    }
    setDraggedId(null);
  };

  const pxResult = useMemo(() => {
    const w = parseFloat(mmW);
    const h = parseFloat(mmH);
    const p = parseFloat(ppi);
    if (!w || !h || !p) return null;
    return {
      w: Math.round((w / 25.4) * p),
      h: Math.round((h / 25.4) * p),
    };
  }, [mmW, mmH, ppi]);

  const select = (group: ToggleGroupKey, value: string) =>
    setSelections((s) => ({ ...s, [group]: value }));

  const [pdfData, setPdfData] = useState<string | null>(null);

  const processVisionManuscript = async (base64: string) => {
    setFileStatus(`⏳ 비주얼 원고 분석 중...`);
    setLoading(true);
    setLoadingStatus("비주얼 원고 분석 중...");
    try {
      const res = await generateInfographic({
        data: {
          mode: "vision_manuscript",
          manuscriptImage: base64,
          color: selections.color as any,
          mood: selections.mood as any,
          extra: selections.extra as any,
          icon: selections.icon as any,
          layout: selections.layout as any,
        }
      });
      if (res.error) throw new Error(res.error);
      if (res.text) {
        setExtractedContent(res.text);
        setFileStatus(`✅ 비주얼 원고 분석 완료!`);
      }
    } catch (err) {
      console.error("Vision manuscript analysis failed:", err);
      setFileStatus(`❌ 비주얼 분석 실패: ${err instanceof Error ? err.message : "Unknown"}`);
    } finally {
      setLoading(false);
      setLoadingStatus("");
    }
  };

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setFileStatus(`⏳ ${file.name} 처리 중...`);
    try {
      if (file.type === "text/plain") {
        const t = await file.text();
        setExtractedContent(`[원고 텍스트]:\n${t}`);
        setFileStatus(`✅ TXT 추출 완료`);
      } else if (file.type === "application/pdf") {
        setExtractedContent(`[PDF 텍스트 추출 중...]: ${file.name}`);
        setFileStatus(`⏳ PDF 파싱 중...`);
        try {
          // Client-side parsing via pdfjs-dist
          const pdfjsLib = await import("pdfjs-dist");
          pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
            "pdfjs-dist/build/pdf.worker.min.mjs",
            import.meta.url
          ).href;
          const ab = await file.arrayBuffer();
          const pdf = await pdfjsLib.getDocument({ data: ab }).promise;
          let text = "";
          for (let i = 1; i <= pdf.numPages; i++) {
            const page = await pdf.getPage(i);
            const content = await page.getTextContent();
            text += (content.items as any[]).map((item: any) => item.str).join(" ") + "\n";
          }
          if (!text.trim()) throw new Error("텍스트 레이어가 없는 이미지형 PDF입니다. 직접 텍스트를 입력해 주세요.");
          setExtractedContent(`[원고 텍스트]:\n${text}`);
          setFileStatus(`✅ PDF 텍스트 추출 완료`);
          // Store b64 for future use
          const reader = new FileReader();
          reader.readAsDataURL(file);
          reader.onload = () => setPdfData(reader.result as string);
        } catch (e) {
          setFileStatus(`❌ PDF 파싱 실패: ${e instanceof Error ? e.message : "알 수 없음"}. 직접 텍스트를 입력해 주세요.`);
          setExtractedContent("");
        }
      } else if (file.type.startsWith("image/")) {
        setExtractedContent(`[이미지 분석 중...]: ${file.name}`);
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = () => {
          const url = reader.result as string;
          const newId = `upload-${Date.now()}`;
          setPastedFiles(prev => [...prev, { id: newId, url }]);
          // 원고 이미지이므로 setSketchImage는 호출하지 않음
          processVisionManuscript(url);
        };
      } else {
        setExtractedContent(`[파일]: ${file.name}`);
        setFileStatus(`✅ 파일 연결 완료`);
      }
    } catch (err) {
      setFileStatus(`❌ 실패: ${err instanceof Error ? err.message : "unknown"}`);
    }
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    // 1. 브라우저가 PDF를 직접 여는 '하이재킹' 차단
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    const files = Array.from(e.dataTransfer.files);
    if (files.length === 0) return;

    for (const file of files) {
      // 2. PDF 파일인 경우
      if (file.type === "application/pdf") {
        setFileStatus(`⏳ PDF 원고 분석 중: ${file.name}`);
        // PDF 전용 아이콘을 미리보기 바에 추가
        const newId = `pdf-${Date.now()}`;
        setPastedFiles(prev => [...prev, { id: newId, url: "https://cdn-icons-png.flaticon.com/512/337/337946.png", name: file.name, isPdf: true }]);
        handleFile(file);
      }
      // 3. 이미지 파일인 경우
      else if (file.type.startsWith("image/")) {
        setFileStatus(`📸 이미지 초안 감지: ${file.name}`);
        handleFile(file);
      }
    }
  };

  // buildPrompt() removed — prompt assembly now handled in src/server/generate.ts

  const [error, setError] = useState<string | null>(null);

  const resizeImage = (base64: string, targetW: number, targetH: number): Promise<string> => {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.fillStyle = "white";
          ctx.fillRect(0, 0, targetW, targetH);
          // Math.max (Cover) 방식으로 변경하여 여백 제거
          const scale = Math.max(targetW / img.width, targetH / img.height);
          const scaledW = img.width * scale;
          const scaledH = img.height * scale;

          const x = (targetW - scaledW) / 2;
          const y = (targetH - scaledH) / 2;

          ctx.drawImage(img, x, y, scaledW, scaledH);
        }
        resolve(canvas.toDataURL("image/png"));
      };
      img.onerror = () => reject(new Error("이미지 처리 중 오류가 발생했습니다."));
      img.src = base64;
    });
  };

  async function generate() {
    if (!extractedContent && !customRequest) {
      alert("원고를 입력하거나 요청 사항을 작성해주세요.");
      return;
    }

    setResponseText("");
    setError(null);
    setLoading(true);

    const commonInput = {
      color: selections.color as any,
      mood: selections.mood as any,
      extra: selections.extra as any,
      icon: selections.icon as any,
      layout: selections.layout as any,
      mmW: parseFloat(mmW) || undefined,
      mmH: parseFloat(mmH) || undefined,
      ppi: parseFloat(ppi) || 300,
      customRequest,
      extractedContent,
      sketchImage: sketchImage ?? undefined,
      manuscriptImage: pastedFiles.length > 0 ? pastedFiles[pastedFiles.length - 1].url : undefined,
      textMode,
    };

    try {
      // ── Stage 1: Content Analysis ──
      setLoadingStatus("🧠 1단계: 원고 의미 구조 분석 중...");
      const analysisRes = await generateInfographic({
        data: { ...commonInput, mode: "content_analysis" }
      });

      // 🚀 503 방어: 에러가 있어도 text가 있으면 경고만 띄우고 진행
      if (analysisRes.error && !analysisRes.text) {
        throw new Error(`Analysis Error: ${analysisRes.error}`);
      } else if (analysisRes.error) {
        console.warn("Content analysis fallback active:", analysisRes.error);
      }

      let structure: any = null;
      try {
        structure = JSON.parse(cleanJson(analysisRes.text));
      } catch (e) {
        console.warn("Analysis JSON parse failed, trying regex...", e);
        const match = analysisRes.text.match(/\{[\s\S]*\}/);
        if (match) structure = JSON.parse(match[0]);
        else throw new Error("Could not parse content analysis structure.");
      }

      // ── Stage 2: Layout Blueprinting ──
      setLoadingStatus("🧭 2단계: 인포그래픽 레이아웃 설계 중...");
      const blueprintRes = await generateInfographic({
        data: { ...commonInput, mode: "layout_blueprint", structure }
      });

      // 🚀 503 방어: 에러가 있어도 text가 있으면 경고만 띄우고 진행
      if (blueprintRes.error && !blueprintRes.text) {
        throw new Error(`Blueprint Error: ${blueprintRes.error}`);
      } else if (blueprintRes.error) {
        console.warn("Layout blueprint fallback active:", blueprintRes.error);
      }

      let layoutBlueprint: any = null;
      try {
        layoutBlueprint = JSON.parse(cleanJson(blueprintRes.text));
      } catch (e) {
        console.warn("Blueprint JSON parse failed, trying regex...", e);
        const match = blueprintRes.text.match(/\{[\s\S]*\}/);
        if (match) {
          layoutBlueprint = JSON.parse(match[0]);
          console.log("BLUEPRINT:", layoutBlueprint);
        }
        else throw new Error("Could not parse layout blueprint.");
      }
      console.log("BLUEPRINT:", layoutBlueprint);

      // ── Stage 3: Image Generation ──
      setLoadingStatus("🎨 3단계: 구조 기반 최종 이미지 생성 중...");
      const imgRes = await generateInfographic({
        data: {
          ...commonInput,
          mode: "image",
          structure,
          layoutBlueprint
        }
      });
      if (imgRes.error) throw new Error(`Generation Error: ${imgRes.error}`);
      if (!imgRes.image) throw new Error("이미지를 생성하지 못했습니다.");

      let finalImage = imgRes.image;
      if (pxResult) {
        setLoadingStatus("🖼️ 4단계: 해상도 최적화 중...");
        finalImage = await resizeImage(imgRes.image, pxResult.w, pxResult.h);
      }
      setResponseImage(finalImage);

      setLoadingStatus("✅ 인포그래픽 생성 완료!");
      setHistory((prev) => [{ text: "인포그래픽 생성", image: finalImage }, ...prev].slice(0, 10));

      // Update UI Design Components for visual reference (not for overlay)
      const uiComponents: DesignComponent[] = (structure.nodes || []).map((node: any, idx: number) => ({
        id: node.id,
        text: node.label,
        description: node.content,
        x: 50,
        y: 10 + idx * 10,
        fontSize: 16,
        color: "#333",
        fontWeight: "bold",
        containerType: "box",
        importance: node.importance === "high" ? "Hero" : "Sub",
        icon: node.visual_keyword
      }));
      setDesignComponents(uiComponents);

      setTimeout(() => { setLoading(false); setLoadingStatus(""); }, 1200);

    } catch (err) {
      console.error("Pipeline failed:", err);
      setError(err instanceof Error ? err.message : "Unknown error in generation pipeline");
      setLoading(false);
    }
  }

  const downloadImage = async () => {
    if (!responseImage) {
      alert("생성된 이미지가 없습니다. 먼저 이미지를 생성해 주세요.");
      return;
    }
    try {
      // 1. Base64 데이터 추출 및 안전한 분할 처리 (Chunking)
      const [header, base64Data] = responseImage.split(',');
      const mime = header.match(/:(.*?);/)?.[1] || 'image/png';

      const cleanBase64 = base64Data.replace(/\s/g, '');
      const byteCharacters = atob(cleanBase64);
      const byteArrays = [];

      // 데이터를 512바이트씩 쪼개서 메모리 오버플로우 방지
      for (let offset = 0; offset < byteCharacters.length; offset += 512) {
        const slice = byteCharacters.slice(offset, offset + 512);
        const byteNumbers = new Array(slice.length);
        for (let i = 0; i < slice.length; i++) {
          byteNumbers[i] = slice.charCodeAt(i);
        }
        const byteArray = new Uint8Array(byteNumbers);
        byteArrays.push(byteArray);
      }

      // 2. 강제 PNG 확장자 및 Blob 생성
      const blob = new Blob(byteArrays, { type: mime });
      const blobUrl = URL.createObjectURL(blob);

      // 3. 브라우저 다운로드 강제 트리거
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = `hanmac-infographic-${Date.now()}.png`; // PNG 강제 지정
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      // 메모리 누수 방지
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);

    } catch (err) {
      console.error("다운로드 실패:", err);
      // 최후의 수단: 새 탭에 이미지를 띄워 우클릭 저장 유도
      const win = window.open();
      if (win) {
        win.document.write(`<img src="${responseImage}" style="width:100%; object-fit:contain;"/>`);
        alert("파일 다운로드가 차단되었습니다. 열린 새 창에서 '이미지를 다른 이름으로 저장'을 눌러주세요.");
      } else {
        alert("팝업이 차단되어 있습니다. 브라우저 팝업 차단을 해제해 주세요.");
      }
    }
  };

  function escapeXml(str: string): string {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  const exportToSvg = () => {
    if (!responseImage) return;

    const canvasW = pxResult?.w || 1920;
    const canvasH = pxResult?.h || 1080;

    const textNodes = designComponents.map((item) => {
      const xPx = Math.round((item.x / 100) * canvasW);
      const yPx = Math.round((item.y / 100) * canvasH);
      const titleSize = Math.max(item.fontSize || 20, 18);
      const descSize = Math.max((item.fontSize || 20) - 4, 12);
      const desc = (item as any).description || "";

      const titleEl = `<text
        x="${xPx}" y="${yPx}"
        font-family="Pretendard, Noto Sans KR, Apple SD Gothic Neo, sans-serif"
        font-size="${titleSize}"
        font-weight="700"
        fill="${item.color || '#1e293b'}"
        text-anchor="middle"
        dominant-baseline="middle"
      >${escapeXml(item.text)}</text>`;

      const descEl = desc ? `<text
        x="${xPx}" y="${yPx + titleSize + 6}"
        font-family="Pretendard, Noto Sans KR, Apple SD Gothic Neo, sans-serif"
        font-size="${descSize}"
        font-weight="400"
        fill="${item.color || '#334155'}"
        text-anchor="middle"
        dominant-baseline="middle"
      >${escapeXml(desc)}</text>` : "";

      return `<g id="panel-${item.id}">\n  ${titleEl}\n  ${descEl}\n</g>`;
    }).join("\n");

    const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg"
     xmlns:xlink="http://www.w3.org/1999/xlink"
     width="${canvasW}" height="${canvasH}"
     viewBox="0 0 ${canvasW} ${canvasH}">
  <title>HANMAC Infographic</title>
  <image id="background-template"
    href="${responseImage}"
    x="0" y="0"
    width="${canvasW}" height="${canvasH}"
    preserveAspectRatio="xMidYMid meet" />
  <g id="text-overlays">
${textNodes}
  </g>
</svg>`;

    const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `hanmac-figma-${Date.now()}.svg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };


  const handleEditAction = async (action: string) => {
    if (!responseImage) return;

    setLoading(true);
    setError(null);

    try {
      if (action === "배경 제거") {
        // Use high-quality client-side background removal
        const blob = await removeBackground(responseImage);
        const reader = new FileReader();
        reader.readAsDataURL(blob);
        reader.onloadend = () => {
          const base64data = reader.result as string;
          setResponseImage(base64data);
          setHistory((prev) => [{ text: "편집: 배경 제거", image: base64data }, ...prev].slice(0, 10));
          setLoading(false);
        };
        return;
      }

      let editPrompt = "";
      if (action === "생성형 제거") {
        editPrompt = "Identify and remove distracting elements from this image naturally. Output the result as an image.";
      } else if (action === "생성형 확장") {
        editPrompt = "Expand the background of this image while maintaining the style. Output the result as an image.";
      } else if (action === "3d reality") {
        editPrompt = "ICONOGRAPHY — NON-NEGOTIABLE STYLE: HYPER-REALISTIC 3D PRODUCT RENDER. " +
          "Each icon must look like a professional CGI product photo, NOT an illustration or cartoon. " +
          "Rendering requirements: Physically Based Rendering (PBR) with real material properties. " +
          "Surface detail: scratches, micro-texture, material grain visible at close range. " +
          "Lighting: studio HDRI lighting with realistic shadows, specular highlights, and ambient occlusion. " +
          "Material by object type: Metal → anodized/brushed finish; Plastic → semi-gloss with light refraction; Organic → subsurface scattering (SSS). " +
          "STRICTLY FORBIDDEN: clay texture, cartoon/cel shading, flat color, pastel matte, ANY illustration style, C4D-style smooth surfaces. " +
          "The icons must be indistinguishable from a real product photo taken in a professional photo studio.";
      } else {
        editPrompt = `${action}: Modify this image. Output the result as an image.`;
      }

      const data = await generateInfographic({
        data: {
          prompt: editPrompt,
          mode: "image",
          image: responseImage ?? undefined,
          width: pxResult?.w,
          height: pxResult?.h
        }
      });

      if (data.error) {
        setError(data.error);
      } else {
        let finalImage = data.image ?? responseImage;
        if (data.image && pxResult) {
          finalImage = await resizeImage(data.image, pxResult.w, pxResult.h);
        }
        setResponseImage(finalImage);
        if (data.image) {
          setHistory((prev) => [{ text: `편집: ${action}`, image: finalImage }, ...prev].slice(0, 10));
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "unknown error");
    } finally {
      if (action !== "배경 제거") setLoading(false);
    }
  };

  useEffect(() => {
    document.title = "HANMAC AI 인포그래픽 생성기";

    // Global clipboard paste handler
    const handlePaste = async (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (!items) return;

      for (const item of items) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) {
            setFileStatus(`⏳ 클립보드 이미지 처리 중...`);
            const reader = new FileReader();
            reader.readAsDataURL(file);
            reader.onload = () => {
              const url = reader.result as string;
              const newId = `paste-${Date.now()}`;
              setPastedFiles(prev => [...prev, { id: newId, url }]);
              // 클립보드 이미지 분석은 수행하되 스케치 지시어로 등록하지는 않음
              processVisionManuscript(url);
              setFileStatus(`📸 클립보드 이미지 분석 시작!`);
            };
          }
        }
      }
    };

    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, []);

  const resetManuscript = () => {
    setExtractedContent("");
    setCustomRequest("");
    setFileStatus("");
  };

  return (
    <div
      className="flex h-screen w-full overflow-hidden bg-background relative"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Drag & Drop Overlay */}
      {isDragging && (
        <div className="absolute inset-0 z-[1000] flex items-center justify-center bg-primary/10 backdrop-blur-md border-4 border-dashed border-primary m-4 rounded-3xl animate-in fade-in duration-200">
          <div className="text-center p-12 bg-white rounded-3xl shadow-2xl border border-primary/20 scale-110 transition-transform">
            <div className="text-6xl mb-6 animate-bounce">📥</div>
            <h2 className="text-2xl font-bold text-primary mb-2">파일을 여기에 드롭하세요</h2>
            <p className="text-muted-foreground">PDF, TXT, 이미지 파일을 즉시 분석합니다</p>
          </div>
        </div>
      )}

      {/* Sidebar */}
      <aside className="w-[480px] flex-shrink-0 overflow-y-auto border-r border-border bg-surface/50 p-6 backdrop-blur-xl">
        <header className="mb-8">
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
            HANMAC 인포그래픽 생성기
          </h1>
        </header>

        <div className="space-y-6 pb-10">
          <Section index={1} title="원고 텍스트 (직접 입력 또는 업로드)">
            <div className="flex justify-end items-center gap-4 mb-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="text-[14px] font-bold text-gray-600 hover:text-[#598C71] flex items-center gap-1 transition"
              >
                📁 파일 첨부
              </button>
              <button
                onClick={resetManuscript}
                className="text-[14px] font-bold text-gray-600 hover:text-[#598C71] flex items-center gap-1 transition"
              >
                🔄 원고 초기화
              </button>
            </div>

            <div className="soft-card-inset overflow-hidden border border-border focus-within:ring-1 focus-within:ring-primary transition-all">
              {/* Gemini Style Image Preview Bar */}
              {pastedFiles.length > 0 && (
                <div className="flex gap-2 p-3 overflow-x-auto border-b bg-muted/30 custom-scrollbar">
                  {pastedFiles.map((file) => (
                    <div key={file.id} className="relative group w-16 h-16 rounded-lg overflow-hidden border border-border shadow-sm bg-white shrink-0 transition hover:border-primary/50">
                      <img src={file.url} className="w-full h-full object-cover" alt="Preview" />
                      {file.isPdf && (
                        <div className="absolute inset-0 bg-black/5 flex items-center justify-center pointer-events-none">
                          <span className="bg-red-500 text-white text-[8px] font-bold px-1.5 py-0.5 rounded shadow-sm">PDF</span>
                        </div>
                      )}
                      <button
                        onClick={() => removeFile(file.id)}
                        className="absolute top-1 right-1 w-5 h-5 flex items-center justify-center bg-black/60 text-white rounded-full text-[10px] opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-500"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <textarea
                value={extractedContent.replace(/^\[원고 텍스트\]:\n/, "")} // Strip the prefix for editing
                onChange={(e) => setExtractedContent(e.target.value)}
                placeholder="여기에 인포그래픽에 들어갈 원고 텍스트를 직접 입력하거나, 이미지를 붙여넣으세요(Ctrl+V)."
                className="w-full h-32 resize-none p-4 text-[16px] bg-transparent border-none focus:outline-none"
              />
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.txt,.jpg,.jpeg,.png"
              className="hidden"
              onChange={(e) => handleFile(e.target.files?.[0])}
            />
            {fileStatus && (
              <div className="mt-2 text-[10px] text-primary">{fileStatus}</div>
            )}
          </Section>

          <textarea
            value={customRequest}
            onChange={(e) => setCustomRequest(e.target.value)}
            placeholder="추가로 강조할 내용을 입력하세요."
            className="soft-card-inset h-24 w-full resize-none p-3 text-[16px] focus:outline-none focus:ring-1 focus:ring-primary mt-[-1rem]"
          />

          <Section index={2} title="텍스트 반영 방식">
            <ChipGroup
              options={[
                { label: "원고 그대로 렌더링", value: "original" },
                { label: "요약해서 렌더링", value: "summary" },
              ]}
              value={textMode}
              onChange={(v) => setTextMode(v as any)}
            />
          </Section>

          <Section index={3} title="색상">
            <ChipGroup
              options={OPTIONS.color}
              value={selections.color}
              onChange={(v) => select("color", v)}
            />
          </Section>

          <Section index={4} title="전체 무드 및 스타일">
            <ChipGroup
              options={OPTIONS.mood}
              value={selections.mood}
              onChange={(v) => select("mood", v)}
            />
          </Section>


          <Section index={6} title="아이콘 질감">
            <ChipGroup
              options={OPTIONS.icon}
              value={selections.icon}
              onChange={(v) => select("icon", v)}
            />
          </Section>

          <Section index={7} title="픽셀계산기 (mm → px)">
            <div className="grid grid-cols-3 gap-2 mb-3">
              <input
                type="number"
                value={mmW}
                onChange={(e) => setMmW(e.target.value)}
                placeholder="가로(mm)"
                className="field-input text-xs"
              />
              <input
                type="number"
                value={mmH}
                onChange={(e) => setMmH(e.target.value)}
                placeholder="세로(mm)"
                className="field-input text-xs"
              />
              <select
                value={ppi}
                onChange={(e) => setPpi(e.target.value)}
                className="field-input text-xs appearance-none bg-white"
              >
                <option value="300">300 PPI</option>
                <option value="200">200 PPI</option>
                <option value="150">150 PPI</option>
                <option value="72">72 PPI</option>
              </select>
            </div>
            {mmW && mmH ? (
              <div className="rounded-xl border border-border bg-primary/5 p-3 text-center">
                <div className="text-[12px] text-muted-foreground uppercase tracking-wider mb-1">계산 결과 ({ppi} PPI)</div>
                <div className="text-xl font-bold text-primary">
                  {Math.round((parseFloat(mmW) / 25.4) * parseFloat(ppi))} × {Math.round((parseFloat(mmH) / 25.4) * parseFloat(ppi))} px
                </div>
              </div>
            ) : (
              <div className="soft-card-inset flex items-center justify-center p-3 text-[13px] text-muted-foreground">
                수치를 입력하면 px이 자동 계산됩니다.
              </div>
            )}
          </Section>



          <Section index={8} title="레이아웃 스케치 (선택사항)">
            <button
              onClick={() => setIsSketchPadOpen(!isSketchPadOpen)}
              className="soft-card-inset flex h-10 w-full items-center justify-center text-[14px] font-semibold text-foreground transition hover:bg-muted"
            >
              🎨 {isSketchPadOpen ? "스케치 패드 닫기" : "스케치 패드 열기"}
            </button>
            {isSketchPadOpen && (
              <div className="mt-2 overflow-hidden rounded-sm border border-border bg-white shadow-xl">
                <SketchPad onSave={(img) => setSketchImage(img)} />
              </div>
            )}
            {sketchImage && (
              <div className="mt-2 flex items-center justify-between px-2">
                <span className="text-[10px] text-primary font-bold">✅ 스케치가 적용되었습니다.</span>
                <button onClick={() => setSketchImage(null)} className="text-[10px] text-muted-foreground underline">삭제</button>
              </div>
            )}
          </Section>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex flex-1 flex-col overflow-y-auto p-8">
        <div className="flex flex-1 flex-col">
          <div className="mb-4 flex items-center justify-end">
            <button
              onClick={generate}
              disabled={loading}
              className="btn-primary flex items-center gap-2 px-8 py-2.5 text-sm"
            >
              {loading && <span className="h-3 w-3 animate-spin rounded-full border-2 border-white border-t-transparent" />}
              {loading ? `AI 디자인 중... ${loadingStatus ? `(${loadingStatus})` : ""}` : "AI 인포그래픽 생성"}
            </button>
          </div>

          {/* Error Banner */}
          {error && (
            <div className="mb-4 flex items-center justify-between rounded-xl border border-orange-200 bg-orange-50 p-4 shadow-sm animate-in fade-in slide-in-from-top-2">
              <div className="flex items-center gap-3">
                <span className="text-xl">⚠️</span>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider opacity-60 text-orange-800">생성 오류 발생</p>
                  <p className="text-sm font-semibold" style={{ color: '#E95200' }}>{error}</p>
                </div>
              </div>
              <button onClick={() => setError(null)} className="text-orange-400 hover:text-orange-600">✕</button>
            </div>
          )}

          <div
            ref={previewContainerRef}
            onClick={() => { setSelectedId(null); setEditingId(null); }}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
            className="relative flex-1 overflow-y-auto rounded-2xl border border-border bg-white shadow-2xl group custom-scrollbar"
          >
            <div className="min-h-full w-full flex flex-col items-center justify-center p-8">
              {loading ? (
                <div className="flex h-full w-full flex-col items-center justify-center space-y-4">
                  <div className="h-16 w-16 animate-pulse rounded-full bg-primary/20 flex items-center justify-center">
                    <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary border-t-transparent" />
                  </div>
                  <div className="text-center space-y-1">
                    <p className="text-sm font-bold text-primary animate-pulse">{loadingStatus || "AI 디자인 진행 중..."}</p>
                    <p className="text-[10px] text-muted-foreground">잠시만 기다려 주세요 (최대 30초)</p>
                  </div>
                </div>
              ) : responseImage ? (
                <div className="relative h-full w-full flex flex-col items-center justify-center p-4 group">
                  {/* ── Result Canvas ── */}
                  <div
                    className="result-canvas relative shadow-xl overflow-hidden bg-white mx-auto"
                    style={{
                      aspectRatio: pxResult ? `${pxResult.w}/${pxResult.h}` : "16/9",
                      width: "100%",
                      maxWidth: "100%",
                      minHeight: "300px",
                    }}
                  >
                    {/* Image: in-flow to give container its height, overlay sits on top */}
                    <img
                      src={responseImage}
                      alt="Result"
                      style={{ display: "block", width: "100%", height: "100%", objectFit: "contain", minHeight: "200px", position: "relative", zIndex: 0 }}
                    />

                    {/* Text overlay — absolute over image */}
                    <div
                      className="absolute inset-0 w-full h-full"
                      style={{ zIndex: 50 }}
                    >
                      {/* 텍스트 레이어 렌더링 일시 비활성화 (AI가 직접 그린 텍스트 사용) */}
                      {/* {designComponents.map((item) => (
                        <div
                          key={item.id}
                          style={{
                            position: "absolute",
                            left: `${item.x}%`,
                            top: `${item.y}%`,
                            transform: "translate(-50%, -50%)",
                            zIndex: draggedId === item.id ? 100 : 50,
                          }}
                          className={`cursor-move group/item select-none ${draggedId === item.id ? "opacity-70" : ""}`}
                          onMouseDown={(e) => handleMouseDown(e, item.id)}
                          onClick={(e) => { e.stopPropagation(); setSelectedId(item.id); }}
                        >
                           ... (생략) ...
                        </div>
                      ))} */}
                    </div>

                  </div>

                  {/* Bottom Floating Dock (moved out of canvas, acts like an accordion) */}
                  {selectedId && designComponents.find(c => c.id === selectedId) && (() => {
                    const item = designComponents.find(c => c.id === selectedId)!;
                    return (
                      <div className="mt-4 flex items-center justify-center w-full animate-in slide-in-from-top-2 fade-in">
                        <div className="flex items-center gap-4 bg-white/95 backdrop-blur-xl shadow-2xl border border-border/50 rounded-full px-6 py-3 z-[200]">
                          {/* Edit / Delete */}
                          <div className="flex items-center gap-2 border-r pr-4 border-border/50">
                            <button title="텍스트 인라인 편집" onClick={(e) => { e.stopPropagation(); setEditingId(editingId === item.id ? null : item.id); setTimeout(() => { const el = document.querySelector(`[data-edit-id="${item.id}"]`) as HTMLElement; if (el) { el.focus(); const r = document.createRange(); r.selectNodeContents(el); window.getSelection()?.removeAllRanges(); window.getSelection()?.addRange(r); } }, 50); }} className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-primary/10 text-sm bg-muted/50 transition-colors">✏️</button>
                            <button title="아이템 삭제" onClick={(e) => { e.stopPropagation(); updateComponents(prev => prev.filter(c => c.id !== item.id)); setSelectedId(null); }} className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-red-50 text-red-500 text-sm transition-colors">🗑️</button>
                          </div>

                          {/* Font Size */}
                          <div className="flex items-center gap-2 border-r pr-4 border-border/50">
                            <button onClick={(e) => { e.stopPropagation(); updateComponents(prev => prev.map(c => c.id === item.id ? { ...c, fontSize: Math.max(8, (c.fontSize || 18) - 2) } : c)); }} className="w-7 h-7 flex items-center justify-center rounded-full bg-muted/50 hover:bg-muted font-bold text-sm transition-colors">-</button>
                            <span className="text-sm font-mono w-6 text-center">{item.fontSize || 18}</span>
                            <button onClick={(e) => { e.stopPropagation(); updateComponents(prev => prev.map(c => c.id === item.id ? { ...c, fontSize: (c.fontSize || 18) + 2 } : c)); }} className="w-7 h-7 flex items-center justify-center rounded-full bg-muted/50 hover:bg-muted font-bold text-sm transition-colors">+</button>
                          </div>

                          {/* Color Swatches */}
                          <div className="flex items-center gap-2 border-r pr-4 border-border/50">
                            {["#1e293b", "#ffffff", "#64748b"].map(color => (
                              <button
                                key={color}
                                onClick={(e) => { e.stopPropagation(); updateComponents(prev => prev.map(c => c.id === item.id ? { ...c, color } : c)); }}
                                className="w-6 h-6 rounded-full border shadow-sm transition hover:scale-110"
                                style={{ backgroundColor: color, outline: item.color === color ? "2px solid #249473" : "none", outlineOffset: "2px" }}
                              />
                            ))}
                          </div>

                          {/* Width Slider */}
                          <div className="flex items-center gap-3">
                            <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider">Width</span>
                            <input
                              type="range" min="50" max="600" step="10"
                              value={item.width || 200}
                              onChange={(e) => {
                                const w = parseInt(e.target.value);
                                setDesignComponents(prev => prev.map(c => c.id === item.id ? { ...c, width: w } : c));
                              }}
                              onMouseUp={(e) => {
                                setEditorHistory(prevHistory => {
                                  const nextHistory = [...prevHistory.slice(0, historyIndexRef.current + 1), designComponents];
                                  setHistoryIndex(nextHistory.length - 1);
                                  return nextHistory;
                                });
                              }}
                              onMouseLeave={(e) => {
                                setEditorHistory(prevHistory => {
                                  const last = prevHistory[historyIndexRef.current];
                                  if (last === designComponents) return prevHistory;
                                  const nextHistory = [...prevHistory.slice(0, historyIndexRef.current + 1), designComponents];
                                  setHistoryIndex(nextHistory.length - 1);
                                  return nextHistory;
                                });
                              }}
                              onMouseDown={(e) => e.stopPropagation()}
                              className="w-24 accent-primary"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Floating UI: Edit Menu & History */}
                  <div className="absolute top-6 left-6 flex items-center gap-3 opacity-0 group-hover:opacity-100 transition-opacity z-[200]">
                    {/* Undo / Redo / Reset */}
                    <div className="flex items-center gap-1 bg-white/90 backdrop-blur shadow-lg rounded-lg border border-border/50 p-1">
                      <button onClick={handleUndo} disabled={historyIndex <= 0} className="w-8 h-8 flex items-center justify-center rounded hover:bg-muted disabled:opacity-50 transition" title="실행 취소">↩️</button>
                      <button onClick={handleRedo} disabled={historyIndex >= editorHistory.length - 1} className="w-8 h-8 flex items-center justify-center rounded hover:bg-muted disabled:opacity-50 transition" title="다시 실행">↪️</button>
                      <div className="w-px h-4 bg-border/50 mx-1"></div>
                      <button onClick={handleReset} disabled={editorHistory.length === 0} className="w-8 h-8 flex items-center justify-center rounded hover:bg-muted disabled:opacity-50 transition" title="초기 상태로 복구">🔄</button>
                    </div>

                    <div className="relative group/menu">
                      <button className="flex items-center gap-2 px-4 py-2 bg-white/90 backdrop-blur shadow-lg rounded-lg text-xs font-bold text-foreground hover:bg-white transition border border-border/50">
                        편집 <span className="text-[10px]">▼</span>
                      </button>
                      <div className="absolute top-full left-0 mt-1 w-48 bg-white shadow-2xl rounded-xl border border-border overflow-hidden hidden group-hover/menu:block z-50">
                        <button onClick={() => handleEditAction("배경 제거")} className="w-full text-left px-4 py-2.5 text-[13px] hover:bg-primary/10 transition flex items-center gap-3">🖼️ 배경 제거</button>
                        <button onClick={() => handleEditAction("생성형 제거")} className="w-full text-left px-4 py-2.5 text-[13px] hover:bg-primary/10 transition flex items-center gap-3">✨ 생성형 제거</button>
                        <button onClick={() => handleEditAction("생성형 확장")} className="w-full text-left px-4 py-2.5 text-[13px] hover:bg-primary/10 transition flex items-center gap-3">📐 생성형 확장</button>
                      </div>
                    </div>
                  </div>

                  {/* Floating UI: Download buttons */}
                  <div className="absolute top-6 right-6 flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                    {/* PNG Download */}
                    <button
                      onClick={downloadImage}
                      title="PNG 다운로드"
                      className="flex items-center gap-1.5 px-3 py-2 bg-white/90 backdrop-blur shadow-lg rounded-lg text-xs font-bold text-foreground hover:bg-white transition border border-border/50"
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
                      PNG
                    </button>
                    {/* Figma SVG Export */}
                    <button
                      onClick={exportToSvg}
                      title="Figma용 SVG 내보내기 (텍스트 레이어 살아있음)"
                      className="flex items-center gap-1.5 px-3 py-2 bg-[#1e1e2e]/90 backdrop-blur shadow-lg rounded-lg text-xs font-bold text-white hover:bg-[#2d2d44] transition border border-white/10"
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 38 57" fill="white">
                        <path d="M19 28.5a9.5 9.5 0 1 1 19 0 9.5 9.5 0 0 1-19 0z" />
                        <path d="M0 47.5A9.5 9.5 0 0 1 9.5 38H19v9.5a9.5 9.5 0 0 1-19 0z" />
                        <path d="M19 0v19h9.5a9.5 9.5 0 0 0 0-19H19z" />
                        <path d="M0 9.5A9.5 9.5 0 0 0 9.5 19H19V0H9.5A9.5 9.5 0 0 0 0 9.5z" />
                        <path d="M0 28.5A9.5 9.5 0 0 0 9.5 38H19V19H9.5A9.5 9.5 0 0 0 0 28.5z" />
                      </svg>
                      Figma SVG
                    </button>
                  </div>
                </div>
              ) : error ? (
                <div className="flex h-full w-full flex-col items-center justify-center p-12 text-center bg-orange-50/30">
                  <div className="max-w-md space-y-4">
                    <div className="mx-auto h-20 w-20 rounded-full bg-orange-100 flex items-center justify-center text-3xl text-orange-500">🚫</div>
                    <h2 className="text-lg font-bold" style={{ color: '#E95200' }}>생성 실패</h2>
                    <p className="text-sm bg-white/80 p-4 rounded-xl border border-orange-100 shadow-sm font-mono break-all" style={{ color: '#E95200' }}>{error}</p>
                    <button
                      onClick={generate}
                      style={{ backgroundColor: '#E95200' }}
                      className="mt-4 px-6 py-2 text-white rounded-lg text-sm font-bold hover:opacity-90 transition shadow-lg"
                    >
                      다시 시도하기
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex h-full w-full items-center justify-center p-12 text-center">
                  <div className="max-w-md space-y-6 opacity-30">
                    <div className="mx-auto h-32 w-32 rounded-[2rem] border-4 border-dashed border-muted-foreground/30 flex items-center justify-center text-6xl">✨</div>
                    <p className="text-xl font-medium text-muted-foreground">왼쪽 패널에서 설정을 완료하고<br />생성 버튼을 눌러주세요</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* History Area */}
        <div className="mt-8">
          <h3 className="mb-4 text-xs font-bold tracking-wider text-muted-foreground uppercase">작업 히스토리 (최근 10개)</h3>
          <div className="grid grid-cols-4 gap-4">
            {history.length > 0 ? (
              history.map((item, idx) => (
                <div key={idx} className="soft-card aspect-video overflow-hidden border-border/50 transition hover:border-primary/50 group relative">
                  {item.image ? (
                    <>
                      <img src={item.image} alt={`History ${idx}`} className="h-full w-full object-cover" />
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition flex items-center justify-center">
                        <button onClick={() => setResponseImage(item.image)} className="text-white text-xs font-bold">크게 보기</button>
                      </div>
                    </>
                  ) : (
                    <div className="flex h-full w-full items-center justify-center p-2 text-[10px] text-muted-foreground line-clamp-3">
                      {item.text}
                    </div>
                  )}
                </div>
              ))
            ) : (
              [1, 2, 3, 4].map((i) => (
                <div key={i} className="soft-card aspect-video bg-muted/10" />
              ))
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

type ElementType = "pencil" | "rect" | "circle";
type DrawElement = {
  id: string;
  type: ElementType;
  x: number;
  y: number;
  w?: number;
  h?: number;
  r?: number;
  points?: { x: number; y: number }[];
};

function SketchPad({ onSave }: { onSave: (img: string | null) => void }) {
  const svgRef = useRef<SVGSVGElement>(null);

  // 상태 관리: 도형 배열과 Undo/Redo 히스토리
  const [sketchHistory, setSketchHistory] = useState<DrawElement[][]>([[]]);
  const [sketchStep, setSketchStep] = useState(0);

  const [currentTool, setCurrentTool] = useState<ElementType | "select" | "eraser">("pencil");
  const [isDrawing, setIsDrawing] = useState(false);
  const [currentElement, setCurrentElement] = useState<DrawElement | null>(null);

  // 현재 화면에 렌더링될 도형들
  const elements = sketchHistory[sketchStep];

  // 되돌리기 (Undo)
  const handleUndo = () => {
    if (sketchStep > 0) setSketchStep(sketchStep - 1);
  };

  // 다시 실행 (Redo)
  const handleRedo = () => {
    if (sketchStep < sketchHistory.length - 1) setSketchStep(sketchStep + 1);
  };

  // 새로운 도형 배열을 히스토리에 추가
  const pushHistory = (newElements: DrawElement[]) => {
    const newHistory = sketchHistory.slice(0, sketchStep + 1);
    newHistory.push(newElements);
    setSketchHistory(newHistory);
    setSketchStep(newHistory.length - 1);
  };

  const getPos = (e: React.MouseEvent | React.TouchEvent) => {
    if (!svgRef.current) return { x: 0, y: 0 };
    const rect = svgRef.current.getBoundingClientRect();
    const clientX = "touches" in e ? e.touches[0].clientX : (e as React.MouseEvent).clientX;
    const clientY = "touches" in e ? e.touches[0].clientY : (e as React.MouseEvent).clientY;
    return { x: clientX - rect.left, y: clientY - rect.top };
  };

  const startDrawing = (e: React.MouseEvent | React.TouchEvent) => {
    if (currentTool === "select" || currentTool === "eraser") return;
    const { x, y } = getPos(e);
    setIsDrawing(true);

    const newId = `el-${Date.now()}`;
    if (currentTool === "pencil") {
      setCurrentElement({ id: newId, type: "pencil", x, y, points: [{ x, y }] });
    } else {
      setCurrentElement({ id: newId, type: currentTool, x, y, w: 0, h: 0, r: 0 });
    }
  };

  const draw = (e: React.MouseEvent | React.TouchEvent) => {
    if (!isDrawing || !currentElement) return;
    const { x, y } = getPos(e);

    if (currentElement.type === "pencil" && currentElement.points) {
      setCurrentElement({
        ...currentElement,
        points: [...currentElement.points, { x, y }],
      });
    } else if (currentElement.type === "rect") {
      setCurrentElement({
        ...currentElement,
        w: x - currentElement.x,
        h: y - currentElement.y,
      });
    } else if (currentElement.type === "circle") {
      const r = Math.sqrt(Math.pow(x - currentElement.x, 2) + Math.pow(y - currentElement.y, 2));
      setCurrentElement({ ...currentElement, r });
    }
  };

  const stopDrawing = () => {
    if (isDrawing && currentElement) {
      pushHistory([...elements, currentElement]);
      setCurrentElement(null);
    }
    setIsDrawing(false);
  };

  // 객체 지우기 (Eraser mode)
  const handleElementClick = (id: string) => {
    if (currentTool === "eraser") {
      pushHistory(elements.filter(el => el.id !== id));
    }
  };

  const clear = () => {
    if (elements.length > 0) pushHistory([]);
  };

  // SVG를 Base64 PNG로 변환하여 AI에게 전달
  const apply = () => {
    if (!svgRef.current) return;
    const svgData = new XMLSerializer().serializeToString(svgRef.current);
    const canvas = document.createElement("canvas");
    canvas.width = 420;
    canvas.height = 240;
    const ctx = canvas.getContext("2d");
    const img = new Image();
    img.onload = () => {
      if (ctx) {
        ctx.fillStyle = "white";
        ctx.fillRect(0, 0, 420, 240);
        ctx.drawImage(img, 0, 0);
        onSave(canvas.toDataURL("image/png"));
      }
    };
    img.src = "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(svgData)));
  };

  return (
    <div className="bg-white p-3">
      {/* 툴바 (Undo/Redo 추가) */}
      <div className="flex justify-between items-center mb-3 bg-muted/30 p-1 rounded-lg">
        <div className="flex gap-1">
          {[
            { id: "pencil", icon: "✏️", label: "연필" },
            { id: "rect", icon: "⬜", label: "사각형" },
            { id: "circle", icon: "⭕", label: "원" },
            { id: "eraser", icon: "🧽", label: "객체 삭제" },
          ].map((tool) => (
            <button
              key={tool.id}
              onClick={() => setCurrentTool(tool.id as any)}
              className={`flex flex-col items-center py-1.5 px-3 rounded transition ${currentTool === tool.id ? "bg-white shadow-sm text-primary" : "text-muted-foreground hover:bg-white/50"}`}
            >
              <span className="text-sm">{tool.icon}</span>
            </button>
          ))}
        </div>

        {/* Undo / Redo 버튼 */}
        <div className="flex gap-1 pr-1">
          <button onClick={handleUndo} disabled={sketchStep === 0} className="p-1.5 text-muted-foreground disabled:opacity-30 hover:text-foreground">↩️</button>
          <button onClick={handleRedo} disabled={sketchStep === sketchHistory.length - 1} className="p-1.5 text-muted-foreground disabled:opacity-30 hover:text-foreground">↪️</button>
        </div>
      </div>

      {/* Vector SVG Canvas */}
      <svg
        ref={svgRef}
        onMouseDown={startDrawing}
        onMouseMove={draw}
        onMouseUp={stopDrawing}
        onMouseLeave={stopDrawing}
        onTouchStart={startDrawing}
        onTouchMove={draw}
        onTouchEnd={stopDrawing}
        className={`h-[240px] w-full touch-none bg-white border border-border/50 rounded-[2px] shadow-inner ${currentTool === 'eraser' ? 'cursor-not-allowed' : 'cursor-crosshair'}`}
        style={{ display: "block" }}
      >
        {/* 저장된 객체 렌더링 */}
        {elements.map((el) => {
          const strokeColor = "#333333";
          const strokeWidth = 3;
          if (el.type === "pencil" && el.points) {
            const pathData = el.points.map((p, i) => (i === 0 ? `M ${p.x} ${p.y}` : `L ${p.x} ${p.y}`)).join(" ");
            return <path key={el.id} d={pathData} fill="none" stroke={strokeColor} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" onClick={() => handleElementClick(el.id)} className={currentTool === 'eraser' ? 'hover:stroke-red-500 hover:stroke-[4px]' : ''} />;
          } else if (el.type === "rect") {
            const x = el.w && el.w < 0 ? el.x + el.w : el.x;
            const y = el.h && el.h < 0 ? el.y + el.h : el.y;
            return <rect key={el.id} x={x} y={y} width={Math.abs(el.w || 0)} height={Math.abs(el.h || 0)} fill="transparent" stroke={strokeColor} strokeWidth={strokeWidth} onClick={() => handleElementClick(el.id)} className={currentTool === 'eraser' ? 'hover:stroke-red-500' : ''} />;
          } else if (el.type === "circle") {
            return <circle key={el.id} cx={el.x} cy={el.y} r={el.r || 0} fill="transparent" stroke={strokeColor} strokeWidth={strokeWidth} onClick={() => handleElementClick(el.id)} className={currentTool === 'eraser' ? 'hover:stroke-red-500' : ''} />;
          }
          return null;
        })}

        {/* 현재 그리고 있는 임시 객체 렌더링 */}
        {currentElement && currentElement.type === "pencil" && currentElement.points && (
          <path d={currentElement.points.map((p, i) => (i === 0 ? `M ${p.x} ${p.y}` : `L ${p.x} ${p.y}`)).join(" ")} fill="none" stroke="#333333" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
        )}
        {currentElement && currentElement.type === "rect" && (
          <rect x={currentElement.w && currentElement.w < 0 ? currentElement.x + currentElement.w : currentElement.x} y={currentElement.h && currentElement.h < 0 ? currentElement.y + currentElement.h : currentElement.y} width={Math.abs(currentElement.w || 0)} height={Math.abs(currentElement.h || 0)} fill="transparent" stroke="#333333" strokeWidth={3} strokeDasharray="4" />
        )}
        {currentElement && currentElement.type === "circle" && (
          <circle cx={currentElement.x} cy={currentElement.y} r={currentElement.r || 0} fill="transparent" stroke="#333333" strokeWidth={3} strokeDasharray="4" />
        )}
      </svg>

      <div className="mt-3 flex gap-2">
        <button onClick={clear} className="flex-1 py-2 text-[11px] font-bold text-muted-foreground border border-border rounded-lg hover:bg-muted transition">
          전체 초기화
        </button>
        <button onClick={apply} className="flex-[2] py-2 text-[11px] font-bold text-white bg-primary rounded-lg shadow-md hover:bg-primary/90 transition">
          스케치 적용하기
        </button>
      </div>
    </div>
  );
}

function Section({
  index,
  title,
  children,
}: {
  index: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <div className="section-label mb-2">
        <span className="section-index h-6 w-6 text-[14px]">{index}</span>
        <span className="text-[17px] font-bold">{title}</span>
      </div>
      {children}
    </section>
  );
}

function ChipGroup({
  options,
  value,
  onChange,
}: {
  options: { label: string; value: string }[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          data-active={value === opt.value}
          onClick={() => onChange(opt.value)}
          className="toggle-chip px-4 py-2 text-[17px] font-semibold"
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
