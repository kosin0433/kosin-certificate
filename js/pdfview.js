// 드라이브에서 받은 PDF의 첫 쪽을 그림으로 보여 줍니다. 쓸 때만 불러옵니다.
let lib = null;
async function load() {
  lib ||= import('../vendor/pdf.min.mjs').then((m) => { m.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.min.mjs', import.meta.url).href; return m; });
  try { return await lib; } catch (e) { lib = null; throw e; }
}
/** bytes: PDF 내용(넘기면 비워지므로 사본을 줍니다). 너비 width(px)의 canvas 를 돌려줍니다. */
export async function drawPdf(bytes, width = 1100) {
  const { getDocument } = await load();
  const task = getDocument({ data: bytes.slice(), isEvalSupported: false, disableFontFace: true, useSystemFonts: false });
  try {
    const page = await (await task.promise).getPage(1); const one = page.getViewport({ scale: 1 }); const viewport = page.getViewport({ scale: width / one.width });
    const canvas = document.createElement('canvas'); canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
    await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    return canvas;
  } finally { task.destroy(); }
}
