// Sample a compositor screenshot inside the visible scene. Reading a WebGL
// drawing buffer after presentation can return black even on a healthy page.
module.exports = async function checkScene(send, ev) {
  const clip = await ev(`(() => {
    const r = [...document.querySelectorAll("canvas")]
      .map(c => c.getBoundingClientRect())
      .sort((a,b) => b.width*b.height - a.width*a.height)[0];
    if (!r || r.width < 200 || r.height < 150) throw Error("Missing scene canvas");
    return {x:r.x+r.width*.3, y:r.y+r.height*.3, width:r.width*.4, height:r.height*.4, scale:1};
  })()`);
  const { data } = await send("Page.captureScreenshot", { format: "png", clip });
  const colors = await ev(`(async () => {
    const img = new Image();
    img.src = "data:image/png;base64,${data}";
    await img.decode();
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const ctx = c.getContext("2d");
    ctx.drawImage(img, 0, 0, 64, 64);
    const p = ctx.getImageData(0,0,64,64).data;
    const bins = new Set();
    for (let i=0; i<p.length; i+=4) bins.add((p[i]>>4)*256+(p[i+1]>>4)*16+(p[i+2]>>4));
    return bins.size;
  })()`);
  require("node:assert/strict")(colors >= 8, "Blank or nearly uniform scene: " + colors);
};
