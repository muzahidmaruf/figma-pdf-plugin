// Show the plugin UI
figma.showUI(__html__, { width: 420, height: 520 });

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Recursively find all text nodes
function findAllTextNodes(node) {
  const texts = [];
  if (node.type === "TEXT") {
    texts.push(node);
  }
  if ("children" in node) {
    for (const child of node.children) {
      texts.push(...findAllTextNodes(child));
    }
  }
  return texts;
}

// Get all unique fonts from nodes
function collectFonts(frames) {
  const fonts = new Set();
  for (const frame of frames) {
    const textNodes = findAllTextNodes(frame);
    for (const tn of textNodes) {
      try {
        if (tn.fontName !== figma.mixed) {
          fonts.add(JSON.stringify(tn.fontName));
        } else {
          const len = tn.characters.length;
          for (let i = 0; i < len; i++) {
            try {
              const fn = tn.getRangeFontName(i, i + 1);
              if (fn !== figma.mixed) {
                fonts.add(JSON.stringify(fn));
              }
            } catch (e) {}
          }
        }
      } catch (e) {}
    }
  }
  return fonts;
}

// Get selected frames and export as images
async function exportSelectedFrames() {
  const selection = figma.currentPage.selection;

  if (selection.length === 0) {
    figma.ui.postMessage({ type: "no-selection" });
    return;
  }

  const frames = selection.filter(
    (node) =>
      node.type === "FRAME" ||
      node.type === "COMPONENT" ||
      node.type === "INSTANCE" ||
      node.type === "GROUP" ||
      node.type === "SECTION"
  );

  if (frames.length === 0) {
    figma.ui.postMessage({ type: "no-frames" });
    return;
  }

  // Sort by position
  frames.sort((a, b) => {
    const rowDiff = Math.round(a.y / 50) - Math.round(b.y / 50);
    if (rowDiff !== 0) return rowDiff;
    return a.x - b.x;
  });

  figma.ui.postMessage({
    type: "progress-update",
    text: "Loading fonts...",
  });

  // Load ALL fonts used in the selection
  const fonts = collectFonts(frames);
  let loaded = 0;
  let failed = 0;
  for (const fontStr of fonts) {
    try {
      await figma.loadFontAsync(JSON.parse(fontStr));
      loaded++;
    } catch (e) {
      failed++;
      console.warn("Font load failed:", fontStr, e);
    }
  }
  console.log(`Fonts: ${loaded} loaded, ${failed} failed out of ${fonts.size}`);

  // Wait for fonts to settle
  await delay(1000);

  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];

    figma.ui.postMessage({
      type: "progress-update",
      text: `Exporting frame ${i + 1}/${frames.length}: ${frame.name}`,
    });

    try {
      // Small delay between each export to let renderer catch up
      await delay(200);

      const bytes = await frame.exportAsync({
        format: "PNG",
        constraint: { type: "SCALE", value: 3 },
      });

      // Stream each frame individually to avoid memory blow-up
      figma.ui.postMessage({
        type: "frame-data",
        index: i,
        total: frames.length,
        name: frame.name,
        width: frame.width,
        height: frame.height,
        imageData: bytes,
        format: "png",
      });
    } catch (err) {
      console.error(`Failed to export ${frame.name}:`, err);
    }
  }

  figma.ui.postMessage({
    type: "frames-exported",
    total: frames.length,
    suggestedName: figma.currentPage.name || "export",
  });
}

// Listen for messages from UI
figma.ui.onmessage = (msg) => {
  if (msg.type === "export-frames") {
    exportSelectedFrames();
  } else if (msg.type === "done") {
    figma.closePlugin(msg.message || "PDF exported!");
  } else if (msg.type === "cancel") {
    figma.closePlugin();
  }
};

// Auto-export on launch
exportSelectedFrames();
