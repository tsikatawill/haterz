// Generates public/ambient.m4a (original work, CC0): a 20 s low drone that loops seamlessly.
// Sines at 55, 82.5 and 110 Hz complete whole cycles in 20 s (1100, 1650, 2200), and the
// 0.1 Hz swell completes 2, so sample N wraps exactly to sample 0.
import { writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const RATE = 22050;
const SECONDS = 20;
const n = RATE * SECONDS;
const data = Buffer.alloc(n * 2);
for (let i = 0; i < n; i++) {
  const t = i / RATE;
  const swell = 0.75 + 0.25 * Math.sin(2 * Math.PI * 0.1 * t);
  const v = (0.5 * Math.sin(2 * Math.PI * 55 * t) + 0.3 * Math.sin(2 * Math.PI * 82.5 * t) + 0.2 * Math.sin(2 * Math.PI * 110 * t)) * swell;
  data.writeInt16LE(Math.round(v * 0.6 * 32767), i * 2);
}
const h = Buffer.alloc(44);
h.write('RIFF', 0);
h.writeUInt32LE(36 + data.length, 4);
h.write('WAVE', 8);
h.write('fmt ', 12);
h.writeUInt32LE(16, 16);
h.writeUInt16LE(1, 20); // PCM
h.writeUInt16LE(1, 22); // mono
h.writeUInt32LE(RATE, 24);
h.writeUInt32LE(RATE * 2, 28);
h.writeUInt16LE(2, 32);
h.writeUInt16LE(16, 34);
h.write('data', 36);
h.writeUInt32LE(data.length, 40);

const wav = 'public/ambient.wav';
writeFileSync(wav, Buffer.concat([h, data]));
execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', wav, 'public/ambient.m4a']);
rmSync(wav);
console.log('ambient.m4a written');
