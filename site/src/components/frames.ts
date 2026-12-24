// The towers turn as pictures: the game's own Blender scene, one picture per step, so they match the game exactly.
// Same call as turn.ts. The file is a little-endian uint32 count, the byte length of each WebP, then the WebPs.
export async function turntable(canvas: HTMLCanvasElement, name: string) {
  const response = await fetch("/models/" + name + ".bin");
  if (!response.ok) throw Error("Model unavailable");
  const data = await response.arrayBuffer();
  const [count] = new Uint32Array(data, 0, 1);
  let at = 4 + count * 4;
  const frames = Array.from(new Uint32Array(data, 4, count), (size) => {
    const frame = new Blob([data.slice(at, at + size)], { type: "image/webp" });
    at += size;
    return frame;
  });
  const context = canvas.getContext("2d")!;
  let wanted = -1;
  return async (degrees: number) => {
    const step = ((Math.round((degrees * count) / 360) % count) + count) % count;
    if (step === wanted) return;
    wanted = step;
    const picture = await createImageBitmap(frames[step]);
    // A later turn may have finished first.
    if (step === wanted) {
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(picture, 0, 0, canvas.width, canvas.height);
    }
    picture.close();
  };
}
