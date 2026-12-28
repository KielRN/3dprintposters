---
name: generate-cinematic-scenes
description: Use this skill to generate immersive, cinematic background scenes for new 3D printed figurine styles while preserving the original character. Use it for every landing gallery card (apps/web/public/landing/cards/), including any card added when a style is released.
---

# Generate Cinematic Scenes Skill

When the user asks to generate new backgrounds or scenes for their monthly figurine styles, follow this strict protocol to ensure brand consistency and visual quality.

## Guidelines

1. **Preserve the Character**: Always instruct the image generator to "Keep the character exactly as they are, maintaining their original style and pose."
2. **Genre Matching**: Pick a background environment that matches the character's genre:
   - **Super Heroes**: Epic city skylines, dramatic rooftops, sunset/night scenes with glowing city lights.
   - **Heroic Fantasy**: Rugged mountain peaks, grand marble castle halls, ancient stone ruins, enchanted forests.
   - **Real-World / Photo Likeness**: Cozy living rooms with crackling fireplaces, bright sunlit cafe tables, warm wooden bookshelves.
   - **Profession / Uniform (e.g. Chibi Police)**: The character's own world, warmly lit: a small-town main street or station entrance at golden hour, a friendly station desk, a firehouse bay, a hospital corridor, a classroom. Background signs may carry only a generic scene word such as "POLICE". No names, numbers, slogans or real agency insignia.
3. **Lighting & Quality**: Always append the following to your prompts to maintain the premium brand aesthetic: "Cinematic lighting, warm and rich colors, shallow depth of field focusing on the figurine. High-quality product photography, emotional storytelling."
4. **Execution**: Use your available image generation or editing tool, passing in the absolute path to the original `.webp` or `.png` source file as an input if supported by your toolset. Save the generated output to the appropriate public assets folder (e.g., `public/landing/cards/`).
5. **Never ship a plain studio background on a landing card**: Every card in the landing `gallery` (`apps/web/components/LandingSections.tsx`) shows the figurine in a fitting scene. A storyfront card (`apps/web/public/storyfront/cards/*.webp`) sits on a plain cream studio field, so never crop one into a landing card. Use it only as the character reference for the scene edit.
6. **Format and generation route**: Landing cards are 1024x1024 PNGs, named `{style}_{scene}.png` (e.g. `chibi_police_street.png`). The page shows them in a 4:5 `object-cover` frame, so keep the whole figurine inside the center ~80% of the width. Generate through Vertex AI only (`gemini-3-pro-image`, the `aiplatform.googleapis.com` route and `VERTEX_API_KEY` that `scripts/storyfront/generate-assets.mjs` uses). Never use the Gemini Developer API or AI Studio. Generate two scene options and pick the one that keeps the character exactly. Check that there is no readable text beyond such a generic scene word.
