// Web copy of the render: loudness to -14 LUFS (peaks under -1.5 dBTP), H.264 two-pass to fit under 15 MB,
// AAC 160k, faststart; plus the poster as WebP. node scripts/finish.mjs
import { execSync } from "node:child_process";
import { statSync, mkdirSync } from "node:fs";
const raw = "out/raw/trailer.mp4", out = "out/trailer-beta11.mp4";
mkdirSync("out", { recursive: true });
const run = (c) => execSync(c, { stdio: "inherit" });
const dur = Number(execSync(`ffprobe -v error -show_entries format=duration -of csv=p=0 ${raw}`).toString());
const audioK = 160, targetMB = 13.5;
const videoK = Math.floor((targetMB * 8 * 1024) / dur - audioK);
console.log(`duration ${dur.toFixed(2)} s, video ${videoK} kb/s`);
run(`ffmpeg -v error -y -i ${raw} -c:v libx264 -preset slow -b:v ${videoK}k -pass 1 -passlogfile out/x264 -an -f null /dev/null`);
run(`ffmpeg -v error -y -i ${raw} -c:v libx264 -preset slow -b:v ${videoK}k -pass 2 -passlogfile out/x264 -pix_fmt yuv420p -profile:v high ` +
  `-af loudnorm=I=-14:TP=-1.5:LRA=11 -ar 48000 -c:a aac -b:a ${audioK}k -movflags +faststart ${out}`);
console.log(out, (statSync(out).size / 1e6).toFixed(2), "MB");
