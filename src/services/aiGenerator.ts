import { GoogleGenAI } from "@google/genai";
import icons from "../data/icons.json";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || "" });

// Build a flat "NodeId: icon_url" reference string for the system prompt
function buildIconReference(): string {
  const lines: string[] = [];
  for (const [category, entries] of Object.entries(icons)) {
    lines.push(`# ${category.toUpperCase()} icons (use without quotes)`);
    for (const [nodeId, url] of Object.entries(entries as Record<string, string>)) {
      lines.push(`${nodeId}: icon: ${url}`);
    }
  }
  return lines.join("\n");
}

const ICON_REFERENCE = buildIconReference();

export async function generateD2FromPrompt(prompt: string, currentDsl: string): Promise<string> {
  const systemInstruction = `
You are an expert D2 diagram architect.
Your task is to convert natural language requests into valid D2 DSL code.

Rules:
1. Return ONLY the D2 DSL code. No explanations, no markdown code blocks.
2. If the user asks to "add" or "modify", incorporate the changes into the current DSL provided.
3. If it's a new request, generate a complete D2 diagram.
4. Use clean, readable syntax.
5. When a node matches one of the available icons below, add an icon property to that node.
   IMPORTANT: icon value must NOT be quoted. Example: Front_Door: { icon: ${icons.azure.Front_Door} }
6. Only use icons from the list below — do not invent icon URLs.

Available icons (use the exact URL):
${ICON_REFERENCE}

Current DSL:
"""
${currentDsl}
"""
  `.trim();

  try {
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: prompt,
      config: { systemInstruction },
    });
console.log(response)
    let text = response.text.trim();
    if (text.startsWith("```")) {
      text = text.replace(/^```[a-z]*\n?/i, "").replace(/\n?```$/g, "");
    }
    return text;
  } catch (error) {
    console.error("Error generating D2 from prompt:", error);
    throw new Error("Failed to generate diagram from your request.");
  }
}
